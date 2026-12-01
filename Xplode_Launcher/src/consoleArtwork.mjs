const imageValue = (value) => Array.isArray(value) ? imageValue(value[0]) : typeof value === "string" ? value : value?.url || value?.thumb || "";

// Keep the same order as the store's game-details hero, including its Sekiro fallback.
export function consoleHeroSources(game = {}) {
  const id = String(game.steam_appid || game.appid || game.id || "");
  const steamId = /^[1-9]\d*$/.test(id) ? id : "";
  return [...new Set([
    steamId && Number(steamId) !== 814380 ? `https://shared.steamstatic.com/store_item_assets/steam/apps/${steamId}/library_hero_2x.jpg` : "",
    steamId ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamId}/library_hero.jpg` : "",
    imageValue(game.hero_image), imageValue(game.background_raw), imageValue(game.background), imageValue(game.header_image),
    steamId ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/library_hero_2x.jpg` : "",
  ].filter((value) => typeof value === "string" && value.trim()))];
}
