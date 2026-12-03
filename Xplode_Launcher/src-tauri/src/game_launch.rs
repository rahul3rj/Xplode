//! Device-local, user-selected executable mappings and launching.
//!
//! A caller cannot submit an executable path to the launch command: paths enter
//! the mapping only through the native file picker and remain on this device.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

fn authorize(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Unavailable from this window.".into())
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct StoredExecutable {
    #[serde(default)]
    source: GameSource,
    #[serde(default)]
    path: Option<PathBuf>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum GameSource {
    #[default]
    File,
    Steam,
}

#[derive(Debug, Serialize)]
pub struct GameExecutable {
    path: Option<String>,
    available: bool,
    source: GameSource,
}

struct RunningGame {
    run_id: String,
    child: Child,
}

#[derive(Default, Clone)]
pub struct GameProcesses {
    running: Arc<Mutex<HashMap<(String, String), RunningGame>>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GameProcessEvent {
    user_id: String,
    game_id: String,
    run_id: String,
    running: bool,
}

impl GameProcesses {
    fn start(
        &self,
        user_id: &str,
        game_id: &str,
        command: &mut Command,
    ) -> Result<(u32, String), String> {
        validate_ids(user_id, game_id)?;
        let key = (user_id.to_ascii_lowercase(), game_id.to_owned());
        let mut games = self
            .running
            .lock()
            .map_err(|_| "Game controls are unavailable.")?;
        if games.contains_key(&key) {
            return Err("This game is already running.".into());
        }
        let child = command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Could not start the selected game: {error}"))?;
        let pid = child.id();
        let run_id = uuid::Uuid::new_v4().to_string();
        games.insert(
            key,
            RunningGame {
                run_id: run_id.clone(),
                child,
            },
        );
        Ok((pid, run_id))
    }

    fn is_running(&self, user_id: &str, game_id: &str) -> Result<bool, String> {
        validate_ids(user_id, game_id)?;
        let games = self
            .running
            .lock()
            .map_err(|_| "Game controls are unavailable.")?;
        Ok(games.contains_key(&(user_id.to_ascii_lowercase(), game_id.to_owned())))
    }

    fn stop(&self, user_id: &str, game_id: &str) -> Result<bool, String> {
        validate_ids(user_id, game_id)?;
        let mut games = self
            .running
            .lock()
            .map_err(|_| "Game controls are unavailable.")?;
        let Some(game) = games.get_mut(&(user_id.to_ascii_lowercase(), game_id.to_owned())) else {
            return Ok(false);
        };
        if game
            .child
            .try_wait()
            .map_err(|_| "Could not check the game process.")?
            .is_some()
        {
            return Ok(false);
        }
        game.child.kill().map_err(|_| "Could not stop the game.")?;
        Ok(true)
    }

    fn reap_if_exited(&self, user_id: &str, game_id: &str, run_id: &str) -> Result<bool, String> {
        let mut games = self
            .running
            .lock()
            .map_err(|_| "Game controls are unavailable.")?;
        let key = (user_id.to_ascii_lowercase(), game_id.to_owned());
        let Some(game) = games.get_mut(&key) else {
            return Ok(false);
        };
        if game.run_id != run_id {
            return Ok(false);
        }
        if game
            .child
            .try_wait()
            .map_err(|_| "Could not check the game process.")?
            .is_none()
        {
            return Ok(false);
        }
        games.remove(&key);
        Ok(true)
    }
}

fn validate_user(user_id: &str) -> Result<(), String> {
    if user_id.len() != 24 || !user_id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Sign in before selecting a game executable.".into());
    }
    Ok(())
}

fn validate_ids(user_id: &str, game_id: &str) -> Result<(), String> {
    validate_user(user_id)?;
    if game_id.is_empty()
        || game_id.len() > 10
        || !game_id.bytes().all(|c| c.is_ascii_digit())
        || game_id.starts_with('0')
    {
        return Err("Invalid game ID.".into());
    }
    Ok(())
}

fn mapping_path(data_dir: &Path, user_id: &str, game_id: &str) -> Result<PathBuf, String> {
    validate_ids(user_id, game_id)?;
    Ok(data_dir
        .join("game-executables")
        .join(user_id.to_ascii_lowercase())
        .join(format!("{game_id}.json")))
}

fn check_executable(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("Choose an absolute path to a game executable.".into());
    }
    let metadata = fs::metadata(path)
        .map_err(|_| "The selected game file is missing or unavailable.".to_owned())?;
    if !metadata.is_file() {
        return Err("Select a game file, not a folder.".into());
    }
    #[cfg(target_os = "windows")]
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
    {
        return Err("Select a Windows .exe game file.".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o111 == 0 {
            return Err(
                "The selected file is not executable. Choose a native executable or AppImage."
                    .into(),
            );
        }
    }
    Ok(())
}

fn read_mapping(
    data_dir: &Path,
    user_id: &str,
    game_id: &str,
) -> Result<Option<StoredExecutable>, String> {
    let file = mapping_path(data_dir, user_id, game_id)?;
    match fs::read(&file) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|_| "The saved game location could not be read. Select it again.".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("Could not read the saved game location.".into()),
    }
}

fn save_mapping(data_dir: &Path, user_id: &str, game_id: &str, path: &Path) -> Result<(), String> {
    check_executable(path)?;
    // JSON cannot losslessly represent a non-UTF-8 Unix path.
    if path.to_str().is_none() {
        return Err("Choose a file with a valid Unicode path.".into());
    }
    save_selection(
        data_dir,
        user_id,
        game_id,
        &StoredExecutable {
            source: GameSource::File,
            path: Some(path.to_path_buf()),
        },
    )
}

fn save_selection(
    data_dir: &Path,
    user_id: &str,
    game_id: &str,
    selection: &StoredExecutable,
) -> Result<(), String> {
    let destination = mapping_path(data_dir, user_id, game_id)?;
    let directory = destination
        .parent()
        .ok_or("Could not save the game location.")?;
    fs::create_dir_all(directory).map_err(|_| "Could not create local library storage.")?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "System clock error.")?
        .as_nanos();
    let temporary = directory.join(format!(".{game_id}-{}-{nonce}.tmp", std::process::id()));
    let bytes = serde_json::to_vec(selection).map_err(|_| "Could not save the game location.")?;
    let result = (|| -> Result<(), std::io::Error> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, &destination)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
        return Err("Could not save the game location.".into());
    }
    Ok(())
}

