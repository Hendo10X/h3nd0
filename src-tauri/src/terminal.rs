use crate::fs::FsError;
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

const READ_BUFFER: usize = 16 * 1024;

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}

#[derive(Default)]
pub struct Terminals {
    next_id: AtomicU32,
    sessions: Mutex<HashMap<u32, Session>>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(1), cols: cols.max(1), pixel_width: 0, pixel_height: 0 }
}

impl Terminals {
    fn sessions(&self) -> MutexGuard<'_, HashMap<u32, Session>> {
        self.sessions.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn spawn(
        self: &Arc<Self>,
        command: CommandBuilder,
        cols: u16,
        rows: u16,
        on_data: impl Fn(Vec<u8>) + Send + 'static,
        on_exit: impl FnOnce(Option<u32>) + Send + 'static,
    ) -> Result<u32, FsError> {
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(FsError::io)?;
        let mut child = pair.slave.spawn_command(command).map_err(FsError::io)?;
        // Our copy of the slave end must close, or the reader never sees EOF.
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().map_err(FsError::io)?;
        let writer = pair.master.take_writer().map_err(FsError::io)?;
        let killer = child.clone_killer();

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        self.sessions().insert(id, Session { master: pair.master, writer, killer });

        std::thread::spawn(move || {
            let mut buf = vec![0u8; READ_BUFFER];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => on_data(buf[..n].to_vec()),
                }
            }
        });

        // ConPTY doesn't end the reader when the shell exits; closing the master does.
        let terminals = Arc::clone(self);
        std::thread::spawn(move || {
            let code = child.wait().ok().map(|status| status.exit_code());
            let session = terminals.sessions().remove(&id);
            drop(session);
            on_exit(code);
        });

        Ok(id)
    }

    pub fn write(&self, id: u32, data: &[u8]) -> Result<(), FsError> {
        let mut sessions = self.sessions();
        let session = sessions.get_mut(&id).ok_or(FsError::TerminalClosed)?;
        session.writer.write_all(data)?;
        session.writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), FsError> {
        let sessions = self.sessions();
        let session = sessions.get(&id).ok_or(FsError::TerminalClosed)?;
        session.master.resize(size(cols, rows)).map_err(FsError::io)
    }

    pub fn kill(&self, id: u32) {
        let session = self.sessions().remove(&id);
        drop(session);
    }
}

fn on_path(program: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join(program)).find(|candidate| candidate.is_file())
}

pub fn default_shell(cwd: Option<PathBuf>) -> CommandBuilder {
    let mut command = if cfg!(windows) {
        let program = on_path("pwsh.exe").unwrap_or_else(|| PathBuf::from("powershell.exe"));
        let mut c = CommandBuilder::new(program);
        c.arg("-NoLogo");
        c
    } else {
        let mut c = CommandBuilder::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()));
        c.arg("-l");
        c
    };
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    if let Some(dir) = cwd.or_else(home_dir) {
        command.cwd(dir);
    }
    command
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    // ConPTY asks for the cursor position (ESC[6n) and waits for a reply, as a real terminal would send.
    fn answer_cursor_query(terminals: &Terminals, id: u32) {
        if cfg!(windows) {
            let _ = terminals.write(id, b"[1;1R");
        }
    }

    fn echo(text: &str) -> CommandBuilder {
        if cfg!(windows) {
            let mut c = CommandBuilder::new("cmd.exe");
            c.args(["/C", "echo", text]);
            c
        } else {
            let mut c = CommandBuilder::new("/bin/sh");
            c.args(["-c", &format!("echo {text}")]);
            c
        }
    }

    #[test]
    fn streams_output_and_reports_the_exit_code() {
        let terminals = Arc::new(Terminals::default());
        let output = Arc::new(Mutex::new(Vec::new()));
        let (done, exited) = mpsc::channel();
        let sink = Arc::clone(&output);
        let id = terminals
            .spawn(echo("h3nd0-says-hi"), 80, 24, move |bytes| sink.lock().unwrap().extend(bytes), move |code| {
                done.send(code).unwrap();
            })
            .unwrap();
        answer_cursor_query(&terminals, id);

        let code = exited.recv_timeout(Duration::from_secs(20)).expect("shell never exited");
        assert_eq!(code, Some(0));
        std::thread::sleep(Duration::from_millis(200));
        let text = String::from_utf8_lossy(&output.lock().unwrap()).into_owned();
        assert!(text.contains("h3nd0-says-hi"), "output was {text:?}");
    }

    #[test]
    fn a_finished_session_is_forgotten() {
        let terminals = Arc::new(Terminals::default());
        let (done, exited) = mpsc::channel();
        let id = terminals.spawn(echo("bye"), 80, 24, |_| {}, move |_| done.send(()).unwrap()).unwrap();
        answer_cursor_query(&terminals, id);
        exited.recv_timeout(Duration::from_secs(20)).unwrap();
        assert!(matches!(terminals.write(id, b"x"), Err(FsError::TerminalClosed)));
        assert!(matches!(terminals.resize(id, 100, 30), Err(FsError::TerminalClosed)));
    }

    #[test]
    fn kill_ends_a_running_process() {
        let mut long = if cfg!(windows) { CommandBuilder::new("cmd.exe") } else { CommandBuilder::new("/bin/sh") };
        if cfg!(windows) {
            long.args(["/C", "ping", "-n", "30", "127.0.0.1"]);
        } else {
            long.args(["-c", "sleep 30"]);
        }
        let terminals = Arc::new(Terminals::default());
        let (done, exited) = mpsc::channel();
        let id = terminals.spawn(long, 80, 24, |_| {}, move |_| done.send(()).unwrap()).unwrap();
        terminals.kill(id);
        exited.recv_timeout(Duration::from_secs(10)).expect("kill didn't end the process");
    }

    #[test]
    fn zero_sizes_are_clamped() {
        let s = size(0, 0);
        assert_eq!((s.cols, s.rows), (1, 1));
    }
}
