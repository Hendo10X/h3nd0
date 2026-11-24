mod access;
mod fs;
mod search;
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
            workspace::list_files,
            workspace::search_project,
            workspace::cancel_search,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start h3nd0");
}
