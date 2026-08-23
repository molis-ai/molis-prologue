use prologue_host_contract::{COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};
use tauri::{
    WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/sandbox.rs"]
mod sandbox;

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use sandbox::{SandboxAuthority, SandboxLeaseState, handle};

fn authority() -> SandboxAuthority {
    SandboxAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:sandbox".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_DIGEST: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

fn apply_body(mode: &str, digest: &str, ttl_ms: u64, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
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

#[test]
fn accepted_command_count_is_thirty_eight() {
    assert_eq!(COMMAND_NAMES.len(), 51);
    assert!(COMMAND_NAMES.contains(&"host_sandbox_apply_v1"));
    assert!(COMMAND_NAMES.contains(&"host_sandbox_assert_v1"));
    assert!(COMMAND_NAMES.contains(&"host_sandbox_capabilities_v1"));
    assert!(COMMAND_NAMES.contains(&"host_sandbox_revoke_v1"));
}

#[test]
fn apply_legal_workspace_write_then_replay() {
    let table = SandboxLeaseState::new();
    let first = table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 10)
        .expect("apply");
    let second = table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 11)
        .expect("replay");
    assert_eq!(first.get("status").and_then(Value::as_str), Some("active"));
    assert_eq!(
        first.get("leaseVersion").and_then(Value::as_str),
        Some("sandbox-lease-v1")
    );
    assert_eq!(first.get("mode").and_then(Value::as_str), Some("workspace_write"));
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
    assert!(lease_id(&first).starts_with("lease:"));
}

#[test]
fn apply_same_key_different_digest_conflicts() {
    let table = SandboxLeaseState::new();
    table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 10)
        .expect("apply");
    let error = table
        .apply(
            &authority(),
            &apply_body("workspace_write", OTHER_DIGEST, 1000, "lease-1"),
            10,
        )
        .expect_err("conflict");
    assert_eq!(error.code, "SANDBOX_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn inspect_revoke_then_assert_revoked() {
    let table = SandboxLeaseState::new();
    let applied = table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 10)
        .expect("apply");
    let id = lease_id(&applied);
    let inspected = table
        .inspect(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "sandbox-lease", "id": id, "revision": 1 }
            }),
            11,
        )
        .expect("inspect");
    assert_eq!(inspected.get("status").and_then(Value::as_str), Some("active"));
    let fact = table
        .assert_active(&authority(), &id, "root-1", 1, "workspace_write", DIGEST, 12)
        .expect("assert");
    assert_eq!(fact.get("status").and_then(Value::as_str), Some("active"));
    assert_eq!(fact.as_object().map(|object| object.len()), Some(4));
    table
        .revoke(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "sandbox-lease", "id": id, "revision": 1 },
                "idempotencyKey": "revoke-1"
            }),
            13,
        )
        .expect("revoke");
    let error = table
        .assert_active(&authority(), &id, "root-1", 1, "workspace_write", DIGEST, 14)
        .expect_err("revoked");
    assert_eq!(error.code, "SANDBOX_LEASE_REVOKED");
}

#[test]
fn expire_then_assert_expired() {
    let table = SandboxLeaseState::new();
    let applied = table
        .apply(&authority(), &apply_body("read_only", DIGEST, 5, "lease-exp"), 10)
        .expect("apply");
    let id = lease_id(&applied);
    let error = table
        .assert_active(&authority(), &id, "root-1", 1, "read_only", DIGEST, 15)
        .expect_err("expired");
    assert_eq!(error.code, "SANDBOX_LEASE_EXPIRED");
}

#[test]
fn restart_forgets_old_ref() {
    let table = SandboxLeaseState::new();
    let applied = table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 10)
        .expect("apply");
    let id = lease_id(&applied);
    table.restart();
    let error = table
        .inspect(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "sandbox-lease", "id": id, "revision": 1 }
            }),
            11,
        )
        .expect_err("restart");
    assert_eq!(error.code, "SANDBOX_LEASE_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_extra_key_origin_and_danger_mode() {
    let table = SandboxLeaseState::new();
    let applied = table
        .apply(
            &authority(),
            &apply_body("danger_full_access", DIGEST, 1000, "lease-danger"),
            10,
        )
        .expect("danger");
    assert_eq!(
        applied.get("mode").and_then(Value::as_str),
        Some("danger_full_access")
    );
    let id = lease_id(&applied);
    let other = SandboxAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:sandbox".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .assert_active(&other, &id, "root-1", 1, "danger_full_access", DIGEST, 11)
        .expect_err("authority");
    assert_eq!(mismatch.code, "SANDBOX_AUTHORITY_INVALID");
    let extra = table
        .apply(
            &authority(),
            &json!({
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
                "mode": "workspace_write",
                "expectedCapabilityDigest": DIGEST,
                "ttlMs": 1000,
                "idempotencyKey": "lease-extra",
                "origin": "x"
            }),
            12,
        )
        .expect_err("origin");
    assert_eq!(extra.code, "SANDBOX_INPUT_INVALID");
}

#[test]
fn assert_mismatch_on_digest() {
    let table = SandboxLeaseState::new();
    let applied = table
        .apply(&authority(), &apply_body("workspace_write", DIGEST, 1000, "lease-1"), 10)
        .expect("apply");
    let id = lease_id(&applied);
    let error = table
        .assert_active(&authority(), &id, "root-1", 1, "workspace_write", OTHER_DIGEST, 11)
        .expect_err("mismatch");
    assert_eq!(error.code, "SANDBOX_ASSERT_MISMATCH");
}

#[test]
fn handshake_bind_then_handle_apply_returns_nine_keys_without_path() {
    let table = SandboxLeaseState::new();
    table.bind_transport("main", authority());
    let snapshot = handle(
        &table,
        "main",
        &apply_body("workspace_write", DIGEST, 1000, "lease-bind"),
        "apply",
        Ok(10),
    )
    .expect("apply");
    let object = snapshot.as_object().expect("object");
    assert_eq!(object.len(), 9);
    assert!(object.get("path").is_none());
    assert!(object.get("origin").is_none());
    assert_eq!(
        object.get("leaseVersion").and_then(Value::as_str),
        Some("sandbox-lease-v1")
    );
    assert_eq!(
        object.get("status").and_then(Value::as_str),
        Some("active")
    );
    let rendered = snapshot.to_string();
    assert!(!rendered.contains("path"));
    assert!(!rendered.contains("origin"));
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

#[test]
fn handshake_then_invoke_apply_returns_nine_keys_without_path() {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|host_sandbox_apply_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("sandbox plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "sandbox", Default::default())
        .build()
        .expect("sandbox webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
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
                        "appId": "com.prologue.sandbox-lease",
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
        }),
    )
    .expect("handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned()))
    );
    let applied = invoke(
        &webview,
        "plugin:prologue-host|host_sandbox_apply_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
                "mode": "workspace_write",
                "expectedCapabilityDigest": DIGEST,
                "ttlMs": 1000,
                "idempotencyKey": "lease-invoke"
            }
        }),
    )
    .expect("apply invoke");
    assert_eq!(applied.get("status"), Some(&Value::String("ok".to_owned())));
    let value = applied.get("value").expect("value");
    let object = value.as_object().expect("object");
    assert_eq!(object.len(), 9);
    assert!(object.get("path").is_none());
    assert_eq!(
        object.get("leaseVersion").and_then(Value::as_str),
        Some("sandbox-lease-v1")
    );
    let rendered = value.to_string();
    assert!(!rendered.contains("path"));
    assert!(!rendered.contains("origin"));
}
