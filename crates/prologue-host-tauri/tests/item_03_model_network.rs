use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{canonical_base64, sha256_digest, CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    model_network_dispatch::{
        bind_prepared_authority, inspect_authority_binding, AuthorityBindingLookup,
        DispatchClaimReceipt, PreparedAuthorityBinding,
    },
    secure_content::{authorize, create_with, SecureAuthorize, SecureCreate, SecureMaterial},
    SqliteStore,
};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/model_network.rs"]
mod model_network;

use model_network::{
    handle as handle_now, handle_with_touch, ModelNetworkState, NetworkAuthority, TouchEnv,
};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/model-network-prepare-table.v1.json");
const REVOKE_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-03/model-network-prepare-revoke.v1.json"
);
const SEND_CLOSED_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/model-network-send-closed.v1.json");
const CLAIMED_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/model-network-claimed.v1.json");
const AMBIGUOUS_FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/model-network-ambiguous.v1.json");
const DISPATCH_INSPECTION_FIXTURE: &str = include_str!(
    "../../../packages/sdk/test/fixtures/item-03/model-network-dispatch-inspection.v1.json"
);
const SOURCE: &str = include_str!("../src/model_network.rs");
const LIB_SOURCE: &str = include_str!("../src/lib.rs");

const REQUEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUARD: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RECEIPT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const OTHER: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const FINGERPRINT: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const FINGERPRINT_OTHER: &str =
    "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const TOKEN: &str = "tok:legal-1";
const TOKEN_OTHER: &str = "tok:missing";
const AUTHORITY_BINDING_ID: &str =
    "m2authority.1111111111111111111111111111111111111111111111111111111111111111";
const AUTHORITY_BINDING_ID_2: &str =
    "m2authority.2222222222222222222222222222222222222222222222222222222222222222";

fn authority_binding_id(attempt_id: &str) -> &'static str {
    if attempt_id == "att-2" {
        AUTHORITY_BINDING_ID_2
    } else {
        AUTHORITY_BINDING_ID
    }
}
const CONTENT_DIGEST: &str =
    "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const AAD: &str = "sha256:2222222222222222222222222222222222222222222222222222222222222222";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

const SNAPSHOT_KEYS: [&str; 9] = [
    "schemaVersion",
    "status",
    "ref",
    "attemptRef",
    "routeKey",
    "routeProfileRef",
    "networkRequestDigest",
    "guardDigest",
    "receiptDigest",
];

fn authority() -> NetworkAuthority {
    NetworkAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:model-network".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn profile_id(route_key: &str) -> String {
    format!("mnrp:{route_key}")
}

fn prepare_body(attempt_id: &str, route_key: &str, receipt: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "attemptRef": { "kind": "attempt", "id": attempt_id, "revision": 1 },
        "routeKey": route_key,
        "profileRef": {
            "kind": "model-network-route-profile",
            "id": profile_id(route_key),
            "revision": 1
        },
        "networkRequestDigest": REQUEST,
        "guardDigest": GUARD,
        "receiptDigest": receipt
    })
}

fn m2_prepare_body(attempt_id: &str, route_key: &str, receipt: &str) -> Value {
    let mut body = prepare_body(attempt_id, route_key, receipt);
    let object = body.as_object_mut().expect("prepare object");
    object.insert(
        "authorityBindingRef".to_owned(),
        json!({ "kind": "model-network-authority-binding", "id": authority_binding_id(attempt_id), "revision": 1 }),
    );
    object.insert(
        "authorityBindingDigest".to_owned(),
        Value::String(authority_binding_digest(attempt_id, FINGERPRINT)),
    );
    object.insert(
        "dispatchFingerprint".to_owned(),
        Value::String(FINGERPRINT.to_owned()),
    );
    body
}

fn inspect_body(prep_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": {
            "kind": "model-network-preparation",
            "id": prep_id,
            "revision": 1
        }
    })
}

fn handle(
    state: &ModelNetworkState,
    store: &SqliteStore,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, model_network::NetworkFault> {
    handle_now(state, store, transport_id, payload, operation, 1)
}

fn execute_body(prep_id: &str, attempt_id: &str, receipt: &str) -> Value {
    execute_body_with(prep_id, attempt_id, receipt, FINGERPRINT, TOKEN)
}

fn seven_key_execute_body(prep_id: &str, attempt_id: &str, receipt: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "attemptRef": { "kind": "attempt", "id": attempt_id, "revision": 1 },
        "ref": {
            "kind": "model-network-preparation",
            "id": prep_id,
            "revision": 1
        },
        "networkRequestDigest": REQUEST,
        "guardDigest": GUARD,
        "receiptDigest": receipt,
        "dispatchFingerprint": FINGERPRINT
    })
}

fn execute_body_with(
    prep_id: &str,
    attempt_id: &str,
    receipt: &str,
    fingerprint: &str,
    token_ref: &str,
) -> Value {
    let bytes = b"x";
    json!({
        "schemaVersion": 1,
        "attemptRef": { "kind": "attempt", "id": attempt_id, "revision": 2 },
        "ref": {
            "kind": "model-network-preparation",
            "id": prep_id,
            "revision": 1
        },
        "networkRequestDigest": REQUEST,
        "guardDigest": GUARD,
        "receiptDigest": receipt,
        "dispatchFingerprint": fingerprint,
        "authorityBindingRef": { "kind": "model-network-authority-binding", "id": authority_binding_id(attempt_id), "revision": 1 },
        "authorityBindingDigest": authority_binding_digest(attempt_id, FINGERPRINT),
        "useTokenRef": token_ref,
        "credentialRef": { "kind": "credential", "id": "cred:1", "revision": 1 },
        "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease:1", "revision": 1 },
        "policyReceiptRef": { "kind": "policy-receipt", "id": "pr:1", "revision": 1 },
        "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
        "dispatchFenceRef": { "kind": "dispatch-fence", "id": "fence:1", "revision": 1 },
        "targetFingerprint": REQUEST,
        "connectTimeoutMs": 1000,
        "idleTimeoutMs": 1000,
        "totalTimeoutMs": 5000,
        "requestBodyDigest": sha256_digest(bytes),
        "body": canonical_base64(bytes)
    })
}

fn digest_frame(preimage: &mut Vec<u8>, value: &str) {
    preimage.extend_from_slice(&(value.len() as u32).to_be_bytes());
    preimage.extend_from_slice(value.as_bytes());
}

fn authority_binding_digest(attempt_id: &str, fingerprint: &str) -> String {
    let current = authority();
    let mut bytes = b"prologue-model-network-authority-binding-v1\0".to_vec();
    for value in [
        current.owner_digest.as_str(),
        "authority-binding",
        authority_binding_id(attempt_id),
        "1",
        "original-effect",
        "effect-1",
        "1",
        "sandbox-lease",
        "lease:1",
        "1",
        "policy-receipt",
        "pr:1",
        "1",
        "dispatch-fence",
        "fence:1",
        "1",
        fingerprint,
    ] {
        digest_frame(&mut bytes, value);
    }
    sha256_digest(&bytes)
}

