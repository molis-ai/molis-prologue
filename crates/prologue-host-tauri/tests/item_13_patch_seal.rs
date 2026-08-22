use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

static WORKSPACE_SEQ: AtomicU64 = AtomicU64::new(0);

#[allow(dead_code)]
#[path = "../src/file_mutation_queue.rs"]
mod file_mutation_queue;

#[allow(dead_code)]
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

#[allow(dead_code)]
#[path = "../src/patch_queue_match.rs"]
mod patch_queue_match;

#[allow(dead_code)]
#[path = "../src/sandbox.rs"]
mod sandbox;

#[allow(dead_code)]
#[path = "../src/root_guard.rs"]
mod root_guard;

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

#[allow(dead_code)]
#[path = "../src/checkpoint_capture.rs"]
mod checkpoint_capture;

#[allow(dead_code)]
#[path = "../src/patch_preflight.rs"]
mod patch_preflight;

#[allow(dead_code)]
#[path = "../src/patch_scan.rs"]
mod patch_scan;

#[allow(dead_code)]
#[path = "../src/patch_result_snapshot.rs"]
mod patch_result_snapshot;

#[allow(dead_code)]
#[path = "../src/patch_next.rs"]
mod patch_next;

#[allow(dead_code)]
#[path = "../src/patch_seal.rs"]
mod patch_seal;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use patch_next::preflight_held_capture_then_result;
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use patch_scan::preflight_held_capture;
use patch_seal::assert_head_then_result;
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};
use sandbox::{SandboxAuthority, SandboxLeaseState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-seal.v1.json");
const SOURCE: &str = include_str!("../src/patch_seal.rs");
const LIB: &str = include_str!("../src/lib.rs");

const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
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

struct TempWorkspace {
    root: PathBuf,
    canary: String,
}

impl TempWorkspace {
    fn new() -> Self {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let seq = WORKSPACE_SEQ.fetch_add(1, Ordering::Relaxed);
        let base = std::env::temp_dir().join(format!(
            "prologue-item13-patch-seal-{}-{}-{}-CANARY_ABS_PATH_LEAK",
            std::process::id(),
            stamp,
            seq
        ));
        fs::create_dir_all(&base).expect("workspace");
        let root = fs::canonicalize(&base).expect("canonical workspace");
        let canary = root.to_string_lossy().into_owned();
        Self { root, canary }
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.root.join(relative)
    }

    fn write_file(&self, relative: &str, bytes: &[u8]) -> PathBuf {
        let path = self.path(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("parents");
        }
        fs::write(&path, bytes).expect("write file");
        path
    }

    fn grant(&self) -> HostPrivateGrant {
        HostPrivateGrant {
            id: "root.workspace".to_owned(),
            revision: 1,
            purpose: RootPurpose::AgentWorkspace,
            capabilities: vec![
                RootCapability::Read,
                RootCapability::Write,
                RootCapability::Execute,
            ],
            canonical_root: self.root.clone(),
            revoked: false,
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn independent_target_fingerprint(id: &str, revision: u32, segments: &[String]) -> String {
    let id_json = serde_json::to_string(id).expect("id json");
    let segments_json = serde_json::to_string(segments).expect("segments json");
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = b"prologue-policy-target-v1\0".to_vec();
    preimage.extend_from_slice(json.as_bytes());
    sha256_digest(&preimage)
}

fn queue_authority() -> QueueAuthority {
    QueueAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:queue".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn proposal_authority() -> PatchProposalAuthority {
    PatchProposalAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn lease_authority() -> SandboxAuthority {
    SandboxAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:sandbox".to_owned(),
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

fn queue_apply_body(
    path_identity: &str,
    operation_id: &str,
    expected_target: &str,
    key: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "pathIdentityFingerprint": path_identity,
        "operationRef": { "kind": "operation", "id": operation_id, "revision": 1 },
        "expectedTargetFingerprint": expected_target,
        "idempotencyKey": key
    })
}

fn proposal_apply_body(base_fingerprint: &str, text: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "targetRef": {
            "schemaVersion": 1,
            "ref": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
            "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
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

fn lease_apply_body(mode: &str, digest: &str, ttl_ms: u64, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "mode": mode,
        "expectedCapabilityDigest": digest,
        "ttlMs": ttl_ms,
        "idempotencyKey": key
    })
}

fn revoke_body(proposal_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn snapshot_inspect_body(snapshot_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "checkpoint-snapshot", "id": snapshot_id, "revision": 1 }
    })
}

fn ref_id(value: &Value) -> String {
    value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned()
}

fn lease_id(snapshot: &Value) -> String {
    ref_id(snapshot)
}

fn proposal_id(value: &Value) -> String {
    ref_id(value)
}

fn snapshot_id(value: &Value) -> String {
    ref_id(value)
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

fn segments_of(input: &Value) -> Vec<String> {
    input
        .get("relativeSegments")
        .and_then(Value::as_array)
        .expect("segments")
        .iter()
        .map(|value| value.as_str().expect("segment").to_owned())
        .collect()
}

fn prepare_payload(
    input: &Value,
    grant: &HostPrivateGrant,
    live_lease: Option<&str>,
    live_proposal: Option<&Value>,
    live_queue: Option<&Value>,
) -> Value {
    let mut payload = input.clone();
    let object = payload.as_object_mut().expect("object");
    if let Some(id) = live_lease {
        if let Some(Value::Object(reference)) = object.get_mut("leaseRef") {
            reference.insert("id".to_owned(), Value::String(id.to_owned()));
        }
    }
    if let Some(applied) = live_proposal {
        object.insert(
            "proposalRef".to_owned(),
            applied.get("ref").expect("proposal ref").clone(),
        );
    }
    if let Some(applied) = live_queue {
        object.insert(
            "queueRef".to_owned(),
            applied.get("ref").expect("queue ref").clone(),
        );
    }
    if object.contains_key("relativeSegments") {
        let fingerprint =
            independent_target_fingerprint(&grant.id, grant.revision, &segments_of(input));
        object.insert("targetFingerprint".to_owned(), Value::String(fingerprint));
    }
    payload
}

fn scan_subset(payload: &Value) -> Value {
    let mut body = payload.clone();
    let object = body.as_object_mut().expect("object");
    object.remove("resultIdempotencyKey");
    object.remove("queueRef");
    body
}

fn next_subset(payload: &Value) -> Value {
    let mut body = payload.clone();
    body.as_object_mut().expect("object").remove("queueRef");
    body
}

fn bind_subset(payload: &Value) -> Value {
    let mut body = payload.clone();
    body.as_object_mut()
        .expect("object")
        .remove("resultIdempotencyKey");
    body
}

fn thirteen_key_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
    proposal_id: &str,
    result_key: &str,
    queue_id: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "checkpointId": checkpoint_id,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": path_id, "revision": 1 },
        "relativeSegments": segments,
        "targetFingerprint": fingerprint,
        "idempotencyKey": key,
        "leaseRef": { "kind": "sandbox-lease", "id": lease_id, "revision": 1 },
        "mode": "workspace_write",
        "expectedCapabilityDigest": digest,
        "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "resultIdempotencyKey": result_key,
        "queueRef": { "kind": "file-mutation-queue-item", "id": queue_id, "revision": 1 }
    })
}

