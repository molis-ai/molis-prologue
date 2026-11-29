//! 桌面 Host 的原子存储。语义必须和 JS 侧 `node-storage.ts` 一致：
//! 条件提交、冲突不覆盖、加密体、先墓碑后清除。
//!
//! 和 Node Host 同一个模型：**一个 SQLite 文件，WAL，一条长连接**。跨进程写由 SQLite 的写锁
//! （`BEGIN IMMEDIATE`）串住；进程死在事务中途，SQLite 自己回滚，没有要人清的写声明。
//! 加密密钥来自钥匙串，第一次用到时取一次、缓存在本进程私有内存里——拿不到就失败，
//! **绝不退成明文**，也从不交给 JavaScript。

use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use aes_gcm::aead::{Aead, KeyInit, OsRng};
use aes_gcm::{AeadCore, Aes256Gcm, Key, Nonce};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use prologue_host_contract::HostError;
use rusqlite::{
    Connection, ErrorCode, OptionalExtension, Transaction, TransactionBehavior, params,
};
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

const KEYRING_SERVICE: &str = "prologue.storage";
const KEY_ID: &str = "record-key-v1";
/// 和 Node Host 同名同列的一张表。加密正文的形状不同（这里 `tag` 接在 `body` 尾部，Node 单独存），
/// 两台 Host 从不共用一个落盘位置。不锁格式版本。
const RECORDS_TABLE: &str = "CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id))";
/// SQLite 锁等待：真实物理上限（L5），不是业务限额。
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);
/// `-wal` 在检查点之后截到的上限（字节）：旧页面镜像不在盘上长留。L5 磁盘卫生，不是业务限额。
const JOURNAL_SIZE_LIMIT: u64 = 16 * 1024 * 1024;
/// 另一个进程正在导入旧目录时最多再等几轮锁（每轮一个锁等待）。L5 物理等待。
const IMPORT_LOCK_ROUNDS: usize = 12;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecureBody {
    iv: String,
    body: String,
}

/// 库里的记录形状。App 看不到它，这是 Host 的内部事实。多出来的键不当损坏。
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
    /// Ids on this page whose stored envelope could not be read; left out of `records`, the page goes on.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub damaged: Vec<String>,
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
/// 会把 `<appId>~<kind>` 拼出来交给 Host。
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

/// Where a failure happened decides what it means: only a failed COMMIT leaves the outcome unknown.
#[derive(Clone, Copy, PartialEq)]
enum Phase {
    Open,
    Before,
    Commit,
}

fn is_busy(error: &rusqlite::Error) -> bool {
    matches!(
        error.sqlite_error_code(),
        Some(ErrorCode::DatabaseBusy) | Some(ErrorCode::DatabaseLocked)
    )
}

/// `STORAGE_CONFLICT` 只留给版本核对；锁等太久是「这次没写成、可以再试」；磁盘满就是磁盘满；
/// 只有提交那一步失败才是真不知道写没写成。
fn sqlite_failure(error: rusqlite::Error, phase: Phase) -> HostError {
    // An EDQUOT/ENOSPC write that SQLite reports as `SQLITE_IOERR_WRITE` is out of space or quota too.
    let write_failed = matches!(
        &error,
        rusqlite::Error::SqliteFailure(inner, _) if inner.extended_code == rusqlite::ffi::SQLITE_IOERR_WRITE
    );
    match error.sqlite_error_code() {
        Some(ErrorCode::DiskFull) => quota(),
        _ if write_failed => quota(),
        Some(ErrorCode::DatabaseBusy) | Some(ErrorCode::DatabaseLocked) => HostError::new(
            "STORAGE_UNAVAILABLE",
            "Another process held the local store for too long; nothing was committed. Try again.",
        ),
        // Only a file SQLite itself calls damaged is "damaged": a permission or path problem must not invite
        // moving a healthy store aside.
        Some(ErrorCode::NotADatabase) | Some(ErrorCode::DatabaseCorrupt)
            if phase == Phase::Open =>
        {
            HostError::new(
                "STORAGE_RECONCILE_REQUIRED",
                "The local store could not be opened: records.sqlite is damaged or is not a Prologue store. Move it aside or restore a backup.",
            )
        }
        _ if phase == Phase::Commit => reconcile(),
        _ => unavailable(),
    }
}

fn sqlite_error(error: rusqlite::Error) -> HostError {
    sqlite_failure(error, Phase::Before)
}

