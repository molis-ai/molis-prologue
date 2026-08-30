use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    model_network_dispatch::{
        bind_prepared_authority, claim_dispatch, inspect_authority_binding, inspect_dispatch,
        inspect_legacy_dispatch, mark_dispatch_active, mark_dispatch_known_not_dispatched,
        promote_dispatch_ambiguous, promote_dispatch_ambiguous_in, settle_dispatch_terminal,
        AuthorityBindingLookup, DispatchAuthorityLookup, DispatchClaim, DispatchClaimReceipt,
        DispatchPromote, DispatchTransition, PreparedAuthorityBinding,
    },
    secure_content::{authorize, create_with, SecureAuthorize, SecureCreate, SecureMaterial},
    SqliteStore, StorageError,
};
use rusqlite::OptionalExtension;
use serde_json::Value;

const FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-02/model-network-dispatch-promote-v1.json"
);
const DISPATCH_INSPECTION_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json"
);
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_ADAPTER: &str = include_str!("../../../packages/sdk/src/host/tauri/adapter.ts");
const HOST_BRIDGE: &str = include_str!("../../../packages/sdk/src/host/tauri/bridge.ts");
const HOST_MODEL_NETWORK: &str =
    include_str!("../../../packages/sdk/src/model/adapters/tauri-model-network.ts");
const HOST_LIB: &str = include_str!("../../prologue-host-tauri/src/lib.rs");
const HOST_MODEL_NETWORK_RS: &str = include_str!("../../prologue-host-tauri/src/model_network.rs");

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const REQUEST: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const AAD: &str = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const DIGEST: &str = "sha256:2222222222222222222222222222222222222222222222222222222222222222";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item02-025-{label}-{}-{sequence}.sqlite3",
        std::process::id()
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(path.with_extension("sqlite3-wal"));
    let _ = fs::remove_file(path.with_extension("sqlite3-shm"));
    let _ = fs::remove_file(PathBuf::from(format!("{}-wal", path.display())));
    let _ = fs::remove_file(PathBuf::from(format!("{}-shm", path.display())));
}

fn fixture() -> Value {
    let value: Value = serde_json::from_str(FIXTURE).expect("fixture json");
    assert_eq!(
        object_keys(&value),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-02-020")
    );
    assert_eq!(value.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("plaintext"));
    assert!(!FIXTURE.contains("authorization"));
    assert!(!FIXTURE.contains("https://"));
    value
}

fn dispatch_inspection_fixture() -> Value {
    let value: Value =
        serde_json::from_str(DISPATCH_INSPECTION_FIXTURE).expect("dispatch inspection fixture json");
    assert_eq!(
        value.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-092-DISPATCH-INSPECTION")
    );
    value
}

