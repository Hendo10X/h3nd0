use serde::Serialize;
use serde::ser::SerializeStruct;
use std::io;
use std::path::{Path, PathBuf};

const MAX_OPEN_BYTES: u64 = 64 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 8 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub path: String,
    pub text: String,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum FsError {
    #[error("File not found")]
    NotFound,
    #[error("Permission denied")]
    PermissionDenied,
    #[error("That's a folder, not a file")]
    IsDirectory,
    #[error("That's a file, not a folder")]
    NotADirectory,
    #[error("Outside the open folder; use Ctrl+O to open it")]
    OutsideWorkspace,
    #[error("File is {size} bytes; the limit is {limit}")]
    TooLarge { size: u64, limit: u64 },
    #[error("Binary file; h3nd0 only opens text")]
    Binary,
    #[error("File isn't valid UTF-8")]
    NotUtf8,
    #[error("{0}")]
    InvalidPattern(String),
    #[error("No folder is open")]
    NoWorkspace,
    #[error("The terminal has closed")]
    TerminalClosed,
    #[error("The language server has stopped")]
    ServerStopped,
    #[error("“{0}” isn't a valid name")]
    InvalidName(String),
    #[error("“{0}” already exists")]
    AlreadyExists(String),
    #[error("The open folder itself can't be renamed or deleted")]
    IsWorkspaceRoot,
    #[error("A folder can't be moved into itself")]
    MoveIntoSelf,
    #[error("I/O error: {0}")]
    Io(String),
}

impl FsError {
    // Keep in sync with FsErrorKind in src/core/fs.ts.
    fn kind(&self) -> &'static str {
        match self {
            Self::NotFound => "notFound",
            Self::PermissionDenied => "permissionDenied",
            Self::IsDirectory => "isDirectory",
            Self::NotADirectory => "notADirectory",
            Self::OutsideWorkspace => "outsideWorkspace",
            Self::TooLarge { .. } => "tooLarge",
            Self::Binary => "binary",
            Self::NotUtf8 => "notUtf8",
            Self::InvalidPattern(_) => "invalidPattern",
            Self::NoWorkspace => "noWorkspace",
            Self::TerminalClosed => "terminalClosed",
            Self::ServerStopped => "serverStopped",
            Self::InvalidName(_) => "invalidName",
            Self::AlreadyExists(_) => "alreadyExists",
            Self::IsWorkspaceRoot => "isWorkspaceRoot",
            Self::MoveIntoSelf => "moveIntoSelf",
            Self::Io(_) => "io",
        }
    }

    pub fn io(err: impl std::fmt::Display) -> Self {
        Self::Io(err.to_string())
    }
}

impl From<io::Error> for FsError {
    fn from(err: io::Error) -> Self {
        match err.kind() {
            io::ErrorKind::NotFound => Self::NotFound,
            io::ErrorKind::PermissionDenied => Self::PermissionDenied,
            _ => Self::Io(err.to_string()),
        }
    }
}

impl Serialize for FsError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("FsError", 2)?;
        s.serialize_field("kind", self.kind())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

pub fn read_text_file(path: &Path) -> Result<TextFile, FsError> {
    let meta = std::fs::metadata(path)?;
    if meta.is_dir() {
        return Err(FsError::IsDirectory);
    }
    let size = meta.len();
    if size > MAX_OPEN_BYTES {
        return Err(FsError::TooLarge { size, limit: MAX_OPEN_BYTES });
    }

    let bytes = std::fs::read(path)?;
    if bytes.iter().take(BINARY_SNIFF_BYTES).any(|&b| b == 0) {
        return Err(FsError::Binary);
    }
    // No lossy decoding: replacing bad bytes would corrupt the file on save.
    let text = String::from_utf8(bytes).map_err(|_| FsError::NotUtf8)?;

    Ok(TextFile { path: path.to_string_lossy().into_owned(), text, size_bytes: size })
}

