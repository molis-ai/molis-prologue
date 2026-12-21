//! 桌面 Host 的进程生命周期：前台、后台和交互共用派出、输出及取消主人。
use prologue_host_contract::{
    DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES, FINISHED_BACKGROUND_OUTPUT_WINDOWS, HostError,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// 直系进程退出后，等它留下的子孙放开组的宽限。是收口的步子，不是业务上限。
const EXIT_GRACE: Duration = Duration::from_secs(1);

/// 在所有姿态下都拒的可执行文件。危险档也关不掉。
const NEVER_RUN: [&str; 7] = ["mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown"];

/// 只动**授权根里**的路径才放行的那几个（`D-20`）：每一个路径操作数都得落在根里、不是根本身、
/// 不碰受保护的元数据。越界删照旧拒——这是工作区里的 `rm`，不是整台机器的。
const ROOT_BOUND: [&str; 3] = ["rm", "rmdir", "chmod"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundOutput {
    pub stdout: String,
    pub stderr: String,
    /// 下次从这里续取。
    pub cursor: usize,
    pub stderr_cursor: usize,
    pub done: bool,
    /// 结束了才有。超时或被掐时是 `None`。
    pub exit_code: Option<i32>,
    /// 因为有界而没给全。**说出来**，不是悄悄截断。
    pub truncated: bool,
    /// 这一次读跳过了多少字节的 stdout：游标之后、还没读到就已经滑出输出窗口的那一段（`HP-27`）。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dropped_bytes: Option<usize>,
    /// 返回的 stderr 之前丢掉了多少字节：还没交出去就已经滑出输出窗口的那一段。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stderr_dropped_bytes: Option<usize>,
}

/// 起子进程时除了可执行文件、参数、目录和环境名单之外的两样（和 JS 侧 `CommandRequest` 同名字段）。
#[derive(Clone, Default)]
pub struct SpawnOptions {
    pub root: Option<PathBuf>,
    pub checkout: Option<Checkout>,
    pub escalate: bool,
    pub progress: Option<Arc<dyn Fn(CommandProgress) + Send + Sync>>,
    /// 整段写进子进程的 stdin、随即关掉。交互进程不收它——它的 stdin 是活的。
    pub stdin: Option<String>,
    /// 名单里的这几个，值里带用户名或密码（`http://用户:密码@代理`）时不给。
    pub env_without_userinfo: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Checkout {
    pub directory: String,
    pub local_source: Option<String>,
}

/// 一条命令在沙箱**之内**点名再要的路径或网络。
///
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

/// 后台命令、交互进程的一路输出：**只留最新字节的滑动窗口**（`HP-27`，和 Node 侧
/// `node-output-window.ts` 同一条算法）。子进程的输出全速抽进来，从不因为没人读而卡住子进程；
/// 超出窗口的旧字节滑出去，读的人从 `skipped` 知道丢了多少。
#[derive(Debug)]
struct OutputWindow {
    bytes: VecDeque<u8>,
    /// 窗口里第一个字节的绝对位置。
    start: usize,
    limit: usize,
}

struct WindowRead {
    text: String,
    /// 下一次从这里读：读出来的最后一个完整字符之后。
    next: usize,
    /// 从请求的位置到读出来的第一个字节之间丢了多少字节：滑出窗口的，加上窗口起点切坏的那半个字符。
    skipped: usize,
}

impl OutputWindow {
    fn new(limit: usize) -> Self {
        Self {
            bytes: VecDeque::new(),
            start: 0,
            limit,
        }
    }

    /// 到目前为止一共来过多少字节。
    fn end(&self) -> usize {
        self.start + self.bytes.len()
    }

    /// 窗口里现在留着多少字节。
    fn retained(&self) -> usize {
        self.bytes.len()
    }

    /// 现在读得出的末尾：去掉末尾还没凑齐的那半个字符。等新输出的读拿它比，不拿 `end`——
    /// 否则只来了半个字符就当「有新的了」，醒来却读不出东西。
    fn readable_end(&self) -> usize {
        let tail: Vec<u8> = self
            .bytes
            .range(self.bytes.len().saturating_sub(4)..)
            .copied()
            .collect();
        self.end() - (tail.len() - complete_end(&tail))
    }

    fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend(chunk);
        let over = self.bytes.len().saturating_sub(self.limit);
        if over > 0 {
            self.bytes.drain(..over);
            self.start += over;
        }
    }

    /// 放掉 `at` 之前的字节：读的人确认过了，不再留着。
    fn release(&mut self, at: usize) {
        let up_to = at.min(self.end());
        if up_to > self.start {
            self.bytes.drain(..up_to - self.start);
            self.start = up_to;
        }
    }

    /// 从绝对位置 `from` 读到现在。只交完整字符：末尾半个字符等下一块，进程已结束（`last`）才按替换符交出。
    /// 超过末尾按末尾读。
    fn read(&self, from: usize, last: bool) -> WindowRead {
        let wanted = from.min(if last {
            self.end()
        } else {
            self.readable_end()
        });
        let at = wanted.max(self.start);
        let bytes: Vec<u8> = self.bytes.range(at - self.start..).copied().collect();
        // 窗口滑过请求的位置时，起点可能切在一个字符中间：那半个字符（至多 3 个续字节）算丢掉的。
        // 没滑过时开头的续字节是子进程自己写出的坏字节，照常按替换符交出，不算丢。
        let offset = at - self.start;
        let mut prefix = [0u8; 3];
        let prefix = &mut prefix[..offset.min(3)];
        for (to, from) in prefix
            .iter_mut()
            .zip(self.bytes.range(offset.saturating_sub(3)..offset))
        {
            *to = *from;
        }
        let lead = if at > wanted || complete_end(prefix) < prefix.len() {
            bytes
                .iter()
                .take(3)
                .take_while(|byte| *byte & 0xc0 == 0x80)
                .count()
        } else {
            0
        };
        let body = &bytes[lead..];
        let take = if last { body.len() } else { complete_end(body) };
        WindowRead {
            text: String::from_utf8_lossy(&body[..take]).into_owned(),
            next: at + lead + take,
            skipped: at - wanted + lead,
        }
    }

    /// 一份完整输出（后台命令的回执）：滑出去过就在最前面写明丢了多少，和前台命令的说法一样。
    fn whole(&self) -> (String, bool) {
        let read = self.read(0, true);
        if read.skipped == 0 {
            (read.text, false)
        } else {
            (
                format!(
                    "…[{} bytes of output omitted]…\n{}",
                    read.skipped, read.text
                ),
                true,
            )
        }
    }
}

#[derive(Debug)]
struct Background {
    /// 交互进程：读到哪就放掉哪之前的，stderr 交出一次就放掉（`HP-27`）。后台命令的读不放掉任何东西。
    interactive: bool,
    stdout: OutputWindow,
    stderr: OutputWindow,
    /// 交互进程：stderr 已经交到哪了。下一次读从这里起；中间滑出去的算丢了。
    stderr_mark: usize,
    done: bool,
    exit_code: Option<i32>,
    cancelled: bool,
    /// 交互进程：调用方已经关掉它了。关掉之后交出 `done` 的那一次读之后这一条不再留着（`HP-23`）。
    closed: bool,
    /// 交互进程：已经有一次读交出了 `done`。
    done_seen: bool,
}

/// 一条后台命令或交互进程：状态，加上「变了」的那一声。来了输出、结束、关掉都叫醒等着的。
#[derive(Debug)]
struct Held {
    state: Mutex<Background>,
    changed: Condvar,
}

impl Held {
    fn new(interactive: bool, window: usize) -> Self {
        Self {
            state: Mutex::new(Background {
                interactive,
                stdout: OutputWindow::new(window),
                stderr: OutputWindow::new(window),
                stderr_mark: 0,
                done: false,
                exit_code: None,
                cancelled: false,
                closed: false,
                done_seen: false,
            }),
            changed: Condvar::new(),
        }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Background>, HostError> {
        self.state.lock().map_err(|_| process_failed())
    }

    /// 改一下状态，叫醒等着的。
    fn update(&self, change: impl FnOnce(&mut Background)) {
        if let Ok(mut one) = self.state.lock() {
            change(&mut one);
        }
        self.changed.notify_all();
    }
}

const DEFAULT_FINISHED_BACKGROUND: usize = 256;
#[derive(Default)]
struct Finished {
    entries: VecDeque<(String, usize)>,
    bytes: usize,
}
const MAX_RELEASED_BACKGROUND: usize = 1024;

#[derive(Default)]
struct ReleasedIds {
    set: HashSet<String>,
    order: VecDeque<String>,
}

impl ReleasedIds {
    fn insert(&mut self, id: String) {
        if self.set.insert(id.clone()) {
            self.order.push_back(id);
            while self.order.len() > MAX_RELEASED_BACKGROUND {
                if let Some(oldest) = self.order.pop_front() {
                    self.set.remove(&oldest);
                }
            }
        }
    }

    fn remove(&mut self, id: &str) {
        if self.set.remove(id) {
            self.order.retain(|one| one != id);
        }
    }

    fn contains(&self, id: &str) -> bool {
        self.set.contains(id)
    }
}

use crate::command_network::{CommandNetwork, Endpoint};

struct RunningEntry {
    network: Option<Endpoint>,
    #[cfg(windows)]
    companion: Option<std::os::windows::io::OwnedHandle>,
    pid: Option<u32>,
    cancelled: bool,
}

/// Owns exactly one live table slot, from receipt of the request (before
/// queuing a blocking task) to spawn failure or the last output read.
pub(crate) struct Dispatch {
    temporary: Option<tempfile::TempDir>,
    /// The isolated command's own temporary directory (`TMPDIR`), removed with this dispatch.
    command_temp: Option<tempfile::TempDir>,
    #[cfg(windows)]
    managed: bool,
    id: Option<String>,
    running: Arc<Mutex<HashMap<String, RunningEntry>>>,
}
impl Dispatch {
    /// Owned until the same dispatch finishes, including prepare and spawn failures.
    pub(crate) fn empty_directory(&mut self) -> Result<PathBuf, HostError> {
        let dir = tempfile::Builder::new()
            .prefix("prologue-mcp-")
            .tempdir()
            .map_err(|_| process_failed())?;
        let path = dir.path().canonicalize().map_err(|_| process_failed())?;
        self.temporary = Some(dir);
        Ok(path)
    }

    /// A temporary directory of the command's own, writable inside its sandbox and removed with this dispatch.
    fn command_temporary(&mut self) -> Result<PathBuf, HostError> {
        let dir = tempfile::Builder::new()
            .prefix("prologue-command-")
            .tempdir()
            .map_err(|_| process_failed())?;
        let path = dir.path().canonicalize().map_err(|_| process_failed())?;
        self.command_temp = Some(dir);
        Ok(path)
    }

    fn spawn(
        &self,
        command: &mut std::process::Command,
        network: &mut Option<Endpoint>,
    ) -> Result<Option<std::process::Child>, HostError> {
        let mut table = self.running.lock().map_err(|_| process_failed())?;
        let entry = match self.id.as_deref() {
            None => None,
            Some(id) => Some(table.get_mut(id).ok_or_else(process_failed)?),
        };
        if entry.as_ref().is_some_and(|e| e.cancelled) {
            return Ok(None);
        }
        if let Some(endpoint) = network.as_mut() {
            endpoint.activate()?;
        }
        // Publish the PID in the same critical section as the final cancel check.
        let child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That executable could not be started.")
        })?;
        if let Some(entry) = entry {
            #[cfg(windows)]
            {
                use std::os::windows::io::AsHandle;
                match child.as_handle().try_clone_to_owned() {
                    Ok(handle) => entry.companion = Some(handle),
                    Err(_) => {
                        let mut child = child;
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err(process_failed());
                    }
                }
            }
            entry.network = network.take();
            entry.pid = Some(child.id());
        }
        drop(table);
        #[cfg(windows)]
        let child = if self.managed {
            let mut child = child;
            let mut status = [0u8];
            if !child
                .stderr
                .as_mut()
                .is_some_and(|pipe| pipe.read_exact(&mut status).is_ok() && status == [1])
            {
                let _ = child.kill();
                let _ = child.wait();
                if self.cancelled() {
                    return Ok(None);
                }
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That executable could not be started.",
                ));
            }
            child
        } else {
            child
        };
        Ok(Some(child))
    }

    fn cancelled(&self) -> bool {
        self.id.as_deref().is_some_and(|id| {
            self.running.lock().map_or(true, |table| {
                table.get(id).is_none_or(|entry| entry.cancelled)
            })
        })
    }

    fn finish(&mut self) -> bool {
        self.id.take().is_some_and(|id| {
            self.running
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id)
                .is_some_and(|entry| entry.cancelled)
        })
    }
}
impl Drop for Dispatch {
    fn drop(&mut self) {
        self.finish();
    }
}

