const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Creator = require("../models/Creator");
const LiveStreamView = require("../models/LiveStreamView");
const twitch = require("../services/twitchCreatorStatus");
const kick = require("../services/kickCreatorStatus");

test("live counts are scoped to the current broadcast and old counts are cleared", async (t) => {
  const liveId = new mongoose.Types.ObjectId();
  const offlineId = new mongoose.Types.ObjectId();
  const creators = [{ _id: liveId, platform: "twitch", name: "Live", handle: "live" }, { _id: offlineId, platform: "kick", name: "Offline", handle: "offline" }];
  t.mock.method(Creator, "find", () => ({ sort: () => ({ lean: async () => creators }) }));
  t.mock.method(twitch, "getTwitchCreatorStatuses", async () => ({ [String(liveId)]: { status: "live", streamKey: "current-broadcast" } }));
  t.mock.method(kick, "getKickCreatorStatuses", async () => ({ [String(offlineId)]: { status: "offline" } }));
  let cleanup;
  t.mock.method(LiveStreamView, "bulkWrite", async (operations) => { cleanup = operations; });
  t.mock.method(LiveStreamView, "aggregate", async (pipeline) => {
    assert.equal(pipeline[0].$match.$or[0].streamKey, "current-broadcast");
    return [{ _id: { creator: liveId, streamKey: "current-broadcast" }, count: 3 }];
  });
  const { getLiveCreators } = require("../services/creatorLive");
  const streams = await getLiveCreators();
  assert.equal(streams.length, 1);
  assert.equal(streams[0].xplodeViews, 3);
  assert.deepEqual(cleanup[0].deleteMany.filter.streamKey, { $ne: "current-broadcast" });
  assert.equal(String(cleanup[1].deleteMany.filter.creator), String(offlineId));
});
