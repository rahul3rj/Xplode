import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronUp, Heart, Maximize2, Minimize2 } from "lucide-react";
import streams from "../data/liveStreamDemo.json";
import creatorSnapshots from "../data/liveCreatorsSnapshot.json";
import { isStreamFavorite, toggleStreamFavorite, getFavoriteHomies, STREAM_FAVORITES_CHANGED } from "../utils/streamFavorites";
import LoadingIndicator from "../components/LoadingIndicator";
import axios from "../utils/axios";
import { creatorAvatarUrl, handleCreatorAvatarError } from "../utils/creatorAvatar";
import { recordLiveStreamView } from "../utils/liveStreamViews";
import { usePreferences } from "../utils/preferences";
import { liveNowNeighbors, readLiveNowStreams, reconcileLiveNowStreams, rememberLiveNowStreams } from "../utils/liveNowStreams";
import "./live-streams.css";

let youtubeApiPromise;
function useLiveStream(streamId) {
  const staticStream = [...streams, ...creatorSnapshots].find((item) => item.id === streamId);
  const [directoryStream, setDirectoryStream] = useState(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setDirectoryStream(null);
    if (!streamId?.startsWith("creator-")) { setLoading(false); return () => { active = false; }; }
    setLoading(true);
    let fallback = null;
    const loadLive = () => axios.get("/creators/live").then(({ data }) => {
      const found = (Array.isArray(data) ? data : []).find((item) => item.id === streamId);
      if (active) setDirectoryStream(["twitch", "kick"].includes(fallback?.platform) && fallback.liveStatus !== "live" ? fallback : found ? { ...fallback, ...found, avatarUrl: fallback?.avatarUrl || found.avatarUrl, creator: fallback?.creator || found.creator } : fallback);
    }).catch(() => { if (active) setDirectoryStream(fallback); });
    const loadCreator = () => axios.get(`/creators/${encodeURIComponent(streamId.slice("creator-".length))}`).then(({ data: creator }) => {
      fallback = { id: streamId, creatorId: creator._id, creator: creator.name, platform: creator.platform, channel: creator.handle, avatarUrl: creatorAvatarUrl(creator), profileUrl: creator.profileUrl, description: creator.description || "", title: `${creator.name}'s channel`, game: creator.platform, liveStatus: creator.liveStatus || "unavailable", statusUnknown: !creator.liveStatus || creator.liveStatus === "unavailable" };
      if (active) { setDirectoryStream(fallback); loadLive(); }
    }).catch(() => {}).finally(() => { if (active) setLoading(false); });
    loadCreator();
    const timer = setInterval(loadCreator, 60000);
    return () => { active = false; clearInterval(timer); };
  }, [streamId]);
  return { stream: staticStream || directoryStream, loading };
}
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApiPromise) return youtubeApiPromise;
  youtubeApiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    let script = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!script) { script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(script); }
    script.addEventListener("error", () => { youtubeApiPromise = undefined; reject(new Error("YouTube player could not load.")); }, { once: true });
  });
  return youtubeApiPromise;
}

function YouTubePlayer({ stream, onMetadata, autoplay, muted }) {
  const mount = useRef(null);
  const player = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    loadYouTubeApi().then((YT) => {
      if (!active || !mount.current) return;
      const target = document.createElement("div");
      mount.current.appendChild(target);
      player.current = new YT.Player(target, {
        videoId: stream.videoId,
        playerVars: { origin: window.location.origin, playsinline: 1, controls: 1 },
        events: {
          onReady: (event) => { if (active) { setReady(true); if (muted) event.target.mute(); else event.target.unMute(); if (autoplay) event.target.playVideo(); const info = event.target.getVideoData?.(); if (info?.title || info?.author) onMetadata({ title: info.title, creator: info.author }); } },
          onStateChange: (event) => { if (active) { const info = event.target.getVideoData?.(); if (info?.title || info?.author) onMetadata({ title: info.title, creator: info.author }); } },
          onError: () => { if (active) setError("This video can’t be played here. You can watch it on YouTube."); },
        },
      });
    }).catch(() => { if (active) setError("The YouTube player couldn’t load. Please try the link below."); });
    return () => { active = false; player.current?.destroy(); player.current = null; };
  }, [stream.videoId, onMetadata, autoplay, muted]);
  return <div className="live-player-shell"><div className="live-player-frame"><div ref={mount} className="live-player-mount" /></div>{!ready && !error && <div className="live-player-loading"><LoadingIndicator label="Loading YouTube player" small /></div>}{error && <p className="live-player-error" role="alert">{error}</p>}</div>;
}