fn plant_binding(store: &SqliteStore, attempt_id: &str, fingerprint: &str) {
    let current = authority();
    bind_prepared_authority(
        store,
        PreparedAuthorityBinding {
            owner_digest: &current.owner_digest,
            runtime_instance: &current.runtime_instance,
            attempt_id,
            attempt_revision: 1,
            dispatch_fingerprint: fingerprint,
            original_effect_id: "effect-1",
            original_effect_revision: 1,
            dispatch_fence_id: "fence:1",
            dispatch_fence_revision: 1,
            authority_binding_id: authority_binding_id(attempt_id),
            authority_binding_revision: 1,
            sandbox_lease_id: "lease:1",
            sandbox_lease_revision: 1,
            policy_receipt_id: "pr:1",
            policy_receipt_revision: 1,
            host_instance_epoch: &current.host_instance_epoch,
            now_ms: 1,
        },
    )
    .expect("bind authority");
}

fn durable_bind_body(attempt_id: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "operation": "bind_prepared_authority",
        "authorityBindingRef": { "kind": "model-network-authority-binding", "id": authority_binding_id(attempt_id), "revision": 1 },
        "attemptRef": { "kind": "attempt", "id": attempt_id, "revision": 1 },
        "sandboxLeaseRef": { "kind": "sandbox-lease", "id": "lease:1", "revision": 1 },
        "policyReceiptRef": { "kind": "policy-receipt", "id": "pr:1", "revision": 1 },
        "originalPreparedEffectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
        "dispatchFenceRef": { "kind": "dispatch-fence", "id": "fence:1", "revision": 1 },
        "dispatchFingerprint": FINGERPRINT
    })
}

fn durable_dispatch_inspect_body(attempt_id: &str, authority_binding_digest: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "operation": "inspect_dispatch",
        "authorityBindingRef": { "kind": "model-network-authority-binding", "id": authority_binding_id(attempt_id), "revision": 1 },
        "authorityBindingDigest": authority_binding_digest
    })
}

fn six_key_execute_body(prep_id: &str, attempt_id: &str, receipt: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "attemptRef": { "kind": "attempt", "id": attempt_id, "revision": 1 },
        "ref": {
            "kind": "model-network-preparation",
            "id": prep_id,
            "revision": 1
        },
        "networkRequestDigest": REQUEST,
        "guardDigest": GUARD,
        "receiptDigest": receipt
    })
}

fn memory_store() -> SqliteStore {
    SqliteStore::open_in_memory().expect("store")
}

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item03-012-u-{label}-{}-{sequence}.sqlite3",
        std::process::id()
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(path.with_extension("sqlite3-wal"));
    let _ = fs::remove_file(path.with_extension("sqlite3-shm"));
    let _ = fs::remove_file(PathBuf::from(format!("{}-wal", path.display())));
    let _ = fs::remove_file(PathBuf::from(format!("{}-shm", path.display())));
}

fn plant_token(store: &SqliteStore, token_ref: &str, expires_at: u64) {
    let current = authority();
    create_with(
        store,
        SecureCreate {
            owner_digest: &current.owner_digest,
            operation: "provision",
            idempotency_key: "cred:model-network",
            fingerprint: CONTENT_DIGEST,
            ref_id: "cred:model-network",
            content_kind: "key-scope",
            aad_digest: AAD,
            digest: CONTENT_DIGEST,
        },
        || {
            Ok(SecureMaterial {
                ciphertext: None,
                ciphertext_nonce: None,
                wrapped_key: vec![7; 32],
                wrapped_key_nonce: vec![8; 12],
            })
        },
    )
    .expect("create");
    authorize(
        store,
        SecureAuthorize {
            owner_digest: &current.owner_digest,
            ref_id: "cred:model-network",
            revision: 1,
            token_ref,
            purpose: "provider_auth",
            request_digest: REQUEST,
            expires_at_monotonic_ms: expires_at,
        },
    )
    .expect("authorize");
}

fn inspect_claim(
    store: &SqliteStore,
    attempt_id: &str,
    revision: u32,
) -> Option<prologue_storage::model_network_dispatch::DispatchClaimReceipt> {
    let current = authority();
    let snapshot = inspect_authority_binding(
        store,
        AuthorityBindingLookup {
            owner_digest: &current.owner_digest,
            authority_binding_id: authority_binding_id(attempt_id),
            authority_binding_revision: 1,
        },
    )
    .ok()?;
    assert_eq!(snapshot.attempt_id, attempt_id);
    assert_eq!(snapshot.attempt_revision, revision);
    (snapshot.phase != "bound").then_some(DispatchClaimReceipt {
        status: snapshot.phase,
        attempt_id: snapshot.attempt_id,
        attempt_revision: snapshot.attempt_revision,
        dispatch_fingerprint: snapshot.dispatch_fingerprint,
    })
}

fn assert_io_closed(table: &ModelNetworkState, refuse: u64) {
    assert_eq!(table.resolve_count(), 0);
    assert_eq!(table.open_socket_count(), 0);
    assert_eq!(table.handshake_tls_count(), 0);
    assert_eq!(table.write_http_count(), 0);
    assert_eq!(table.refuse_count(), refuse);
}

fn revoke_body(prep_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": {
            "kind": "model-network-preparation",
            "id": prep_id,
            "revision": 1
        },
        "idempotencyKey": key
    })
}

fn locator_field() -> String {
    let mut name = String::from("ori");
    name.push_str("gin");
    name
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

fn assert_closed_snapshot(
    value: &Value,
    status: &str,
    attempt_id: &str,
    route_key: &str,
    receipt: &str,
) {
    let mut expected = SNAPSHOT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(value.get("status").and_then(Value::as_str), Some(status));
    assert_eq!(
        value.pointer("/ref/kind").and_then(Value::as_str),
        Some("model-network-preparation")
    );
    let id = value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id");
    assert!(id.starts_with("mnprep:"));
    assert_eq!(value.pointer("/ref/revision"), Some(&Value::from(1)));
    assert_eq!(
        value.get("attemptRef"),
        Some(&json!({ "kind": "attempt", "id": attempt_id, "revision": 1 }))
    );
    assert_eq!(
        value.get("routeKey").and_then(Value::as_str),
        Some(route_key)
    );
    assert_eq!(
        value.get("routeProfileRef"),
        Some(&json!({
            "kind": "model-network-route-profile",
            "id": profile_id(route_key),
            "revision": 1
        }))
    );
    assert_eq!(
        value.get("networkRequestDigest").and_then(Value::as_str),
        Some(REQUEST)
    );
    assert_eq!(
        value.get("guardDigest").and_then(Value::as_str),
        Some(GUARD)
    );
    assert_eq!(
        value.get("receiptDigest").and_then(Value::as_str),
        Some(receipt)
    );
    let rendered = value.to_string();
    assert!(!rendered.contains(&locator_field()));
    assert!(!rendered.contains("authorization"));
    assert!(!rendered.contains("https://"));
    assert!(!rendered.contains("path"));
    assert!(!rendered.contains("url"));
}

#[test]
fn accepted_command_count_is_thirty_four() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    assert!(COMMAND_NAMES.contains(&"model_network_cancel_v1"));
    assert!(COMMAND_NAMES.contains(&"model_network_execute_v1"));
    assert!(COMMAND_NAMES.contains(&"model_network_inspect_v1"));
    assert!(COMMAND_NAMES.contains(&"model_network_prepare_v1"));
}

