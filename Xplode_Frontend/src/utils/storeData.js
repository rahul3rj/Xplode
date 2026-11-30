import axios from "./axios";

const MAX_AGE = 2 * 60 * 1000;
const HERO_MAX_AGE = 24 * 60 * 60 * 1000;
const HERO_CACHE_KEY = "xplode:store-hero:v1";
const HERO_FIELDS = ["steam_appid", "appid", "id", "category", "name", "title", "description", "short_description", "desc", "hero_image", "background_raw", "background", "header_image", "capsule_image", "logos", "logo", "logo_image"];
const cached = new Map();
const pending = new Map();
let revision = 0;
let heroGeneration = 0;

function saveHero(games) {
  const value = games.map((game) => Object.fromEntries(HERO_FIELDS.filter((field) => game[field] !== undefined).map((field) => [field, game[field]])));
  cached.set("hero", { value, time: Date.now() });
  try {
    const serialized = JSON.stringify({ version: 1, time: Date.now(), value });
    if (serialized.length <= 256 * 1024) window.localStorage.setItem(HERO_CACHE_KEY, serialized);
    else window.localStorage.removeItem(HERO_CACHE_KEY);
  } catch { /* Storage can be unavailable or full; the Store still works. */ }
}

function readPersistedHero() {
  try {
    const entry = JSON.parse(window.localStorage.getItem(HERO_CACHE_KEY));
    if (entry?.version !== 1 || !Number.isFinite(entry.time) || entry.time > Date.now() || Date.now() - entry.time > HERO_MAX_AGE || !Array.isArray(entry.value) || !entry.value.every((game) => game && typeof game === "object" && game.category === "sliders")) return null;
    return entry.value;
  } catch { return null; }
}

export function readStoreData(key) {
  const entry = cached.get(key);
  if (!entry || Date.now() - entry.time > MAX_AGE) return key === "hero" ? readPersistedHero() : null;
  return entry.value;
}

export function storeDataIsRefreshing(key) {
  return cached.get(key)?.refreshing === true;
}

export function fetchStoreData(key) {
  const current = pending.get(key);
  if (current?.revision === revision) return current.promise;

  const requestRevision = revision;
  const requestHeroGeneration = heroGeneration;
  const endpoint = key === "home" ? "/games/home" : key === "hero" ? "/games/home/hero" : key === "trending" ? "/games/store-sections/trending" : key.startsWith("row:") ? `/games/store-sections/row/${encodeURIComponent(key.slice(4))}` : "/games/store-sections";
  const options = key === "home" ? { params: { compact: 1 } } : undefined;
  const promise = axios.get(endpoint, options).then(({ data }) => {
    const value = key === "home" || key === "hero" ? data : data?.sections;
    if (!Array.isArray(value)) throw new Error("Invalid store data");
    if (requestRevision === revision) {
      if (key !== "hero") cached.set(key, { value, time: Date.now(), refreshing: data?.refreshing === true });
      if (key === "home") { heroGeneration += 1; saveHero(value.filter((game) => game.category === "sliders")); }
      else if (key === "hero" && heroGeneration === requestHeroGeneration) saveHero(value);
    }
    return value;
  }).finally(() => {
    if (pending.get(key)?.promise === promise) pending.delete(key);
  });
  pending.set(key, { revision: requestRevision, promise });
  return promise;
}

if (typeof window !== "undefined") {
  window.addEventListener("xplode:catalog-updated", () => {
    revision += 1;
    heroGeneration += 1;
    cached.clear();
    try { window.localStorage.removeItem(HERO_CACHE_KEY); } catch { /* Storage may be unavailable. */ }
  });
}
