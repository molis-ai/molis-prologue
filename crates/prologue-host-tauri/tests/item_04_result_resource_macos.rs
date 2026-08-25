#![cfg(target_os = "macos")]

use std::{
    fs,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use prologue_host_contract::sha256_digest;
use serde_json::{Value, json};
use tauri::{
    WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

const APP_ID: &str = "com.prologue.item04-result-resource";
const FINGERPRINT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SESSION_FENCE: &str =
    "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const COMMANDS: [&str; 6] = [
    "plugin:prologue-host|item04_result_resource_begin_stage_v1",
    "plugin:prologue-host|item04_result_resource_append_chunk_v1",
    "plugin:prologue-host|item04_result_resource_finalize_index_v1",
    "plugin:prologue-host|item04_result_resource_publish_v1",
    "plugin:prologue-host|item04_result_resource_get_published_v1",
    "plugin:prologue-host|item04_result_resource_read_chunk_v1",
];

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

fn invoke(webview: &tauri::WebviewWindow<MockRuntime>, command: &str, payload: Value) -> Value {
    get_ipc_response(webview, request(command, payload))
        .expect("invoke response")
        .deserialize::<Value>()
        .expect("json")
}

fn envelope(payload: Value) -> Value {
    json!({"schemaVersion": 1, "payload": payload})
}

fn handshake_request() -> Value {
    envelope(json!({
        "clientHandshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "request": {
            "clientProtocol": {"min":{"major":1,"minor":0},"max":{"major":1,"minor":0}},
            "app": {"appId": APP_ID,"appVersion":"1.0.0","dataCompatibilityVersion":1},
            "requiredCapabilities":[{"id":"item04-result-resource@1","minMajor":1,"minMinor":0,"required":true}],
            "optionalCapabilities":[]
        }
    }))
}

fn app(
    path: PathBuf,
    service: String,
) -> (tauri::App<MockRuntime>, tauri::WebviewWindow<MockRuntime>) {
    let mut context = mock_context(noop_assets());
    for command in std::iter::once("plugin:prologue-host|handshake_v1").chain(COMMANDS) {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_item04_result_resource_for_test(
            path, service, true,
        ))
        .build(context)
        .expect("real host app");
    let webview = WebviewWindowBuilder::new(&app, "item04-result-resource", Default::default())
        .build()
        .expect("webview");
    (app, webview)
}

fn owner(webview: &tauri::WebviewWindow<MockRuntime>) -> (Value, String) {
    let handshake = invoke(
        webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    );
    assert_eq!(
        handshake.get("status"),
        Some(&json!("ok")),
        "handshake: {handshake}"
    );
    let subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner subject");
    let digest = plugin_under_test::test_owner_digest(APP_ID, subject);
    (json!({"appId":APP_ID,"ownerSubjectId":subject}), digest)
}

fn with_owner(owner: &Value, body: Value) -> Value {
    let mut object = body.as_object().expect("body").clone();
    object.insert("owner".to_owned(), owner.clone());
    envelope(Value::Object(object))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(format!("{}-wal", path.display()));
    let _ = fs::remove_file(format!("{}-shm", path.display()));
}

