//! 凭证的钥匙串往返。
//!
//! **从 `#[tauri::command]` 里抽出来，是为了它能被测。** 锁在命令里的
//! 逻辑只有真的跑起桌面 App 才验得到，而钥匙串这条路和 Node 的密钥
//! 文件是两条独立实现——没有证据的那一条迟早各说各话。
//!
//! 串行化的锁由调用方给：命令层拿 `HostState` 那把，测试自己给一把。
//!
//! 钥匙串服务名由装配时定（`HostState` 带着），这里每个入口都收它。
//! 只有两个取值，都是常量：产品名和测试名。**不是配置项**——产品
//! 装配（`init*`）只用产品名，测试名只经 `testing` 和单元测试用。

use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Mutex;

use uuid::Uuid;

use zeroize::{Zeroize, Zeroizing};

use crate::{CredentialDestruction, CredentialSnapshot, ExactRef, HostError};

/// 产品凭据所在的钥匙串服务名。
pub(crate) const SERVICE: &str = "prologue.credential";

/// 测试写真钥匙串时的服务名，一眼看得出是测试，不和产品条目混在一起。
#[cfg(any(test, feature = "testing"))]
pub(crate) const TEST_SERVICE: &str = "prologue.test.credential";

/// 按受信任的 Tauri App `identifier` 派生独立钥匙串服务名，隔离同一台机器上不同消费 App 的凭据（`V-P0-04`）。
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

/// 判断一把凭据标签是否属于 MCP 通道（`HS-20` 通道隔离，与 Node 侧 `isMcpCredentialLabel` 同口径）。
pub(crate) fn is_mcp_credential_label(label: &str) -> bool {
    let lower = label.trim().to_ascii_lowercase();
    lower == "mcp"
        || lower.starts_with("mcp:")
        || lower.starts_with("mcp-")
        || lower.starts_with("mcp/")
        || lower.starts_with("mcp_")
}

/// 集成测试经 `testing` 用的入口：同一套实现，只落在测试服务名下。
/// 产品服务名不从这里经过。
#[cfg(feature = "testing")]
pub mod test_keychain {
    use std::sync::Mutex;

    use crate::{CredentialDestruction, CredentialSnapshot, ExactRef, HostError};

    pub fn credential_write(
        label: String,
        secret: Vec<u8>,
        lock: &Mutex<()>,
    ) -> Result<CredentialSnapshot, HostError> {
        super::credential_write(super::TEST_SERVICE, label, secret, lock, None)
    }

    pub fn credential_replace(
        credential_ref: ExactRef,
        secret: Vec<u8>,
        expected_version: Option<u64>,
        lock: &Mutex<()>,
    ) -> Result<CredentialSnapshot, HostError> {
        super::credential_replace(
            super::TEST_SERVICE,
            credential_ref,
            secret,
            expected_version,
            lock,
            None,
        )
    }

    pub fn credential_delete(
        credential_ref: ExactRef,
        lock: &Mutex<()>,
    ) -> Result<CredentialDestruction, HostError> {
        super::credential_delete(super::TEST_SERVICE, credential_ref, lock, None)
    }
}

// 索引只登记本 Host 生成的随机 id。标签与版本始终以钥匙串内的同一份值为准。
fn index_error() -> HostError {
    HostError::new("STORAGE_UNAVAILABLE", "Credential metadata is unavailable.")
}

fn open_index(path: &Path) -> Result<rusqlite::Connection, HostError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| index_error())?;
    }
    let db = rusqlite::Connection::open(path).map_err(|_| index_error())?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|_| index_error())?;
    let _ = db.pragma_update(None, "journal_mode", "WAL");
    db.execute_batch("CREATE TABLE IF NOT EXISTS credentials (service TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(service, id))")
        .map_err(|_| index_error())?;
    Ok(db)
}

fn forget_in_index(path: &Path, service: &str, id: &str) -> Result<(), HostError> {
    open_index(path)?
        .execute(
            "DELETE FROM credentials WHERE service = ? AND id = ?",
            [service, id],
        )
        .map_err(|_| index_error())?;
    Ok(())
}

pub(crate) fn credential_list(
    path: &Path,
    service: &str,
    lock: &Mutex<()>,
) -> Result<Vec<CredentialSnapshot>, HostError> {
    let _serial = lock.lock().map_err(|_| index_error())?;
    let db = open_index(path)?;
    let mut query = db
        .prepare("SELECT id FROM credentials WHERE service = ? ORDER BY rowid")
        .map_err(|_| index_error())?;
    let ids = query
        .query_map([service], |row| row.get::<_, String>(0))
        .map_err(|_| index_error())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| index_error())?;
    Ok(read_indexed(ids, |id| {
        crate::keychain::Entry::new(service, id)?.get_password()
    }))
}

