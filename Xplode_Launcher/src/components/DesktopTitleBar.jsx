import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import "./desktop-titlebar.css";

export default function DesktopTitleBar() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    const window = getCurrentWindow();
    let active = true;
    let unlisten;
    const update = () => window.isMaximized().then((value) => { if (active) setMaximized(value); }).catch(console.error);
    update();
    window.onResized(update).then((dispose) => { if (active) unlisten = dispose; else dispose(); }).catch(console.error);
    return () => { active = false; unlisten?.(); };
  }, []);

  const run = (action) => { if (isTauri()) action(getCurrentWindow()).catch((error) => console.error("Window control failed:", error)); };
  return <div className="xdesktop-titlebar">
    <div className="xdesktop-titlebar-drag" data-tauri-drag-region aria-hidden="true" />
    <div className="xdesktop-window-controls" role="group" aria-label="Window controls">
      <button type="button" aria-label="Minimize" title="Minimize" onClick={() => run((window) => window.minimize())}><Minus size={16} aria-hidden="true" /></button>
      <button type="button" aria-label={maximized ? "Restore window" : "Maximize"} title={maximized ? "Restore window" : "Maximize"} onClick={() => run((window) => window.toggleMaximize())}>{maximized ? <Copy size={14} aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}</button>
      <button type="button" className="xdesktop-window-close" aria-label="Close" title="Close" onClick={() => run((window) => window.close())}><X size={17} aria-hidden="true" /></button>
    </div>
  </div>;
}
