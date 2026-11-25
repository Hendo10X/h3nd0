use crate::access::{Access, canonical};
use crate::fs::{self, DirEntry, FsError, TextFile};
use crate::agents::{self, Agents};
use crate::secrets;
use crate::lsp::{self, LspServers};
use crate::search::{self, FileList, FileMatches, SearchQuery, SearchSummary};
use crate::terminal::{self, Terminals};
use crate::recent::{self, RecentFolders};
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

// Keep in sync with FsChanged in src/core/fs.ts.
#[derive(Serialize, Clone)]
struct FsChanged {
    dirs: BTreeSet<String>,
    files: BTreeSet<String>,
}

#[derive(Default)]
pub struct AppState {
    access: Arc<Mutex<Access>>,
    watcher: Mutex<Option<Debouncer<RecommendedWatcher>>>,
    search_generation: Arc<AtomicU64>,
    terminals: Arc<Terminals>,
    lsp: Arc<LspServers>,
    agents: Arc<Agents>,
    trust: Arc<Mutex<TrustStore>>,
    recent: Arc<Mutex<RecentFolders>>,
    ui_state_file: Mutex<Option<PathBuf>>,
    settings_file: Mutex<Option<PathBuf>>,
}

impl AppState {
    pub fn load_config(&self, dir: &Path) {
        *lock(&self.trust) = TrustStore::load(dir.join("trusted-folders.json"));
        *lock(&self.recent) = RecentFolders::load(dir.join("recent-folders.json"));
        *lock(&self.ui_state_file) = Some(dir.join("ui-state.json"));
        *lock(&self.settings_file) = Some(dir.join("settings.json"));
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
    open_root(app, &state, root).map(Some)
}

fn open_root(app: AppHandle, state: &AppState, root: PathBuf) -> Result<WorkspaceInfo, FsError> {
    let watcher = watch(app, &root)?;
    lock(&state.access).set_root(root.clone());
    *lock(&state.watcher) = Some(watcher);
    // Recording is best effort: failing to save the list shouldn't stop the folder opening.
    let _ = lock(&state.recent).touch(root.clone());

    let name = root.file_name().map_or_else(|| root.to_string_lossy(), |n| n.to_string_lossy()).into_owned();
    Ok(WorkspaceInfo { root: root.to_string_lossy().into_owned(), name })
}

// Back to "no folder": stop watching it and revoke access to its files (picked files stay allowed).
#[tauri::command]
pub fn close_workspace(state: State<'_, AppState>) {
    *lock(&state.watcher) = None;
    lock(&state.access).clear_root();
}

#[tauri::command]
pub fn recent_folders(state: State<'_, AppState>) -> Vec<String> {
    lock(&state.recent).list().iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

// Reopens a folder without the dialog, but only one the user picked in the dialog before.
#[tauri::command]
pub async fn open_recent_folder(path: PathBuf, app: AppHandle, state: State<'_, AppState>) -> Result<WorkspaceInfo, FsError> {
    let recent = Arc::clone(&state.recent);
    let root = blocking(move || -> Result<PathBuf, FsError> {
        if !lock(&recent).contains(&path) {
            return Err(FsError::OutsideWorkspace);
        }
        match canonical(&path) {
            Ok(root) if root.is_dir() => Ok(root),
            Ok(_) => Err(FsError::NotADirectory),
            Err(err) => {
                if matches!(err, FsError::NotFound) {
                    let _ = lock(&recent).forget(&path);
                }
                Err(err)
            }
        }
    })
    .await??;
    open_root(app, &state, root)
}

#[tauri::command]
pub async fn load_ui_state(state: State<'_, AppState>) -> Result<Option<String>, FsError> {
    let Some(file) = lock(&state.ui_state_file).clone() else { return Ok(None) };
    blocking(move || std::fs::read_to_string(&file).ok().filter(|text| recent::validate_ui_state(text).is_ok())).await
}

#[tauri::command]
pub async fn save_ui_state(text: String, state: State<'_, AppState>) -> Result<(), FsError> {
    recent::validate_ui_state(&text)?;
    let Some(file) = lock(&state.ui_state_file).clone() else { return Ok(()) };
    blocking(move || recent::write_atomically(&file, &text)).await?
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
pub async fn write_text_file(path: PathBuf, text: String, state: State<'_, AppState>) -> Result<u64, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let path = lock(&access).authorize(&path)?;
        fs::write_text_file(&path, &text)
    })
    .await?
}

// Creating, renaming and deleting are only allowed inside the open folder, never on picked files.
fn inside_root(access: &Access, path: &Path) -> Result<(PathBuf, PathBuf), FsError> {
    let path = access.authorize(path)?;
    let root = access.root()?;
    if !path.starts_with(&root) {
        return Err(FsError::OutsideWorkspace);
    }
    Ok((path, root))
}

#[tauri::command]
pub async fn create_entry(dir: PathBuf, name: String, is_dir: bool, state: State<'_, AppState>) -> Result<String, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let (dir, _) = inside_root(&lock(&access), &dir)?;
        let path = if is_dir { fs::create_dir(&dir, &name)? } else { fs::create_file(&dir, &name)? };
        Ok(path.to_string_lossy().into_owned())
    })
    .await?
}

