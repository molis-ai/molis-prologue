use std::{
    fs,
    os::unix::fs::{symlink, MetadataExt},
    path::PathBuf,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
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

const SOURCE: &str = include_str!("../src/file_write.rs");
const LIB: &str = include_str!("../src/lib.rs");
const LEFTOVER_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-13/file-write-checkpoint-lookup.v1.json"
);
const SECRET_SCAN_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-13/file-write-secret-scan-lookup.v1.json"
);
const SWAP_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/file-write-commit-swap.v1.json");
const BOUND_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-13/file-write-secret-scan-bound.v1.json"
);
const DEFAULT_TOML: &str = include_str!("../permissions/default.toml");
const DIGEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const IDENTITY: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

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
            "prologue-item13-004-{}-{}-CANARY_ABS_PATH_LEAK",
            std::process::id(),
            stamp
        ));
        fs::create_dir_all(&base).expect("workspace");
        let root = fs::canonicalize(&base).expect("canonical workspace");
        let canary = root.to_string_lossy().into_owned();
        Self { root, canary }
    }

    fn write(&self, relative: &str, bytes: &[u8]) {
        let path = self.root.join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("parents");
        }
        fs::write(path, bytes).expect("write");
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
                    "appId": "com.prologue.item13.write",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "file-write@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn write_commands() -> [&'static str; 3] {
    [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|file_prepare_patch_v1",
        "plugin:prologue-host|file_commit_patch_v1",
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
    let webview = WebviewWindowBuilder::new(&app, "file-write", Default::default())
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
    let owner_digest = plugin_under_test::test_owner_digest("com.prologue.item13.write", &owner);
    plugin_under_test::test_insert_workspace_grant(
        app.handle(),
        &owner_digest,
        &runtime,
        "root.workspace",
        1,
        workspace.root.clone(),
    );
}

fn prepare_payload(display: &str, text: &str, key: &str) -> Value {
    prepare_payload_base(display, text, key, OTHER)
}

fn prepare_payload_base(display: &str, text: &str, key: &str, base_fingerprint: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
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
                "safeRelativeDisplay": display
            },
            "baseFingerprint": base_fingerprint,
            "patch": {
                "schemaVersion": 1,
                "grammar": "replace-text-v1",
                "text": text
            },
            "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
            "idempotencyKey": key
        }
    })
}

fn commit_payload(proposal_id: &str, lease_id: &str, receipt_id: &str, fence_id: &str) -> Value {
    commit_payload_grant(proposal_id, lease_id, receipt_id, fence_id, "grant-1")
}

fn commit_payload_grant(
    proposal_id: &str,
    lease_id: &str,
    receipt_id: &str,
    fence_id: &str,
    grant_id: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "schemaVersion": 1,
            "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
            "expectedProposalRevision": 1,
            "expectedTargetFingerprint": IDENTITY,
            "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
            "authorizationGrantRef": { "kind": "authorization-grant", "id": grant_id, "revision": 1 },
            "policyReceiptRef": { "kind": "policy-receipt", "id": receipt_id, "revision": 1 },
            "sandboxLeaseRef": { "kind": "sandbox-lease", "id": lease_id, "revision": 1 },
            "dispatchFenceRef": { "kind": "dispatch-fence", "id": fence_id, "revision": 1 },
            "checkpointRef": { "kind": "checkpoint", "id": "checkpoint-1", "revision": 1 },
            "secretScanDecisionRef": { "kind": "secret-scan-decision", "id": "secret-1", "revision": 1 }
        }
    })
}

fn mint_lease(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    ttl_ms: u64,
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
                "ttlMs": ttl_ms,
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
    fingerprint: &str,
    operation: &str,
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
                "capability": { "kind": "path", "operation": operation },
                "targetFingerprint": fingerprint,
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
    proposal_id: &str,
    hash: &str,
    key: &str,
) -> String {
    let authority = app
        .state::<HostState>()
        .dispatch_fences
        .authority_for(webview.label())
        .expect("fence authority");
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
    let _ = proposal_id;
    issued["ref"]["id"].as_str().expect("fence id").to_owned()
}

