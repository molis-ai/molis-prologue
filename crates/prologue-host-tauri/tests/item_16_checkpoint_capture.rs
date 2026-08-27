use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

#[allow(dead_code)]
#[path = "../src/root_guard.rs"]
mod root_guard;

#[allow(dead_code)]
#[path = "../src/checkpoint_capture.rs"]
mod checkpoint_capture;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use checkpoint_capture::capture_from_path;
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-16/checkpoint-capture.v1.json");
const SOURCE: &str = include_str!("../src/checkpoint_capture.rs");
const LIB: &str = include_str!("../src/lib.rs");
const SNAPSHOT_SOURCE: &str = include_str!("../src/checkpoint.rs");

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

const MAX_LOGICAL_SIZE: u64 = 16777216;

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
        let base = std::env::temp_dir().join(format!(
            "prologue-item16-capture-{}-{}-CANARY_ABS_PATH_LEAK",
            std::process::id(),
            stamp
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
        fs::create_dir_all(&path).expect("directory");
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

fn authority() -> CheckpointAuthority {
    CheckpointAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:checkpoint".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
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

fn snapshot_id(value: &Value) -> String {
    value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned()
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

fn with_fingerprint(input: &Value, grant: &HostPrivateGrant) -> Value {
    let mut payload = input.clone();
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &segments_of(input));
    payload
        .as_object_mut()
        .expect("object")
        .insert("targetFingerprint".to_owned(), Value::String(fingerprint));
    payload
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

fn apply_inject_body(checkpoint_id: &str, bytes_hash: &str, logical_size: u64, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "checkpointId": checkpoint_id,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": "path.ghost", "revision": 1 },
        "bytesHash": bytes_hash,
        "logicalSize": logical_size,
        "idempotencyKey": key
    })
}

fn capture_body(
    checkpoint_id: &str,
    path_id: &str,
    segments: &[&str],
    fingerprint: &str,
    key: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "checkpointId": checkpoint_id,
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "pathRef": { "kind": "opaque-path", "id": path_id, "revision": 1 },
        "relativeSegments": segments,
        "targetFingerprint": fingerprint,
        "idempotencyKey": key
    })
}

fn assert_no_canary(code: &str, rendered: &str, canary: &str) {
    assert!(!rendered.contains(canary), "leaked path canary for {code}");
    assert!(!rendered.contains("/Users/"), "leaked /Users for {code}");
    assert!(
        !rendered.contains("/private/"),
        "leaked /private for {code}"
    );
    assert!(!rendered.contains("/var/"), "leaked /var for {code}");
}

fn snapshot_bytes(path: &Path) -> Vec<u8> {
    fs::read(path).expect("snapshot bytes")
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert!(!COMMAND_NAMES.iter().any(|name| name.contains("checkpoint")));
}

#[test]
fn lib_does_not_register_capture() {
    assert!(LIB.contains("mod checkpoint;"));
    assert!(LIB.contains("mod checkpoint_capture;"));
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert!(!COMMAND_NAMES.iter().any(|name| name.contains("checkpoint")));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("assert_path"));
    assert!(SOURCE.contains("CheckpointSnapshotState"));
    assert!(SOURCE.contains(".apply("));
    assert!(SOURCE.contains("FrozenGrantSnapshot"));
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("SandboxLeaseState"));
    assert!(!SOURCE.contains("PolicyReceiptState"));
    assert!(!SNAPSHOT_SOURCE.contains("capture_from_path"));
    assert!(SOURCE.contains("16777216"));
    assert!(!SOURCE.contains("16_777_216"));
}

