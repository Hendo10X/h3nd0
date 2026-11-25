use crate::fs::FsError;
use std::path::{Path, PathBuf};

const MAX_FOLDERS: usize = 12;
pub const MAX_UI_STATE_BYTES: usize = 256 * 1024;

// Folders the user picked in the native dialog. Only these may be reopened without the dialog,
// so the webview can't open an arbitrary folder just by naming it.
#[derive(Default)]
pub struct RecentFolders {
    file: Option<PathBuf>,
    folders: Vec<PathBuf>,
}

impl RecentFolders {
    pub fn load(file: PathBuf) -> Self {
        let folders = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Vec<PathBuf>>(&text).ok())
            .unwrap_or_default();
        Self { file: Some(file), folders }
    }

    pub fn list(&self) -> &[PathBuf] {
        &self.folders
    }

    pub fn contains(&self, folder: &Path) -> bool {
        self.folders.iter().any(|f| f == folder)
    }

    pub fn touch(&mut self, folder: PathBuf) -> Result<(), FsError> {
        self.folders.retain(|f| f != &folder);
        self.folders.insert(0, folder);
        self.folders.truncate(MAX_FOLDERS);
        self.save()
    }

    pub fn forget(&mut self, folder: &Path) -> Result<(), FsError> {
        self.folders.retain(|f| f != folder);
        self.save()
    }

    fn save(&self) -> Result<(), FsError> {
        let Some(file) = &self.file else { return Ok(()) };
        let json = serde_json::to_string_pretty(&self.folders).map_err(FsError::io)?;
        write_atomically(file, &json)
    }
}

pub fn write_atomically(file: &Path, text: &str) -> Result<(), FsError> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let temp = file.with_extension("json.tmp");
    std::fs::write(&temp, text)?;
    std::fs::rename(&temp, file)?;
    Ok(())
}

// UI state (sidebar width, open tabs, recent files) is the webview's own business: Rust stores
// it as opaque JSON, checking only that it is a JSON object of reasonable size.
pub fn validate_ui_state(text: &str) -> Result<(), FsError> {
    if text.len() > MAX_UI_STATE_BYTES {
        return Err(FsError::TooLarge { size: text.len() as u64, limit: MAX_UI_STATE_BYTES as u64 });
    }
    match serde_json::from_str::<serde_json::Value>(text) {
        Ok(serde_json::Value::Object(_)) => Ok(()),
        _ => Err(FsError::io("UI state must be a JSON object")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn most_recent_first_without_duplicates() {
        let tmp = TempDir::new("recent-order");
        let mut recent = RecentFolders::load(tmp.path().join("recent.json"));
        recent.touch(PathBuf::from("/a")).unwrap();
        recent.touch(PathBuf::from("/b")).unwrap();
        recent.touch(PathBuf::from("/a")).unwrap();
        assert_eq!(recent.list(), [PathBuf::from("/a"), PathBuf::from("/b")]);
    }

    #[test]
    fn survives_a_reload_and_caps_its_length() {
        let tmp = TempDir::new("recent-cap");
        let file = tmp.path().join("recent.json");
        let mut recent = RecentFolders::load(file.clone());
        for i in 0..20 {
            recent.touch(PathBuf::from(format!("/f{i}"))).unwrap();
        }
        let reloaded = RecentFolders::load(file);
        assert_eq!(reloaded.list().len(), MAX_FOLDERS);
        assert!(reloaded.contains(Path::new("/f19")));
        assert!(!reloaded.contains(Path::new("/f0")));
    }

    #[test]
    fn ui_state_must_be_a_small_json_object() {
        assert!(validate_ui_state(r#"{"sidebarWidth":260}"#).is_ok());
        assert!(validate_ui_state("[1,2]").is_err());
        assert!(validate_ui_state("not json").is_err());
        assert!(validate_ui_state(&format!(r#"{{"x":"{}"}}"#, "a".repeat(MAX_UI_STATE_BYTES))).is_err());
    }
}
