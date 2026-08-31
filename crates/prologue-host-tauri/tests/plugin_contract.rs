use std::collections::BTreeSet;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use prologue_host_contract::{
    canonical_host_manifest_digest, command_set, full_command_set, sha256_digest,
    CAPABILITY_COMMANDS, COMMAND_NAMES, DEFAULT_COMMAND_NAMES, FULL_COMMAND_IDS,
};
use prologue_storage::StorageError;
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
                    "appId": "com.prologue.plugin-contract",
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

fn envelope_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
}

fn atomic_commit_caller_fingerprint(owner_digest: &str, body: &Value) -> String {
    let value_digest = match body.get("value") {
        Some(Value::Null) => None,
        Some(Value::String(value)) => Some(sha256_digest(
            &STANDARD.decode(value).expect("canonical atomic value"),
        )),
        _ => panic!("atomic value"),
    };
    let lease_key = body.get("leaseKey").and_then(Value::as_str);
    let lease_fence = body.get("leaseFence").and_then(Value::as_str);
    let quoted = |value: &str| serde_json::to_string(value).expect("atomic JSON string");
    let frame = format!(
        "{{\"ownerDigest\":{},\"kind\":{},\"id\":{},\"expectedRevision\":{},\"codecId\":{},\"codecVersion\":{},\"valueDigest\":{},\"leaseKey\":{},\"leaseFence\":{}}}",
        quoted(owner_digest),
        quoted(body.get("kind").and_then(Value::as_str).expect("kind")),
        quoted(body.get("id").and_then(Value::as_str).expect("id")),
        body.get("expectedRevision")
            .and_then(Value::as_u64)
            .expect("expected revision"),
        quoted(
            body.get("codecId")
                .and_then(Value::as_str)
                .expect("codec id"),
        ),
        body.get("codecVersion")
            .and_then(Value::as_u64)
            .expect("codec version"),
        value_digest
            .as_deref()
            .map(quoted)
            .unwrap_or_else(|| "null".to_owned()),
        lease_key.map(quoted).unwrap_or_else(|| "null".to_owned()),
        lease_fence.map(quoted).unwrap_or_else(|| "null".to_owned()),
    );
    sha256_digest(format!("prologue-atomic-commit-v1\0{frame}").as_bytes())
}

fn complete_atomic_commit_fingerprint(owner_digest: &str, body: &mut Value) {
    let fingerprint = atomic_commit_caller_fingerprint(owner_digest, body);
    body.as_object_mut()
        .expect("atomic body")
        .insert("inputFingerprint".to_owned(), Value::String(fingerprint));
}

