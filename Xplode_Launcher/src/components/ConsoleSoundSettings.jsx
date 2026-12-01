import { useEffect, useState } from "react";
import { getSoundProfile, playConsoleSound, setSoundProfile } from "../consoleSounds";

export default function ConsoleSoundSettings() {
  const [profile, setProfile] = useState(getSoundProfile);
  const [error, setError] = useState("");
  useEffect(() => {
    const update = () => setProfile(getSoundProfile());
    window.addEventListener("xplode-console-sound-profile-changed", update);
    window.addEventListener("storage", update);
    return () => { window.removeEventListener("xplode-console-sound-profile-changed", update); window.removeEventListener("storage", update); };
  }, []);
  const change = (event) => {
    const value = event.target.value;
    try {
      setSoundProfile(value); setError("");
      const controller = Array.from(navigator.getGamepads?.() || []).find((item) => item?.connected);
      playConsoleSound("select", controller, value);
    } catch { setError("Could not save this setting on your device."); }
  };
  return <div className="settings-row xdesktop-sound-setting"><div><h3>Console navigation sounds</h3><p>Choose a sound style for console mode. Automatic follows your connected controller.</p>{error && <p className="settings-error" role="alert">{error}</p>}</div><select aria-label="Console navigation sounds" value={profile} onChange={change}><option value="auto">Automatic</option><option value="xbox">Xbox inspired</option><option value="playstation">PlayStation inspired</option><option value="steam">Steam inspired</option><option value="off">Off</option></select></div>;
}
