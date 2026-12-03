const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../models/launcherInstalls");
const router = require("../routes/library");

function handler(path) {
  return router.stack.find(layer => layer.route?.path === path).route.stack.at(-1).handle;
}

test("the web library keeps a game installed if either launcher still has it", async t => {
  t.mock.method(model, "find", filter => {
    assert.deepEqual(filter, { user: "owner" });
    return { select: () => ({ lean: async () => [
      { installed: [], reported: [42, 99] },
      { installed: [42], reported: [42] },
    ] }) };
  });
  const res = { set() { return this; }, json(body) { this.body = body; } };
  await handler("/installations")({ user: { id: "owner" } }, res);
  assert.deepEqual(res.body, { installed: [42], reported: [42, 99] });
});

test("removing the last launch option replaces only the current device's list", async t => {
  const device = "aada7420-ba1e-4b00-bf5d-ed74b82b4377";
  t.mock.method(model, "updateOne", async (filter, update) => {
    assert.deepEqual(filter, { user: "owner", device });
    assert.deepEqual(update.$set.installed, []);
    assert.ok(update.$addToSet.reported);
    return { modifiedCount: 1 };
  });
  const req = { params: { device }, user: { id: "owner" }, body: { installed: [], reported: [] }, app: { get: () => null } };
  const res = { sendStatus(code) { this.code = code; } };
  await handler("/installations/:device")(req, res);
  assert.equal(res.code, 204);
});
