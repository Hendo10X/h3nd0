use crate::access::{Access, canonical};
use crate::fs::{self, DirEntry, FsError, TextFile};
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

pub const FS_CHANGED_EVENT: &str = "fs-changed";

#[derive(Default)]
pub struct AppState {
    access: Arc<Mutex<Access>>,
    watcher: Mutex<Option<Debouncer<RecommendedWatcher>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    root: String,
    name: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, FsError> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(FsError::io)
}

// Dialogs are opened here, not in JS, so a picked path can't be forged by webview code.
#[tauri::command]
pub async fn pick_workspace(app: AppHandle, state: State<'_, AppState>) -> Result<Option<WorkspaceInfo>, FsError> {
    let dialog_app = app.clone();
    let Some(picked) = blocking(move || dialog_app.dialog().file().blocking_pick_folder()).await? else {
        return Ok(None);
    };
    let root = canonical(&picked.into_path().map_err(FsError::io)?)?;

    let watcher = watch(app, &root)?;
    lock(&state.access).set_root(root.clone());
    *lock(&state.watcher) = Some(watcher);

    let name = root.file_name().map_or_else(|| root.to_string_lossy(), |n| n.to_string_lossy()).into_owned();
    Ok(Some(WorkspaceInfo { root: root.to_string_lossy().into_owned(), name }))
}

#[tauri::command]
pub async fn pick_file(app: AppHandle, state: State<'_, AppState>) -> Result<Option<TextFile>, FsError> {
    let Some(picked) = blocking(move || app.dialog().file().blocking_pick_file()).await? else {
        return Ok(None);
    };
    let access = Arc::clone(&state.access);
    blocking(move || {
        let path = canonical(&picked.into_path().map_err(FsError::io)?)?;
        lock(&access).allow_picked(path.clone());
        fs::read_text_file(&path)
    })
    .await?
    .map(Some)
}

#[tauri::command]
pub async fn read_text_file(path: PathBuf, state: State<'_, AppState>) -> Result<TextFile, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let path = lock(&access).authorize(&path)?;
        fs::read_text_file(&path)
    })
    .await?
}

#[tauri::command]
pub async fn list_dir(path: PathBuf, state: State<'_, AppState>) -> Result<Vec<DirEntry>, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let path = lock(&access).authorize(&path)?;
        fs::list_dir(&path)
    })
    .await?
}

fn watch(app: AppHandle, root: &Path) -> Result<Debouncer<RecommendedWatcher>, FsError> {
    let mut debouncer = new_debouncer(Duration::from_millis(150), move |result: DebounceEventResult| {
        let Ok(events) = result else { return };
        let dirs: BTreeSet<String> = events
            .iter()
            .filter(|event| !event.path.components().any(|c| c == Component::Normal(".git".as_ref())))
            .filter_map(|event| event.path.parent())
            .map(|dir| dir.to_string_lossy().into_owned())
            .collect();
        if !dirs.is_empty() {
            let _ = app.emit(FS_CHANGED_EVENT, dirs);
        }
    })
    .map_err(FsError::io)?;
    debouncer.watcher().watch(root, RecursiveMode::Recursive).map_err(FsError::io)?;
    Ok(debouncer)
}
