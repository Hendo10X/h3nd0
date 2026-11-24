use crate::fs::FsError;
use grep_matcher::{LineTerminator, Matcher};
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::Lossy;
use grep_searcher::{BinaryDetection, SearcherBuilder};
use ignore::{WalkBuilder, WalkState};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

pub const MAX_LISTED_FILES: usize = 100_000;
pub const MAX_MATCHES: usize = 20_000;
const MAX_SEARCHED_BYTES: u64 = 64 * 1024 * 1024;
const PREVIEW_BYTES: usize = 240;
const PREVIEW_LEAD_BYTES: usize = 40;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileList {
    pub files: Vec<String>,
    pub truncated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub pattern: String,
    pub regex: bool,
    pub case_sensitive: bool,
    pub whole_word: bool,
}

// Columns and ranges are UTF-16 offsets, which is what JS strings and CodeMirror use.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LineMatch {
    pub line: u64,
    pub column: u32,
    pub end_column: u32,
    pub preview: String,
    pub preview_cut: bool,
    pub ranges: Vec<[u32; 2]>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileMatches {
    pub path: String,
    pub rel: String,
    pub lines: Vec<LineMatch>,
}

#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchSummary {
    pub files: usize,
    pub matches: usize,
    pub truncated: bool,
    pub cancelled: bool,
}

fn walker(root: &Path) -> WalkBuilder {
    let mut builder = WalkBuilder::new(root);
    builder.hidden(false).require_git(false).filter_entry(|entry| entry.file_name() != ".git");
    builder
}

fn relative(root: &Path, path: &Path) -> String {
    path.strip_prefix(root).unwrap_or(path).to_string_lossy().into_owned()
}

pub fn list_files(root: &Path, limit: usize) -> FileList {
    let files = Mutex::new(Vec::new());
    let truncated = AtomicBool::new(false);

    walker(root).build_parallel().run(|| {
        Box::new(|result| {
            let Ok(entry) = result else { return WalkState::Continue };
            if !entry.file_type().is_some_and(|t| t.is_file()) {
                return WalkState::Continue;
            }
            let mut files = files.lock().unwrap_or_else(|e| e.into_inner());
            if files.len() >= limit {
                truncated.store(true, Ordering::Relaxed);
                return WalkState::Quit;
            }
            files.push(relative(root, entry.path()));
            WalkState::Continue
        })
    });

    let mut files = files.into_inner().unwrap_or_else(|e| e.into_inner());
    files.sort_unstable();
    FileList { files, truncated: truncated.into_inner() }
}

pub fn build_matcher(query: &SearchQuery) -> Result<RegexMatcher, FsError> {
    RegexMatcherBuilder::new()
        .fixed_strings(!query.regex)
        .case_insensitive(!query.case_sensitive)
        .word(query.whole_word)
        .line_terminator(Some(b'\n'))
        .crlf(true)
        .build(&query.pattern)
        .map_err(|err| FsError::InvalidPattern(err.to_string()))
}