pub struct Processes {
    background: Arc<Mutex<HashMap<String, Arc<Held>>>>,
    /// 已经结束的后台命令，按结束先后。它们的输出合起来与条数均有上限（见 `retire`）。
    finished: Arc<Mutex<Finished>>,
    finished_bytes: Option<usize>,
    finished_count: usize,
    /// 因为总量或条数放掉了的那几条：再读时说清「结束了、输出放掉了」。只记有界 id 集合。
    released: Arc<Mutex<ReleasedIds>>,
    interactive: Arc<Mutex<HashMap<String, std::process::ChildStdin>>>,
    running: Arc<Mutex<HashMap<String, RunningEntry>>>,
    /// 已授权的所有根（和工作区共用一份）。`PATH` 里指进其中任何一个的项都丢掉：模型写得进每一个。
    /// Set by the native Host. Direct Rust test fixtures have no JS posture declaration.
    sandbox: Option<Arc<Mutex<String>>>,
    pub(crate) network: CommandNetwork,
    pub(crate) isolation: Option<crate::command_isolation::CommandIsolation>,
    roots: Arc<Mutex<HashMap<String, PathBuf>>>,
    /// 后台 / 交互输出每一路留多少字节（已夹紧，见 `clamp_process_output_window`）。
    output_window: usize,
    foreground_output_bytes: Option<usize>,
}

fn command_stem(name: &str) -> &str {
    name.rsplit_once('.')
        .filter(|(_, ext)| {
            ["exe", "cmd", "bat"]
                .iter()
                .any(|entry| ext.eq_ignore_ascii_case(entry))
        })
        .map_or(name, |(stem, _)| stem)
}
pub(crate) fn never_run(name: &str) -> bool {
    let stem = command_stem(name);
    NEVER_RUN
        .iter()
        .any(|denied| stem.eq_ignore_ascii_case(denied))
}

impl Default for Processes {
    fn default() -> Self {
        Self {
            background: Arc::default(),
            finished: Arc::default(),
            finished_bytes: None,
            finished_count: DEFAULT_FINISHED_BACKGROUND,
            released: Arc::default(),
            interactive: Arc::default(),
            running: Arc::default(),
            sandbox: None,
            network: CommandNetwork::default(),
            isolation: None,
            roots: Arc::default(),
            output_window: DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES,
            foreground_output_bytes: None,
        }
    }
}
fn process_failed() -> HostError {
    HostError::new("COMMAND_FAILED", "The process state could not be updated.")
}
impl Processes {
    /// 只给集成测试的便捷入口（`testing` 特性）。
    #[cfg(feature = "testing")]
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
    pub(crate) fn with_network(mut self, network: CommandNetwork) -> Self {
        self.network = network;
        self
    }
    pub(crate) fn with_sandbox(
        mut self,
        sandbox: Arc<Mutex<String>>,
        store: PathBuf,
        allow_command_escalation: bool,
        caches: Vec<PathBuf>,
    ) -> Self {
        self.isolation = Some(crate::command_isolation::CommandIsolation::new(
            store,
            allow_command_escalation,
            caches,
        ));
        self.sandbox = Some(sandbox);
        self
    }
    /// 前台命令每路输出的文本字节预算。未设时保留全文，零只交状态。
    pub fn with_foreground_output_bytes(mut self, bytes: Option<usize>) -> Self {
        self.foreground_output_bytes = bytes;
        self
    }

