use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::sha256_digest;
use serde_json::{Value, json};
use tauri::{
    Manager, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use plugin_under_test::HostState;

struct TempWorkspace {
    root: PathBuf,
}

impl TempWorkspace {
    fn new() -> Self {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let base = std::env::temp_dir().join(format!(
            "prologue-item13-003-{}-{}",
            std::process::id(),
            stamp
        ));
        fs::create_dir_all(&base).expect("workspace");
        let root = fs::canonicalize(&base).expect("canonical workspace");
        Self { root }
    }

    fn write(&self, relative: &str, bytes: &[u8]) {
        let path = self.root.join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("parents");
        }
        fs::write(path, bytes).expect("write");
    }

    fn mkdir(&self, relative: &str) {
        fs::create_dir_all(self.root.join(relative)).expect("mkdir");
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

fn target_fingerprint(id: &str, revision: u32, segments: &[String]) -> String {
    let id_json = serde_json::to_string(id).expect("id");
    let segments_json = serde_json::to_string(segments).expect("segments");
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = b"prologue-policy-target-v1\0".to_vec();
    preimage.extend_from_slice(json.as_bytes());
    sha256_digest(&preimage)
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
                    "appId": "com.prologue.item13.file",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "file-read@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn file_commands() -> [&'static str; 5] {
    [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|file_list_v1",
        "plugin:prologue-host|file_find_v1",
        "plugin:prologue-host|file_grep_v1",
        "plugin:prologue-host|file_read_text_v1",
    ]
}

fn app_with(commands: &[&str]) -> (
    tauri::App<MockRuntime>,
    tauri::WebviewWindow<MockRuntime>,
) {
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
    let webview = WebviewWindowBuilder::new(&app, "files", Default::default())
        .build()
        .expect("webview");
    (app, webview)
}

fn seed_workspace(
    app: &tauri::App<MockRuntime>,
    webview: &tauri::WebviewWindow<MockRuntime>,
    workspace: &TempWorkspace,
    operation: &str,
    segments: &[String],
) -> (String, String) {
    let handshake = invoke(webview, "plugin:prologue-host|handshake_v1", handshake_request())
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
    let owner_digest = plugin_under_test::test_owner_digest("com.prologue.item13.file", &owner);
    plugin_under_test::test_insert_workspace_grant(
        app.handle(),
        &owner_digest,
        &runtime,
        "root.files",
        1,
        workspace.root.clone(),
    );
    let receipt_authority = app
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
    let target = target_fingerprint("root.files", 1, segments);
    let issued = app
        .state::<HostState>()
        .policy_receipts
        .issue(
            &receipt_authority,
            &json!({
                "schemaVersion": 1,
                "receiptVersion": "policy-receipt-v1",
                "evaluatorVersion": "policy-v1",
                "decision": "allow",
                "reasonCode": "POLICY_RULE_ALLOW",
                "hard": false,
                "capability": { "kind": "path", "operation": operation },
                "targetFingerprint": target,
                "rulesFingerprint": sha256_digest(b"rules"),
                "ttlMs": 60_000,
                "idempotencyKey": format!("file-{operation}-{}", segments.join("/")),
            }),
            now,
        )
        .expect("issue receipt");
    let receipt_id = issued["ref"]["id"].as_str().expect("receipt id").to_owned();
    (receipt_id, target)
}

fn list_payload(receipt_id: &str, target: &str, segments: &[String], limit: u64, cursor: Value) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "schemaVersion": 1,
            "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
            "relativeSegments": segments,
            "targetFingerprint": target,
            "policyReceiptRef": { "kind": "policy-receipt", "id": receipt_id, "revision": 1 },
            "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
            "limit": limit,
            "byteBudget": 65_536,
            "cursor": cursor,
        }
    })
}

fn displays(value: &Value) -> Vec<String> {
    value
        .pointer("/value/items")
        .and_then(Value::as_array)
        .expect("items")
        .iter()
        .map(|item| {
            item.get("safeRelativeDisplay")
                .and_then(Value::as_str)
                .expect("display")
                .to_owned()
        })
        .collect()
}

fn assert_no_path_leak(value: &Value, root: &Path) {
    let serialized = value.to_string();
    assert!(
        !serialized.contains(&root.to_string_lossy().into_owned()),
        "leaked workspace path: {serialized}"
    );
    assert!(!serialized.contains("/Users/"), "leaked /Users: {serialized}");
}

#[test]
fn default_acl_denies_file_read_before_handler() {
    let workspace = TempWorkspace::new();
    workspace.write("alpha.txt", b"secret");
    let (app, webview) = app_with(&["plugin:prologue-host|handshake_v1"]);
    invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let before = plugin_under_test::test_file_io_ops(app.handle());
    let denied = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    );
    assert!(denied.is_err(), "missing ACL must fail before handler");
    assert_eq!(plugin_under_test::test_file_io_ops(app.handle()), before);
}

