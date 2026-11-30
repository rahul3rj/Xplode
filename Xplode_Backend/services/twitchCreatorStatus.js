const axios = require("axios");
const Creator = require("../models/Creator");
const { oauth } = require("./creatorDirectory");

const TTL = 5 * 60 * 1000;
const cache = new Map();
const pending = new Map();
let retryAfter = 0;

async function fetchBatch(creators) {
  const { token, clientId } = await oauth("twitch");
  const headers = { Authorization: `Bearer ${token}`, "Client-Id": clientId };
  const usersParams = new URLSearchParams();
  const streamsParams = new URLSearchParams();
  streamsParams.set("first", "100");
  creators.forEach((creator) => { usersParams.append("login", creator.handle); streamsParams.append("user_login", creator.handle); });
  const [users, streams] = await Promise.all([
    axios.get("https://api.twitch.tv/helix/users", { headers, params: usersParams, timeout: 8000, maxRedirects: 0 }),
    axios.get("https://api.twitch.tv/helix/streams", { headers, params: streamsParams, timeout: 8000, maxRedirects: 0 }),
  ]);
  if (!Array.isArray(users.data?.data) || !Array.isArray(streams.data?.data)) throw new Error("Invalid Twitch response");
  const userMap = new Map(users.data.data.map((user) => [String(user.login || "").toLowerCase(), user]));
  const liveMap = new Map(streams.data.data.map((stream) => [String(stream.user_login || "").toLowerCase(), stream]));
  const updates = [];
  for (const creator of creators) {
    const key = String(creator._id);
    const login = creator.handle.toLowerCase();
    const user = userMap.get(login);
    const live = liveMap.get(login);
    const status = user ? (live ? "live" : "offline") : "unavailable";
    const name = user?.display_name || creator.name;
    const avatarUrl = user?.profile_image_url || creator.avatarUrl || "";
    const streamKey = live?.id ? String(live.id) : live?.started_at ? String(live.started_at) : null;
    cache.set(key, { status, name, avatarUrl, streamKey, expiresAt: Date.now() + TTL });
    if (user) updates.push({ updateOne: { filter: { _id: creator._id, platform: "twitch", handleKey: login }, update: { $set: { name, avatarUrl, description: String(user.description || "").slice(0, 2000) } }, timestamps: false } });
  }
  if (updates.length) {
    try { await Creator.bulkWrite(updates, { ordered: false }); }
    catch (error) { console.error("Could not persist Twitch creator details:", error.message); }
  }
}

async function getTwitchCreatorStatuses(creators) {
  const twitch = creators.filter((creator) => creator.platform === "twitch");
  const missing = twitch.filter((creator) => (cache.get(String(creator._id))?.expiresAt || 0) <= Date.now() && !pending.has(String(creator._id)));
  if (missing.length && Date.now() >= retryAfter) {
    const batch = missing.slice(0, 100);
    const task = fetchBatch(batch).catch((error) => {
      const delay = Number(error.response?.headers?.["retry-after"]);
      retryAfter = Date.now() + (Number.isFinite(delay) && delay > 0 ? Math.min(delay * 1000, 60 * 60 * 1000) : 60 * 1000);
    }).finally(() => batch.forEach((creator) => pending.delete(String(creator._id))));
    batch.forEach((creator) => pending.set(String(creator._id), task));
  }
  await Promise.all([...new Set(twitch.map((creator) => pending.get(String(creator._id))).filter(Boolean))]);
  return Object.fromEntries(twitch.map((creator) => {
    const result = cache.get(String(creator._id));
    return [String(creator._id), result && result.expiresAt > Date.now() ? { status: result.status, name: result.name, avatarUrl: result.avatarUrl, streamKey: result.streamKey } : { status: "unavailable" }];
  }));
}

module.exports = { getTwitchCreatorStatuses };