#[test]
fn plugin_acl_and_protocol_are_closed_and_root_is_explicit_only() {
    let default_toml = include_str!("../permissions/default.toml");
    let observed_permissions: BTreeSet<String> = default_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    let expected_permissions: BTreeSet<String> = DEFAULT_COMMAND_NAMES
        .into_iter()
        .map(|command| command.replace('_', "-"))
        .collect();
    assert_eq!(observed_permissions, expected_permissions);
    assert_eq!(observed_permissions.len(), 16);
    assert_eq!(command_set().len(), 66);
    assert_eq!(full_command_set(), FULL_COMMAND_IDS.into_iter().collect());
    let root_toml = include_str!("../permissions/authorized-root.toml");
    let root_permissions: BTreeSet<String> = root_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        root_permissions,
        [
            "root-inspect-v1",
            "root-reauthorize-v1",
            "root-request-v1",
            "root-revoke-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(root_permissions.is_disjoint(&observed_permissions));
    let receipt_toml = include_str!("../permissions/policy-receipt.toml");
    let receipt_permissions: BTreeSet<String> = receipt_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        receipt_permissions,
        [
            "policy-receipt-inspect-v1",
            "policy-receipt-issue-v1",
            "policy-receipt-revoke-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(receipt_permissions.is_disjoint(&observed_permissions));
    assert!(receipt_permissions.is_disjoint(&root_permissions));
    let relation_toml = include_str!("../permissions/permission-snapshot-relation.toml");
    let relation_permissions: BTreeSet<String> = relation_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        relation_permissions,
        [
            "permission-rule-set-reference-inspect-v1",
            "permission-rule-set-tombstone-v1",
            "permission-snapshot-get-v1",
            "permission-snapshot-publish-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(relation_permissions.is_disjoint(&observed_permissions));
    assert!(relation_permissions.is_disjoint(&root_permissions));
    assert!(relation_permissions.is_disjoint(&receipt_permissions));
    let file_toml = include_str!("../permissions/file-read.toml");
    let file_permissions: BTreeSet<String> = file_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        file_permissions,
        [
            "file-find-v1",
            "file-grep-v1",
            "file-list-v1",
            "file-read-text-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(file_permissions.is_disjoint(&observed_permissions));
    assert!(file_permissions.is_disjoint(&root_permissions));
    assert!(file_permissions.is_disjoint(&receipt_permissions));
    assert!(file_permissions.is_disjoint(&relation_permissions));
    let fence_toml = include_str!("../permissions/dispatch-fence.toml");
    let fence_permissions: BTreeSet<String> = fence_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        fence_permissions,
        [
            "dispatch-fence-inspect-v1",
            "dispatch-fence-issue-v1",
            "dispatch-fence-revoke-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(fence_permissions.is_disjoint(&observed_permissions));
    assert!(fence_permissions.is_disjoint(&root_permissions));
    assert!(fence_permissions.is_disjoint(&receipt_permissions));
    assert!(fence_permissions.is_disjoint(&relation_permissions));
    assert!(fence_permissions.is_disjoint(&file_permissions));
    let sandbox_toml = include_str!("../permissions/host-sandbox.toml");
    let sandbox_permissions: BTreeSet<String> = sandbox_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        sandbox_permissions,
        [
            "host-sandbox-apply-v1",
            "host-sandbox-assert-v1",
            "host-sandbox-capabilities-v1",
            "host-sandbox-revoke-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(sandbox_permissions.is_disjoint(&observed_permissions));
    assert!(sandbox_permissions.is_disjoint(&root_permissions));
    assert!(sandbox_permissions.is_disjoint(&receipt_permissions));
    assert!(sandbox_permissions.is_disjoint(&relation_permissions));
    assert!(sandbox_permissions.is_disjoint(&file_permissions));
    assert!(sandbox_permissions.is_disjoint(&fence_permissions));
    let network_toml = include_str!("../permissions/model-network.toml");
    let network_permissions: BTreeSet<String> = network_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        network_permissions,
        [
            "model-network-cancel-v1",
            "model-network-execute-v1",
            "model-network-inspect-v1",
            "model-network-prepare-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(network_permissions.is_disjoint(&observed_permissions));
    assert!(network_permissions.is_disjoint(&root_permissions));
    assert!(network_permissions.is_disjoint(&receipt_permissions));
    assert!(network_permissions.is_disjoint(&relation_permissions));
    assert!(network_permissions.is_disjoint(&file_permissions));
    assert!(network_permissions.is_disjoint(&fence_permissions));
    assert!(network_permissions.is_disjoint(&sandbox_permissions));
    let write_toml = include_str!("../permissions/file-write.toml");
    let write_permissions: BTreeSet<String> = write_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        write_permissions,
        ["file-commit-patch-v1", "file-prepare-patch-v1"]
            .into_iter()
            .map(ToOwned::to_owned)
            .collect()
    );
    assert!(write_permissions.is_disjoint(&observed_permissions));
    assert!(write_permissions.is_disjoint(&root_permissions));
    assert!(write_permissions.is_disjoint(&receipt_permissions));
    assert!(write_permissions.is_disjoint(&relation_permissions));
    assert!(write_permissions.is_disjoint(&file_permissions));
    assert!(write_permissions.is_disjoint(&fence_permissions));
    assert!(write_permissions.is_disjoint(&sandbox_permissions));
    assert!(write_permissions.is_disjoint(&network_permissions));
    let grant_toml = include_str!("../permissions/authorization-grant.toml");
    let grant_permissions: BTreeSet<String> = grant_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        grant_permissions,
        [
            "authorization-grant-inspect-v1",
            "authorization-grant-issue-v1",
            "authorization-grant-revoke-v1"
        ]
        .into_iter()
        .map(ToOwned::to_owned)
        .collect()
    );
    assert!(grant_permissions.is_disjoint(&observed_permissions));
    assert!(grant_permissions.is_disjoint(&root_permissions));
    assert!(grant_permissions.is_disjoint(&receipt_permissions));
    assert!(grant_permissions.is_disjoint(&relation_permissions));
    assert!(grant_permissions.is_disjoint(&file_permissions));
    assert!(grant_permissions.is_disjoint(&fence_permissions));
    assert!(grant_permissions.is_disjoint(&sandbox_permissions));
    assert!(grant_permissions.is_disjoint(&network_permissions));
    assert!(grant_permissions.is_disjoint(&write_permissions));
    let execute_toml = include_str!("../permissions/execute-program.toml");
    let execute_permissions: BTreeSet<String> = execute_toml
        .lines()
        .map(str::trim)
        .filter_map(|line| line.strip_prefix('"'))
        .map(|line| line.trim_end_matches(',').trim_end_matches('"'))
        .filter_map(|line| line.strip_prefix("allow-").map(ToOwned::to_owned))
        .collect();
    assert_eq!(
        execute_permissions,
        ["execute-program-v1", "cancel-program-v1"]
            .into_iter()
            .map(ToOwned::to_owned)
            .collect()
    );
    assert!(execute_permissions.is_disjoint(&observed_permissions));
    assert!(execute_permissions.is_disjoint(&root_permissions));
    assert!(execute_permissions.is_disjoint(&receipt_permissions));
    assert!(execute_permissions.is_disjoint(&relation_permissions));
    assert!(execute_permissions.is_disjoint(&file_permissions));
    assert!(execute_permissions.is_disjoint(&fence_permissions));
    assert!(execute_permissions.is_disjoint(&sandbox_permissions));
    assert!(execute_permissions.is_disjoint(&network_permissions));
    assert!(execute_permissions.is_disjoint(&write_permissions));
    assert!(execute_permissions.is_disjoint(&grant_permissions));
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(command_set().len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    let _initializer = prologue_host_tauri::init::<tauri::test::MockRuntime>;
}

#[test]
fn storage_atomic_batch_capability_is_optional_and_closed() {
    let command = "plugin:prologue-host|atomic_batch_v1";
    let default_toml = include_str!("../permissions/default.toml");
    assert!(!default_toml.contains("allow-atomic-batch-v1"));
    let capability = CAPABILITY_COMMANDS
        .iter()
        .find(|(id, _)| *id == "storage.atomic-batch@1")
        .expect("atomic batch capability");
    assert_eq!(capability.1, &[command]);
    let permission = include_str!("../permissions/storage-atomic-batch.toml");
    assert!(permission.contains("identifier = \"storage-atomic-batch\""));
    assert!(permission.contains("permissions = [\"allow-atomic-batch-v1\"]"));
    assert!(FULL_COMMAND_IDS.contains(&command));
    assert_eq!(DEFAULT_COMMAND_NAMES.len(), 16);
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
}

#[test]
fn secure_content_stage_capability_is_optional_and_closed() {
    let default_toml = include_str!("../permissions/default.toml");
    for command in [
        "secure-begin-stage-v1",
        "secure-inspect-stage-v1",
        "secure-list-unpublished-v1",
        "secure-publish-v1",
    ] {
        assert!(!default_toml.contains(command));
    }
    let capability = CAPABILITY_COMMANDS
        .iter()
        .find(|(id, _)| *id == "secure-content-stage@1")
        .expect("secure stage capability");
    assert_eq!(
        capability.1,
        &[
            "plugin:prologue-host|secure_begin_stage_v1",
            "plugin:prologue-host|secure_inspect_stage_v1",
            "plugin:prologue-host|secure_list_unpublished_v1",
            "plugin:prologue-host|secure_publish_v1",
        ],
    );
    let permission = include_str!("../permissions/secure-content-stage.toml");
    for command in [
        "allow-secure-begin-stage-v1",
        "allow-secure-inspect-stage-v1",
        "allow-secure-list-unpublished-v1",
        "allow-secure-publish-v1",
    ] {
        assert!(permission.contains(command));
    }
    assert_eq!(DEFAULT_COMMAND_NAMES.len(), 16);
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    let capability_bound: BTreeSet<&str> = CAPABILITY_COMMANDS
        .iter()
        .flat_map(|(_, commands)| commands.iter().copied())
        .collect();
    assert_eq!(capability_bound.len(), 65);
    assert!(!capability_bound.contains("plugin:prologue-host|handshake_v1"));
}

#[test]
fn mutation_recovery_inspection_reuses_existing_command_topology() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(command_set().len(), 66);
    assert_eq!(full_command_set(), FULL_COMMAND_IDS.into_iter().collect());
    assert_eq!(DEFAULT_COMMAND_NAMES.len(), 16);

    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|lease_acquire_v1",
        "plugin:prologue-host|atomic_commit_v1",
        "plugin:prologue-host|atomic_get_v1",
        "plugin:prologue-host|schema_inspect_v1",
        "plugin:prologue-host|secure_destroy_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("recovery plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "recovery", Default::default())
        .build()
        .expect("recovery webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("recovery handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned())),
        "unexpected handshake envelope: {handshake}",
    );
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("attested owner")
        .to_owned();
    let owner_digest =
        plugin_under_test::test_owner_digest("com.prologue.plugin-contract", &owner_subject_id);
    let caller_fingerprint = |id: &str| {
        let caller_frame = format!(
            "{{\"ownerDigest\":{},\"kind\":\"settings\",\"id\":{},\"expectedRevision\":0,\"codecId\":\"utf8\",\"codecVersion\":1,\"valueDigest\":null,\"leaseKey\":null,\"leaseFence\":null}}",
            serde_json::to_string(&owner_digest).expect("owner JSON"),
            serde_json::to_string(id).expect("id JSON"),
        );
        sha256_digest(format!("prologue-atomic-commit-v1\0{caller_frame}").as_bytes())
    };
    let owner = || {
        json!({
            "appId": "com.prologue.plugin-contract",
            "ownerSubjectId": owner_subject_id,
        })
    };
    let atomic_payload = |id: &str, fingerprint: &str| {
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "kind": "settings",
                "id": id,
                "expectedRevision": 0,
                "codecId": "utf8",
                "codecVersion": 1,
                "valueDigest": null,
                "idempotencyKey": "atomic-recovery",
                "inputFingerprint": fingerprint,
            }
        })
    };
    let mismatch = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        atomic_payload(
            "alpha",
            "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        ),
    )
    .expect("caller mismatch envelope");
    assert_eq!(envelope_code(&mismatch), Some("RUNTIME_OPTIONS_INVALID"));
    let atomic = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        atomic_payload("alpha", &caller_fingerprint("alpha")),
    )
    .expect("atomic recovery inspect");
    assert_eq!(atomic.pointer("/value/kind"), Some(&json!("absent")));
    assert_eq!(
        atomic.pointer("/value/current/kind"),
        Some(&json!("absent"))
    );
    let clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("recovery clock");
    let commit = invoke(
        &webview,
        "plugin:prologue-host|atomic_commit_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "kind": "settings",
                "id": "alpha",
                "expectedRevision": 0,
                "value": null,
                "codecId": "utf8",
                "codecVersion": 1,
                "idempotencyKey": "atomic-recovery",
                "inputFingerprint": caller_fingerprint("alpha"),
                "clock": clock.get("value").expect("clock value"),
            }
        }),
    )
    .expect("legacy atomic commit");
    assert_eq!(commit.pointer("/value/revision"), Some(&json!(1)));
    assert!(commit.pointer("/value/leaseFence").is_none());
    let committed = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        atomic_payload("alpha", &caller_fingerprint("alpha")),
    )
    .expect("committed atomic inspection");
    assert_eq!(committed.pointer("/value/kind"), Some(&json!("committed")));
    assert_eq!(
        committed.pointer("/value/receipt/inputFingerprint"),
        Some(&json!(caller_fingerprint("alpha"))),
    );
    let conflict = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        atomic_payload("different", &caller_fingerprint("different")),
    )
    .expect("atomic identity conflict");
    assert_eq!(conflict.pointer("/value/kind"), Some(&json!("conflict")));
    let atomic_legacy = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "kind": "settings",
                "id": "alpha",
                "codecId": "utf8",
                "codecVersion": 1,
            }
        }),
    )
    .expect("legacy atomic get");
    assert_eq!(atomic_legacy.pointer("/value"), Some(&Value::Null));

    let lease_clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("atomic lease clock");
    let lease = invoke(
        &webview,
        "plugin:prologue-host|lease_acquire_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "key": "settings-lease",
                "holder": "atomic-recovery",
                "ttlMs": 100,
                "clock": lease_clock.get("value").expect("lease clock value"),
            }
        }),
    )
    .expect("atomic recovery lease");
    let lease_fence = lease
        .pointer("/value/fence")
        .and_then(Value::as_str)
        .expect("atomic recovery fence")
        .to_owned();
    let leased_caller_frame = format!(
        "{{\"ownerDigest\":{},\"kind\":\"settings\",\"id\":\"leased\",\"expectedRevision\":0,\"codecId\":\"utf8\",\"codecVersion\":1,\"valueDigest\":null,\"leaseKey\":\"settings-lease\",\"leaseFence\":{}}}",
        serde_json::to_string(&owner_digest).expect("owner JSON"),
        serde_json::to_string(&lease_fence).expect("lease fence JSON"),
    );
    let leased_caller_fingerprint =
        sha256_digest(format!("prologue-atomic-commit-v1\0{leased_caller_frame}").as_bytes());
    let commit_clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("leased atomic clock");
    let leased_commit = invoke(
        &webview,
        "plugin:prologue-host|atomic_commit_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "kind": "settings",
                "id": "leased",
                "expectedRevision": 0,
                "value": null,
                "codecId": "utf8",
                "codecVersion": 1,
                "idempotencyKey": "atomic-recovery-lease",
                "inputFingerprint": leased_caller_fingerprint,
                "leaseKey": "settings-lease",
                "leaseFence": lease_fence,
                "clock": commit_clock.get("value").expect("commit clock value"),
            }
        }),
    )
    .expect("leased legacy atomic commit");
    assert_eq!(leased_commit.pointer("/value/revision"), Some(&json!(1)));
    assert_eq!(
        leased_commit.pointer("/value/leaseFence"),
        Some(&json!(lease_fence)),
    );
    let leased_inspection = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "kind": "settings",
                "id": "leased",
                "expectedRevision": 0,
                "codecId": "utf8",
                "codecVersion": 1,
                "valueDigest": null,
                "leaseKey": "settings-lease",
                "leaseFence": lease_fence,
                "idempotencyKey": "atomic-recovery-lease",
                "inputFingerprint": leased_caller_fingerprint,
            }
        }),
    )
    .expect("leased atomic inspection");
    assert_eq!(
        leased_inspection.pointer("/value/kind"),
        Some(&json!("committed")),
    );

    let schema = invoke(
        &webview,
        "plugin:prologue-host|schema_inspect_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "namespace": owner_digest,
                "currentVersion": 0,
                "targetVersion": 1,
                "stepIds": ["runtime-schema.compat-epoch:0-1"],
                "idempotencyKey": "schema-recovery",
            }
        }),
    )
    .expect("schema recovery inspect");
    assert_eq!(schema.pointer("/value/kind"), Some(&json!("absent")));
    let schema_legacy = invoke(
        &webview,
        "plugin:prologue-host|schema_inspect_v1",
        json!({
            "schemaVersion": 1,
            "payload": { "owner": owner(), "namespace": owner_digest }
        }),
    )
    .expect("legacy schema inspect");
    assert_eq!(
        schema_legacy.pointer("/value/currentVersion"),
        Some(&json!(0))
    );

    let secure = invoke(
        &webview,
        "plugin:prologue-host|secure_destroy_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "ref": { "kind": "secure-content", "id": "secure:missing", "revision": 1 },
                "expectedRevision": 1,
                "idempotencyKey": "secure-recovery",
            }
        }),
    )
    .expect("secure recovery inspect");
    assert_eq!(secure.pointer("/value/kind"), Some(&json!("unknown")));

    app.state::<plugin_under_test::HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .execute(
                    "INSERT INTO secure_idempotency
                     (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
                     VALUES (?1, 'destroy', 'secure-ambiguous', ?2, X'00')",
                    [
                        owner_digest.as_str(),
                        "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    ],
                )
                .map(|_| ())
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("insert type-ambiguous secure receipt");
    let purge_uncertain = invoke(
        &webview,
        "plugin:prologue-host|secure_destroy_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "ref": { "kind": "secure-content", "id": "secure:ambiguous", "revision": 1 },
                "expectedRevision": 1,
                "idempotencyKey": "secure-ambiguous",
            }
        }),
    )
    .expect("secure ambiguous read error envelope");
    assert_eq!(envelope_code(&purge_uncertain), Some("PURGE_UNCERTAIN"));
    assert_eq!(
        purge_uncertain.pointer("/error/retry"),
        Some(&json!("never"))
    );
    assert_eq!(
        purge_uncertain.pointer("/error/recovery"),
        Some(&json!("reconcile_purge")),
    );

    app.state::<plugin_under_test::HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .execute_batch("DROP TABLE secure_idempotency")
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("remove secure inspection ledger");
    let unavailable = invoke(
        &webview,
        "plugin:prologue-host|secure_destroy_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner(),
                "ref": { "kind": "secure-content", "id": "secure:missing", "revision": 1 },
                "expectedRevision": 1,
                "idempotencyKey": "secure-recovery",
            }
        }),
    )
    .expect("secure operational read error envelope");
    assert_eq!(
        envelope_code(&unavailable),
        Some("SECURE_CONTENT_UNAVAILABLE")
    );
    assert_eq!(
        unavailable.pointer("/error/retry"),
        Some(&json!("after_capability_change")),
    );
    assert_eq!(
        unavailable.pointer("/error/recovery"),
        Some(&json!("upgrade_host"))
    );

    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(command_set().len(), 66);
}

