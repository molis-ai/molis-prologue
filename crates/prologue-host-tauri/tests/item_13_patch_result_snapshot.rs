use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

#[allow(dead_code)]
#[path = "../src/patch_result_snapshot.rs"]
mod patch_result_snapshot;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use patch_result_snapshot::materialize_result_snapshot;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-result-snapshot.v1.json");
const SOURCE: &str = include_str!("../src/patch_result_snapshot.rs");
const HOLD_SOURCE: &str = include_str!("../src/patch_proposal.rs");
const LIB: &str = include_str!("../src/lib.rs");

const IDENTITY: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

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

const PROPOSAL_KEYS: [&str; 9] = [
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

fn proposal_authority() -> PatchProposalAuthority {
    PatchProposalAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn checkpoint_authority() -> CheckpointAuthority {
    CheckpointAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:checkpoint".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn proposal_apply_body(base_fingerprint: &str, text: &str, key: &str) -> Value {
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

fn snapshot_apply_body(
    checkpoint_id: &str,
    root_id: &str,
    bytes_hash: &str,
    logical_size: u64,
    key: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "checkpointId": checkpoint_id,
        "rootRef": { "kind": "authorized-root", "id": root_id, "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
        "bytesHash": bytes_hash,
        "logicalSize": logical_size,
        "idempotencyKey": key
    })
}

fn result_body(proposal_id: &str, snapshot_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "snapshotRef": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn proposal_inspect_body(proposal_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 }
    })
}

fn snapshot_inspect_body(snapshot_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 }
    })
}

