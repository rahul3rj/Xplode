<h1 align="center">
  🎮 Xplode — The Future of Gaming Commerce
</h1>

<p align="center">
Your next-generation gaming marketplace, where technology and passion collide. ✨
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" />  
  <img src="https://img.shields.io/badge/Framework-React%20%7C%20TailwindCSS%20%7C%20Framer%20Motion-blueviolet?style=for-the-badge" />  
  <img src="https://img.shields.io/badge/Status-In%20Development-purple?style=for-the-badge" />  
</p>

---

## 🚀 Quick Start

```bash
# Clone the project  
git clone https://github.com/rahul3rj/Xplode.git  
cd Xplode  

# Install dependencies  
npm install  

# Start the service  
npm start  
```

Then open **[http://localhost:5173](http://localhost:5173)** to enter the world of Xplode.

### Backend health check

`GET /health` returns `{"status":"ok"}` when the backend process is responding. It is a lightweight liveness check and does not check MongoDB or external services.

After deploying the backend, create an HTTP(s) monitor in UptimeRobot pointed at your deployed HTTPS health URL, such as `https://your-service.onrender.com/health`, and select the five-minute interval. The monitor is configured in UptimeRobot, not in the backend or GitHub Actions.

External monitoring can reduce idle spin-downs but cannot guarantee uptime. A continuously running free Render instance uses the workspace's included instance hours; review your hosting limits before enabling a monitor.

### Game download catalog

Set `DOWNLOAD_CATALOG_ALLOWED_HOSTS` in the backend environment to a comma-separated list of exact HTTPS hostnames you approve for downloads. The primary feed URL defaults to the SteamRip catalog discussed for Xplode. Set `DOWNLOAD_CATALOG_URL` to use another Hydra-compatible feed. Use sources with permission to offer the listed downloads.

```dotenv
DOWNLOAD_CATALOG_ALLOWED_HOSTS=downloads.example.org,files.example.org
DOWNLOAD_CATALOG_URL=https://downloads.example.org/catalog.json
DOWNLOAD_CATALOG_TITLE_MATCHES='{"Example Game":123456}'
```

The backend checks the feed at startup if a sync is due and every six hours thereafter. MongoDB stores the last successful snapshot. The game page looks for a Steam App ID or a configured title match first, followed by an exact game name. The final fallback searches for every word in the game name and filters out separately named editions, other known games, and known add-ons. Use `DOWNLOAD_CATALOG_TITLE_MATCHES` for confirmed exceptions. Mappings can use the title without the download label and version suffix to apply across updates. For a matched game, Xplode prefers approved GoFile links, then Datanodes, then other approved hosts.

Successful remote syncs replace a local JSON copy in `Xplode_Backend/.download-catalog-cache`. Xplode keeps the last good data if a request fails or returns invalid JSON. If MongoDB has no usable snapshot and the feed is unavailable, the importer tries the generated copy first.

Set `DOWNLOAD_CATALOG_FILE` to an authorized local JSON catalog. A relative path resolves from `Xplode_Backend`. With `DOWNLOAD_CATALOG_URL` also set, Xplode checks the remote feed every six hours and can use your file to bootstrap the catalog during an outage. With only `DOWNLOAD_CATALOG_FILE` set, Xplode rereads that file on the schedule. You can replace the file manually in this mode. The generated copy and your original file are stored separately.

---

## ⚙️ System Requirements

* Node.js 20+
* Modern browser (Chrome / Edge / Firefox)
* Internet connection for API fetches (Steam / RAWG / PlayStation / Xbox)

---

## 💫 Project Vision

> **Xplode** isn’t just a storefront — it’s the evolution of how gamers explore and experience digital worlds.
> We’re building more than a platform; we’re creating a **unified universe for gaming commerce**, connecting titles, creators, and communities across platforms.

Imagine Steam, Epic, and PlayStation fused into one **immersive, beautifully animated hub**, powered by real-time data and crafted for gamers by gamers.

---

## 🎯 Feature Status

### ✅ Implemented

* Modern storefront with live game data (Steam/RAWG)
* Game info pages with trailers, genres & ratings
* Wishlist & Cart system (frontend simulation)
* Authentication UI ready (JWT planned)
* Framer Motion animations & responsive UI
* Modular folder structure

### 🧮 Ready for Activation

* Node.js backend (Express + JWT)
* MongoDB / Firebase for persistence
* Multi-platform integration: Steam, Epic, PlayStation, Xbox
* API caching & session optimization

### 🖊️ Upcoming

* Cross-platform price comparison
* AI-powered recommendations
* Public gamer profiles & XP-based tiers
* Live community discussions & reviews

---

## 🛠️ Technical Architecture

```text
                        ┌────────────────────────┐
                        │        Frontend        │
                        │ React + Tailwind + GSAP│
                        │ Game UI & Animations   │
                        └────────────────────────┘
                                   │
                                   ▼
                        ┌────────────────────────┐
                        │        Backend         │
                        │ Node.js + Express + JWT│
                        │ API & Auth Logic       │
                        └────────────────────────┘
                                   │
                                   ▼
                        ┌───────────────────────┐
                        │       Database        │
                        │ MongoDB / Firebase    │
                        │ Games, Users, Carts   │
                        └───────────────────────┘
                                   │
                                   ▼
                        ┌────────────────────────┐
                        │     External APIs      │
                        │ Steam / RAWG / Epic /  │
                        │ PlayStation / Xbox     │
                        └────────────────────────┘
```

> 🧠 *Future integrations include AI, community services, and cross-platform launcher sync.*

---

## 🔍 Project Structure

```bash
Xplode/
├── public/              # Static assets
├── src/
│   ├── assets/          # Images, icons, logos
│   ├── components/      # UI Components
│   ├── pages/           # Page-level components
│   ├── utils/           # API & helper functions
│   ├── animations/      # Motion configs
│   ├── App.js           # Root app
│   └── index.js         # Entry point
└── package.json         # Dependencies
```

---

## 🔏 Development Roadmap

### **Phase One: Core Storefront (Completed)**

> Building the visual identity and functional backbone of Xplode.

**Goals:**

* Sleek, responsive interface
* Live API integration for Steam & RAWG
* Game details, trailers, and screenshots
* Wishlist, cart, and authentication system
* Framer Motion UI/UX with dark theme
* Stable MVP launch

---

### **Phase Two: Community & Social Expansion (Next Big Leap)**

> Turning Xplode into a social gaming hub.

**New Features:**

* 💬 Per-game **Community Threads** like Reddit
* 🕹️ **Triggers** — short-form video clips (like Reels)
* 💰 **Vault System** for in-game item purchases
* 🫏‍♂️ **Follow System** to connect with gamers
* 🌟 Trending feed & hashtags
* 🎖️ Tier system for XP and achievements

---

### **Phase Three: AI, Launcher & Ecosystem Expansion**

> Xplode evolves from a website into a complete gaming platform.

**Planned Innovations:**

* 🧠 AI-driven recommendations
* 🎮 **Xplode Launcher Software** (Windows/macOS/Linux):

  * Install and launch games like Steam/Epic
  * Manage cloud saves and stats
  * Handle patches and updates seamlessly
* ☁️ Cloud save sync system
* 🛠️ Developer portal for indie publishers
* 💬 AI chat assistant for support & discovery

---

## 🔧 Setup & Contribution

1. Clone and install dependencies.
2. Run `npm start` for local dev.
3. Use `.env` for your API keys.

### Voice calls

Voice calls use Socket.IO for signaling and WebRTC for audio. Microphone access
requires HTTPS in production (localhost is supported for development). Calls are
currently limited to eight people and the call registry is held in one backend
process; a shared signaling service and an SFU are needed for larger calls or
multiple backend instances.

STUN is enabled by default. For reliable connections on restrictive networks,
configure a coturn server with time-limited shared-secret authentication and set
`VOICE_TURN_URLS` (comma-separated `turn:`/`turns:` URLs) and
`VOICE_TURN_SECRET` in the backend `.env`. The server issues one-hour TURN
credentials to authenticated clients; keep the shared secret on the backend.
Without TURN, calls can fail when direct peer connections are blocked.

### Creator directory

Settings → Profile → Request a game or creator accepts a Steam store game URL or
a YouTube, Twitch, or Kick channel URL. Creator URLs are checked by format only;
the channel's existence and ownership are not verified. Creator pages use the
submitted handle and a default avatar until verified data is available, and do
not create accounts or confer channel ownership. Different URLs for the same
channel may create separate records. The former reviewer workflow is disabled
without deleting any existing user data. YouTube accepts `youtube.com/@handle`
and `/channel/UC...`; Twitch and Kick accept their channel profile URLs.

Adding creators requires no provider credentials. Optional live checks still
require provider credentials in `Xplode_Backend/.env`: `YOUTUBE_API_KEY`,
`TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`, or `KICK_CLIENT_ID` and
`KICK_CLIENT_SECRET`. Without them, that platform's live status is unavailable.
With Twitch and Kick credentials, Xplode refreshes existing directory entries'
display names, profile pictures, and live status when those entries are viewed
or appear in My Homies. Status responses are batched and cached for five minutes;
provider errors are shown as unavailable rather than offline.
If a Kick profile image cannot be loaded, the UI tries the existing Unavatar
fallback and then displays the default avatar.
Directory live checks are cached for 10 minutes and use Twitch and Kick's
authenticated APIs. YouTube live search uses substantially more quota, so it
is disabled by default; set `CREATOR_YOUTUBE_LIVE_ENABLED=true` to check one
YouTube channel with a channel-ID URL at most every 30 minutes, rotating through the directory. The
directory checks up to 100 recently updated creators (50 Kick channels per
refresh); live data may be delayed or unavailable. Results and retry backoff
are process-local, so deployments with multiple backend instances need a shared
cache and coordinated rate limits. API quotas and rate limits can still occur.
The featured stream preview is existing sample content.

**Contribute:**

```bash
git checkout -b feature/NewFeature
git commit -m "Add: NewFeature"
git push origin feature/NewFeature
```

Then open a Pull Request.

---

## 🛠️ Code Philosophy

> “Every frame, every pixel, every motion tells a story.”

* Design beyond function.
* Gamers first.
* Clean modular architecture.
* Elegant and scalable code.

---

## 📜 License

Licensed under the **MIT License**.

---

## 💝 Acknowledgements

Massive thanks to the developers, gamers, and designers shaping **Xplode** into the **future of digital gaming**.

> Xplode isn’t just software — it’s a revolution. 💥


