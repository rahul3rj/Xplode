export function toCommunityReview(review, fallbackName) {
  const body = typeof review?.comment === "string" ? review.comment.trim() : "";
  if (!review?._id || !body) return null;

  const likesCount = review.likesCount ?? (Array.isArray(review.likes) ? review.likes.length : Number(review.likes) || 0);
  const dislikesCount = review.dislikesCount ?? (Array.isArray(review.dislikes) ? review.dislikes.length : Number(review.dislikes) || 0);
  return {
    id: `review-${review._id}`,
    dbId: review._id,
    _id: review._id,
    communityGameId: String(review.steam_appid),
    gameName: review.gameName || fallbackName || `Game ${review.steam_appid}`,
    author: review.user?.username ? `@${review.user.username}` : review.user?.name || "Player",
    authorId: review.user?._id,
    authorPic: review.user?.profilePic,
    rating: review.rating,
    isReview: true,
    title: `Player Review: ${review.rating} / 5 Stars`,
    body,
    createdAt: review.createdAt,
    score: review.score ?? likesCount - dislikesCount,
    likesCount,
    dislikesCount,
    vote: review.vote ?? 0,
    comments: [],
  };
}

export function applyCommunityReviewChange(posts, review, fallbackName) {
  if (!review?._id) return posts;
  const id = `review-${review._id}`;
  const existing = posts.find((item) => item.id === id);
  const post = toCommunityReview(review, existing?.gameName || fallbackName);
  if (!post) return existing ? posts.filter((item) => item.id !== id) : posts;
  if (!existing) return [post, ...posts];
  return posts.map((item) => item.id === id ? { ...post, vote: item.vote ?? post.vote, comments: item.comments ?? post.comments } : item);
}
