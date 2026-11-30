const test = require("node:test");
const assert = require("node:assert/strict");
process.env.STORE_SECTIONS_CACHE_DISABLED = "1";
const HomeGame = require("../models/HomeGames");
const SearchGames = require("../models/SearchGames");
const GameView = require("../models/GameView");
const router = require("../routes/games");

const handler = (path) => router.stack.find((layer) => layer.route?.path === path).route.stack[0].handle;
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test("rows are delivered independently from one shared catalog build", async (t) => {
  let releaseNew;
  let releaseAction;
  const newArtwork = new Promise((resolve) => { releaseNew = resolve; });
  const actionArtwork = new Promise((resolve) => { releaseAction = resolve; });
  let homeCalls = 0;
  let metadataCalls = 0;
  t.mock.method(HomeGame, "find", () => ({ select() { return this; }, async lean() { homeCalls++; return []; } }));
  t.mock.method(GameView, "find", () => ({ select() { return this; }, async lean() { return []; } }));
  t.mock.method(SearchGames, "find", (filter) => ({
    select() { return this; },
    async lean() {
      if (filter.type) {
        metadataCalls++;
        return [
          { steam_appid: 1, name: "New", release_date: new Date().toISOString().slice(0, 10) },
          { steam_appid: 2, name: "Action", genres: ["Action"] },
        ];
      }
      return filter.steam_appid.$in.includes(1) ? newArtwork : actionArtwork;
    },
  }));

  const complete = response();
  let allDone = false;
  const all = handler("/store-sections")({}, complete).then(() => { allDone = true; });
  const newRow = response();
  const actionRow = response();
  const first = handler("/store-sections/row/:id")({ params: { id: "new" } }, newRow);
  const second = handler("/store-sections/row/:id")({ params: { id: "action" } }, actionRow);
  releaseNew([{ steam_appid: 1, portrait_image: [{ url: "new.jpg" }] }]);
  await first;
  assert.equal(newRow.body.sections[0].games[0].portrait_image[0].url, "new.jpg");
  assert.equal(allDone, false);
  assert.equal(homeCalls, 1);
  assert.equal(metadataCalls, 1);
  releaseAction([{ steam_appid: 2, portrait_image: [{ url: "action.jpg" }] }]);
  await Promise.all([all, second]);
  assert.equal(actionRow.body.sections[0].games[0].portrait_image[0].url, "action.jpg");
  assert.deepEqual(complete.body.sections.map((section) => section.id), ["new", "action"]);
});
