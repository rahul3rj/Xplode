import { cloneElement, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Gamepad2, MessageCircle, RefreshCw, Search, UserPlus, UserCheck, Clock, X } from "lucide-react";
import { getUserLibrary, getUserFavorite } from "../utils/addToLibrary";
import { getSessionVisitedGames, SESSION_VISITED_GAMES_CHANGED } from "../utils/sessionVisitedGames";
import axios from "../utils/axios";
import { getCommunityActivity } from "../utils/communityActivity";
import CommunityPost from "./CommunityPost";
import CommunityThread from "./CommunityThread";
import CommunityComposer from "./CommunityComposer";
import CommunityPostPage from "../pages/CommunityPostPage";
import LiveStreamPage, { LiveChat } from "../pages/LiveStreamPage";
import ArtworkImage from "./ArtworkImage";
import LoadingIndicator from "./LoadingIndicator";
import { SidebarSkeleton, FeedSkeleton } from "./CommunitySkeleton";
import { getDemoPosts, updateDemoPost } from "../utils/communityDemo";
import streams from "../data/liveStreamDemo.json";
import creatorSnapshots from "../data/liveCreatorsSnapshot.json";
import { applyCommunityReviewChange, toCommunityReview } from "../utils/communityReviews";
import { getStreamFavoriteKey, getFavoriteHomies, STREAM_FAVORITES_CHANGED, getCurrentUserId } from "../utils/streamFavorites";
import { creatorAvatarUrl, handleCreatorAvatarError } from "../utils/creatorAvatar";
import { creatorStreamPath } from "../utils/creatorStreamPath";
import { usePreferences } from "../utils/preferences";
import {
  COMMUNITY_VOTE_EVENT,
  COMMUNITY_POST_EVENT,
  COMMUNITY_REVIEW_EVENT,
  broadcastVoteUpdate,
} from "../utils/communitySync";

const idOf = (game) => String(game.steam_appid || game.appid || game.id || "");
const imageUrl = (value) => Array.isArray(value) ? imageUrl(value[0]) : typeof value === "string" ? value : value?.url || value?.thumb || "";
const iconFor = (game) => imageUrl(game.portrait_image) || imageUrl(game.header_image) || imageUrl(game.capsule_image);
const threadUrl = (id) => `/community/${encodeURIComponent(id)}`;
const relativeTime = (time) => {
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};
const readPosts = () => {
  const all = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith("xplode-community-posts-")) continue;
      try {
        const posts = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(posts)) posts.forEach((post) => all.push({ ...post, communityGameId: key.slice("xplode-community-posts-".length) }));
      } catch { /* Skip malformed entries without hiding the rest of the feed. */ }
    }
  } catch { return all.filter((post) => !post.demo); }
  return all.filter((post) => !post.demo).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
};

function GameAvatar({ game }) {
  const [failed, setFailed] = useState(false);
  const icon = iconFor(game);
  return <span className="community-feed-game-avatar">{icon && !failed ? <img src={icon} alt="" onError={() => setFailed(true)} /> : <Gamepad2 size={18} aria-hidden="true" />}</span>;
}

function CommunityPicker({ games, value, onChange, locked }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const selected = games.find((game) => idOf(game) === value);
  const moveFocus = (position) => {
    const options = root.current?.querySelectorAll('[role="option"]');
    if (!options?.length) return;
    options[Math.max(0, Math.min(position, options.length - 1))].focus();
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); root.current?.querySelector(".community-picker-trigger")?.focus(); }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!open) { if (!locked) { setOpen(true); requestAnimationFrame(() => moveFocus(event.key === "ArrowUp" || event.key === "End" ? games.length - 1 : 0)); } return; }
      const options = [...(root.current?.querySelectorAll('[role="option"]') || [])];
      const index = options.indexOf(document.activeElement);
      moveFocus(event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : index + (event.key === "ArrowDown" ? 1 : -1));
    }
  };
  return <div className="community-picker" ref={root} onKeyDown={onKeyDown} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button className="community-picker-trigger" type="button" aria-label={selected ? `Community: ${gameNameFor(selected)}` : "Choose a community"} aria-haspopup="listbox" aria-expanded={open} disabled={locked} onClick={() => setOpen(!open)}><Gamepad2 size={15} aria-hidden="true" /><span>{selected ? `xp/${gameNameFor(selected)}` : "Select game"}</span><ChevronDown size={15} aria-hidden="true" /></button>
    {open && <div className="community-picker-menu" role="listbox" aria-label="Choose a game community">{games.length ? games.map((game) => {
      const id = idOf(game);
      return <button key={id} type="button" role="option" aria-selected={id === value} className="community-picker-option" onClick={() => { onChange(id); setOpen(false); root.current?.querySelector(".community-picker-trigger")?.focus(); }}>
        <GameAvatar game={game} />
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", textAlign: "left" }}>xp/{gameNameFor(game)}</span>
        {game.isInstalled ? (
          <span style={{ fontSize: "10px", color: "#4ade80", background: "rgba(74, 222, 128, 0.12)", border: "1px solid rgba(74, 222, 128, 0.25)", padding: "2px 6px", borderRadius: "4px", marginLeft: "6px", flexShrink: 0, fontWeight: 600 }}>Installed</span>
        ) : game.inLibrary ? (
          <span style={{ fontSize: "10px", color: "#60a5fa", background: "rgba(96, 165, 250, 0.12)", border: "1px solid rgba(96, 165, 250, 0.25)", padding: "2px 6px", borderRadius: "4px", marginLeft: "6px", flexShrink: 0, fontWeight: 600 }}>Library</span>
        ) : game.isFavorite ? (
          <span style={{ fontSize: "10px", color: "#f472b6", background: "rgba(244, 114, 182, 0.12)", border: "1px solid rgba(244, 114, 182, 0.25)", padding: "2px 6px", borderRadius: "4px", marginLeft: "6px", flexShrink: 0, fontWeight: 600 }}>Wishlist</span>
        ) : game.isVisited ? (
          <span style={{ fontSize: "10px", color: "#a1a1aa", background: "rgba(255, 255, 255, 0.08)", border: "1px solid rgba(255, 255, 255, 0.15)", padding: "2px 6px", borderRadius: "4px", marginLeft: "6px", flexShrink: 0 }}>Visited</span>
        ) : null}
        {id === value && <span className="community-picker-check" aria-hidden="true">✓</span>}
      </button>;
    }) : <p style={{ padding: "8px 12px", color: "#999", fontSize: "12px", margin: 0 }}>No games available.</p>}</div>}
  </div>;
}

