const MAX_SECTION_GAMES = 30;
const { isExcludedGame } = require("./excludedGames");

const idOf = (game) => Number(game.steam_appid || game.appid || game.id);
const usable = (value) => typeof value === "string" && value.trim() && value !== "Unknown" && value !== "No genre";
const labels = (items) => (Array.isArray(items) ? items : []).map((item) => typeof item === "string" ? item : item?.description || item?.name || "").filter(usable).map((item) => item.trim().toLowerCase());

function releaseTime(value) {
  if (value && typeof value === "object") {
    if (value.coming_soon) return null;
    value = value.date;
  }
  if (typeof value !== "string") return null;
  const date = value.trim();
  // Steam also returns partial dates and labels such as “Coming soon”.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const written = /\b\d{4}\b/.test(date) && /\b\d{1,2}\b/.test(date) && /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(date);
  if (!iso && !written) return null;
  const parsed = Date.parse(date);
  if (!Number.isFinite(parsed) || (iso && new Date(parsed).toISOString().slice(0, 10) !== date)) return null;
  return parsed;
}

function buildStoreSections(homeGames, searchGames, viewRecords, now = Date.now()) {
  const catalog = new Map();
  for (const game of homeGames) {
    const id = idOf(game);
    if (id && !isExcludedGame(id) && !catalog.has(id)) catalog.set(id, game);
  }
  for (const game of searchGames) {
    const id = idOf(game);
    if (!id || isExcludedGame(id) || (game.type && game.type !== "game")) continue;
    const home = catalog.get(id);
    if (!home) catalog.set(id, game);
    else catalog.set(id, { ...game, ...home, genres: labels(game.genres).length ? game.genres : home.genres, categories: game.categories?.length ? game.categories : home.categories, release_date: releaseTime(game.release_date) !== null ? game.release_date : home.release_date, release_coming_soon: !!(game.release_coming_soon || home.release_coming_soon) });
  }
  const games = [...catalog.values()];
  const views = new Map(viewRecords.map((record) => [Number(record.steam_appid), record.views || 0]));
  const byName = (a, b) => (a.name || "").localeCompare(b.name || "") || idOf(a) - idOf(b);
  const byViews = (a, b) => (views.get(idOf(b)) || 0) - (views.get(idOf(a)) || 0) || byName(a, b);
  const genre = (tag) => games.filter((game) => labels(game.genres).includes(tag)).sort(byViews);
  const recent = games.filter((game) => !game.release_coming_soon).map((game) => ({ game, date: releaseTime(game.release_date) })).filter(({ date }) => date !== null && date <= now && date >= now - 365 * 24 * 60 * 60 * 1000).sort((a, b) => b.date - a.date || byName(a.game, b.game)).map(({ game }) => game);
  const trending = games.filter((game) => (views.get(idOf(game)) || 0) > 0).sort((a, b) => (views.get(idOf(b)) || 0) - (views.get(idOf(a)) || 0) || byName(a, b));
  const multiplayer = games.filter((game) => labels(game.categories).some((tag) => /\b(multiplayer|multi-player|online co-op|online pvp)\b/i.test(tag))).sort(byViews);
  return [
    { id: "trending", title: "Trending Games", games: trending },
    { id: "new", title: "New Releases", games: recent },
    { id: "action", title: "Action Games", games: genre("action") },
    { id: "rpg", title: "RPG Games", games: genre("rpg") },
    { id: "multiplayer", title: "Online Multiplayer Games", games: multiplayer },
    { id: "adventure", title: "Adventure Games", games: genre("adventure") },
    { id: "strategy", title: "Strategy Games", games: genre("strategy") },
  ].filter((section) => section.games.length && (section.id !== "multiplayer" || section.games.length >= 6)).map((section) => ({ ...section, games: section.games.slice(0, MAX_SECTION_GAMES) }));
}

module.exports = { buildStoreSections, releaseTime };
