import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowLeft, ArrowUpRight, Gamepad2, Heart, Keyboard, LogOut, Play, Search, Users, Wifi, WifiOff, X } from "lucide-react";
import xboxLogo from "../../Xplode_Frontend/public/Slider/Xbox.svg";
import playstationLogo from "../../Xplode_Frontend/public/Slider/PlayStation.svg";
import { useAuthToken, tokenPayload } from "../../Xplode_Frontend/src/utils/auth";
import { getUserLibrary } from "../../Xplode_Frontend/src/utils/addToLibrary";
import { fetchStoreData, readStoreData } from "../../Xplode_Frontend/src/utils/storeData";
import { libraryPosterSources } from "../../Xplode_Frontend/src/utils/libraryPageArtwork";
import axios from "../../Xplode_Frontend/src/utils/axios";
import { DEFAULT_PROFILE_BANNER, DEFAULT_PROFILE_AVATAR, profileImageSrc } from "../../Xplode_Frontend/src/utils/profileArtwork";
import { creatorAvatarUrl, handleCreatorAvatarError } from "../../Xplode_Frontend/src/utils/creatorAvatar";
import { STREAM_FAVORITES_CHANGED } from "../../Xplode_Frontend/src/utils/streamFavorites";
import { consoleHeroSources } from "./consoleArtwork.mjs";
import { getGameProcessStatus, getLocalLastPlayed, startGameProcess, stopGameProcess, subscribeGameProcess } from "./gameSessions";
import GameVerificationDialog from "./components/GameVerificationDialog";
import { changeLaunchOption } from "./gameInstallations";
import ConsoleExitDialog from "./components/ConsoleExitDialog";
import { consoleNavigationTarget, createRepeatGate, visibleFocusable } from "./consoleNavigation.mjs";
import { playConsoleSound } from "./consoleSounds";
import "./consoleMode.css";

const MODE_KEY = "xplode:desktop-display-mode";
const gameId = (game) => String(game?.steam_appid || game?.appid || game?.id || "");
const gameName = (game) => game?.name || game?.title || "Game";
const uniqueGames = (games) => [...new Map(games.filter((game) => gameId(game)).map((game) => [gameId(game), game])).values()];
const artworkCache = new Map();
const trimmedLogos = new Map();
function ConsoleSystemStatus() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    let timer;
    const updateClock = () => {
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(updateClock, 60000 - (current.getSeconds() * 1000 + current.getMilliseconds()));
    };
    const onVisibilityChange = () => { if (document.visibilityState === "visible") { window.clearTimeout(timer); updateClock(); updateConnection(); } };
    updateClock();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { window.removeEventListener("online", updateConnection); window.removeEventListener("offline", updateConnection); document.removeEventListener("visibilitychange", onVisibilityChange); window.clearTimeout(timer); };
  }, []);
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(now);
  return <div className="xconsole-system-status"><span className="xconsole-network-status" aria-label={online ? "Network connected" : "Network disconnected"} title={online ? "Network connected" : "Network disconnected"}>{online ? <Wifi size={19} aria-hidden="true" /> : <WifiOff size={19} aria-hidden="true" />}</span><time dateTime={now.toISOString()}>{time}</time></div>;
}
function controllerType(controller) {
  if (!controller) return "keyboard";
  const id = controller.id.toLowerCase();
  if (/playstation|dualshock|dualsense|vendor[: ]*0?54c|054c[-:]/.test(id)) return "playstation";
  if (/xbox|xinput|vendor[: ]*0?45e|045e[-:]/.test(id)) return "xbox";
  return "controller";
}

function ConsoleInputIndicator() {
  const [inputType, setInputType] = useState("keyboard");
  useEffect(() => {
    const update = () => {
      const controller = Array.from(navigator.getGamepads?.() || []).find((item) => item?.connected);
      setInputType(controllerType(controller));
    };
    update();
    window.addEventListener("gamepadconnected", update);
    window.addEventListener("gamepaddisconnected", update);
    const timer = window.setInterval(update, 1000);
    return () => { window.removeEventListener("gamepadconnected", update); window.removeEventListener("gamepaddisconnected", update); window.clearInterval(timer); };
  }, []);
  const label = { keyboard: "Keyboard", xbox: "Xbox controller", playstation: "PlayStation controller", controller: "Controller" }[inputType];
  const hints = inputType === "keyboard"
    ? [["↑ ↓ ← →", "Navigate"], ["Enter", "Select"], ["Esc", "Back"]]
    : inputType === "playstation"
      ? [["D-pad / stick", "Navigate"], ["✕", "Select"], ["○", "Back"], ["L1 / R1", "Library / Store"]]
      : inputType === "xbox"
        ? [["D-pad / stick", "Navigate"], ["A", "Select"], ["B", "Back"], ["LB / RB", "Library / Store"]]
        : [["D-pad / stick", "Navigate"], ["Button 1", "Select"], ["Button 2", "Back"], ["Buttons 5 / 6", "Library / Store"]];
  return <footer className="xconsole-hints"><div className="xconsole-input-help"><button type="button" className="xconsole-input-indicator" aria-label={`${label} navigation controls`} aria-describedby="xconsole-input-help">{inputType === "xbox" || inputType === "playstation" ? <img src={inputType === "xbox" ? xboxLogo : playstationLogo} alt="" /> : inputType === "keyboard" ? <Keyboard size={23} aria-hidden="true" /> : <Gamepad2 size={23} aria-hidden="true" />}</button><div id="xconsole-input-help" className="xconsole-input-tooltip" role="tooltip"><strong>{label} controls</strong>{hints.map(([key, action]) => <div className="xconsole-input-hint" key={action}><kbd>{key}</kbd><span>{action}</span></div>)}</div></div></footer>;
}
function useCachedArtwork(game, kind, enabled = true) {
  const id = gameId(game);
  const key = `${id}:${kind}`;
  const [result, setResult] = useState(() => ({ key, url: artworkCache.get(key)?.url || "" }));
  useEffect(() => {
    let active = true;
    if (!enabled) return;
    let existing = artworkCache.get(key);
    if (existing?.failedAt && Date.now() - existing.failedAt > 300000) { artworkCache.delete(key); existing = null; }
    setResult({ key, url: existing?.url || "" });
    if (!/^[1-9]\d*$/.test(id)) { setResult({ key, url: null }); return; }
    if (existing?.failedAt && !existing.url) { setResult({ key, url: null }); return; }
    const entry = existing || {};
    if (!entry.promise && !entry.url) {
      const load = async () => {
        if (kind !== "logo") return invoke("console_cached_artwork", { gameId: id, kind });
        try { return await invoke("console_cached_artwork", { gameId: id, kind: "gridlogo" }); } catch { /* Cache miss. */ }
        try {
          const { data } = await axios.get(`/games/console-logo/${encodeURIComponent(id)}`, { timeout: 7000 });
          if (data?.url) return await invoke("console_cached_artwork", { gameId: id, kind: "gridlogo", sourceUrl: data.url });
        } catch { /* Use Steam if the directory is unavailable. */ }
        entry.failedAt = Date.now();
        return invoke("console_cached_artwork", { gameId: id, kind: "logo" });
      };
      entry.promise = load().then((bytes) => {
        const data = new Uint8Array(bytes);
        const type = data[0] === 0x89 && data[1] === 0x50 ? "image/png" : data[0] === 0x52 && data[1] === 0x49 ? "image/webp" : "image/jpeg";
        entry.url = URL.createObjectURL(new Blob([data], { type }));
        return entry.url;
      }).catch(() => { entry.failedAt = Date.now(); return null; });
      artworkCache.set(key, entry);
    }
    Promise.resolve(entry.url || entry.promise).then((url) => { if (active) setResult({ key, url }); });
    return () => { active = false; };
  }, [id, kind, key, enabled]);
  return result.key === key ? result.url : artworkCache.get(key)?.url || "";
}