function UserAvatar({ user }) {
  const pic = user.profilePic ? `data:${user.profilePic.contentType};base64,${user.profilePic.data}` : null;
  return <span className="community-feed-game-avatar">{pic ? <img src={pic} alt="" style={{ borderRadius: "50%" }} /> : <span style={{ display: "grid", placeItems: "center", width: "100%", height: "100%", borderRadius: "50%", background: "#313131", color: "#fff", fontSize: "13px", fontWeight: 700 }}>{(user.name || "?").charAt(0).toUpperCase()}</span>}</span>;
}

function CreatorSearchAvatar({ creator }) {
  const [failed, setFailed] = useState(false);
  const avatar = creatorAvatarUrl(creator);
  return <span className="community-feed-game-avatar">{avatar && !failed ? <img src={avatar} alt="" onError={(event) => handleCreatorAvatarError(event, creator, () => setFailed(true))} /> : <span>{(creator.name || "?").charAt(0).toUpperCase()}</span>}</span>;
}

function FriendButton({ userId }) {
  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    axios.get(`/friends/status/${userId}`).then(({ data }) => { if (active) setStatus(data.status); }).catch(() => { if (active) setStatus("none"); });
    return () => { active = false; };
  }, [userId]);

  const send = async () => {
    setBusy(true);
    try {
      const { data } = await axios.post(`/friends/request/${userId}`);
      setStatus(data.status || "request_sent");
    } catch { /* ignore */ }
    setBusy(false);
  };

  const accept = async () => {
    setBusy(true);
    try {
      const { data } = await axios.post(`/friends/accept/${userId}`);
      setStatus(data.status || "friends");
    } catch { /* ignore */ }
    setBusy(false);
  };

  if (status === "loading") return null;
  if (status === "friends") return <span className="community-lookup-friend-badge" title="Friends"><UserCheck size={15} /> Friends</span>;
  if (status === "request_sent") return <span className="community-lookup-friend-badge community-lookup-friend-badge--pending" title="Request sent"><Clock size={14} /> Pending</span>;
  if (status === "request_received") return <button type="button" className="community-lookup-friend-btn" disabled={busy} onClick={accept}><UserPlus size={14} /> Accept</button>;
  return <button type="button" className="community-lookup-friend-btn" disabled={busy} onClick={send}><UserPlus size={14} /> Add</button>;
}

function CommunitySearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [userResults, setUserResults] = useState([]);
  const [creatorResults, setCreatorResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [focused, setFocused] = useState(false);
  const term = query.trim();

  useEffect(() => {
    let active = true;
    setResults([]); setUserResults([]); setCreatorResults([]); setError(false);
    if (!term) { setLoading(false); return () => { active = false; }; }
    setLoading(true);
    const timer = setTimeout(() => {
      // Search both games and users in parallel
      Promise.allSettled([
        axios.get("/games/search", { params: { q: term } }),
        axios.get("/friends/search", { params: { q: term } }),
        axios.get("/creators/search", { params: { q: term } }),
      ]).then(([gamesRes, usersRes, creatorsRes]) => {
        if (!active) return;
        // Games
        if (gamesRes.status === "fulfilled") {
          const unique = new Map();
          (Array.isArray(gamesRes.value.data) ? gamesRes.value.data : []).forEach((game) => { const id = idOf(game); if (id && !unique.has(id)) unique.set(id, game); });
          setResults([...unique.values()]);
        } else { setResults([]); }
        // Users
        if (usersRes.status === "fulfilled") {
          setUserResults(Array.isArray(usersRes.value.data) ? usersRes.value.data : []);
        } else { setUserResults([]); }
        setCreatorResults(creatorsRes.status === "fulfilled" && Array.isArray(creatorsRes.value.data) ? creatorsRes.value.data : []);
      }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [term]);

  return <div className="community-lookup" onFocus={() => setFocused(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }} onKeyDown={(event) => { if (event.key === "Escape") { setFocused(false); event.currentTarget.querySelector("input")?.blur(); } }}>
    <div className="community-lookup-input"><Search size={16} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search games and homies" aria-label="Search games and homies" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear community search"><X size={15} /></button>}</div>
    {focused && term && <div id="community-lookup-results" className="community-lookup-results">
      {loading ? <div className="community-lookup-status"><LoadingIndicator label="Searching games & people" small /></div>
        : error ? <p className="community-lookup-status" role="alert">Could not search. Please try again.</p>
        : <>
          {creatorResults.length > 0 && <><h3>Creators</h3>{creatorResults.map((creator) => <Link key={creator._id} className="community-lookup-result" to={creatorStreamPath(creator._id)} onClick={() => { setFocused(false); setQuery(""); }}><CreatorSearchAvatar creator={creator} /><span className="community-lookup-user-info"><strong>{creator.name}</strong><small>{creator.platform} · @{creator.handle}</small></span><ArrowUpRight size={15} aria-hidden="true" /></Link>)}</>}
          {/* People results */}
          {userResults.length > 0 && <>
            <h3>People</h3>
            {userResults.map((u) => <div key={u._id} className="community-lookup-result community-lookup-result--user">
              <Link to={`/profile/${u._id}`} style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: 0, textDecoration: "none", color: "inherit" }} onClick={() => { setFocused(false); setQuery(""); }}>
                <UserAvatar user={u} />
                <span className="community-lookup-user-info">
                  <strong>{u.name}</strong>
                  {u.username && <small>@{u.username}</small>}
                </span>
              </Link>
              <FriendButton userId={u._id} />
            </div>)}
          </>}
          {/* Game results */}
          {results.length > 0 && <>
            <h3>Games</h3>
            {results.map((game) => <Link key={idOf(game)} className="community-lookup-result" to={threadUrl(idOf(game))} state={{ communityGame: game }} onClick={() => { setFocused(false); setQuery(""); }}><GameAvatar game={game} /><span>{gameNameFor(game)}</span><ArrowUpRight size={15} aria-hidden="true" /></Link>)}
          </>}
          {/* No results */}
          {!creatorResults.length && !userResults.length && !results.length && <p className="community-lookup-status">No results found.</p>}
        </>}
    </div>}
  </div>;
}

function ExpandedGame({ game, activity, inLibrary, onSelect }) {
  const id = idOf(game);
  const [details, setDetails] = useState(null);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    let active = true;
    axios.get(`/games/game/${encodeURIComponent(id)}`).then(({ data }) => { if (active) setDetails(data); }).catch(() => {});
    return () => { active = false; };
  }, [id]);
  const bannerGame = details || game;
  const banner = imageUrl(bannerGame.hero_image) || imageUrl(bannerGame.background_raw) || imageUrl(bannerGame.background) || imageUrl(bannerGame.header_image) || `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero_2x.jpg`;
  const launched = (activity.launched || 0) > (activity.opened || 0);
  const time = launched ? activity.launched : activity.opened;
  return <button type="button" className="community-game-expanded" onClick={onSelect} aria-pressed="true" aria-label={`Filter feed by ${gameNameFor(game)}`}>
    {!imageFailed && <ArtworkImage className="community-game-expanded-background" src={banner} alt="" onError={() => setImageFailed(true)} />}
    <span className="community-game-expanded-shade" />
    <span className="community-game-expanded-content"><span className="community-game-expanded-top"><span className="community-game-expanded-name"><GameAvatar game={game} /><strong>{gameNameFor(game)}</strong></span><span className="community-game-expanded-platforms"><img src="/New%20Assets/Steam.svg" alt="Steam" /><img src="/New%20Assets/Epic%20Games.svg" alt="Epic Games" /><img src="/New%20Assets/Pirate.svg" alt="Pirate" /></span></span><span className="community-game-expanded-bottom"><span>{game.isInstalled ? "Installed" : inLibrary || game.inLibrary ? "In your library" : game.isFavorite ? "In your wishlist" : game.isVisited ? "Recently visited" : game.demo ? "Demo community" : "Community"}</span>{time && <span>{launched ? "Launched" : "Opened"} {relativeTime(time)}</span>}</span></span>
  </button>;
}