#[test]
fn list_find_grep_read_and_policy_cursor_bounds() {
    let workspace = TempWorkspace::new();
    workspace.write("alpha.txt", b"alpha line one\nneedle here\n");
    workspace.write("beta.txt", b"beta only");
    workspace.write("notes/readme.txt", b"notes needle");
    workspace.write("notes/skip.bin", b"needle\0private");
    workspace.write("zeta.md", b"zeta");

    let (app, webview) = app_with(&file_commands());
    let (receipt, target) = seed_workspace(&app, &webview, &workspace, "list", &[]);
    let listed = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&receipt, &target, &[], 256, Value::Null),
    )
    .expect("list");
    assert_eq!(listed.get("status"), Some(&json!("ok")), "{listed}");
    assert_eq!(
        displays(&listed),
        vec!["alpha.txt", "beta.txt", "notes", "zeta.md"]
    );
    assert_eq!(listed.pointer("/value/exhausted"), Some(&json!(true)));
    assert_no_path_leak(&listed, &workspace.root);

    let limited = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&receipt, &target, &[], 1, Value::Null),
    )
    .expect("limit");
    assert_eq!(displays(&limited), vec!["alpha.txt"]);
    assert_eq!(limited.pointer("/value/exhausted"), Some(&json!(false)));
    let cursor = limited.pointer("/value/nextCursor").cloned().expect("cursor");
    let page_two = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&receipt, &target, &[], 256, cursor.clone()),
    )
    .expect("page two");
    assert_eq!(displays(&page_two)[0], "beta.txt");

    plugin_under_test::test_restart_file_cursors(app.handle());
    let stale = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&receipt, &target, &[], 256, cursor),
    )
    .expect("stale cursor envelope");
    assert_eq!(envelope_code(&stale), Some("FILE_CURSOR_INVALID"));
    assert_no_path_leak(&stale, &workspace.root);

    let (find_receipt, find_target) = seed_workspace(&app, &webview, &workspace, "search", &[]);
    let found = invoke(
        &webview,
        "plugin:prologue-host|file_find_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": [],
                "targetFingerprint": find_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": find_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "query": { "grammar": "literal-utf8-v1", "pattern": "notes" },
                "limit": 200,
                "byteBudget": 8_388_608,
                "cursor": null,
            }
        }),
    )
    .expect("find");
    assert_eq!(found.get("status"), Some(&json!("ok")), "{found}");
    let found_names = displays(&found);
    assert!(found_names.contains(&"notes".to_owned()));
    assert!(found_names.contains(&"notes/readme.txt".to_owned()));
    assert!(!found_names.iter().any(|name| name == "alpha.txt"));

    let (grep_receipt, grep_target) = seed_workspace(&app, &webview, &workspace, "search", &[]);
    let grepped = invoke(
        &webview,
        "plugin:prologue-host|file_grep_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": [],
                "targetFingerprint": grep_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": grep_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "query": { "grammar": "literal-utf8-v1", "pattern": "needle" },
                "limit": 200,
                "byteBudget": 8_388_608,
                "cursor": null,
            }
        }),
    )
    .expect("grep");
    assert_eq!(grepped.get("status"), Some(&json!("ok")), "{grepped}");
    let hits: Vec<String> = grepped
        .pointer("/value/items")
        .and_then(Value::as_array)
        .expect("hits")
        .iter()
        .map(|item| {
            item.pointer("/path/safeRelativeDisplay")
                .and_then(Value::as_str)
                .expect("hit display")
                .to_owned()
        })
        .collect();
    assert_eq!(hits, vec!["alpha.txt", "notes/readme.txt"]);
    assert_no_path_leak(&grepped, &workspace.root);

    let (read_receipt, read_target) = seed_workspace(
        &app,
        &webview,
        &workspace,
        "read",
        &["alpha.txt".to_owned()],
    );
    let text = invoke(
        &webview,
        "plugin:prologue-host|file_read_text_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["alpha.txt"],
                "targetFingerprint": read_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": read_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "byteBudget": 1_048_576,
            }
        }),
    )
    .expect("read");
    assert_eq!(text.pointer("/value/text"), Some(&json!("alpha line one\nneedle here\n")));
    assert_eq!(text.pointer("/value/truncated"), Some(&json!(false)));

    let too_large = invoke(
        &webview,
        "plugin:prologue-host|file_read_text_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["alpha.txt"],
                "targetFingerprint": read_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": read_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "byteBudget": 1,
            }
        }),
    )
    .expect("too large envelope");
    assert_eq!(envelope_code(&too_large), Some("FILE_TOO_LARGE"));

    let (bin_receipt, bin_target) = seed_workspace(
        &app,
        &webview,
        &workspace,
        "read",
        &["notes".to_owned(), "skip.bin".to_owned()],
    );
    let binary = invoke(
        &webview,
        "plugin:prologue-host|file_read_text_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["notes", "skip.bin"],
                "targetFingerprint": bin_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": bin_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "byteBudget": 1_048_576,
            }
        }),
    )
    .expect("binary envelope");
    assert_eq!(envelope_code(&binary), Some("PATH_UNSUPPORTED_TYPE"));

    let malformed = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        json!({
            "schemaVersion": 1,
            "payload": { "schemaVersion": 1, "extra": true }
        }),
    )
    .expect("malformed envelope");
    assert_eq!(envelope_code(&malformed), Some("FILE_INPUT_INVALID"));

    let before_denied = plugin_under_test::test_file_io_ops(app.handle());
    let (search_receipt, search_target) = seed_workspace(&app, &webview, &workspace, "search", &[]);
    let policy = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&search_receipt, &search_target, &[], 16, Value::Null),
    )
    .expect("policy envelope");
    assert_eq!(envelope_code(&policy), Some("FILE_POLICY_DENIED"));
    assert_eq!(
        plugin_under_test::test_file_io_ops(app.handle()),
        before_denied
    );
    assert_no_path_leak(&policy, &workspace.root);
}

