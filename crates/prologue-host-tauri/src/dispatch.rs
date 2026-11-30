//! 派出权威：**「这一笔到底派出去没有」只能由这一侧回答。**
//!
//! 栅栏和回执都落在本机存储上，所以 WebView 重载、进程重启之后按指纹
//! 还问得出来。JavaScript 侧的计数器不算——那是那个进程的记忆。
//!
//! 收口只认「已知没发生」的断言（还停在 `unknown` 的一笔手里没有回执可对）。
//! **证明无效就还是 `unknown`**，继续对账，不许自动重做。

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::HostError;
use crate::storage::Storage;

/// 存这一笔用的种类名。和别的记录分开，生命周期也不一样。
const KIND: &str = "dispatch";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DispatchPermit {
    pub id: String,
    pub fingerprint: String,
    pub expires_at_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DispatchReceipt {
    pub fingerprint: String,
    /// `not-dispatched` / `dispatched` / `unknown`。
    pub state: String,
    pub receipt_id: Option<String>,
    pub ok: Option<bool>,
}

/// 收口用的证明。**别的形状都无效。**
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum DispatchProof {
    HostReceipt {
        #[serde(rename = "receiptId")]
        receipt_id: String,
    },
    /// 已知没发生：收成失败。理由可省，由 App 担保，只收口、不再做。
    KnownNotHappened {
        #[serde(default)]
        why: Option<String>,
    },
    /// 人确认那一笔已经发生：收成成功，没有回执 id。由 App 担保，只收口、不再做。
    PersonConfirmedHappened {
        #[serde(default)]
        why: Option<String>,
    },
}

/// 落盘的栅栏记录。**不落单调钟**（`HP-20`）：单调钟只在这一个进程里有意义，重启之后是另一条
/// 时间线；许可上的 `expires_at_ms` 只给开闸前的调用方看，收口不再按它拒。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    state: String,
    permit_id: String,
    policy_receipt: String,
    receipt_id: Option<String>,
    ok: Option<bool>,
}