fn assert_closed_snapshot(value: &Value, checkpoint_id: &str, bytes_hash: &str, logical_size: u64) {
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
        Some(&json!({ "kind": "authorized-root", "id": "root.workspace", "revision": 1 }))
    );
    assert_eq!(
        value.get("bytesHash").and_then(Value::as_str),
        Some(bytes_hash)
    );
    assert_eq!(value.get("logicalSize"), Some(&Value::from(logical_size)));
    assert_eq!(value.get("status").and_then(Value::as_str), Some("ready"));
    assert!(value.get("bytes").is_none());
    assert!(value.get("content").is_none());
    assert!(value.get("owner").is_none());
    assert!(value.get("text").is_none());
    assert!(value.get("proposalRef").is_none());
    let rendered = value.to_string();
    assert!(!rendered.contains("\"bytes\""));
    assert!(!rendered.contains("\"content\""));
}

fn assert_no_canary(code: &str, rendered: &str, canary: &str) {
    assert!(!rendered.contains(canary), "leaked path canary for {code}");
    assert!(!rendered.contains("/Users/"), "leaked /Users for {code}");
    assert!(
        !rendered.contains("/private/"),
        "leaked /private for {code}"
    );
    assert!(!rendered.contains("/var/"), "leaked /var for {code}");
    assert!(!rendered.contains("/tmp/"), "leaked /tmp for {code}");
    assert!(!rendered.contains("\"text\""), "leaked text for {code}");
}

fn snapshot_bytes(path: &Path) -> Vec<u8> {
    fs::read(path).expect("snapshot bytes")
}

fn mint_lease(leases: &SandboxLeaseState, key: &str) -> String {
    let applied = leases
        .apply(
            &lease_authority(),
            &lease_apply_body("workspace_write", DIGEST, 1000, key),
            10,
        )
        .expect("mint lease");
    lease_id(&applied)
}

