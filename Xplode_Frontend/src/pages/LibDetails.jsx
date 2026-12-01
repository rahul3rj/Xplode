import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDownToLine, ArrowUpRight, Check, Clock3, Gamepad2, MessageCircle, MonitorDown, Play, ShieldCheck, Store, UsersRound, X } from "lucide-react";
import axios from "../utils/axios";
import ArtworkImage from "../components/ArtworkImage";
import { useSocket } from "../contexts/SocketContext";
import { libraryBannerSources } from "../utils/libraryPageArtwork";

const formatTimeAgo = (dateValue) => {
  if (!dateValue) return "recently";
  const date = new Date(dateValue);
  if (!Number.isFinite(date.getTime())) return "recently";
  const now = new Date();
  const diffInSeconds = Math.max(0, Math.floor((now - date) / 1000));

  if (diffInSeconds < 60) return "just now";
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) {
    return `${diffInMinutes} ${diffInMinutes === 1 ? "minute" : "minutes"} ago`;
  }
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) {
    return `${diffInHours} ${diffInHours === 1 ? "hour" : "hours"} ago`;
  }
  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 30) {
    return `${diffInDays} ${diffInDays === 1 ? "day" : "days"} ago`;
  }
  const diffInMonths = Math.floor(diffInDays / 30);
  if (diffInMonths < 12) {
    return `${diffInMonths} ${diffInMonths === 1 ? "month" : "months"} ago`;
  }
  const diffInYears = Math.floor(diffInMonths / 12);
  return `${diffInYears} ${diffInYears === 1 ? "year" : "years"} ago`;
};

const getAvatarSrc = (profilePic) => {
  if (!profilePic) return "/profile/profile_pic2.jpg";
  if (typeof profilePic === "string") {
    if (profilePic.startsWith("http") || profilePic.startsWith("/") || profilePic.startsWith("data:")) {
      return profilePic;
    }
    return `data:image/jpeg;base64,${profilePic}`;
  }
  if (profilePic.data) {
    return `data:${profilePic.contentType || "image/jpeg"};base64,${profilePic.data}`;
  }
  return "/profile/profile_pic2.jpg";
};

function LauncherPrompt({ onClose }) {
  const dialogRef = useRef(null);
  const hasBothBuilds = Boolean(import.meta.env.VITE_LAUNCHER_WINDOWS_URL?.trim() && import.meta.env.VITE_LAUNCHER_LINUX_URL?.trim());

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  return <dialog ref={dialogRef} className="library-launcher-dialog" aria-labelledby="library-launcher-title" aria-describedby="library-launcher-description" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="library-launcher-dialog-top"><span className="library-launcher-dialog-icon"><MonitorDown size={22} aria-hidden="true" /></span><button type="button" className="library-launcher-dialog-close" aria-label="Close" onClick={onClose}><X size={19} aria-hidden="true" /></button></div>
    <h2 id="library-launcher-title">Your games, in the launcher</h2>
    <p id="library-launcher-description">Game verification and launching are coming to the Xplode Launcher. Visit the download page to see the available builds.</p>
    {!hasBothBuilds && <p className="library-launcher-dialog-note">Some download options currently offer demo files.</p>}
    <div className="library-launcher-dialog-actions"><Link to="/launcher#launcher-platforms" className="library-launcher-dialog-download">Download launcher <ArrowDownToLine size={16} aria-hidden="true" /></Link><button type="button" className="library-launcher-dialog-later" onClick={onClose}>Maybe later</button></div>
  </dialog>;
}

