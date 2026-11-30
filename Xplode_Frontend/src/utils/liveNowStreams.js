let liveNowStreams = [];

const supported = (stream) => stream && typeof stream.id === "string" && stream.id && ["kick", "twitch"].includes(stream.platform);

export function rememberLiveNowStreams(streams) {
  const seen = new Set();
  liveNowStreams = (Array.isArray(streams) ? streams : []).filter((stream) => {
    if (!supported(stream) || seen.has(stream.id)) return false;
    seen.add(stream.id);
    return true;
  });
  return liveNowStreams;
}

export function readLiveNowStreams() {
  return liveNowStreams;
}

// Keep the order the user saw, remove channels that ended, and append new ones.
export function reconcileLiveNowStreams(previous, latest) {
  const available = new Map((Array.isArray(latest) ? latest : []).filter(supported).map((stream) => [stream.id, stream]));
  const ordered = [];
  for (const stream of Array.isArray(previous) ? previous : []) {
    if (!available.has(stream.id)) continue;
    ordered.push(available.get(stream.id));
    available.delete(stream.id);
  }
  ordered.push(...available.values());
  const firstKick = ordered.findIndex((stream) => stream.platform === "kick");
  if (firstKick > 0) ordered.unshift(...ordered.splice(firstKick, 1));
  return ordered;
}

export function liveNowNeighbors(streams, streamId) {
  const index = streams.findIndex((stream) => stream.id === streamId);
  return {
    previous: index > 0 ? streams[index - 1] : null,
    next: index < 0 ? streams[0] || null : streams[index + 1] || null,
  };
}