fn data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map_err(|_| "Could not access local library storage.".into())
}

fn describe_mapping(stored: StoredExecutable) -> GameExecutable {
    GameExecutable {
        available: match stored.source {
            GameSource::Steam => true,
            GameSource::File => stored
                .path
                .as_deref()
                .is_some_and(|path| check_executable(path).is_ok()),
        },
        path: stored.path.map(|path| path.to_string_lossy().into_owned()),
        source: stored.source,
    }
}

#[tauri::command]
pub async fn select_game_executable(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    user_id: String,
    game_id: String,
) -> Result<Option<GameExecutable>, String> {
    authorize(&window)?;
    validate_ids(&user_id, &game_id)?;
    let picker = app.dialog().file().set_title("Select your game executable");
    #[cfg(target_os = "windows")]
    let picker = picker.add_filter("Windows executable", &["exe"]);
    let Some(file) = picker.blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|_| "Choose a local game file.")?;
    save_mapping(&data_dir(&app)?, &user_id, &game_id, &path)?;
    Ok(Some(describe_mapping(StoredExecutable {
        source: GameSource::File,
        path: Some(path),
    })))
}

#[tauri::command]
pub fn select_steam_game(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    processes: State<'_, GameProcesses>,
    user_id: String,
    game_id: String,
) -> Result<GameExecutable, String> {
    authorize(&window)?;
    validate_ids(&user_id, &game_id)?;
    if processes.is_running(&user_id, &game_id)? {
        return Err("Close the game before changing how it launches.".into());
    }
    let selection = StoredExecutable {
        source: GameSource::Steam,
        path: None,
    };
    save_selection(&data_dir(&app)?, &user_id, &game_id, &selection)?;
    Ok(describe_mapping(selection))
}

fn steam_url(user_id: &str, game_id: &str) -> Result<String, String> {
    validate_ids(user_id, game_id)?;
    Ok(format!("steam://run/{game_id}"))
}

