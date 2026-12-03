<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="Xplode_Frontend/public/New%20Assets/LOGO.svg">
    <img src="docs/xplode-logo-dark.svg" width="230" alt="Xplode">
  </picture>
</h1>

<p align="center"><strong>Find your next game. Play it your way. Hang out with your homies.</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/Web-React-149eca?style=for-the-badge&amp;logo=react&amp;logoColor=white" alt="React web app">
  <img src="https://img.shields.io/badge/Launcher-Tauri%20%2B%20Rust-202020?style=for-the-badge&amp;logo=tauri" alt="Tauri and Rust launcher">
</p>

<p align="center">
  <a href="#-features">✨ Features</a> ·
  <a href="#-desktop-launcher">🎮 Desktop Launcher</a> ·
  <a href="#-quick-start">🚀 Quick Start</a> ·
  <a href="#-build-the-launcher">📦 Build the Launcher</a> ·
  <a href="#-contributing">🤝 Contributing</a>
</p>

![Xplode Store showing the featured game banner and the Trending Games section](docs/screenshots/xplode-store.png)

---

## 📌 Overview

Xplode brings game discovery, your personal library, live streams, and conversations with friends into one place. Browse the Store in a browser, save the games you want to play, then open the same library in the desktop launcher. On desktop, you can choose how each game launches and switch to a fullscreen layout built for controller navigation.

## ✨ Features

### 🛒 Store & Discovery

- Browse featured games, trending titles, new releases, and genre collections without signing in.
- Search the catalog by name and explore related games when there’s no exact match.
- Open game details for artwork, trailers, reviews, and store links. Sign in to rate games or save them to your wishlist.

### 📚 Library & Activity

- Keep your collection and wishlist on the same account across the website and launcher.
- Filter your library by installed games or favorites, and see when a game was added or last played.
- See which friends have recorded a launch for a game in Xplode.

### 💬 Community & Live Streams

- Read and post in game discussions, follow creators, and see who’s live on Twitch or Kick.
- Message friends, create group chats, and start voice calls from a conversation.
- Use your profile to see friends and favorite creators.

## 🎮 Desktop Launcher

Built with **Tauri and Rust**, the Xplode Launcher reuses the web app’s React interface and connects to the same backend. Rust handles native file selection, game launching, local artwork caching, and desktop downloads.

![Xplode Launcher in fullscreen Console Mode with Cyberpunk 2077 selected in the game library](docs/screenshots/xplode-console-mode.png)

| Mode | What you can do |
| --- | --- |
| **PC Mode** | Browse the Store, open your Library, and track downloads from the navbar. |
| **Console Mode** | Start in the Library and navigate fullscreen with a controller or keyboard. Browse the Store, use Search, and open your profile from the side rail. |

Choose **Verify now** in the desktop Library to set up a game. Select its executable or choose **I own it on Steam** to launch it through Steam. Executable paths stay on the device. The web Library can display the installed game IDs synced to your account.

## 🛠️ Tech Stack

| Layer | Technology |
| --- | --- |
| Web UI | React, Vite, Tailwind CSS, Framer Motion, and GSAP |
| Desktop | Tauri, Rust, and shared React components |
| API & data | Node.js, Express, MongoDB, and Mongoose |
| Authentication | JWT, Google OAuth, and email verification |
| Real-time | Socket.IO for chat and signaling, WebRTC for voice |
| Discovery & artwork | Steam metadata, SteamGridDB artwork, and Twitch and Kick live status |
| Hosting & builds | Vercel for the website, Render for the API, and GitHub Actions for desktop packages |

## 🏗️ Project Structure

```text
Xplode/
├── Xplode_Frontend/             # Store, Library, Community, and shared React UI
├── Xplode_Backend/              # API routes, MongoDB models, and real-time services
├── Xplode_Launcher/
│   ├── src/                     # Desktop UI, Console Mode, and Tauri bridge
│   └── src-tauri/               # Rust commands and packaging configuration
├── .github/workflows/           # Windows and Linux package builds
└── docs/screenshots/            # README screenshots
```

The website and launcher use the same Express API. MongoDB stores account, library, and community data. The launcher keeps executable paths and its artwork cache on the device.

## 🚀 Quick Start

### Run the website and API

You’ll need Node.js, npm, and a MongoDB database. Use the Node.js version set in the [packaging workflow](.github/workflows/launcher-packages.yml).

```bash
git clone https://github.com/rahul3rj/Xplode.git
cd Xplode
npm ci
```

