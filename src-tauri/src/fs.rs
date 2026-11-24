//! Pure file-system operations: no Tauri, no app state. Callers authorize paths first (access.rs).

use serde::Serialize;
use serde::ser::SerializeStruct;
use std::io;
use std::path::Path;

/// Refuse to load anything bigger into the webview. Large file mode (5 MB, no highlighting)
/// covers big source files; past this cap it's almost certainly a log dump or a data file.
const MAX_OPEN_BYTES: u64 = 64 * 1024 * 1024;

/// Git's heuristic: a NUL byte in the first 8 KB means "binary".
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
    #[error("I/O error: {0}")]
    Io(String),
}

impl FsError {
    /// Stable machine-readable tag the frontend can switch on. Messages may change; kinds don't.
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

/// Crosses the IPC boundary as `{ kind, message }`, which the TS side types as `FsError`.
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
    // Refuse rather than decode lossily: replacing bad bytes with U+FFFD would corrupt the file on save.
    let text = String::from_utf8(bytes).map_err(|_| FsError::NotUtf8)?;

    Ok(TextFile { path: path.to_string_lossy().into_owned(), text, size_bytes: size })
}

/// One level of a folder, for the lazily-expanded file tree. Folders first, then
/// case-insensitive by name. Skips `.git` and anything the folder's ignore files exclude.
pub fn list_dir(dir: &Path) -> Result<Vec<DirEntry>, FsError> {
    if !std::fs::metadata(dir)?.is_dir() {
        return Err(FsError::NotADirectory);
    }

    let walker = ignore::WalkBuilder::new(dir)
        .max_depth(Some(1))
        .hidden(false) // show dotfiles (.github, .env.example), as VS Code does
        .require_git(false) // honour .gitignore even in a folder that isn't a git repo
        .filter_entry(|entry| entry.file_name() != ".git")
        .build();

    let mut entries: Vec<DirEntry> = walker
        // An unreadable entry (permissions, a broken link) is skipped, not fatal to the whole folder.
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn reads_utf8_text() {
        let dir = TempDir::new("utf8");
        let path = dir.file("a.ts", "const π = 3.14;\n".as_bytes());
        let file = read_text_file(&path).unwrap();
        assert_eq!(file.text, "const π = 3.14;\n");
        assert_eq!(file.size_bytes, 17); // π is 2 bytes in UTF-8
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
        let path = dir.file("old.txt", b"caf\xe9"); // "café" in Latin-1, not UTF-8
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
