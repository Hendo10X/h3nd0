use std::sync::OnceLock;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

// Opt-in startup timing for checking the PRD's cold-start target:
// H3ND0_STARTUP_TRACE=<file> makes the first `startup_ready` call write timestamps there.
static STARTED: OnceLock<Instant> = OnceLock::new();
static SETUP_MS: OnceLock<u128> = OnceLock::new();

pub fn mark_start() {
    STARTED.get_or_init(Instant::now);
}

pub fn mark_setup() {
    SETUP_MS.get_or_init(|| STARTED.get().map_or(0, |s| s.elapsed().as_millis()));
}

#[tauri::command]
pub fn startup_ready(marks: serde_json::Value) {
    static DONE: OnceLock<()> = OnceLock::new();
    if DONE.set(()).is_err() {
        return;
    }
    let Some(path) = std::env::var_os("H3ND0_STARTUP_TRACE") else { return };
    let since_run = STARTED.get().map_or(0, |s| s.elapsed().as_millis());
    let setup_ms = SETUP_MS.get().copied().unwrap_or(0);
    let unix_ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let _ = std::fs::write(path, format!("ready_unix_ms={unix_ms}\nsince_run_ms={since_run}\nsetup_ms={setup_ms}\nmarks={marks}\n"));
}
