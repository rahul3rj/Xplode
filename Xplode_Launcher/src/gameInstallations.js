import { invoke } from "@tauri-apps/api/core";
import axios from "../../Xplode_Frontend/src/utils/axios";
import { getAuthToken, tokenPayload } from "../../Xplode_Frontend/src/utils/auth";

export const readInstallations = (userId) => invoke("list_game_installations", { userId });

export async function changeLaunchOption(command, args) {
  const result = await invoke(command, args);
  if (result || command === "remove_game_executable") {
    window.dispatchEvent(new Event("xplode:installations-changed"));
  }
  return result;
}

function deviceId() {
  const key = "xplode:install-device";
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(key, id);
  }
  return id;
}

export function startInstallationSync() {
  let chain = Promise.resolve();
  let lastSent;
  let retry;
  async function sync() {
    clearTimeout(retry);
    const token = getAuthToken();
    const userId = token && tokenPayload(token)?.id;
    if (!userId) { lastSent = undefined; return; }
    const mappings = await readInstallations(userId);
    const reported = Object.keys(mappings).map(Number).sort((a, b) => a - b);
    const installed = reported.filter(id => mappings[id]);
    const signature = JSON.stringify([userId, reported, installed]);
    if (signature === lastSent || getAuthToken() !== token) return;
    await axios.put(`/library/installations/${deviceId()}`, { installed, reported }, { timeout: 15000 });
    lastSent = signature;
  }
  function schedule() {
    chain = chain.then(sync).catch(() => { retry = setTimeout(schedule, 60000); });
  }
  for (const event of ["online", "focus", "xplode:auth-changed", "xplode:installations-changed"]) {
    window.addEventListener(event, schedule);
  }
  schedule();
}
