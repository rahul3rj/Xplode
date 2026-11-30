const Fuse = require("fuse.js");

function suggestionPrefixes(query) {
  const words = String(query || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return [...new Set(words.filter((word) => word.length >= 3).map((word) => word.slice(0, 3)))].slice(0, 4);
}

function rankSuggestions(query, games, limit = 8) {
  if (!suggestionPrefixes(query).length || !games.length) return [];
  const fuse = new Fuse(games, { keys: ["name"], threshold: 0.35, ignoreLocation: true, includeScore: true });
  return fuse.search(query.trim(), { limit }).map(({ item }) => item);
}

module.exports = { suggestionPrefixes, rankSuggestions };
