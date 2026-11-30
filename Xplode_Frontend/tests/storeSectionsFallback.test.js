import { test } from "node:test";
import assert from "node:assert/strict";
import { storeSectionsFallback } from "../src/utils/storeSectionsFallback.js";

test("catalog fallback keeps matching rows without inventing trending views", () => {
  const games = [
    { steam_appid: 1, name: "Alpha", genres: ["Action", "RPG"], release_date: "2026-11-01" },
    { steam_appid: 1, name: "Alpha", genres: ["Action"] },
    { steam_appid: 2, name: "Beta", genres: ["Strategy"], release_date: "Coming soon" },
    { steam_appid: 3, name: "Future", genres: ["Action"], release_date: "2027-01-01" },
  ];
  const sections = storeSectionsFallback(games, Date.UTC(2026, 10, 25));
  const ids = (id) => sections.find((section) => section.id === id)?.games.map((game) => game.steam_appid);
  assert.deepEqual(ids("new"), [1]);
  assert.deepEqual(ids("action"), [1, 3]);
  assert.deepEqual(ids("rpg"), [1]);
  assert.equal(ids("trending"), undefined);
});
