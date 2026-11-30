import { test } from "node:test";
import assert from "node:assert/strict";
import { drawerPageGames } from "../src/utils/storePagination.js";

test("a short final page stays full and every game remains reachable", () => {
  const games = Array.from({ length: 13 }, (_, index) => index + 1);
  const pages = [0, 1, 2].map((page) => drawerPageGames(games, page));
  assert.deepEqual(pages.map((page) => page.length), [6, 6, 6]);
  assert.deepEqual([...new Set(pages.flat())].sort((a, b) => a - b), games);
  assert.deepEqual(drawerPageGames([1, 2], 0), [1, 2]);
  assert.deepEqual(drawerPageGames([], 0), []);
});
