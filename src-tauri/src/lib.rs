mod fs;

/// Builds and runs the app. Every IPC command the webview can call is registered here.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![fs::read_text_file])
        .run(tauri::generate_context!())
        .expect("failed to start h3nd0");
}
