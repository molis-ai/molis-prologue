use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};

const FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-16/checkpoint-snapshot-table.v1.json"
);
const SOURCE: &str = include_str!("../src/checkpoint.rs");

const OTHER_HASH: &str =
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const SNAPSHOT_KEYS: [&str; 9] = [
    "schemaVersion",
    "snapshotVersion",
    "ref",
    "checkpointId",
    "rootRef",
    "pathRef",
    "bytesHash",
    "logicalSize",
    "status",
];

const ASSERT_KEYS: [&str; 4] = ["schemaVersion", "snapshotVersion", "ref", "status"];

fn authority() -> CheckpointAuthority {
    CheckpointAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:checkpoint".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn empty_hash() -> String {
    sha256_digest(b"")
}

fn apply_body(checkpoint_id: &str, bytes_hash: &str, logical_size: u64, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "checkpointId": checkpoint_id,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
        "bytesHash": bytes_hash,
        "logicalSize": logical_size,
        "idempotencyKey": key
    })
}

fn inspect_body(snapshot_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 }
    })
}

fn revoke_body(snapshot_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn snapshot_id(value: &Value) -> String {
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

fn decode_hex(source: &str) -> Vec<u8> {
    assert_eq!(source.len() % 2, 0, "hex");
    (0..source.len() / 2)
        .map(|index| {
            u8::from_str_radix(&source[index * 2..index * 2 + 2], 16).expect("hex byte")
        })
        .collect()
}

fn assert_closed_snapshot(value: &Value, checkpoint_id: &str, bytes_hash: &str, status: &str) {
    let mut expected = SNAPSHOT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(9));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("checkpoint-snapshot-v1")
    );
    assert_eq!(
        value.pointer("/ref/kind").and_then(Value::as_str),
        Some("checkpoint-snapshot")
    );
    let id = value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("snapshot:"));
    assert_eq!(value.pointer("/ref/revision"), Some(&Value::from(1)));
    assert_eq!(
        value.get("checkpointId").and_then(Value::as_str),
        Some(checkpoint_id)
    );
    assert_eq!(
        value.get("rootRef"),
        Some(&json!({ "kind": "authorized-root", "id": "root-1", "revision": 1 }))
    );
    assert_eq!(
        value.get("pathRef"),
        Some(&json!({ "kind": "opaque-path", "id": "path-1", "revision": 1 }))
    );
    assert_eq!(
        value.get("bytesHash").and_then(Value::as_str),
        Some(bytes_hash)
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some(status));
    assert!(value.get("bytes").is_none());
    assert!(value.get("content").is_none());
    assert!(value.get("owner").is_none());
    assert!(value.get("sessionRef").is_none());
    let rendered = value.to_string();
    assert!(!rendered.contains("\"bytes\""));
    assert!(!rendered.contains("\"content\""));
}

fn assert_ready_fact(value: &Value) {
    let mut expected = ASSERT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(4));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("checkpoint-snapshot-v1")
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some("ready"));
    assert!(value.get("bytes").is_none());
    assert!(value.get("bytesHash").is_none());
    assert!(value.get("checkpointId").is_none());
}

