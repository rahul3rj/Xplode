//! Desktop-only provider windows and opt-in downloads. Never persist provider URLs.
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    net::{IpAddr, SocketAddr, ToSocketAddrs},
    path::PathBuf,
    sync::Mutex,
};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;
use tokio::{
    io::AsyncWriteExt,
    sync::{oneshot, watch},
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadJob {
    id: String,
    name: String,
    status: String,
    received: u64,
    total: Option<u64>,
    error: Option<String>,
    can_cancel: bool,
    can_pause: bool,
    speed_bps: Option<f64>,
    disk_bps: Option<f64>,
}
struct Entry {
    job: DownloadJob,
    cancel: watch::Sender<bool>,
    native_path: Option<PathBuf>,
    native_url: Option<String>,
    provider_label: Option<String>,
}

#[cfg(windows)]
thread_local! {
    static NATIVE_DOWNLOADS: std::cell::RefCell<HashMap<String, webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2DownloadOperation>> = std::cell::RefCell::new(HashMap::new());
    static PENDING_DOWNLOADS: std::cell::RefCell<HashMap<String, (webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2DownloadStartingEventArgs, webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Deferral)>> = std::cell::RefCell::new(HashMap::new());
}
#[derive(Default)]
pub struct DownloadManager {
    jobs: Mutex<HashMap<String, Entry>>,
    destination: Mutex<Option<PathBuf>>,
    ready_providers: Mutex<HashSet<String>>,
}

fn authorize(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Unavailable from this window.".into())
    }
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(a == 0
                || a == 10
                || a == 127
                || a >= 224
                || (a == 100 && (64..=127).contains(&b))
                || (a == 169 && b == 254)
                || (a == 172 && (16..=31).contains(&b))
                || (a == 192 && (b == 168 || (b == 0 && (c == 0 || c == 2))))
                || (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100)))
                || (a == 203 && b == 0 && c == 113))
        }
        IpAddr::V6(v) => {
            if let Some(v4) = v.to_ipv4_mapped() {
                return public_ip(IpAddr::V4(v4));
            }
            let s = v.segments();
            !(v.is_unspecified()
                || v.is_loopback()
                || v.is_multicast()
                || s[0] & 0xfe00 == 0xfc00
                || s[0] & 0xffc0 == 0xfe80
                || (s[0] == 0x2001 && s[1] == 0xdb8))
        }
    }
}
fn validate_url(url: &reqwest::Url) -> Result<(), String> {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port_or_known_default() != Some(443)
    {
        return Err("Only public HTTPS links on port 443 are supported.".into());
    }
    let host = url
        .host_str()
        .ok_or("Invalid link.")?
        .trim_matches(['[', ']'])
        .to_ascii_lowercase();
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host
            .parse::<IpAddr>()
            .map(|i| !public_ip(i))
            .unwrap_or(false)
    {
        return Err("Local or private addresses are not supported.".into());
    }
    Ok(())
}

async fn resolve(url: &reqwest::Url) -> Result<SocketAddr, String> {
    validate_url(url)?;
    let host = url
        .host_str()
        .ok_or("Invalid host.")?
        .trim_matches(['[', ']']);
    let addresses: Vec<_> = tokio::net::lookup_host((host, 443))
        .await
        .map_err(|_| "Could not resolve download host.")?
        .collect();
    if addresses.is_empty() || addresses.iter().any(|addr| !public_ip(addr.ip())) {
        return Err("The download host does not resolve to a public address.".into());
    }
    Ok(addresses[0])
}