function GameArtwork({ game, type = "poster", className = "", eager = false }) {
  const anchor = useRef(null);
  const [visible, setVisible] = useState(eager);
  const cached = useCachedArtwork(game, "poster", visible);
  const sources = type === "banner" ? consoleHeroSources(game) : libraryPosterSources(game);
  const [index, setIndex] = useState(0);
  const source = cached || (cached === null ? sources[index] : "");
  useEffect(() => {
    if (visible || !anchor.current) return;
    if (!("IntersectionObserver" in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { root: anchor.current.closest(".xconsole-rail"), rootMargin: "0px 200px" });
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => setIndex(0), [gameId(game), type]);
  return <span ref={anchor} className={`${className} xconsole-poster-frame`}>{source ? <img src={source} alt="" onError={() => setIndex((value) => value + 1)} /> : cached === null ? <span className="xconsole-art-fallback"><Gamepad2 size={26} aria-hidden="true" /><span>{gameName(game)}</span></span> : null}</span>;
}

// Store artwork is kept only while its component is on screen, never in the launcher cache.
function StoreArtwork({ game, kind, className, eager = false }) {
  const anchor = useRef(null);
  const [visible, setVisible] = useState(eager);
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  const id = gameId(game);
  useEffect(() => {
    if (visible || !anchor.current) return;
    if (!("IntersectionObserver" in window)) { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } }, { root: anchor.current.closest(".xconsole-store-scroll"), rootMargin: "250px 0px" });
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, [visible]);
  useEffect(() => {
    if (!visible || !/^[1-9]\d*$/.test(id)) return;
    let active = true;
    let objectUrl = "";
    setSource(""); setFailed(false);
    invoke("console_cached_artwork", { gameId: id, kind, persist: false }).then((bytes) => {
      if (!active) return;
      const data = new Uint8Array(bytes);
      const type = data[0] === 0x89 && data[1] === 0x50 ? "image/png" : data[0] === 0x52 && data[1] === 0x49 ? "image/webp" : "image/jpeg";
      objectUrl = URL.createObjectURL(new Blob([data], { type }));
      setSource(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id, kind, visible]);
  return <span ref={anchor} className={className} aria-hidden="true">{source ? <img src={source} alt="" /> : failed && <span className="xconsole-store-art-fallback"><Gamepad2 size={24} /></span>}</span>;
}

function ConsoleStore({ games, loading, error, search, onOpen, onRefresh }) {
  const featured = games[0];
  const description = (featured?.short_description || featured?.description || featured?.desc || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return <main className="xconsole-store-scroll">
    {loading && !games.length ? <div className="xconsole-state"><span className="xconsole-spinner" /> Loading games…</div> : error && !games.length ? <div className="xconsole-state"><p>{error}</p><button className="xconsole-outline" onClick={onRefresh}>Try again</button></div> : !games.length ? <div className="xconsole-state"><Gamepad2 size={34} /><h2>{search ? "No games found" : "No games available right now"}</h2><p>{search ? "Try another search." : "Try refreshing in a moment."}</p></div> : <>
      {!search && featured && <section className="xconsole-store-hero" aria-label={`Featured game: ${gameName(featured)}`}><StoreArtwork key={`hero-${gameId(featured)}`} game={featured} kind="hero" className="xconsole-store-hero-art" eager /><div className="xconsole-store-hero-content"><span className="xconsole-store-kicker">FEATURED GAME</span><h2>{gameName(featured)}</h2>{description && <p>{description}</p>}<button type="button" className="xconsole-primary" onClick={() => onOpen(featured)}>Explore game <ArrowUpRight size={16} /></button></div></section>}
      <section className="xconsole-store-browse" aria-label="Browse games"><div className="xconsole-store-heading"><div><span className="xconsole-store-kicker">THE STORE</span><h2>{search ? "Search results" : "Find your next game"}</h2></div><span>{games.length} {games.length === 1 ? "game" : "games"}</span></div><div className="xconsole-store-grid">{games.map((game, index) => <button key={gameId(game)} type="button" className="xconsole-store-card" onClick={() => onOpen(game)} aria-label={`View ${gameName(game)}`}><StoreArtwork game={game} kind="header" className="xconsole-store-card-art" eager={index < 8} /><span className="xconsole-store-card-copy"><strong>{gameName(game)}</strong><span>View game <ArrowUpRight size={14} /></span></span></button>)}</div></section>
    </>}
  </main>;
}

function ConsoleSearch({ query, setQuery, onOpen, featuredGames, featuredLoading, featuredError }) {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [suggested, setSuggested] = useState(false);
  const searchValue = query.trim();
  useEffect(() => {
    setError(""); setSuggested(false);
    if (!searchValue) { setResults([]); setLoading(false); return; }
    setResults([]); setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await axios.get("/games/search", { params: { q: searchValue }, signal: controller.signal });
        let games = Array.isArray(response.data) ? response.data : [];
        let isSuggested = false;
        if (!games.length) {
          const suggestions = await axios.get("/games/search/suggestions", { params: { q: searchValue }, signal: controller.signal });
          games = Array.isArray(suggestions.data) ? suggestions.data : [];
          isSuggested = true;
        }
        if (!controller.signal.aborted) { setResults(uniqueGames(games)); setSuggested(isSuggested); }
      } catch { if (!controller.signal.aborted) setError("Couldn’t search games. Please try again."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [searchValue]);
  const displayGames = searchValue ? results : featuredGames.slice(0, 6);
  const rows = ["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
  return <main className="xconsole-search-page">
    <div className="xconsole-search-layout"><section className="xconsole-search-entry" aria-labelledby="console-search-title"><span className="xconsole-store-kicker">XPLODE STORE</span><h2 id="console-search-title">Find a game.</h2><p>Search the catalogue by name.</p><label className="xconsole-search-field"><Search size={20} aria-hidden="true" /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search games" aria-label="Search games" maxLength={100} /></label>
      <div className="xconsole-keyboard" role="group" aria-label="On-screen keyboard">{rows.map((row) => <div className="xconsole-keyboard-row" key={row}>{[...row].map((letter) => <button type="button" key={letter} onClick={() => setQuery((value) => (value + letter).slice(0, 100))} aria-label={letter}>{letter.toUpperCase()}</button>)}</div>)}<div className="xconsole-keyboard-row xconsole-keyboard-tools"><button type="button" onClick={() => setQuery((value) => value.slice(0, -1))}>Backspace</button><button type="button" onClick={() => setQuery((value) => (value + " ").slice(0, 100))}>Space</button><button type="button" onClick={() => setQuery("")}>Clear</button></div></div>
    </section><section className="xconsole-search-results" aria-live="polite"><div className="xconsole-search-results-heading"><h2>{!searchValue ? "Featured games" : suggested && results.length ? "Possible matches" : "Games"}</h2>{searchValue && !loading && results.length > 0 && <span>{results.length} {results.length === 1 ? "result" : "results"}</span>}</div>{searchValue && loading ? <div className="xconsole-search-message"><span className="xconsole-spinner" /> Searching…</div> : searchValue && error ? <p className="xconsole-search-message" role="alert">{error}</p> : !searchValue && !displayGames.length && featuredLoading ? <div className="xconsole-search-message"><span className="xconsole-spinner" /> Loading featured games…</div> : !searchValue && !displayGames.length && featuredError ? <p className="xconsole-search-message" role="alert">Couldn’t load featured games. You can still search.</p> : !displayGames.length ? <p className="xconsole-search-message">{searchValue ? "No games found. Try a different name." : "Start typing to find your next game."}</p> : <div className="xconsole-search-grid">{displayGames.map((game, index) => <button key={gameId(game)} type="button" className="xconsole-store-card" onClick={() => onOpen(game)} aria-label={`View ${gameName(game)}`}><StoreArtwork game={game} kind="header" className="xconsole-store-card-art" eager={index < 6} /><span className="xconsole-store-card-copy"><strong>{gameName(game)}</strong><ArrowUpRight size={16} /></span></button>)}</div>}</section></div>
  </main>;
}

function GameBackdrop({ game }) {
  const cached = useCachedArtwork(game, "hero");
  const id = gameId(game);
  const sourcesKey = JSON.stringify(consoleHeroSources(game));
  const [layers, setLayers] = useState([]);
  useEffect(() => {
    if (cached === "") return;
    let cancelled = false;
    let image;
    let index = 0;
    const sources = [...new Set([cached, ...JSON.parse(sourcesKey)].filter(Boolean))];
    const loadNext = () => {
      if (cancelled) return;
      if (index >= sources.length) { setLayers([]); return; }
      const source = sources[index++];
      image = new Image();
      image.onload = () => {
        if (!cancelled) setLayers((previous) => {
          if (previous.at(-1)?.source === source) return previous;
          return [...previous.slice(-1), { source, id }];
        });
      };
      image.onerror = loadNext;
      image.src = source;
    };
    loadNext();
    return () => { cancelled = true; if (image) { image.onload = null; image.onerror = null; } };
  }, [cached, id, sourcesKey]);
  useEffect(() => {
    if (layers.length < 2) return;
    const timer = window.setTimeout(() => setLayers((current) => current.slice(-1)), 500);
    return () => window.clearTimeout(timer);
  }, [layers]);
  return <div className="xconsole-backdrop" aria-hidden="true">
    {layers.map((layer) => <img key={`${layer.id}-${layer.source}`} className="xconsole-backdrop-image xconsole-backdrop-enter" src={layer.source} alt="" />)}
  </div>;
}

function ConsoleGameLogo({ game }) {
  const cached = useCachedArtwork(game, "logo");
  const [failed, setFailed] = useState(false);
  const [trimmed, setTrimmed] = useState(null);
  useEffect(() => setFailed(false), [gameId(game)]);
  const value = game?.logos || game?.logo || game?.logo_image;
  const first = Array.isArray(value) ? value[0] : value;
  const fallback = typeof first === "string" ? first : first?.url || first?.thumb;
  const source = cached || (cached === null ? fallback : "");
  useEffect(() => {
    if (!source) return;
    const saved = trimmedLogos.get(source);
    if (saved) { setTrimmed({ source, url: saved }); return; }
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) return;
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
        for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] > 8) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
        }
        if (right < left || bottom < top) return;
        const crop = document.createElement("canvas");
        crop.width = right - left + 1; crop.height = bottom - top + 1;
        const cropContext = crop.getContext("2d");
        if (!cropContext) return;
        cropContext.drawImage(canvas, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
        const url = crop.toDataURL("image/png");
        if (trimmedLogos.size >= 100) trimmedLogos.delete(trimmedLogos.keys().next().value);
        trimmedLogos.set(source, url);
        if (!cancelled) setTrimmed({ source, url });
      } catch { /* Use the original if its host prevents canvas access. */ }
    };
    image.src = source;
    return () => { cancelled = true; };
  }, [source]);
  return <div className="xconsole-logo">{source && !failed ? <div className="details-logo-frame"><img src={trimmed?.source === source ? trimmed.url : source} alt={gameName(game)} onError={() => setFailed(true)} /></div> : <h1>{gameName(game)}</h1>}</div>;
}

const retiredHomies = new Set(["carryislive-youtube", "ishowspeed-youtube", "missmikkaa-twitch", "elden-ring-preview"]);
const activeHomies = (items) => Array.isArray(items) ? items.filter((item) => item?.id && !retiredHomies.has(item.id)) : [];

function ConsoleHomie({ homie, onOpen }) {
  const [failed, setFailed] = useState(false);
  const name = homie.creator || homie.name || homie.channel || "Creator";
  const avatar = creatorAvatarUrl(homie);
  useEffect(() => setFailed(false), [avatar]);
  return <button type="button" className="xconsole-person" onClick={() => onOpen(homie)} aria-label={`Open ${name}'s stream`}><span className="xconsole-person-avatar">{avatar && !failed ? <img src={avatar} alt="" loading="lazy" onError={(event) => handleCreatorAvatarError(event, homie, () => setFailed(true))} /> : <span>{name.charAt(0).toUpperCase()}</span>}</span><span className="xconsole-person-details"><strong>{name}</strong><small>{homie.platform ? homie.platform.charAt(0).toUpperCase() + homie.platform.slice(1) : "Creator"}</small></span><ArrowUpRight size={15} aria-hidden="true" /></button>;
}

function ConsoleProfileSocial({ refreshKey, onFriend, onHomie }) {
  const [activeTab, setActiveTab] = useState("friends");
  const [friends, setFriends] = useState(null);
  const [homies, setHomies] = useState(null);
  const [friendError, setFriendError] = useState(false);
  const [homieError, setHomieError] = useState(false);
  const [creatorDetails, setCreatorDetails] = useState({});
  const creatorIds = useMemo(() => (homies || []).filter((homie) => /^(twitch|kick)$/.test(homie.platform || "") && /^creator-[a-f0-9]{24}$/i.test(homie.id)).slice(0, 100).map((homie) => homie.id.slice(8)).sort().join(","), [homies]);
  useEffect(() => {
    const controller = new AbortController();
    setFriends(null); setHomies(null); setFriendError(false); setHomieError(false);
    axios.get("/friends", { params: { compact: 1 }, signal: controller.signal }).then(({ data }) => { if (!controller.signal.aborted) setFriends(Array.isArray(data) ? data : []); }).catch(() => { if (!controller.signal.aborted) setFriendError(true); });
    axios.get("/profile/homies", { signal: controller.signal }).then(({ data }) => { if (!controller.signal.aborted) setHomies(activeHomies(data)); }).catch(() => { if (!controller.signal.aborted) setHomieError(true); });
    return () => controller.abort();
  }, [refreshKey]);
  useEffect(() => {
    const update = (event) => { if (Array.isArray(event.detail?.homies)) { setHomies(activeHomies(event.detail.homies)); setHomieError(false); } };
    window.addEventListener(STREAM_FAVORITES_CHANGED, update);
    return () => window.removeEventListener(STREAM_FAVORITES_CHANGED, update);
  }, []);
  useEffect(() => {
    if (!creatorIds) { setCreatorDetails({}); return; }
    const controller = new AbortController();
    axios.get("/creators/status", { params: { ids: creatorIds }, signal: controller.signal }).then(({ data }) => { if (!controller.signal.aborted) setCreatorDetails(data || {}); }).catch(() => {});
    return () => controller.abort();
  }, [creatorIds]);
  const base = (axios.defaults.baseURL || "").replace(/\/$/, "");
  return <section className="xconsole-social-area" aria-label="Your community">
    <div className="xconsole-social-tabs" role="tablist" aria-label="Profile connections"><button id="console-friends-tab" type="button" role="tab" aria-selected={activeTab === "friends"} aria-controls="console-friends-panel" onClick={() => setActiveTab("friends")}><Users size={19} /> Friends {friends && <span>{friends.length}</span>}</button><button id="console-homies-tab" type="button" role="tab" aria-selected={activeTab === "homies"} aria-controls="console-homies-panel" onClick={() => setActiveTab("homies")}><Heart size={19} /> Fav homies {homies && <span>{homies.length}</span>}</button></div>
    <div id="console-friends-panel" role="tabpanel" aria-labelledby="console-friends-tab" hidden={activeTab !== "friends"}>
      <div className="xconsole-social-list">{friendError ? <p className="xconsole-social-empty" role="status">Couldn’t load your friends. Reopen your profile to try again.</p> : !friends ? <p className="xconsole-social-empty" role="status">Loading friends…</p> : !friends.length ? <p className="xconsole-social-empty">Your friends will show up here.</p> : friends.map((friend) => { const name = friend.name || friend.username || "Friend"; const avatar = friend.avatarPath ? `${base}${friend.avatarPath}` : profileImageSrc(friend.profilePic); return <button type="button" className="xconsole-person" key={friend._id} onClick={() => onFriend(friend)} aria-label={`Open chat with ${name}`}><span className="xconsole-person-avatar"><img src={avatar} alt="" loading="lazy" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = DEFAULT_PROFILE_AVATAR; }} /></span><span className="xconsole-person-details"><strong>{name}</strong><small>{friend.username ? `@${friend.username}` : "Friend"}</small></span><ArrowUpRight size={15} aria-hidden="true" /></button>; })}</div>
    </div>
    <div id="console-homies-panel" role="tabpanel" aria-labelledby="console-homies-tab" hidden={activeTab !== "homies"}>
      <div className="xconsole-social-list">{homieError ? <p className="xconsole-social-empty" role="status">Couldn’t load your homies. Reopen your profile to try again.</p> : !homies ? <p className="xconsole-social-empty" role="status">Loading homies…</p> : !homies.length ? <p className="xconsole-social-empty">Your favorite creators will show up here.</p> : homies.map((homie) => <ConsoleHomie key={homie.id} homie={{ ...homie, avatarUrl: creatorDetails[homie.id.slice(8)]?.avatarUrl || homie.avatarUrl }} onOpen={onHomie} />)}</div>
    </div>
  </section>;
}

function ConsoleView({ tab, setTab, games, loading, error, selected, artworkGame, setSelected, search, setSearch, detailsOpen, setDetailsOpen, install, running, busy, message, onSetUp, onLaunch, onStop, onOpenStore, onRefresh, onExit, onLogin, signedIn, profile, profileError, refreshKey, onFriend, onHomie }) {
  const rail = useRef(null);
  const shelf = useRef(null);
  const actions = useRef(null);
  const wasDetailsOpen = useRef(false);
  const initiallyFocused = useRef(false);
  useEffect(() => {
    const node = actions.current;
    if (!node?.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const animation = node.animate([{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 280, easing: "ease-out" });
    return () => animation.cancel();
  }, [gameId(selected), tab]);
  useEffect(() => {
    const container = shelf.current;
    const strip = rail.current;
    if (!container || !strip) return;
    const resize = () => {
      const tile = strip.querySelector(".xconsole-game");
      if (!tile) return;
      const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
      const width = tile.offsetWidth;
      const available = container.clientWidth;
      const count = Math.max(1, Math.floor((available - 24 + gap) / (width + gap)));
      strip.style.width = `${Math.min(available, count * width + (count - 1) * gap + 24)}px`;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    return () => observer.disconnect();
  }, [games.length, loading, tab]);
  useEffect(() => {
    const returning = wasDetailsOpen.current && !detailsOpen;
    wasDetailsOpen.current = detailsOpen;
    if (!detailsOpen && !returning) return;
    const frame = requestAnimationFrame(() => {
      if (detailsOpen) actions.current?.querySelector(".xconsole-primary:not(:disabled)")?.focus();
      else rail.current?.querySelector(".xconsole-game.is-selected")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [detailsOpen]);
  useEffect(() => {
    if (detailsOpen && rail.current?.contains(document.activeElement)) actions.current?.querySelector(".xconsole-primary:not(:disabled)")?.focus();
  }, [detailsOpen, install, busy]);
  useEffect(() => {
    if (loading || !games.length || initiallyFocused.current) return;
    initiallyFocused.current = true;
    const frame = requestAnimationFrame(() => {
      const current = document.activeElement;
      if (current === document.body || current?.classList.contains("xconsole-nav-button")) rail.current?.querySelector(".xconsole-game.is-selected")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, games.length]);
  const setTabAndReset = (next) => { setTab(next); setSearch(""); setDetailsOpen(false); setSelected(""); };
  const lastPlayed = selected?.lastPlayed ? new Date(selected.lastPlayed) : null;
  const addedAt = selected?.addedAt ? new Date(selected.addedAt) : null;
  const hasLastPlayed = Boolean(install?.available && lastPlayed && Number.isFinite(lastPlayed.getTime()));
  const displayDate = hasLastPlayed ? lastPlayed : addedAt;
  const displayDateText = displayDate && Number.isFinite(displayDate.getTime()) ? new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(displayDate) : "Date unavailable";

  return <div className="xconsole" role="region" aria-label="Xplode console mode">
    <aside className="xconsole-sidebar">
      <img className="xconsole-brand" src="/New%20Assets/LOGO%20Download.svg" alt="Xplode" />
      <nav className="xconsole-nav" aria-label="Console navigation">
        <button type="button" className={`xconsole-nav-button${tab === "library" ? " is-active" : ""}`} onClick={() => setTabAndReset("library")} aria-label="Library" aria-current={tab === "library" ? "page" : undefined}><img src="/New%20Assets/Library.svg" alt="" /></button>
        <button type="button" className={`xconsole-nav-button${tab === "store" ? " is-active" : ""}`} onClick={() => setTabAndReset("store")} aria-label="Store" aria-current={tab === "store" ? "page" : undefined}><img src="/New%20Assets/Home.svg" alt="" /></button>
        <button type="button" className={`xconsole-nav-button${tab === "search" ? " is-active" : ""}`} onClick={() => setTabAndReset("search")} aria-label="Search" aria-current={tab === "search" ? "page" : undefined}><Search size={22} aria-hidden="true" /></button>
        <button type="button" className="xconsole-nav-button" onClick={onExit} aria-label="Exit options"><LogOut size={22} aria-hidden="true" /></button>
      </nav>
      <button type="button" className={`xconsole-avatar-button${tab === "profile" ? " is-active" : ""}`} onClick={() => signedIn ? setTabAndReset("profile") : onLogin()} aria-label={signedIn ? "Your profile" : "Sign in"} aria-current={tab === "profile" ? "page" : undefined}><img src={profileImageSrc(profile?.profilePic)} alt="" onError={(event) => { event.currentTarget.src = DEFAULT_PROFILE_AVATAR; }} /></button>
    </aside>
    <div className="xconsole-stage">
      {tab === "profile" ? <div className="xconsole-profile-background" style={{ backgroundImage: `linear-gradient(90deg, #080808ee, #08080899), linear-gradient(0deg, #080808, transparent 80%), url("${profileImageSrc(profile?.bannerPic, DEFAULT_PROFILE_BANNER)}")` }} /> : tab === "library" && selected && <GameBackdrop game={artworkGame || selected} />}
      <header className="xconsole-header">
        <div className="xconsole-section-label"><h1>{tab === "profile" ? "YOUR PROFILE" : tab === "search" ? "SEARCH" : tab === "library" ? "YOUR LIBRARY" : "EXPLORE GAMES"}</h1>{(tab === "library" || tab === "store") && <span>{games.length}</span>}</div>
        <ConsoleSystemStatus />
      </header>
      {tab === "profile" ? <main className="xconsole-profile"><div className="xconsole-profile-layout"><div className="xconsole-profile-intro"><div className="xconsole-profile-identity"><img src={profileImageSrc(profile?.profilePic)} alt="" onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = DEFAULT_PROFILE_AVATAR; }} /><div><span className="xconsole-feature-kicker">YOUR XPLODE PROFILE</span><h2>{profile?.name || (profileError ? "Profile unavailable" : "Loading profile…")}</h2>{profile?.username && <p>@{profile.username}</p>}</div></div>{profileError ? <p role="alert">{profileError}</p> : profile && <section className="xconsole-profile-about"><h3>About</h3><p>{profile.about || "No description added yet."}</p></section>}<button className="xconsole-outline" onClick={() => setTabAndReset("library")}><ArrowLeft size={16} /> Back to library</button></div>{profile && !profileError && <ConsoleProfileSocial refreshKey={refreshKey} onFriend={onFriend} onHomie={onHomie} />}</div></main> : tab === "search" ? <ConsoleSearch query={search} setQuery={setSearch} onOpen={onOpenStore} featuredGames={games} featuredLoading={loading} featuredError={error} /> : tab === "store" ? <ConsoleStore games={games} loading={loading} error={error} search={search} onOpen={onOpenStore} onRefresh={onRefresh} /> : <main className="xconsole-main">
        {loading ? <div className="xconsole-state"><span className="xconsole-spinner" /> Loading games…</div> : error ? <div className="xconsole-state"><p>{error}</p><button className="xconsole-outline" onClick={onRefresh}>Try again</button></div> : tab === "library" && !signedIn ? <div className="xconsole-state"><Gamepad2 size={34} /><h2>Your games are waiting</h2><p>Sign in to see your library and launch games on this device.</p><button className="xconsole-primary" onClick={onLogin}>Sign in</button></div> : !games.length ? <div className="xconsole-state"><Gamepad2 size={34} /><h2>{search ? "No games found" : tab === "library" ? "Your library is empty" : "No games available right now"}</h2><p>{search ? "Try another search." : tab === "library" ? "Explore the store to find your next game." : "Try refreshing in a moment."}</p>{!search && tab === "library" && <button className="xconsole-primary" onClick={() => setTabAndReset("store")}>Explore store</button>}</div> : <>
          {selected && <section className="xconsole-feature" aria-label={`${gameName(selected)} details`}>
            <div className="xconsole-feature-content"><div className="xconsole-game-info-enter" key={`${tab}-${gameId(selected)}`}><span className="xconsole-feature-kicker">{tab === "library" ? "YOUR COLLECTION" : "DISCOVER ON XPLODE"}</span><ConsoleGameLogo game={artworkGame || selected} />
              {tab === "library" && install !== undefined && <div className="xconsole-last-played"><span>{hasLastPlayed ? "LAST PLAYED" : "ADDED TO LIBRARY"}</span><strong>{displayDateText}</strong></div>}</div>
              <div className="xconsole-feature-actions" ref={actions}>
                {tab === "library" ? <>
                  <button className="xconsole-primary" tabIndex={detailsOpen ? 0 : -1} disabled={busy || install === undefined} onClick={running ? onStop : install?.available ? onLaunch : onSetUp}>{running ? <><X size={17} /> Stop</> : install?.available ? <><Play size={16} fill="currentColor" /> Play</> : <><Gamepad2 size={17} /> Verify now</>}</button>
                  <button className="xconsole-outline" tabIndex={detailsOpen ? 0 : -1} onClick={onOpenStore}>Game details <ArrowUpRight size={15} /></button>
                </> : <button className="xconsole-primary" tabIndex={detailsOpen ? 0 : -1} onClick={onOpenStore}>Game details <ArrowUpRight size={16} /></button>}
              </div>{message && <p className="xconsole-message" role="status">{message}</p>}
            </div>
          </section>}
          <section className="xconsole-shelf" ref={shelf} aria-label={tab === "library" ? "Your games" : "Featured games"}><div className="xconsole-rail-heading"><h2>{tab === "library" ? "YOUR GAMES" : "FEATURED GAMES"}</h2></div>
            <div className="xconsole-rail" ref={rail}>{games.map((game, index) => <button type="button" key={gameId(game)} data-game-id={gameId(game)} className={`xconsole-game${gameId(selected) === gameId(game) ? " is-selected" : ""}`} onFocus={(event) => { setSelected(gameId(game)); setDetailsOpen(false); event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" }); }} onClick={() => { setSelected(gameId(game)); setDetailsOpen(true); }} aria-label={`Open ${gameName(game)}`} aria-pressed={gameId(selected) === gameId(game)}><GameArtwork game={game} className="xconsole-poster" eager={index < 6} /></button>)}</div>
          </section>
        </>}
      </main>}
      <ConsoleInputIndicator />
    </div>
  </div>;
}

export function DesktopModeControls() {
  const navigate = useNavigate();
  const location = useLocation();
  const token = useAuthToken();
  const userId = token ? tokenPayload(token)?.id : null;
  const [mode, setModeState] = useState(() => { try { return localStorage.getItem(MODE_KEY) === "console" ? "console" : "pc"; } catch { return "pc"; } });
  const [openingConsole, setOpeningConsole] = useState(() => mode === "console");
  const [portalTarget, setPortalTarget] = useState(null);
  const [suspended, setSuspended] = useState(false);
  const [tab, setTab] = useState("library");
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState("");
  const [library, setLibrary] = useState([]);
  const [libraryOwner, setLibraryOwner] = useState(null);
  const [storeGames, setStoreGames] = useState(() => readStoreData("home") || []);
  const [libraryLoading, setLibraryLoading] = useState(() => Boolean(token) && mode === "console");
  const [storeLoading, setStoreLoading] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const [storeError, setStoreError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [gameDetails, setGameDetails] = useState(null);
  const detailsCache = useRef(new Map());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [install, setInstall] = useState(undefined);
  const [running, setRunning] = useState(false);
  const [showVerification, setShowVerification] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const overlay = useRef(null);
  const stateRef = useRef({});
  const consoleInputAt = useRef(0);
  const fullscreenTransition = useRef(Promise.resolve());

  useEffect(() => {
    if (!isTauri()) return;
    fullscreenTransition.current = fullscreenTransition.current
      .catch(() => {})
      .then(() => getCurrentWindow().setFullscreen(mode === "console"))
      .catch((error) => console.error("Could not change launcher fullscreen mode:", error));
  }, [mode]);

  useEffect(() => {
    if (mode !== "console") { setOpeningConsole(false); return; }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setOpeningConsole(false); return; }
    setOpeningConsole(true);
    const timer = window.setTimeout(() => setOpeningConsole(false), 1500);
    return () => window.clearTimeout(timer);
  }, [mode]);

  useEffect(() => {
    if (mode !== "console") return;
    document.documentElement.classList.add("xconsole-mode-active");
    return () => document.documentElement.classList.remove("xconsole-mode-active");
  }, [mode]);

  useEffect(() => {
    if (mode !== "console" || suspended || location.pathname === "/login") return;
    const isConsoleTarget = (target) => target instanceof Element && Boolean(target.closest(".xconsole-root, .xconsole-exit-dialog, .game-verify-dialog"));
    const controller = () => Array.from(navigator.getGamepads?.() || []).find((item) => item?.connected);
    const onFocus = (event) => { if (isConsoleTarget(event.target) && performance.now() - consoleInputAt.current < 500) playConsoleSound("navigate", controller()); };
    const onClick = (event) => { if (isConsoleTarget(event.target) && event.target.closest("button:not(:disabled), a[href]")) playConsoleSound("select", controller()); };
    const onKey = (event) => { if (!isConsoleTarget(event.target)) return; consoleInputAt.current = performance.now(); if (event.key === "Escape") playConsoleSound("back", controller()); };
    const onPointerDown = () => { consoleInputAt.current = performance.now(); };
    const onMouseMove = (event) => { if (event.movementX || event.movementY) document.documentElement.classList.remove("xconsole-controller-active"); };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("mousemove", onMouseMove);
    return () => { document.removeEventListener("focusin", onFocus); document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onPointerDown, true); document.removeEventListener("mousemove", onMouseMove); document.documentElement.classList.remove("xconsole-controller-active"); };
  }, [mode, suspended, location.pathname]);

  useEffect(() => {
    setProfile(null); setProfileError("");
    if (mode !== "console" || !token) return;
    const controller = new AbortController();
    axios.get("/profile", { signal: controller.signal }).then(({ data }) => setProfile(data)).catch(() => { if (!controller.signal.aborted) setProfileError("Could not load your profile. Please try again."); });
    return () => controller.abort();
  }, [mode, token, refreshKey]);

  const setMode = useCallback((next) => {
    if (next === "console" && mode !== "console") setOpeningConsole(true);
    setModeState(next); setSuspended(false); setDetailsOpen(false); setSelectedId(""); setSearch("");
    if (next === "console") setTab("library");
    try { localStorage.setItem(MODE_KEY, next); } catch { /* Optional preference. */ }
  }, [mode]);

  useEffect(() => {
    const updateTarget = () => setPortalTarget(document.querySelector(".store-header-actions"));
    updateTarget();
    const observer = new MutationObserver(updateTarget);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [location.pathname]);

  useEffect(() => {
    if (mode !== "console") return;
    let active = true;
    setStoreLoading(true); setStoreError("");
    fetchStoreData("home").then((items) => { if (active) setStoreGames(Array.isArray(items) ? items : []); }).catch(() => { if (active && !readStoreData("home")) setStoreError("Couldn’t load the store right now."); }).finally(() => { if (active) setStoreLoading(false); });
    return () => { active = false; };
  }, [mode, refreshKey]);

  useEffect(() => {
    if (mode !== "console") return;
    if (!token) { setLibrary([]); setLibraryOwner(null); setLibraryLoading(false); setLibraryError(""); return; }
    let active = true;
    setLibraryLoading(true); setLibraryError("");
    getUserLibrary().then((items) => { if (active) { setLibrary(Array.isArray(items) ? items : []); setLibraryOwner(token); } }).catch(() => { if (active) { setLibrary([]); setLibraryOwner(token); setLibraryError("Couldn’t load your library right now."); } }).finally(() => { if (active) setLibraryLoading(false); });
    return () => { active = false; };
  }, [mode, token, refreshKey]);

  const catalog = useMemo(() => uniqueGames(storeGames), [storeGames]);
  const games = (tab === "library" ? uniqueGames(libraryOwner === token ? library : []).map((game) => {
    const local = userId ? getLocalLastPlayed(userId, gameId(game)) : null;
    const localTime = Date.parse(local) || 0;
    const serverTime = Date.parse(game.lastPlayed) || 0;
    return localTime > serverTime ? { ...game, lastPlayed: local } : game;
  }).sort((a, b) => (Date.parse(b.lastPlayed) || 0) - (Date.parse(a.lastPlayed) || 0)) : catalog).filter((game) => gameName(game).toLowerCase().includes(search.trim().toLowerCase()));
  const selected = games.find((item) => gameId(item) === selectedId) || games[0] || null;
  const selectedGameId = gameId(selected);
  const storeArtwork = useMemo(() => new Map(catalog.map((game) => [gameId(game), game])), [catalog]);
  const artworkGame = selected ? { ...storeArtwork.get(selectedGameId), ...selected, ...(gameDetails?.id === selectedGameId ? gameDetails.game : {}), steam_appid: selected.steam_appid || selected.appid || selected.id } : null;
  useEffect(() => {
    if (mode !== "console" || tab !== "library" || !/^[1-9]\d*$/.test(selectedGameId)) { setGameDetails(null); return; }
    const cached = detailsCache.current.get(selectedGameId);
    if (cached) { setGameDetails({ id: selectedGameId, game: cached }); return; }
    setGameDetails(null);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios.get(`/games/game/${encodeURIComponent(selectedGameId)}`, { signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted && data && typeof data === "object") { detailsCache.current.set(selectedGameId, data); setGameDetails({ id: selectedGameId, game: data }); }
      }).catch(() => {});
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [mode, tab, selectedGameId]);
  useEffect(() => {
    setInstall(undefined); setRunning(false); setShowVerification(false); setMessage("");
    if (mode !== "console" || tab !== "library" || !userId || !selectedGameId) return;
    let active = true;
    invoke("get_game_executable", { userId, gameId: selectedGameId }).then((result) => { if (active) setInstall(result); }).catch(() => { if (active) { setInstall(null); setMessage("Couldn’t check the selected game file."); } });
    let changed = false;
    const unsubscribe = subscribeGameProcess((event) => {
      if (event.userId !== userId.toLowerCase() || event.gameId !== selectedGameId) return;
      changed = true;
      setRunning(event.running);
      if (!event.running && event.lastPlayed) setLibrary((items) => items.map((game) => gameId(game) === selectedGameId ? { ...game, lastPlayed: event.lastPlayed } : game));
    });
    getGameProcessStatus(userId, selectedGameId).then((value) => { if (active && !changed) setRunning(value); }).catch(() => { if (active) setMessage("Couldn’t check whether the game is running."); });
    return () => { active = false; unsubscribe(); };
  }, [mode, tab, userId, selectedGameId]);

  const selectFile = async () => {
    if (!userId || !selectedGameId || busy) return;
    setBusy(true); setMessage("");
    try { const result = await changeLaunchOption("select_game_executable", { userId, gameId: selectedGameId }); if (result) { setInstall(result); setShowVerification(false); } }
    catch (error) { setMessage(typeof error === "string" ? error : "Couldn’t select the game file. Please try again."); }
    finally { setBusy(false); }
  };
  const selectSteam = async () => {
    if (!userId || !selectedGameId || busy || running) return;
    setBusy(true); setMessage("");
    try { setInstall(await changeLaunchOption("select_steam_game", { userId, gameId: selectedGameId })); setShowVerification(false); }
    catch (error) { setMessage(typeof error === "string" ? error : "Couldn’t set up Steam. Please try again."); }
    finally { setBusy(false); }
  };
  const launch = async () => {
    if (!userId || !selectedGameId || busy) return;
    setBusy(true); setMessage("");
    try {
      if (install?.source === "steam") { await invoke("launch_steam_game", { userId, gameId: selectedGameId }); }
      else await startGameProcess(userId, selected);
    } catch (error) { setMessage(typeof error === "string" ? error : "Couldn’t launch the game. Check its file and try again."); }
    finally { setBusy(false); }
  };
  const stop = async () => {
    if (!userId || !selectedGameId || busy) return;
    setBusy(true); setMessage("");
    try { await stopGameProcess(userId, selectedGameId); }
    catch (error) { setMessage(typeof error === "string" ? error : "Couldn’t stop the game. Please try again."); }
    finally { setBusy(false); }
  };
  const openStorePage = (game) => { const id = gameId(game) || selectedGameId; if (!id) return; setMode("pc"); navigate(`/store/game/${encodeURIComponent(id)}`); };
  const login = () => { setSuspended(true); navigate("/login", { state: { from: "/library" } }); };
  useEffect(() => { if (suspended && token && location.pathname === "/library") setSuspended(false); }, [suspended, token, location.pathname]);

  const back = useCallback(() => {
    if (suspended) { setSuspended(false); return; }
    if (detailsOpen) { setDetailsOpen(false); return; }
    if (tab === "store" || tab === "search" || tab === "profile") { setTab("library"); setSelectedId(""); setSearch(""); return; }
    setExitOpen(true);
  }, [suspended, detailsOpen, tab]);
  stateRef.current = { mode, suspended, tab, back, showVerification, busy, detailsOpen, exitOpen, openingConsole };

  useEffect(() => {
    if (mode !== "console" || location.pathname === "/login") return;
    const gate = createRepeatGate();
    let animation;
    let previouslyPressed = new Set();
    let stickActive = false;
    const tick = (now) => {
      if (document.visibilityState !== "hidden") {
        const controller = Array.from(navigator.getGamepads?.() || []).find((item) => item?.connected);
        if (controller) {
          const button = (index) => Boolean(controller.buttons[index]?.pressed);
          const pressed = new Set(controller.buttons.flatMap((item, index) => item.pressed ? [index] : []));
          const activeStick = controller.axes.some((axis) => Math.abs(axis) > .55);
          if (!stateRef.current.suspended && ([...pressed].some((index) => !previouslyPressed.has(index)) || (activeStick && !stickActive))) {
            document.documentElement.classList.add("xconsole-controller-active");
            consoleInputAt.current = performance.now();
          }
          previouslyPressed = pressed;
          stickActive = activeStick;
          if (stateRef.current.openingConsole) {
            gate("accept", button(0), now); gate("back", button(1), now);
            gate("prev", button(4), now); gate("next", button(5), now);
            animation = requestAnimationFrame(tick);
            return;
          }
          const downloadsDialog = document.querySelector(".downloads-view[open]");
          const verificationDialog = document.querySelector(".game-verify-dialog[open]");
          const exitDialog = document.querySelector(".xconsole-exit-dialog[open]");
          const lockedActions = !downloadsDialog && !verificationDialog && !exitDialog && !stateRef.current.suspended && stateRef.current.detailsOpen;
          const root = exitDialog || downloadsDialog || verificationDialog || (stateRef.current.suspended ? document.body : lockedActions ? overlay.current?.querySelector(".xconsole-feature-actions") : overlay.current);
          const candidates = visibleFocusable(root);
          const current = document.activeElement;
          const textInput = current && /^(INPUT|TEXTAREA|SELECT)$/.test(current.tagName);
          const directions = { up: button(12) || (controller.axes[1] ?? 0) < -.55, down: button(13) || (controller.axes[1] ?? 0) > .55, left: button(14) || (controller.axes[0] ?? 0) < -.55, right: button(15) || (controller.axes[0] ?? 0) > .55 };
          for (const [direction, down] of Object.entries(directions)) if (gate(direction, down, now, true) && !textInput) { const next = consoleNavigationTarget(current, candidates, direction); if (next && next !== current) consoleInputAt.current = performance.now(); next?.focus(); next?.scrollIntoView({ block: "nearest", inline: "nearest" }); }
          if (gate("accept", button(0), now) && !textInput) { if (candidates.includes(current)) current.click(); else candidates[0]?.focus(); }
          if (gate("back", button(1), now)) { playConsoleSound("back", controller); if (textInput) current.blur(); else if (stateRef.current.exitOpen) setExitOpen(false); else if (downloadsDialog) downloadsDialog.querySelector(".downloads-back")?.click(); else if (stateRef.current.showVerification) { if (!stateRef.current.busy) { setShowVerification(false); setMessage(""); } } else stateRef.current.back(); }
          if (!downloadsDialog && !stateRef.current.suspended && !stateRef.current.showVerification && !stateRef.current.exitOpen && !lockedActions && gate("prev", button(4), now)) { playConsoleSound("navigate", controller); setTab("library"); setDetailsOpen(false); setSelectedId(""); setSearch(""); }
          if (!downloadsDialog && !stateRef.current.suspended && !stateRef.current.showVerification && !stateRef.current.exitOpen && !lockedActions && gate("next", button(5), now)) { playConsoleSound("navigate", controller); setTab("store"); setDetailsOpen(false); setSelectedId(""); setSearch(""); }
        } else { previouslyPressed.clear(); stickActive = false; document.documentElement.classList.remove("xconsole-controller-active"); }
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [mode, location.pathname]);

  useEffect(() => {
    if (mode !== "console" || suspended || openingConsole || location.pathname === "/login") return;
    const timer = setTimeout(() => visibleFocusable(overlay.current).find((element) => element.classList.contains("xconsole-game") && element.classList.contains("is-selected"))?.focus({ preventScroll: true }), 50);
    return () => clearTimeout(timer);
  }, [mode, suspended, openingConsole, location.pathname]);

  const portal = portalTarget && createPortal(<button type="button" className="store-round-button xdesktop-console-button" aria-label="Open console mode" title="Open console mode" onClick={() => setMode("console")}><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7.1 5.5h9.8c2.2 0 3.8 1.4 4.3 3.6l1 5.2c.5 2.5-.7 4.2-2.5 4.2-1.1 0-2-.6-2.8-1.5l-1.2-1.4H8.3L7.1 17c-.8.9-1.7 1.5-2.8 1.5-1.8 0-3-1.7-2.5-4.2l1-5.2C3.3 6.9 4.9 5.5 7.1 5.5Zm.6 3a.75.75 0 0 0-.75.75v1h-1a.75.75 0 0 0 0 1.5h1v1a.75.75 0 0 0 1.5 0v-1h1a.75.75 0 0 0 0-1.5h-1v-1a.75.75 0 0 0-.75-.75Zm8.05 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2Zm2.3 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" clipRule="evenodd" /></svg></button>, portalTarget);

  const onConsoleKeyDown = (event) => {
    if (openingConsole) { event.preventDefault(); return; }
    if (event.key === "Escape") { event.preventDefault(); back(); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    const actionRoot = detailsOpen ? overlay.current?.querySelector(".xconsole-feature-actions") : null;
    if (detailsOpen && event.key === "Tab") {
      const items = visibleFocusable(actionRoot);
      event.preventDefault();
      if (items.length) { const index = items.indexOf(document.activeElement); const next = index < 0 ? (event.shiftKey ? items.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + items.length) % items.length; items[next]?.focus(); }
      return;
    }
    const direction = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[event.key];
    if (!direction) return;
    const next = consoleNavigationTarget(document.activeElement, visibleFocusable(detailsOpen ? actionRoot : overlay.current), direction);
    if (next) { event.preventDefault(); next.focus(); next.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  };
  const consoleView = mode === "console" && !suspended && location.pathname !== "/login" && createPortal(<div ref={overlay} className="xconsole-root" onKeyDown={onConsoleKeyDown}><div className="xconsole-shell" inert={openingConsole ? true : undefined}><ConsoleView tab={tab} setTab={setTab} games={games} loading={tab === "library" ? libraryLoading : storeLoading} error={tab === "library" ? libraryError : storeError} selected={selected} artworkGame={artworkGame} setSelected={setSelectedId} search={search} setSearch={setSearch} detailsOpen={detailsOpen} setDetailsOpen={setDetailsOpen} install={install} running={running} busy={busy} message={message} onSetUp={() => { setMessage(""); setShowVerification(true); }} onLaunch={launch} onStop={stop} onOpenStore={openStorePage} onRefresh={() => setRefreshKey((value) => value + 1)} onExit={() => setExitOpen(true)} onLogin={login} signedIn={Boolean(token)} profile={profile} profileError={profileError} refreshKey={refreshKey} onFriend={(friend) => { setMode("pc"); navigate(`/chat?friend=${encodeURIComponent(friend._id)}`); }} onHomie={(homie) => { setMode("pc"); navigate(`/community/live/${encodeURIComponent(homie.id)}`); }} /></div>{openingConsole && <div className="xconsole-opening" role="status" aria-label="Opening console mode"><div className="xconsole-opening-content"><img className="xconsole-opening-logo" src="/New%20Assets/LOGO%20Download.svg" alt="" /><span className="xconsole-opening-line" aria-hidden="true" /></div></div>}</div>, document.body);
  return <>{portal}{consoleView}{exitOpen && <ConsoleExitDialog onCancel={() => setExitOpen(false)} onPcMode={() => { setExitOpen(false); setMode("pc"); }} />}{showVerification && selected && <GameVerificationDialog game={selected} busy={busy} error={message} onSteam={selectSteam} onFile={selectFile} onClose={() => { setShowVerification(false); setMessage(""); }} />}</>;
}
