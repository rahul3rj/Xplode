import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowUpRight, Gamepad2, Pencil, UserPlus, UserMinus, Check, Users } from "lucide-react";
import axios from "../utils/axios";
import { getUserLibrary } from "../utils/addToLibrary";
import { libraryArtwork } from "../utils/libraryArtwork";
import { DEFAULT_PROFILE_BANNER, profileImageSrc } from "../utils/profileArtwork";
import ArtworkImage from "../components/ArtworkImage";
import LoadingIndicator from "../components/LoadingIndicator";
import { useSocket } from "../contexts/SocketContext";
import { getStreamFavoriteKey, getFavoriteHomies, STREAM_FAVORITES_CHANGED } from "../utils/streamFavorites";
import { creatorAvatarUrl, handleCreatorAvatarError } from "../utils/creatorAvatar";
import "./profile.css";

function Homie({ stream }) {
  const [failed, setFailed] = useState(false);
  const avatarUrl = creatorAvatarUrl(stream);
  const platform = { youtube: "YouTube", twitch: "Twitch", kick: "Kick" }[stream.platform] || "YouTube";
  return <Link className="profile-homie" to={`/community/live/${encodeURIComponent(stream.id)}`}>
    <span className="profile-homie-avatar">{avatarUrl && !failed ? <img src={avatarUrl} alt="" loading="lazy" onError={(event) => handleCreatorAvatarError(event, stream, () => setFailed(true))} /> : <span>{(stream.creator || "?").charAt(0).toUpperCase()}</span>}</span>
    <span className="profile-homie-name">{stream.creator}</span><span className="profile-homie-platform">{platform}</span>
  </Link>;
}

function LibraryCover({ game }) {
  const sources = libraryArtwork(game);
  const [index, setIndex] = useState(0);
  return <Link className="profile-game" to="/library" aria-label={`View ${game.name || "game"} in library`}>
    <span className="profile-game-cover"><ArtworkImage src={sources[index]} alt="" loading="lazy" onError={() => setIndex((current) => Math.min(current + 1, sources.length - 1))} /></span>
    <span className="profile-game-name">{game.name || game.title || "Untitled game"}</span>
  </Link>;
}

function FriendAction({ profile, onChange }) {
  const { socket } = useSocket() || {};
  const [status, setStatus] = useState("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const { data } = await axios.get(`/friends/status/${encodeURIComponent(profile._id)}`);
        if (active) { setStatus(data.status); setError(""); }
      } catch {
        if (active) { setStatus("error"); setError("Could not load friendship status."); }
      }
    };
    refresh();
    socket?.on("friendAccepted", refresh);
    socket?.on("friendRequest", refresh);
    return () => { active = false; socket?.off("friendAccepted", refresh); socket?.off("friendRequest", refresh); };
  }, [profile._id, socket]);

  const act = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const id = encodeURIComponent(profile._id);
      if (status === "friends") {
        await axios.delete(`/friends/${id}`);
        setStatus("none"); onChange(-1);
      } else if (status === "request_sent") {
        await axios.post(`/friends/reject/${id}`);
        setStatus("none");
      } else {
        const { data } = await axios.post(`/friends/${status === "request_received" ? "accept" : "request"}/${id}`);
        const nextStatus = data.status === "friends" ? "friends" : "request_sent";
        setStatus(nextStatus);
        if (nextStatus === "friends") onChange(1);
      }
    } catch (err) {
      setError(err.response?.data?.message || "Could not update friendship. Please try again.");
      try {
        const { data } = await axios.get(`/friends/status/${encodeURIComponent(profile._id)}`);
        setStatus(data.status);
      } catch { /* Keep the previous status available for retry. */ }
    } finally { setBusy(false); }
  };

  const labels = { none: "Add friend", friends: "Remove friend", request_sent: "Cancel request", request_received: "Accept request", loading: "Loading...", error: "Unavailable" };
  return <div className="profile-friend-action">
    <button type="button" className="profile-friend-button" onClick={act} disabled={busy || status === "loading" || status === "error"}>
      {status === "friends" ? <UserMinus size={16} /> : status === "request_received" ? <Check size={16} /> : status === "none" ? <UserPlus size={16} /> : null}
      {busy ? "Please wait..." : labels[status] || "Unavailable"}
    </button>
    {error && <span role="alert">{error}</span>}
  </div>;
}