// Navigation hooks are synchronous. Reject hosts that currently resolve to local
// networks; the browser still controls DNS for its own subresources.
fn public_navigation(url: &reqwest::Url) -> bool {
    if validate_url(url).is_err() {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let Ok(addresses) = (host.trim_matches(['[', ']']), 443).to_socket_addrs() else {
        return false;
    };
    let addresses: Vec<_> = addresses.collect();
    !addresses.is_empty() && addresses.iter().all(|address| public_ip(address.ip()))
}

#[tauri::command]
pub async fn download_open_page(
    app: tauri::AppHandle,
    window: WebviewWindow,
    url: String,
) -> Result<(), String> {
    authorize(&window)?;
    let url = reqwest::Url::parse(&url).map_err(|_| "Invalid provider link.")?;
    resolve(&url).await?;
    let label = format!("download-site-{}", uuid::Uuid::new_v4());
    let popup_app = app.clone();
    let popup_label = label.clone();
    let provider = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title("Xplode — download provider")
        .inner_size(1080.0, 720.0)
        .incognito(true)
        .on_navigation(public_navigation)
        .on_new_window(move |url, _| {
            if public_navigation(&url) {
                if let Some(provider) = popup_app.get_webview_window(&popup_label) {
                    if provider.navigate(url).is_err() {
                        let _ = popup_app.emit_to("main", "xplode-download-error", "Could not open that provider link.");
                    }
                }
            }
            NewWindowResponse::Deny
        })
        .on_download(|view, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    if !public_navigation(&url) {
                        let _ = view.app_handle().emit_to("main", "xplode-download-error", "This download link is not a public HTTPS address.");
                        return false;
                    }
                    let app = view.app_handle().clone();
                    let state = app.state::<DownloadManager>();
                    #[cfg(windows)]
                    if !state.ready_providers.lock().map(|ready| ready.contains(view.label())).unwrap_or(false) {
                        let _ = app.emit_to("main", "xplode-download-error", "The download controls are not ready. Please try again.");
                        return false;
                    }
                    let selected = state.destination.lock().ok().and_then(|path| path.clone());
                    let Ok(folder) = selected.map(Ok).unwrap_or_else(|| app.path().download_dir()) else {
                        let _ = app.emit_to("main", "xplode-download-error", "Could not find your Downloads folder.");
                        return false;
                    };
                    let id = uuid::Uuid::new_v4().to_string();
                    let suggested = destination.file_name().and_then(|name| name.to_str()).unwrap_or("download");
                    let filename = safe_download_name(suggested, &id);
                    let path = folder.join(&filename);
                    let (cancel, _receiver) = watch::channel(false);
                    let job = DownloadJob { id: id.clone(), name: filename, status: if cfg!(windows) { "awaiting_location" } else { "downloading" }.into(), received: 0, total: None, error: None, can_cancel: false, can_pause: false, speed_bps: None, disk_bps: None };
                    let state = app.state::<DownloadManager>();
                    let Ok(mut jobs) = state.jobs.lock() else { return false; };
                    jobs.insert(id.clone(), Entry { job: job.clone(), cancel, native_path: Some(path.clone()), native_url: Some(url.as_str().to_owned()), provider_label: Some(view.label().to_owned()) });
                    drop(jobs);
                    *destination = path.clone();
                    let _ = app.emit_to("main", "xplode-download-update", &job);
                    #[cfg(not(windows))]
                    tauri::async_runtime::spawn(monitor_native_download(app, id, path));
                    true
                }
                DownloadEvent::Finished { url, path, success } => {
                    finish_native_download(view.app_handle(), &url, path.as_deref(), success);
                    true
                }
                _ => true,
            }
        })
        .build()
        .map_err(|_| "Could not open the provider page.")?;
    #[cfg(windows)]
    register_windows_download_controls(&provider)?;
    Ok(())
}

