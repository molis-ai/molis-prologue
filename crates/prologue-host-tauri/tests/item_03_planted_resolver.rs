use std::collections::BTreeSet;

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use serde_json::Value;

#[allow(dead_code)]
#[path = "../src/planted_resolver.rs"]
mod planted_resolver;

use planted_resolver::{PlantedResolver, origin_host};

const FIXTURE: &str = include_str!("fixtures/item-03/planted-resolver.v1.json");
const SOURCE: &str = include_str!("../src/planted_resolver.rs");

const REQUIRED_IDS: [&str; 10] = [
    "openai-host",
    "anthropic-host",
    "openai-public",
    "empty",
    "loopback",
    "mixed",
    "bad-length",
    "compatible",
    "empty-key",
    "unknown",
];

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

fn fixture_cases() -> Vec<Value> {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases")
        .clone()
}

fn octets_list(value: &Value) -> Vec<Vec<u8>> {
    value
        .as_array()
        .expect("addresses")
        .iter()
        .map(|item| {
            item.as_array()
                .expect("address")
                .iter()
                .map(|octet| u8::try_from(octet.as_u64().expect("octet")).expect("octet range"))
                .collect()
        })
        .collect()
}

fn assert_case(case: &Value) {
    let input = case.get("input").and_then(Value::as_str).expect("input");
    let expected = case.get("expected").expect("expected");
    if let Some(host) = expected.get("host").and_then(Value::as_str) {
        assert_eq!(origin_host(input).expect("origin host"), host);
        assert!(expected.get("code").is_none());
        return;
    }
    let resolver = PlantedResolver::new();
    if let Some(plant) = case.get("plant") {
        let host = plant
            .get("host")
            .and_then(Value::as_str)
            .expect("plant.host");
        resolver.plant(
            host,
            octets_list(plant.get("addresses").expect("plant.addresses")),
        );
    }
    match resolver.resolve_route(input) {
        Ok(got) => {
            assert_eq!(
                got,
                octets_list(expected.get("addresses").expect("addresses"))
            );
            assert!(expected.get("code").is_none());
        }
        Err(fault) => {
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some(fault.code)
            );
            assert!(expected.get("addresses").is_none());
        }
    }
}

#[test]
fn topology_stays_forty_two_thirteen() {
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
}

#[test]
fn fixture_root_and_host_private_source_hard_denies() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-043")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(SOURCE.contains("lookup_route_profile"));
    assert!(SOURCE.contains("classify_network_address"));
    assert!(!SOURCE.contains("getaddrinfo"));
    assert!(!SOURCE.contains("ToSocketAddrs"));
    assert!(!SOURCE.contains("fn send"));
    assert!(!SOURCE.contains("fn connect"));
    assert!(!SOURCE.contains("fn dns"));
    let resolver = PlantedResolver::new();
    assert_eq!(
        resolver
            .resolve_route("openai.chat-completions.v1")
            .expect_err("empty new")
            .code,
        "MODEL_NETWORK_TARGET_DENIED"
    );
    resolver.plant("api.openai.com", vec![vec![8, 8, 8, 8]]);
    resolver.clear();
    assert_eq!(
        resolver
            .resolve_route("openai.chat-completions.v1")
            .expect_err("empty clear")
            .code,
        "MODEL_NETWORK_TARGET_DENIED"
    );
}

#[test]
fn resolve_fixture_cases() {
    let cases = fixture_cases();
    let ids: BTreeSet<&str> = cases
        .iter()
        .map(|case| case.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    for id in REQUIRED_IDS {
        assert!(ids.contains(id), "missing {id}");
    }
    for case in &cases {
        assert_case(case);
    }
}