fn read_indexed(
    ids: Vec<String>,
    read: impl Fn(&str) -> Result<String, keyring::Error>,
) -> Vec<CredentialSnapshot> {
    let mut snapshots = Vec::with_capacity(ids.len());
    for id in ids {
        let (state, label, version) = match read(&id) {
            Ok(raw) => {
                let stored = Zeroizing::new(raw);
                let Some(item) = decode_secret(&stored) else {
                    // 和 inspect 一致，跳过无法解析的记录。
                    continue;
                };
                ("ready", item.label, item.version)
            }
            // 已删除或登记后写入中断。不能在枚举时清理，另一个实例可能仍在写入。
            Err(keyring::Error::NoEntry) => continue,
            // 索引只有 id。无法核实标签和版本时保留引用，继续检查下一条。
            Err(error) => {
                // 编码错误携带原始字节，同成功读取的内容一样清零。
                if let keyring::Error::BadEncoding(mut bytes) = error {
                    bytes.zeroize();
                }
                ("unavailable", String::new(), 0)
            }
        };
        snapshots.push(CredentialSnapshot {
            credential_ref: ExactRef {
                kind: "credential".into(),
                id,
                revision: 1,
            },
            label,
            version,
            state: state.into(),
        });
    }
    snapshots
}

pub(crate) fn credential_write(
    service: &str,
    label: String,
    secret: impl Into<Zeroizing<Vec<u8>>>,
    lock: &Mutex<()>,
    index: Option<&Path>,
) -> Result<CredentialSnapshot, HostError> {
    // 入口即交由 Zeroizing 托管：无论参数校验失败、锁中毒还是写钥匙串失败，离开作用域都自动清零。
    let secret = secret.into();
    if label.is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Credential label is required.",
        ));
    }
    // 同一密钥的刷新串行。轮换中正在飞的请求已经拿着自己的许可，
    // 不会串用新旧两把钥匙。
    let _serial = lock
        .lock()
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Host state is poisoned."))?;

    let key = std::str::from_utf8(&secret)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Secret must be UTF-8."))?;
    let id = format!("cred-{}", Uuid::new_v4());
    let entry = crate::keychain::Entry::new(service, &id)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;

    /*
     * 空字节在**写新的**这条路上是错误。
     *
     * 上一版当成「清除」：它 mint 一个全新的 id、给那个新 id 建条目、
     * 删掉它，然后回 `missing`——**原来那把钥匙一点没动**。
     * 清除必须说清清哪一把，所以归 `credential_replace`。
     */
    if key.is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "An empty secret cannot create a credential; clear an existing one with credential_replace.",
        ));
    }

    // 先登记，写入成功后即使进程在回执前中断也找得到。登记失败不写秘密。
    if let Some(path) = index {
        open_index(path)?
            .execute(
                "INSERT INTO credentials(service, id) VALUES (?, ?)",
                [service, &id],
            )
            .map_err(|_| index_error())?;
    }
    store(&entry, 1, &label, key)?;
    Ok(CredentialSnapshot {
        credential_ref: ExactRef {
            kind: "credential".to_string(),
            id,
            revision: 1,
        },
        label,
        state: "ready".to_string(),
        version: 1,
    })
}

/// 钥匙串里存的是 `<版本> <标签 JSON>\n<明文>`。
///
/// 版本必须和秘密**存在一起**：放进程内存里的话重启就没了，而 CAS 替换
/// 恰恰是在多个进程 / 多次启动之间才有意义。标签同理：替换和清除要原样
/// 交回写入时的标签（和 Node Host 一致），而钥匙串之外没有别处记它。
/// 标签按 JSON 字符串写，换行被转义，所以首行只会是头。
///
/// 只认这一种格式。别的样子（没有头、只有版本、头读不出）一律读失败，
/// 不把整段原文当密钥交出去；上游没有更早格式的数据要读回。
fn encode_secret(version: u64, label: &str, key: &str) -> Result<String, HostError> {
    let label = serde_json::to_string(label)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Label is not storable."))?;
    Ok(format!("{version} {label}\n{key}"))
}

/// 编码后写进钥匙串；编码出来的那份带明文，写完（成不成都）随 Drop 清零。
fn store(entry: &keyring::Entry, version: u64, label: &str, key: &str) -> Result<(), HostError> {
    let encoded = Zeroizing::new(encode_secret(version, label, key)?);
    entry
        .set_password(&encoded)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Could not store credential."))
}