#[tauri::command]
pub fn download_location(app: tauri::AppHandle, window: WebviewWindow, state: State<'_, DownloadManager>) -> Result<String, String> {
    authorize(&window)?;
    let selected = state.destination.lock().map_err(|_| "Download folder is unavailable.")?.clone();
    let path = selected.map(Ok).unwrap_or_else(|| app.path().download_dir()).map_err(|_| "Could not find your Downloads folder.")?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn download_choose_location(app: tauri::AppHandle, window: WebviewWindow, state: State<'_, DownloadManager>) -> Result<Option<String>, String> {
    authorize(&window)?;
    let (tx, rx) = oneshot::channel();
    app.dialog().file().set_title("Choose download folder").pick_folder(move |path| { let _ = tx.send(path); });
    let Some(path) = rx.await.map_err(|_| "The folder picker closed unexpectedly.")? else { return Ok(None); };
    let path = path.into_path().map_err(|_| "Please choose a local folder.")?;
    if !path.is_dir() { return Err("Please choose an existing folder.".into()); }
    *state.destination.lock().map_err(|_| "Download folder is unavailable.")? = Some(path.clone());
    Ok(Some(path.to_string_lossy().into_owned()))
}

fn safe_download_name(suggested: &str, id: &str) -> String {
    let filename: String = suggested.chars().filter(|c| !c.is_control() && !"/\\:*?\"<>|".contains(*c)).take(160).collect();
    let filename = filename.trim().trim_end_matches('.');
    let filename = if filename.is_empty() || filename == "." || filename == ".." { "download" } else { filename };
    format!("{}-{}", &id[..8], filename)
}

#[cfg(windows)]
fn register_windows_download_controls(provider: &WebviewWindow) -> Result<(), String> {
    use windows::core::{Interface, PWSTR};
    use webview2_com::{DownloadStartingEventHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2_4};
    let app = provider.app_handle().clone();
    let provider_label = provider.label().to_owned();
    provider.with_webview(move |webview| {
        let callback_app = app.clone();
        let setup: windows::core::Result<()> = (|| unsafe {
            let core = webview.controller().CoreWebView2()?;
            let core: ICoreWebView2_4 = core.cast()?;
            let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()); };
                let mut raw_path = PWSTR::null();
                args.ResultFilePath(&mut raw_path)?;
                let path = PathBuf::from(webview2_com::take_pwstr(raw_path));
                let operation = args.DownloadOperation()?;
                let state = callback_app.state::<DownloadManager>();
                if let Ok(mut jobs) = state.jobs.lock() {
                    if let Some(entry) = jobs.values_mut().find(|entry| entry.native_path.as_ref() == Some(&path) && entry.job.status == "awaiting_location") {
                        let id = entry.job.id.clone();
                        let deferral = args.GetDeferral()?;
                        PENDING_DOWNLOADS.with(|pending| { pending.borrow_mut().insert(id.clone(), (args.clone(), deferral)); });
                        NATIVE_DOWNLOADS.with(|downloads| { downloads.borrow_mut().insert(id.clone(), operation); });
                        let dialog_app = callback_app.clone();
                        let callback_handle = callback_app.clone();
                        let folder = path.parent().map(|p| p.to_path_buf());
                        let mut dialog = dialog_app.dialog().file().set_title("Choose where to save this download");
                        if let Some(folder) = folder { dialog = dialog.set_directory(folder); }
                        dialog.pick_folder(move |selected| {
                            let selected = selected.and_then(|path| path.into_path().ok());
                            let resume_app = callback_handle.clone();
                            let _ = callback_handle.run_on_main_thread(move || finish_download_choice(resume_app, id, selected));
                        });
                    }
                }
                Ok(())
            }));
            let mut token = 0;
            core.add_DownloadStarting(&handler, &mut token)?;
            if let Ok(mut ready) = app.state::<DownloadManager>().ready_providers.lock() { ready.insert(provider_label); }
            Ok(())
        })();
        if setup.is_err() { let _ = app.emit_to("main", "xplode-download-error", "Download cancellation is unavailable for this provider window."); }
    }).map_err(|_| "Could not set up provider download controls.".to_string())
}

