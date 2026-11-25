use crate::fs::FsError;
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

const MAX_MESSAGE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub struct ServerSpec {
    pub name: &'static str,
    pub program: PathBuf,
    pub args: Vec<&'static str>,
}

// The webview names a language family, never a program: Rust decides what runs.
pub fn find_server(family: &str, root: &Path) -> Option<ServerSpec> {
    match family {
        "typescript" => typescript_server(root),
        "python" => find_program("basedpyright-langserver", root)
            .map(|program| ServerSpec { name: "basedpyright", program, args: vec!["--stdio"] })
            .or_else(|| {
                find_program("pyright-langserver", root)
                    .map(|program| ServerSpec { name: "pyright", program, args: vec!["--stdio"] })
            }),
        "go" => find_program("gopls", root).map(|program| ServerSpec { name: "gopls", program, args: vec!["serve"] }),
        _ => None,
    }
}

fn typescript_server(root: &Path) -> Option<ServerSpec> {
    // TypeScript 7 (the native port) ships its own language server.
    if typescript_major(root).is_some_and(|major| major >= 7) {
        if let Some(program) = local_bin(root, "tsc") {
            return Some(ServerSpec { name: "tsc", program, args: vec!["--lsp", "--stdio"] });
        }
    }
    find_program("typescript-language-server", root)
        .map(|program| ServerSpec { name: "typescript-language-server", program, args: vec!["--stdio"] })
}

fn typescript_major(root: &Path) -> Option<u32> {
    let manifest = std::fs::read_to_string(root.join("node_modules/typescript/package.json")).ok()?;
    let start = manifest.find("\"version\"")?;
    let rest = &manifest[start + "\"version\"".len()..];
    let digits: String =
        rest.trim_start_matches(|c: char| c == ':' || c == '"' || c.is_whitespace()).chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

fn executable_names(name: &str) -> Vec<String> {
    if cfg!(windows) { vec![format!("{name}.exe"), format!("{name}.cmd")] } else { vec![name.to_string()] }
}

fn local_bin(root: &Path, name: &str) -> Option<PathBuf> {
    let bin = root.join("node_modules").join(".bin");
    executable_names(name).into_iter().map(|n| bin.join(n)).find(|p| p.is_file())
}

fn find_program(name: &str, root: &Path) -> Option<PathBuf> {
    local_bin(root, name).or_else(|| find_on_path(name))
}

pub fn find_on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .flat_map(|dir| executable_names(name).into_iter().map(move |n| dir.join(n)))
        .find(|p| p.is_file())
}

pub fn encode(message: &str) -> Vec<u8> {
    let mut out = format!("Content-Length: {}\r\n\r\n", message.len()).into_bytes();
    out.extend_from_slice(message.as_bytes());
    out
}

// Ok(None) means the stream ended cleanly between messages.
pub fn read_message(reader: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut length = None;
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return if length.is_none() { Ok(None) } else { Err(io::ErrorKind::UnexpectedEof.into()) };
        }
        let header = line.trim_end();
        if header.is_empty() {
            break;
        }
        if let Some((name, value)) = header.split_once(':') {
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse::<usize>().ok();
            }
        }
    }
    let length = length.ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "missing Content-Length"))?;
    if length > MAX_MESSAGE_BYTES {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "message too large"));
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body)?;
    String::from_utf8(body).map(Some).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}

