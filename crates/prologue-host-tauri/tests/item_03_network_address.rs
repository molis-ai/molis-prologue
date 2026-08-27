use std::collections::BTreeSet;

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use serde_json::Value;

#[allow(dead_code)]
#[path = "../src/network_address.rs"]
mod network_address;

use network_address::{AddressVerdict, classify_network_address};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-03/network-address-classify.v1.json");
const SOURCE: &str = include_str!("../src/network_address.rs");

const DENY_CLASSES: [&str; 10] = [
    "metadata",
    "unspecified",
    "loopback",
    "private",
    "link_local",
    "carrier_nat",
    "multicast",
    "documentation",
    "benchmark",
    "reserved",
];

const REQUIRED_IDS: [&str; 20] = [
    "deny-metadata",
    "deny-unspecified",
    "deny-loopback",
    "deny-private",
    "deny-link-local",
    "deny-carrier-nat",
    "deny-multicast",
    "deny-documentation",
    "deny-benchmark",
    "deny-reserved",
    "v6-loopback",
    "v6-link-local",
    "v6-private",
    "v6-documentation",
    "mapped-loopback",
    "mapped-public",
    "v4-public",
    "invalid-empty",
    "invalid-three",
    "invalid-five",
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

fn octets_of(value: &Value) -> Vec<u8> {
    value
        .get("input")
        .and_then(Value::as_array)
        .expect("input")
        .iter()
        .map(|item| u8::try_from(item.as_u64().expect("octet")).expect("octet range"))
        .collect()
}

fn fixture_cases() -> Vec<Value> {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases")
        .clone()
}

fn assert_case(case: &Value) {
    let octets = octets_of(case);
    let expected = case.get("expected").expect("expected");
    match classify_network_address(&octets) {
        Ok(AddressVerdict::Public) => {
            assert_eq!(
                expected.get("verdict").and_then(Value::as_str),
                Some("public")
            );
            assert!(expected.get("class").is_none());
            assert!(expected.get("code").is_none());
        }
        Ok(AddressVerdict::Denied(class)) => {
            assert_eq!(
                expected.get("verdict").and_then(Value::as_str),
                Some("denied")
            );
            assert_eq!(expected.get("class").and_then(Value::as_str), Some(class));
            assert!(DENY_CLASSES.contains(&class));
            assert!(expected.get("code").is_none());
        }
        Err(fault) => {
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some(fault.code)
            );
            assert_eq!(fault.code, "MODEL_INPUT_INVALID");
            assert!(expected.get("verdict").is_none());
        }
    }
}

#[test]
fn topology_stays_forty_two_thirteen() {
    assert_eq!(COMMAND_NAMES.len(), 65);
    assert_eq!(CAPABILITY_COMMANDS.len(), 19);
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
        Some("FX-ITEM-03-041")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("authorization"));
    assert!(!FIXTURE.contains("https://"));
    assert!(!FIXTURE.contains("origin"));
    assert!(!FIXTURE.contains("hostname"));
    assert!(!FIXTURE.contains("bearer "));
    assert!(!FIXTURE.contains("x-api-key"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("getaddrinfo"));
    assert!(!SOURCE.contains("ToSocketAddrs"));
    assert!(!SOURCE.contains("fn send"));
    assert!(!SOURCE.contains("fn connect"));
    assert!(!SOURCE.contains("fn dns"));
    assert!(!SOURCE.contains("origin"));
    assert!(!SOURCE.contains("hostname"));
}

#[test]
fn classify_fixture_cases() {
    let cases = fixture_cases();
    let ids: BTreeSet<&str> = cases
        .iter()
        .map(|case| case.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    for id in REQUIRED_IDS {
        assert!(ids.contains(id), "missing {id}");
    }
    let mut ipv4_denied = BTreeSet::new();
    for case in &cases {
        assert_case(case);
        let octets = octets_of(case);
        if octets.len() == 4 {
            if let Ok(AddressVerdict::Denied(class)) = classify_network_address(&octets) {
                ipv4_denied.insert(class);
            }
        }
    }
    for class in DENY_CLASSES {
        assert!(ipv4_denied.contains(class), "missing ipv4 {class}");
    }
}