#[cfg(windows)]
fn finish_download_choice(app: tauri::AppHandle, id: String, selected: Option<PathBuf>) {
    use windows::core::HSTRING;
    let pending = PENDING_DOWNLOADS.with(|pending| pending.borrow_mut().remove(&id));
    let Some((args, deferral)) = pending else { return; };
    let state = app.state::<DownloadManager>();
    let old_path = state.jobs.lock().ok().and_then(|jobs| jobs.get(&id).and_then(|entry| entry.native_path.clone()));
    let path = selected.filter(|folder| folder.is_dir()).and_then(|folder| old_path.as_ref().and_then(|path| path.file_name()).map(|name| folder.join(name)));
    let accepted = path.as_ref().filter(|path| !path.exists()).map(|path| unsafe { args.SetResultFilePath(&HSTRING::from(path.as_os_str())).is_ok() }).unwrap_or(false);
    if accepted {
        let path = path.unwrap();
        if let Ok(mut jobs) = state.jobs.lock() {
            if let Some(entry) = jobs.get_mut(&id) {
                entry.native_path = Some(path.clone());
                entry.job.status = "downloading".into();
                entry.job.can_cancel = true;
                entry.job.can_pause = true;
                let _ = app.emit_to("main", "xplode-download-update", &entry.job);
            }
        }
        let monitor_app = app.clone();
        let monitor_id = id.clone();
        tauri::async_runtime::spawn(monitor_native_download(monitor_app, monitor_id, path));
    } else {
        unsafe { let _ = args.SetCancel(true); }
        NATIVE_DOWNLOADS.with(|downloads| { downloads.borrow_mut().remove(&id); });
        emit(&app, &state, &id, |job| { job.status = "cancelled".into(); job.can_cancel = false; });
    }
    unsafe { let _ = deferral.Complete(); }
}

async fn monitor_native_download(app: tauri::AppHandle, id: String, path: PathBuf) {
    let mut last_received: Option<u64> = None;
    let mut last_size: Option<u64> = None;
    let mut last_sample = std::time::Instant::now();
    loop {
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        let status = app.state::<DownloadManager>().jobs.lock().ok().and_then(|jobs| jobs.get(&id).map(|entry| entry.job.status.clone()));
        if status.as_deref() == Some("paused") { last_received = None; last_size = None; last_sample = std::time::Instant::now(); continue; }
        if status.as_deref() != Some("downloading") { break; }
        let elapsed = last_sample.elapsed().as_secs_f64();
        last_sample = std::time::Instant::now();
        let disk = tokio::fs::metadata(&path).await.ok().map(|metadata| metadata.len());
        #[cfg(windows)]
        let network = sample_windows_download(&app, &id).await;
        #[cfg(not(windows))]
        let network: Option<(u64, Option<u64>)> = None;
        let speed = network.and_then(|(bytes, _)| last_received.map(|previous| bytes.saturating_sub(previous) as f64 / elapsed));
        let disk_speed = disk.and_then(|bytes| last_size.map(|previous| bytes.saturating_sub(previous) as f64 / elapsed));
        if let Some((bytes, _)) = network { last_received = Some(bytes); }
        last_size = disk;
        emit(&app, &app.state::<DownloadManager>(), &id, |job| {
            if let Some((bytes, total)) = network { job.received = bytes; job.total = total; }
            else if let Some(bytes) = disk { job.received = bytes; }
            job.speed_bps = speed;
            job.disk_bps = disk_speed;
        });
    }
}

#[cfg(windows)]
async fn sample_windows_download(app: &tauri::AppHandle, id: &str) -> Option<(u64, Option<u64>)> {
    let label = app.state::<DownloadManager>().jobs.lock().ok()?.get(id)?.provider_label.clone()?;
    let provider = app.get_webview_window(&label)?;
    let (tx, rx) = oneshot::channel();
    let id = id.to_owned();
    provider.with_webview(move |_| {
        let sample = NATIVE_DOWNLOADS.with(|downloads| {
            let downloads = downloads.borrow();
            let operation = downloads.get(&id)?;
            let mut received = 0i64;
            let mut total = 0i64;
            unsafe { operation.BytesReceived(&mut received).ok()?; }
            let total = if unsafe { operation.TotalBytesToReceive(&mut total) }.is_ok() && total > 0 { Some(total as u64) } else { None };
            Some((received.max(0) as u64, total))
        });
        let _ = tx.send(sample);
    }).ok()?;
    rx.await.ok().flatten()
}