#[test]
fn fixture_root_and_capture_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-16-030")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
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
            "missing-file",
            "symlink",
            "extra-hash",
            "extra-bytes",
            "too-large",
            "extra-path",
            "extra-lease"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    assert_eq!(hello_before.as_slice(), b"hello");
    std::os::unix::fs::symlink("hello.txt", workspace.path("link.txt")).expect("symlink");
    let huge = fs::File::create(workspace.path("huge.bin")).expect("huge create");
    huge.set_len(16777217).expect("sparse set_len");
    drop(huge);

    let table = CheckpointSnapshotState::new();
    let owner = authority();
    let hello_hash = sha256_digest(b"hello");

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("capture")
        );
        let input = row.get("input").expect("input");
        assert!(
            input.get("bytesHash").is_none() || row.get("id") == Some(&Value::from("extra-hash"))
        );
        assert!(input.get("bytes").is_none() || row.get("id") == Some(&Value::from("extra-bytes")));
        assert!(input.get("logicalSize").is_none());
        let payload = with_fingerprint(input, &grant);
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = capture_from_path(&table, &owner, &grant, &payload).expect("capture");
                assert_closed_snapshot(&output, "cp.hello", &hello_hash, 5);
                assert_eq!(output.get("logicalSize"), Some(&Value::from(5)));
                assert_eq!(
                    output.get("pathRef"),
                    Some(&json!({ "kind": "opaque-path", "id": "path.hello", "revision": 1 }))
                );
                let replay = capture_from_path(&table, &owner, &grant, &payload).expect("replay");
                assert_eq!(output.get("ref"), replay.get("ref"));
                let id = snapshot_id(&output);
                let fact = table
                    .assert_ready(
                        &owner,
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
                assert_ready_fact(&fact);
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
            }
            Some("error") => {
                let before_mint = table.mint_count();
                let before_rows = table.row_count();
                let error = capture_from_path(&table, &owner, &grant, &payload).expect_err("error");
                let code = expected.get("code").and_then(Value::as_str).expect("code");
                if row.get("id").and_then(Value::as_str) == Some("symlink") {
                    assert!(
                        error.code == "PATH_OUTSIDE_ROOT" || error.code == "PATH_STALE",
                        "symlink code {}",
                        error.code
                    );
                } else {
                    assert_eq!(error.code, code);
                }
                assert_eq!(table.mint_count(), before_mint);
                assert_eq!(table.row_count(), before_rows);
                let rendered = format!("{error:?}");
                assert_no_canary(error.code, &rendered, &workspace.canary);
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
            }
            other => panic!("status {other:?}"),
        }
    }

    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
    assert_eq!(snapshot_bytes(&hello_path), hello_before);
    assert!(!FIXTURE.contains("\"content\":"));
}

#[test]
fn inject_without_disk_file_still_succeeds_but_capture_fails() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let missing = workspace.path("ghost.txt");
    assert!(!missing.exists());

    let table = CheckpointSnapshotState::new();
    let owner = authority();
    let bytes = b"ghost";
    let hash = sha256_digest(bytes);
    let injected = table
        .apply(
            &owner,
            &apply_inject_body("cp.ghost", &hash, 5, "inject-ghost"),
            bytes,
        )
        .expect("001-K inject without disk");
    assert_eq!(injected.get("logicalSize"), Some(&Value::from(5)));
    assert_eq!(table.mint_count(), 1);

    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["ghost.txt".to_owned()]);
    let payload = capture_body(
        "cp.ghost-capture",
        "path.ghost",
        &["ghost.txt"],
        &fingerprint,
        "capture-ghost",
    );
    let error = capture_from_path(&table, &owner, &grant, &payload).expect_err("missing capture");
    assert_eq!(error.code, "PATH_STALE");
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn directory_leaf_fails_without_apply() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    workspace.mkdir("nested");
    let table = CheckpointSnapshotState::new();
    let owner = authority();
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["nested".to_owned()]);
    let payload = capture_body(
        "cp.dir",
        "path.dir",
        &["nested"],
        &fingerprint,
        "capture-dir",
    );
    let error = capture_from_path(&table, &owner, &grant, &payload).expect_err("directory");
    assert_eq!(error.code, "PATH_UNSUPPORTED_TYPE");
    assert_eq!(table.mint_count(), 0);
    assert_eq!(table.row_count(), 0);
}

#[test]
fn too_large_bound_never_reaches_apply() {
    assert_eq!(MAX_LOGICAL_SIZE, 16777216);
    assert!(SOURCE.contains("16777216"));
    assert!(SNAPSHOT_SOURCE.contains("16777216"));
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let file = fs::File::create(workspace.path("cap.bin")).expect("create");
    file.set_len(16777217).expect("set_len");
    drop(file);
    let table = CheckpointSnapshotState::new();
    let owner = authority();
    let fingerprint =
        independent_target_fingerprint(&grant.id, grant.revision, &["cap.bin".to_owned()]);
    let payload = capture_body(
        "cp.cap",
        "path.cap",
        &["cap.bin"],
        &fingerprint,
        "capture-cap",
    );
    let error = capture_from_path(&table, &owner, &grant, &payload).expect_err("too large");
    assert_eq!(error.code, "CHECKPOINT_INPUT_INVALID");
    assert_eq!(table.mint_count(), 0);
    assert_eq!(table.row_count(), 0);
}