function HomieRow({ stream, active, details }) {
  const [imageFailed, setImageFailed] = useState(false);
  const platform = stream.platform || "youtube";
  const platformName = { youtube: "YouTube", kick: "Kick", twitch: "Twitch" }[platform] || platform;
  const avatarUrl = creatorAvatarUrl({ ...stream, avatarUrl: details?.avatarUrl || stream.avatarUrl });
  const name = details?.name || stream.creator;
  const status = details?.status === "offline" ? "Offline" : details?.status === "unavailable" ? "Status unavailable" : null;
  useEffect(() => { setImageFailed(false); }, [avatarUrl]);
  return <Link className={`community-homie community-homie--${platform}${details?.status === "live" ? " is-live" : ""}${active ? " is-active" : ""}`} to={`/community/live/${encodeURIComponent(stream.id)}`} aria-current={active ? "page" : undefined} aria-label={`${name}, ${platformName}${details?.status === "live" ? ", live" : status ? `, ${status}` : ""}`}><span className="community-homie-avatar">{avatarUrl && !imageFailed ? <img src={avatarUrl} alt="" loading="lazy" onError={(event) => handleCreatorAvatarError(event, stream, () => setImageFailed(true))} /> : <span aria-hidden="true">{(name || "?").charAt(0).toUpperCase()}</span>}</span><span className="community-homie-info"><strong>{name}</strong><small>{platformName}{status && ` · ${status}`}</small></span><img className="community-homie-platform" src={`https://cdn.simpleicons.org/${platform}/ffffff`} alt="" /></Link>;
}