fn fence_hash(proposal_id: &str) -> String {
    sha256_digest(format!("prologue-file-commit-v1\0{proposal_id}\01\0{IDENTITY}").as_bytes())
}

fn proposal_id(value: &Value) -> String {
    value
        .pointer("/value/ref/id")
        .and_then(Value::as_str)
        .expect("proposal id")
        .to_owned()
}

fn assert_no_path_leak(value: &Value, canary: &str) {
    let rendered = value.to_string();
    assert!(!rendered.contains(canary), "leaked path canary: {rendered}");
    assert!(!rendered.contains("/Users/"), "leaked /Users: {rendered}");
    assert!(!rendered.contains("\"text\":"), "leaked text: {rendered}");
}

fn snapshot_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .pointer("/value")
        .and_then(Value::as_object)
        .expect("value")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

#[test]
fn command_topology_registers_file_write() {
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert!(COMMAND_NAMES.contains(&"file_prepare_patch_v1"));
    assert!(COMMAND_NAMES.contains(&"file_commit_patch_v1"));
    assert!(CAPABILITY_COMMANDS
        .iter()
        .any(|(id, commands)| *id == "file-write@1"
            && commands.contains(&"plugin:prologue-host|file_prepare_patch_v1")
            && commands.contains(&"plugin:prologue-host|file_commit_patch_v1")));
    assert_eq!(CAPABILITY_COMMANDS.len(), 19);
    assert!(LIB.contains("mod file_write"));
    assert!(LIB.contains("proposals:"));
    assert!(!LIB.contains("snapshots:"));
    let default_allows: Vec<&str> = DEFAULT_TOML
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with("\"allow-"))
        .collect();
    assert_eq!(default_allows.len(), 16);
    assert!(!DEFAULT_TOML.contains("file-write"));
    assert!(!DEFAULT_TOML.contains("file_prepare_patch_v1"));
}

#[test]
fn source_oracle_registered_commit_refuses_after_fail_closed_lookups() {
    assert_eq!(SOURCE.matches("apply_held_text_atomically(").count(), 0);
    assert_eq!(SOURCE.matches("fail_closed_registered_commit(").count(), 3);
    let production = SOURCE
        .split("#[cfg(test)]")
        .next()
        .expect("production source");
    for forbidden in [
        "patch_swap::",
        "OpenOptions",
        "fs::rename(",
        "renameat(",
        "renameatx_np(",
        "unlinkat(",
        "remove_file(",
        "create_new(",
        "sync_all(",
    ] {
        assert!(
            !production.contains(forbidden),
            "registered production source contains {forbidden}"
        );
    }
    assert_eq!(SOURCE.matches("lookup_authorization_grant(").count(), 2);
    assert_eq!(SOURCE.matches("lookup_secret_scan_allow(").count(), 2);
    assert_eq!(SOURCE.matches("lookup_checkpoint_ready(").count(), 2);
    assert!(SOURCE.contains("lookup_allow"));
    assert!(SOURCE.contains("lookup_allow_bound"));
    assert!(SOURCE.contains("stored_text"));
    assert!(SOURCE.contains("secret-scan-ruleset.v1"));
    let grant = SOURCE.find("lookup_authorization_grant(").expect("grant");
    let secret = SOURCE.find("lookup_secret_scan_allow(").expect("secret");
    let checkpoint = SOURCE.find("lookup_checkpoint_ready(").expect("checkpoint");
    let refusal = SOURCE
        .find("fail_closed_registered_commit()")
        .expect("fail-closed gate");
    assert!(grant < secret);
    assert!(secret < checkpoint);
    assert!(checkpoint < refusal);
    let gate_start = SOURCE
        .find("fn fail_closed_registered_commit()")
        .expect("gate function");
    let gate_end = SOURCE[gate_start..]
        .find("\n}\n")
        .map(|offset| gate_start + offset)
        .expect("gate end");
    let gate = &SOURCE[gate_start..gate_end];
    for forbidden in [
        "OpenOptions",
        "create_new(",
        "rename(",
        "unlink(",
        "remove_file(",
        "sync_all(",
    ] {
        assert!(!gate.contains(forbidden), "gate contains {forbidden}");
    }
    assert!(SOURCE.contains("lookup_ready_by_checkpoint_id"));
    assert!(!SOURCE.contains("assert_ready("));
    assert!(SOURCE.contains("FILE_POLICY_DENIED"));
    assert!(SOURCE.contains("SECRET_SCAN_REQUIRED"));
    assert!(SOURCE.contains("CHECKPOINT_REQUIRED"));
}

