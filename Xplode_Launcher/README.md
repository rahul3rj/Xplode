# Xplode Launcher

The desktop application reuses `Xplode_Frontend` and the existing Xplode API. It adds device-local game locations, a controller-oriented console mode, and a desktop download panel. The web version keeps its existing behavior.

## Development on Windows

Install Node.js, Rust through rustup, Microsoft C++ Build Tools with the Desktop development with C++ workload, and WebView2. Then, from the repository root:

```powershell
npm install
npm install --prefix Xplode_launcher
cd Xplode_launcher
npm run tauri dev
```

Open a new terminal after installing Rust if `cargo` is not on your PATH. The launcher uses `http://localhost:5000` in development by default. Run the backend locally, or create `Xplode_launcher/.env.local` containing `VITE_SERVER_ORIGIN=https://your-backend.example` and restart the dev server. If the remote backend runs in production mode, its `CLIENT_ORIGIN` must also include `http://127.0.0.1:1420` for development requests. A production build uses `.env.production`; its URL is public configuration, not a secret.

The backend's desktop CORS changes in `Xplode_Backend/app.js` must be deployed before a packaged launcher can connect to it. Never put API secrets in a Vite environment variable or the launcher bundle.

## Build

```powershell
cd Xplode_launcher
npm run tauri build
```

The packaged artifacts are produced under `src-tauri/target/release/bundle`. Build Windows installers on Windows and Linux packages on Linux with Tauri's Linux system dependencies installed. A Linux build has not been tested here. This repository's desktop implementation still needs native runtime and end-to-end testing before release.

## Current behavior and limitations

- Game paths are stored locally, separately for each Xplode user and game. Windows selects `.exe` files; Linux selects native executable files. Launching a Windows executable on Linux requires additional compatibility integration, which is not implemented.
- The Steam option opens the game's `steam://run/` link. Steam handles ownership and installation. Xplode cannot yet detect when a Steam-launched game exits or stop it, so its Play/Stop tracking and last-played updates apply only to selected executable files.
- Play/Stop tracks the executable started by Xplode while the launcher is open. Some games start through a separate bootstrapper that exits before the game; in that case the launcher can only track the selected process. Finished-session activity retries when the backend is unavailable.
- Console mode supports a connected controller, keyboard and mouse. Web text fields do not have an on-screen keyboard.
- The download manager supports selected direct HTTPS files, progress, and cancellation. Some provider downloads require cookies, referrers, browser sessions, or browser-generated blob URLs and cannot currently be transferred by this manager. Pause/resume is not implemented. Provider pages are third-party content, not a security sandbox.
- Google sign-in opens the system browser and returns to the launcher through an expiring, single-use handoff. The backend must include the desktop authentication changes; it uses the existing Google OAuth callback and credentials.
- Production uses the Render origin configured in `.env.production`. Verify that your service is reachable over HTTPS and redeploy the backend CORS change before testing.