#[test]
fn atomic_commit_wire_admission_is_canonical_and_zero_write() {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|atomic_commit_v1",
        "plugin:prologue-host|atomic_get_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("atomic admission plugin app");
    let webview = WebviewWindowBuilder::new(&app, "atomic-admission", Default::default())
        .build()
        .expect("atomic admission webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("atomic admission handshake");
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("attested owner")
        .to_owned();
    let owner_digest =
        plugin_under_test::test_owner_digest("com.prologue.plugin-contract", &owner_subject_id);
    let owner = json!({
        "appId": "com.prologue.plugin-contract",
        "ownerSubjectId": owner_subject_id,
    });
    let clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("atomic admission clock")
    .get("value")
    .expect("clock value")
    .clone();
    let baseline = |id: &str, key: &str| {
        json!({
            "owner": owner,
            "kind": "settings",
            "id": id,
            "expectedRevision": 0,
            "value": null,
            "codecId": "utf8",
            "codecVersion": 1,
            "idempotencyKey": key,
            "inputFingerprint": "pending",
            "clock": clock,
        })
    };
    let invoke_commit = |body: Value| {
        invoke(
            &webview,
            "plugin:prologue-host|atomic_commit_v1",
            json!({ "schemaVersion": 1, "payload": body }),
        )
        .expect("atomic commit envelope")
    };

    let mut invalid_cases = Vec::new();
    let mut push_case = |label: &str, mut body: Value, field: &str, value: Value| {
        body.as_object_mut()
            .expect("atomic body")
            .insert(field.to_owned(), value);
        complete_atomic_commit_fingerprint(&owner_digest, &mut body);
        invalid_cases.push((label.to_owned(), body));
    };
    push_case(
        "kind-uppercase",
        baseline("case-kind", "case-kind"),
        "kind",
        json!("Settings"),
    );
    push_case(
        "kind-non-ascii",
        baseline("case-kind-unicode", "case-kind-unicode"),
        "kind",
        json!("settïngs"),
    );
    push_case(
        "kind-separator",
        baseline("case-kind-separator", "case-kind-separator"),
        "kind",
        json!("settings..value"),
    );
    push_case(
        "kind-too-long",
        baseline("case-kind-long", "case-kind-long"),
        "kind",
        json!("a".repeat(129)),
    );
    push_case(
        "id-unsafe",
        baseline("case-id", "case-id"),
        "id",
        json!("bad/id"),
    );
    push_case(
        "id-too-long",
        baseline("case-id-long", "case-id-long"),
        "id",
        json!("i".repeat(257)),
    );
    push_case(
        "id-leading-punctuation",
        baseline("case-id-leading", "case-id-leading"),
        "id",
        json!(".case-id-leading"),
    );
    push_case(
        "codec-id-uppercase",
        baseline("case-codec", "case-codec"),
        "codecId",
        json!("UTF8"),
    );
    push_case(
        "codec-id-too-long",
        baseline("case-codec-long", "case-codec-long"),
        "codecId",
        json!("c".repeat(129)),
    );
    push_case(
        "codec-id-control",
        baseline("case-codec-control", "case-codec-control"),
        "codecId",
        json!("utf8\n"),
    );
    push_case(
        "codec-version-zero",
        baseline("case-codec-zero", "case-codec-zero"),
        "codecVersion",
        json!(0),
    );
    push_case(
        "codec-version-high",
        baseline("case-codec-high", "case-codec-high"),
        "codecVersion",
        json!(2_147_483_648_u64),
    );
    push_case(
        "expected-revision-high",
        baseline("case-revision-high", "case-revision-high"),
        "expectedRevision",
        json!(2_147_483_648_u64),
    );
    push_case(
        "idempotency-unsafe",
        baseline("case-idempotency", "case-idempotency"),
        "idempotencyKey",
        json!("bad/key"),
    );
    push_case(
        "idempotency-too-long",
        baseline("case-idempotency-long", "case-idempotency-long"),
        "idempotencyKey",
        json!("k".repeat(257)),
    );
    let mut invalid_lease = baseline("case-lease", "case-lease");
    invalid_lease
        .as_object_mut()
        .expect("atomic body")
        .insert("leaseKey".to_owned(), json!("bad/key"));
    invalid_lease
        .as_object_mut()
        .expect("atomic body")
        .insert("leaseFence".to_owned(), json!("1"));
    complete_atomic_commit_fingerprint(&owner_digest, &mut invalid_lease);
    invalid_cases.push(("lease-key-unsafe".to_owned(), invalid_lease));
    let mut half_lease = baseline("case-half-lease", "case-half-lease");
    half_lease
        .as_object_mut()
        .expect("atomic body")
        .insert("leaseKey".to_owned(), json!("lease-key"));
    invalid_cases.push(("lease-pair-half".to_owned(), half_lease));
    let mut oversized = baseline("case-value", "case-value");
    oversized.as_object_mut().expect("atomic body").insert(
        "value".to_owned(),
        Value::String(STANDARD.encode(vec![7_u8; 1_048_577])),
    );
    complete_atomic_commit_fingerprint(&owner_digest, &mut oversized);
    invalid_cases.push(("value-too-large".to_owned(), oversized));
    let mut noncanonical_fingerprint = baseline("case-fingerprint", "case-fingerprint");
    noncanonical_fingerprint
        .as_object_mut()
        .expect("atomic body")
        .insert("inputFingerprint".to_owned(), json!("sha256:ABC"));
    invalid_cases.push((
        "fingerprint-noncanonical".to_owned(),
        noncanonical_fingerprint,
    ));
    let mut mismatched_fingerprint =
        baseline("case-fingerprint-mismatch", "case-fingerprint-mismatch");
    mismatched_fingerprint
        .as_object_mut()
        .expect("atomic body")
        .insert(
            "inputFingerprint".to_owned(),
            json!("sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
        );
    invalid_cases.push(("fingerprint-mismatch".to_owned(), mismatched_fingerprint));
    for reserved in [
        "permission-snapshot",
        "result-resource-head",
        "result-resource-use",
        "result-resource-refgate",
        "model-network-dispatch",
        "authorization-grant",
        "storage-txn-handle",
    ] {
        let id = format!("reserved-{reserved}");
        let key = format!("reserved-{reserved}");
        let mut body = baseline(&id, &key);
        body.as_object_mut()
            .expect("atomic body")
            .insert("kind".to_owned(), json!(reserved));
        complete_atomic_commit_fingerprint(&owner_digest, &mut body);
        invalid_cases.push((format!("reserved-{reserved}"), body));
    }

    for (label, mut invalid) in invalid_cases {
        *invalid
            .pointer_mut("/clock/clockFingerprint")
            .expect("clock fingerprint") = json!("clock:untrusted");
        let id = invalid
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| {
                id.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
                    && !id.contains('/')
                    && id.len() <= 256
            })
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| format!("corrected-id-{label}"));
        let key = invalid
            .get("idempotencyKey")
            .and_then(Value::as_str)
            .filter(|key| !key.contains('/') && key.len() <= 256)
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| format!("corrected-key-{label}"));
        let denied = invoke_commit(invalid);
        assert_eq!(
            envelope_code(&denied),
            Some("RUNTIME_OPTIONS_INVALID"),
            "{label}: {denied}",
        );
        let mut corrected = baseline(&id, &key);
        complete_atomic_commit_fingerprint(&owner_digest, &mut corrected);
        let accepted = invoke_commit(corrected);
        assert_eq!(
            accepted.pointer("/value/revision"),
            Some(&json!(1)),
            "{label}: invalid input must leave record and ledger untouched: {accepted}",
        );
    }

    let mut terminal = baseline("case-revision-terminal", "case-revision-terminal");
    terminal
        .as_object_mut()
        .expect("atomic body")
        .insert("expectedRevision".to_owned(), json!(2_147_483_647_u64));
    complete_atomic_commit_fingerprint(&owner_digest, &mut terminal);
    let terminal_conflict = invoke_commit(terminal);
    assert_eq!(envelope_code(&terminal_conflict), Some("REVISION_CONFLICT"));
    assert_eq!(
        terminal_conflict.pointer("/error/currentRevision"),
        Some(&json!(0))
    );
    let mut corrected_terminal = baseline("case-revision-terminal", "case-revision-terminal");
    complete_atomic_commit_fingerprint(&owner_digest, &mut corrected_terminal);
    assert_eq!(
        invoke_commit(corrected_terminal).pointer("/value/revision"),
        Some(&json!(1)),
        "MAX against a lower current revision must not retain a record or ledger row",
    );

    let mut zero_byte_live = baseline("case-zero-byte-live", "case-zero-byte-live");
    zero_byte_live
        .as_object_mut()
        .expect("atomic body")
        .insert("value".to_owned(), json!(""));
    complete_atomic_commit_fingerprint(&owner_digest, &mut zero_byte_live);
    assert_eq!(
        invoke_commit(zero_byte_live).pointer("/value/revision"),
        Some(&json!(1)),
    );

    let boundary_kind = "a".repeat(128);
    let boundary_id = "i".repeat(256);
    let boundary_codec = "c".repeat(128);
    let boundary_key = "k".repeat(256);
    let boundary_bytes = vec![5_u8; 1_048_576];
    let boundary_digest = sha256_digest(&boundary_bytes);
    let mut boundary = json!({
        "owner": owner,
        "kind": boundary_kind,
        "id": boundary_id,
        "expectedRevision": 0,
        "value": STANDARD.encode(&boundary_bytes),
        "codecId": boundary_codec,
        "codecVersion": 2_147_483_647_u64,
        "idempotencyKey": boundary_key,
        "inputFingerprint": "pending",
        "clock": clock,
    });
    complete_atomic_commit_fingerprint(&owner_digest, &mut boundary);
    let boundary_fingerprint = boundary
        .get("inputFingerprint")
        .and_then(Value::as_str)
        .expect("boundary fingerprint")
        .to_owned();
    let first = invoke_commit(boundary.clone());
    assert_eq!(first.pointer("/value/revision"), Some(&json!(1)));
    assert_eq!(invoke_commit(boundary.clone()), first);

    let mut delete = baseline(
        boundary
            .get("id")
            .and_then(Value::as_str)
            .expect("boundary id"),
        "boundary-delete",
    );
    {
        let delete = delete.as_object_mut().expect("delete body");
        delete.insert(
            "kind".to_owned(),
            boundary.get("kind").expect("kind").clone(),
        );
        delete.insert(
            "codecId".to_owned(),
            boundary.get("codecId").expect("codec").clone(),
        );
        delete.insert("codecVersion".to_owned(), json!(2_147_483_647_u64));
        delete.insert("expectedRevision".to_owned(), json!(1));
    }
    complete_atomic_commit_fingerprint(&owner_digest, &mut delete);
    let deleted = invoke_commit(delete);
    assert_eq!(deleted.pointer("/value/revision"), Some(&json!(2)));

    let inspected = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": owner,
                "kind": boundary.get("kind").expect("kind"),
                "id": boundary.get("id").expect("id"),
                "expectedRevision": 0,
                "codecId": boundary.get("codecId").expect("codec"),
                "codecVersion": 2_147_483_647_u64,
                "valueDigest": boundary_digest,
                "idempotencyKey": boundary.get("idempotencyKey").expect("key"),
                "inputFingerprint": boundary_fingerprint,
            }
        }),
    )
    .expect("boundary inspection");
    assert_eq!(inspected.pointer("/value/kind"), Some(&json!("committed")));
}

