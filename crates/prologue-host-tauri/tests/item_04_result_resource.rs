use std::{
    collections::BTreeSet,
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES, sha256_digest};
use prologue_storage::StorageError;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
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

const APP_ID: &str = "com.prologue.item04-result-resource";
const FINGERPRINT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SESSION_FENCE: &str =
    "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const COMMANDS: [&str; 10] = [
    "plugin:prologue-host|item04_result_resource_append_chunk_v1",
    "plugin:prologue-host|item04_result_resource_begin_stage_v1",
    "plugin:prologue-host|item04_result_resource_capabilities_v1",
    "plugin:prologue-host|item04_result_resource_finalize_index_v1",
    "plugin:prologue-host|item04_result_resource_get_control_v1",
    "plugin:prologue-host|item04_result_resource_get_published_v1",
    "plugin:prologue-host|item04_result_resource_inspect_write_v1",
    "plugin:prologue-host|item04_result_resource_list_published_v1",
    "plugin:prologue-host|item04_result_resource_publish_v1",
    "plugin:prologue-host|item04_result_resource_read_chunk_v1",
];
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "prologue-item04-result-resource-{label}-{}-{}.sqlite3",
        std::process::id(),
        TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(format!("{}-wal", path.display()));
    let _ = fs::remove_file(format!("{}-shm", path.display()));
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

fn envelope(payload: Value) -> Value {
    json!({"schemaVersion": 1, "payload": payload})
}

fn envelope_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
}

fn handshake_request() -> Value {
    envelope(json!({
        "clientHandshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "request": {
            "clientProtocol": {"min": {"major": 1, "minor": 0}, "max": {"major": 1, "minor": 0}},
            "app": {"appId": APP_ID, "appVersion": "1.0.0", "dataCompatibilityVersion": 1},
            "requiredCapabilities": [{"id": "item04-result-resource@1", "minMajor": 1, "minMinor": 0, "required": true}],
            "optionalCapabilities": []
        }
    }))
}

fn app_with(
    path: PathBuf,
    commands: &[&str],
) -> (tauri::App<MockRuntime>, tauri::WebviewWindow<MockRuntime>) {
    let mut context = mock_context(noop_assets());
    for command in commands {
        context
            .runtime_authority_mut()
            .__allow_command((*command).to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_item04_result_resource_for_test(
            path,
            format!(
                "com.prologue.test.item04.{}",
                TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed)
            ),
            false,
        ))
        .build(context)
        .expect("item04 resource app");
    let webview = WebviewWindowBuilder::new(&app, "item04-result-resource", Default::default())
        .build()
        .expect("item04 resource webview");
    (app, webview)
}

