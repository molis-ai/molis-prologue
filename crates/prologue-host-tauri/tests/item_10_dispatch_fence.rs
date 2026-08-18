use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};

#[allow(dead_code)]
#[path = "../src/dispatch_fence.rs"]
mod dispatch_fence;

use dispatch_fence::{DispatchFenceState, FenceAuthority};

fn authority() -> FenceAuthority {
    FenceAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:fence".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn issue_body(revision: u64, hash: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "effectRef": { "kind": "effect", "id": "effect-1", "revision": revision },
        "effectRevision": revision,
        "inputHash": hash,
        "idempotencyKey": key
    })
}

const HASH: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_HASH: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

#[test]
fn accepted_command_count_is_thirty_four() {
    assert_eq!(COMMAND_NAMES.len(), 38);
    assert!(COMMAND_NAMES.contains(&"dispatch_fence_inspect_v1"));
    assert!(COMMAND_NAMES.contains(&"dispatch_fence_issue_v1"));
    assert!(COMMAND_NAMES.contains(&"dispatch_fence_revoke_v1"));
}

#[test]
fn issue_legal_then_replay_same_ref() {
    let table = DispatchFenceState::new();
    let first = table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("issue");
    let second = table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("replay");
    assert_eq!(first.get("status").and_then(Value::as_str), Some("active"));
    assert_eq!(first.get("fenceVersion").and_then(Value::as_str), Some("dispatch-fence-v1"));
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
    let id = first
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("fence:"));
}

#[test]
fn issue_same_key_different_hash_conflicts() {
    let table = DispatchFenceState::new();
    table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("issue");
    let error = table
        .issue(&authority(), &issue_body(1, OTHER_HASH, "fence-1"))
        .expect_err("conflict");
    assert_eq!(error.code, "FENCE_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn inspect_and_revoke_then_assert_revoked() {
    let table = DispatchFenceState::new();
    let issued = table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("issue");
    let fence_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let inspected = table
        .inspect(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 }
            }),
        )
        .expect("inspect");
    assert_eq!(inspected.get("status").and_then(Value::as_str), Some("active"));
    table
        .assert_active(&authority(), &fence_id, "effect-1", 1, HASH)
        .expect("assert active");
    let revoked = table
        .revoke(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 },
                "idempotencyKey": "revoke-1"
            }),
        )
        .expect("revoke");
    assert_eq!(revoked.get("status").and_then(Value::as_str), Some("revoked"));
    let replay = table
        .revoke(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 },
                "idempotencyKey": "revoke-1"
            }),
        )
        .expect("revoke replay");
    assert_eq!(replay.get("ref"), revoked.get("ref"));
    let error = table
        .assert_active(&authority(), &fence_id, "effect-1", 1, HASH)
        .expect_err("revoked");
    assert_eq!(error.code, "FENCE_REVOKED");
}

#[test]
fn restart_forgets_old_ref() {
    let table = DispatchFenceState::new();
    let issued = table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("issue");
    let fence_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    table.restart();
    let error = table
        .inspect(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 }
            }),
        )
        .expect_err("restart");
    assert_eq!(error.code, "FENCE_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_and_extra_key() {
    let table = DispatchFenceState::new();
    let issued = table.issue(&authority(), &issue_body(1, HASH, "fence-1")).expect("issue");
    let fence_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let other = FenceAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:fence".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .inspect(
            &other,
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 }
            }),
        )
        .expect_err("authority");
    assert_eq!(mismatch.code, "FENCE_AUTHORITY_INVALID");
    let extra = table
        .issue(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
                "effectRevision": 1,
                "inputHash": HASH,
                "idempotencyKey": "fence-2",
                "latest": true
            }),
        )
        .expect_err("extra");
    assert_eq!(extra.code, "FENCE_INPUT_INVALID");
    let hash_mismatch = table
        .assert_active(&authority(), &fence_id, "effect-1", 1, OTHER_HASH)
        .expect_err("hash");
    assert_eq!(hash_mismatch.code, "FENCE_MISMATCH");
}