    pub fn with_finished_retention(mut self, bytes: Option<usize>, count: Option<usize>) -> Self {
        self.finished_bytes = bytes;
        self.finished_count = count.unwrap_or(DEFAULT_FINISHED_BACKGROUND);
        self
    }

    /// 后台 / 交互输出每一路留多少字节。按 `clamp_process_output_window` 夹紧后的值给。
    pub fn with_output_window(mut self, bytes: usize) -> Self {
        self.output_window = bytes;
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
    pub(crate) fn reserve(&self, id: Option<&str>) -> Result<Dispatch, HostError> {
        if let Some(id) = id {
            let mut running = self.running.lock().map_err(|_| process_failed())?;
            if running.contains_key(id)
                || self
                    .background
                    .lock()
                    .map_err(|_| process_failed())?
                    .contains_key(id)
            {
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That command identity is already in use.",
                ));
            }
            running.insert(
                id.to_owned(),
                RunningEntry {
                    #[cfg(windows)]
                    companion: None,
                    network: None,
                    pid: None,
                    cancelled: false,
                },
            );
        }
        Ok(Dispatch {
            temporary: None,
            command_temp: None,
            #[cfg(windows)]
            managed: self.isolation.is_some(),
            id: id.map(str::to_owned),
            running: self.running.clone(),
        })
    }

    /// 后台和交互只差 stdin 的装配，输出与结束由同一个生命周期管理。
    #[cfg(any(test, feature = "testing"))]
    pub fn start_background(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        command_id: &str,
        options: &SpawnOptions,
    ) -> Result<String, HostError> {
        self.spawn_background(
            executable,
            argv,
            cwd,
            env_allowlist,
            self.reserve(Some(command_id))?,
            None,
            options,
            false,
        )
    }
    #[cfg(any(test, feature = "testing"))]
    pub fn open_interactive(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        session_id: &str,
        env_without_userinfo: &[String],
    ) -> Result<String, HostError> {
        self.spawn_background(
            executable,
            argv,
            cwd,
            env_allowlist,
            self.reserve(Some(session_id))?,
            None,
            &SpawnOptions {
                env_without_userinfo: env_without_userinfo.to_vec(),
                ..Default::default()
            },
            true,
        )
    }
    #[expect(
        clippy::too_many_arguments,
        reason = "Background and interactive share one spawn owner; the wire operations stay as they are"
    )]
    pub(crate) fn spawn_background(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        mut dispatch: Dispatch,
        grants: Option<&CommandGrants>,
        options: &SpawnOptions,
        interactive: bool,
    ) -> Result<String, HostError> {
        drop(self.write_access()?);
        let executable = self.command_target(executable, argv, cwd)?;
        if let Some(named) = grants {
            Self::assert_grants(named)?;
        }
        let feed = if interactive {
            None
        } else {
            options.stdin.as_deref()
        };
        let temp = self.command_temp(&mut dispatch)?;
        let (mut command, mut network) = self.configured_command(
            &executable,
            argv,
            cwd,
            env_allowlist,
            grants,
            options,
            interactive || feed.is_some(),
            temp.as_deref(),
        )?;
        let command_id = dispatch.id.as_deref().ok_or_else(process_failed)?;
        let access = self.write_access()?;
        let mut child = dispatch.spawn(&mut command, &mut network)?.ok_or_else(|| {
            HostError::new("CANCELLED", "That command was cancelled before dispatch.")
        })?;
        drop(access);
        let pid = child.id();
        feed_stdin(&mut child, feed);
        let held = Arc::new(Held::new(interactive, self.output_window));
        if let Ok(mut gone) = self.released.lock() {
            gone.remove(command_id);
        }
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
        if dispatch.cancelled() {
            held.lock()?.cancelled = true;
        }
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let out_sink = Arc::clone(&held);
        let err_sink = Arc::clone(&held);
        let out_reader = std::thread::spawn(move || {
            if let Some(pipe) = stdout {
                drain_window(pipe, &out_sink, false);
            }
        });
        let err_reader = std::thread::spawn(move || {
            if let Some(pipe) = stderr {
                drain_window(pipe, &err_sink, true);
            }
        });
        let running = Arc::clone(&self.running);
        let inputs = Arc::clone(&self.interactive);
        let table = Arc::clone(&self.background);
        let finished = Arc::clone(&self.finished);
        let released = Arc::clone(&self.released);
        let budget = self.finished_bytes.unwrap_or_else(|| {
            self.output_window
                .saturating_mul(FINISHED_BACKGROUND_OUTPUT_WINDOWS)
        });
        let count = self.finished_count;
        let handle = command_id.to_owned();
        let id = handle.clone();
        std::thread::spawn(move || {
            let status = child.wait().ok();
            // Clear the PID as soon as the leader exits. Keep cancellation live
            // through the existing cleanup grace if its process group remains.
            if let Ok(mut commands) = running.lock()
                && let Some(entry) = commands.get_mut(&id)
            {
                entry.pid = None;
            }
            if group_alive(pid) {
                if let Ok(state) = held.lock() {
                    let _drained = held.changed.wait_timeout_while(state, EXIT_GRACE, |one| {
                        !one.cancelled && group_alive(pid)
                    });
                }
                if group_alive(pid) {
                    kill_group(pid);
                }
            }
            let _ = out_reader.join();
            let _ = err_reader.join();
            let was_cancelled = dispatch.finish();
            if let Ok(mut stdin) = inputs.lock() {
                stdin.remove(&id);
            }
            held.update(|one| {
                one.cancelled |= was_cancelled;
                one.exit_code = if one.cancelled {
                    None
                } else {
                    status.and_then(|one| one.code())
                };
                one.done = true;
            });
            if !interactive {
                retire(&table, &finished, &released, &id, budget, count);
            }
        });
        Ok(handle)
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
        // V-P1-08：不在这里同步伪造 `one.done = true`；标记 `closed` 后等待监视线程真正完成
        // `child.wait()` 与 stdout/stderr 管道排空并设置 `one.done = true`（仅在脱组子孙久占管道时按 `EXIT_GRACE` 兜底收口）。
        let held = {
            let table = self.background.lock().map_err(|_| process_failed())?;
            table.get(session_id).cloned()
        };
        if let Some(held) = held {
            let mut one = held.lock()?;
            one.closed = true;
            if !one.done {
                let deadline = Instant::now() + EXIT_GRACE;
                while !one.done {
                    let now = Instant::now();
                    if now >= deadline {
                        one.done = true;
                        break;
                    }
                    one = held
                        .changed
                        .wait_timeout(one, deadline - now)
                        .map_err(|_| process_failed())?
                        .0;
                }
            }
            let remove = one.done && one.done_seen;
            drop(one);
            if remove {
                self.background
                    .lock()
                    .map_err(|_| process_failed())?
                    .remove(session_id);
            }
            held.changed.notify_all();
        }
        Ok(())
    }

    /// 取到目前为止的输出。**有界**，可带游标续取（stdout 的字节位置）。后台命令的读不放掉任何东西。
    pub fn read_background(
        &self,
        command_id: &str,
        cursor: usize,
        stderr_cursor: Option<usize>,
    ) -> Result<BackgroundOutput, HostError> {
        self.read_output(command_id, cursor, stderr_cursor, None)
    }

    /// 读交互进程的输出，放掉确认过的（`HP-27`）。给了 `wait_ms` 且游标之后还没有新输出、进程也没结束时，
    /// 等到有新输出、结束、关掉或到点再读（`HP-15`）。
    pub fn read_interactive(
        &self,
        session_id: &str,
        cursor: usize,
        stderr_cursor: Option<usize>,
        wait_ms: Option<u64>,
    ) -> Result<BackgroundOutput, HostError> {
        self.read_output(
            session_id,
            cursor,
            stderr_cursor,
            wait_ms.filter(|ms| *ms > 0),
        )
    }

    fn read_output(
        &self,
        command_id: &str,
        cursor: usize,
        stderr_cursor: Option<usize>,
        wait_ms: Option<u64>,
    ) -> Result<BackgroundOutput, HostError> {
        let held = self
            .background
            .lock()
            .map_err(|_| process_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| self.no_such_background(command_id))?;
        let mut one = held.lock()?;
        if one.interactive
            && let Some(ms) = wait_ms
        {
            // 再大的 `wait_ms` 也不溢出：加不上就不设期限，等到有动静为止。
            let deadline = Instant::now().checked_add(Duration::from_millis(ms));
            while !(one.done
                || one.stdout.readable_end() > cursor
                || one.stderr.readable_end() > stderr_cursor.unwrap_or(one.stderr_mark))
            {
                one = match deadline {
                    Some(until) => {
                        let now = Instant::now();
                        if now >= until {
                            break;
                        }
                        held.changed
                            .wait_timeout(one, until - now)
                            .map_err(|_| process_failed())?
                            .0
                    }
                    None => held.changed.wait(one).map_err(|_| process_failed())?,
                };
            }
        }
        let out = one.stdout.read(cursor, one.done);
        let from = stderr_cursor.unwrap_or(if one.interactive { one.stderr_mark } else { 0 });
        let err = one.stderr.read(from, one.done);
        if one.interactive {
            one.stdout
                .release(cursor.saturating_add(out.skipped).min(out.next));
            if let Some(position) = stderr_cursor {
                one.stderr
                    .release(position.saturating_add(err.skipped).min(err.next));
            }
        }
        if one.interactive && stderr_cursor.is_none() {
            one.stderr_mark = err.next;
            one.stderr.release(err.next);
        }
        let output = BackgroundOutput {
            stdout: out.text,
            stderr: err.text,
            cursor: out.next,
            stderr_cursor: err.next,
            done: one.done,
            exit_code: one.exit_code,
            truncated: out.skipped > 0 || err.skipped > 0,
            dropped_bytes: (out.skipped > 0).then_some(out.skipped),
            stderr_dropped_bytes: (err.skipped > 0).then_some(err.skipped),
        };
        // 关掉之后交出 `done` 的这一次读就是最后一次：之后这一条不再留着（`HP-23`）。
        // 没关的、自己退出的照旧读得到。
        if one.interactive && one.done {
            one.done_seen = true;
        }
        if one.interactive && one.done && one.closed {
            drop(one);
            self.background
                .lock()
                .map_err(|_| process_failed())?
                .remove(command_id);
        }
        Ok(output)
    }

    fn no_such_background(&self, command_id: &str) -> HostError {
        if self
            .released
            .lock()
            .is_ok_and(|gone| gone.contains(command_id))
        {
            HostError::new(
                "COMMAND_FAILED",
                "That command finished and its output was released to make room for newer commands.",
            )
        } else {
            HostError::new(
                "COMMAND_FAILED",
                "There is no background command by that id.",
            )
        }
    }

    /// 等它结束。**已经结束的立刻返回**，不是再等一遍。
    pub fn wait_background(&self, command_id: &str) -> Result<CommandReceipt, HostError> {
        let held = self
            .background
            .lock()
            .map_err(|_| process_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| self.no_such_background(command_id))?;
        let mut one = held.lock()?;
        while !one.done {
            one = held.changed.wait(one).map_err(|_| process_failed())?;
        }
        let (stdout, out_cut) = one.stdout.whole();
        let (stderr, err_cut) = one.stderr.whole();
        Ok(CommandReceipt {
            exit_code: if one.cancelled { None } else { one.exit_code },
            stdout,
            stderr,
            truncated: out_cut || err_cut,
            timed_out: false,
            cancelled: one.cancelled,
        })
    }

    /// The person withdrew consent to run commands without OS isolation on a Host that has none: every command still being
    /// prepared or running here runs without it, so each one stops (revoked authority stops what it allowed). Every one is
    /// tried even when one fails; the first failure is returned.
    pub(crate) fn cancel_all(&self) -> Result<(), HostError> {
        let ids: Vec<String> = self
            .running
            .lock()
            .map_err(|_| process_failed())?
            .keys()
            .cloned()
            .collect();
        let mut first = None;
        for id in ids {
            if let Err(error) = self.cancel_command(&id) {
                first.get_or_insert(error);
            }
        }
        first.map_or(Ok(()), Err)
    }

    /// 掐掉一条还在跑的命令。**整棵树一起**。
    ///
    /// 已经跑完的就是跑完了——`false` 不是失败，是「没有可掐的」。
    pub fn cancel_command(&self, command_id: &str) -> Result<bool, HostError> {
        let mut running = self.running.lock().map_err(|_| process_failed())?;
        let Some(entry) = running.get_mut(command_id) else {
            return Ok(false);
        };
        if entry.cancelled && entry.pid.is_none() {
            // 已经掐过、进程也已发出终止信号：重复取消幂等返回 false，同时保留占位直到清场完毕。
            return Ok(false);
        }
        entry.network.take();
        entry.cancelled = true;
        #[cfg(windows)]
        if entry.pid.is_some()
            && let Some(handle) = entry.companion.take()
        {
            use std::os::windows::io::AsRawHandle;
            // SAFETY: duplicate of our own child handle. A reused PID cannot
            // redirect cancellation to another process.
            unsafe {
                windows_sys::Win32::System::Threading::TerminateProcess(handle.as_raw_handle(), 1);
            }
        }
        let pid = entry.pid.take();
        if let Some(held) = self
            .background
            .lock()
            .ok()
            .and_then(|one| one.get(command_id).cloned())
        {
            held.update(|one| one.cancelled = true);
        }
        if let Some(pid) = pid {
            kill_group(pid);
        }
        drop(running);
        Ok(true)
    }

    /// 起一个子进程的写法：**前台、后台、交互共用这一处**。不经 shell（argv 直接交给内核）、自己一个进程组、
    /// 环境从空起按名单拼。`piped_stdin`：交互进程，或这一笔带了一段 stdin。
    /// The isolated command's own temporary directory, when the Host isolates commands; none otherwise.
    fn command_temp(&self, dispatch: &mut Dispatch) -> Result<Option<PathBuf>, HostError> {
        let isolated = self.isolation.as_ref().is_some_and(|isolation| {
            matches!(
                isolation.capability(),
                prologue_host_contract::HostCapabilityState::Present
            )
        });
        if isolated {
            dispatch.command_temporary().map(Some)
        } else {
            Ok(None)
        }
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "The two launch modes share workspace, command, grant, and stdio preparation"
    )]
    fn configured_command(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        grants: Option<&CommandGrants>,
        options: &SpawnOptions,
        piped_stdin: bool,
        temp: Option<&Path>,
    ) -> Result<(std::process::Command, Option<Endpoint>), HostError> {
        let mut command = std::process::Command::new(executable);
        command.args(argv).env_clear();
        let env_without_userinfo = &options.env_without_userinfo;
        for name in env_allowlist {
            if is_blocked_env_name(name) {
                continue;
            }
            if let Ok(value) = std::env::var(name) {
                if env_without_userinfo
                    .iter()
                    .any(|entry| entry.eq_ignore_ascii_case(name))
                    && carries_userinfo(&value)
                {
                    // 代理地址里带着用户名或密码：不交给子进程（和 Node 侧同一条判据，大小写不敏感）。
                    continue;
                }
                if !name.eq_ignore_ascii_case("PATH") {
                    command.env(name, value);
                } else if let Some(path) = absolute_path_entries(&value) {
                    command.env(name, path);
                }
            }
        }
        let mut network = None;
        if let Some(isolation) = &self.isolation {
            command.current_dir(cwd);
            if grants.is_some_and(|g| g.network) {
                if !matches!(
                    isolation.capability(),
                    prologue_host_contract::HostCapabilityState::Present
                ) {
                    return Err(HostError::new(
                        "HOST_CAPABILITY_MISSING",
                        "Network grants require command isolation.",
                    ));
                }
                let root = options.root.as_deref().ok_or_else(process_failed)?;
                network = Some(self.network.open(root)?);
            }
            if let Some(temp) = temp {
                for key in ["TMPDIR", "TMP", "TEMP"] {
                    command.env(key, temp);
                }
            }
            command = isolation.prepare(command, options, grants, network.as_ref(), temp)?;
        }
        command
            .current_dir(cwd)
            .stdin(if piped_stdin {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        Ok((command, network))
    }

    /// 这条命令跑不跑得、真正起的是哪个文件。**前台、后台、交互同一份判据**——各写一遍的话，
    /// 硬拒绝名单迟早只在其中一处生效。
    ///
    /// 裸名照旧按 `PATH` 找；带 `/` 的相对路径是工作目录下的本地脚本，在包着工作目录的那个授权根里
    /// 按读的规则解析成真实路径再起；`rm` / `rmdir` / `chmod` 的每一个路径操作数都得落在根里（`D-20`）。
    fn command_target(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
    ) -> Result<String, HostError> {
        if cfg!(windows)
            && !crate::workspace::windows_file_segment(
                executable.rsplit('/').next().unwrap_or_default(),
            )
        {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "That executable name is not valid on Windows.",
            ));
        }
        if executable.trim().is_empty() || executable.contains('\\') || executable.starts_with('/')
        {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "A command is a bare executable name, or a script path relative to its working directory inside the authorized root.",
            ));
        }
        let name = executable.rsplit('/').next().unwrap_or(executable);
        let stem = command_stem(name);
        if never_run(name) {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "That command is never run by this host.",
            ));
        }
        let bound = ROOT_BOUND.iter().any(|one| stem.eq_ignore_ascii_case(one));
        if !executable.contains('/') && !bound {
            return Ok(executable.to_string());
        }
        // 按**真实的**工作目录解析：工作目录里有一段是链回根的符号链接时，字面上的 `..`
        // 和内核走的 `..` 不是同一个地方。
        let here = cwd.canonicalize().map_err(|_| {
            HostError::new("ROOT_NOT_FOUND", "The working directory does not exist.")
        })?;
        let root = self
            .root_paths()
            .into_iter()
            .filter(|root| here.starts_with(root))
            .max_by_key(|root| root.as_os_str().len())
            .ok_or_else(|| {
                if bound {
                    HostError::new(
                        "COMMAND_DENIED",
                        format!("\"{executable}\" only runs inside an authorized root."),
                    )
                } else {
                    HostError::new("ROOT_PATH_DENIED", "Path is outside the authorized root.")
                }
            })?;
        let inside_root = |path: &str| -> Result<String, HostError> {
            // **带 `..` 段的一律拒。** 字面上消掉 `..` 和内核走的不是一回事：`shared` 是链到根外的
            // 符号链接时，`shared/../important` 字面上在根里，内核却先跟链接再退一级，删到根外去。
            if path.split(['/', '\\']).any(|segment| segment == "..") {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "A path with a \"..\" segment is not accepted here.",
                ));
            }
            let mut joined = here.clone();
            for component in Path::new(path).components() {
                match component {
                    Component::ParentDir => {
                        joined.pop();
                    }
                    Component::Normal(part) => joined.push(part),
                    Component::CurDir => {}
                    Component::RootDir | Component::Prefix(_) => {
                        joined = PathBuf::from(component.as_os_str());
                    }
                }
            }
            match joined.strip_prefix(&root) {
                Ok(rel) if !rel.as_os_str().is_empty() => Ok(rel.to_string_lossy().into_owned()),
                _ => Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                )),
            }
        };
        let spawn = if executable.contains('/') {
            let real = crate::workspace::resolve_script(&root, &inside_root(executable)?)?;
            // 解析出来的真实文件也按名字认一遍：`./x` 链到根里的 `sudo` 一样拒。
            let real_name = real
                .file_name()
                .map(|one| one.to_string_lossy().into_owned())
                .unwrap_or_default();
            if never_run(&real_name) {
                return Err(HostError::new(
                    "COMMAND_DENIED",
                    "That command is never run by this host.",
                ));
            }
            real.to_string_lossy().into_owned()
        } else {
            executable.to_string()
        };
        if bound {
            for operand in path_operands(stem, argv) {
                inside_root(operand)
                    .and_then(|rel| crate::workspace::resolve_inside_for_removal(&root, &rel))
                    .map_err(|error| {
                        HostError::new(
                            "COMMAND_DENIED",
                            format!(
                                "\"{executable}\" may only touch paths inside the authorized root, other than the root itself ({}).",
                                error.code()
                            ),
                        )
                    })?;
            }
        }
        Ok(spawn)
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
            if !is_valid_grant_path(&one.path) {
                return Err(HostError::new(
                    "COMMAND_DENIED",
                    format!(
                        "Sandbox grants are invalid: \"{}\" is not a valid normalized absolute path.",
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
    #[cfg(any(test, feature = "testing"))]
    pub fn run_command(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        timeout_ms: u64,
        command_id: Option<&str>,
        grants: Option<&CommandGrants>,
        options: &SpawnOptions,
    ) -> Result<CommandReceipt, HostError> {
        self.run_reserved(
            executable,
            argv,
            cwd,
            env_allowlist,
            timeout_ms,
            self.reserve(command_id)?,
            grants,
            options,
        )
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "Mirrors the existing Host wire operation; grouping would change its contract"
    )]
    pub(crate) fn run_reserved(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        timeout_ms: u64,
        mut dispatch: Dispatch,
        grants: Option<&CommandGrants>,
        options: &SpawnOptions,
    ) -> Result<CommandReceipt, HostError> {
        drop(self.write_access()?);
        let executable = self.command_target(executable, argv, cwd)?;
        if let Some(named) = grants {
            Self::assert_grants(named)?;
        }

        let feed = options.stdin.as_deref();
        let temp = self.command_temp(&mut dispatch)?;
        let (mut command, mut network) = self.configured_command(
            &executable,
            argv,
            cwd,
            env_allowlist,
            grants,
            options,
            feed.is_some(),
            temp.as_deref(),
        )?;

        let access = self.write_access()?;
        let Some(mut child) = dispatch.spawn(&mut command, &mut network)? else {
            return Ok(cancelled_receipt());
        };
        drop(access);
        let pid = child.id();
        feed_stdin(&mut child, feed);
        let command_id = dispatch.id.as_deref();
        let stdout_pipe = child.stdout.take();
        let stderr_pipe = child.stderr.take();
        let progress = options.progress.as_ref().map(|report| {
            report(CommandProgress::default());
            Arc::new(Mutex::new(CommandProgress::default()))
        });
        let mut notified = 0;
        let mut sample = || {
            if let (Some(report), Some(held)) = (&options.progress, &progress) {
                let frame = held
                    .lock()
                    .ok()
                    .and_then(|p| (p.bytes != notified).then(|| p.clone()));
                if let Some(frame) = frame {
                    notified = frame.bytes;
                    report(frame);
                }
            }
        };
        let mut sampled_at = Instant::now();
        let out_buf = Arc::new(Mutex::new(HeadTail::new(self.foreground_output_bytes)));
        let err_buf = Arc::new(Mutex::new(HeadTail::new(self.foreground_output_bytes)));
        if let Some(pipe) = stdout_pipe {
            let sink = Arc::clone(&out_buf);
            let live = progress.clone();
            std::thread::spawn(move || drain_bounded(pipe, sink, live));
        } else if let Ok(mut held) = out_buf.lock() {
            held.done = true;
        }
        if let Some(pipe) = stderr_pipe {
            let sink = Arc::clone(&err_buf);
            let live = progress.clone();
            std::thread::spawn(move || drain_bounded(pipe, sink, live));
        } else if let Ok(mut held) = err_buf.lock() {
            held.done = true;
        }

        let clear_running_pid = || {
            if let Some(id) = command_id
                && let Ok(mut held) = self.running.lock()
                && let Some(entry) = held.get_mut(id)
            {
                entry.pid = None;
            }
        };
        let deadline =
            std::time::Instant::now().checked_add(Duration::from_millis(timeout_ms.max(1)));
        let mut timed_out = false;
        let mut cancelled = false;
        let mut reaped = false;
        let mut reaped_at: Option<std::time::Instant> = None;
        let mut status = None;
        loop {
            if dispatch.cancelled() {
                cancelled = true;
                if !reaped || group_alive(pid) {
                    kill_group(pid);
                }
                if !reaped {
                    #[cfg(windows)]
                    let _ = child.kill();
                    let _ = child.wait();
                    clear_running_pid();
                }
                break;
            }
            if deadline.is_some_and(|until| std::time::Instant::now() >= until) {
                timed_out = true;
                if !reaped || group_alive(pid) {
                    kill_group(pid);
                }
                if !reaped {
                    #[cfg(windows)]
                    let _ = child.kill();
                    let _ = child.wait();
                    clear_running_pid();
                }
                status = None;
                break;
            }
            if progress.is_some() && sampled_at.elapsed() >= Duration::from_millis(200) {
                sample();
                sampled_at = Instant::now();
            }
            if !reaped {
                match child.try_wait() {
                    Ok(Some(one)) => {
                        reaped = true;
                        reaped_at = Some(std::time::Instant::now());
                        status = Some(one);
                        // HS-09：子进程一被回收立即清除 `running` 中的 `pid`（远早于管道排空），
                        // 确保后续 `cancel_command` 绝不向已回收/复用的 PID 发信号。
                        clear_running_pid();
                    }
                    Ok(None) => {}
                    // `try_wait()` 底层 `waitpid(..., WNOHANG)` 不自动重试 `EINTR`：
                    // 并发 `SIGCHLD` 打断时必须重试，避免漏收退出码并留下僵尸子进程。
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => {
                        clear_running_pid();
                        break;
                    }
                }
            }
            // 直系进程退了不算完：继承管道的子孙可能还占着组。
            if reaped && !group_alive(pid) {
                break;
            }
            // **直系进程退了，给一小段宽限就交退出码**（`HP-23`）：一个常驻子孙占着组不放，
            // 一条早已跑完的命令原来要一直挂到超时。宽限过了，仅在组内仍有存活子孙时清组（`HS-09`）。
            if reaped_at.is_some_and(|at| at.elapsed() > EXIT_GRACE) {
                if group_alive(pid) {
                    kill_group(pid);
                }
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }

        // 进入管道排空前确保已清除 `pid`：绝不在排空窗口期保留可被信号命中的 PID。
        clear_running_pid();
        let drain_until = std::time::Instant::now() + Duration::from_secs(2);
        while std::time::Instant::now() < drain_until {
            let out_done = out_buf.lock().map(|one| one.done).unwrap_or(true);
            let err_done = err_buf.lock().map(|one| one.done).unwrap_or(true);
            if out_done && err_done {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        cancelled |= dispatch.finish();

        if !cancelled && !timed_out {
            sample();
        }
        let mut out = out_buf.lock().unwrap_or_else(|one| one.into_inner());
        let mut err = err_buf.lock().unwrap_or_else(|one| one.into_inner());
        let timed_out = timed_out && !cancelled;
        let (stdout, out_cut) = out.decode();
        let (stderr, err_cut) = err.decode();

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
}

/// 校验沙箱点名路径：与 JS `sandbox-grants.ts` 对齐，接受绝对 POSIX / Windows 盘符 / UNC 路径，
/// 拒绝 NUL、相对路径、含 `..` 段以及 server/share 为空、`.`、`..`、`?` 的非法 UNC。
fn is_valid_grant_path(path: &str) -> bool {
    if path.trim().is_empty() || path.contains('\0') {
        return false;
    }
    if let Some(rest) = path.strip_prefix(r"\\") {
        let mut segments = rest.split(['\\', '/']);
        let (Some(server), Some(share)) = (segments.next(), segments.next()) else {
            return false;
        };
        if server.trim().is_empty()
            || share.trim().is_empty()
            || matches!(server, "." | ".." | "?")
            || matches!(share, "." | "..")
        {
            return false;
        }
        return !segments.any(|seg| seg == "..");
    }
    let bytes = path.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/')
    {
        return !path[3..].split(['\\', '/']).any(|seg| seg == "..");
    }
    if path.starts_with('/') {
        return !path.split('/').any(|seg| seg == "..");
    }
    false
}
/// 路径操作数：跳过开关，`--` 之后都算操作数（和 Node 侧 `pathOperands` 同一条）。
///
/// `chmod` 照 GNU 的读法找模式：第一个长得像模式的（含 `-w`、`+x`、`=r` 这种以符号开头的）才是模式，
/// 其后再像模式的一律当路径核——`chmod -w u+x` 里 `u+x` 是文件。`--reference=…` 给了就没有模式。
/// 拿不准的都当路径核：多核一个无害，漏核一个就越界了。
fn path_operands<'a>(stem: &str, argv: &'a [String]) -> Vec<&'a str> {
    let mut operands = Vec::new();
    let mut flags = true;
    let mut mode_seen = !stem.eq_ignore_ascii_case("chmod")
        || argv.iter().any(|arg| arg.starts_with("--reference"));
    for arg in argv {
        if flags && arg == "--" {
            flags = false;
            continue;
        }
        if !mode_seen && is_chmod_mode(arg) {
            mode_seen = true;
            continue;
        }
        if flags && arg.starts_with('-') && arg != "-" && !is_chmod_mode(arg) {
            continue;
        }
        operands.push(arg.as_str());
    }
    operands
}

/// `chmod` 的模式写法。绝对路径和 `..` 永远对不上它。
fn is_chmod_mode(arg: &str) -> bool {
    if !arg.is_empty() && arg.len() <= 4 && arg.bytes().all(|b| (b'0'..=b'7').contains(&b)) {
        return true;
    }
    !arg.is_empty()
        && arg.split(',').all(|clause| {
            let ops = clause.trim_start_matches(['u', 'g', 'o', 'a']);
            !ops.is_empty()
                && ops.starts_with(['-', '+', '='])
                && ops.bytes().all(|b| b"-+=rwxXstugo".contains(&b))
        })
}

/// 一条后台命令结束了：记进「已结束」，已结束的输出合起来超过 `budget` 时，从最早结束的那一条起放掉
/// （`L5`，和 Node 侧同一条）。放掉的再读报 `COMMAND_FAILED`；已经在等它的 `wait_background` 照样拿到回执
/// （它手里握着同一份）。最新结束的那一条不放。
fn retire(
    table: &Mutex<HashMap<String, Arc<Held>>>,
    finished: &Mutex<Finished>,
    released: &Mutex<ReleasedIds>,
    id: &str,
    budget: usize,
    count: usize,
) {
    let (Ok(mut table), Ok(mut finished)) = (table.lock(), finished.lock()) else {
        return;
    };
    let Some(bytes) = table.get(id).and_then(|held| {
        held.state
            .lock()
            .ok()
            .map(|one| one.stdout.retained() + one.stderr.retained())
    }) else {
        return;
    };
    finished.entries.push_back((id.to_owned(), bytes));
    finished.bytes += bytes;
    while (finished.bytes > budget || finished.entries.len() > count) && finished.entries.len() > 1
    {
        let Some((oldest, released_bytes)) = finished.entries.pop_front() else {
            break;
        };
        finished.bytes -= released_bytes;
        table.remove(&oldest);
        if let Ok(mut gone) = released.lock() {
            gone.insert(oldest);
        }
    }
}

/// 把这一笔的 stdin 整段写进去、随即关掉（命令型钩子的载荷走这里，不走 argv）。另起一个线程写：
/// 子进程不读 stdin、管道写满时不卡住这一侧；子进程先退出时写碰上断管，那不是这一笔的失败。
fn feed_stdin(child: &mut std::process::Child, feed: Option<&str>) {
    if let Some(text) = feed
        && let Some(mut pipe) = child.stdin.take()
    {
        let bytes = text.as_bytes().to_vec();
        std::thread::spawn(move || {
            let _ = pipe.write_all(&bytes);
        });
    }
}

/// 一个代理地址里带没带用户名 / 密码（和 Node 侧 `carriesUserinfo` 同一条）：**值里有 `@` 就当带了**。
/// 不按 URL 解析——`http:/user:pass@proxy`、反斜杠写法这些读不成或读法不一的，凭据照样在里面。
fn carries_userinfo(value: &str) -> bool {
    value.contains('@')
}

/// 只挡两类（`HP-23` / `D-20`，和 Node 侧 `node-command-env.ts` 同一份）：改写子进程加载什么的注入变量，
/// 和看名字就是密钥的（加上能替人签 SSH 的 `SSH_AUTH_SOCK`）。研发要的普通变量（`PYTHONPATH`、
/// `AWS_REGION`、`GITHUB_REF`、`CARGO_HOME`…）名单里点了名就给。
pub(crate) fn is_blocked_env_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "NODE_OPTIONS" | "RUBYOPT" | "PERL5OPT" | "SSH_AUTH_SOCK" | "AWS_ACCESS_KEY_ID"
    ) || upper.starts_with("LD_")
        || upper.starts_with("DYLD_")
        || upper.ends_with("_KEY")
        || upper.ends_with("_SECRET")
        || upper.ends_with("_TOKEN")
        || upper.ends_with("_PASSWORD")
        || upper.ends_with("_CREDENTIAL")
        || upper.ends_with("_CREDENTIALS")
        || upper.contains("_SECRET_")
        || upper.contains("_TOKEN_")
        || upper.contains("_PASSWORD_")
        || upper.contains("_CREDENTIAL_")
}
/// **`PATH` 只留绝对项。** `.`、空项、相对项相对子进程的目录，也就是授权根——丢掉；绝对项一律留下，
/// `$HOME` 下的工具链和 `.venv/bin` 不因为根恰好包着它们就被抹掉（`HP-23`）。一个都不剩时不给 `PATH`：
/// 给空串等于给一个空项，照样在根里找。
fn absolute_path_entries(value: &str) -> Option<std::ffi::OsString> {
    let kept: Vec<PathBuf> = std::env::split_paths(value)
        .filter(|entry| entry.is_absolute())
        .collect();
    if kept.is_empty() {
        return None;
    }
    std::env::join_paths(kept).ok()
}
/// 全速抽干一路输出进滑动窗口，每来一块叫醒等着的读（`HP-27`）：从不因为没人读而反压子进程。
fn drain_window(mut pipe: impl Read, sink: &Held, stderr: bool) {
    let mut buffer = [0u8; 8192];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) => break,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
            Ok(n) => sink.update(|held| {
                if stderr {
                    held.stderr.push(&buffer[..n]);
                } else {
                    held.stdout.push(&buffer[..n]);
                }
            }),
        }
    }
}
/// Host-internal bounded snapshot. The adapter applies the shared public redactor before publication.
#[derive(Default, Clone, Serialize)]
pub struct CommandProgress {
    pub bytes: u64,
    pub tail: Vec<String>,
}

