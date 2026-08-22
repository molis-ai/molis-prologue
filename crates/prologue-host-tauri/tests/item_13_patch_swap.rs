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
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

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
#[path = "../src/staged_patch.rs"]
mod staged_patch;

#[allow(dead_code)]
#[path = "../src/patch_lock.rs"]
mod patch_lock;

#[allow(dead_code)]
#[path = "../src/patch_swap.rs"]
mod patch_swap;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use patch_lock::preflight_held_capture_then_stage;
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use patch_swap::apply_held_text_atomically;
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};
use sandbox::{SandboxAuthority, SandboxLeaseState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-swap.v1.json");
const SOURCE: &str = include_str!("../src/patch_swap.rs");
const LIB: &str = include_str!("../src/lib.rs");

const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const IDENTITY: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const FACT_KEYS: [&str; 5] = [
    "schemaVersion",
    "snapshotVersion",
    "proposalRef",
    "snapshotRef",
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
            "prologue-item13-patch-swap-{}-{}-{}-CANARY_ABS_PATH_LEAK",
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

fn lease_id(snapshot: &Value) -> String {
    snapshot
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned()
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
    if object.contains_key("relativeSegments") {
        let fingerprint =
            independent_target_fingerprint(&grant.id, grant.revision, &segments_of(input));
        object.insert("targetFingerprint".to_owned(), Value::String(fingerprint));
    }
    payload
}

fn eleven_key_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
    proposal_id: &str,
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
        "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 }
    })
}

fn twelve_key_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
    proposal_id: &str,
    write_key: &str,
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
        "writeIdempotencyKey": write_key
    })
}

fn next_twelve_key_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
    proposal_id: &str,
    result_key: &str,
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
        "resultIdempotencyKey": result_key
    })
}

fn assert_closed_fact(value: &Value, proposal: &Value, snapshot: &Value) {
    let mut expected = FACT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(5));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("held-text-write-v1")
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
    assert_eq!(value.get("status").and_then(Value::as_str), Some("written"));
    assert!(value.get("idempotencyKey").is_none());
    assert!(value.get("writeIdempotencyKey").is_none());
    assert!(value.get("text").is_none());
    assert!(value.get("bytes").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("owner").is_none());
    assert_no_canary("fact", &value.to_string(), "");
}

