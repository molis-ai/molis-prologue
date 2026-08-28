use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Barrier,
    },
    thread,
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    atomic::{commit, list, AtomicCommit},
    model_network_dispatch::{
        claim_dispatch, claim_dispatch_in, inspect_legacy_dispatch, DispatchClaim,
        DispatchClaimReceipt, DISPATCH_KIND,
    },
    sqlite::MutationClock,
    SqliteStore, StorageError,
};
use rusqlite::OptionalExtension;
use serde_json::Value;

const FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-02/model-network-dispatch-claim-v1.json"
);
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_ADAPTER: &str = include_str!("../../../packages/sdk/src/host/tauri/adapter.ts");
const HOST_BRIDGE: &str = include_str!("../../../packages/sdk/src/host/tauri/bridge.ts");
const HOST_MODEL_NETWORK: &str =
    include_str!("../../../packages/sdk/src/model/adapters/tauri-model-network.ts");
const HOST_LIB: &str = include_str!("../../prologue-host-tauri/src/lib.rs");

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item02-024-{label}-{}-{sequence}.sqlite3",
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
        Some("FX-ITEM-02-019")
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

fn claim_input<'a>(value: &'a Value) -> DispatchClaim<'a> {
    DispatchClaim {
        owner_digest: OWNER,
        runtime_instance: text(value, "runtimeInstance"),
        attempt_id: text(value, "attemptId"),
        attempt_revision: revision_field(value, "attemptRevision"),
        dispatch_fingerprint: text(value, "dispatchFingerprint"),
    }
}

fn claim_count(path: &PathBuf) -> i64 {
    let connection = rusqlite::Connection::open(path).expect("count connection");
    connection
        .query_row(
            "SELECT COUNT(*) FROM model_network_dispatch_claims",
            [],
            |row| row.get(0),
        )
        .expect("count")
}

fn stored_fingerprint(
    path: &PathBuf,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Option<String> {
    let connection = rusqlite::Connection::open(path).expect("fingerprint connection");
    connection
        .query_row(
            "SELECT dispatch_fingerprint FROM model_network_dispatch_claims
             WHERE owner_digest = ?1 AND runtime_instance = ?2 AND attempt_id = ?3 AND attempt_revision = ?4",
            rusqlite::params![OWNER, runtime_instance, attempt_id, i64::from(attempt_revision)],
            |row| row.get(0),
        )
        .optional()
        .expect("fingerprint")
}

fn assert_claimed_receipt(receipt: &DispatchClaimReceipt, expected: &Value) {
    assert_eq!(receipt.status, "claimed");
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

fn source_scan(expected: &Value) {
    assert_eq!(
        expected.get("commandCount").and_then(Value::as_u64),
        Some(42)
    );
    assert_eq!(
        expected.get("capabilityCount").and_then(Value::as_u64),
        Some(13)
    );
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert_eq!(CAPABILITY_COMMANDS.len(), 19);
    assert!(!COMMAND_NAMES.contains(&"model_network_dispatch_v1"));
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| name.contains("claim_dispatch")));
    let needles = expected
        .get("needles")
        .and_then(Value::as_array)
        .expect("needles");
    for needle in needles {
        let needle = needle.as_str().expect("needle");
        for source in [
            HOST_CONTRACT,
            HOST_TAURI,
            HOST_ADAPTER,
            HOST_BRIDGE,
            HOST_MODEL_NETWORK,
            HOST_LIB,
        ] {
            assert!(
                !source.contains(needle),
                "{needle} must not appear in JS or host command surface"
            );
        }
    }
    assert!(!HOST_LIB.contains("claim_dispatch"));
    assert!(!HOST_LIB.contains("model_network_dispatch"));
    assert!(HOST_LIB.contains("generate_handler!"));
}

#[test]
fn fx_item_02_019_claim_dispatch() {
    let root = fixture();
    let cases = root.get("cases").and_then(Value::as_array).expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "claim-ok",
            "claim-replay",
            "claim-conflict",
            "claim-reopen",
            "claim-missing",
            "claim-invalid",
            "claim-race",
            "claim-rollback",
            "reserved-kind",
            "js-no-claim",
        ]
    );

    for case in cases {
        let id = text(case, "id");
        let operation = text(case, "operation");
        let expected = case.get("expected").expect("expected");
        match operation {
            "source-scan" => source_scan(expected),
            "reserved-kind" => run_reserved_kind(case, expected),
            "claim-invalid" => run_invalid(case, expected),
            "race" => run_race(case, expected),
            "rollback" => run_rollback(case, expected),
            "claim-reopen" => run_reopen(case, expected),
            "claim-twice" => run_twice(case, expected),
            "claim-conflict" => run_conflict(case, expected),
            "inspect-missing" => run_missing(case, expected),
            "claim" => run_once(case, expected),
            other => panic!("unknown operation {other} in {id}"),
        }
    }
}

