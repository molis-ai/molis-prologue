use base64::{Engine as _, engine::general_purpose::STANDARD};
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

fn canonical(tag: &str, parts: &[&str]) -> String {
    sha256_digest(format!("{tag}\0{}", parts.join("\0")).as_bytes())
}

fn request(command: &str, payload: Value) -> InvokeRequest {
    InvokeRequest {
        cmd: command.to_owned(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().unwrap(),
        body: InvokeBody::Json(payload),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    }
}

fn invoke(webview: &tauri::WebviewWindow<MockRuntime>, command: &str, payload: Value) -> Value {
    get_ipc_response(
        webview,
        request(command, json!({ "schemaVersion": 1, "payload": payload })),
    )
    .expect("ipc response")
    .deserialize::<Value>()
    .expect("json")
}

fn setup() -> (
    tauri::App<MockRuntime>,
    tauri::WebviewWindow<MockRuntime>,
    Value,
) {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|secure_authorize_use_v1",
        "plugin:prologue-host|secure_begin_stage_v1",
        "plugin:prologue-host|secure_inspect_stage_v1",
        "plugin:prologue-host|secure_list_unpublished_v1",
        "plugin:prologue-host|secure_publish_v1",
        "plugin:prologue-host|secure_provision_key_scope_v1",
        "plugin:prologue-host|secure_write_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .unwrap();
    let webview = WebviewWindowBuilder::new(&app, "secure-stage", Default::default())
        .build()
        .unwrap();
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        json!({
            "clientHandshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
            "request": {
                "clientProtocol": { "min": { "major": 1, "minor": 0 }, "max": { "major": 1, "minor": 0 } },
                "app": { "appId": "com.prologue.secure-stage", "appVersion": "1.0.0", "dataCompatibilityVersion": 1 },
                "requiredCapabilities": [
                    { "id": "secure-content@1", "minMajor": 1, "minMinor": 0, "required": true },
                    { "id": "secure-content-stage@1", "minMajor": 1, "minMinor": 0, "required": true }
                ],
                "optionalCapabilities": []
            }
        }),
    );
    let subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .unwrap();
    let owner = json!({ "appId": "com.prologue.secure-stage", "ownerSubjectId": subject });
    (app, webview, owner)
}