pub fn search(
    root: &Path,
    matcher: &RegexMatcher,
    limit: usize,
    cancelled: &(dyn Fn() -> bool + Sync),
    emit: &(dyn Fn(FileMatches) + Sync),
) -> SearchSummary {
    let files = AtomicUsize::new(0);
    let matches = AtomicUsize::new(0);
    let truncated = AtomicBool::new(false);

    walker(root).build_parallel().run(|| {
        let mut searcher = SearcherBuilder::new()
            .binary_detection(BinaryDetection::quit(b'\x00'))
            // Must match the matcher's crlf(true), or every search fails with a config error.
            .line_terminator(LineTerminator::crlf())
            .line_number(true)
            .build();
        let matcher = matcher.clone();
        let (files, matches, truncated) = (&files, &matches, &truncated);

        Box::new(move |result| {
            if cancelled() {
                return WalkState::Quit;
            }
            let Ok(entry) = result else { return WalkState::Continue };
            if !entry.file_type().is_some_and(|t| t.is_file()) {
                return WalkState::Continue;
            }
            if entry.metadata().map_or(true, |m| m.len() > MAX_SEARCHED_BYTES) {
                return WalkState::Continue;
            }

            let mut lines = Vec::new();
            let sink = Lossy(|line_number, line: &str| {
                if cancelled() {
                    return Ok(false);
                }
                if matches.load(Ordering::Relaxed) >= limit {
                    truncated.store(true, Ordering::Relaxed);
                    return Ok(false);
                }
                let line = line.trim_end_matches(['\r', '\n']);
                let mut ranges = Vec::new();
                let _ = matcher.find_iter(line.as_bytes(), |m| {
                    ranges.push((m.start(), m.end()));
                    true
                });
                if let Some(found) = line_match(line_number, line, &ranges) {
                    matches.fetch_add(ranges.len(), Ordering::Relaxed);
                    lines.push(found);
                }
                Ok(true)
            });
            let _ = searcher.search_path(&matcher, entry.path(), sink);

            if !lines.is_empty() {
                files.fetch_add(1, Ordering::Relaxed);
                emit(FileMatches {
                    path: entry.path().to_string_lossy().into_owned(),
                    rel: relative(root, entry.path()),
                    lines,
                });
            }
            if truncated.load(Ordering::Relaxed) { WalkState::Quit } else { WalkState::Continue }
        })
    });

    SearchSummary {
        files: files.into_inner(),
        matches: matches.into_inner(),
        truncated: truncated.into_inner(),
        cancelled: cancelled(),
    }
}

fn utf16_len(s: &str) -> u32 {
    s.encode_utf16().count() as u32
}

