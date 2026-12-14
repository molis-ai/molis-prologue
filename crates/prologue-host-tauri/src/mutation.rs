//! 桌面 Host 的文件修改、检查点与回退。语义必须和 JS 侧 `node-mutation.ts`（补丁、删挪、回退）、`node-checkpoints.ts`（检查点）、`node-processes.ts`（命令与进程）一致：
//! 写前复核基础内容、检查点、临时文件加原子改名、写入串行；
//! 进程生命周期独立归 processes.rs。

use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use prologue_host_contract::HostError;

use crate::workspace::hex_digest;
use serde::{Deserialize, Serialize};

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
pub struct RewindByteLengths {
    pub current: Option<usize>,
    pub restored: Option<usize>,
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
    pub byte_lengths: Option<RewindByteLengths>,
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

/// 应用前的文件快照。文本直接以字符串存（与历史检查点 JSON 兼容）；二进制以 base64 存，
/// 防止 `change_path` 挪/删二进制文件时丢失字节或把二进制目标误判为「不存在」导致回退删原文件。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
enum BeforeSnapshot {
    Text(String),
    Bytes { base64: String },
}

impl BeforeSnapshot {
    fn from_bytes(bytes: Vec<u8>) -> Self {
        if !bytes.contains(&0) {
            match String::from_utf8(bytes) {
                Ok(text) => return Self::Text(text),
                Err(error) => {
                    return Self::Bytes {
                        base64: BASE64.encode(error.into_bytes()),
                    };
                }
            }
        }
        Self::Bytes {
            base64: BASE64.encode(bytes),
        }
    }

    fn to_bytes(&self) -> Result<Vec<u8>, HostError> {
        match self {
            Self::Text(text) => Ok(text.as_bytes().to_vec()),
            Self::Bytes { base64 } => BASE64.decode(base64).map_err(|_| apply_failed()),
        }
    }

    fn as_utf8(&self) -> Result<&str, HostError> {
        match self {
            Self::Text(text) => Ok(text.as_str()),
            Self::Bytes { .. } => Err(HostError::new(
                "WORKSPACE_NOT_TEXT",
                "That file is not text; it cannot be reviewed for rewind.",
            )),
        }
    }

    fn digest(&self) -> Result<String, HostError> {
        Ok(hex_digest(&self.to_bytes()?))
    }
}

/// 一份检查点。**只记被碰过的文件的原文或原字节**，不整树拷贝。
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
    before: Vec<(String, Option<BeforeSnapshot>)>,
    /// 哪个 Session 打的。
    #[serde(default)]
    session_id: Option<String>,
    /// 哪一次 Run 打的。
    #[serde(default)]
    run_id: Option<String>,
    #[serde(default)]
    taken_at_ms: u64,
    sequence: std::num::NonZeroU64,
}

struct IndexedCheckpoint {
    directory_identity: Option<String>,
    sequence: u64,
    summary: CheckpointSummary,
    // Only a non-durable Host keeps the original in memory.
    resident: Option<Checkpoint>,
}

impl IndexedCheckpoint {
    fn new(one: Checkpoint, resident: bool) -> Self {
        Self {
            directory_identity: one.directory_identity.clone(),
            sequence: one.sequence.get(),
            summary: CheckpointSummary {
                checkpoint_id: one.id.clone(),
                session_id: one.session_id.clone(),
                run_id: one.run_id.clone(),
                paths: one.before.iter().map(|(path, _)| path.clone()).collect(),
                taken_at_ms: one.taken_at_ms,
            },
            resident: resident.then_some(one),
        }
    }
}

#[derive(Default)]
struct CheckpointIndex {
    entries: HashMap<String, IndexedCheckpoint>,
    loaded: bool,
    latest: u64,
}

impl CheckpointIndex {
    fn next_sequence(&mut self) -> Result<std::num::NonZeroU64, HostError> {
        self.latest = self.latest.checked_add(1).ok_or_else(apply_failed)?;
        std::num::NonZeroU64::new(self.latest).ok_or_else(apply_failed)
    }
}

pub struct Mutation {
    checkpoint_dir: Option<PathBuf>,
    // One write guard also covers roots with overlapping paths. Direct
    // preview/rewind can acquire it without populating the directory index.
    checkpoints: Mutex<CheckpointIndex>,
}

fn apply_failed() -> HostError {
    HostError::new(
        "PATCH_APPLY_FAILED",
        "The patch could not be written to disk.",
    )
}

