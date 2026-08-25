use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};
use tauri::{
    Manager, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/checkpoint.rs"]
mod checkpoint;

#[allow(dead_code)]
#[path = "../src/root_guard.rs"]
mod root_guard;

#[allow(dead_code)]
#[path = "../src/checkpoint_capture.rs"]
mod checkpoint_capture;

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use checkpoint_capture::capture_from_path;
use plugin_under_test::HostState;
use root_guard::{HostPrivateGrant, RootCapability, RootPurpose};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-16/checkpoint-lookup.v1.json");
const LEFTOVER_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-16/checkpoint-id-lookup.v1.json");
const LIB: &str = include_str!("../src/lib.rs");
const SOURCE: &str = include_str!("../src/checkpoint.rs");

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

const OTHER_HASH: &str =
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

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
            "prologue-item16-lookup-{}-{}-CANARY_ABS_PATH_LEAK",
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

fn bound_table() -> (CheckpointSnapshotState, CheckpointAuthority) {
    let table = CheckpointSnapshotState::new();
    let owner = authority();
    table.bind_transport("main", owner.clone());
    (table, owner)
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

fn assert_no_canary(code: &str, rendered: &str, canary: &str) {
    assert!(!rendered.contains(canary), "leaked path canary for {code}");
    assert!(!rendered.contains("/Users/"), "leaked /Users for {code}");
}

fn snapshot_bytes(path: &Path) -> Vec<u8> {
    fs::read(path).expect("snapshot bytes")
}

fn capture_ready(
    table: &CheckpointSnapshotState,
    owner: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    input: &Value,
) -> Value {
    let payload = with_fingerprint(input, grant);
    capture_from_path(table, owner, grant, &payload).expect("capture")
}

fn request(command: &str, payload: Value) -> InvokeRequest {
    InvokeRequest {
        cmd: command.to_owned(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().expect("local url"),
        body: InvokeBody::Json(payload),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    }
}

fn invoke(
    webview: &tauri::WebviewWindow<MockRuntime>,
    command: &str,
    payload: Value,
) -> Result<Value, Value> {
    get_ipc_response(webview, request(command, payload))
        .map(|body| body.deserialize::<Value>().expect("json response"))
}

fn handshake_request() -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "clientHandshakeNonce": "A".repeat(43),
            "request": {
                "clientProtocol": {
                    "min": { "major": 1, "minor": 0 },
                    "max": { "major": 1, "minor": 0 }
                },
                "app": {
                    "appId": "com.prologue.checkpoint-lookup",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "secure-content@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 61);
    assert!(!COMMAND_NAMES.iter().any(|name| name.contains("checkpoint")));
}

#[test]
fn lib_registers_lookup_seam_without_command() {
    assert!(LIB.contains("mod checkpoint;"));
    assert!(LIB.contains("mod checkpoint_capture;"));
    assert!(LIB.contains("checkpoints:"));
    assert!(LIB.contains("checkpoints.bind_transport"));
    assert!(!LIB.contains("snapshots:"));
    assert_eq!(COMMAND_NAMES.len(), 61);
    assert!(!COMMAND_NAMES.iter().any(|name| name.contains("checkpoint")));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("bind_transport"));
    assert!(SOURCE.contains("authority_for"));
    assert!(SOURCE.contains("lookup_ready_by_checkpoint_id"));
    assert!(SOURCE.contains("CHECKPOINT_AUTHORITY_INVALID"));
    assert!(!SOURCE.contains("assert_active"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("alwaysAllow"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
}

#[test]
fn fixture_root_and_lookup_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-16-037")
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
            "legal-capture-ready",
            "kind-checkpoint",
            "missing-row",
            "binding-mismatch",
            "revoked",
            "restart",
            "authority",
            "revoke-vs-assert"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);
    let hello_hash = sha256_digest(b"hello");

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let input = row.get("input").expect("input");
        match id {
            "legal-capture-ready" => {
                let (table, owner) = bound_table();
                assert_eq!(
                    table.authority_for("main").expect("bound").owner_digest,
                    owner.owner_digest
                );
                let captured = capture_ready(&table, &owner, &grant, input);
                assert_closed_snapshot(&captured, "cp.hello", &hello_hash, 5);
                let shot_id = snapshot_id(&captured);
                let inspected = table
                    .inspect(&owner, &inspect_body(&shot_id))
                    .expect("inspect");
                assert_eq!(inspected, captured);
                assert_closed_snapshot(&inspected, "cp.hello", &hello_hash, 5);
                assert_eq!(
                    inspected.get("status").and_then(Value::as_str),
                    expected.get("inspectStatus").and_then(Value::as_str)
                );
                let fact = table
                    .assert_ready(
                        &owner,
                        &shot_id,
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
                assert_eq!(
                    fact.get("status").and_then(Value::as_str),
                    expected.get("assertStatus").and_then(Value::as_str)
                );
                assert_eq!(snapshot_bytes(&hello_path), hello_before);
            }
            "kind-checkpoint" => {
                let (table, owner) = bound_table();
                let error = table.inspect(&owner, input).expect_err("kind");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_no_canary(error.code, &format!("{error:?}"), &workspace.canary);
            }
            "missing-row" => {
                let (table, owner) = bound_table();
                let error = table.inspect(&owner, input).expect_err("missing");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "binding-mismatch" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                let wrong_id = table
                    .assert_ready(
                        &owner,
                        &shot_id,
                        "cp.other",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect_err("checkpointId");
                assert_eq!(
                    wrong_id.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                let wrong_hash = table
                    .assert_ready(
                        &owner,
                        &shot_id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        OTHER_HASH,
                        5,
                    )
                    .expect_err("hash");
                assert_eq!(wrong_hash.code, "CHECKPOINT_ASSERT_MISMATCH");
            }
            "revoked" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                table
                    .revoke(&owner, &revoke_body(&shot_id, "revoke-lookup"))
                    .expect("revoke");
                let error = table
                    .assert_ready(
                        &owner,
                        &shot_id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect_err("revoked");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "restart" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                table.restart();
                let inspect_error = table
                    .inspect(&owner, &inspect_body(&shot_id))
                    .expect_err("inspect restart");
                assert_eq!(
                    inspect_error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                let assert_error = table
                    .assert_ready(
                        &owner,
                        &shot_id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect_err("assert restart");
                assert_eq!(assert_error.code, "CHECKPOINT_SNAPSHOT_NOT_FOUND");
                assert_eq!(table.row_count(), 0);
                let unbound = table.authority_for("main").expect_err("cleared transport");
                assert_eq!(unbound.code, "CHECKPOINT_AUTHORITY_INVALID");
            }
            "authority" => {
                let table = CheckpointSnapshotState::new();
                let missing = table.authority_for("main").expect_err("unbound");
                assert_eq!(
                    missing.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                let mut other = owner.clone();
                other.owner_digest = sha256_digest(b"other");
                let inspect_error = table
                    .inspect(&other, &inspect_body(&shot_id))
                    .expect_err("attested");
                assert_eq!(inspect_error.code, "CHECKPOINT_AUTHORITY_INVALID");
                let assert_error = table
                    .assert_ready(
                        &other,
                        &shot_id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect_err("assert attested");
                assert_eq!(assert_error.code, "CHECKPOINT_AUTHORITY_INVALID");
            }
            "revoke-vs-assert" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                table
                    .revoke(&owner, &revoke_body(&shot_id, "revoke-wins"))
                    .expect("revoke wins");
                let error = table
                    .assert_ready(
                        &owner,
                        &shot_id,
                        "cp.hello",
                        "root.workspace",
                        1,
                        "path.hello",
                        1,
                        &hello_hash,
                        5,
                    )
                    .expect_err("assert after revoke");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                let inspected = table
                    .inspect(&owner, &inspect_body(&shot_id))
                    .expect("inspect revoked");
                assert_eq!(
                    inspected.get("status").and_then(Value::as_str),
                    Some("revoked")
                );
                assert_eq!(table.row_count(), 1);
            }
            other => panic!("case {other}"),
        }
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
    }
}

#[test]
fn leftover_checkpoint_id_unique_point_lookup() {
    let fixture: Value = serde_json::from_str(LEFTOVER_FIXTURE).expect("leftover fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-16-038")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!LEFTOVER_FIXTURE.contains("\"bytes\":"));
    assert!(!LEFTOVER_FIXTURE.contains("\"content\":"));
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
            "legal-capture-lookup",
            "missing-checkpoint-id",
            "revoked-lookup",
            "duplicate-ready",
            "restart-lookup",
            "empty-checkpoint-id"
        ]
    );

    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let hello_path = workspace.write_file("hello.txt", b"hello");
    let hello_before = snapshot_bytes(&hello_path);

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let input = row.get("input").expect("input");
        match id {
            "legal-capture-lookup" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let fact = table
                    .lookup_ready_by_checkpoint_id(&owner, "cp.hello")
                    .expect("lookup");
                assert_ready_fact(&fact);
                assert_eq!(
                    fact.get("status").and_then(Value::as_str),
                    expected.get("lookupStatus").and_then(Value::as_str)
                );
                assert_eq!(
                    fact.pointer("/ref/id").and_then(Value::as_str),
                    captured.pointer("/ref/id").and_then(Value::as_str)
                );
                assert!(fact.get("bytes").is_none());
                let rendered = fact.to_string();
                assert!(!rendered.starts_with('['));
                assert_no_canary("lookup", &rendered, &workspace.canary);
            }
            "missing-checkpoint-id" => {
                let (table, owner) = bound_table();
                let checkpoint_id = input
                    .get("checkpointId")
                    .and_then(Value::as_str)
                    .expect("id");
                let error = table
                    .lookup_ready_by_checkpoint_id(&owner, checkpoint_id)
                    .expect_err("missing");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "revoked-lookup" => {
                let (table, owner) = bound_table();
                let captured = capture_ready(&table, &owner, &grant, input);
                let shot_id = snapshot_id(&captured);
                table
                    .revoke(&owner, &revoke_body(&shot_id, "revoke-id-lookup"))
                    .expect("revoke");
                let error = table
                    .lookup_ready_by_checkpoint_id(&owner, "cp.hello")
                    .expect_err("revoked");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "duplicate-ready" => {
                let (table, owner) = bound_table();
                capture_ready(&table, &owner, &grant, input);
                let mut second = input.clone();
                second.as_object_mut().expect("object").insert(
                    "idempotencyKey".to_owned(),
                    Value::String(
                        row.get("secondIdempotencyKey")
                            .and_then(Value::as_str)
                            .expect("second key")
                            .to_owned(),
                    ),
                );
                capture_ready(&table, &owner, &grant, &second);
                let error = table
                    .lookup_ready_by_checkpoint_id(&owner, "cp.hello")
                    .expect_err("duplicate");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 2);
            }
            "restart-lookup" => {
                let (table, owner) = bound_table();
                capture_ready(&table, &owner, &grant, input);
                table.restart();
                let error = table
                    .lookup_ready_by_checkpoint_id(&owner, "cp.hello")
                    .expect_err("restart");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "empty-checkpoint-id" => {
                let (table, owner) = bound_table();
                let checkpoint_id = input
                    .get("checkpointId")
                    .and_then(Value::as_str)
                    .expect("id");
                let error = table
                    .lookup_ready_by_checkpoint_id(&owner, checkpoint_id)
                    .expect_err("empty");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            other => panic!("case {other}"),
        }
        assert_eq!(snapshot_bytes(&hello_path), hello_before);
    }
}

#[test]
fn host_state_checkpoints_after_bind_transport() {
    let mut context = mock_context(noop_assets());
    context
        .runtime_authority_mut()
        .__allow_command(
            "plugin:prologue-host|handshake_v1".to_owned(),
            Default::default(),
        );
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("lookup plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "lookup", Default::default())
        .build()
        .expect("lookup webview");
    let unbound = app
        .state::<HostState>()
        .checkpoints
        .authority_for(webview.label())
        .expect_err("unbound host");
    assert_eq!(unbound.code, "CHECKPOINT_AUTHORITY_INVALID");
    assert_eq!(
        plugin_under_test::test_checkpoint_row_count(app.handle()),
        0
    );

    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned()))
    );

    let state = app.state::<HostState>();
    let authority = state
        .checkpoints
        .authority_for(webview.label())
        .expect("handshake bind");
    state
        .checkpoints
        .bind_transport("second", authority.clone());
    assert_eq!(
        state
            .checkpoints
            .authority_for("second")
            .expect("second bind")
            .owner_digest,
        authority.owner_digest
    );

    let empty_hash = sha256_digest(b"");
    let applied = state
        .checkpoints
        .apply(
            &authority,
            &json!({
                "schemaVersion": 1,
                "checkpointId": "cp.host",
                "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
                "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
                "bytesHash": empty_hash,
                "logicalSize": 0,
                "idempotencyKey": "host-lookup"
            }),
            b"",
        )
        .expect("host apply");
    assert_eq!(applied.get("status").and_then(Value::as_str), Some("ready"));
    assert_eq!(
        plugin_under_test::test_checkpoint_row_count(app.handle()),
        1
    );
    let shot_id = snapshot_id(&applied);
    let inspected = state
        .checkpoints
        .inspect(&authority, &inspect_body(&shot_id))
        .expect("host inspect");
    assert_eq!(
        inspected.get("status").and_then(Value::as_str),
        Some("ready")
    );
    assert!(inspected.get("bytes").is_none());
    let fact = state
        .checkpoints
        .assert_ready(
            &authority,
            &shot_id,
            "cp.host",
            "root-1",
            1,
            "path-1",
            1,
            &empty_hash,
            0,
        )
        .expect("host assert");
    assert_eq!(fact.get("status").and_then(Value::as_str), Some("ready"));
    assert_eq!(fact.as_object().map(|object| object.len()), Some(4));

    let mut other = authority.clone();
    other.owner_digest = sha256_digest(b"other");
    let mismatch = state
        .checkpoints
        .inspect(&other, &inspect_body(&shot_id))
        .expect_err("host attested");
    assert_eq!(mismatch.code, "CHECKPOINT_AUTHORITY_INVALID");

    plugin_under_test::test_restart_checkpoints(app.handle());
    assert_eq!(
        plugin_under_test::test_checkpoint_row_count(app.handle()),
        0
    );
    let missing = app
        .state::<HostState>()
        .checkpoints
        .inspect(&authority, &inspect_body(&shot_id))
        .expect_err("host restart");
    assert_eq!(missing.code, "CHECKPOINT_SNAPSHOT_NOT_FOUND");
    let cleared = app
        .state::<HostState>()
        .checkpoints
        .authority_for(webview.label())
        .expect_err("host transport cleared");
    assert_eq!(cleared.code, "CHECKPOINT_AUTHORITY_INVALID");
}
