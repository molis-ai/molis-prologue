//! 凭证的钥匙串往返。
//!
//! **从 `#[tauri::command]` 里抽出来，是为了它能被测。** 锁在命令里的
//! 逻辑只有真的跑起桌面 App 才验得到，而钥匙串这条路和 Node 的密钥
//! 文件是两条独立实现——没有证据的那一条迟早各说各话。
//!
//! 串行化的锁由调用方给：命令层拿 `HostState` 那把，测试自己给一把。

use std::sync::Mutex;

use uuid::Uuid;

use zeroize::Zeroize;

use crate::{CredentialDestruction, CredentialSnapshot, ExactRef, HostError};

/// 产品凭据所在的钥匙串服务名。本 crate 的单元测试编出来的是测试名，
/// 所以单元测试写的真钥匙串条目不会和产品条目混在一起。
#[cfg(not(test))]
pub(crate) const SERVICE: &str = "prologue.credential";
#[cfg(test)]
pub(crate) const SERVICE: &str = TEST_SERVICE;

/// 测试写真钥匙串时的服务名，一眼看得出是测试。**不是配置项**：产品
/// 服务名没有入口可改，测试名只在单元测试和 [`test_keychain`] 里用。
const TEST_SERVICE: &str = "prologue.test.credential";

pub(crate) fn credential_write(
    label: String,
    secret: Vec<u8>,
    lock: &Mutex<()>,
) -> Result<CredentialSnapshot, HostError> {
    write_in(SERVICE, label, secret, lock)
}

pub(crate) fn credential_replace(
    credential_ref: ExactRef,
    secret: Vec<u8>,
    expected_version: Option<u64>,
    lock: &Mutex<()>,
) -> Result<CredentialSnapshot, HostError> {
    replace_in(SERVICE, credential_ref, secret, expected_version, lock)
}

pub(crate) fn credential_delete(
    credential_ref: ExactRef,
    lock: &Mutex<()>,
) -> Result<CredentialDestruction, HostError> {
    delete_in(SERVICE, credential_ref, lock)
}

/// 集成测试经 `testing` 用的入口：同一套实现，只落在测试服务名下。
/// 产品服务名不从这里经过。
pub mod test_keychain {
    use std::sync::Mutex;

    use crate::{CredentialDestruction, CredentialSnapshot, ExactRef, HostError};

    pub fn credential_write(
        label: String,
        secret: Vec<u8>,
        lock: &Mutex<()>,
    ) -> Result<CredentialSnapshot, HostError> {
        super::write_in(super::TEST_SERVICE, label, secret, lock)
    }

    pub fn credential_replace(
        credential_ref: ExactRef,
        secret: Vec<u8>,
        expected_version: Option<u64>,
        lock: &Mutex<()>,
    ) -> Result<CredentialSnapshot, HostError> {
        super::replace_in(
            super::TEST_SERVICE,
            credential_ref,
            secret,
            expected_version,
            lock,
        )
    }

    pub fn credential_delete(
        credential_ref: ExactRef,
        lock: &Mutex<()>,
    ) -> Result<CredentialDestruction, HostError> {
        super::delete_in(super::TEST_SERVICE, credential_ref, lock)
    }
}

fn write_in(
    service: &str,
    label: String,
    secret: Vec<u8>,
    lock: &Mutex<()>,
) -> Result<CredentialSnapshot, HostError> {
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

    let mut secret = secret;
    let result = (|| {
        let key = std::str::from_utf8(&secret)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Secret must be UTF-8."))?;
        let id = format!("cred-{}", Uuid::new_v4());
        let entry = keyring::Entry::new(service, &id)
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
    })();
    secret.zeroize();
    result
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

/// 编码后写进钥匙串；编码出来的那份带明文，写完（成不成都）就清。
fn store(entry: &keyring::Entry, version: u64, label: &str, key: &str) -> Result<(), HostError> {
    let mut encoded = encode_secret(version, label, key)?;
    let written = entry.set_password(&encoded);
    encoded.zeroize();
    written.map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Could not store credential."))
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

/// 网络注入走这里：钥匙串里是 `<版本> <标签>\n<明文>`，解码后才是头要用的密钥。
///
/// crate 内部窄口，不进公开命令或 testing 导出。存储原文用后清掉；
/// 解码结果交给调用方，调用方用完同样清。不是这一格式的条目读失败。
pub(crate) fn read_secret(id: &str) -> Result<String, HostError> {
    let entry = keyring::Entry::new(SERVICE, id)
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Keyring is unavailable."))?;
    let mut stored = entry
        .get_password()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Credential is not available."))?;
    let secret = decode_secret(&stored).map(|read| read.secret.to_owned());
    stored.zeroize();
    secret.ok_or_else(|| HostError::new("MODEL_NETWORK_FAILED", "Credential is unreadable."))
}

/// 读出这一把现在的版本；读不到（不存在或格式不对）就是 0。
pub(crate) fn current_version(id: &str) -> u64 {
    match keyring::Entry::new(SERVICE, id) {
        Ok(entry) => match entry.get_password() {
            Ok(mut stored) => {
                let version = decode_secret(&stored).map_or(0, |read| read.version);
                stored.zeroize();
                version
            }
            Err(_) => 0,
        },
        Err(_) => 0,
    }
}

fn replace_in(
    service: &str,
    credential_ref: ExactRef,
    secret: Vec<u8>,
    expected_version: Option<u64>,
    lock: &Mutex<()>,
) -> Result<CredentialSnapshot, HostError> {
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

    let mut secret = secret;
    let result = (|| {
        let entry = keyring::Entry::new(service, &credential_ref.id)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
        let mut stored = entry
            .get_password()
            .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "Unknown credential."))?;
        // 只留版本和标签；存储原文里是旧密钥，用完就清。
        let read = decode_secret(&stored).map(|read| (read.version, read.label));
        stored.zeroize();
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
            return Ok(CredentialSnapshot {
                credential_ref: credential_ref.clone(),
                label,
                state: "missing".to_string(),
                version: next,
            });
        }
        store(&entry, next, &label, key)?;
        Ok(CredentialSnapshot {
            credential_ref: credential_ref.clone(),
            label,
            state: "ready".to_string(),
            version: next,
        })
    })();
    secret.zeroize();
    result
}

fn delete_in(
    service: &str,
    credential_ref: ExactRef,
    lock: &Mutex<()>,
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
    let entry = keyring::Entry::new(service, &credential_ref.id)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
    match entry.delete_credential() {
        // 本来就没有也算毁了——目标状态是「材料不在」，那已经成立。
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(CredentialDestruction {
            credential_ref,
            destroyed: true,
        }),
        Err(_) => Err(HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "Could not destroy the key material.",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::{Stored, decode_secret, encode_secret};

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
}
