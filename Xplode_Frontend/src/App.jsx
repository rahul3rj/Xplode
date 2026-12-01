import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import ProtectedRoute from "./components/ProtectedRoute";
import MainLayout from "./MainLayout";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Profile from "./pages/Profile";
import CreatorProfile from "./pages/CreatorProfile";
import Details from "./pages/Details";
import SearchPage from "./pages/SearchPage";
import Store from "./pages/Store";
import Library from "./pages/Library";
import Community from "./pages/Community";
import Chat from "./pages/Chat";
import Settings from "./pages/Settings";
import Launcher from "./pages/Launcher";

function LegacyStoreRedirect({ game = false }) {
  const { appid } = useParams();
  const { search, hash, state } = useLocation();
  return <Navigate to={`${game ? `/store/game/${encodeURIComponent(appid)}` : "/store/search"}${search}${hash}`} state={state} replace />;
}

export default function App() {
  return <div className="h-screen w-full bg-black"><ErrorBoundary><Routes>
    <Route path="/login" element={<Login />} />
    <Route element={<MainLayout />}>
      <Route path="/" element={<Navigate to="/store" replace />} />
      <Route path="/store" element={<Store />} />
      <Route path="/store/game/:appid" element={<Details />} />
      <Route path="/store/search" element={<SearchPage />} />
      <Route path="/launcher" element={window.__XPLODE_DESKTOP__ ? <Navigate to="/store" replace /> : <Launcher />} />
      <Route path="/game/:appid" element={<LegacyStoreRedirect game />} />
      <Route path="/search" element={<LegacyStoreRedirect />} />
      <Route element={<ProtectedRoute />}>
        <Route path="/home" element={<Home />} />
        <Route path="/library" element={<Library />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/community/*" element={<Community />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/profile/:userId" element={<Profile />} />
        <Route path="/creator/:creatorId" element={<CreatorProfile />} />
        <Route path="*" element={<Navigate to="/store" replace />} />
      </Route>
    </Route>
  </Routes></ErrorBoundary></div>;
}
