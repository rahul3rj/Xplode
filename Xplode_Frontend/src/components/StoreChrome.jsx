import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bell, Heart, Search, X } from "lucide-react";
import Notification from "./Notification";
import LoadingIndicator from "./LoadingIndicator";
import SearchThumbnail from "./SearchThumbnail";
import { useSearch } from "../lib/SearchContext";
import { useSocket } from "../contexts/SocketContext";
import axios from "../utils/axios";
import { profileImageSrc } from "../utils/profileArtwork";
import { usePreferences } from "../utils/preferences";
import { useAuthToken } from "../utils/auth";
import "../pages/store.css";

export default function StoreChrome({ user }) {
  const token = useAuthToken();
  const { notifyCreators, notifyMessages } = usePreferences();
  const { query, setQuery, filteredGames, isLoading } = useSearch();
  const { unreadConversationsCount, socket } = useSocket() || {};
  const [showNotifications, setShowNotifications] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationLoading, setNotificationLoading] = useState(true);
  const [notificationError, setNotificationError] = useState("");
  const notificationRequest = useRef(0);
  const searchRef = useRef(null);
  const notificationRef = useRef(null);
  const headerRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const keepHeaderVisible = pathname === "/chat" || pathname.startsWith("/chat/") || pathname === "/community" || pathname.startsWith("/community/") || pathname === "/settings" || pathname.startsWith("/settings/");
  useEffect(() => {
    if (!token) {
      setNotifications([]);
      setUnreadCount(0);
      setNotificationLoading(false);
      setNotificationError("");
      return;
    }
    let active = true;
    const load = async () => {
      const request = ++notificationRequest.current;
      try {
        const types = [notifyCreators && "creator_live", notifyMessages && "chat_message", "voice_call"].filter(Boolean).join(",");
        const { data } = await axios.get("/notifications", { params: { types } });
        if (!active || request !== notificationRequest.current) return;
        setNotifications(Array.isArray(data.items) ? data.items : []);
        setUnreadCount(Number.isFinite(data.unreadCount) ? data.unreadCount : 0);
        setNotificationError("");
      } catch {
        if (active && request === notificationRequest.current) setNotificationError("Notifications are unavailable right now.");
      } finally {
        if (active && request === notificationRequest.current) setNotificationLoading(false);
      }
    };
    load();
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 45000);
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    socket?.on("notification:new", load);
    return () => { active = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); socket?.off("notification:new", load); };
  }, [notifyCreators, notifyMessages, socket, token]);

  const markNotificationRead = async (id) => {
    try {
      const { data } = await axios.post(`/notifications/${encodeURIComponent(id)}/read`);
      notificationRequest.current += 1;
      setNotifications((current) => current.map((item) => item._id === id ? { ...item, readAt: data.item.readAt } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch { setNotificationError("Could not mark the notification as read."); }
  };
  useEffect(() => {
    const onOutsideClick = (event) => {
      if (!searchRef.current?.contains(event.target)) setSearchFocused(false);
      if (!notificationRef.current?.contains(event.target)) setShowNotifications(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    return () => document.removeEventListener("mousedown", onOutsideClick);
  }, []);
  useEffect(() => {
    if (!showNotifications) return;
    const onEscape = (event) => { if (event.key === "Escape") setShowNotifications(false); };
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [showNotifications]);
  useEffect(() => {
    if (keepHeaderVisible) {
      setHeaderHidden(false);
      setIsScrolled(false);
      return;
    }
    const previousPositions = new WeakMap();
    const onScroll = (event) => {
      const scrollArea = event.target === document ? document.scrollingElement : event.target;
      if (!(scrollArea instanceof HTMLElement) || headerRef.current?.contains(scrollArea) || scrollArea.classList.contains("library-panel-list") || scrollArea.classList.contains("library-main-scroll")) return;
      if (scrollArea.scrollHeight - scrollArea.clientHeight < 16) return;
      const position = Math.max(0, scrollArea.scrollTop);
      const previousPosition = previousPositions.get(scrollArea) ?? 0;
      if (position === previousPosition) return;
      setIsScrolled(position > 64);
      if (position <= 16) {
        setHeaderHidden(false);
        previousPositions.set(scrollArea, position);
      } else if (Math.abs(position - previousPosition) >= 8) {
        setHeaderHidden(position > previousPosition);
        previousPositions.set(scrollArea, position);
      }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [keepHeaderVisible]);
  return <>
    <header ref={headerRef} className={`store-header${headerHidden && !keepHeaderVisible ? " store-header--hidden" : ""}${isScrolled && !keepHeaderVisible ? " store-header--scrolled" : ""}`}>
      <Link to="/store" className="store-brand" aria-label="Xplode store"><img src="/New%20Assets/LOGO.svg" alt="Xplode" /></Link>
      <div className="store-search" ref={searchRef}>
        <form className="store-search-form" onSubmit={(event) => { event.preventDefault(); if (query.trim()) { setSearchFocused(false); navigate(`/store/search?q=${encodeURIComponent(query.trim())}`); } }}>
          <Search className="store-search-icon" size={16} aria-hidden="true" />
          <input aria-label="Search games" value={query} onChange={(event) => setQuery(event.target.value)} onFocus={() => setSearchFocused(true)} onKeyDown={(event) => { if (event.key === "Escape") setSearchFocused(false); }} placeholder="Search games" />
          {query && <button className="store-search-clear" type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={15} /></button>}
        </form>
        {searchFocused && query.trim() && <div className="store-search-results">
          {isLoading ? <div className="store-search-loading"><LoadingIndicator label="Searching games" small /></div> : filteredGames.length ? filteredGames.slice(0, 8).map((game, index) => (
            <Link
              key={game.appid || game.steam_appid || index}
              to={`/store/game/${game.appid || game.steam_appid}`}
              onClick={() => {
                setSearchFocused(false);
              }}
            >
              <SearchThumbnail game={game} />
              <span>{game.name}</span>
            </Link>
          )) : <p>No games found</p>}
        </div>}
      </div>
      <div className="store-header-actions">
        {!window.__XPLODE_DESKTOP__ && <Link className="store-download" to="/launcher"><img src="/New%20Assets/LOGO%20Download.svg" alt="" /> <span>Download</span></Link>}
        <Link className="store-round-button" to="/library?filter=wishlist" aria-label="Wishlist"><Heart fill="currentColor" strokeWidth={2.5} /></Link>
        {token ? <div className="store-notification-wrap" ref={notificationRef}>
          <button className={`store-round-button store-notification${unreadCount > 0 || (notifyMessages && unreadConversationsCount > 0) ? " has-unread" : ""}`} onClick={() => setShowNotifications(!showNotifications)} aria-label={unreadCount > 0 || (notifyMessages && unreadConversationsCount > 0) ? "Notifications, unread items" : "Notifications"} aria-expanded={showNotifications}><Bell fill="currentColor" strokeWidth={2.5} /></button>
          {showNotifications && <Notification items={notifications} loading={notificationLoading} error={notificationError} onRead={markNotificationRead} onClose={() => setShowNotifications(false)} />}
        </div> : <Link className="store-round-button" to="/login" aria-label="Log in to see notifications"><Bell fill="currentColor" strokeWidth={2.5} /></Link>}
        {token ? <Link to="/profile" className="store-avatar" aria-label="Profile"><img src={profileImageSrc(user?.profilePic)} alt="" /></Link> : <Link to="/login" className="store-login">Log in</Link>}
      </div>
    </header>
  </>;
}