const LibDetails = ({ game }) => {
  const [bannerIndex, setBannerIndex] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);
  const isVerified = Boolean(game.verified);
  const [showLauncherPrompt, setShowLauncherPrompt] = useState(false);
  const [desktopActionsTarget, setDesktopActionsTarget] = useState(null);
  const [friendsWhoPlay, setFriendsWhoPlay] = useState([]);
  const [loadingFriends, setLoadingFriends] = useState(true);
  const [friendsError, setFriendsError] = useState(false);
  const lastPlayed = game.lastPlayed;
  const { socket } = useSocket() || {};
  const navigate = useNavigate();

  const fetchFriendsWhoPlay = useCallback(async () => {
    if (!game?.steam_appid) return;
    try {
      setFriendsError(false);
      const response = await axios.get(`/library/friends-who-play/${game.steam_appid}`);
      if (Array.isArray(response.data)) {
        setFriendsWhoPlay(response.data);
      }
    } catch (err) {
      console.error("Error fetching friends who play:", err);
      setFriendsError(true);
    } finally {
      setLoadingFriends(false);
    }
  }, [game?.steam_appid]);

  useEffect(() => {
    setLoadingFriends(true);
    fetchFriendsWhoPlay();
  }, [fetchFriendsWhoPlay]);

  // Real-time listener for friends playing games
  useEffect(() => {
    if (!socket || !game?.steam_appid) return;
    const handleGamePlayed = (data) => {
      if (String(data.steam_appid) === String(game.steam_appid)) {
        fetchFriendsWhoPlay();
      }
    };
    socket.on("gamePlayed", handleGamePlayed);
    return () => {
      socket.off("gamePlayed", handleGamePlayed);
    };
  }, [socket, game?.steam_appid, fetchFriendsWhoPlay]);

  const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

  const { recentlyPlayed, previouslyPlayed } = useMemo(() => {
    const recent = [];
    const previous = [];
    const now = Date.now();

    friendsWhoPlay.forEach((friend) => {
      const playedTimestamp = new Date(friend.lastPlayed).getTime();
      const diff = now - playedTimestamp;
      if (diff < TEN_DAYS_MS) {
        recent.push(friend);
      } else {
        previous.push(friend);
      }
    });

    return { recentlyPlayed: recent, previouslyPlayed: previous };
  }, [friendsWhoPlay]);

  if (!game) {
    return (
      <div className="h-full w-full flex items-center justify-center">
        <p className="text-white">Game not found</p>
      </div>
    );
  }
  return (
    <div className="library-detail-content h-full w-full px-5">
      <div className="library-detail-banner h-[30vh] w-full relative">
        <div className="h-full w-full flex items-center justify-center overflow-hidden rounded-sm">
          {libraryBannerSources(game)[bannerIndex] && <ArtworkImage
            src={libraryBannerSources(game)[bannerIndex]}
            alt=""
            className="w-full h-full object-cover"
            onError={() => setBannerIndex((index) => index + 1)}
          />}
        </div>
        <div className="library-detail-logo absolute h-[20vh] w-[20vw] z-30 bottom-0 left-10 flex items-center justify-center">
          {!logoFailed && game.steam_appid ? <img
            src={`https://cdn.cloudflare.steamstatic.com/steam/apps/${game.steam_appid}/logo.png`}
            alt={game.name}
            className="h-full w-full object-contain"
            onError={() => setLogoFailed(true)}
          /> : <span className="library-detail-title">{game.name}</span>}
        </div>
      </div>
      <div className="library-detail-actions">
        {window.__XPLODE_DESKTOP__?.GameActions ? <window.__XPLODE_DESKTOP__.GameActions game={game} menuTarget={desktopActionsTarget} formatLastPlayed={formatTimeAgo} lastPlayedLabel={lastPlayed ? `Last played ${formatTimeAgo(lastPlayed)}` : null} /> : <div className="library-detail-primary-group">
          <button type="button" className="library-detail-play" onClick={() => setShowLauncherPrompt(true)}>
            {isVerified ? <><Play size={16} fill="currentColor" aria-hidden="true" /> Play</> : <><ShieldCheck size={16} aria-hidden="true" /> Verify now</>}
          </button>
          <div className="library-detail-play-info">
            <span>Manage in the Xplode Launcher</span>
            <small>Game launching is coming to the desktop app</small>
          </div>
        </div>}
        <div className="library-detail-secondary" ref={setDesktopActionsTarget}>
          <button type="button" onClick={() => navigate("/store/game/" + game.steam_appid)}><Store size={16} aria-hidden="true" /> Store page <ArrowUpRight size={14} aria-hidden="true" /></button>
          <button type="button" onClick={() => navigate("/community/" + encodeURIComponent(game.steam_appid), { state: { communityGame: game } })}><MessageCircle size={16} aria-hidden="true" /> Community <ArrowUpRight size={14} aria-hidden="true" /></button>
        </div>
      </div>
      <div className="library-detail-lower">
        <section className="library-detail-activity" aria-labelledby="library-activity-title">
          <div className="library-detail-section-heading">
            <div><h2 id="library-activity-title">Activity</h2><p>Your journey with {game.name}</p></div>
            <Clock3 size={19} aria-hidden="true" />
          </div>
          <div className="library-activity-card">
            {(lastPlayed || (game._isLibrary && game.addedAt)) ? <div className="library-activity-list">
              {lastPlayed && <div className="library-activity-item"><span className="library-activity-icon"><Play size={16} fill="currentColor" aria-hidden="true" /></span><div><strong>Played {game.name}</strong><span>{formatTimeAgo(lastPlayed)}</span></div></div>}
              {game._isLibrary && game.addedAt && <div className="library-activity-item"><span className="library-activity-icon"><Check size={17} aria-hidden="true" /></span><div><strong>Added to your library</strong><span>{formatTimeAgo(game.addedAt)}</span></div></div>}
            </div> : <div className="library-activity-empty"><span className="library-activity-icon"><Gamepad2 size={19} aria-hidden="true" /></span><div><strong>Your story starts here</strong><p>Activity for this game will appear here.</p></div></div>}
          </div>
          <div className="library-community-card">
            <div className="library-community-icon"><MessageCircle size={19} aria-hidden="true" /></div>
            <div className="library-community-copy"><h3>Better with your homies</h3><p>Share your thoughts and see what other players are saying.</p></div>
            <button type="button" onClick={() => navigate("/community/" + encodeURIComponent(game.steam_appid), { state: { communityGame: game } })}>Visit community <ArrowUpRight size={15} aria-hidden="true" /></button>
          </div>
        </section>
        <aside className="library-detail-friends" aria-labelledby="library-friends-title">
          <div className="library-detail-section-heading">
            <div><h2 id="library-friends-title">Friends who play</h2><p>Play requests recorded on Xplode</p></div>
            {!loadingFriends && !friendsError && <span className="library-friends-count" aria-label={friendsWhoPlay.length + " friends"}><UsersRound size={15} aria-hidden="true" /> {friendsWhoPlay.length}</span>}
          </div>
          {loadingFriends ? <div className="library-friends-state">Loading friends…</div>
            : friendsError ? <div className="library-friends-state">Couldn’t load your friends right now.</div>
            : !friendsWhoPlay.length ? <div className="library-friends-state"><UsersRound size={21} aria-hidden="true" /><span>No friends have requested to play this game on Xplode yet.</span></div>
            : <div className="library-friend-groups">
              {[{ label: "Recent play requests", items: recentlyPlayed }, { label: "Earlier play requests", items: previouslyPlayed }].filter((group) => group.items.length > 0).map((group) => <div className="library-friend-group" key={group.label}>
                <h3>{group.label}</h3>
                {group.items.map((friend) => <div className="library-friend" key={friend._id}>
                  <img src={getAvatarSrc(friend.profilePic)} alt="" onError={(event) => { if (!event.currentTarget.src.endsWith("/profile/profile_pic2.jpg")) event.currentTarget.src = "/profile/profile_pic2.jpg"; }} />
                  <div><strong>{friend.name || friend.username}</strong><span>Requested play {formatTimeAgo(friend.lastPlayed)}</span></div>
                </div>)}
              </div>)}
            </div>}
        </aside>
      </div>
      {showLauncherPrompt && <LauncherPrompt onClose={() => setShowLauncherPrompt(false)} />}
    </div>
  );
};

export default LibDetails;
