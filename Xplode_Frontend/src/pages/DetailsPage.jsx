import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, Link } from "react-router-dom";
import { ArrowDownToLine, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, HardDrive, Heart, Play, Plus, Star, X, MessageCircle } from "lucide-react";
import DetailsCommunity from "../components/DetailsCommunity";
import { GameLogo, StoreDrawer, WishlistShowcase } from "../components/StoreShowcase";
import StoreFooter from "../components/StoreFooter";
import LoadingIndicator from "../components/LoadingIndicator";
import ArtworkImage from "../components/ArtworkImage";
import axios from "../utils/axios";
import { recordGameView } from "../utils/gameViews";
import { addToLibrary, removeFromLibrary, getUserLibrary, addToFavorite, removeFromFavorite, getUserFavorite } from "../utils/addToLibrary";
import { useAuthToken } from "../utils/auth";
import { addSessionVisitedGame } from "../utils/sessionVisitedGames";
import "./details.css";

const imageValue = (value) => Array.isArray(value) ? imageValue(value[0]) : typeof value === "string" ? value : value?.url || value?.thumb || "";
const listValue = (value) => Array.isArray(value) ? value.map((item) => typeof item === "string" ? item : item?.description || item?.name).filter(Boolean).join(", ") : typeof value === "string" ? value : "";
const downloadStatusLabels = {
  not_configured: "Catalog not connected",
  catalog_unavailable: "Catalog unavailable",
  no_match: "No link for this game",
};
const plainText = (html) => {
  if (!html || typeof html !== "string") return "";
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<\/li>/gi, "\n"), "text/html");
  doc.querySelectorAll("video, source, script, style").forEach((el) => el.remove());
  return doc.body.textContent.trim();
};