#[test]
fn leftover_checkpoint_id_lookup_consumes_shipped_point_lookup() {
    let fixture: Value = serde_json::from_str(LEFTOVER_FIXTURE).expect("fixture");
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-054")
    );
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(ids, ["legal-lookup", "missing-lookup"]);

    let (app, webview) = app_with(&["plugin:prologue-host|handshake_v1"]);
    invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let authority = app
        .state::<HostState>()
        .checkpoints
        .authority_for(webview.label())
        .expect("checkpoint authority");
    let bytes = b"hello";
    let hash = sha256_digest(bytes);
    app.state::<HostState>()
        .checkpoints
        .apply(
            &authority,
            &json!({
                "schemaVersion": 1,
                "checkpointId": "checkpoint-1",
                "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
                "pathRef": { "kind": "opaque-path", "id": "path.hello", "revision": 1 },
                "bytesHash": hash,
                "logicalSize": 5,
                "idempotencyKey": "file-write-checkpoint-lookup"
            }),
            bytes,
        )
        .expect("apply checkpoint");

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let checkpoint_id = row
            .pointer("/input/checkpointId")
            .and_then(Value::as_str)
            .expect("checkpointId");
        let result = plugin_under_test::test_lookup_checkpoint_ready(
            app.handle(),
            webview.label(),
            checkpoint_id,
        );
        match id {
            "legal-lookup" => {
                assert_eq!(expected.get("status").and_then(Value::as_str), Some("ok"));
                result.expect("ready lookup");
            }
            "missing-lookup" => {
                let code = result.expect_err("missing");
                assert_eq!(
                    code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            other => panic!("case {other}"),
        }
    }
}

#[test]
fn leftover_secret_scan_lookup_consumes_shipped_allow() {
    let fixture: Value = serde_json::from_str(SECRET_SCAN_FIXTURE).expect("fixture");
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-055")
    );
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(ids, ["legal-allow", "missing-allow"]);

    let (app, webview) = app_with(&["plugin:prologue-host|handshake_v1"]);
    invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let authority = app
        .state::<HostState>()
        .secret_scans
        .authority_for(webview.label())
        .expect("secret-scan authority");
    let ruleset = sha256_digest(b"secret-scan-ruleset.v1");
    app.state::<HostState>()
        .secret_scans
        .apply(
            &authority,
            &json!({
                "schemaVersion": 1,
                "decisionId": "secret-1",
                "revision": 1,
                "decision": "allow",
                "expiresAtMs": 9007199254740991_u64,
                "idempotencyKey": "file-write-secret-scan-lookup",
                "contentFingerprint": DIGEST,
                "targetFingerprint": IDENTITY,
                "rulesetFingerprint": ruleset
            }),
        )
        .expect("apply allow");

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let decision_id = row
            .pointer("/input/decisionId")
            .and_then(Value::as_str)
            .expect("decisionId");
        let revision = row
            .pointer("/input/revision")
            .and_then(Value::as_u64)
            .expect("revision") as u32;
        let now_ms = row.get("nowMs").and_then(Value::as_u64).expect("nowMs");
        let result = plugin_under_test::test_lookup_secret_scan_allow(
            app.handle(),
            webview.label(),
            decision_id,
            revision,
            now_ms,
            DIGEST,
            IDENTITY,
            &ruleset,
        );
        match id {
            "legal-allow" => {
                assert_eq!(expected.get("status").and_then(Value::as_str), Some("ok"));
                result.expect("allow lookup");
            }
            "missing-allow" => {
                let code = result.expect_err("missing");
                assert_eq!(
                    code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            other => panic!("case {other}"),
        }
    }
}

