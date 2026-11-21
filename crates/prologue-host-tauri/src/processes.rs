//! 桌面 Host 的进程生命周期：前台、后台和交互共用派出、输出及取消主人。
use prologue_host_contract::HostError;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// 命令输出上限。超了截断并标明，不把整份日志塞回内存。
const MAX_OUTPUT_BYTES: usize = 64 * 1024;

/// 在所有姿态下都拒的可执行文件。危险档也关不掉。
const NEVER_RUN: [&str; 10] = [
    "rm", "rmdir", "mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown", "chmod",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundOutput {
    pub stdout: String,
    pub stderr: String,
    /// 下次从这里续取。
    pub cursor: usize,
    pub done: bool,
    /// 结束了才有。超时或被掐时是 `None`。
    pub exit_code: Option<i32>,
    /// 因为有界而没给全。**说出来**，不是悄悄截断。
    pub truncated: bool,
}

/// 一条命令在沙箱**之内**点名再要的路径或网络。
///
/// **不是出沙箱**——那是另一笔。这台 Host 报 `sandbox: absent`：它本来
/// 就没在挡，所以收下声明只是核形状（绝对路径、点了名），不假装放开了
/// 什么。有 OS 隔离的那一天，就在这一步按声明放开点名的那几处。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandGrants {
    #[serde(default)]
    pub paths: Vec<PathGrant>,
    #[serde(default)]
    pub network: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PathGrant {
    pub path: String,
    pub access: GrantAccess,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GrantAccess {
    Read,
    Write,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandReceipt {
    /// `None` 表示没跑完（超时、取消或起不来）。**不是 0。**
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
    pub timed_out: bool,
    /// 这一笔是被取消掐掉的。**不是超时，也不是非零退出。**
    pub cancelled: bool,
}

#[derive(Debug, Default)]
struct Background {
    stdout: BoundedStream,
    stderr: BoundedStream,
    done: bool,
    exit_code: Option<i32>,
    cancelled: bool,
}
#[derive(Debug, Default)]
struct BoundedStream {
    bytes: Vec<u8>,
    truncated: bool,
    done: bool,
}
#[derive(Default)]
pub struct Processes {
    background: Mutex<HashMap<String, Arc<Mutex<Background>>>>,
    interactive: Arc<Mutex<HashMap<String, std::process::ChildStdin>>>,
    running: Arc<Mutex<HashMap<String, Option<u32>>>>,
    cancelled: Arc<Mutex<HashSet<String>>>,
    /// 已授权的所有根（和工作区共用一份）。`PATH` 里指进其中任何一个的项都丢掉：模型写得进每一个。
    /// Set by the native Host. Direct Rust test fixtures have no JS posture declaration.
    sandbox: Option<Arc<Mutex<String>>>,
    roots: Arc<Mutex<HashMap<String, PathBuf>>>,
}
fn process_failed() -> HostError {
    HostError::new("COMMAND_FAILED", "The process state could not be updated.")
}
impl Processes {
    pub fn new() -> Self {
        Self::default()
    }
    /// 和工作区共用授权根的表：起命令时 `PATH` 要躲开这些根。
    pub fn with_roots(roots: Arc<Mutex<HashMap<String, PathBuf>>>) -> Self {
        Self {
            roots,
            ..Self::default()
        }
    }
    pub(crate) fn with_sandbox(mut self, sandbox: Arc<Mutex<String>>) -> Self {
        self.sandbox = Some(sandbox);
        self
    }
    fn write_access(&self) -> Result<Option<std::sync::MutexGuard<'_, String>>, HostError> {
        self.sandbox
            .as_ref()
            .map(|posture| crate::sandbox::write_access(posture))
            .transpose()
    }
    /// 已授权的根。授权时记下的就是 `fs::canonicalize` 的结果，盘上的大小写，不用再取一次。
    fn root_paths(&self) -> Vec<PathBuf> {
        match self.roots.lock() {
            Ok(roots) => roots.values().cloned().collect(),
            Err(poisoned) => poisoned.into_inner().values().cloned().collect(),
        }
    }
    /// 后台和交互只差 stdin 的装配，输出与结束由同一个生命周期管理。
    pub fn start_background(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        command_id: &str,
    ) -> Result<String, HostError> {
        self.spawn_background(executable, argv, cwd, env_allowlist, command_id, false)
    }
    pub fn open_interactive(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        session_id: &str,
    ) -> Result<String, HostError> {
        self.spawn_background(executable, argv, cwd, env_allowlist, session_id, true)
    }
    fn spawn_background(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        command_id: &str,
        interactive: bool,
    ) -> Result<String, HostError> {
        let access = self.write_access()?;
        Self::assert_runnable(executable)?;
        {
            let mut running = self.running.lock().map_err(|_| process_failed())?;
            if running.contains_key(command_id)
                || self
                    .background
                    .lock()
                    .map_err(|_| process_failed())?
                    .contains_key(command_id)
            {
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That command identity is already in use.",
                ));
            }
            if self.was_cancelled(command_id) {
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That command was cancelled before dispatch.",
                ));
            }
            running.insert(command_id.to_owned(), None);
        }
        let mut command = configured_command(
            executable,
            argv,
            cwd,
            env_allowlist,
            interactive,
            &self.root_paths(),
        );
        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(_) => {
                self.running
                    .lock()
                    .map_err(|_| process_failed())?
                    .remove(command_id);
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That executable could not be started.",
                ));
            }
        };
        drop(access);
        let pid = child.id();
        let held = Arc::new(Mutex::new(Background::default()));
        self.background
            .lock()
            .map_err(|_| process_failed())?
            .insert(command_id.to_owned(), Arc::clone(&held));
        if interactive && let Some(stdin) = child.stdin.take() {
            self.interactive
                .lock()
                .map_err(|_| process_failed())?
                .insert(command_id.to_owned(), stdin);
        }
        {
            let mut running = self.running.lock().map_err(|_| process_failed())?;
            if !running.contains_key(command_id) || self.was_cancelled(command_id) {
                held.lock().map_err(|_| process_failed())?.cancelled = true;
                kill_group(pid);
            } else {
                running.insert(command_id.to_owned(), Some(pid));
            }
        }
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let out_sink = Arc::clone(&held);
        let err_sink = Arc::clone(&held);
        let out_reader = std::thread::spawn(move || {
            if let Some(pipe) = stdout {
                drain_background(pipe, out_sink, false);
            }
        });
        let err_reader = std::thread::spawn(move || {
            if let Some(pipe) = stderr {
                drain_background(pipe, err_sink, true);
            }
        });
        let running = Arc::clone(&self.running);
        let cancelled = Arc::clone(&self.cancelled);
        let inputs = Arc::clone(&self.interactive);
        let id = command_id.to_owned();
        std::thread::spawn(move || {
            let status = child.wait().ok();
            // Remove from running immediately after reaping so a late cancel never signals a recycled PID.
            if let Ok(mut commands) = running.lock() {
                commands.remove(&id);
            }
            let _ = out_reader.join();
            let _ = err_reader.join();
            let was_cancelled = cancelled
                .lock()
                .map(|mut marked| marked.remove(&id))
                .unwrap_or(false);
            if let Ok(mut stdin) = inputs.lock() {
                stdin.remove(&id);
            }
            if let Ok(mut one) = held.lock() {
                one.cancelled |= was_cancelled;
                one.exit_code = if one.cancelled {
                    None
                } else {
                    status.and_then(|one| one.code())
                };
                one.done = true;
            }
        });
        Ok(command_id.to_owned())
    }

    /// 往 stdin 写一段。**进程死了就是死了，不自动重开。**
    pub fn write_interactive(&self, session_id: &str, text: &str) -> Result<(), HostError> {
        let _access = self.write_access()?;
        let mut held = self.interactive.lock().map_err(|_| process_failed())?;
        let stdin = held.get_mut(session_id).ok_or_else(|| {
            HostError::new(
                "COMMAND_FAILED",
                "There is no interactive session by that id.",
            )
        })?;
        stdin.write_all(text.as_bytes()).map_err(|_| {
            HostError::new(
                "COMMAND_FAILED",
                "That interactive process has exited; open a new one instead of writing to it.",
            )
        })?;
        stdin.flush().map_err(|_| process_failed())?;
        Ok(())
    }

    /// 关闭是取消原进程，已完成的关闭不改原退出事实。
    pub fn close_interactive(&self, session_id: &str) -> Result<(), HostError> {
        self.cancel_command(session_id)?;
        self.interactive
            .lock()
            .map_err(|_| process_failed())?
            .remove(session_id);
        Ok(())
    }

    /// 取到目前为止的输出。**有界**，可带游标续取。
    pub fn read_background(
        &self,
        command_id: &str,
        cursor: usize,
    ) -> Result<BackgroundOutput, HostError> {
        let held = self
            .background
            .lock()
            .map_err(|_| process_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| {
                HostError::new(
                    "COMMAND_FAILED",
                    "There is no background command by that id.",
                )
            })?;
        let one = held.lock().map_err(|_| process_failed())?;
        let (stdout, out_cut) = decode_bounded(&one.stdout);
        let (stderr, err_cut) = decode_bounded(&one.stderr);
        let at = cursor.min(stdout.len());
        if !stdout.is_char_boundary(at) {
            return Err(HostError::new(
                "COMMAND_FAILED",
                "The output cursor is inside a UTF-8 character.",
            ));
        }
        Ok(BackgroundOutput {
            stdout: stdout[at..].to_string(),
            stderr,
            cursor: stdout.len(),
            done: one.done,
            exit_code: one.exit_code,
            truncated: out_cut || err_cut,
        })
    }

    /// 等它结束。**已经结束的立刻返回**，不是再等一遍。
    pub fn wait_background(&self, command_id: &str) -> Result<CommandReceipt, HostError> {
        let held = self
            .background
            .lock()
            .map_err(|_| process_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| {
                HostError::new(
                    "COMMAND_FAILED",
                    "There is no background command by that id.",
                )
            })?;
        loop {
            {
                let one = held.lock().map_err(|_| process_failed())?;
                if one.done {
                    let (stdout, out_cut) = decode_bounded(&one.stdout);
                    let (stderr, err_cut) = decode_bounded(&one.stderr);
                    return Ok(CommandReceipt {
                        exit_code: if one.cancelled { None } else { one.exit_code },
                        stdout,
                        stderr,
                        truncated: out_cut || err_cut,
                        timed_out: false,
                        cancelled: one.cancelled,
                    });
                }
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    /// 掐掉一条还在跑的命令。**整棵树一起**。
    ///
    /// 已经跑完的就是跑完了——`false` 不是失败，是「没有可掐的」。
    pub fn cancel_command(&self, command_id: &str) -> Result<bool, HostError> {
        let mut running = self.running.lock().map_err(|_| process_failed())?;
        match running.remove(command_id) {
            Some(pid) => {
                if let Ok(mut marked) = self.cancelled.lock() {
                    marked.insert(command_id.to_string());
                }
                if let Some(held) = self
                    .background
                    .lock()
                    .ok()
                    .and_then(|one| one.get(command_id).cloned())
                    && let Ok(mut one) = held.lock()
                {
                    one.cancelled = true;
                }
                if let Some(pid) = pid {
                    kill_group(pid);
                }
                drop(running);
                Ok(true)
            }
            None => Ok(false),
        }
    }

    /// 这条命令跑不跑得。**前台后台同一份判据**——两处各写一遍的话，
    /// 硬拒绝名单迟早只在其中一处生效。
    fn assert_runnable(executable: &str) -> Result<(), HostError> {
        if executable.trim().is_empty() || executable.contains('/') || executable.contains('\\') {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "A command must be a bare executable name, not a path.",
            ));
        }
        let stem = match executable.rsplit_once('.') {
            Some((prefix, ext))
                if ext.eq_ignore_ascii_case("exe")
                    || ext.eq_ignore_ascii_case("cmd")
                    || ext.eq_ignore_ascii_case("bat") =>
            {
                prefix
            }
            _ => executable,
        };
        if NEVER_RUN
            .iter()
            .any(|denied| stem.eq_ignore_ascii_case(denied))
        {
            // 硬拒绝：危险档也关不掉。
            return Err(HostError::new(
                "COMMAND_DENIED",
                "That command is never run by this host.",
            ));
        }
        Ok(())
    }

    /// 点名的声明在 Host 这一道再核一遍——绕开 JS 直接打这里的也一样。
    fn assert_grants(grants: &CommandGrants) -> Result<(), HostError> {
        if grants.paths.is_empty() && !grants.network {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "Sandbox grants are invalid: nothing is named.",
            ));
        }
        for one in &grants.paths {
            if one.path.is_empty() || one.path.contains('\0') || !Path::new(&one.path).is_absolute()
            {
                return Err(HostError::new(
                    "COMMAND_DENIED",
                    format!(
                        "Sandbox grants are invalid: \"{}\" is not an absolute path.",
                        one.path
                    ),
                ));
            }
        }
        Ok(())
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "Mirrors the existing Host wire operation; grouping would change its contract"
    )]
    pub fn run_command(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        timeout_ms: u64,
        command_id: Option<&str>,
        grants: Option<&CommandGrants>,
    ) -> Result<CommandReceipt, HostError> {
        let access = self.write_access()?;
        Self::assert_runnable(executable)?;
        if let Some(named) = grants {
            // 坏声明零进程。这台没有 OS 隔离，核过之后没有可放开的东西。
            Self::assert_grants(named)?;
        }

        let mut command = configured_command(
            executable,
            argv,
            cwd,
            env_allowlist,
            false,
            &self.root_paths(),
        );

        if let Some(id) = command_id {
            if self.was_cancelled(id) {
                return Ok(cancelled_receipt());
            }
            // **先占位子再 spawn**：取消盖得住「进程刚起来、id 还没登记」那一瞬。
            if let Ok(mut held) = self.running.lock() {
                held.insert(id.to_string(), None);
            }
            if self.was_cancelled(id) {
                if let Ok(mut held) = self.running.lock() {
                    held.remove(id);
                }
                return Ok(cancelled_receipt());
            }
        }

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(_) => {
                if let Some(id) = command_id
                    && let Ok(mut held) = self.running.lock()
                {
                    held.remove(id);
                }
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That executable could not be started.",
                ));
            }
        };
        drop(access);
        let pid = child.id();
        if let Some(id) = command_id {
            if self.was_cancelled(id) {
                kill_group(pid);
                let _ = child.wait();
                if let Ok(mut held) = self.running.lock() {
                    held.remove(id);
                }
                return Ok(cancelled_receipt());
            }
            if let Ok(mut held) = self.running.lock() {
                if held.contains_key(id) {
                    held.insert(id.to_string(), Some(pid));
                } else {
                    // 登记被取消拿走了：立刻杀，不能把刚起来的进程漏掉。
                    drop(held);
                    kill_group(pid);
                    let _ = child.wait();
                    return Ok(cancelled_receipt());
                }
            }
        }

        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();
        let out_buf = Arc::new(Mutex::new(BoundedStream::default()));
        let err_buf = Arc::new(Mutex::new(BoundedStream::default()));
        if let Some(pipe) = stdout_pipe {
            let sink = Arc::clone(&out_buf);
            std::thread::spawn(move || drain_bounded(pipe, sink));
        } else if let Ok(mut held) = out_buf.lock() {
            held.done = true;
        }
        if let Some(pipe) = stderr_pipe {
            let sink = Arc::clone(&err_buf);
            std::thread::spawn(move || drain_bounded(pipe, sink));
        } else if let Ok(mut held) = err_buf.lock() {
            held.done = true;
        }

        let deadline = std::time::Instant::now() + Duration::from_millis(timeout_ms.max(1));
        let mut timed_out = false;
        let mut cancelled = false;
        let mut reaped = false;
        let mut status = None;
        loop {
            if command_id.is_some_and(|id| self.was_cancelled(id)) {
                cancelled = true;
                kill_group(pid);
                if !reaped {
                    let _ = child.wait();
                }
                break;
            }
            if std::time::Instant::now() >= deadline {
                timed_out = true;
                kill_group(pid);
                if !reaped {
                    let _ = child.wait();
                }
                status = None;
                break;
            }
            if !reaped {
                match child.try_wait() {
                    Ok(Some(one)) => {
                        reaped = true;
                        status = Some(one);
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
            // 直系进程退了不算完：继承管道的子孙可能还占着组。
            if reaped && !group_alive(pid) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }

        let drain_until = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < drain_until {
            let out_done = out_buf.lock().map(|one| one.done).unwrap_or(true);
            let err_done = err_buf.lock().map(|one| one.done).unwrap_or(true);
            if out_done && err_done {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        if let Some(id) = command_id {
            if let Ok(mut held) = self.running.lock() {
                held.remove(id);
            }
            if let Ok(mut marked) = self.cancelled.lock() {
                marked.remove(id);
            }
        }

        let out = out_buf.lock().unwrap_or_else(|one| one.into_inner());
        let err = err_buf.lock().unwrap_or_else(|one| one.into_inner());
        let timed_out = timed_out && !cancelled;
        let (stdout, out_cut) = decode_bounded(&out);
        let (stderr, err_cut) = decode_bounded(&err);

        Ok(CommandReceipt {
            // 取消、超时和「跑完了但失败」是三件事，回执分得开。
            // 已经决定取消之后，迟到的退出码不能改写成成功。
            exit_code: if cancelled || timed_out {
                None
            } else {
                status.and_then(|s| s.code())
            },
            stdout,
            stderr,
            truncated: out_cut || err_cut,
            timed_out,
            cancelled,
        })
    }

    fn was_cancelled(&self, command_id: &str) -> bool {
        self.cancelled
            .lock()
            .map(|one| one.contains(command_id))
            .unwrap_or(false)
    }
}
fn configured_command(
    executable: &str,
    argv: &[String],
    cwd: &Path,
    env_allowlist: &[String],
    interactive: bool,
    roots: &[PathBuf],
) -> std::process::Command {
    let mut command = std::process::Command::new(executable);
    command
        .args(argv)
        .current_dir(cwd)
        .stdin(if interactive {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env_clear();
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    for name in env_allowlist {
        if is_blocked_env_name(name) {
            continue;
        }
        if let Ok(value) = std::env::var(name) {
            if !name.eq_ignore_ascii_case("PATH") {
                command.env(name, value);
            } else if let Some(path) = path_outside_roots(&value, roots) {
                command.env(name, path);
            }
        }
    }
    command
}

fn is_blocked_env_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "NODE_OPTIONS" | "PYTHONPATH" | "SSH_AUTH_SOCK" | "RUBYOPT" | "PERL5OPT"
    ) || upper.starts_with("LD_")
        || upper.starts_with("DYLD_")
        || upper.starts_with("AWS_")
        || upper.starts_with("GITHUB_")
        || upper.ends_with("_KEY")
        || upper.ends_with("_SECRET")
        || upper.ends_with("_TOKEN")
        || upper.ends_with("_PASSWORD")
        || upper.ends_with("_CREDENTIAL")
        || upper.contains("_SECRET_")
        || upper.contains("_TOKEN_")
        || upper.contains("_PASSWORD_")
        || upper.contains("_CREDENTIAL_")
}
/// **`PATH` 只留授权根之外的绝对项。** 裸名按子进程环境里的 `PATH` 找。`.`、空项、相对项相对子进程的
/// 目录，也就是授权根；指进任何一个授权根的绝对项（根本身、`<根>/node_modules/.bin`，经符号链接指进去的
/// 也算）是模型写得进的地方。不丢的话，人批的是 `node --check x`，跑的却可能是根里模型改过的 `node`：
/// 只跑裸名这一条就被绕开了。一个都不剩时不给 `PATH`：给空串等于给一个空项，照样在根里找。
fn path_outside_roots(value: &str, roots: &[PathBuf]) -> Option<std::ffi::OsString> {
    let kept: Vec<PathBuf> = std::env::split_paths(value)
        .filter(|entry| entry.is_absolute())
        .filter(|entry| {
            let real = physical(entry);
            !roots.iter().any(|root| real.starts_with(root))
        })
        .collect();
    if kept.is_empty() {
        return None;
    }
    std::env::join_paths(kept).ok()
}
/// 照写法取真实路径：找最长的那段存在的前缀，取它的真实路径，再接上没走到的那几段。
///
/// 必须照写法取，不能先按字面消掉 `..`：`<根外>/指向根里的链接/../bin` 字面上在根外，内核却先跟链接、
/// 再退一级，落在根里。还不存在的目录也照算：模型之后可能建它。
fn physical(path: &Path) -> PathBuf {
    let parts: Vec<Component<'_>> = path.components().collect();
    for split in (1..=parts.len()).rev() {
        let head: PathBuf = parts[..split].iter().collect();
        if let Ok(mut real) = std::fs::canonicalize(&head) {
            for part in &parts[split..] {
                match part {
                    Component::ParentDir => {
                        real.pop();
                    }
                    Component::CurDir => {}
                    other => real.push(other.as_os_str()),
                }
            }
            return real;
        }
    }
    path.to_path_buf()
}
fn append_bounded(held: &mut BoundedStream, bytes: &[u8]) {
    let take = bytes.len().min(MAX_OUTPUT_BYTES - held.bytes.len());
    held.bytes.extend_from_slice(&bytes[..take]);
    held.truncated |= take < bytes.len();
}
fn drain_background(mut pipe: impl Read, sink: Arc<Mutex<Background>>, stderr: bool) {
    let mut buffer = [0u8; 8192];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) => break,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
            Ok(n) => {
                if let Ok(mut held) = sink.lock() {
                    append_bounded(
                        if stderr {
                            &mut held.stderr
                        } else {
                            &mut held.stdout
                        },
                        &buffer[..n],
                    );
                }
            }
        }
    }
    if let Ok(mut held) = sink.lock() {
        if stderr {
            held.stderr.done = true;
        } else {
            held.stdout.done = true;
        }
    }
}
fn drain_bounded(mut pipe: impl Read, sink: Arc<Mutex<BoundedStream>>) {
    let mut buffer = [0u8; 8192];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) => break,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
            Ok(n) => {
                if let Ok(mut held) = sink.lock() {
                    append_bounded(&mut held, &buffer[..n]);
                }
            }
        }
    }
    if let Ok(mut held) = sink.lock() {
        held.done = true;
    }
}