export function ReviewSection({ appid, game, token, loginState }) {
  const [overall, setOverall] = useState({ averageRating: 0, totalRatings: 0, distribution: {} });
  const [recentReviews, setRecentReviews] = useState([]);
  const [reviewVersion, setReviewVersion] = useState(0);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState("");
  const [saved, setSaved] = useState(null);
  const [reviewError, setReviewError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    setReviewError("");

    const headers = token ? { Authorization: `Bearer ${token}` } : {};

    axios
      .get(`/games/${appid}/reviews`, { headers })
      .then((res) => {
        if (!active) return;
        const data = res.data || {};
        setRecentReviews(Array.isArray(data.recentReviews) ? data.recentReviews : []);
        if (data.overall) {
          setOverall(data.overall);
        }
        if (data.userReview) {
          setSaved(data.userReview);
          setRating(data.userReview.rating || 0);
          setReview(data.userReview.comment || "");
        } else {
          setSaved(null);
          setRating(0);
          setReview("");
        }
      })
      .catch((err) => {
        console.error("Failed to load reviews:", err);
      });

    return () => {
      active = false;
    };
  }, [appid, token, reviewVersion]);

  useEffect(() => {
    if (!confirmation) return;
    const timer = setTimeout(() => setConfirmation(""), 3000);
    return () => clearTimeout(timer);
  }, [confirmation]);

  const save = async (event) => {
    event.preventDefault();
    if (saving || confirmation) return;

    const token = localStorage.getItem("token");
    if (!token) {
      setReviewError("Please log in to submit a review.");
      return;
    }
    if (!rating) {
      setReviewError("Choose a star rating first.");
      return;
    }

    setSaving(true);
    setReviewError("");
    const comment = review.trim();

    try {
      const res = await axios.post(
        `/games/${appid}/review`,
        { rating, review: comment },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      if (res.data?.userReview) {
        setSaved(res.data.userReview);
      }
      if (res.data?.overall) {
        setOverall(res.data.overall);
      }
      setReviewVersion((version) => version + 1);
      if (!comment) setConfirmation("Rating saved");
      else setConfirmation(saved?.comment?.trim() ? "Changes saved" : "Review posted");
    } catch (err) {
      setReviewError(err.response?.data?.message || "Failed to save review. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const avgNum = overall.totalRatings > 0 ? Number(overall.averageRating).toFixed(1) : "—";
  const hasWrittenReview = Boolean(saved?.comment?.trim());
  const communityId = game?.steam_appid || game?.appid || appid;
  const gameTitle = game?.name || game?.title || "Game";

  return (
    <section className="details-reviews" id="reviews" aria-labelledby="reviews-title">
      <div className="details-section-head">
        <h2 id="reviews-title">Reviews</h2>
        <span>{token ? (saved ? (hasWrittenReview ? "Your review submitted" : "Your rating saved") : "Rate & review") : "Community ratings"}</span>
      </div>
      <div className="details-review-layout">
        <div className="details-review-summary">
          <span className="details-review-number">{avgNum}</span>
          <div>
            <div
              className="details-stars"
              aria-label={overall.totalRatings > 0 ? `${avgNum} out of 5 stars` : "No ratings yet"}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  size={19}
                  fill={Number(overall.averageRating) >= n ? "currentColor" : "none"}
                />
              ))}
            </div>
            <p>
              {overall.totalRatings > 0
                ? `Overall rating (${overall.totalRatings} ${overall.totalRatings === 1 ? "rating" : "ratings"})`
                : "No ratings yet"}
            </p>
          </div>
        </div>

        {token ? <form className="details-review-form" onSubmit={save}>
          <label>Your rating</label>
          <div className="details-rating-input" role="radiogroup" aria-label="Your star rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} ${n === 1 ? "star" : "stars"}`}
                onClick={() => {
                  setRating(n);
                  setReviewError("");
                  setConfirmation("");
                }}
              >
                <Star size={24} fill={rating >= n ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <label htmlFor="game-review">
            Your review <span>optional</span>
          </label>
          <textarea
            id="game-review"
            value={review}
            maxLength={1000}
            onChange={(e) => {
              setReview(e.target.value);
              setConfirmation("");
            }}
            placeholder="Share your experience with this game"
          />
          <div className="details-review-footer">
            {reviewError && <p className="details-review-message" role="alert">{reviewError}</p>}
            <button type="submit" disabled={saving || Boolean(confirmation)} className={confirmation ? "is-confirmed" : undefined}>
              {confirmation && <Check size={16} aria-hidden="true" />}
              {saving ? "Saving..." : confirmation || (saved ? "Update review" : "Save review")}
            </button>
          </div>
          <span className="sr-only" role="status">{confirmation}</span>
        </form> : <div className="details-review-login">
          <p>Want to share your thoughts?</p>
          <span>Log in to rate and review this game.</span>
          <Link to="/login" state={loginState}>Log in</Link>
        </div>}
      </div>

      {token && saved && (
        <div className="details-saved-review">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>{hasWrittenReview ? "Your review" : "Your rating"}</strong>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#facc15" }}>
              <Star size={15} fill="currentColor" /> {saved.rating} / 5
            </span>
          </div>
          {hasWrittenReview && <p>{saved.comment}</p>}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "10px" }}>
            <span style={{ color: "#666", fontSize: "11px" }}>
              {saved.updatedAt ? `Updated ${new Date(saved.updatedAt).toLocaleDateString()}` : ""}
            </span>
          </div>
        </div>
      )}

      {recentReviews.length > 0 && <div className="details-recent-reviews" aria-label="Recent player reviews">
        <h3>What players are saying</h3>
        {recentReviews.map((item) => <article className="details-saved-review" key={item.id}>
          <div><strong>{item.author}</strong><span><Star size={14} fill="currentColor" aria-hidden="true" /> {item.rating} / 5</span></div>
          <p>{item.comment}</p>
        </article>)}
      </div>}

      <div
        style={{
          marginTop: "16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 18px",
          background: "rgba(255, 255, 255, 0.03)",
          borderRadius: "8px",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <MessageCircle size={18} style={{ color: "#a1a1aa", flexShrink: 0 }} />
          <span style={{ fontSize: "13px", color: "#d4d4d8" }}>
            See what other players say in the <strong>xp/{gameTitle}</strong> community discussions.
          </span>
        </div>
        <Link
          to={`/community/${encodeURIComponent(communityId)}`}
          state={{ communityGame: game }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            color: "#fff",
            fontSize: "12px",
            fontWeight: 600,
            textDecoration: "none",
            background: "rgba(255, 255, 255, 0.1)",
            padding: "7px 14px",
            borderRadius: "999px",
            transition: "all 0.2s ease",
          }}
        >
          Community Feed <ArrowUpRight size={14} />
        </Link>
      </div>
    </section>
  );
}

