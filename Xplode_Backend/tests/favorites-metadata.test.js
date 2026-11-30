const test = require("node:test");
const assert = require("node:assert/strict");
const favorites = require("../models/favorites");
const SearchGames = require("../models/SearchGames");
const router = require("../routes/favorites");

test("wishlist includes catalog descriptions and genres without changing favorite artwork", async (t) => {
  const originalFavorites = favorites.find;
  const originalSearch = SearchGames.find;
  t.after(() => { favorites.find = originalFavorites; SearchGames.find = originalSearch; });
  const user = "111111111111111111111111";
  favorites.find = (filter) => {
    assert.equal(filter.user, user);
    return { sort() { return this; }, async lean() { return [{ steam_appid: 42, name: "A game", hero_image: { url: "saved-art" } }, { steam_appid: 43, name: "Missing catalog entry" }]; } };
  };
  SearchGames.find = (filter) => {
    assert.deepEqual(filter.steam_appid.$in, [42, 43]);
    return { select() { return this; }, async lean() { return [{ steam_appid: 42, description: "A Steam description", genres: ["Action", "RPG"] }]; } };
  };
  const handler = router.stack.find((layer) => layer.route?.path === "/" && layer.route.methods.get).route.stack.at(-1).handle;
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ user: { id: user } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body[0].description, "A Steam description");
  assert.deepEqual(res.body[0].genres, ["Action", "RPG"]);
  assert.equal(res.body[0].hero_image.url, "saved-art");
  assert.equal(res.body[1].name, "Missing catalog entry");
});
