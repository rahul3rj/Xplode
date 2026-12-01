const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const passport = require("passport");
const jwt = require("jsonwebtoken");
const router = require("../routes/auth");
const Flow = require("../models/DesktopGoogleAuth");
const { userModel } = require("../models/user");
const helper = require("../services/desktopGoogleAuth");
const browserSecret = "a".repeat(43);
const cookiesFor = (state, secret = browserSecret) => ({ [`xplode_google_${helper.hash(state).slice(0, 24)}`]: secret });

function handler(path, method, index = -1) {
  const layers = router.stack.find(({ route }) => route?.path === path && route.methods[method]).route.stack;
  return layers.at(index).handle;
}
function response() {
  return { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this; }, set(key, value) { this.headers[key] = value; return this; }, json(value) { this.data = value; return this; }, send(value) { this.data = value; return this; }, cookie(name, value, options) { this.cookieValue = { name, value, options }; return this; }, clearCookie() { return this; }, redirect(code, url) { this.statusCode = code; this.location = url; return this; } };
}

test("a handoff is random, expires, and requires the launcher's verifier", () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const flow = helper.makeFlow(helper.hash(verifier), 1000);
  assert.match(flow.flowId, helper.FLOW_RE);
  assert.notEqual(flow.flowId, helper.makeFlow(helper.hash(verifier), 1000).flowId);
  assert.equal(flow.document.flowHash, helper.hash(flow.flowId));
  assert.equal(flow.document.expiresAt.getTime(), 1000 + helper.TTL_MS);
  assert.equal(helper.redeemFilter(flow.flowId, verifier).challenge, flow.document.challenge);
  assert.notEqual(helper.redeemFilter(flow.flowId, crypto.randomBytes(32).toString("base64url")).challenge, flow.document.challenge);
  assert.equal(helper.redeemFilter("invalid", verifier), null);
  assert.throws(() => helper.makeFlow("bad"));
});

test("Google handoff issues one token only to the holder of the verifier", async (t) => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const user = { _id: "0123456789abcdef01234567", email: "test@example.com", name: "Test" };
  let saved;
  t.mock.method(Flow, "create", async (doc) => { saved = { ...doc, status: "pending" }; });
  t.mock.method(Flow, "exists", async (filter) => saved && filter.flowHash === saved.flowHash && saved.status === filter.status && saved.expiresAt > filter.expiresAt.$gt);
  t.mock.method(Flow, "updateOne", async (filter, update) => {
    if (!saved || filter.flowHash !== saved.flowHash || filter.status !== saved.status || saved.expiresAt <= filter.expiresAt.$gt) return { modifiedCount: 0 };
    Object.assign(saved, update.$set); return { modifiedCount: 1 };
  });
  t.mock.method(Flow, "findOneAndUpdate", async (filter, update) => {
    if (!saved || filter.flowHash !== saved.flowHash || filter.challenge !== saved.challenge || filter.status !== saved.status || saved.expiresAt <= filter.expiresAt.$gt) return null;
    Object.assign(saved, update.$set); return saved;
  });
  t.mock.method(Flow, "findOne", (filter) => ({ select() { return this; }, async lean() {
    return saved && filter.flowHash === saved.flowHash && (!filter.browserHash || filter.browserHash === saved.browserHash) && (!filter.challenge || filter.challenge === saved.challenge) && (!filter.status || filter.status === saved.status) && saved.expiresAt > filter.expiresAt.$gt ? { status: saved.status, client: saved.client, returnOrigin: saved.returnOrigin } : null;
  } }));
  t.mock.method(userModel, "findById", async () => user);
  t.mock.method(passport, "authenticate", (_provider, _options, callback) => (_req, _res, _next) => callback(null, user));
  const oldKey = process.env.JWT_KEY;
  process.env.JWT_KEY = "test-only-key";
  t.after(() => { if (oldKey === undefined) delete process.env.JWT_KEY; else process.env.JWT_KEY = oldKey; });

  const start = response();
  await handler("/google/desktop/start", "post")({ body: { challenge: helper.hash(verifier) } }, start);
  const flowId = start.data.flowId;
  saved.browserHash = helper.hash(browserSecret);
  const poll = handler("/google/desktop/poll", "post");
  const wrong = response();
  await poll({ body: { flowId, verifier: crypto.randomBytes(32).toString("base64url") } }, wrong);
  assert.equal(wrong.statusCode, 400);
  const pending = response();
  await poll({ body: { flowId, verifier } }, pending);
  assert.equal(pending.data.status, "pending");

  const wrongBrowser = response();
  await handler("/google/callback", "get", 0)({ query: { state: flowId }, cookies: cookiesFor(flowId, "b".repeat(43)) }, wrongBrowser, () => {});
  assert.equal(wrongBrowser.location, "/api/auth/google/desktop/result?status=failed");
  assert.equal(saved.status, "pending");
  const browser = response();
  await handler("/google/callback", "get", 0)({ query: { state: flowId }, cookies: cookiesFor(flowId) }, browser, () => {});
  assert.equal(browser.location, "/api/auth/google/desktop/result?status=complete");
  assert.equal(browser.headers["Referrer-Policy"], "no-referrer");
  assert.doesNotMatch(browser.location, /eyJ|desktop_v1_/);
  const success = response();
  await poll({ body: { flowId, verifier } }, success);
  const decoded = jwt.verify(success.data.token, process.env.JWT_KEY);
  assert.equal(decoded.email, user.email);
  assert.equal(decoded.exp - decoded.iat, 30 * 24 * 60 * 60);
  const replay = response();
  await poll({ body: { flowId, verifier } }, replay);
  assert.equal(replay.statusCode, 400);
});

