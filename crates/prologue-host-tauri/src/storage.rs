//! 桌面 Host 的原子存储。语义必须和 JS 侧 `node-storage.ts` 一致：
//! 条件提交、冲突不覆盖、加密体、先墓碑后清除。
//!
//! 和 Node Host 同一个模型：**一个 SQLite 文件，WAL，一条长连接**。跨进程写由 SQLite 的写锁
//! （`BEGIN IMMEDIATE`）串住；进程死在事务中途，SQLite 自己回滚，没有要人清的写声明。
//! 加密密钥来自钥匙串，第一次用到时取一次、缓存在本进程私有内存里——拿不到就失败，
//! **绝不退成明文**，也从不交给 JavaScript。
//!
//! 0.1.0-rc 之前的本机存储不迁移：旧的 `records/<kind>/<id>.json` 目录既不读也不动，新库照常建在旁边。

use std::cell::RefCell;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;

#[cfg(feature = "system-keyring")]
use aes_gcm::KeyInit;
use aes_gcm::aead::{Aead, OsRng, Payload};
use aes_gcm::{AeadCore, Aes256Gcm, Nonce};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use prologue_host_contract::{HostError, StorageBatchAction, StorageBatchItem};
use rusqlite::{
    Connection, ErrorCode, OptionalExtension, Transaction, TransactionBehavior, params,
};
use serde::{Deserialize, Serialize};
#[cfg(feature = "system-keyring")]
use sha2::{Digest, Sha256};
use zeroize::Zeroize;
#[cfg(feature = "system-keyring")]
use zeroize::Zeroizing;

/// 产品存储密钥所在的钥匙串服务名。
#[cfg(feature = "system-keyring")]
pub(crate) const SERVICE: &str = "prologue.storage";
/// 测试写真钥匙串时的服务名，一眼看得出是测试，不和产品条目混在一起。
/// 只有两个取值，都是常量，**不是配置项**：产品装配只用 [`SERVICE`]。
#[cfg(feature = "testing")]
pub const TEST_SERVICE: &str = "prologue.test.storage";
#[cfg(feature = "system-keyring")]
const KEY_ID: &str = "record-key-v1";