#[test]
fn acl_has_no_core_or_wildcard_escape() {
    let default_toml = include_str!("../permissions/default.toml");
    for forbidden in [
        "core:", "path", "network", "process", "shell", "window", "global", "*", "deny-",
    ] {
        assert!(
            !default_toml.contains(forbidden),
            "forbidden permission fragment: {forbidden}"
        );
    }
}

#[test]
fn owner_digest_and_aad_bytes_match_the_js_identity_contract() {
    let owner_digest =
        plugin_under_test::test_owner_digest("com.prologue.sample", "owner:alice-01");
    assert_eq!(
        owner_digest, "sha256:4888afd91da6d9ff173aee9aefc40120c5454e99e8717a136c791cb6f43effd9",
        "matches packages/sdk/src/kernel/identity.ts and FX-ITEM-02-002",
    );
    let content = plugin_under_test::test_content_aad_bytes(
        &owner_digest,
        "secure:literal-aad",
        1,
        "session:literal-aad",
    );
    let expected_content = b"prologue-secure-content-aad-v1\0{\"ownerDigest\":\"sha256:4888afd91da6d9ff173aee9aefc40120c5454e99e8717a136c791cb6f43effd9\",\"refKind\":\"secure-content\",\"refId\":\"secure:literal-aad\",\"refRevision\":1,\"aad\":\"session:literal-aad\"}";
    assert_eq!(content, expected_content);
    assert_eq!(
        sha256_digest(&content),
        "sha256:08a52f3fcef6fb8aa0450a2c8f7f9bf0cd105217f1577c902790a6f33aa99600",
    );
    let wrapped = plugin_under_test::test_wrapped_key_aad_bytes(
        &owner_digest,
        "secure:literal-aad",
        1,
        "session:literal-aad",
    );
    let expected_wrapped = b"prologue-secure-content-wrapped-key-aad-v1\0{\"ownerDigest\":\"sha256:4888afd91da6d9ff173aee9aefc40120c5454e99e8717a136c791cb6f43effd9\",\"refKind\":\"secure-content\",\"refId\":\"secure:literal-aad\",\"refRevision\":1,\"cipherFormat\":\"aes-256-gcm@1\",\"aad\":\"session:literal-aad\"}";
    assert_eq!(wrapped, expected_wrapped);
    assert_eq!(
        sha256_digest(&wrapped),
        "sha256:5b30cf46a9e97cca33bf410c73cdb6d7714463806f62e08ea19c29fb50beff4b",
    );
}

