const test = require("node:test");
const assert = require("node:assert/strict");
const router = require("../routes/indexRoute");

test("health endpoint responds without caching or database access", () => {
  const route = router.stack.find((layer) => layer.route?.path === "/health" && layer.route.methods.get);
  assert.ok(route);
  const res = {
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  route.route.stack[0].handle({}, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.deepEqual(res.body, { status: "ok" });
});
