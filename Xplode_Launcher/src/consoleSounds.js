import click1 from "./assets/console-sounds/click_001.ogg";
import click2 from "./assets/console-sounds/click_002.ogg";
import click3 from "./assets/console-sounds/click_003.ogg";
import confirm1 from "./assets/console-sounds/confirmation_001.ogg";
import confirm2 from "./assets/console-sounds/confirmation_002.ogg";
import confirm3 from "./assets/console-sounds/confirmation_003.ogg";
import back1 from "./assets/console-sounds/back_001.ogg";
import back2 from "./assets/console-sounds/back_002.ogg";
import back3 from "./assets/console-sounds/back_003.ogg";

const KEY = "xplode-console-sound-profile";
const profiles = {
  steam: { navigate: click1, select: confirm1, back: back1 },
  xbox: { navigate: click2, select: confirm2, back: back2 },
  playstation: { navigate: click3, select: confirm3, back: back3 },
};
const players = new Map();

export function getSoundProfile() {
  try { const value = localStorage.getItem(KEY); return ["auto", "steam", "xbox", "playstation", "off"].includes(value) ? value : "auto"; }
  catch { return "auto"; }
}
export function setSoundProfile(value) {
  localStorage.setItem(KEY, value);
  window.dispatchEvent(new Event("xplode-console-sound-profile-changed"));
}
export function soundProfileForController(controller) {
  const id = (controller?.id || "").toLowerCase();
  if (/playstation|dualshock|dualsense|vendor[: ]*0?54c|054c[-:]/.test(id)) return "playstation";
  if (/xbox|xinput|vendor[: ]*0?45e|045e[-:]/.test(id)) return "xbox";
  return "steam";
}
export function playConsoleSound(action, controller, override) {
  const preference = override || getSoundProfile();
  const profile = preference === "auto" ? soundProfileForController(controller) : preference;
  const source = profiles[profile]?.[action];
  if (!source) return;
  try {
    let player = players.get(source);
    if (!player) { player = new Audio(source); player.volume = 0.35; players.set(source, player); }
    player.currentTime = 0;
    player.play().catch(() => {});
  } catch { /* Audio may be unavailable on this device. */ }
}
