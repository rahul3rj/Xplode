import { useEffect, useState } from "react";

const KEY = "xplode-device-preferences-v1";
const EVENT = "xplode-device-preferences-changed";
export const DEFAULT_PREFERENCES = { streamAutoplay: true, streamMuted: true, enterToSend: true, feedSort: "newest", reduceMotion: false, largerCommunityText: false, notifyCreators: true, notifyMessages: true };

export function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "{}");
    return Object.fromEntries(Object.entries(DEFAULT_PREFERENCES).map(([key, fallback]) => [key, typeof value[key] === typeof fallback && (key !== "feedSort" || ["newest", "popular"].includes(value[key])) ? value[key] : fallback]));
  } catch { return { ...DEFAULT_PREFERENCES }; }
}

export function applyPreferences(preferences) {
  document.documentElement.dataset.reduceMotion = String(preferences.reduceMotion);
  document.documentElement.dataset.largerCommunityText = String(preferences.largerCommunityText);
}

export function savePreferences(patch) {
  const next = { ...readPreferences(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  applyPreferences(next);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  return next;
}

export function usePreferences() {
  const [preferences, setPreferences] = useState(readPreferences);
  useEffect(() => {
    const update = () => { const next = readPreferences(); applyPreferences(next); setPreferences(next); };
    window.addEventListener(EVENT, update);
    window.addEventListener("storage", update);
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener("storage", update); };
  }, []);
  return preferences;
}