struct Stored<'a> {
    version: u64,
    label: String,
    secret: &'a str,
}

/// 不是 `<版本> <标签 JSON>\n<明文>` 就回 `None`，调用方按读失败处理。
fn decode_secret(stored: &str) -> Option<Stored<'_>> {
    let (head, secret) = stored.split_once('\n')?;
    let (version, label) = head.split_once(' ')?;
    // `parse::<u64>` 收 `+3`；格式只写纯数字，别的样子不认。
    if version.is_empty() || !version.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    Some(Stored {
        version: version.parse().ok()?,
        label: serde_json::from_str(label).ok()?,
        secret,
    })
}

/// 网络注入走这里：钥匙串里是 `<版本> <标签>\n<明文>`，解码后返回 `(label, secret)` 供通道隔离校验与头注入。
///
/// crate 内部窄口，不进公开命令或 testing 导出。存储原文和解码结果均由 `Zeroizing`
/// 持有，离开作用域或取消/出错时自动清零。不是这一格式的条目读失败。
pub(crate) fn read_secret_with_label(
    service: &str,
    id: &str,
) -> Result<(String, Zeroizing<String>), HostError> {
    let entry = crate::keychain::Entry::new(service, id)
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Keyring is unavailable."))?;
    let stored = Zeroizing::new(
        entry
            .get_password()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Credential is not available."))?,
    );
    decode_secret(&stored)
        .map(|read| (read.label, Zeroizing::new(read.secret.to_owned())))
        .ok_or_else(|| HostError::new("MODEL_NETWORK_FAILED", "Credential is unreadable."))
}

#[cfg(test)]
pub(crate) fn read_secret(service: &str, id: &str) -> Result<Zeroizing<String>, HostError> {
    read_secret_with_label(service, id).map(|(_, secret)| secret)
}

/// 查状态和版本，只读一次，不交出明文；读出的原文在每条路上用完即清。
///
/// - 钥匙串本身开不出来：`unavailable`，不是 `missing`。两者对 App 的意思
///   不同——`missing` 该让用户重填，`unavailable` 不该。
/// - 条目不在，或在但不是当前格式（出网也读不出它）：`missing`，版本 0。
pub(crate) fn inspect(service: &str, id: &str) -> (&'static str, u64) {
    let Ok(entry) = crate::keychain::Entry::new(service, id) else {
        return ("unavailable", 0);
    };
    match entry.get_password() {
        Ok(stored) => {
            let stored = Zeroizing::new(stored);
            let version = decode_secret(&stored).map(|read| read.version);
            match version {
                Some(version) => ("ready", version),
                None => ("missing", 0),
            }
        }
        Err(keyring::Error::NoEntry) => ("missing", 0),
        Err(_) => ("unavailable", 0),
    }
}

pub(crate) fn credential_replace(
    service: &str,
    credential_ref: ExactRef,
    secret: impl Into<Zeroizing<Vec<u8>>>,
    expected_version: Option<u64>,
    lock: &Mutex<()>,
    index: Option<&Path>,
) -> Result<CredentialSnapshot, HostError> {
    let secret = secret.into();
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    // 单飞：同一把钥匙的替换串行。轮换中正在飞的请求握着自己那张许可，
    // 不会串用新旧两把。
    let _serial = lock
        .lock()
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Host state is poisoned."))?;

    let entry = crate::keychain::Entry::new(service, &credential_ref.id)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
    let stored = Zeroizing::new(
        entry
            .get_password()
            .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "Unknown credential."))?,
    );
    // 只留版本和标签；存储原文里是旧密钥，随 Drop 立刻清零。
    let read = decode_secret(&stored).map(|read| (read.version, read.label));
    drop(stored);
    let (version, label) = read.ok_or_else(|| {
        HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "Stored credential is unreadable.",
        )
    })?;
    if let Some(expected) = expected_version
        && expected != version
    {
        // CAS 对不上：**一个字节都不换**。
        return Err(HostError::new(
            "STORAGE_CONFLICT",
            format!("That credential moved on: expected version {expected}, found {version}."),
        ));
    }
    let key = std::str::from_utf8(&secret)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Secret must be UTF-8."))?;
    let next = version.checked_add(1).ok_or_else(|| {
        HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "Credential version cannot advance.",
        )
    })?;
    if key.is_empty() {
        // 空字节就是清除**这一把**。引用还在，状态变 missing。
        entry.delete_credential().map_err(|_| {
            HostError::new("CREDENTIAL_WRITE_FAILED", "Could not clear credential.")
        })?;
        if let Some(path) = index {
            forget_in_index(path, service, &credential_ref.id)?;
        }
        return Ok(CredentialSnapshot {
            credential_ref,
            label,
            state: "missing".to_string(),
            version: next,
        });
    }
    store(&entry, next, &label, key)?;
    Ok(CredentialSnapshot {
        credential_ref,
        label,
        state: "ready".to_string(),
        version: next,
    })
}

