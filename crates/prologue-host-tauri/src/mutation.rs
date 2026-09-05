//! 桌面 Host 的写入与命令。语义必须和 JS 侧 `node-mutation.ts` 一致：
//! 写前复核基础内容、检查点、临时文件加原子改名、写入串行；
//! 命令不经 shell、环境变量白名单、输出有界、超时与退出码分得开。

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use prologue_host_contract::HostError;

use crate::workspace::hex_digest;
use serde::{Deserialize, Serialize};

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckpointSummary {
    pub checkpoint_id: String,
    /// 哪个 Session 打的。跨 Session 隔离按它。
    pub session_id: Option<String>,
    /// 哪一次 Run 打的。**按消息回退按它挑**，不按时刻——一次提问
    /// 和紧接着的一次写落在同一毫秒里是常事，那时先后分不出来。
    pub run_id: Option<String>,
    pub paths: Vec<String>,
    pub taken_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindFile {
    pub path: String,
    /// 盘上现在的摘要。文件不存在时 `None`。
    pub current: Option<String>,
    /// 回退之后会变成的那一版的摘要。当时不存在则 `None`（回退＝删掉）。
    pub restored: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindPreview {
    pub checkpoint_id: String,
    pub files: Vec<RewindFile>,
    /// 确认时带回来复验。外面改过或预览过期，确认必须失败且零写入。
    pub fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathChangeReceipt {
    pub path: String,
    /// 挪到哪。删除时是 `None`。
    pub to: Option<String>,
    /// 动手之前打的检查点。回退按它找。
    pub checkpoint_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchReceipt {
    pub path: String,
    pub byte_length: u64,
    pub checkpoint_id: String,
    /// 写完之后**盘上那些字节**的 SHA-256（小写十六进制）。
    ///
    /// 读取回执给的是「写之前是哪一份」，这个给的是「现在是哪一份」。
    /// 两头都由 Host 说，上层才能不猜地回答「这份文档存到哪一版了」。
    pub digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindReceipt {
    pub restored: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandReceipt {
    /// `None` 表示没跑完（超时或起不来）。**不是 0。**
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
    pub timed_out: bool,
}

/// 一份检查点。**只记被碰过的文件的原文**，不整树拷贝。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Checkpoint {
    #[serde(default)]
    id: String,
    root_id: String,
    /// 相对路径 → 应用前的内容。`None` 表示当时不存在。
    before: Vec<(String, Option<String>)>,
    /// 哪个 Session 打的。
    #[serde(default)]
    session_id: Option<String>,
    /// 哪一次 Run 打的。
    #[serde(default)]
    run_id: Option<String>,
    #[serde(default)]
    taken_at_ms: u64,
}

/// 一条还在后台跑的命令：攒下来的输出和结束状态。
#[derive(Debug, Default)]
struct Background {
    stdout: String,
    stderr: String,
    done: bool,
    exit_code: Option<i32>,
    truncated: bool,
}

pub struct Mutation {
    checkpoints: Mutex<HashMap<String, Checkpoint>>,
    /// 还在后台跑的那些：id → 攒下来的输出和结束状态。
    background: Mutex<HashMap<String, Arc<Mutex<Background>>>>,
    /// 交互进程的 stdin。**开着才写得进去**。
    interactive: Mutex<HashMap<String, std::process::ChildStdin>>,
    /// 还在跑的命令：调用方给的 id → 进程组 pid。
    ///
    /// 记 pid 而不是句柄：要杀的是**整个进程组**，那要的正是一个数字。
    running: Mutex<HashMap<String, u32>>,
    /// 检查点索引落在哪。**重启之后还在**——不落盘的话「上次那笔写入
    /// 对应哪个检查点」在重启后就永远答不上来，而那正是人最想回退的时候。
    checkpoint_dir: Option<PathBuf>,
    /// 同一工作区的写入串行。按解析后的真实路径排队——两个名字指向
    /// 同一文件也要排成一次一个，否则并发写会互相盖掉。
    write_lock: Mutex<()>,
}

fn apply_failed() -> HostError {
    HostError::new("PATCH_APPLY_FAILED", "The patch could not be written to disk.")
}

impl Mutation {
    pub fn new() -> Self {
        Self::with_checkpoint_dir(None)
    }

    pub fn with_checkpoint_dir(checkpoint_dir: Option<PathBuf>) -> Self {
        let mut held = HashMap::new();
        // 重启后把索引读回来。**读不动的那一份跳过**——不因为一份坏了
        // 就把别的也丢掉。
        if let Some(dir) = checkpoint_dir.as_ref() {
            if let Ok(entries) = fs::read_dir(dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|one| one.to_str()) != Some("json") {
                        continue;
                    }
                    if let Ok(text) = fs::read_to_string(&path) {
                        if let Ok(checkpoint) = serde_json::from_str::<Checkpoint>(&text) {
                            held.insert(checkpoint.id.clone(), checkpoint);
                        }
                    }
                }
            }
        }
        Self {
            checkpoints: Mutex::new(held),
            checkpoint_dir,
            running: Mutex::new(HashMap::new()),
            background: Mutex::new(HashMap::new()),
            interactive: Mutex::new(HashMap::new()),
            write_lock: Mutex::new(()),
        }
    }

    /// 记一个检查点，顺带落盘。
    fn remember(&self, checkpoint: Checkpoint) -> Result<(), HostError> {
        if let Some(dir) = self.checkpoint_dir.as_ref() {
            fs::create_dir_all(dir).map_err(|_| apply_failed())?;
            let text = serde_json::to_string(&checkpoint).map_err(|_| apply_failed())?;
            fs::write(dir.join(format!("{}.json", checkpoint.id)), text)
                .map_err(|_| apply_failed())?;
        }
        self.checkpoints
            .lock()
            .map_err(|_| apply_failed())?
            .insert(checkpoint.id.clone(), checkpoint);
        Ok(())
    }

    pub fn list_checkpoints(
        &self,
        root_id: &str,
        session_id: Option<&str>,
    ) -> Result<Vec<CheckpointSummary>, HostError> {
        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let mut out: Vec<CheckpointSummary> = held
            .values()
            .filter(|one| one.root_id == root_id)
            .filter(|one| session_id.is_none() || one.session_id.as_deref() == session_id)
            .map(|one| CheckpointSummary {
                checkpoint_id: one.id.clone(),
                session_id: one.session_id.clone(),
                run_id: one.run_id.clone(),
                paths: one.before.iter().map(|(path, _)| path.clone()).collect(),
                taken_at_ms: one.taken_at_ms,
            })
            .collect();
        // **早的在前**，见合同。倒着排的话，一次要回好几个检查点的
        // 回退会按相反的顺序落盘，最后停在中间某一版上。
        out.sort_by(|left, right| left.taken_at_ms.cmp(&right.taken_at_ms));
        Ok(out)
    }

    pub fn preview_rewind(
        &self,
        root_id: &str,
        checkpoint_id: &str,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let checkpoint = held
            .get(checkpoint_id)
            .filter(|one| one.root_id == root_id)
            .ok_or_else(|| {
                HostError::new(
                    "CHECKPOINT_NOT_FOUND",
                    "That checkpoint is not available for this authorized root.",
                )
            })?;
        let mut files = Vec::new();
        for (path, before) in &checkpoint.before {
            let current = resolve(path).ok().and_then(|one| Self::read(&one));
            files.push(RewindFile {
                path: path.clone(),
                current: current.as_deref().map(|one| hex_digest(one.as_bytes())),
                restored: before.as_deref().map(|one| hex_digest(one.as_bytes())),
            });
        }
        // 指纹只盖**盘上现在是什么**：确认时要复验的正是这一样。
        let joined = files
            .iter()
            .map(|one| format!("{}:{}", one.path, one.current.as_deref().unwrap_or("-")))
            .collect::<Vec<_>>()
            .join("\n");
        Ok(RewindPreview {
            checkpoint_id: checkpoint_id.to_string(),
            files,
            fingerprint: hex_digest(joined.as_bytes())[..16].to_string(),
        })
    }

    fn read(absolute: &Path) -> Option<String> {
        fs::read_to_string(absolute).ok()
    }

    /// 临时文件 + sync + 原子改名。写一半不会让原文变坏。
    fn write(absolute: &Path, text: &str) -> Result<u64, HostError> {
        if let Some(parent) = absolute.parent() {
            fs::create_dir_all(parent).map_err(|_| apply_failed())?;
        }
        let temp = absolute.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        {
            let mut handle = fs::File::create(&temp).map_err(|_| apply_failed())?;
            handle.write_all(text.as_bytes()).map_err(|_| apply_failed())?;
            handle.sync_all().map_err(|_| apply_failed())?;
        }
        if fs::rename(&temp, absolute).is_err() {
            let _ = fs::remove_file(&temp);
            return Err(apply_failed());
        }
        Ok(text.as_bytes().len() as u64)
    }

    pub fn apply_patch(
        &self,
        root_id: &str,
        absolute: &Path,
        path: &str,
        base_text: &str,
        next_text: &str,
        session_id: Option<&str>,
        run_id: Option<&str>,
    ) -> Result<PatchReceipt, HostError> {
        let _serial = self
            .write_lock
            .lock()
            .map_err(|_| HostError::new("PATCH_APPLY_FAILED", "Host state is poisoned."))?;

        let current = Self::read(absolute);
        let expected = if base_text.is_empty() {
            None
        } else {
            Some(base_text.to_string())
        };

        // 写之前重新核对基础内容。不一致就冲突——**不覆盖**。
        // 这一刻的磁盘才是真值，准备时读到的只是当时的样子。
        if current != expected {
            return Err(HostError::new(
                "PATCH_BASE_CHANGED",
                if current.is_none() {
                    "That file no longer exists; the patch was not applied."
                } else {
                    "That file changed after the patch was prepared; the patch was not applied."
                },
            ));
        }

        // 先打检查点再写。回执要能指到它。
        let checkpoint_id = format!("cp-{}", uuid::Uuid::new_v4());
        self.remember(Checkpoint {
            id: checkpoint_id.clone(),
            root_id: root_id.to_string(),
            before: vec![(path.to_string(), current)],
            session_id: session_id.map(str::to_string),
            run_id: run_id.map(str::to_string),
            taken_at_ms: now_ms(),
        })?;

        let byte_length = Self::write(absolute, next_text)?;
        Ok(PatchReceipt {
            path: path.to_string(),
            byte_length,
            checkpoint_id,
            // 摘要按**刚写下去的那些字节**算，和 `workspace_read` 同一个算法。
            digest: hex_digest(next_text.as_bytes()),
        })
    }

    /// 删一条路径，或者把它挪到别处。
    ///
    /// 和补丁走同一条路：**先打检查点再动手**，回退按它找。删掉的
    /// 内容记在检查点里——不记的话，一次删除就是不可逆的，而补丁不是。
    pub fn change_path(
        &self,
        root_id: &str,
        absolute: &Path,
        path: &str,
        to: Option<(&Path, &str)>,
        session_id: Option<&str>,
        run_id: Option<&str>,
    ) -> Result<PathChangeReceipt, HostError> {
        let _serial = self
            .write_lock
            .lock()
            .map_err(|_| apply_failed())?;

        let Some(current) = Self::read(absolute) else {
            return Err(HostError::new(
                "PATCH_BASE_CHANGED",
                "That path does not exist; nothing was changed.",
            ));
        };

        let mut before = vec![(path.to_string(), Some(current))];
        if let Some((target_absolute, target_path)) = to {
            // 目标位置**也进检查点**：它原来是空的，回退就该把它清掉。
            before.push((target_path.to_string(), Self::read(target_absolute)));
        }

        let checkpoint_id = format!("cp-{}", uuid::Uuid::new_v4());
        self.remember(Checkpoint {
            id: checkpoint_id.clone(),
            root_id: root_id.to_string(),
            before,
            // **归属跟着这一笔走。** 原来这里硬写 `None`，于是一次删
            // 文件打的检查点谁也不属于——按 Session 列不到，回退也回
            // 不了它，而删掉的文件恰恰是最该回得来的。
            session_id: session_id.map(str::to_string),
            run_id: run_id.map(str::to_string),
            taken_at_ms: now_ms(),
        })?;

        match to {
            Some((target_absolute, _)) => {
                if let Some(parent) = target_absolute.parent() {
                    std::fs::create_dir_all(parent).map_err(|_| apply_failed())?;
                }
                std::fs::rename(absolute, target_absolute).map_err(|_| apply_failed())?;
            }
            None => std::fs::remove_file(absolute).map_err(|_| apply_failed())?,
        }

        Ok(PathChangeReceipt {
            path: path.to_string(),
            to: to.map(|(_, target_path)| target_path.to_string()),
            checkpoint_id,
        })
    }

    /// 丢到后台，**立刻返回**。
    ///
    /// 起不来就是起不来，**句柄不发**：发一个指向不存在进程的句柄，
    /// 调用方会一直等一个永远不来的结束。
    pub fn start_background(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        command_id: &str,
    ) -> Result<String, HostError> {
        Self::assert_runnable(executable)?;
        let mut command = std::process::Command::new(executable);
        command
            .args(argv)
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env_clear();
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        for name in env_allowlist {
            if let Ok(value) = std::env::var(name) {
                command.env(name, value);
            }
        }
        let mut child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That executable could not be started.")
        })?;
        let pid = child.id();

        let held = Arc::new(Mutex::new(Background::default()));
        self.background
            .lock()
            .map_err(|_| apply_failed())?
            .insert(command_id.to_string(), Arc::clone(&held));
        self.running
            .lock()
            .map_err(|_| apply_failed())?
            .insert(command_id.to_string(), pid);

        // 攒输出的那条线程。**不等它**——这正是「后台」的意思。
        let sink = Arc::clone(&held);
        std::thread::spawn(move || {
            use std::io::Read;
            let mut out = String::new();
            let mut err = String::new();
            if let Some(mut pipe) = child.stdout.take() {
                let _ = pipe.read_to_string(&mut out);
            }
            if let Some(mut pipe) = child.stderr.take() {
                let _ = pipe.read_to_string(&mut err);
            }
            let status = child.wait().ok();
            if let Ok(mut one) = sink.lock() {
                one.truncated = out.len() > MAX_OUTPUT_BYTES || err.len() > MAX_OUTPUT_BYTES;
                out.truncate(MAX_OUTPUT_BYTES);
                err.truncate(MAX_OUTPUT_BYTES);
                one.stdout = out;
                one.stderr = err;
                one.exit_code = status.and_then(|one| one.code());
                one.done = true;
            }
        });
        Ok(command_id.to_string())
    }

    /// 开一个可复用的交互进程。**同一个进程活着，来回说话。**
    ///
    /// 走的是管道，不是真 TTY——`isatty` 为假。要终端才肯干活的程序
    /// 在这里行为不同，这一点在合同上写明了。
    pub fn open_interactive(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        session_id: &str,
    ) -> Result<String, HostError> {
        Self::assert_runnable(executable)?;
        let mut command = std::process::Command::new(executable);
        command
            .args(argv)
            .current_dir(cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env_clear();
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        for name in env_allowlist {
            if let Ok(value) = std::env::var(name) {
                command.env(name, value);
            }
        }
        let mut child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That interactive process could not be started.")
        })?;
        let pid = child.id();
        let stdin = child.stdin.take().ok_or_else(|| {
            HostError::new("COMMAND_FAILED", "That interactive process has no stdin.")
        })?;

        let held = Arc::new(Mutex::new(Background::default()));
        // stdout 单开一条线程往缓冲里塞。**不等它**——交互进程本来就是
        // 「一边跑一边说话」。
        let sink = Arc::clone(&held);
        if let Some(mut pipe) = child.stdout.take() {
            std::thread::spawn(move || {
                use std::io::Read;
                let mut buffer = [0u8; 4096];
                loop {
                    match pipe.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            if let Ok(mut one) = sink.lock() {
                                if one.stdout.len() + n > MAX_OUTPUT_BYTES {
                                    one.truncated = true;
                                } else {
                                    one.stdout.push_str(&String::from_utf8_lossy(&buffer[..n]));
                                }
                            }
                        }
                    }
                }
                if let Ok(mut one) = sink.lock() {
                    one.done = true;
                }
            });
        }
        self.background
            .lock()
            .map_err(|_| apply_failed())?
            .insert(session_id.to_string(), held);
        self.interactive
            .lock()
            .map_err(|_| apply_failed())?
            .insert(session_id.to_string(), stdin);
        self.running
            .lock()
            .map_err(|_| apply_failed())?
            .insert(session_id.to_string(), pid);
        Ok(session_id.to_string())
    }

    /// 往 stdin 写一段。**进程死了就是死了，不自动重开。**
    pub fn write_interactive(&self, session_id: &str, text: &str) -> Result<(), HostError> {
        let mut held = self.interactive.lock().map_err(|_| apply_failed())?;
        let stdin = held.get_mut(session_id).ok_or_else(|| {
            HostError::new("COMMAND_FAILED", "There is no interactive session by that id.")
        })?;
        stdin.write_all(text.as_bytes()).map_err(|_| {
            HostError::new(
                "COMMAND_FAILED",
                "That interactive process has exited; open a new one instead of writing to it.",
            )
        })?;
        stdin.flush().map_err(|_| apply_failed())?;
        Ok(())
    }

    /// 关掉，杀整棵进程树。**已经关掉的再关一次不是错误。**
    pub fn close_interactive(&self, session_id: &str) -> Result<(), HostError> {
        if let Some(pid) = self
            .running
            .lock()
            .map_err(|_| apply_failed())?
            .remove(session_id)
        {
            kill_group(pid);
        }
        self.interactive
            .lock()
            .map_err(|_| apply_failed())?
            .remove(session_id);
        if let Some(held) = self
            .background
            .lock()
            .map_err(|_| apply_failed())?
            .get(session_id)
        {
            if let Ok(mut one) = held.lock() {
                one.done = true;
            }
        }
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
            .map_err(|_| apply_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| {
                HostError::new("COMMAND_FAILED", "There is no background command by that id.")
            })?;
        let one = held.lock().map_err(|_| apply_failed())?;
        let at = cursor.min(one.stdout.len());
        Ok(BackgroundOutput {
            stdout: one.stdout[at..].to_string(),
            stderr: one.stderr.clone(),
            cursor: one.stdout.len(),
            done: one.done,
            exit_code: one.exit_code,
            truncated: one.truncated,
        })
    }

    /// 等它结束。**已经结束的立刻返回**，不是再等一遍。
    pub fn wait_background(&self, command_id: &str) -> Result<CommandReceipt, HostError> {
        let held = self
            .background
            .lock()
            .map_err(|_| apply_failed())?
            .get(command_id)
            .cloned()
            .ok_or_else(|| {
                HostError::new("COMMAND_FAILED", "There is no background command by that id.")
            })?;
        loop {
            {
                let one = held.lock().map_err(|_| apply_failed())?;
                if one.done {
                    return Ok(CommandReceipt {
                        exit_code: one.exit_code,
                        stdout: one.stdout.clone(),
                        stderr: one.stderr.clone(),
                        truncated: one.truncated,
                        timed_out: false,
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
        let mut held = self.running.lock().map_err(|_| apply_failed())?;
        match held.remove(command_id) {
            Some(pid) => {
                kill_group(pid);
                Ok(true)
            }
            None => Ok(false),
        }
    }

    pub fn rewind(
        &self,
        root_id: &str,
        checkpoint_id: &str,
        expect_preview: Option<&str>,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindReceipt, HostError> {
        // **确认时再核一遍盘。** 人是照着预览按的确认；预览之后外面又
        // 改过的话，那次确认针对的是一份已经不存在的现状。
        if let Some(expected) = expect_preview {
            let now = self.preview_rewind(root_id, checkpoint_id, &resolve)?;
            if now.fingerprint != expected {
                return Err(HostError::new(
                    "CHECKPOINT_STALE",
                    "The files changed since that rewind was previewed; nothing was written.",
                ));
            }
        }
        let _serial = self
            .write_lock
            .lock()
            .map_err(|_| apply_failed())?;

        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let checkpoint = held.get(checkpoint_id).filter(|c| c.root_id == root_id);
        let Some(checkpoint) = checkpoint else {
            return Err(HostError::new(
                "CHECKPOINT_NOT_FOUND",
                "That checkpoint is not available for this authorized root.",
            ));
        };

        let mut restored = Vec::new();
        for (path, before) in &checkpoint.before {
            let absolute = resolve(path)?;
            match before {
                // 当时不存在，回退就是删掉。
                None => {
                    let _ = fs::remove_file(&absolute);
                }
                Some(text) => {
                    Self::write(&absolute, text)?;
                }
            }
            restored.push(path.clone());
        }
        Ok(RewindReceipt { restored })
    }

    /// 这条命令跑不跑得。**前台后台同一份判据**——两处各写一遍的话，
    /// 硬拒绝名单迟早只在其中一处生效。
    fn assert_runnable(executable: &str) -> Result<(), HostError> {
        if executable.contains('/') || executable.contains('\\') {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "A command must be a bare executable name, not a path.",
            ));
        }
        if NEVER_RUN.contains(&executable) {
            // 硬拒绝：危险档也关不掉。
            return Err(HostError::new(
                "COMMAND_DENIED",
                "That command is never run by this host.",
            ));
        }
        Ok(())
    }

    pub fn run_command(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        timeout_ms: u64,
        command_id: Option<&str>,
    ) -> Result<CommandReceipt, HostError> {
        Self::assert_runnable(executable)?;
        if NEVER_RUN.contains(&executable) {
            // 硬拒绝：危险档也关不掉。
            return Err(HostError::new(
                "COMMAND_DENIED",
                format!("Running \"{executable}\" is denied in every posture."),
            ));
        }

        // 不经 shell：argv 直接交给内核，没有字符串再被解释一次的机会。
        let mut command = std::process::Command::new(executable);
        command
            .args(argv)
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            // 环境变量白名单。名单之外一律不给——继承整个 env 等于把
            // 密钥和路径全交出去。
            .env_clear();
        /*
         * **自己一个进程组。**
         *
         * 不这样的话只杀得掉直接子进程：`npm test` 被杀了，它拉起来的
         * 那些还在跑、还在占端口、还在写文件——「已经停了」就成了一句
         * 假话。超时和取消都得能把**整棵树**清干净。
         */
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        for name in env_allowlist {
            if let Ok(value) = std::env::var(name) {
                command.env(name, value);
            }
        }

        let mut child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That executable could not be started.")
        })?;
        let pid = child.id();
        if let Some(id) = command_id {
            if let Ok(mut held) = self.running.lock() {
                held.insert(id.to_string(), pid);
            }
        }

        let deadline = std::time::Instant::now() + Duration::from_millis(timeout_ms.max(1));
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Some(status),
                Ok(None) => {
                    if std::time::Instant::now() >= deadline {
                        timed_out = true;
                        kill_group(pid);
                        let _ = child.wait();
                        break None;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(_) => break None,
            }
        };

        let output = child.wait_with_output().unwrap_or_else(|_| {
            std::process::Output {
                status: std::process::ExitStatus::default(),
                stdout: Vec::new(),
                stderr: Vec::new(),
            }
        });

        let clip = |bytes: &[u8]| -> (String, bool) {
            let truncated = bytes.len() > MAX_OUTPUT_BYTES;
            let slice = &bytes[..bytes.len().min(MAX_OUTPUT_BYTES)];
            (String::from_utf8_lossy(slice).into_owned(), truncated)
        };
        if let Some(id) = command_id {
            if let Ok(mut held) = self.running.lock() {
                held.remove(id);
            }
        }
        let (stdout, out_cut) = clip(&output.stdout);
        let (stderr, err_cut) = clip(&output.stderr);

        Ok(CommandReceipt {
            // 超时和「跑完了但失败」是两件事，回执分得开。
            exit_code: if timed_out {
                None
            } else {
                status.and_then(|s| s.code())
            },
            stdout,
            stderr,
            truncated: out_cut || err_cut,
            timed_out,
        })
    }
}

/// 墙钟毫秒。检查点按它排序。
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|one| one.as_millis() as u64)
        .unwrap_or(0)
}

/// 杀整棵树：负 pid 指的是整个进程组。
///
/// 组已经没了（自己退干净了）**不是错误**。
fn kill_group(pid: u32) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(pid as i32), libc::SIGKILL);
    }
    #[cfg(not(unix))]
    let _ = pid;
}
