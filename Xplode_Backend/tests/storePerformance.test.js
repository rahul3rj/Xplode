const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), "xplode-store-test-"));
process.env.STORE_SECTIONS_CACHE_FILE = path.join(snapshotDir, "sections.json");
process.on("exit", () => fs.rmSync(snapshotDir, { recursive: true, force: true }));
const HomeGame = require("../models/HomeGames");
const SearchGames = require("../models/SearchGames");
const GameView = require("../models/GameView");
const router = require("../routes/games");

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}
function handler(path) {
  return router.stack.find((layer) => layer.route?.path === path).route.stack[0].handle;
}

test("Store sections share concurrent queries and refresh after the cache expires", async (t) => {
  let clock = 100000;
  t.mock.method(Date, "now", () => clock);
  let homeCalls = 0;
  let unblock;
  const gate = new Promise((resolve) => { unblock = resolve; });
  t.mock.method(HomeGame, "find", () => ({
    select() { return this; },
    async lean() { homeCalls += 1; await gate; return [{ steam_appid: 42, name: "Game", genres: ["Action"] }]; },
  }));
  t.mock.method(SearchGames, "find", () => ({ select() { return this; }, async lean() { return []; } }));
  t.mock.method(GameView, "find", () => ({ select() { return this; }, async lean() { return []; } }));

  const getSections = handler("/store-sections");
  const first = response();
  const second = response();
  const pending = [getSections({}, first), getSections({}, second)];
  assert.equal(homeCalls, 1);
  unblock();
  await Promise.all(pending);
  assert.deepEqual(first.body, second.body);
  assert.equal(first.body.sections[0].games[0].steam_appid, 42);

  await getSections({}, response());
  assert.equal(homeCalls, 1);
  clock += 30001;
  const stale = response();
  await getSections({}, stale);
  assert.equal(stale.body.refreshing, true);
  assert.equal(stale.body.sections[0].games[0].steam_appid, 42);
  assert.equal(homeCalls, 2);
  let snapshot;
  for (let i = 0; i < 100; i++) {
    if (fs.existsSync(process.env.STORE_SECTIONS_CACHE_FILE)) snapshot = JSON.parse(fs.readFileSync(process.env.STORE_SECTIONS_CACHE_FILE, "utf8"));
    if (snapshot?.time === clock) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(snapshot.time, clock);
  assert.equal(snapshot.sections[0].games[0].steam_appid, 42);
  delete require.cache[require.resolve("../routes/games")];
  const restartedRouter = require("../routes/games");
  const reloaded = response();
  await restartedRouter.stack.find((layer) => layer.route?.path === "/store-sections").route.stack[0].handle({}, reloaded);
  assert.equal(reloaded.body.sections[0].games[0].steam_appid, 42);
  assert.equal(homeCalls, 2);
});

test("early trending uses viewed games and the same ranking as the full Store", async (t) => {
  const home = [{ steam_appid: 1, name: "Alpha" }, { steam_appid: 2, name: "Beta" }, { steam_appid: 3, name: "Not viewed" }];
  const views = [{ steam_appid: 1, views: 3 }, { steam_appid: 2, views: 7 }];
  let requestedIds;
  t.mock.method(GameView, "find", () => ({ select() { return this; }, async lean() { return views; } }));
  t.mock.method(HomeGame, "find", (query) => ({ select() { return this; }, async lean() { requestedIds = query.steam_appid.$in; return home.filter((game) => requestedIds.includes(game.steam_appid)); } }));
  t.mock.method(SearchGames, "find", () => ({ select() { return this; }, async lean() { return []; } }));
  const result = response();
  await handler("/store-sections/trending")({}, result);
  assert.deepEqual(requestedIds, [1, 2]);
  const expected = require("../services/storeSections").buildStoreSections(home, [], views).find((section) => section.id === "trending");
  assert.deepEqual(result.body.sections[0], expected);
});

test("a failed refresh keeps the last successful snapshot", async (t) => {
  const saved = fs.readFileSync(process.env.STORE_SECTIONS_CACHE_FILE, "utf8");
  t.mock.method(HomeGame, "find", () => ({ select() { return this; }, async lean() { throw new Error("database offline"); } }));
  t.mock.method(SearchGames, "find", () => ({ select() { return this; }, async lean() { throw new Error("database offline"); } }));
  t.mock.method(GameView, "find", () => ({ select() { return this; }, async lean() { throw new Error("database offline"); } }));
  const result = response();
  await handler("/store-sections")({}, result);
  assert.equal(result.body.refreshing, true);
  assert.equal(result.body.sections[0].games[0].steam_appid, 42);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(fs.readFileSync(process.env.STORE_SECTIONS_CACHE_FILE, "utf8"), saved);
});

test("compact home data is opt-in and keeps the existing route response", async (t) => {
  const selected = [];
  const rows = [{ steam_appid: 42, name: "Game" }];
  t.mock.method(HomeGame, "find", () => ({
    sort() { return this; },
    select(fields) { selected.push(fields); return this; },
    async lean() { return rows; },
    then(resolve) { resolve(rows); },
  }));
  const getHome = handler("/home");
  const compact = response();
  await getHome({ query: { compact: "1" } }, compact);
  assert.equal(compact.statusCode, 200);
  assert.deepEqual(compact.body, rows);
  assert.match(selected[0], /portrait_image/);
  assert.doesNotMatch(selected[0], /about_the_game/);
  const normal = response();
  await getHome({ query: {} }, normal);
  assert.deepEqual(normal.body, rows);
  assert.equal(selected.length, 1);
});

test("hero endpoint loads only slider games with the same compact ordering", async (t) => {
  let query;
  let sort;
  let fields;
  t.mock.method(HomeGame, "find", (filter) => { query = filter; return {
    sort(value) { sort = value; return this; },
    select(value) { fields = value; return this; },
    async lean() { return [{ steam_appid: 42, category: "sliders" }]; },
  }; });
  const result = response();
  await handler("/home/hero")({}, result);
  assert.equal(query.category, "sliders");
  assert.deepEqual(sort, { lastUpdated: -1 });
  assert.match(fields, /hero_image/);
  assert.equal(result.body[0].steam_appid, 42);
});
