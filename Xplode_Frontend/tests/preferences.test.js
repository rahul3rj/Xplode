import { test } from "node:test";
import assert from "node:assert/strict";
import { readPreferences, savePreferences } from "../src/utils/preferences.js";

test("device preferences preserve defaults and persist changes", () => {
  const data = new Map();
  globalThis.localStorage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  globalThis.document = { documentElement: { dataset: {} } };
  globalThis.window = { dispatchEvent() {} };
  globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init.detail; } };
  assert.equal(readPreferences().streamAutoplay, true);
  savePreferences({ streamAutoplay: false, feedSort: "popular", reduceMotion: true });
  assert.equal(readPreferences().streamAutoplay, false);
  assert.equal(readPreferences().feedSort, "popular");
  assert.equal(readPreferences().notifyMessages, true);
  assert.equal(document.documentElement.dataset.reduceMotion, "true");
});