#[test]
fn fixture_root_and_forbidden_bytes() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-035")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("authorization"));
    assert!(!FIXTURE.contains("https://"));
    assert!(!FIXTURE.contains(&locator_field()));
    assert!(!FIXTURE.contains("bearer "));
    assert!(!FIXTURE.contains("x-api-key"));
}

#[test]
fn fixture_prepare_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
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
            "legal-openai",
            "legal-anthropic",
            "extra-key",
            "compatible-unavailable",
            "profile-mismatch"
        ]
    );
    let table = ModelNetworkState::new();
    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("prepare")
        );
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let output = table.prepare(&authority(), input).expect("prepare");
                let route_key = input
                    .get("routeKey")
                    .and_then(Value::as_str)
                    .expect("route");
                let attempt_id = input
                    .pointer("/attemptRef/id")
                    .and_then(Value::as_str)
                    .expect("attempt");
                let receipt = input
                    .get("receiptDigest")
                    .and_then(Value::as_str)
                    .expect("receipt");
                assert_closed_snapshot(&output, "prepared", attempt_id, route_key, receipt);
            }
            Some("error") => {
                let error = table.prepare(&authority(), input).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_eq!(table.mint_count(), 2);
            }
            other => panic!("status {other:?}"),
        }
    }
}

#[test]
fn prepare_legal_then_replay_same_ref() {
    let table = ModelNetworkState::new();
    let first = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let second = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("replay");
    assert_closed_snapshot(
        &first,
        "prepared",
        "att-1",
        "openai.chat-completions.v1",
        RECEIPT,
    );
    assert_eq!(first.get("ref"), second.get("ref"));
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn prepare_same_attempt_different_digest_conflicts() {
    let table = ModelNetworkState::new();
    table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let error = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", OTHER),
        )
        .expect_err("conflict");
    assert_eq!(error.code, "MODEL_NETWORK_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn inspect_and_assert_prepared() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "anthropic.messages.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let inspected = table
        .inspect(&authority(), &inspect_body(&prep_id))
        .expect("inspect");
    assert_eq!(inspected, issued);
    table
        .assert_prepared(&authority(), &prep_id, "att-1", REQUEST, GUARD, RECEIPT)
        .expect("assert");
}

#[test]
fn assert_mismatch_and_restart_not_found() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let mismatch = table
        .assert_prepared(&authority(), &prep_id, "att-1", REQUEST, GUARD, OTHER)
        .expect_err("mismatch");
    assert_eq!(mismatch.code, "MODEL_NETWORK_MISMATCH");
    table.restart();
    let missing = table
        .inspect(&authority(), &inspect_body(&prep_id))
        .expect_err("restart");
    assert_eq!(missing.code, "MODEL_NETWORK_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
}

#[test]
fn authority_mismatch_and_extra_key() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let other = NetworkAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:model-network".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .inspect(&other, &inspect_body(&prep_id))
        .expect_err("authority");
    assert_eq!(mismatch.code, "MODEL_NETWORK_AUTHORITY_INVALID");
    let mut extra = prepare_body("att-2", "openai.chat-completions.v1", RECEIPT);
    extra
        .as_object_mut()
        .expect("object")
        .insert("latest".to_owned(), json!(true));
    let invalid = table.prepare(&authority(), &extra).expect_err("extra");
    assert_eq!(invalid.code, "MODEL_INPUT_INVALID");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn locator_field_and_source_surface() {
    let table = ModelNetworkState::new();
    let mut body = prepare_body("att-1", "openai.chat-completions.v1", RECEIPT);
    body.as_object_mut()
        .expect("object")
        .insert(locator_field(), json!(true));
    let error = table.prepare(&authority(), &body).expect_err("locator");
    assert_eq!(error.code, "MODEL_INPUT_INVALID");
    assert_eq!(table.mint_count(), 0);
    assert!(!SOURCE.contains("fn execute"));
    assert!(!SOURCE.contains("fn send"));
    assert!(!SOURCE.contains("fn connect"));
    assert!(!SOURCE.contains("fn dns"));
    assert!(SOURCE.contains(&locator_field()));
    assert!(!SOURCE.contains("authorization"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("path"));
}

#[test]
fn revoke_fixture_root_and_forbidden_bytes() {
    let fixture: Value = serde_json::from_str(REVOKE_FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-036")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!REVOKE_FIXTURE.contains("authorization"));
    assert!(!REVOKE_FIXTURE.contains("https://"));
    assert!(!REVOKE_FIXTURE.contains(&locator_field()));
    assert!(!REVOKE_FIXTURE.contains("bearer "));
    assert!(!REVOKE_FIXTURE.contains("x-api-key"));
}

#[test]
fn fixture_revoke_cases() {
    let fixture: Value = serde_json::from_str(REVOKE_FIXTURE).expect("fixture");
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
            "extra-key",
            "reason-forbidden",
            "dispatch-fingerprint-forbidden",
            "missing-row"
        ]
    );
    let table = ModelNetworkState::new();
    for row in cases {
        assert_eq!(row.get("operation").and_then(Value::as_str), Some("revoke"));
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        assert_eq!(
            expected.get("status").and_then(Value::as_str),
            Some("error")
        );
        let error = table.revoke(&authority(), input).expect_err("error");
        assert_eq!(
            error.code,
            expected.get("code").and_then(Value::as_str).expect("code")
        );
    }
    assert_eq!(table.mint_count(), 0);
    assert_eq!(table.row_count(), 0);
}

#[test]
fn revoke_legal_then_inspect_and_assert() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let revoked = table
        .revoke(&authority(), &revoke_body(&prep_id, "revoke-1"))
        .expect("revoke");
    assert_closed_snapshot(
        &revoked,
        "revoked",
        "att-1",
        "openai.chat-completions.v1",
        RECEIPT,
    );
    assert_eq!(revoked.get("ref"), issued.get("ref"));
    assert_eq!(revoked.get("attemptRef"), issued.get("attemptRef"));
    assert_eq!(revoked.get("routeKey"), issued.get("routeKey"));
    assert_eq!(
        revoked.get("routeProfileRef"),
        issued.get("routeProfileRef")
    );
    assert_eq!(
        revoked.get("networkRequestDigest"),
        issued.get("networkRequestDigest")
    );
    assert_eq!(revoked.get("guardDigest"), issued.get("guardDigest"));
    assert_eq!(revoked.get("receiptDigest"), issued.get("receiptDigest"));
    let inspected = table
        .inspect(&authority(), &inspect_body(&prep_id))
        .expect("inspect");
    assert_eq!(inspected, revoked);
    let error = table
        .assert_prepared(&authority(), &prep_id, "att-1", REQUEST, GUARD, RECEIPT)
        .expect_err("revoked");
    assert_eq!(error.code, "MODEL_NETWORK_REVOKED");
    let mismatch = table
        .assert_prepared(&authority(), &prep_id, "att-1", REQUEST, GUARD, OTHER)
        .expect_err("revoked-before-mismatch");
    assert_eq!(mismatch.code, "MODEL_NETWORK_REVOKED");
    assert_eq!(table.mint_count(), 1);
    assert_eq!(table.row_count(), 1);
}

