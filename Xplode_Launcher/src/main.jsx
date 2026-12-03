import React from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "../../Xplode_Frontend/src/App.jsx";
import { SearchProvider } from "../../Xplode_Frontend/src/lib/SearchContext.jsx";
import { applyTheme, readTheme, watchTheme } from "../../Xplode_Frontend/src/utils/theme.js";
import { applyPreferences, readPreferences } from "../../Xplode_Frontend/src/utils/preferences.js";
import DesktopGameActions from "./components/DesktopGameActions.jsx";
import ConsoleSoundSettings from "./components/ConsoleSoundSettings.jsx";
import DesktopTitleBar from "./components/DesktopTitleBar.jsx";
import SmoothScroll from "../../Xplode_Frontend/src/components/SmoothScroll.jsx";
import DesktopDownloadManager, { openDownloadPage } from "./components/DesktopDownloadManager.jsx";
import { DesktopModeControls } from "./ConsoleMode.jsx";
import { desktopGoogleSignIn } from "./desktopGoogleSignIn.js";
import { getLocalLastPlayed, initGameSessionTracking } from "./gameSessions.js";
import { readInstallations, startInstallationSync } from "./gameInstallations.js";
import "./shared-styles.css";
import "../../Xplode_Frontend/src/light-theme.generated.css";
import "../../Xplode_Frontend/src/light-theme.css";

window.__XPLODE_DESKTOP__ = Object.freeze({ GameActions: DesktopGameActions, ConsoleSoundSettings, openDownloadPage, googleSignIn: desktopGoogleSignIn, getLocalLastPlayed, readInstallations });
startInstallationSync();
initGameSessionTracking().catch(() => {});
applyTheme(readTheme());
applyPreferences(readPreferences());
watchTheme(() => {});
document.addEventListener("dragstart", (event) => {
  if (event.target instanceof Element && event.target.closest("img, svg image")) event.preventDefault();
});

createRoot(document.getElementById("root")).render(
  <HashRouter>
    <SearchProvider>
      <DesktopTitleBar />
      <div className="xdesktop-content"><App /></div>
      <SmoothScroll rootSelector=".xdesktop-content" />
      <DesktopModeControls />
      <DesktopDownloadManager />
    </SearchProvider>
  </HashRouter>,
);