#[test]
#[ignore = "requires an explicitly enabled real macOS Keychain"]
fn real_keychain_reopens_and_destroyed_kek_never_returns_plaintext() {
    assert_eq!(
        std::env::var("PROLOGUE_RUN_REAL_HOST_SMOKE").as_deref(),
        Ok("1")
    );
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("time")
        .as_nanos();
    let path = std::env::temp_dir().join(format!("prologue-item04-real-{unique}.sqlite3"));
    let service = format!("com.prologue.test.item04.real.{unique}");
    let marker = format!("known-real-item04-body-{unique}").into_bytes();

    let (first_app, first_webview) = app(path.clone(), service.clone());
    let (first_owner, first_digest) = owner(&first_webview);
    let begin = invoke(
        &first_webview,
        COMMANDS[0],
        with_owner(
            &first_owner,
            json!({"idempotencyKey":"real-command","commandFingerprint":FINGERPRINT,"resourceId":"real-resource","sessionRef":{"kind":"session","id":"real-session","revision":1},"expectedHeadRevision":0,"maxBytes":1000000,"clockReading":{"wallTimeMs":10,"monotonicMs":10,"clockFingerprint":"clock:test"},"sessionFenceDigest":SESSION_FENCE}),
        ),
    );
    let stage = begin
        .pointer("/value/stageRef")
        .and_then(Value::as_str)
        .expect("stage");
    let append = invoke(
        &first_webview,
        COMMANDS[1],
        with_owner(
            &first_owner,
            json!({"stageRef":stage,"commandFingerprint":FINGERPRINT,"chunkIndex":0,"expectedDurableBytes":0,"bytesBase64":STANDARD.encode(&marker)}),
        ),
    );
    assert_eq!(append.get("status"), Some(&json!("ok")));
    let finalize = invoke(
        &first_webview,
        COMMANDS[2],
        with_owner(
            &first_owner,
            json!({"stageRef":stage,"commandFingerprint":FINGERPRINT,"chunkCount":1,"byteLength":marker.len()}),
        ),
    );
    let root = finalize
        .pointer("/value/chunkIndexRootDigest")
        .and_then(Value::as_str)
        .expect("root");
    let manifest = json!({"schemaVersion":1,"ref":{"kind":"result-resource","id":"real-resource","revision":1},"sessionRef":{"kind":"session","id":"real-session","revision":1},"kind":"binary","mediaType":"application/octet-stream","byteLength":marker.len(),"contentDigest":sha256_digest(&marker),"chunkSize":262144,"chunkCount":1,"chunkIndexRootDigest":root,"lineage":[],"retention":{"kind":"session"},"createdAtMs":10,"updatedAtMs":10,"sessionFenceDigest":SESSION_FENCE});
    let publish = invoke(
        &first_webview,
        COMMANDS[3],
        with_owner(
            &first_owner,
            json!({"stageRef":stage,"idempotencyKey":"real-command","commandFingerprint":FINGERPRINT,"expectedHeadRevision":0,"expectedByteLength":marker.len(),"expectedContentDigest":sha256_digest(&marker),"manifest":manifest}),
        ),
    );
    let published = publish
        .pointer("/value/manifest")
        .expect("published")
        .clone();
    drop(first_webview);
    drop(first_app);

    for suffix in ["", "-wal", "-shm"] {
        if let Ok(bytes) = fs::read(format!("{}{}", path.display(), suffix)) {
            assert!(
                !bytes.windows(marker.len()).any(|window| window == marker),
                "plaintext in SQLite{suffix}"
            );
        }
    }

    let (second_app, second_webview) = app(path.clone(), service);
    let (second_owner, second_digest) = owner(&second_webview);
    assert_eq!(second_digest, first_digest);
    let get = invoke(
        &second_webview,
        COMMANDS[4],
        with_owner(
            &second_owner,
            json!({"ref":{"kind":"result-resource","id":"real-resource","revision":1}}),
        ),
    );
    assert_eq!(get.get("status"), Some(&json!("ok")));
    let reopened = invoke(
        &second_webview,
        COMMANDS[5],
        with_owner(
            &second_owner,
            json!({"manifest":published,"offset":0,"length":marker.len(),"responseChunkIndex":0}),
        ),
    );
    assert_eq!(
        STANDARD
            .decode(
                reopened
                    .pointer("/value/bytesBase64")
                    .and_then(Value::as_str)
                    .expect("reopened bytes")
            )
            .expect("base64"),
        marker
    );

    plugin_under_test::test_delete_item04_result_resource_kek(second_app.handle(), &second_digest)
        .expect("delete old KEK");
    assert!(plugin_under_test::test_item04_result_resource_kek_absent(
        second_app.handle(),
        &second_digest
    ));
    let destroyed = invoke(
        &second_webview,
        COMMANDS[5],
        with_owner(
            &second_owner,
            json!({"manifest":published,"offset":0,"length":marker.len(),"responseChunkIndex":0}),
        ),
    );
    assert_ne!(destroyed.get("status"), Some(&json!("ok")));
    assert!(destroyed.pointer("/value/bytesBase64").is_none());

    plugin_under_test::test_delete_item04_result_resource_kek(second_app.handle(), &second_digest)
        .expect("delete replacement KEK");
    plugin_under_test::test_delete_item04_attestation(second_app.handle())
        .expect("delete attestation key");
    plugin_under_test::test_delete_item04_owner_subject(second_app.handle())
        .expect("delete owner subject");
    assert!(plugin_under_test::test_item04_result_resource_kek_absent(
        second_app.handle(),
        &second_digest
    ));
    assert!(plugin_under_test::test_item04_identity_records_absent(
        second_app.handle()
    ));
    drop(second_webview);
    drop(second_app);
    remove_store(&path);
}
