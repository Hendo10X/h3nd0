//! Which paths the webview may read. The webview is untrusted: if malicious JavaScript ever
//! ran in it, it could call our commands with any path it likes. So every path is checked
//! here, in Rust, before any disk access.
//!
//! Allowed: anything inside the open workspace folder, plus individual files the user picked
//! in a native dialog that Rust itself opened (the path never passed through JavaScript).

use crate::fs::FsError;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct Access {
    root: Option<PathBuf>,
    picked: HashSet<PathBuf>,
}

impl Access {
    /// `root` must already be canonical (see `canonical`).
    pub fn set_root(&mut self, root: PathBuf) {
        self.root = Some(root);
    }

    /// `path` must already be canonical.
    pub fn allow_picked(&mut self, path: PathBuf) {
        self.picked.insert(path);
    }

    /// Resolves `path` to its canonical form and checks it's allowed.
    ///
    /// Canonicalizing first is what makes this safe: it resolves `..` segments and symlinks,
    /// so `root/../secret` or a symlink inside the project that points outside it both
    /// resolve to their real location and fail the check.
    pub fn authorize(&self, path: &Path) -> Result<PathBuf, FsError> {
        let path = canonical(path)?;
        // Path::starts_with compares whole components: "D:\proj-evil" does NOT start with
        // "D:\proj". A string prefix check would wrongly say it does.
        let inside_root = self.root.as_deref().is_some_and(|root| path.starts_with(root));
        if inside_root || self.picked.contains(&path) { Ok(path) } else { Err(FsError::OutsideWorkspace) }
    }
}

/// One canonical spelling per file: absolute, symlinks and `..` resolved, true on-disk casing on
/// Windows, and no `\\?\` prefix. Paths sent to the webview always come from here, so the
/// frontend can compare paths as plain strings.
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
