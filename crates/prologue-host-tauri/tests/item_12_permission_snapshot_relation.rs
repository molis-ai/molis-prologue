use prologue_host_contract::{
    CAPABILITY_COMMANDS, COMMAND_NAMES, DEFAULT_COMMAND_NAMES, FULL_COMMAND_IDS,
};
use prologue_storage::permission_relation::{
    SNAPSHOT_KIND, definition_content_digest_from_stored_record,
};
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

fn handshake_request(nonce: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "clientHandshakeNonce": nonce,
            "request": {
                "clientProtocol": {
                    "min": { "major": 1, "minor": 0 },
                    "max": { "major": 1, "minor": 0 }
                },
                "app": {
                    "appId": "com.prologue.relation",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "permission-snapshot-relation@1",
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

const RELATION_COMMANDS: [&str; 4] = [
    "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
    "plugin:prologue-host|permission_rule_set_tombstone_v1",
    "plugin:prologue-host|permission_snapshot_get_v1",
    "plugin:prologue-host|permission_snapshot_publish_v1",
];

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
    let webview = WebviewWindowBuilder::new(&app, "relation", Default::default())
        .build()
        .expect("webview");
    (app, webview)
}

#[test]
fn relation_owner_commands_are_ordered_and_excluded_from_default_acl() {
    let mut relation_capabilities = CAPABILITY_COMMANDS
        .iter()
        .filter(|(capability, _)| *capability == "permission-snapshot-relation@1");
    let capability_commands = relation_capabilities
        .next()
        .map(|(_, commands)| *commands)
        .expect("permission snapshot relation capability");
    assert!(
        relation_capabilities.next().is_none(),
        "relation capability owner must be unique"
    );
    assert_eq!(capability_commands, RELATION_COMMANDS.as_slice());

    let mut command_positions = Vec::with_capacity(RELATION_COMMANDS.len());
    for full_command_id in RELATION_COMMANDS {
        let command_name = full_command_id
            .strip_prefix("plugin:prologue-host|")
            .expect("relation command uses the plugin namespace");
        let command_position = COMMAND_NAMES
            .iter()
            .position(|candidate| *candidate == command_name)
            .expect("relation command is registered");
        assert_eq!(
            FULL_COMMAND_IDS.get(command_position),
            Some(&full_command_id),
            "command name and full id must stay paired"
        );
        assert!(
            !DEFAULT_COMMAND_NAMES.contains(&command_name),
            "relation authority must remain explicit"
        );
        command_positions.push(command_position);
    }
    assert!(
        command_positions
            .windows(2)
            .all(|positions| positions[0] < positions[1]),
        "relation commands must retain canonical command order"
    );
}

#[test]
fn missing_acl_never_reaches_handler_or_sqlite() {
    let (app, webview) = app_with(&["plugin:prologue-host|handshake_v1"]);
    let denied = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_publish_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    );
    assert!(denied.is_err(), "missing ACL must fail before the handler");
    let counts = plugin_under_test::test_relation_row_counts(
        app.handle(),
        "sha256:0000000000000000000000000000000000000000000000000000000000000000",
    );
    assert_eq!(counts, (0, 0, 0, 0, 0));
}

#[test]
fn publish_get_inspect_and_reserved_fence() {
    let mut commands = vec![
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|atomic_commit_v1",
    ];
    commands.extend_from_slice(&RELATION_COMMANDS);
    let (app, webview) = app_with(&commands);
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned()))
    );
    let owner_subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner")
        .to_owned();
    let clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("clock");
    let clock_value = clock.get("value").expect("clock value").clone();
    let owner = json!({
        "appId": "com.prologue.relation",
        "ownerSubjectId": owner_subject
    });
    let extra = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_publish_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "snapshotCommit": {
                    "kind": SNAPSHOT_KIND,
                    "id": "snap.zero",
                    "expectedRevision": 0,
                    "value": "c25hcHNob3QtemVybw==",
                    "codecId": "permission-snapshot-value-v1",
                    "codecVersion": 1,
                    "idempotencyKey": "publish-zero",
                    "inputFingerprint": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                },
                "ruleSetBindings": [],
                "clock": clock_value,
                "extra": true
            }
        }),
    )
    .expect("typed extra-key envelope");
    assert_eq!(envelope_code(&extra), Some("RUNTIME_OPTIONS_INVALID"));

    let published = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_publish_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "snapshotCommit": {
                    "kind": SNAPSHOT_KIND,
                    "id": "snap.zero",
                    "expectedRevision": 0,
                    "value": "c25hcHNob3QtemVybw==",
                    "codecId": "permission-snapshot-value-v1",
                    "codecVersion": 1,
                    "idempotencyKey": "publish-zero",
                    "inputFingerprint": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                },
                "ruleSetBindings": [],
                "clock": clock_value
            }
        }),
    )
    .expect("publish");
    assert_eq!(
        published.get("status"),
        Some(&Value::String("ok".to_owned()))
    );
    assert_eq!(
        published
            .pointer("/value/edgeCount")
            .and_then(Value::as_u64),
        Some(0)
    );
    let got = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_get_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "snapshotRef": { "kind": SNAPSHOT_KIND, "id": "snap.zero", "revision": 1 }
            }
        }),
    )
    .expect("get");
    assert_eq!(
        got.pointer("/value/edgeCount").and_then(Value::as_u64),
        Some(0)
    );
    let inspect = invoke(
        &webview,
        "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "targetRef": { "kind": "permission-rule-set", "id": "set.base", "revision": 1 },
                "commandFingerprint": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
            }
        }),
    )
    .expect("inspect");
    assert_eq!(
        inspect
            .pointer("/value/referenceCount")
            .and_then(Value::as_u64),
        Some(0)
    );
    let reserved = invoke(
        &webview,
        "plugin:prologue-host|atomic_commit_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "kind": SNAPSHOT_KIND,
                "id": "snap.reserved",
                "expectedRevision": 0,
                "value": "QQ==",
                "codecId": "permission-snapshot-value-v1",
                "codecVersion": 1,
                "idempotencyKey": "reserved",
                "inputFingerprint": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                "clock": clock_value
            }
        }),
    )
    .expect("reserved");
    assert_eq!(envelope_code(&reserved), Some("RUNTIME_OPTIONS_INVALID"));
    let _ = app;
}

