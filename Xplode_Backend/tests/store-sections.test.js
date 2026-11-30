const test = require("node:test");
const assert = require("node:assert/strict");
process.env.STORE_SECTIONS_CACHE_DISABLED = "1";
const { buildStoreSections, releaseTime } = require("../services/storeSections");
const GameView = require("../models/GameView");
const GameComment = require("../models/GameComment");
const SearchGames = require("../models/SearchGames");
const HomeGame = require("../models/HomeGames");
const router = require("../routes/games");
const axios = require("axios");

test("ROB RUN is omitted from automatic store rows, while other games remain", () => {
  const games = [
    { steam_appid: 4262460, name: "ROB RUN", genres: ["Action"] },
    { steam_appid: 42, name: "Another game", genres: ["Action"] },
  ];
  const sections = buildStoreSections(games, games, [{ steam_appid: 4262460, views: 10 }, { steam_appid: 42, views: 1 }]);
  assert.ok(sections.some((section) => section.games.some((game) => game.steam_appid === 42)));
  assert.ok(sections.every((section) => section.games.every((game) => game.steam_appid !== 4262460)));
});

test("ROB RUN remains available from Steam search", async (t) => {
  const originalFind = SearchGames.find;
  const originalGet = axios.get;
  t.after(() => { SearchGames.find = originalFind; axios.get = originalGet; });
  SearchGames.find = () => ({ limit() { return this; }, select() { return this; }, async lean() { return []; } });
  axios.get = async () => ({ data: { items: [{ id: 4262460, name: "ROB RUN" }] } });
  const handler = router.stack.find((layer) => layer.route?.path === "/search").route.stack[0].handle;
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ query: { q: "ROB RUN" } }, res);
  assert.equal(res.body[0].appid, 4262460);
  assert.equal(res.body[0].isRaw, true);
});

test("search still returns Steam results when the saved catalog has no matches", async (t) => {
  const originalFind = SearchGames.find;
  const originalGet = axios.get;
  t.after(() => { SearchGames.find = originalFind; axios.get = originalGet; });
  SearchGames.find = () => ({ limit() { return this; }, select() { return this; }, async lean() { return []; } });
  axios.get = async (url) => {
    assert.match(url, /storesearch/);
    return { data: { items: [{ id: 12345, name: "Steam result", tiny_image: "https://example.com/steam-thumbnail.jpg" }] } };
  };
  const handler = router.stack.find((layer) => layer.route?.path === "/search").route.stack[0].handle;
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ query: { q: "missing game" } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body[0].appid, 12345);
  assert.equal(res.body[0].isRaw, true);
  assert.equal(res.body[0].header_image, "https://example.com/steam-thumbnail.jpg");
});

test("search routes can include batched ratings for catalog and Steam results", async (t) => {
  const docs = [
    { steam_appid: 42, name: "Forza rated", genres: ["Racing"] },
    { steam_appid: 43, name: "Forza unrated", genres: ["Racing"] },
  ];
  t.mock.method(SearchGames, "find", () => ({ limit() { return this; }, select() { return this; }, async lean() { return docs; } }));
  t.mock.method(axios, "get", async () => ({ data: { items: [{ id: 44, name: "Forza from Steam" }] } }));
  const aggregate = t.mock.method(GameComment, "aggregate", async ([match, group]) => {
    assert.deepEqual(Object.keys(match.$match), ["steam_appid"]);
    assert.equal(group.$group._id, "$steam_appid");
    const ids = match.$match.steam_appid.$in;
    assert.deepEqual(ids.slice(0, 2), [42, 43]);
    const ratings = [{ _id: 42, averageRating: 4.3333, totalRatings: 3 }];
    if (ids.includes(44)) ratings.push({ _id: 44, averageRating: 5, totalRatings: 1 });
    return ratings;
  });
  async function search(path, query) {
    const handler = router.stack.find((layer) => layer.route?.path === path).route.stack[0].handle;
    const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ query }, res);
    assert.equal(res.code, 200);
    return res.body;
  }

  const exact = await search("/search", { q: "Forza", includeRatings: "true" });
  const related = await search("/search/by-genres", { genres: "Racing", includeRatings: "true" });
  const filtered = await search("/search/advanced", { tags: "Racing", includeRatings: "true" });
  for (const results of [exact, related, filtered]) {
    assert.deepEqual(results[0].ratingSummary, { averageRating: 4.3, totalRatings: 3 });
    assert.deepEqual(results[1].ratingSummary, { averageRating: 0, totalRatings: 0 });
  }
  assert.equal(exact[2].isRaw, true);
  assert.deepEqual(exact[2].ratingSummary, { averageRating: 5, totalRatings: 1 });
  assert.equal(aggregate.mock.callCount(), 3);

  const suggestions = await search("/search", { q: "Forza" });
  assert.equal(suggestions[0].ratingSummary, undefined);
  assert.equal(aggregate.mock.callCount(), 3);
});

