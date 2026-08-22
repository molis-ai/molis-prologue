use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

#[allow(dead_code)]
#[path = "../src/staged_patch.rs"]
mod staged_patch;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use staged_patch::stage_proposal;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/staged-patch.v1.json");
const SOURCE: &str = include_str!("../src/staged_patch.rs");
const LIB: &str = include_str!("../src/lib.rs");

const IDENTITY: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const FACT_KEYS: [&str; 8] = [
    "schemaVersion",
    "snapshotVersion",
    "proposalRef",
    "snapshotRef",
    "baseFingerprint",
    "nextFingerprint",
    "nextLogicalSize",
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

fn stage_body(proposal_id: &str, snapshot_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "snapshotRef": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 },
        "idempotencyKey": key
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

fn assert_closed_fact(value: &Value, proposal: &Value, snapshot: &Value) {
    let mut expected = FACT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(8));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("staged-patch-v1")
    );
    assert_eq!(value.get("proposalRef"), proposal.get("ref"));
    assert_eq!(value.get("snapshotRef"), snapshot.get("ref"));
    assert_eq!(
        value.pointer("/proposalRef/kind").and_then(Value::as_str),
        Some("patch-proposal")
    );
    let proposal_id = value
        .pointer("/proposalRef/id")
        .and_then(Value::as_str)
        .expect("proposal id");
    assert!(proposal_id.starts_with("proposal:"));
    assert_eq!(
        value.pointer("/proposalRef/revision"),
        Some(&Value::from(1))
    );
    assert_eq!(
        value.pointer("/snapshotRef/kind").and_then(Value::as_str),
        Some("checkpoint-snapshot")
    );
    let snapshot_id = value
        .pointer("/snapshotRef/id")
        .and_then(Value::as_str)
        .expect("snapshot id");
    assert!(snapshot_id.starts_with("snapshot:"));
    assert_eq!(
        value.pointer("/snapshotRef/revision"),
        Some(&Value::from(1))
    );
    assert_eq!(
        value.get("baseFingerprint"),
        proposal.get("baseFingerprint")
    );
    assert_eq!(value.get("baseFingerprint"), snapshot.get("bytesHash"));
    assert_eq!(value.get("nextFingerprint"), proposal.get("textHash"));
    assert_eq!(value.get("nextLogicalSize"), proposal.get("textLength"));
    assert_eq!(value.get("status").and_then(Value::as_str), Some("staged"));
    assert!(value.get("idempotencyKey").is_none());
    assert!(value.get("text").is_none());
    assert!(value.get("bytes").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("owner").is_none());
    assert_no_leak(&value.to_string());
}

fn stage(
    proposals: &PatchProposalState,
    snapshots: &CheckpointSnapshotState,
    payload: &Value,
) -> Result<Value, staged_patch::StagedPatchFault> {
    stage_proposal(
        proposals,
        snapshots,
        &proposal_authority(),
        &checkpoint_authority(),
        payload,
    )
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| { name.contains("staged_patch") || name.contains("stage_proposal") }));
}

#[test]
fn lib_does_not_register_staged_patch() {
    assert!(!LIB.contains("staged_patch"));
    assert!(!LIB.contains("mod staged_patch"));
    assert!(!LIB.contains("stage_proposal"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains(".inspect("));
    assert_eq!(SOURCE.matches(".inspect(").count(), 2);
    let first = SOURCE.find(".inspect(").expect("first inspect");
    assert!(SOURCE[..first].contains("proposals"));
    let rest = &SOURCE[first + ".inspect(".len()..];
    let second_at = rest.find(".inspect(").expect("second inspect");
    assert!(rest[..second_at].contains("snapshots"));
    assert!(!SOURCE.contains("stored_text"));
    assert!(!SOURCE.contains(".apply("));
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("assert_held"));
    assert!(!SOURCE.contains("assert_ready"));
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
}