fn floor_boundary(s: &str, mut i: usize) -> usize {
    while !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

fn line_match(line_number: u64, line: &str, ranges: &[(usize, usize)]) -> Option<LineMatch> {
    let &(first_start, first_end) = ranges.first()?;

    let (start, preview_cut) = if line.len() <= PREVIEW_BYTES || first_start < PREVIEW_BYTES - PREVIEW_LEAD_BYTES {
        (line.len() - line.trim_start().len(), false)
    } else {
        (floor_boundary(line, first_start - PREVIEW_LEAD_BYTES), true)
    };
    let end = floor_boundary(line, (start + PREVIEW_BYTES).min(line.len()));
    let preview = &line[start..end];

    let to_preview = |byte: usize| utf16_len(&line[start..byte.clamp(start, end)]);
    let ranges = ranges
        .iter()
        .filter(|&&(s, e)| e > start && s < end)
        .map(|&(s, e)| [to_preview(s), to_preview(e)])
        .collect();

    Some(LineMatch {
        line: line_number,
        column: utf16_len(&line[..first_start]),
        end_column: utf16_len(&line[..first_end]),
        preview: preview.to_owned(),
        preview_cut,
        ranges,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    fn query(pattern: &str) -> SearchQuery {
        SearchQuery { pattern: pattern.into(), regex: false, case_sensitive: false, whole_word: false }
    }

    fn run(root: &Path, q: &SearchQuery, limit: usize) -> (Vec<FileMatches>, SearchSummary) {
        let found = Mutex::new(Vec::new());
        let matcher = build_matcher(q).unwrap();
        let summary = search(root, &matcher, limit, &|| false, &|f| found.lock().unwrap().push(f));
        let mut found = found.into_inner().unwrap();
        found.sort_by(|a, b| a.rel.cmp(&b.rel));
        (found, summary)
    }

    #[test]
    fn list_files_is_relative_sorted_and_respects_gitignore() {
        let tmp = TempDir::new("list-files");
        tmp.file(".gitignore", b"dist/\n");
        tmp.file("src/b.ts", b"");
        tmp.file("src/a.ts", b"");
        tmp.file("dist/out.js", b"");
        tmp.file(".git/HEAD", b"");
        let list = list_files(tmp.path(), 100);
        let sep = std::path::MAIN_SEPARATOR;
        assert_eq!(list.files, vec![".gitignore".to_string(), format!("src{sep}a.ts"), format!("src{sep}b.ts")]);
        assert!(!list.truncated);
    }

    #[test]
    fn list_files_stops_at_the_limit() {
        let tmp = TempDir::new("list-limit");
        for i in 0..5 {
            tmp.file(&format!("f{i}.txt"), b"");
        }
        let list = list_files(tmp.path(), 3);
        assert_eq!(list.files.len(), 3);
        assert!(list.truncated);
    }

    #[test]
    fn finds_literal_matches_case_insensitively_by_default() {
        let tmp = TempDir::new("search-literal");
        tmp.file("a.ts", b"const Foo = 1;\nfoo.bar(foo);\nnothing\n");
        let (found, summary) = run(tmp.path(), &query("foo"), 100);
        assert_eq!(summary, SearchSummary { files: 1, matches: 3, truncated: false, cancelled: false });
        let lines = &found[0].lines;
        assert_eq!(lines[0], LineMatch {
            line: 1,
            column: 6,
            end_column: 9,
            preview: "const Foo = 1;".into(),
            preview_cut: false,
            ranges: vec![[6, 9]],
        });
        assert_eq!(lines[1].ranges, vec![[0, 3], [8, 11]]);
    }

    #[test]
    fn case_sensitive_and_whole_word_options_narrow_results() {
        let tmp = TempDir::new("search-options");
        tmp.file("a.ts", b"Foo foo foobar\n");
        let mut q = query("foo");
        q.case_sensitive = true;
        assert_eq!(run(tmp.path(), &q, 100).1.matches, 2);
        q.whole_word = true;
        assert_eq!(run(tmp.path(), &q, 100).1.matches, 1);
    }

    #[test]
    fn regex_mode_and_literal_mode_differ() {
        let tmp = TempDir::new("search-regex");
        tmp.file("a.ts", b"a.c abc\n");
        assert_eq!(run(tmp.path(), &query("a.c"), 100).1.matches, 1);
        let mut q = query("a.c");
        q.regex = true;
        assert_eq!(run(tmp.path(), &q, 100).1.matches, 2);
    }

    #[test]
    fn invalid_regex_is_an_error_not_a_panic() {
        let mut q = query("(unclosed");
        q.regex = true;
        assert!(matches!(build_matcher(&q), Err(FsError::InvalidPattern(_))));
    }

    #[test]
    fn skips_binary_and_gitignored_files() {
        let tmp = TempDir::new("search-skip");
        tmp.file(".gitignore", b"ignored.txt\n");
        tmp.file("ignored.txt", b"needle\n");
        tmp.file("image.bin", b"\x00needle\n");
        tmp.file("ok.txt", b"needle\n");
        let (found, _) = run(tmp.path(), &query("needle"), 100);
        assert_eq!(found.iter().map(|f| f.rel.as_str()).collect::<Vec<_>>(), vec!["ok.txt"]);
    }

    #[test]
    fn stops_at_the_match_limit() {
        let tmp = TempDir::new("search-limit");
        tmp.file("a.txt", "x\n".repeat(50).as_bytes());
        let (_, summary) = run(tmp.path(), &query("x"), 10);
        assert!(summary.truncated);
        assert_eq!(summary.matches, 10);
    }

    #[test]
    fn columns_are_utf16_offsets() {
        let m = line_match(1, "é😀 x", &[("é😀 ".len(), "é😀 x".len())]).unwrap();
        assert_eq!((m.column, m.end_column), (4, 5));
        assert_eq!(m.ranges, vec![[4, 5]]);
    }

    #[test]
    fn long_lines_preview_around_the_first_match() {
        let line = format!("{}needle{}", "a".repeat(1000), "b".repeat(1000));
        let m = line_match(1, &line, &[(1000, 1006)]).unwrap();
        assert!(m.preview_cut);
        assert_eq!(m.column, 1000);
        assert_eq!(m.ranges, vec![[40, 46]]);
        assert_eq!(m.preview.len(), PREVIEW_BYTES);
    }

    #[test]
    fn preview_trims_indentation() {
        let m = line_match(3, "    return x;", &[(11, 12)]).unwrap();
        assert_eq!(m.preview, "return x;");
        assert_eq!(m.ranges, vec![[7, 8]]);
        assert_eq!(m.column, 11);
    }
}