#[test]
fn dispatch_inspection_fixture_cases_drive_real_storage_actions() {
    let fixture = dispatch_inspection_fixture();
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("declarative cases");
    let mut consumed = 0usize;
    for case in cases.iter().filter(|case| case.get("lane").and_then(Value::as_str) == Some("storage")) {
        consumed += 1;
        let setup = case.get("setup").expect("setup");
        let action = case.get("action").expect("action");
        let expected = case.get("expected").expect("expected");
        let action_kind = text(action, "kind");
        let attempt_id = text(setup, "attemptId");
        let attempt_revision = revision_field(setup, "attemptRevision");
        let runtime_instance = text(setup, "runtimeInstance");
        let host_epoch = text(setup, "hostEpoch");
        let binding_id = format!("m2authority.{:064x}", consumed + 10);
        let fingerprint = format!("sha256:{:064x}", consumed + 20);
        let path = temp_database(action_kind);
        let authority_digest;
        {
            let store = SqliteStore::open(&path).expect("fixture store");
            let bound = bind_prepared_authority(
                &store,
                PreparedAuthorityBinding {
                    owner_digest: OWNER,
                    runtime_instance,
                    attempt_id,
                    attempt_revision,
                    dispatch_fingerprint: &fingerprint,
                    original_effect_id: "effect-fixture",
                    original_effect_revision: 1,
                    dispatch_fence_id: "fence-fixture",
                    dispatch_fence_revision: 1,
                    authority_binding_id: &binding_id,
                    authority_binding_revision: 1,
                    sandbox_lease_id: "lease-fixture",
                    sandbox_lease_revision: 1,
                    policy_receipt_id: "policy-fixture",
                    policy_receipt_revision: 1,
                    host_instance_epoch: host_epoch,
                    now_ms: 1,
                },
            )
            .expect("fixture bind");
            authority_digest = bound.authority_binding_digest.clone();
            if action_kind == "bind_inspect" {
                let inspected = inspect_authority_binding(
                    &store,
                    AuthorityBindingLookup {
                        owner_digest: OWNER,
                        authority_binding_id: &binding_id,
                        authority_binding_revision: 1,
                    },
                )
                .expect("fixture binding inspection");
                assert_eq!(inspected.phase, text(expected, "phase"));
                assert_eq!(inspected.store_revision, revision_field(expected, "storeRevision"));
            } else if action_kind == "active_restart" {
                plant_m2_token(&store, "secret-fixture", "token-fixture");
                claim_dispatch(
                    &store,
                    DispatchClaim {
                        owner_digest: OWNER,
                        runtime_instance,
                        attempt_id,
                        attempt_revision,
                        dispatch_fingerprint: &fingerprint,
                    },
                )
                .expect("fixture claim");
                promote_dispatch_ambiguous(
                    &store,
                    DispatchPromote {
                        owner_digest: OWNER,
                        runtime_instance,
                        attempt_id,
                        attempt_revision,
                        dispatch_fingerprint: &fingerprint,
                        token_ref: "token-fixture",
                        request_digest: REQUEST,
                        now_monotonic_ms: 2,
                    },
                )
                .expect("fixture promote");
                mark_dispatch_active(
                    &store,
                    DispatchTransition {
                        owner_digest: OWNER,
                        original_runtime_instance: runtime_instance,
                        authority_binding_id: &binding_id,
                        authority_binding_revision: 1,
                        authority_binding_digest: &authority_digest,
                        expected_state_revision: 3,
                        current_host_instance_epoch: host_epoch,
                        now_ms: 3,
                    },
                )
                .expect("fixture active");
            } else {
                panic!("unsupported storage fixture action: {action_kind}");
            }
        }
        if action_kind == "active_restart" {
            let reopened = SqliteStore::open(&path).expect("fixture reopen");
            let inspected = inspect_dispatch(
                &reopened,
                DispatchAuthorityLookup {
                    owner_digest: OWNER,
                    authority_binding_id: &binding_id,
                    authority_binding_revision: 1,
                    authority_binding_digest: &authority_digest,
                    current_host_instance_epoch: "epoch-b",
                },
            )
            .expect("fixture restart inspection");
            assert_eq!(inspected.status, text(expected, "status"));
            assert_eq!(inspected.reason_code, Some(text(expected, "reasonCode")));
            assert_eq!(inspected.store_revision, revision_field(expected, "storeRevision"));
        }
        remove_store(&path);
    }
    assert_eq!(consumed, 2, "every storage action row must be consumed");
}

fn object_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn revision_field(value: &Value, key: &str) -> u32 {
    value
        .get(key)
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .unwrap_or(0)
}

fn u64_field(value: &Value, key: &str) -> u64 {
    value
        .get(key)
        .and_then(Value::as_u64)
        .unwrap_or_else(|| panic!("{key}"))
}

fn request_digest<'a>(value: &'a Value) -> &'a str {
    match value.get("requestDigest").and_then(Value::as_str) {
        Some(digest) => digest,
        None => REQUEST,
    }
}

fn claim_input<'a>(value: &'a Value) -> DispatchClaim<'a> {
    DispatchClaim {
        owner_digest: OWNER,
        runtime_instance: text(value, "runtimeInstance"),
        attempt_id: text(value, "attemptId"),
        attempt_revision: revision_field(value, "attemptRevision"),
        dispatch_fingerprint: text(value, "dispatchFingerprint"),
    }
}

fn promote_input<'a>(value: &'a Value) -> DispatchPromote<'a> {
    DispatchPromote {
        owner_digest: OWNER,
        runtime_instance: text(value, "runtimeInstance"),
        attempt_id: text(value, "attemptId"),
        attempt_revision: revision_field(value, "attemptRevision"),
        dispatch_fingerprint: text(value, "dispatchFingerprint"),
        token_ref: text(value, "tokenRef"),
        request_digest: request_digest(value),
        now_monotonic_ms: value
            .get("nowMonotonicMs")
            .and_then(Value::as_u64)
            .unwrap_or(0),
    }
}

fn material() -> SecureMaterial {
    SecureMaterial {
        ciphertext: None,
        ciphertext_nonce: None,
        wrapped_key: vec![7; 32],
        wrapped_key_nonce: vec![8; 12],
    }
}

fn plant_token(store: &SqliteStore, setup: &Value) {
    let ref_id = text(setup, "refId");
    let token_ref = text(setup, "tokenRef");
    if ref_id.is_empty() || token_ref.is_empty() {
        return;
    }
    create_with(
        store,
        SecureCreate {
            owner_digest: OWNER,
            operation: "provision",
            idempotency_key: ref_id,
            fingerprint: DIGEST,
            ref_id,
            content_kind: "key-scope",
            aad_digest: AAD,
            digest: DIGEST,
        },
        || Ok(material()),
    )
    .expect("create");
    authorize(
        store,
        SecureAuthorize {
            owner_digest: OWNER,
            ref_id,
            revision: 1,
            token_ref,
            purpose: "provider_auth",
            request_digest: REQUEST,
            expires_at_monotonic_ms: u64_field(setup, "expiresAtMonotonicMs"),
        },
    )
    .expect("authorize");
}