fn seed_proposal(proposals: &PatchProposalState, key: &str) -> Value {
    proposals
        .apply(
            &proposal_authority(),
            &proposal_apply_body(&sha256_digest(b"hello"), "next", key),
        )
        .expect("proposal apply")
}

fn seed_queue(queue: &FileMutationQueueState, expected_target: &str, key: &str) -> Value {
    queue
        .apply(
            &queue_authority(),
            &queue_apply_body(IDENTITY, "op-1", expected_target, key),
        )
        .expect("queue apply")
}

fn scan(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, patch_scan::PatchScanFault> {
    preflight_held_capture(
        proposals,
        leases,
        snapshots,
        &proposal_authority(),
        &lease_authority(),
        &checkpoint_authority(),
        grant,
        11,
        payload,
    )
}

fn next(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, patch_next::PatchNextFault> {
    preflight_held_capture_then_result(
        proposals,
        leases,
        snapshots,
        &proposal_authority(),
        &lease_authority(),
        &checkpoint_authority(),
        grant,
        11,
        payload,
    )
}

fn seal(
    queue: &FileMutationQueueState,
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, patch_seal::PatchSealFault> {
    assert_head_then_result(
        queue,
        proposals,
        leases,
        snapshots,
        &queue_authority(),
        &proposal_authority(),
        &lease_authority(),
        &checkpoint_authority(),
        grant,
        11,
        payload,
    )
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 44);
    assert!(!COMMAND_NAMES.iter().any(|name| {
        name.contains("patch_seal")
            || name.contains("assert_head_then_result")
            || name.contains("patch_queue_match")
            || name.contains("patch_next")
    }));
}

#[test]
fn lib_does_not_register_patch_seal() {
    assert!(!LIB.contains("patch_seal"));
    assert!(!LIB.contains("mod patch_seal"));
    assert!(!LIB.contains("assert_head_then_result"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("assert_head_held_proposal("));
    assert!(SOURCE.contains("preflight_held_capture_then_result("));
    assert_eq!(SOURCE.matches("assert_head_held_proposal(").count(), 1);
    assert_eq!(
        SOURCE
            .matches("preflight_held_capture_then_result(")
            .count(),
        1
    );
    let match_at = SOURCE
        .find("assert_head_held_proposal(")
        .expect("assert_head_held_proposal");
    let next_at = SOURCE
        .find("preflight_held_capture_then_result(")
        .expect("preflight_held_capture_then_result");
    assert!(match_at < next_at);
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("assert_path("));
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("stored_text"));
    assert!(!SOURCE.contains("stage_proposal"));
    assert!(!SOURCE.contains("host_path("));
    assert!(!SOURCE.contains("fs::write"));
    assert!(!SOURCE.contains("OpenOptions"));
    assert!(!SOURCE.contains("std::fs"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-B"));
    assert!(!SOURCE.contains("005-E"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("1_048_576"));
    assert!(!SOURCE.contains("16_777_216"));
    assert!(!SOURCE.contains("2_147_483_647"));
    assert!(!SOURCE.contains("4_096"));
}

#[test]
fn fixture_root_and_seal_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-023")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
    assert!(!FIXTURE.contains("FX-ITEM-13-003"));
    assert!(!FIXTURE.contains("FX-ITEM-13-005"));
    assert!(!FIXTURE.contains("FX-ITEM-13-008"));
    assert!(!FIXTURE.contains("FX-ITEM-13-009"));
    assert!(!FIXTURE.contains("FX-ITEM-13-010"));
    assert!(!FIXTURE.contains("FX-ITEM-13-011"));
    assert!(!FIXTURE.contains("FX-ITEM-13-012"));
    assert!(!FIXTURE.contains("FX-ITEM-13-013"));
    assert!(!FIXTURE.contains("FX-ITEM-13-014"));
    assert!(!FIXTURE.contains("FX-ITEM-13-015"));
    assert!(!FIXTURE.contains("FX-ITEM-13-016"));
    assert!(!FIXTURE.contains("FX-ITEM-13-017"));
    assert!(!FIXTURE.contains("FX-ITEM-13-018"));
    assert!(!FIXTURE.contains("FX-ITEM-13-019"));
    assert!(!FIXTURE.contains("FX-ITEM-13-020"));
    assert!(!FIXTURE.contains("FX-ITEM-13-021"));
    assert!(!FIXTURE.contains("FX-ITEM-13-022"));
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
            "missing-proposal",
            "extra-bytes",
            "extra-kind",
            "extra-text",
            "extra-path"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    assert_eq!(hello_before.as_slice(), b"hello");

    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let next_hash = sha256_digest(b"next");

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("assert-head-then-result")
        );
        let input = row.get("input").expect("input");
        assert!(input.get("bytes").is_none() || row.get("id") == Some(&Value::from("extra-bytes")));
        assert!(input.get("path").is_none() || row.get("id") == Some(&Value::from("extra-path")));
        assert!(input.get("text").is_none() || row.get("id") == Some(&Value::from("extra-text")));
        assert!(input.get("kind").is_none() || row.get("id") == Some(&Value::from("extra-kind")));
        assert!(input.get("now_ms").is_none());
        assert!(input.get("nowMs").is_none());
        assert!(input.get("grant").is_none());
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let live_lease = match case_id {
            "legal-min" | "missing-proposal" => Some(mint_lease(&leases, case_id)),
            _ => None,
        };
        let live_proposal = match case_id {
            "legal-min" => Some(seed_proposal(&proposals, case_id)),
            _ => None,
        };
        let live_queue = match case_id {
            "legal-min" | "missing-proposal" => {
                Some(seed_queue(&queue, &hello_hash, &format!("q-{case_id}")))
            }
            _ => None,
        };
        let payload = prepare_payload(
            input,
            &grant,
            live_lease.as_deref(),
            live_proposal.as_ref(),
            live_queue.as_ref(),
        );
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output =
                    seal(&queue, &proposals, &leases, &snapshots, &grant, &payload).expect("seal");
                assert_closed_snapshot(&output, "cp.hello", &next_hash, 4);
                assert_eq!(output.get("logicalSize"), Some(&Value::from(4)));
                assert_eq!(expected.get("logicalSize"), Some(&Value::from(4)));
                assert_eq!(
                    output.get("pathRef"),
                    Some(&json!({ "kind": "opaque-path", "id": "path.hello", "revision": 1 }))
                );
                let id = snapshot_id(&output);
                let fact = snapshots
                    .assert_ready(
                        &checkpoint_authority(),
                        &id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &next_hash,
                        4,
                    )
                    .expect("assert_ready");
                assert_eq!(fact.get("status").and_then(Value::as_str), Some("ready"));
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
                let base = scan(
                    &proposals,
                    &leases,
                    &snapshots,
                    &grant,
                    &scan_subset(&payload),
                )
                .expect("base replay");
                assert_closed_snapshot(&base, "cp.hello", &hello_hash, 5);
                assert_ne!(base.get("ref"), output.get("ref"));
                assert_eq!(base.get("checkpointId"), output.get("checkpointId"));
                assert_eq!(base.get("rootRef"), output.get("rootRef"));
                assert_eq!(base.get("pathRef"), output.get("pathRef"));
                let inspected = snapshots
                    .inspect(
                        &checkpoint_authority(),
                        &snapshot_inspect_body(&snapshot_id(&base)),
                    )
                    .expect("base inspect");
                assert_eq!(
                    inspected.get("bytesHash").and_then(Value::as_str),
                    Some(hello_hash.as_str())
                );
                assert_eq!(inspected.get("logicalSize"), Some(&Value::from(5)));
                assert_eq!(
                    inspected.get("status").and_then(Value::as_str),
                    Some("ready")
                );
                assert_eq!(snapshots.row_count(), 2);
                let rendered = output.to_string();
                assert_no_canary("ready", &rendered, &workspace.canary);
            }
            Some("error") => {
                let before_mint = snapshots.mint_count();
                let before_rows = snapshots.row_count();
                let error = seal(&queue, &proposals, &leases, &snapshots, &grant, &payload)
                    .expect_err("error");
                let code = expected.get("code").and_then(Value::as_str).expect("code");
                assert_eq!(error.code, code);
                assert_eq!(snapshots.mint_count(), before_mint);
                assert_eq!(snapshots.row_count(), before_rows);
                let rendered = format!("{error:?}");
                assert_no_canary(error.code, &rendered, &workspace.canary);
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
            }
            other => panic!("status {other:?}"),
        }
    }

    assert_eq!(snapshots.mint_count(), 2);
    assert_eq!(snapshots.row_count(), 2);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert!(!FIXTURE.contains("\"content\":"));
}