#[derive(Default)]
struct ProgressLine {
    partial: Vec<u8>,
    oversized: bool,
    hidden: bool,
}

impl CommandProgress {
    fn push(&mut self, chunk: &[u8], state: &mut ProgressLine) {
        let ProgressLine {
            partial,
            oversized,
            hidden,
        } = state;
        self.bytes += chunk.len() as u64;
        // Four bytes per UTF-8 scalar plus CR and one overflow sentinel. Each pipe owns its fragment.
        const MAX_CHARS: usize = 256;
        const CAP: usize = MAX_CHARS * 4 + 2;
        for line in chunk.split_inclusive(|b| *b == b'\n') {
            let body = line.strip_suffix(b"\n").unwrap_or(line);
            partial.extend_from_slice(body);
            if body.len() != line.len() || partial.len() >= CAP {
                let complete = partial.strip_suffix(b"\r").unwrap_or(partial);
                // Bound before IPC. A marker may already have left the last three lines
                // by the time the next sample is taken. State belongs to this pipe.
                let begin = complete.windows(11).rposition(|s| s == b"-----BEGIN ");
                let end = complete.windows(9).rposition(|s| s == b"-----END ");
                let show = !*hidden && begin.is_none() && end.is_none();
                if begin.is_some() || end.is_some() {
                    *hidden = begin > end;
                }
                if body.len() == line.len() {
                    *oversized = true;
                    let keep = b"-----BEGIN ".len() - 1;
                    partial.drain(..partial.len() - keep);
                    continue;
                }
                if show
                    && !*oversized
                    && !complete.is_empty()
                    && let Ok(text) = std::str::from_utf8(complete)
                    && text.encode_utf16().count() <= MAX_CHARS
                    && !text.chars().any(char::is_control)
                {
                    if self.tail.len() == 3 {
                        self.tail.remove(0);
                    }
                    self.tail.push(text.to_owned());
                }
                partial.clear();
                *oversized = false;
            }
        }
    }
}

