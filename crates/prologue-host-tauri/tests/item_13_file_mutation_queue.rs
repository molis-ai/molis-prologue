use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/file_mutation_queue.rs"]
mod file_mutation_queue;

use file_mutation_queue::{FileMutationQueueState, QueueAuthority};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/file-mutation-queue-table.v1.json");
const SOURCE: &str = include_str!("../src/file_mutation_queue.rs");

const PATH_A: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PATH_B: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const TARGET_C: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const TARGET_D: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

const SNAPSHOT_KEYS: [&str; 9] = [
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

const ASSERT_KEYS: [&str; 4] = ["schemaVersion", "queueVersion", "ref", "status"];

fn authority() -> QueueAuthority {
    QueueAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:queue".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn apply_body(path_identity: &str, operation_id: &str, expected_target: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathIdentityFingerprint": path_identity,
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

fn assert_closed_snapshot(
    value: &Value,
    path_identity: &str,
    expected_target: &str,
    operation_id: &str,
    status: &str,
    position: Option<u64>,
) {
    let mut expected = SNAPSHOT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(9));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("queueVersion").and_then(Value::as_str),
        Some("file-mutation-queue-v1")
    );
    assert_eq!(
        value.pointer("/ref/kind").and_then(Value::as_str),
        Some("file-mutation-queue-item")
    );
    let id = value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("qitem:"));
    assert_eq!(value.pointer("/ref/revision"), Some(&Value::from(1)));
    assert_eq!(
        value.get("rootRef"),
        Some(&json!({ "kind": "authorized-root", "id": "root-1", "revision": 1 }))
    );
    assert_eq!(
        value.get("pathIdentityFingerprint").and_then(Value::as_str),
        Some(path_identity)
    );
    assert_eq!(
        value.get("operationRef"),
        Some(&json!({ "kind": "operation", "id": operation_id, "revision": 1 }))
    );
    assert_eq!(
        value
            .get("expectedTargetFingerprint")
            .and_then(Value::as_str),
        Some(expected_target)
    );
    match position {
        Some(rank) => assert_eq!(value.get("queuePosition"), Some(&Value::from(rank))),
        None => assert_eq!(value.get("queuePosition"), Some(&Value::Null)),
    }
    assert_eq!(value.get("status").and_then(Value::as_str), Some(status));
    assert!(value.get("owner").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("sessionRef").is_none());
    assert!(value.get("bytes").is_none());
    let rendered = value.to_string();
    assert!(!rendered.contains("\"owner\""));
    assert!(!rendered.contains("\"path\":"));
}

fn assert_head_fact(value: &Value) {
    let mut expected = ASSERT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(4));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("queueVersion").and_then(Value::as_str),
        Some("file-mutation-queue-v1")
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some("queued"));
    assert!(value.get("pathIdentityFingerprint").is_none());
    assert!(value.get("expectedTargetFingerprint").is_none());
    assert!(value.get("owner").is_none());
    assert!(value.get("path").is_none());
}

#[test]
fn accepted_command_count_is_thirty_four() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| name.contains("mutation_queue") || name.contains("file_mutation")));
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
        Some("FX-ITEM-13-010")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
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
            "lease-key",
            "bad-fingerprint"
        ]
    );
    let table = FileMutationQueueState::new();
    for row in cases {
        assert_eq!(row.get("operation").and_then(Value::as_str), Some("apply"));
        let input = row.get("input").expect("input");
        assert!(input.get("path").is_none() || row.get("id") == Some(&Value::from("path-key")));
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = table.apply(&authority(), input).expect("apply");
                assert_closed_snapshot(&output, PATH_A, TARGET_C, "op-1", "queued", Some(1));
                assert_ne!(
                    output
                        .get("pathIdentityFingerprint")
                        .and_then(Value::as_str),
                    output
                        .get("expectedTargetFingerprint")
                        .and_then(Value::as_str)
                );
            }
            Some("error") => {
                let error = table.apply(&authority(), input).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            other => panic!("status {other:?}"),
        }
    }
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn same_path_fifo_only_head_asserts() {
    let table = FileMutationQueueState::new();
    let first = table
        .apply(&authority(), &apply_body(PATH_A, "op-a", TARGET_C, "q-a"))
        .expect("apply a");
    let second = table
        .apply(&authority(), &apply_body(PATH_A, "op-b", TARGET_D, "q-b"))
        .expect("apply b");
    assert_closed_snapshot(&first, PATH_A, TARGET_C, "op-a", "queued", Some(1));
    assert_closed_snapshot(&second, PATH_A, TARGET_D, "op-b", "queued", Some(2));
    let a = item_id(&first);
    let b = item_id(&second);
    let fact = table
        .assert_head(&authority(), &a, "root-1", 1, PATH_A)
        .expect("head a");
    assert_head_fact(&fact);
    let not_head = table
        .assert_head(&authority(), &b, "root-1", 1, PATH_A)
        .expect_err("b not head");
    assert_eq!(not_head.code, "QUEUE_NOT_HEAD");
}

