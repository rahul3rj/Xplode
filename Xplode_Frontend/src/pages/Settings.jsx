import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";
import { Camera, LogOut, ArrowUpRight, UserRound, SlidersHorizontal, Sparkles, Shield, KeyRound, X } from "lucide-react";
import axios from "../utils/axios";
import LoadingIndicator from "../components/LoadingIndicator";
import DirectoryRequests from "../components/DirectoryRequests";
import { DEFAULT_PROFILE_AVATAR, DEFAULT_PROFILE_BANNER, profileImageSrc } from "../utils/profileArtwork";
import { readTheme, saveTheme, watchTheme } from "../utils/theme";
import { savePreferences, usePreferences } from "../utils/preferences";
import "./settings.css";

export default function Settings() {
  const { handleLogout, setHeaderUser } = useOutletContext();
  const [profile, setProfile] = useState(null);
  const [avatar, setAvatar] = useState(null);
  const [banner, setBanner] = useState(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [bannerPreview, setBannerPreview] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [autoplay, setAutoplay] = useState(() => localStorage.getItem("xplode-banner-autoplay") !== "false");
  const [theme, setTheme] = useState(readTheme);
  const [themeError, setThemeError] = useState("");
  const preferences = usePreferences();
  const [preferenceError, setPreferenceError] = useState("");
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyError, setPrivacyError] = useState("");
  const avatarInput = useRef(null);
  const bannerInput = useRef(null);
  const settingsMain = useRef(null);
  const location = useLocation();

  useEffect(() => watchTheme(setTheme), []);

  useEffect(() => {
    let active = true;
    axios.get("/profile", { headers: { "Cache-Control": "no-cache" } }).then(({ data }) => {
      if (active) setProfile({ name: data.name || "", username: data.username || "", email: data.email || "", about: data.about || "", profilePic: profileImageSrc(data.profilePic), bannerPic: profileImageSrc(data.bannerPic, DEFAULT_PROFILE_BANNER), accountType: data.accountType, creatorRequest: data.creatorRequest, canReviewCreatorRequests: data.canReviewCreatorRequests, allowFriendRequests: data.allowFriendRequests !== false });
    }).catch(() => { if (active) setError("Could not load your profile. Please refresh and try again."); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (loading || location.hash !== "#creator-profile") return;
    const frame = requestAnimationFrame(() => {
      const container = settingsMain.current;
      const section = container?.querySelector("#creator-profile");
      if (section) container.scrollTo({ top: section.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop, behavior: "auto" });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, location.hash]);

  useEffect(() => {
    if (!avatar) { setAvatarPreview(""); return; }
    const url = URL.createObjectURL(avatar); setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);
  useEffect(() => {
    if (!banner) { setBannerPreview(""); return; }
    const url = URL.createObjectURL(banner); setBannerPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [banner]);

  const update = (field, value) => { setProfile((current) => ({ ...current, [field]: value })); setMessage(""); };
  const resetAvatar = () => {
    setAvatar(null);
    setRemoveAvatar(profile.profilePic !== DEFAULT_PROFILE_AVATAR);
    if (avatarInput.current) avatarInput.current.value = "";
    setMessage("");
  };
  const resetBanner = () => {
    setBanner(null);
    setRemoveBanner(profile.bannerPic !== DEFAULT_PROFILE_BANNER);
    if (bannerInput.current) bannerInput.current.value = "";
    setMessage("");
  };
  const saveProfile = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const form = new FormData();
      for (const field of ["name", "username", "email", "about"]) form.append(field, profile[field]);
      if (avatar) form.append("profilePic", avatar);
      else if (removeAvatar) form.append("removeProfilePic", "true");
      if (banner) form.append("bannerPic", banner);
      else if (removeBanner) form.append("removeBannerPic", "true");
      const { data } = await axios.post("/profile/edit", form);
      if (!data?.success) throw new Error(data?.message || "Could not save your profile.");

      const headerUpdate = { username: profile.username || profile.name };
      if (avatar || banner || removeAvatar || removeBanner) {
        const refreshed = await axios.get("/profile", { headers: { "Cache-Control": "no-cache" } });
        const profilePic = profileImageSrc(refreshed.data.profilePic);
        const bannerPic = profileImageSrc(refreshed.data.bannerPic, DEFAULT_PROFILE_BANNER);
        if ((removeAvatar && profilePic !== DEFAULT_PROFILE_AVATAR) || (removeBanner && bannerPic !== DEFAULT_PROFILE_BANNER)) {
          throw new Error("The image reset was not saved. Restart the backend and try again.");
        }
        setProfile((current) => ({ ...current, profilePic, bannerPic }));
        headerUpdate.profilePic = profilePic;
        setAvatar(null); setBanner(null); setRemoveAvatar(false); setRemoveBanner(false);
        if (avatarInput.current) avatarInput.current.value = "";
        if (bannerInput.current) bannerInput.current.value = "";
      }
      setHeaderUser((current) => ({ ...current, ...headerUpdate }));
      setMessage("Profile changes saved.");
    } catch (err) { setError(err.response?.data?.message || err.message || "Could not save your profile. Please try again."); }
    finally { setSaving(false); }
  };

  const changeAutoplay = (event) => {
    const value = event.target.checked;
    try { localStorage.setItem("xplode-banner-autoplay", String(value)); setAutoplay(value); }
    catch { setError("Could not save this preference in your browser."); }
  };

  const changeTheme = (value) => {
    try { saveTheme(value); setTheme(value); setThemeError(""); }
    catch { setThemeError("Could not save this preference in your browser."); }
  };

  const updatePreference = (key, value) => {
    try { savePreferences({ [key]: value }); setPreferenceError(""); }
    catch { setPreferenceError("Could not save this preference on this device."); }
  };

  const changeFriendRequests = async (value) => {
    setPrivacySaving(true); setPrivacyError("");
    try {
      const { data } = await axios.patch("/profile/friend-request-privacy", { allowFriendRequests: value });
      setProfile((current) => ({ ...current, allowFriendRequests: data.allowFriendRequests }));
    } catch { setPrivacyError("Could not update this setting. Please try again."); }
    finally { setPrivacySaving(false); }
  };

  const navigateSection = (event, id) => {
    event.preventDefault();
    const container = settingsMain.current;
    const section = container?.querySelector(`#${id}`);
    if (!section) return;
    const top = section.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    container.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  const ConsoleSoundSettings = window.__XPLODE_DESKTOP__?.ConsoleSoundSettings;
  return <main className="settings-page"><div className="settings-content">
    <header className="settings-header"><h1>Settings</h1><p>Manage your profile and preferences.</p></header>
    <div className="settings-layout"><nav className="settings-nav" aria-label="Settings sections"><a href="#settings-profile" onClick={(event) => navigateSection(event, "settings-profile")}><UserRound size={17} /> Profile</a><a href="#settings-preferences" onClick={(event) => navigateSection(event, "settings-preferences")}><SlidersHorizontal size={17} /> Preferences</a><a href="#settings-experience" onClick={(event) => navigateSection(event, "settings-experience")}><Sparkles size={17} /> Experience</a><a href="#settings-privacy" onClick={(event) => navigateSection(event, "settings-privacy")}><Shield size={17} /> Privacy</a><a href="#settings-account" onClick={(event) => navigateSection(event, "settings-account")}><KeyRound size={17} /> Account</a></nav><div className="settings-main" ref={settingsMain} tabIndex={0} aria-label="Settings content">
    <section id="settings-profile" className="settings-section settings-profile-section" aria-labelledby="profile-settings-title"><div className="settings-section-title"><div><h2 id="profile-settings-title">Your profile</h2><p>Update how you appear on Xplode.</p></div><Link to="/profile">View profile <ArrowUpRight size={15} /></Link></div>
      {loading ? <div className="settings-loading"><LoadingIndicator label="Loading profile" /></div> : profile ? <form onSubmit={saveProfile} className="settings-profile-form">
        <div className="settings-images">
          <div className="settings-banner">
            <img src={removeBanner ? DEFAULT_PROFILE_BANNER : (banner && bannerPreview) || profile.bannerPic} alt="" />
            {!removeBanner && (banner || profile.bannerPic !== DEFAULT_PROFILE_BANNER) && (
              <button type="button" className="settings-remove-image" aria-label="Use default banner" title="Use default banner" onClick={resetBanner} disabled={saving}><X size={16} aria-hidden="true" /></button>
            )}
            <button type="button" onClick={() => bannerInput.current?.click()} disabled={saving}><Camera size={16} /> Change banner</button>
            <input ref={bannerInput} type="file" accept="image/*" aria-label="Choose banner image" disabled={saving} onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setBanner(file); setRemoveBanner(false); setMessage("");
            }} />
          </div>
          <div className="settings-avatar-row">
            <span className="settings-avatar-image">
              <img src={removeAvatar ? DEFAULT_PROFILE_AVATAR : (avatar && avatarPreview) || profile.profilePic} alt="Profile" />
              {!removeAvatar && (avatar || profile.profilePic !== DEFAULT_PROFILE_AVATAR) && (
                <button type="button" className="settings-remove-image" aria-label="Use default profile photo" title="Use default profile photo" onClick={resetAvatar} disabled={saving}><X size={16} aria-hidden="true" /></button>
              )}
            </span>
            <div><button type="button" onClick={() => avatarInput.current?.click()} disabled={saving}><Camera size={15} /> Change photo</button><p>Choose an image from your device.</p></div>
            <input ref={avatarInput} type="file" accept="image/*" aria-label="Choose profile image" disabled={saving} onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setAvatar(file); setRemoveAvatar(false); setMessage("");
            }} />
          </div>
        </div>
        <div className="settings-fields"><label>Name<input value={profile.name} onChange={(event) => update("name", event.target.value)} /></label><label>Username<input value={profile.username} onChange={(event) => update("username", event.target.value)} /></label><label className="settings-full">Email<input type="email" value={profile.email} disabled /><span>Your email cannot be changed here.</span></label><label className="settings-full">About<textarea value={profile.about} onChange={(event) => update("about", event.target.value)} placeholder="Tell us a little about yourself" /></label></div>
        <div className="settings-form-bottom"><div>{error && <p className="settings-error" role="alert">{error}</p>}{message && <p className="settings-success" role="status">{message}</p>}</div><button type="submit" disabled={saving}>{saving ? "Saving..." : "Save changes"}</button></div>
      </form> : <p className="settings-error" role="alert">{error}</p>}
      {profile && <DirectoryRequests />}
    </section>
    <section id="settings-preferences" className="settings-section" aria-labelledby="preferences-title"><div className="settings-section-title"><div><h2 id="preferences-title">Preferences</h2><p>Make Xplode feel right for you.</p></div></div><div className="settings-preference-card"><div className="settings-row"><div><h3>Banner autoplay</h3><p>Automatically cycle featured games on the store page. Saved on this device.</p></div><label className="settings-switch"><input type="checkbox" checked={autoplay} onChange={changeAutoplay} aria-label="Banner autoplay" /><span /></label></div><div className="settings-row settings-appearance-row"><div><h3>Appearance</h3><p>Choose your theme. Saved on this device.</p>{themeError && <p className="settings-error" role="alert">{themeError}</p>}</div><div className="settings-theme-control" role="group" aria-label="Appearance theme"><button type="button" aria-pressed={theme === "dark"} onClick={() => changeTheme("dark")}>Dark</button><button type="button" aria-pressed={theme === "light"} onClick={() => changeTheme("light")}>Light</button></div></div></div></section>
    <section id="settings-experience" className="settings-section" aria-labelledby="experience-settings-title"><div className="settings-section-title"><div><h2 id="experience-settings-title">Your experience</h2><p>These preferences are saved on this device.</p></div></div><div className="settings-preference-card">
      {[["streamAutoplay", "Autoplay live streams", "Automatically start featured and creator streams when available."], ["streamMuted", "Start streams muted", "Start live streams without sound. Browsers may block autoplay with sound."], ["enterToSend", "Press Enter to send", "Send chat messages with Enter. You can always use the send button."], ["notifyMessages", "Show message notifications", "Show message notifications and unread message indicators on this device."], ["notifyCreators", "Show live creator notifications", "Show available live creator notifications on this device."], ["reduceMotion", "Reduce motion", "Reduce animations and transitions throughout Xplode."], ["largerCommunityText", "Larger community text", "Increase the size of chat messages and community post text."]].map(([key, label, description]) => <div className="settings-row" key={key}><div><h3>{label}</h3><p>{description}</p></div><label className="settings-switch"><input type="checkbox" checked={preferences[key]} onChange={(event) => updatePreference(key, event.target.checked)} aria-label={label} /><span /></label></div>)}
      <div className="settings-row"><div><h3>Community feed order</h3><p>Choose how posts are sorted in the feed.</p></div><div className="settings-theme-control" role="group" aria-label="Community feed order"><button type="button" aria-pressed={preferences.feedSort === "newest"} onClick={() => updatePreference("feedSort", "newest")}>Newest</button><button type="button" aria-pressed={preferences.feedSort === "popular"} onClick={() => updatePreference("feedSort", "popular")}>Popular</button></div></div>{ConsoleSoundSettings && <ConsoleSoundSettings />}{preferenceError && <p className="settings-error" role="alert">{preferenceError}</p>}
    </div></section>
    {profile && <section id="settings-privacy" className="settings-section" aria-labelledby="privacy-settings-title"><div className="settings-section-title"><div><h2 id="privacy-settings-title">Privacy</h2><p>Control new friend requests.</p></div></div><div className="settings-preference-card"><div className="settings-row"><div><h3>Allow friend requests</h3><p>When off, others cannot send you new requests. Existing requests remain available.</p>{privacyError && <p className="settings-error" role="alert">{privacyError}</p>}</div><label className="settings-switch"><input type="checkbox" checked={profile.allowFriendRequests} disabled={privacySaving} onChange={(event) => changeFriendRequests(event.target.checked)} aria-label="Allow friend requests" /><span /></label></div></div></section>}
    <section id="settings-account" className="settings-section settings-session" aria-labelledby="session-title"><div className="settings-section-title"><div><h2 id="session-title">Account</h2><p>Manage your current session.</p></div></div><div className="settings-session-card"><div><h3>Log out</h3><p>Sign out of your Xplode account on this device.</p></div><button type="button" className="settings-logout" onClick={handleLogout}><LogOut size={17} /> Log out</button></div></section>
    </div></div>
  </div></main>;
}