fn cap_utf8(text: &str, max_bytes: usize) -> (String, bool) {
    let bytes = text.as_bytes();
    if bytes.len() <= max_bytes {
        return (text.to_owned(), false);
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    (text[..end].to_owned(), true)
}

fn decode_bounded(held: &BoundedStream) -> (String, bool) {
    let mut rest = held.bytes.as_slice();
    let mut decoded = String::new();
    while !rest.is_empty() {
        match std::str::from_utf8(rest) {
            Ok(text) => {
                decoded.push_str(text);
                break;
            }
            Err(error) => {
                decoded.push_str(
                    std::str::from_utf8(&rest[..error.valid_up_to()]).expect("valid UTF-8 prefix"),
                );
                match error.error_len() {
                    Some(n) => {
                        decoded.push('\u{FFFD}');
                        rest = &rest[error.valid_up_to() + n..];
                    }
                    None => {
                        // 跨块的字符等下一块；上限切断的尾巴直接舍去，不伪造替换字符。
                        if held.done && !held.truncated {
                            decoded.push('\u{FFFD}');
                        }
                        break;
                    }
                }
            }
        }
    }
    let (text, cut) = cap_utf8(&decoded, MAX_OUTPUT_BYTES);
    (text, held.truncated || cut)
}

fn group_alive(pid: u32) -> bool {
    #[cfg(unix)]
    {
        if pid <= 1 || pid > i32::MAX as u32 {
            return false;
        }
        unsafe { libc::kill(-(pid as i32), 0) == 0 }
    }
    #[cfg(not(unix))]
    {
        let _ = pid;
        false
    }
}

fn cancelled_receipt() -> CommandReceipt {
    CommandReceipt {
        exit_code: None,
        stdout: String::new(),
        stderr: String::new(),
        truncated: false,
        timed_out: false,
        cancelled: true,
    }
}

fn kill_group(pid: u32) {
    #[cfg(unix)]
    {
        if pid <= 1 || pid > i32::MAX as u32 {
            return;
        }
        unsafe {
            libc::kill(-(pid as i32), libc::SIGKILL);
        }
    }
    #[cfg(not(unix))]
    let _ = pid;
}

#[cfg(test)]
mod tests {
    use super::Processes;

    #[test]
    fn assert_runnable_strips_windows_suffixes_case_insensitively() {
        for denied in [
            "rm.exe",
            "rm.EXE",
            "rm.Exe",
            "RM.eXe",
            "sudo.CmD",
            "chmod.BaT",
            "dd.bAt",
            "mkfs.cMd",
        ] {
            let err =
                Processes::assert_runnable(denied).expect_err(&format!("{denied} must be denied"));
            assert_eq!(err.code(), "COMMAND_DENIED", "unexpected code for {denied}");
        }

        for allowed in ["git", "echo.exe", "node.Exe", "tool.CmD", "build.BaT"] {
            assert!(
                Processes::assert_runnable(allowed).is_ok(),
                "{allowed} should be allowed"
            );
        }
    }
}
