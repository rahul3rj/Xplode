import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LogOut, Monitor } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { consoleNavigationTarget, visibleFocusable } from "../consoleNavigation.mjs";

export default function ConsoleExitDialog({ onCancel, onPcMode }) {
  const ref = useRef(null);
  const cancelRef = useRef(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const quit = async () => {
    setError("");
    try { await invoke("quit_launcher"); }
    catch { setError("Couldn’t close Xplode. Please try again."); }
  };
  const onKeyDown = (event) => {
    const direction = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" }[event.key];
    if (!direction) return;
    const next = consoleNavigationTarget(document.activeElement, visibleFocusable(ref.current), direction);
    if (next) { event.preventDefault(); next.focus(); }
  };
  return createPortal(<dialog ref={ref} className="xconsole-exit-dialog" aria-labelledby="console-exit-title" aria-describedby="console-exit-description" onKeyDown={onKeyDown} onCancel={(event) => { event.preventDefault(); onCancel(); }} onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
    <h2 id="console-exit-title">Leaving console mode?</h2>
    <p id="console-exit-description">Choose what you’d like to do next.</p>
    <div className="xconsole-exit-options"><button type="button" onClick={onPcMode}><span><Monitor size={20} /></span><strong>Switch to PC mode</strong></button><button type="button" onClick={quit}><span><LogOut size={20} /></span><strong>Quit to desktop</strong></button></div>
    {error && <p className="xconsole-exit-error" role="alert">{error}</p>}
    <button type="button" className="xconsole-exit-cancel" ref={cancelRef} onClick={onCancel}>Cancel</button>
  </dialog>, document.body);
}
