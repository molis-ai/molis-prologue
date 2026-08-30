use base64::{Engine as _, engine::general_purpose::STANDARD};
use prologue_host_contract::{decode_canonical_base64, sha256_digest};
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
            "clientHandshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
            "request": {
                "clientProtocol": {
                    "min": { "major": 1, "minor": 0 },
                    "max": { "major": 1, "minor": 0 }
                },
                "app": {
                    "appId": "com.prologue.atomic-batch",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "storage.atomic-batch@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn envelope_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
}

fn item_fingerprint(owner_digest: &str, id: &str, expected_revision: u32, value: &[u8]) -> String {
    let frame = format!(
        "{{\"ownerDigest\":{},\"kind\":\"app-data-header\",\"id\":{},\"expectedRevision\":{},\"codecId\":\"app-data-header-v1\",\"codecVersion\":1,\"valueDigest\":{},\"leaseKey\":null,\"leaseFence\":null}}",
        serde_json::to_string(owner_digest).expect("owner JSON"),
        serde_json::to_string(id).expect("id JSON"),
        expected_revision,
        serde_json::to_string(&sha256_digest(value)).expect("digest JSON"),
    );
    sha256_digest(format!("prologue-atomic-commit-v1\0{frame}").as_bytes())
}

fn batch_fingerprint(owner_digest: &str, items: &[Value]) -> String {
    let encoded = items
        .iter()
        .map(|item| {
            let value = decode_canonical_base64(item.get("value").expect("value"), 1_048_576)
                .expect("canonical value");
            format!(
                "{{\"id\":{},\"expectedRevision\":{},\"valueDigest\":{},\"inputFingerprint\":{}}}",
                serde_json::to_string(item.get("id").and_then(Value::as_str).expect("id"))
                    .expect("id JSON"),
                item.get("expectedRevision")
                    .and_then(Value::as_u64)
                    .expect("revision"),
                serde_json::to_string(&sha256_digest(&value)).expect("digest JSON"),
                serde_json::to_string(
                    item.get("inputFingerprint")
                        .and_then(Value::as_str)
                        .expect("fingerprint")
                )
                .expect("fingerprint JSON"),
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    let frame = format!(
        "{{\"ownerDigest\":{},\"kind\":\"app-data-header\",\"codecId\":\"app-data-header-v1\",\"codecVersion\":1,\"itemCount\":{},\"items\":[{}]}}",
        serde_json::to_string(owner_digest).expect("owner JSON"),
        items.len(),
        encoded,
    );
    sha256_digest(format!("prologue-atomic-batch-commit-v1\0{frame}").as_bytes())
}

fn commit_body(
    owner_subject_id: &str,
    owner_digest: &str,
    ids: [&str; 2],
    expected_revision: u32,
    key: &str,
    clock: Value,
) -> Value {
    let values = [b"alpha".as_slice(), b"beta".as_slice()];
    let items = ids
        .into_iter()
        .zip(values)
        .map(|(id, value)| {
            json!({
                "id": id,
                "expectedRevision": expected_revision,
                "value": STANDARD.encode(value),
                "inputFingerprint": item_fingerprint(owner_digest, id, expected_revision, value),
            })
        })
        .collect::<Vec<_>>();
    let fingerprint = batch_fingerprint(owner_digest, &items);
    json!({
        "mode": "commit",
        "owner": {
            "appId": "com.prologue.atomic-batch",
            "ownerSubjectId": owner_subject_id,
        },
        "kind": "app-data-header",
        "codecId": "app-data-header-v1",
        "codecVersion": 1,
        "items": items,
        "idempotencyKey": key,
        "inputFingerprint": fingerprint,
        "clock": clock,
    })
}

fn inspect_body(commit: &Value) -> Value {
    let items = commit
        .get("items")
        .and_then(Value::as_array)
        .expect("items")
        .iter()
        .map(|item| {
            let value = decode_canonical_base64(item.get("value").expect("value"), 1_048_576)
                .expect("canonical value");
            json!({
                "id": item.get("id").expect("id"),
                "expectedRevision": item.get("expectedRevision").expect("revision"),
                "valueDigest": sha256_digest(&value),
                "inputFingerprint": item.get("inputFingerprint").expect("fingerprint"),
            })
        })
        .collect::<Vec<_>>();
    json!({
        "mode": "inspect",
        "owner": commit.get("owner").expect("owner"),
        "kind": commit.get("kind").expect("kind"),
        "codecId": commit.get("codecId").expect("codec id"),
        "codecVersion": commit.get("codecVersion").expect("codec version"),
        "items": items,
        "idempotencyKey": commit.get("idempotencyKey").expect("key"),
        "inputFingerprint": commit.get("inputFingerprint").expect("fingerprint"),
    })
}

#[test]
fn atomic_batch_wire_attests_clock_before_ledger_replay_and_returns_closed_cas() {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|atomic_batch_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("atomic batch app");
    let webview = WebviewWindowBuilder::new(&app, "atomic-batch", Default::default())
        .build()
        .expect("atomic batch webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner")
        .to_owned();
    let owner_digest =
        plugin_under_test::test_owner_digest("com.prologue.atomic-batch", &owner_subject_id);
    let sampled = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("clock");
    let clock = sampled.get("value").expect("clock value").clone();
    let commit = commit_body(
        &owner_subject_id,
        &owner_digest,
        ["collection:a", "collection:b"],
        0,
        "batch:key",
        clock.clone(),
    );
    let committed = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": commit.clone() }),
    )
    .expect("commit");
    assert_eq!(committed.pointer("/value/kind"), Some(&json!("committed")));
    assert_eq!(
        committed.pointer("/value/receipt/items/0/ref/id"),
        Some(&json!("collection:a"))
    );
    assert_eq!(
        committed.pointer("/value/receipt/items/1/ref/id"),
        Some(&json!("collection:b"))
    );

    let mut wrong_clock = clock.clone();
    wrong_clock
        .as_object_mut()
        .expect("clock object")
        .insert("clockFingerprint".to_owned(), json!("clock:wrong"));
    let mut wrong_replay = commit.clone();
    wrong_replay
        .as_object_mut()
        .expect("commit object")
        .insert("clock".to_owned(), wrong_clock);
    let rejected = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": wrong_replay }),
    )
    .expect("closed clock error");
    assert_eq!(envelope_code(&rejected), Some("CLOCK_UNSAFE"));

    let baseline_fingerprint = clock
        .pointer("/clockFingerprint")
        .and_then(Value::as_str)
        .expect("sampled fingerprint");
    let mut regressed_replay = commit.clone();
    regressed_replay
        .as_object_mut()
        .expect("commit object")
        .insert(
            "clock".to_owned(),
            json!({
                "wallTimeMs": 0,
                "monotonicMs": 0,
                "clockFingerprint": baseline_fingerprint,
            }),
        );
    let replay = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": regressed_replay }),
    )
    .expect("ledger-first replay");
    assert_eq!(replay.get("value"), committed.get("value"));

    let conflict = commit_body(
        &owner_subject_id,
        &owner_digest,
        ["collection:a", "collection:b"],
        0,
        "batch:conflict",
        clock,
    );
    let conflict = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": conflict }),
    )
    .expect("closed CAS conflict");
    assert_eq!(
        conflict.pointer("/value"),
        Some(&json!({
            "kind": "revision_conflict",
            "id": "collection:a",
            "currentRevision": 1,
        }))
    );

    let inspected = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": inspect_body(&commit) }),
    )
    .expect("inspect");
    assert_eq!(inspected.pointer("/value/kind"), Some(&json!("committed")));

    let mut noncanonical = commit;
    noncanonical
        .pointer_mut("/items/0/value")
        .expect("value")
        .clone_from(&json!("YWxwaGE"));
    let rejected = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": noncanonical }),
    )
    .expect("closed base64 error");
    assert_eq!(envelope_code(&rejected), Some("RUNTIME_OPTIONS_INVALID"));
}