#[test]
fn fixture_root_and_stage_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-013")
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
    assert!(!FIXTURE.contains("FX-ITEM-13-014"));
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
            Some("stage-proposal")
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
                let output = stage(&proposals, &snapshots, &payload).expect("stage");
                let proposal = proposals
                    .inspect(
                        &proposal_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": output.get("proposalRef").expect("proposalRef")
                        }),
                    )
                    .expect("proposal inspect");
                let snapshot = snapshots
                    .inspect(
                        &checkpoint_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": output.get("snapshotRef").expect("snapshotRef")
                        }),
                    )
                    .expect("snapshot inspect");
                assert_closed_fact(&output, &proposal, &snapshot);
                assert_eq!(proposal.get("textLength"), Some(&Value::from(4)));
                assert_eq!(snapshot.get("logicalSize"), Some(&Value::from(5)));
                assert_ne!(output.get("nextLogicalSize"), snapshot.get("logicalSize"));
            }
            Some("error") => {
                let error = stage(&proposals, &snapshots, &payload).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_no_leak(&format!("{error:?}"));
            }
            other => panic!("status {other:?}"),
        }
        assert_eq!(proposals.row_count(), before_proposals);
        assert_eq!(snapshots.row_count(), before_snapshots);
        assert_eq!(proposals.mint_count(), before_proposal_mints);
        assert_eq!(snapshots.mint_count(), before_snapshot_mints);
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
    let output = stage(
        &proposals,
        &snapshots,
        &stage_body(&ref_id(&proposal), &ref_id(&snapshot), "stage-empty"),
    )
    .expect("stage");
    assert_closed_fact(&output, &proposal, &snapshot);
    assert_eq!(output.get("nextLogicalSize"), Some(&Value::from(0)));
    assert_eq!(
        output.get("nextFingerprint").and_then(Value::as_str),
        Some(sha256_digest(b"").as_str())
    );
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
}

#[test]
fn same_input_twice_identical_fact() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-replay");
    let snapshot = seed_snapshot(&snapshots, "cp.replay", "root-1", b"hello", "snap-replay");
    let payload = stage_body(&ref_id(&proposal), &ref_id(&snapshot), "stage-replay");
    let first = stage(&proposals, &snapshots, &payload).expect("first");
    let second = stage(&proposals, &snapshots, &payload).expect("second");
    assert_eq!(first, second);
    assert_closed_fact(&first, &proposal, &snapshot);
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
    assert_eq!(proposals.mint_count(), 1);
    assert_eq!(snapshots.mint_count(), 1);
}

#[test]
fn root_mismatch_is_assert_mismatch() {
    let proposals = PatchProposalState::new();
    let snapshots = CheckpointSnapshotState::new();
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-root");
    let snapshot = seed_snapshot(&snapshots, "cp.root", "root-2", b"hello", "snap-root");
    let error = stage(
        &proposals,
        &snapshots,
        &stage_body(&ref_id(&proposal), &ref_id(&snapshot), "stage-root"),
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
    let proposal = seed_proposal(&proposals, b"hello", "next", "prop-revoked");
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
    let error = stage(
        &proposals,
        &snapshots,
        &stage_body(&proposal_id, &ref_id(&snapshot), "stage-revoked-prop"),
    )
    .expect_err("revoked proposal");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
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
    let error = stage(
        &proposals,
        &snapshots,
        &stage_body(&ref_id(&proposal), &snapshot_id, "stage-revoked-snap"),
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
    let error = stage(
        &proposals,
        &snapshots,
        &stage_body(&ref_id(&proposal), "snapshot:missing", "stage-missing-snap"),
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
    let error = stage(&proposals, &snapshots, &hold).expect_err("hold");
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
    let error = stage(&proposals, &snapshots, &capture).expect_err("capture");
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
    let error = stage(&proposals, &snapshots, &gate).expect_err("gate");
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
        let mut payload = stage_body(&ref_id(&proposal), &ref_id(&snapshot), "stage-extra");
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let error = stage(&proposals, &snapshots, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
    }
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
}