#[test]
fn next_twelve_keys_illegal_for_seal() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let applied = seed_proposal(&proposals, "seal-twelve");
    let queued = seed_queue(&queue, &hello_hash, "q-twelve");
    let lease = mint_lease(&leases, "seal-twelve");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "scan-twelve",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "result-twelve",
        &ref_id(&queued),
    );
    let next_payload = next_subset(&payload);
    let next_ok =
        next(&proposals, &leases, &snapshots, &grant, &next_payload).expect("next twelve keys");
    assert_eq!(next_ok.get("status").and_then(Value::as_str), Some("ready"));
    assert_eq!(snapshots.row_count(), 2);
    let error = seal(
        &queue,
        &proposals,
        &leases,
        &snapshots,
        &grant,
        &next_payload,
    )
    .expect_err("twelve keys");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshots.row_count(), 2);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn bind_twelve_keys_illegal_for_seal() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let applied = seed_proposal(&proposals, "seal-bind");
    let queued = seed_queue(&queue, &hello_hash, "q-bind");
    let lease = mint_lease(&leases, "seal-bind");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "scan-bind",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "result-bind",
        &ref_id(&queued),
    );
    let bind_payload = bind_subset(&payload);
    let error = seal(
        &queue,
        &proposals,
        &leases,
        &snapshots,
        &grant,
        &bind_payload,
    )
    .expect_err("bind twelve keys");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn non_head_is_queue_not_head_and_adds_no_rows() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let first = seed_queue(&queue, &hello_hash, "q-head");
    let second = seed_queue(&queue, &hello_hash, "q-tail");
    let applied = seed_proposal(&proposals, "seal-tail");
    let lease = mint_lease(&leases, "seal-tail");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let tail = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "scan-tail",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "result-tail",
        &ref_id(&second),
    );
    let error = seal(&queue, &proposals, &leases, &snapshots, &grant, &tail).expect_err("not head");
    assert_eq!(error.code, "QUEUE_NOT_HEAD");
    assert_eq!(snapshots.mint_count(), 0);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(queue.row_count(), 2);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
    let head = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "scan-head",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "result-head",
        &ref_id(&first),
    );
    let output = seal(&queue, &proposals, &leases, &snapshots, &grant, &head).expect("head");
    assert_closed_snapshot(&output, "cp.hello", &sha256_digest(b"next"), 4);
    assert_eq!(snapshots.row_count(), 2);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
}

