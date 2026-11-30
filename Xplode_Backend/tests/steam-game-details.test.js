const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const HomeGame = require("../models/HomeGames");
const SearchGame = require("../models/SearchGames");

let steamResponse;
let steamCalls = 0;
const originalAdapter = axios.defaults.adapter;
axios.defaults.adapter = async (config) => {
  const appid = Number(new URL(config.url, config.baseURL).searchParams.get("appids"));
  assert.ok(appid);
  steamCalls += 1;
  return { status: 200, headers: {}, config, data: { [appid]: { data: await steamResponse(appid) } } };
};
const { steamDisplayFields } = require("../services/steamGameDetails");
const router = require("../routes/games");
axios.defaults.adapter = originalAdapter;

const handler = router.stack.find((layer) => layer.route?.path === "/game/:appid").route.stack[0].handle;

async function openGame(appid) {
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await handler({ params: { appid: String(appid) } }, res);
  assert.equal(res.code, 200);
  return res.body;
}

test("Steam display values use the base price and minimum disk space", () => {
  const price = { initial: 359900, final: 179900, discount_percent: 50, currency: "INR", initial_formatted: "₹ 3,599", final_formatted: "₹ 1,799" };
  const pc_requirements = { minimum: "<li><strong>Memory:</strong> 16 GB RAM</li><li><strong>Storage:</strong>&nbsp;60 GB available space</li>" };
  assert.deepEqual(steamDisplayFields({ price_overview: price, pc_requirements }), {
    steam_base_price: "₹ 3,599", steam_storage_required: "60 GB",
  });
  assert.deepEqual(steamDisplayFields({ price_overview: { final_formatted: price.final_formatted, discount_percent: 50 } }), {});
  assert.deepEqual(steamDisplayFields({ price: "Free", is_free: false, pc_requirements: { minimum: "<b>Memory:</b> 8 GB RAM" } }), {});
  assert.deepEqual(steamDisplayFields({ is_free: true, pc_requirements: { minimum: "<b>Hard Drive:</b> 3.5GB free space" } }), {
    steam_base_price: "Free", steam_storage_required: "3.5 GB",
  });
});

test("opening an existing game persists missing fields and uses them on later requests", async (t) => {
  steamCalls = 0;
  steamResponse = async () => ({
    price_overview: { discount_percent: 0, final_formatted: "₹ 4,997" },
    pc_requirements: { minimum: "<strong>Storage:</strong> 25 GB available space" },
  });
  const game = new HomeGame({ steam_appid: 814380, name: "Sekiro", category: "sliders", price: "₹ 2,499", hero_image: [{ url: "https://example.com/hero.jpg" }] });
  t.mock.method(SearchGame, "findOne", async () => null);
  t.mock.method(HomeGame, "findOne", async () => game);
  const save = t.mock.method(HomeGame, "findOneAndUpdate", async (filter, { $set }) => {
    assert.equal(filter._id, game._id);
    assert.equal(filter.steam_base_price, null);
    assert.equal(filter.steam_storage_required, null);
    assert.deepEqual(Object.keys($set).sort(), ["steam_base_price", "steam_details_checked_at", "steam_storage_required"]);
    return game.set($set);
  });

  const first = await openGame(814380);
  assert.equal(first.steam_base_price, "₹ 4,997");
  assert.equal(first.steam_storage_required, "25 GB");
  assert.equal(first.price, "₹ 2,499");
  assert.equal(first.hero_image[0].url, "https://example.com/hero.jpg");
  await openGame(814380);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(steamCalls, 1);
});

test("a saved base price is preserved when Steam omits the remaining field", async (t) => {
  steamCalls = 0;
  steamResponse = async () => ({ price_overview: { discount_percent: 0, final_formatted: "₹ 1,500" } });
  const game = new SearchGame({ steam_appid: 77, name: "Saved game", steam_base_price: "₹ 1,000" });
  t.mock.method(SearchGame, "findOne", async () => game);
  const save = t.mock.method(SearchGame, "findOneAndUpdate", async (_filter, { $set }) => {
    assert.deepEqual(Object.keys($set), ["steam_details_checked_at"]);
    return game.set($set);
  });
  assert.equal((await openGame(77)).steam_base_price, "₹ 1,000");
  assert.equal((await openGame(77)).steam_storage_required, undefined);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(steamCalls, 1);
});

test("a game imported from Steam saves both fields on the original import", async (t) => {
  steamCalls = 0;
  steamResponse = async () => ({ name: "New game", is_free: true, pc_requirements: { minimum: "Disk Space: 8 GB" } });
  t.mock.method(SearchGame, "findOne", async () => null);
  t.mock.method(HomeGame, "findOne", async () => null);
  t.mock.method(axios, "head", async () => ({}));
  t.mock.method(axios, "get", async () => ({ data: { success: true, data: [] } }));
  t.mock.method(SearchGame, "findOneAndUpdate", async (_filter, { $set }, options) => {
    assert.equal(options.upsert, true);
    return new SearchGame($set);
  });
  const game = await openGame(88);
  assert.equal(game.steam_base_price, "Free");
  assert.equal(game.steam_storage_required, "8 GB");
  assert.equal(steamCalls, 1);
});
