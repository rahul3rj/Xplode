import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowDown, ArrowUpRight, Download, Gamepad2, MessagesSquare, Monitor, PanelsTopLeft, Radio, Terminal } from "lucide-react";
import StoreFooter from "../components/StoreFooter";
import { launcherVersion, linuxBuilds, recommendLauncherDownload, windowsBuilds } from "../utils/launcherDownloads";
import pcPreview from "../assets/launcher/pc.webp";
import consolePreview from "../assets/launcher/console.webp";
import "./store.css";
import "./launcher.css";

const features = [
  { art: "library", title: "Game library", text: "Find your next game, manage your installs, and launch the games you keep coming back to." },
  { art: "voice", title: "Voice chat", text: "Talk with friends while you pick a game, queue up together, or play through the last round." },
  { art: "community", title: "Community", text: "Go from a game to its discussions, player reviews, and live creators on Xplode." },
];

const destinations = [
  {
    title: "Find your next game",
    text: "Start with a trending game or a new release. Read what players thought, open its community to ask a question, or save it to your wishlist for later.",
    link: "Explore the store",
    to: "/store",
    covers: [
      { src: "/GameList/cyberpunk.jpg", title: "Cyberpunk 2077" },
      { src: "/GameList/stray.jpg", title: "Stray" },
      { src: "/GameList/er.jpg", title: "Elden Ring" },
    ],
  },
  {
    title: "Catch a live stream",
    text: "See who’s live on Twitch and Kick in one lineup. Watch a stream on Xplode and add the creator to My Homies so they’re easy to find next time.",
    link: "Explore the community",
    to: "/community/home",
    icon: Radio,
  },
  {
    title: "Get your group together",
    text: "Found something your friends would play? Start a group chat, compare picks, and decide what everyone’s launching tonight.",
    link: "Open chats",
    to: "/chat",
    icon: MessagesSquare,
  },
];

const modes = [
  {
    id: "pc",
    name: "PC mode",
    icon: Monitor,
    preview: pcPreview,
    alt: "Xplode Store in the desktop layout, showing the featured banner and Trending Games",
    text: "Browse your collection with a mouse and keyboard. Pick a game, manage its install, and start playing from your desk.",
  },
  {
    id: "console",
    name: "Console mode",
    icon: Gamepad2,
    preview: consolePreview,
    alt: "Xplode Launcher in fullscreen Console mode with Cyberpunk 2077 selected in the library",
    text: "Settle in with a controller. Browse the same library and launch a game from across the room.",
  },
];

const platforms = [
  { name: "Windows", icon: PanelsTopLeft, builds: windowsBuilds },
  { name: "Linux", icon: Terminal, builds: linuxBuilds },
];

function PackageDownload({ build, platform }) {
  const label = `Download Xplode Launcher v${launcherVersion} for ${platform} ${build.arch} (${build.format})`;
  return (
    <a
      className="lp-pill lp-package-download"
      href={build.url || undefined}
      role={build.url ? undefined : "link"}
      aria-disabled={build.url ? undefined : true}
      aria-label={build.url ? label : `${label}. Link coming soon`}
      download={build.url ? true : undefined}
    >
      Download <Download size={15} aria-hidden="true" />
    </a>
  );
}