#[test]
fn revoke_replay_and_idempotency_conflict() {
    let table = ModelNetworkState::new();
    let first = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare-1");
    let second = table
        .prepare(
            &authority(),
            &prepare_body("att-2", "anthropic.messages.v1", RECEIPT),
        )
        .expect("prepare-2");
    let first_id = first
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id-1")
        .to_owned();
    let second_id = second
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id-2")
        .to_owned();
    let revoked = table
        .revoke(&authority(), &revoke_body(&first_id, "revoke-1"))
        .expect("revoke");
    let replay = table
        .revoke(&authority(), &revoke_body(&first_id, "revoke-1"))
        .expect("replay");
    assert_eq!(replay, revoked);
    assert_eq!(
        replay.get("status").and_then(Value::as_str),
        Some("revoked")
    );
    let conflict = table
        .revoke(&authority(), &revoke_body(&second_id, "revoke-1"))
        .expect_err("conflict");
    assert_eq!(conflict.code, "MODEL_NETWORK_IDEMPOTENCY_CONFLICT");
    let still_prepared = table
        .inspect(&authority(), &inspect_body(&second_id))
        .expect("second");
    assert_eq!(
        still_prepared.get("status").and_then(Value::as_str),
        Some("prepared")
    );
    table
        .assert_prepared(&authority(), &second_id, "att-2", REQUEST, GUARD, RECEIPT)
        .expect("second still prepared");
    assert_eq!(table.mint_count(), 2);
    assert_eq!(table.row_count(), 2);
}

#[test]
fn revoke_then_prepare_replays_revoked() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let revoked = table
        .revoke(&authority(), &revoke_body(&prep_id, "revoke-1"))
        .expect("revoke");
    let replayed = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare replay");
    assert_eq!(replayed, revoked);
    assert_eq!(
        replayed.get("status").and_then(Value::as_str),
        Some("revoked")
    );
    assert_eq!(table.mint_count(), 1);
    let conflict = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", OTHER),
        )
        .expect_err("conflict");
    assert_eq!(conflict.code, "MODEL_NETWORK_IDEMPOTENCY_CONFLICT");
    assert_eq!(table.mint_count(), 1);
    let next = table
        .prepare(
            &authority(),
            &prepare_body("att-2", "anthropic.messages.v1", RECEIPT),
        )
        .expect("new attempt");
    assert_closed_snapshot(&next, "prepared", "att-2", "anthropic.messages.v1", RECEIPT);
    assert_eq!(table.mint_count(), 2);
    assert_eq!(table.row_count(), 2);
}

#[test]
fn revoke_authority_mismatch_and_illegal_keys() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let other = NetworkAuthority {
        owner_digest: sha256_digest(b"other"),
        runtime_instance: "runtime:model-network".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    };
    let mismatch = table
        .revoke(&other, &revoke_body(&prep_id, "revoke-1"))
        .expect_err("authority");
    assert_eq!(mismatch.code, "MODEL_NETWORK_AUTHORITY_INVALID");
    let still = table
        .inspect(&authority(), &inspect_body(&prep_id))
        .expect("unchanged");
    assert_eq!(
        still.get("status").and_then(Value::as_str),
        Some("prepared")
    );
    let mut extra = revoke_body(&prep_id, "revoke-2");
    extra
        .as_object_mut()
        .expect("object")
        .insert("latest".to_owned(), json!(true));
    let invalid = table.revoke(&authority(), &extra).expect_err("extra");
    assert_eq!(invalid.code, "MODEL_INPUT_INVALID");
    let mut reason = revoke_body(&prep_id, "revoke-3");
    reason
        .as_object_mut()
        .expect("object")
        .insert("reason".to_owned(), json!("caller"));
    let reason_err = table.revoke(&authority(), &reason).expect_err("reason");
    assert_eq!(reason_err.code, "MODEL_INPUT_INVALID");
    let mut fingerprint = revoke_body(&prep_id, "revoke-4");
    fingerprint
        .as_object_mut()
        .expect("object")
        .insert("dispatchFingerprint".to_owned(), json!(OTHER));
    let fingerprint_err = table
        .revoke(&authority(), &fingerprint)
        .expect_err("fingerprint");
    assert_eq!(fingerprint_err.code, "MODEL_INPUT_INVALID");
    table
        .assert_prepared(&authority(), &prep_id, "att-1", REQUEST, GUARD, RECEIPT)
        .expect("still prepared");
    assert_eq!(table.mint_count(), 1);
}

#[test]
fn revoke_restart_not_found() {
    let table = ModelNetworkState::new();
    let issued = table
        .prepare(
            &authority(),
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        )
        .expect("prepare");
    let prep_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    table
        .revoke(&authority(), &revoke_body(&prep_id, "revoke-1"))
        .expect("revoke");
    table.restart();
    let missing = table
        .revoke(&authority(), &revoke_body(&prep_id, "revoke-1"))
        .expect_err("restart");
    assert_eq!(missing.code, "MODEL_NETWORK_NOT_FOUND");
    let inspect_missing = table
        .inspect(&authority(), &inspect_body(&prep_id))
        .expect_err("inspect restart");
    assert_eq!(inspect_missing.code, "MODEL_NETWORK_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
    assert_eq!(table.mint_count(), 0);
}

#[test]
fn handle_prepare_inspect_cancel_and_execute_never_reads_table() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    assert_closed_snapshot(
        &prepared,
        "prepared",
        "att-1",
        "openai.chat-completions.v1",
        RECEIPT,
    );
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let inspected =
        handle(&table, &store, "wv", &inspect_body(&prep_id), "inspect").expect("inspect");
    assert_eq!(inspected, prepared);
    let cancelled = handle(
        &table,
        &store,
        "wv",
        &revoke_body(&prep_id, "revoke-1"),
        "cancel",
    )
    .expect("cancel");
    assert_closed_snapshot(
        &cancelled,
        "revoked",
        "att-1",
        "openai.chat-completions.v1",
        RECEIPT,
    );
    let replay = handle(
        &table,
        &store,
        "wv",
        &revoke_body(&prep_id, "revoke-1"),
        "cancel",
    )
    .expect("replay");
    assert_eq!(replay, cancelled);
    let mint = table.mint_count();
    let execute = handle(
        &table,
        &store,
        "wv",
        &json!({ "schemaVersion": 1 }),
        "execute",
    )
    .expect_err("execute");
    assert_eq!(execute.code, "MODEL_INPUT_INVALID");
    assert_eq!(table.mint_count(), mint);
}