struct Server {
    stdin: ChildStdin,
    child: Child,
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
pub struct LspServers {
    next_id: AtomicU32,
    servers: Mutex<HashMap<u32, Server>>,
}

impl LspServers {
    fn servers(&self) -> MutexGuard<'_, HashMap<u32, Server>> {
        self.servers.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn spawn(
        self: &Arc<Self>,
        spec: &ServerSpec,
        root: &Path,
        on_message: impl Fn(String) + Send + 'static,
        on_exit: impl FnOnce() + Send + 'static,
    ) -> Result<u32, FsError> {
        let mut command = Command::new(&spec.program);
        command.args(&spec.args).current_dir(root).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // A GUI app spawning a console program would otherwise flash a console window.
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn()?;
        let stdin = child.stdin.take().ok_or_else(|| FsError::io("no stdin"))?;
        let stdout = child.stdout.take().ok_or_else(|| FsError::io("no stdout"))?;
        let stderr = child.stderr.take().ok_or_else(|| FsError::io("no stderr"))?;

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        self.servers().insert(id, Server { stdin, child });

        let name = spec.name;
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                eprintln!("[lsp {name}] {line}");
            }
        });

        // stdout closing means the server is gone; that's when we clean up.
        let servers = Arc::clone(self);
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            while let Ok(Some(message)) = read_message(&mut reader) {
                on_message(message);
            }
            let server = servers.servers().remove(&id);
            drop(server);
            on_exit();
        });

        Ok(id)
    }

    pub fn send(&self, id: u32, message: &str) -> Result<(), FsError> {
        let mut servers = self.servers();
        let server = servers.get_mut(&id).ok_or(FsError::ServerStopped)?;
        server.stdin.write_all(&encode(message))?;
        server.stdin.flush()?;
        Ok(())
    }

    pub fn stop(&self, id: u32) {
        let server = self.servers().remove(&id);
        drop(server);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::io::Cursor;

    #[test]
    fn encode_then_read_round_trips() {
        let mut stream = Cursor::new(encode(r#"{"id":1,"text":"héllo"}"#));
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some(r#"{"id":1,"text":"héllo"}"#));
        assert_eq!(read_message(&mut stream).unwrap(), None);
    }

    #[test]
    fn content_length_counts_bytes_not_characters() {
        let encoded = encode("é");
        assert!(encoded.starts_with(b"Content-Length: 2\r\n"));
    }

    #[test]
    fn reads_back_to_back_messages_and_ignores_other_headers() {
        let mut bytes = b"Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n".to_vec();
        bytes.extend(encode("{}"));
        bytes.extend(encode("[1]"));
        let mut stream = Cursor::new(bytes);
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some("{}"));
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some("[1]"));
    }

    #[test]
    fn missing_length_is_an_error() {
        let mut stream = Cursor::new(b"X-Other: 1\r\n\r\n{}".to_vec());
        assert!(read_message(&mut stream).is_err());
    }

    #[test]
    fn truncated_body_is_an_error() {
        let mut stream = Cursor::new(b"Content-Length: 10\r\n\r\n{}".to_vec());
        assert!(read_message(&mut stream).is_err());
    }

    #[test]
    fn typescript_7_uses_its_built_in_server() {
        let tmp = TempDir::new("lsp-ts7");
        tmp.file("node_modules/typescript/package.json", br#"{ "name": "typescript", "version": "7.0.2" }"#);
        let bin = if cfg!(windows) { "node_modules/.bin/tsc.cmd" } else { "node_modules/.bin/tsc" };
        tmp.file(bin, b"");
        let spec = find_server("typescript", tmp.path()).unwrap();
        assert_eq!((spec.name, spec.args), ("tsc", vec!["--lsp", "--stdio"]));
    }

    #[test]
    fn older_typescript_does_not_use_tsc() {
        let tmp = TempDir::new("lsp-ts5");
        tmp.file("node_modules/typescript/package.json", br#"{ "version": "5.9.3" }"#);
        let bin = if cfg!(windows) { "node_modules/.bin/tsc.cmd" } else { "node_modules/.bin/tsc" };
        tmp.file(bin, b"");
        assert_ne!(find_server("typescript", tmp.path()).map(|s| s.name), Some("tsc"));
    }

    // Needs a real server: run with `cargo test -- --ignored`. Uses this repo's TypeScript 7.
    #[test]
    #[ignore]
    fn real_typescript_server_reports_a_type_error() {
        use std::sync::mpsc;
        use std::time::Duration;

        let root = dunce::canonicalize(Path::new(env!("CARGO_MANIFEST_DIR")).join("..")).unwrap();
        let spec = find_server("typescript", &root).expect("no TypeScript server in this repo");
        let servers = Arc::new(LspServers::default());
        let (tx, rx) = mpsc::channel::<String>();
        let id = servers.spawn(&spec, &root, move |m| drop(tx.send(m)), || {}).unwrap();

        let uri = format!("file:///{}/scratch.ts", root.to_string_lossy().replace('\\', "/"));
        let send = |m: String| servers.send(id, &m).unwrap();
        send(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"processId":null,"rootUri":null,"capabilities":{}}}"#.into());
        // Servers block until their own requests are answered, as the JS client does.
        let wait_for = |needle: &str| loop {
            let m = rx.recv_timeout(Duration::from_secs(30)).expect("server went quiet");
            let value: serde_json::Value = serde_json::from_str(&m).unwrap();
            if let (Some(request_id), Some(_)) = (value.get("id"), value.get("method")) {
                send(serde_json::json!({ "jsonrpc": "2.0", "id": request_id, "result": null }).to_string());
                continue;
            }
            if m.contains(needle) {
                break m;
            }
        };
        wait_for(r#""id":1"#);
        send(r#"{"jsonrpc":"2.0","method":"initialized","params":{}}"#.into());
        send(format!(
            r#"{{"jsonrpc":"2.0","method":"textDocument/didOpen","params":{{"textDocument":{{"uri":"{uri}","languageId":"typescript","version":1,"text":"const n: number = \"nope\";"}}}}}}"#
        ));
        // TypeScript 7 uses pull diagnostics: we ask, it answers.
        send(format!(r#"{{"jsonrpc":"2.0","id":2,"method":"textDocument/diagnostic","params":{{"textDocument":{{"uri":"{uri}"}}}}}}"#));
        let diagnostics = wait_for(r#""id":2"#);
        assert!(diagnostics.contains("not assignable"), "{diagnostics}");
        servers.stop(id);
    }

    #[test]
    fn unknown_families_have_no_server() {
        let tmp = TempDir::new("lsp-unknown");
        assert_eq!(find_server("cobol", tmp.path()), None);
    }
}
