const test = require("node:test");
const assert = require("node:assert/strict");
const { suggestionPrefixes, rankSuggestions } = require("../services/searchSuggestions");

test("typos return close catalog titles before unrelated games", () => {
  const games = [{ name: "Elden Ring Nightreign" }, { name: "ELDEN RING" }, { name: "Call of Duty" }];
  assert.deepEqual(rankSuggestions("elden ringg", games).map((game) => game.name), ["ELDEN RING", "Elden Ring Nightreign"]);
});

test("suggestion lookup uses bounded literal prefixes and avoids short noise", () => {
  assert.deepEqual(suggestionPrefixes("Elden (ringg) elden"), ["eld", "rin"]);
  assert.deepEqual(suggestionPrefixes("a . *"), []);
  assert.deepEqual(rankSuggestions("a", [{ name: "Game" }]), []);
  assert.deepEqual(rankSuggestions("elden ring", []), []);
});