fn drain_bounded(
    mut pipe: impl Read,
    sink: Arc<Mutex<HeadTail>>,
    progress: Option<Arc<Mutex<CommandProgress>>>,
) {
    let mut line = ProgressLine::default();
    let mut buffer = [0u8; 8192];
    loop {
        match pipe.read(&mut buffer) {
            Ok(0) => break,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
            Ok(n) => {
                if let Some(progress) = &progress
                    && let Ok(mut frame) = progress.lock()
                {
                    frame.push(&buffer[..n], &mut line);
                }
                if let Ok(mut held) = sink.lock() {
                    held.push(&buffer[..n]);
                }
            }
        }
    }
    if let Ok(mut held) = sink.lock() {
        held.done = true;
    }
}

/// D-20。完整回执直接接收管道字节。有显式预算时按解码后的 UTF-8 字节保留头尾。
#[derive(Debug, Default)]
struct HeadTail {
    limit: Option<usize>,
    head: Vec<u8>,
    tail: std::collections::VecDeque<u8>,
    pending: Vec<u8>,
    omitted: u64,
    done: bool,
}

impl HeadTail {
    fn new(limit: Option<usize>) -> Self {
        Self {
            limit,
            ..Self::default()
        }
    }

    fn push(&mut self, bytes: &[u8]) {
        let Some(limit) = self.limit else {
            self.head.extend_from_slice(bytes);
            return;
        };
        let mut pending = std::mem::take(&mut self.pending);
        pending.extend_from_slice(bytes);
        let end = complete_end(&pending);
        self.retain(String::from_utf8_lossy(&pending[..end]).as_bytes(), limit);
        pending.drain(..end);
        self.pending = pending;
    }

