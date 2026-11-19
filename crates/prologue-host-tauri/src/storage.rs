//! 桌面 Host 的原子存储。语义必须和 JS 侧 `node-storage.ts` 一致：
//! 条件提交、冲突不覆盖、加密体、先墓碑后清除、临时文件加原子改名。
//!
//! 用「目录 + 原子改名」而不是数据库：完成门要的是条件提交、加密和
//! 不损坏，这套语义足够，不必为流程先背上一个数据库引擎。
//! 加密密钥来自钥匙串——拿不到就失败，**绝不退成明文**。

use std::fs;
use std::io::Write;
use std::path::PathBuf;

use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{AeadCore, Aes256Gcm, Key, Nonce};
use base64::Engine;
use base64::engine::general_purpose::{STANDARD as BASE64, URL_SAFE_NO_PAD};
use prologue_host_contract::HostError;
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

const KEYRING_SERVICE: &str = "prologue.storage";
const KEY_ID: &str = "record-key-v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecureBody {
    iv: String,
    body: String,
}

/// 磁盘上的记录形状。App 看不到它，这是 Host 的内部事实。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredEnvelope {
    version: u64,
    updated_at_ms: f64,
    metadata: serde_json::Value,
    tombstoned: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    secure: Option<SecureBody>,
}

/// One atomic batch item: kind, id, expected version, metadata and encrypted body input.
pub type StorageBatchCommit = (String, String, u64, serde_json::Value, Option<Vec<u8>>);

