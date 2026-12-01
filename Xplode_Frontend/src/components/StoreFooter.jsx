import { Link } from "react-router-dom";
import { Github, Instagram } from "lucide-react";

export default function StoreFooter() {
  return <footer className="store-footer">
    <div className="store-footer-brand">
      <img className="store-footer-logo" src="/New%20Assets/LOGO.svg" alt="Xplode" />
      <p>© 2025 Xplode. All rights reserved. All trademarks are property of their respective owners in India and other countries.</p>
      <div className="store-footer-bottom">
        <div className="store-footer-social" aria-label="Social media">
          <a href="https://github.com/rahul3rj/Xplode" target="_blank" rel="noreferrer" aria-label="Xplode on GitHub"><Github size={18} strokeWidth={1.7} aria-hidden="true" /></a>
          <span role="img" aria-label="X">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.834L0 1.154h7.594l5.243 6.932zm-1.29 19.49h2.039L6.486 3.24H4.3z" />
            </svg>
          </span>
          <span role="img" aria-label="Instagram"><Instagram size={18} strokeWidth={1.7} aria-hidden="true" /></span>
        </div>
        {!window.__XPLODE_DESKTOP__ && <Link className="store-footer-download" to="/library"><img src="/New%20Assets/LOGO%20Download.svg" alt="" />Download</Link>}
      </div>
    </div>
    <nav className="store-footer-column" aria-label="Discover"><h2>Discover</h2><Link to="/store">Store</Link><Link to="/store/search">Search games</Link><Link to="/library">Library</Link><Link to="/library?filter=wishlist">Wishlist</Link></nav>
    <nav className="store-footer-column" aria-label="Community"><h2>Community</h2><Link to="/community">Community home</Link><Link to="/chat">Chats</Link><Link to="/profile">Your profile</Link></nav>
    <nav className="store-footer-column" aria-label="Xplode"><h2>Xplode</h2>{!window.__XPLODE_DESKTOP__ && <Link to="/launcher">Xplode Launcher</Link>}<Link to="/settings">Settings</Link><a href="https://github.com/rahul3rj/Xplode" target="_blank" rel="noreferrer">GitHub</a></nav>
  </footer>;
}
