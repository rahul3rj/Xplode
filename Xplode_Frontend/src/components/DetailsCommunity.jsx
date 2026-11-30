import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, MessageCircle } from "lucide-react";
import ArtworkImage from "./ArtworkImage";
import LoadingIndicator from "./LoadingIndicator";
import axios from "../utils/axios";

export default function DetailsCommunity({ game, appid, artworkSources }) {
  const [artworkIndex, setArtworkIndex] = useState(0);
  const [discussion, setDiscussion] = useState({ status: "loading", post: null });
  const gameName = game.name || game.title || "Game";
  const communityPath = `/community/${encodeURIComponent(appid)}`;
  const communityState = { communityGame: game };
  const artwork = artworkSources[artworkIndex];

  useEffect(() => {
    const controller = new AbortController();
    axios.get("/community/posts", { params: { appid, limit: 1 }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const post = Array.isArray(data) && data.find((item) => item?.id && item.title && String(item.communityGameId) === String(appid));
        setDiscussion({ status: "ready", post: post || null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setDiscussion({ status: "error", post: null });
      });
    return () => controller.abort();
  }, [appid]);

  const { post, status } = discussion;
  const replyCount = post?.comments?.length || 0;

  return <section className="details-community" aria-labelledby="details-community-heading">
    <div className="details-section-head"><h2 id="details-community-heading">Community</h2></div>
    <div className="details-community-card">
      <div className="details-community-banner">
        {artwork && <ArtworkImage key={artwork} className="details-community-art" src={artwork} alt="" loading="lazy" onError={() => setArtworkIndex(artworkIndex + 1)} />}
        <div className="details-community-intro">
          <h3>{gameName}</h3>
          <Link className="details-community-open" to={communityPath} state={communityState}>
            View community <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="details-community-discussion">
        <h3><MessageCircle size={16} aria-hidden="true" /> Recent discussion</h3>
        {status === "loading" ? <div className="details-community-preview-state"><LoadingIndicator small label="Loading discussion" /></div>
          : post ? <Link className="details-community-preview" to={`${communityPath}/post/${encodeURIComponent(post.id)}`} state={{ ...communityState, returnTo: communityPath }}>
            <span className="details-community-post-title"><strong>{post.title}</strong><ArrowUpRight size={15} aria-hidden="true" /></span>
            {post.body && <span className="details-community-excerpt">{post.body}</span>}
            <span className="details-community-post-meta">
              <span>{post.author || "Player"}</span>
              <span>{replyCount} {replyCount === 1 ? "reply" : "replies"}</span>
            </span>
          </Link>
          : <div className="details-community-preview-state">{status === "error" ? "Discussion preview unavailable" : "No discussions yet"}</div>}
      </div>
    </div>
  </section>;
}
