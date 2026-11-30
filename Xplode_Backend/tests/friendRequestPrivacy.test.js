const test = require("node:test");
const assert = require("node:assert/strict");
const { userModel } = require("../models/user");
const router = require("../routes/friends");

test("users who disable friend requests cannot receive a new request", async (t) => {
  const handler = router.stack.find((layer) => layer.route?.path === "/request/:userId").route.stack.at(-1).handle;
  const me = { friends: [], friendRequests: { sent: [], received: [] } };
  t.mock.method(userModel, "findById", async (id) => id === "me" ? me : { allowFriendRequests: false });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ params: { userId: "target" }, user: { id: "me" } }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.message, "This user is not accepting friend requests.");
});