fn plant_claimed(store: &SqliteStore, setup: &Value) {
    if text(setup, "attemptId").is_empty() {
        return;
    }
    let receipt = claim_dispatch(store, claim_input(setup)).expect("claim");
    assert_eq!(receipt.status, "claimed");
}

fn plant_m2_token(store: &SqliteStore, ref_id: &str, token_ref: &str) {
    create_with(
        store,
        SecureCreate {
            owner_digest: OWNER,
            operation: "provision",
            idempotency_key: ref_id,
            fingerprint: DIGEST,
            ref_id,
            content_kind: "key-scope",
            aad_digest: AAD,
            digest: DIGEST,
        },
        || Ok(material()),
    )
    .expect("create token source");
    authorize(
        store,
        SecureAuthorize {
            owner_digest: OWNER,
            ref_id,
            revision: 1,
            token_ref,
            purpose: "provider_auth",
            request_digest: REQUEST,
            expires_at_monotonic_ms: 100,
        },
    )
    .expect("authorize token");
}

fn consumed_of(path: &PathBuf, token_ref: &str) -> Option<i64> {
    let connection = rusqlite::Connection::open(path).expect("consumed connection");
    connection
        .query_row(
            "SELECT consumed FROM secure_use_tokens WHERE token_ref = ?1",
            [token_ref],
            |row| row.get(0),
        )
        .optional()
        .expect("consumed")
}

fn stored_row(
    path: &PathBuf,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Option<(String, String)> {
    let connection = rusqlite::Connection::open(path).expect("row connection");
    connection
        .query_row(
            "SELECT dispatch_fingerprint, status FROM model_network_dispatch_claims
             WHERE owner_digest = ?1 AND runtime_instance = ?2 AND attempt_id = ?3 AND attempt_revision = ?4",
            rusqlite::params![OWNER, runtime_instance, attempt_id, i64::from(attempt_revision)],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .expect("row")
}

fn assert_receipt(receipt: &DispatchClaimReceipt, expected: &Value) {
    assert_eq!(
        receipt.status,
        expected.get("status").and_then(Value::as_str).unwrap()
    );
    assert_eq!(
        receipt.attempt_id,
        expected.get("attemptId").and_then(Value::as_str).unwrap()
    );
    assert_eq!(
        receipt.attempt_revision,
        expected
            .get("attemptRevision")
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok())
            .unwrap()
    );
    assert_eq!(
        receipt.dispatch_fingerprint,
        expected
            .get("dispatchFingerprint")
            .and_then(Value::as_str)
            .unwrap()
    );
}

fn assert_topology() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    assert!(!COMMAND_NAMES.contains(&"model_network_dispatch_v1"));
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| name.contains("promote_dispatch")));
    for source in [
        HOST_CONTRACT,
        HOST_TAURI,
        HOST_ADAPTER,
        HOST_BRIDGE,
        HOST_MODEL_NETWORK,
        HOST_LIB,
    ] {
        assert!(!source.contains("promoteDispatch"));
        assert!(!source.contains("promote_dispatch_ambiguous"));
    }
    assert!(!HOST_LIB.contains("promote_dispatch_ambiguous"));
    assert!(!HOST_MODEL_NETWORK_RS.contains("dispatching_ambiguous"));
    assert!(HOST_LIB.contains("generate_handler!"));
}

#[test]
fn fx_item_02_020_promote_dispatch_ambiguous() {
    let root = fixture();
    assert_topology();
    let cases = root.get("cases").and_then(Value::as_array).expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "promote-ok",
            "promote-replay",
            "promote-missing-claim",
            "promote-conflict",
            "promote-bad-token",
            "promote-reopen",
            "promote-rollback",
            "promote-invalid",
            "claim-after-ambiguous",
            "inspect-claimed",
        ]
    );

    for case in cases {
        let id = text(case, "id");
        let operation = text(case, "operation");
        let expected = case.get("expected").expect("expected");
        match operation {
            "promote" => run_once(case, expected),
            "promote-twice" => run_twice(case, expected),
            "promote-missing" => run_missing(case, expected),
            "promote-conflict" => run_conflict(case, expected),
            "promote-bad-token" => run_bad_token(case, expected),
            "promote-reopen" => run_reopen(case, expected),
            "rollback" => run_rollback(case, expected),
            "promote-invalid" => run_invalid(case, expected),
            "claim-after-ambiguous" => run_claim_after(case, expected),
            "inspect-claimed" => run_inspect_claimed(case, expected),
            other => panic!("unknown operation {other} in {id}"),
        }
    }
}