/// 指纹**不是**合法的存储 id。
///
/// 它是一串任意内容，里面有 `@` `:` `{` `"`——直接当 key 会被段校验拒掉。
/// 摘要要**稳定**：重启之后同一笔指纹得摘出同一个 id，否则栅栏就断了。
fn dispatch_id(fingerprint: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(fingerprint.as_bytes());
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn read(store: &Storage, fingerprint: &str) -> Result<Option<(u64, Row)>, HostError> {
    match store.get(KIND, &dispatch_id(fingerprint))? {
        None => Ok(None),
        Some(record) => serde_json::from_value(record.metadata)
            .map(|row| Some((record.version, row)))
            .map_err(|_| {
                HostError::new(
                    "HOST_RESPONSE_INVALID",
                    "Stored dispatch row was malformed.",
                )
            }),
    }
}

fn write(
    store: &Storage,
    fingerprint: &str,
    expected_version: u64,
    row: &Row,
) -> Result<(), HostError> {
    let id = dispatch_id(fingerprint);
    let metadata = serde_json::to_value(row).map_err(|_| {
        HostError::new(
            "HOST_RESPONSE_INVALID",
            "Could not serialize the dispatch row.",
        )
    })?;
    store.commit(KIND, &id, expected_version, metadata, None)?;
    Ok(())
}

/// 开一笔。**外部副作用为零。** 同一指纹第二次来就拒。
pub fn open(
    store: &Storage,
    fingerprint: &str,
    policy_receipt: &str,
    ttl_ms: f64,
    now_ms: f64,
    next_id: u64,
) -> Result<DispatchPermit, HostError> {
    if let Some((_, held)) = read(store, fingerprint)? {
        // 栅栏：不管上一次是成了还是未知，第二次一律拒。
        return Err(HostError::new(
            "EFFECT_ALREADY_DISPATCHED",
            format!(
                "That effect fingerprint already passed the dispatch fence ({}).",
                held.state
            ),
        ));
    }
    let permit = DispatchPermit {
        id: format!("dispatch-{next_id}-{}", uuid::Uuid::new_v4().simple()),
        fingerprint: fingerprint.to_string(),
        expires_at_ms: now_ms + ttl_ms,
    };
    write(
        store,
        fingerprint,
        0,
        &Row {
            // 开着但还没回执 —— **就是 `unknown`**。崩在这儿正是要答的那种情况。
            state: "unknown".to_string(),
            permit_id: permit.id.clone(),
            policy_receipt: policy_receipt.to_string(),
            receipt_id: None,
            ok: None,
        },
    )
    .map_err(|error| {
        if error.code() == "STORAGE_CONFLICT" {
            HostError::new(
                "EFFECT_ALREADY_DISPATCHED",
                "That effect fingerprint already passed the dispatch fence concurrently.",
            )
        } else {
            error
        }
    })?;
    Ok(permit)
}

/// 做完了。成功失败都留下可寻址回执。
pub fn close(
    store: &Storage,
    permit: &DispatchPermit,
    ok: bool,
    next_id: u64,
) -> Result<DispatchReceipt, HostError> {
    let (version, held) = read(store, &permit.fingerprint)?.ok_or_else(|| {
        HostError::new(
            "CREDENTIAL_USE_TOKEN_SPENT",
            "That dispatch permit is not open.",
        )
    })?;
    // **一次性：用掉就没了。** 收过口的不许再被同一张许可改写。
    if held.permit_id != permit.id || held.state != "unknown" {
        return Err(HostError::new(
            "CREDENTIAL_USE_TOKEN_SPENT",
            "That dispatch permit is not the open one for this fingerprint.",
        ));
    }
    // **收口不看过期。** 工具跑得比许可的 `ttl_ms` 久是常事；原来在这里拒，做完的一笔
    // 永远卡在 `unknown`，只能去对账（`HP-20`）。
    let receipt_id = format!("receipt-{next_id}-{}", uuid::Uuid::new_v4().simple());
    write(
        store,
        &permit.fingerprint,
        version,
        &Row {
            state: "dispatched".to_string(),
            receipt_id: Some(receipt_id.clone()),
            ok: Some(ok),
            ..held
        },
    )?;
    Ok(DispatchReceipt {
        fingerprint: permit.fingerprint.clone(),
        state: "dispatched".to_string(),
        receipt_id: Some(receipt_id),
        ok: Some(ok),
    })
}

/// 按指纹问。**重启后也答得出三态之一。**
pub fn inspect(store: &Storage, fingerprint: &str) -> Result<DispatchReceipt, HostError> {
    match read(store, fingerprint)? {
        // 压根没这一笔的记录 —— **确定没上路**。
        None => Ok(DispatchReceipt {
            fingerprint: fingerprint.to_string(),
            state: "not-dispatched".to_string(),
            receipt_id: None,
            ok: None,
        }),
        Some((_, held)) => Ok(DispatchReceipt {
            fingerprint: fingerprint.to_string(),
            state: held.state,
            receipt_id: held.receipt_id,
            ok: held.ok,
        }),
    }
}

/// 把 `unknown` 收成成功或失败。**证明无效就还是 `unknown`。**
pub fn settle(
    store: &Storage,
    fingerprint: &str,
    proof: &DispatchProof,
) -> Result<DispatchReceipt, HostError> {
    let (version, held) = match read(store, fingerprint)? {
        None => return inspect(store, fingerprint),
        Some(held) => held,
    };
    if held.state != "unknown" {
        // 已经收过口了，不重收。
        return inspect(store, fingerprint);
    }
    let unresolved = DispatchReceipt {
        fingerprint: fingerprint.to_string(),
        state: "unknown".to_string(),
        receipt_id: held.receipt_id.clone(),
        ok: None,
    };
    match proof {
        // 回执只在 `close` 时发，而 `close` 同时把状态写成 `dispatched`——还停在 `unknown`
        // 的这一笔手里没有回执可对，这份证明在这里永远无效。
        DispatchProof::HostReceipt { .. } => Ok(unresolved),
        DispatchProof::PersonConfirmedHappened { .. } => {
            write(
                store,
                fingerprint,
                version,
                &Row {
                    state: "dispatched".to_string(),
                    receipt_id: None,
                    ok: Some(true),
                    ..held
                },
            )?;
            Ok(DispatchReceipt {
                fingerprint: fingerprint.to_string(),
                state: "dispatched".to_string(),
                receipt_id: None,
                ok: Some(true),
            })
        }
        DispatchProof::KnownNotHappened { .. } => {
            write(
                store,
                fingerprint,
                version,
                &Row {
                    state: "not-dispatched".to_string(),
                    receipt_id: None,
                    ok: Some(false),
                    ..held
                },
            )?;
            Ok(DispatchReceipt {
                fingerprint: fingerprint.to_string(),
                state: "not-dispatched".to_string(),
                receipt_id: None,
                ok: Some(false),
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{DispatchProof, inspect, open, settle};
    use crate::storage::Storage;

    /// A fresh store under the temp directory. Dispatch rows are metadata only, so the keychain is never touched.
    fn store(name: &str) -> (Storage, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "prologue-dispatch-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).expect("temp dir");
        (Storage::new(dir.clone(), crate::storage::TEST_SERVICE), dir)
    }

    #[test]
    fn person_confirmation_settles_an_unknown_dispatch_as_done_without_a_receipt() {
        let (store, dir) = store("person");
        open(&store, "fp-person", "policy-1", 60_000.0, 0.0, 1).expect("open");
        assert_eq!(
            inspect(&store, "fp-person").expect("inspect").state,
            "unknown"
        );
        let settled = settle(
            &store,
            "fp-person",
            &DispatchProof::PersonConfirmedHappened { why: None },
        )
        .expect("settle");
        assert_eq!(settled.state, "dispatched");
        assert_eq!(settled.ok, Some(true));
        assert_eq!(settled.receipt_id, None);
        // It stays settled: a second proof does not reopen or flip it.
        let again = settle(
            &store,
            "fp-person",
            &DispatchProof::KnownNotHappened {
                why: Some("late".to_string()),
            },
        )
        .expect("settle again");
        assert_eq!(again.state, "dispatched");
        assert_eq!(again.ok, Some(true));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn person_confirmed_proof_reads_with_or_without_a_reason() {
        let bare: DispatchProof =
            serde_json::from_str(r#"{"kind":"person-confirmed-happened"}"#).expect("bare proof");
        assert!(matches!(
            bare,
            DispatchProof::PersonConfirmedHappened { why: None }
        ));
        let explained: DispatchProof = serde_json::from_str(
            r#"{"kind":"person-confirmed-happened","why":"saw the mail go out"}"#,
        )
        .expect("proof with a reason");
        assert!(matches!(
            explained,
            DispatchProof::PersonConfirmedHappened { why: Some(_) }
        ));
    }

    #[test]
    fn known_not_happened_proof_reads_with_or_without_a_reason() {
        let bare: DispatchProof =
            serde_json::from_str(r#"{"kind":"known-not-happened"}"#).expect("bare proof");
        assert!(matches!(
            bare,
            DispatchProof::KnownNotHappened { why: None }
        ));
        let explained: DispatchProof = serde_json::from_str(
            r#"{"kind":"known-not-happened","why":"the file still holds the old bytes"}"#,
        )
        .expect("proof with a reason");
        assert!(matches!(
            explained,
            DispatchProof::KnownNotHappened { why: Some(_) }
        ));
    }
}
