use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    model_network_dispatch::{
        claim_dispatch, inspect_dispatch, promote_dispatch_ambiguous,
        promote_dispatch_ambiguous_in, DispatchClaim, DispatchClaimReceipt, DispatchPromote,
    },
    secure_content::{authorize, create_with, SecureAuthorize, SecureCreate, SecureMaterial},
    SqliteStore, StorageError,
};
use rusqlite::OptionalExtension;
use serde_json::Value;

const FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-02/model-network-dispatch-promote-v1.json"
);
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_ADAPTER: &str = include_str!("../../../packages/sdk/src/host/tauri/adapter.ts");
const HOST_BRIDGE: &str = include_str!("../../../packages/sdk/src/host/tauri/bridge.ts");
const HOST_MODEL_NETWORK: &str =
    include_str!("../../../packages/sdk/src/host/tauri/model-network.ts");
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
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert_eq!(CAPABILITY_COMMANDS.len(), 13);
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
        HOST_MODEL_NETWORK_RS,
    ] {
        assert!(!source.contains("promoteDispatch"));
        assert!(!source.contains("promote_dispatch_ambiguous"));
    }
    assert!(!HOST_LIB.contains("promote_dispatch_ambiguous"));
    assert!(!HOST_MODEL_NETWORK_RS.contains("promote_dispatch_ambiguous"));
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
        let inspected = inspect_dispatch(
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
        let inspected = inspect_dispatch(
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
        let inspected = inspect_dispatch(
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