#[test]
fn m2_durable_authority_binding_uses_one_row_across_restart_and_terminal_states() {
    const BINDING: &str =
        "m2authority.0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const FINGERPRINT: &str =
        "sha256:3333333333333333333333333333333333333333333333333333333333333333";
    let path = temp_database("m2-authority-binding");
    let authority_digest;
    {
        let store = SqliteStore::open(&path).expect("store");
        let prepared = PreparedAuthorityBinding {
            owner_digest: OWNER,
            runtime_instance: "runtime-m2",
            attempt_id: "attempt-m2",
            attempt_revision: 1,
            dispatch_fingerprint: FINGERPRINT,
            original_effect_id: "effect-m2",
            original_effect_revision: 1,
            dispatch_fence_id: "fence-m2",
            dispatch_fence_revision: 7,
            authority_binding_id: BINDING,
            authority_binding_revision: 1,
            sandbox_lease_id: "lease-m2",
            sandbox_lease_revision: 5,
            policy_receipt_id: "policy-m2",
            policy_receipt_revision: 3,
            host_instance_epoch: "epoch-one",
            now_ms: 1,
        };
        let bound = bind_prepared_authority(&store, prepared).expect("bind");
        authority_digest = bound.authority_binding_digest.clone();
        assert_eq!((bound.phase, bound.store_revision), ("bound", 1));
        assert_eq!(
            bind_prepared_authority(&store, prepared).expect("binding replay"),
            bound
        );
        assert_eq!(
            bind_prepared_authority(
                &store,
                PreparedAuthorityBinding {
                    attempt_id: "attempt-foreign",
                    ..prepared
                },
            ),
            Err(StorageError::IdempotencyConflict)
        );
        assert_eq!(
            inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest: OWNER,
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                },
            )
            .expect("binding inspection"),
            bound
        );
        assert_eq!(
            inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest:
                        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                },
            ),
            Err(StorageError::NotFound)
        );

        plant_m2_token(&store, "secret-m2", "token-m2");
        assert_eq!(
            claim_dispatch(
                &store,
                DispatchClaim {
                    owner_digest: OWNER,
                    runtime_instance: "runtime-m2",
                    attempt_id: "attempt-m2",
                    attempt_revision: 1,
                    dispatch_fingerprint: FINGERPRINT,
                },
            )
            .expect("claim")
            .status,
            "claimed"
        );
        assert_eq!(
            inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest: OWNER,
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                },
            )
            .expect("claimed binding")
            .phase,
            "claimed"
        );
        promote_dispatch_ambiguous(
            &store,
            DispatchPromote {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2",
                attempt_id: "attempt-m2",
                attempt_revision: 1,
                dispatch_fingerprint: FINGERPRINT,
                token_ref: "token-m2",
                request_digest: REQUEST,
                now_monotonic_ms: 2,
            },
        )
        .expect("promote");
        let ambiguous = inspect_dispatch(
            &store,
            DispatchAuthorityLookup {
                owner_digest: OWNER,
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                current_host_instance_epoch: "epoch-one",
            },
        )
        .expect("ambiguous inspection");
        assert_eq!(
            (
                ambiguous.status,
                ambiguous.reason_code,
                ambiguous.store_revision
            ),
            ("unknown", Some("DISPATCH_STATE_AMBIGUOUS"), 3)
        );
        let active = mark_dispatch_active(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2",
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                expected_state_revision: 3,
                current_host_instance_epoch: "epoch-one",
                now_ms: 3,
            },
        )
        .expect("active");
        assert_eq!((active.status, active.store_revision), ("active", 4));

        const KNOWN_BINDING: &str =
            "m2authority.1111111111111111111111111111111111111111111111111111111111111111";
        let known_bound = bind_prepared_authority(
            &store,
            PreparedAuthorityBinding {
                authority_binding_id: KNOWN_BINDING,
                attempt_id: "attempt-known",
                ..prepared
            },
        )
        .expect("known-not binding");
        plant_m2_token(&store, "secret-known", "token-known");
        claim_dispatch(
            &store,
            DispatchClaim {
                runtime_instance: "runtime-m2",
                attempt_id: "attempt-known",
                attempt_revision: 1,
                dispatch_fingerprint: FINGERPRINT,
                owner_digest: OWNER,
            },
        )
        .expect("known-not claim");
        promote_dispatch_ambiguous(
            &store,
            DispatchPromote {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2",
                attempt_id: "attempt-known",
                attempt_revision: 1,
                dispatch_fingerprint: FINGERPRINT,
                token_ref: "token-known",
                request_digest: REQUEST,
                now_monotonic_ms: 2,
            },
        )
        .expect("known-not promote");
        let known = mark_dispatch_known_not_dispatched(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2",
                authority_binding_id: KNOWN_BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &known_bound.authority_binding_digest,
                expected_state_revision: 3,
                current_host_instance_epoch: "epoch-one",
                now_ms: 3,
            },
        )
        .expect("known-not transition");
        assert_eq!(
            (known.status, known.store_revision),
            ("known_not_dispatched", 4)
        );
        assert_eq!(
            inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest: OWNER,
                    authority_binding_id: KNOWN_BINDING,
                    authority_binding_revision: 1,
                },
            )
            .expect("known-not binding phase")
            .phase,
            "known_not_dispatched"
        );

        const TERMINAL_BINDING: &str =
            "m2authority.2222222222222222222222222222222222222222222222222222222222222222";
        let terminal_bound = bind_prepared_authority(
            &store,
            PreparedAuthorityBinding {
                authority_binding_id: TERMINAL_BINDING,
                attempt_id: "attempt-terminal",
                ..prepared
            },
        )
        .expect("terminal binding");
        plant_m2_token(&store, "secret-terminal", "token-terminal");
        claim_dispatch(
            &store,
            DispatchClaim {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2",
                attempt_id: "attempt-terminal",
                attempt_revision: 1,
                dispatch_fingerprint: FINGERPRINT,
            },
        )
        .expect("terminal claim");
        promote_dispatch_ambiguous(
            &store,
            DispatchPromote {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2",
                attempt_id: "attempt-terminal",
                attempt_revision: 1,
                dispatch_fingerprint: FINGERPRINT,
                token_ref: "token-terminal",
                request_digest: REQUEST,
                now_monotonic_ms: 2,
            },
        )
        .expect("terminal promote");
        mark_dispatch_active(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2",
                authority_binding_id: TERMINAL_BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &terminal_bound.authority_binding_digest,
                expected_state_revision: 3,
                current_host_instance_epoch: "epoch-one",
                now_ms: 3,
            },
        )
        .expect("terminal active");
        let terminal = settle_dispatch_terminal(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2",
                authority_binding_id: TERMINAL_BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &terminal_bound.authority_binding_digest,
                expected_state_revision: 4,
                current_host_instance_epoch: "epoch-one",
                now_ms: 4,
            },
            "ended",
        )
        .expect("terminal settle");
        assert_eq!(
            (terminal.status, terminal.terminal, terminal.store_revision),
            ("dispatched_terminal", Some("ended"), 5)
        );
        assert_eq!(
            inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest: OWNER,
                    authority_binding_id: TERMINAL_BINDING,
                    authority_binding_revision: 1,
                },
            )
            .expect("terminal binding phase")
            .phase,
            "terminal"
        );
    }
    {
        let reopened = SqliteStore::open(&path).expect("reopen");
        let restarted = inspect_dispatch(
            &reopened,
            DispatchAuthorityLookup {
                owner_digest: OWNER,
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                current_host_instance_epoch: "epoch-two",
            },
        )
        .expect("restart inspection");
        assert_eq!(
            (
                restarted.status,
                restarted.reason_code,
                restarted.store_revision
            ),
            ("unknown", Some("HOST_RESTARTED"), 5)
        );
        assert_eq!(
            inspect_dispatch(
                &reopened,
                DispatchAuthorityLookup {
                    owner_digest: OWNER,
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                    authority_binding_digest: &authority_digest,
                    current_host_instance_epoch: "epoch-three",
                },
            )
            .expect("restart replay")
            .receipt_digest,
            restarted.receipt_digest
        );
        assert_eq!(
            settle_dispatch_terminal(
                &reopened,
                DispatchTransition {
                    owner_digest: OWNER,
                    original_runtime_instance: "runtime-m2",
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                    authority_binding_digest: &authority_digest,
                    expected_state_revision: 4,
                    current_host_instance_epoch: "epoch-two",
                    now_ms: 4,
                },
                "ended",
            ),
            Err(StorageError::IdempotencyConflict)
        );
    }
    {
        let connection = rusqlite::Connection::open(&path).expect("schema connection");
        let mut statement = connection
            .prepare("PRAGMA table_info(model_network_dispatch_claims)")
            .expect("table info");
        let columns: Vec<String> = statement
            .query_map([], |row| row.get(1))
            .expect("columns")
            .collect::<Result<_, _>>()
            .expect("column rows");
        assert_eq!(columns.len(), 24);
        let mut statement = connection
            .prepare("PRAGMA index_list(model_network_dispatch_claims)")
            .expect("index list");
        let partial_unique: Vec<String> = statement
            .query_map([], |row| {
                let name: String = row.get(1)?;
                let unique: i64 = row.get(2)?;
                let partial: i64 = row.get(4)?;
                Ok((name, unique, partial))
            })
            .expect("indexes")
            .collect::<Result<Vec<_>, _>>()
            .expect("index rows")
            .into_iter()
            .filter_map(|(name, unique, partial)| (unique == 1 && partial == 1).then_some(name))
            .collect();
        assert_eq!(
            partial_unique,
            ["model_network_dispatch_claims_authority_binding"]
        );
        assert_eq!(
            connection
                .query_row(
                    "SELECT COUNT(*) FROM model_network_dispatch_claims",
                    [],
                    |row| row.get::<_, i64>(0)
                )
                .expect("single dispatch row"),
            3
        );
    }
    remove_store(&path);
}