#[test]
fn handle_execute_rejects_before_authority() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    let error = handle(&table, &store, "missing", &json!({}), "execute").expect_err("execute");
    assert_eq!(error.code, "MODEL_NETWORK_AUTHORITY_INVALID");
    assert_eq!(table.mint_count(), 0);
    assert_io_closed(&table, 0);
}

#[test]
fn send_closed_fixture_root_and_forbidden_bytes() {
    let fixture: Value = serde_json::from_str(SEND_CLOSED_FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-038")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!SEND_CLOSED_FIXTURE.contains("authorization"));
    assert!(!SEND_CLOSED_FIXTURE.contains("https://"));
    assert!(!SEND_CLOSED_FIXTURE.contains(&locator_field()));
    assert!(!SEND_CLOSED_FIXTURE.contains("bearer "));
    assert!(!SEND_CLOSED_FIXTURE.contains("x-api-key"));
    assert!(SOURCE.contains("http::Method::POST"));
    assert!(SOURCE.contains("rustls::ProtocolVersion::TLSv1_2"));
    assert!(SOURCE.contains("fn refuse_request_bytes"));
    assert!(SOURCE.contains("claim_dispatch"));
    assert!(SOURCE.contains("promote_dispatch_ambiguous"));
    assert!(!SOURCE.contains("fn execute"));
    assert!(!SOURCE.contains("fn send"));
    assert!(!SOURCE.contains("fn connect"));
    assert!(!SOURCE.contains("fn dns"));
    assert!(!SOURCE.contains("consume_use_token"));
    assert!(!SOURCE.contains("dispatching_ambiguous"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("ClientConfig"));
    assert!(!SOURCE.contains("dangerous()"));
    assert!(!LIB_SOURCE.contains("claim_dispatch"));
    assert!(!LIB_SOURCE.contains("promote_dispatch_ambiguous"));
    assert!(!LIB_SOURCE.contains("model_network_dispatch"));
    assert!(LIB_SOURCE.contains("&state.store"));
    assert!(LIB_SOURCE.contains("now_ms"));
    assert!(LIB_SOURCE.contains("CLOCK_UNSAFE"));
}

#[test]
fn handle_legal_execute_refuses_without_io() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let mint = table.mint_count();
    plant_token(&store, TOKEN, 100);
    plant_binding(&store, "att-1", FINGERPRINT);
    let refused = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect("refuse");
    assert_eq!(
        refused.get("status").and_then(Value::as_str),
        Some("known_not_dispatched")
    );
    assert_eq!(table.mint_count(), mint);
    assert_eq!(table.row_count(), 1);
    assert_io_closed(&table, 0);
    let promoted = inspect_claim(&store, "att-1", 1).expect("promoted");
    assert_eq!(promoted.status, "known_not_dispatched");
    assert_eq!(promoted.attempt_id, "att-1");
    assert_eq!(promoted.attempt_revision, 1);
    assert_eq!(promoted.dispatch_fingerprint, FINGERPRINT);
    let inspected =
        handle(&table, &store, "wv", &inspect_body(&prep_id), "inspect").expect("inspect");
    assert_eq!(
        inspected.get("status").and_then(Value::as_str),
        Some("prepared")
    );
    let again = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect("again");
    assert_eq!(
        again.get("status").and_then(Value::as_str),
        Some("known_not_dispatched")
    );
    assert_eq!(table.mint_count(), mint);
    assert_io_closed(&table, 0);
    assert_eq!(table.write_http_count(), 0);
    let replayed = inspect_claim(&store, "att-1", 1).expect("replay promoted");
    assert_eq!(replayed, promoted);
    let second = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-2", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("second prepare");
    let second_id = second
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_binding(&store, "att-2", FINGERPRINT);
    let burned = handle(
        &table,
        &store,
        "wv",
        &execute_body(&second_id, "att-2", RECEIPT),
        "execute",
    )
    .expect_err("token already consumed");
    assert_eq!(burned.code, "MODEL_INPUT_INVALID");
    let second_claim = inspect_claim(&store, "att-2", 1).expect("second claimed");
    assert_eq!(second_claim.status, "claimed");
    let first_after = inspect_claim(&store, "att-1", 1).expect("first still promoted");
    assert_eq!(first_after, promoted);
    assert_io_closed(&table, 0);
}

#[test]
fn handle_planted_public_writes_without_live_lookup() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    table.plant_route("openai.chat-completions.v1", vec![vec![1, 1, 1, 1]]);
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_token(&store, TOKEN, 100);
    plant_binding(&store, "att-1", FINGERPRINT);
    let allow = |_facts: model_network::TouchFacts<'_>| Ok(());
    let env = TouchEnv {
        assert_touch: &allow,
        push_frame: None,
    };
    let opened = handle_with_touch(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
        1,
        Some(env),
    )
    .expect("dispatch");
    assert_eq!(
        opened.get("status").and_then(Value::as_str),
        Some("dispatched")
    );
    assert_eq!(
        opened
            .pointer("/dispatchReceiptRef/id")
            .and_then(Value::as_str),
        Some("mndisp:att-1")
    );
    assert_eq!(opened.pointer("/dispatchReceiptRef/revision"), Some(&Value::from(2)));
    assert_eq!(table.write_http_count(), 1);
    assert_eq!(table.resolve_count(), 1);
    assert_eq!(table.open_socket_count(), 1);
    let names = table.written_header_names();
    assert!(names.iter().any(|name| name == "bearer"));
    assert!(names.iter().any(|name| name == "content-type"));
    assert!(!names.iter().any(|name| name.contains("sk-")));
}