#[test]
fn secure_stage_publish_uses_real_storage_and_key_authority() {
    let (app, webview, owner) = setup();
    let staged = invoke(
        &webview,
        "plugin:prologue-host|secure_begin_stage_v1",
        json!({
            "owner": owner, "aad": "app-data:body", "plaintext": STANDARD.encode(b"secret-body"),
            "idempotencyKey": "stage-one"
        }),
    );
    assert_eq!(staged.pointer("/status"), Some(&json!("ok")));
    let stage_key_effects = plugin_under_test::test_synthetic_key_effect_count(app.handle());
    let replayed_stage = invoke(
        &webview,
        "plugin:prologue-host|secure_begin_stage_v1",
        json!({
            "owner": owner, "aad": "app-data:body", "plaintext": STANDARD.encode(b"secret-body"),
            "idempotencyKey": "stage-one"
        }),
    );
    assert_eq!(replayed_stage, staged);
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        stage_key_effects,
    );
    let reference = staged.pointer("/value/ref").cloned().unwrap();
    let app_id = owner.pointer("/appId").and_then(Value::as_str).unwrap();
    let owner_subject_id = owner
        .pointer("/ownerSubjectId")
        .and_then(Value::as_str)
        .unwrap();
    let owner_digest = canonical(
        "prologue-owner-namespace-v1",
        &[&format!(
            "{{\"appId\":{},\"ownerSubjectId\":{}}}",
            serde_json::to_string(app_id).unwrap(),
            serde_json::to_string(owner_subject_id).unwrap()
        )],
    );
    let aad_digest = sha256_digest(b"app-data:body");
    let content_digest = sha256_digest(b"secret-body");
    let stage_fingerprint = canonical(
        "prologue-secure-stage-input-v1",
        &[&owner_digest, &aad_digest, &content_digest, "stage-one"],
    );
    let recovered_stage = invoke(
        &webview,
        "plugin:prologue-host|secure_begin_stage_v1",
        json!({
            "mode": "inspect", "owner": owner, "aadDigest": aad_digest,
            "contentDigest": content_digest, "idempotencyKey": "stage-one",
            "inputFingerprint": stage_fingerprint
        }),
    );
    assert_eq!(
        recovered_stage.pointer("/value/kind"),
        Some(&json!("committed"))
    );
    assert_eq!(
        recovered_stage.pointer("/value/state"),
        Some(&json!("unpublished"))
    );
    assert_eq!(
        recovered_stage.pointer("/value/receipt/ref"),
        Some(&reference)
    );
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        stage_key_effects,
    );
    let inspected = invoke(
        &webview,
        "plugin:prologue-host|secure_inspect_stage_v1",
        json!({
            "owner": owner, "ref": reference
        }),
    );
    assert_eq!(
        inspected.pointer("/value/state"),
        Some(&json!("unpublished"))
    );
    let listed = invoke(
        &webview,
        "plugin:prologue-host|secure_list_unpublished_v1",
        json!({
            "owner": owner, "limit": 10
        }),
    );
    assert_eq!(listed.pointer("/value/refs/0"), Some(&reference));
    let reference_id = reference.pointer("/id").and_then(Value::as_str).unwrap();
    let publish_fingerprint = canonical(
        "prologue-secure-publish-input-v1",
        &[
            &owner_digest,
            "secure-content",
            reference_id,
            "1",
            "1",
            "publish-one",
        ],
    );
    let recovered_publish = invoke(
        &webview,
        "plugin:prologue-host|secure_publish_v1",
        json!({
            "mode": "inspect", "owner": owner, "ref": reference, "expectedRevision": 1,
            "idempotencyKey": "publish-one", "inputFingerprint": publish_fingerprint
        }),
    );
    assert_eq!(
        recovered_publish.pointer("/value/kind"),
        Some(&json!("absent"))
    );
    let published = invoke(
        &webview,
        "plugin:prologue-host|secure_publish_v1",
        json!({
            "owner": owner, "ref": reference, "expectedRevision": 1, "idempotencyKey": "publish-one"
        }),
    );
    assert_eq!(published.pointer("/value/ref"), Some(&reference));
    let recovered_publish = invoke(
        &webview,
        "plugin:prologue-host|secure_publish_v1",
        json!({
            "mode": "inspect", "owner": owner, "ref": reference, "expectedRevision": 1,
            "idempotencyKey": "publish-one", "inputFingerprint": publish_fingerprint
        }),
    );
    assert_eq!(
        recovered_publish.pointer("/value/kind"),
        Some(&json!("committed"))
    );
    let inspected = invoke(
        &webview,
        "plugin:prologue-host|secure_inspect_stage_v1",
        json!({
            "owner": owner, "ref": reference
        }),
    );
    assert_eq!(inspected.pointer("/value/state"), Some(&json!("active")));
}

#[test]
fn legacy_secure_content_rows_without_publication_remain_active() {
    let (_app, webview, owner) = setup();
    let written = invoke(
        &webview,
        "plugin:prologue-host|secure_write_v1",
        json!({
            "owner": owner, "aad": "provider:credential", "plaintext": STANDARD.encode(b"legacy"),
            "idempotencyKey": "legacy-write"
        }),
    );
    let reference = written.pointer("/value/ref").cloned().unwrap();
    let inspected = invoke(
        &webview,
        "plugin:prologue-host|secure_inspect_stage_v1",
        json!({
            "owner": owner, "ref": reference
        }),
    );
    assert_eq!(inspected.pointer("/value/state"), Some(&json!("active")));
}

fn drop_secure_idempotency(app: &tauri::App<MockRuntime>) {
    app.state::<plugin_under_test::HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .execute("DROP TABLE secure_idempotency", [])
                .map(|_| ())
                .map_err(|_| prologue_storage::StorageError::Unavailable)
        })
        .unwrap();
}

fn assert_safe_options_error(outcome: &Value, canary: &str) {
    assert_eq!(
        outcome.pointer("/error/code"),
        Some(&json!("RUNTIME_OPTIONS_INVALID"))
    );
    assert!(!outcome.to_string().contains(canary));
}