export function LiveChat({ streamId, showHeading = true }) {
  const { stream } = useLiveStream(streamId);
  if (!stream) return <div className="live-chat-empty"><p>Chat is unavailable for this stream.</p></div>;
  const platform = stream.platform || "youtube";
  const channel = encodeURIComponent(stream.channel || "");
  const parent = encodeURIComponent(window.location.hostname);
  const platformName = { youtube: "YouTube", kick: "Kick", twitch: "Twitch" }[platform];
  if (platform === "youtube" && !stream.videoId) return <div className="live-chat-empty"><p>Live chat is unavailable until a YouTube live video is identified.</p></div>;
  const chatUrl = platform === "youtube" ? `https://www.youtube.com/live_chat?v=${encodeURIComponent(stream.videoId)}&embed_domain=${parent}&dark_theme=1` : platform === "twitch" ? `https://www.twitch.tv/embed/${channel}/chat?parent=${parent}&darkpopout` : `https://kick.com/popout/${channel}/chat`;
  return <div className="live-chat-panel">{showHeading && <div className="live-chat-heading"><h2>Live chat</h2></div>}<iframe className="live-chat-embed" title={`${platformName} live chat`} src={chatUrl} referrerPolicy="strict-origin-when-cross-origin" /></div>;
}

export default function LiveStreamPage({ streamId: embeddedStreamId, embedded = false, onToggleFullscreen, isFullscreen = false }) {
  const { streamAutoplay, streamMuted } = usePreferences();
  const params = useParams();
  const location = useLocation();
  const streamId = embeddedStreamId || params.streamId;
  const [metadata, setMetadata] = useState(null);
  const [favorite, setFavorite] = useState(false);
  const [actionError, setActionError] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [creatorDetails, setCreatorDetails] = useState(null);
  const [liveNowStreams, setLiveNowStreams] = useState(readLiveNowStreams);
  const playerStage = useRef(null);
  const { stream, loading: streamLoading } = useLiveStream(streamId);
  const requestedReturn = location.state?.returnTo;
  const returnTo = typeof requestedReturn === "string" && requestedReturn.startsWith("/community/") && !requestedReturn.startsWith("/community/live/") ? requestedReturn : "/community/home";
  const returnState = location.state?.returnState || null;

  useEffect(() => { setMetadata(null); setAvatarFailed(false); }, [streamId]);

  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = () => {
      if (pending) return;
      pending = true;
      axios.get("/creators/live").then(({ data }) => {
        if (!active || !Array.isArray(data)) return;
        const updated = rememberLiveNowStreams(reconcileLiveNowStreams(readLiveNowStreams(), data));
        setLiveNowStreams(updated);
      }).catch(() => {}).finally(() => { pending = false; });
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    let active = true;
    setCreatorDetails(null);
    if (!stream) return () => { active = false; };
    if (stream.creatorId) return () => { active = false; };
    const platform = stream.platform || "youtube";
    const source = platform === "youtube" && stream.videoId ? creatorSnapshots.find((item) => item.platform === "youtube" && item.videoId === stream.videoId) || stream : stream;
    const handle = platform === "youtube" ? source.avatarUrl?.match(/^https:\/\/unavatar\.io\/youtube\/(?:%40|@)([a-zA-Z0-9_.-]+)\/?$/i)?.[1] : source.channel;
    if (handle) axios.get("/creators/lookup", { params: { platform, channel: handle } }).then(({ data }) => data.creatorId ? axios.get(`/creators/${encodeURIComponent(data.creatorId)}`) : null).then((response) => { if (active && response?.data) setCreatorDetails(response.data); }).catch(() => {});
    return () => { active = false; };
  }, [stream]);

  useEffect(() => {
    let active = true;
    if (stream) {
      setFavorite(isStreamFavorite(stream));
      getFavoriteHomies(true).then(() => {
        if (active) setFavorite(isStreamFavorite(stream));
      });
    }
    const handleFavChange = () => {
      if (stream) setFavorite(isStreamFavorite(stream));
    };
    window.addEventListener(STREAM_FAVORITES_CHANGED, handleFavChange);
    return () => {
      active = false;
      window.removeEventListener(STREAM_FAVORITES_CHANGED, handleFavChange);
    };
  }, [stream]);

  if (!stream) return <div className={`live-page${embedded ? " live-page--embedded" : ""}`}><div className="live-page-content"><Link className="live-back" to={returnTo} state={returnState} aria-label="Go back" title="Go back"><ArrowLeft size={18} /></Link><div className="live-not-found">{streamLoading ? <LoadingIndicator label="Loading stream" /> : <><h1>Stream unavailable</h1><p>This stream may have ended or live status may be temporarily unavailable.</p><Link to={returnTo} state={returnState}>Go back</Link></>}</div></div></div>;

  const platform = stream.platform || "youtube";
  const channel = encodeURIComponent(stream.channel || "");
  const parent = encodeURIComponent(window.location.hostname);
  const platformName = { youtube: "YouTube", kick: "Kick", twitch: "Twitch" }[platform];
  const creatorStream = platform === "youtube" && stream.videoId && !stream.creatorId
    ? creatorSnapshots.find((item) => item.platform === "youtube" && item.videoId === stream.videoId) || stream
    : stream;
  const creatorName = metadata?.creator || creatorDetails?.name || creatorStream.creator || stream.creator;
  const creatorAvatar = creatorAvatarUrl(creatorDetails || creatorStream) || creatorAvatarUrl(creatorStream);
  const creatorChannel = creatorDetails?.handle || stream.channel;
  const creatorStatus = creatorDetails?.liveStatus || stream.liveStatus || "unavailable";
  const creatorDescription = creatorDetails?.description || stream.description || "";
  const youtubeHandle = creatorStream.avatarUrl?.match(/^https:\/\/unavatar\.io\/youtube\/(?:%40|@)([a-zA-Z0-9_.-]+)\/?$/i)?.[1];
  const creatorChannelUrl = creatorDetails?.profileUrl || stream.profileUrl || (creatorChannel && platform === "twitch" ? `https://www.twitch.tv/${encodeURIComponent(creatorChannel)}` : creatorChannel && platform === "kick" ? `https://kick.com/${encodeURIComponent(creatorChannel)}` : youtubeHandle && platform === "youtube" ? `https://www.youtube.com/@${youtubeHandle}` : "");
  const playerUrl = platform === "kick" ? `https://player.kick.com/${channel}?autoplay=${streamAutoplay}&muted=${streamMuted}` : `https://player.twitch.tv/?channel=${channel}&parent=${parent}&autoplay=${streamAutoplay}&muted=${streamMuted}`;
  const { previous, next } = liveNowNeighbors(liveNowStreams, streamId);

  const toggleFavorite = async () => {
    if (!stream) return;
    const previous = favorite;
    const optimistic = !favorite;
    setFavorite(optimistic);
    setActionError("");
    try {
      const res = await toggleStreamFavorite(stream);
      setFavorite(res);
    } catch {
      setFavorite(previous);
      setActionError("Could not save your favorite homie. Please try again.");
    }
  };
  const fullscreen = async () => {
    try { if (onToggleFullscreen) await onToggleFullscreen(); else { if (!playerStage.current?.requestFullscreen) throw new Error("Fullscreen unavailable"); await playerStage.current.requestFullscreen(); } setActionError(""); }
    catch { setActionError("Fullscreen is unavailable in this browser."); }
  };

  return <div className={`live-page${embedded ? " live-page--embedded" : ""}`}><div className="live-page-content"><div className="live-stream-toolbar"><Link className="live-back" to={returnTo} state={returnState} aria-label="Go back" title="Go back"><ArrowLeft size={18} /></Link><div className="live-stream-toolbar-actions"><button type="button" className="live-stream-icon-button" onClick={fullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen with chat"} title={isFullscreen ? "Exit fullscreen" : "Fullscreen with chat"}>{isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button>{previous ? <Link className="live-stream-icon-button" to={`/community/live/${encodeURIComponent(previous.id)}`} state={{ returnTo, returnState }} aria-label={`Previous stream: ${previous.creator}`} title="Previous stream"><ChevronUp size={19} /></Link> : <button type="button" className="live-stream-icon-button" disabled aria-label="No previous stream"><ChevronUp size={19} /></button>}{next ? <Link className="live-stream-icon-button" to={`/community/live/${encodeURIComponent(next.id)}`} state={{ returnTo, returnState }} aria-label={`Next stream: ${next.creator}`} title="Next stream"><ChevronDown size={19} /></Link> : <button type="button" className="live-stream-icon-button" disabled aria-label="No next stream"><ChevronDown size={19} /></button>}</div></div><div className="live-layout"><section className="live-video-section" aria-label={`${platformName} video`}>
    <div ref={playerStage} className="live-player-stage">{platform === "youtube" && !stream.videoId ? <div className="live-player-frame live-channel-unavailable"><p>We can’t identify this channel’s current live video yet.</p>{stream.profileUrl && <a href={stream.profileUrl} target="_blank" rel="noopener noreferrer">Open on YouTube ↗</a>}</div> : platform === "youtube" ? <YouTubePlayer key={stream.id} stream={stream} onMetadata={setMetadata} autoplay={streamAutoplay} muted={streamMuted} /> : <div className="live-player-frame"><iframe className="live-platform-player" title={`${platformName} stream from ${stream.creator}`} src={playerUrl} onLoad={() => recordLiveStreamView(stream)} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen /></div>}</div>
    {stream.statusUnknown && <p className="live-channel-note">Live status is unavailable. The player will show the channel if a stream is available.{stream.profileUrl && <> <a href={stream.profileUrl} target="_blank" rel="noopener noreferrer">Open on {platformName} ↗</a></>}</p>}
    {stream.liveStatus === "offline" && <p className="live-channel-note">This creator is currently offline.</p>}
    <div className="live-page-heading"><h1 title={metadata?.title || stream.title}>{metadata?.title || stream.title}</h1><div className="live-page-creator"><div className="live-creator-identity"><span className={`live-creator-avatar live-creator-avatar--${platform}${creatorStatus === "live" ? " is-live" : ""}`}>{creatorAvatar && !avatarFailed ? <img src={creatorAvatar} alt="" onError={(event) => handleCreatorAvatarError(event, creatorStream, () => setAvatarFailed(true))} /> : <span aria-hidden="true">{(creatorName || "?").charAt(0).toUpperCase()}</span>}</span><div className="live-creator-info"><span className="live-creator-name">{creatorName}</span><span className="live-creator-meta">{platformName}{creatorChannel && ` · @${creatorChannel}`}{["twitch", "kick"].includes(platform) && ` · ${creatorStatus === "live" ? "Live" : creatorStatus === "offline" ? "Offline" : "Status unavailable"}`}</span></div></div><button type="button" className={`live-stream-favorite${favorite ? " is-favorite" : ""}`} onClick={toggleFavorite} aria-pressed={favorite} aria-label={favorite ? "Remove from My Homies" : "Add to My Homies"} title={favorite ? "Remove from My Homies" : "Add to My Homies"}><Heart size={16} fill={favorite ? "currentColor" : "none"} aria-hidden="true" /><span>Fav Homie</span></button>{creatorChannelUrl && <a className="live-creator-channel" href={creatorChannelUrl} target="_blank" rel="noopener noreferrer">Visit channel <ArrowUpRight size={15} /></a>}</div>{actionError && <p className="live-action-error" role="alert">{actionError}</p>}</div>
    <div className="live-creator-lower"><section className="live-creator-about" aria-label="About this creator"><h2>About</h2><p>{creatorDescription || "No description available."}</p>{(stream.creatorId || creatorDetails) && <small>Community-added profile · Channel not verified or claimed</small>}</section>
    <aside className="live-ad-placeholder" aria-label="Advertisement"><span>Advertisement</span></aside></div>
  </section>{!embedded && <LiveChat streamId={streamId} />}</div></div></div>;
}
