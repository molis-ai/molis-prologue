use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::{sha256_digest, CAPABILITY_COMMANDS, COMMAND_NAMES};
use serde_json::{json, Value};
use tauri::{
    ipc::{CallbackFn, InvokeBody},
    test::{get_ipc_response, mock_builder, mock_context, noop_assets, MockRuntime, INVOKE_KEY},
    webview::InvokeRequest,
    Manager, WebviewWindowBuilder,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use plugin_under_test::HostState;

const SOURCE: &str = include_str!("../src/command.rs");
const LIB: &str = include_str!("../src/lib.rs");
const DEFAULT_TOML: &str = include_str!("../permissions/default.toml");
const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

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
            "prologue-item13-006-{}-{}-CANARY_ABS_PATH_LEAK",
            std::process::id(),
            stamp
        ));
        fs::create_dir_all(&base).expect("workspace");
        let root = fs::canonicalize(&base).expect("canonical workspace");
        fs::create_dir_all(root.join("workspace")).expect("cwd directory");
        let canary = root.to_string_lossy().into_owned();
        Self { root, canary }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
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

fn envelope_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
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
                    "appId": "com.prologue.item13.execute",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "execute-program@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn execute_commands() -> [&'static str; 3] {
    [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|execute_program_v1",
        "plugin:prologue-host|cancel_program_v1",
    ]
}

fn app_with(commands: &[&str]) -> (tauri::App<MockRuntime>, tauri::WebviewWindow<MockRuntime>) {
    let mut context = mock_context(noop_assets());
    for command in commands {
        context
            .runtime_authority_mut()
            .__allow_command((*command).to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("app");
    let webview = WebviewWindowBuilder::new(&app, "execute-program", Default::default())
        .build()
        .expect("webview");
    (app, webview)
}

fn seed_grant(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    workspace: &TempWorkspace,
) {
    let handshake = invoke(
        webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    assert_eq!(handshake.get("status"), Some(&json!("ok")));
    let runtime = handshake
        .pointer("/value/identityProof/runtimeInstanceId")
        .and_then(Value::as_str)
        .expect("runtime")
        .to_owned();
    let owner = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner")
        .to_owned();
    let owner_digest = plugin_under_test::test_owner_digest("com.prologue.item13.execute", &owner);
    plugin_under_test::test_insert_workspace_grant(
        app.handle(),
        &owner_digest,
        &runtime,
        "root.workspace",
        1,
        workspace.root.clone(),
    );
}

fn cwd_ref() -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "opaque-path", "id": "cwd-1", "revision": 1 },
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "grantRevision": 1,
        "kind": "directory",
        "sizeClass": "empty",
        "mtimeMs": null,
        "identityFingerprint": DIGEST,
        "safeRelativeDisplay": "workspace"
    })
}

fn execute_payload(extra: Option<(&str, Value)>) -> Value {
    let mut payload = json!({
        "schemaVersion": 1,
        "sessionRef": { "kind": "session", "id": "session-1", "revision": 1 },
        "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
        "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
        "intent": {
            "kind": "execute-program",
            "spec": {
                "executable": { "basename": "true" },
                "argv": [],
                "cwdRef": cwd_ref(),
                "env": {},
                "timeoutMs": 1000,
                "outputLimitBytes": 1024
            }
        },
        "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
        "policyReceiptRef": { "kind": "policy-receipt", "id": "policy-1", "revision": 1 },
        "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease-1", "revision": 1 },
        "dispatchFenceRef": { "kind": "dispatch-fence", "id": "fence-1", "revision": 1 },
        "canonicalInputHash": DIGEST,
        "idempotencyKey": "cmd-1"
    });
    if let Some((key, value)) = extra {
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), value);
    }
    json!({ "schemaVersion": 1, "payload": payload })
}

fn mint_lease(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    key: &str,
) -> String {
    let authority = app
        .state::<HostState>()
        .sandbox
        .authority_for(webview.label())
        .expect("sandbox authority");
    let now = app
        .state::<HostState>()
        .clock
        .sample()
        .expect("clock")
        .monotonic_ms;
    let issued = app
        .state::<HostState>()
        .sandbox
        .apply(
            &authority,
            &json!({
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
                "mode": "workspace_write",
                "expectedCapabilityDigest": DIGEST,
                "ttlMs": 60_000,
                "idempotencyKey": key
            }),
            now,
        )
        .expect("lease");
    issued["ref"]["id"].as_str().expect("lease id").to_owned()
}