    fn retain(&mut self, bytes: &[u8], limit: usize) {
        let take = bytes.len().min(limit.div_ceil(2) - self.head.len());
        self.head.extend_from_slice(&bytes[..take]);
        self.tail.extend(&bytes[take..]);
        let over = self.tail.len().saturating_sub(limit / 2);
        self.tail.drain(..over);
        self.omitted += over as u64;
    }

    fn decode(&mut self) -> (String, bool) {
        if let Some(limit) = self.limit {
            let pending = std::mem::take(&mut self.pending);
            self.retain(String::from_utf8_lossy(&pending).as_bytes(), limit);
        }
        let mut front = std::mem::take(&mut self.head);
        if self.omitted == 0 {
            front.extend(self.tail.drain(..));
            return (
                String::from_utf8(front)
                    .unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()),
                false,
            );
        }
        let back = self.tail.make_contiguous();
        let total = self.omitted + (front.len() + back.len()) as u64;
        let marker = |n: u64| format!("\n…[{n} bytes of output omitted]…\n");
        let Some(room) = (front.len() + back.len()).checked_sub(marker(total).len()) else {
            return (String::new(), true);
        };
        let end = complete_end(&front[..room.div_ceil(2)]);
        let mut start = back.len() - room / 2;
        while start < back.len() && back[start] & 0xc0 == 0x80 {
            start += 1;
        }
        let dropped = total - (end + back.len() - start) as u64;
        (
            format!(
                "{}{}{}",
                String::from_utf8_lossy(&front[..end]),
                marker(dropped),
                String::from_utf8_lossy(&back[start..])
            ),
            true,
        )
    }
}

