mod access;
mod fs;
mod workspace;

#[cfg(test)]
mod test_util;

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