fn quota() -> HostError {
    HostError::new(
        "STORAGE_QUOTA_EXCEEDED",
        "The local store ran out of space; nothing was committed.",
    )
}

fn unavailable() -> HostError {
    HostError::new(
        "STORAGE_UNAVAILABLE",
        "The local store could not complete this operation; nothing was committed.",
    )
}

/// 磁盘满：POSIX ENOSPC/EDQUOT/EFBIG 与 Windows ERROR_DISK_FULL / ERROR_HANDLE_DISK_FULL。
fn io_error(error: std::io::Error) -> HostError {
    if out_of_space(error.raw_os_error()) {
        quota()
    } else {
        unavailable()
    }
}

/// ENOSPC, EFBIG and EDQUOT on Unix.
#[cfg(unix)]
fn out_of_space(code: Option<i32>) -> bool {
    matches!(code, Some(code) if code == libc::ENOSPC || code == libc::EFBIG || code == libc::EDQUOT)
}

/// ERROR_DISK_FULL (112) and ERROR_HANDLE_DISK_FULL (39) on Windows.
#[cfg(windows)]
fn out_of_space(code: Option<i32>) -> bool {
    matches!(code, Some(112) | Some(39))
}

#[cfg(not(any(unix, windows)))]
fn out_of_space(_code: Option<i32>) -> bool {
    false
}

fn reconcile() -> HostError {
    HostError::new(
        "STORAGE_RECONCILE_REQUIRED",
        "A local commit did not report a usable result; it was not retried. Read the record back before continuing.",
    )
}

fn decode(bytes: &[u8]) -> Result<StoredEnvelope, HostError> {
    serde_json::from_slice(bytes).map_err(|_| {
        HostError::new(
            "STORAGE_RECONCILE_REQUIRED",
            "A stored record could not be decoded; it needs to be reconciled by hand.",
        )
    })
}

/// A row as a write sees it: missing, readable, or damaged (a write may replace or delete a damaged row).
enum Held {
    Missing,
    Damaged,
    Readable(StoredEnvelope),
}

fn encode(envelope: &StoredEnvelope) -> Result<Vec<u8>, HostError> {
    serde_json::to_vec(envelope)
        .map_err(|_| HostError::new("STORAGE_RECONCILE_REQUIRED", "Could not encode the record."))
}

fn raw_in(conn: &Connection, kind: &str, id: &str) -> Result<Option<Vec<u8>>, HostError> {
    conn.query_row(
        "SELECT envelope FROM records WHERE kind=?1 AND id=?2",
        params![kind, id],
        |row| row.get::<_, Vec<u8>>(0),
    )
    .optional()
    .map_err(sqlite_error)
}

/// The exact read stays loud about a damaged row.
fn read_in(conn: &Connection, kind: &str, id: &str) -> Result<Option<StoredEnvelope>, HostError> {
    raw_in(conn, kind, id)?
        .map(|bytes| decode(&bytes))
        .transpose()
}

fn held_in(conn: &Connection, kind: &str, id: &str) -> Result<Held, HostError> {
    Ok(match raw_in(conn, kind, id)? {
        None => Held::Missing,
        Some(bytes) => match serde_json::from_slice::<StoredEnvelope>(&bytes) {
            Ok(envelope) => Held::Readable(envelope),
            Err(_) => Held::Damaged,
        },
    })
}

fn write_in(
    conn: &Connection,
    kind: &str,
    id: &str,
    envelope: &StoredEnvelope,
) -> Result<(), HostError> {
    conn.execute(
        "INSERT INTO records(kind,id,envelope) VALUES(?1,?2,?3) ON CONFLICT(kind,id) DO UPDATE SET envelope=excluded.envelope",
        params![kind, id, encode(envelope)?],
    )
    .map(|_| ())
    .map_err(sqlite_error)
}

pub struct Storage {
    root: PathBuf,
    /// 钥匙串条目名。生产里永远是 `KEY_ID`；测试用自己的一次性名字。
    key_id: String,
    /// 第一次用到时打开，之后一直开着。
    connection: RefCell<Option<Connection>>,
    /// 第一次加解密时从钥匙串取一次，之后只在本进程私有内存里。
    cipher: RefCell<Option<Aes256Gcm>>,
}

impl Storage {
    pub fn new(root: PathBuf) -> Self {
        Self::with_key_id(root, KEY_ID)
    }