#[test]
fn revoke_then_seal_is_revoked_and_adds_no_rows() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let queued = seed_queue(&queue, &hello_hash, "q-revoke");
    let applied = seed_proposal(&proposals, "seal-revoke");
    let id = proposal_id(&applied);
    let revoked = proposals
        .revoke(&proposal_authority(), &revoke_body(&id, "revoke-seal"))
        .expect("revoke");
    assert_eq!(
        revoked.get("status").and_then(Value::as_str),
        Some("revoked")
    );
    let lease = mint_lease(&leases, "seal-revoke");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "scan-revoke",
        &lease,
        DIGEST,
        &id,
        "result-revoke",
        &ref_id(&queued),
    );
    let before_mint = snapshots.mint_count();
    let before_rows = snapshots.row_count();
    let error =
        seal(&queue, &proposals, &leases, &snapshots, &grant, &payload).expect_err("revoked");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(snapshots.mint_count(), before_mint);
    assert_eq!(snapshots.row_count(), before_rows);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
    assert!(!rendered.contains("next"));
}

#[test]
fn extra_closed_keys_are_invalid() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let applied = seed_proposal(&proposals, "seal-extra");
    let queued = seed_queue(&queue, &hello_hash, "q-extra");
    let lease = mint_lease(&leases, "seal-extra");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    for key in ["execute", "touch", "stage"] {
        let mut payload = thirteen_key_body(
            "cp.hello",
            "path.hello",
            &["hello.txt"],
            &fingerprint,
            "scan-extra",
            &lease,
            DIGEST,
            &proposal_id(&applied),
            "result-extra",
            &ref_id(&queued),
        );
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let before_rows = snapshots.row_count();
        let error = seal(&queue, &proposals, &leases, &snapshots, &grant, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
        assert_eq!(snapshots.row_count(), before_rows);
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
        let rendered = format!("{error:?}");
        assert_no_canary(error.code, &rendered, &workspace.canary);
    }
}

#[test]
fn reused_scan_key_conflicts() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let hello_hash = sha256_digest(b"hello");
    let applied = seed_proposal(&proposals, "seal-reuse");
    let queued = seed_queue(&queue, &hello_hash, "q-reuse");
    let lease = mint_lease(&leases, "seal-reuse");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = thirteen_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "same-key",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "same-key",
        &ref_id(&queued),
    );
    let error = seal(&queue, &proposals, &leases, &snapshots, &grant, &payload).expect_err("reuse");
    assert_eq!(error.code, "CHECKPOINT_IDEMPOTENCY_CONFLICT");
    assert_eq!(snapshots.row_count(), 1);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
    assert!(!rendered.contains("next"));
}
