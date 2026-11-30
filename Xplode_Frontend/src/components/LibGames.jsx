import { useState } from "react";
import { CheckCheck, Gamepad2 } from "lucide-react";
import { libraryPosterSources } from "../utils/libraryPageArtwork";
import ArtworkImage from "./ArtworkImage";

export function LibraryCover({ game, className = "", loading = "lazy" }) {
  const [imageIndex, setImageIndex] = useState(0);
  const sources = libraryPosterSources(game);
  const source = sources[imageIndex];
  if (!source) return <span className={`library-cover-fallback ${className}`}><Gamepad2 size={30} strokeWidth={1.3} aria-hidden="true" /><span>{game.name}</span><small>YOUR LIBRARY</small></span>;
  return <ArtworkImage className={className} src={source} alt="" loading={loading} onError={() => setImageIndex((current) => current + 1)} />;
}

export default function LibGames({ games, onSelect }) {
  if (!games.length) return null;
  return (
    <div className="library-grid">
      {games.map((game, index) => (
        <button key={game.steam_appid} type="button" className="library-game-card" onClick={() => onSelect(game.steam_appid)} aria-label={`Open ${game.name}${game.verified ? ", installed" : ""}`}>
          <LibraryCover key={`glow-${(game._storePortraitSources || []).join("|")}`} game={game} className="library-game-glow" />
          <span className="library-game-art">
            <LibraryCover key={`image-${(game._storePortraitSources || []).join("|")}`} game={game} className="library-game-image" loading={index < 8 ? "eager" : "lazy"} />
            <span className="library-game-shine" aria-hidden="true" />
            {game.verified && <span className="library-installed-icon" aria-hidden="true"><CheckCheck size={14} strokeWidth={2} /></span>}
          </span>
        </button>
      ))}
    </div>
  );
}
