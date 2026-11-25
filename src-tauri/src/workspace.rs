use crate::access::{Access, canonical};
use crate::fs::{self, DirEntry, FsError, TextFile};
use crate::lsp::{self, LspServers};
use crate::search::{self, FileList, FileMatches, SearchQuery, SearchSummary};
use crate::terminal::{self, Terminals};
use crate::trust::TrustStore;
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, Debouncer, new_debouncer};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

pub const FS_CHANGED_EVENT: &str = "fs-changed";

#[derive(Default)]
pub struct AppState {
    access: Arc<Mutex<Access>>,
    watcher: Mutex<Option<Debouncer<RecommendedWatcher>>>,
    search_generation: Arc<AtomicU64>,
    terminals: Arc<Terminals>,
    lsp: Arc<LspServers>,
    trust: Arc<Mutex<TrustStore>>,
}

impl AppState {
    pub fn load_trust(&self, file: PathBuf) {
        *lock(&self.trust) = TrustStore::load(file);
    }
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

#[tauri::command]
pub async fn list_files(state: State<'_, AppState>) -> Result<FileList, FsError> {
    let root = lock(&state.access).root()?;
    blocking(move || search::list_files(&root, search::MAX_LISTED_FILES)).await
}

// Keep in sync with SearchEvent in src/core/search.ts.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SearchEvent {
    File(FileMatches),
    Done(SearchSummary),
}

// Starting a search cancels the previous one: each run owns a generation number.
#[tauri::command]
pub async fn search_project(
    query: SearchQuery,
    on_event: Channel<SearchEvent>,
    state: State<'_, AppState>,
) -> Result<(), FsError> {
    let generation = state.search_generation.fetch_add(1, Ordering::Relaxed) + 1;
    let root = lock(&state.access).root()?;
    let matcher = search::build_matcher(&query)?;
    let current = Arc::clone(&state.search_generation);

    blocking(move || {
        let cancelled = || current.load(Ordering::Relaxed) != generation;
        let emit = |file| {
            let _ = on_event.send(SearchEvent::File(file));
        };
        let summary = search::search(&root, &matcher, search::MAX_MATCHES, &cancelled, &emit);
        let _ = on_event.send(SearchEvent::Done(summary));
    })
    .await
}

#[tauri::command]
pub fn cancel_search(state: State<'_, AppState>) {
    state.search_generation.fetch_add(1, Ordering::Relaxed);
}

// Output goes as raw bytes: xterm decodes UTF-8 itself, even when a character is split across reads.
#[tauri::command]
pub async fn terminal_spawn(
    cols: u16,
    rows: u16,
    on_data: Channel<InvokeResponseBody>,
    on_exit: Channel<Option<u32>>,
    state: State<'_, AppState>,
) -> Result<u32, FsError> {
    let cwd = lock(&state.access).root().ok();
    let terminals = Arc::clone(&state.terminals);
    blocking(move || {
        terminals.spawn(
            terminal::default_shell(cwd),
            cols,
            rows,
            move |bytes| {
                let _ = on_data.send(InvokeResponseBody::Raw(bytes));
            },
            move |code| {
                let _ = on_exit.send(code);
            },
        )
    })
    .await?
}

#[tauri::command]
pub fn terminal_write(id: u32, data: String, state: State<'_, AppState>) -> Result<(), FsError> {
    state.terminals.write(id, data.as_bytes())
}

#[tauri::command]
pub fn terminal_resize(id: u32, cols: u16, rows: u16, state: State<'_, AppState>) -> Result<(), FsError> {
    state.terminals.resize(id, cols, rows)
}

#[tauri::command]
pub fn terminal_kill(id: u32, state: State<'_, AppState>) {
    state.terminals.kill(id);
}

// Keep in sync with LspStart in src/core/lsp.ts.
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum LspStart {
    Started { id: u32, name: &'static str, root: String },
    Missing,
    Untrusted { name: &'static str },
}

// Messages pass through as JSON text: Json(..) hands the server's bytes to JS without re-encoding them.
#[tauri::command]
pub async fn lsp_start(
    family: String,
    on_message: Channel<InvokeResponseBody>,
    on_exit: Channel<()>,
    state: State<'_, AppState>,
) -> Result<LspStart, FsError> {
    let root = lock(&state.access).root()?;
    let servers = Arc::clone(&state.lsp);
    let trust = Arc::clone(&state.trust);
    blocking(move || {
        let Some(spec) = lsp::find_server(&family, &root) else { return Ok(LspStart::Missing) };
        // Enforced here, not in JS: a binary shipped inside the project only runs once you trust it.
        if spec.program.starts_with(&root) && !lock(&trust).is_trusted(&root) {
            return Ok(LspStart::Untrusted { name: spec.name });
        }
        let id = servers.spawn(
            &spec,
            &root,
            move |message| {
                let _ = on_message.send(InvokeResponseBody::Json(message));
            },
            move || {
                let _ = on_exit.send(());
            },
        )?;
        Ok(LspStart::Started { id, name: spec.name, root: root.to_string_lossy().into_owned() })
    })
    .await?
}

#[tauri::command]
pub async fn trust_workspace(state: State<'_, AppState>) -> Result<(), FsError> {
    let root = lock(&state.access).root()?;
    let trust = Arc::clone(&state.trust);
    blocking(move || lock(&trust).trust(root)).await?
}

#[tauri::command]
pub fn lsp_send(id: u32, message: String, state: State<'_, AppState>) -> Result<(), FsError> {
    state.lsp.send(id, &message)
}

#[tauri::command]
pub fn lsp_stop(id: u32, state: State<'_, AppState>) {
    state.lsp.stop(id);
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
