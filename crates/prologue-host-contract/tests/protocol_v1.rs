use std::collections::BTreeSet;

use prologue_host_contract::{
    COMMAND_NAMES, DEFAULT_COMMAND_NAMES, FULL_COMMAND_IDS, canonical_base64, canonical_u64,
    command_set, decode_canonical_base64, full_command_set, parse_canonical_u64, validate_error,
    validate_request, validate_success,
};
use serde_json::json;

#[test]
fn protocol_fixture_matches_the_closed_command_set() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/protocol-v1.bundle.json"))
            .expect("fixture JSON is valid");
    let commands = fixture["commands"].as_array().expect("commands array");
    let observed: BTreeSet<&str> = commands
        .iter()
        .map(|entry| entry.as_str().expect("string"))
        .collect();
    assert_eq!(observed, full_command_set());
    assert_eq!(COMMAND_NAMES.len(), 61);
    assert_eq!(FULL_COMMAND_IDS.len(), 61);
    assert_eq!(command_set().len(), 61);
    let defaults: Vec<&str> = fixture["defaultCommands"]
        .as_array()
        .expect("default commands")
        .iter()
        .map(|value| value.as_str().expect("string"))
        .collect();
    assert_eq!(defaults, DEFAULT_COMMAND_NAMES);
}

#[test]
fn codec_requires_closed_envelopes_and_canonical_scalars() {
    assert!(validate_request(&json!({ "schemaVersion": 1, "payload": {} })).is_ok());
    assert!(
        validate_request(&json!({ "schemaVersion": 1, "payload": {}, "extra": true })).is_err()
    );
    assert!(validate_success(&json!({ "schemaVersion": 1, "status": "ok", "value": {} })).is_ok());
    assert!(
        validate_success(&json!({ "schemaVersion": 1, "status": "error", "value": {} })).is_err()
    );

    for source in ["0", "1", "18446744073709551615"] {
        assert_eq!(
            canonical_u64(parse_canonical_u64(&json!(source)).expect("canonical")),
            source
        );
    }
    for source in ["00", "-0", "1e0", "18446744073709551616"] {
        assert!(parse_canonical_u64(&json!(source)).is_err());
    }
    assert_eq!(
        canonical_base64(&decode_canonical_base64(&json!("AQID"), 3).expect("base64")),
        "AQID"
    );
    for source in ["A", "AA", "AA=", "AA==\n"] {
        assert!(decode_canonical_base64(&json!(source), 3).is_err());
    }
}

#[test]
fn error_current_revision_relation_is_closed() {
    assert!(
        validate_error(&json!({
            "schemaVersion": 1,
            "status": "error",
            "error": {
                "code": "REVISION_CONFLICT",
                "retry": "never",
                "recovery": "retry_with_current_state",
                "currentRevision": 1
            }
        }))
        .is_ok()
    );
    assert!(
        validate_error(&json!({
            "schemaVersion": 1,
            "status": "error",
            "error": {
                "code": "NOT_FOUND",
                "retry": "never",
                "recovery": "retry_with_current_state",
                "currentRevision": 1
            }
        }))
        .is_err()
    );
    assert!(
        validate_error(&json!({
            "schemaVersion": 1,
            "status": "error",
            "error": {
                "code": "ROOT_REVISION_CONFLICT",
                "retry": "never",
                "recovery": "inspect_root",
                "currentRevision": 2
            }
        }))
        .is_ok()
    );
}