pub fn list_dir(dir: &Path) -> Result<Vec<DirEntry>, FsError> {
    if !std::fs::metadata(dir)?.is_dir() {
        return Err(FsError::NotADirectory);
    }

    // TODO: parent .gitignore lookup doesn't stop at the workspace root.
    let walker = ignore::WalkBuilder::new(dir)
        .max_depth(Some(1))
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build();

    let mut entries: Vec<DirEntry> = walker
        .filter_map(Result::ok)
        .filter(|entry| entry.depth() == 1)
        .map(|entry| DirEntry {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: entry.path().to_string_lossy().into_owned(),
            is_dir: entry.file_type().is_some_and(|t| t.is_dir()),
        })
        .collect();

    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

// Write to a sibling temp file, then rename over the original: a crash mid-save leaves
// either the old file or the new one, never a truncated mix.
pub fn write_text_file(path: &Path, text: &str) -> Result<u64, FsError> {
    let name = path.file_name().ok_or(FsError::IsDirectory)?.to_string_lossy();
    let temp = path.with_file_name(format!(".{name}.h3nd0-save"));
    std::fs::write(&temp, text)?;
    if let Err(err) = std::fs::rename(&temp, path) {
        let _ = std::fs::remove_file(&temp);
        return Err(err.into());
    }
    Ok(text.len() as u64)
}

// A name, not a path: no separators, so joining it to a folder can't escape that folder.
pub fn validate_name(name: &str) -> Result<(), FsError> {
    let invalid = || FsError::InvalidName(name.to_string());
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." || trimmed != name {
        return Err(invalid());
    }
    if name.chars().any(|c| c == '/' || c == '\\' || c == '\0' || c.is_control()) {
        return Err(invalid());
    }
    if cfg!(windows) && (name.chars().any(|c| "<>:\"|?*".contains(c)) || name.ends_with('.')) {
        return Err(invalid());
    }
    Ok(())
}

pub fn create_file(dir: &Path, name: &str) -> Result<PathBuf, FsError> {
    validate_name(name)?;
    let path = dir.join(name);
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(_) => Ok(path),
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Err(FsError::AlreadyExists(name.to_string())),
        Err(err) => Err(err.into()),
    }
}

pub fn create_dir(dir: &Path, name: &str) -> Result<PathBuf, FsError> {
    validate_name(name)?;
    let path = dir.join(name);
    match std::fs::create_dir(&path) {
        Ok(()) => Ok(path),
        Err(err) if err.kind() == io::ErrorKind::AlreadyExists => Err(FsError::AlreadyExists(name.to_string())),
        Err(err) => Err(err.into()),
    }
}

pub fn rename_entry(path: &Path, new_name: &str) -> Result<PathBuf, FsError> {
    validate_name(new_name)?;
    let target = path.parent().ok_or(FsError::IsWorkspaceRoot)?.join(new_name);
    // Case-only renames ("a.ts" → "A.ts") are the same file on Windows and macOS, so allow them.
    let same_file = target.to_string_lossy().to_lowercase() == path.to_string_lossy().to_lowercase();
    if target.exists() && !same_file {
        return Err(FsError::AlreadyExists(new_name.to_string()));
    }
    std::fs::rename(path, &target)?;
    Ok(target)
}

