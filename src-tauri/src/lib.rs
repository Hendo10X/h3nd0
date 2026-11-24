mod access;
mod fs;
mod workspace;

#[cfg(test)]
mod test_util;

/// Builds and runs the app. Every IPC command the webview can call is registered here.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(workspace::AppState::default())
        .invoke_handler(tauri::generate_handler![
            workspace::pick_workspace,
            workspace::pick_file,
            workspace::read_text_file,
            workspace::list_dir,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start h3nd0");
}
