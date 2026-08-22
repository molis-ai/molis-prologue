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

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use patch_lock::preflight_held_capture_then_stage;
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};
use sandbox::{SandboxAuthority, SandboxLeaseState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-lock.v1.json");
const SOURCE: &str = include_str!("../src/patch_lock.rs");
const LIB: &str = include_str!("../src/lib.rs");

const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const IDENTITY: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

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
            "prologue-item13-patch-lock-{}-{}-{}-CANARY_ABS_PATH_LEAK",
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

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert!(!COMMAND_NAMES.iter().any(|name| {
        name.contains("patch_lock") || name.contains("preflight_held_capture_then_stage")
    }));
}

#[test]
fn lib_does_not_register_patch_lock() {
    assert!(!LIB.contains("patch_lock"));
    assert!(!LIB.contains("mod patch_lock"));
    assert!(!LIB.contains("preflight_held_capture_then_stage"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("preflight_held_capture"));
    assert!(SOURCE.contains("stage_proposal"));
    assert_eq!(SOURCE.matches("preflight_held_capture(").count(), 1);
    assert_eq!(SOURCE.matches("stage_proposal(").count(), 1);
    let scan_at = SOURCE
        .find("preflight_held_capture(")
        .expect("preflight_held_capture");
    let stage_at = SOURCE.find("stage_proposal(").expect("stage_proposal");
    assert!(scan_at < stage_at);
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("stored_text"));
    assert!(!SOURCE.contains("materialize_result_snapshot"));
    assert!(!SOURCE.contains("assert_path("));
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("fs::write"));
    assert!(!SOURCE.contains("OpenOptions"));
    assert!(!SOURCE.contains("host_path("));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-E"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
}

#[test]
fn fixture_root_and_lock_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-020")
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
    assert!(!FIXTURE.contains("FX-ITEM-13-014"));
    assert!(!FIXTURE.contains("FX-ITEM-13-015"));
    assert!(!FIXTURE.contains("FX-ITEM-13-016"));
    assert!(!FIXTURE.contains("FX-ITEM-13-017"));
    assert!(!FIXTURE.contains("FX-ITEM-13-018"));
    assert!(!FIXTURE.contains("FX-ITEM-13-019"));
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
            "extra-bytes",
            "extra-resultIdempotencyKey",
            "extra-kind"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    assert_eq!(hello_before.as_slice(), b"hello");
    let hello_hash = sha256_digest(b"hello");
    let next_hash = sha256_digest(b"next");

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("preflight-held-capture-then-stage")
        );
        let input = row.get("input").expect("input");
        assert!(input.get("bytes").is_none() || row.get("id") == Some(&Value::from("extra-bytes")));
        assert!(
            input.get("resultIdempotencyKey").is_none()
                || row.get("id") == Some(&Value::from("extra-resultIdempotencyKey"))
        );
        assert!(input.get("kind").is_none() || row.get("id") == Some(&Value::from("extra-kind")));
        assert!(input.get("now_ms").is_none());
        assert!(input.get("nowMs").is_none());
        assert!(input.get("grant").is_none());
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let proposals = PatchProposalState::new();
        let leases = SandboxLeaseState::new();
        let snapshots = CheckpointSnapshotState::new();
        let live_lease = match case_id {
            "legal-min" | "fingerprint-mismatch" | "missing-proposal" => {
                Some(mint_lease(&leases, case_id))
            }
            _ => None,
        };
        let live_proposal = match case_id {
            "legal-min" => Some(seed_proposal(&proposals, b"hello", "next", case_id)),
            "fingerprint-mismatch" => Some(seed_proposal_fingerprint(
                &proposals, OTHER, "next", case_id,
            )),
            _ => None,
        };
        let payload = prepare_payload(input, &grant, live_lease.as_deref(), live_proposal.as_ref());
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = lock(&proposals, &leases, &snapshots, &grant, &payload).expect("lock");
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
                    output.get("nextFingerprint").and_then(Value::as_str),
                    Some(next_hash.as_str())
                );
                assert_eq!(
                    output.get("baseFingerprint").and_then(Value::as_str),
                    Some(hello_hash.as_str())
                );
                assert_eq!(output.get("nextLogicalSize"), Some(&Value::from(4)));
                assert_eq!(snapshot.get("logicalSize"), Some(&Value::from(5)));
                assert_ne!(output.get("nextLogicalSize"), snapshot.get("logicalSize"));
                assert_eq!(snapshots.row_count(), 1);
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
                assert_no_canary("ready", &output.to_string(), &workspace.canary);
            }
            Some("error") => {
                let error =
                    lock(&proposals, &leases, &snapshots, &grant, &payload).expect_err("error");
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
            }
            other => panic!("status {other:?}"),
        }
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
    }

    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert!(!FIXTURE.contains("\"content\":"));
}

#[test]
fn revoke_then_lock_is_revoked_before_stage() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "lock-revoke");
    let id = proposal_id(&applied);
    let revoked = proposals
        .revoke(&proposal_authority(), &revoke_body(&id, "revoke-lock"))
        .expect("revoke");
    assert_eq!(
        revoked.get("status").and_then(Value::as_str),
        Some("revoked")
    );
    let lease = mint_lease(&leases, "lock-revoke");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = eleven_key_body(
        "cp.hello",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "lock-revoke",
        &lease,
        DIGEST,
        &id,
    );
    let before_mint = snapshots.mint_count();
    let before_rows = snapshots.row_count();
    let error = lock(&proposals, &leases, &snapshots, &grant, &payload).expect_err("revoked");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(snapshots.mint_count(), before_mint);
    assert_eq!(snapshots.row_count(), before_rows);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn extra_closed_keys_are_invalid() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let proposals = PatchProposalState::new();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let applied = seed_proposal(&proposals, b"hello", "next", "lock-extra");
    let lease = mint_lease(&leases, "lock-extra");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    for key in ["text", "execute", "touch"] {
        let mut payload = eleven_key_body(
            "cp.extra",
            "path.hello",
            &["hello.txt"],
            &fingerprint,
            "lock-extra",
            &lease,
            DIGEST,
            &proposal_id(&applied),
        );
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let error = lock(&proposals, &leases, &snapshots, &grant, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
        assert_eq!(snapshots.row_count(), 0);
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
        let rendered = format!("{error:?}");
        assert_no_canary(error.code, &rendered, &workspace.canary);
    }
}
