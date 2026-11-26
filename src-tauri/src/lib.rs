mod access;
mod agents;
mod fs;
mod insights;
mod lsp;
mod recent;
mod search;
mod secrets;
mod startup;
mod terminal;
mod trust;
mod workspace;

#[cfg(test)]
mod test_util;

pub fn run() {
    startup::mark_start();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(workspace::AppState::default())
        .setup(|app| {
            use tauri::Manager;
            let dir = app.path().app_config_dir()?;
            app.state::<workspace::AppState>().load_config(&dir);
            startup::mark_setup();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            workspace::pick_workspace,
            workspace::recent_folders,
            workspace::close_workspace,
            workspace::open_recent_folder,
            workspace::load_ui_state,
            workspace::save_ui_state,
            workspace::pick_file,
            workspace::read_text_file,
            workspace::list_dir,
            workspace::write_text_file,
            workspace::create_entry,
            workspace::rename_entry,
            workspace::trash_entry,
            workspace::move_entry,
            workspace::list_files,
            workspace::project_insights,
            workspace::search_project,
            workspace::cancel_search,
            workspace::terminal_spawn,
            workspace::terminal_write,
            workspace::terminal_resize,
            workspace::terminal_kill,
            workspace::lsp_start,
            workspace::lsp_send,
            workspace::lsp_stop,
            workspace::agent_start,
            workspace::available_agents,
            startup::startup_ready,
            workspace::secret_status,
            workspace::secret_set,
            workspace::secret_clear,
            workspace::load_settings,
            workspace::save_settings,
            workspace::agent_send,
            workspace::agent_stop,
            workspace::trust_workspace,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start h3nd0");
}
