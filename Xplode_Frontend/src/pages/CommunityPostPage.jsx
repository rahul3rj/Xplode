import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import CommunityPost from "../components/CommunityPost";
import LoadingIndicator from "../components/LoadingIndicator";
import axios from "../utils/axios";
import { getCommunityActivity } from "../utils/communityActivity";
import { getDemoPosts, updateDemoPost } from "../utils/communityDemo";
import { getCurrentUserId } from "../utils/streamFavorites";
import { COMMUNITY_REVIEW_EVENT, COMMUNITY_VOTE_EVENT, broadcastVoteUpdate } from "../utils/communitySync";
import { toCommunityReview } from "../utils/communityReviews";
import "./community.css";

function readLocalPosts(key) {
  const value = JSON.parse(localStorage.getItem(key) || "[]");
  if (!Array.isArray(value)) throw new Error("Invalid post data");
  return value;
}

export default function CommunityPostPage({ gameId, selectedPostId, embedded = false, refreshToken = 0, onPostsChanged }) {
  const params = useParams();
  const name = gameId || params.name;
  const postId = selectedPostId || params.postId;
  return <CommunityPostPageContent key={`${name}-${postId}`} name={name} postId={postId} embedded={embedded} refreshToken={refreshToken} onPostsChanged={onPostsChanged} />;
}

