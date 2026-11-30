import { libraryArtwork } from "./libraryArtwork.js";
import { getStoreArtwork } from "./storeArtwork.js";

const imageUrl = (value) => {
  if (Array.isArray(value)) return imageUrl(value[0]);
  if (typeof value === "string") return value;
  return value?.url || value?.thumb || "";
};

const usable = (value) => typeof value === "string" && value.trim() && !/\/(?:defaultbanner|default-game-cover)\.jpg(?:[?#].*)?$/i.test(value);
const unique = (values) => [...new Set(values.filter(usable))];

export function libraryPosterSources(game) {
  const id = game.steam_appid || game.appid || game.id;
  return unique([getStoreArtwork(id)?.portrait, ...libraryArtwork(game)]);
}

export function libraryBannerSources(game) {
  const id = game.steam_appid || game.appid || game.id;
  return unique([
    getStoreArtwork(id)?.wide,
    imageUrl(game.hero_image), imageUrl(game.background_raw), imageUrl(game.background),
    id && `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`,
    imageUrl(game.header_image),
  ]);
}