#[test]
fn registered_public_commit_is_unavailable_with_zero_target_or_temp_mutation() {
    let fixture: Value = serde_json::from_str(SWAP_FIXTURE).expect("fixture");
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-056")
    );
    let row = fixture
        .get("cases")
        .and_then(Value::as_array)
        .and_then(|cases| cases.first())
        .expect("case");
    assert_eq!(
        row.get("id").and_then(Value::as_str),
        Some("legal-commit-write-count-one")
    );
    let display = row
        .pointer("/input/relativeDisplay")
        .and_then(Value::as_str)
        .expect("display");
    let held_text = row
        .pointer("/input/heldText")
        .and_then(Value::as_str)
        .expect("held");
    let base = row
        .pointer("/input/baseBytes")
        .and_then(Value::as_str)
        .expect("base");
    let workspace = TempWorkspace::new();
    workspace.write(display, base.as_bytes());
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let prepared = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload_base(
            display,
            held_text,
            "swap-prep-1",
            &sha256_digest(base.as_bytes()),
        ),
    )
    .expect("prepare");
    assert_eq!(prepared.get("status"), Some(&json!("ok")), "{prepared}");
    let proposal = proposal_id(&prepared);
    let lease = mint_lease(&app, &webview, 60_000, "lease-swap");
    let receipt = mint_receipt(&app, &webview, IDENTITY, "write", "receipt-swap");
    let fence = mint_fence(
        &app,
        &webview,
        &proposal,
        &fence_hash(&proposal),
        "fence-swap",
    );
    let grant_id =
        plugin_under_test::test_plant_consumed_grant(app.handle(), webview.label(), DIGEST)
            .expect("plant grant");
    let scan_authority = app
        .state::<HostState>()
        .secret_scans
        .authority_for(webview.label())
        .expect("secret-scan authority");
    app.state::<HostState>()
        .secret_scans
        .apply(
            &scan_authority,
            &json!({
                "schemaVersion": 1,
                "decisionId": "secret-1",
                "revision": 1,
                "decision": "allow",
                "expiresAtMs": 9007199254740991_u64,
                "idempotencyKey": "swap-secret-allow",
                "contentFingerprint": sha256_digest(held_text.as_bytes()),
                "targetFingerprint": IDENTITY,
                "rulesetFingerprint": sha256_digest(b"secret-scan-ruleset.v1")
            }),
        )
        .expect("plant allow");
    let checkpoint_authority = app
        .state::<HostState>()
        .checkpoints
        .authority_for(webview.label())
        .expect("checkpoint authority");
    let bytes = base.as_bytes();
    app.state::<HostState>()
        .checkpoints
        .apply(
            &checkpoint_authority,
            &json!({
                "schemaVersion": 1,
                "checkpointId": "checkpoint-1",
                "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
                "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
                "bytesHash": sha256_digest(bytes),
                "logicalSize": bytes.len() as u64,
                "idempotencyKey": "swap-checkpoint"
            }),
            bytes,
        )
        .expect("plant checkpoint");

    let target = workspace.root.join(display);
    let before = fs::symlink_metadata(&target).expect("target metadata");
    let before_parent = fs::symlink_metadata(&workspace.root).expect("parent metadata");
    let mut before_entries: Vec<_> = fs::read_dir(&workspace.root)
        .expect("directory")
        .map(|entry| entry.expect("entry").file_name())
        .collect();
    before_entries.sort();
    let refused = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload_grant(&proposal, &lease, &receipt, &fence, &grant_id),
    )
    .expect("commit envelope");
    assert_eq!(envelope_code(&refused), Some("PATCH_UNAVAILABLE"));
    assert_eq!(refused.pointer("/value/writeCount"), None);
    assert_eq!(fs::read(&target).expect("disk"), base.as_bytes());
    let after = fs::symlink_metadata(&target).expect("target metadata");
    assert_eq!(
        (
            after.dev(),
            after.ino(),
            after.size(),
            after.mode(),
            after.mtime(),
            after.mtime_nsec()
        ),
        (
            before.dev(),
            before.ino(),
            before.size(),
            before.mode(),
            before.mtime(),
            before.mtime_nsec()
        )
    );
    let mut after_entries: Vec<_> = fs::read_dir(&workspace.root)
        .expect("directory")
        .map(|entry| entry.expect("entry").file_name())
        .collect();
    after_entries.sort();
    assert_eq!(after_entries, before_entries);
    let after_parent = fs::symlink_metadata(&workspace.root).expect("parent metadata");
    assert_eq!(
        (after_parent.mtime(), after_parent.mtime_nsec()),
        (before_parent.mtime(), before_parent.mtime_nsec())
    );
    assert_no_path_leak(&refused, &workspace.canary);
}