#[test]
fn m2_legacy_six_column_dispatch_table_migrates_before_binding_index_creation() {
    let path = temp_database("m2-legacy-migration");
    {
        let _baseline = SqliteStore::open(&path).expect("baseline store");
    }
    {
        let connection = rusqlite::Connection::open(&path).expect("legacy connection");
        connection
            .execute_batch(
                "DROP INDEX model_network_dispatch_claims_authority_binding;
                 DROP TABLE model_network_dispatch_claims;
                 CREATE TABLE model_network_dispatch_claims (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    attempt_id TEXT NOT NULL,
                    attempt_revision INTEGER NOT NULL,
                    dispatch_fingerprint TEXT NOT NULL,
                    status TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, runtime_instance, attempt_id, attempt_revision)
                 );",
            )
            .expect("legacy table");
        connection
            .execute(
                "INSERT INTO model_network_dispatch_claims
                 (owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,status)
                 VALUES (?1,'runtime-legacy','attempt-legacy',1,?2,'claimed')",
                rusqlite::params![OWNER, DIGEST],
            )
            .expect("legacy row");
    }
    {
        let store = SqliteStore::open(&path).expect("migrated store");
        let retained =
            inspect_legacy_dispatch(&store, OWNER, "runtime-legacy", "attempt-legacy", 1)
                .expect("legacy inspection")
                .expect("retained row");
        assert_eq!(
            (retained.status, retained.dispatch_fingerprint.as_str()),
            ("claimed", DIGEST)
        );
    }
    {
        let connection = rusqlite::Connection::open(&path).expect("migrated connection");
        let column_count = connection
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('model_network_dispatch_claims')",
                [],
                |row| row.get::<_, i64>(0),
            )
            .expect("column count");
        assert_eq!(column_count, 24);
        let index_count = connection
            .query_row(
                "SELECT COUNT(*) FROM pragma_index_list('model_network_dispatch_claims') WHERE name='model_network_dispatch_claims_authority_binding' AND \"unique\"=1 AND partial=1",
                [],
                |row| row.get::<_, i64>(0),
            )
            .expect("index count");
        assert_eq!(index_count, 1);
    }
    remove_store(&path);
}

