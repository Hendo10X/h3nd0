use crate::fs::FsError;
use crate::lsp::find_on_path;
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

const MAX_LINE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub struct AgentSpec {
    pub name: &'static str,
    pub program: PathBuf,
    pub args: Vec<&'static str>,
}

// Agents come from PATH only, never from the open project: an agent edits your files, so a
// folder must not be able to ship its own "agent" binary.
pub fn find_agent(kind: &str) -> Option<AgentSpec> {
    match kind {
        "claude" => find_on_path("claude-code-acp").map(|program| AgentSpec { name: "Claude Code", program, args: vec![] }),
        "gemini" => find_on_path("gemini").map(|program| AgentSpec { name: "Gemini CLI", program, args: vec!["--experimental-acp"] }),
        _ => None,
    }
}

pub const KINDS: [&str; 2] = ["claude", "gemini"];

pub fn install_hint(kind: &str) -> &'static str {
    match kind {
        "claude" => "Claude needs its ACP adapter: npm install -g @zed-industries/claude-code-acp",
        "gemini" => "Gemini needs its CLI: npm install -g @google/gemini-cli",
        _ => "Unknown agent",
    }
}

// ACP over stdio: one JSON-RPC message per line, unlike LSP's Content-Length headers.
pub fn encode(message: &str) -> Vec<u8> {
    let mut out = message.replace('\n', " ").into_bytes();
    out.push(b'\n');
    out
}

pub fn read_message(reader: &mut impl BufRead) -> io::Result<Option<String>> {
    let mut line = String::new();
    loop {
        line.clear();
        let n = reader.read_line(&mut line)?;
        if n == 0 {
            return Ok(None);
        }
        if line.len() > MAX_LINE_BYTES {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "message too large"));
        }
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            return Ok(Some(trimmed.to_string()));
        }
    }
}

struct Agent {
    stdin: ChildStdin,
    child: Child,
}

impl Drop for Agent {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
pub struct Agents {
    next_id: AtomicU32,
    agents: Mutex<HashMap<u32, Agent>>,
}

impl Agents {
    fn agents(&self) -> MutexGuard<'_, HashMap<u32, Agent>> {
        self.agents.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn spawn(
        self: &Arc<Self>,
        spec: &AgentSpec,
        cwd: &Path,
        env: &[(&str, String)],
        on_message: impl Fn(String) + Send + 'static,
        on_exit: impl FnOnce() + Send + 'static,
    ) -> Result<u32, FsError> {
        let mut command = Command::new(&spec.program);
        command.args(&spec.args).current_dir(cwd).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // Only this child process sees the key; it never enters h3nd0's own environment.
        for (name, value) in env {
            command.env(name, value);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn()?;
        let stdin = child.stdin.take().ok_or_else(|| FsError::io("no stdin"))?;
        let stdout = child.stdout.take().ok_or_else(|| FsError::io("no stdout"))?;
        let stderr = child.stderr.take().ok_or_else(|| FsError::io("no stderr"))?;

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        self.agents().insert(id, Agent { stdin, child });

        let name = spec.name;
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                eprintln!("[agent {name}] {line}");
            }
        });

        let agents = Arc::clone(self);
        std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            while let Ok(Some(message)) = read_message(&mut reader) {
                on_message(message);
            }
            let agent = agents.agents().remove(&id);
            drop(agent);
            on_exit();
        });

        Ok(id)
    }

    pub fn send(&self, id: u32, message: &str) -> Result<(), FsError> {
        let mut agents = self.agents();
        let agent = agents.get_mut(&id).ok_or(FsError::ServerStopped)?;
        agent.stdin.write_all(&encode(message))?;
        agent.stdin.flush()?;
        Ok(())
    }

    pub fn stop(&self, id: u32) {
        let agent = self.agents().remove(&id);
        drop(agent);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn one_message_per_line() {
        let mut bytes = encode(r#"{"id":1}"#);
        bytes.extend(encode(r#"{"id":2}"#));
        let mut stream = Cursor::new(bytes);
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some(r#"{"id":1}"#));
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some(r#"{"id":2}"#));
        assert_eq!(read_message(&mut stream).unwrap(), None);
    }

    #[test]
    fn blank_lines_and_crlf_are_ignored() {
        let mut stream = Cursor::new(b"\r\n\n{\"a\":1}\r\n".to_vec());
        assert_eq!(read_message(&mut stream).unwrap().as_deref(), Some(r#"{"a":1}"#));
    }

    #[test]
    fn a_newline_inside_a_message_cannot_split_it() {
        let encoded = encode("{\"text\":\n1}");
        assert_eq!(encoded.iter().filter(|&&b| b == b'\n').count(), 1);
    }

    #[test]
    fn unknown_agents_have_no_spec() {
        assert_eq!(find_agent("hal9000"), None);
    }
}
