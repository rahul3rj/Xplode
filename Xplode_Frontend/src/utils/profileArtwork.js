export const DEFAULT_PROFILE_AVATAR = "/profile/default-profile-avatar.webp";
export const DEFAULT_PROFILE_BANNER = "/profile/default-profile-banner.webp";

export function profileImageSrc(image, fallback = DEFAULT_PROFILE_AVATAR) {
  if (typeof image === "string") return image.trim() || fallback;
  if (typeof image?.data === "string" && image.data) {
    return `data:${image.contentType || "image/jpeg"};base64,${image.data}`;
  }
  return fallback;
}