#[test]
fn m2_receipt_safe_attempt_id_boundaries_survive_reopen_and_fail_closed_on_corruption() {
    const BINDING: &str =
        "m2authority.3333333333333333333333333333333333333333333333333333333333333333";
    const FINGERPRINT: &str =
        "sha256:3333333333333333333333333333333333333333333333333333333333333333";
    let fixture = dispatch_inspection_fixture();
    let evidence = fixture
        .get("rustEvidence")
        .expect("rust evidence");
    let attempt_evidence = evidence
        .get("receiptSafeAttempt")
        .expect("attempt evidence");
    let successor_evidence = evidence
        .get("checkedSuccessor")
        .expect("successor evidence");
    let terminal_status = fixture
        .get("statuses")
        .and_then(Value::as_array)
        .and_then(|statuses| statuses.get(2))
        .and_then(Value::as_str)
        .expect("terminal status");
    let unit = text(attempt_evidence, "unit");
    let accepted_bytes = u64_field(attempt_evidence, "acceptedUtf8Bytes") as usize;
    let rejected_bytes = u64_field(attempt_evidence, "rejectedUtf8Bytes") as usize;
    let original_revision = revision_field(successor_evidence, "originalRevision");
    let rejected_original_revision = revision_field(successor_evidence, "rejectedOriginalRevision");
    let accepted_id = unit.repeat(accepted_bytes);
    let rejected_id = "b".repeat(rejected_bytes);
    let path = temp_database("m2-receipt-safe-attempt");
    let authority_digest;
    {
        let store = SqliteStore::open(&path).expect("store");
        let prepared = PreparedAuthorityBinding {
            owner_digest: OWNER,
            runtime_instance: "runtime-m2-boundary",
            attempt_id: &accepted_id,
            attempt_revision: original_revision,
            dispatch_fingerprint: FINGERPRINT,
            original_effect_id: "effect-boundary",
            original_effect_revision: 1,
            dispatch_fence_id: "fence-boundary",
            dispatch_fence_revision: 1,
            authority_binding_id: BINDING,
            authority_binding_revision: 1,
            sandbox_lease_id: "lease-boundary",
            sandbox_lease_revision: 1,
            policy_receipt_id: "policy-boundary",
            policy_receipt_revision: 1,
            host_instance_epoch: "epoch-boundary",
            now_ms: 1,
        };
        let bound = bind_prepared_authority(&store, prepared).expect("249-byte bind");
        authority_digest = bound.authority_binding_digest.clone();
        assert_eq!(bound.attempt_id.as_bytes().len(), accepted_bytes);
        assert_eq!(
            bind_prepared_authority(
                &store,
                PreparedAuthorityBinding {
                    authority_binding_id:
                        "m2authority.4444444444444444444444444444444444444444444444444444444444444444",
                    attempt_id: &rejected_id,
                    ..prepared
                },
            ),
            Err(StorageError::OptionsInvalid)
        );
        assert_eq!(
            bind_prepared_authority(
                &store,
                PreparedAuthorityBinding {
                    authority_binding_id:
                        "m2authority.5555555555555555555555555555555555555555555555555555555555555555",
                    attempt_id: "attempt-max-revision",
                    attempt_revision: rejected_original_revision,
                    ..prepared
                },
            ),
            Err(StorageError::OptionsInvalid)
        );
        plant_m2_token(&store, "secret-boundary", "token-boundary");
        claim_dispatch(
            &store,
            DispatchClaim {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2-boundary",
                attempt_id: &accepted_id,
                attempt_revision: original_revision,
                dispatch_fingerprint: FINGERPRINT,
            },
        )
        .expect("claim");
        promote_dispatch_ambiguous(
            &store,
            DispatchPromote {
                owner_digest: OWNER,
                runtime_instance: "runtime-m2-boundary",
                attempt_id: &accepted_id,
                attempt_revision: original_revision,
                dispatch_fingerprint: FINGERPRINT,
                token_ref: "token-boundary",
                request_digest: REQUEST,
                now_monotonic_ms: 2,
            },
        )
        .expect("promote");
        mark_dispatch_active(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2-boundary",
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                expected_state_revision: 3,
                current_host_instance_epoch: "epoch-boundary",
                now_ms: 3,
            },
        )
        .expect("active");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen active");
        let active = inspect_dispatch(
            &store,
            DispatchAuthorityLookup {
                owner_digest: OWNER,
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                current_host_instance_epoch: "epoch-boundary",
            },
        )
        .expect("active inspection after reopen");
        assert_eq!((active.status, active.attempt_id.as_bytes().len()), ("active", accepted_bytes));
        settle_dispatch_terminal(
            &store,
            DispatchTransition {
                owner_digest: OWNER,
                original_runtime_instance: "runtime-m2-boundary",
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                expected_state_revision: 4,
                current_host_instance_epoch: "epoch-boundary",
                now_ms: 4,
            },
            "ended",
        )
        .expect("settle terminal after active reopen");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen terminal");
        let terminal = inspect_dispatch(
            &store,
            DispatchAuthorityLookup {
                owner_digest: OWNER,
                authority_binding_id: BINDING,
                authority_binding_revision: 1,
                authority_binding_digest: &authority_digest,
                current_host_instance_epoch: "epoch-boundary",
            },
        )
        .expect("terminal inspection after reopen");
        assert_eq!(terminal.status, terminal_status);
    }
    {
        let connection = rusqlite::Connection::open(&path).expect("corrupt connection");
        connection
            .execute(
                "UPDATE model_network_dispatch_claims SET attempt_id=?1 WHERE authority_binding_id=?2",
                rusqlite::params![rejected_id, BINDING],
            )
            .expect("retain corrupt 250-byte row");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen corrupt");
        assert_eq!(
            inspect_dispatch(
                &store,
                DispatchAuthorityLookup {
                    owner_digest: OWNER,
                    authority_binding_id: BINDING,
                    authority_binding_revision: 1,
                    authority_binding_digest: &authority_digest,
                    current_host_instance_epoch: "epoch-boundary",
                },
            ),
            Err(StorageError::Corrupt)
        );
    }
    let retained: String = rusqlite::Connection::open(&path)
        .expect("retained connection")
        .query_row(
            "SELECT attempt_id FROM model_network_dispatch_claims WHERE authority_binding_id=?1",
            [BINDING],
            |row| row.get(0),
        )
        .expect("retained row");
    assert_eq!(retained.as_bytes().len(), rejected_bytes);
    remove_store(&path);
}