#[test]
fn leftover_secret_scan_bound_hold_hash_then_registered_commit_refuses() {
    let fixture: Value = serde_json::from_str(BOUND_FIXTURE).expect("fixture");
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-057")
    );
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(ids, ["legal-commit-bound", "mismatch-commit"]);

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let display = row
            .pointer("/input/relativeDisplay")
            .and_then(Value::as_str)
            .expect("display");
        let held_text = row
            .pointer("/input/heldText")
            .and_then(Value::as_str)
            .expect("held");
        let base = row
            .pointer("/input/baseBytes")
            .and_then(Value::as_str)
            .expect("base");
        let expected = row.get("expected").expect("expected");
        let workspace = TempWorkspace::new();
        workspace.write(display, base.as_bytes());
        let (app, webview) = app_with(&write_commands());
        seed_grant(&app, &webview, &workspace);
        let prepared = invoke(
            &webview,
            "plugin:prologue-host|file_prepare_patch_v1",
            prepare_payload_base(
                display,
                held_text,
                &format!("bound-prep-{id}"),
                &sha256_digest(base.as_bytes()),
            ),
        )
        .expect("prepare");
        assert_eq!(prepared.get("status"), Some(&json!("ok")), "{prepared}");
        let proposal = proposal_id(&prepared);
        let lease = mint_lease(&app, &webview, 60_000, &format!("lease-{id}"));
        let receipt = mint_receipt(&app, &webview, IDENTITY, "write", &format!("receipt-{id}"));
        let fence = mint_fence(
            &app,
            &webview,
            &proposal,
            &fence_hash(&proposal),
            &format!("fence-{id}"),
        );
        let grant_id =
            plugin_under_test::test_plant_consumed_grant(app.handle(), webview.label(), DIGEST)
                .expect("plant grant");
        let content_fp = match id {
            "legal-commit-bound" => sha256_digest(held_text.as_bytes()),
            "mismatch-commit" => OTHER.to_owned(),
            other => panic!("case {other}"),
        };
        let scan_authority = app
            .state::<HostState>()
            .secret_scans
            .authority_for(webview.label())
            .expect("secret-scan authority");
        app.state::<HostState>()
            .secret_scans
            .apply(
                &scan_authority,
                &json!({
                    "schemaVersion": 1,
                    "decisionId": "secret-1",
                    "revision": 1,
                    "decision": "allow",
                    "expiresAtMs": 9007199254740991_u64,
                    "idempotencyKey": format!("bound-secret-{id}"),
                    "contentFingerprint": content_fp,
                    "targetFingerprint": IDENTITY,
                    "rulesetFingerprint": sha256_digest(b"secret-scan-ruleset.v1")
                }),
            )
            .expect("plant allow");
        let checkpoint_authority = app
            .state::<HostState>()
            .checkpoints
            .authority_for(webview.label())
            .expect("checkpoint authority");
        let bytes = base.as_bytes();
        app.state::<HostState>()
            .checkpoints
            .apply(
                &checkpoint_authority,
                &json!({
                    "schemaVersion": 1,
                    "checkpointId": "checkpoint-1",
                    "rootRef": { "kind": "authorized-root", "id": "root.workspace", "revision": 1 },
                    "pathRef": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
                    "bytesHash": sha256_digest(bytes),
                    "logicalSize": bytes.len() as u64,
                    "idempotencyKey": format!("bound-checkpoint-{id}")
                }),
                bytes,
            )
            .expect("plant checkpoint");
        let committed = invoke(
            &webview,
            "plugin:prologue-host|file_commit_patch_v1",
            commit_payload_grant(&proposal, &lease, &receipt, &fence, &grant_id),
        );
        match id {
            "legal-commit-bound" => {
                let committed = committed.expect("commit envelope");
                assert_eq!(envelope_code(&committed), Some("PATCH_UNAVAILABLE"));
                assert_eq!(committed.pointer("/value/writeCount"), None);
                let disk = fs::read(workspace.root.join(display)).expect("disk");
                assert_eq!(disk, base.as_bytes());
                assert_no_path_leak(&committed, &workspace.canary);
            }
            "mismatch-commit" => {
                let error = committed.expect("commit envelope");
                assert_eq!(
                    envelope_code(&error),
                    expected.get("code").and_then(Value::as_str)
                );
                assert_eq!(error.pointer("/value/writeCount"), None);
                let disk = fs::read(workspace.root.join(display)).expect("disk");
                assert_eq!(disk, base.as_bytes());
                assert_no_path_leak(&error, &workspace.canary);
            }
            other => panic!("case {other}"),
        }
    }
}