fn finish_native_download(app: &tauri::AppHandle, url: &reqwest::Url, path: Option<&std::path::Path>, success: bool) {
    let state = app.state::<DownloadManager>();
    let Ok(mut jobs) = state.jobs.lock() else { return; };
    let entry = jobs.values_mut().find(|entry| entry.job.status == "downloading" && entry.native_path.is_some() && match path {
        Some(path) => entry.native_path.as_deref() == Some(path),
        None => entry.native_url.as_deref() == Some(url.as_str()),
    });
    if let Some(entry) = entry {
        #[cfg(windows)]
        NATIVE_DOWNLOADS.with(|downloads| { downloads.borrow_mut().remove(&entry.job.id); });
        if let Some(size) = entry.native_path.as_ref().and_then(|path| std::fs::metadata(path).ok()).map(|metadata| metadata.len()) { entry.job.received = size; }
        entry.job.status = if success { "complete" } else { "failed" }.into();
        if !success { entry.job.error = Some("The provider download did not finish.".into()); }
        entry.native_url = None;
        let _ = app.emit_to("main", "xplode-download-update", &entry.job);
    }
}

fn emit(
    app: &tauri::AppHandle,
    state: &DownloadManager,
    id: &str,
    update: impl FnOnce(&mut DownloadJob),
) {
    if let Ok(mut jobs) = state.jobs.lock() {
        if let Some(entry) = jobs.get_mut(id) {
            update(&mut entry.job);
            let _ = app.emit_to("main", "xplode-download-update", &entry.job);
        }
    }
}

#[tauri::command]
pub fn download_list(
    window: WebviewWindow,
    state: State<'_, DownloadManager>,
) -> Result<Vec<DownloadJob>, String> {
    authorize(&window)?;
    let jobs = state
        .jobs
        .lock()
        .map_err(|_| "Downloads are unavailable.")?;
    Ok(jobs.values().map(|entry| entry.job.clone()).collect())
}

#[tauri::command]
pub fn download_clear_recent(window: WebviewWindow, state: State<'_, DownloadManager>) -> Result<Vec<String>, String> {
    authorize(&window)?;
    let mut jobs = state.jobs.lock().map_err(|_| "Downloads are unavailable.")?;
    let ids: Vec<String> = jobs.iter().filter(|(_, entry)| matches!(entry.job.status.as_str(), "complete" | "failed" | "cancelled")).map(|(id, _)| id.clone()).collect();
    for id in &ids { jobs.remove(id); }
    Ok(ids)
}

#[tauri::command]
pub async fn download_set_paused(app: tauri::AppHandle, window: WebviewWindow, state: State<'_, DownloadManager>, id: String, paused: bool) -> Result<(), String> {
    authorize(&window)?;
    let label = {
        let jobs = state.jobs.lock().map_err(|_| "Downloads are unavailable.")?;
        let entry = jobs.get(&id).ok_or("Download not found.")?;
        if !entry.job.can_pause || entry.job.status != if paused { "downloading" } else { "paused" } { return Err("This download cannot be paused or resumed right now.".into()); }
        entry.provider_label.clone().ok_or("The provider window is unavailable.")?
    };
    #[cfg(windows)]
    {
        let provider = app.get_webview_window(&label).ok_or("The provider window has closed.")?;
        let (tx, rx) = oneshot::channel();
        let app_for_callback = app.clone();
        provider.with_webview(move |_| {
            let operation = NATIVE_DOWNLOADS.with(|downloads| downloads.borrow().get(&id).cloned());
            let result: Result<(), String> = (|| {
                let operation = operation.ok_or("Download has already ended.")?;
                if paused {
                    emit(&app_for_callback, &app_for_callback.state::<DownloadManager>(), &id, |job| { job.status = "paused".into(); job.speed_bps = None; job.disk_bps = None; });
                    if unsafe { operation.Pause() }.is_err() {
                        emit(&app_for_callback, &app_for_callback.state::<DownloadManager>(), &id, |job| job.status = "downloading".into());
                        return Err("Could not pause this download.".into());
                    }
                } else {
                    let mut can_resume = windows::core::BOOL::default();
                    unsafe { operation.CanResume(&mut can_resume) }.map_err(|_| "Could not check whether this download can resume.")?;
                    if !can_resume.as_bool() { return Err("This provider does not allow this download to resume.".into()); }
                    unsafe { operation.Resume() }.map_err(|_| "Could not resume this download.")?;
                    emit(&app_for_callback, &app_for_callback.state::<DownloadManager>(), &id, |job| job.status = "downloading".into());
                }
                Ok(())
            })();
            let _ = tx.send(result);
        }).map_err(|_| "Could not reach the provider window.")?;
        rx.await.map_err(|_| "Could not reach the provider window.")?
    }
    #[cfg(not(windows))]
    { let _ = (app, label, id, paused); Err("Pausing provider downloads is not supported on this platform yet.".into()) }
}

