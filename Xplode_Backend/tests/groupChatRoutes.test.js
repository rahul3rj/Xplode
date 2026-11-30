const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const { userModel } = require("../models/user");
const router = require("../routes/chat");

const creator = new mongoose.Types.ObjectId().toString();
const friend = new mongoose.Types.ObjectId().toString();
const outsider = new mongoose.Types.ObjectId().toString();
const groupId = new mongoose.Types.ObjectId();
const handler = router.stack.find((layer) => layer.route?.path === "/groups" && layer.route.methods.post).route.stack[0].handle;
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test("group creation accepts friends and makes its creator admin", async (t) => {
  t.mock.method(userModel, "findById", () => ({ select: () => ({ lean: async () => ({ friends: [friend] }) }) }));
  let created;
  t.mock.method(Conversation, "create", async (data) => { created = data; return { _id: groupId, participants: data.participants }; });
  t.mock.method(Conversation, "findById", () => ({ populate: () => ({ lean: async () => ({ _id: groupId, participants: [{ _id: creator }, { _id: friend }] }) }) }));
  const res = response();
  await handler({ user: { id: creator }, body: { name: "  Squad  ", members: [friend] }, app: { get: () => null } }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(created.groupName, "Squad");
  assert.deepEqual(created.participants, [creator, friend]);
  assert.deepEqual(created.admins, [creator]);
});

test("group creation rejects users who are not friends", async (t) => {
  t.mock.method(userModel, "findById", () => ({ select: () => ({ lean: async () => ({ friends: [friend] }) }) }));
  const res = response();
  await handler({ user: { id: creator }, body: { name: "Squad", members: [outsider] }, app: { get: () => null } }, res);
  assert.equal(res.statusCode, 403);
});