#[test]
fn atomic_batch_wire_rejects_closed_shape_and_scalar_attacks_before_storage() {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|atomic_batch_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("atomic batch app");
    let webview = WebviewWindowBuilder::new(&app, "atomic-batch-invalid", Default::default())
        .build()
        .expect("atomic batch webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner")
        .to_owned();
    let owner_digest =
        plugin_under_test::test_owner_digest("com.prologue.atomic-batch", &owner_subject_id);
    let sampled = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("clock");
    let valid = commit_body(
        &owner_subject_id,
        &owner_digest,
        ["collection:a", "collection:b"],
        0,
        "batch:invalid-matrix",
        sampled.get("value").expect("clock value").clone(),
    );

    let mut extra_top = valid.clone();
    extra_top
        .as_object_mut()
        .expect("commit object")
        .insert("unexpected".to_owned(), json!(true));
    let mut extra_item = valid.clone();
    extra_item
        .pointer_mut("/items/0")
        .and_then(Value::as_object_mut)
        .expect("item object")
        .insert("codecId".to_owned(), json!("mixed-codec"));
    let mut unsafe_revision = valid.clone();
    unsafe_revision
        .pointer_mut("/items/0/expectedRevision")
        .expect("revision")
        .clone_from(&json!(2_147_483_648_u64));
    let mut reserved_kind = valid.clone();
    reserved_kind
        .get_mut("kind")
        .expect("kind")
        .clone_from(&json!("storage-txn-handle"));
    let mut duplicate = valid.clone();
    duplicate
        .pointer_mut("/items/1/id")
        .expect("second id")
        .clone_from(&json!("collection:a"));
    let mut overflow = valid.clone();
    let repeated = overflow.pointer("/items/0").expect("first item").clone();
    overflow
        .get_mut("items")
        .and_then(Value::as_array_mut)
        .expect("items")
        .resize(101, repeated);
    let mut noncanonical_base64 = valid.clone();
    noncanonical_base64
        .pointer_mut("/items/0/value")
        .expect("value")
        .clone_from(&json!("YWxwaGE"));

    for candidate in [
        extra_top,
        extra_item,
        unsafe_revision,
        reserved_kind,
        duplicate,
        overflow,
        noncanonical_base64,
    ] {
        let rejected = invoke(
            &webview,
            "plugin:prologue-host|atomic_batch_v1",
            json!({ "schemaVersion": 1, "payload": candidate }),
        )
        .expect("closed invalid result");
        assert_eq!(envelope_code(&rejected), Some("RUNTIME_OPTIONS_INVALID"));
    }

    let inspected = invoke(
        &webview,
        "plugin:prologue-host|atomic_batch_v1",
        json!({ "schemaVersion": 1, "payload": inspect_body(&valid) }),
    )
    .expect("inspect after invalid matrix");
    assert_eq!(inspected.pointer("/value/kind"), Some(&json!("absent")));
    assert_eq!(
        inspected.pointer("/value/current"),
        Some(&json!([
            { "id": "collection:a", "fact": { "kind": "absent" } },
            { "id": "collection:b", "fact": { "kind": "absent" } },
        ]))
    );
}