    /// 换一个钥匙串条目名。**只给测试用**：每次跑用一个新名字，
    /// 条目由本次进程亲手建、亲手读，macOS 就不会弹访问授权框。
    #[doc(hidden)]
    pub fn with_key_id(root: PathBuf, key_id: impl Into<String>) -> Self {
        Self {
            root,
            key_id: key_id.into(),
            connection: RefCell::new(None),
            cipher: RefCell::new(None),
        }
    }

    /// 删掉本实例用的钥匙串条目。测试收尾用，别在生产里叫。
    #[doc(hidden)]
    pub fn forget_key(&self) {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, &self.key_id) {
            let _ = entry.delete_credential();
        }
        self.cipher.borrow_mut().take();
    }

    /// 密钥只从钥匙串来，一个进程只取一次。钥匙串开不出来就抛
    /// `STORAGE_ENCRYPTION_UNAVAILABLE`——不写明文。
    fn with_cipher<T>(&self, work: impl FnOnce(&Aes256Gcm) -> T) -> Result<T, HostError> {
        let unavailable = || {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The Host could not obtain a storage key, so nothing was written in the clear.",
            )
        };
        let mut held = self.cipher.borrow_mut();
        if held.is_none() {
            let entry =
                keyring::Entry::new(KEYRING_SERVICE, &self.key_id).map_err(|_| unavailable())?;
            let mut raw = match entry.get_password() {
                Ok(text) => BASE64.decode(text).map_err(|_| unavailable())?,
                Err(keyring::Error::NoEntry) => {
                    // Two processes must not both mint and overwrite each other's key: hold an OS lock
                    // (released if the process dies) and look again before minting.
                    let _minting = KeyMintLock::acquire(&self.key_id)?;
                    match entry.get_password() {
                        Ok(text) => BASE64.decode(text).map_err(|_| unavailable())?,
                        Err(keyring::Error::NoEntry) => {
                            let minted = Aes256Gcm::generate_key(OsRng);
                            entry
                                .set_password(&BASE64.encode(minted))
                                .map_err(|_| unavailable())?;
                            minted.to_vec()
                        }
                        Err(_) => return Err(unavailable()),
                    }
                }
                Err(_) => return Err(unavailable()),
            };
            if raw.len() != 32 {
                raw.zeroize();
                return Err(unavailable());
            }
            *held = Some(Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&raw)));
            raw.zeroize();
        }
        Ok(work(held.as_ref().ok_or_else(unavailable)?))
    }

    /// The one long-lived connection: WAL, full sync, secure delete, bounded lock wait.
    fn with_db<T>(
        &self,
        work: impl FnOnce(&Connection) -> Result<T, HostError>,
    ) -> Result<T, HostError> {
        let mut held = self.connection.borrow_mut();
        if held.is_none() {
            *held = Some(self.open()?);
        }
        work(held.as_ref().ok_or_else(reconcile)?)
    }

    fn open(&self) -> Result<Connection, HostError> {
        fs::create_dir_all(&self.root).map_err(io_error)?;
        let unopenable = |error: rusqlite::Error| sqlite_failure(error, Phase::Open);
        let conn = Connection::open(self.root.join("records.sqlite")).map_err(unopenable)?;
        conn.busy_timeout(BUSY_TIMEOUT).map_err(unopenable)?;
        // Switching a fresh file to WAL and creating the table can meet another opener doing the same; SQLite
        // reports that lock-order clash at once instead of waiting, so wait it out here (bounded by the lock wait).
        until_unlocked(|| {
            conn.execute_batch(&format!(
                "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA journal_size_limit={JOURNAL_SIZE_LIMIT}; {RECORDS_TABLE};"
            ))
        })
        .map_err(unopenable)?;
        import_legacy_files(&self.root, &conn)?;
        Ok(conn)
    }

    /// One write transaction: reads, CAS and writes all under the SQLite write lock. Any error before
    /// COMMIT rolls the whole batch back for certain; only a failed COMMIT leaves the outcome unknown.
    fn transaction<T>(
        &self,
        work: impl FnOnce(&Transaction<'_>) -> Result<T, HostError>,
    ) -> Result<T, HostError> {
        self.with_db(|conn| {
            let tx = begin(conn)?;
            let result = work(&tx)?;
            tx.commit()
                .map_err(|error| sqlite_failure(error, Phase::Commit))?;
            Ok(result)
        })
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
        let (kind, id) = (safe_segment(kind, "kind")?, safe_segment(id, "id")?);
        Ok(self
            .with_db(|conn| read_in(conn, &kind, &id))?
            .map(|envelope| Self::record(&kind, &id, &envelope)))
    }

    /// 按 id 升序的一页。游标是 `~` + 上一页最后一个 id——同进程信任，不加密封（AGENTS §3.5.1）。
    /// `~` 不会开头一个 id，也不出现在旧版密封游标的 base64url 里：升级前留下的游标被干净地拒绝。
    /// 读不出的坏行不拖垮整个 kind：跳过、点名、照常往下翻。
    pub fn list(
        &self,
        kind: &str,
        limit: usize,
        cursor: Option<&str>,
    ) -> Result<StorageListPage, HostError> {
        let kind = safe_segment(kind, "kind")?;
        let after = cursor
            .map(|value| {
                value
                    .strip_prefix('~')
                    .and_then(|id| safe_segment(id, "id").ok())
                    .ok_or_else(|| {
                        HostError::new(
                            "STORAGE_KEY_INVALID",
                            "This storage list cursor is from an earlier store layout or another source; start the listing again.",
                        )
                    })
            })
            .transpose()?
            .unwrap_or_default();
        let limit = limit.clamp(1, 1000);
        let rows = self.with_db(|conn| {
            let mut statement = conn
                .prepare_cached(
                    "SELECT id,envelope FROM records WHERE kind=?1 AND id>?2 ORDER BY id LIMIT ?3",
                )
                .map_err(sqlite_error)?;
            let found = statement
                .query_map(params![kind, after, (limit + 1) as i64], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
                })
                .map_err(sqlite_error)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(sqlite_error)?;
            Ok(found)
        })?;
        let more = rows.len() > limit;
        let mut records = Vec::new();
        let mut damaged = Vec::new();
        for (id, bytes) in rows.iter().take(limit) {
            match serde_json::from_slice::<StoredEnvelope>(bytes) {
                Ok(envelope) => records.push(Self::record(&kind, id, &envelope)),
                Err(_) => damaged.push(id.clone()),
            }
        }
        let scanned = rows.len().min(limit);
        let cursor = if more {
            rows.get(limit - 1).map(|(id, _)| format!("~{id}"))
        } else {
            None
        };
        Ok(StorageListPage {
            records,
            cursor,
            damaged,
            cost: StorageListCost {
                scanned,
                directory_entries: 0,
                directory_enumerations: 0,
                directory_traversal: "bounded",
                metadata_reads: scanned,
            },
        })
    }

    pub fn commit(
        &self,
        kind: &str,
        id: &str,
        expected_version: u64,
        metadata: serde_json::Value,
        secure_body: Option<Vec<u8>>,
    ) -> Result<StorageRecord, HostError> {
        let mut written = self.commit_batch(vec![(
            kind.to_string(),
            id.to_string(),
            expected_version,
            metadata,
            secure_body,
        )])?;
        written.pop().ok_or_else(reconcile)
    }

    fn seal(&self, mut plain: Vec<u8>) -> Result<SecureBody, HostError> {
        let nonce = Aes256Gcm::generate_nonce(OsRng);
        let sealed = self.with_cipher(|cipher| cipher.encrypt(&nonce, plain.as_slice()));
        plain.zeroize();
        let sealed = sealed?.map_err(|_| {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The Host could not encrypt this body, so nothing was written in the clear.",
            )
        })?;
        Ok(SecureBody {
            iv: BASE64.encode(nonce),
            body: BASE64.encode(sealed),
        })
    }

    /// 一批要么全成要么全不成：每条只读一次，版本核对、加密和写入在同一个事务里，
    /// 任何一条不成就整批回滚——盘上一条都没动。
    pub fn commit_batch(
        &self,
        items: Vec<StorageBatchCommit>,
    ) -> Result<Vec<StorageRecord>, HostError> {
        let mut seen = std::collections::HashSet::new();
        let mut planned = Vec::with_capacity(items.len());
        for (kind, id, expected, metadata, secure) in items {
            let (kind, id) = (safe_segment(&kind, "kind")?, safe_segment(&id, "id")?);
            if !seen.insert((kind.clone(), id.clone())) {
                return Err(HostError::new(
                    "STORAGE_CONFLICT",
                    "A storage batch cannot write the same record twice.",
                ));
            }
            planned.push((kind, id, expected, metadata, secure));
        }
        // Fetch (or mint) the key before taking the write lock: a keychain prompt must not hold every writer up.
        if planned.iter().any(|(_, _, _, _, secure)| secure.is_some()) {
            self.with_cipher(|_| ())?;
        }
        self.transaction(|tx| {
            let mut written = Vec::with_capacity(planned.len());
            for (kind, id, expected, metadata, secure) in planned {
                // A damaged row has no readable version; like a missing one it is replaced by a write expecting 0.
                let held = match held_in(tx, &kind, &id)? {
                    Held::Readable(one) => one.version,
                    Held::Missing | Held::Damaged => 0,
                };
                if held != expected {
                    return Err(HostError::new(
                        "STORAGE_CONFLICT",
                        format!("This record is at version {held}, not the expected {expected}."),
                    ));
                }
                // 加密在提交路径里，不是可选装饰：这一步失败就整批失败。
                let secure = secure.map(|plain| self.seal(plain)).transpose()?;
                let envelope = StoredEnvelope {
                    version: expected + 1,
                    updated_at_ms: Self::now_ms(),
                    metadata,
                    tombstoned: false,
                    secure,
                };
                write_in(tx, &kind, &id, &envelope)?;
                written.push(Self::record(&kind, &id, &envelope));
            }
            Ok(written)
        })
    }

    /// 先墓碑：记录还在账上，内容作废。物理清除要另外显式调用。
    pub fn remove(
        &self,
        kind: &str,
        id: &str,
        expected_version: u64,
    ) -> Result<StorageRecord, HostError> {
        let (kind, id) = (safe_segment(kind, "kind")?, safe_segment(id, "id")?);
        self.transaction(|tx| {
            let Held::Readable(current) = held_in(tx, &kind, &id)? else {
                return Err(HostError::new(
                    "STORAGE_NOT_FOUND",
                    "There is no readable record to remove.",
                ));
            };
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
            write_in(tx, &kind, &id, &envelope)?;
            Ok(Self::record(&kind, &id, &envelope))
        })
    }

    /// 物理清除只对墓碑生效；记录已经不在就是已经清掉了（幂等）。
    /// 物理清除只对墓碑和读不出的坏行生效；不在就是已经清掉了（幂等）。清完让旧页面镜像尽早离盘。
    pub fn purge(&self, kind: &str, id: &str) -> Result<(), HostError> {
        let (kind, id) = (safe_segment(kind, "kind")?, safe_segment(id, "id")?);
        self.transaction(|tx| {
            match held_in(tx, &kind, &id)? {
                Held::Missing => return Ok(()),
                Held::Readable(current) if !current.tombstoned => {
                    return Err(HostError::new(
                        "STORAGE_CONFLICT",
                        "Only a tombstoned record may be purged; tombstone it first.",
                    ));
                }
                Held::Readable(_) | Held::Damaged => {}
            }
            tx.execute(
                "DELETE FROM records WHERE kind=?1 AND id=?2",
                params![kind, id],
            )
            .map_err(sqlite_error)?;
            Ok(())
        })?;
        // Best effort: a busy checkpoint changes nothing committed.
        let _ = self.with_db(|conn| {
            // PASSIVE: never waits on a lock; a busy reader just leaves it for the next full checkpoint.
            let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);");
            Ok(())
        });
        Ok(())
    }

    /// 索引已经作废的密文块。不读、不写墓碑；不在也成功。
    /// 每次删除都是一次已落稳的 WAL 提交。
    pub fn discard(&self, kind: &str, id: &str) -> Result<(), HostError> {
        let (kind, id) = (safe_segment(kind, "kind")?, safe_segment(id, "id")?);
        self.transaction(|tx| {
            tx.execute(
                "DELETE FROM records WHERE kind=?1 AND id=?2",
                params![kind, id],
            )
            .map(|_| ())
            .map_err(sqlite_error)
        })
    }

    pub fn read_secure(&self, kind: &str, id: &str) -> Result<Vec<u8>, HostError> {
        let (kind, id) = (safe_segment(kind, "kind")?, safe_segment(id, "id")?);
        let missing = || HostError::new("STORAGE_NOT_FOUND", "This record has no encrypted body.");
        let envelope = self
            .with_db(|conn| read_in(conn, &kind, &id))?
            .ok_or_else(missing)?;
        let secure = envelope.secure.ok_or_else(missing)?;
        let failed = || {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The encrypted body did not authenticate against the Host key.",
            )
        };
        let iv = BASE64.decode(secure.iv).map_err(|_| failed())?;
        if iv.len() != 12 {
            return Err(failed());
        }
        let body = BASE64.decode(secure.body).map_err(|_| failed())?;
        // 认证标签对不上就是内容被改过或密钥不对。不返回半截数据。
        self.with_cipher(|cipher| cipher.decrypt(Nonce::from_slice(&iv), body.as_slice()))?
            .map_err(|_| failed())
    }
}

