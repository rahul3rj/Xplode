const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");

function createStoreData(storage) {
  const listeners = {};
  const calls = [];
  const window = { localStorage: storage, addEventListener(name, fn) { listeners[name] = fn; } };
  const axios = { get(url, options) {
    return new Promise((resolve, reject) => calls.push({ url, options, resolve, reject }));
  } };
  const source = fs.readFileSync(path.join(__dirname, "../src/utils/storeData.js"), "utf8");
  const { code } = transformSync(source, { format: "cjs", loader: "js" });
  const module = { exports: {} };
  new Function("require", "module", "exports", "window", code)(
    (name) => { if (name === "./axios") return { default: axios, __esModule: true }; throw new Error(name); },
    module, module.exports, window,
  );
  return { ...module.exports, calls, invalidate: () => listeners["xplode:catalog-updated"]() };
}

test("Store and Library share pending home requests and revalidate cached data", async () => {
  const data = createStoreData();
  const first = data.fetchStoreData("home");
  assert.equal(data.fetchStoreData("home"), first);
  assert.equal(data.calls.length, 1);
  assert.equal(data.calls[0].options.params.compact, 1);
  data.calls[0].resolve({ data: [{ steam_appid: 1 }] });
  assert.deepEqual(await first, [{ steam_appid: 1 }]);
  assert.deepEqual(data.readStoreData("home"), [{ steam_appid: 1 }]);
  const refresh = data.fetchStoreData("home");
  data.calls[1].reject(new Error("offline"));
  await assert.rejects(refresh);
  assert.deepEqual(data.readStoreData("home"), [{ steam_appid: 1 }]);
});

test("hero cache survives reload, expires, and is cleared on catalog changes", async (t) => {
  let now = 100000;
  t.mock.method(Date, "now", () => now);
  const values = new Map();
  const storage = { getItem(key) { return values.get(key) || null; }, setItem(key, value) { values.set(key, value); }, removeItem(key) { values.delete(key); } };
  const first = createStoreData(storage);
  const request = first.fetchStoreData("home");
  first.calls[0].resolve({ data: [{ steam_appid: 1, category: "sliders", name: "Featured", description: "Game" }, { steam_appid: 2, category: "popular" }] });
  await request;
  const reloaded = createStoreData(storage);
  assert.deepEqual(reloaded.readStoreData("hero").map((game) => game.steam_appid), [1]);
  now += 24 * 60 * 60 * 1000 + 1;
  assert.equal(reloaded.readStoreData("hero"), null);
  now -= 24 * 60 * 60 * 1000 + 1;
  reloaded.invalidate();
  assert.equal(createStoreData(storage).readStoreData("hero"), null);
});

test("a late hero request cannot replace newer full catalog data", async () => {
  const values = new Map();
  const storage = { getItem(key) { return values.get(key) || null; }, setItem(key, value) { values.set(key, value); }, removeItem(key) { values.delete(key); } };
  const data = createStoreData(storage);
  const hero = data.fetchStoreData("hero");
  const home = data.fetchStoreData("home");
  assert.match(data.calls[0].url, /games\/home\/hero$/);
  data.calls[1].resolve({ data: [{ steam_appid: 2, category: "sliders", name: "New" }] });
  await home;
  data.calls[0].resolve({ data: [{ steam_appid: 1, category: "sliders", name: "Old" }] });
  await hero;
  assert.equal(data.readStoreData("hero")[0].name, "New");
  assert.equal(createStoreData(storage).readStoreData("hero")[0].name, "New");
});

test("catalog invalidation prevents older requests from overwriting fresh data", async () => {
  const data = createStoreData();
  const old = data.fetchStoreData("sections");
  data.invalidate();
  const fresh = data.fetchStoreData("sections");
  assert.equal(data.calls.length, 2);
  data.calls[1].resolve({ data: { sections: [{ id: "new" }] } });
  await fresh;
  data.calls[0].resolve({ data: { sections: [{ id: "old" }] } });
  await old;
  assert.deepEqual(data.readStoreData("sections"), [{ id: "new" }]);
});

test("early trending and stale section snapshots use separate requests", async () => {
  const data = createStoreData();
  const trending = data.fetchStoreData("trending");
  const sections = data.fetchStoreData("sections");
  assert.match(data.calls[0].url, /store-sections\/trending$/);
  data.calls[0].resolve({ data: { sections: [{ id: "trending", games: [{ steam_appid: 1 }] }] } });
  assert.equal((await trending)[0].id, "trending");
  data.calls[1].resolve({ data: { sections: [{ id: "new" }], refreshing: true } });
  await sections;
  assert.equal(data.storeDataIsRefreshing("sections"), true);
  const refresh = data.fetchStoreData("sections");
  data.calls[2].resolve({ data: { sections: [{ id: "new" }], refreshing: false } });
  await refresh;
  assert.equal(data.storeDataIsRefreshing("sections"), false);
});

test("individual rows have independent requests and cached results", async () => {
  const data = createStoreData();
  const action = data.fetchStoreData("row:action");
  const rpg = data.fetchStoreData("row:rpg");
  assert.match(data.calls[0].url, /store-sections\/row\/action$/);
  assert.match(data.calls[1].url, /store-sections\/row\/rpg$/);
  data.calls[1].resolve({ data: { sections: [{ id: "rpg" }] } });
  assert.equal((await rpg)[0].id, "rpg");
  assert.equal(data.readStoreData("row:action"), null);
  data.calls[0].resolve({ data: { sections: [{ id: "action" }] } });
  assert.equal((await action)[0].id, "action");
});