// Same name, different folder. Paths come canonical from the caller, so starts_with is reliable.
pub fn move_entry(path: &Path, dest_dir: &Path) -> Result<PathBuf, FsError> {
    if dest_dir.starts_with(path) {
        return Err(FsError::MoveIntoSelf);
    }
    let name = path.file_name().ok_or(FsError::IsWorkspaceRoot)?;
    let target = dest_dir.join(name);
    if target == path {
        return Ok(target);
    }
    if target.exists() {
        return Err(FsError::AlreadyExists(name.to_string_lossy().into_owned()));
    }
    std::fs::rename(path, &target)?;
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn move_puts_the_entry_in_the_folder() {
        let dir = TempDir::new("move");
        let file = dir.file("a.ts", b"a");
        let dest = dir.dir("src");
        let moved = move_entry(&file, &dest).unwrap();
        assert_eq!(moved, dest.join("a.ts"));
        assert!(!file.exists());
    }

    #[test]
    fn move_refuses_to_clobber_or_nest_a_folder_in_itself() {
        let dir = TempDir::new("move-guard");
        let src = dir.dir("src");
        let inner = dir.dir("src/inner");
        dir.file("a.ts", b"top");
        dir.file("src/a.ts", b"nested");
        assert!(matches!(move_entry(&dir.path().join("a.ts"), &src), Err(FsError::AlreadyExists(_))));
        assert!(matches!(move_entry(&src, &inner), Err(FsError::MoveIntoSelf)));
        assert!(matches!(move_entry(&src, &src), Err(FsError::MoveIntoSelf)));
    }

    #[test]
    fn write_replaces_the_file_and_leaves_no_temp_behind() {
        let dir = TempDir::new("write");
        let path = dir.file("a.ts", b"old");
        assert_eq!(write_text_file(&path, "new\r\n").unwrap(), 5);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "new\r\n");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn names_with_separators_or_dots_are_rejected() {
        for bad in ["", " ", ".", "..", "a/b", "a\\b", "../x", " lead", "trail "] {
            assert!(matches!(validate_name(bad), Err(FsError::InvalidName(_))), "{bad:?}");
        }
        assert!(validate_name(".gitignore").is_ok());
        assert!(validate_name("main.rs").is_ok());
    }

    #[test]
    fn create_file_refuses_to_overwrite() {
        let dir = TempDir::new("create");
        dir.file("a.ts", b"keep me");
        assert!(matches!(create_file(dir.path(), "a.ts"), Err(FsError::AlreadyExists(_))));
        assert_eq!(std::fs::read_to_string(dir.path().join("a.ts")).unwrap(), "keep me");
        assert!(create_file(dir.path(), "b.ts").unwrap().is_file());
        assert!(create_dir(dir.path(), "src").unwrap().is_dir());
    }

    #[test]
    fn rename_refuses_to_clobber_but_allows_case_changes() {
        let dir = TempDir::new("rename");
        let a = dir.file("a.ts", b"a");
        dir.file("b.ts", b"b");
        assert!(matches!(rename_entry(&a, "b.ts"), Err(FsError::AlreadyExists(_))));
        let renamed = rename_entry(&a, "A.ts").unwrap();
        assert_eq!(std::fs::read_to_string(renamed).unwrap(), "a");
    }

    #[test]
    fn reads_utf8_text() {
        let dir = TempDir::new("utf8");
        let path = dir.file("a.ts", "const π = 3.14;\n".as_bytes());
        let file = read_text_file(&path).unwrap();
        assert_eq!(file.text, "const π = 3.14;\n");
        assert_eq!(file.size_bytes, 17);
    }

    #[test]
    fn missing_file_is_not_found() {
        let dir = TempDir::new("missing");
        assert!(matches!(read_text_file(&dir.path().join("nope.ts")), Err(FsError::NotFound)));
    }

    #[test]
    fn directory_is_rejected() {
        let dir = TempDir::new("dir");
        assert!(matches!(read_text_file(dir.path()), Err(FsError::IsDirectory)));
    }

    #[test]
    fn nul_byte_means_binary() {
        let dir = TempDir::new("binary");
        let path = dir.file("img.png", b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR");
        assert!(matches!(read_text_file(&path), Err(FsError::Binary)));
    }

    #[test]
    fn invalid_utf8_is_rejected() {
        let dir = TempDir::new("latin1");
        let path = dir.file("old.txt", b"caf\xe9");
        assert!(matches!(read_text_file(&path), Err(FsError::NotUtf8)));
    }

    #[test]
    fn error_serializes_as_kind_and_message() {
        let json = serde_json::to_string(&FsError::NotFound).unwrap();
        assert_eq!(json, r#"{"kind":"notFound","message":"File not found"}"#);
    }

    fn names(entries: &[DirEntry]) -> Vec<&str> {
        entries.iter().map(|e| e.name.as_str()).collect()
    }

    #[test]
    fn lists_folders_first_then_case_insensitive() {
        let dir = TempDir::new("list-order");
        dir.file("b.ts", b"");
        dir.file("A.ts", b"");
        dir.dir("zeta");
        dir.dir("Alpha");
        assert_eq!(names(&list_dir(dir.path()).unwrap()), ["Alpha", "zeta", "A.ts", "b.ts"]);
    }

    #[test]
    fn honours_gitignore_hides_dot_git_shows_dotfiles() {
        let dir = TempDir::new("list-ignore");
        dir.file(".gitignore", b"node_modules/\n*.log\n");
        dir.file("node_modules/pkg/index.js", b"");
        dir.file("debug.log", b"");
        dir.file(".git/HEAD", b"ref: refs/heads/main\n");
        dir.file(".env.example", b"");
        dir.file("main.go", b"");
        assert_eq!(names(&list_dir(dir.path()).unwrap()), [".env.example", ".gitignore", "main.go"]);
    }

    #[test]
    fn root_gitignore_applies_inside_subfolders() {
        let dir = TempDir::new("list-nested");
        dir.file(".gitignore", b"*.log\n");
        dir.file("src/app.ts", b"");
        dir.file("src/trace.log", b"");
        assert_eq!(names(&list_dir(&dir.path().join("src")).unwrap()), ["app.ts"]);
    }

    #[test]
    fn listing_a_file_is_rejected() {
        let dir = TempDir::new("list-file");
        let file = dir.file("a.ts", b"");
        assert!(matches!(list_dir(&file), Err(FsError::NotADirectory)));
    }
}