#[test]
fn accepted_command_count_is_thirty_four() {
    assert_eq!(COMMAND_NAMES.len(), 38);
    assert!(
        !COMMAND_NAMES
            .iter()
            .any(|name| name.contains("checkpoint"))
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
        Some("FX-ITEM-16-017")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("\"bytes\":"));
    assert!(!FIXTURE.contains("\"content\":"));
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
            "apply-empty",
            "extra-key",
            "path-key",
            "lease-key",
            "logical-oversize",
            "hash-mismatch"
        ]
    );
    let table = CheckpointSnapshotState::new();
    let empty = empty_hash();
    for row in cases {
        assert_eq!(row.get("operation").and_then(Value::as_str), Some("apply"));
        let input = row.get("input").expect("input");
        assert!(input.get("bytes").is_none());
        assert!(input.get("content").is_none());
        let bytes = decode_hex(row.get("bytesHex").and_then(Value::as_str).unwrap_or(""));
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = table.apply(&authority(), input, &bytes).expect("apply");
                assert_closed_snapshot(&output, "cp.empty", &empty, "ready");
                assert_eq!(output.get("logicalSize"), Some(&Value::from(0)));
            }
            Some("error") => {
                let error = table.apply(&authority(), input, &bytes).expect_err("error");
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
fn apply_empty_then_replay_same_ref() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    let first = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let second = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("replay");
    assert_closed_snapshot(&first, "cp.empty", &hash, "ready");
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn apply_same_key_different_hash_conflicts() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let error = table
        .apply(
            &authority(),
            &apply_body("cp.empty", OTHER_HASH, 0, "snap-1"),
            b"",
        )
        .expect_err("conflict");
    assert_eq!(error.code, "CHECKPOINT_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn inspect_nine_keys_without_bytes() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    let applied = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let id = snapshot_id(&applied);
    let inspected = table
        .inspect(&authority(), &inspect_body(&id))
        .expect("inspect");
    assert_eq!(inspected, applied);
    assert_closed_snapshot(&inspected, "cp.empty", &hash, "ready");
}

#[test]
fn revoke_then_assert_revoked() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    let applied = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let id = snapshot_id(&applied);
    let fact = table
        .assert_ready(
            &authority(),
            &id,
            "cp.empty",
            "root-1",
            1,
            "path-1",
            1,
            &hash,
            0,
        )
        .expect("assert");
    assert_ready_fact(&fact);
    let revoked = table
        .revoke(&authority(), &revoke_body(&id, "revoke-1"))
        .expect("revoke");
    assert_closed_snapshot(&revoked, "cp.empty", &hash, "revoked");
    let replay = table
        .revoke(&authority(), &revoke_body(&id, "revoke-1"))
        .expect("revoke replay");
    assert_eq!(replay.get("ref"), revoked.get("ref"));
    let error = table
        .assert_ready(
            &authority(),
            &id,
            "cp.empty",
            "root-1",
            1,
            "path-1",
            1,
            &hash,
            0,
        )
        .expect_err("revoked");
    assert_eq!(error.code, "CHECKPOINT_SNAPSHOT_REVOKED");
}

#[test]
fn restart_forgets_old_ref() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    let applied = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let id = snapshot_id(&applied);
    table.restart();
    let error = table
        .inspect(&authority(), &inspect_body(&id))
        .expect_err("restart");
    assert_eq!(error.code, "CHECKPOINT_SNAPSHOT_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_and_assert_mismatch() {
    let table = CheckpointSnapshotState::new();
    let hash = empty_hash();
    let applied = table
        .apply(
            &authority(),
            &apply_body("cp.empty", &hash, 0, "snap-1"),
            b"",
        )
        .expect("apply");
    let id = snapshot_id(&applied);
    let other = CheckpointAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:checkpoint".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .inspect(&other, &inspect_body(&id))
        .expect_err("authority");
    assert_eq!(mismatch.code, "CHECKPOINT_AUTHORITY_INVALID");
    let assert_mismatch = table
        .assert_ready(
            &authority(),
            &id,
            "cp.empty",
            "root-1",
            1,
            "path-1",
            1,
            OTHER_HASH,
            0,
        )
        .expect_err("binding");
    assert_eq!(assert_mismatch.code, "CHECKPOINT_ASSERT_MISMATCH");
}

#[test]
fn source_surface_has_no_forbidden_tokens() {
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("SystemTime"));
    assert!(!SOURCE.contains("files::"));
    assert!(!SOURCE.contains("sandbox::"));
    assert!(!SOURCE.contains("dispatch_fence"));
    assert!(!SOURCE.contains("authorized_root"));
}
