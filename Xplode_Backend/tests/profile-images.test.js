const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { userModel } = require("../models/user");
const router = require("../routes/profile");

test("profile edits can reset either image or both while preserving uploads and other fields", async (t) => {
  const id = new mongoose.Types.ObjectId();
  const edit = router.stack.find(({ route }) => route?.path === "/edit").route.stack.at(-1).handle;
  const updates = [];
  t.mock.method(userModel.collection, "findOneAndUpdate", async (filter, update) => {
    assert.equal(String(filter._id), String(id));
    updates.push(update);
    return { _id: id, name: "Player" };
  });

  async function save(body, files) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; } };
    await edit({ user: { id: String(id) }, body: { name: "Player", ...body }, files }, res);
    assert.equal(res.code, 200);
    assert.equal(res.data.success, true);
    return updates.at(-1);
  }

  const photo = await save({ removeProfilePic: "true", about: "Updated bio" });
  assert.deepEqual(photo.$unset, { profilePic: "", profilePicThumbnail: "" });
  assert.equal(photo.$set.about, "Updated bio");
  assert.deepEqual((await save({ removeBannerPic: "true" })).$unset, { bannerPic: "" });
  assert.deepEqual((await save({ removeProfilePic: "true", removeBannerPic: "true" })).$unset, { profilePic: "", profilePicThumbnail: "", bannerPic: "" });

  const replaced = await save({ removeProfilePic: "true", removeBannerPic: "true" }, {
    profilePic: [{ buffer: Buffer.from("photo"), mimetype: "image/png" }],
  });
  assert.deepEqual(replaced.$unset, { profilePicThumbnail: "", bannerPic: "" });
  assert.equal(replaced.$set.profilePic.contentType, "image/png");
  assert.equal((await save({ removeProfilePic: "false" })).$unset, undefined);
});