test("sections use real views, release dates and metadata without duplicates", () => {
  const now = Date.UTC(2026, 10, 25);
  const home = [{ steam_appid: 1, name: "Alpha", release_date: "2026-11-01", genres: ["Action"], portrait_image: [{ url: "cover" }] }];
  const search = [
    { steam_appid: 1, name: "Alpha", release_date: "2026-11-01", genres: ["Action", "RPG"], categories: [{ description: "Online Co-op" }] },
    { steam_appid: 2, name: "Beta", release_date: "2025-10-01", genres: ["Strategy"] },
    { steam_appid: 3, name: "Future", release_date: "2027-01-01", genres: ["Action"] },
    { steam_appid: 4, name: "Unreleased", release_date: "2026-11-02", release_coming_soon: true, genres: ["Action"] },
    { steam_appid: 5, name: "No view", release_date: "Coming soon", genres: [] },
  ];
  const sections = buildStoreSections(home, search, [{ steam_appid: 2, views: 10 }, { steam_appid: 1, views: 3 }], now);
  const section = (id) => sections.find((item) => item.id === id)?.games.map((game) => game.steam_appid);
  assert.deepEqual(section("trending"), [2, 1]);
  assert.deepEqual(section("new"), [1]);
  assert.deepEqual(section("rpg"), [1]);
  assert.equal(section("multiplayer"), undefined);
  assert.deepEqual(section("strategy"), [2]);
  assert.deepEqual(section("action"), [1, 3, 4]);
  assert.equal(sections.find((item) => item.id === "rpg").games[0].portrait_image[0].url, "cover");
  assert.equal(releaseTime("2026"), null);
  assert.equal(releaseTime("2026-02"), null);
  assert.equal(releaseTime("2026-02-31"), null);
  assert.equal(releaseTime("Coming soon"), null);
  assert.equal(releaseTime({ date: "2026-11-01", coming_soon: true }), null);
  assert.equal(buildStoreSections(home, [], [], now).some((item) => item.id === "trending"), false);
  const onlineGames = Array.from({ length: 6 }, (_, index) => ({ steam_appid: index + 10, name: `Game ${index}`, categories: [{ description: "Online Co-op" }] }));
  assert.equal(buildStoreSections([], onlineGames, [], now).find((item) => item.id === "multiplayer").games.length, 6);
});

test("genre and multiplayer sections rank by views before limiting, with stable ties", () => {
  const games = Array.from({ length: 35 }, (_, index) => ({ steam_appid: index + 1, name: `Game ${String(index + 1).padStart(2, "0")}`, genres: ["Action", "RPG", "Adventure", "Strategy"], categories: [{ description: "Online Co-op" }], release_date: `2026-11-${String((index % 25) + 1).padStart(2, "0")}` }));
  const counts = [{ steam_appid: 35, views: 20 }, { steam_appid: 34, views: 7 }, { steam_appid: 33, views: 7 }];
  const sections = buildStoreSections([], games, counts, Date.UTC(2026, 10, 25));
  for (const id of ["action", "rpg", "multiplayer", "adventure", "strategy"]) {
    const section = sections.find((item) => item.id === id);
    assert.equal(section.games.length, 30);
    assert.deepEqual(section.games.slice(0, 4).map((game) => game.steam_appid), [35, 33, 34, 1]);
  }
  const releases = sections.find((item) => item.id === "new").games;
  assert.equal(releases[0].steam_appid, 25);
  assert.deepEqual(sections.find((item) => item.id === "trending").games.map((game) => game.steam_appid), [35, 33, 34]);
});

test("each game open increments the counter and invalid games do not", async (t) => {
  const previous = { search: SearchGames.exists, home: HomeGame.exists, update: GameView.updateOne };
  t.after(() => { SearchGames.exists = previous.search; HomeGame.exists = previous.home; GameView.updateOne = previous.update; });
  let views = 0;
  SearchGames.exists = async ({ steam_appid }) => steam_appid === 42;
  HomeGame.exists = async () => false;
  GameView.updateOne = async (filter, update) => { assert.equal(filter.steam_appid, 42); views += update.$inc.views; };
  const handler = router.stack.find((layer) => layer.route?.path === "/game/:appid/view").route.stack[0].handle;
  const call = async (appid) => {
    const res = { code: 200, status(code) { this.code = code; return this; }, json() { return this; }, sendStatus(code) { this.code = code; return this; } };
    await handler({ params: { appid } }, res);
    return res.code;
  };
  for (let i = 0; i < 10; i++) assert.equal(await call("42"), 204);
  assert.equal(views, 10);
  assert.equal(await call("42junk"), 400);
  assert.equal(await call("123"), 404);
  assert.equal(views, 10);
});

test("store sections load full artwork for newly selected catalog games", async (t) => {
  const previous = { home: HomeGame.find, search: SearchGames.find, views: GameView.find };
  t.after(() => { HomeGame.find = previous.home; SearchGames.find = previous.search; GameView.find = previous.views; });
  const query = (data) => ({ select() { return this; }, async lean() { return data; } });
  HomeGame.find = () => query([]);
  GameView.find = () => query([]);
  SearchGames.find = (filter) => filter.type
    ? query([{ steam_appid: 42, name: "New game", type: "game", release_date: new Date().toISOString().slice(0, 10), genres: ["Action"] }])
    : query([{ steam_appid: 42, name: "New game", portrait_image: [{ url: "full-poster" }], hero_image: [{ url: "wide-art" }] }]);
  const handler = router.stack.find((layer) => layer.route?.path === "/store-sections").route.stack[0].handle;
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({}, res);
  const game = res.body.sections.find((section) => section.id === "new").games[0];
  assert.equal(game.portrait_image[0].url, "full-poster");
  assert.equal(game.hero_image[0].url, "wide-art");
});
