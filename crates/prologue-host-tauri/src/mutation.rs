//! 桌面 Host 的写入与命令。语义必须和 JS 侧 `node-mutation.ts`（补丁、删挪、回退）、`node-checkpoints.ts`（检查点）、`node-processes.ts`（命令与进程）一致：
//! 写前复核基础内容、检查点、临时文件加原子改名、写入串行；
//! 命令不经 shell、环境变量白名单、输出有界、超时与退出码分得开。

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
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
pub struct RewindFileContents {
    pub exists: bool,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindFileSides {
    pub current: RewindFileContents,
    pub restored: RewindFileContents,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindFile {
    pub path: String,
    /// 盘上现在的摘要。文件不存在时 `None`。
    pub current: Option<String>,
    /// 回退之后会变成的那一版的摘要。当时不存在则 `None`（回退＝删掉）。
    pub restored: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contents: Option<RewindFileSides>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RewindPreview {
    pub checkpoint_id: String,
    pub files: Vec<RewindFile>,
    /// 确认时带回来复验。外面改过或预览过期，确认必须失败且零写入。
    pub fingerprint: String,
    pub session_id: Option<String>,
    pub run_id: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct PreviewRewindOptions {
    pub session_id: Option<String>,
    pub include_contents: bool,
    pub max_bytes: Option<u64>,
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

/// 一份检查点。**只记被碰过的文件的原文**，不整树拷贝。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Checkpoint {
    #[serde(default)]
    id: String,
    /// 旧记录里的短期授权 id。新记录不写，也不用来匹配。
    #[serde(default, skip_serializing_if = "String::is_empty")]
    #[allow(dead_code)]
    root_id: String,
    /// Host 私有目录身份。缺了就不匹配，不猜测。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    directory_identity: Option<String>,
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
    cancelled: bool,
}

#[derive(Default)]
struct BoundedStream {
    bytes: Vec<u8>,
    truncated: bool,
    done: bool,
}

pub struct Mutation {
    checkpoints: Mutex<HashMap<String, Checkpoint>>,
    /// 还在后台跑的那些：id → 攒下来的输出和结束状态。
    background: Mutex<HashMap<String, Arc<Mutex<Background>>>>,
    /// 交互进程的 stdin。**开着才写得进去**。
    interactive: Mutex<HashMap<String, std::process::ChildStdin>>,
    /// 还在跑的命令：调用方给的 id → 进程组 pid。
    ///
    /// `None` 表示已经占了位子、进程还没起来——取消必须盖住这段临界区。
    running: Mutex<HashMap<String, Option<u32>>>,
    /// 已经发出取消的 id。派出临界区靠它，避免「cancel 时还没登记」。
    cancelled: Mutex<HashSet<String>>,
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
            cancelled: Mutex::new(HashSet::new()),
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
        root: &Path,
        session_id: Option<&str>,
    ) -> Result<Vec<CheckpointSummary>, HostError> {
        let identity = directory_identity(root)?;
        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let mut out: Vec<CheckpointSummary> = held
            .values()
            .filter(|one| one.directory_identity.as_deref() == Some(identity.as_str()))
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
        root: &Path,
        checkpoint_id: &str,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        self.preview_rewind_with(root, checkpoint_id, PreviewRewindOptions::default(), resolve)
    }

    pub fn preview_rewind_with(
        &self,
        root: &Path,
        checkpoint_id: &str,
        options: PreviewRewindOptions,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        let identity = directory_identity(root)?;
        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let checkpoint = held
            .get(checkpoint_id)
            .filter(|one| one.directory_identity.as_deref() == Some(identity.as_str()))
            .cloned()
            .ok_or_else(|| {
                HostError::new(
                    "CHECKPOINT_NOT_FOUND",
                    "That checkpoint is not available for this authorized root.",
                )
            })?;
        drop(held);
        if let Some(wanted) = options.session_id.as_deref() {
            if checkpoint.session_id.as_deref() != Some(wanted) {
                return Err(HostError::new(
                    "CHECKPOINT_NOT_FOUND",
                    "That checkpoint is not available for this session.",
                ));
            }
        }
        Self::preview_from_checkpoint(&checkpoint, &options, resolve)
    }

    fn preview_from_checkpoint(
        checkpoint: &Checkpoint,
        options: &PreviewRewindOptions,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        if options.include_contents {
            match options.max_bytes {
                Some(max) if max > 0 => {}
                _ => {
                    return Err(HostError::new(
                        "WORKSPACE_READ_FAILED",
                        "A reviewable rewind preview needs a positive maxBytes limit.",
                    ));
                }
            }
        }
        let mut files = Vec::new();
        for (path, before) in &checkpoint.before {
            let absolute = resolve(path)?;
            let current = inspect_regular_utf8(&absolute)?;
            let restored_exists = before.is_some();
            let restored_text = before.clone().unwrap_or_default();
            files.push(RewindFile {
                path: path.clone(),
                current: current
                    .as_deref()
                    .map(|one| hex_digest(one.as_bytes())),
                restored: before.as_deref().map(|one| hex_digest(one.as_bytes())),
                contents: if options.include_contents {
                    Some(RewindFileSides {
                        current: RewindFileContents {
                            exists: current.is_some(),
                            text: current.clone().unwrap_or_default(),
                        },
                        restored: RewindFileContents {
                            exists: restored_exists,
                            text: restored_text,
                        },
                    })
                } else {
                    None
                },
            });
        }
        if options.include_contents {
            let max = options.max_bytes.unwrap_or(0) as usize;
            let payload = serde_json::to_vec(
                &files
                    .iter()
                    .map(|one| one.contents.clone())
                    .collect::<Vec<_>>(),
            )
            .map_err(|_| {
                HostError::new(
                    "WORKSPACE_READ_FAILED",
                    "The rewind review payload could not be measured.",
                )
            })?;
            if payload.len() > max {
                return Err(HostError::new(
                    "WORKSPACE_TOO_LARGE",
                    format!(
                        "That rewind review exceeds the {max}-byte limit; nothing can be approved."
                    ),
                ));
            }
        }
        let joined = files
            .iter()
            .map(|one| format!("{}:{}", one.path, one.current.as_deref().unwrap_or("-")))
            .collect::<Vec<_>>()
            .join("\n");
        Ok(RewindPreview {
            checkpoint_id: checkpoint.id.clone(),
            files,
            fingerprint: hex_digest(joined.as_bytes())[..16].to_string(),
            session_id: checkpoint.session_id.clone(),
            run_id: checkpoint.run_id.clone(),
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

    /// 补丁复核用的当前内容。找不到才是缺失；其余读错误原样失败。
    fn read_patch_current(absolute: &Path) -> Result<Option<String>, HostError> {
        match fs::read_to_string(absolute) {
            Ok(text) => Ok(Some(text)),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(_) => Err(HostError::new(
                "WORKSPACE_READ_FAILED",
                "The current file could not be read; the patch was not applied.",
            )),
        }
    }

    pub fn apply_patch(
        &self,
        root: &Path,
        absolute: &Path,
        path: &str,
        base_exists: bool,
        base_text: &str,
        next_text: &str,
        session_id: Option<&str>,
        run_id: Option<&str>,
    ) -> Result<PatchReceipt, HostError> {
        let _serial = self
            .write_lock
            .lock()
            .map_err(|_| HostError::new("PATCH_APPLY_FAILED", "Host state is poisoned."))?;

        let current = Self::read_patch_current(absolute)?;
        let unchanged = if base_exists {
            matches!(current.as_deref(), Some(text) if text == base_text)
        } else {
            current.is_none()
        };

        // 分开核对存在性和正文。空文件不是不存在；读失败不是缺失。
        // 这一刻的磁盘才是真值，准备时读到的只是当时的样子。
        if !unchanged {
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
            root_id: String::new(),
            directory_identity: Some(directory_identity(root)?),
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
        root: &Path,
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
            root_id: String::new(),
            directory_identity: Some(directory_identity(root)?),
            before,
            // **归属跟着这一笔走。** 原来这里硬写 `None`，于是一次删
            // 文件打的检查点谁也不属于——按 Session 列不到、回退也回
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
            .insert(command_id.to_string(), Some(pid));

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
            .insert(session_id.to_string(), Some(pid));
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
            .flatten()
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
                        exit_code: if one.cancelled { None } else { one.exit_code },
                        stdout: one.stdout.clone(),
                        stderr: one.stderr.clone(),
                        truncated: one.truncated,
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
        let mut running = self.running.lock().map_err(|_| apply_failed())?;
        match running.remove(command_id) {
            Some(pid) => {
                drop(running);
                if let Ok(mut marked) = self.cancelled.lock() {
                    marked.insert(command_id.to_string());
                }
                if let Some(held) = self
                    .background
                    .lock()
                    .ok()
                    .and_then(|one| one.get(command_id).cloned())
                {
                    if let Ok(mut one) = held.lock() {
                        one.cancelled = true;
                    }
                }
                if let Some(pid) = pid {
                    kill_group(pid);
                }
                Ok(true)
            }
            None => Ok(false),
        }
    }

    pub fn rewind(
        &self,
        root: &Path,
        checkpoint_id: &str,
        expect_preview: Option<&str>,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindReceipt, HostError> {
        self.rewind_with(root, checkpoint_id, expect_preview, None, resolve)
    }

    pub fn rewind_with(
        &self,
        root: &Path,
        checkpoint_id: &str,
        expect_preview: Option<&str>,
        session_id: Option<&str>,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindReceipt, HostError> {
        let identity = directory_identity(root)?;
        let _serial = self
            .write_lock
            .lock()
            .map_err(|_| apply_failed())?;

        let held = self.checkpoints.lock().map_err(|_| apply_failed())?;
        let checkpoint = held
            .get(checkpoint_id)
            .filter(|one| one.directory_identity.as_deref() == Some(identity.as_str()))
            .cloned();
        drop(held);
        let Some(checkpoint) = checkpoint else {
            return Err(HostError::new(
                "CHECKPOINT_NOT_FOUND",
                "That checkpoint is not available for this authorized root.",
            ));
        };
        if let Some(wanted) = session_id {
            if checkpoint.session_id.as_deref() != Some(wanted) {
                return Err(HostError::new(
                    "CHECKPOINT_NOT_FOUND",
                    "That checkpoint is not available for this session.",
                ));
            }
        }

        let mut planned: Vec<(String, PathBuf, Option<String>)> = Vec::new();
        for (path, before) in &checkpoint.before {
            let absolute = resolve(path)?;
            inspect_regular_utf8(&absolute)?;
            planned.push((path.clone(), absolute, before.clone()));
        }
        if let Some(expected) = expect_preview {
            let now = Self::preview_from_checkpoint(
                &checkpoint,
                &PreviewRewindOptions::default(),
                |path| {
                    planned
                        .iter()
                        .find(|(one, _, _)| one == path)
                        .map(|(_, absolute, _)| absolute.clone())
                        .ok_or_else(|| {
                            HostError::new(
                                "CHECKPOINT_NOT_FOUND",
                                "That checkpoint path could not be resolved again.",
                            )
                        })
                },
            )?;
            if now.fingerprint != expected {
                return Err(HostError::new(
                    "CHECKPOINT_STALE",
                    "The files changed since that rewind was previewed; nothing was written.",
                ));
            }
        }

        let mut restored = Vec::new();
        let mut started = false;
        for (path, absolute, before) in planned {
            let result = match before {
                None => match fs::remove_file(&absolute) {
                    Ok(()) => Ok(()),
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                    Err(_) => Err(HostError::new(
                        "PATCH_APPLY_FAILED",
                        format!("\"{path}\" could not be removed; rewind did not finish."),
                    )),
                },
                Some(text) => Self::write(&absolute, &text).map(|_| ()),
            };
            if let Err(error) = result {
                if started {
                    return Err(HostError::new(
                        "EFFECT_RECONCILE_REQUIRED",
                        "Rewind started writing targets but could not confirm the whole batch.",
                    ));
                }
                return Err(error);
            }
            started = true;
            restored.push(path);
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

    /// 点名的声明在 Host 这一道再核一遍——绕开 JS 直接打这里的也一样。
    fn assert_grants(grants: &CommandGrants) -> Result<(), HostError> {
        if grants.paths.is_empty() && !grants.network {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "Sandbox grants are invalid: nothing is named.",
            ));
        }
        for one in &grants.paths {
            if one.path.is_empty() || one.path.contains('\0') || !Path::new(&one.path).is_absolute() {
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
        Self::assert_runnable(executable)?;
        if NEVER_RUN.contains(&executable) {
            // 硬拒绝：危险档也关不掉。
            return Err(HostError::new(
                "COMMAND_DENIED",
                format!("Running \"{executable}\" is denied in every posture."),
            ));
        }
        if let Some(named) = grants {
            // 坏声明零进程。这台没有 OS 隔离，核过之后没有可放开的东西。
            Self::assert_grants(named)?;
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

        let mut child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That executable could not be started.")
        })?;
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

fn drain_bounded(mut pipe: impl Read, sink: Arc<Mutex<BoundedStream>>) {
    let mut buf = [0u8; 8192];
    loop {
        match pipe.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if let Ok(mut held) = sink.lock() {
                    if held.bytes.len() >= MAX_OUTPUT_BYTES {
                        held.truncated = true;
                        continue;
                    }
                    let take = n.min(MAX_OUTPUT_BYTES - held.bytes.len());
                    held.bytes.extend_from_slice(&buf[..take]);
                    if take < n {
                        held.truncated = true;
                    }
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
    let decoded = String::from_utf8_lossy(&held.bytes);
    let (text, cut) = cap_utf8(decoded.as_ref(), MAX_OUTPUT_BYTES);
    (text, held.truncated || cut)
}

fn group_alive(pid: u32) -> bool {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(pid as i32), 0) == 0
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

/// 墙钟毫秒。检查点按它排序。
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|one| one.as_millis() as u64)
        .unwrap_or(0)
}

/// 回退预检：读错误不是不存在；链接、目录、非文本各自失败。
fn inspect_regular_utf8(absolute: &Path) -> Result<Option<String>, HostError> {
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;

    let mut handle = match fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(absolute)
    {
        Ok(handle) => handle,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) if error.raw_os_error() == Some(libc::ELOOP) => {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
        Err(_) => {
            return Err(HostError::new(
                "WORKSPACE_READ_FAILED",
                "The current file could not be read.",
            ));
        }
    };
    let meta = handle.metadata().map_err(|_| {
        HostError::new("WORKSPACE_READ_FAILED", "Could not inspect the file.")
    })?;
    if meta.is_dir() {
        return Err(HostError::new(
            "WORKSPACE_IS_DIRECTORY",
            "That path is a directory; list it instead of reading it.",
        ));
    }
    if !meta.is_file() {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "Only regular files can be read.",
        ));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    handle
        .read_to_end(&mut bytes)
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Could not read the file."))?;
    if bytes.contains(&0) {
        return Err(HostError::new(
            "WORKSPACE_NOT_TEXT",
            "That file is not text; it cannot be reviewed for rewind.",
        ));
    }
    let text = String::from_utf8(bytes).map_err(|_| {
        HostError::new(
            "WORKSPACE_NOT_TEXT",
            "That file is not text; it cannot be reviewed for rewind.",
        )
    })?;
    Ok(Some(text))
}

/// Host 私有目录身份：规范路径 + 设备 / inode。不进回执或错误。
fn directory_identity(root: &Path) -> Result<String, HostError> {
    let canonical = fs::canonicalize(root).map_err(|_| {
        HostError::new("ROOT_NOT_FOUND", "Authorized root is not available.")
    })?;
    let meta = fs::metadata(&canonical).map_err(|_| {
        HostError::new("ROOT_NOT_FOUND", "Authorized root is not available.")
    })?;
    if !meta.is_dir() {
        return Err(HostError::new(
            "ROOT_NOT_FOUND",
            "Authorized root is not available.",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Ok(hex_digest(
            format!("{}\0{}:{}", canonical.display(), meta.dev(), meta.ino()).as_bytes(),
        ))
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        Err(HostError::new(
            "ROOT_NOT_FOUND",
            "Authorized root is not available.",
        ))
    }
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
