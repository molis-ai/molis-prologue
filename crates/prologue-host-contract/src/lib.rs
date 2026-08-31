//! Closed protocol-v1 primitives shared by the Tauri plugin and its storage owner.
//! This crate deliberately contains no operating-system, Tauri, database, or key
//! authority.

use std::collections::BTreeSet;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use thiserror::Error;

pub const PLUGIN_IDENTIFIER: &str = "prologue-host";
pub const WIRE_SCHEMA_VERSION: u8 = 1;

/// The closed command set. The names are intentionally sorted by Unicode code
/// unit (equivalent to byte order for this ASCII-only set).
pub const COMMAND_NAMES: [&str; 66] = [
    "atomic_batch_v1",
    "atomic_commit_v1",
    "atomic_get_v1",
    "atomic_list_v1",
    "authorization_grant_inspect_v1",
    "authorization_grant_issue_v1",
    "authorization_grant_revoke_v1",
    "cancel_program_v1",
    "clock_sample_v1",
    "dispatch_fence_inspect_v1",
    "dispatch_fence_issue_v1",
    "dispatch_fence_revoke_v1",
    "execute_program_v1",
    "file_commit_patch_v1",
    "file_find_v1",
    "file_grep_v1",
    "file_list_v1",
    "file_prepare_patch_v1",
    "file_read_text_v1",
    "handshake_v1",
    "host_sandbox_apply_v1",
    "host_sandbox_assert_v1",
    "host_sandbox_capabilities_v1",
    "host_sandbox_revoke_v1",
    "item04_result_resource_append_chunk_v1",
    "item04_result_resource_begin_stage_v1",
    "item04_result_resource_capabilities_v1",
    "item04_result_resource_finalize_index_v1",
    "item04_result_resource_get_control_v1",
    "item04_result_resource_get_published_v1",
    "item04_result_resource_inspect_write_v1",
    "item04_result_resource_list_published_v1",
    "item04_result_resource_publish_v1",
    "item04_result_resource_read_chunk_v1",
    "item04_session_commit_v1",
    "item04_session_get_v1",
    "journal_append_v1",
    "journal_read_v1",
    "lease_acquire_v1",
    "lease_release_v1",
    "lease_renew_v1",
    "model_network_cancel_v1",
    "model_network_execute_v1",
    "model_network_inspect_v1",
    "model_network_prepare_v1",
    "permission_rule_set_reference_inspect_v1",
    "permission_rule_set_tombstone_v1",
    "permission_snapshot_get_v1",
    "permission_snapshot_publish_v1",
    "policy_receipt_inspect_v1",
    "policy_receipt_issue_v1",
    "policy_receipt_revoke_v1",
    "root_inspect_v1",
    "root_reauthorize_v1",
    "root_request_v1",
    "root_revoke_v1",
    "schema_apply_v1",
    "schema_inspect_v1",
    "secure_authorize_use_v1",
    "secure_begin_stage_v1",
    "secure_destroy_v1",
    "secure_inspect_stage_v1",
    "secure_list_unpublished_v1",
    "secure_provision_key_scope_v1",
    "secure_publish_v1",
    "secure_write_v1",
];