export default function Profile() {
  const { userId } = useParams();
  const [profile, setProfile] = useState(null);
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [libraryError, setLibraryError] = useState("");
  const [homies, setHomies] = useState([]);

  const isSelf = !userId || profile?.isSelf;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setProfileError("");

    const endpoint = userId ? `/profile/user/${encodeURIComponent(userId)}` : "/profile";

    axios
      .get(endpoint, { headers: { "Cache-Control": "no-cache" } })
      .then(({ data }) => {
        if (!active) return;
        const profileData = {
          _id: data._id,
          name: data.name || "User",
          username: data.username || "",
          about: data.about || "",
          profilePic: profileImageSrc(data.profilePic),
          bannerPic: profileImageSrc(data.bannerPic, DEFAULT_PROFILE_BANNER),
          favHomies: Array.isArray(data.favHomies) ? data.favHomies : [],
          friendsCount: data.friendsCount || 0,
          accountType: data.accountType || "user",
          creatorChannel: data.creatorChannel || (data.accountType === "creator" && data.creatorRequest?.status === "approved" ? data.creatorRequest : null),
          isSelf: !userId || data.isSelf,
        };
        setProfile(profileData);
        setHomies(profileData.favHomies);
      })
      .catch(() => {
        if (active) setProfileError("Could not load profile. Please refresh and try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    // If viewing own profile, also load library
    if (!userId) {
      getUserLibrary()
        .then((data) => {
          if (active) setGames(Array.isArray(data) ? data : []);
        })
        .catch(() => {
          if (active) setLibraryError("Could not load library right now.");
        })
        .finally(() => {
          if (active) setLibraryLoading(false);
        });
    } else {
      setLibraryLoading(false);
    }

    return () => {
      active = false;
    };
  }, [userId]);

  // Listen for favorite changes if viewing own profile
  useEffect(() => {
    if (!isSelf) return;

    const handleFavChange = (event) => {
      if (event?.detail?.homies) {
        setHomies(event.detail.homies);
      } else {
        getFavoriteHomies(true).then((list) => setHomies(list || []));
      }
    };

    window.addEventListener(STREAM_FAVORITES_CHANGED, handleFavChange);
    return () => {
      window.removeEventListener(STREAM_FAVORITES_CHANGED, handleFavChange);
    };
  }, [isSelf]);

  return <main className="profile-page"><div className="profile-content">
    {loading ? <div className="profile-state"><LoadingIndicator label="Loading profile" /></div> : profileError ? <div className="profile-state" role="alert">{profileError}</div> : profile && <>
      <div className="profile-cover"><img src={profile.bannerPic} alt="" /></div>
      <section className="profile-identity" aria-label="Your profile">
        <img className="profile-avatar" src={profile.profilePic} alt="" />
        <div className="profile-name"><h1>{profile.name}</h1>{profile.username && <p>@{profile.username}</p>}{profile.accountType === "creator" && <span className="profile-creator-badge">Creator</span>}</div>
        {profile.isSelf ? <div className="profile-actions"><Link className="profile-creator-link" to="/settings#creator-profile">Request game or creator <ArrowUpRight size={15} /></Link><Link className="profile-edit" to="/settings#settings-profile"><Pencil size={15} /> Edit profile</Link></div> : <FriendAction key={profile._id} profile={profile} onChange={(change) => setProfile((current) => ({ ...current, friendsCount: Math.max(0, current.friendsCount + change) }))} />}
      </section>
      <div className="profile-sections">
        <div className="profile-column">
        <section className="profile-about" aria-labelledby="profile-about-title"><h2 id="profile-about-title">About</h2><p>{profile.about || (profile.isSelf ? "Add a little about yourself to your profile." : "No bio provided.")}</p>{profile.isSelf && !profile.about && <Link to="/settings#settings-profile">Add bio <ArrowUpRight size={14} /></Link>}</section>
        {profile.accountType === "creator" && profile.creatorChannel && <section className="profile-about"><h2>Creator channel</h2><p>{profile.creatorChannel.platform} · @{profile.creatorChannel.channel}</p></section>}
        <section className="profile-friends" aria-labelledby="profile-friends-title"><div className="profile-section-heading"><h2 id="profile-friends-title">Friends</h2>{profile.isSelf && <Link to="/chat">View all <ArrowUpRight size={15} /></Link>}</div><div className="profile-friends-empty"><Users size={20} aria-hidden="true" /><p>{profile.friendsCount ? `${profile.friendsCount} ${profile.friendsCount === 1 ? "friend" : "friends"}` : "No friends added yet."}</p></div></section>
        </div>
        <div className="profile-column">
        <section className="profile-homies" aria-labelledby="profile-homies-title"><div className="profile-section-heading"><div><h2 id="profile-homies-title">Fav Homies</h2><p>{profile.isSelf ? "Your favorite creators" : `${profile.name}'s favorite creators`}</p></div><Link to="/community/home">Explore <ArrowUpRight size={15} /></Link></div>{homies.length ? <div className="profile-homies-list">{homies.map((stream) => <Homie key={getStreamFavoriteKey(stream)} stream={stream} />)}</div> : <p className="profile-homies-empty">{profile.isSelf ? "Favorite a creator to see them here." : "No favorite creators yet."}</p>}</section>
        {profile.isSelf && (
          <section className="profile-library" aria-labelledby="profile-library-title"><div className="profile-section-heading"><div><h2 id="profile-library-title">Your games</h2>{!libraryLoading && !libraryError && <p>{games.length} {games.length === 1 ? "game" : "games"} in your library</p>}</div><Link to="/library">View library <ArrowUpRight size={15} /></Link></div>
            {libraryLoading ? <div className="profile-library-state"><LoadingIndicator label="Loading your games" small /></div> : libraryError ? <p className="profile-library-state" role="alert">{libraryError}</p> : games.length ? <div className="profile-game-grid">{games.slice(0, 6).map((game, index) => <LibraryCover key={game.steam_appid || game.appid || game.id || index} game={game} />)}</div> : <div className="profile-library-empty"><Gamepad2 size={22} /><p>Your library is waiting for its first game.</p><Link to="/store">Explore games <ArrowUpRight size={14} /></Link></div>}
          </section>
        )}
        </div>
      </div>
    </>}
  </div></main>;
}
