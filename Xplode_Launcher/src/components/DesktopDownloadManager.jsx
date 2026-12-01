import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowDownToLine, ArrowUpRight, Check, FileDown, Pause, Play, X } from "lucide-react";
import "./desktop-download-manager.css";

export async function openDownloadPage(url) {
  try { return await invoke("download_open_page", { url }); }
  catch (error) {
    window.dispatchEvent(new CustomEvent("xplode-download-error", { detail: String(error) }));
    throw error;
  }
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return "the provider"; }
}
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}
const isActive = (job) => job.status === "starting" || job.status === "downloading";
const isInProgress = (job) => isActive(job) || job.status === "paused";

function DownloadActivityGraph({ samples, active }) {
  const count = 30;
  const values = samples.slice(-count);
  const points = [...Array(count - values.length).fill(null), ...values];
  const max = Math.max(1, ...values.flatMap((sample) => [sample.network || 0, sample.disk || 0]));
  const width = 360, height = 76, step = width / count;
  let line = "";
  let drawing = false;
  points.forEach((sample, index) => {
    if (sample?.disk == null) { drawing = false; return; }
    const x = index * step + step / 2;
    const y = height - (sample.disk / max) * (height - 5);
    line += `${drawing ? " L" : " M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    drawing = true;
  });
  const hasSamples = values.some((sample) => sample.network != null || sample.disk != null);
  return <section className="downloads-graph" aria-label="Recent download and estimated disk write activity">
    <div className="downloads-graph-label"><span>{active ? "LIVE ACTIVITY" : "RECENT ACTIVITY"}</span><div><span><i className="downloads-graph-key-network" /> Download</span><span><i className="downloads-graph-key-disk" /> Disk</span></div></div>
    <div className="downloads-graph-plot"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="downloads-graph-grid" d="M0 19H360 M0 38H360 M0 57H360 M0 75H360" />
      {points.map((sample, index) => { if (sample?.network == null) return null; const barHeight = Math.max(sample.network > 0 ? 1 : 0, (sample.network / max) * (height - 5)); return <rect className="downloads-graph-bar" key={index} x={index * step + 2} y={height - barHeight} width={step - 4} height={barHeight} rx="1" />; })}
      {line && <path className="downloads-graph-line" d={line} />}
    </svg>{!hasSamples && <span className="downloads-graph-empty">{active ? "Waiting for activity…" : "No active downloads"}</span>}</div>
  </section>;
}

function DownloadRow({ job, onCancel, onPause }) {
  const active = isInProgress(job);
  const percent = job.total > 0 ? Math.min(100, Math.round(job.received / job.total * 100)) : null;
  const status = job.status === "awaiting_location" ? "Choose a folder" : job.status === "starting" ? "Connecting" : job.status === "downloading" ? "Downloading" : job.status === "paused" ? "Paused" : job.status === "complete" ? "Completed" : job.status === "cancelled" ? "Cancelled" : "Failed";
  return <article className={`downloads-row${active ? " is-active" : ""}${job.status === "paused" ? " is-paused" : ""}`}>
    <div className="downloads-row-icon" aria-hidden="true">{job.status === "complete" ? <Check size={21} /> : <FileDown size={21} />}</div>
    <div className="downloads-row-main">
      <div className="downloads-row-heading"><div className="downloads-row-title"><strong title={job.name}>{job.name}</strong><span className={`downloads-row-status is-${job.status}`}>{status}</span></div><div className="downloads-row-actions">{job.canPause && (job.status === "downloading" || job.status === "paused") && <button type="button" className="downloads-cancel" onClick={() => onPause(job.id, job.status !== "paused")} aria-label={`${job.status === "paused" ? "Resume" : "Pause"} ${job.name}`} title={job.status === "paused" ? "Resume download" : "Pause download"}>{job.status === "paused" ? <Play size={16} fill="currentColor" aria-hidden="true" /> : <Pause size={16} fill="currentColor" aria-hidden="true" />}</button>}{active && job.canCancel !== false && <button type="button" className="downloads-cancel" onClick={() => onCancel(job.id)} aria-label={`Cancel ${job.name}`} title="Cancel download"><X size={18} aria-hidden="true" /></button>}</div></div>
      {active && <div className="downloads-progress" role="progressbar" aria-label={`${job.status === "paused" ? "Paused download" : "Downloading"} ${job.name}`} aria-valuemin="0" aria-valuemax="100" {...(percent !== null ? { "aria-valuenow": percent } : {})}><span className={percent === null ? "is-indeterminate" : ""} style={percent === null ? undefined : { width: `${percent}%` }} /></div>}
      {job.status !== "cancelled" && <div className="downloads-row-meta"><span>{job.status === "failed" ? job.error || "Download failed" : `${formatBytes(job.received)}${job.total > 0 ? ` / ${formatBytes(job.total)}` : ""}`}</span>{active && percent !== null && <span>{percent}%</span>}</div>}
    </div>
  </article>;
}

export default function DesktopDownloadManager() {
  const [open, setOpen] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [candidate, setCandidate] = useState(null);
  const [popup, setPopup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [location, setLocation] = useState("");
  const [samples, setSamples] = useState([]);
  const jobsRef = useRef(jobs);
  jobsRef.current = jobs;
  const hasActiveJobs = jobs.some(isActive);
  const menuRef = useRef(null);
  const [portalTarget, setPortalTarget] = useState(null);

  useEffect(() => {
    if (!hasActiveJobs) { setSamples([]); return; }
    setSamples([]);
    const timer = window.setInterval(() => {
      const active = jobsRef.current.filter(isActive);
      if (!active.length) return;
      const total = (key) => {
        const values = active.map((job) => job[key]);
        return values.every(Number.isFinite) ? values.reduce((sum, value) => sum + Math.max(0, value), 0) : null;
      };
      setSamples((previous) => [...previous, { network: total("speedBps"), disk: total("diskBps") }].slice(-30));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveJobs]);

  const refresh = useCallback(async () => {
    try {
      const snapshot = await invoke("download_list");
      setJobs((current) => [...current, ...snapshot.filter((job) => !current.some((item) => item.id === job.id))]);
    } catch { setError("Downloads are temporarily unavailable."); }
  }, []);
  useEffect(() => {
    let active = true;
    const reportError = (event) => { setError(event.detail); setOpen(true); };
    window.addEventListener("xplode-download-error", reportError);
    const subscriptions = [
      listen("xplode-download-request", ({ payload }) => { if (active) { setCandidate(payload); setOpen(true); setError(""); } }),
      listen("xplode-download-popup", ({ payload }) => { if (active) { setPopup(payload); setOpen(true); } }),
      listen("xplode-download-update", ({ payload }) => { if (active) setJobs((previous) => [payload, ...previous.filter((job) => job.id !== payload.id)]); }),
      listen("xplode-download-error", ({ payload }) => { if (active) { setError(String(payload)); setOpen(true); } }),
    ];
    refresh();
    invoke("download_location").then(setLocation).catch(() => {});
    return () => { active = false; window.removeEventListener("xplode-download-error", reportError); subscriptions.forEach((promise) => promise.then((unlisten) => unlisten()).catch(() => {})); };
  }, [refresh]);

  useEffect(() => {
    const updateTarget = () => setPortalTarget(document.querySelector(".store-header-actions"));
    updateTarget();
    const observer = new MutationObserver(updateTarget);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event) => { if (!menuRef.current?.contains(event.target)) setOpen(false); };
    const onKeyDown = (event) => { if (event.key === "Escape") { event.preventDefault(); setOpen(false); menuRef.current?.querySelector(".downloads-trigger")?.focus(); } };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  const start = async () => {
    setBusy(true); setError("");
    try {
      const job = await invoke("download_start", { url: candidate });
      if (job) { setJobs((previous) => previous.some((entry) => entry.id === job.id) ? previous : [job, ...previous]); setCandidate(null); }
    } catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };
  const openPopup = async () => {
    setBusy(true); setError("");
    try { await openDownloadPage(popup); setPopup(null); }
    catch (err) { setError(String(err)); }
    finally { setBusy(false); }
  };
  const cancel = async (id) => {
    try { await invoke("download_cancel", { id }); }
    catch (err) { setError(String(err)); }
  };
  const setPaused = async (id, paused) => {
    setError("");
    try { await invoke("download_set_paused", { id, paused }); }
    catch (err) { setError(String(err)); }
  };
  const clearRecent = async () => {
    setError("");
    try { const ids = new Set(await invoke("download_clear_recent")); setJobs((current) => current.filter((job) => !ids.has(job.id))); }
    catch (err) { setError(String(err)); }
  };
  const chooseLocation = async () => {
    setError("");
    try { const selected = await invoke("download_choose_location"); if (selected) setLocation(selected); }
    catch (err) { setError(String(err)); }
  };
  const activeJobs = jobs.filter(isActive);
  const inProgressJobs = jobs.filter(isInProgress);
  const pendingJobs = jobs.filter((job) => job.status === "awaiting_location");
  const pastJobs = jobs.filter((job) => ["complete", "failed", "cancelled"].includes(job.status));
  const rate = (key, multiplier) => {
    if (!activeJobs.length) return "0.0";
    const values = activeJobs.map((job) => job[key]).filter((value) => Number.isFinite(value));
    return values.length === activeJobs.length ? (values.reduce((sum, value) => sum + value, 0) * multiplier).toFixed(1) : "—";
  };

  if (!portalTarget) return null;
  return createPortal(<div className="downloads-menu-wrap" ref={menuRef}>
    <button type="button" className="store-round-button downloads-trigger" onClick={() => setOpen((value) => !value)} aria-label={activeJobs.length ? `Downloads, ${activeJobs.length} active` : "Downloads"} aria-expanded={open} aria-controls="desktop-downloads-menu" aria-haspopup="dialog">
      <ArrowDownToLine aria-hidden="true" />{activeJobs.length > 0 && <span className="downloads-active-dot" aria-hidden="true" />}
    </button>
    {open && <section id="desktop-downloads-menu" className="downloads-menu" role="dialog" aria-labelledby="downloads-title">
      <header className="downloads-menu-header"><h2 id="downloads-title">Downloads</h2><button type="button" className="downloads-menu-close" aria-label="Close downloads" onClick={() => setOpen(false)}><X size={18} /></button></header>
      <div className="downloads-menu-content">
        <div className="downloads-location"><div><span>Default download folder</span><strong title={location}>{location ? location.split(/[\\/]/).filter(Boolean).pop() || location : "Downloads"}</strong></div><button type="button" onClick={chooseLocation} aria-label="Choose default download folder">Change</button></div>
        <DownloadActivityGraph samples={samples} active={hasActiveJobs} />
        <div className="downloads-summary" aria-label="Download activity summary"><div><span>DOWNLOAD</span><strong>{rate("speedBps", 8 / 1000000)} <small>Mbps</small></strong></div><div title="Estimated from changes in the download file size"><span>DISK WRITE (EST.)</span><strong>{rate("diskBps", 1 / 1000000)} <small>MB/s</small></strong></div><div className="downloads-summary-status"><span>STATUS</span><strong><i className={activeJobs.length ? "is-active" : ""} />{activeJobs.length ? "Downloading" : pendingJobs.length ? "Choose a folder" : inProgressJobs.length ? "Paused" : "All caught up"}</strong></div></div>
        {candidate && <section className="downloads-notice" aria-label="Confirm download"><div><span className="downloads-notice-icon"><ArrowDownToLine size={18} /></span><div><h3>Save file from {hostOf(candidate)}?</h3><p>Choose where to save it. Some providers require a browser session.</p></div></div><div className="downloads-notice-actions"><button type="button" className="downloads-primary" disabled={busy} onClick={start}>Choose location</button><button type="button" className="downloads-secondary" disabled={busy} onClick={() => setCandidate(null)}>Dismiss</button></div></section>}
        {popup && <section className="downloads-notice" aria-label="Confirm provider page"><div><span className="downloads-notice-icon"><ArrowUpRight size={18} /></span><div><h3>{hostOf(popup)} wants to open another page</h3><p>Open it in a separate provider window?</p></div></div><div className="downloads-notice-actions"><button type="button" className="downloads-primary" disabled={busy} onClick={openPopup}>Open page</button><button type="button" className="downloads-secondary" disabled={busy} onClick={() => setPopup(null)}>Dismiss</button></div></section>}
        {error && <div className="downloads-error" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError("")}><X size={17} /></button></div>}
        <section className="downloads-menu-activity" aria-labelledby="downloads-activity-title"><div className="downloads-section-title"><h3 id="downloads-activity-title">Activity</h3></div>
        {!jobs.length ? <div className="downloads-empty"><span className="downloads-empty-icon"><ArrowDownToLine size={23} /></span><h3>No downloads yet</h3></div> : <div className="downloads-groups">
          {pendingJobs.length > 0 && <section><h3 className="downloads-group-title">WAITING FOR LOCATION</h3><div className="downloads-rows">{pendingJobs.map((job) => <DownloadRow key={job.id} job={job} onCancel={cancel} />)}</div></section>}
          {inProgressJobs.length > 0 && <section><h3 className="downloads-group-title">IN PROGRESS <span>{inProgressJobs.length}</span></h3><div className="downloads-rows">{inProgressJobs.map((job) => <DownloadRow key={job.id} job={job} onCancel={cancel} onPause={setPaused} />)}</div></section>}
          {pastJobs.length > 0 && <section><div className="downloads-group-heading"><h3 className="downloads-group-title">RECENT <span>{pastJobs.length}</span></h3><button type="button" className="downloads-clear" onClick={clearRecent}>Clear</button></div><div className="downloads-rows">{pastJobs.map((job) => <DownloadRow key={job.id} job={job} onCancel={cancel} />)}</div></section>}
        </div>}</section>
      </div>
    </section>}
  </div>, portalTarget);
}
