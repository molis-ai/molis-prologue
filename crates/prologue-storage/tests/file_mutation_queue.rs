use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use prologue_storage::{
    SqliteStore,
    file_mutation_queue::{
        QueueAuthority, apply_file_mutation_queue, inspect_file_mutation_queue,
        revoke_file_mutation_queue,
    },
};
use serde_json::{Value, json};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/durable-file-mutation-queue.v1.json");
const SOURCE: &str = include_str!("../src/file_mutation_queue.rs");
const HOST_QUEUE: &str = include_str!("../../prologue-host-tauri/src/file_mutation_queue.rs");

const PATH_A: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const TARGET_C: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const TARGET_D: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item13-005-{label}-{}-{sequence}.sqlite3",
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

fn authority() -> QueueAuthority {
    QueueAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:queue".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn apply_body(operation_id: &str, expected_target: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathIdentityFingerprint": PATH_A,
        "operationRef": { "kind": "operation", "id": operation_id, "revision": 1 },
        "expectedTargetFingerprint": expected_target,
        "idempotencyKey": key
    })
}

fn inspect_body(item_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "file-mutation-queue-item", "id": item_id, "revision": 1 }
    })
}

fn revoke_body(item_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "file-mutation-queue-item", "id": item_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn item_id(value: &Value) -> String {
    value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned()
}

fn own_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

fn assert_closed_snapshot(value: &Value, expected_target: &str, operation_id: &str, status: &str) {
    let mut expected = [
        "schemaVersion",
        "queueVersion",
        "ref",
        "rootRef",
        "pathIdentityFingerprint",
        "operationRef",
        "expectedTargetFingerprint",
        "queuePosition",
        "status",
    ];
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("queueVersion").and_then(Value::as_str),
        Some("file-mutation-queue-v1")
    );
    let id = value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("qitem:"));
    assert_eq!(
        value.get("pathIdentityFingerprint").and_then(Value::as_str),
        Some(PATH_A)
    );
    assert_eq!(
        value
            .get("expectedTargetFingerprint")
            .and_then(Value::as_str),
        Some(expected_target)
    );
    assert_eq!(
        value.get("operationRef"),
        Some(&json!({ "kind": "operation", "id": operation_id, "revision": 1 }))
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some(status));
    assert_ne!(
        value.get("pathIdentityFingerprint").and_then(Value::as_str),
        value
            .get("expectedTargetFingerprint")
            .and_then(Value::as_str)
    );
}

#[test]
fn fixture_root_and_apply_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-051")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("FX-ITEM-13-005"));
    assert!(!FIXTURE.contains("/Users/"));
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "apply-legal",
            "extra-key",
            "path-key",
            "touch-key",
            "origin-key",
            "bad-fingerprint"
        ]
    );
    let store = SqliteStore::open_in_memory().expect("store");
    for row in cases {
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = apply_file_mutation_queue(&store, &authority(), input).expect("apply");
                assert_closed_snapshot(&output, TARGET_C, "op-1", "queued");
            }
            Some("error") => {
                let error =
                    apply_file_mutation_queue(&store, &authority(), input).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            other => panic!("status {other:?}"),
        }
    }
}

#[test]
fn reopen_keeps_queued_row() {
    let path = temp_database("reopen");
    remove_store(&path);
    let item;
    {
        let store = SqliteStore::open(&path).expect("store");
        let output = apply_file_mutation_queue(
            &store,
            &authority(),
            &apply_body("op-reopen", TARGET_C, "queue-reopen"),
        )
        .expect("apply");
        assert_closed_snapshot(&output, TARGET_C, "op-reopen", "queued");
        item = item_id(&output);
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let inspected = inspect_file_mutation_queue(&store, &authority(), &inspect_body(&item))
            .expect("inspect");
        assert_closed_snapshot(&inspected, TARGET_C, "op-reopen", "queued");
        assert_eq!(item_id(&inspected), item);
        assert_eq!(inspected.get("queuePosition"), Some(&Value::from(1)));
    }
    remove_store(&path);
}

#[test]
fn revoke_survives_reopen_as_cancelled() {
    let path = temp_database("revoke");
    remove_store(&path);
    let item;
    {
        let store = SqliteStore::open(&path).expect("store");
        let output = apply_file_mutation_queue(
            &store,
            &authority(),
            &apply_body("op-revoke", TARGET_D, "queue-revoke"),
        )
        .expect("apply");
        item = item_id(&output);
        let revoked =
            revoke_file_mutation_queue(&store, &authority(), &revoke_body(&item, "revoke-1"))
                .expect("revoke");
        assert_eq!(
            revoked.get("status").and_then(Value::as_str),
            Some("cancelled")
        );
        assert_eq!(revoked.get("queuePosition"), Some(&Value::Null));
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let inspected = inspect_file_mutation_queue(&store, &authority(), &inspect_body(&item))
            .expect("inspect");
        assert_eq!(
            inspected.get("status").and_then(Value::as_str),
            Some("cancelled")
        );
    }
    remove_store(&path);
}

#[test]
fn same_key_changed_binding_conflicts() {
    let store = SqliteStore::open_in_memory().expect("store");
    apply_file_mutation_queue(
        &store,
        &authority(),
        &apply_body("op-a", TARGET_C, "same-key"),
    )
    .expect("apply");
    let error = apply_file_mutation_queue(
        &store,
        &authority(),
        &apply_body("op-b", TARGET_D, "same-key"),
    )
    .expect_err("conflict");
    assert_eq!(error.code, "QUEUE_IDEMPOTENCY_CONFLICT");
}

#[test]
fn source_does_not_wrap_host_private_table() {
    assert!(SOURCE.contains("apply_file_mutation_queue"));
    assert!(SOURCE.contains("SqliteStore"));
    assert!(!SOURCE.contains("FileMutationQueueState"));
    assert!(!SOURCE.contains("fn restart"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("FX-ITEM-13-005"));
    assert!(!SOURCE.contains("005-Z"));
    assert!(
        !COMMAND_NAMES
            .iter()
            .any(|name| name.contains("mutation_queue") || name.contains("file_mutation"))
    );
    assert!(HOST_QUEUE.contains("fn restart"));
}