#[test]
fn default_acl_denies_file_write_before_handler() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&["plugin:prologue-host|handshake_v1"]);
    invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let before = plugin_under_test::test_proposal_row_count(app.handle());
    let denied = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "acl-1"),
    );
    assert!(denied.is_err(), "missing ACL must fail before handler");
    assert_eq!(
        plugin_under_test::test_proposal_row_count(app.handle()),
        before
    );
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
}

#[test]
fn prepare_persists_held_snapshot_without_touching_target() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let first = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "prep-1"),
    )
    .expect("prepare");
    assert_eq!(first.get("status"), Some(&json!("ok")), "{first}");
    assert_eq!(
        snapshot_keys(&first),
        [
            "baseFingerprint",
            "operationRef",
            "ref",
            "rootRef",
            "schemaVersion",
            "snapshotVersion",
            "status",
            "textHash",
            "textLength"
        ]
    );
    assert_eq!(first.pointer("/value/status"), Some(&json!("held")));
    assert_eq!(
        first.pointer("/value/snapshotVersion"),
        Some(&json!("patch-proposal-v1"))
    );
    assert!(first.pointer("/value/text").is_none());
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
    assert_no_path_leak(&first, &workspace.canary);
    let replay = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "prep-1"),
    )
    .expect("replay");
    assert_eq!(replay.pointer("/value/ref"), first.pointer("/value/ref"));
    assert_eq!(plugin_under_test::test_proposal_row_count(app.handle()), 1);

    let other = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("other.txt", "alt", "prep-2"),
    )
    .expect("second path");
    assert_eq!(other.pointer("/value/status"), Some(&json!("held")));
    assert_ne!(other.pointer("/value/ref"), first.pointer("/value/ref"));
    assert_eq!(plugin_under_test::test_proposal_row_count(app.handle()), 2);
}

#[test]
fn prepare_rejects_directory_and_extra_keys() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let mut directory = prepare_payload("notes.txt", "next", "dir-1");
    directory
        .pointer_mut("/payload/targetRef/kind")
        .map(|value| *value = json!("directory"));
    let denied = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        directory,
    )
    .expect("directory envelope");
    assert_eq!(envelope_code(&denied), Some("PATCH_INVALID"));
    assert_no_path_leak(&denied, &workspace.canary);

    let mut extra = prepare_payload("notes.txt", "next", "extra-1");
    extra
        .pointer_mut("/payload")
        .and_then(Value::as_object_mut)
        .expect("payload")
        .insert("lease".to_owned(), json!("x"));
    let extra_denied = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        extra,
    )
    .expect("extra envelope");
    assert_eq!(envelope_code(&extra_denied), Some("PATCH_INVALID"));
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
}

#[test]
fn commit_malformed_keys_and_fail_closed_lookups() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let prepared = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "commit-1"),
    )
    .expect("prepare");
    let proposal = proposal_id(&prepared);
    let lease = mint_lease(&app, &webview, 60_000, "lease-commit");
    let receipt = mint_receipt(&app, &webview, IDENTITY, "write", "receipt-commit");
    let fence = mint_fence(
        &app,
        &webview,
        &proposal,
        &fence_hash(&proposal),
        "fence-commit",
    );

    let mut extra = commit_payload(&proposal, &lease, &receipt, &fence);
    extra
        .pointer_mut("/payload")
        .and_then(Value::as_object_mut)
        .expect("payload")
        .insert("path".to_owned(), json!("x"));
    let extra_denied =
        invoke(&webview, "plugin:prologue-host|file_commit_patch_v1", extra).expect("extra commit");
    assert_eq!(envelope_code(&extra_denied), Some("PATCH_INVALID"));
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );

    let grant_denied = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, &lease, &receipt, &fence),
    )
    .expect("grant denied");
    assert_eq!(envelope_code(&grant_denied), Some("FILE_POLICY_DENIED"));
    assert_eq!(grant_denied.pointer("/value/writeCount"), None);
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
    assert_no_path_leak(&grant_denied, &workspace.canary);
}