fn run_once(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let receipt = promote_dispatch_ambiguous(&store, promote_input(input_value)).expect("ok");
        assert_receipt(&receipt, expected);
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
        assert_eq!(
            stored_row(
                &path,
                text(setup, "runtimeInstance"),
                text(setup, "attemptId"),
                revision_field(setup, "attemptRevision")
            )
            .as_ref()
            .map(|row| row.1.as_str()),
            Some("dispatching_ambiguous")
        );
    }
    remove_store(&path);
}

fn run_twice(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let first = promote_dispatch_ambiguous(&store, promote_input(input_value)).expect("first");
        let second =
            promote_dispatch_ambiguous(&store, promote_input(input_value)).expect("replay");
        assert_eq!(first, second);
        assert_receipt(&second, expected);
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_missing(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        let error =
            promote_dispatch_ambiguous(&store, promote_input(input_value)).expect_err("missing");
        assert_eq!(error, StorageError::NotFound);
        assert_eq!(
            error.to_string(),
            expected.get("code").and_then(Value::as_str).unwrap()
        );
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
        assert!(stored_row(
            &path,
            text(input_value, "runtimeInstance"),
            text(input_value, "attemptId"),
            revision_field(input_value, "attemptRevision")
        )
        .is_none());
    }
    remove_store(&path);
}

