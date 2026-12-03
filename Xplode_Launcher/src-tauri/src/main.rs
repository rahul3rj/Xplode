#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop_auth;
mod download_manager;
mod game_launch;
mod console_artwork;

#[tauri::command]
fn quit_launcher(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    if window.label() != "main" { return Err("This action is unavailable in this window.".into()); }
    app.exit(0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(download_manager::DownloadManager::default())
        .manage(game_launch::GameProcesses::default())
        .invoke_handler(tauri::generate_handler![
            quit_launcher,
            console_artwork::console_cached_artwork,
            game_launch::select_game_executable,
            game_launch::select_steam_game,
            game_launch::launch_steam_game,
            game_launch::get_game_executable,
            game_launch::list_game_installations,
            game_launch::remove_game_executable,
            game_launch::launch_game_executable,
            game_launch::get_game_process_status,
            game_launch::stop_game_executable,
            download_manager::download_open_page,
            download_manager::download_start,
            download_manager::download_cancel,
            download_manager::download_set_paused,
            download_manager::download_clear_recent,
            download_manager::download_list,
            download_manager::download_location,
            download_manager::download_choose_location,
            desktop_auth::open_google_login,
        ])
        .run(tauri::generate_context!())
        .expect("could not start Xplode Launcher");
}
