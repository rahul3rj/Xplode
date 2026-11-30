import axios from "./axios";

// The server identifies the current broadcast and deduplicates each signed-in user.
export function recordLiveStreamView(stream) {
  const id = stream?.creatorId;
  if (!id || !["twitch", "kick"].includes(stream.platform)) return;
  axios.post(`/creators/${encodeURIComponent(id)}/live-view`).catch(() => {});
}
