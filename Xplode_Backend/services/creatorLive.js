const Creator = require("../models/Creator");
const { getTwitchCreatorStatuses } = require("./twitchCreatorStatus");
const { getKickCreatorStatuses } = require("./kickCreatorStatus");
const LiveStreamView = require("../models/LiveStreamView");
const TTL = 5 * 60 * 1000;
let current = [];
let lastCheck = 0;
let inflight = null;

const streamFor = (creator, data) => ({ id: `creator-${creator._id}`, creatorId: String(creator._id), platform: creator.platform, channel: creator.handle, creator: creator.name, avatarUrl: creator.avatarUrl, ...data });

async function refresh() {
  const creators = await Creator.find().sort({ updatedAt: -1 }).lean();
  const results = [];
  const twitch = creators.filter((c) => c.platform === "twitch");
  const kick = creators.filter((c) => c.platform === "kick");
  const twitchBatches = [];
  for (let offset = 0; offset < twitch.length; offset += 100) twitchBatches.push(twitch.slice(offset, offset + 100));
  const [twitchResults, kickStatuses] = await Promise.all([Promise.all(twitchBatches.map(getTwitchCreatorStatuses)), getKickCreatorStatuses(kick)]);
  const twitchStatuses = Object.assign({}, ...twitchResults);
  const cleanup = [];
  for (const c of creators) {
    const details = (c.platform === "twitch" ? twitchStatuses : c.platform === "kick" ? kickStatuses : {})[String(c._id)];
    if (details?.status === "offline") cleanup.push({ deleteMany: { filter: { creator: c._id } } });
    if (details?.status === "live") {
      if (details.streamKey) cleanup.push({ deleteMany: { filter: { creator: c._id, streamKey: { $ne: details.streamKey } } } });
      results.push(streamFor(c, { creator: details.name || c.name, avatarUrl: details.avatarUrl || c.avatarUrl, title: `${details.name || c.name} is live`, game: c.platform === "twitch" ? "Twitch" : "Kick", streamKey: details.streamKey || null }));
    }
  }
  if (cleanup.length) await LiveStreamView.bulkWrite(cleanup, { ordered: false });
  current = results; lastCheck = Date.now();
  return current;
}

async function getLiveCreators() {
  if (Date.now() - lastCheck >= TTL) {
    if (!inflight) inflight = refresh().finally(() => { inflight = null; });
    await inflight;
  }
  const keys = current.filter((stream) => stream.streamKey).map((stream) => ({ creator: stream.creatorId, streamKey: stream.streamKey }));
  if (!keys.length) return current.map((stream) => ({ ...stream, xplodeViews: 0 }));
  const mongoose = require("mongoose");
  const counts = await LiveStreamView.aggregate([{ $match: { $or: keys.map((key) => ({ creator: new mongoose.Types.ObjectId(key.creator), streamKey: key.streamKey })) } }, { $group: { _id: { creator: "$creator", streamKey: "$streamKey" }, count: { $sum: 1 } } }]);
  const byStream = new Map(counts.map((entry) => [`${entry._id.creator}:${entry._id.streamKey}`, entry.count]));
  return current.map((stream) => ({ ...stream, xplodeViews: byStream.get(`${stream.creatorId}:${stream.streamKey}`) || 0 }));
}
module.exports = { getLiveCreators };
