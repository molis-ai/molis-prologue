use prologue_host_contract::COMMAND_NAMES;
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

#[allow(dead_code)]
#[path = "../src/secret_scan.rs"]
mod secret_scan;

use plugin_under_test::HostState;
use secret_scan::{SecretScanAuthority, SecretScanDecisionState};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-24/secret-scan-host.v1.json");
const FINGERPRINT_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-24/secret-scan-fingerprint.v1.json");
const SOURCE: &str = include_str!("../src/secret_scan.rs");
const LIB: &str = include_str!("../src/lib.rs");

fn authority() -> SecretScanAuthority {
    SecretScanAuthority {
        owner_digest: "sha256:owner".to_owned(),
        runtime_instance: "runtime:scan".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn bound_table() -> (SecretScanDecisionState, SecretScanAuthority) {
    let table = SecretScanDecisionState::new();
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
                    "appId": "com.prologue.secret-scan",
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
fn accepted_command_count_unchanged() {
    assert_eq!(COMMAND_NAMES.len(), 61);
    assert!(!COMMAND_NAMES.iter().any(|name| name.contains("secret")));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains("lookup_allow"));
    assert!(SOURCE.contains("lookup_allow_bound"));
    assert!(SOURCE.contains("contentFingerprint"));
    assert!(SOURCE.contains("bind_transport"));
    assert!(!SOURCE.contains("issueSecretScanDecisionV1"));
    assert!(!SOURCE.contains("sandbox-exec"));
    assert!(!SOURCE.contains("Date"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!LIB.contains("secret_scan_v1"));
    assert!(LIB.contains("mod secret_scan;"));
    assert!(LIB.contains("secret_scans:"));
    assert!(LIB.contains("secret_scans.bind_transport"));
}

#[test]
fn leftover_host_known_secret_scan_table() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-24-015")
    );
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
            "legal-allow",
            "missing",
            "block",
            "expired",
            "extra-key",
            "restart"
        ]
    );

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let input = row.get("input").expect("input");
        let now_ms = row.get("nowMs").and_then(Value::as_u64).unwrap_or(0);
        let (table, owner) = bound_table();
        match id {
            "legal-allow" => {
                let applied = table.apply(&owner, input).expect("apply");
                assert_eq!(applied.get("schemaVersion"), Some(&Value::from(1)));
                assert_eq!(applied.get("status").and_then(Value::as_str), Some("ready"));
                assert_eq!(
                    applied.get("decision").and_then(Value::as_str),
                    Some("allow")
                );
                assert!(applied.get("content").is_none());
                table
                    .lookup_allow(&owner, "scan-allow-1", 1, now_ms)
                    .expect("lookup");
                assert_eq!(table.row_count(), 1);
            }
            "missing" => {
                let error = table
                    .lookup_allow(&owner, "scan-missing", 1, now_ms)
                    .expect_err("missing");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 0);
            }
            "block" => {
                table.apply(&owner, input).expect("apply block");
                let error = table
                    .lookup_allow(&owner, "scan-block-1", 1, now_ms)
                    .expect_err("block");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "expired" => {
                table.apply(&owner, input).expect("apply expired");
                let error = table
                    .lookup_allow(&owner, "scan-expired-1", 1, now_ms)
                    .expect_err("expired");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "extra-key" => {
                let error = table.apply(&owner, input).expect_err("extra");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 0);
            }
            "restart" => {
                table.apply(&owner, input).expect("apply restart");
                table.restart();
                let error = table
                    .lookup_allow(&owner, "scan-restart-1", 1, now_ms)
                    .expect_err("restart");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 0);
            }
            other => panic!("case {other}"),
        }
    }
}

fn bound_lookup_args(row: &Value) -> (&str, u32, &str, &str, &str) {
    let lookup = row.get("lookup").expect("lookup");
    (
        lookup
            .get("decisionId")
            .and_then(Value::as_str)
            .expect("decisionId"),
        lookup
            .get("revision")
            .and_then(Value::as_u64)
            .expect("revision") as u32,
        lookup
            .get("contentFingerprint")
            .and_then(Value::as_str)
            .expect("contentFingerprint"),
        lookup
            .get("targetFingerprint")
            .and_then(Value::as_str)
            .expect("targetFingerprint"),
        lookup
            .get("rulesetFingerprint")
            .and_then(Value::as_str)
            .expect("rulesetFingerprint"),
    )
}

#[test]
fn leftover_fingerprint_bind() {
    let fixture: Value = serde_json::from_str(FINGERPRINT_FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-24-017")
    );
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
            "legal-bound-allow",
            "content-mismatch",
            "unbound-row",
            "extra-key",
            "invalid-fingerprint",
            "restart"
        ]
    );

    for row in cases {
        let id = row.get("id").and_then(Value::as_str).expect("id");
        let expected = row.get("expected").expect("expected");
        let input = row.get("input").expect("input");
        let now_ms = row.get("nowMs").and_then(Value::as_u64).unwrap_or(0);
        let (table, owner) = bound_table();
        match id {
            "legal-bound-allow" => {
                let applied = table.apply(&owner, input).expect("apply");
                assert_eq!(applied.get("schemaVersion"), Some(&Value::from(1)));
                assert_eq!(applied.get("status").and_then(Value::as_str), Some("ready"));
                assert!(applied.get("content").is_none());
                assert!(applied.get("contentFingerprint").is_none());
                let (decision_id, revision, content, target, ruleset) = bound_lookup_args(row);
                table
                    .lookup_allow_bound(
                        &owner,
                        decision_id,
                        revision,
                        now_ms,
                        content,
                        target,
                        ruleset,
                    )
                    .expect("bound lookup");
                assert_eq!(table.row_count(), 1);
            }
            "content-mismatch" | "unbound-row" => {
                table.apply(&owner, input).expect("apply");
                let (decision_id, revision, content, target, ruleset) = bound_lookup_args(row);
                let error = table
                    .lookup_allow_bound(
                        &owner,
                        decision_id,
                        revision,
                        now_ms,
                        content,
                        target,
                        ruleset,
                    )
                    .expect_err("mismatch");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
            }
            "extra-key" | "invalid-fingerprint" => {
                let error = table.apply(&owner, input).expect_err("invalid");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 0);
            }
            "restart" => {
                table.apply(&owner, input).expect("apply restart");
                table.restart();
                let (decision_id, revision, content, target, ruleset) = bound_lookup_args(row);
                let error = table
                    .lookup_allow_bound(
                        &owner,
                        decision_id,
                        revision,
                        now_ms,
                        content,
                        target,
                        ruleset,
                    )
                    .expect_err("restart");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.row_count(), 0);
            }
            other => panic!("case {other}"),
        }
    }
}

#[test]
fn handshake_binds_secret_scan_authority() {
    let mut context = mock_context(noop_assets());
    context.runtime_authority_mut().__allow_command(
        "plugin:prologue-host|handshake_v1".to_owned(),
        Default::default(),
    );
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("app");
    let webview = WebviewWindowBuilder::new(&app, "scan", Default::default())
        .build()
        .expect("webview");
    let unbound = app
        .state::<HostState>()
        .secret_scans
        .authority_for(webview.label())
        .expect_err("unbound");
    assert_eq!(unbound.code, "SECRET_SCAN_AUTHORITY_INVALID");
    invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    app.state::<HostState>()
        .secret_scans
        .authority_for(webview.label())
        .expect("bound");
    assert_eq!(
        plugin_under_test::test_secret_scan_row_count(app.handle()),
        0
    );
}