fn mint_receipt(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    key: &str,
) -> String {
    let authority = app
        .state::<HostState>()
        .policy_receipts
        .authority_for(webview.label())
        .expect("receipt authority");
    let now = app
        .state::<HostState>()
        .clock
        .sample()
        .expect("clock")
        .monotonic_ms;
    let issued = app
        .state::<HostState>()
        .policy_receipts
        .issue(
            &authority,
            &json!({
                "schemaVersion": 1,
                "receiptVersion": "policy-receipt-v1",
                "evaluatorVersion": "policy-v1",
                "decision": "allow",
                "reasonCode": "POLICY_RULE_ALLOW",
                "hard": false,
                "capability": { "kind": "process", "operation": "execute" },
                "targetFingerprint": DIGEST,
                "rulesFingerprint": sha256_digest(b"rules"),
                "ttlMs": 60_000,
                "idempotencyKey": key
            }),
            now,
        )
        .expect("receipt");
    issued["ref"]["id"].as_str().expect("receipt id").to_owned()
}

fn mint_fence(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    key: &str,
) -> String {
    let authority = app
        .state::<HostState>()
        .dispatch_fences
        .authority_for(webview.label())
        .expect("fence authority");
    let hash =
        sha256_digest(format!("prologue-execute-program-v1\0{DIGEST}\0effect-1\01").as_bytes());
    let issued = app
        .state::<HostState>()
        .dispatch_fences
        .issue(
            &authority,
            &json!({
                "schemaVersion": 1,
                "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
                "effectRevision": 1,
                "inputHash": hash,
                "idempotencyKey": key
            }),
        )
        .expect("fence");
    issued["ref"]["id"].as_str().expect("fence id").to_owned()
}

fn with_refs(lease_id: &str, receipt_id: &str, fence_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "schemaVersion": 1,
            "sessionRef": { "kind": "session", "id": "session-1", "revision": 1 },
            "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
            "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
            "intent": {
                "kind": "execute-program",
                "spec": {
                    "executable": { "basename": "true" },
                    "argv": [],
                    "cwdRef": cwd_ref(),
                    "env": {},
                    "timeoutMs": 1000,
                    "outputLimitBytes": 1024
                }
            },
            "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
            "policyReceiptRef": { "kind": "policy-receipt", "id": receipt_id, "revision": 1 },
            "sandboxLeaseRef": { "kind": "sandbox-lease", "id": lease_id, "revision": 1 },
            "dispatchFenceRef": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 },
            "canonicalInputHash": DIGEST,
            "idempotencyKey": "cmd-ready"
        }
    })
}

fn assert_no_path_leak(value: &Value, canary: &str) {
    let rendered = value.to_string();
    assert!(!rendered.contains(canary), "leaked path canary: {rendered}");
    assert!(!rendered.contains("/Users/"), "leaked /Users: {rendered}");
}

#[test]
fn command_topology_registers_execute_program() {
    assert_eq!(COMMAND_NAMES.len(), 51);
    assert!(COMMAND_NAMES.contains(&"execute_program_v1"));
    assert!(COMMAND_NAMES.contains(&"cancel_program_v1"));
    assert!(CAPABILITY_COMMANDS
        .iter()
        .any(|(id, commands)| *id == "execute-program@1"
            && commands.contains(&"plugin:prologue-host|execute_program_v1")
            && commands.contains(&"plugin:prologue-host|cancel_program_v1")));
    assert_eq!(CAPABILITY_COMMANDS.len(), 17);
    assert!(LIB.contains("execute_program_v1"));
    assert!(LIB.contains("cancel_program_v1"));
    assert!(!DEFAULT_TOML.contains("execute-program"));
    assert!(!DEFAULT_TOML.contains("execute_program"));
    assert!(SOURCE.contains("std::process"));
    assert!(SOURCE.contains("Command::new"));
    assert!(!SOURCE.contains("sandbox-exec"));
}