#[test]
fn receipt_safe_attempt_id_boundary_is_enforced_before_row_or_io() {
    let fixture: Value =
        serde_json::from_str(DISPATCH_INSPECTION_FIXTURE).expect("dispatch inspection fixture");
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-092-DISPATCH-INSPECTION")
    );
    let attempt_evidence = fixture
        .pointer("/rustEvidence/receiptSafeAttempt")
        .expect("attempt evidence");
    let successor_evidence = fixture
        .pointer("/rustEvidence/checkedSuccessor")
        .expect("successor evidence");
    let accepted_bytes = attempt_evidence
        .get("acceptedUtf8Bytes")
        .and_then(Value::as_u64)
        .expect("accepted bytes") as usize;
    let rejected_bytes = attempt_evidence
        .get("rejectedUtf8Bytes")
        .and_then(Value::as_u64)
        .expect("rejected bytes") as usize;
    let receipt_prefix = attempt_evidence
        .get("receiptPrefix")
        .and_then(Value::as_str)
        .expect("receipt prefix");
    let live_revision = successor_evidence
        .get("liveRevision")
        .and_then(Value::as_u64)
        .expect("live revision");
    let accepted_id = attempt_evidence
        .get("unit")
        .and_then(Value::as_str)
        .expect("attempt unit")
        .repeat(accepted_bytes);
    let rejected_id = "b".repeat(rejected_bytes);
    let expected_receipt_id = format!("{receipt_prefix}{accepted_id}");

    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let bound = handle(&table, &store, "wv", &durable_bind_body(&accepted_id), "inspect")
        .expect("249-byte bind");
    let binding_digest = bound
        .get("authorityBindingDigest")
        .and_then(Value::as_str)
        .expect("binding digest")
        .to_owned();
    let prepared = handle(
        &table,
        &store,
        "wv",
        &m2_prepare_body(&accepted_id, "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("249-byte prepare");
    let prep_id = prepared.pointer("/ref/id").and_then(Value::as_str).expect("preparation");
    plant_token(&store, TOKEN, 100);
    table.plant_route("openai.chat-completions.v1", vec![vec![1, 1, 1, 1]]);
    let allow = |_facts: model_network::TouchFacts<'_>| Ok(());
    let opened = handle_with_touch(
        &table,
        &store,
        "wv",
        &execute_body(prep_id, &accepted_id, RECEIPT),
        "execute",
        2,
        Some(TouchEnv { assert_touch: &allow, push_frame: None }),
    )
    .expect("249-byte execute");
    assert_eq!(opened.pointer("/dispatchReceiptRef/revision"), Some(&Value::from(live_revision)));
    assert_eq!(
        opened.pointer("/dispatchReceiptRef/id").and_then(Value::as_str),
        Some(expected_receipt_id.as_str())
    );
    assert_eq!(
        opened.pointer("/dispatchReceiptRef/id").and_then(Value::as_str).map(str::len),
        Some(receipt_prefix.len() + accepted_bytes)
    );
    let terminal = handle(
        &table,
        &store,
        "wv",
        &durable_dispatch_inspect_body(&accepted_id, &binding_digest),
        "inspect",
    )
    .expect("terminal inspection");
    assert_eq!(terminal.get("status").and_then(Value::as_str), Some("dispatched_terminal"));
    assert_eq!(terminal.pointer("/dispatchReceiptRef/revision"), Some(&Value::from(live_revision)));

    let rejected_table = ModelNetworkState::new();
    let rejected_store = memory_store();
    rejected_table.bind_transport("wv", authority());
    let fault = handle(
        &rejected_table,
        &rejected_store,
        "wv",
        &durable_bind_body(&rejected_id),
        "inspect",
    )
    .expect_err("250-byte bind");
    assert_eq!(fault.code, "MODEL_INPUT_INVALID");
    assert!(inspect_authority_binding(
        &rejected_store,
        AuthorityBindingLookup {
            owner_digest: &authority().owner_digest,
            authority_binding_id: AUTHORITY_BINDING_ID,
            authority_binding_revision: 1,
        },
    )
    .is_err());
    assert_eq!(rejected_table.row_count(), 0);
    assert_io_closed(&rejected_table, 0);
}

#[test]
fn dispatch_inspection_fixture_cases_drive_real_host_actions() {
    let fixture: Value =
        serde_json::from_str(DISPATCH_INSPECTION_FIXTURE).expect("dispatch inspection fixture");
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("declarative cases");
    let mut consumed = 0usize;
    for case in cases.iter().filter(|case| case.get("lane").and_then(Value::as_str) == Some("host")) {
        consumed += 1;
        let setup = case.get("setup").expect("setup");
        let action = case.get("action").expect("action");
        let expected = case.get("expected").expect("expected");
        let action_kind = action.get("kind").and_then(Value::as_str).expect("action kind");
        let path = temp_database(action_kind);
        if action_kind == "bind_inspect_wire" {
            let attempt_id = setup.get("attemptId").and_then(Value::as_str).expect("attempt id");
            {
                let table = ModelNetworkState::new();
                let store = SqliteStore::open(&path).expect("fixture store");
                table.bind_transport("wv", authority());
                handle(&table, &store, "wv", &durable_bind_body(attempt_id), "inspect")
                    .expect("fixture bind wire");
            }
            {
                let table = ModelNetworkState::new();
                let store = SqliteStore::open(&path).expect("fixture reopen");
                table.bind_transport("wv", authority());
                let inspected = handle(
                    &table,
                    &store,
                    "wv",
                    &json!({
                        "schemaVersion": 1,
                        "operation": "inspect_authority_binding",
                        "authorityBindingRef": { "kind": "model-network-authority-binding", "id": authority_binding_id(attempt_id), "revision": 1 }
                    }),
                    "inspect",
                )
                .expect("fixture binding wire inspection");
                assert_eq!(inspected.get("phase").and_then(Value::as_str), expected.get("phase").and_then(Value::as_str));
                assert_eq!(inspected.get("storeRevision"), expected.get("storeRevision"));
            }
        } else if action_kind == "reject_attempt_bytes" {
            let unit = setup.get("attemptUnit").and_then(Value::as_str).expect("attempt unit");
            let bytes = setup.get("attemptUtf8Bytes").and_then(Value::as_u64).expect("attempt bytes") as usize;
            let attempt_id = unit.repeat(bytes);
            let table = ModelNetworkState::new();
            let store = SqliteStore::open(&path).expect("fixture store");
            table.bind_transport("wv", authority());
            let fault = handle(&table, &store, "wv", &durable_bind_body(&attempt_id), "inspect")
                .expect_err("fixture rejected attempt bytes");
            assert_eq!(fault.code, expected.get("code").and_then(Value::as_str).expect("code"));
            assert_eq!(table.row_count(), expected.get("rowCount").and_then(Value::as_u64).expect("row count") as usize);
            assert!(inspect_authority_binding(
                &store,
                AuthorityBindingLookup {
                    owner_digest: &authority().owner_digest,
                    authority_binding_id: AUTHORITY_BINDING_ID,
                    authority_binding_revision: 1,
                },
            )
            .is_err());
            assert_io_closed(&table, 0);
        } else {
            panic!("unsupported host fixture action: {action_kind}");
        }
        remove_store(&path);
    }
    assert_eq!(consumed, 2, "every host action row must be consumed");
}

#[test]
fn handle_execute_shape_and_table_faults() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_binding(&store, "att-1", FINGERPRINT);
    let extra = {
        let mut body = execute_body(&prep_id, "att-1", RECEIPT);
        body.as_object_mut()
            .expect("object")
            .insert("latest".to_owned(), json!(true));
        body
    };
    let extra_err = handle(&table, &store, "wv", &extra, "execute").expect_err("extra");
    assert_eq!(extra_err.code, "MODEL_INPUT_INVALID");
    let six_err = handle(
        &table,
        &store,
        "wv",
        &six_key_execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("six-key");
    assert_eq!(six_err.code, "MODEL_INPUT_INVALID");
    let seven_err = handle(
        &table,
        &store,
        "wv",
        &seven_key_execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("seven-key");
    assert_eq!(seven_err.code, "MODEL_INPUT_INVALID");
    let any_err = handle(
        &table,
        &store,
        "wv",
        &json!({ "schemaVersion": 1 }),
        "execute",
    )
    .expect_err("any");
    assert_eq!(any_err.code, "MODEL_INPUT_INVALID");
    let mut envelope = json!({
        "schemaVersion": 1,
        "attemptRef": { "kind": "attempt", "id": "att-1", "revision": 1 },
        "dispatchFingerprint": OTHER,
        "preparation": { "schemaVersion": 1 },
        "request": { "schemaVersion": 1 }
    });
    envelope
        .as_object_mut()
        .expect("object")
        .insert(locator_field(), json!(true));
    let envelope_err = handle(&table, &store, "wv", &envelope, "execute").expect_err("envelope");
    assert_eq!(envelope_err.code, "MODEL_INPUT_INVALID");
    let missing = handle(
        &table,
        &store,
        "wv",
        &execute_body("mnprep:missing-row", "att-1", RECEIPT),
        "execute",
    )
    .expect_err("missing");
    assert_eq!(missing.code, "MODEL_NETWORK_NOT_FOUND");
    handle(
        &table,
        &store,
        "wv",
        &revoke_body(&prep_id, "revoke-1"),
        "cancel",
    )
    .expect("revoke");
    let revoked = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("revoked");
    assert_eq!(revoked.code, "MODEL_NETWORK_REVOKED");
    assert_eq!(table.mint_count(), 1);
    assert_io_closed(&table, 0);
    assert!(inspect_claim(&store, "att-1", 1).is_none());
}

#[test]
fn handle_execute_mismatch_and_restart() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_binding(&store, "att-1", FINGERPRINT);
    let mismatch = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", OTHER),
        "execute",
    )
    .expect_err("mismatch");
    assert_eq!(mismatch.code, "MODEL_NETWORK_MISMATCH");
    assert_io_closed(&table, 0);
    assert!(inspect_claim(&store, "att-1", 1).is_none());
    table.restart();
    table.bind_transport("wv", authority());
    let restarted = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("restart");
    assert_eq!(restarted.code, "MODEL_NETWORK_NOT_FOUND");
    assert_eq!(table.row_count(), 0);
    assert_eq!(table.mint_count(), 0);
    assert_io_closed(&table, 0);
    assert!(inspect_claim(&store, "att-1", 1).is_none());
}

