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

use crate::{CredentialDestruction, CredentialSnapshot, ExactRef, HostError, KEYRING_SERVICE};

pub fn credential_write(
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
        let entry = keyring::Entry::new(KEYRING_SERVICE, &id)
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

        entry
            .set_password(&encode_secret(1, &label, key)?)
            .map_err(|_| {
                HostError::new("CREDENTIAL_WRITE_FAILED", "Could not store credential.")
            })?;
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
/// 标签按 JSON 字符串写，换行被转义，所以首行只会是头。认不出的头当第一版、
/// 无标签；只有版本的旧头（`<版本>\n<明文>`）读成无标签。
fn encode_secret(version: u64, label: &str, key: &str) -> Result<String, HostError> {
    let label = serde_json::to_string(label)
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Label is not storable."))?;
    Ok(format!("{version} {label}\n{key}"))
}

struct Stored<'a> {
    version: u64,
    label: String,
    secret: &'a str,
}

fn decode_secret(stored: &str) -> Stored<'_> {
    let unknown = || Stored {
        version: 1,
        label: String::new(),
        secret: stored,
    };
    let Some((head, secret)) = stored.split_once('\n') else {
        return unknown();
    };
    let (version, label) = match head.split_once(' ') {
        Some((version, label)) => match serde_json::from_str::<String>(label) {
            Ok(label) => (version, label),
            Err(_) => return unknown(),
        },
        None => (head, String::new()),
    };
    match version.parse::<u64>() {
        Ok(version) => Stored {
            version,
            label,
            secret,
        },
        Err(_) => unknown(),
    }
}

/// 网络注入走这里：钥匙串里是 `<版本>\n<明文>`，解码后才是头要用的密钥。
///
/// crate 内部窄口，不进公开命令或 testing 导出。存储原文用后清掉；
/// 解码结果交给调用方，调用方用完同样清。既有无版本条目仍按
/// `decode_secret` 原语义，不改密钥内容。
pub(crate) fn read_secret(id: &str) -> Result<String, HostError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, id)
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Keyring is unavailable."))?;
    let mut stored = entry
        .get_password()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Credential is not available."))?;
    let secret = decode_secret(&stored).secret.to_owned();
    stored.zeroize();
    Ok(secret)
}

/// 读出这一把现在的版本；读不到就是 0（不存在）。
pub fn current_version(id: &str) -> u64 {
    match keyring::Entry::new(KEYRING_SERVICE, id) {
        Ok(entry) => match entry.get_password() {
            Ok(stored) => decode_secret(&stored).version,
            Err(_) => 0,
        },
        Err(_) => 0,
    }
}

pub fn credential_replace(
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
        let entry = keyring::Entry::new(KEYRING_SERVICE, &credential_ref.id)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
        let mut stored = entry
            .get_password()
            .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "Unknown credential."))?;
        // 只留版本和标签；存储原文里是旧密钥，用完就清。
        let Stored { version, label, .. } = decode_secret(&stored);
        stored.zeroize();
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
        let next = version + 1;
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
        entry
            .set_password(&encode_secret(next, &label, key)?)
            .map_err(|_| {
                HostError::new("CREDENTIAL_WRITE_FAILED", "Could not store credential.")
            })?;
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

pub fn credential_delete(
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
    let entry = keyring::Entry::new(KEYRING_SERVICE, &credential_ref.id)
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
    use super::{decode_secret, encode_secret};

    /// 不碰钥匙串也要证明：标签读得回来，且不会和明文串位。
    #[test]
    fn the_stored_header_round_trips_the_label_without_touching_the_secret() {
        let stored = encode_secret(4, "a \"key\"\nwith lines", "sk-x\ny z").expect("encode");
        let read = decode_secret(&stored);
        assert_eq!(read.version, 4);
        assert_eq!(read.label, "a \"key\"\nwith lines");
        assert_eq!(read.secret, "sk-x\ny z");
    }

    #[test]
    fn a_version_only_header_reads_as_unlabelled_and_an_unknown_one_as_the_first_version() {
        let old = decode_secret("3\nsk-old");
        assert_eq!(
            (old.version, old.label.as_str(), old.secret),
            (3, "", "sk-old")
        );
        let bare = decode_secret("sk-bare");
        assert_eq!(
            (bare.version, bare.label.as_str(), bare.secret),
            (1, "", "sk-bare")
        );
        let odd = decode_secret("x y\nsk-odd");
        assert_eq!(
            (odd.version, odd.label.as_str(), odd.secret),
            (1, "", "x y\nsk-odd")
        );
    }
}