impl Default for Mutation {
    fn default() -> Self {
        Self::new()
    }
}

impl Mutation {
    pub fn new() -> Self {
        Self::with_checkpoint_dir(None)
    }

    pub fn with_checkpoint_dir(checkpoint_dir: Option<PathBuf>) -> Self {
        Self {
            checkpoint_dir,
            checkpoints: Mutex::default(),
        }
    }

    fn read_record(dir: &Path, id: &str) -> Option<Checkpoint> {
        if !id.starts_with("cp-")
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        {
            return None;
        }
        let bytes = inspect_regular_bytes(&dir.join(format!("{id}.json"))).ok()??;
        let record: Checkpoint = serde_json::from_slice(&bytes).ok()?;
        if record.id != id
            || record
                .directory_identity
                .as_deref()
                .is_none_or(str::is_empty)
            || record.before.is_empty()
        {
            return None;
        }
        for (i, (path, snapshot)) in record.before.iter().enumerate() {
            if path.is_empty() || record.before[..i].iter().any(|(prev, _)| prev == path) {
                return None;
            }
            if let Some(BeforeSnapshot::Bytes { base64 }) = snapshot {
                BASE64.decode(base64).ok()?;
            }
        }
        Some(record)
    }

    fn lock(&self) -> Result<MutexGuard<'_, CheckpointIndex>, HostError> {
        self.checkpoints.lock().map_err(|_| apply_failed())
    }

    fn index(&self) -> Result<MutexGuard<'_, CheckpointIndex>, HostError> {
        let mut index = self.lock()?;
        if index.loaded {
            return Ok(index);
        }
        let mut held = HashMap::new();
        let mut latest = 0;
        if let Some(dir) = self.checkpoint_dir.as_ref()
            && dir.try_exists().map_err(|_| apply_failed())?
        {
            for entry in fs::read_dir(dir).map_err(|_| apply_failed())? {
                let path = entry.map_err(|_| apply_failed())?.path();
                if path.extension().and_then(|one| one.to_str()) == Some("json")
                    && let Some(id) = path.file_stem().and_then(|one| one.to_str())
                    && let Some(checkpoint) = Self::read_record(dir, id)
                {
                    latest = latest.max(checkpoint.sequence.get());
                    held.insert(id.to_string(), IndexedCheckpoint::new(checkpoint, false));
                }
            }
        }
        *index = CheckpointIndex {
            entries: held,
            latest,
            loaded: true,
        };
        Ok(index)
    }

    fn checkpoint(
        &self,
        index: &CheckpointIndex,
        id: &str,
        identity: &str,
    ) -> Result<Checkpoint, HostError> {
        let record = match &self.checkpoint_dir {
            Some(dir) => Self::read_record(dir, id),
            None => index
                .entries
                .get(id)
                .and_then(|entry| entry.resident.clone()),
        };
        record
            .filter(|one| one.directory_identity.as_deref() == Some(identity))
            .ok_or_else(|| {
                HostError::new(
                    "CHECKPOINT_NOT_FOUND",
                    "That checkpoint is not available for this authorized root.",
                )
            })
    }

    /// 记一个检查点，顺带原子落盘。
    fn remember(
        &self,
        index: &mut CheckpointIndex,
        checkpoint: Checkpoint,
    ) -> Result<(), HostError> {
        if let Some(dir) = self.checkpoint_dir.as_ref() {
            use std::io::Write;
            fs::create_dir_all(dir).map_err(|_| apply_failed())?;
            let text = serde_json::to_string(&checkpoint).map_err(|_| apply_failed())?;
            let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(|_| apply_failed())?;
            temp.write_all(text.as_bytes())
                .map_err(|_| apply_failed())?;
            temp.as_file().sync_all().map_err(|_| apply_failed())?;
            temp.persist(dir.join(format!("{}.json", checkpoint.id)))
                .map_err(|_| apply_failed())?;
        }
        index.entries.insert(
            checkpoint.id.clone(),
            IndexedCheckpoint::new(checkpoint, self.checkpoint_dir.is_none()),
        );
        Ok(())
    }

    /// 写入/重命名/删除失败时撤掉刚刚预记的检查点，避免在内存和磁盘留下幽灵检查点。
    fn forget(&self, index: &mut CheckpointIndex, checkpoint_id: &str) {
        index.entries.remove(checkpoint_id);
        if let Some(dir) = self.checkpoint_dir.as_ref() {
            let _ = fs::remove_file(dir.join(format!("{checkpoint_id}.json")));
        }
    }

    pub fn list_checkpoints(
        &self,
        root: &Path,
        session_id: Option<&str>,
    ) -> Result<Vec<CheckpointSummary>, HostError> {
        let identity = directory_identity(root)?;
        let held = self.index()?;
        let mut matching: Vec<_> = held
            .entries
            .values()
            .filter(|one| one.directory_identity.as_deref() == Some(identity.as_str()))
            .filter(|one| session_id.is_none() || one.summary.session_id.as_deref() == session_id)
            .collect();
        matching.sort_unstable_by_key(|one| one.sequence);
        Ok(matching
            .into_iter()
            .map(|one| one.summary.clone())
            .collect())
    }

    /// 只给集成测试的便捷入口（`testing` 特性）。
    #[cfg(feature = "testing")]
    pub fn preview_rewind(
        &self,
        root: &Path,
        checkpoint_id: &str,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        self.preview_rewind_with(
            root,
            checkpoint_id,
            PreviewRewindOptions::default(),
            resolve,
        )
    }

    pub fn preview_rewind_with(
        &self,
        root: &Path,
        checkpoint_id: &str,
        options: PreviewRewindOptions,
        resolve: impl Fn(&str) -> Result<PathBuf, HostError>,
    ) -> Result<RewindPreview, HostError> {
        let identity = directory_identity(root)?;
        let checkpoint = self.checkpoint(&*self.lock()?, checkpoint_id, &identity)?;
        if let Some(wanted) = options.session_id.as_deref()
            && checkpoint.session_id.as_deref() != Some(wanted)
        {
            return Err(HostError::new(
                "CHECKPOINT_NOT_FOUND",
                "That checkpoint is not available for this session.",
            ));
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
            if options.include_contents {
                let current = inspect_regular_utf8(&absolute)?;
                let restored_exists = before.is_some();
                let restored_text = match before {
                    Some(snap) => snap.as_utf8()?.to_string(),
                    None => String::new(),
                };
                files.push(RewindFile {
                    path: path.clone(),
                    current: current.as_deref().map(|one| hex_digest(one.as_bytes())),
                    restored: before.as_ref().map(BeforeSnapshot::digest).transpose()?,
                    byte_lengths: None,
                    contents: Some(RewindFileSides {
                        current: RewindFileContents {
                            exists: current.is_some(),
                            text: current.unwrap_or_default(),
                        },
                        restored: RewindFileContents {
                            exists: restored_exists,
                            text: restored_text,
                        },
                    }),
                });
            } else {
                let current = inspect_regular_bytes(&absolute)?;
                let restored = before.as_ref().map(BeforeSnapshot::to_bytes).transpose()?;
                files.push(RewindFile {
                    path: path.clone(),
                    current: current.as_deref().map(hex_digest),
                    restored: restored.as_deref().map(hex_digest),
                    byte_lengths: Some(RewindByteLengths {
                        current: current.as_ref().map(Vec::len),
                        restored: restored.as_ref().map(Vec::len),
                    }),
                    contents: None,
                });
            }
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
        let sides = files
            .iter()
            .map(|one| (&one.path, &one.current, &one.restored))
            .collect::<Vec<_>>();
        let joined = serde_json::to_vec(&sides).map_err(|_| apply_failed())?;
        Ok(RewindPreview {
            checkpoint_id: checkpoint.id.clone(),
            files,
            fingerprint: hex_digest(&joined),
            session_id: checkpoint.session_id.clone(),
            run_id: checkpoint.run_id.clone(),
        })
    }

    /// 临时文件 + sync + 原子改名。写一半不会让原文变坏。
    ///
    /// 改已有文件时沿用它原来的权限（可执行的脚本改完仍可执行），和
    /// `node-mutation.ts` 一致；新文件按普通文件的默认权限。权限用
    /// `symlink_metadata` 取，不跟链接——目标是链接时按新文件处理。
    fn write_bytes(absolute: &Path, bytes: &[u8]) -> Result<u64, HostError> {
        if let Some(parent) = absolute.parent() {
            fs::create_dir_all(parent).map_err(|_| apply_failed())?;
        }
        let kept = fs::symlink_metadata(absolute)
            .ok()
            .filter(fs::Metadata::is_file)
            .map(|meta| meta.permissions());
        let temp = absolute.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        // 建不出来（例如同名已在）就不是我们的文件，不去删它。
        let mut handle = fs::File::create_new(&temp).map_err(|_| apply_failed())?;
        let written = (|| {
            if let Some(permissions) = kept {
                handle.set_permissions(permissions)?;
            }
            handle.write_all(bytes)?;
            handle.sync_all()
        })();
        drop(handle);
        if written.is_err() {
            let _ = fs::remove_file(&temp);
            return Err(apply_failed());
        }
        if fs::rename(&temp, absolute).is_err() {
            let _ = fs::remove_file(&temp);
            return Err(apply_failed());
        }
        Ok(bytes.len() as u64)
    }

    /// 补丁复核用的当前内容：使用 `O_NOFOLLOW` 防 TOCTOU 符号链接替换；找不到才是缺失，其余读错误原样失败。
    fn read_patch_current(absolute: &Path) -> Result<Option<String>, HostError> {
        let bytes = match inspect_regular_bytes(absolute) {
            Ok(Some(bytes)) => bytes,
            Ok(None) => return Ok(None),
            Err(error) if error.code() == "ROOT_PATH_DENIED" => return Err(error),
            Err(_) => {
                return Err(HostError::new(
                    "WORKSPACE_READ_FAILED",
                    "The current file could not be read; the patch was not applied.",
                ));
            }
        };
        String::from_utf8(bytes).map(Some).map_err(|_| {
            HostError::new(
                "WORKSPACE_READ_FAILED",
                "The current file could not be read; the patch was not applied.",
            )
        })
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "Mirrors the existing Host wire operation; grouping would change its contract"
    )]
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
        let mut index = self.index()?;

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

        // 先打检查点再写。回执要能指到它；若写盘失败则立即撤掉检查点不留幽灵记录。
        let checkpoint_id = format!("cp-{}", uuid::Uuid::new_v4());
        let sequence = index.next_sequence()?;
        self.remember(
            &mut index,
            Checkpoint {
                sequence,
                id: checkpoint_id.clone(),
                root_id: String::new(),
                directory_identity: Some(directory_identity(root)?),
                before: vec![(path.to_string(), current.map(BeforeSnapshot::Text))],
                session_id: session_id.map(str::to_string),
                run_id: run_id.map(str::to_string),
                taken_at_ms: now_ms(),
            },
        )?;

        let byte_length = match Self::write_bytes(absolute, next_text.as_bytes()) {
            Ok(len) => len,
            Err(error) => {
                self.forget(&mut index, &checkpoint_id);
                return Err(error);
            }
        };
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
    /// 和补丁走同一条路：**先打检查点再动手**，回退按它找。删掉的内容
    /// 按原字节记在检查点里（文本与二进制都保真）——不记的话，一次删除就是不可逆的。
    pub fn change_path(
        &self,
        root: &Path,
        absolute: &Path,
        path: &str,
        to: Option<(&Path, &str)>,
        session_id: Option<&str>,
        run_id: Option<&str>,
    ) -> Result<PathChangeReceipt, HostError> {
        let mut index = self.index()?;

        let Some(current) = inspect_regular_bytes(absolute)? else {
            return Err(HostError::new(
                "PATCH_BASE_CHANGED",
                "That path does not exist; nothing was changed.",
            ));
        };

        let mut before = vec![(path.to_string(), Some(BeforeSnapshot::from_bytes(current)))];
        if let Some((target_absolute, target_path)) = to {
            // 自移动（如 `"a.txt"` -> `"./a.txt"`）去重，避免检查点与回退重复记录同一文件。
            let same_target = target_path == path
                || target_absolute == absolute
                || matches!(
                    (fs::canonicalize(absolute), fs::canonicalize(target_absolute)),
                    (Ok(a), Ok(b)) if a == b
                );
            if !same_target {
                // 目标位置**也进检查点**：按原字节读，它原来是空的回退才删，原有二进制文件完整保留不误删。
                let existing_target = inspect_regular_bytes(target_absolute)?;
                before.push((
                    target_path.to_string(),
                    existing_target.map(BeforeSnapshot::from_bytes),
                ));
            }
        }

        let checkpoint_id = format!("cp-{}", uuid::Uuid::new_v4());
        let sequence = index.next_sequence()?;
        self.remember(
            &mut index,
            Checkpoint {
                sequence,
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
            },
        )?;

        let moved = match to {
            Some((target_absolute, _)) => (|| {
                if let Some(parent) = target_absolute.parent() {
                    std::fs::create_dir_all(parent).map_err(|_| apply_failed())?;
                }
                std::fs::rename(absolute, target_absolute).map_err(|_| apply_failed())
            })(),
            None => std::fs::remove_file(absolute).map_err(|_| apply_failed()),
        };
        if let Err(error) = moved {
            self.forget(&mut index, &checkpoint_id);
            return Err(error);
        }

        Ok(PathChangeReceipt {
            path: path.to_string(),
            to: to.map(|(_, target_path)| target_path.to_string()),
            checkpoint_id,
        })
    }

    /// 只给集成测试的便捷入口（`testing` 特性）。
    #[cfg(feature = "testing")]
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
        let index = self.lock()?;
        let checkpoint = self.checkpoint(&index, checkpoint_id, &identity)?;
        if let Some(wanted) = session_id
            && checkpoint.session_id.as_deref() != Some(wanted)
        {
            return Err(HostError::new(
                "CHECKPOINT_NOT_FOUND",
                "That checkpoint is not available for this session.",
            ));
        }

        let mut planned = Vec::with_capacity(checkpoint.before.len());
        for (path, before) in &checkpoint.before {
            let absolute = resolve(path)?;
            inspect_regular_bytes(&absolute)?;
            planned.push((path, absolute, before));
        }
        if let Some(expected) = expect_preview {
            let now = Self::preview_from_checkpoint(
                &checkpoint,
                &PreviewRewindOptions::default(),
                |path| {
                    planned
                        .iter()
                        .find(|(one, _, _)| *one == path)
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
                Some(snapshot) => snapshot
                    .to_bytes()
                    .and_then(|bytes| Self::write_bytes(&absolute, &bytes).map(|_| ())),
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
            restored.push(path.clone());
        }
        Ok(RewindReceipt { restored })
    }
}