pub(crate) fn credential_delete(
    service: &str,
    credential_ref: ExactRef,
    lock: &Mutex<()>,
    index: Option<&Path>,
) -> Result<CredentialDestruction, HostError> {
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    let _serial = lock
        .lock()
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Host state is poisoned."))?;
    let entry = crate::keychain::Entry::new(service, &credential_ref.id)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
    match entry.delete_credential() {
        // 本来就没有也算毁了——目标状态是「材料不在」，那已经成立。
        Ok(()) | Err(keyring::Error::NoEntry) => {
            if let Some(path) = index {
                forget_in_index(path, service, &credential_ref.id)?;
            }
            Ok(CredentialDestruction {
                credential_ref,
                destroyed: true,
            })
        }
        Err(_) => Err(HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "Could not destroy the key material.",
        )),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use uuid::Uuid;

    use super::{Stored, TEST_SERVICE, credential_write, decode_secret, encode_secret, inspect};

    #[test]
    fn credential_list_isolates_denied_entries_and_skips_missing_ones() {
        let denied = || {
            keyring::Error::NoStorageAccess(
                std::io::Error::from(std::io::ErrorKind::PermissionDenied).into(),
            )
        };
        let ids = ["denied", "missing", "available"].map(String::from);
        let rows = super::read_indexed(ids.into(), |id| match id {
            "denied" => Err(denied()),
            "missing" => Err(keyring::Error::NoEntry),
            _ => Ok(encode_secret(2, "verified", "fixture").unwrap()),
        });
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].credential_ref.id, "denied");
        assert_eq!(rows[0].state, "unavailable");
        assert!(rows[0].label.is_empty());
        assert_eq!(rows[0].version, 0);
        assert_eq!(rows[1].label, "verified");
        assert_eq!(rows[1].state, "ready");
        assert_eq!(rows[1].version, 2);

        let blocked = super::read_indexed(vec!["a".into(), "b".into()], |_| Err(denied()));
        assert_eq!(blocked.len(), 2);
        assert!(blocked.iter().all(|item| item.state == "unavailable"));
    }

    fn read(stored: &str) -> (u64, String, &str) {
        let Stored {
            version,
            label,
            secret,
        } = decode_secret(stored).expect("readable");
        (version, label, secret)
    }

    /// 不碰钥匙串也要证明：标签读得回来，且不会和明文串位。
    #[test]
    fn the_stored_header_round_trips_the_label_without_touching_the_secret() {
        let stored = encode_secret(4, "a \"key\"\nwith lines", "sk-x\ny z").expect("encode");
        assert_eq!(
            read(&stored),
            (4, "a \"key\"\nwith lines".to_string(), "sk-x\ny z")
        );
    }

    /// 只认当前格式：裸密钥、只有版本的头、认不出的头都读失败，不当密钥交出去。
    #[test]
    fn anything_but_the_current_format_fails_instead_of_leaking_the_blob() {
        for stored in [
            "sk-bare",
            "3\nsk-version-only",
            "x y\nsk-odd",
            "+3 \"k\"\nsk-signed",
            " \"k\"\nsk-no-version",
            "2 not-json\nsk-broken",
            "2 \"unterminated\nsk-broken",
            "99999999999999999999 \"k\"\nsk-broken",
        ] {
            assert!(decode_secret(stored).is_none(), "读成了密钥：{stored:?}");
        }
    }

    /// 这个测试在真钥匙串（测试服务名）里放下的条目；drop 时删掉，断言失败也删。
    struct Planted(String);

    impl Drop for Planted {
        fn drop(&mut self) {
            if let Ok(entry) = keyring::Entry::new(TEST_SERVICE, &self.0) {
                let _ = entry.delete_credential();
            }
        }
    }

    /// 查状态：当前格式报 `ready` 和版本；格式不对（出网也读不出）报 `missing`，
    /// 让 App 请用户重填；不在也是 `missing`。真钥匙串，不跳过。
    #[test]
    fn inspect_reports_an_unreadable_entry_as_missing_not_ready() {
        let lock = Mutex::new(());
        let written = credential_write(
            TEST_SERVICE,
            "inspect".to_string(),
            b"sk-inspect".to_vec(),
            &lock,
            None,
        )
        .expect("真实钥匙串写入");
        let _written = Planted(written.credential_ref.id.clone());
        assert_eq!(
            inspect(TEST_SERVICE, &written.credential_ref.id),
            ("ready", 1)
        );

        let bare = Planted(format!("cred-{}", Uuid::new_v4()));
        keyring::Entry::new(TEST_SERVICE, &bare.0)
            .and_then(|entry| entry.set_password("sk-bare-no-header"))
            .expect("真实钥匙串写入");
        assert_eq!(inspect(TEST_SERVICE, &bare.0), ("missing", 0));

        let absent = format!("cred-{}", Uuid::new_v4());
        assert_eq!(inspect(TEST_SERVICE, &absent), ("missing", 0));
    }

    #[test]
    fn credential_list_recovers_an_unreadable_item_without_changing_its_neighbors() {
        let temp = tempfile::tempdir().unwrap();
        let index = temp.path().join("credential-index.sqlite");
        let lock = Mutex::new(());
        let write = |label: &str| {
            let item = credential_write(
                TEST_SERVICE,
                label.into(),
                b"fixture".to_vec(),
                &lock,
                Some(&index),
            )
            .unwrap();
            Planted(item.credential_ref.id)
        };
        let first = write("first");
        let middle = write("middle");
        let last = write("last");
        let entry = keyring::Entry::new(TEST_SERVICE, &middle.0).unwrap();
        // 在测试服务中让 get_password 真正失败，不触碰用户授权设置。
        entry.set_secret(&[0xff]).unwrap();
        let list = || super::credential_list(&index, TEST_SERVICE, &lock).unwrap();
        let rows = list();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].credential_ref.id, first.0);
        assert_eq!(rows[0].label, "first");
        assert_eq!(rows[1].credential_ref.id, middle.0);
        assert_eq!(rows[1].state, "unavailable");
        assert!(rows[1].label.is_empty());
        assert_eq!(rows[1].version, 0);
        assert_eq!(rows[2].credential_ref.id, last.0);
        assert_eq!(rows[2].state, "ready");
        assert_eq!(rows[2].label, "last");

        super::store(&entry, 2, "middle", "fixture").unwrap();
        let restored = list();
        assert_eq!(restored.len(), 3);
        assert_eq!(restored[1].credential_ref.id, middle.0);
        assert_eq!(restored[1].state, "ready");
        assert_eq!(restored[1].label, "middle");
        assert_eq!(restored[1].version, 2);
    }

    #[test]
    fn credential_list_propagates_index_failure() {
        let directory = tempfile::tempdir().unwrap();
        let error =
            super::credential_list(directory.path(), TEST_SERVICE, &Mutex::new(())).unwrap_err();
        assert_eq!(error.code(), "STORAGE_UNAVAILABLE");
    }

    #[test]
    fn credential_list_isolates_corrupt_entry_and_delete_updates_index_under_lock() {
        let temp = tempfile::tempdir().unwrap();
        let index = temp.path().join("credential-index.sqlite");
        let lock = Mutex::new(());
        let good = credential_write(
            TEST_SERVICE,
            "valid".to_string(),
            b"sk-valid".to_vec(),
            &lock,
            Some(&index),
        )
        .expect("真实钥匙串写入");
        let _good = Planted(good.credential_ref.id.clone());

        let corrupt_id = format!("cred-{}", Uuid::new_v4());
        let _corrupt = Planted(corrupt_id.clone());
        keyring::Entry::new(TEST_SERVICE, &corrupt_id)
            .and_then(|entry| entry.set_password("not-a-valid-header"))
            .expect("真实钥匙串写入");
        super::open_index(&index)
            .unwrap()
            .execute(
                "INSERT INTO credentials(service, id) VALUES (?, ?)",
                [TEST_SERVICE, corrupt_id.as_str()],
            )
            .unwrap();

        let listed = super::credential_list(&index, TEST_SERVICE, &lock).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].credential_ref.id, good.credential_ref.id);

        super::credential_delete(
            TEST_SERVICE,
            good.credential_ref.clone(),
            &lock,
            Some(&index),
        )
        .unwrap();
        let after = super::credential_list(&index, TEST_SERVICE, &lock).unwrap();
        assert!(after.is_empty());
    }
}