#[tauri::command]
pub async fn download_cancel(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, DownloadManager>,
    id: String,
) -> Result<(), String> {
    authorize(&window)?;
    let provider_label = {
        let jobs = state.jobs.lock().map_err(|_| "Downloads are unavailable.")?;
        let entry = jobs.get(&id).ok_or("Download not found.")?;
        if !entry.job.can_cancel { return Err("This provider download cannot be cancelled from Xplode.".into()); }
        if entry.native_path.is_none() {
            return entry.cancel.send(true).map_err(|_| "Download has already ended.".to_string());
        }
        entry.provider_label.clone().ok_or("The provider window is unavailable.")?
    };
    #[cfg(windows)]
    {
        let provider = app.get_webview_window(&provider_label).ok_or("The provider window has closed.")?;
        let (tx, rx) = oneshot::channel();
        let download_id = id.clone();
        provider.with_webview(move |_| {
            let operation = NATIVE_DOWNLOADS.with(|downloads| downloads.borrow_mut().remove(&download_id));
            let result = operation.ok_or("Download has already ended.").and_then(|operation| unsafe { operation.Cancel().map_err(|_| "Could not cancel this download.") });
            let _ = tx.send(result);
        }).map_err(|_| "Could not reach the provider window.")?;
        rx.await.map_err(|_| "Could not reach the provider window.")??;
        emit(&app, &state, &id, |job| { job.status = "cancelled".into(); job.error = None; job.can_cancel = false; });
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = (app, provider_label); Err("Cancelling provider downloads is not supported on this platform yet.".into()) }
}

#[tauri::command]
pub async fn download_start(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, DownloadManager>,
    url: String,
) -> Result<Option<DownloadJob>, String> {
    authorize(&window)?;
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Invalid download link.")?;
    resolve(&parsed).await?;
    let suggested = parsed
        .path_segments()
        .and_then(|mut parts| parts.next_back())
        .filter(|n| !n.is_empty())
        .unwrap_or("download");
    let suggested: String = suggested
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || "-_.".contains(*c))
        .take(100)
        .collect();
    let suggested = if suggested.is_empty() || suggested == "." || suggested == ".." {
        "download"
    } else {
        &suggested
    };
    let (tx, rx) = oneshot::channel();
    app.dialog()
        .file()
        .set_title("Save download")
        .set_file_name(suggested)
        .save_file(move |path| {
            let _ = tx.send(path);
        });
    let path = match rx
        .await
        .map_err(|_| "The save dialog closed unexpectedly.")?
    {
        Some(path) => path
            .into_path()
            .map_err(|_| "Please choose a local file.")?,
        None => return Ok(None),
    };
    let file = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .await
        .map_err(|_| {
            "Could not create that file. Choose a new name; existing files are not overwritten."
        })?;
    let id = uuid::Uuid::new_v4().to_string();
    let (cancel, cancel_rx) = watch::channel(false);
    let job = DownloadJob {
        id: id.clone(),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        status: "starting".into(),
        received: 0,
        total: None,
        error: None,
        can_cancel: true,
        can_pause: false,
        speed_bps: None,
        disk_bps: None,
    };
    state
        .jobs
        .lock()
        .map_err(|_| "Downloads are unavailable.")?
        .insert(
            id.clone(),
            Entry {
                job: job.clone(),
                cancel,
                native_path: None,
                native_url: None,
                provider_label: None,
            },
        );
    tauri::async_runtime::spawn(async move {
        run_download(app, id, parsed, path, file, cancel_rx).await;
    });
    Ok(Some(job))
}

