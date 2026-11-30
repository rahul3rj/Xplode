const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const Creator = require("../models/Creator");
const { getTwitchCreatorStatuses } = require("../services/twitchCreatorStatus");

test("Twitch details and status are batched, cached, and saved", async (t) => {
  const oldId = process.env.TWITCH_CLIENT_ID, oldSecret = process.env.TWITCH_CLIENT_SECRET;
  process.env.TWITCH_CLIENT_ID = "test-id"; process.env.TWITCH_CLIENT_SECRET = "test-secret";
  t.after(() => { if (oldId === undefined) delete process.env.TWITCH_CLIENT_ID; else process.env.TWITCH_CLIENT_ID = oldId; if (oldSecret === undefined) delete process.env.TWITCH_CLIENT_SECRET; else process.env.TWITCH_CLIENT_SECRET = oldSecret; });
  t.mock.method(axios, "post", async () => ({ data: { access_token: "test-token", expires_in: 3600 } }));
  let calls = 0;
  t.mock.method(axios, "get", async (url) => { calls++; return { data: { data: url.endsWith("/users") ? [{ login: "one", display_name: "One", profile_image_url: "https://example.com/one.jpg" }, { login: "two", display_name: "Two" }] : [{ user_login: "one", id: "broadcast-one" }] } }; });
  let saved;
  t.mock.method(Creator, "bulkWrite", async (updates) => { saved = updates; });
  const creators = [{ _id: "id-one", platform: "twitch", handle: "one", name: "one" }, { _id: "id-two", platform: "twitch", handle: "two", name: "two" }];
  const [first, simultaneous] = await Promise.all([getTwitchCreatorStatuses(creators), getTwitchCreatorStatuses(creators)]);
  assert.equal(first["id-one"].status, "live");
  assert.equal(first["id-one"].streamKey, "broadcast-one");
  assert.equal(first["id-two"].status, "offline");
  assert.equal(simultaneous["id-one"].avatarUrl, "https://example.com/one.jpg");
  assert.equal(saved.length, 2);
  await getTwitchCreatorStatuses(creators);
  assert.equal(calls, 2);
});

test("Twitch errors report unavailable instead of offline", async (t) => {
  t.mock.method(axios, "get", async () => { throw new Error("network down"); });
  const result = await getTwitchCreatorStatuses([{ _id: "unavailable-test", platform: "twitch", handle: "unknown", name: "unknown" }]);
  assert.equal(result["unavailable-test"].status, "unavailable");
});