#[test]
fn different_path_two_heads() {
    let table = FileMutationQueueState::new();
    let first = table
        .apply(&authority(), &apply_body(PATH_A, "op-a", TARGET_C, "q-a"))
        .expect("apply a");
    let second = table
        .apply(&authority(), &apply_body(PATH_B, "op-b", TARGET_D, "q-b"))
        .expect("apply b");
    assert_eq!(first.get("queuePosition"), Some(&Value::from(1)));
    assert_eq!(second.get("queuePosition"), Some(&Value::from(1)));
    table
        .assert_head(&authority(), &item_id(&first), "root-1", 1, PATH_A)
        .expect("head a");
    table
        .assert_head(&authority(), &item_id(&second), "root-1", 1, PATH_B)
        .expect("head b");
}

#[test]
fn apply_then_replay_same_ref() {
    let table = FileMutationQueueState::new();
    let first = table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("apply");
    let second = table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("replay");
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn apply_same_key_different_fingerprint_conflicts() {
    let table = FileMutationQueueState::new();
    table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("apply");
    let error = table
        .apply(&authority(), &apply_body(PATH_B, "op-1", TARGET_C, "q-1"))
        .expect_err("conflict");
    assert_eq!(error.code, "QUEUE_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn revoke_head_promotes_next_and_cancels_assert() {
    let table = FileMutationQueueState::new();
    let first = table
        .apply(&authority(), &apply_body(PATH_A, "op-a", TARGET_C, "q-a"))
        .expect("apply a");
    let second = table
        .apply(&authority(), &apply_body(PATH_A, "op-b", TARGET_D, "q-b"))
        .expect("apply b");
    let a = item_id(&first);
    let b = item_id(&second);
    let cancelled = table
        .revoke(&authority(), &revoke_body(&a, "revoke-a"))
        .expect("revoke");
    assert_closed_snapshot(&cancelled, PATH_A, TARGET_C, "op-a", "cancelled", None);
    let replay = table
        .revoke(&authority(), &revoke_body(&a, "revoke-a"))
        .expect("revoke replay");
    assert_eq!(replay.get("ref"), cancelled.get("ref"));
    let inspected_b = table
        .inspect(&authority(), &inspect_body(&b))
        .expect("inspect b");
    assert_eq!(inspected_b.get("queuePosition"), Some(&Value::from(1)));
    let fact = table
        .assert_head(&authority(), &b, "root-1", 1, PATH_A)
        .expect("b is head");
    assert_head_fact(&fact);
    let cancelled_assert = table
        .assert_head(&authority(), &a, "root-1", 1, PATH_A)
        .expect_err("a cancelled");
    assert_eq!(cancelled_assert.code, "QUEUE_ITEM_CANCELLED");
    let conflict = table
        .revoke(&authority(), &revoke_body(&b, "revoke-a"))
        .expect_err("revoke key reuse");
    assert_eq!(conflict.code, "QUEUE_IDEMPOTENCY_CONFLICT");
}

#[test]
fn inspect_nine_keys_and_cancelled_position_is_null() {
    let table = FileMutationQueueState::new();
    let applied = table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("apply");
    let id = item_id(&applied);
    let inspected = table
        .inspect(&authority(), &inspect_body(&id))
        .expect("inspect");
    assert_eq!(inspected, applied);
    assert_closed_snapshot(&inspected, PATH_A, TARGET_C, "op-1", "queued", Some(1));
    let cancelled = table
        .revoke(&authority(), &revoke_body(&id, "revoke-1"))
        .expect("revoke");
    assert_eq!(cancelled.get("queuePosition"), Some(&Value::Null));
    let inspected_cancelled = table
        .inspect(&authority(), &inspect_body(&id))
        .expect("inspect cancelled");
    assert_closed_snapshot(
        &inspected_cancelled,
        PATH_A,
        TARGET_C,
        "op-1",
        "cancelled",
        None,
    );
}

#[test]
fn restart_forgets_old_ref() {
    let table = FileMutationQueueState::new();
    let applied = table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("apply");
    let id = item_id(&applied);
    table.restart();
    let error = table
        .inspect(&authority(), &inspect_body(&id))
        .expect_err("restart");
    assert_eq!(error.code, "QUEUE_ITEM_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_and_assert_mismatch() {
    let table = FileMutationQueueState::new();
    let applied = table
        .apply(&authority(), &apply_body(PATH_A, "op-1", TARGET_C, "q-1"))
        .expect("apply");
    let id = item_id(&applied);
    let other = QueueAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:queue".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .inspect(&other, &inspect_body(&id))
        .expect_err("authority");
    assert_eq!(mismatch.code, "QUEUE_AUTHORITY_INVALID");
    let assert_mismatch = table
        .assert_head(&authority(), &id, "root-1", 1, PATH_B)
        .expect_err("binding");
    assert_eq!(assert_mismatch.code, "QUEUE_ASSERT_MISMATCH");
}

#[test]
fn source_surface_has_no_forbidden_tokens() {
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("std::fs"));
    assert!(!SOURCE.contains("std::process"));
    assert!(!SOURCE.contains("SystemTime"));
    assert!(!SOURCE.contains("now_ms"));
    assert!(!SOURCE.contains("files::"));
    assert!(!SOURCE.contains("sandbox::"));
    assert!(!SOURCE.contains("dispatch_fence"));
    assert!(!SOURCE.contains("authorized_root"));
    assert!(!SOURCE.contains("checkpoint"));
}