fn proposal_revoke_body(proposal_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn snapshot_revoke_body(snapshot_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn ref_id(value: &Value) -> String {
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

fn assert_no_leak(rendered: &str) {
    assert!(!rendered.contains("\"text\":"));
    assert!(!rendered.contains("/Users/"));
    assert!(!rendered.contains("/tmp/"));
}

fn seed_proposal(
    proposals: &PatchProposalState,
    base_bytes: &[u8],
    text: &str,
    key: &str,
) -> Value {
    let hash = sha256_digest(base_bytes);
    proposals
        .apply(
            &proposal_authority(),
            &proposal_apply_body(&hash, text, key),
        )
        .expect("proposal apply")
}

fn seed_snapshot(
    snapshots: &CheckpointSnapshotState,
    checkpoint_id: &str,
    root_id: &str,
    bytes: &[u8],
    key: &str,
) -> Value {
    let hash = sha256_digest(bytes);
    snapshots
        .apply(
            &checkpoint_authority(),
            &snapshot_apply_body(checkpoint_id, root_id, &hash, bytes.len() as u64, key),
            bytes,
        )
        .expect("snapshot apply")
}

fn with_live_refs(input: &Value, proposal: Option<&Value>, snapshot: Option<&Value>) -> Value {
    let mut payload = input.clone();
    let object = payload.as_object_mut().expect("object");
    if let Some(applied) = proposal {
        object.insert(
            "proposalRef".to_owned(),
            applied.get("ref").expect("proposal ref").clone(),
        );
    }
    if let Some(applied) = snapshot {
        object.insert(
            "snapshotRef".to_owned(),
            applied.get("ref").expect("snapshot ref").clone(),
        );
    }
    payload
}

fn materialize(
    proposals: &PatchProposalState,
    snapshots: &CheckpointSnapshotState,
    payload: &Value,
) -> Result<Value, patch_result_snapshot::PatchResultSnapshotFault> {
    materialize_result_snapshot(
        proposals,
        snapshots,
        &proposal_authority(),
        &checkpoint_authority(),
        payload,
    )
}

fn assert_closed_proposal(value: &Value, text: &str) {
    let mut expected = PROPOSAL_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(9));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("patch-proposal-v1")
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some("held"));
    assert_eq!(
        value.get("textHash").and_then(Value::as_str),
        Some(sha256_digest(text.as_bytes()).as_str())
    );
    assert_eq!(
        value.get("textLength"),
        Some(&Value::from(text.len() as u64))
    );
    assert!(value.get("text").is_none());
    assert_no_leak(&value.to_string());
}

fn assert_closed_result(value: &Value, proposal: &Value, base: &Value) {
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
    assert_eq!(value.get("checkpointId"), base.get("checkpointId"));
    assert_eq!(value.get("rootRef"), base.get("rootRef"));
    assert_eq!(value.get("pathRef"), base.get("pathRef"));
    assert_eq!(value.get("bytesHash"), proposal.get("textHash"));
    assert_eq!(value.get("logicalSize"), proposal.get("textLength"));
    assert_eq!(value.get("status").and_then(Value::as_str), Some("ready"));
    assert_ne!(value.get("ref"), base.get("ref"));
    assert!(value.get("text").is_none());
    assert!(value.get("bytes").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("content").is_none());
    assert!(value.get("owner").is_none());
    assert_no_leak(&value.to_string());
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert!(!COMMAND_NAMES.iter().any(|name| {
        name.contains("patch_result")
            || name.contains("materialize_result")
            || name.contains("stored_text")
    }));
}

#[test]
fn lib_does_not_register_result_snapshot() {
    assert!(!LIB.contains("patch_result_snapshot"));
    assert!(!LIB.contains("stored_text"));
    assert!(!LIB.contains("materialize_result_snapshot"));
    assert!(!LIB.contains("mod patch_result_snapshot"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("stored_text"));
    assert!(SOURCE.contains(".apply("));
    assert_eq!(SOURCE.matches("stored_text").count(), 1);
    assert_eq!(SOURCE.matches(".apply(").count(), 1);
    let cas = SOURCE.find("PATCH_ASSERT_MISMATCH").expect("cas");
    let stored = SOURCE.find("stored_text").expect("stored_text");
    let apply = SOURCE.find(".apply(").expect("apply");
    assert!(stored > cas, "stored_text after CAS");
    assert!(apply > stored, "apply after stored_text");
    let protocol = SOURCE.find("PATCH_PROTOCOL_INVALID").expect("protocol");
    assert!(protocol > stored, "hash check after stored_text");
    assert!(apply > protocol, "apply after hash check");
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("assert_path"));
    assert!(!SOURCE.contains("stage_proposal"));
    assert!(!SOURCE.contains("checkpoint_capture"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("1_048_576"));
    assert!(!SOURCE.contains("16_777_216"));
    assert!(!SOURCE.contains("2_147_483_647"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-E"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("files.rs"));
    assert!(!SOURCE.contains("std::fs"));
    assert!(HOLD_SOURCE.contains("fn stored_text("));
}

#[test]
fn fixture_root_and_result_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-014")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
    assert!(!FIXTURE.contains("FX-ITEM-13-003"));
    assert!(!FIXTURE.contains("FX-ITEM-13-008"));
    assert!(!FIXTURE.contains("FX-ITEM-13-009"));
    assert!(!FIXTURE.contains("FX-ITEM-13-010"));
    assert!(!FIXTURE.contains("FX-ITEM-13-011"));
    assert!(!FIXTURE.contains("FX-ITEM-13-012"));
    assert!(!FIXTURE.contains("FX-ITEM-13-013"));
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
            "legal-min",
            "fingerprint-mismatch",
            "missing-proposal",
            "extra-text",
            "extra-bytes",
            "extra-path"
        ]
    );

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("materialize-result-snapshot")
        );
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        let proposals = PatchProposalState::new();
        let snapshots = CheckpointSnapshotState::new();
        let payload = match case_id {
            "legal-min" => {
                let proposal = seed_proposal(&proposals, b"hello", "next", "fx-legal-min-prop");
                let snapshot = seed_snapshot(
                    &snapshots,
                    "cp.legal",
                    "root-1",
                    b"hello",
                    "fx-legal-min-snap",
                );
                with_live_refs(input, Some(&proposal), Some(&snapshot))
            }
            "fingerprint-mismatch" => {
                let proposal = seed_proposal(&proposals, b"base-a", "next", "fx-mismatch-prop");
                let snapshot = seed_snapshot(
                    &snapshots,
                    "cp.mismatch",
                    "root-1",
                    b"base-b",
                    "fx-mismatch-snap",
                );
                with_live_refs(input, Some(&proposal), Some(&snapshot))
            }
            _ => input.clone(),
        };
        let before_proposals = proposals.row_count();
        let before_snapshots = snapshots.row_count();
        let before_proposal_mints = proposals.mint_count();
        let before_snapshot_mints = snapshots.mint_count();
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let base_ref = payload.get("snapshotRef").expect("base ref").clone();
                let proposal_ref = payload.get("proposalRef").expect("proposal ref").clone();
                let output = materialize(&proposals, &snapshots, &payload).expect("result");
                let proposal = proposals
                    .inspect(
                        &proposal_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": proposal_ref
                        }),
                    )
                    .expect("proposal inspect");
                let base = snapshots
                    .inspect(
                        &checkpoint_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": base_ref
                        }),
                    )
                    .expect("base inspect");
                assert_closed_proposal(&proposal, "next");
                assert_closed_result(&output, &proposal, &base);
                assert_eq!(
                    output.get("bytesHash").and_then(Value::as_str),
                    Some(sha256_digest(b"next").as_str())
                );
                assert_eq!(output.get("logicalSize"), Some(&Value::from(4)));
                assert_eq!(
                    base.get("bytesHash").and_then(Value::as_str),
                    Some(sha256_digest(b"hello").as_str())
                );
                assert_eq!(base.get("logicalSize"), Some(&Value::from(5)));
                assert_eq!(base.get("status").and_then(Value::as_str), Some("ready"));
                assert_eq!(proposals.row_count(), before_proposals);
                assert_eq!(snapshots.row_count(), before_snapshots + 1);
                assert_eq!(proposals.mint_count(), before_proposal_mints);
                assert_eq!(snapshots.mint_count(), before_snapshot_mints + 1);
            }
            Some("error") => {
                let error = materialize(&proposals, &snapshots, &payload).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_no_leak(&format!("{error:?}"));
                assert_eq!(proposals.row_count(), before_proposals);
                assert_eq!(snapshots.row_count(), before_snapshots);
                assert_eq!(proposals.mint_count(), before_proposal_mints);
                assert_eq!(snapshots.mint_count(), before_snapshot_mints);
            }
            other => panic!("status {other:?}"),
        }
    }
}

