//! 桌面 Host 的写入与命令。语义必须和 JS 侧 `node-mutation.ts` 一致：
//! 写前复核基础内容、检查点、临时文件加原子改名、写入串行；
//! 命令不经 shell、环境变量白名单、输出有界、超时与退出码分得开。

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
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
struct Checkpoint {
    root_id: String,
    /// 相对路径 → 应用前的内容。`None` 表示当时不存在。
    before: Vec<(String, Option<String>)>,
}

pub struct Mutation {
    checkpoints: Mutex<HashMap<String, Checkpoint>>,
    /// 同一工作区的写入串行。按解析后的真实路径排队——两个名字指向
    /// 同一文件也要排成一次一个，否则并发写会互相盖掉。
    write_lock: Mutex<()>,
}

fn apply_failed() -> HostError {
    HostError::new("PATCH_APPLY_FAILED", "The patch could not be written to disk.")
}

impl Mutation {
    pub fn new() -> Self {
        Self {
            checkpoints: Mutex::new(HashMap::new()),
            write_lock: Mutex::new(()),
        }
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
        self.checkpoints
            .lock()
            .map_err(|_| apply_failed())?
            .insert(
                checkpoint_id.clone(),
                Checkpoint {
                    root_id: root_id.to_string(),
                    before: vec![(path.to_string(), current)],
                },
            );

        let byte_length = Self::write(absolute, next_text)?;
        Ok(PatchReceipt {
            path: path.to_string(),
            byte_length,
            checkpoint_id,
            // 摘要按**刚写下去的那些字节**算，和 `workspace_read` 同一个算法。
            digest: hex_digest(next_text.as_bytes()),
        })
    }

    pub fn rewind(
        &self,
        root_id: &str,
        checkpoint_id: &str,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindReceipt, HostError> {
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

    pub fn run_command(
        &self,
        executable: &str,
        argv: &[String],
        cwd: &Path,
        env_allowlist: &[String],
        timeout_ms: u64,
    ) -> Result<CommandReceipt, HostError> {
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
        for name in env_allowlist {
            if let Ok(value) = std::env::var(name) {
                command.env(name, value);
            }
        }

        let mut child = command.spawn().map_err(|_| {
            HostError::new("COMMAND_FAILED", "That executable could not be started.")
        })?;

        let deadline = std::time::Instant::now() + Duration::from_millis(timeout_ms.max(1));
        let mut timed_out = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Some(status),
                Ok(None) => {
                    if std::time::Instant::now() >= deadline {
                        timed_out = true;
                        let _ = child.kill();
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
