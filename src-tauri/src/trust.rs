use crate::fs::FsError;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

// Folders whose own tools (node_modules/.bin/…) h3nd0 may run. Trusting a folder covers its subfolders.
#[derive(Default)]
pub struct TrustStore {
    file: Option<PathBuf>,
    roots: BTreeSet<PathBuf>,
}

impl TrustStore {
    // A missing or corrupt file means "nothing trusted", never an error: the safe default.
    pub fn load(file: PathBuf) -> Self {
        let roots = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Vec<PathBuf>>(&text).ok())
            .unwrap_or_default()
            .into_iter()
            .collect();
        Self { file: Some(file), roots }
    }

    pub fn is_trusted(&self, folder: &Path) -> bool {
        self.roots.iter().any(|root| folder.starts_with(root))
    }

    pub fn trust(&mut self, folder: PathBuf) -> Result<(), FsError> {
        self.roots.insert(folder);
        let Some(file) = &self.file else { return Ok(()) };
        if let Some(dir) = file.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let json = serde_json::to_string_pretty(&self.roots).map_err(FsError::io)?;
        // Write then rename, so a crash mid-write can't leave a half-written file.
        let temp = file.with_extension("json.tmp");
        std::fs::write(&temp, json)?;
        std::fs::rename(&temp, file)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn nothing_is_trusted_by_default() {
        let tmp = TempDir::new("trust-default");
        let store = TrustStore::load(tmp.path().join("trusted.json"));
        assert!(!store.is_trusted(tmp.path()));
    }

    #[test]
    fn trust_survives_a_reload() {
        let tmp = TempDir::new("trust-reload");
        let file = tmp.path().join("config").join("trusted.json");
        let project = tmp.dir("project");
        TrustStore::load(file.clone()).trust(project.clone()).unwrap();
        assert!(TrustStore::load(file).is_trusted(&project));
    }

    #[test]
    fn trust_covers_subfolders_but_not_siblings_with_the_same_prefix() {
        let tmp = TempDir::new("trust-scope");
        let mut store = TrustStore::load(tmp.path().join("trusted.json"));
        let project = tmp.dir("proj");
        store.trust(project.clone()).unwrap();
        assert!(store.is_trusted(&project.join("packages").join("web")));
        assert!(!store.is_trusted(&tmp.dir("proj-evil")));
    }

    #[test]
    fn a_corrupt_file_trusts_nothing() {
        let tmp = TempDir::new("trust-corrupt");
        let file = tmp.file("trusted.json", b"{ not json");
        assert!(!TrustStore::load(file).is_trusted(tmp.path()));
    }
}