pub const FULL_COMMAND_IDS: [&str; 66] = [
    "plugin:prologue-host|atomic_batch_v1",
    "plugin:prologue-host|atomic_commit_v1",
    "plugin:prologue-host|atomic_get_v1",
    "plugin:prologue-host|atomic_list_v1",
    "plugin:prologue-host|authorization_grant_inspect_v1",
    "plugin:prologue-host|authorization_grant_issue_v1",
    "plugin:prologue-host|authorization_grant_revoke_v1",
    "plugin:prologue-host|cancel_program_v1",
    "plugin:prologue-host|clock_sample_v1",
    "plugin:prologue-host|dispatch_fence_inspect_v1",
    "plugin:prologue-host|dispatch_fence_issue_v1",
    "plugin:prologue-host|dispatch_fence_revoke_v1",
    "plugin:prologue-host|execute_program_v1",
    "plugin:prologue-host|file_commit_patch_v1",
    "plugin:prologue-host|file_find_v1",
    "plugin:prologue-host|file_grep_v1",
    "plugin:prologue-host|file_list_v1",
    "plugin:prologue-host|file_prepare_patch_v1",
    "plugin:prologue-host|file_read_text_v1",
    "plugin:prologue-host|handshake_v1",
    "plugin:prologue-host|host_sandbox_apply_v1",
    "plugin:prologue-host|host_sandbox_assert_v1",
    "plugin:prologue-host|host_sandbox_capabilities_v1",
    "plugin:prologue-host|host_sandbox_revoke_v1",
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
    "plugin:prologue-host|item04_session_commit_v1",
    "plugin:prologue-host|item04_session_get_v1",
    "plugin:prologue-host|journal_append_v1",
    "plugin:prologue-host|journal_read_v1",
    "plugin:prologue-host|lease_acquire_v1",
    "plugin:prologue-host|lease_release_v1",
    "plugin:prologue-host|lease_renew_v1",
    "plugin:prologue-host|model_network_cancel_v1",
    "plugin:prologue-host|model_network_execute_v1",
    "plugin:prologue-host|model_network_inspect_v1",
    "plugin:prologue-host|model_network_prepare_v1",
    "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
    "plugin:prologue-host|permission_rule_set_tombstone_v1",
    "plugin:prologue-host|permission_snapshot_get_v1",
    "plugin:prologue-host|permission_snapshot_publish_v1",
    "plugin:prologue-host|policy_receipt_inspect_v1",
    "plugin:prologue-host|policy_receipt_issue_v1",
    "plugin:prologue-host|policy_receipt_revoke_v1",
    "plugin:prologue-host|root_inspect_v1",
    "plugin:prologue-host|root_reauthorize_v1",
    "plugin:prologue-host|root_request_v1",
    "plugin:prologue-host|root_revoke_v1",
    "plugin:prologue-host|schema_apply_v1",
    "plugin:prologue-host|schema_inspect_v1",
    "plugin:prologue-host|secure_authorize_use_v1",
    "plugin:prologue-host|secure_begin_stage_v1",
    "plugin:prologue-host|secure_destroy_v1",
    "plugin:prologue-host|secure_inspect_stage_v1",
    "plugin:prologue-host|secure_list_unpublished_v1",
    "plugin:prologue-host|secure_provision_key_scope_v1",
    "plugin:prologue-host|secure_publish_v1",
    "plugin:prologue-host|secure_write_v1",
];

pub const DEFAULT_COMMAND_NAMES: [&str; 16] = [
    "atomic_commit_v1",
    "atomic_get_v1",
    "atomic_list_v1",
    "clock_sample_v1",
    "handshake_v1",
    "journal_append_v1",
    "journal_read_v1",
    "lease_acquire_v1",
    "lease_release_v1",
    "lease_renew_v1",
    "schema_apply_v1",
    "schema_inspect_v1",
    "secure_authorize_use_v1",
    "secure_destroy_v1",
    "secure_provision_key_scope_v1",
    "secure_write_v1",
];

