import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, FolderOpen, X } from "lucide-react";
import "./game-verification-dialog.css";

export default function GameVerificationDialog({ game, busy, error, onSteam, onFile, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  return createPortal(<dialog ref={dialogRef} className="game-verify-dialog" aria-labelledby="game-verify-title" aria-describedby="game-verify-description" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div className="game-verify-top"><span>GAME SETUP</span><button type="button" className="game-verify-close" aria-label="Close" disabled={busy} onClick={onClose}><X size={18} aria-hidden="true" /></button></div>
    <h2 id="game-verify-title">How do you play?</h2>
    <p id="game-verify-description">Choose how you want to launch <strong>{game?.name || game?.title || "this game"}</strong>.</p>
    <div className="game-verify-options">
      <button type="button" className="game-verify-option" onClick={onSteam} disabled={busy}>
        <span className="game-verify-icon"><img src="/New%20Assets/Steam.svg" alt="" /></span>
        <span className="game-verify-copy"><strong>I own it on Steam</strong><small>Open this game through Steam</small></span>
        <ArrowUpRight className="game-verify-arrow" size={17} aria-hidden="true" />
      </button>
      <button type="button" className="game-verify-option" onClick={onFile} disabled={busy}>
        <span className="game-verify-icon"><FolderOpen size={21} aria-hidden="true" /></span>
        <span className="game-verify-copy"><strong>Other</strong><small>Choose the game file on your device</small></span>
        <ArrowUpRight className="game-verify-arrow" size={17} aria-hidden="true" />
      </button>
    </div>
    {error && <p className="game-verify-error" role="alert">{error}</p>}
    <p className="game-verify-footnote">You can change this later in game settings.</p>
  </dialog>, document.body);
}
