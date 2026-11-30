const axios = require("axios");
const Creator = require("../models/Creator");
const { oauth } = require("./creatorDirectory");

const TTL = 5 * 60 * 1000;
const cache = new Map();
const pending = new Map();
let retryAfter = 0;

async function fetchBatch(creators) {
  const { token } = await oauth("kick");
  const headers = { Authorization: `Bearer ${token}` };
  const params = new URLSearchParams();
  creators.forEach((creator) => params.append("slug", creator.handle));
  const channelsResponse = await axios.get("https://api.kick.com/public/v1/channels", { headers, params, timeout: 8000, maxRedirects: 0 });
  if (!Array.isArray(channelsResponse.data?.data)) throw new Error("Invalid Kick response");
  const channels = channelsResponse.data.data;
  const channelMap = new Map(channels.map((channel) => [String(channel.slug || "").toLowerCase(), channel]));
  const userMap = new Map();
  const userIds = [...new Set(channels.map((channel) => channel.broadcaster_user_id).filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (userIds.length) {
    try {
      const userParams = new URLSearchParams(); userIds.forEach((id) => userParams.append("id", String(id)));
      const users = await axios.get("https://api.kick.com/public/v1/users", { headers, params: userParams, timeout: 8000, maxRedirects: 0 });
      if (Array.isArray(users.data?.data)) users.data.data.forEach((user) => userMap.set(String(user.user_id), user));
    } catch { /* Keep channel status usable if the user endpoint is unavailable. */ }
  }
  const updates = [];
  for (const creator of creators) {
    const slug = creator.handle.toLowerCase();
    const channel = channelMap.get(slug);
    const user = channel && userMap.get(String(channel.broadcaster_user_id));
    const status = typeof channel?.stream?.is_live === "boolean" ? (channel.stream.is_live ? "live" : "offline") : "unavailable";
    const name = user?.name || creator.name;
    const picture = typeof user?.profile_picture === "string" && /^https:\/\//i.test(user.profile_picture) ? user.profile_picture : "";
    const avatarUrl = picture || creator.avatarUrl || "";
    const startTime = channel?.stream?.start_time;
    const streamKey = status === "live" && startTime && Number.isFinite(Date.parse(startTime)) && Date.parse(startTime) > 0 ? new Date(startTime).toISOString() : null;
    cache.set(String(creator._id), { status, name, avatarUrl, streamKey, expiresAt: Date.now() + TTL });
    if (channel) updates.push({ updateOne: { filter: { _id: creator._id, platform: "kick", handleKey: slug }, update: { $set: { name, avatarUrl, description: String(channel.channel_description || "").slice(0, 2000) } }, timestamps: false } });
  }
  if (updates.length) {
    try { await Creator.bulkWrite(updates, { ordered: false }); }
    catch (error) { console.error("Could not persist Kick creator details:", error.message); }
  }
}

async function getKickCreatorStatuses(creators) {
  const kick = creators.filter((creator) => creator.platform === "kick");
  const missing = kick.filter((creator) => (cache.get(String(creator._id))?.expiresAt || 0) <= Date.now() && !pending.has(String(creator._id)));
  if (missing.length && Date.now() >= retryAfter) {
    for (let offset = 0; offset < missing.length; offset += 50) {
      const batch = missing.slice(offset, offset + 50);
      const task = fetchBatch(batch).catch((error) => {
        const delay = Number(error.response?.headers?.["retry-after"]);
        retryAfter = Date.now() + (Number.isFinite(delay) && delay > 0 ? Math.min(delay * 1000, 60 * 60 * 1000) : 60 * 1000);
      }).finally(() => batch.forEach((creator) => pending.delete(String(creator._id))));
      batch.forEach((creator) => pending.set(String(creator._id), task));
    }
  }
  await Promise.all([...new Set(kick.map((creator) => pending.get(String(creator._id))).filter(Boolean))]);
  return Object.fromEntries(kick.map((creator) => {
    const result = cache.get(String(creator._id));
    return [String(creator._id), result && result.expiresAt > Date.now() ? { status: result.status, name: result.name, avatarUrl: result.avatarUrl, streamKey: result.streamKey } : { status: "unavailable" }];
  }));
}

module.exports = { getKickCreatorStatuses };
