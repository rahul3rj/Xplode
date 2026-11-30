import test from "node:test";
import assert from "node:assert/strict";
import { liveNowNeighbors, readLiveNowStreams, reconcileLiveNowStreams, rememberLiveNowStreams } from "../src/utils/liveNowStreams.js";

const kick = { id: "creator-kick", creator: "Kick creator", platform: "kick" };
const twitchA = { id: "creator-a", creator: "Creator A", platform: "twitch" };
const twitchB = { id: "creator-b", creator: "Creator B", platform: "twitch" };

test("navigation follows the Live Now order and stops at each end", () => {
  const list = rememberLiveNowStreams([kick, twitchB, twitchA]);
  assert.deepEqual(liveNowNeighbors(list, kick.id), { previous: null, next: twitchB });
  assert.deepEqual(liveNowNeighbors(list, twitchB.id), { previous: kick, next: twitchA });
  assert.deepEqual(liveNowNeighbors(list, twitchA.id), { previous: twitchB, next: null });
  assert.deepEqual(liveNowNeighbors(list, "offline-creator"), { previous: null, next: kick });
  assert.deepEqual(liveNowNeighbors([], "offline-creator"), { previous: null, next: null });
});

test("refresh removes ended streams and keeps the displayed order", () => {
  const latest = [{ ...twitchA, creator: "Updated A" }, { id: "creator-new", platform: "twitch" }, kick];
  const updated = reconcileLiveNowStreams([kick, twitchB, twitchA], latest);
  assert.deepEqual(updated.map((stream) => stream.id), [kick.id, twitchA.id, "creator-new"]);
  assert.equal(updated[1].creator, "Updated A");
  assert.deepEqual(reconcileLiveNowStreams(updated, []), []);
});

test("only supported live channels are remembered and Kick is featured first", () => {
  const list = rememberLiveNowStreams([twitchA, twitchA, { id: "demo", platform: "youtube" }, kick]);
  assert.deepEqual(list.map((stream) => stream.id), [twitchA.id, kick.id]);
  assert.equal(readLiveNowStreams(), list);
  assert.deepEqual(reconcileLiveNowStreams([], [twitchA, kick, twitchB]).map((stream) => stream.id), [kick.id, twitchA.id, twitchB.id]);
});
