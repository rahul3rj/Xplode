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
        <Link className="store-footer-download" to="/library"><img src="/New%20Assets/LOGO%20Download.svg" alt="" />Download</Link>
      </div>
    </div>
    <div className="store-footer-column"><span>About Valve</span><span>Jobs</span><span>Steamworks</span><span>Steam Distribution</span><span>Support</span></div>
    <div className="store-footer-column"><span>About Valve</span><span>Jobs</span><span>Steamworks</span><span>Steam Distribution</span><span>Support</span></div>
    <div className="store-footer-column"><span>Privacy Policy</span><span>Legal</span><span>Steam Subscriber Agreement</span><span>Refunds</span><span>Cookies</span></div>
  </footer>;
}
