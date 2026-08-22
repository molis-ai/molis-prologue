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

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use patch_preflight::preflight_capture_with_write_lease;
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};
use sandbox::{SandboxAuthority, SandboxLeaseState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-preflight.v1.json");
const SOURCE: &str = include_str!("../src/patch_preflight.rs");
const LIB: &str = include_str!("../src/lib.rs");

const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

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
            "prologue-item13-patch-preflight-{}-{}-{}-CANARY_ABS_PATH_LEAK",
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

    fn mkdir(&self, relative: &str) -> PathBuf {
        let path = self.path(relative);
        fs::create_dir_all(&path).expect("mkdir");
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

fn apply_body(mode: &str, digest: &str, ttl_ms: u64, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "mode": mode,
        "expectedCapabilityDigest": digest,
        "ttlMs": ttl_ms,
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

fn segments_of(input: &Value) -> Vec<String> {
    input
        .get("relativeSegments")
        .and_then(Value::as_array)
        .expect("segments")
        .iter()
        .map(|value| value.as_str().expect("segment").to_owned())
        .collect()
}

fn prepare_payload(input: &Value, grant: &HostPrivateGrant, live_lease: Option<&str>) -> Value {
    let mut payload = input.clone();
    let object = payload.as_object_mut().expect("object");
    if let Some(id) = live_lease {
        if let Some(Value::Object(reference)) = object.get_mut("leaseRef") {
            reference.insert("id".to_owned(), Value::String(id.to_owned()));
        }
    }
    if object.contains_key("relativeSegments") {
        let fingerprint =
            independent_target_fingerprint(&grant.id, grant.revision, &segments_of(input));
        object.insert("targetFingerprint".to_owned(), Value::String(fingerprint));
    }
    payload
}

fn ten_key_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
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
        "expectedCapabilityDigest": digest
    })
}

fn nine_key_body(
    segments: &[&str],
    fingerprint: &str,
    key: &str,
    lease_id: &str,
    digest: &str,
    kind: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "relativeSegments": segments,
        "targetFingerprint": fingerprint,
        "leaseRef": { "kind": "sandbox-lease", "id": lease_id, "revision": 1 },
        "mode": "workspace_write",
        "expectedCapabilityDigest": digest,
        "kind": kind,
        "idempotencyKey": key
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
    assert!(value.get("sessionRef").is_none());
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
}

fn snapshot_bytes(path: &Path) -> Vec<u8> {
    fs::read(path).expect("snapshot bytes")
}

fn mint_lease(leases: &SandboxLeaseState, key: &str) -> String {
    let applied = leases
        .apply(
            &lease_authority(),
            &apply_body("workspace_write", DIGEST, 1000, key),
            10,
        )
        .expect("mint lease");
    lease_id(&applied)
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert!(!COMMAND_NAMES
        .iter()
        .any(|name| { name.contains("patch_preflight") || name.contains("preflight_capture") }));
}

