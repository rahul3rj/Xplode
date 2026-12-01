import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import axios from "../../Xplode_Frontend/src/utils/axios";
import { getAuthToken, tokenPayload } from "../../Xplode_Frontend/src/utils/auth";
import { recordCommunityActivity } from "../../Xplode_Frontend/src/utils/communityActivity";

const EVENT = "xplode:desktop-game-process";
const QUEUE_KEY = "xplode:finished-game-sessions:v1";
const gameKey = (userId, gameId) => `xplode:desktop-game:${userId}:${gameId}`;
let listenerPromise;
let syncing = false;

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* The current session still works without storage. */ }
}

async function syncFinishedGames() {
  if (syncing) return;
  const token = getAuthToken();
  const userId = token && tokenPayload(token)?.id?.toLowerCase();
  if (!userId) return;
  syncing = true;
  try {
    for (const item of read(QUEUE_KEY, [])) {
      if (item.userId !== userId || token !== getAuthToken()) continue;
      try {
        await axios.post(`/library/play/${encodeURIComponent(item.gameId)}`, { ...item.game, finished: true, finishedAt: item.finishedAt });
        const remaining = read(QUEUE_KEY, []).filter((entry) => entry.runId !== item.runId);
        write(QUEUE_KEY, remaining);
      } catch { break; }
    }
  } finally { syncing = false; }
}

function onProcessEvent(event) {
  const { userId, gameId, runId, running } = event.payload || {};
  if (!userId || !gameId || !runId || typeof running !== "boolean") return;
  const detail = { userId, gameId, runId, running };
  if (!running) {
    const key = gameKey(userId, gameId);
    const saved = read(key, {});
    const finishedAt = new Date().toISOString();
    write(key, { ...saved, lastPlayed: finishedAt });
    detail.lastPlayed = finishedAt;
    const queue = read(QUEUE_KEY, []);
    if (!queue.some((entry) => entry.runId === runId)) {
      queue.push({ userId, gameId, runId, finishedAt, game: saved.game || {} });
      write(QUEUE_KEY, queue.slice(-100));
    }
    const token = getAuthToken();
    if (token && tokenPayload(token)?.id?.toLowerCase() === userId && saved.game) recordCommunityActivity(saved.game, "launched");
    void syncFinishedGames();
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail }));
}

export function initGameSessionTracking() {
  if (!listenerPromise) {
    listenerPromise = listen("xplode-game-process", onProcessEvent).then(() => {
      window.addEventListener("online", syncFinishedGames);
      window.addEventListener("xplode:auth-changed", syncFinishedGames);
      setInterval(syncFinishedGames, 30000);
      void syncFinishedGames();
    }).catch((error) => { listenerPromise = null; throw error; });
  }
  return listenerPromise;
}

export async function startGameProcess(userId, game) {
  await initGameSessionTracking();
  const gameId = String(game.steam_appid || game.appid || game.id || "");
  const key = gameKey(userId.toLowerCase(), gameId);
  const previous = read(key, {});
  const details = { name: game.name || game.title, portrait_image: game.portrait_image, hero_image: game.hero_image, developers: game.developers, publishers: game.publishers, categories: game.categories, movies: game.movies, steam_appid: gameId };
  write(key, { ...previous, game: details });
  try { return await invoke("launch_game_executable", { userId, gameId }); }
  catch (error) { write(key, previous); throw error; }
}

export const stopGameProcess = (userId, gameId) => invoke("stop_game_executable", { userId, gameId });
export const getGameProcessStatus = (userId, gameId) => invoke("get_game_process_status", { userId, gameId });
export const getLocalLastPlayed = (userId, gameId) => read(gameKey(userId.toLowerCase(), gameId), {}).lastPlayed || null;
export function subscribeGameProcess(callback) {
  const handler = (event) => callback(event.detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