function CommunityPostPageContent({ name, postId, embedded, refreshToken, onPostsChanged }) {
  const location = useLocation();
  const key = `xplode-community-posts-${name}`;
  const demoPost = getDemoPosts().find((item) => item.id === postId && item.communityGameId === name);
  const [post, setPost] = useState(() => {
    try { return demoPost || readLocalPosts(key).find((item) => item.id === postId) || null; }
    catch { return demoPost || null; }
  });
  const [game, setGame] = useState(() => location.state?.communityGame || getCommunityActivity()[name]?.game || { steam_appid: name, name: demoPost?.gameName || "Game community" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(() => /^(review|post)-/.test(postId || ""));

  useEffect(() => {
    let active = true;
    if (postId?.startsWith("review-")) {
      setLoading(true);
      const dbId = postId.replace(/^review-/, "");
      axios
        .get("/community/reviews", { params: { appid: name } })
        .then((res) => {
          const list = Array.isArray(res.data) ? res.data : [];
          const found = list.find((r) => String(r._id) === dbId);
          if (active) { setPost(toCommunityReview(found, game?.name)); setError(""); }
        })
        .catch(() => {
          if (active) setError("Could not load this review.");
        }).finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }

    if (postId?.startsWith("post-")) {
      setLoading(true);
      const dbId = postId.replace(/^post-/, "");
      axios
        .get("/community/posts", { params: { appid: name } })
        .then((res) => {
          const list = Array.isArray(res.data) ? res.data : [];
          const found = list.find((p) => String(p._id) === dbId || String(p.id) === postId);
          if (active) { setPost(found || null); setError(""); }
        })
        .catch(() => {
          if (active) setError("Could not load this post.");
        }).finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }

    try { setPost(getDemoPosts().find((item) => item.id === postId && item.communityGameId === name) || readLocalPosts(key).find((item) => item.id === postId) || null); }
    catch { setError("Could not load the post saved on this device."); }
    setLoading(false);
    return () => { active = false; };
  }, [key, name, postId, refreshToken, game?.name]);

  useEffect(() => {
    let active = true;
    axios.get(`/games/game/${encodeURIComponent(name)}`).then(({ data }) => {
      if (active && data && typeof data === "object" && (data.steam_appid || data.appid || data.id)) setGame(data);
    }).catch(() => {});
    return () => { active = false; };
  }, [name]);

  useEffect(() => {
    const handleReviewChange = ({ detail }) => {
      if (!detail?._id || `review-${detail._id}` !== postId || String(detail.steam_appid) !== String(name)) return;
      const review = toCommunityReview(detail, game?.name);
      setPost((previous) => review && { ...review, vote: previous?.vote ?? review.vote, comments: previous?.comments ?? review.comments });
    };
    window.addEventListener(COMMUNITY_REVIEW_EVENT, handleReviewChange);
    return () => window.removeEventListener(COMMUNITY_REVIEW_EVENT, handleReviewChange);
  }, [name, postId, game?.name]);

  useEffect(() => {
    const handleVoteEvent = (event) => {
      const data = event.detail;
      if (!data || !post) return;

      const myId = getCurrentUserId();
      const isCaller = myId && String(data.userId) === String(myId);

      const targetId = String(data.reviewId || data.postId || data.id);
      const currentId = String(post.dbId || post._id || post.id).replace(/^(review|post)-/, "");

      if (targetId === currentId) {
        setPost((prev) => ({
          ...prev,
          score: data.score,
          likesCount: data.likesCount,
          dislikesCount: data.dislikesCount,
          vote: isCaller ? data.vote : prev.vote,
        }));
      }
    };

    window.addEventListener(COMMUNITY_VOTE_EVENT, handleVoteEvent);
    return () => {
      window.removeEventListener(COMMUNITY_VOTE_EVENT, handleVoteEvent);
    };
  }, [post]);

  const save = (update) => {
    try {
      if (post.demo) {
        if (!updateDemoPost(post.id, update)) throw new Error("Could not save post");
        setPost(getDemoPosts().find((item) => item.id === post.id && item.communityGameId === name));
      } else {
        const current = readLocalPosts(key);
        if (!current.some((item) => item.id === post.id)) throw new Error("Post not found");
        const next = current.map((item) => item.id === post.id ? update(item) : item);
        localStorage.setItem(key, JSON.stringify(next));
        setPost(next.find((item) => item.id === post.id));
      }
      setError(""); onPostsChanged?.(); return true;
    } catch { setError("Could not save your changes on this device."); return false; }
  };
  const addComment = async (_id, body) => {
    const rawId = post?._id || (String(post?.id).startsWith("post-") ? post.id.replace(/^post-/, "") : null);
    if (rawId) {
      const token = localStorage.getItem("token");
      if (!token) return false;
      try {
        const res = await axios.post(`/community/posts/${rawId}/comment`, { body }, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.data?.comment) {
          setPost((prev) => ({ ...prev, comments: [...(prev.comments || []), res.data.comment] }));
          return true;
        }
      } catch { return false; }
    } else {
      return save((item) => ({ ...item, comments: [...(item.comments || []), { id: crypto.randomUUID(), body, createdAt: new Date().toISOString() }] }));
    }
  };
  const vote = async (_id, value) => {
    const isReview = post?.isReview || String(post?.id || "").startsWith("review-");
    const token = localStorage.getItem("token");
    const myId = getCurrentUserId();

    if (isReview) {
      const reviewId = String(post?.dbId || post?._id || post?.id).replace(/^review-/, "");
      if (token && reviewId) {
        const prevVote = post.vote || 0;
        const currentLikes = post.likesCount !== undefined ? post.likesCount : Math.max(0, post.score || 0);
        let nextLikes = currentLikes;
        if (value === 1 && prevVote !== 1) nextLikes = currentLikes + 1;
        else if (value !== 1 && prevVote === 1) nextLikes = Math.max(0, currentLikes - 1);

        broadcastVoteUpdate({
          reviewId,
          isReview: true,
          score: (post.score || 0) + (value - prevVote),
          likesCount: nextLikes,
          dislikesCount: post.dislikesCount || 0,
          userId: myId,
          vote: value,
        });

        try {
          const res = await axios.post(`/community/reviews/${reviewId}/vote`, { vote: value });
          broadcastVoteUpdate({
            reviewId,
            isReview: true,
            score: res.data.score,
            likesCount: res.data.likesCount,
            dislikesCount: res.data.dislikesCount,
            userId: myId,
            vote: res.data.vote,
          });
        } catch (err) {
          console.error("Failed to vote on review:", err);
          broadcastVoteUpdate({
            reviewId,
            isReview: true,
            score: post.score || 0,
            likesCount: currentLikes,
            dislikesCount: post.dislikesCount || 0,
            userId: myId,
            vote: prevVote,
          });
        }
      }
      return;
    }

    const rawId = String(post?._id || post?.id || "").replace(/^post-/, "");
    if (rawId) {
      if (!token) return;
      const prevVote = post.vote || 0;
      const currentLikes = post.likesCount !== undefined ? post.likesCount : Math.max(0, post.score || 0);
      let nextLikes = currentLikes;
      if (value === 1 && prevVote !== 1) nextLikes = currentLikes + 1;
      else if (value !== 1 && prevVote === 1) nextLikes = Math.max(0, currentLikes - 1);

      broadcastVoteUpdate({
        postId: rawId,
        isReview: false,
        score: (post.score || 0) + (value - prevVote),
        likesCount: nextLikes,
        dislikesCount: post.dislikesCount || 0,
        userId: myId,
        vote: value,
      });

      try {
        const res = await axios.post(`/community/posts/${rawId}/vote`, { vote: value });
        broadcastVoteUpdate({
          postId: rawId,
          isReview: false,
          score: res.data.score,
          likesCount: res.data.likesCount,
          dislikesCount: res.data.dislikesCount,
          userId: myId,
          vote: res.data.vote,
        });
      } catch {
        broadcastVoteUpdate({
          postId: rawId,
          isReview: false,
          score: post.score || 0,
          likesCount: currentLikes,
          dislikesCount: post.dislikesCount || 0,
          userId: myId,
          vote: prevVote,
        });
      }
    } else {
      save((item) => ({ ...item, vote: value }));
    }
  };
  const communityPath = `/community/${encodeURIComponent(name)}`;
  const requestedReturn = location.state?.returnTo;
  const returnTo = typeof requestedReturn === "string" && requestedReturn.startsWith("/community/") && requestedReturn !== location.pathname ? requestedReturn : "/community/home";
  const backLabel = returnTo.startsWith("/community/live/") ? "Back to stream" : returnTo === "/community/home" ? "Back to feed" : "Back to community";

  const content = <div className={embedded ? "community-post-page community-post-page--embedded" : "community-content community-post-page"}>
    <div className="community-post-page-heading"><Link className="community-icon-back" to={returnTo} state={{ communityGame: game }} aria-label={backLabel} title={backLabel}><ArrowLeft size={18} /></Link>{post && <><span>COMMUNITY DISCUSSION</span><Link className="community-post-page-game-link" to={communityPath} state={{ communityGame: game }}>{game.name || game.title || "Game"} <ArrowUpRight size={15} /></Link></>}</div>
    {post ? <div className="community-post-page-layout"><div className="community-post-page-body"><CommunityPost key={post.id} post={post} game={game} onComment={addComment} onVote={vote} showComments />{error && <p className="community-error" role="alert">{error}</p>}</div></div> : loading ? <div className="community-state"><LoadingIndicator label="Loading post" /></div> : error ? <div className="community-state" role="alert"><p>{error}</p><Link to={returnTo}>Go back</Link></div> : <div className="community-state"><h1>Post not found</h1><p>This post may not be available.</p><Link to={returnTo}>Go back</Link></div>}
  </div>;
  return embedded ? content : <div className="community-page">{content}</div>;
}