#[cfg(windows)]
fn open_steam_url(url: &str) -> Result<(), String> {
    use std::{os::windows::ffi::OsStrExt, ptr};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let uri: Vec<u16> = std::ffi::OsStr::new(url)
        .encode_wide()
        .chain(Some(0))
        .collect();
    // The URL is constructed from a validated numeric Steam app ID only.
    let result = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            ptr::null(),
            uri.as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if (result as isize) <= 32 {
        return Err("Could not open Steam. Make sure Steam is installed and try again.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn open_steam_url(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(not(target_os = "macos"))]
    let program = "xdg-open";
    let mut child = Command::new(program)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Could not open Steam. Make sure Steam is installed and try again.")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub fn launch_steam_game(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    processes: State<'_, GameProcesses>,
    user_id: String,
    game_id: String,
) -> Result<(), String> {
    authorize(&window)?;
    let url = steam_url(&user_id, &game_id)?;
    if processes.is_running(&user_id, &game_id)? {
        return Err("This game is already running from a selected file.".into());
    }
    let stored = read_mapping(&data_dir(&app)?, &user_id, &game_id)?
        .ok_or("Choose how to launch this game first.")?;
    if stored.source != GameSource::Steam {
        return Err("This game is not set up to open with Steam.".into());
    }
    open_steam_url(&url)
}

#[tauri::command]
pub async fn list_game_installations(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    user_id: String,
) -> Result<HashMap<String, bool>, String> {
    authorize(&window)?;
    let directory = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || installed_mappings(&directory, &user_id))
        .await.map_err(|_| "Could not read installed games.".to_string())?
}

fn installed_mappings(root: &Path, user_id: &str) -> Result<HashMap<String, bool>, String> {
    validate_user(user_id)?;
    let mut games = HashMap::new();
    let entries = match fs::read_dir(root.join("game-executables").join(user_id.to_ascii_lowercase())) {
        Ok(entries) => entries,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(games),
        Err(_) => return Err("Could not read installed games.".into()),
    };
    for entry in entries {
        let path = entry.map_err(|_| "Could not read installed games.")?.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") { continue; }
        let Some(id) = path.file_stem().and_then(|name| name.to_str()) else { continue };
        if validate_ids(user_id, id).is_err() { continue; }
        if let Some(mapping) = read_mapping(root, user_id, id)? {
            games.insert(id.to_owned(), describe_mapping(mapping).available);
        }
    }
    Ok(games)
}

#[tauri::command]
pub fn get_game_executable(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    user_id: String,
    game_id: String,
) -> Result<Option<GameExecutable>, String> {
    authorize(&window)?;
    Ok(read_mapping(&data_dir(&app)?, &user_id, &game_id)?.map(describe_mapping))
}

#[tauri::command]
pub fn remove_game_executable(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    user_id: String,
    game_id: String,
) -> Result<(), String> {
    authorize(&window)?;
    let path = mapping_path(&data_dir(&app)?, &user_id, &game_id)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("Could not remove the saved game location.".into()),
    }
}

#[tauri::command]
pub fn launch_game_executable(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    processes: State<'_, GameProcesses>,
    user_id: String,
    game_id: String,
) -> Result<u32, String> {
    authorize(&window)?;
    let stored = read_mapping(&data_dir(&app)?, &user_id, &game_id)?
        .ok_or("Select a game executable first.")?;
    if stored.source != GameSource::File {
        return Err("This game is set up to open with Steam.".into());
    }
    let path = stored
        .path
        .as_deref()
        .ok_or("Select a game executable first.")?;
    check_executable(path)?;
    let mut command = Command::new(path);
    if let Some(parent) = path.parent() {
        command.current_dir(parent);
    }
    let (id, run_id) = processes.start(&user_id, &game_id, &mut command)?;
    let user_id = user_id.to_ascii_lowercase();
    let event = GameProcessEvent {
        user_id: user_id.clone(),
        game_id: game_id.clone(),
        run_id: run_id.clone(),
        running: true,
    };
    let _ = app.emit_to("main", "xplode-game-process", &event);
    let processes = processes.inner().clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        match processes.reap_if_exited(&user_id, &game_id, &run_id) {
            Ok(true) => {
                let _ = app.emit_to(
                    "main",
                    "xplode-game-process",
                    GameProcessEvent {
                        running: false,
                        ..event
                    },
                );
                break;
            }
            Ok(false) => {}
            Err(_) => break,
        }
    });
    Ok(id)
}

#[tauri::command]
pub fn get_game_process_status(
    window: tauri::WebviewWindow,
    processes: State<'_, GameProcesses>,
    user_id: String,
    game_id: String,
) -> Result<bool, String> {
    authorize(&window)?;
    processes.is_running(&user_id, &game_id)
}

