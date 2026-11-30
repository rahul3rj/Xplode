import test from "node:test";
import assert from "node:assert/strict";
import { getAuthToken, safeLoginDestination, tokenPayload } from "../src/utils/auth.js";

const makeToken = (payload) => `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;

test("only current, well-formed sessions are treated as signed in", (t) => {
  let value = null;
  const oldStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => value };
  t.after(() => { if (oldStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = oldStorage; });
  assert.equal(getAuthToken(), null);
  value = "broken-token";
  assert.equal(getAuthToken(), null);
  value = makeToken({ id: "user-1", exp: Math.floor(Date.now() / 1000) - 1 });
  assert.equal(getAuthToken(), null);
  value = makeToken({ id: "user-1", nbf: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(getAuthToken(), null);
  value = makeToken({ id: "user-1", exp: Math.floor(Date.now() / 1000) + 60 });
  assert.equal(getAuthToken(), value);
  assert.equal(tokenPayload(value).id, "user-1");
});

test("login returns to local protected pages and rejects external destinations", () => {
  assert.equal(safeLoginDestination("/game/123?tab=reviews"), "/game/123?tab=reviews");
  for (const value of [undefined, "https://example.com", "//example.com", "/\\example.com", "/login"]) {
    assert.equal(safeLoginDestination(value), "/store");
  }
});