/// 交给 JS 的回执。**没有任何路径。**
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageRecord {
    pub kind: String,
    pub id: String,
    pub version: u64,
    pub updated_at_ms: f64,
    pub metadata: serde_json::Value,
    pub has_secure_body: bool,
    pub tombstoned: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageListCost {
    pub scanned: usize,
    pub directory_entries: usize,
    pub directory_enumerations: usize,
    pub directory_traversal: &'static str,
    pub metadata_reads: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageListPage {
    pub records: Vec<StorageRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cursor: Option<String>,
    pub cost: StorageListCost,
}

#[derive(Serialize, Deserialize)]
struct ListCursor {
    kind: String,
    id: String,
}

fn invalid_cursor() -> HostError {
    HostError::new(
        "STORAGE_KEY_INVALID",
        "The storage list cursor is invalid for this store and kind.",
    )
}

fn invalid(field: &str) -> HostError {
    HostError::new(
        "STORAGE_KEY_INVALID",
        format!(
            "A storage {field} must be one safe segment: letters, digits, dot, dash or underscore."
        ),
    )
}

/// `kind` 与 `id` 是寻址片段，不是路径。正规化在这里做完，
/// 挡住空字节、分隔符和 `..`，而不是让每个调用方各自小心。
///
/// 字符集必须和 JS 侧 `storage-contract.ts` 的 `SAFE_SEGMENT` **一模一样**。
/// `~` 在集合里：它是**保留的应用身份分隔符**，Runtime 的按身份隔离视图
/// 会把 `<appId>~<kind>` 拼出来交给 Host。这里少收一个 `~`，桌面上**每一次
/// 存储调用都会失败**——Runtime 起不来，整个应用只剩一屏启动失败。
///
/// 「调用方传进来的片段不许含 `~`」那道拒绝在 JS 的 `runtime/scope.ts`：
/// 「谁是主人」是 Runtime 的事实，不是存储的。Host 只负责收下一个安全片段。
fn safe_segment(value: &str, field: &str) -> Result<String, HostError> {
    if value.is_empty() || value.len() > 128 || value == "." || value == ".." {
        return Err(invalid(field));
    }
    let mut chars = value.chars();
    let first = chars.next().ok_or_else(|| invalid(field))?;
    if !first.is_ascii_alphanumeric() {
        return Err(invalid(field));
    }
    for ch in value.chars() {
        if !(ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-' || ch == '~') {
            return Err(invalid(field));
        }
    }
    Ok(value.to_string())
}

fn quota(error: &std::io::Error) -> bool {
    matches!(
        error.raw_os_error(),
        Some(28) | Some(69) | Some(122) | Some(27)
    )
}

/// 磁盘满和配额是稳定错误，不能让调用方以为写成功了。
fn write_error(error: std::io::Error) -> HostError {
    if quota(&error) {
        HostError::new(
            "STORAGE_QUOTA_EXCEEDED",
            "The local store ran out of space; nothing was committed.",
        )
    } else {
        HostError::new(
            "STORAGE_RECONCILE_REQUIRED",
            "A local write did not report a usable result; it was not retried.",
        )
    }
}

pub struct Storage {
    root: PathBuf,
    /// 钥匙串条目名。生产里永远是 `KEY_ID`；测试用自己的一次性名字。
    key_id: String,
}

/// 持有记录的写声明；进程崩溃时不猜写到哪一步，也不按 TTL 抢占。
struct WriteClaims(Vec<PathBuf>);
impl Drop for WriteClaims {
    fn drop(&mut self) {
        for path in self.0.iter().rev() {
            let _ = fs::remove_file(path);
        }
    }
}

impl Storage {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            key_id: KEY_ID.to_string(),
        }
    }

    /// 换一个钥匙串条目名。**只给测试用**：每次跑用一个新名字，
    /// 条目由本次进程亲手建、亲手读，macOS 就不会弹访问授权框。
    ///
    /// 固定名字看着更整齐，但那意味着每个重新编译出来的测试二进制都要
    /// 向系统申请读另一个二进制建的条目——那个框没人点，测试就永远挂着。
    #[doc(hidden)]
    pub fn with_key_id(root: PathBuf, key_id: impl Into<String>) -> Self {
        Self {
            root,
            key_id: key_id.into(),
        }
    }

    /// 删掉本实例用的钥匙串条目。测试收尾用，别在生产里叫。
    #[doc(hidden)]
    pub fn forget_key(&self) {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &self.key_id) {
            let _ = entry.delete_credential();
        }
    }

    /// 密钥只从钥匙串来。钥匙串开不出来就抛
    /// `STORAGE_ENCRYPTION_UNAVAILABLE`——不写明文。
    fn cipher(&self) -> Result<Aes256Gcm, HostError> {
        let unavailable = || {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The Host could not obtain a storage key, so nothing was written in the clear.",
            )
        };
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, &self.key_id).map_err(|_| unavailable())?;
        let mut raw = match entry.get_password() {
            Ok(held) => BASE64.decode(held).map_err(|_| unavailable())?,
            Err(keyring::Error::NoEntry) => {
                let minted = Aes256Gcm::generate_key(OsRng);
                entry
                    .set_password(&BASE64.encode(minted))
                    .map_err(|_| unavailable())?;
                minted.to_vec()
            }
            Err(_) => return Err(unavailable()),
        };
        if raw.len() != 32 {
            raw.zeroize();
            return Err(unavailable());
        }
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&raw));
        raw.zeroize();
        Ok(cipher)
    }

    fn dir(&self, kind: &str) -> Result<PathBuf, HostError> {
        Ok(self.root.join("records").join(safe_segment(kind, "kind")?))
    }

    fn file(&self, kind: &str, id: &str) -> Result<PathBuf, HostError> {
        Ok(self
            .dir(kind)?
            .join(format!("{}.json", safe_segment(id, "id")?)))
    }

    fn read(&self, kind: &str, id: &str) -> Result<Option<StoredEnvelope>, HostError> {
        let path = self.file(kind, id)?;
        let text = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(write_error(error)),
        };
        serde_json::from_str(&text).map(Some).map_err(|_| {
            HostError::new(
                "STORAGE_RECONCILE_REQUIRED",
                "A stored record could not be decoded; it needs to be reconciled by hand.",
            )
        })
    }

    /// 临时文件 + sync + 原子改名。写一半不会让已提交的记录变坏。
    fn write(&self, kind: &str, id: &str, envelope: &StoredEnvelope) -> Result<(), HostError> {
        let dir = self.dir(kind)?;
        fs::create_dir_all(&dir).map_err(write_error)?;
        let target = self.file(kind, id)?;
        let temp = dir.join(format!(
            "{}.{}.tmp",
            safe_segment(id, "id")?,
            uuid::Uuid::new_v4()
        ));
        let body = serde_json::to_vec(envelope).map_err(|_| {
            HostError::new("STORAGE_RECONCILE_REQUIRED", "Could not encode the record.")
        })?;
        {
            let mut handle = fs::File::create(&temp).map_err(write_error)?;
            handle.write_all(&body).map_err(write_error)?;
            handle.sync_all().map_err(write_error)?;
        }
        if let Err(error) = fs::rename(&temp, &target) {
            let _ = fs::remove_file(&temp);
            return Err(write_error(error));
        }
        Ok(())
    }

    fn record(kind: &str, id: &str, envelope: &StoredEnvelope) -> StorageRecord {
        StorageRecord {
            kind: kind.to_string(),
            id: id.to_string(),
            version: envelope.version,
            updated_at_ms: envelope.updated_at_ms,
            metadata: envelope.metadata.clone(),
            has_secure_body: envelope.secure.is_some(),
            tombstoned: envelope.tombstoned,
        }
    }

    fn now_ms() -> f64 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_millis() as f64)
            .unwrap_or(0.0)
    }

    pub fn get(&self, kind: &str, id: &str) -> Result<Option<StorageRecord>, HostError> {
        Ok(self
            .read(kind, id)?
            .map(|envelope| Self::record(kind, id, &envelope)))
    }

    /// The machine keyring key can be shared by stores; AAD binds the canonical root as well.
    fn cursor_aad(&self, kind: &str) -> Result<Vec<u8>, HostError> {
        let root = fs::canonicalize(&self.root).map_err(|_| invalid_cursor())?;
        let mut aad = b"prologue.storage.list.v1\0".to_vec();
        aad.extend_from_slice(root.as_os_str().as_encoded_bytes());
        aad.push(0);
        aad.extend_from_slice(kind.as_bytes());
        Ok(aad)
    }

    fn encode_cursor(&self, kind: &str, id: &str) -> Result<String, HostError> {
        let cipher = self.cipher()?;
        let iv = Aes256Gcm::generate_nonce(&mut OsRng);
        let body = serde_json::to_vec(&ListCursor {
            kind: kind.into(),
            id: id.into(),
        })
        .map_err(|_| invalid_cursor())?;
        let encrypted = cipher
            .encrypt(
                &iv,
                Payload {
                    msg: &body,
                    aad: &self.cursor_aad(kind)?,
                },
            )
            .map_err(|_| {
                HostError::new(
                    "STORAGE_ENCRYPTION_UNAVAILABLE",
                    "The Host could not protect a storage list cursor.",
                )
            })?;
        let mut bytes = iv.to_vec();
        bytes.extend(encrypted);
        Ok(URL_SAFE_NO_PAD.encode(bytes))
    }

    fn decode_cursor(&self, kind: &str, token: &str) -> Result<String, HostError> {
        if token.len() > 1024 {
            return Err(invalid_cursor());
        }
        let bytes = URL_SAFE_NO_PAD
            .decode(token)
            .map_err(|_| invalid_cursor())?;
        if bytes.len() <= 28 {
            return Err(invalid_cursor());
        }
        let cipher = self.cipher()?;
        let body = cipher
            .decrypt(
                Nonce::from_slice(&bytes[..12]),
                Payload {
                    msg: &bytes[12..],
                    aad: &self.cursor_aad(kind)?,
                },
            )
            .map_err(|_| invalid_cursor())?;
        let cursor: ListCursor = serde_json::from_slice(&body).map_err(|_| invalid_cursor())?;
        if cursor.kind != kind {
            return Err(invalid_cursor());
        }
        safe_segment(&cursor.id, "id").map_err(|_| invalid_cursor())
    }

    pub fn list(
        &self,
        kind: &str,
        limit: usize,
        cursor: Option<&str>,
    ) -> Result<StorageListPage, HostError> {
        let dir = self.dir(kind)?;
        let after = cursor
            .map(|value| self.decode_cursor(kind, value))
            .transpose()?;
        let mut cost = StorageListCost {
            scanned: 0,
            directory_entries: 0,
            directory_enumerations: 0,
            directory_traversal: "full",
            metadata_reads: 0,
        };
        if !dir.exists() {
            return Ok(StorageListPage {
                records: Vec::new(),
                cursor: None,
                cost,
            });
        }
        let mut ids = Vec::new();
        cost.directory_enumerations = 1;
        for entry in fs::read_dir(&dir).map_err(write_error)? {
            let entry = entry.map_err(write_error)?;
            cost.directory_entries += 1;
            let name = entry.file_name().to_string_lossy().into_owned();
            if let Some(id) = name.strip_suffix(".json")
                && after.as_ref().is_none_or(|last| id > last.as_str())
            {
                ids.push(id.to_string());
            }
        }
        ids.sort();
        let mut records = Vec::new();
        let consumed = &ids[..ids.len().min(limit.clamp(1, 1000))];
        for id in consumed {
            cost.scanned += 1;
            cost.metadata_reads += 1;
            if let Some(envelope) = self.read(kind, id)? {
                records.push(Self::record(kind, id, &envelope));
            }
        }
        let cursor = if consumed.len() < ids.len() {
            consumed
                .last()
                .map(|id| self.encode_cursor(kind, id))
                .transpose()?
        } else {
            None
        };
        Ok(StorageListPage {
            records,
            cursor,
            cost,
        })
    }

    fn write_claims(&self, records: &[(&str, &str)]) -> Result<WriteClaims, HostError> {
        let mut paths = records
            .iter()
            .map(|(kind, id)| {
                self.file(kind, id)
                    .map(|path| path.with_extension("json.cas"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        paths.sort();
        if paths.windows(2).any(|pair| pair[0] == pair[1]) {
            return Err(HostError::new(
                "STORAGE_CONFLICT",
                "A storage batch cannot write the same record twice.",
            ));
        }
        let mut claims = WriteClaims(Vec::new());
        for path in paths {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(write_error)?;
            }
            match fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
            {
                Ok(_) => claims.0.push(path),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                    return Err(HostError::new(
                        "STORAGE_CONFLICT",
                        "Another write owns this record; an interrupted write must be reconciled before it is retried.",
                    ));
                }
                Err(error) => return Err(write_error(error)),
            }
        }
        Ok(claims)
    }

    pub fn commit(
        &self,
        kind: &str,
        id: &str,
        expected_version: u64,
        metadata: serde_json::Value,
        secure_body: Option<Vec<u8>>,
    ) -> Result<StorageRecord, HostError> {
        let _claims = self.write_claims(&[(kind, id)])?;
        self.commit_claimed(kind, id, expected_version, metadata, secure_body)
    }

    fn commit_claimed(
        &self,
        kind: &str,
        id: &str,
        expected_version: u64,
        metadata: serde_json::Value,
        secure_body: Option<Vec<u8>>,
    ) -> Result<StorageRecord, HostError> {
        let current = self.read(kind, id)?;
        let held_version = current.as_ref().map(|value| value.version).unwrap_or(0);
        if held_version != expected_version {
            return Err(HostError::new(
                "STORAGE_CONFLICT",
                format!(
                    "This record is at version {held_version}, not the expected {expected_version}."
                ),
            ));
        }

        // 加密在提交路径里，不是可选装饰：这一步失败就整次提交失败。
        let secure = match secure_body {
            None => None,
            Some(mut plain) => {
                let cipher = self.cipher()?;
                let nonce = Aes256Gcm::generate_nonce(OsRng);
                let sealed = cipher.encrypt(&nonce, plain.as_slice()).map_err(|_| {
                    HostError::new(
                        "STORAGE_ENCRYPTION_UNAVAILABLE",
                        "The Host could not encrypt this body, so nothing was written in the clear.",
                    )
                });
                plain.zeroize();
                Some(SecureBody {
                    iv: BASE64.encode(nonce),
                    body: BASE64.encode(sealed?),
                })
            }
        };

        let envelope = StoredEnvelope {
            version: expected_version + 1,
            updated_at_ms: Self::now_ms(),
            metadata,
            tombstoned: false,
            secure,
        };
        self.write(kind, id, &envelope)?;
        Ok(Self::record(kind, id, &envelope))
    }

    /// 一批要么全成要么全不成。
    ///
    /// 分两段：先把每条的**原样**记下来，再逐条写；中途失败就把已经写过的
    /// 按原样放回去，回到「一条都没动」。留下半张表正是这条要挡的。
    ///
    /// 崩溃时的原子性**不在这一层**——那要日志。这里保证的是**失败可回滚**。
    pub fn commit_batch(
        &self,
        items: Vec<StorageBatchCommit>,
    ) -> Result<Vec<StorageRecord>, HostError> {
        let records = items
            .iter()
            .map(|(kind, id, _, _, _)| (kind.as_str(), id.as_str()))
            .collect::<Vec<_>>();
        let _claims = self.write_claims(&records)?;
        // 在任何目标写入之前核完整批次的版本。
        for (kind, id, expected, _, _) in &items {
            let version = self
                .read(kind, id)?
                .map(|record| record.version)
                .unwrap_or(0);
            if version != *expected {
                return Err(HostError::new(
                    "STORAGE_CONFLICT",
                    "A batch record changed before this commit.",
                ));
            }
        }
        // 原样先记下来。`None` 表示这一条本来不存在——回滚要删掉它，不是写回空。
        let mut before: Vec<(String, String, Option<StoredEnvelope>)> = Vec::new();
        for (kind, id, _, _, _) in &items {
            before.push((kind.clone(), id.clone(), self.read(kind, id)?));
        }

        let mut written = Vec::new();
        let mut done = 0usize;
        let mut failure: Option<HostError> = None;
        for (kind, id, expected, metadata, secure) in items {
            match self.commit_claimed(&kind, &id, expected, metadata, secure) {
                Ok(record) => {
                    written.push(record);
                    done += 1;
                }
                Err(error) => {
                    failure = Some(error);
                    break;
                }
            }
        }

        if let Some(error) = failure {
            // 倒着放回去。回滚某一条再失败也不吞——继续回滚剩下的，
            // 最后仍然把原来那个错抛出去，调用方该进对账。
            for (kind, id, original) in before.iter().take(done).rev() {
                match original {
                    Some(envelope) => {
                        let _ = self.write(kind, id, envelope);
                    }
                    None => {
                        if let Ok(path) = self.file(kind, id) {
                            let _ = std::fs::remove_file(path);
                        }
                    }
                }
            }
            return Err(error);
        }
        Ok(written)
    }

    /// 先墓碑：记录还在账上，内容作废。物理清除要另外显式调用。
    pub fn remove(
        &self,
        kind: &str,
        id: &str,
        expected_version: u64,
    ) -> Result<StorageRecord, HostError> {
        let _claims = self.write_claims(&[(kind, id)])?;
        let current = self.read(kind, id)?.ok_or_else(|| {
            HostError::new("STORAGE_NOT_FOUND", "There is no such record to remove.")
        })?;
        if current.version != expected_version {
            return Err(HostError::new(
                "STORAGE_CONFLICT",
                format!(
                    "This record is at version {}, not the expected {expected_version}.",
                    current.version
                ),
            ));
        }
        let envelope = StoredEnvelope {
            version: current.version + 1,
            updated_at_ms: Self::now_ms(),
            metadata: serde_json::Value::Object(serde_json::Map::new()),
            tombstoned: true,
            secure: None,
        };
        self.write(kind, id, &envelope)?;
        Ok(Self::record(kind, id, &envelope))
    }

    pub fn purge(&self, kind: &str, id: &str) -> Result<(), HostError> {
        let _claims = self.write_claims(&[(kind, id)])?;
        let Some(current) = self.read(kind, id)? else {
            return Ok(());
        };
        if !current.tombstoned {
            return Err(HostError::new(
                "STORAGE_CONFLICT",
                "Only a tombstoned record may be purged; tombstone it first.",
            ));
        }
        let path = self.file(kind, id)?;
        let _ = fs::remove_file(path);
        Ok(())
    }

    /// 索引已经作废的记录文件。不读、不写墓碑、不占写声明。
    ///
    /// 文件不在也成功。`sync_directory` 把该 kind 的目录 fsync 一次，
    /// 让这一批 unlink 在断电后还在。不走 `remove`：会话和 Effect 仍要先墓碑。
    pub fn discard(&self, kind: &str, id: &str, sync_directory: bool) -> Result<(), HostError> {
        let path = self.file(kind, id)?;
        match fs::remove_file(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(write_error(error)),
        }
        if sync_directory {
            self.sync_dir(kind)?;
        }
        Ok(())
    }

    fn sync_dir(&self, kind: &str) -> Result<(), HostError> {
        let dir = self.dir(kind)?;
        if !dir.exists() {
            return Ok(());
        }
        let handle = fs::File::open(&dir).map_err(write_error)?;
        handle.sync_all().map_err(write_error)?;
        Ok(())
    }

    pub fn read_secure(&self, kind: &str, id: &str) -> Result<Vec<u8>, HostError> {
        let envelope = self.read(kind, id)?.ok_or_else(|| {
            HostError::new("STORAGE_NOT_FOUND", "This record has no encrypted body.")
        })?;
        let secure = envelope.secure.ok_or_else(|| {
            HostError::new("STORAGE_NOT_FOUND", "This record has no encrypted body.")
        })?;
        let failed = || {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The encrypted body did not authenticate against the Host key.",
            )
        };
        let cipher = self.cipher()?;
        let iv = BASE64.decode(secure.iv).map_err(|_| failed())?;
        if iv.len() != 12 {
            return Err(failed());
        }
        let body = BASE64.decode(secure.body).map_err(|_| failed())?;
        // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
        cipher
            .decrypt(Nonce::from_slice(&iv), body.as_slice())
            .map_err(|_| failed())
    }
}
