use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES, sha256_digest};
use serde_json::{Value, json};

#[allow(dead_code)]
#[path = "../src/model_network.rs"]
mod model_network;

use model_network::{ModelNetworkState, NetworkAuthority};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/model-network-prepare-table.v1.json");
const SOURCE: &str = include_str!("../src/model_network.rs");

const REQUEST: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUARD: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RECEIPT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const OTHER: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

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

fn assert_closed_snapshot(value: &Value, attempt_id: &str, route_key: &str, receipt: &str) {
    let mut expected = SNAPSHOT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(value.get("status").and_then(Value::as_str), Some("prepared"));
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
    assert_eq!(value.get("routeKey").and_then(Value::as_str), Some(route_key));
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
    assert_eq!(value.get("guardDigest").and_then(Value::as_str), Some(GUARD));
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
    assert_eq!(COMMAND_NAMES.len(), 34);
    assert_eq!(CAPABILITY_COMMANDS.len(), 11);
    assert!(
        !COMMAND_NAMES
            .iter()
            .any(|name| name.contains("model_network"))
    );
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
                let route_key = input.get("routeKey").and_then(Value::as_str).expect("route");
                let attempt_id = input
                    .pointer("/attemptRef/id")
                    .and_then(Value::as_str)
                    .expect("attempt");
                let receipt = input
                    .get("receiptDigest")
                    .and_then(Value::as_str)
                    .expect("receipt");
                assert_closed_snapshot(&output, attempt_id, route_key, receipt);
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
    assert_closed_snapshot(&first, "att-1", "openai.chat-completions.v1", RECEIPT);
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
    assert!(!SOURCE.contains(&locator_field()));
    assert!(!SOURCE.contains("authorization"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("path"));
}