test("an expired browser handoff is rejected", async (t) => {
  t.mock.method(Flow, "findOne", () => ({ select() { return this; }, async lean() { return null; } }));
  const browser = response();
  const state = helper.makeFlow(helper.hash("verifier")).flowId;
  await handler("/google/callback", "get", 0)({ query: { state }, cookies: cookiesFor(state) }, browser, () => {});
  assert.equal(browser.location, "/api/auth/google/desktop/result?status=failed");
});

test("cancelling Google sign-in marks the handoff failed", async (t) => {
  let update;
  t.mock.method(Flow, "findOne", () => ({ select() { return this; }, async lean() { return { client: "desktop" }; } }));
  t.mock.method(Flow, "updateOne", async (filter, action) => { update = { filter, action }; return { modifiedCount: 1 }; });
  const state = helper.makeFlow(helper.hash("verifier")).flowId;
  const browser = response();
  await handler("/google/callback", "get", 0)({ query: { state, error: "access_denied" }, cookies: cookiesFor(state) }, browser, () => {});
  assert.equal(browser.location, "/api/auth/google/desktop/result?status=failed");
  assert.equal(update.filter.flowHash, helper.hash(state));
  assert.equal(update.action.$set.status, "failed");
});

test("a callback without its browser-bound state is rejected", async () => {
  const state = helper.makeFlow(helper.hash("verifier")).flowId;
  const browser = response();
  await handler("/google/callback", "get", 0)({ query: { state }, cookies: {} }, browser, () => {});
  assert.equal(browser.location, "/api/auth/google/desktop/result?status=failed");
});

test("authorization binds a fresh browser secret and cannot be claimed twice", async (t) => {
  const state = helper.makeFlow(helper.hash("verifier")).flowId;
  let claimed = false;
  t.mock.method(Flow, "updateOne", async (_filter, update) => {
    if (claimed) return { modifiedCount: 0 };
    claimed = update.$set.browserHash;
    return { modifiedCount: 1 };
  });
  t.mock.method(passport, "authenticate", () => (_req, res) => { res.sentToGoogle = true; });
  const authorize = handler("/google/desktop/authorize", "get");
  const first = response();
  await authorize({ query: { state }, cookies: {} }, first, () => {});
  assert.equal(first.sentToGoogle, true);
  assert.equal(first.cookieValue.options.httpOnly, true);
  assert.notEqual(first.cookieValue.value, state);
  assert.equal(claimed, helper.hash(first.cookieValue.value));
  const stolen = response();
  await authorize({ query: { state }, cookies: {} }, stolen, () => {});
  assert.equal(stolen.location, "/api/auth/google/desktop/result?status=failed");
});

test("the result page has restrictive headers and no callback credentials", () => {
  const browser = response();
  handler("/google/desktop/result", "get")({ query: { status: "complete" } }, browser);
  assert.match(browser.data, /return to Xplode/);
  assert.equal(browser.headers["Cache-Control"], "no-store");
  assert.equal(browser.headers["Referrer-Policy"], "no-referrer");
  assert.match(browser.headers["Content-Security-Policy"], /default-src 'none'/);
});

test("legacy Google start no longer redirects with a bearer token", () => {
  const result = response();
  handler("/google", "get")({}, result);
  assert.match(result.location, /\/login\?google=failed$/);
  assert.doesNotMatch(result.location, /token=/);
});

test("web sign-in binds the return origin and never puts a token in the redirect", async (t) => {
  const oldOrigin = process.env.CLIENT_ORIGIN;
  process.env.CLIENT_ORIGIN = "https://xplode.example,https://preview.example";
  t.after(() => { if (oldOrigin === undefined) delete process.env.CLIENT_ORIGIN; else process.env.CLIENT_ORIGIN = oldOrigin; });
  let saved;
  t.mock.method(Flow, "create", async (doc) => { saved = doc; });
  const start = handler("/google/desktop/start", "post");
  const denied = response();
  await start({ body: { challenge: helper.hash("verifier"), client: "web" }, get: () => "https://attacker.example" }, denied);
  assert.equal(denied.statusCode, 400);
  const accepted = response();
  await start({ body: { challenge: helper.hash("verifier"), client: "web" }, get: () => "https://preview.example" }, accepted);
  assert.equal(saved.returnOrigin, "https://preview.example");
  const state = accepted.data.flowId;
  t.mock.method(Flow, "findOne", () => ({ select() { return this; }, async lean() { return { client: "web", returnOrigin: saved.returnOrigin }; } }));
  t.mock.method(Flow, "updateOne", async () => ({ modifiedCount: 1 }));
  t.mock.method(passport, "authenticate", (_provider, _options, callback) => (_req, _res, _next) => callback(null, { _id: "0123456789abcdef01234567" }));
  const result = response();
  await handler("/google/callback", "get", 0)({ query: { state }, cookies: cookiesFor(state) }, result, () => {});
  assert.equal(result.location, "https://preview.example/login?google=complete");
  assert.doesNotMatch(result.location, /token=|code=|state=/);
});