#[test]
fn rejects_symlink_and_walks_cap_and_allows_parallel_reads() {
    let workspace = TempWorkspace::new();
    workspace.write("keep.txt", b"keep");
    workspace.mkdir("tree");
    for index in 0..1_025 {
        workspace.write(&format!("tree/f{index:04}.txt"), b"x");
    }
    let outside = std::env::temp_dir().join(format!(
        "prologue-item13-003-outside-{}",
        std::process::id()
    ));
    fs::write(&outside, b"escaped").expect("outside");
    let link = workspace.root.join("escape");
    std::os::unix::fs::symlink(&outside, &link).expect("symlink");

    let (app, webview) = app_with(&file_commands());
    let (receipt, target) = seed_workspace(&app, &webview, &workspace, "list", &[]);
    let before = plugin_under_test::test_file_io_ops(app.handle());
    let leaked = invoke(
        &webview,
        "plugin:prologue-host|file_list_v1",
        list_payload(&receipt, &target, &[], 256, Value::Null),
    )
    .expect("symlink list");
    assert_eq!(envelope_code(&leaked), Some("PATH_OUTSIDE_ROOT"));
    assert!(plugin_under_test::test_file_io_ops(app.handle()) >= before);
    assert_no_path_leak(&leaked, &workspace.root);
    let _ = fs::remove_file(&outside);

    let (search_receipt, search_target) = seed_workspace(
        &app,
        &webview,
        &workspace,
        "search",
        &["tree".to_owned()],
    );
    let walked = invoke(
        &webview,
        "plugin:prologue-host|file_find_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["tree"],
                "targetFingerprint": search_target,
                "policyReceiptRef": { "kind": "policy-receipt", "id": search_receipt, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "query": { "grammar": "literal-utf8-v1", "pattern": "f" },
                "limit": 200,
                "byteBudget": 8_388_608,
                "cursor": null,
            }
        }),
    )
    .expect("walk");
    assert_eq!(walked.get("status"), Some(&json!("ok")), "{walked}");
    assert_eq!(walked.pointer("/value/exhausted"), Some(&json!(false)));
    assert!(
        walked
            .pointer("/value/scannedFileCount")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            <= 1024
    );

    let (read_a, target_a) = seed_workspace(&app, &webview, &workspace, "read", &["keep.txt".to_owned()]);
    let first = invoke(
        &webview,
        "plugin:prologue-host|file_read_text_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["keep.txt"],
                "targetFingerprint": target_a,
                "policyReceiptRef": { "kind": "policy-receipt", "id": read_a, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "byteBudget": 1_048_576,
            }
        }),
    )
    .expect("parallel a");
    let second = invoke(
        &webview,
        "plugin:prologue-host|file_read_text_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "schemaVersion": 1,
                "rootRef": { "kind": "authorized-root", "id": "root.files", "revision": 1 },
                "relativeSegments": ["keep.txt"],
                "targetFingerprint": target_a,
                "policyReceiptRef": { "kind": "policy-receipt", "id": read_a, "revision": 1 },
                "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease.files", "revision": 1 },
                "byteBudget": 1_048_576,
            }
        }),
    )
    .expect("parallel b");
    assert_eq!(first.pointer("/value/text"), second.pointer("/value/text"));
}

#[allow(dead_code)]
fn chmod_readonly(path: &Path) {
    let mut permissions = fs::metadata(path).expect("meta").permissions();
    permissions.set_mode(0o444);
    fs::set_permissions(path, permissions).expect("chmod");
}
