//! File system access for the webview. The webview never touches the disk itself.

use serde::Serialize;
use serde::ser::SerializeStruct;
use std::io;
use std::path::{Path, PathBuf};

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

#[derive(Debug, thiserror::Error)]
pub enum FsError {
    #[error("File not found")]
    NotFound,
    #[error("Permission denied")]
    PermissionDenied,
    #[error("That's a folder, not a file")]
    IsDirectory,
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
            Self::TooLarge { .. } => "tooLarge",
            Self::Binary => "binary",
            Self::NotUtf8 => "notUtf8",
            Self::Io(_) => "io",
        }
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

/// IPC command: `invoke("read_text_file", { path })`.
///
/// `async` keeps it off the main thread (sync commands run on it and would freeze the window).
/// `spawn_blocking` then moves the blocking disk read off the async runtime's worker threads.
#[tauri::command]
pub async fn read_text_file(path: PathBuf) -> Result<TextFile, FsError> {
    tauri::async_runtime::spawn_blocking(move || read_text_file_blocking(&path))
        .await
        .map_err(|err| FsError::Io(err.to_string()))?
}

fn read_text_file_blocking(path: &Path) -> Result<TextFile, FsError> {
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

#[cfg(test)]
mod tests {
    use super::*;

    /// A scratch directory unique to this test, removed when dropped.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("h3nd0-test-{}-{name}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn file(&self, name: &str, bytes: &[u8]) -> PathBuf {
            let path = self.0.join(name);
            std::fs::write(&path, bytes).unwrap();
            path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn reads_utf8_text() {
        let dir = TempDir::new("utf8");
        let path = dir.file("a.ts", "const π = 3.14;\n".as_bytes());
        let file = read_text_file_blocking(&path).unwrap();
        assert_eq!(file.text, "const π = 3.14;\n");
        assert_eq!(file.size_bytes, 17); // π is 2 bytes in UTF-8
    }

    #[test]
    fn missing_file_is_not_found() {
        let dir = TempDir::new("missing");
        let err = read_text_file_blocking(&dir.0.join("nope.ts")).unwrap_err();
        assert!(matches!(err, FsError::NotFound));
    }

    #[test]
    fn directory_is_rejected() {
        let dir = TempDir::new("dir");
        assert!(matches!(read_text_file_blocking(&dir.0), Err(FsError::IsDirectory)));
    }

    #[test]
    fn nul_byte_means_binary() {
        let dir = TempDir::new("binary");
        let path = dir.file("img.png", b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR");
        assert!(matches!(read_text_file_blocking(&path), Err(FsError::Binary)));
    }

    #[test]
    fn invalid_utf8_is_rejected() {
        let dir = TempDir::new("latin1");
        let path = dir.file("old.txt", b"caf\xe9"); // "café" in Latin-1, not UTF-8
        assert!(matches!(read_text_file_blocking(&path), Err(FsError::NotUtf8)));
    }

    #[test]
    fn error_serializes_as_kind_and_message() {
        let json = serde_json::to_string(&FsError::NotFound).unwrap();
        assert_eq!(json, r#"{"kind":"notFound","message":"File not found"}"#);
    }
}