pub const CAPABILITY_COMMANDS: [(&str, &[&str]); 20] = [
    (
        "authorization-grant@1",
        &[
            "plugin:prologue-host|authorization_grant_inspect_v1",
            "plugin:prologue-host|authorization_grant_issue_v1",
            "plugin:prologue-host|authorization_grant_revoke_v1",
        ],
    ),
    (
        "authorized-root@1",
        &[
            "plugin:prologue-host|root_inspect_v1",
            "plugin:prologue-host|root_reauthorize_v1",
            "plugin:prologue-host|root_request_v1",
            "plugin:prologue-host|root_revoke_v1",
        ],
    ),
    (
        "clock.monotonic@1",
        &["plugin:prologue-host|clock_sample_v1"],
    ),
    (
        "dispatch-fence@1",
        &[
            "plugin:prologue-host|dispatch_fence_inspect_v1",
            "plugin:prologue-host|dispatch_fence_issue_v1",
            "plugin:prologue-host|dispatch_fence_revoke_v1",
        ],
    ),
    (
        "execute-program@1",
        &[
            "plugin:prologue-host|cancel_program_v1",
            "plugin:prologue-host|execute_program_v1",
        ],
    ),
    (
        "file-read@1",
        &[
            "plugin:prologue-host|file_find_v1",
            "plugin:prologue-host|file_grep_v1",
            "plugin:prologue-host|file_list_v1",
            "plugin:prologue-host|file_read_text_v1",
        ],
    ),
    (
        "file-write@1",
        &[
            "plugin:prologue-host|file_commit_patch_v1",
            "plugin:prologue-host|file_prepare_patch_v1",
        ],
    ),
    (
        "host-sandbox@1",
        &[
            "plugin:prologue-host|host_sandbox_apply_v1",
            "plugin:prologue-host|host_sandbox_assert_v1",
            "plugin:prologue-host|host_sandbox_capabilities_v1",
            "plugin:prologue-host|host_sandbox_revoke_v1",
        ],
    ),
    (
        "item04-result-resource@1",
        &[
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
        ],
    ),
    (
        "item04-session@1",
        &[
            "plugin:prologue-host|item04_session_commit_v1",
            "plugin:prologue-host|item04_session_get_v1",
        ],
    ),
    (
        "model.network@1",
        &[
            "plugin:prologue-host|model_network_cancel_v1",
            "plugin:prologue-host|model_network_execute_v1",
            "plugin:prologue-host|model_network_inspect_v1",
            "plugin:prologue-host|model_network_prepare_v1",
        ],
    ),
    (
        "permission-snapshot-relation@1",
        &[
            "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
            "plugin:prologue-host|permission_rule_set_tombstone_v1",
            "plugin:prologue-host|permission_snapshot_get_v1",
            "plugin:prologue-host|permission_snapshot_publish_v1",
        ],
    ),
    (
        "policy-receipt@1",
        &[
            "plugin:prologue-host|policy_receipt_inspect_v1",
            "plugin:prologue-host|policy_receipt_issue_v1",
            "plugin:prologue-host|policy_receipt_revoke_v1",
        ],
    ),
    (
        "secure-content-stage@1",
        &[
            "plugin:prologue-host|secure_begin_stage_v1",
            "plugin:prologue-host|secure_inspect_stage_v1",
            "plugin:prologue-host|secure_list_unpublished_v1",
            "plugin:prologue-host|secure_publish_v1",
        ],
    ),
    (
        "secure-content@1",
        &[
            "plugin:prologue-host|secure_authorize_use_v1",
            "plugin:prologue-host|secure_destroy_v1",
            "plugin:prologue-host|secure_provision_key_scope_v1",
            "plugin:prologue-host|secure_write_v1",
        ],
    ),
    (
        "storage.atomic-batch@1",
        &["plugin:prologue-host|atomic_batch_v1"],
    ),
    (
        "storage.atomic@1",
        &[
            "plugin:prologue-host|atomic_commit_v1",
            "plugin:prologue-host|atomic_get_v1",
            "plugin:prologue-host|atomic_list_v1",
        ],
    ),
    (
        "storage.journal@1",
        &[
            "plugin:prologue-host|journal_append_v1",
            "plugin:prologue-host|journal_read_v1",
        ],
    ),
    (
        "storage.lease@1",
        &[
            "plugin:prologue-host|lease_acquire_v1",
            "plugin:prologue-host|lease_release_v1",
            "plugin:prologue-host|lease_renew_v1",
        ],
    ),
    (
        "storage.schema-migration@1",
        &[
            "plugin:prologue-host|schema_apply_v1",
            "plugin:prologue-host|schema_inspect_v1",
        ],
    ),
];

