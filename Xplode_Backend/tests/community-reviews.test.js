const test = require("node:test");
const assert = require("node:assert/strict");
const GameComment = require("../models/GameComment");
const CommunityGame = require("../models/CommunityGames");
const SearchGames = require("../models/SearchGames");
const gamesRouter = require("../routes/games");
const communityRouter = require("../routes/community");

function handlerFor(router, path, method) {
  return router.stack.find(({ route }) => route?.path === path && route.methods[method]).route.stack.at(-1).handle;
}

async function call(handler, req) {
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  await handler(req, res);
  assert.equal(res.code, 200);
  return res.body;
}

test("star-only saves count toward ratings and only written reviews are published", async (t) => {
  let saved;
  const events = [];
  const io = { emit: (...args) => events.push(args) };
  t.mock.method(GameComment, "findOneAndUpdate", async (filter, update, options) => {
    const updatedExisting = Boolean(saved);
    assert.equal(options.upsert, true);
    assert.equal(options.includeResultMetadata, true);
    saved = { _id: "review-1", ...filter, ...update };
    return { value: saved, lastErrorObject: { updatedExisting } };
  });
  t.mock.method(GameComment, "aggregate", async ([match, group]) => {
    if (group.$group._id === "$steam_appid") {
      assert.deepEqual(match.$match, { steam_appid: { $in: [42] } });
      return [{ _id: 42, averageRating: saved.rating, totalRatings: 1 }];
    }
    assert.deepEqual(match.$match, { steam_appid: 42 });
    return [{ _id: saved.rating, count: 1 }];
  });
  const lookup = t.mock.method(GameComment, "findById", () => ({ populate: () => ({ lean: async () => saved }) }));
  const handler = handlerFor(gamesRouter, "/:appid/review", "post");
  const save = (review) => call(handler, { params: { appid: "42" }, body: { rating: 4, review }, user: { id: "user-1" }, app: { get: () => io } });

  const rating = await save(" \n\t\u00a0 ");
  assert.equal(rating.userReview.comment, "");
  assert.equal(rating.overall.averageRating, 4);
  assert.equal(rating.overall.totalRatings, 1);
  assert.equal(lookup.mock.callCount(), 0);
  assert.deepEqual(events, []);

  await save(" Good combat. ");
  assert.equal(events[0][0], "newCommunityReview");
  assert.equal(events[0][1].comment, "Good combat.");

  const cleared = await save("");
  assert.equal(cleared.overall.totalRatings, 1);
  assert.equal(cleared.userReview.comment, "");
  assert.deepEqual(events[1], ["communityReviewRemoved", { _id: "review-1", steam_appid: 42 }]);
});

test("community review queries filter blank text before paginating", async (t) => {
  const samples = [
    { _id: "missing", steam_appid: 42 },
    { _id: "empty", steam_appid: 42, comment: "" },
    { _id: "whitespace", steam_appid: 42, comment: " \t\n\u00a0\u3000\ufeff" },
    { _id: "other", steam_appid: 43, comment: "Another game." },
    { _id: "written", steam_appid: 42, comment: "Great soundtrack.", rating: 5 },
  ];
  t.mock.method(GameComment, "find", (filter) => {
    assert.equal(filter.steam_appid, 42);
    assert.equal(filter.comment.$type, "string");
    const regex = new RegExp(filter.comment.$regex, "u");
    const matching = samples.filter((review) => review.steam_appid === filter.steam_appid && typeof review.comment === "string" && regex.test(review.comment));
    return {
      populate() { return this; }, sort() { return this; }, skip() { return this; },
      limit(n) { return { lean: async () => matching.slice(0, n) }; },
    };
  });
  for (const model of [CommunityGame, SearchGames]) {
    t.mock.method(model, "find", () => ({ select: () => ({ lean: async () => [] }) }));
  }
  const result = await call(handlerFor(communityRouter, "/reviews", "get"), { query: { appid: "42", limit: 1 }, headers: {} });
  assert.deepEqual(result.map((review) => review._id), ["written"]);
});