/// 旧版把每条记录写成 `records/<kind>/<id>.json`。开库时一次性导进来，旧目录改名留作备份。
///
/// 「已经导过」的标记和导入的行在**同一个事务**里提交：死在提交之前，什么都没导、下次重来；
/// 提交之后，再开库（含另一个进程同时开库）一律不再导，不会把后来删掉的记录导回来。
/// 宽容：认不出的文件跳过，名单写进备份目录的 `import-skipped.json`；已在库里的行不覆盖。
/// 没有双写、没有开关——导完就只剩 SQLite 这一份。
fn import_legacy_files(root: &Path, conn: &Connection) -> Result<(), HostError> {
    let legacy = root.join("records");
    if !legacy.is_dir() {
        return Ok(());
    }
    let mut skipped = Vec::new();
    let mut round = 0usize;
    while !legacy.join(LEGACY_SENTINEL).exists() && !import_marked(conn) {
        // Another process importing holds the write lock: wait it out instead of failing startup.
        let tx = match Transaction::new_unchecked(conn, TransactionBehavior::Immediate) {
            Ok(tx) => tx,
            Err(error) if is_busy(&error) && round < IMPORT_LOCK_ROUNDS => {
                round += 1;
                continue;
            }
            Err(error) if is_busy(&error) => {
                return Err(HostError::new(
                    "STORAGE_UNAVAILABLE",
                    "Another process is still importing the earlier storage layout; open the Host again shortly.",
                ));
            }
            Err(error) => return Err(sqlite_error(error)),
        };
        tx.execute_batch(META_TABLE).map_err(sqlite_error)?;
        if !import_marked(&tx) {
            let mut imported = 0usize;
            // One file at a time: the whole legacy store never sits in memory.
            stream_legacy_records(&legacy, &mut skipped, |kind, id, bytes| {
                tx.execute(
                    "INSERT OR IGNORE INTO records(kind,id,envelope) VALUES(?1,?2,?3)",
                    params![kind, id, bytes],
                )
                .map_err(sqlite_error)?;
                imported += 1;
                Ok(())
            })?;
            tx.execute(
                "INSERT INTO prologue_meta(key,value) VALUES(?1,?2)",
                params![
                    LEGACY_IMPORT,
                    serde_json::json!({ "imported": imported, "skipped": skipped.len() })
                        .to_string()
                ],
            )
            .map_err(sqlite_error)?;
        }
        tx.commit()
            .map_err(|error| sqlite_failure(error, Phase::Commit))?;
    }
    retire_legacy_folder(root, &legacy, &skipped);
    Ok(())
}

