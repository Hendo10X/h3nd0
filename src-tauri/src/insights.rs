use ignore::{WalkBuilder, WalkState};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Instant;

const MAX_FILES: usize = 100_000;
const MAX_COUNTED_BYTES: u64 = 16 * 1024 * 1024;
const SNIFF_BYTES: usize = 8 * 1024;
const LARGEST: usize = 5;

// Keep in sync with ProjectInsights in src/core/insights.ts.
#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInsights {
    pub files: usize,
    pub lines: u64,
    pub bytes: u64,
    pub languages: Vec<LanguageStat>,
    pub largest: Vec<FileStat>,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LanguageStat {
    pub name: &'static str,
    pub files: usize,
    pub lines: u64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub rel: String,
    pub lines: u64,
    pub bytes: u64,
}

pub fn language_for(path: &Path) -> &'static str {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "ts" | "tsx" | "mts" | "cts" => "TypeScript",
        "js" | "jsx" | "mjs" | "cjs" => "JavaScript",
        "py" | "pyi" => "Python",
        "go" => "Go",
        "rs" => "Rust",
        "json" | "jsonc" => "JSON",
        "css" | "scss" | "sass" | "less" => "CSS",
        "html" | "htm" => "HTML",
        "md" | "markdown" | "mdx" => "Markdown",
        "yml" | "yaml" => "YAML",
        "toml" => "TOML",
        "sh" | "bash" | "zsh" | "ps1" => "Shell",
        "java" => "Java",
        "kt" | "kts" => "Kotlin",
        "swift" => "Swift",
        "c" | "h" => "C",
        "cpp" | "cc" | "cxx" | "hpp" => "C++",
        "cs" => "C#",
        "rb" => "Ruby",
        "php" => "PHP",
        "sql" => "SQL",
        "vue" => "Vue",
        "svelte" => "Svelte",
        _ => "Other",
    }
}

// Newlines, plus one for a last line without a trailing newline. Binary files count as None.
pub fn count_lines(reader: &mut impl Read) -> std::io::Result<Option<u64>> {
    let mut buf = vec![0u8; 64 * 1024];
    let mut lines = 0u64;
    let mut seen = 0usize;
    let mut last = b'\n';
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        if seen < SNIFF_BYTES && chunk[..n.min(SNIFF_BYTES - seen)].contains(&0) {
            return Ok(None);
        }
        seen += n;
        lines += chunk.iter().filter(|&&b| b == b'\n').count() as u64;
        last = chunk[n - 1];
    }
    if seen > 0 && last != b'\n' {
        lines += 1;
    }
    Ok(Some(lines))
}

pub fn collect(root: &Path) -> ProjectInsights {
    let started = Instant::now();
    let files = AtomicUsize::new(0);
    let truncated = AtomicBool::new(false);
    let stats: Mutex<Vec<(FileStat, &'static str)>> = Mutex::new(Vec::new());

    WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .build_parallel()
        .run(|| {
            Box::new(|result| {
                let Ok(entry) = result else { return WalkState::Continue };
                if !entry.file_type().is_some_and(|t| t.is_file()) {
                    return WalkState::Continue;
                }
                if files.fetch_add(1, Ordering::Relaxed) >= MAX_FILES {
                    truncated.store(true, Ordering::Relaxed);
                    return WalkState::Quit;
                }
                let Ok(meta) = entry.metadata() else { return WalkState::Continue };
                let bytes = meta.len();
                let lines = if bytes > MAX_COUNTED_BYTES {
                    None
                } else {
                    std::fs::File::open(entry.path()).ok().and_then(|mut f| count_lines(&mut f).ok().flatten())
                };
                if let Some(lines) = lines {
                    let rel = entry.path().strip_prefix(root).unwrap_or(entry.path()).to_string_lossy().into_owned();
                    stats.lock().unwrap_or_else(|e| e.into_inner()).push((FileStat { rel, lines, bytes }, language_for(entry.path())));
                }
                WalkState::Continue
            })
        });

    let stats = stats.into_inner().unwrap_or_else(|e| e.into_inner());
    let mut by_language: HashMap<&'static str, LanguageStat> = HashMap::new();
    let (mut total_lines, mut total_bytes) = (0u64, 0u64);
    for (file, language) in &stats {
        total_lines += file.lines;
        total_bytes += file.bytes;
        let entry = by_language.entry(language).or_insert(LanguageStat { name: language, files: 0, lines: 0 });
        entry.files += 1;
        entry.lines += file.lines;
    }
    let mut languages: Vec<LanguageStat> = by_language.into_values().collect();
    languages.sort_by(|a, b| b.lines.cmp(&a.lines).then(a.name.cmp(b.name)));

    let mut largest: Vec<FileStat> = stats.into_iter().map(|(file, _)| file).collect();
    largest.sort_by(|a, b| b.lines.cmp(&a.lines).then_with(|| a.rel.cmp(&b.rel)));
    largest.truncate(LARGEST);

    ProjectInsights {
        files: files.load(Ordering::Relaxed).min(MAX_FILES),
        lines: total_lines,
        bytes: total_bytes,
        languages,
        largest,
        truncated: truncated.into_inner(),
        elapsed_ms: started.elapsed().as_millis() as u64,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::io::Cursor;

    fn lines(text: &[u8]) -> Option<u64> {
        count_lines(&mut Cursor::new(text.to_vec())).unwrap()
    }

    #[test]
    fn counts_lines_with_and_without_a_final_newline() {
        assert_eq!(lines(b""), Some(0));
        assert_eq!(lines(b"one"), Some(1));
        assert_eq!(lines(b"one\n"), Some(1));
        assert_eq!(lines(b"one\r\ntwo"), Some(2));
    }

    #[test]
    fn binary_files_are_not_counted() {
        assert_eq!(lines(b"PNG\0\0data"), None);
    }

    #[test]
    fn maps_extensions_to_languages() {
        assert_eq!(language_for(Path::new("a/App.TSX")), "TypeScript");
        assert_eq!(language_for(Path::new("main.rs")), "Rust");
        assert_eq!(language_for(Path::new("LICENSE")), "Other");
    }

    #[test]
    fn totals_languages_and_largest_files_respecting_gitignore() {
        let tmp = TempDir::new("insights");
        tmp.file(".gitignore", b"dist/\n");
        tmp.file("src/a.ts", b"1\n2\n3\n");
        tmp.file("src/b.ts", b"1\n");
        tmp.file("main.rs", b"1\n2\n");
        tmp.file("dist/bundle.js", b"ignored\nignored\n");
        tmp.file("logo.png", b"\x89PNG\0\0");
        let insights = collect(tmp.path());

        assert_eq!(insights.lines, 3 + 1 + 2 + 1);
        let ts = insights.languages.iter().find(|l| l.name == "TypeScript").unwrap();
        assert_eq!((ts.files, ts.lines), (2, 4));
        assert!(insights.languages.iter().all(|l| l.name != "JavaScript"));
        assert_eq!(insights.largest[0].rel.replace('\\', "/"), "src/a.ts");
        assert!(!insights.truncated);
    }
}
