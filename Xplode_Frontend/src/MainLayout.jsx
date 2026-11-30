import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import SideNav from "./components/SideNav";
import StoreChrome from "./components/StoreChrome";
import { SocketProvider } from "./contexts/SocketContext";
import { VoiceCallProvider } from "./contexts/VoiceCallContext";
import { profileImageSrc } from "./utils/profileArtwork";
import { clearFavoriteHomiesCache } from "./utils/streamFavorites";
import { getAuthToken, setAuthToken, useAuthToken } from "./utils/auth";
import axios from "./utils/axios";

export default function MainLayout() {
  const token = useAuthToken();
  const [user, setUser] = useState({ username: "", profilePic: null });
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    let active = true;
    if (!token) { setUser({ username: "", profilePic: null }); return () => { active = false; }; }
    axios.get("/profile").then(({ data }) => {
      if (active && getAuthToken() === token) setUser({ username: data.username || data.name, profilePic: profileImageSrc(data.profilePic) });
    }).catch((error) => {
      if (active && [401, 403, 404].includes(error.response?.status) && getAuthToken() === token) setAuthToken(null);
    });
    return () => { active = false; };
  }, [token]);

  const handleLogout = async () => {
    try { await axios.get("/users/logout", { withCredentials: true }); }
    catch (error) { console.error("Logout failed:", error); }
    finally {
      clearFavoriteHomiesCache();
      setAuthToken(null);
      navigate("/store", { replace: true });
    }
  };

  return <SocketProvider><VoiceCallProvider>
    <div className="h-screen w-full flex relative bg-black bg-cover bg-center bg-no-repeat bg-fixed" style={{ backgroundImage: 'url("/bg.svg")' }}>
      <SideNav />
      <StoreChrome key={pathname} user={user} />
      <div className="flex-1 flex flex-col"><div className="flex-1"><Outlet context={{ handleLogout, setHeaderUser: setUser, user }} /></div></div>
    </div>
  </VoiceCallProvider></SocketProvider>;
}
