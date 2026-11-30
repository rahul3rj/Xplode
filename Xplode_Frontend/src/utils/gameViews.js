import axios from "./axios";

export function recordGameView(appid) {
  if (!/^[1-9]\d{0,9}$/.test(String(appid))) return;
  axios.post(`/games/game/${appid}/view`).catch((error) => console.error("Could not record game view:", error));
}