/// 展示时间，检查点按持久化序号排序。
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|one| one.as_millis() as u64)
        .unwrap_or(0)
}

/// 按原字节读常规文件（`O_NOFOLLOW`）：不存在返回 `Ok(None)`，符号链接、目录、不可读各自失败。
fn inspect_regular_bytes(absolute: &Path) -> Result<Option<Vec<u8>>, HostError> {
    use std::io::Read;
    #[cfg(unix)]
    use std::os::unix::fs::OpenOptionsExt;
    #[cfg(windows)]
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};

    #[cfg(windows)]
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    #[cfg(windows)]
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    #[cfg(windows)]
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    options.custom_flags(libc::O_NOFOLLOW);
    #[cfg(windows)]
    options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS);

    let mut handle = match options.open(absolute) {
        Ok(handle) => handle,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            #[cfg(unix)]
            if error.raw_os_error() == Some(libc::ELOOP) {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            let _ = error;
            return Err(HostError::new(
                "WORKSPACE_READ_FAILED",
                "The current file could not be read.",
            ));
        }
    };
    let meta = handle
        .metadata()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Could not inspect the file."))?;
    #[cfg(windows)]
    if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    }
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
    Ok(Some(bytes))
}

/// 回退预检：读错误不是不存在；链接、目录、非文本各自失败。
fn inspect_regular_utf8(absolute: &Path) -> Result<Option<String>, HostError> {
    let Some(bytes) = inspect_regular_bytes(absolute)? else {
        return Ok(None);
    };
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
    let canonical = fs::canonicalize(root)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Authorized root is not available."))?;
    let meta = fs::metadata(&canonical)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Authorized root is not available."))?;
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
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{
            BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS, GetFileInformationByHandle,
        };
        let _ = meta;
        let dir = fs::OpenOptions::new()
            .read(true)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(&canonical)
            .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Authorized root is not available."))?;
        let mut info = std::mem::MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::zeroed();
        // SAFETY: `dir` is a live directory handle and `info` points to valid writable storage.
        let ok = unsafe { GetFileInformationByHandle(dir.as_raw_handle(), info.as_mut_ptr()) };
        if ok == 0 {
            return Err(HostError::new(
                "ROOT_NOT_FOUND",
                "Authorized root is not available.",
            ));
        }
        // SAFETY: `GetFileInformationByHandle` succeeded and initialized `info`.
        let info = unsafe { info.assume_init() };
        let file_index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
        Ok(hex_digest(
            format!(
                "{}\0{}:{file_index}",
                canonical.display(),
                info.dwVolumeSerialNumber
            )
            .as_bytes(),
        ))
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = meta;
        Err(HostError::new(
            "ROOT_NOT_FOUND",
            "Authorized root is not available.",
        ))
    }
}