#[test]
fn lib_does_not_register_patch_preflight() {
    assert!(!LIB.contains("patch_preflight"));
    assert!(!LIB.contains("mod patch_preflight"));
    assert!(!LIB.contains("preflight_capture_with_write_lease"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("assert_active"));
    assert!(SOURCE.contains("assert_path"));
    assert!(SOURCE.contains("RootCapability::Write"));
    assert!(SOURCE.contains("PathAssertMode::Existing"));
    assert!(SOURCE.contains("capture_from_path"));
    assert_eq!(SOURCE.matches("assert_active").count(), 1);
    let assert_at = SOURCE.find("assert_active").expect("assert_active");
    let after = &SOURCE[assert_at..];
    assert!(after.contains("assert_path"));
    assert!(after.contains("RootCapability::Write"));
    assert!(after.contains("capture_from_path"));
    let path_at = after.find("assert_path").expect("assert_path");
    assert!(after[path_at..].contains("capture_from_path"));
    assert!(!SOURCE.contains("capture_with_lease"));
    assert!(!SOURCE.contains("assert_write_path_with_lease"));
    assert!(!SOURCE.contains("fs::write"));
    assert!(!SOURCE.contains("rename"));
    assert!(!SOURCE.contains("OpenOptions"));
    assert!(!SOURCE.contains("stored_text"));
    assert!(!SOURCE.contains("stage_proposal"));
    assert!(!SOURCE.contains("host_path("));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("1_048_576"));
    assert!(!SOURCE.contains("16_777_216"));
    assert!(!SOURCE.contains("2_147_483_647"));
    assert!(!SOURCE.contains("4_096"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-E"));
}

#[test]
fn fixture_root_and_preflight_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-016")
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
            "missing-lease",
            "extra-kind",
            "extra-bytes",
            "extra-proposalRef",
            "extra-path"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    assert_eq!(hello_before.as_slice(), b"hello");

    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let lease_owner = lease_authority();
    let checkpoint_owner = checkpoint_authority();
    let hello_hash = sha256_digest(b"hello");

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("preflight-capture-with-write-lease")
        );
        let input = row.get("input").expect("input");
        assert!(input.get("bytes").is_none() || row.get("id") == Some(&Value::from("extra-bytes")));
        assert!(input.get("path").is_none() || row.get("id") == Some(&Value::from("extra-path")));
        assert!(input.get("kind").is_none() || row.get("id") == Some(&Value::from("extra-kind")));
        assert!(
            input.get("proposalRef").is_none()
                || row.get("id") == Some(&Value::from("extra-proposalRef"))
        );
        assert!(input.get("now_ms").is_none());
        assert!(input.get("nowMs").is_none());
        assert!(input.get("grant").is_none());
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let live_lease = match case_id {
            "legal-min" => Some(mint_lease(&leases, case_id)),
            _ => None,
        };
        let payload = prepare_payload(input, &grant, live_lease.as_deref());
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = preflight_capture_with_write_lease(
                    &leases,
                    &snapshots,
                    &lease_owner,
                    &checkpoint_owner,
                    &grant,
                    11,
                    &payload,
                )
                .expect("preflight_capture_with_write_lease");
                assert_closed_snapshot(&output, "cp.hello", &hello_hash, 5);
                assert_eq!(output.get("logicalSize"), Some(&Value::from(5)));
                assert_eq!(
                    output.get("pathRef"),
                    Some(&json!({ "kind": "opaque-path", "id": "path.hello", "revision": 1 }))
                );
                let replay = preflight_capture_with_write_lease(
                    &leases,
                    &snapshots,
                    &lease_owner,
                    &checkpoint_owner,
                    &grant,
                    12,
                    &payload,
                )
                .expect("replay");
                assert_eq!(output.get("ref"), replay.get("ref"));
                let id = snapshot_id(&output);
                let fact = snapshots
                    .assert_ready(
                        &checkpoint_owner,
                        &id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect("assert_ready");
                assert_eq!(fact.get("status").and_then(Value::as_str), Some("ready"));
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
                let rendered = output.to_string();
                assert_no_canary("ready", &rendered, &workspace.canary);
            }
            Some("error") => {
                let before_mint = snapshots.mint_count();
                let before_rows = snapshots.row_count();
                let error = preflight_capture_with_write_lease(
                    &leases,
                    &snapshots,
                    &lease_owner,
                    &checkpoint_owner,
                    &grant,
                    11,
                    &payload,
                )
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

    assert_eq!(snapshots.mint_count(), 1);
    assert_eq!(snapshots.row_count(), 1);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert!(!FIXTURE.contains("\"content\":"));
}

#[test]
fn read_only_grant_requires_write() {
    let workspace = TempWorkspace::new();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let mut grant = workspace.grant();
    grant.capabilities = vec![RootCapability::Read];
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let id = mint_lease(&leases, "preflight-readonly");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = ten_key_body(
        "cp.readonly",
        "path.hello",
        &["hello.txt"],
        &fingerprint,
        "preflight-readonly",
        &id,
        DIGEST,
    );
    let error = preflight_capture_with_write_lease(
        &leases,
        &snapshots,
        &lease_authority(),
        &checkpoint_authority(),
        &grant,
        11,
        &payload,
    )
    .expect_err("read-only");
    assert_eq!(error.code, "ROOT_GRANT_REQUIRED");
    assert_eq!(snapshots.mint_count(), 0);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn path_nine_keys_illegal() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let id = mint_lease(&leases, "preflight-nine");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["hello.txt".to_owned()]);
    let payload = nine_key_body(
        &["hello.txt"],
        &fingerprint,
        "preflight-nine",
        &id,
        DIGEST,
        "file",
    );
    let error = preflight_capture_with_write_lease(
        &leases,
        &snapshots,
        &lease_authority(),
        &checkpoint_authority(),
        &grant,
        11,
        &payload,
    )
    .expect_err("nine keys");
    assert_eq!(error.code, "PATCH_INVALID");
    assert_eq!(snapshots.mint_count(), 0);
    assert_eq!(snapshots.row_count(), 0);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}

#[test]
fn directory_is_unsupported_type() {
    let workspace = TempWorkspace::new();
    workspace.mkdir("notes");
    let grant = workspace.grant();
    let leases = SandboxLeaseState::new();
    let snapshots = CheckpointSnapshotState::new();
    let id = mint_lease(&leases, "preflight-dir");
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["notes".to_owned()]);
    let payload = ten_key_body(
        "cp.notes",
        "path.notes",
        &["notes"],
        &fingerprint,
        "preflight-dir",
        &id,
        DIGEST,
    );
    let error = preflight_capture_with_write_lease(
        &leases,
        &snapshots,
        &lease_authority(),
        &checkpoint_authority(),
        &grant,
        11,
        &payload,
    )
    .expect_err("directory");
    assert_eq!(error.code, "PATH_UNSUPPORTED_TYPE");
    assert_eq!(snapshots.mint_count(), 0);
    assert_eq!(snapshots.row_count(), 0);
    assert!(workspace.path("notes").is_dir());
    let rendered = format!("{error:?}");
    assert_no_canary(error.code, &rendered, &workspace.canary);
}
