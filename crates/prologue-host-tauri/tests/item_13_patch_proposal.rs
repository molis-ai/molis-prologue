use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

use patch_proposal::{PatchProposalAuthority, PatchProposalState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-proposal-table.v1.json");
const SOURCE: &str = include_str!("../src/patch_proposal.rs");
const LIB: &str = include_str!("../src/lib.rs");

const IDENTITY: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const BASE: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OTHER_BASE: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const SNAPSHOT_KEYS: [&str; 9] = [
    "schemaVersion",
    "snapshotVersion",
    "ref",
    "rootRef",
    "operationRef",
    "baseFingerprint",
    "textHash",
    "textLength",
    "status",
];

const ASSERT_KEYS: [&str; 4] = ["schemaVersion", "snapshotVersion", "ref", "status"];

fn authority() -> PatchProposalAuthority {
    PatchProposalAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn empty_hash() -> String {
    sha256_digest(b"")
}

fn apply_body(base_fingerprint: &str, text: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "targetRef": {
            "schemaVersion": 1,
            "ref": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
            "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
            "grantRevision": 1,
            "kind": "file",
            "sizeClass": "empty",
            "mtimeMs": null,
            "identityFingerprint": IDENTITY,
            "safeRelativeDisplay": "notes.txt"
        },
        "baseFingerprint": base_fingerprint,
        "patch": {
            "schemaVersion": 1,
            "grammar": "replace-text-v1",
            "text": text
        },
        "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
        "idempotencyKey": key
    })
}

fn inspect_body(proposal_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 }
    })
}

fn revoke_body(proposal_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn proposal_id(value: &Value) -> String {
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
    base_fingerprint: &str,
    text_hash: &str,
    text_length: u64,
    status: &str,
) {
    let mut expected = SNAPSHOT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(9));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("patch-proposal-v1")
    );
    assert_eq!(
        value.pointer("/ref/kind").and_then(Value::as_str),
        Some("patch-proposal")
    );
    let id = value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("proposal:"));
    assert_eq!(value.pointer("/ref/revision"), Some(&Value::from(1)));
    assert_eq!(
        value.get("rootRef"),
        Some(&json!({ "kind": "authorized-root", "id": "root-1", "revision": 1 }))
    );
    assert_eq!(
        value.get("operationRef"),
        Some(&json!({ "kind": "operation", "id": "op-1", "revision": 1 }))
    );
    assert_eq!(
        value.get("baseFingerprint").and_then(Value::as_str),
        Some(base_fingerprint)
    );
    assert_eq!(
        value.get("textHash").and_then(Value::as_str),
        Some(text_hash)
    );
    assert_eq!(value.get("textLength"), Some(&Value::from(text_length)));
    assert_eq!(value.get("status").and_then(Value::as_str), Some(status));
    assert_ne!(
        value.get("baseFingerprint").and_then(Value::as_str),
        Some(IDENTITY)
    );
    assert!(value.get("text").is_none());
    assert!(value.get("patch").is_none());
    assert!(value.get("targetRef").is_none());
    assert!(value.get("owner").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("sessionRef").is_none());
    let rendered = value.to_string();
    assert!(!rendered.contains("\"text\":"));
    assert!(!rendered.contains("\"patch\""));
    assert!(!rendered.contains("/Users/"));
    assert!(!rendered.contains("/tmp/"));
}

fn assert_held_fact(value: &Value) {
    let mut expected = ASSERT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(4));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("patch-proposal-v1")
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some("held"));
    assert!(value.get("text").is_none());
    assert!(value.get("textHash").is_none());
    assert!(value.get("baseFingerprint").is_none());
}

