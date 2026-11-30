const labels = (values) => (Array.isArray(values) ? values : []).map((value) => typeof value === "string" ? value : value?.description || value?.name || "").filter((value) => typeof value === "string").map((value) => value.trim().toLowerCase());

function releaseDate(game) {
  if (game.release_coming_soon || game.release_date?.coming_soon) return null;
  const value = typeof game.release_date === "object" ? game.release_date?.date : game.release_date;
  if (typeof value !== "string") return null;
  const text = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const written = /\b\d{4}\b/.test(text) && /\b\d{1,2}\b/.test(text) && /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(text);
  if (!iso && !written) return null;
  const date = Date.parse(text);
  return Number.isFinite(date) && (!iso || new Date(date).toISOString().slice(0, 10) === text) ? date : null;
}

export function storeSectionsFallback(games, now = Date.now()) {
  const unique = new Map();
  for (const game of games) {
    const id = Number(game.steam_appid || game.appid || game.id);
    if (id && !unique.has(id)) unique.set(id, game);
  }
  const catalog = [...unique.values()];
  const byName = (a, b) => (a.name || "").localeCompare(b.name || "");
  const genre = (value) => catalog.filter((game) => labels(game.genres).includes(value)).sort(byName);
  const recent = catalog.map((game) => ({ game, date: releaseDate(game) })).filter(({ date }) => date !== null && date <= now && date >= now - 365 * 24 * 60 * 60 * 1000).sort((a, b) => b.date - a.date || byName(a.game, b.game)).map(({ game }) => game);
  const multiplayer = catalog.filter((game) => labels(game.categories).some((label) => /\b(multiplayer|multi-player|online co-op|online pvp)\b/i.test(label))).sort(byName);
  return [
    { id: "new", title: "New Releases", games: recent },
    { id: "action", title: "Action Games", games: genre("action") },
    { id: "rpg", title: "RPG Games", games: genre("rpg") },
    { id: "multiplayer", title: "Online Multiplayer Games", games: multiplayer },
    { id: "adventure", title: "Adventure Games", games: genre("adventure") },
    { id: "strategy", title: "Strategy Games", games: genre("strategy") },
  ].filter((section) => section.games.length && (section.id !== "multiplayer" || section.games.length >= 6)).map((section) => ({ ...section, games: section.games.slice(0, 30) }));
}