function LauncherDownloads() {
  const [suggestion, setSuggestion] = useState(null);

  useEffect(() => {
    let active = true;
    recommendLauncherDownload(navigator).then((result) => {
      if (active) setSuggestion(result);
    });
    return () => { active = false; };
  }, []);

  const suggestedPlatform = platforms.find((platform) => platform.name === suggestion?.os);
  const suggestedBuild = suggestedPlatform?.builds.find((build) => build.id === suggestion.buildId);
  const downloadLinksPending = platforms.some(({ builds }) => builds.some((build) => !build.url));

  return (
    <section className="lp-section" id="launcher-platforms" aria-labelledby="lp-download-title">
      <div className="lp-rule lp-download-heading">
        <h2 id="lp-download-title">Downloads</h2>
        <span className="lp-version">v{launcherVersion}</span>
      </div>

      {suggestedPlatform && (
        <div className="lp-recommendation">
          <span className="lp-recommendation-icon"><suggestedPlatform.icon size={24} aria-hidden="true" /></span>
          <div className="lp-recommendation-copy">
            <span>{suggestedBuild ? "Recommended for your device" : "Detected system"}</span>
            <h3>{suggestedPlatform.name}{suggestedBuild && ` ${suggestedBuild.arch} · ${suggestedBuild.format}`}</h3>
            <p>{suggestion.message}</p>
          </div>
          {suggestedBuild && <PackageDownload build={suggestedBuild} platform={suggestedPlatform.name} />}
        </div>
      )}

      <div className="lp-download-list-heading">
        <h3>All packages</h3>
        {downloadLinksPending && <span>Download links coming soon</span>}
      </div>
      <div className="lp-downloads">
        {platforms.map((platform) => (
          <article className="lp-platform" key={platform.name}>
            <header>
              <platform.icon size={23} strokeWidth={1.5} aria-hidden="true" />
              <h4>{platform.name}</h4>
            </header>
            <ul className="lp-platform-packages">
              {platform.builds.map((build) => (
                <li className="lp-package" key={build.id}>
                  <div>
                    <strong>{build.arch} · {build.format}</strong>
                    <span>{build.label}</span>
                  </div>
                  <PackageDownload build={build} platform={platform.name} />
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

const waveHeights = [12, 22, 40, 26, 56, 78, 43, 66, 92, 58, 100, 73, 37, 65, 83, 50, 29, 57, 34, 19, 10];

function FeatureArt({ type }) {
  return (
    <div className="lp-plate-art" aria-hidden="true">
      <div className={`lp-illustration lp-illustration--${type}`}>
        {type === "voice"
          ? waveHeights.map((height, i) => <i key={i} style={{ height: height + "%" }} />)
          : <><i /><i /><i /></>}
      </div>
    </div>
  );
}

export default function Launcher({ standalone = false }) {
  const [mode, setMode] = useState(modes[0]);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash === "#launcher-platforms") document.getElementById("launcher-platforms")?.scrollIntoView({ block: "start" });
  }, [hash]);

  return (
    <main className={`launcher-page${standalone ? " launcher-page--public" : ""}`}>
      <div className="lp-content">
        {standalone && (
          <header className="lp-masthead">
            <img src="/New%20Assets/LOGO.svg" width="94" alt="Xplode" />
            <Link to="/login">Sign in <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </header>
        )}

        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-hero-art">
            <img src="/launcher-world-v2.webp" alt="" width="1680" height="840" fetchPriority="high" />
          </div>
          <div className="lp-hero-copy">
            <span className="lp-hero-platforms">Windows / Linux</span>
            <h1 id="lp-title">Xplode<br />Launcher</h1>
            <p>Pick a game, call your friends, and jump in. Your library and communities are within reach in both PC and console mode.</p>
            <div className="lp-actions">
              <a className="lp-pill" href="#launcher-platforms">Download options <ArrowDown size={16} aria-hidden="true" /></a>
              <a className="lp-text-link" href="#launcher-modes">Explore modes <ArrowDown size={15} aria-hidden="true" /></a>
            </div>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-features-title">
          <h2 className="lp-rule" id="lp-features-title">Inside the launcher</h2>
          <div className="lp-plates">
            {features.map(({ title, text, art }) => (
              <article key={art} className={`lp-plate lp-plate--${art}`}>
                <div className="lp-plate-face">
                  <h3>{title}</h3>
                  <FeatureArt type={art} />
                </div>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-platform-title">
          <div className="lp-platform-intro">
            <h2 id="lp-platform-title">Gaming entertainment<br />in one place.</h2>
            <div>
              <p>A gaming night can take you from a store to a streaming site to a group chat. Xplode brings them together. Open a game’s community from its store page, or watch a creator with the player feed right beside the stream.</p>
              {standalone && <Link className="lp-text-link" to="/login">Sign in to explore Xplode <ArrowUpRight size={15} aria-hidden="true" /></Link>}
            </div>
          </div>
          <div className="lp-destinations">
            {destinations.map((item) => (
              <article key={item.to} className={`lp-destination${item.covers ? " lp-destination--covers" : ""}`}>
                {item.covers ? (
                  <div className="lp-cover-shelf">
                    {item.covers.map((cover) => <img key={cover.src} src={cover.src} loading="lazy" width="100" height="150" alt={cover.title} />)}
                  </div>
                ) : <item.icon className="lp-destination-icon" size={23} strokeWidth={1.5} aria-hidden="true" />}
                <div className="lp-destination-copy">
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                  {!standalone && <Link className="lp-text-link" to={item.to}>{item.link} <ArrowUpRight size={15} aria-hidden="true" /></Link>}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section" id="launcher-modes" aria-labelledby="lp-modes-title">
          <h2 className="lp-rule" id="lp-modes-title">Play modes</h2>
          <div className="lp-mode-layout">
            <div className="lp-mode-copy">
              <h3>Desk or couch?</h3>
              <div className="lp-mode-options" role="group" aria-label="Choose a launcher mode">
                {modes.map((option) => (
                  <button type="button" key={option.id} aria-pressed={mode.id === option.id}
                    aria-controls="lp-mode-description lp-mode-preview" onClick={() => setMode(option)}>
                    <option.icon size={16} aria-hidden="true" />{option.name}
                  </button>
                ))}
              </div>
              <p id="lp-mode-description" aria-live="polite">{mode.text}</p>
            </div>
            <figure id="lp-mode-preview" className="lp-mode-preview">
              {modes.map((preview) => {
                const selected = mode.id === preview.id;
                return (
                  <img
                    key={preview.id}
                    src={preview.preview}
                    alt={preview.alt}
                    aria-hidden={!selected}
                    data-active={selected}
                    loading="lazy"
                    decoding="async"
                  />
                );
              })}
            </figure>
          </div>
        </section>

        <LauncherDownloads />

        <StoreFooter />
      </div>
    </main>
  );
}