#[test]
fn mock_runtime_loads_the_generated_default_permission() {
    let unique = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("clock")
        .as_nanos();
    let database = std::env::temp_dir().join(format!(
        "prologue-plugin-contract-item04-{}-{unique}.sqlite3",
        std::process::id()
    ));
    let mut context = tauri::test::mock_context(tauri::test::noop_assets());
    for command in FULL_COMMAND_IDS {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = tauri::test::mock_builder()
        .plugin(plugin_under_test::init_item04_result_resource_for_test(
            database.clone(),
            format!("com.prologue.test.plugin-contract.{unique}"),
            false,
        ))
        .build(context)
        .expect("mock app installs production plugin surface");
    drop(app);
    let _ = std::fs::remove_file(&database);
    let _ = std::fs::remove_file(format!("{}-wal", database.display()));
    let _ = std::fs::remove_file(format!("{}-shm", database.display()));
}

#[test]
fn mock_plugin_invokes_typed_handlers_denies_missing_acl_and_recovers_without_key_effect() {
    let allowed = [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|journal_append_v1",
        "plugin:prologue-host|secure_provision_key_scope_v1",
    ];
    let mut context = mock_context(noop_assets());
    for command in allowed {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("synthetic plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("mock webview");

    let denied = invoke(
        &webview,
        "plugin:prologue-host|atomic_get_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    );
    assert!(
        denied.is_err(),
        "missing ACL command must be rejected before the handler"
    );
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        0
    );

    let malformed = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        json!({ "schemaVersion": 1, "payload": { "unexpected": true } }),
    )
    .expect("typed error envelope");
    assert_eq!(envelope_code(&malformed), Some("HOST_RESPONSE_INVALID"));
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        0
    );

    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("handshake invoke");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned()))
    );
    let host_instance_id = handshake
        .pointer("/value/manifest/hostInstanceId")
        .and_then(Value::as_str)
        .expect("host instance");
    let platform = handshake
        .pointer("/value/manifest/platform")
        .and_then(Value::as_str)
        .expect("platform");
    let attestation_ref = handshake
        .pointer("/value/manifest/attestationRef")
        .and_then(Value::as_str)
        .expect("attestation");
    let manifest_digest = handshake
        .pointer("/value/manifest/manifestDigest")
        .and_then(Value::as_str)
        .expect("manifest digest");
    assert_eq!(
        manifest_digest,
        canonical_host_manifest_digest(host_instance_id, platform, attestation_ref, 0)
    );
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("attested owner")
        .to_owned();
    let proof_ref = handshake
        .pointer("/value/identityProof/proofRef")
        .and_then(Value::as_str)
        .expect("Keychain-held attestation proof");
    assert!(proof_ref.starts_with("proof:") && proof_ref.len() == "proof:".len() + 43);
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        2
    );

    let clock = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("clock invoke");
    assert_eq!(clock.get("status"), Some(&Value::String("ok".to_owned())));
    let clock_value = clock.get("value").expect("clock value").clone();

    let identity = json!({
        "idempotencyKey": "journal-command-1",
        "inputFingerprint": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    });
    let journal_append_payload = json!({
        "schemaVersion": 1,
        "payload": {
            "mode": "append",
            "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": owner_subject_id },
            "streamKey": "events",
            "expectedPhysicalOffset": "0",
            "bytes": "AQI=",
            "identity": identity,
            "clock": clock_value
        }
    });
    let journal_receipt = invoke(
        &webview,
        "plugin:prologue-host|journal_append_v1",
        journal_append_payload.clone(),
    )
    .expect("journal append invoke");
    assert_eq!(
        journal_receipt
            .pointer("/value/physicalOffset")
            .and_then(Value::as_str),
        Some("0")
    );
    let journal_inspect = invoke(
        &webview,
        "plugin:prologue-host|journal_append_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": owner_subject_id },
                "streamKey": "events",
                "identity": identity
            }
        }),
    ).expect("journal inspect invoke");
    assert_eq!(
        journal_inspect
            .pointer("/value/kind")
            .and_then(Value::as_str),
        Some("committed")
    );
    assert_eq!(
        journal_inspect.pointer("/value/receipt"),
        journal_receipt.get("value")
    );
    let journal_replay = invoke(
        &webview,
        "plugin:prologue-host|journal_append_v1",
        journal_append_payload,
    )
    .expect("journal replay invoke");
    assert_eq!(journal_replay, journal_receipt);
    let wrong_journal_owner = invoke(
        &webview,
        "plugin:prologue-host|journal_append_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": "owner:wrong" },
                "streamKey": "events",
                "identity": identity
            }
        }),
    ).expect("journal owner mismatch envelope");
    assert_eq!(
        envelope_code(&wrong_journal_owner),
        Some("RUNTIME_IDENTITY_REJECTED")
    );
    let malformed_journal = invoke(
        &webview,
        "plugin:prologue-host|journal_append_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "mode": "inspect",
                "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": owner_subject_id },
                "streamKey": "events",
                "identity": identity,
                "unexpected": true
            }
        }),
    ).expect("malformed journal envelope");
    assert_eq!(
        envelope_code(&malformed_journal),
        Some("RUNTIME_OPTIONS_INVALID")
    );

    let wrong_owner = invoke(
        &webview,
        "plugin:prologue-host|secure_provision_key_scope_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": "owner:wrong" },
                "aad": "session:plugin-contract",
                "purpose": "session",
                "idempotencyKey": "scope-1"
            }
        }),
    ).expect("owner mismatch envelope");
    assert_eq!(
        envelope_code(&wrong_owner),
        Some("RUNTIME_IDENTITY_REJECTED")
    );
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        2
    );

    let provision_payload = json!({
        "schemaVersion": 1,
        "payload": {
            "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": owner_subject_id },
            "aad": "session:plugin-contract",
            "purpose": "session",
            "idempotencyKey": "scope-1"
        }
    });
    let provision = invoke(
        &webview,
        "plugin:prologue-host|secure_provision_key_scope_v1",
        provision_payload.clone(),
    )
    .expect("recovered provision");
    assert_eq!(
        provision.get("status"),
        Some(&Value::String("ok".to_owned()))
    );
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        3
    );
    let replay = invoke(
        &webview,
        "plugin:prologue-host|secure_provision_key_scope_v1",
        provision_payload,
    )
    .expect("same-input replay");
    assert_eq!(replay, provision);
    assert_eq!(
        plugin_under_test::test_synthetic_key_effect_count(app.handle()),
        3
    );
}

