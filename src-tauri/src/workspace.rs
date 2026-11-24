//! IPC commands for files and folders, plus the file watcher.
//!
//! Every command follows the same shape: take what it needs from app state, then do the
//! blocking work (dialogs, canonicalize, disk reads) inside `spawn_blocking`, so neither the
//! main thread nor the async runtime's worker threads ever wait on the disk.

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

/// Event name the webview listens to. Payload: folders whose contents changed.
pub const FS_CHANGED_EVENT: &str = "fs-changed";

#[derive(Default)]
pub struct AppState {
    /// `Arc` so a clone can move into `spawn_blocking` closures.
    access: Arc<Mutex<Access>>,
    /// Dropping the debouncer stops watching, so opening another folder replaces it.
    watcher: Mutex<Option<Debouncer<RecommendedWatcher>>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    root: String,
    name: String,
}

/// A panic while holding a lock "poisons" it. Our data stays valid after a panic elsewhere,
/// so we take the guard anyway instead of crashing every later command.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, FsError> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(FsError::io)
}

/// Opens the native folder picker. On a pick: the folder becomes the workspace and is watched.
#[tauri::command]
pub async fn pick_workspace(app: AppHandle, state: State<'_, AppState>) -> Result<Option<WorkspaceInfo>, FsError> {
    let dialog_app = app.clone();
    let Some(picked) = blocking(move || dialog_app.dialog().file().blocking_pick_folder()).await? else {
        return Ok(None); // cancelled
    };
    let root = canonical(&picked.into_path().map_err(FsError::io)?)?;

    let watcher = watch(app, &root)?;
    lock(&state.access).set_root(root.clone());
    *lock(&state.watcher) = Some(watcher);

    let name = root.file_name().map_or_else(|| root.to_string_lossy(), |n| n.to_string_lossy()).into_owned();
    Ok(Some(WorkspaceInfo { root: root.to_string_lossy().into_owned(), name }))
}

/// Opens the native file picker and reads the chosen file. The picked path is remembered as
/// allowed, so it can be re-read later even though it may be outside the workspace.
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

/// Watches `root` recursively. Bursts of changes (a git checkout, an npm install) are batched
/// for 150 ms and sent to the webview as one event listing the affected folders.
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
            // Emitting can only fail if the app is shutting down; nothing useful to do then.
            let _ = app.emit(FS_CHANGED_EVENT, dirs);
        }
    })
    .map_err(FsError::io)?;
    debouncer.watcher().watch(root, RecursiveMode::Recursive).map_err(FsError::io)?;
    Ok(debouncer)
}