async fn run_download(
    app: tauri::AppHandle,
    id: String,
    mut url: reqwest::Url,
    path: PathBuf,
    mut file: tokio::fs::File,
    mut cancel: watch::Receiver<bool>,
) {
    let result: Result<(), String> = async {
        let mut response = None;
        for _ in 0..8 {
            if *cancel.borrow() { return Err("cancelled".into()); }
            let addr = resolve(&url).await?;
            let host = url.host_str().ok_or("Invalid host.")?.trim_matches(['[', ']']);
            let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).resolve(host, addr)
                .connect_timeout(std::time::Duration::from_secs(20)).build().map_err(|_| "Could not start download.")?;
            let request = client.get(url.clone()).send();
            let r = tokio::select! { _ = cancel.changed() => return Err("cancelled".into()), r = request => r.map_err(|_| "Could not connect to the download host.")? };
            if r.status().is_redirection() {
                let location = r.headers().get(reqwest::header::LOCATION).and_then(|h| h.to_str().ok()).ok_or("Invalid download redirect.")?;
                url = url.join(location).map_err(|_| "Invalid download redirect.")?;
                continue;
            }
            if !r.status().is_success() { return Err("The host refused this download. It may require a browser session.".into()); }
            if r.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).map(|v| v.to_ascii_lowercase().starts_with("text/html")).unwrap_or(false) {
                return Err("The host returned a web page instead of a file. It may require a browser session.".into());
            }
            response = Some(r); break;
        }
        let mut response = response.ok_or("Too many redirects.")?;
        emit(&app, &app.state::<DownloadManager>(), &id, |j| { j.status = "downloading".into(); j.total = response.content_length(); });
        let mut received = 0u64;
        let mut last_update = std::time::Instant::now();
        loop {
            let next = tokio::select! { _ = cancel.changed() => return Err("cancelled".into()), chunk = response.chunk() => chunk.map_err(|_| "The download was interrupted.")? };
            match next { Some(bytes) => {
                file.write_all(&bytes).await.map_err(|_| "Could not write the download.")?;
                received += bytes.len() as u64;
                if last_update.elapsed().as_millis() >= 250 { emit(&app, &app.state::<DownloadManager>(), &id, |j| j.received = received); last_update = std::time::Instant::now(); }
            }, None => break }
        }
        file.flush().await.map_err(|_| "Could not finish saving the file.")?;
        emit(&app, &app.state::<DownloadManager>(), &id, |j| { j.received = received; j.status = "complete".into(); });
        Ok(())
    }.await;
    drop(file);
    if let Err(error) = result {
        let _ = tokio::fs::remove_file(path).await;
        emit(&app, &app.state::<DownloadManager>(), &id, |j| {
            j.status = if error == "cancelled" {
                "cancelled"
            } else {
                "failed"
            }
            .into();
            if error != "cancelled" {
                j.error = Some(error);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_download_names_are_safe_and_unique() {
        let first = safe_download_name("../a:b?.zip", "12345678-abcd");
        assert_eq!(first, "12345678-..ab.zip");
        assert_ne!(first, safe_download_name("../a:b?.zip", "87654321-abcd"));
        assert_eq!(safe_download_name(".", "12345678-abcd"), "12345678-download");
        assert_eq!(PathBuf::from(first).components().count(), 1);
    }
    #[test]
    fn blocks_private_addresses_and_credentials() {
        for url in [
            "https://127.0.0.1/file",
            "https://192.168.1.1/file",
            "https://[::1]/file",
            "https://localhost/file",
            "https://user@example.com/file",
            "http://example.com/file",
        ] {
            assert!(
                validate_url(&reqwest::Url::parse(url).unwrap()).is_err(),
                "{url}"
            );
        }
        assert!(validate_url(&reqwest::Url::parse("https://example.com/file").unwrap()).is_ok());
        assert!(!public_ip(IpAddr::V4(std::net::Ipv4Addr::new(10, 1, 2, 3))));
    }
}