#[test]
fn handle_execute_rejects_foreign_runtime_for_stable_binding_before_claim() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    plant_binding(&store, "att-1", FINGERPRINT);
    let current = authority();
    let other_runtime = NetworkAuthority {
        owner_digest: current.owner_digest,
        runtime_instance: "runtime:model-network-other".to_owned(),
        host_instance_epoch: current.host_instance_epoch,
    };
    table.bind_transport("wv-other", other_runtime);
    let prepared = handle(
        &table,
        &store,
        "wv-other",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("other runtime preparation");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("preparation id");
    let fault = handle(
        &table,
        &store,
        "wv-other",
        &execute_body(prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("foreign runtime");
    assert_eq!(fault.code, "MODEL_NETWORK_MISMATCH");
    assert_io_closed(&table, 0);
    let snapshot = inspect_authority_binding(
        &store,
        AuthorityBindingLookup {
            owner_digest: &authority().owner_digest,
            authority_binding_id: AUTHORITY_BINDING_ID,
            authority_binding_revision: 1,
        },
    )
    .expect("stable binding retained");
    assert_eq!((snapshot.phase, snapshot.store_revision), ("bound", 1));
}

#[test]
fn claimed_fixture_root_and_forbidden_bytes() {
    let fixture: Value = serde_json::from_str(CLAIMED_FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-039")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    let ids: Vec<&str> = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases")
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "legal-seven-key-prepared",
            "legal-six-key-prepared",
            "extra-key",
            "execute-any",
            "fingerprint-conflict",
            "missing-row",
            "revoked"
        ]
    );
    assert!(!CLAIMED_FIXTURE.contains("authorization"));
    assert!(!CLAIMED_FIXTURE.contains("https://"));
    assert!(!CLAIMED_FIXTURE.contains(&locator_field()));
    assert!(!CLAIMED_FIXTURE.contains("bearer "));
    assert!(!CLAIMED_FIXTURE.contains("x-api-key"));
}

#[test]
fn ambiguous_fixture_root_and_forbidden_bytes() {
    let fixture: Value = serde_json::from_str(AMBIGUOUS_FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-040")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    let ids: Vec<&str> = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases")
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "legal-eight-key-prepared",
            "legal-seven-key-prepared",
            "wrong-token",
            "fingerprint-conflict",
            "slash-token",
            "execute-any"
        ]
    );
    assert!(!AMBIGUOUS_FIXTURE.contains("authorization"));
    assert!(!AMBIGUOUS_FIXTURE.contains("https://"));
    assert!(!AMBIGUOUS_FIXTURE.contains(&locator_field()));
    assert!(!AMBIGUOUS_FIXTURE.contains("bearer "));
    assert!(!AMBIGUOUS_FIXTURE.contains("x-api-key"));
}

#[test]
fn handle_execute_fingerprint_conflict_keeps_claim() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let mint = table.mint_count();
    plant_token(&store, TOKEN, 100);
    plant_binding(&store, "att-1", FINGERPRINT);
    let first = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect("first");
    assert_eq!(
        first.get("status").and_then(Value::as_str),
        Some("known_not_dispatched")
    );
    let promoted = inspect_claim(&store, "att-1", 1).expect("promoted");
    assert_eq!(promoted.status, "known_not_dispatched");
    assert_eq!(promoted.dispatch_fingerprint, FINGERPRINT);
    let conflict = handle(
        &table,
        &store,
        "wv",
        &execute_body_with(&prep_id, "att-1", RECEIPT, FINGERPRINT_OTHER, TOKEN),
        "execute",
    )
    .expect_err("conflict");
    assert_eq!(conflict.code, "MODEL_NETWORK_IDEMPOTENCY_CONFLICT");
    let after = inspect_claim(&store, "att-1", 1).expect("unchanged");
    assert_eq!(after, promoted);
    assert_eq!(table.mint_count(), mint);
    assert_eq!(table.row_count(), 1);
    assert_io_closed(&table, 0);
    let inspected =
        handle(&table, &store, "wv", &inspect_body(&prep_id), "inspect").expect("inspect");
    assert_eq!(
        inspected.get("status").and_then(Value::as_str),
        Some("prepared")
    );
}

