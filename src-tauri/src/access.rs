use crate::fs::FsError;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct Access {
    root: Option<PathBuf>,
    picked: HashSet<PathBuf>,
}

impl Access {
    pub fn set_root(&mut self, root: PathBuf) {
        self.root = Some(root);
    }

    pub fn clear_root(&mut self) {
        self.root = None;
    }

    pub fn root(&self) -> Result<PathBuf, FsError> {
        self.root.clone().ok_or(FsError::NoWorkspace)
    }

    pub fn allow_picked(&mut self, path: PathBuf) {
        self.picked.insert(path);
    }

    pub fn authorize(&self, path: &Path) -> Result<PathBuf, FsError> {
        // Canonicalize before checking, so `..` and symlinks can't escape the root.
        let path = canonical(path)?;
        // Component-wise: "D:\proj-evil" does not start with "D:\proj".
        let inside_root = self.root.as_deref().is_some_and(|root| path.starts_with(root));
        if inside_root || self.picked.contains(&path) { Ok(path) } else { Err(FsError::OutsideWorkspace) }
    }
}

pub fn canonical(path: &Path) -> Result<PathBuf, FsError> {
    Ok(dunce::canonicalize(path)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    fn access_with_root(root: &Path) -> Access {
        let mut access = Access::default();
        access.set_root(canonical(root).unwrap());
        access
    }

    #[test]
    fn clearing_the_root_revokes_access_but_keeps_picked_files() {
        let tmp = TempDir::new("access-clear");
        let inside = tmp.file("proj/a.ts", b"");
        let picked = tmp.file("elsewhere/b.ts", b"");
        let mut access = access_with_root(&tmp.path().join("proj"));
        access.allow_picked(picked.clone());
        access.clear_root();
        assert!(matches!(access.authorize(&inside), Err(FsError::OutsideWorkspace)));
        assert_eq!(access.authorize(&picked).unwrap(), picked);
        assert!(matches!(access.root(), Err(FsError::NoWorkspace)));
    }

    #[test]
    fn files_inside_the_root_are_allowed() {
        let tmp = TempDir::new("access-inside");
        let file = tmp.file("proj/src/main.ts", b"");
        let access = access_with_root(&tmp.path().join("proj"));
        assert_eq!(access.authorize(&file).unwrap(), file);
    }

    #[test]
    fn dot_dot_cannot_escape_the_root() {
        let tmp = TempDir::new("access-dotdot");
        tmp.file("secret.txt", b"");
        tmp.dir("proj/src");
        let access = access_with_root(&tmp.path().join("proj"));
        let sneaky = tmp.path().join("proj").join("src").join("..").join("..").join("secret.txt");
        assert!(matches!(access.authorize(&sneaky), Err(FsError::OutsideWorkspace)));
    }

    #[test]
    fn a_sibling_sharing_a_name_prefix_is_outside() {
        let tmp = TempDir::new("access-prefix");
        tmp.dir("proj");
        let evil = tmp.file("proj-evil/steal.ts", b"");
        let access = access_with_root(&tmp.path().join("proj"));
        assert!(matches!(access.authorize(&evil), Err(FsError::OutsideWorkspace)));
    }

    #[test]
    fn picked_files_are_allowed_without_a_root() {
        let tmp = TempDir::new("access-picked");
        let file = tmp.file("notes.md", b"");
        let other = tmp.file("other.md", b"");
        let mut access = Access::default();
        access.allow_picked(canonical(&file).unwrap());
        assert!(access.authorize(&file).is_ok());
        assert!(matches!(access.authorize(&other), Err(FsError::OutsideWorkspace)));
    }

    #[test]
    fn missing_paths_are_not_found_not_outside() {
        let tmp = TempDir::new("access-missing");
        let access = access_with_root(tmp.path());
        assert!(matches!(access.authorize(&tmp.path().join("ghost.ts")), Err(FsError::NotFound)));
    }
}
