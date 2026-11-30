export function kickCreatorAvatarUrl(creator) {
  const handle = creator?.handle || creator?.channel;
  if (creator?.platform === "kick" && typeof handle === "string" && /^[a-z0-9_.-]{3,50}$/i.test(handle)) {
    return `https://unavatar.io/kick/${encodeURIComponent(handle)}?fallback=false`;
  }
  return "";
}

export function creatorAvatarUrl(creator) {
  return creator?.avatarUrl || kickCreatorAvatarUrl(creator);
}

export function handleCreatorAvatarError(event, creator, onFailure) {
  const fallback = kickCreatorAvatarUrl(creator);
  if (fallback && event.currentTarget.src !== fallback) event.currentTarget.src = fallback;
  else onFailure();
}
