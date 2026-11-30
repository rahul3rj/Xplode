import { useSyncExternalStore } from "react";

const AUTH_CHANGED = "xplode:auth-changed";

export function tokenPayload(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
    return payload && typeof payload.id === "string" && payload.id ? payload : null;
  } catch { return null; }
}

export function getAuthToken() {
  try {
    const token = localStorage.getItem("token");
    const payload = token && tokenPayload(token);
    if (!payload || (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now()) || (typeof payload.nbf === "number" && payload.nbf * 1000 > Date.now())) return null;
    return token;
  } catch { return null; }
}

export function setAuthToken(token) {
  if (token) localStorage.setItem("token", token);
  else localStorage.removeItem("token");
  window.dispatchEvent(new Event(AUTH_CHANGED));
}

export function safeLoginDestination(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.includes("\\") && !/^\/login(?:[/?#]|$)/i.test(value) ? value : "/store";
}

function subscribe(callback) {
  let timer;
  const refresh = () => {
    clearTimeout(timer);
    const token = getAuthToken();
    const expires = token && tokenPayload(token)?.exp;
    if (typeof expires === "number") timer = setTimeout(refresh, Math.min(Math.max(expires * 1000 - Date.now() + 10, 10), 2147483647));
    callback();
  };
  const onStorage = (event) => { if (event.key === "token" || event.key === null) refresh(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(AUTH_CHANGED, refresh);
  refresh();
  return () => { clearTimeout(timer); window.removeEventListener("storage", onStorage); window.removeEventListener(AUTH_CHANGED, refresh); };
}

export function useAuthToken() {
  return useSyncExternalStore(subscribe, getAuthToken, () => null);
}
