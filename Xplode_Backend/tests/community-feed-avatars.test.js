const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const sharp = require("sharp");
const { userModel } = require("../models/user");
const router = require("../routes/community");

test("feed avatars share thumbnail generation and reject an outdated photo", async (t) => {
  const id = new mongoose.Types.ObjectId();
  const original = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#737373" } }).png().toBuffer();
  const updatedAt = new Date("2026-11-29T00:00:00Z");
  let thumbnail = null;
  let originalReads = 0;
  let writes = 0;
  let match = true;

  t.mock.method(userModel, "findById", () => ({
    async select(fields) {
      if (fields === "profilePicThumbnail") return { profilePicThumbnail: thumbnail };
      originalReads += 1;
      return { _id: id, updatedAt, profilePic: { data: original, contentType: "image/png" } };
    },
  }));
  t.mock.method(userModel, "updateOne", async (filter, update, options) => {
    assert.equal(String(filter._id), String(id));
    assert.equal(filter.updatedAt, updatedAt);
    assert.equal(options.timestamps, false);
    writes += 1;
    if (match) thumbnail = update.$set.profilePicThumbnail;
    return { matchedCount: match ? 1 : 0 };
  });

  const handler = router.stack.find(({ route }) => route?.path === "/feed/avatar/:userId").route.stack[0].handle;
  function response() {
    return {
      code: 200,
      set() { return this; },
      type(value) { this.contentType = value; return this; },
      send(value) { this.body = value; return this; },
      sendStatus(code) { this.code = code; return this; },
    };
  }
  const first = response();
  const second = response();
  await Promise.all([handler({ params: { userId: String(id) } }, first), handler({ params: { userId: String(id) } }, second)]);
  assert.equal(originalReads, 1);
  assert.equal(writes, 1);
  assert.equal(first.contentType, "image/webp");
  assert.deepEqual(first.body, second.body);
  assert.equal((await sharp(first.body).metadata()).width, 128);

  const cached = response();
  await handler({ params: { userId: String(id) } }, cached);
  assert.equal(originalReads, 1);
  assert.deepEqual(cached.body, first.body);

  thumbnail = null;
  match = false;
  const changedDuringGeneration = response();
  await handler({ params: { userId: String(id) } }, changedDuringGeneration);
  assert.equal(changedDuringGeneration.code, 404);
});