#[test]
fn schema_apply_uses_runtime_schema_lease_and_current_fence() {
    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
        "plugin:prologue-host|lease_acquire_v1",
        "plugin:prologue-host|schema_apply_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("schema plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "schema", Default::default())
        .build()
        .expect("schema webview");
    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&format!("{}Q", "A".repeat(42))),
    )
    .expect("schema handshake");
    let owner_subject_id = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("schema attested owner")
        .to_owned();
    let owner_namespace =
        plugin_under_test::test_owner_digest("com.prologue.plugin-contract", &owner_subject_id);
    let sampled = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("schema clock");
    let baseline = sampled.get("value").expect("clock value");
    let wall = baseline
        .get("wallTimeMs")
        .and_then(Value::as_u64)
        .expect("clock wall");
    let monotonic = baseline
        .get("monotonicMs")
        .and_then(Value::as_u64)
        .expect("clock monotonic");
    let clock_fingerprint = baseline
        .get("clockFingerprint")
        .and_then(Value::as_str)
        .expect("clock fingerprint");
    let clock = |delta: u64| {
        json!({
            "wallTimeMs": wall.checked_add(delta).expect("wall delta"),
            "monotonicMs": monotonic.checked_add(delta).expect("monotonic delta"),
            "clockFingerprint": clock_fingerprint,
        })
    };
    let owner = || {
        json!({
            "appId": "com.prologue.plugin-contract",
            "ownerSubjectId": owner_subject_id,
        })
    };
    let first_lease = invoke(
        &webview,
        "plugin:prologue-host|lease_acquire_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "key": "runtime-schema",
                "holder": "runtime-a",
                "ttlMs": 100,
                "clock": clock(0),
            }
        }),
    )
    .expect("first schema lease");
    let first_fence = first_lease
        .pointer("/value/fence")
        .and_then(Value::as_str)
        .expect("first fence")
        .to_owned();
    let apply_payload = |fence: &str, delta: u64, step_id: &str| {
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "namespace": owner_namespace,
                "currentVersion": 0,
                "targetVersion": 1,
                "stepIds": [step_id],
                "leaseFence": fence,
                "idempotencyKey": "runtime-schema-migration",
                "clock": clock(delta),
            }
        })
    };
    let first = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        apply_payload(&first_fence, 1, "runtime-schema.compat-epoch:0-1"),
    )
    .expect("first schema apply");
    assert_eq!(first.pointer("/value/currentVersion"), Some(&json!(1)));
    assert_eq!(first.pointer("/value/targetVersion"), Some(&json!(1)));
    assert_eq!(
        first.pointer("/value/stepReceipts/0/state"),
        Some(&json!("verified")),
    );
    let same_fence = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        apply_payload(&first_fence, 2, "runtime-schema.compat-epoch:0-1"),
    )
    .expect("same-fence replay");
    assert_eq!(same_fence, first);
    let mut conflict_payload = apply_payload("0", 0, "changed-step");
    *conflict_payload
        .pointer_mut("/payload/clock/clockFingerprint")
        .expect("conflict clock fingerprint") = json!("clock:noncurrent");
    let conflict = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        conflict_payload,
    )
    .expect("identity conflict envelope");
    assert_eq!(envelope_code(&conflict), Some("IDEMPOTENCY_CONFLICT"));
    let mut same_identity_clock_drift =
        apply_payload(&first_fence, 3, "runtime-schema.compat-epoch:0-1");
    *same_identity_clock_drift
        .pointer_mut("/payload/clock/clockFingerprint")
        .expect("same-identity clock fingerprint") = json!("clock:noncurrent");
    let clock_unsafe = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        same_identity_clock_drift,
    )
    .expect("clock drift envelope");
    assert_eq!(envelope_code(&clock_unsafe), Some("CLOCK_UNSAFE"));

    let takeover = invoke(
        &webview,
        "plugin:prologue-host|lease_acquire_v1",
        json!({
            "schemaVersion": 1,
            "payload": {
                "owner": owner(),
                "key": "runtime-schema",
                "holder": "runtime-b",
                "ttlMs": 100,
                "clock": clock(100),
            }
        }),
    )
    .expect("schema lease takeover");
    let second_fence = takeover
        .pointer("/value/fence")
        .and_then(Value::as_str)
        .expect("second fence")
        .to_owned();
    assert_ne!(second_fence, first_fence);
    let old_fence = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        apply_payload(&first_fence, 101, "runtime-schema.compat-epoch:0-1"),
    )
    .expect("old fence envelope");
    assert_eq!(envelope_code(&old_fence), Some("MIGRATION_LEASE_LOST"));
    assert_eq!(old_fence.pointer("/error/retry"), Some(&json!("never")));
    assert_eq!(
        old_fence.pointer("/error/recovery"),
        Some(&json!("retry_with_current_state")),
    );
    let higher_fence = invoke(
        &webview,
        "plugin:prologue-host|schema_apply_v1",
        apply_payload(&second_fence, 102, "runtime-schema.compat-epoch:0-1"),
    )
    .expect("higher-fence replay");
    assert_eq!(higher_fence, first);

    let source = include_str!("../src/lib.rs");
    let fingerprint_start = source
        .find("fn schema_apply_server_fingerprint(")
        .expect("shared schema fingerprint source");
    let fingerprint_end = source[fingerprint_start..]
        .find("fn secure_destroy_server_fingerprint(")
        .map(|offset| fingerprint_start + offset)
        .expect("shared schema fingerprint boundary");
    let fingerprint_source = &source[fingerprint_start..fingerprint_end];
    let apply_handler_start = source
        .find("fn handle_schema_apply(state")
        .expect("schema apply handler source");
    let apply_handler_end = source[apply_handler_start..]
        .find("let receipt = schema::apply")
        .map(|offset| apply_handler_start + offset)
        .expect("schema apply source");
    assert!(
        source[apply_handler_start..apply_handler_end].contains("schema_apply_server_fingerprint("),
        "mutation must use the shared schema fingerprint owner",
    );
    for field in [
        "ownerDigest",
        "namespace",
        "currentVersion",
        "targetVersion",
        "stepIds",
    ] {
        assert!(
            fingerprint_source.contains(field),
            "fingerprint must bind {field}"
        );
    }
    assert!(!fingerprint_source.contains("leaseFence"));
    assert!(source.contains("lease_key: \"runtime-schema\""));
}

