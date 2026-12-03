import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { Play, Settings, ShieldCheck, X } from "lucide-react";
import { tokenPayload, useAuthToken } from "../../../Xplode_Frontend/src/utils/auth";
import { getGameProcessStatus, getLocalLastPlayed, startGameProcess, stopGameProcess, subscribeGameProcess } from "../gameSessions";
import GameVerificationDialog from "./GameVerificationDialog";
import { changeLaunchOption } from "../gameInstallations";
import "./desktop-game-actions.css";

const errorText = (error) => typeof error === "string" ? error : error?.message || "Something went wrong. Please try again.";

export default function DesktopGameActions({ game, lastPlayedLabel, formatLastPlayed, menuTarget }) {
  const token = useAuthToken();
  const userId = token ? tokenPayload(token)?.id : null;
  const gameId = String(game?.steam_appid || game?.appid || "");
  const [saved, setSaved] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [localLastPlayed, setLocalLastPlayed] = useState(null);
  const [showVerification, setShowVerification] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    let active = true;
    setSaved(null);
    setError("");
    setRunning(false);
    setShowVerification(false);
    setLocalLastPlayed(userId && gameId ? getLocalLastPlayed(userId, gameId) : null);
    if (!userId || !gameId) { setLoading(false); return () => { active = false; }; }
    setLoading(true);
    invoke("get_game_executable", { userId, gameId })
      .then((result) => { if (active) setSaved(result); })
      .catch((err) => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setLoading(false); });
    let changed = false;
    const unsubscribe = subscribeGameProcess((event) => {
      if (event.userId !== userId.toLowerCase() || event.gameId !== gameId) return;
      changed = true;
      setRunning(event.running);
      if (event.lastPlayed) setLocalLastPlayed(event.lastPlayed);
    });
    getGameProcessStatus(userId, gameId)
      .then((value) => { if (active && !changed) setRunning(value); })
      .catch((err) => { if (active) setError(errorText(err)); });
    return () => { active = false; unsubscribe(); };
  }, [userId, gameId]);

  const select = async () => {
    if (!userId || busy) return;
    if (menuRef.current) menuRef.current.open = false;
    setBusy(true); setError("");
    try {
      const result = await changeLaunchOption("select_game_executable", { userId, gameId });
      if (result) { setSaved(result); setShowVerification(false); }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  const selectSteam = async () => {
    if (!userId || busy || running) return;
    setBusy(true); setError("");
    try {
      setSaved(await changeLaunchOption("select_steam_game", { userId, gameId }));
      setShowVerification(false);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  const launch = async () => {
    if (!userId || busy || !saved?.available) return;
    setBusy(true); setError("");
    try {
      if (saved.source === "steam") {
        await invoke("launch_steam_game", { userId, gameId });
      } else {
        await startGameProcess(userId, game);
      }
    } catch (err) {
      setError(errorText(err));
      // The selected file may have moved; refresh its availability.
      try { setSaved(await invoke("get_game_executable", { userId, gameId })); } catch { /* Keep the existing selection. */ }
    } finally { setBusy(false); }
  };

  const stop = async () => {
    if (!userId || busy || !running) return;
    setBusy(true); setError("");
    try { await stopGameProcess(userId, gameId); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!userId || busy) return;
    if (menuRef.current) menuRef.current.open = false;
    setBusy(true); setError("");
    try { await changeLaunchOption("remove_game_executable", { userId, gameId }); setSaved(null); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  if (!userId) return <div className="desktop-game-actions"><p className="desktop-game-message">Sign in to manage game files on this device.</p></div>;

  return <div className="desktop-game-actions">
    <div className="library-detail-primary-group desktop-game-controls">
      <button type="button" className="library-detail-play desktop-game-main" onClick={running ? stop : saved?.available ? launch : () => { setError(""); setShowVerification(true); }} disabled={loading || busy}>
        {loading ? "Loading…" : busy ? "Please wait…" : running ? <><X size={17} aria-hidden="true" /> Stop</> : saved?.available ? <><Play size={16} fill="currentColor" aria-hidden="true" /> Play</> : <><ShieldCheck size={16} aria-hidden="true" /> {saved ? "Locate game" : "Verify now"}</>}
      </button>
      <div className="library-detail-play-info">
        <span>{loading ? "Checking your game" : running ? "Playing" : saved?.source === "steam" ? "Play with Steam" : saved?.available ? "Ready to play" : saved ? "Game not found" : "Ready to verify"}</span>
        <small>{loading ? "Just a moment" : running ? "Game is running" : saved?.source === "steam" ? "Steam manages this game" : saved?.available ? (localLastPlayed && (!game.lastPlayed || new Date(localLastPlayed) >= new Date(game.lastPlayed)) ? `Last played ${formatLastPlayed(localLastPlayed)}` : lastPlayedLabel || "Ready when you are") : saved ? "Choose your game again" : "Choose your game to get started"}</small>
      </div>
    </div>
    {saved && menuTarget && createPortal(<details ref={menuRef} className="desktop-game-menu">
      <summary aria-label="Manage game" title="Manage game"><Settings size={18} aria-hidden="true" /></summary>
      <div className="desktop-game-menu-popover">
        <button type="button" onClick={() => { if (menuRef.current) menuRef.current.open = false; setError(""); setShowVerification(true); }} disabled={busy || running}>Change launch option</button>
        <button type="button" onClick={remove} disabled={busy || running}>Remove launch option</button>
      </div>
    </details>, menuTarget)}
    {showVerification && <GameVerificationDialog game={game} busy={busy} error={error} onSteam={selectSteam} onFile={select} onClose={() => { setShowVerification(false); setError(""); }} />}
    {error && !showVerification && <p className="desktop-game-message is-error" role="alert">{error}</p>}
  </div>;
}