function MediaGallery({ game }) {
  const screenshots = Array.isArray(game.screenshots) ? game.screenshots.map((item) => ({ type: "image", src: item.path_full || item.path_thumbnail || item.url, thumb: item.path_thumbnail || item.path_full || item.url })).filter((item) => item.src) : [];
  const movies = Array.isArray(game.movies) ? game.movies.map((item) => ({ type: "video", src: item.webm?.max || item.webm?.["480"] || item.mp4?.max || item.mp4?.["480"], thumb: item.thumbnail })).filter((item) => item.src) : [];
  const items = [...movies, ...screenshots];
  const [active, setActive] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  const current = items[active] || items[0];
  useEffect(() => {
    if (!viewerOpen) return;
    const handleKey = (event) => {
      if (event.key === "Escape") setViewerOpen(false);
      if (event.key === "ArrowRight" && items.length > 1) setActive((index) => (index + 1) % items.length);
      if (event.key === "ArrowLeft" && items.length > 1) setActive((index) => (index - 1 + items.length) % items.length);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [viewerOpen, items.length]);
  if (!items.length) return null;
  return <div className="details-media" aria-label="Screenshots and videos">
    <div className="details-media-heading"><span>Screenshots &amp; videos</span><span>{items.length}</span></div>
    <div className="details-media-thumbs">{items.map((item, i) => <button key={`${item.src}-${i}`} type="button" onClick={() => { setActive(i); setViewerOpen(true); }} aria-label={`Open ${item.type === "video" ? "video" : "screenshot"} ${i + 1}`}>
      {item.thumb && <ArtworkImage src={item.thumb} alt="" loading="lazy" />}{item.type === "video" && <span className="details-media-play"><Play size={16} fill="currentColor" aria-hidden="true" /></span>}
    </button>)}</div>
    {viewerOpen && current && createPortal(<div className="details-media-overlay" role="dialog" aria-modal="true" aria-label={`${game.name} media viewer`} onClick={() => setViewerOpen(false)}>
      <button className="details-media-close" type="button" onClick={() => setViewerOpen(false)} aria-label="Close media viewer"><X size={22} /></button>
      <div className="details-media-viewer" onClick={(event) => event.stopPropagation()}>
        {current.type === "video" ? <video key={current.src} controls autoPlay poster={current.thumb} src={current.src} /> : <ArtworkImage src={current.src} alt={`${game.name} screenshot ${active + 1}`} />}
        {items.length > 1 && <><button className="details-media-nav is-previous" type="button" onClick={() => setActive((active - 1 + items.length) % items.length)} aria-label="Previous media"><ChevronLeft size={24} /></button><button className="details-media-nav is-next" type="button" onClick={() => setActive((active + 1) % items.length)} aria-label="Next media"><ChevronRight size={24} /></button></>}
        <span className="details-media-count">{active + 1} / {items.length}</span>
      </div>
    </div>, document.body)}
  </div>;
}

function AboutGame({ game }) {
  const [expanded, setExpanded] = useState(false);
  const text = plainText(game.about_the_game) || plainText(game.description) || "No description available.";
  let preview = text.slice(0, 500).split("\n").slice(0, 6).join("\n");
  if (preview.length === 500 && /\S/.test(text[500] || "")) preview = preview.replace(/\s+\S*$/, "");
  const truncated = preview.length < text.length;
  const display = truncated && !expanded ? `${preview.trimEnd()}…` : text;

  return <section className="details-about"><div className="details-section-head"><h2>About this game</h2></div><p id="about-game-text">{display}</p>{truncated && <button type="button" className="details-about-toggle" aria-expanded={expanded} aria-controls="about-game-text" onClick={() => setExpanded((value) => !value)}>{expanded ? "Show less" : "Show more"}<ChevronDown size={15} aria-hidden="true" /></button>}</section>;
}

function RecommendedGames() {
  const [sections, setSections] = useState([]);
  const [wishlistGames, setWishlistGames] = useState([]);
  useEffect(() => {
    let active = true;
    axios.get("/games/store-sections").then((response) => {
      if (active) setSections(Array.isArray(response.data.sections) ? response.data.sections : []);
    }).catch((error) => console.error("Failed to fetch recommended games:", error));
    getUserFavorite().then((items) => { if (active) setWishlistGames(Array.isArray(items) ? items : []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  return <div className="details-recommendations">
    {sections.filter((section) => section.id === "trending").map((section) => <StoreDrawer key={section.id} title={section.title} games={section.games} />)}
    <WishlistShowcase games={wishlistGames} />
    {sections.filter((section) => section.id === "action").map((section) => <StoreDrawer key={section.id} title={section.title} games={section.games} />)}
  </div>;
}

export default function DetailsPage() {
  const { appid } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const token = useAuthToken();
  const loginState = { from: `${location.pathname}${location.search}${location.hash}` };
  const [game, setGame] = useState(null);
  const [library, setLibrary] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [heroSourceIndex, setHeroSourceIndex] = useState(0);
  const [catalogDownload, setCatalogDownload] = useState(null);
  const loadedAppId = game?.steam_appid || game?.appid;

  useEffect(() => {
    if (!loadedAppId || Number(loadedAppId) !== Number(appid)) return;
    const controller = new AbortController();
    axios.get(`/games/game/${encodeURIComponent(appid)}/download`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setCatalogDownload({ appid, link: data.download, status: data.status });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalogDownload({ appid, link: null, status: "catalog_unavailable" });
      });
    return () => controller.abort();
  }, [appid, loadedAppId]);

  useEffect(() => {
    let active = true;
    document.querySelector(".game-details-scroll")?.scrollTo({ top: 0 });
    setLoading(true); setError(""); setGame(null); setHeroSourceIndex(0);
    axios.get(`/games/game/${appid}`).then((res) => {
      if (active) {
        setGame(res.data);
        addSessionVisitedGame(res.data);
        recordGameView(appid);
        window.dispatchEvent(new Event("xplode:catalog-updated"));
      }
    }).catch((err) => { if (active) setError(err.response?.data?.message || "Unable to load this game."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [appid]);
  useEffect(() => {
    if (!token) { setLibrary([]); setFavorites([]); return; }
    let active = true;
    Promise.allSettled([getUserLibrary(), getUserFavorite()]).then(([owned, wished]) => {
      if (!active) return;
      if (owned.status === "fulfilled" && Array.isArray(owned.value)) setLibrary(owned.value);
      if (wished.status === "fulfilled" && Array.isArray(wished.value)) setFavorites(wished.value);
    });
    return () => { active = false; };
  }, [token]);

  const id = game?.steam_appid || game?.appid || appid;
  const inLibrary = library.some((item) => String(item.steam_appid) === String(id));
  const inFavorites = favorites.some((item) => String(item.steam_appid) === String(id));
  const toggle = async (kind) => {
    if (!token) { navigate("/login", { state: loginState }); return; }
    if (busy) return;
    const isLibrary = kind === "library";
    const present = isLibrary ? inLibrary : inFavorites;
    if (present && !window.confirm(`Remove this game from your ${isLibrary ? "library" : "wishlist"}?`)) return;
    const data = { steam_appid: id, name: game.name || game.title, portrait_image: game.portrait_image || game.capsule_image || game.header_image, hero_image: { url: imageValue(game.hero_image) || game.background_raw || game.background || game.header_image, thumb: imageValue(game.hero_image) || game.background || game.header_image }, developers: game.developers || game.developer, publishers: game.publishers || [game.publisher].filter(Boolean), categories: game.categories || [], movies: game.movies || [] };
    setBusy(kind);
    try {
      const setList = isLibrary ? setLibrary : setFavorites;
      if (present) { await (isLibrary ? removeFromLibrary(id) : removeFromFavorite(id)); setList((previous) => previous.filter((item) => String(item.steam_appid) !== String(id))); }
      else { const result = await (isLibrary ? addToLibrary(data) : addToFavorite(data)); setList((previous) => [...previous, result.game || data]); }
    } catch (err) { window.alert(err?.message || (typeof err === "string" ? err : "Unable to update your collection.")); }
    finally { setBusy(""); }
  };

  if (loading) return <div className="details-state"><LoadingIndicator label="Loading game" /></div>;
  if (error || !game) return <div className="details-state"><p>{error || "Game not found."}</p><button onClick={() => navigate(-1)}>Go back</button></div>;
  const name = game.name || game.title || "Game";
  // Sekiro's 2× URL returns 404, so start with the standard hero for that game.
  const steamHero2x = Number(id) === 814380
    ? null
    : `https://shared.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero_2x.jpg`;
  const heroSources = [...new Set([
    steamHero2x,
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`,
    imageValue(game.hero_image),
    game.background_raw,
    game.background,
    game.header_image,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero_2x.jpg`,
  ].filter(Boolean))];
  const hero = heroSources[heroSourceIndex];
  const genres = Array.isArray(game.genres) ? game.genres.map((g) => typeof g === "string" ? g : g.description || g.name).filter(Boolean) : [];
  const downloadResult = catalogDownload?.appid === appid ? catalogDownload : null;
  const download = downloadResult?.link;
  const unavailableLabel = downloadResult ? downloadStatusLabels[downloadResult.status] || "Unavailable" : "Checking availability…";
  const downloads = [
    { name: "Steam", icon: "/New Assets/Steam.svg", href: `https://store.steampowered.com/app/${id}/`, price: game.steam_base_price || null },
    { name: "Epic Games", icon: "/New Assets/Epic Games.svg", href: `https://store.epicgames.com/en-US/browse?q=${encodeURIComponent(name)}` },
    { name: "Xbox", icon: "/Slider/Xbox.svg", href: `https://www.xbox.com/en-us/search?q=${encodeURIComponent(name)}` },
    {
      name: "Pirate",
      icon: "/New Assets/Pirate.svg",
      href: download?.url,
      isDownload: true,
      unavailableLabel,
    },
  ];
  const requirements = game.pc_requirements || {};
  return <div className="game-details-page">
    <section className="details-hero">
      {hero && <ArtworkImage key={hero} className="details-hero-image" src={hero} alt="" fetchPriority="high" onError={() => setHeroSourceIndex(heroSourceIndex + 1)} />}
      <div className="details-hero-content">
        <div className="details-logo"><GameLogo key={id} game={game} variant="details" /></div>
        <div className="details-genres">{genres.slice(0, 3).map((genre) => <span key={genre}>{genre}</span>)}</div>
        <p>{plainText(game.description || game.short_description)}</p>
        {game.steam_storage_required && <div className="details-storage">
          <HardDrive size={15} aria-hidden="true" />
          <span>Storage required</span>
          <strong>{game.steam_storage_required}</strong>
        </div>}
        <div className="details-hero-actions">
          <button className="details-action-primary" type="button" disabled={!!busy} onClick={() => toggle("library")}>{inLibrary ? <Check size={17} /> : <Plus size={17} />}{inLibrary ? "In library" : "Add game"}</button>
          <button className="details-action-secondary" type="button" disabled={!!busy} onClick={() => toggle("wishlist")}><Heart size={17} fill={inFavorites ? "currentColor" : "none"} />{inFavorites ? "Wishlisted" : "Wishlist"}</button>
          <a className="details-action-secondary" href="#reviews"><Star size={17} /> {token ? "Rate" : "Reviews"}</a>
        </div>
      </div>
      <MediaGallery key={appid} game={game} />
    </section>
    <div className="details-body">
    <div className="details-information">
      <section className="details-downloads">
        <div className="details-section-head"><h2>Download options</h2></div>
        <div className="details-download-list">
          {downloads.map((option) => <div className="details-download-row" key={option.name}>
            <div><img src={option.icon} alt="" /><span>{option.name}</span></div>
            <div className="details-download-actions">
              {option.price !== undefined && (option.price ? <span className="details-steam-price">
                {option.price}
                {option.price !== "Free" && <span className="details-steam-price-help">
                  <button type="button" aria-label="About the Steam price" aria-describedby="details-steam-price-tooltip">
                    <CircleHelp size={15} aria-hidden="true" />
                  </button>
                  <span id="details-steam-price-tooltip" className="details-steam-price-tooltip" role="tooltip">
                    This is the price before discounts. Visit the game’s page on Steam for current offers.
                  </span>
                </span>}
              </span> : <span className="details-unavailable">Price unavailable</span>)}
              {option.isDownload && <span className="details-steam-price-help details-pirate-help">
                <button type="button" aria-label="About Pirate download links" aria-describedby="details-pirate-tooltip">
                  <CircleHelp size={15} aria-hidden="true" />
                </button>
                <span id="details-pirate-tooltip" className="details-steam-price-tooltip details-pirate-tooltip" role="tooltip">
                  Xplode does not own these games and only provides links. Links come from third-party sources; see the <strong>Reddit Piracy Megathread</strong> for more information. We are not responsible for harm caused by downloads.
                </span>
              </span>}
              {option.href ? <a href={option.href} target="_blank" rel="noopener noreferrer" onClick={option.isDownload && window.__XPLODE_DESKTOP__?.openDownloadPage ? (event) => { event.preventDefault(); window.__XPLODE_DESKTOP__.openDownloadPage(option.href).catch(() => {}); } : undefined}>
                {option.isDownload ? "Download" : "Visit store"}
                {option.isDownload ? <ArrowDownToLine size={15} aria-hidden="true" /> : <ArrowUpRight size={15} aria-hidden="true" />}
              </a> : <span className="details-unavailable">{option.unavailableLabel || "Unavailable"}</span>}
            </div>
          </div>)}
        </div>
      </section>
      <section className="details-metadata"><div className="details-section-head"><h2>Game details</h2></div><dl>{[["Release date", typeof game.release_date === "object" ? game.release_date?.date : game.release_date], ["Developer", listValue(game.developers || game.developer)], ["Publisher", listValue(game.publishers || game.publisher)], ["Genres", genres.join(", ")]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value || "Not available"}</dd></div>)}</dl></section>
    </div>
    <ReviewSection key={appid} appid={appid} game={game} token={token} loginState={loginState} />
    <DetailsCommunity key={id} game={game} appid={id} artworkSources={[...new Set([
      imageValue(game.hero_image), game.background_raw, ...heroSources,
    ].filter((source) => source && source !== "/default-game-cover.jpg"))]} />
    <AboutGame key={appid} game={game} />
    {(requirements.minimum || requirements.recommended) && <section className="details-requirements"><div className="details-section-head"><h2>System requirements</h2></div><div>{[["Minimum", requirements.minimum], ["Recommended", requirements.recommended]].filter(([, value]) => value).map(([label, value]) => <article key={label}><h3>{label}</h3><p>{plainText(value)}</p></article>)}</div></section>}
    <RecommendedGames />
    <StoreFooter />
    </div>
  </div>;
}
