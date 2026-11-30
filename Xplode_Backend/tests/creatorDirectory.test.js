const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { parseCreatorUrl, creatorFromUrl, resolveCreator } = require("../services/creatorDirectory");
const Creator = require("../models/Creator");
const creatorRouter = require("../routes/creators");

test("accepts supported channel links and normalizes handles", () => {
  assert.deepEqual(parseCreatorUrl("https://www.twitch.tv/MissMikkaa"), { platform: "twitch", identifier: "missmikkaa", kind: "handle" });
  assert.deepEqual(parseCreatorUrl("https://www.youtube.com/@IShowSpeed"), { platform: "youtube", identifier: "ishowspeed", kind: "handle" });
  assert.deepEqual(parseCreatorUrl("https://kick.com/xqc"), { platform: "kick", identifier: "xqc", kind: "handle" });
  assert.deepEqual(parseCreatorUrl("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"), { platform: "youtube", identifier: "UCabcdefghijklmnopqrstuv", kind: "id" });
});

test("coalesces simultaneous validation and caches valid creator details", async (t) => {
  const original = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = "test-only";
  t.after(() => { if (original === undefined) delete process.env.YOUTUBE_API_KEY; else process.env.YOUTUBE_API_KEY = original; });
  let calls = 0;
  t.mock.method(axios, "get", async () => { calls++; return { data: { items: [{ id: "UC1234567890123456789012", snippet: { title: "Sample", customUrl: "@sample", thumbnails: {} } }] } }; });
  const [a, b] = await Promise.all([resolveCreator("https://youtube.com/@sample"), resolveCreator("https://youtube.com/@sample")]);
  assert.equal(calls, 1);
  assert.equal(a.platformId, b.platformId);
  await resolveCreator("https://youtube.com/@sample");
  assert.equal(calls, 1);
});

test("rejects links that are not supported creator profiles", () => {
  for (const url of ["https://twitch.tv.evil.example/creator", "http://twitch.tv/creator", "https://twitch.tv/creator/videos", "https://youtube.com/watch?v=123", "https://youtube.com/@name/shorts", "https://kick.com/search", "https://127.0.0.1/channel"]) {
    assert.throws(() => parseCreatorUrl(url), { status: 400 });
  }
});

test("submitting a valid channel creates a directory entry without provider credentials", async (t) => {
  const handler = creatorRouter.stack.find((layer) => layer.route?.path === "/" && layer.route.methods.post).route.stack.at(-1).handle;
  const expected = creatorFromUrl("https://www.twitch.tv/missmikkaa");
  t.mock.method(Creator, "findOne", () => ({ lean: async () => null }));
  t.mock.method(Creator, "findOneAndUpdate", (query, update) => ({ lean: async () => ({ _id: "entry", ...update.$setOnInsert }) }));
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ body: { url: "https://www.twitch.tv/missmikkaa" }, user: { id: "submitter" } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.creator.platformId, expected.platformId);
  assert.equal(res.body.creator.profileUrl, "https://www.twitch.tv/missmikkaa");
  assert.equal(res.body.creator.name, "missmikkaa");
});
