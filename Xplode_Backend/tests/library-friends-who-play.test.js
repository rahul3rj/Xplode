const test = require("node:test");
const assert = require("node:assert/strict");
const { userModel } = require("../models/user");
const library = require("../models/librarys");
const router = require("../routes/library");

const handler = router.stack.find((layer) => layer.route?.path === "/friends-who-play/:steamAppId").route.stack.at(-1).handle;
const response = () => ({ status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });

test("only friends with a self-recorded play request are returned, newest first", async (t) => {
  const friends = [{ _id: "a", name: "A" }, { _id: "b", name: "B" }, { _id: "c", name: "C" }];
  t.mock.method(userModel, "findById", () => ({ populate() { return this; }, async lean() { return { friends }; } }));
  t.mock.method(library, "find", (filter) => {
    assert.deepEqual(filter.user.$in, ["a", "b", "c"]);
    assert.equal(filter.steam_appid, 42);
    assert.deepEqual(filter.lastSelfLaunchAt, { $ne: null });
    return { async lean() { return [
      { user: "a", lastSelfLaunchAt: new Date("2026-01-01") },
      { user: "b", lastSelfLaunchAt: new Date("2026-02-01") },
      { user: "c", lastPlayed: new Date("2026-03-01"), lastSelfLaunchAt: null },
      { user: "not-a-friend", lastSelfLaunchAt: new Date("2026-04-01") },
    ]; } };
  });
  const res = response();
  await handler({ user: { id: "user" }, params: { steamAppId: "42" } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.map((person) => person.name), ["B", "A"]);
});

test("an empty friends list stays empty without inventing people", async (t) => {
  t.mock.method(userModel, "findById", () => ({ populate() { return this; }, async lean() { return { friends: [] }; } }));
  t.mock.method(library, "find", () => assert.fail("No library lookup needed"));
  const res = response();
  await handler({ user: { id: "user" }, params: { steamAppId: "42" } }, res);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body, []);
});

test("invalid game IDs are rejected before querying", async (t) => {
  t.mock.method(userModel, "findById", () => assert.fail("Invalid ID must not be queried"));
  const res = response();
  await handler({ user: { id: "user" }, params: { steamAppId: "42oops" } }, res);
  assert.equal(res.code, 400);
});

test("a play request records only the requesting user's launch", async (t) => {
  const playHandler = router.stack.find((layer) => layer.route?.path === "/play/:steamAppId").route.stack.at(-1).handle;
  let calls = 0;
  t.mock.method(library, "findOneAndUpdate", async (filter, update) => {
    calls += 1;
    assert.equal(filter.user, "user");
    assert.ok(update.$set.lastSelfLaunchAt instanceof Date);
    assert.equal(update.$set.lastSelfLaunchAt, update.$set.lastPlayed);
    return { steam_appid: 42 };
  });
  t.mock.method(userModel, "findByIdAndUpdate", async (id) => { assert.equal(id, "user"); return {}; });
  const emitted = [];
  const res = response();
  await playHandler({ user: { id: "user" }, params: { steamAppId: "42" }, body: {}, app: { get: () => ({ emit: (...args) => emitted.push(args) }) } }, res);
  assert.equal(res.code, 200);
  assert.equal(calls, 1);
  assert.equal(emitted[0][0], "gamePlayed");
  assert.equal(emitted[0][1].userId, "user");
  assert.equal(emitted[0][1].friendId, undefined);
});

test("a finished desktop game records its end without marking the player in-game", async (t) => {
  const playHandler = router.stack.find((layer) => layer.route?.path === "/play/:steamAppId").route.stack.at(-1).handle;
  const endedAt = new Date(Date.now() - 5000);
  t.mock.method(library, "findOneAndUpdate", async (filter, update) => {
    assert.equal(filter.user, "user");
    assert.equal(update.$max.lastPlayed.getTime(), endedAt.getTime());
    assert.equal(update.$max.lastSelfLaunchAt.getTime(), endedAt.getTime());
    return { steam_appid: 42, lastPlayed: endedAt };
  });
  t.mock.method(userModel, "findByIdAndUpdate", () => assert.fail("A finished session must not set in-game status"));
  const emitted = [];
  const res = response();
  await playHandler({ user: { id: "user" }, params: { steamAppId: "42" }, body: { finished: true, finishedAt: endedAt.toISOString() }, app: { get: () => ({ emit: (...args) => emitted.push(args) }) } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.lastPlayed, endedAt);
  assert.equal(emitted[0][1].lastPlayed, endedAt);
});