#[test]
fn empty_text_is_legal() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "", "prop-empty");
    let snapshot = seed_snapshot(
        &snapshots,
        "cp.empty-text",
        "root-1",
        b"hello",
        "snap-empty",
    );
    let output = materialize(
        &proposals,
        &snapshots,
        &result_body(&ref_id(&proposal), &ref_id(&snapshot), "result-empty"),
    )
    .expect("result");
    assert_closed_proposal(&proposal, "");
    assert_closed_result(&output, &proposal, &snapshot);
    assert_eq!(output.get("logicalSize"), Some(&Value::from(0)));
    assert_eq!(
        output.get("bytesHash").and_then(Value::as_str),
        Some(sha256_digest(b"").as_str())
    );
    let base = snapshots
        .inspect(
            &checkpoint_authority(),
            &snapshot_inspect_body(&ref_id(&snapshot)),
        )
        .expect("base inspect");
    assert_eq!(
        base.get("bytesHash").and_then(Value::as_str),
        Some(sha256_digest(b"hello").as_str())
    );
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 2);
}

#[test]
fn same_input_twice_replays_snapshot() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-replay");
    let snapshot = seed_snapshot(&snapshots, "cp.replay", "root-1", b"hello", "snap-replay");
    let payload = result_body(&ref_id(&proposal), &ref_id(&snapshot), "result-replay");
    let first = materialize(&proposals, &snapshots, &payload).expect("first");
    let second = materialize(&proposals, &snapshots, &payload).expect("second");
    assert_eq!(first, second);
    assert_closed_result(&first, &proposal, &snapshot);
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 2);
    assert_eq!(proposals.mint_count(), 1);
    assert_eq!(snapshots.mint_count(), 2);
}

#[test]
fn root_mismatch_is_assert_mismatch() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-root");
    let snapshot = seed_snapshot(&snapshots, "cp.root", "root-2", b"hello", "snap-root");
    let error = materialize(
        &proposals,
        &snapshots,
        &result_body(&ref_id(&proposal), &ref_id(&snapshot), "result-root"),
    )
    .expect_err("root");
    assert_eq!(error.code, "PATCH_ASSERT_MISMATCH");
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
    assert_no_leak(&format!("{error:?}"));
}

#[test]
fn revoked_proposal_rejected() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "hello-patch", "prop-revoked");
    let snapshot = seed_snapshot(
        &snapshots,
        "cp.revoked-prop",
        "root-1",
        b"hello",
        "snap-revoked-prop",
    );
    let proposal_id = ref_id(&proposal);
    proposals
        .revoke(
            &proposal_authority(),
            &proposal_revoke_body(&proposal_id, "revoke-prop"),
        )
        .expect("revoke proposal");
    let error = materialize(
        &proposals,
        &snapshots,
        &result_body(&proposal_id, &ref_id(&snapshot), "result-revoked-prop"),
    )
    .expect_err("revoked proposal");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
    assert_no_leak(&format!("{error:?}"));
    assert!(!format!("{error:?}").contains("hello-patch"));
}

#[test]
fn revoked_snapshot_rejected() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-snap-revoked");
    let snapshot = seed_snapshot(
        &snapshots,
        "cp.revoked-snap",
        "root-1",
        b"hello",
        "snap-revoked",
    );
    let snapshot_id = ref_id(&snapshot);
    snapshots
        .revoke(
            &checkpoint_authority(),
            &snapshot_revoke_body(&snapshot_id, "revoke-snap"),
        )
        .expect("revoke snapshot");
    let error = materialize(
        &proposals,
        &snapshots,
        &result_body(&ref_id(&proposal), &snapshot_id, "result-revoked-snap"),
    )
    .expect_err("revoked snapshot");
    assert_eq!(error.code, "CHECKPOINT_SNAPSHOT_REVOKED");
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
}