#[tauri::command]
pub fn stop_game_executable(
    window: tauri::WebviewWindow,
    processes: State<'_, GameProcesses>,
    user_id: String,
    game_id: String,
) -> Result<bool, String> {
    authorize(&window)?;
    processes.stop(&user_id, &game_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    const USER: &str = "0123456789abcdef01234567";

    #[test]
    fn steam_links_use_only_validated_game_ids() {
        assert_eq!(steam_url(USER, "123").unwrap(), "steam://run/123");
        assert!(steam_url(USER, "123/../../openurl").is_err());
        assert!(steam_url(USER, "0").is_err());
        assert!(steam_url("invalid", "123").is_err());
    }

    #[test]
    fn existing_file_mappings_remain_compatible() {
        let old: StoredExecutable =
            serde_json::from_str(r#"{"path":"C:/Games/game.exe"}"#).unwrap();
        assert_eq!(old.source, GameSource::File);
        assert_eq!(old.path, Some(PathBuf::from("C:/Games/game.exe")));
    }

    #[test]
    fn steam_launch_selection_is_saved_without_a_file_path() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("xplode-steam-test-{}-{nonce}", std::process::id()));
        let selection = StoredExecutable {
            source: GameSource::Steam,
            path: None,
        };
        save_selection(&dir, USER, "123", &selection).unwrap();
        let saved = read_mapping(&dir, USER, "123").unwrap().unwrap();
        assert_eq!(saved.source, GameSource::Steam);
        assert!(saved.path.is_none());
        let description = describe_mapping(saved);
        assert_eq!(description.source, GameSource::Steam);
        assert!(description.available);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn launched_process_is_tracked_stopped_and_reaped() {
        #[cfg(windows)]
        let mut command = {
            let mut c = Command::new("powershell.exe");
            c.args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Start-Sleep -Seconds 20",
            ]);
            c
        };
        #[cfg(unix)]
        let mut command = {
            let mut c = Command::new("sleep");
            c.arg("20");
            c
        };
        let processes = GameProcesses::default();
        let (_, run_id) = processes.start(USER, "123", &mut command).unwrap();
        assert!(processes.is_running(USER, "123").unwrap());
        assert!(!processes.is_running(USER, "124").unwrap());
        assert!(processes.start(USER, "123", &mut command).is_err());
        assert!(!processes.stop(USER, "124").unwrap());
        assert!(processes.stop(USER, "123").unwrap());
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !processes.reap_if_exited(USER, "123", &run_id).unwrap() {
            assert!(
                std::time::Instant::now() < deadline,
                "stopped process was not reaped"
            );
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(!processes.is_running(USER, "123").unwrap());
        assert!(!processes.stop(USER, "123").unwrap());
    }

    #[test]
    fn naturally_exited_process_is_reaped() {
        #[cfg(windows)]
        let mut command = Command::new("cmd.exe");
        #[cfg(windows)]
        command.args(["/C", "exit", "0"]);
        #[cfg(unix)]
        let mut command = Command::new("true");
        let processes = GameProcesses::default();
        let (_, run_id) = processes.start(USER, "456", &mut command).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !processes.reap_if_exited(USER, "456", &run_id).unwrap() {
            assert!(
                std::time::Instant::now() < deadline,
                "game exit was not detected"
            );
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(!processes.is_running(USER, "456").unwrap());
    }

    #[test]
    fn mapping_is_scoped_to_valid_user_and_game_ids() {
        assert!(mapping_path(Path::new("local"), USER, "1245620")
            .unwrap()
            .ends_with("game-executables/0123456789abcdef01234567/1245620.json"));
        assert!(mapping_path(Path::new("local"), "../../evil", "123").is_err());
        assert!(mapping_path(Path::new("local"), USER, "../123").is_err());
        assert!(mapping_path(Path::new("local"), USER, "0").is_err());
    }

    #[test]
    fn missing_and_relative_files_are_not_launchable() {
        assert!(check_executable(Path::new("relative.exe")).is_err());
        assert!(read_mapping(
            &std::env::temp_dir().join("xplode-no-such-test-dir"),
            USER,
            "123"
        )
        .unwrap()
        .is_none());
    }

    #[test]
    fn saved_locations_can_be_replaced_without_affecting_the_files() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "xplode-game-launch-test-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        let first = dir.join("first.exe");
        let second = dir.join("second.exe");
        fs::write(&first, b"test").unwrap();
        fs::write(&second, b"test").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&first, fs::Permissions::from_mode(0o700)).unwrap();
            fs::set_permissions(&second, fs::Permissions::from_mode(0o700)).unwrap();
        }
        save_mapping(&dir, USER, "123", &first).unwrap();
        save_mapping(&dir, USER, "123", &second).unwrap();
        save_selection(&dir, USER, "456", &StoredExecutable { source: GameSource::Steam, path: None }).unwrap();
        assert_eq!(installed_mappings(&dir, USER).unwrap(), HashMap::from([
            ("123".to_string(), true), ("456".to_string(), true),
        ]));
        assert_eq!(
            read_mapping(&dir, USER, "123").unwrap().unwrap().path,
            Some(second.clone())
        );
        fs::remove_file(mapping_path(&dir, USER, "123").unwrap()).unwrap();
        assert!(first.exists() && second.exists());
        assert!(!installed_mappings(&dir, USER).unwrap().contains_key("123"));
        save_mapping(&dir, USER, "123", &second).unwrap();
        fs::remove_file(&second).unwrap();
        assert_eq!(installed_mappings(&dir, USER).unwrap().get("123"), Some(&false));
        fs::remove_dir_all(dir).unwrap();
    }
}