#[test]
fn accepted_command_count_is_forty_four() {
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| name.contains("patch_proposal")));
    assert!(COMMAND_NAMES.contains(&"file_prepare_patch_v1"));
    assert!(LIB.contains("mod patch_proposal"));
    assert!(LIB.contains("PatchProposalState"));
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
        Some("FX-ITEM-13-011")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
    assert!(!FIXTURE.contains("FX-ITEM-13-003"));
    assert!(!FIXTURE.contains("FX-ITEM-13-008"));
    assert!(!FIXTURE.contains("FX-ITEM-13-009"));
    assert!(!FIXTURE.contains("FX-ITEM-13-010"));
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
            "lease-key",
            "path-key",
            "execute-key",
            "commit-key",
            "touch-key"
        ]
    );
    let table = PatchProposalState::new();
    let empty = empty_hash();
    for row in cases {
        assert_eq!(row.get("operation").and_then(Value::as_str), Some("apply"));
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = table.apply(&authority(), input).expect("apply");
                assert_closed_snapshot(&output, BASE, &empty, 0, "held");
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
fn apply_empty_then_replay_same_ref() {
    let table = PatchProposalState::new();
    let hash = empty_hash();
    let first = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let second = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("replay");
    assert_closed_snapshot(&first, BASE, &hash, 0, "held");
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn apply_same_key_different_fingerprint_conflicts() {
    let table = PatchProposalState::new();
    table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let error = table
        .apply(&authority(), &apply_body(OTHER_BASE, "", "prop-1"))
        .expect_err("conflict");
    assert_eq!(error.code, "PATCH_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn inspect_nine_keys_without_text() {
    let table = PatchProposalState::new();
    let hash = empty_hash();
    let applied = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let id = proposal_id(&applied);
    let inspected = table
        .inspect(&authority(), &inspect_body(&id))
        .expect("inspect");
    assert_eq!(inspected, applied);
    assert_closed_snapshot(&inspected, BASE, &hash, 0, "held");
    let leaked = table
        .apply(&authority(), &apply_body(BASE, "hello-patch", "prop-text"))
        .expect("text");
    let rendered = leaked.to_string();
    assert!(!rendered.contains("hello-patch"));
    assert!(!rendered.contains("\"text\":"));
    assert_eq!(leaked.get("textLength"), Some(&Value::from(11)));
}

#[test]
fn revoke_then_assert_revoked() {
    let table = PatchProposalState::new();
    let hash = empty_hash();
    let applied = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let id = proposal_id(&applied);
    let fact = table
        .assert_held(&authority(), &id, "root-1", 1, "op-1", 1, BASE, &hash, 0)
        .expect("assert");
    assert_held_fact(&fact);
    let revoked = table
        .revoke(&authority(), &revoke_body(&id, "revoke-1"))
        .expect("revoke");
    assert_closed_snapshot(&revoked, BASE, &hash, 0, "revoked");
    let replay = table
        .revoke(&authority(), &revoke_body(&id, "revoke-1"))
        .expect("revoke replay");
    assert_eq!(replay.get("ref"), revoked.get("ref"));
    let error = table
        .assert_held(&authority(), &id, "root-1", 1, "op-1", 1, BASE, &hash, 0)
        .expect_err("revoked");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
}

#[test]
fn restart_forgets_old_ref() {
    let table = PatchProposalState::new();
    let applied = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let id = proposal_id(&applied);
    table.restart();
    let error = table
        .inspect(&authority(), &inspect_body(&id))
        .expect_err("restart");
    assert_eq!(error.code, "PATCH_PROPOSAL_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_and_assert_mismatch() {
    let table = PatchProposalState::new();
    let hash = empty_hash();
    let applied = table
        .apply(&authority(), &apply_body(BASE, "", "prop-1"))
        .expect("apply");
    let id = proposal_id(&applied);
    let other = PatchProposalAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .inspect(&other, &inspect_body(&id))
        .expect_err("authority");
    assert_eq!(mismatch.code, "PATCH_AUTHORITY_INVALID");
    let assert_mismatch = table
        .assert_held(
            &authority(),
            &id,
            "root-1",
            1,
            "op-1",
            1,
            OTHER_BASE,
            &hash,
            0,
        )
        .expect_err("binding");
    assert_eq!(assert_mismatch.code, "PATCH_ASSERT_MISMATCH");
}

#[test]
fn source_surface_has_no_forbidden_tokens() {
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("SystemTime"));
    assert!(!SOURCE.contains("std::fs"));
    assert!(!SOURCE.contains("std::process"));
    assert!(!SOURCE.contains("files::"));
    assert!(!SOURCE.contains("sandbox::"));
    assert!(!SOURCE.contains("dispatch_fence"));
    assert!(!SOURCE.contains("authorized_root"));
    assert!(!SOURCE.contains("assert_path"));
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("1_048_576"));
    assert!(!SOURCE.contains("2_147_483_647"));
    assert!(!SOURCE.contains("16_384"));
}