/// 去掉末尾不完整的那个 UTF-8 字符后的长度。
fn complete_end(bytes: &[u8]) -> usize {
    for index in (bytes.len().saturating_sub(4)..bytes.len()).rev() {
        let lead = bytes[index];
        if lead & 0xc0 == 0x80 {
            continue;
        }
        return match std::str::from_utf8(&bytes[index..]) {
            Err(error) if error.error_len().is_none() => index,
            _ => bytes.len(),
        };
    }
    bytes.len()
}

#[test]
fn defer_only_incomplete_unicode_prefixes() {
    for bytes in [
        &[0xff][..],
        &[0xc1],
        &[0xed, 0xa0],
        &[0xf4, 0x91],
        &[0xe0, 0x80],
    ] {
        assert_eq!(complete_end(bytes), bytes.len());
    }
    assert_eq!(complete_end(&[0xff, 0xf0, 0x9f, 0x98]), 1);
    assert_eq!(complete_end("x😊".as_bytes()), 5);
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
    use super::{OutputWindow, Processes, carries_userinfo, is_chmod_mode, path_operands};

    #[test]
    #[cfg(unix)]
    fn cancel_while_dispatch_is_queued_prevents_spawn_and_allows_reuse() {
        let host = Processes::default();
        let dir = std::env::temp_dir().join(format!("cmd-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        for mode in ["foreground", "background", "interactive"] {
            let dispatch = host.reserve(Some("running")).unwrap();
            assert!(host.reserve(Some("running")).is_err());
            assert!(host.cancel_command("running").unwrap());
            assert!(!host.cancel_command("running").unwrap());
            let options = super::SpawnOptions::default();
            let argv = vec!["-c".into(), "echo unexpected > result".into()];
            if mode == "foreground" {
                let receipt = host
                    .run_reserved("sh", &argv, &dir, &[], 5000, dispatch, None, &options)
                    .unwrap();
                assert!(receipt.cancelled);
                assert_eq!(receipt.exit_code, None);
            } else {
                let result = host.spawn_background(
                    "sh",
                    &argv,
                    &dir,
                    &[],
                    dispatch,
                    None,
                    &options,
                    mode == "interactive",
                );
                assert_eq!(result.unwrap_err().code(), "CANCELLED");
            }
            assert!(!dir.join("result").exists());
            assert!(!host.cancel_command("running").unwrap());
        }
        let success = host
            .run_command(
                "sh",
                &["-c".into(), "echo done > result".into()],
                &dir,
                &[],
                5000,
                Some("running"),
                None,
                &super::SpawnOptions::default(),
            )
            .unwrap();
        assert_eq!(success.exit_code, Some(0));
        assert_eq!(
            std::fs::read_to_string(dir.join("result")).unwrap().trim(),
            "done"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[cfg(unix)]
    fn cancel_all_stops_every_command_still_preparing_or_running() {
        let host = Processes::default();
        let dir = std::env::temp_dir().join(format!("cmd-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&dir).unwrap();
        let options = super::SpawnOptions::default();
        let queued = host.reserve(Some("queued")).unwrap();
        host.start_background(
            "sh",
            &["-c".into(), "sleep 5; echo late > result".into()],
            &dir,
            &[],
            "running",
            &options,
        )
        .unwrap();
        host.cancel_all().unwrap();
        assert!(host.wait_background("running").unwrap().cancelled);
        let late = host.run_reserved(
            "sh",
            &["-c".into(), "echo late > queued".into()],
            &dir,
            &[],
            5000,
            queued,
            None,
            &options,
        );
        assert!(late.unwrap().cancelled);
        assert!(!dir.join("result").exists());
        assert!(!dir.join("queued").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn proxy_userinfo_reads_like_the_node_host() {
        for carrying in [
            "http://user:pass@proxy:8080",
            "user:pass@proxy:8080",
            "http://user@proxy",
            "socks5://u:p@[::1]:1080",
            "not a url @ all",
            "http:/user:pass@proxy:8080",
            "http:\\\\user:pass@proxy:8080",
            "@proxy",
        ] {
            assert!(carries_userinfo(carrying), "{carrying}");
        }
        for clean in [
            "http://proxy:8080",
            "proxy:8080",
            "https://proxy.example",
            "",
        ] {
            assert!(!carries_userinfo(clean), "{clean}");
        }
    }

    #[test]
    fn anchor_during_an_unfinished_character() {
        let mut window = OutputWindow::new(8);
        window.push(&[240, 159]);
        let mark = window.read(usize::MAX, false);
        assert_eq!(mark.next, 0);
        window.push(&[152, 138, 88]);
        assert_eq!(window.read(mark.next, false).text, "😊X");
        let mid = window.read(1, false);
        assert_eq!((mid.text.as_str(), mid.skipped, mid.next), ("X", 3, 5));
    }

    #[test]
    fn the_window_keeps_the_newest_bytes_and_counts_what_slid_out() {
        let mut window = OutputWindow::new(8);
        window.push(b"0123456789");
        let read = window.read(0, false);
        assert_eq!(read.text, "23456789");
        assert_eq!((read.next, read.skipped), (10, 2));
        // 半个字符等下一块；进程结束了才按替换符交出。
        window.push("\u{6c49}".as_bytes()[..2].as_ref());
        assert_eq!(window.read(10, false).text, "");
        assert_eq!(window.read(10, true).text, "\u{fffd}");
        window.release(10);
        assert_eq!(window.read(0, false).skipped, 10);
    }
    use std::path::Path;

    #[test]
    fn never_run_strips_windows_suffixes_case_insensitively() {
        let processes = Processes::new();
        for denied in ["sudo.CmD", "SUDO.exe", "chown.Exe", "dd.bAt", "mkfs.cMd"] {
            let err = processes
                .command_target(denied, &[], Path::new("."))
                .expect_err(&format!("{denied} must be denied"));
            assert_eq!(err.code(), "COMMAND_DENIED", "unexpected code for {denied}");
        }
        for allowed in ["git", "echo.exe", "node.Exe", "tool.CmD", "build.BaT"] {
            assert!(
                processes
                    .command_target(allowed, &[], Path::new("."))
                    .is_ok(),
                "{allowed} should be allowed"
            );
        }
        // `rm` 不再一律拒，但没有授权根包着工作目录时它哪儿也删不了。
        for bound in ["rm.exe", "RM", "chmod.BaT"] {
            assert!(
                processes
                    .command_target(bound, &["x".to_string()], Path::new("."))
                    .is_err(),
                "{bound} outside any authorized root must be refused"
            );
        }
    }

    #[test]
    fn path_operands_skip_flags_and_the_chmod_mode() {
        let argv = |items: &[&str]| items.iter().map(|one| one.to_string()).collect::<Vec<_>>();
        assert_eq!(
            path_operands("rm", &argv(&["-rf", "a", "--", "-b"])),
            vec!["a", "-b"]
        );
        assert_eq!(
            path_operands("chmod", &argv(&["-R", "u+x", "/etc/passwd"])),
            vec!["/etc/passwd"]
        );
        // 模式写成 `-x` 时它就是模式，后面每一个都是路径——绝对路径对不上模式写法。
        assert_eq!(
            path_operands("chmod", &argv(&["-x", "/etc/passwd"])),
            vec!["/etc/passwd"]
        );
        // GNU 把 `-w` 当模式、`u+x` 当文件：`u+x` 必须当路径核。
        assert_eq!(path_operands("chmod", &argv(&["-w", "u+x"])), vec!["u+x"]);
        assert_eq!(
            path_operands("chmod", &argv(&["--reference=a", "u+x"])),
            vec!["u+x"]
        );
        assert!(is_chmod_mode("755") && is_chmod_mode("go-w,a+r") && !is_chmod_mode("../x"));
    }
}