#[test]
fn rust_decoder_export_matches_independent_empty_definition() {
    let definition = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"rules\":[]}";
    let snapshot = format!(
        "{{\"ref\":{{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1}},\"owner\":{{\"appId\":\"app\",\"ownerSubjectId\":\"owner\"}},\"state\":\"active\",\"fingerprint\":\"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\",\"value\":{definition},\"createdAtMs\":1,\"updatedAtMs\":1}}"
    );
    let mut bytes = b"prologue-admin-stored-record-v1\0".to_vec();
    fn frame(data: &[u8]) -> Vec<u8> {
        let mut out = (u32::try_from(data.len()).unwrap()).to_be_bytes().to_vec();
        out.extend_from_slice(data);
        out
    }
    bytes.extend_from_slice(&frame(b"live"));
    bytes.extend_from_slice(&frame(b"permission-rule-set"));
    bytes.extend_from_slice(&frame(b"1"));
    bytes.extend_from_slice(&frame(b"admin-snapshot-permission-rule-set"));
    bytes.extend_from_slice(&frame(b"1"));
    bytes.extend_from_slice(&frame(snapshot.as_bytes()));
    assert_eq!(
        definition_content_digest_from_stored_record(&bytes).expect("digest"),
        "sha256:c3cc317fed02db7ee83c393af59655c1daf5d470bc2b80a6e33a5e985c3d0223"
    );
}

#[test]
fn publish_replay_returns_retained_result_when_later_clock_is_invalid() {
    let mut commands = vec![
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|atomic_commit_v1",
    ];
    commands.extend_from_slice(&RELATION_COMMANDS);
    let (_app, webview) = app_with(&commands);
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned())),
        "{handshake:?}"
    );
    let owner_subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("owner")
        .to_owned();
    let clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("clock");
    let clock_value = clock.get("value").expect("clock value").clone();
    let owner = json!({
        "appId": "com.prologue.relation",
        "ownerSubjectId": owner_subject
    });
    let payload = |clock: Value| {
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner,
                "snapshotCommit": {
                    "kind": SNAPSHOT_KIND,
                    "id": "snap.zero",
                    "expectedRevision": 0,
                    "value": "c25hcHNob3QtemVybw==",
                    "codecId": "permission-snapshot-value-v1",
                    "codecVersion": 1,
                    "idempotencyKey": "publish-zero",
                    "inputFingerprint": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                },
                "ruleSetBindings": [],
                "clock": clock
            }
        })
    };
    let first = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_publish_v1",
        payload(clock_value),
    )
    .expect("publish");
    assert_eq!(first.get("status"), Some(&Value::String("ok".to_owned())));
    let invalid_clock = json!({
        "wallTimeMs": 1,
        "monotonicMs": 1,
        "clockFingerprint": "clock:invalid"
    });
    let replay = invoke(
        &webview,
        "plugin:prologue-host|permission_snapshot_publish_v1",
        payload(invalid_clock),
    )
    .expect("replay");
    assert_eq!(replay.get("status"), Some(&Value::String("ok".to_owned())));
    assert_eq!(
        replay.pointer("/value/edgeCount").and_then(Value::as_u64),
        Some(0)
    );
}