fn assert_no_canary(code: &str, rendered: &str, canary: &str) {
    if !canary.is_empty() {
        assert!(!rendered.contains(canary), "leaked path canary for {code}");
    }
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

fn seed_proposal_fingerprint(
    proposals: &PatchProposalState,
    fingerprint: &str,
    text: &str,
    key: &str,
) -> Value {
    proposals
        .apply(
            &proposal_authority(),
            &proposal_apply_body(fingerprint, text, key),
        )
        .expect("proposal apply")
}

fn lock(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, patch_lock::PatchLockFault> {
    preflight_held_capture_then_stage(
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

fn swap(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, patch_swap::PatchSwapFault> {
    apply_held_text_atomically(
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

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert!(!COMMAND_NAMES.iter().any(|name| {
        name.contains("patch_swap") || name.contains("apply_held_text_atomically")
    }));
}

#[test]
fn lib_does_not_register_patch_swap() {
    assert!(!LIB.contains("patch_swap"));
    assert!(!LIB.contains("mod patch_swap"));
    assert!(!LIB.contains("apply_held_text_atomically"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("preflight_held_capture_then_stage"));
    assert!(SOURCE.contains("stored_text"));
    assert!(SOURCE.contains("rename"));
    assert_eq!(
        SOURCE.matches("preflight_held_capture_then_stage(").count(),
        1
    );
    assert_eq!(SOURCE.matches("stored_text(").count(), 1);
    assert_eq!(SOURCE.matches("assert_path(").count(), 1);
    assert_eq!(SOURCE.matches("fs::rename(").count(), 1);
    let lock_at = SOURCE
        .find("preflight_held_capture_then_stage(")
        .expect("preflight_held_capture_then_stage");
    let text_at = SOURCE.find("stored_text(").expect("stored_text");
    let path_at = SOURCE.find("assert_path(").expect("assert_path");
    let rename_at = SOURCE.find("fs::rename(").expect("rename");
    assert!(lock_at < text_at);
    assert!(text_at < path_at);
    assert!(path_at < rename_at);
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("materialize_result_snapshot"));
    assert!(!SOURCE.contains("stage_proposal("));
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-E"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
}

#[test]
fn fixture_root_and_swap_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-030")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
    assert!(!FIXTURE.contains("FX-ITEM-13-005"));
    assert!(!FIXTURE.contains("FX-ITEM-13-020"));
    assert!(!FIXTURE.contains("FX-ITEM-13-021"));
    assert!(!FIXTURE.contains("FX-ITEM-13-029"));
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
            "extra-bytes",
            "extra-resultIdempotencyKey",
            "lock-eleven-keys",
            "next-twelve-keys"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    assert_eq!(hello_before.as_slice(), b"hello");
    assert_eq!(canary_before.as_slice(), b"keep-me");
    let hello_hash = sha256_digest(b"hello");

    for row in cases {
        fs::write(&hello_path, b"hello").expect("restore hello");
        fs::write(&canary_path, b"keep-me").expect("restore canary");
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("apply-held-text-atomically")
        );
        let input = row.get("input").expect("input");
        assert!(input.get("bytes").is_none() || row.get("id") == Some(&Value::from("extra-bytes")));
        assert!(
            input.get("resultIdempotencyKey").is_none()
                || row.get("id") == Some(&Value::from("extra-resultIdempotencyKey"))
                || row.get("id") == Some(&Value::from("next-twelve-keys"))
        );
        assert!(
            input.get("writeIdempotencyKey").is_some()
                || row.get("id") == Some(&Value::from("lock-eleven-keys"))
                || row.get("id") == Some(&Value::from("next-twelve-keys"))
        );
        assert!(input.get("now_ms").is_none());
        assert!(input.get("nowMs").is_none());
        assert!(input.get("grant").is_none());
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let proposals = PatchProposalState::new();
        let leases = SandboxLeaseState::new();
        let snapshots = CheckpointSnapshotState::new();
        let live_lease = match case_id {
            "legal-min" | "fingerprint-mismatch" | "lock-eleven-keys" | "next-twelve-keys" => {
                Some(mint_lease(&leases, case_id))
            }
            _ => None,
        };
        let live_proposal = match case_id {
            "legal-min" | "lock-eleven-keys" | "next-twelve-keys" => {
                Some(seed_proposal(&proposals, b"hello", "next", case_id))
            }
            "fingerprint-mismatch" => Some(seed_proposal_fingerprint(
                &proposals, OTHER, "next", case_id,
            )),
            _ => None,
        };
        let payload = prepare_payload(input, &grant, live_lease.as_deref(), live_proposal.as_ref());
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = swap(&proposals, &leases, &snapshots, &grant, &payload).expect("swap");
                let proposal = live_proposal.as_ref().expect("seeded proposal");
                let snapshot = snapshots
                    .inspect(
                        &checkpoint_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": output.get("snapshotRef").expect("snapshotRef")
                        }),
                    )
                    .expect("snapshot inspect");
                assert_closed_fact(&output, proposal, &snapshot);
                assert_eq!(
                    snapshot.get("bytesHash").and_then(Value::as_str),
                    Some(hello_hash.as_str())
                );
                assert_eq!(snapshot.get("logicalSize"), Some(&Value::from(5)));
                assert_eq!(snapshots.row_count(), 1);
                assert_eq!(snapshot_bytes(&hello_path), b"next");
                assert_ne!(snapshot_bytes(&hello_path), hello_before);
                assert_eq!(snapshot_bytes(&canary_path), canary_before);
                assert_no_canary("ready", &output.to_string(), &workspace.canary);
                assert!(!output.to_string().contains("next"));
            }
            Some("error") => {
                let error =
                    swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err("error");
                let code = expected.get("code").and_then(Value::as_str).expect("code");
                assert_eq!(error.code, code);
                if case_id == "fingerprint-mismatch" {
                    assert!(snapshots.row_count() >= 1);
                    assert!(snapshots.mint_count() >= 1);
                } else {
                    assert_eq!(snapshots.row_count(), 0);
                    assert_eq!(snapshots.mint_count(), 0);
                }
                let rendered = format!("{error:?}");
                assert_no_canary(error.code, &rendered, &workspace.canary);
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
                assert_eq!(snapshot_bytes(&canary_path), canary_before);
            }
            other => panic!("status {other:?}"),
        }
        assert_eq!(snapshot_bytes(&canary_path), canary_before);
    }

    fs::write(&hello_path, b"hello").expect("restore hello");
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    assert!(!FIXTURE.contains("\"content\":"));
}

