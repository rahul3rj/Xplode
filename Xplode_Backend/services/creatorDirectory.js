const axios = require("axios");

const pending = new Map();
const cache = new Map();
const backoff = new Map();
const tokens = new Map();
const tokenRequests = new Map();
const reserved = new Set(["videos", "video", "directory", "search", "settings", "login", "signup", "about", "category", "categories", "downloads", "channel", "channels", "embed", "watch", "shorts", "live", "feed", "playlist", "user", "c"]);

function parseCreatorUrl(value) {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { throw Object.assign(new Error("Enter a valid channel URL."), { status: 400 }); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw Object.assign(new Error("Use an HTTPS channel URL."), { status: 400 });
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  let platform, identifier, kind = "handle";
  if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host)) {
    platform = "youtube";
    if (parts.length === 1 && parts[0].startsWith("@")) identifier = parts[0].slice(1);
    else if (parts.length === 2 && parts[0] === "channel" && /^UC[A-Za-z0-9_-]{22}$/.test(parts[1])) { identifier = parts[1]; kind = "id"; }
  } else if (["twitch.tv", "www.twitch.tv", "m.twitch.tv"].includes(host)) { platform = "twitch"; if (parts.length === 1) identifier = parts[0]; }
  else if (["kick.com", "www.kick.com"].includes(host)) { platform = "kick"; if (parts.length === 1) identifier = parts[0]; }
  if (!identifier || !/^[A-Za-z0-9_.-]{3,50}$/.test(identifier) || reserved.has(identifier.toLowerCase())) throw Object.assign(new Error("Enter a YouTube, Twitch, or Kick creator channel URL."), { status: 400 });
  return { platform, identifier: kind === "id" ? identifier : identifier.toLowerCase(), kind };
}

function creatorFromUrl(value) {
  const { platform, identifier, kind } = parseCreatorUrl(value);
  const profileUrl = platform === "youtube"
    ? kind === "id" ? `https://www.youtube.com/channel/${identifier}` : `https://www.youtube.com/@${identifier}`
    : `https://${platform === "twitch" ? "www.twitch.tv" : "kick.com"}/${identifier}`;
  return { platform, platformId: kind === "id" ? identifier : `handle:${identifier}`, handle: identifier, handleKey: identifier.toLowerCase(), name: identifier, avatarUrl: "", description: "", profileUrl };
}

async function oauth(platform) {
  const clientId = process.env[`${platform.toUpperCase()}_CLIENT_ID`];
  const secret = process.env[`${platform.toUpperCase()}_CLIENT_SECRET`];
  if (!clientId || !secret) throw Object.assign(new Error(`${platform} channel verification is not configured yet.`), { status: 503 });
  const existing = tokens.get(platform);
  if (existing && existing.expires > Date.now()) return { token: existing.token, clientId };
  if (tokenRequests.has(platform)) return tokenRequests.get(platform);
  const endpoint = platform === "twitch" ? "https://id.twitch.tv/oauth2/token" : "https://id.kick.com/oauth/token";
  const request = axios.post(endpoint, new URLSearchParams({ client_id: clientId, client_secret: secret, grant_type: "client_credentials" }), { timeout: 8000, maxRedirects: 0 }).then(({ data }) => {
    if (!data.access_token) throw Object.assign(new Error("Channel verification is temporarily unavailable."), { status: 503 });
    tokens.set(platform, { token: data.access_token, expires: Date.now() + Math.max(0, (data.expires_in || 3600) - 120) * 1000 });
    return { token: data.access_token, clientId };
  }).finally(() => tokenRequests.delete(platform));
  tokenRequests.set(platform, request);
  return request;
}

async function fetchCreator(parsed) {
  const { platform, identifier, kind } = parsed;
  if (platform === "youtube") {
    if (!process.env.YOUTUBE_API_KEY) throw Object.assign(new Error("YouTube channel verification is not configured yet."), { status: 503 });
    const { data } = await axios.get("https://www.googleapis.com/youtube/v3/channels", { params: { part: "snippet", [kind === "id" ? "id" : "forHandle"]: identifier, key: process.env.YOUTUBE_API_KEY }, timeout: 8000, maxRedirects: 0 });
    const item = data.items?.[0];
    if (!item?.id || !item.snippet?.title) throw Object.assign(new Error("That YouTube channel was not found."), { status: 404 });
    const handle = item.snippet.customUrl?.replace(/^@/, "") || identifier;
    return { platform, platformId: item.id, handle, name: item.snippet.title, avatarUrl: item.snippet.thumbnails?.medium?.url || item.snippet.thumbnails?.default?.url || "", description: (item.snippet.description || "").slice(0, 2000), profileUrl: `https://www.youtube.com/channel/${encodeURIComponent(item.id)}` };
  }
  const { token, clientId } = await oauth(platform);
  if (platform === "twitch") {
    const { data } = await axios.get("https://api.twitch.tv/helix/users", { params: { login: identifier }, headers: { Authorization: `Bearer ${token}`, "Client-Id": clientId }, timeout: 8000, maxRedirects: 0 });
    const item = data.data?.[0];
    if (!item?.id || !item.login) throw Object.assign(new Error("That Twitch channel was not found."), { status: 404 });
    return { platform, platformId: item.id, handle: item.login, name: item.display_name || item.login, avatarUrl: item.profile_image_url || "", description: (item.description || "").slice(0, 2000), profileUrl: `https://www.twitch.tv/${encodeURIComponent(item.login)}` };
  }
  const { data } = await axios.get("https://api.kick.com/public/v1/channels", { params: { slug: identifier }, headers: { Authorization: `Bearer ${token}` }, timeout: 8000, maxRedirects: 0 });
  const item = data.data?.[0];
  if (!item?.broadcaster_user_id || !item.slug) throw Object.assign(new Error("That Kick channel was not found."), { status: 404 });
  return { platform, platformId: String(item.broadcaster_user_id), handle: item.slug, name: item.slug, avatarUrl: "", description: (item.channel_description || "").slice(0, 2000), profileUrl: `https://kick.com/${encodeURIComponent(item.slug)}` };
}

async function resolveCreator(url) {
  const parsed = parseCreatorUrl(url);
  const key = `${parsed.platform}:${parsed.kind}:${parsed.identifier}`;
  const existing = cache.get(key);
  if (existing && existing.expires > Date.now()) return existing.value;
  if (backoff.get(parsed.platform) > Date.now()) throw Object.assign(new Error("That platform is temporarily busy. Please try again later."), { status: 503 });
  if (pending.has(key)) return pending.get(key);
  const request = fetchCreator(parsed).then((value) => {
    if (cache.size >= 500) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expires: Date.now() + 6 * 60 * 60 * 1000 });
    return value;
  }).catch((error) => {
    if ([403, 429].includes(error.response?.status) || error.response?.status >= 500) backoff.set(parsed.platform, Date.now() + 5 * 60 * 1000);
    if (error.status) throw error;
    throw Object.assign(new Error("Could not verify that channel right now. Please try again later."), { status: 503 });
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

module.exports = { parseCreatorUrl, creatorFromUrl, resolveCreator, oauth };
