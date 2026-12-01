import test from "node:test";
import assert from "node:assert/strict";
import { consoleHeroSources } from "../src/consoleArtwork.mjs";

test("console hero uses the game-details artwork order and fallbacks", () => {
  assert.deepEqual(consoleHeroSources({ steam_appid: 42, hero_image: { url: "https://example.com/hero.jpg" }, background_raw: "https://example.com/background.jpg" }), [
    "https://shared.steamstatic.com/store_item_assets/steam/apps/42/library_hero_2x.jpg",
    "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/42/library_hero.jpg",
    "https://example.com/hero.jpg", "https://example.com/background.jpg",
    "https://cdn.cloudflare.steamstatic.com/steam/apps/42/library_hero_2x.jpg",
  ]);
});

test("console hero preserves Sekiro's standard hero and handles missing IDs", () => {
  assert.equal(consoleHeroSources({ steam_appid: 814380 })[0], "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/814380/library_hero.jpg");
  assert.deepEqual(consoleHeroSources({ id: "not-an-app-id", header_image: "https://example.com/header.jpg" }), ["https://example.com/header.jpg"]);
});