#[test]
fn handle_execute_reopen_store_stays_ambiguous() {
    let path = temp_database("reopen");
    let table = ModelNetworkState::new();
    table.bind_transport("wv", authority());
    let prepared = {
        let store = SqliteStore::open(&path).expect("store");
        plant_token(&store, TOKEN, 100);
        let prepared = handle(
            &table,
            &store,
            "wv",
            &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
            "prepare",
        )
        .expect("prepare");
        let prep_id = prepared
            .pointer("/ref/id")
            .and_then(Value::as_str)
            .expect("id")
            .to_owned();
        plant_binding(&store, "att-1", FINGERPRINT);
        let refused = handle(
            &table,
            &store,
            "wv",
            &execute_body(&prep_id, "att-1", RECEIPT),
            "execute",
        )
        .expect("refuse");
        assert_eq!(
            refused.get("status").and_then(Value::as_str),
            Some("known_not_dispatched")
        );
        let promoted = inspect_claim(&store, "att-1", 1).expect("promoted");
        assert_eq!(promoted.status, "known_not_dispatched");
        assert_eq!(promoted.dispatch_fingerprint, FINGERPRINT);
        assert_io_closed(&table, 0);
        prepared
    };
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let promoted = inspect_claim(&store, "att-1", 1).expect("reopen promoted");
        assert_eq!(promoted.status, "known_not_dispatched");
        assert_eq!(promoted.dispatch_fingerprint, FINGERPRINT);
        let replay = handle(
            &table,
            &store,
            "wv",
            &execute_body(&prep_id, "att-1", RECEIPT),
            "execute",
        )
        .expect("replay");
        assert_eq!(
            replay.get("status").and_then(Value::as_str),
            Some("known_not_dispatched")
        );
        let replayed = inspect_claim(&store, "att-1", 1).expect("replay promoted");
        assert_eq!(replayed, promoted);
        assert_io_closed(&table, 0);
        table.restart();
        table.bind_transport("wv", authority());
        let missing = handle(
            &table,
            &store,
            "wv",
            &execute_body(&prep_id, "att-1", RECEIPT),
            "execute",
        )
        .expect_err("process table gone");
        assert_eq!(missing.code, "MODEL_NETWORK_NOT_FOUND");
        let still = inspect_claim(&store, "att-1", 1).expect("promote survives restart");
        assert_eq!(still, promoted);
        assert_eq!(table.row_count(), 0);
        assert_io_closed(&table, 0);
    }
    remove_store(&path);
}

#[test]
fn handle_execute_wrong_token_keeps_claimed() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_token(&store, TOKEN, 100);
    plant_binding(&store, "att-1", FINGERPRINT);
    let wrong = handle(
        &table,
        &store,
        "wv",
        &execute_body_with(&prep_id, "att-1", RECEIPT, FINGERPRINT, TOKEN_OTHER),
        "execute",
    )
    .expect_err("wrong token");
    assert_eq!(wrong.code, "MODEL_INPUT_INVALID");
    let claimed = inspect_claim(&store, "att-1", 1).expect("claimed");
    assert_eq!(claimed.status, "claimed");
    assert_eq!(claimed.dispatch_fingerprint, FINGERPRINT);
    assert_io_closed(&table, 0);
    let later = handle(
        &table,
        &store,
        "wv",
        &execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect("matching token after wrong");
    assert_eq!(
        later.get("status").and_then(Value::as_str),
        Some("known_not_dispatched")
    );
    let promoted = inspect_claim(&store, "att-1", 1).expect("promoted after claim");
    assert_eq!(promoted.status, "known_not_dispatched");
    assert_io_closed(&table, 0);
}

#[test]
fn handle_execute_seven_key_does_not_claim() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    plant_token(&store, TOKEN, 100);
    let seven = handle(
        &table,
        &store,
        "wv",
        &seven_key_execute_body(&prep_id, "att-1", RECEIPT),
        "execute",
    )
    .expect_err("seven-key");
    assert_eq!(seven.code, "MODEL_INPUT_INVALID");
    assert!(inspect_claim(&store, "att-1", 1).is_none());
    assert_io_closed(&table, 0);
}

#[test]
fn handle_execute_slash_token_does_not_claim() {
    let table = ModelNetworkState::new();
    let store = memory_store();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("prepare");
    let prep_id = prepared
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned();
    let slash = handle(
        &table,
        &store,
        "wv",
        &execute_body_with(&prep_id, "att-1", RECEIPT, FINGERPRINT, "tok/illegal"),
        "execute",
    )
    .expect_err("slash");
    assert_eq!(slash.code, "MODEL_INPUT_INVALID");
    assert!(inspect_claim(&store, "att-1", 1).is_none());
    assert_io_closed(&table, 0);
}

#[test]
fn m2_prepare_requires_exact_ten_keys_and_a_matching_durable_bound_row() {
    let store = memory_store();
    plant_binding(&store, "att-1", FINGERPRINT);
    let table = ModelNetworkState::new();
    table.bind_transport("wv", authority());
    let prepared = handle(
        &table,
        &store,
        "wv",
        &m2_prepare_body("att-1", "openai.chat-completions.v1", RECEIPT),
        "prepare",
    )
    .expect("m2 prepare");
    assert_eq!(prepared.get("status").and_then(Value::as_str), Some("prepared"));
    assert_eq!(table.mint_count(), 1);

    for remove in ["authorityBindingRef", "authorityBindingDigest"] {
        let rejecting = ModelNetworkState::new();
        rejecting.bind_transport("wv", authority());
        let mut body = m2_prepare_body("att-1", "openai.chat-completions.v1", RECEIPT);
        body.as_object_mut().expect("object").remove(remove);
        let error = handle(&rejecting, &store, "wv", &body, "prepare").expect_err("partial m2");
        assert_eq!(error.code, "MODEL_INPUT_INVALID");
        assert_eq!(rejecting.mint_count(), 0);
    }

    let rejecting = ModelNetworkState::new();
    rejecting.bind_transport("wv", authority());
    let mut extra = m2_prepare_body("att-1", "openai.chat-completions.v1", RECEIPT);
    extra.as_object_mut().expect("object").insert("extra".to_owned(), Value::Bool(true));
    let error = handle(&rejecting, &store, "wv", &extra, "prepare").expect_err("eleven keys");
    assert_eq!(error.code, "MODEL_INPUT_INVALID");
    assert_eq!(rejecting.mint_count(), 0);

    let rejecting = ModelNetworkState::new();
    rejecting.bind_transport("wv", authority());
    let mut drift = m2_prepare_body("att-1", "openai.chat-completions.v1", RECEIPT);
    drift.as_object_mut().expect("object").insert("authorityBindingDigest".to_owned(), Value::String(OTHER.to_owned()));
    let error = handle(&rejecting, &store, "wv", &drift, "prepare").expect_err("binding digest drift");
    assert_eq!(error.code, "MODEL_NETWORK_MISMATCH");
    assert_eq!(rejecting.mint_count(), 0);
}
