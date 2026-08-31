use std::collections::BTreeSet;

use prologue_host_contract::{
    canonical_base64, canonical_host_manifest_digest, canonical_host_manifest_preimage,
    canonical_identity_proof_json, canonical_u64, command_set, decode_canonical_base64,
    full_command_set, parse_canonical_u64, sha256_digest, validate_error, validate_request,
    validate_success, CAPABILITY_COMMANDS, COMMAND_NAMES, DEFAULT_COMMAND_NAMES, FULL_COMMAND_IDS,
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
    assert_eq!(COMMAND_NAMES.len(), 66);
    assert_eq!(FULL_COMMAND_IDS.len(), 66);
    assert_eq!(command_set().len(), 66);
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
    assert!(validate_error(&json!({
        "schemaVersion": 1,
        "status": "error",
        "error": {
            "code": "REVISION_CONFLICT",
            "retry": "never",
            "recovery": "retry_with_current_state",
            "currentRevision": 1
        }
    }))
    .is_ok());
    assert!(validate_error(&json!({
        "schemaVersion": 1,
        "status": "error",
        "error": {
            "code": "NOT_FOUND",
            "retry": "never",
            "recovery": "retry_with_current_state",
            "currentRevision": 1
        }
    }))
    .is_err());
    assert!(validate_error(&json!({
        "schemaVersion": 1,
        "status": "error",
        "error": {
            "code": "ROOT_REVISION_CONFLICT",
            "retry": "never",
            "recovery": "inspect_root",
            "currentRevision": 2
        }
    }))
    .is_ok());
}

#[test]
fn production_manifest_digest_uses_ctr_key_order_not_serde_map_order() {
    let host_instance_id = "host:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    let attestation_ref = "attestation:prologue-host-v1";
    let canonical = canonical_host_manifest_preimage(host_instance_id, "macos", attestation_ref, 0);
    assert!(canonical.starts_with("prologue-host-manifest-v1\0"));
    assert!(canonical
        .contains("{\"id\":\"authorization-grant@1\",\"major\":1,\"minor\":0,\"commandIds\":["));
    let btree_row = serde_json::to_string(&json!({
        "id": "clock.monotonic@1",
        "major": 1,
        "minor": 0,
        "commandIds": ["plugin:prologue-host|clock_sample_v1"],
    }))
    .expect("row json");
    assert_ne!(
        btree_row,
        "{\"id\":\"clock.monotonic@1\",\"major\":1,\"minor\":0,\"commandIds\":[\"plugin:prologue-host|clock_sample_v1\"]}"
    );
    let capabilities = CAPABILITY_COMMANDS
        .iter()
        .map(|(id, commands)| json!({ "id": id, "major": 1, "minor": 0, "commandIds": commands }))
        .collect::<Vec<_>>();
    let btree_preimage = format!(
        "prologue-host-manifest-v1\0{{\"schemaVersion\":1,\"protocol\":{{\"major\":1,\"minor\":0}},\"hostInstanceId\":{},\"platform\":\"macos\",\"capabilities\":{},\"attestationRef\":{}}}",
        serde_json::to_string(host_instance_id).unwrap(),
        serde_json::to_string(&capabilities).unwrap(),
        serde_json::to_string(attestation_ref).unwrap(),
    );
    let digest = canonical_host_manifest_digest(host_instance_id, "macos", attestation_ref, 0);
    assert_eq!(digest, sha256_digest(canonical.as_bytes()));
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../packages/sdk/test/fixtures/item-02/production-host-manifest-digest-v1.json"
    ))
    .expect("production manifest fixture");
    assert_eq!(
        digest,
        fixture
            .get("expectedDigest")
            .and_then(serde_json::Value::as_str)
            .expect("expectedDigest")
    );
    assert_ne!(digest, sha256_digest(btree_preimage.as_bytes()));
    assert_eq!(digest.len(), "sha256:".len() + 64);
    assert_eq!(CAPABILITY_COMMANDS.len(), 20);
    let proof = canonical_identity_proof_json(
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "owner:alice",
        "runtime:one",
        "proof:pending",
    );
    assert_eq!(
        proof,
        "{\"clientHandshakeNonce\":\"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\",\"ownerSubjectId\":\"owner:alice\",\"runtimeInstanceId\":\"runtime:one\",\"proofRef\":\"proof:pending\"}"
    );
}
