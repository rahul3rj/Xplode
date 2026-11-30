const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const Creator = require("../models/Creator");
const { getKickCreatorStatuses } = require("../services/kickCreatorStatus");

test("Kick details and status are batched, cached, and saved", async (t) => {
  const oldId = process.env.KICK_CLIENT_ID, oldSecret = process.env.KICK_CLIENT_SECRET;
  process.env.KICK_CLIENT_ID = "test-id"; process.env.KICK_CLIENT_SECRET = "test-secret";
  t.after(() => { if (oldId === undefined) delete process.env.KICK_CLIENT_ID; else process.env.KICK_CLIENT_ID = oldId; if (oldSecret === undefined) delete process.env.KICK_CLIENT_SECRET; else process.env.KICK_CLIENT_SECRET = oldSecret; });
  t.mock.method(axios, "post", async () => ({ data: { access_token: "test-token", expires_in: 3600 } }));
  let calls = 0;
  t.mock.method(axios, "get", async (url) => { calls++; return { data: { data: url.endsWith("/channels") ? [{ slug: "one", broadcaster_user_id: 1, stream: { is_live: true, start_time: "2026-11-29T12:00:00Z" } }, { slug: "two", broadcaster_user_id: 2, stream: { is_live: false } }] : [{ user_id: 1, name: "One", profile_picture: "https://example.com/one.jpg" }, { user_id: 2, name: "Two" }] } }; });
  let saved;
  t.mock.method(Creator, "bulkWrite", async (updates) => { saved = updates; });
  const creators = [{ _id: "kick-one", platform: "kick", handle: "one", name: "one" }, { _id: "kick-two", platform: "kick", handle: "two", name: "two" }];
  const [first, simultaneous] = await Promise.all([getKickCreatorStatuses(creators), getKickCreatorStatuses(creators)]);
  assert.equal(first["kick-one"].status, "live");
  assert.equal(first["kick-one"].streamKey, "2026-11-29T12:00:00.000Z");
  assert.equal(first["kick-two"].status, "offline");
  assert.equal(simultaneous["kick-one"].avatarUrl, "https://example.com/one.jpg");
  assert.equal(saved.length, 2);
  await getKickCreatorStatuses(creators);
  assert.equal(calls, 2);
});

test("Kick errors report unavailable instead of offline", async (t) => {
  t.mock.method(axios, "get", async () => { throw new Error("network down"); });
  const result = await getKickCreatorStatuses([{ _id: "kick-unavailable", platform: "kick", handle: "unknown", name: "unknown" }]);
  assert.equal(result["kick-unavailable"].status, "unavailable");
});
