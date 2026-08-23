use std::collections::BTreeSet;
use std::path::Path;

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use serde_json::Value;

#[allow(dead_code)]
#[path = "../src/route_profile.rs"]
mod route_profile;

use route_profile::lookup_route_profile;

const FIXTURE: &str = include_str!("fixtures/item-03/route-profile.v1.json");
const SOURCE: &str = include_str!("../src/route_profile.rs");

const REQUIRED_IDS: [&str; 5] = ["openai", "anthropic", "compatible", "empty", "unknown"];
const OPENAI_ORIGIN: &str = "https://api.openai.com";
const ANTHROPIC_ORIGIN: &str = "https://api.anthropic.com";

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

fn optional_str<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    match value.get(key) {
        None | Some(Value::Null) => None,
        Some(item) => item.as_str(),
    }
}

fn collect_model_ts(dir: &Path, blob: &mut String) {
    let entries = std::fs::read_dir(dir).expect("model dir");
    for entry in entries {
        let path = entry.expect("entry").path();
        if path.is_dir() {
            collect_model_ts(&path, blob);
            continue;
        }
        if path.extension().and_then(|ext| ext.to_str()) == Some("ts") {
            blob.push_str(&std::fs::read_to_string(&path).expect("read ts"));
        }
    }
}

fn model_source_blob() -> String {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/sdk/src/model");
    let mut blob = String::new();
    collect_model_ts(&root, &mut blob);
    assert!(!blob.is_empty(), "expected model ts sources");
    blob
}

fn assert_case(case: &Value) {
    let input = case.get("input").and_then(Value::as_str).expect("input");
    let expected = case.get("expected").expect("expected");
    match lookup_route_profile(input) {
        Ok(profile) => {
            assert_eq!(
                expected.get("routeKey").and_then(Value::as_str),
                Some(profile.route_key)
            );
            assert_eq!(
                expected.get("profileId").and_then(Value::as_str),
                Some(profile.profile_id)
            );
            assert_eq!(
                expected.get("origin").and_then(Value::as_str),
                Some(profile.origin)
            );
            assert_eq!(
                expected.get("path").and_then(Value::as_str),
                Some(profile.path)
            );
            assert_eq!(
                expected.get("method").and_then(Value::as_str),
                Some(profile.method)
            );
            assert_eq!(
                expected.get("authScheme").and_then(Value::as_str),
                Some(profile.auth_scheme)
            );
            assert_eq!(
                optional_str(expected, "extraHeaderName"),
                profile.extra_header_name
            );
            assert_eq!(
                optional_str(expected, "extraHeaderValue"),
                profile.extra_header_value
            );
            assert_eq!(
                expected.get("redirectPolicy").and_then(Value::as_str),
                Some(profile.redirect_policy)
            );
            assert_eq!(profile.profile_id, format!("mnrp:{}", profile.route_key));
            assert_eq!(profile.redirect_policy, "deny");
            assert_eq!(profile.method, "POST");
            assert!(expected.get("code").is_none());
        }
        Err(fault) => {
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some(fault.code)
            );
            assert_eq!(fault.code, "MODEL_INPUT_INVALID");
            assert!(expected.get("routeKey").is_none());
        }
    }
}

#[test]
fn topology_stays_forty_two_thirteen() {
    assert_eq!(COMMAND_NAMES.len(), 51);
    assert_eq!(CAPABILITY_COMMANDS.len(), 17);
}

#[test]
fn fixture_root_source_and_js_origins() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-03-042")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!SOURCE.contains("getaddrinfo"));
    assert!(!SOURCE.contains("fn send"));
    assert!(!SOURCE.contains("fn connect"));
    assert!(!SOURCE.contains("fn dns"));
    let model = model_source_blob();
    assert!(!model.contains(OPENAI_ORIGIN));
    assert!(!model.contains(ANTHROPIC_ORIGIN));
}

#[test]
fn lookup_fixture_cases() {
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