#[test]
fn commit_lease_path_policy_fence_negatives() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let prepared = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "neg-1"),
    )
    .expect("prepare");
    let proposal = proposal_id(&prepared);
    let receipt = mint_receipt(&app, &webview, IDENTITY, "write", "receipt-neg");
    let missing = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, "lease:missing", &receipt, "fence:missing"),
    )
    .expect("missing lease");
    assert_eq!(envelope_code(&missing), Some("SANDBOX_LEASE_NOT_FOUND"));
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );

    let short = mint_lease(&app, &webview, 1, "lease-expired");
    thread::sleep(Duration::from_millis(5));
    let expired = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, &short, &receipt, "fence:missing"),
    )
    .expect("expired lease");
    assert_eq!(envelope_code(&expired), Some("SANDBOX_LEASE_EXPIRED"));

    let live_lease = mint_lease(&app, &webview, 60_000, "lease-live");
    fs::remove_file(workspace.root.join("notes.txt")).expect("unlink");
    let stale = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, &live_lease, &receipt, "fence:missing"),
    )
    .expect("stale path");
    assert_eq!(envelope_code(&stale), Some("PATH_STALE"));
    workspace.write("notes.txt", b"keep");

    let link = workspace.root.join("link.txt");
    let _ = fs::remove_file(&link);
    symlink(workspace.root.join("notes.txt"), &link).expect("symlink");
    let linked = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("link.txt", "next", "neg-link"),
    )
    .expect("prepare link");
    let linked_id = proposal_id(&linked);
    let linked_lease = mint_lease(&app, &webview, 60_000, "lease-link");
    let linked_receipt = mint_receipt(&app, &webview, IDENTITY, "write", "receipt-link");
    let linked_commit = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&linked_id, &linked_lease, &linked_receipt, "fence:missing"),
    )
    .expect("symlink commit");
    assert_eq!(envelope_code(&linked_commit), Some("PATH_OUTSIDE_ROOT"));

    let policy = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, &live_lease, "receipt:missing", "fence:missing"),
    )
    .expect("policy");
    assert_eq!(envelope_code(&policy), Some("FILE_POLICY_DENIED"));

    let fence = mint_fence(&app, &webview, &proposal, OTHER, "fence-mismatch");
    let mismatch = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(&proposal, &live_lease, &receipt, &fence),
    )
    .expect("fence mismatch");
    assert_eq!(envelope_code(&mismatch), Some("FILE_POLICY_DENIED"));
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
    assert_no_path_leak(&mismatch, &workspace.canary);
}

#[test]
fn restart_clears_held_proposals() {
    let workspace = TempWorkspace::new();
    workspace.write("notes.txt", b"keep");
    let (app, webview) = app_with(&write_commands());
    seed_grant(&app, &webview, &workspace);
    let prepared = invoke(
        &webview,
        "plugin:prologue-host|file_prepare_patch_v1",
        prepare_payload("notes.txt", "next", "restart-1"),
    )
    .expect("prepare");
    let proposal = proposal_id(&prepared);
    plugin_under_test::test_restart_proposals(app.handle());
    let missing = invoke(
        &webview,
        "plugin:prologue-host|file_commit_patch_v1",
        commit_payload(
            &proposal,
            "lease:missing",
            "receipt:missing",
            "fence:missing",
        ),
    )
    .expect("restarted");
    assert_eq!(envelope_code(&missing), Some("PATCH_PROPOSAL_NOT_FOUND"));
    assert_eq!(
        fs::read(workspace.root.join("notes.txt")).expect("bytes"),
        b"keep"
    );
}