#[test]
fn explicit_root_acl_reaches_typed_handler_and_rejects_unattested_authority_without_picker() {
    let mut denied_context = mock_context(noop_assets());
    denied_context.runtime_authority_mut().__allow_command(
        "plugin:prologue-host|handshake_v1".to_owned(),
        Default::default(),
    );
    let denied_app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(denied_context)
        .expect("denied root app");
    let denied_webview = WebviewWindowBuilder::new(&denied_app, "denied-root", Default::default())
        .build()
        .expect("denied root webview");
    assert!(invoke(
        &denied_webview,
        "plugin:prologue-host|root_inspect_v1",
        json!({ "schemaVersion": 1, "payload": {} })
    )
    .is_err());

    let mut allowed_context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|root_inspect_v1",
    ] {
        allowed_context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let allowed_app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(allowed_context)
        .expect("allowed root app");
    let allowed_webview =
        WebviewWindowBuilder::new(&allowed_app, "allowed-root", Default::default())
            .build()
            .expect("allowed root webview");
    let second_webview =
        WebviewWindowBuilder::new(&allowed_app, "allowed-root-second", Default::default())
            .build()
            .expect("second allowed root webview");
    let first_handshake = invoke(
        &allowed_webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&format!("{}Q", "A".repeat(42))),
    )
    .expect("first accepted session");
    let second_handshake = invoke(
        &second_webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&format!("{}g", "A".repeat(42))),
    )
    .expect("second accepted session");
    let first_runtime = first_handshake
        .pointer("/value/identityProof/runtimeInstanceId")
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("first runtime from {first_handshake}"));
    let second_runtime = second_handshake
        .pointer("/value/identityProof/runtimeInstanceId")
        .and_then(Value::as_str)
        .expect("second runtime");
    let owner_subject = first_handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .expect("attested owner");
    assert_ne!(first_runtime, second_runtime);
    let root_payload = |runtime_instance_id: &str| {
        json!({
            "schemaVersion": 1,
            "payload": {
                "authority": {
                    "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": owner_subject },
                    "runtimeInstanceId": runtime_instance_id
                },
                "input": { "schemaVersion": 1, "rootRef": { "kind": "authorized-root", "id": "root:unknown", "revision": 1 } }
            }
        })
    };
    let first_own = invoke(
        &allowed_webview,
        "plugin:prologue-host|root_inspect_v1",
        root_payload(first_runtime),
    )
    .expect("first session uses its transport binding");
    assert_eq!(
        first_own.pointer("/value/kind"),
        Some(&json!("reauthorization-required"))
    );
    let cross_use = invoke(
        &allowed_webview,
        "plugin:prologue-host|root_inspect_v1",
        root_payload(second_runtime),
    )
    .expect("cross-session attempt has typed error envelope");
    assert_eq!(envelope_code(&cross_use), Some("ROOT_GRANT_REQUIRED"));
    let second_own = invoke(
        &second_webview,
        "plugin:prologue-host|root_inspect_v1",
        root_payload(second_runtime),
    )
    .expect("second session uses its transport binding");
    assert_eq!(
        second_own.pointer("/value/kind"),
        Some(&json!("reauthorization-required"))
    );
    let reverse_cross_use = invoke(
        &second_webview,
        "plugin:prologue-host|root_inspect_v1",
        root_payload(first_runtime),
    )
    .expect("reverse cross-session attempt has typed error envelope");
    assert_eq!(
        envelope_code(&reverse_cross_use),
        Some("ROOT_GRANT_REQUIRED")
    );
    let response = invoke(&allowed_webview, "plugin:prologue-host|root_inspect_v1", json!({
        "schemaVersion": 1,
        "payload": {
            "authority": {
                "owner": { "appId": "com.prologue.plugin-contract", "ownerSubjectId": "owner:not-attested" },
                "runtimeInstanceId": "runtime:not-attested"
            },
            "input": { "schemaVersion": 1, "rootRef": { "kind": "authorized-root", "id": "root:unknown", "revision": 1 } }
        }
    })).expect("typed root error envelope");
    assert_eq!(envelope_code(&response), Some("ROOT_GRANT_REQUIRED"));
}
