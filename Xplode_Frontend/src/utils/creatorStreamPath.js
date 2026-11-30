export function creatorStreamPath(creatorId) {
  return `/community/live/${encodeURIComponent(`creator-${creatorId}`)}`;
}
