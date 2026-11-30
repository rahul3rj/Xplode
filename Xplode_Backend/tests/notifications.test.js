const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const Notification = require("../models/notification");
const router = require("../routes/notifications");

function response() {
  return { code: 200, body: null, done: false, status(value) { this.code = value; return this; }, json(value) { this.body = value; this.done = true; return this; } };
}

async function invoke(method, path, req) {
  const res = response();
  const middleware = router.stack.find((layer) => !layer.route);
  let authorized = false;
  middleware.handle(req, res, () => { authorized = true; });
  if (!authorized) return res;
  const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
  await route.route.stack[0].handle(req, res);
  return res;
}

test("notification inbox and read actions are scoped to the signed-in user", async (t) => {
  const previousKey = process.env.JWT_KEY;
  process.env.JWT_KEY = "notification-test-key";
  const user = "111111111111111111111111";
  const token = jwt.sign({ id: user }, process.env.JWT_KEY);
  const original = { find: Notification.find, countDocuments: Notification.countDocuments, findOneAndUpdate: Notification.findOneAndUpdate };
  t.after(() => { Object.assign(Notification, original); if (previousKey === undefined) delete process.env.JWT_KEY; else process.env.JWT_KEY = previousKey; });
  let listFilter;
  let countFilter;
  let readFilter;
  Notification.find = (filter) => { listFilter = filter; return { sort() { return this; }, limit() { return this; }, select() { return this; }, async lean() { return []; } }; };
  Notification.countDocuments = async (filter) => { countFilter = filter; return 0; };
  Notification.findOneAndUpdate = (filter) => { readFilter = filter; return { select() { return this; }, async lean() { return null; } }; };
  const unauthenticated = await invoke("get", "/", { headers: {} });
  assert.equal(unauthenticated.code, 403);
  const inbox = await invoke("get", "/", { headers: { authorization: `Bearer ${token}` } });
  assert.equal(inbox.code, 200);
  assert.equal(inbox.body.unreadCount, 0);
  assert.equal(listFilter.recipient, user);
  assert.deepEqual(listFilter.type.$in, ["creator_live", "chat_message", "voice_call"]);
  assert.equal(countFilter.recipient, user);
  assert.equal(countFilter.readAt, null);
  const read = await invoke("post", "/:id/read", { headers: { authorization: `Bearer ${token}` }, params: { id: "222222222222222222222222" } });
  assert.equal(read.code, 404);
  assert.equal(readFilter.recipient, user);
  assert.equal(readFilter._id, "222222222222222222222222");
});