pub const BOOTSTRAP_COMMAND: &str = "plugin:prologue-host|handshake_v1";

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ProtocolError {
    #[error("HOST_RESPONSE_INVALID")]
    ResponseInvalid,
    #[error("HOST_MANIFEST_INVALID")]
    ManifestInvalid,
    #[error("HOST_PROTOCOL_INCOMPATIBLE")]
    ProtocolIncompatible,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RequestEnvelope {
    pub schema_version: u8,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SuccessEnvelope {
    pub schema_version: u8,
    pub status: String,
    pub value: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ErrorEnvelope {
    pub schema_version: u8,
    pub status: String,
    pub error: WireError,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WireError {
    pub code: String,
    pub retry: String,
    pub recovery: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safe_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cause_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_revision: Option<u32>,
}

pub fn request(payload: Value) -> RequestEnvelope {
    RequestEnvelope {
        schema_version: WIRE_SCHEMA_VERSION,
        payload,
    }
}

pub fn success(value: Value) -> SuccessEnvelope {
    SuccessEnvelope {
        schema_version: WIRE_SCHEMA_VERSION,
        status: "ok".to_owned(),
        value,
    }
}

pub fn typed_error(code: &str, retry: &str, recovery: &str) -> ErrorEnvelope {
    ErrorEnvelope {
        schema_version: WIRE_SCHEMA_VERSION,
        status: "error".to_owned(),
        error: WireError {
            code: code.to_owned(),
            retry: retry.to_owned(),
            recovery: recovery.to_owned(),
            safe_ref: None,
            cause_ref: None,
            current_revision: None,
        },
    }
}

pub fn validate_request(value: &Value) -> Result<&Map<String, Value>, ProtocolError> {
    let object = exact_object(value, &["schemaVersion", "payload"])?;
    if object.get("schemaVersion") != Some(&Value::from(WIRE_SCHEMA_VERSION)) {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(object)
}

pub fn validate_success(value: &Value) -> Result<&Map<String, Value>, ProtocolError> {
    let object = exact_object(value, &["schemaVersion", "status", "value"])?;
    if object.get("schemaVersion") != Some(&Value::from(WIRE_SCHEMA_VERSION))
        || object.get("status") != Some(&Value::String("ok".to_owned()))
    {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(object)
}

pub fn validate_error(value: &Value) -> Result<WireError, ProtocolError> {
    let outer = exact_object(value, &["schemaVersion", "status", "error"])?;
    if outer.get("schemaVersion") != Some(&Value::from(WIRE_SCHEMA_VERSION))
        || outer.get("status") != Some(&Value::String("error".to_owned()))
    {
        return Err(ProtocolError::ResponseInvalid);
    }
    let error = outer.get("error").ok_or(ProtocolError::ResponseInvalid)?;
    let wire: WireError =
        serde_json::from_value(error.clone()).map_err(|_| ProtocolError::ResponseInvalid)?;
    if !is_safe_ref(wire.safe_ref.as_deref()) || !is_safe_ref(wire.cause_ref.as_deref()) {
        return Err(ProtocolError::ResponseInvalid);
    }
    if wire.code == "REVISION_CONFLICT" || wire.code == "ROOT_REVISION_CONFLICT" {
        if wire.current_revision.is_none() {
            return Err(ProtocolError::ResponseInvalid);
        }
    } else if wire.current_revision.is_some() {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(wire)
}

pub fn exact_object<'a>(
    value: &'a Value,
    expected_keys: &[&str],
) -> Result<&'a Map<String, Value>, ProtocolError> {
    let object = value.as_object().ok_or(ProtocolError::ResponseInvalid)?;
    if object.len() != expected_keys.len()
        || object
            .keys()
            .any(|key| !expected_keys.contains(&key.as_str()))
        || expected_keys.iter().any(|key| !object.contains_key(*key))
    {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(object)
}

pub fn exact_object_allowing<'a>(
    value: &'a Value,
    required_keys: &[&str],
    allowed_keys: &[&str],
) -> Result<&'a Map<String, Value>, ProtocolError> {
    let object = value.as_object().ok_or(ProtocolError::ResponseInvalid)?;
    if object
        .keys()
        .any(|key| !allowed_keys.contains(&key.as_str()))
        || required_keys.iter().any(|key| !object.contains_key(*key))
    {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(object)
}

pub fn parse_canonical_u64(value: &Value) -> Result<u64, ProtocolError> {
    let source = value.as_str().ok_or(ProtocolError::ResponseInvalid)?;
    if source.is_empty()
        || !source.bytes().all(|byte| byte.is_ascii_digit())
        || (source.len() > 1 && source.starts_with('0'))
    {
        return Err(ProtocolError::ResponseInvalid);
    }
    source
        .parse::<u64>()
        .map_err(|_| ProtocolError::ResponseInvalid)
}

pub fn canonical_u64(value: u64) -> String {
    value.to_string()
}

pub fn decode_canonical_base64(
    value: &Value,
    maximum_bytes: usize,
) -> Result<Vec<u8>, ProtocolError> {
    let source = value.as_str().ok_or(ProtocolError::ResponseInvalid)?;
    if source.contains(['\n', '\r']) {
        return Err(ProtocolError::ResponseInvalid);
    }
    let bytes = STANDARD
        .decode(source)
        .map_err(|_| ProtocolError::ResponseInvalid)?;
    if bytes.len() > maximum_bytes || STANDARD.encode(&bytes) != source {
        return Err(ProtocolError::ResponseInvalid);
    }
    Ok(bytes)
}

pub fn canonical_base64(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}

pub fn sha256_digest(bytes: &[u8]) -> String {
    format!("sha256:{:x}", Sha256::digest(bytes))
}

fn json_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_owned())
}

/// CTR-ITEM-02-002 identity-proof JSON object with fixed key order.
/// `serde_json::Map` / BTreeMap key order is not this alphabet.
pub fn canonical_identity_proof_json(
    client_handshake_nonce: &str,
    owner_subject_id: &str,
    runtime_instance_id: &str,
    proof_ref: &str,
) -> String {
    format!(
        "{{\"clientHandshakeNonce\":{},\"ownerSubjectId\":{},\"runtimeInstanceId\":{},\"proofRef\":{}}}",
        json_string(client_handshake_nonce),
        json_string(owner_subject_id),
        json_string(runtime_instance_id),
        json_string(proof_ref),
    )
}

fn canonical_manifest_capability_row(id: &str, command_ids: &[&str]) -> String {
    let mut commands: Vec<&str> = command_ids.to_vec();
    commands.sort_unstable();
    let command_json = commands
        .iter()
        .map(|command| json_string(command))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "{{\"id\":{},\"major\":1,\"minor\":0,\"commandIds\":[{command_json}]}}",
        json_string(id),
    )
}

/// CTR-ITEM-02-002 manifest preimage. Capability rows and command IDs are
/// sorted by ASCII/code-unit order; object keys are the frozen JS order.
pub fn canonical_host_manifest_preimage(
    host_instance_id: &str,
    platform: &str,
    attestation_ref: &str,
    protocol_minor: u64,
) -> String {
    let mut rows: Vec<(&str, &[&str])> = CAPABILITY_COMMANDS.into_iter().collect();
    rows.sort_by(|left, right| left.0.cmp(right.0));
    let capabilities = rows
        .into_iter()
        .map(|(id, commands)| canonical_manifest_capability_row(id, commands))
        .collect::<Vec<_>>()
        .join(",");
    format!(
        "prologue-host-manifest-v1\0{{\"schemaVersion\":1,\"protocol\":{{\"major\":1,\"minor\":{protocol_minor}}},\"hostInstanceId\":{},\"platform\":{},\"capabilities\":[{capabilities}],\"attestationRef\":{}}}",
        json_string(host_instance_id),
        json_string(platform),
        json_string(attestation_ref),
    )
}

pub fn canonical_host_manifest_digest(
    host_instance_id: &str,
    platform: &str,
    attestation_ref: &str,
    protocol_minor: u64,
) -> String {
    sha256_digest(
        canonical_host_manifest_preimage(
            host_instance_id,
            platform,
            attestation_ref,
            protocol_minor,
        )
        .as_bytes(),
    )
}

pub fn command_set() -> BTreeSet<&'static str> {
    COMMAND_NAMES.into_iter().collect()
}

pub fn full_command_set() -> BTreeSet<&'static str> {
    FULL_COMMAND_IDS.into_iter().collect()
}

fn is_safe_ref(value: Option<&str>) -> bool {
    value.is_none_or(|candidate| {
        !candidate.is_empty()
            && candidate.len() <= 256
            && candidate
                .bytes()
                .enumerate()
                .all(|(index, byte)| match byte {
                    b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' => true,
                    b'.' | b'_' | b':' | b'@' | b'/' | b'-' => index > 0,
                    _ => false,
                })
    })
}
