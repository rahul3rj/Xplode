export function drawerPageGames(games, page, pageSize = 6) {
  const start = Math.min(page * pageSize, Math.max(0, games.length - pageSize));
  return games.slice(start, start + pageSize);
}
