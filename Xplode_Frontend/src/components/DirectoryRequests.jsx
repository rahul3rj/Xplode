import { useState } from "react";
import { Link } from "react-router-dom";
import axios from "../utils/axios";
import { creatorStreamPath } from "../utils/creatorStreamPath";

export default function DirectoryRequests() {
  const [type, setType] = useState("creator");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try {
      if (type === "creator") {
        const { data } = await axios.post("/creators", { url });
        setResult({ path: creatorStreamPath(data.creator._id), text: data.existing ? "This creator is already in the directory." : "Creator added to the directory." });
      } else {
        let parsed;
        try { parsed = new URL(url.trim()); } catch { throw new Error("Enter a valid Steam game URL."); }
        const match = parsed.protocol === "https:" && parsed.hostname === "store.steampowered.com" && parsed.pathname.match(/^\/app\/(\d+)(?:\/[^/]*)?\/?$/);
        if (!match) throw new Error("Enter a Steam store game URL, such as https://store.steampowered.com/app/1245620/.");
        await axios.post(`/games/import/${match[1]}`);
        setResult({ path: `/store/game/${match[1]}`, text: "Game added to Xplode." });
      }
      setUrl("");
    } catch (err) { setError(err.response?.data?.message || err.message || "Could not add this item. Please try again."); }
    finally { setBusy(false); }
  };
  return <div id="creator-profile" className="settings-creator-card settings-creator-workflow"><div className="settings-creator-copy"><h3>Request a game or creator</h3><p>Help grow Xplode: add a Steam game or a YouTube, Twitch, or Kick creator. Creator links are checked for format only.</p></div>
    <form className="settings-directory-form" onSubmit={submit}><div className="settings-theme-control" role="group" aria-label="Request type"><button type="button" aria-pressed={type === "creator"} onClick={() => { setType("creator"); setUrl(""); setResult(null); setError(""); }}>Creator</button><button type="button" aria-pressed={type === "game"} onClick={() => { setType("game"); setUrl(""); setResult(null); setError(""); }}>Game</button></div><label>{type === "creator" ? "Creator channel URL" : "Steam game URL"}<input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder={type === "creator" ? "https://www.twitch.tv/channel" : "https://store.steampowered.com/app/..."} required /></label><button type="submit" disabled={busy || !url.trim()}>{busy ? "Checking..." : "Add to Xplode"}</button></form>
    {error && <p className="settings-error" role="alert">{error}</p>}{result && <p className="settings-success" role="status">{result.text} <Link to={result.path}>View {type}</Link></p>}
  </div>;
}