fn attested_owner(webview: &tauri::WebviewWindow<MockRuntime>) -> (Value, String) {
    let handshake = invoke(
        webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    assert_eq!(handshake.get("status"), Some(&json!("ok")));
    let subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner subject");
    let owner = json!({"appId": APP_ID, "ownerSubjectId": subject});
    let digest = plugin_under_test::test_owner_digest(APP_ID, subject);
    (owner, digest)
}

fn chunk_digest(index: u32, bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(b"prologue.resource.chunk.v1\0");
    digest.update(u64::from(index).to_be_bytes());
    digest.update(bytes);
    format!("sha256:{:x}", digest.finalize())
}

fn root_digest(chunk_digest: &str) -> String {
    sha256_digest(format!("prologue.resource.index.v1:{chunk_digest}").as_bytes())
}

fn wire_manifest(published: bool) -> Value {
    let mut value = json!({
        "schemaVersion":1,
        "ref":{"kind":"result-resource","id":"resource-one","revision":1},
        "sessionRef":{"kind":"session","id":"session-one","revision":1},
        "kind":"binary",
        "mediaType":"application/octet-stream",
        "byteLength":1,
        "contentDigest":FINGERPRINT,
        "chunkSize":262_144,
        "chunkCount":1,
        "chunkIndexRootDigest":FINGERPRINT,
        "lineage":[],
        "retention":{"kind":"session"},
        "createdAtMs":1,
        "updatedAtMs":1,
        "sessionFenceDigest":SESSION_FENCE,
    });
    if published {
        let canonical = serde_json::to_string(&value).expect("canonical manifest");
        value.as_object_mut().expect("manifest object").insert(
            "manifestDigest".to_owned(),
            Value::String(sha256_digest(
                format!("prologue.resource.manifest.v1\0{canonical}").as_bytes(),
            )),
        );
    }
    value
}

fn owner_payload(owner: &Value, body: Value) -> Value {
    let mut object = body.as_object().expect("body").clone();
    object.insert("owner".to_owned(), owner.clone());
    envelope(Value::Object(object))
}

#[test]
fn topology_acl_and_generated_permissions_are_exact() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    let capability = CAPABILITY_COMMANDS
        .iter()
        .find(|(id, _)| *id == "item04-result-resource@1")
        .expect("capability")
        .1;
    assert_eq!(capability, COMMANDS);
    for (id, commands) in CAPABILITY_COMMANDS {
        if id != "item04-result-resource@1" {
            assert!(
                commands.iter().all(|command| !COMMANDS.contains(command)),
                "overlap with {id}"
            );
        }
    }
    let permission = fs::read_to_string(format!(
        "{}/permissions/item04-result-resource.toml",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("permission");
    let observed: BTreeSet<&str> = permission
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .collect();
    let expected = COMMANDS
        .iter()
        .map(|command| {
            format!(
                "allow-{}",
                command.split('|').nth(1).expect("name").replace('_', "-")
            )
        })
        .collect::<BTreeSet<_>>();
    assert_eq!(observed, expected.iter().map(String::as_str).collect());
    let default_permission = include_str!("../permissions/default.toml");
    assert_eq!(
        default_permission
            .lines()
            .filter(|line| line.trim_start().starts_with('"'))
            .count(),
        16
    );
    assert!(!default_permission.contains("item04-result-resource"));
    for command in COMMANDS {
        let name = command.split('|').nth(1).expect("command name");
        let path = format!(
            "{}/permissions/autogenerated/commands/{name}.toml",
            env!("CARGO_MANIFEST_DIR")
        );
        assert!(
            PathBuf::from(path).is_file(),
            "generated permission for {name}"
        );
    }
}

#[test]
fn explicit_acl_denies_all_commands_before_dispatch() {
    let path = temp("acl-deny");
    let (_app, webview) = app_with(path.clone(), &[]);
    for command in COMMANDS {
        assert!(
            invoke(&webview, command, envelope(json!({}))).is_err(),
            "ACL denied {command}"
        );
    }
    remove_store(&path);
}

#[test]
fn command_specific_optional_fields_reject_before_attestation_transaction_or_key_attach() {
    let path = temp("optional-matrix");
    let mut allowed = vec!["plugin:prologue-host|handshake_v1"];
    allowed.extend(COMMANDS);
    let (app, webview) = app_with(path.clone(), &allowed);
    let (owner, owner_digest) = attested_owner(&webview);
    let reference = json!({"kind":"result-resource","id":"resource-one","revision":1});
    let cases = [
        (
            COMMANDS[0],
            json!({"stageRef":"stage-one","commandFingerprint":FINGERPRINT,"chunkIndex":0,"expectedDurableBytes":0,"bytesBase64":"YQ==","attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[1],
            json!({"idempotencyKey":"command-one","commandFingerprint":FINGERPRINT,"resourceId":"resource-one","sessionRef":{"kind":"session","id":"session-one","revision":1},"expectedHeadRevision":0,"maxBytes":10,"clockReading":{"wallTimeMs":1,"monotonicMs":1,"clockFingerprint":"clock:test"},"sessionFenceDigest":SESSION_FENCE,"cursor":"foreign"}),
        ),
        (COMMANDS[2], json!({"attemptFenceDigest":SESSION_FENCE})),
        (
            COMMANDS[3],
            json!({"stageRef":"stage-one","commandFingerprint":FINGERPRINT,"chunkCount":1,"byteLength":1,"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[4],
            json!({"ref":reference,"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[5],
            json!({"ref":reference,"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[6],
            json!({"idempotencyKey":"command-one","commandFingerprint":FINGERPRINT,"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[7],
            json!({"sessionRef":{"kind":"session","id":"session-one","revision":1},"limit":1,"snapshotWallTimeMs":1,"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[8],
            json!({"stageRef":"stage-one","idempotencyKey":"command-one","commandFingerprint":FINGERPRINT,"expectedHeadRevision":0,"expectedByteLength":1,"expectedContentDigest":FINGERPRINT,"manifest":{},"attemptFenceDigest":SESSION_FENCE}),
        ),
        (
            COMMANDS[9],
            json!({"manifest":{},"offset":0,"length":1,"responseChunkIndex":0,"attemptFenceDigest":SESSION_FENCE}),
        ),
    ];
    let before_effects = plugin_under_test::test_synthetic_key_effect_count(app.handle());
    let before_rows = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT
                       (SELECT COUNT(*) FROM item04_resource_stages) +
                       (SELECT COUNT(*) FROM item04_resource_write_commands)",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("rows");
    for (command, body) in cases {
        let response = invoke(&webview, command, owner_payload(&owner, body)).expect("envelope");
        assert_eq!(
            envelope_code(&response),
            Some("RUNTIME_OPTIONS_INVALID"),
            "{command}"
        );
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        before_effects
    );
    assert!(plugin_under_test::test_item04_result_resource_kek_absent(
        app.handle(),
        &owner_digest
    ));
    let after_rows = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT
                       (SELECT COUNT(*) FROM item04_resource_stages) +
                       (SELECT COUNT(*) FROM item04_resource_write_commands)",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("rows");
    assert_eq!(after_rows, before_rows);
    assert!(invoke(&webview, COMMANDS[2], owner_payload(&owner, json!({}))).is_ok());
    remove_store(&path);
}

#[test]
fn full_typed_decode_rejects_before_owner_store_transaction_or_key_effects() {
    let path = temp("typed-decode-matrix");
    let mut allowed = vec!["plugin:prologue-host|handshake_v1"];
    allowed.extend(COMMANDS);
    let (app, webview) = app_with(path.clone(), &allowed);
    let (owner, owner_digest) = attested_owner(&webview);
    let canonical_begin = json!({
        "idempotencyKey":"command-one",
        "commandFingerprint":FINGERPRINT,
        "resourceId":"resource-one",
        "sessionRef":{"kind":"session","id":"session-one","revision":1},
        "expectedHeadRevision":0,
        "maxBytes":10,
        "clockReading":{"wallTimeMs":1,"monotonicMs":1,"clockFingerprint":"clock:test"},
        "sessionFenceDigest":SESSION_FENCE,
    });
    let canonical_list = json!({
        "sessionRef":{"kind":"session","id":"session-one","revision":1},
        "limit":1,
        "snapshotWallTimeMs":1,
    });
    let cases = vec![
        (
            COMMANDS[2],
            envelope(json!({"owner":1})),
            "capabilities owner type",
        ),
        (
            COMMANDS[6],
            owner_payload(
                &owner,
                json!({"idempotencyKey":1,"commandFingerprint":FINGERPRINT}),
            ),
            "inspect required type",
        ),
        (
            COMMANDS[1],
            owner_payload(
                &owner,
                json!({"idempotencyKey":1,"commandFingerprint":FINGERPRINT,"resourceId":"resource-one","sessionRef":{"kind":"session","id":"session-one","revision":1},"expectedHeadRevision":0,"maxBytes":10,"clockReading":{"wallTimeMs":1,"monotonicMs":1,"clockFingerprint":"clock:test"},"sessionFenceDigest":SESSION_FENCE}),
            ),
            "begin required type",
        ),
        (
            COMMANDS[0],
            owner_payload(
                &owner,
                json!({"stageRef":"stage-one","commandFingerprint":FINGERPRINT,"chunkIndex":"0","expectedDurableBytes":0,"bytesBase64":"YQ=="}),
            ),
            "append required type",
        ),
        (
            COMMANDS[3],
            owner_payload(
                &owner,
                json!({"stageRef":"stage-one","commandFingerprint":FINGERPRINT,"chunkCount":"1","byteLength":1}),
            ),
            "finalize required type",
        ),
        (
            COMMANDS[8],
            owner_payload(
                &owner,
                json!({"stageRef":"stage-one","idempotencyKey":"command-one","commandFingerprint":FINGERPRINT,"expectedHeadRevision":0,"expectedByteLength":"1","expectedContentDigest":FINGERPRINT,"manifest":wire_manifest(false)}),
            ),
            "publish required type",
        ),
        (
            COMMANDS[5],
            owner_payload(
                &owner,
                json!({"ref":{"kind":"result-resource","id":"resource-one","revision":"1"}}),
            ),
            "get required type",
        ),
        (
            COMMANDS[4],
            owner_payload(
                &owner,
                json!({"ref":{"kind":"result-resource","id":"unsafe/id","revision":1}}),
            ),
            "control canonical ref",
        ),
        (
            COMMANDS[7],
            owner_payload(
                &owner,
                json!({"sessionRef":{"kind":"session","id":"session-one","revision":1},"limit":"1","snapshotWallTimeMs":1}),
            ),
            "list required type",
        ),
        (
            COMMANDS[9],
            owner_payload(
                &owner,
                json!({"manifest":wire_manifest(true),"offset":0,"length":"1","responseChunkIndex":0}),
            ),
            "read required type",
        ),
        (
            COMMANDS[1],
            owner_payload(&owner, {
                let mut body = canonical_begin.as_object().expect("begin").clone();
                body.insert("attemptFenceDigest".to_owned(), json!(1));
                Value::Object(body)
            }),
            "begin optional type",
        ),
        (
            COMMANDS[1],
            owner_payload(&owner, {
                let mut body = canonical_begin.as_object().expect("begin").clone();
                body.insert("attemptFenceDigest".to_owned(), Value::Null);
                Value::Object(body)
            }),
            "begin optional null",
        ),
        (
            COMMANDS[0],
            owner_payload(
                &owner,
                json!({"stageRef":"stage-one","commandFingerprint":FINGERPRINT,"chunkIndex":0,"expectedDurableBytes":0,"bytesBase64":"YQ"}),
            ),
            "append noncanonical base64",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("kinds".to_owned(), json!("binary"));
                Value::Object(body)
            }),
            "list kinds type",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("retentionKinds".to_owned(), json!(["session", "session"]));
                Value::Object(body)
            }),
            "list retention kinds canonical",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("cursor".to_owned(), json!("not-canonical"));
                Value::Object(body)
            }),
            "list cursor canonical",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("kinds".to_owned(), Value::Null);
                Value::Object(body)
            }),
            "list kinds null",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("retentionKinds".to_owned(), Value::Null);
                Value::Object(body)
            }),
            "list retention kinds null",
        ),
        (
            COMMANDS[7],
            owner_payload(&owner, {
                let mut body = canonical_list.as_object().expect("list").clone();
                body.insert("cursor".to_owned(), Value::Null);
                Value::Object(body)
            }),
            "list cursor null",
        ),
        (
            COMMANDS[8],
            owner_payload(&owner, {
                let mut body = json!({"stageRef":"stage-one","idempotencyKey":"command-one","commandFingerprint":FINGERPRINT,"expectedHeadRevision":0,"expectedByteLength":3,"expectedContentDigest":FINGERPRINT,"manifest":wire_manifest(false)});
                body["manifest"]["mediaType"] = json!("application//octet-stream");
                body
            }),
            "publish media type canonical",
        ),
        (
            COMMANDS[9],
            owner_payload(&owner, {
                let mut body = json!({"manifest":wire_manifest(true),"offset":0,"length":1,"responseChunkIndex":0});
                body["manifest"]["mediaType"] = json!("Application/octet-stream");
                body
            }),
            "read media type canonical",
        ),
    ];
    let before_effects = plugin_under_test::test_synthetic_key_effect_count(app.handle());
    let before_rows = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT
                       (SELECT COUNT(*) FROM item04_resource_stages) +
                       (SELECT COUNT(*) FROM item04_resource_write_commands)",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("rows");
    for (command, payload, label) in cases {
        let response = invoke(&webview, command, payload).expect("closed envelope");
        assert_eq!(
            envelope_code(&response),
            Some("RUNTIME_OPTIONS_INVALID"),
            "{label}"
        );
    }
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        before_effects
    );
    assert!(plugin_under_test::test_item04_result_resource_kek_absent(
        app.handle(),
        &owner_digest
    ));
    let after_rows = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT
                       (SELECT COUNT(*) FROM item04_resource_stages) +
                       (SELECT COUNT(*) FROM item04_resource_write_commands)",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("rows");
    assert_eq!(after_rows, before_rows);
    assert!(invoke(&webview, COMMANDS[2], owner_payload(&owner, json!({}))).is_ok());
    remove_store(&path);
}

#[test]
fn typed_host_lifecycle_encrypts_reads_and_rejects_tamper_and_foreign_owner() {
    let path = temp("lifecycle");
    let mut allowed = vec!["plugin:prologue-host|handshake_v1"];
    allowed.extend(COMMANDS);
    let (app, webview) = app_with(path.clone(), &allowed);
    let (owner, owner_digest) = attested_owner(&webview);
    let body = b"known host production resource body";
    let resource = "resource-host-one";
    let key = "command-host-one";

    let capabilities =
        invoke(&webview, COMMANDS[2], owner_payload(&owner, json!({}))).expect("capabilities");
    assert_eq!(
        capabilities.pointer("/value/maxResourceBytes"),
        Some(&json!(67_108_864_u64))
    );
    let begin = invoke(&webview, COMMANDS[1], owner_payload(&owner, json!({
        "idempotencyKey": key,
        "commandFingerprint": FINGERPRINT,
        "resourceId": resource,
        "sessionRef": {"kind": "session", "id": "session-host-one", "revision": 1},
        "expectedHeadRevision": 0,
        "maxBytes": 1_000_000,
        "clockReading": {"wallTimeMs": 10, "monotonicMs": 10, "clockFingerprint": "clock:test"},
        "sessionFenceDigest": SESSION_FENCE,
        "attemptFenceDigest": FINGERPRINT
    }))).expect("begin");
    let stage = begin
        .pointer("/value/stageRef")
        .and_then(Value::as_str)
        .expect("stage")
        .to_owned();
    let append = invoke(
        &webview,
        COMMANDS[0],
        owner_payload(
            &owner,
            json!({
                "stageRef": stage,
                "commandFingerprint": FINGERPRINT,
                "chunkIndex": 0,
                "expectedDurableBytes": 0,
                "bytesBase64": STANDARD.encode(body)
            }),
        ),
    )
    .expect("append");
    let digest = chunk_digest(0, body);
    assert_eq!(append.pointer("/value/chunkDigest"), Some(&json!(digest)));
    let finalize = invoke(
        &webview,
        COMMANDS[3],
        owner_payload(
            &owner,
            json!({
                "stageRef": stage,
                "commandFingerprint": FINGERPRINT,
                "chunkCount": 1,
                "byteLength": body.len()
            }),
        ),
    )
    .expect("finalize");
    let root = finalize
        .pointer("/value/chunkIndexRootDigest")
        .and_then(Value::as_str)
        .expect("root")
        .to_owned();
    assert_eq!(root, root_digest(&digest));
    let manifest = json!({
        "schemaVersion": 1,
        "ref": {"kind": "result-resource", "id": resource, "revision": 1},
        "sessionRef": {"kind": "session", "id": "session-host-one", "revision": 1},
        "kind": "binary",
        "mediaType": "application/octet-stream",
        "byteLength": body.len(),
        "contentDigest": sha256_digest(body),
        "chunkSize": 262_144,
        "chunkCount": 1,
        "chunkIndexRootDigest": root,
        "lineage": [],
        "producedByAttemptRef": {"kind": "attempt", "id": "attempt-host-one", "revision": 1},
        "retention": {"kind": "session"},
        "createdAtMs": 10,
        "updatedAtMs": 10,
        "sessionFenceDigest": SESSION_FENCE,
        "attemptFenceDigest": FINGERPRINT
    });
    let publish = invoke(
        &webview,
        COMMANDS[8],
        owner_payload(
            &owner,
            json!({
                "stageRef": stage,
                "idempotencyKey": key,
                "commandFingerprint": FINGERPRINT,
                "expectedHeadRevision": 0,
                "expectedByteLength": body.len(),
                "expectedContentDigest": sha256_digest(body),
                "manifest": manifest
            }),
        ),
    )
    .expect("publish");
    let published = publish
        .pointer("/value/manifest")
        .expect("manifest")
        .clone();
    let read = invoke(
        &webview,
        COMMANDS[9],
        owner_payload(
            &owner,
            json!({
                "manifest": published,
                "offset": 6,
                "length": 9,
                "responseChunkIndex": 0
            }),
        ),
    )
    .expect("read");
    assert_eq!(
        STANDARD
            .decode(
                read.pointer("/value/bytesBase64")
                    .and_then(Value::as_str)
                    .expect("bytes")
            )
            .expect("base64"),
        &body[6..15]
    );
    let list = invoke(
        &webview,
        COMMANDS[7],
        owner_payload(
            &owner,
            json!({
                "sessionRef": {"kind": "session", "id": "session-host-one", "revision": 1},
                "kinds": ["binary"],
                "retentionKinds": ["session"],
                "limit": 10,
                "snapshotWallTimeMs": 10
            }),
        ),
    )
    .expect("list");
    assert_eq!(
        list.pointer("/value/manifests/0/ref/id"),
        Some(&json!(resource))
    );

    let foreign = owner_payload(
        &json!({"appId": APP_ID, "ownerSubjectId": "owner:foreign"}),
        json!({"ref": {"kind": "result-resource", "id": resource, "revision": 1}}),
    );
    assert_eq!(
        envelope_code(&invoke(&webview, COMMANDS[5], foreign).expect("foreign envelope")),
        Some("RUNTIME_IDENTITY_REJECTED")
    );
    app.state::<HostState>().store.immediate(|transaction| {
        transaction.execute("UPDATE item04_resource_chunks SET ciphertext=zeroblob(length(ciphertext)) WHERE owner_digest=?1", [&owner_digest]).map_err(|_| StorageError::Unavailable)?;
        Ok(())
    }).expect("tamper");
    let tampered = invoke(
        &webview,
        COMMANDS[9],
        owner_payload(
            &owner,
            json!({
                "manifest": published,
                "offset": 0,
                "length": 1,
                "responseChunkIndex": 0
            }),
        ),
    )
    .expect("tamper envelope");
    assert_eq!(envelope_code(&tampered), Some("STORAGE_CORRUPT"));
    assert!(tampered.pointer("/value/bytesBase64").is_none());
    remove_store(&path);
}

#[test]
fn closed_wire_and_physical_shape_drift_fail_without_repair_or_resource_effect() {
    let path = temp("closed");
    let allowed = [
        "plugin:prologue-host|handshake_v1",
        COMMANDS[1],
        COMMANDS[2],
    ];
    let (app, webview) = app_with(path.clone(), &allowed);
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(),
    )
    .expect("handshake");
    let subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("subject");
    let owner = json!({"appId": APP_ID, "ownerSubjectId": subject});
    let owner_digest = plugin_under_test::test_owner_digest(APP_ID, subject);
    app.state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .execute_batch("DROP INDEX item04_resource_manifests_by_session")
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("destructive drift");
    let before = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row("SELECT total_changes()", [], |row| row.get::<_, i64>(0))
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("changes");
    let drifted =
        invoke(&webview, COMMANDS[2], owner_payload(&owner, json!({}))).expect("drift envelope");
    assert_eq!(envelope_code(&drifted), Some("STORAGE_CORRUPT"));
    assert!(plugin_under_test::test_item04_result_resource_kek_absent(
        app.handle(),
        &owner_digest
    ));
    let extra = invoke(&webview, COMMANDS[1], owner_payload(&owner, json!({
        "idempotencyKey": "command-one", "commandFingerprint": FINGERPRINT,
        "resourceId": "resource-one", "sessionRef": {"kind":"session","id":"session-one","revision":1},
        "expectedHeadRevision": 0, "maxBytes": 10,
        "clockReading": {"wallTimeMs":1,"monotonicMs":1,"clockFingerprint":"clock:test"},
        "sessionFenceDigest": SESSION_FENCE, "generation": 2
    }))).expect("extra envelope");
    assert_eq!(envelope_code(&extra), Some("RUNTIME_OPTIONS_INVALID"));
    let after = app
        .state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row("SELECT total_changes()", [], |row| row.get::<_, i64>(0))
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("changes");
    assert_eq!(after, before);
    let missing_index = app.state::<HostState>().store.immediate(|transaction| transaction.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='item04_resource_manifests_by_session'", [], |row| row.get::<_, i64>(0)).map_err(|_| StorageError::Unavailable)).expect("index count");
    assert_eq!(missing_index, 0);
    remove_store(&path);
}