export default function CommunityFeedHome({ initialCommunity, postId, liveId, explorer }) {
  const { feedSort } = usePreferences();
  const { user } = useOutletContext() || {};
  const navigate = useNavigate();
  const location = useLocation();
  const [library, setLibrary] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [sessionVisited, setSessionVisited] = useState(getSessionVisitedGames);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [posts, setPosts] = useState(readPosts);
  const [activity] = useState(getCommunityActivity);
  const [favoriteCreators, setFavoriteCreators] = useState([]);
  const [homiesLoading, setHomiesLoading] = useState(true);
  const [creatorStatuses, setCreatorStatuses] = useState({});
  const [communitiesExpanded, setCommunitiesExpanded] = useState(true);
  const [homiesExpanded, setHomiesExpanded] = useState(true);
  const [backendReviews, setBackendReviews] = useState([]);
  const [backendPosts, setBackendPosts] = useState([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState("");
  const [selectedGame, setSelectedGame] = useState(initialCommunity || "all");
  const [linkedGame, setLinkedGame] = useState(() => {
    if (!initialCommunity) return null;
    const linked = location.state?.communityGame || getCommunityActivity()[initialCommunity]?.game;
    if (linked && idOf(linked) === initialCommunity) return linked;
    const demo = getDemoPosts().find((post) => post.communityGameId === initialCommunity);
    return demo ? { steam_appid: initialCommunity, name: demo.gameName, demo: true } : /^\d+$/.test(initialCommunity) ? { steam_appid: initialCommunity, name: "Game community" } : null;
  });
  const [linkedError, setLinkedError] = useState("");
  const [postError, setPostError] = useState("");
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  const [threadVersion, setThreadVersion] = useState(0);
  const [rightPanel, setRightPanel] = useState(liveId ? "chat" : "feed");
  const [featuredStreamId, setFeaturedStreamId] = useState(null);
  const [chatRefreshVersion, setChatRefreshVersion] = useState(0);
  const [streamFullscreen, setStreamFullscreen] = useState(false);
  const [panelWidths, setPanelWidths] = useState({});
  const [draggingDivider, setDraggingDivider] = useState(null);
  const hubRef = useRef(null);
  const gamesRef = useRef(null);
  const dragRef = useRef(null);
  const feedRef = useRef(null);
  const feedScrollRef = useRef(null);
  const mainRef = useRef(null);
  useEffect(() => {
    let active = true;
    const updateFavorites = (event) => {
      if (event?.detail?.homies) {
        setFavoriteCreators(event.detail.homies);
      } else {
        getFavoriteHomies(true).then((list) => {
          if (active) setFavoriteCreators(Array.isArray(list) ? list : []);
        });
      }
    };
    getFavoriteHomies(true).then((list) => {
      if (active) setFavoriteCreators(Array.isArray(list) ? list : []);
    }).finally(() => { if (active) setHomiesLoading(false); });
    window.addEventListener(STREAM_FAVORITES_CHANGED, updateFavorites);
    return () => {
      active = false;
      window.removeEventListener(STREAM_FAVORITES_CHANGED, updateFavorites);
    };
  }, []);
  const creatorIds = useMemo(() => favoriteCreators.filter((stream) => ["twitch", "kick"].includes(stream.platform) && /^creator-[a-f0-9]{24}$/i.test(stream.id || "")).map((stream) => stream.id.slice(8)).sort().join(","), [favoriteCreators]);
  const sortedFavoriteCreators = useMemo(() => [...favoriteCreators].sort((a, b) =>
    Number(creatorStatuses[b.id?.slice(8)]?.status === "live") - Number(creatorStatuses[a.id?.slice(8)]?.status === "live")
  ), [favoriteCreators, creatorStatuses]);
  useEffect(() => {
    if (!creatorIds) { setCreatorStatuses({}); return; }
    let active = true;
    const load = () => axios.get("/creators/status", { params: { ids: creatorIds } }).then(({ data }) => { if (active) setCreatorStatuses(data || {}); }).catch(() => { if (active) setCreatorStatuses(Object.fromEntries(creatorIds.split(",").map((id) => [id, { status: "unavailable" }] ))); });
    load(); const timer = setInterval(load, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [creatorIds]);
  useEffect(() => {
    const syncFullscreen = () => setStreamFullscreen(document.fullscreenElement === hubRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  useEffect(() => { if (!liveId && document.fullscreenElement === hubRef.current) document.exitFullscreen().catch(() => {}); }, [liveId]);
  useEffect(() => { setRightPanel(liveId ? "chat" : "feed"); }, [liveId]);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0, behavior: "auto" }); }, [location.pathname]);
  useEffect(() => {
    let active = true;
    Promise.allSettled([getUserLibrary(), getUserFavorite()])
      .then(([libRes, favRes]) => {
        if (!active) return;
        if (libRes.status === "fulfilled" && Array.isArray(libRes.value)) setLibrary(libRes.value);
        if (favRes.status === "fulfilled" && Array.isArray(favRes.value)) setFavorites(favRes.value);
      })
      .catch(() => {
        if (active) setError("Could not load your games.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onVisitedChange = () => setSessionVisited(getSessionVisitedGames());
    window.addEventListener(SESSION_VISITED_GAMES_CHANGED, onVisitedChange);
    return () => window.removeEventListener(SESSION_VISITED_GAMES_CHANGED, onVisitedChange);
  }, []);
  useEffect(() => {
    if (!initialCommunity) { setSelectedGame("all"); setLinkedGame(null); setLinkedError(""); return; }
    setSelectedGame(initialCommunity);
    setLinkedError("");
    const linked = location.state?.communityGame || getCommunityActivity()[initialCommunity]?.game;
    const demo = getDemoPosts().find((post) => post.communityGameId === initialCommunity);
    setLinkedGame(linked && idOf(linked) === initialCommunity ? linked : demo ? { steam_appid: initialCommunity, name: demo.gameName, demo: true } : /^\d+$/.test(initialCommunity) ? { steam_appid: initialCommunity, name: "Game community" } : null);
    let active = true;
    const request = /^\d+$/.test(initialCommunity) ? axios.get(`/games/game/${encodeURIComponent(initialCommunity)}`) : axios.get("/games/search", { params: { q: initialCommunity } });
    request.then(({ data }) => {
      if (!active) return;
      const game = Array.isArray(data) ? data.find((item) => gameNameFor(item).toLowerCase() === initialCommunity.toLowerCase()) : data;
      if (game && typeof game === "object" && idOf(game)) { setLinkedGame(game); setSelectedGame(idOf(game)); setLinkedError(""); }
      else if (!/^\d+$/.test(initialCommunity)) setLinkedError("Could not find this game community.");
    }).catch(() => { if (active && !/^\d+$/.test(initialCommunity)) setLinkedError("Could not load this game community."); });
    return () => { active = false; };
  }, [initialCommunity, location.state?.communityGame]);
  useEffect(() => { if (!postId) setPosts(readPosts()); }, [postId]);
  const games = useMemo(() => {
    const map = new Map();

    // 1. Library games (and Installed if game.verified)
    library.forEach((game) => {
      const id = idOf(game);
      if (!id) return;
      map.set(id, {
        ...game,
        steam_appid: Number(id),
        inLibrary: true,
        isInstalled: Boolean(game.verified),
      });
    });

    // 2. Favorites / Wishlist games
    favorites.forEach((game) => {
      const id = idOf(game);
      if (!id) return;
      if (map.has(id)) {
        map.get(id).isFavorite = true;
      } else {
        map.set(id, {
          ...game,
          steam_appid: Number(id),
          isFavorite: true,
        });
      }
    });

    // 3. Session-cached visited games
    sessionVisited.forEach((game) => {
      const id = idOf(game);
      if (!id) return;
      if (map.has(id)) {
        map.get(id).isVisited = true;
      } else {
        map.set(id, {
          ...game,
          steam_appid: Number(id),
          isVisited: true,
        });
      }
    });

    // 4. Fallback from activity / demo if list is small
    if (map.size < 5) {
      Object.entries(activity).forEach(([id, item]) => {
        if (!map.has(id) && item.game) {
          map.set(id, { ...item.game, isVisited: false });
        }
      });
      getDemoPosts().forEach((post) => {
        if (!map.has(post.communityGameId)) {
          map.set(post.communityGameId, { steam_appid: Number(post.communityGameId), name: post.gameName, demo: true });
        }
      });
    }

    if (linkedGame && !map.has(idOf(linkedGame))) {
      map.set(idOf(linkedGame), linkedGame);
    }

    return [...map.values()].sort((a, b) => {
      const aActivity = activity[idOf(a)] || {};
      const bActivity = activity[idOf(b)] || {};
      const aTime = Math.max(aActivity.opened || 0, aActivity.launched || 0);
      const bTime = Math.max(bActivity.opened || 0, bActivity.launched || 0);
      if (aTime && bTime && aTime !== bTime) {
        return bTime - aTime;
      }
      const scoreOf = (g) => (g.isInstalled ? 4 : g.inLibrary ? 3 : g.isFavorite ? 2 : 1);
      return scoreOf(b) - scoreOf(a) || gameNameFor(a).localeCompare(gameNameFor(b));
    });
  }, [library, favorites, sessionVisited, activity, linkedGame]);
  const gameMap = useMemo(() => new Map(games.map((game) => [idOf(game), game])), [games]);
  useEffect(() => {
    const sidebar = gamesRef.current;
    const sections = sidebar?.querySelector(".community-sidebar-sections");
    const list = sidebar?.querySelector(".community-game-list");
    const heading = sidebar?.querySelector("#community-games-heading");
    const homiesHeading = sidebar?.querySelector("#community-homies-heading");
    if (!sections || !list || !heading || !homiesHeading) return;
    const updateSplit = () => {
      const available = sections.clientHeight;
      if (!available) return;
      const headingHeight = heading.getBoundingClientRect().height;
      const target = available / 2;
      const rowHeight = list.querySelector(".community-game-filter")?.getBoundingClientRect().height || 62;
      const rowsHeight = Math.max(0, Math.floor((target - headingHeight) / rowHeight)) * rowHeight;
      const maxGamesHeight = Math.max(0, available - homiesHeading.getBoundingClientRect().height - 44);
      const gamesHeight = Math.round(Math.min(maxGamesHeight, rowsHeight ? headingHeight + rowsHeight : target));
      const value = `${gamesHeight}px`;
      if (sections.style.getPropertyValue("--community-games-height") !== value) sections.style.setProperty("--community-games-height", value);
    };
    updateSplit();
    const observer = new ResizeObserver(updateSplit);
    observer.observe(sections);
    observer.observe(heading);
    observer.observe(homiesHeading);
    list.querySelectorAll(":scope > .community-game-filter, :scope > .community-game-expanded").forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [games, loading, selectedGame]);

  useEffect(() => {
    let active = true;
    let completed = 0;
    let failures = 0;
    setFeedError("");

    const loadFeedPart = (url, apply) => {
      axios.get(url, { params: { compact: 1 } }).then(({ data }) => {
        if (!Array.isArray(data)) throw new Error("Invalid community feed response");
        if (active) apply(data);
      }).catch((error) => {
        if (active) {
          failures += 1;
          console.error(`Failed to load ${url}:`, error);
        }
      }).finally(() => {
        if (!active) return;
        completed += 1;
        if (completed === 2) {
          setFeedLoading(false);
          setFeedRefreshing(false);
          if (failures) setFeedError(failures === 2 ? "Could not load the feed. Please try refreshing." : "Some feed items could not be loaded. Please try refreshing.");
        }
      });
    };
    const imageUrl = (path) => path ? `${axios.defaults.baseURL.replace(/\/$/, "")}${path}` : null;
    loadFeedPart("/community/posts", (posts) => setBackendPosts(posts.map((post) => ({
      ...post,
      authorAvatar: imageUrl(post.authorAvatarPath) || post.authorAvatar,
      media: imageUrl(post.mediaPath) || post.media,
    }))));
    loadFeedPart("/community/reviews", (reviews) => setBackendReviews(reviews.map((review) => {
      const post = toCommunityReview(review);
      return post ? { ...post, authorAvatar: imageUrl(review.user?.avatarPath) } : null;
    }).filter(Boolean)));

    return () => {
      active = false;
    };
  }, [threadVersion]);

  // Real-time listener: keeps right panel synchronized with middle panel and other clients
  useEffect(() => {
    const handleVoteEvent = (event) => {
      const data = event.detail;
      if (!data) return;

      const myId = getCurrentUserId();
      const isCaller = myId && String(data.userId) === String(myId);

      if (data.isReview) {
        const targetId = String(data.reviewId || data.id);
        setBackendReviews((prev) =>
          prev.map((r) => {
            const rId = String(r.dbId || r._id || r.id).replace(/^review-/, "");
            if (rId === targetId) {
              return {
                ...r,
                score: data.score,
                likesCount: data.likesCount,
                dislikesCount: data.dislikesCount,
                vote: isCaller ? data.vote : r.vote,
              };
            }
            return r;
          })
        );
      } else {
        const targetId = String(data.postId || data.id);
        setBackendPosts((prev) =>
          prev.map((p) => {
            const pId = String(p._id || p.id).replace(/^post-/, "");
            if (pId === targetId) {
              return {
                ...p,
                score: data.score,
                likesCount: data.likesCount,
                dislikesCount: data.dislikesCount,
                vote: isCaller ? data.vote : p.vote,
              };
            }
            return p;
          })
        );
      }
    };

    const handleNewPostEvent = (event) => {
      const newPost = event.detail;
      if (!newPost) return;
      setBackendPosts((prev) => {
        const pId = String(newPost._id || newPost.id);
        if (prev.some((p) => String(p._id || p.id) === pId)) return prev;
        return [newPost, ...prev];
      });
    };

    const handleReviewChange = (event) => {
      setBackendReviews((prev) => applyCommunityReviewChange(prev, event.detail));
    };

    window.addEventListener(COMMUNITY_VOTE_EVENT, handleVoteEvent);
    window.addEventListener(COMMUNITY_POST_EVENT, handleNewPostEvent);
    window.addEventListener(COMMUNITY_REVIEW_EVENT, handleReviewChange);
    return () => {
      window.removeEventListener(COMMUNITY_VOTE_EVENT, handleVoteEvent);
      window.removeEventListener(COMMUNITY_POST_EVENT, handleNewPostEvent);
      window.removeEventListener(COMMUNITY_REVIEW_EVENT, handleReviewChange);
    };
  }, []);

  const visiblePosts = useMemo(() => {
    const combined = [...backendPosts, ...backendReviews, ...posts];
    const seen = new Set();
    const result = [];
    for (const post of combined) {
      if (post.demo) continue;
      const key = `${post.communityGameId}:${post.id || post._id}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(post);
      }
    }
    return result.sort((a, b) => (feedSort === "popular" ? (Number(b.score ?? b.likesCount) || 0) - (Number(a.score ?? a.likesCount) || 0) : 0) || new Date(b.createdAt) - new Date(a.createdAt));
  }, [backendPosts, backendReviews, posts, feedSort]);

  const handleVote = async (post, voteValue) => {
    const isReview = post.isReview || String(post.id || "").startsWith("review-");
    const token = localStorage.getItem("token");
    const myId = getCurrentUserId();

    if (isReview) {
      const reviewId = String(post.dbId || post._id || post.id).replace(/^review-/, "");
      if (token && reviewId) {
        const prevVote = post.vote || 0;
        const currentLikes = post.likesCount !== undefined ? post.likesCount : Math.max(0, post.score || 0);
        let nextLikes = currentLikes;
        if (voteValue === 1 && prevVote !== 1) nextLikes = currentLikes + 1;
        else if (voteValue !== 1 && prevVote === 1) nextLikes = Math.max(0, currentLikes - 1);

        // Optimistically sync both panels instantly
        broadcastVoteUpdate({
          reviewId,
          isReview: true,
          score: (post.score || 0) + (voteValue - prevVote),
          likesCount: nextLikes,
          dislikesCount: post.dislikesCount || 0,
          userId: myId,
          vote: voteValue,
        });

        try {
          const res = await axios.post(`/community/reviews/${reviewId}/vote`, { vote: voteValue });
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

    const postId = String(post._id || post.id || "").replace(/^post-/, "");
    if (postId) {
      if (!token) return;
      const prevVote = post.vote || 0;
      const currentLikes = post.likesCount !== undefined ? post.likesCount : Math.max(0, post.score || 0);
      let nextLikes = currentLikes;
      if (voteValue === 1 && prevVote !== 1) nextLikes = currentLikes + 1;
      else if (voteValue !== 1 && prevVote === 1) nextLikes = Math.max(0, currentLikes - 1);

      // Optimistically sync both panels instantly
      broadcastVoteUpdate({
        postId,
        isReview: false,
        score: (post.score || 0) + (voteValue - prevVote),
        likesCount: nextLikes,
        dislikesCount: post.dislikesCount || 0,
        userId: myId,
        vote: voteValue,
      });

      try {
        const res = await axios.post(`/community/posts/${postId}/vote`, { vote: voteValue });
        broadcastVoteUpdate({
          postId,
          isReview: false,
          score: res.data.score,
          likesCount: res.data.likesCount,
          dislikesCount: res.data.dislikesCount,
          userId: myId,
          vote: res.data.vote,
        });
      } catch (err) {
        console.error("Failed to vote on post:", err);
        broadcastVoteUpdate({
          postId,
          isReview: false,
          score: post.score || 0,
          likesCount: currentLikes,
          dislikesCount: post.dislikesCount || 0,
          userId: myId,
          vote: prevVote,
        });
      }
    } else {
      savePost(post.communityGameId, post.id, (item) => {
        const prevVote = item.vote || 0;
        const currentLikes = item.likesCount !== undefined ? item.likesCount : Math.max(0, item.score || 0);
        let nextLikes = currentLikes;
        if (voteValue === 1 && prevVote !== 1) {
          nextLikes = currentLikes + 1;
        } else if (voteValue !== 1 && prevVote === 1) {
          nextLikes = Math.max(0, currentLikes - 1);
        }
        return {
          ...item,
          vote: voteValue,
          likesCount: nextLikes,
          score: (item.score || 0) + (voteValue - prevVote),
        };
      });
    }
  };

  const handleComment = async (post, text) => {
    const postId = post._id || (String(post.id).startsWith("post-") ? post.id.replace(/^post-/, "") : null);
    if (postId) {
      const token = localStorage.getItem("token");
      if (!token) return false;
      try {
        const res = await axios.post(`/community/posts/${postId}/comment`, { body: text }, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.data?.comment) {
          setBackendPosts((prev) => prev.map((p) => (String(p._id) === String(postId) || String(p.id) === String(post.id) ? { ...p, comments: [...(p.comments || []), res.data.comment] } : p)));
          return true;
        }
      } catch { return false; }
    } else {
      return savePost(post.communityGameId, post.id, (item) => ({
        ...item,
        comments: [...(item.comments || []), { id: crypto.randomUUID(), body: text, createdAt: new Date().toISOString() }],
      }));
    }
  };
  const syncPosts = () => setPosts((previous) => {
    const latest = readPosts();
    const keyFor = (post) => `${post.communityGameId}:${post.id}`;
    const byKey = new Map(latest.map((post) => [keyFor(post), post]));
    const ordered = previous.flatMap((post) => { const key = keyFor(post); const updated = byKey.get(key); byKey.delete(key); return updated ? [updated] : []; });
    return [...byKey.values(), ...ordered];
  });
  const savePost = (gameId, postId, update) => {
    if (posts.some((post) => post.id === postId && post.demo)) {
      if (updateDemoPost(postId, update)) { syncPosts(); setThreadVersion((version) => version + 1); setPostError(""); return true; }
      setPostError("Could not save your changes on this device."); return false;
    }
    const key = `xplode-community-posts-${gameId}`;
    try {
      const data = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(data)) throw new Error("Invalid posts");
      localStorage.setItem(key, JSON.stringify(data.map((post) => post.id === postId ? update(post) : post)));
      syncPosts(); setThreadVersion((version) => version + 1); setPostError(""); return true;
    } catch { setPostError("Could not save your changes on this device."); return false; }
  };
  const changeGame = (id) => {
    setSelectedGame(id);
    const target = id === "all" ? "/community/home" : threadUrl(id);
    if (location.pathname !== target) navigate(target, { state: id === "all" ? null : { communityGame: gameMap.get(id) || linkedGame } });
    if (id !== "all") {
      mainRef.current?.scrollTo({ top: 0, behavior: "auto" });
    }
  };
  const refreshFeed = () => {
    setFeedRefreshing(true);
    setPostError("");
    setPosts(readPosts());
    setThreadVersion((version) => version + 1);
    const feed = feedRef.current;
    feedScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
    const page = feed?.closest(".community-page");
    if (page) {
      const top = Math.max(0, page.scrollTop + feed.getBoundingClientRect().top - page.getBoundingClientRect().top - 100);
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      page.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
    }
  };
  const selected = gameMap.get(selectedGame) || (linkedGame && idOf(linkedGame) === selectedGame ? linkedGame : null);
  const composerGames = games;

  const onPostCreated = () => { setPosts(readPosts()); setThreadVersion((version) => version + 1); };
  const toggleStreamFullscreen = async () => {
    if (document.fullscreenElement === hubRef.current) { await document.exitFullscreen(); return; }
    if (!hubRef.current?.requestFullscreen) throw new Error("Fullscreen unavailable");
    setRightPanel("chat");
    await hubRef.current.requestFullscreen();
  };
  const chatStreamId = liveId || (explorer ? featuredStreamId : null);
  const resizePanel = (side, width) => {
    const hub = hubRef.current;
    if (!hub || !gamesRef.current || !feedRef.current) return;
    const gap = parseFloat(getComputedStyle(hub).columnGap) || 0;
    const otherWidth = (side === "left" ? feedRef.current : gamesRef.current).getBoundingClientRect().width;
    const min = side === "left" ? 200 : 280;
    const max = Math.max(min, hub.clientWidth - 2 * gap - otherWidth - 280);
    setPanelWidths((current) => ({ ...current, [side]: Math.round(Math.max(min, Math.min(width, max))) }));
  };
  const divider = (side, label) => <div className={`community-divider community-divider--${side}`} role="separator" aria-label={label} aria-orientation="vertical" tabIndex={0}
    onPointerDown={(event) => { if (event.button !== 0) return; const panel = side === "left" ? gamesRef.current : feedRef.current; dragRef.current = { side, x: event.clientX, width: panel.getBoundingClientRect().width }; setDraggingDivider(side); event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
    onPointerMove={(event) => { const drag = dragRef.current; if (drag?.side === side) resizePanel(side, drag.width + (event.clientX - drag.x) * (side === "left" ? 1 : -1)); }}
    onPointerUp={() => { dragRef.current = null; setDraggingDivider(null); }}
    onPointerCancel={() => { dragRef.current = null; setDraggingDivider(null); }}
    onLostPointerCapture={() => { dragRef.current = null; setDraggingDivider(null); }}
    onKeyDown={(event) => { if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return; event.preventDefault(); const panel = side === "left" ? gamesRef.current : feedRef.current; const direction = event.key === "ArrowRight" ? 1 : -1; resizePanel(side, panel.getBoundingClientRect().width + direction * (side === "left" ? 1 : -1) * (event.shiftKey ? 40 : 10)); }} />;
  return <div className={`community-hub${draggingDivider ? " is-resizing" : ""}`} ref={hubRef} style={{ ...(panelWidths.left != null ? { "--community-left-width": `${panelWidths.left}px` } : {}), ...(panelWidths.right != null ? { "--community-feed-width": `${panelWidths.right}px` } : {}) }}>
    <aside ref={gamesRef} className="community-game-sidebar" aria-label="My communities and homies"><CommunitySearch /><div className={`community-sidebar-sections${!communitiesExpanded || !homiesExpanded ? " has-collapsed" : ""}`}><section className={`community-sidebar-section${communitiesExpanded ? "" : " is-collapsed"}`} aria-labelledby="community-games-heading"><div className="community-sidebar-heading"><h2 id="community-games-heading" className="community-games-heading">My Communities</h2><button type="button" className="community-sidebar-heading-button" aria-label={`${communitiesExpanded ? "Collapse" : "Expand"} My Communities`} aria-expanded={communitiesExpanded} aria-controls="community-games-list" onClick={() => setCommunitiesExpanded((expanded) => !expanded)}><ChevronDown size={16} className={communitiesExpanded ? "" : "is-collapsed"} aria-hidden="true" /></button></div><div id="community-games-list" className="community-game-list" hidden={!communitiesExpanded}>{loading ? <SidebarSkeleton /> : <>{error && <p className="community-side-message" role="alert">{error}</p>}{games.length ? games.map((game) => { const id = idOf(game); const item = activity[id] || {}; const launched = (item.launched || 0) > (item.opened || 0); const time = launched ? item.launched : item.opened; const statusText = game.isInstalled ? "Installed" : game.inLibrary ? "In your library" : game.isFavorite ? "In your wishlist" : game.isVisited ? "Recently visited" : game.demo ? "Demo community" : "Community"; return selectedGame === id ? <ExpandedGame key={id} game={game} activity={item} inLibrary={Boolean(game.inLibrary || library.some((entry) => idOf(entry) === id))} onSelect={() => changeGame(id)} /> : <button type="button" key={id} className="community-game-filter" onClick={() => changeGame(id)} aria-pressed="false"><GameAvatar game={game} /><span><strong>{gameNameFor(game)}</strong><small>{time ? `${launched ? "Launched" : "Opened"} · ${relativeTime(time)}` : statusText}</small></span></button>; }) : <p className="community-side-message">Your library, wishlist, and visited games will appear here.</p>}</>}</div></section><section className={`community-sidebar-section community-homies-section${homiesExpanded ? "" : " is-collapsed"}`} aria-labelledby="community-homies-heading"><div className="community-sidebar-heading"><h2 id="community-homies-heading" className="community-games-heading">My Homies</h2><button type="button" className="community-sidebar-heading-button" aria-label={`${homiesExpanded ? "Collapse" : "Expand"} My Homies`} aria-expanded={homiesExpanded} aria-controls="community-homies-list" onClick={() => setHomiesExpanded((expanded) => !expanded)}><ChevronDown size={16} className={homiesExpanded ? "" : "is-collapsed"} aria-hidden="true" /></button></div><div id="community-homies-list" className="community-homies-list" hidden={!homiesExpanded}>{homiesLoading ? <SidebarSkeleton /> : sortedFavoriteCreators.length ? sortedFavoriteCreators.map((stream) => <HomieRow key={getStreamFavoriteKey(stream)} stream={stream} details={creatorStatuses[stream.id?.slice(8)]} active={liveId === stream.id || !!liveId && getStreamFavoriteKey([...streams, ...creatorSnapshots].find((item) => item.id === liveId) || {}) === getStreamFavoriteKey(stream)} />) : <p className="community-side-message">Favorite a streamer to see them here.</p>}</div></section></div></aside>
    {divider("left", "Resize My Communities and live streams")}
    <main className="community-main-view" ref={mainRef} aria-label="Community content">
      <div className={`community-main-content community-main-content--home${liveId ? " community-main-content--live" : ""}`}>
        {liveId ? <LiveStreamPage streamId={liveId} embedded onToggleFullscreen={toggleStreamFullscreen} isFullscreen={streamFullscreen} /> : explorer ? cloneElement(explorer, { onFeaturedStreamChange: setFeaturedStreamId }) : postId && initialCommunity ? <CommunityPostPage gameId={initialCommunity} selectedPostId={postId} embedded refreshToken={threadVersion} onPostsChanged={onPostCreated} /> : selected ? <CommunityThread key={selectedGame} routeName={selectedGame} initialGame={selected} embedded composer={<CommunityComposer key={selectedGame} user={user} games={composerGames} fixedGame={selectedGame} Picker={CommunityPicker} onCreated={onPostCreated} />} refreshToken={threadVersion} onPostsChanged={onPostCreated} onBack={() => { changeGame("all"); refreshFeed(); }} /> : initialCommunity && selectedGame !== "all" ? <div className="community-state" role={linkedError ? "alert" : undefined}>{linkedError || <LoadingIndicator label="Loading community" />}</div> : null}
      </div>
    </main>
    {divider("right", "Resize live streams and feed")}
    <aside className="community-hub-main" ref={feedRef} aria-label="Community feed">
      <div className="community-fullscreen-chat-label">Live chat</div>
      <div className="community-panel-toolbar"><div className="community-panel-switch" role="group" aria-label="Right panel"><button type="button" className={rightPanel === "feed" ? "is-active" : ""} aria-pressed={rightPanel === "feed"} onClick={() => { if (rightPanel === "feed") refreshFeed(); else setRightPanel("feed"); }}>Feed</button><button type="button" className={rightPanel === "chat" ? "is-active" : ""} aria-pressed={rightPanel === "chat"} onClick={() => { if (rightPanel === "chat") setChatRefreshVersion((version) => version + 1); else setRightPanel("chat"); }}>Live chat</button></div><button type="button" className={`community-panel-refresh${feedRefreshing && rightPanel === "feed" ? " is-refreshing" : ""}`} aria-busy={rightPanel === "feed" && feedRefreshing} aria-label={rightPanel === "feed" ? "Refresh feed" : "Refresh live chat"} title={rightPanel === "feed" ? "Refresh feed" : "Refresh live chat"} onClick={() => { if (rightPanel === "feed") refreshFeed(); else setChatRefreshVersion((version) => version + 1); }}><RefreshCw size={16} aria-hidden="true" /></button></div>
      <div className="community-stream-chat" hidden={rightPanel !== "chat"}>{chatStreamId ? <LiveChat key={`${chatStreamId}-${chatRefreshVersion}`} streamId={chatStreamId} showHeading={false} /> : <div className="live-chat-empty"><p>Live chat is available when a creator is live.</p></div>}</div>
      <div className="community-feed-scroll" ref={feedScrollRef} role="region" aria-label="Feed posts" tabIndex={0} hidden={rightPanel !== "feed"}>
      {postError && <p className="community-error" role="alert">{postError}</p>}
      {feedError && <p className="community-error" role="alert">{feedError}</p>}
      {visiblePosts.length ? <div className="community-hub-posts">{visiblePosts.map((post) => { const id = post.communityGameId; const game = gameMap.get(id) || { steam_appid: id, name: post.gameName || `Game ${id}` }; return <CommunityPost key={`${id}-${post.id || post._id}`} game={game} post={post} clickable onComment={(postId, body) => handleComment(post, body)} onVote={(postId, vote) => handleVote(post, vote)} />; })}</div> : feedLoading ? <FeedSkeleton /> : !feedError && <div className="community-hub-empty"><MessageCircle size={25} /><h3>No posts here yet</h3><p>Explore a game community to start a discussion.</p><Link to="/community/home">Explore games <ArrowUpRight size={15} /></Link></div>}
      </div>
      <div className="community-feed-composer-dock" hidden={rightPanel !== "feed"}>
        <CommunityComposer user={user} games={composerGames} Picker={CommunityPicker} onCreated={onPostCreated} />
      </div>
    </aside>
  </div>;
}

function gameNameFor(game) { return game.name || game.title || "Game"; }