fn run_once(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        let receipt = claim_dispatch(&store, claim_input(input_value)).expect("claim");
        assert_claimed_receipt(&receipt, expected);
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_twice(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        let first = claim_dispatch(&store, claim_input(input_value)).expect("first");
        let second = claim_dispatch(&store, claim_input(input_value)).expect("replay");
        assert_eq!(first, second);
        assert_claimed_receipt(&second, expected);
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_conflict(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        let first = claim_dispatch(&store, claim_input(input_value)).expect("first");
        assert_eq!(first.status, "claimed");
        let changed = DispatchClaim {
            dispatch_fingerprint: text(input_value, "changedFingerprint"),
            ..claim_input(input_value)
        };
        let error = claim_dispatch(&store, changed).expect_err("conflict");
        assert_eq!(error, StorageError::IdempotencyConflict);
        assert_eq!(
            error.to_string(),
            expected.get("code").and_then(Value::as_str).unwrap()
        );
        assert_eq!(
            stored_fingerprint(
                &path,
                text(input_value, "runtimeInstance"),
                text(input_value, "attemptId"),
                revision_field(input_value, "attemptRevision")
            )
            .as_deref(),
            expected.get("retainedFingerprint").and_then(Value::as_str)
        );
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_reopen(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    let input = claim_input(input_value);
    {
        let store = SqliteStore::open(&path).expect("store");
        claim_dispatch(&store, input).expect("first");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let inspected = inspect_legacy_dispatch(
            &store,
            OWNER,
            input.runtime_instance,
            input.attempt_id,
            input.attempt_revision,
        )
        .expect("inspect")
        .expect("claimed");
        assert_claimed_receipt(&inspected, expected);
        let replay = claim_dispatch(&store, input).expect("replay");
        assert_eq!(inspected, replay);
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_missing(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        let inspected = inspect_legacy_dispatch(
            &store,
            OWNER,
            text(input_value, "runtimeInstance"),
            text(input_value, "attemptId"),
            revision_field(input_value, "attemptRevision"),
        )
        .expect("inspect");
        assert!(inspected.is_none());
        assert_eq!(
            expected.get("status").and_then(Value::as_str),
            Some("missing")
        );
        assert_eq!(claim_count(&path), 0);
    }
    remove_store(&path);
}

fn run_invalid(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        claim_dispatch(&store, claim_input(setup)).expect("history");
        let before = claim_count(&path);
        let probes = case
            .pointer("/input/probes")
            .and_then(Value::as_array)
            .expect("probes");
        assert_eq!(probes.len(), 3);
        for probe in probes {
            let error = claim_dispatch(&store, claim_input(probe)).expect_err("invalid");
            assert_eq!(error, StorageError::OptionsInvalid);
            assert_eq!(error.to_string(), "RUNTIME_OPTIONS_INVALID");
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some("RUNTIME_OPTIONS_INVALID")
            );
        }
        assert_eq!(claim_count(&path), before);
        assert_eq!(expected.get("newRows").and_then(Value::as_i64), Some(0));
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_race(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    let store = Arc::new(SqliteStore::open(&path).expect("store"));
    let barrier = Arc::new(Barrier::new(2));
    let input = claim_input(input_value);
    let runtime_instance = input.runtime_instance.to_owned();
    let attempt_id = input.attempt_id.to_owned();
    let attempt_revision = input.attempt_revision;
    let dispatch_fingerprint = input.dispatch_fingerprint.to_owned();
    let workers: Vec<_> = (0..2)
        .map(|_| {
            let store = Arc::clone(&store);
            let barrier = Arc::clone(&barrier);
            let runtime_instance = runtime_instance.clone();
            let attempt_id = attempt_id.clone();
            let dispatch_fingerprint = dispatch_fingerprint.clone();
            thread::spawn(move || {
                barrier.wait();
                claim_dispatch(
                    &store,
                    DispatchClaim {
                        owner_digest: OWNER,
                        runtime_instance: &runtime_instance,
                        attempt_id: &attempt_id,
                        attempt_revision,
                        dispatch_fingerprint: &dispatch_fingerprint,
                    },
                )
            })
        })
        .collect();
    let mut receipts = Vec::new();
    for worker in workers {
        receipts.push(worker.join().expect("join").expect("claimed"));
    }
    assert_eq!(receipts.len(), 2);
    assert_eq!(receipts[0], receipts[1]);
    assert_eq!(receipts[0].status, "claimed");
    assert_eq!(expected.get("okCount").and_then(Value::as_u64), Some(2));
    assert_eq!(expected.get("replayCount").and_then(Value::as_u64), Some(1));
    assert_eq!(
        claim_count(&path),
        expected.get("rowCount").and_then(Value::as_i64).unwrap()
    );
    drop(store);
    remove_store(&path);
}

fn run_rollback(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input_value = case.get("input").expect("input");
    {
        let store = SqliteStore::open(&path).expect("store");
        let input = claim_input(input_value);
        let rolled: Result<DispatchClaimReceipt, StorageError> = store.immediate(|transaction| {
            claim_dispatch_in(transaction, input)?;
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
        .expect("inspect after rollback");
        assert!(inspected.is_none());
        assert_eq!(
            expected.get("inspectAfterRollback").and_then(Value::as_str),
            Some("missing")
        );
        assert_eq!(claim_count(&path), 0);
        let receipt = claim_dispatch(&store, input).expect("standalone after rollback");
        assert_eq!(receipt.status, "claimed");
        assert_eq!(
            expected.get("status").and_then(Value::as_str),
            Some("claimed")
        );
        assert_eq!(
            claim_count(&path),
            expected.get("rowCount").and_then(Value::as_i64).unwrap()
        );
    }
    remove_store(&path);
}

fn run_reserved_kind(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let kind = text(case.get("input").expect("input"), "kind");
    assert_eq!(kind, DISPATCH_KIND);
    let unsafe_clock = MutationClock {
        wall_time_ms: 1,
        monotonic_ms: 1,
        fingerprint: "clock:other",
    };
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind,
                id: "dispatch.reserved",
                expected_revision: 0,
                value: Some(b"x".as_slice()),
                codec_id: "model-network-dispatch-value-v1",
                codec_version: 1,
                idempotency_key: "reserved",
                fingerprint:
                    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                lease: None,
                clock: unsafe_clock,
            },
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        list(&store, OWNER, kind, "model-network-dispatch-value-v1", 1),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        expected.get("code").and_then(Value::as_str),
        Some("RUNTIME_OPTIONS_INVALID")
    );
}