#[test]
fn provision_rejects_control_aad_before_keychain_and_sqlite() {
    let (keychain_app, keychain_webview, keychain_owner) = setup();
    let populated_key_effects =
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle());
    plugin_under_test::test_delete_item04_owner_subject(keychain_app.handle()).unwrap();
    let key_effects_without_owner =
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle());
    assert_eq!(key_effects_without_owner + 1, populated_key_effects);
    for (canary, aad) in [
        ("provision-nul-canary", "provision-nul-canary\u{0000}"),
        ("provision-c0-canary", "provision-c0-canary\u{001f}"),
        ("provision-c1-canary", "provision-c1-canary\u{0085}"),
    ] {
        let outcome = invoke(
            &keychain_webview,
            "plugin:prologue-host|secure_provision_key_scope_v1",
            json!({
                "owner": keychain_owner, "aad": aad, "purpose": "session",
                "idempotencyKey": format!("{canary}-keychain")
            }),
        );
        assert_safe_options_error(&outcome, canary);
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle()),
        key_effects_without_owner,
    );

    let (sqlite_app, sqlite_webview, sqlite_owner) = setup();
    let sqlite_key_effects =
        plugin_under_test::test_synthetic_key_effect_count(sqlite_app.handle());
    drop_secure_idempotency(&sqlite_app);
    for (canary, aad) in [
        (
            "provision-sqlite-nul-canary",
            "provision-sqlite-nul-canary\u{0000}",
        ),
        (
            "provision-sqlite-c0-canary",
            "provision-sqlite-c0-canary\u{001f}",
        ),
        (
            "provision-sqlite-c1-canary",
            "provision-sqlite-c1-canary\u{0085}",
        ),
    ] {
        let outcome = invoke(
            &sqlite_webview,
            "plugin:prologue-host|secure_provision_key_scope_v1",
            json!({
                "owner": sqlite_owner, "aad": aad, "purpose": "session",
                "idempotencyKey": format!("{canary}-sqlite")
            }),
        );
        assert_safe_options_error(&outcome, canary);
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(sqlite_app.handle()),
        sqlite_key_effects,
    );
    let valid_probe = invoke(
        &sqlite_webview,
        "plugin:prologue-host|secure_provision_key_scope_v1",
        json!({
            "owner": sqlite_owner, "aad": "provision-valid-sqlite-proof", "purpose": "session",
            "idempotencyKey": "provision-valid-sqlite-proof"
        }),
    );
    assert_eq!(
        valid_probe.pointer("/error/code"),
        Some(&json!("STORAGE_UNAVAILABLE"))
    );
    let safe_error = valid_probe.to_string();
    assert!(!safe_error.contains("provision-valid-sqlite-proof"));
}

#[test]
fn write_rejects_control_aad_before_keychain_and_sqlite() {
    let (keychain_app, keychain_webview, keychain_owner) = setup();
    let populated_key_effects =
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle());
    plugin_under_test::test_delete_item04_owner_subject(keychain_app.handle()).unwrap();
    let key_effects_without_owner =
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle());
    assert_eq!(key_effects_without_owner + 1, populated_key_effects);
    for (canary, aad) in [
        ("write-nul-canary", "write-nul-canary\u{0000}"),
        ("write-c0-canary", "write-c0-canary\u{001f}"),
        ("write-c1-canary", "write-c1-canary\u{0085}"),
    ] {
        let outcome = invoke(
            &keychain_webview,
            "plugin:prologue-host|secure_write_v1",
            json!({
                "owner": keychain_owner, "aad": aad,
                "plaintext": STANDARD.encode(canary.as_bytes()),
                "idempotencyKey": format!("{canary}-keychain")
            }),
        );
        assert_safe_options_error(&outcome, canary);
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(keychain_app.handle()),
        key_effects_without_owner,
    );

    let (sqlite_app, sqlite_webview, sqlite_owner) = setup();
    let sqlite_key_effects =
        plugin_under_test::test_synthetic_key_effect_count(sqlite_app.handle());
    drop_secure_idempotency(&sqlite_app);
    for (canary, aad) in [
        ("write-sqlite-nul-canary", "write-sqlite-nul-canary\u{0000}"),
        ("write-sqlite-c0-canary", "write-sqlite-c0-canary\u{001f}"),
        ("write-sqlite-c1-canary", "write-sqlite-c1-canary\u{0085}"),
    ] {
        let outcome = invoke(
            &sqlite_webview,
            "plugin:prologue-host|secure_write_v1",
            json!({
                "owner": sqlite_owner, "aad": aad,
                "plaintext": STANDARD.encode(canary.as_bytes()),
                "idempotencyKey": format!("{canary}-sqlite")
            }),
        );
        assert_safe_options_error(&outcome, canary);
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(sqlite_app.handle()),
        sqlite_key_effects,
    );
    let valid_probe = invoke(
        &sqlite_webview,
        "plugin:prologue-host|secure_write_v1",
        json!({
            "owner": sqlite_owner, "aad": "write-valid-sqlite-proof",
            "plaintext": STANDARD.encode(b"write-valid-sqlite-proof-body"),
            "idempotencyKey": "write-valid-sqlite-proof"
        }),
    );
    assert_eq!(
        valid_probe.pointer("/error/code"),
        Some(&json!("STORAGE_UNAVAILABLE"))
    );
    let safe_error = valid_probe.to_string();
    assert!(!safe_error.contains("write-valid-sqlite-proof"));
    assert!(!safe_error.contains("write-valid-sqlite-proof-body"));
}