fn run_conflict(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let error =
            promote_dispatch_ambiguous(&store, promote_input(input_value)).expect_err("conflict");
        assert_eq!(error, StorageError::IdempotencyConflict);
        assert_eq!(
            error.to_string(),
            expected.get("code").and_then(Value::as_str).unwrap()
        );
        let stored = stored_row(
            &path,
            text(setup, "runtimeInstance"),
            text(setup, "attemptId"),
            revision_field(setup, "attemptRevision"),
        )
        .expect("retained");
        assert_eq!(
            stored.0.as_str(),
            expected
                .get("retainedFingerprint")
                .and_then(Value::as_str)
                .unwrap()
        );
        assert_eq!(
            stored.1.as_str(),
            expected
                .get("retainedStatus")
                .and_then(Value::as_str)
                .unwrap()
        );
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_bad_token(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let probes = case
            .pointer("/input/probes")
            .and_then(Value::as_array)
            .expect("probes");
        assert_eq!(probes.len(), 2);
        for probe in probes {
            let error = promote_dispatch_ambiguous(&store, promote_input(probe)).expect_err("bad");
            assert_eq!(error, StorageError::KeyNotFound);
            assert_eq!(error.to_string(), "KEY_NOT_FOUND");
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some("KEY_NOT_FOUND")
            );
        }
        let stored = stored_row(
            &path,
            text(setup, "runtimeInstance"),
            text(setup, "attemptId"),
            revision_field(setup, "attemptRevision"),
        )
        .expect("claimed");
        assert_eq!(
            stored.1.as_str(),
            expected
                .get("retainedStatus")
                .and_then(Value::as_str)
                .unwrap()
        );
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_reopen(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        promote_dispatch_ambiguous(&store, promote_input(input_value)).expect("promote");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let inspected = inspect_legacy_dispatch(
            &store,
            OWNER,
            text(setup, "runtimeInstance"),
            text(setup, "attemptId"),
            revision_field(setup, "attemptRevision"),
        )
        .expect("inspect")
        .expect("ambiguous");
        assert_receipt(&inspected, expected);
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_rollback(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let input = promote_input(input_value);
        let rolled: Result<DispatchClaimReceipt, StorageError> = store.immediate(|transaction| {
            promote_dispatch_ambiguous_in(transaction, input)?;
            Err(StorageError::Unavailable)
        });
        assert_eq!(rolled, Err(StorageError::Unavailable));
        let inspected = inspect_legacy_dispatch(
            &store,
            OWNER,
            input.runtime_instance,
            input.attempt_id,
            input.attempt_revision,
        )
        .expect("inspect after rollback")
        .expect("still claimed");
        assert_eq!(inspected.status, "claimed");
        assert_eq!(
            expected.get("inspectAfterRollback").and_then(Value::as_str),
            Some("claimed")
        );
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
        assert_eq!(
            expected.get("status").and_then(Value::as_str),
            Some("claimed")
        );
    }
    remove_store(&path);
}

fn run_invalid(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let probes = case
            .pointer("/input/probes")
            .and_then(Value::as_array)
            .expect("probes");
        assert_eq!(probes.len(), 2);
        for probe in probes {
            let error =
                promote_dispatch_ambiguous(&store, promote_input(probe)).expect_err("invalid");
            assert_eq!(error, StorageError::OptionsInvalid);
            assert_eq!(error.to_string(), "RUNTIME_OPTIONS_INVALID");
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some("RUNTIME_OPTIONS_INVALID")
            );
        }
        let stored = stored_row(
            &path,
            text(setup, "runtimeInstance"),
            text(setup, "attemptId"),
            revision_field(setup, "attemptRevision"),
        )
        .expect("history");
        assert_eq!(
            stored.1.as_str(),
            expected
                .get("retainedStatus")
                .and_then(Value::as_str)
                .unwrap()
        );
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_claim_after(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let promoted =
            promote_dispatch_ambiguous(&store, promote_input(input_value)).expect("promote");
        let claimed = claim_dispatch(&store, claim_input(setup)).expect("claim after");
        assert_eq!(promoted, claimed);
        assert_receipt(&claimed, expected);
        assert_eq!(claimed.status, "dispatching_ambiguous");
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn run_inspect_claimed(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, setup);
        plant_claimed(&store, setup);
        let inspected = inspect_legacy_dispatch(
            &store,
            OWNER,
            text(setup, "runtimeInstance"),
            text(setup, "attemptId"),
            revision_field(setup, "attemptRevision"),
        )
        .expect("inspect")
        .expect("claimed");
        assert_receipt(&inspected, expected);
        assert_eq!(inspected.status, "claimed");
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}