/// Retry a step that SQLite refused with an immediate busy/locked (no busy-handler wait), until the lock wait elapses.
fn until_unlocked<T>(mut step: impl FnMut() -> rusqlite::Result<T>) -> rusqlite::Result<T> {
    let deadline = std::time::Instant::now() + BUSY_TIMEOUT;
    loop {
        match step() {
            Err(error) if is_busy(&error) && std::time::Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(5));
            }
            result => return result,
        }
    }
}

fn import_marked(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT 1 FROM prologue_meta WHERE key=?1",
        params![LEGACY_IMPORT],
        |_| Ok(()),
    )
    .is_ok()
}

/// `BEGIN IMMEDIATE`, with one more full lock wait before giving up.
fn begin(conn: &Connection) -> Result<Transaction<'_>, HostError> {
    match Transaction::new_unchecked(conn, TransactionBehavior::Immediate) {
        Ok(tx) => Ok(tx),
        Err(error) if is_busy(&error) => {
            Transaction::new_unchecked(conn, TransactionBehavior::Immediate).map_err(sqlite_error)
        }
        Err(error) => Err(sqlite_error(error)),
    }
}

/// An exclusive OS lock held while a new keychain key is minted. The keychain entry is one per user and key id,
/// shared by every store root, so the lock is too: `<per-user runtime or temp dir>/prologue/keychain-<key id>.lock`. The OS releases it when
/// the process exits, so a crash never leaves a lock behind. A lock that cannot be taken fails the mint.
struct KeyMintLock(#[allow(dead_code)] fs::File);

impl KeyMintLock {
    fn acquire(key_id: &str) -> Result<Self, HostError> {
        let unavailable = || {
            HostError::new(
                "STORAGE_ENCRYPTION_UNAVAILABLE",
                "The Host could not serialize creating its storage key, so nothing was written in the clear.",
            )
        };
        // A per-user runtime directory when there is one (XDG), otherwise the user's temp directory.
        let dir = std::env::var_os("XDG_RUNTIME_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("prologue");
        fs::create_dir_all(&dir).map_err(|_| unavailable())?;
        let name: String = key_id
            .chars()
            .map(|ch| {
                if ch.is_ascii_alphanumeric() || ch == '-' {
                    ch
                } else {
                    '_'
                }
            })
            .collect();
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join(format!("keychain-{name}.lock")))
            .map_err(|_| unavailable())?;
        file.lock().map_err(|_| unavailable())?;
        Ok(Self(file))
    }
}

const META_TABLE: &str =
    "CREATE TABLE IF NOT EXISTS prologue_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);";
const LEGACY_IMPORT: &str = "legacy-json-records";
/// Written into the legacy folder once its import committed: even if the database is later moved aside, that
/// folder is never imported again.
const LEGACY_SENTINEL: &str = ".prologue-imported";

/// Hand every importable legacy envelope to `insert`, one file at a time; `.json` files that could not be read as one go to `skipped` (`kind/file`).
fn stream_legacy_records(
    legacy: &Path,
    skipped: &mut Vec<String>,
    mut insert: impl FnMut(&str, &str, &[u8]) -> Result<(), HostError>,
) -> Result<(), HostError> {
    for kind in entries(legacy, true) {
        let Ok(kind) = safe_segment(&kind, "kind") else {
            skipped.push(format!("{kind}/"));
            continue;
        };
        for name in entries(&legacy.join(&kind), false) {
            let Some(stem) = name.strip_suffix(".json") else {
                continue;
            };
            let read = safe_segment(stem, "id").ok().and_then(|id| {
                let bytes = fs::read(legacy.join(&kind).join(&name)).ok()?;
                serde_json::from_slice::<StoredEnvelope>(&bytes).ok()?;
                Some((id, bytes))
            });
            match read {
                Some((id, bytes)) => insert(&kind, &id, &bytes)?,
                // 单条坏文件留在备份目录里，不拖垮整库。
                None => skipped.push(format!("{kind}/{name}")),
            }
        }
    }
    Ok(())
}

/// 导入已经提交之后的收尾，**尽力而为**：记下跳过的文件，再把旧目录改名留作备份。
/// 任何一步失败都不影响已导入的数据——标记已经挡住第二次导入；目录原样留着，下次开库再试改名。
fn retire_legacy_folder(root: &Path, legacy: &Path, skipped: &[String]) {
    if !legacy.join(LEGACY_SENTINEL).exists() {
        let _ = fs::write(
            legacy.join(LEGACY_SENTINEL),
            "imported into records.sqlite\n",
        );
    }
    if !skipped.is_empty()
        && let Ok(text) = serde_json::to_vec_pretty(skipped)
    {
        let _ = fs::write(legacy.join("import-skipped.json"), text);
    }
    let mut backup = root.join("records.migrated");
    if backup.exists() {
        backup = root.join(format!("records.migrated-{}", Storage::now_ms() as u64));
    }
    // 另一个进程已经先改了名，或这次改不了：数据都在库里，下次开库再试。
    let _ = fs::rename(legacy, backup);
}

/// 目录里的条目名；隐藏文件和别的杂物不认。
fn entries(dir: &Path, directories: bool) -> Vec<String> {
    let Ok(read) = fs::read_dir(dir) else {
        return Vec::new();
    };
    read.flatten()
        .filter(|entry| {
            entry.file_type().is_ok_and(|kind| {
                if directories {
                    kind.is_dir()
                } else {
                    kind.is_file()
                }
            })
        })
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| !name.starts_with('.'))
        .collect()
}