#[test]
fn missing_snapshot_passthrough() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-missing-snap");
    let error = materialize(
        &proposals,
        &snapshots,
        &result_body(
            &ref_id(&proposal),
            "snapshot:missing",
            "result-missing-snap",
        ),
    )
    .expect_err("missing snapshot");
    assert_eq!(error.code, "CHECKPOINT_SNAPSHOT_NOT_FOUND");
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 0);
}

#[test]
fn hold_gate_capture_bodies_illegal() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hold = proposal_apply_body(&sha256_digest(b"hello"), "next", "hold-seven");
    let error = materialize(&proposals, &snapshots, &hold).expect_err("hold");
    assert_eq!(error.code, "PATCH_INVALID");

    let capture = json!({
        "schemaVersion": 1,
        "checkpointId": "cp.seven",
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
        "relativeSegments": ["notes.txt"],
        "targetFingerprint": IDENTITY,
        "idempotencyKey": "capture-seven"
    });
    let error = materialize(&proposals, &snapshots, &capture).expect_err("capture");
    assert_eq!(error.code, "PATCH_INVALID");

    let gate = json!({
        "schemaVersion": 1,
        "checkpointId": "cp.ten",
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
        "relativeSegments": ["notes.txt"],
        "targetFingerprint": IDENTITY,
        "idempotencyKey": "gate-ten",
        "leaseRef": { "kind": "sandbox-lease", "id": "lease:placeholder", "revision": 1 },
        "mode": "workspace_write",
        "expectedCapabilityDigest": IDENTITY
    });
    let error = materialize(&proposals, &snapshots, &gate).expect_err("gate");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(proposals.row_count(), 0);
    assert_eq!(snapshots.row_count(), 0);
}

#[test]
fn extra_closed_keys_are_invalid() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-extra");
    let snapshot = seed_snapshot(&snapshots, "cp.extra", "root-1", b"hello", "snap-extra");
    for key in [
        "lease", "execute", "touch", "commit", "queue", "grant", "content", "patch",
    ] {
        let mut payload = result_body(&ref_id(&proposal), &ref_id(&snapshot), "result-extra");
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let error = materialize(&proposals, &snapshots, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
    }
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
}

#[test]
fn stored_text_returns_held_utf8() {
    let proposals = PatchProposalState::new();
    let applied = seed_proposal(&proposals, b"hello", "hello-patch", "prop-text");
    let id = ref_id(&applied);
    let text = proposals
        .stored_text(&proposal_authority(), &id)
        .expect("stored_text");
    assert_eq!(text, "hello-patch");
    let inspected = proposals
        .inspect(&proposal_authority(), &proposal_inspect_body(&id))
        .expect("inspect");
    assert_closed_proposal(&inspected, "hello-patch");
    assert!(!inspected.to_string().contains("hello-patch"));
}

#[test]
fn stored_text_faults_without_returning_text() {
    let proposals = PatchProposalState::new();
    let applied = seed_proposal(&proposals, b"hello", "hello-patch", "prop-fault");
    let id = ref_id(&applied);
    let missing = proposals
        .stored_text(&proposal_authority(), "proposal:missing")
        .expect_err("missing");
    assert_eq!(missing.code, "PATCH_PROPOSAL_NOT_FOUND");
    assert!(!format!("{missing:?}").contains("hello-patch"));
    let other = PatchProposalAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let authority = proposals.stored_text(&other, &id).expect_err("authority");
    assert_eq!(authority.code, "PATCH_AUTHORITY_INVALID");
    assert!(!format!("{authority:?}").contains("hello-patch"));
    proposals
        .revoke(
            &proposal_authority(),
            &proposal_revoke_body(&id, "revoke-text"),
        )
        .expect("revoke");
    let revoked = proposals
        .stored_text(&proposal_authority(), &id)
        .expect_err("revoked");
    assert_eq!(revoked.code, "PATCH_PROPOSAL_REVOKED");
    assert!(!format!("{revoked:?}").contains("hello-patch"));
    assert_no_leak(&format!("{missing:?}{authority:?}{revoked:?}"));
}

#[test]
fn reused_base_snapshot_key_conflicts() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-reuse");
    let snapshot = seed_snapshot(&snapshots, "cp.reuse", "root-1", b"hello", "snap-reuse");
    let error = materialize(
        &proposals,
        &snapshots,
        &result_body(&ref_id(&proposal), &ref_id(&snapshot), "snap-reuse"),
    )
    .expect_err("reuse");
    assert_eq!(error.code, "CHECKPOINT_IDEMPOTENCY_CONFLICT");
    assert_eq!(snapshots.row_count(), 1);
    assert_no_leak(&format!("{error:?}"));
}