#[tauri::command]
pub async fn rename_entry(path: PathBuf, new_name: String, state: State<'_, AppState>) -> Result<String, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let (path, root) = inside_root(&lock(&access), &path)?;
        if path == root {
            return Err(FsError::IsWorkspaceRoot);
        }
        Ok(fs::rename_entry(&path, &new_name)?.to_string_lossy().into_owned())
    })
    .await?
}

#[tauri::command]
pub async fn move_entry(path: PathBuf, dest_dir: PathBuf, state: State<'_, AppState>) -> Result<String, FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let access = lock(&access);
        let (path, root) = inside_root(&access, &path)?;
        let (dest_dir, _) = inside_root(&access, &dest_dir)?;
        if path == root {
            return Err(FsError::IsWorkspaceRoot);
        }
        if !dest_dir.is_dir() {
            return Err(FsError::NotADirectory);
        }
        Ok(fs::move_entry(&path, &dest_dir)?.to_string_lossy().into_owned())
    })
    .await?
}

// Moves to the Recycle Bin / Trash rather than deleting, so a mistake can be undone.
#[tauri::command]
pub async fn trash_entry(path: PathBuf, state: State<'_, AppState>) -> Result<(), FsError> {
    let access = Arc::clone(&state.access);
    blocking(move || {
        let (path, root) = inside_root(&lock(&access), &path)?;
        if path == root {
            return Err(FsError::IsWorkspaceRoot);
        }
        trash::delete(&path).map_err(FsError::io)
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

#[tauri::command]
pub async fn project_insights(state: State<'_, AppState>) -> Result<crate::insights::ProjectInsights, FsError> {
    let root = lock(&state.access).root()?;
    blocking(move || crate::insights::collect(&root)).await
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

// Keep in sync with AgentStart in src/core/agents.ts.
#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum AgentStart {
    Started { id: u32, name: &'static str, root: String },
    Missing { hint: &'static str },
}

// Like lsp_start: the webview names a kind of agent, Rust decides which program that is.
#[tauri::command]
pub async fn agent_start(
    kind: String,
    on_message: Channel<InvokeResponseBody>,
    on_exit: Channel<()>,
    state: State<'_, AppState>,
) -> Result<AgentStart, FsError> {
    let root = lock(&state.access).root()?;
    let agents = Arc::clone(&state.agents);
    blocking(move || {
        // Claude refuses to start inside another Claude Code session; say so plainly instead of
        // letting it fail later with a vague internal error.
        if kind == "claude" && std::env::var_os("CLAUDECODE").is_some() {
            return Ok(AgentStart::Missing {
                hint: "h3nd0 was started from inside a Claude Code session, so Claude can't run here. Start h3nd0 from a normal terminal.",
            });
        }
        let Some(spec) = agents::find_agent(&kind) else { return Ok(AgentStart::Missing { hint: agents::install_hint(&kind) }) };
        let env: Vec<(&str, String)> = secrets::Secret::for_agent(&kind)
            .and_then(|secret| secrets::get(secret).map(|key| (secret.env_var(), key)))
            .into_iter()
            .collect();
        let id = agents.spawn(
            &spec,
            &root,
            &env,
            move |message| {
                let _ = on_message.send(InvokeResponseBody::Json(message));
            },
            move || {
                let _ = on_exit.send(());
            },
        )?;
        Ok(AgentStart::Started { id, name: spec.name, root: root.to_string_lossy().into_owned() })
    })
    .await?
}

#[derive(Serialize)]
pub struct AvailableAgent {
    kind: &'static str,
    name: &'static str,
}

// Only agents that are actually installed, so the ask box offers what you can use.
#[tauri::command]
pub async fn available_agents() -> Result<Vec<AvailableAgent>, FsError> {
    blocking(|| {
        agents::KINDS
            .iter()
            .filter_map(|kind| agents::find_agent(kind).map(|spec| AvailableAgent { kind, name: spec.name }))
            .collect()
    })
    .await
}

#[tauri::command]
pub async fn secret_status() -> Result<secrets::SecretStatus, FsError> {
    blocking(secrets::status).await
}

#[tauri::command]
pub async fn secret_set(name: String, value: String) -> Result<(), FsError> {
    let secret = secrets::Secret::parse(&name)?;
    blocking(move || secrets::set(secret, &value)).await?
}

#[tauri::command]
pub async fn secret_clear(name: String) -> Result<(), FsError> {
    let secret = secrets::Secret::parse(&name)?;
    blocking(move || secrets::clear(secret)).await?
}

#[tauri::command]
pub async fn load_settings(state: State<'_, AppState>) -> Result<Option<String>, FsError> {
    let Some(file) = lock(&state.settings_file).clone() else { return Ok(None) };
    blocking(move || std::fs::read_to_string(&file).ok().filter(|text| recent::validate_ui_state(text).is_ok())).await
}

#[tauri::command]
pub async fn save_settings(text: String, state: State<'_, AppState>) -> Result<(), FsError> {
    recent::validate_ui_state(&text)?;
    let Some(file) = lock(&state.settings_file).clone() else { return Ok(()) };
    blocking(move || recent::write_atomically(&file, &text)).await?
}

#[tauri::command]
pub fn agent_send(id: u32, message: String, state: State<'_, AppState>) -> Result<(), FsError> {
    state.agents.send(id, &message)
}

#[tauri::command]
pub fn agent_stop(id: u32, state: State<'_, AppState>) {
    state.agents.stop(id);
}

fn watch(app: AppHandle, root: &Path) -> Result<Debouncer<RecommendedWatcher>, FsError> {
    let mut debouncer = new_debouncer(Duration::from_millis(150), move |result: DebounceEventResult| {
        let Ok(events) = result else { return };
        let paths: Vec<&Path> = events
            .iter()
            .map(|event| event.path.as_path())
            .filter(|path| !path.components().any(|c| c == Component::Normal(".git".as_ref())))
            .filter(|path| !path.to_string_lossy().ends_with(".h3nd0-save"))
            .collect();
        let dirs: BTreeSet<String> =
            paths.iter().filter_map(|path| path.parent()).map(|dir| dir.to_string_lossy().into_owned()).collect();
        let files: BTreeSet<String> = paths.iter().map(|path| path.to_string_lossy().into_owned()).collect();
        if !dirs.is_empty() {
            let _ = app.emit(FS_CHANGED_EVENT, FsChanged { dirs, files });
        }
    })
    .map_err(FsError::io)?;
    debouncer.watcher().watch(root, RecursiveMode::Recursive).map_err(FsError::io)?;
    Ok(debouncer)
}