#[test]
fn revoke_then_swap_is_revoked_and_does_not_write() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "swap-revoke");
    let id = proposal_id(&applied);
    let revoked = proposals
        .revoke(&proposal_authority(), &revoke_body(&id, "revoke-swap"))
        .expect("revoke");
    assert_eq!(
        revoked.get("status").and_then(Value::as_str),
        Some("revoked")
    );
    let lease = mint_lease(&leases, "swap-revoke");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = twelve_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "swap-revoke",
        &lease,
        DIGEST,
        &id,
        "swap-write-revoke",
    );
    let before_mint = snapshots.mint_count();
    let before_rows = snapshots.row_count();
    let error = swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err("revoked");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(snapshots.mint_count(), before_mint);
    assert_eq!(snapshots.row_count(), before_rows);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
    assert!(!rendered.contains("next"));
}

#[test]
fn empty_text_is_written_when_held() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    assert_ne!(hello_before.as_slice(), b"");
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "", "swap-empty");
    let lease = mint_lease(&leases, "swap-empty");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = twelve_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "swap-empty",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "swap-write-empty",
    );
    let output = swap(&proposals, &leases, &snapshots, &grant, &payload).expect("empty");
    assert_eq!(
        output.get("status").and_then(Value::as_str),
        Some("written")
    );
    assert_eq!(snapshot_bytes(&hello_path), b"");
    assert_ne!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    assert_no_canary("empty", &output.to_string(), &workspace.canary);
}

#[test]
fn lock_eleven_keys_are_invalid_for_swap_and_leave_disk() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "swap-eleven");
    let lease = mint_lease(&leases, "swap-eleven");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = eleven_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "swap-eleven",
        &lease,
        DIGEST,
        &proposal_id(&applied),
    );
    let locked = lock(&proposals, &leases, &snapshots, &grant, &payload).expect("lock eleven");
    assert_eq!(locked.get("status").and_then(Value::as_str), Some("staged"));
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let error = swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err("eleven keys");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn next_twelve_keys_are_invalid_for_swap_and_leave_disk() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "swap-next-twelve");
    let lease = mint_lease(&leases, "swap-next-twelve");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = next_twelve_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "swap-next-twelve",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "swap-result-next-twelve",
    );
    let error = swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err("next twelve");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn extra_closed_keys_are_invalid() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "swap-extra");
    let lease = mint_lease(&leases, "swap-extra");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    for key in [
        "text", "execute", "touch", "commit", "grant", "content", "patch", "kind",
    ] {
        let mut payload = twelve_key_body(
            "cp.extra",
            "path.hello",
            &["hello.txt"],
            &fingerprint,
            "swap-extra",
            &lease,
            DIGEST,
            &proposal_id(&applied),
            "swap-write-extra",
        );
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let error = swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
        assert_eq!(snapshots.row_count(), 0);
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
        assert_eq!(snapshot_bytes(&canary_path), canary_before);
        let rendered = format!("{error:?}");
        assert_no_canary(error.code, &rendered, &workspace.canary);
    }
}

#[test]
fn reused_scan_key_is_invalid_and_does_not_write() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let canary_path = workspace.write_file("canary.txt", b"keep-me");
    let hello_before = snapshot_bytes(&hello_path);
    let canary_before = snapshot_bytes(&canary_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "swap-reuse");
    let lease = mint_lease(&leases, "swap-reuse");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = twelve_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "same-key",
        &lease,
        DIGEST,
        &proposal_id(&applied),
        "same-key",
    );
    let error = swap(&proposals, &leases, &snapshots, &grant, &payload).expect_err("reuse");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert_eq!(snapshot_bytes(&canary_path), canary_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
    assert!(!rendered.contains("next"));
}