#[test]
fn extra_shell_rejects_before_spawn() {
    let workspace = TempWorkspace::new();
    let (app, webview) = app_with(&execute_commands());
    seed_grant(&app, &webview, &workspace);
    let mut payload = execute_payload(None);
    payload["payload"]["intent"]
        .as_object_mut()
        .expect("intent")
        .insert("shell".to_owned(), json!("bash -c"));
    let outcome = invoke(&webview, "plugin:prologue-host|execute_program_v1", payload)
        .expect("error envelope");
    assert_eq!(envelope_code(&outcome), Some("COMMAND_INTENT_INVALID"));
    assert_no_path_leak(&outcome, &workspace.canary);
}

#[test]
fn secret_injection_plan_is_unsupported() {
    let workspace = TempWorkspace::new();
    let (app, webview) = app_with(&execute_commands());
    seed_grant(&app, &webview, &workspace);
    let outcome = invoke(
        &webview,
        "plugin:prologue-host|execute_program_v1",
        execute_payload(Some((
            "secretInjectionPlan",
            json!({
                "consumerRef": { "kind": "skill", "id": "skill-1", "revision": 1 },
                "requirementsFingerprint": DIGEST,
                "bindings": []
            }),
        ))),
    )
    .expect("error envelope");
    assert_eq!(
        envelope_code(&outcome),
        Some("SECRET_INJECTION_UNSUPPORTED")
    );
    assert_no_path_leak(&outcome, &workspace.canary);
}

#[test]
fn legal_true_spawns_after_asserts() {
    let workspace = TempWorkspace::new();
    let (app, webview) = app_with(&execute_commands());
    seed_grant(&app, &webview, &workspace);
    let lease_id = mint_lease(&app, &webview, "lease-ready");
    let receipt_id = mint_receipt(&app, &webview, "receipt-ready");
    let fence_id = mint_fence(&app, &webview, "fence-ready");
    let outcome = invoke(
        &webview,
        "plugin:prologue-host|execute_program_v1",
        with_refs(&lease_id, &receipt_id, &fence_id),
    )
    .expect("success envelope");
    assert_eq!(outcome.get("status"), Some(&json!("ok")));
    assert_eq!(outcome.pointer("/value/spawnCount"), Some(&json!(1)));
    assert_eq!(
        outcome.pointer("/value/classification"),
        Some(&json!("succeeded"))
    );
    assert_eq!(outcome.pointer("/value/exitCode"), Some(&json!(0)));
    assert_no_path_leak(&outcome, &workspace.canary);
    let rendered = outcome.to_string();
    assert!(!rendered.contains("/usr/bin/true"), "leaked program path");
}

#[test]
fn unknown_basename_does_not_spawn() {
    let workspace = TempWorkspace::new();
    let (app, webview) = app_with(&execute_commands());
    seed_grant(&app, &webview, &workspace);
    let lease_id = mint_lease(&app, &webview, "lease-denied");
    let receipt_id = mint_receipt(&app, &webview, "receipt-denied");
    let fence_id = mint_fence(&app, &webview, "fence-denied");
    let mut payload = with_refs(&lease_id, &receipt_id, &fence_id);
    payload["payload"]["intent"]["spec"]["executable"]["basename"] = json!("node");
    let outcome = invoke(&webview, "plugin:prologue-host|execute_program_v1", payload)
        .expect("error envelope");
    assert_eq!(envelope_code(&outcome), Some("COMMAND_DENIED"));
    assert_no_path_leak(&outcome, &workspace.canary);
}

#[test]
fn cancel_without_started_process_is_not_found() {
    let workspace = TempWorkspace::new();
    let (app, webview) = app_with(&execute_commands());
    seed_grant(&app, &webview, &workspace);
    let outcome = invoke(
        &webview,
        "plugin:prologue-host|cancel_program_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "executionRef": { "kind": "host-execution", "id": "exec-1", "revision": 1 },
                "expectedRevision": 1,
                "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
                "idempotencyKey": "cancel-1"
            }
        }),
    )
    .expect("error envelope");
    assert_eq!(envelope_code(&outcome), Some("COMMAND_NOT_FOUND"));
    assert_no_path_leak(&outcome, &workspace.canary);
}