#[test]
fn invalid_stage_inputs_have_zero_key_effect() {
    let (app, webview, owner) = setup();
    let before = plugin_under_test::test_synthetic_key_effect_count(app.handle());
    drop_secure_idempotency(&app);
    for (canary, payload) in [
        (
            "stage-empty-plaintext-canary",
            json!({
            "owner": owner, "aad": "app-data:body", "plaintext": "",
            "idempotencyKey": "stage-empty"
            }),
        ),
        (
            "stage-empty-aad-canary",
            json!({
                "owner": owner, "aad": "", "plaintext": STANDARD.encode(b"stage-empty-aad-canary"),
                "idempotencyKey": "stage-empty-aad"
            }),
        ),
        (
            "stage-long-aad-canary",
            json!({
            "owner": owner, "aad": "x".repeat(1_025), "plaintext": STANDARD.encode(b"body"),
            "idempotencyKey": "stage-long-aad"
            }),
        ),
        (
            "stage-multibyte-aad-canary",
            json!({
                "owner": owner, "aad": "é".repeat(513), "plaintext": STANDARD.encode(b"stage-multibyte-aad-canary"),
                "idempotencyKey": "stage-multibyte-aad"
            }),
        ),
        (
            "stage-nul-aad-canary",
            json!({
                "owner": owner, "aad": "private:\u{0000}stage-nul-aad-canary", "plaintext": STANDARD.encode(b"body"),
                "idempotencyKey": "stage-nul-aad"
            }),
        ),
        (
            "stage-c0-aad-canary",
            json!({
                "owner": owner, "aad": "private:\u{001f}stage-c0-aad-canary", "plaintext": STANDARD.encode(b"body"),
                "idempotencyKey": "stage-c0-aad"
            }),
        ),
        (
            "stage-del-aad-canary",
            json!({
                "owner": owner, "aad": "private:\u{007f}stage-del-aad-canary", "plaintext": STANDARD.encode(b"body"),
                "idempotencyKey": "stage-del-aad"
            }),
        ),
        (
            "stage-c1-aad-canary",
            json!({
                "owner": owner, "aad": "private:\u{0085}stage-c1-aad-canary", "plaintext": STANDARD.encode(b"body"),
                "idempotencyKey": "stage-c1-aad"
            }),
        ),
        (
            "stage-unsafe-key-canary",
            json!({
            "owner": owner, "aad": "app-data:body", "plaintext": STANDARD.encode(b"body"),
            "idempotencyKey": "unsafe/key"
            }),
        ),
    ] {
        let outcome = invoke(
            &webview,
            "plugin:prologue-host|secure_begin_stage_v1",
            payload,
        );
        assert_eq!(
            outcome.pointer("/error/code"),
            Some(&json!("RUNTIME_OPTIONS_INVALID"))
        );
        assert!(!outcome.to_string().contains(canary));
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        before,
    );
    let valid_input_against_broken_storage = invoke(
        &webview,
        "plugin:prologue-host|secure_begin_stage_v1",
        json!({
            "owner": owner, "aad": "app-data:sqlite-proof", "plaintext": STANDARD.encode(b"sqlite-proof-body"),
            "idempotencyKey": "stage-sqlite-proof"
        }),
    );
    assert_eq!(
        valid_input_against_broken_storage.pointer("/error/code"),
        Some(&json!("SECURE_CONTENT_UNAVAILABLE"))
    );
    let safe_error = valid_input_against_broken_storage.to_string();
    assert!(!safe_error.contains("app-data:sqlite-proof"));
    assert!(!safe_error.contains("sqlite-proof-body"));
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        before,
    );
}