Create `Xplode_Backend/.env` and configure these values before starting the API. Replace the placeholders with your own local settings.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017/xplode
JWT_KEY=replace-with-a-random-secret
SESSION_SECRET=replace-with-a-different-random-secret
CLIENT_ORIGIN=http://localhost:5173,http://127.0.0.1:1420
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_CALLBACK_URL=http://localhost:5000/api/auth/google/callback
```

Register the callback URL with your Google OAuth client. Set `EMAIL` and `PASSWORD` in the backend environment if you want to test email verification. Keep credentials in the backend environment.

```bash
npm start
```

Open the [Store](http://localhost:5173/store). The API runs on port 5000 by default. For a different API origin, set `VITE_SERVER_ORIGIN` in `Xplode_Frontend/.env.local`.

### Run the desktop launcher

Install [Tauri’s prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS, including Rust and the required system dependencies. Windows needs Microsoft C++ Build Tools and WebView2. With the backend running, start the launcher from the repository root.

```bash
npm ci --prefix Xplode_Launcher
npm run tauri --prefix Xplode_Launcher -- dev
```

The desktop dev server uses port 1420. To point it at another API, set `VITE_SERVER_ORIGIN` in `Xplode_Launcher/.env.local` and allow the dev origin in the backend’s `CLIENT_ORIGIN`. See the [launcher development notes](Xplode_Launcher/README.md) for platform-specific behavior.

## 📦 Build the Launcher

Run [Build launcher packages](.github/workflows/launcher-packages.yml) manually under your repository’s **Actions** tab. Open the completed run and download the artifact for your platform.

| Platform | Artifact | Files |
| --- | --- | --- |
| Windows 64-bit | `xplode-windows-x64` | Setup `.exe` and `.msi` |
| Windows 32-bit | `xplode-windows-x86` | Setup `.exe` and `.msi` |
| Linux 64-bit | `xplode-linux-x64` | `.deb` and `.AppImage` |

The workflow produces unsigned test packages. Production builds use the HTTPS API origin in `Xplode_Launcher/.env.production`. To build locally, run `npm run tauri --prefix Xplode_Launcher -- build` on your target OS after installing the dependencies above. Local installers are under `Xplode_Launcher/src-tauri/target/release/bundle/` by default.

## 🔧 Deployment & Integrations

<details>
<summary>API health and deployment</summary>

Use `GET /health` to check whether the Express process is responding. It returns `{"status":"ok"}` and checks process liveness only. Point an external uptime monitor at your deployed HTTPS health URL if you use one.

Set `CLIENT_ORIGIN` on Render to your exact Vercel origin, with multiple origins separated by commas. Set `VITE_SERVER_ORIGIN` on Vercel to your HTTPS API URL. A packaged launcher also needs the desktop origin allowlist in the deployed backend.

</details>

<details>
<summary>Voice calls and creator integrations</summary>

Voice calls use Socket.IO for signaling and WebRTC for audio. Microphone access requires HTTPS or localhost. Calls currently support up to eight participants and the call registry lives in one backend process. To relay audio on restrictive networks, configure a TURN server and set `VOICE_TURN_URLS` and `VOICE_TURN_SECRET` in the backend environment.

Creator requests accept supported YouTube, Twitch, and Kick channel URLs. Live status uses `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`, or `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET`. YouTube channel verification uses `YOUTUBE_API_KEY`.

</details>

<details>
<summary>Download catalog configuration</summary>

Use an authorized HTTPS catalog with `DOWNLOAD_CATALOG_URL`, or supply a local JSON file through `DOWNLOAD_CATALOG_FILE`. Local paths resolve from `Xplode_Backend`. Set `DOWNLOAD_CATALOG_ALLOWED_HOSTS` to the comma-separated exact hostnames permitted to serve downloads.

Catalog matching considers Steam app IDs, configured title mappings, and game names. Set `DOWNLOAD_CATALOG_TITLE_MATCHES` to a JSON object mapping catalog titles to Steam app IDs for confirmed exceptions. The backend refreshes the catalog every six hours and retains the last successful snapshot when a refresh fails.

</details>

## ❓ FAQ

**Do I need an account to browse?**

The Store, search, game details, and launcher page are public. Your Library, wishlist, chats, and review submissions require an account.

**What does Verify now do?**

It saves how Xplode should open the game on that device. For Steam games, Steam handles ownership and installation. For other games, you select a local executable.

**Can I run a Windows game from the Linux launcher?**

The Linux launcher accepts native executables. To play a Steam game through Proton, configure compatibility inside Steam and use Xplode’s Steam launch option.

## 🤝 Contributing

Report bugs and ideas in [Issues](https://github.com/rahul3rj/Xplode/issues). For code changes, open a pull request and include the steps you used to verify it. For a launcher issue, include your OS and whether it happens in PC Mode or Console Mode.

---

<p align="center">
  Built by the <a href="https://github.com/rahul3rj/Xplode/graphs/contributors">Xplode contributors</a>.
</p>
