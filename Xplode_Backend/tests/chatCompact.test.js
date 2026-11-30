const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { userModel } = require("../models/user");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const friendsRouter = require("../routes/friends");
const chatRouter = require("../routes/chat");

function handler(router, path, method) {
  return router.stack.find(({ route }) => route?.path === path && route.methods[method]).route.stack.at(-1).handle;
}
function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; } };
}

test("compact friends exclude photo bytes and keep default response compatible", async (t) => {
  const id = new mongoose.Types.ObjectId();
  const friendId = new mongoose.Types.ObjectId();
  const populatedSelections = [];
  t.mock.method(userModel, "findById", () => ({
    select(fields) { assert.equal(fields, "friends"); return this; },
    populate(path, fields) { populatedSelections.push(fields); return this; },
    async lean() { return { friends: [{ _id: friendId, name: "Friend", profilePic: populatedSelections.at(-1).includes("profilePic") ? { data: Buffer.from("photo"), contentType: "image/png" } : null }] }; },
  }));
  const getFriends = handler(friendsRouter, "/", "get");
  const compact = response();
  await getFriends({ user: { id: String(id) }, query: { compact: "1" } }, compact);
  assert.equal(compact.data[0].avatarPath, `/community/feed/avatar/${friendId}`);
  assert.equal(compact.data[0].profilePic, null);
  const legacy = response();
  await getFriends({ user: { id: String(id) }, query: {} }, legacy);
  assert.equal(legacy.data[0].profilePic.data, Buffer.from("photo").toString("base64"));
  assert.equal(legacy.data[0].avatarPath, undefined);
});

test("compact conversations retain membership, unread counts, and group icons", async (t) => {
  const id = new mongoose.Types.ObjectId();
  const friendId = new mongoose.Types.ObjectId();
  const conversationId = new mongoose.Types.ObjectId();
  let selection;
  t.mock.method(Conversation, "find", () => ({
    populate(path, fields) { selection = fields; return this; },
    sort() { return this; },
    async lean() { return [{ _id: conversationId, kind: "group", groupIcon: { data: Buffer.from("icon"), contentType: "image/png" }, participants: [{ _id: friendId, name: "Friend", profilePic: selection.includes("profilePic") ? { data: Buffer.from("photo"), contentType: "image/png" } : null }] }]; },
  }));
  t.mock.method(Message, "aggregate", async () => [{ _id: conversationId, count: 2 }]);
  const getConversations = handler(chatRouter, "/conversations", "get");
  const compact = response();
  await getConversations({ user: { id: String(id) }, query: { compact: "1" } }, compact);
  assert.equal(compact.data[0].participants[0].avatarPath, `/community/feed/avatar/${friendId}`);
  assert.equal(compact.data[0].participants[0].profilePic, null);
  assert.equal(compact.data[0].groupIcon.data, Buffer.from("icon").toString("base64"));
  assert.equal(compact.data[0].unreadCount, 2);
  const legacy = response();
  await getConversations({ user: { id: String(id) }, query: {} }, legacy);
  assert.equal(legacy.data[0].participants[0].profilePic.data, Buffer.from("photo").toString("base64"));
  assert.equal(legacy.data[0].participants[0].avatarPath, undefined);
});

test("existing direct chats support compact participants without changing the default", async (t) => {
  const id = new mongoose.Types.ObjectId();
  const friendId = new mongoose.Types.ObjectId();
  const conversationId = new mongoose.Types.ObjectId();
  let selection;
  t.mock.method(Conversation, "findOne", async () => ({ _id: conversationId }));
  t.mock.method(Conversation, "findById", () => ({
    populate(path, fields) { selection = fields; return this; },
    async lean() { return { _id: conversationId, kind: "dm", participants: [{ _id: friendId, name: "Friend", profilePic: selection.includes("profilePic") ? { data: Buffer.from("photo"), contentType: "image/png" } : null }] }; },
  }));
  const openConversation = handler(chatRouter, "/conversation/:userId", "post");
  const compact = response();
  await openConversation({ user: { id: String(id) }, params: { userId: String(friendId) }, query: { compact: "1" } }, compact);
  assert.equal(compact.data.participants[0].avatarPath, `/community/feed/avatar/${friendId}`);
  assert.equal(compact.data.participants[0].profilePic, null);
  const legacy = response();
  await openConversation({ user: { id: String(id) }, params: { userId: String(friendId) }, query: {} }, legacy);
  assert.equal(legacy.data.participants[0].profilePic.data, Buffer.from("photo").toString("base64"));
  assert.equal(legacy.data.participants[0].avatarPath, undefined);
});