/// 按受信任的 Tauri App `identifier` 派生独立存储钥匙串服务名与密钥条目名（`V-P0-04`）。
#[cfg(feature = "system-keyring")]
pub(crate) fn scoped_service(base: &str, app_identifier: &str) -> String {
    let trimmed = app_identifier.trim();
    if trimmed.is_empty() {
        return base.to_owned();
    }
    let mut hasher = Sha256::new();
    hasher.update(trimmed.as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    format!("{base}.{}", &digest[..24])
}

#[cfg(feature = "system-keyring")]
pub(crate) fn scoped_key_id(app_identifier: &str) -> String {
    let trimmed = app_identifier.trim();
    if trimmed.is_empty() {
        return KEY_ID.to_owned();
    }
    let mut hasher = Sha256::new();
    hasher.update(trimmed.as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    format!("{KEY_ID}-{}", &digest[..16])
}

/// 绑定 `(kind, id, version)` 的规范 AEAD AAD，阻止跨行/跨类型/跨版本密文调包（`V-P0-04`）。
fn record_aad(kind: &str, id: &str, version: u64) -> Vec<u8> {
    format!("prologue-record-v1\0{kind}\0{id}\0{version}").into_bytes()
}
/// 和 Node Host 同名同列的一张表。加密正文的形状不同（这里 `tag` 接在 `body` 尾部，Node 单独存），
/// 两台 Host 从不共用一个落盘位置。不锁格式版本。
const RECORDS_TABLE: &str = "CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,envelope BLOB NOT NULL,PRIMARY KEY(kind,id))";
/// SQLite 锁等待：真实物理上限（L5），不是业务限额。
pub(crate) const BUSY_TIMEOUT: Duration = Duration::from_secs(5);
/// `-wal` 在检查点之后截到的上限（字节）：旧页面镜像不在盘上长留。L5 磁盘卫生，不是业务限额。
const JOURNAL_SIZE_LIMIT: u64 = 16 * 1024 * 1024;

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
fn discard_in(tx: &Transaction<'_>, kind: &str, id: &str) -> Result<(), HostError> {
    tx.execute(
        "DELETE FROM records WHERE kind=?1 AND id=?2",
        params![kind, id],
    )
    .map(|_| ())
    .map_err(sqlite_error)
}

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

thread_local! {
    /// The connection whose statement is running on this thread, so a failure can read its OS errno.
    static ACTIVE: std::cell::Cell<*mut rusqlite::ffi::sqlite3> = const { std::cell::Cell::new(std::ptr::null_mut()) };
}

/// Mark `conn` as the connection whose failures are being mapped on this thread, for the guard's lifetime.
struct ActiveConnection(*mut rusqlite::ffi::sqlite3);
impl ActiveConnection {
    fn enter(conn: &Connection) -> Self {
        // SAFETY: only the raw handle is read; it is used solely for `sqlite3_system_errno` while `conn` is borrowed.
        let handle = unsafe { conn.handle() };
        Self(ACTIVE.replace(handle))
    }
}
impl Drop for ActiveConnection {
    fn drop(&mut self) {
        ACTIVE.set(self.0);
    }
}

/// The OS errno behind the last failed SQLite call on the active connection, if there is one.
fn system_errno() -> Option<i32> {
    let handle = ACTIVE.get();
    if handle.is_null() {
        return None;
    }
    // SAFETY: the handle belongs to a connection borrowed for the duration of `ActiveConnection`.
    Some(unsafe { rusqlite::ffi::sqlite3_system_errno(handle) })
}

/// `STORAGE_CONFLICT` 只留给版本核对；锁等太久是「这次没写成、可以再试」；磁盘满就是磁盘满；
/// 只有提交那一步失败才是真不知道写没写成。
fn sqlite_failure(error: rusqlite::Error, phase: Phase) -> HostError {
    // `SQLITE_IOERR_WRITE` covers EIO and failing disks as well as EDQUOT/ENOSPC: only the OS errno says which.
    let write_failed = matches!(
        &error,
        rusqlite::Error::SqliteFailure(inner, _) if inner.extended_code == rusqlite::ffi::SQLITE_IOERR_WRITE
    );
    match error.sqlite_error_code() {
        Some(ErrorCode::DiskFull) => quota(),
        _ if write_failed && out_of_space(system_errno()) => quota(),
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
pub(crate) fn io_error(error: std::io::Error) -> HostError {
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

#[cfg(all(target_os = "macos", feature = "system-keyring"))]
#[derive(Clone, Copy, PartialEq, Eq)]
enum KeyAccess {
    Normal,
    Denied,
    Requesting,
}

pub struct Storage {
    root: PathBuf,
    #[cfg(feature = "device-vault")]
    vault: std::sync::Arc<crate::device::Vault>,
    /// 钥匙串服务名：产品装配按受信任 App identifier 派生，测试按 `TEST_SERVICE` 或 App identifier 派生。
    #[cfg(feature = "system-keyring")]
    service: String,
    /// 钥匙串条目名：生产按 App identifier 派生；`with_key_id` 测试用一次性名字。
    #[cfg(feature = "system-keyring")]
    key_id: String,
    /// Where the per-user key-mint lock directory lives (the user's temp directory).
    #[cfg(feature = "system-keyring")]
    lock_base: PathBuf,
    /// 第一次用到时打开，之后一直开着。
    connection: RefCell<Option<Connection>>,
    /// 第一次加解密时从钥匙串取一次，之后只在本进程私有内存里。
    cipher: RefCell<Option<Aes256Gcm>>,
    #[cfg(all(target_os = "macos", feature = "system-keyring"))]
    access: std::cell::Cell<KeyAccess>,
}

pub(crate) fn key_unavailable() -> HostError {
    HostError::new(
        "STORAGE_ENCRYPTION_UNAVAILABLE",
        "The Host could not obtain a storage key, so nothing was written in the clear.",
    )
}

#[cfg(feature = "system-keyring")]
fn decode_key(text: String) -> Result<Aes256Gcm, HostError> {
    let text = Zeroizing::new(text);
    let key = Zeroizing::new(
        BASE64
            .decode(text.as_str())
            .map_err(|_| key_unavailable())?,
    );
    Aes256Gcm::new_from_slice(&key).map_err(|_| key_unavailable())
}

/// No database or store mutex is held across the OS prompt. Only an earlier
/// refusal on this Host's existing key can arm this path. Never mint here.
#[cfg(all(target_os = "macos", feature = "system-keyring"))]
pub(crate) fn request_access(
    host: &std::sync::Mutex<Storage>,
    read: impl FnOnce(&str, &str) -> Result<String, keyring::Error>,
) -> Result<(), HostError> {
    let lock = || host.lock().map_err(|_| key_unavailable());
    let (service, key_id) = {
        let store = lock()?;
        if store.cipher.borrow().is_some() {
            return Ok(());
        }
        if !store.access_required() {
            return Err(key_unavailable());
        }
        store.access.set(KeyAccess::Requesting);
        (store.service.clone(), store.key_id.clone())
    };
    let result = read(&service, &key_id);
    let store = lock()?;
    store.access.set(KeyAccess::Denied);
    let cipher = decode_key(result.map_err(|error| store.key_error(error))?)?;
    *store.cipher.borrow_mut() = Some(cipher);
    store.access.set(KeyAccess::Normal);
    Ok(())
}

#[cfg(feature = "device-vault")]
impl Storage {
    pub(crate) fn with_device(root: PathBuf, vault: std::sync::Arc<crate::device::Vault>) -> Self {
        Self {
            root,
            vault,
            connection: RefCell::new(None),
            cipher: RefCell::new(None),
        }
    }
    fn load_cipher(&self) -> Result<Aes256Gcm, HostError> {
        self.vault.records().map_err(|_| key_unavailable())
    }
}

#[cfg(feature = "system-keyring")]
impl Storage {
    /// 装配用：按受信任的 App identifier 隔离钥匙串服务名与密钥条目名（`V-P0-04`）。
    pub(crate) fn open_scoped(root: PathBuf, service: String, key_id: String) -> Self {
        Self::in_keychain(root, service, key_id)
    }

    #[cfg(test)]
    pub(crate) fn new(root: PathBuf, service: &str) -> Self {
        Self::in_keychain(root, service.to_owned(), KEY_ID.to_string())
    }

    /// 换一个钥匙串条目名，并且**只落在测试服务名下**。只给测试用：每次跑用
    /// 一个新名字，条目由本次进程亲手建、亲手读，macOS 就不会弹访问授权框。
    #[cfg(feature = "testing")]
    #[doc(hidden)]
    pub fn with_key_id(root: PathBuf, key_id: impl Into<String>) -> Self {
        Self::in_keychain(root, TEST_SERVICE.to_owned(), key_id.into())
    }

    /// 测试专用：按 App identifier 构造落在测试前缀下的隔离存储实例。
    #[cfg(feature = "testing")]
    #[doc(hidden)]
    pub fn for_test_app(root: PathBuf, app_identifier: &str) -> Self {
        Self::in_keychain(
            root,
            scoped_service(TEST_SERVICE, app_identifier),
            scoped_key_id(app_identifier),
        )
    }

    fn in_keychain(root: PathBuf, service: String, key_id: String) -> Self {
        Self {
            root,
            service,
            key_id,
            lock_base: std::env::temp_dir(),
            connection: RefCell::new(None),
            cipher: RefCell::new(None),
            #[cfg(all(target_os = "macos", feature = "system-keyring"))]
            access: std::cell::Cell::new(KeyAccess::Normal),
        }
    }

    /// Put the key-mint lock directory under `base` instead of the temp directory. **Tests only.**
    #[cfg(feature = "testing")]
    #[doc(hidden)]
    pub fn with_key_lock_base(mut self, base: PathBuf) -> Self {
        self.lock_base = base;
        self
    }

    /// 删掉本实例用的钥匙串条目。测试收尾用，别在生产里叫。
    #[cfg(feature = "testing")]
    #[doc(hidden)]
    pub fn forget_key(&self) {
        if let Ok(entry) = keyring::Entry::new(&self.service, &self.key_id) {
            let _ = entry.delete_credential();
        }
        self.cipher.borrow_mut().take();
    }

    #[cfg(all(target_os = "macos", feature = "system-keyring"))]
    pub(crate) fn access_required(&self) -> bool {
        self.access.get() == KeyAccess::Denied
    }

    fn key_error(&self, error: keyring::Error) -> HostError {
        #[cfg(all(target_os = "macos", feature = "system-keyring"))]
        if crate::keychain::access_denied(&error) {
            self.access.set(KeyAccess::Denied);
            return key_unavailable().with_detail(prologue_host_contract::HostErrorDetail {
                storage_key_access_denied: true,
                ..Default::default()
            });
        }
        if let keyring::Error::BadEncoding(mut bytes) = error {
            bytes.zeroize();
        }
        key_unavailable()
    }

    fn load_cipher(&self) -> Result<Aes256Gcm, HostError> {
        #[cfg(all(target_os = "macos", feature = "system-keyring"))]
        if self.access.get() == KeyAccess::Requesting {
            return Err(key_unavailable());
        }
        let entry = crate::keychain::Entry::new(&self.service, &self.key_id)
            .map_err(|_| key_unavailable())?;
        match entry.get_password() {
            Ok(text) => return decode_key(text),
            Err(keyring::Error::NoEntry) => {}
            Err(error) => return Err(self.key_error(error)),
        }
        // Losing access to a known key must never switch this store to a new key.
        #[cfg(all(target_os = "macos", feature = "system-keyring"))]
        if self.access_required() {
            return Err(key_unavailable());
        }
        // Two processes must not mint and overwrite each other's key.
        let _minting = KeyMintLock::acquire(&self.lock_base, &self.key_id)?;
        match entry.get_password() {
            Ok(text) => decode_key(text),
            Err(keyring::Error::NoEntry) => {
                let mut minted = Aes256Gcm::generate_key(OsRng);
                let cipher = Aes256Gcm::new(&minted);
                let encoded = Zeroizing::new(BASE64.encode(minted.as_slice()));
                minted.as_mut_slice().zeroize();
                entry
                    .set_password(&encoded)
                    .map_err(|_| key_unavailable())?;
                Ok(cipher)
            }
            Err(error) => Err(self.key_error(error)),
        }
    }
}
impl Storage {
    /// The storage key never crosses IPC. A failed read is retriable, never cached as a key.
    fn with_cipher<T>(&self, work: impl FnOnce(&Aes256Gcm) -> T) -> Result<T, HostError> {
        let mut held = self.cipher.borrow_mut();
        if held.is_none() {
            let cipher = self.load_cipher()?;
            #[cfg(all(target_os = "macos", feature = "system-keyring"))]
            self.access.set(KeyAccess::Normal);
            *held = Some(cipher);
        }
        Ok(work(held.as_ref().ok_or_else(key_unavailable)?))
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
        let conn = held.as_ref().ok_or_else(reconcile)?;
        let _active = ActiveConnection::enter(conn);
        work(conn)
    }

    fn open(&self) -> Result<Connection, HostError> {
        fs::create_dir_all(&self.root).map_err(io_error)?;
        let unopenable = |error: rusqlite::Error| sqlite_failure(error, Phase::Open);
        let conn = Connection::open(self.root.join("records.sqlite")).map_err(unopenable)?;
        let _active = ActiveConnection::enter(&conn);
        conn.busy_timeout(BUSY_TIMEOUT).map_err(unopenable)?;
        // Switching a fresh file to WAL and creating the table can meet another opener doing the same; SQLite
        // reports that lock-order clash at once instead of waiting, so wait it out here (bounded by the lock wait).
        until_unlocked(|| {
            conn.execute_batch(&format!(
                "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA journal_size_limit={JOURNAL_SIZE_LIMIT}; {RECORDS_TABLE};"
            ))
        })
        .map_err(unopenable)?;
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
        let mut written = self.commit_batch(vec![StorageBatchItem {
            kind: kind.into(),
            id: id.into(),
            expected_version,
            metadata,
            secure_body,
            batch_action: None,
        }])?;
        written.pop().ok_or_else(reconcile)
    }

    fn seal(
        &self,
        kind: &str,
        id: &str,
        version: u64,
        mut plain: Vec<u8>,
    ) -> Result<SecureBody, HostError> {
        let nonce = Aes256Gcm::generate_nonce(OsRng);
        let aad = record_aad(kind, id, version);
        let sealed = self.with_cipher(|cipher| {
            cipher.encrypt(
                &nonce,
                Payload {
                    msg: plain.as_slice(),
                    aad: aad.as_slice(),
                },
            )
        });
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
        items: Vec<StorageBatchItem>,
    ) -> Result<Vec<StorageRecord>, HostError> {
        let mut seen = std::collections::HashSet::new();
        let mut planned = Vec::with_capacity(items.len());
        for StorageBatchItem {
            kind,
            id,
            expected_version: expected,
            metadata,
            secure_body: secure,
            batch_action,
        } in items
        {
            let (kind, id) = (safe_segment(&kind, "kind")?, safe_segment(&id, "id")?);
            if !seen.insert((kind.clone(), id.clone())) {
                return Err(HostError::new(
                    "STORAGE_CONFLICT",
                    "A storage batch cannot write the same record twice.",
                ));
            }
            planned.push((kind, id, expected, metadata, secure, batch_action));
        }
        // Fetch (or mint) the key before taking the write lock: a keychain prompt must not hold every writer up.
        if planned
            .iter()
            .any(|(_, _, _, _, secure, check)| check.is_none() && secure.is_some())
        {
            self.with_cipher(|_| ())?;
        }
        self.transaction(|tx| {
            let mut written = Vec::with_capacity(planned.len());
            for (kind, id, expected, metadata, secure, batch_action) in planned {
                // A damaged row has no readable version; like a missing one it is replaced by a write expecting 0.
                let existing = held_in(tx, &kind, &id)?;
                if let Some(action) = batch_action {
                    if let Held::Readable(one) = existing
                        && one.version == expected
                        && !one.tombstoned
                    {
                        if matches!(action, StorageBatchAction::Discard) {
                            discard_in(tx, &kind, &id)?;
                        }
                        written.push(Self::record(&kind, &id, &one));
                        continue;
                    }
                    return Err(HostError::new(
                        "STORAGE_CONFLICT",
                        "A required record is missing or has changed.",
                    ));
                }
                let held = match existing {
                    Held::Readable(one) => one.version,
                    Held::Missing | Held::Damaged => 0,
                };
                if held != expected {
                    return Err(HostError::new(
                        "STORAGE_CONFLICT",
                        format!("This record is at version {held}, not the expected {expected}."),
                    ));
                }
                let next_version = expected + 1;
                // 加密在提交路径里，不是可选装饰：这一步失败就整批失败。
                let secure = secure
                    .map(|plain| self.seal(&kind, &id, next_version, plain))
                    .transpose()?;
                let envelope = StoredEnvelope {
                    version: next_version,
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
            discard_in(tx, &kind, &id)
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
        self.transaction(|tx| discard_in(tx, &kind, &id))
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
            .with_detail(prologue_host_contract::HostErrorDetail {
                body_rejected: true,
                ..Default::default()
            })
        };
        let iv = BASE64.decode(secure.iv).map_err(|_| failed())?;
        if iv.len() != 12 {
            return Err(failed());
        }
        let body = BASE64.decode(secure.body).map_err(|_| failed())?;
        let aad = record_aad(&kind, &id, envelope.version);
        // 认证标签对不上就是内容被改过、行被调包或密钥不对。不返回半截数据。
        self.with_cipher(|cipher| {
            cipher.decrypt(
                Nonce::from_slice(&iv),
                Payload {
                    msg: body.as_slice(),
                    aad: aad.as_slice(),
                },
            )
        })?
        .map_err(|_| failed())
    }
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
/// shared by every store root, so the lock is too: `<temp dir>/prologue-<uid>/keychain-<key id>.lock` on Unix and
/// `%TEMP%\prologue\keychain-<key id>.lock` (already per user) on Windows. The OS releases it when the process exits,
/// so a crash never leaves a lock behind. On Unix the directory must be the user's own and private (0700); a lock
/// another process holds longer than the lock wait fails the mint instead of waiting forever.
#[cfg(feature = "system-keyring")]
struct KeyMintLock(#[allow(dead_code)] fs::File);

#[cfg(feature = "system-keyring")]
fn key_lock_error(message: &'static str) -> HostError {
    HostError::new("STORAGE_ENCRYPTION_UNAVAILABLE", message)
}

#[cfg(feature = "system-keyring")]
impl KeyMintLock {
    fn acquire(base: &std::path::Path, key_id: &str) -> Result<Self, HostError> {
        let dir = Self::private_dir(base)?;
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
        let mut options = fs::OpenOptions::new();
        options.create(true).truncate(false).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
        }
        let file = options
            .open(dir.join(format!("keychain-{name}.lock")))
            .map_err(|_| {
                key_lock_error(
                    "The Host could not open its per-user key lock, so nothing was written in the clear.",
                )
            })?;
        let deadline = std::time::Instant::now() + BUSY_TIMEOUT;
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(Self(file)),
                Err(fs::TryLockError::WouldBlock) if std::time::Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(fs::TryLockError::WouldBlock) => {
                    return Err(key_lock_error(
                        "The per-user key lock is held by another process; nothing was written. Retry.",
                    ));
                }
                Err(fs::TryLockError::Error(_)) => {
                    return Err(key_lock_error(
                        "The Host could not take its per-user key lock, so nothing was written in the clear.",
                    ));
                }
            }
        }
    }

    #[cfg(unix)]
    fn private_dir(base: &std::path::Path) -> Result<PathBuf, HostError> {
        use std::os::unix::fs::{DirBuilderExt, MetadataExt};
        // SAFETY: geteuid has no preconditions.
        let uid = unsafe { libc::geteuid() };
        let dir = base.join(format!("prologue-{uid}"));
        match fs::DirBuilder::new().mode(0o700).create(&dir) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => {
                return Err(key_lock_error(
                    "The Host could not create its per-user key lock directory, so nothing was written in the clear.",
                ));
            }
        }
        let held = fs::symlink_metadata(&dir).map_err(|_| {
            key_lock_error("The Host could not inspect its per-user key lock directory.")
        })?;
        if !held.file_type().is_dir() || held.uid() != uid || held.mode() & 0o777 != 0o700 {
            return Err(key_lock_error(
                "The per-user key lock directory (prologue-<uid> in the temp directory) is not a private directory owned by this user; remove it and retry.",
            ));
        }
        Ok(dir)
    }

    #[cfg(not(unix))]
    fn private_dir(base: &std::path::Path) -> Result<PathBuf, HostError> {
        let dir = base.join("prologue");
        fs::create_dir_all(&dir).map_err(|_| {
            key_lock_error(
                "The Host could not create its per-user key lock directory, so nothing was written in the clear.",
            )
        })?;
        Ok(dir)
    }
}

#[cfg(all(test, target_os = "macos"))]
mod access_tests {
    use super::*;
    use security_framework::base::Error;
    use std::sync::Mutex;

    fn denied(code: i32) -> keyring::Error {
        keyring::Error::PlatformFailure(Box::new(Error::from_code(code)))
    }

    #[test]
    fn storage_access_cancellation_and_recovery_keep_the_same_encrypted_record() {
        let root = tempfile::tempdir().unwrap();
        let app = format!("test.{}", uuid::Uuid::new_v4());
        let open = || Storage::for_test_app(root.path().to_owned(), &app);
        struct Cleanup(Storage);
        impl Drop for Cleanup {
            fn drop(&mut self) {
                self.0.forget_key();
            }
        }
        let _cleanup = Cleanup(open());
        let write = |store: &Storage, version, bytes: &[u8]| {
            store
                .commit(
                    "notes",
                    "one",
                    version,
                    serde_json::json!({}),
                    Some(bytes.to_vec()),
                )
                .unwrap()
        };
        write(&open(), 0, b"first");
        let host = Mutex::new(open());
        let never = |_: &str, _: &str| -> Result<String, keyring::Error> {
            panic!("unexpected authorization")
        };
        assert!(request_access(&host, never).is_err());
        {
            let store = host.lock().unwrap();
            let outage = store.key_error(denied(-25291));
            assert!(!outage.detail().storage_key_access_denied);
        }
        assert!(request_access(&host, never).is_err());
        let issue = host.lock().unwrap().key_error(denied(-25308));
        assert!(issue.detail().storage_key_access_denied);
        assert!(!issue.detail().body_rejected);
        let cancelled = request_access(&host, |_, _| Err(denied(-128))).unwrap_err();
        assert!(cancelled.detail().storage_key_access_denied);
        assert!(request_access(&host, |_, _| Ok("invalid".into())).is_err());
        assert!(host.lock().unwrap().cipher.borrow().is_none());
        request_access(&host, |service, id| {
            // A prompt must not hold the storage mutex, block metadata, or take input from JS.
            assert!(request_access(&host, never).is_err());
            let store = host.try_lock().unwrap();
            assert_eq!(store.get("notes", "one").unwrap().unwrap().version, 1);
            assert_eq!(service, scoped_service(TEST_SERVICE, &app));
            assert_eq!(id, scoped_key_id(&app));
            keyring::Entry::new(service, id)?.get_password()
        })
        .unwrap();
        request_access(&host, never).unwrap();
        let store = host.into_inner().unwrap();
        assert_eq!(store.read_secure("notes", "one").unwrap(), b"first");
        write(&store, 1, b"second");
        drop(store);
        assert_eq!(open().read_secure("notes", "one").unwrap(), b"second");
    }

    #[test]
    fn storage_access_never_mints_a_missing_key_after_denial() {
        let root = tempfile::tempdir().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let store = Storage::with_key_id(root.path().to_owned(), id.clone());
        store.key_error(denied(-25293));
        let host = Mutex::new(store);
        assert!(request_access(&host, |_, _| Err(keyring::Error::NoEntry)).is_err());
        let store = host.lock().unwrap();
        assert!(
            store
                .commit("notes", "a", 0, serde_json::json!({}), Some(vec![1]))
                .is_err()
        );
        assert!(store.get("notes", "a").unwrap().is_none());
        let item = keyring::Entry::new(TEST_SERVICE, &id).unwrap();
        assert!(matches!(item.get_password(), Err(keyring::Error::NoEntry)));
    }
}
