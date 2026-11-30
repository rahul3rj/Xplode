import { useState } from "react";
import { Gamepad2 } from "lucide-react";
import "./search-thumbnail.css";

const imageUrl = (value) => typeof value === "string" ? value : Array.isArray(value) ? imageUrl(value[0]) : value?.url || value?.thumb || "";

export default function SearchThumbnail({ game, large = false }) {
  const sources = [...new Set([game.header_image, game.capsule_image, game.portrait_image].map(imageUrl).filter((url) => url && !/^\/(?:default(?:-game-cover)?\.png|default-game-cover\.jpg)$/.test(url)))];
  const sourceKey = sources.join("\n");
  const [failed, setFailed] = useState({ key: sourceKey, count: 0 });
  const index = failed.key === sourceKey ? failed.count : 0;
  const src = sources[index];

  return <span className={`search-thumbnail${large ? " search-thumbnail--large" : ""}`} aria-hidden="true">
    {src ? <img key={src} src={src} alt="" onError={() => setFailed({ key: sourceKey, count: index + 1 })} /> : <Gamepad2 size={22} strokeWidth={1.6} />}
  </span>;
}
