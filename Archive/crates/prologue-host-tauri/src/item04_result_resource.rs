//! Typed Tauri boundary for the optional ITEM-04 ResultResource production store.

use std::collections::BTreeSet;

use base64::{
    Engine as _,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use prologue_host_contract::{canonical_base64, sha256_digest};
use prologue_storage::{
    StorageError,
    item04_result_resource::{
        self, AppendChunkInput, BeginStageInput, ExactRefV1, FinalizeIndexInput, InspectWriteInput,
        ListPublishedInput, PublishInput, ReadChunkInput, ResultResourceRetentionV1,
    },
    resource_crypto::ResourceCryptoError,
    transaction,
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};

use super::{HostState, WireFault, attested_owner, parse_owner, resource_key_authority};

const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
const MAX_REVISION: u32 = 2_147_483_647;
const MAX_LIST_LIMIT: u32 = 200;
const MAX_LINEAGE: usize = 64;

struct DecodedCommand<T> {
    owner: Value,
    input: T,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EmptyInput {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReferenceInput {
    #[serde(rename = "ref")]
    reference: ExactRefV1,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AppendChunkWire {
    stage_ref: String,
    command_fingerprint: String,
    chunk_index: u32,
    expected_durable_bytes: u64,
    bytes_base64: String,
}

pub(crate) fn capabilities(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<EmptyInput>(payload, &["owner"], &[], |_| Ok(()))?;
    with_store(state, command, |store, _| encode(store.capabilities()))
}

pub(crate) fn inspect_write(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<InspectWriteInput>(
        payload,
        &["owner", "idempotencyKey", "commandFingerprint"],
        &[],
        validate_inspect,
    )?;
    with_store(state, command, |store, input| {
        encode(store.inspect_write(input))
    })
}

pub(crate) fn begin_stage(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<BeginStageInput>(
        payload,
        &[
            "owner",
            "idempotencyKey",
            "commandFingerprint",
            "resourceId",
            "sessionRef",
            "expectedHeadRevision",
            "maxBytes",
            "clockReading",
            "sessionFenceDigest",
        ],
        &["attemptFenceDigest"],
        validate_begin,
    )?;
    with_store(state, command, |store, input| {
        encode(store.begin_stage(input))
    })
}

pub(crate) fn append_chunk(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let wire = decode_command::<AppendChunkWire>(
        payload,
        &[
            "owner",
            "stageRef",
            "commandFingerprint",
            "chunkIndex",
            "expectedDurableBytes",
            "bytesBase64",
        ],
        &[],
        validate_append_wire,
    )?;
    let bytes = STANDARD
        .decode(&wire.input.bytes_base64)
        .map_err(|_| invalid_fault())?;
    let command = DecodedCommand {
        owner: wire.owner,
        input: AppendChunkInput {
            stage_ref: wire.input.stage_ref,
            command_fingerprint: wire.input.command_fingerprint,
            chunk_index: wire.input.chunk_index,
            expected_durable_bytes: wire.input.expected_durable_bytes,
            bytes,
        },
    };
    with_store(state, command, |store, input| {
        encode(store.append_chunk(input))
    })
}

pub(crate) fn finalize_index(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<FinalizeIndexInput>(
        payload,
        &[
            "owner",
            "stageRef",
            "commandFingerprint",
            "chunkCount",
            "byteLength",
        ],
        &[],
        validate_finalize,
    )?;
    with_store(state, command, |store, input| {
        encode(store.finalize_index(input))
    })
}

pub(crate) fn publish(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<PublishInput>(
        payload,
        &[
            "owner",
            "stageRef",
            "idempotencyKey",
            "commandFingerprint",
            "expectedHeadRevision",
            "expectedByteLength",
            "expectedContentDigest",
            "manifest",
        ],
        &[],
        validate_publish,
    )?;
    with_store(state, command, |store, input| encode(store.publish(input)))
}

pub(crate) fn get_published(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<ReferenceInput>(payload, &["owner", "ref"], &[], |input| {
        validate_ref(&input.reference, "result-resource")
    })?;
    with_store(state, command, |store, input| {
        encode(store.get_published(&input.reference))
    })
}

pub(crate) fn get_control(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<ReferenceInput>(payload, &["owner", "ref"], &[], |input| {
        validate_ref(&input.reference, "result-resource")
    })?;
    with_store(state, command, |store, input| {
        encode(store.get_control(&input.reference))
    })
}

pub(crate) fn list_published(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<ListPublishedInput>(
        payload,
        &["owner", "sessionRef", "limit", "snapshotWallTimeMs"],
        &["kinds", "retentionKinds", "cursor"],
        validate_list,
    )?;
    with_store(state, command, |store, input| {
        encode(store.list_published(input))
    })
}

pub(crate) fn read_chunk(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let command = decode_command::<ReadChunkInput>(
        payload,
        &[
            "owner",
            "manifest",
            "offset",
            "length",
            "responseChunkIndex",
        ],
        &[],
        validate_read,
    )?;
    with_store(state, command, |store, input| {
        let receipt = store.read_chunk(input).map_err(store_fault)?;
        Ok(json!({
            "chunkIndex": receipt.chunk_index,
            "absoluteOffset": receipt.absolute_offset,
            "bytesBase64": canonical_base64(&receipt.bytes),
            "chunkDigest": receipt.chunk_digest,
            "chunkIndexRootDigest": receipt.chunk_index_root_digest,
        }))
    })
}

fn with_store<T>(
    state: &HostState,
    command: DecodedCommand<T>,
    action: impl FnOnce(
        &item04_result_resource::Item04ResultResourceStorage<'_, '_>,
        &T,
    ) -> Result<Value, WireFault>,
) -> Result<Value, WireFault> {
    let owner = parse_owner(Some(&command.owner))?;
    let owner_digest = attested_owner(state, &owner)?;
    let host_instance_id = state
        .handshakes
        .lock()
        .map_err(|_| WireFault::new("HOST_TRANSPORT_UNAVAILABLE"))?
        .host_instance_id
        .clone();
    let handle = transaction::attach(&state.store, &owner_digest).map_err(store_fault)?;
    let authority = resource_key_authority::attach_resource_key_authority(
        &state.vault,
        &owner_digest,
        &host_instance_id,
    )
    .map_err(crypto_fault)?;
    let store =
        item04_result_resource::attach(&state.store, &handle, &authority).map_err(store_fault)?;
    action(&store, &command.input)
}

fn decode_command<T: DeserializeOwned>(
    payload: &Value,
    required: &[&str],
    optional: &[&str],
    validate: impl FnOnce(&T) -> Result<(), WireFault>,
) -> Result<DecodedCommand<T>, WireFault> {
    let body = payload.as_object().ok_or_else(invalid_fault)?;
    if required.iter().any(|key| !body.contains_key(*key))
        || body
            .keys()
            .any(|key| !required.contains(&key.as_str()) && !optional.contains(&key.as_str()))
        || optional
            .iter()
            .any(|key| body.get(*key).is_some_and(Value::is_null))
    {
        return Err(invalid_fault());
    }
    let owner = body.get("owner").cloned().ok_or_else(invalid_fault)?;
    let mut input = body.clone();
    input.remove("owner");
    let input = serde_json::from_value(Value::Object(input)).map_err(|_| invalid_fault())?;
    validate(&input)?;
    Ok(DecodedCommand { owner, input })
}

fn invalid_fault() -> WireFault {
    WireFault::new("RUNTIME_OPTIONS_INVALID")
}

fn validate_inspect(input: &InspectWriteInput) -> Result<(), WireFault> {
    require_id(&input.idempotency_key)?;
    require_digest(&input.command_fingerprint)
}

fn validate_begin(input: &BeginStageInput) -> Result<(), WireFault> {
    require_id(&input.idempotency_key)?;
    require_digest(&input.command_fingerprint)?;
    require_id(&input.resource_id)?;
    validate_ref(&input.session_ref, "session")?;
    if input.expected_head_revision >= MAX_REVISION
        || !(1..=item04_result_resource::ITEM04_RESULT_RESOURCE_MAX_BYTES)
            .contains(&input.max_bytes)
        || input.clock_reading.wall_time_ms > MAX_SAFE_INTEGER
        || input.clock_reading.monotonic_ms > MAX_SAFE_INTEGER
    {
        return Err(invalid_fault());
    }
    require_id(&input.clock_reading.clock_fingerprint)?;
    require_digest(&input.session_fence_digest)?;
    if let Some(digest) = input.attempt_fence_digest.as_deref() {
        require_digest(digest)?;
    }
    Ok(())
}

fn validate_append_wire(input: &AppendChunkWire) -> Result<(), WireFault> {
    require_id(&input.stage_ref)?;
    require_digest(&input.command_fingerprint)?;
    if input.chunk_index > MAX_REVISION || input.expected_durable_bytes > MAX_SAFE_INTEGER {
        return Err(invalid_fault());
    }
    let bytes = STANDARD
        .decode(&input.bytes_base64)
        .map_err(|_| invalid_fault())?;
    if bytes.is_empty()
        || bytes.len() > item04_result_resource::ITEM04_RESULT_RESOURCE_CHUNK_BYTES
        || STANDARD.encode(&bytes) != input.bytes_base64
    {
        return Err(invalid_fault());
    }
    Ok(())
}

fn validate_finalize(input: &FinalizeIndexInput) -> Result<(), WireFault> {
    require_id(&input.stage_ref)?;
    require_digest(&input.command_fingerprint)?;
    if input.chunk_count > MAX_REVISION
        || input.byte_length > item04_result_resource::ITEM04_RESULT_RESOURCE_MAX_BYTES
    {
        return Err(invalid_fault());
    }
    Ok(())
}

fn validate_publish(input: &PublishInput) -> Result<(), WireFault> {
    require_id(&input.stage_ref)?;
    require_id(&input.idempotency_key)?;
    require_digest(&input.command_fingerprint)?;
    require_digest(&input.expected_content_digest)?;
    if input.expected_head_revision >= MAX_REVISION
        || input.expected_byte_length > item04_result_resource::ITEM04_RESULT_RESOURCE_MAX_BYTES
    {
        return Err(invalid_fault());
    }
    let facts = validate_manifest(&input.manifest, false)?;
    if facts.byte_length != input.expected_byte_length
        || facts.content_digest != input.expected_content_digest
    {
        return Err(invalid_fault());
    }
    Ok(())
}

fn validate_list(input: &ListPublishedInput) -> Result<(), WireFault> {
    validate_ref(&input.session_ref, "session")?;
    if !(1..=MAX_LIST_LIMIT).contains(&input.limit)
        || input.snapshot_wall_time_ms > MAX_SAFE_INTEGER
    {
        return Err(invalid_fault());
    }
    validate_filter(
        input.kinds.as_deref(),
        &["text", "binary", "json", "multimodal", "evidence"],
    )?;
    validate_filter(
        input.retention_kinds.as_deref(),
        &["session", "until", "pinned"],
    )?;
    if let Some(cursor) = input.cursor.as_deref() {
        validate_cursor(cursor)?;
    }
    Ok(())
}

fn validate_read(input: &ReadChunkInput) -> Result<(), WireFault> {
    let facts = validate_manifest(&input.manifest, true)?;
    if input.length == 0
        || input.length as usize > item04_result_resource::ITEM04_RESULT_RESOURCE_CHUNK_BYTES
        || input.response_chunk_index > MAX_REVISION
        || input.offset > MAX_SAFE_INTEGER
        || input
            .offset
            .checked_add(u64::from(input.length))
            .is_none_or(|end| end > facts.byte_length)
    {
        return Err(invalid_fault());
    }
    Ok(())
}

fn validate_filter(values: Option<&[String]>, allowed: &[&str]) -> Result<(), WireFault> {
    if let Some(values) = values {
        if values.is_empty()
            || values.len() > allowed.len()
            || values
                .iter()
                .any(|value| !allowed.contains(&value.as_str()))
            || values.iter().collect::<BTreeSet<_>>().len() != values.len()
        {
            return Err(invalid_fault());
        }
    }
    Ok(())
}

fn validate_cursor(cursor: &str) -> Result<(), WireFault> {
    if cursor.len() != 76 {
        return Err(invalid_fault());
    }
    let bytes = URL_SAFE_NO_PAD
        .decode(cursor)
        .map_err(|_| invalid_fault())?;
    if bytes.len() != 57 || bytes.first() != Some(&1) || URL_SAFE_NO_PAD.encode(&bytes) != cursor {
        return Err(invalid_fault());
    }
    let snapshot = bytes
        .get(1..9)
        .and_then(|bytes| <[u8; 8]>::try_from(bytes).ok())
        .map(u64::from_be_bytes)
        .ok_or_else(invalid_fault)?;
    if snapshot > MAX_SAFE_INTEGER {
        return Err(invalid_fault());
    }
    Ok(())
}

struct ManifestWireFacts {
    byte_length: u64,
    content_digest: String,
}

fn validate_manifest(value: &Value, published: bool) -> Result<ManifestWireFacts, WireFault> {
    let object = value.as_object().ok_or_else(invalid_fault)?;
    let required = [
        "schemaVersion",
        "ref",
        "sessionRef",
        "kind",
        "mediaType",
        "byteLength",
        "contentDigest",
        "chunkSize",
        "chunkCount",
        "chunkIndexRootDigest",
        "lineage",
        "retention",
        "createdAtMs",
        "updatedAtMs",
        "sessionFenceDigest",
    ];
    let optional = [
        "producedByAttemptRef",
        "attemptFenceDigest",
        "manifestDigest",
    ];
    let expected = required.len()
        + usize::from(object.contains_key("producedByAttemptRef"))
        + usize::from(object.contains_key("attemptFenceDigest"))
        + usize::from(object.contains_key("manifestDigest"));
    if object.len() != expected
        || required.iter().any(|key| !object.contains_key(*key))
        || object
            .keys()
            .any(|key| !required.contains(&key.as_str()) && !optional.contains(&key.as_str()))
        || object.get("schemaVersion") != Some(&Value::from(1))
        || object.get("chunkSize")
            != Some(&Value::from(
                item04_result_resource::ITEM04_RESULT_RESOURCE_CHUNK_BYTES as u64,
            ))
        || object.contains_key("manifestDigest") != published
    {
        return Err(invalid_fault());
    }
    validate_ref_value(object.get("ref"), "result-resource")?;
    validate_ref_value(object.get("sessionRef"), "session")?;
    let kind = object.get("kind").and_then(Value::as_str);
    if !matches!(
        kind,
        Some("text" | "binary" | "json" | "multimodal" | "evidence")
    ) {
        return Err(invalid_fault());
    }
    let media_type = object
        .get("mediaType")
        .and_then(Value::as_str)
        .ok_or_else(invalid_fault)?;
    if !valid_media_type(media_type) {
        return Err(invalid_fault());
    }
    let byte_length = safe_u64(object.get("byteLength"))?;
    if byte_length > item04_result_resource::ITEM04_RESULT_RESOURCE_MAX_BYTES {
        return Err(invalid_fault());
    }
    let chunk_count = safe_u32(object.get("chunkCount"))?;
    let expected_chunks = if byte_length == 0 {
        0
    } else {
        ((byte_length - 1) / item04_result_resource::ITEM04_RESULT_RESOURCE_CHUNK_BYTES as u64 + 1)
            as u32
    };
    if chunk_count != expected_chunks {
        return Err(invalid_fault());
    }
    let content_digest = value_digest(object.get("contentDigest"))?;
    value_digest(object.get("chunkIndexRootDigest"))?;
    let lineage = object
        .get("lineage")
        .and_then(Value::as_array)
        .ok_or_else(invalid_fault)?;
    if lineage.len() > MAX_LINEAGE {
        return Err(invalid_fault());
    }
    let mut lineage_refs = BTreeSet::new();
    for reference in lineage {
        let reference = validate_ref_value(Some(reference), "result-resource")?;
        if !lineage_refs.insert((reference.id, reference.revision)) {
            return Err(invalid_fault());
        }
    }
    let retention: ResultResourceRetentionV1 =
        serde_json::from_value(object.get("retention").cloned().ok_or_else(invalid_fault)?)
            .map_err(|_| invalid_fault())?;
    if matches!(retention, ResultResourceRetentionV1::Until { expires_at_ms } if expires_at_ms > MAX_SAFE_INTEGER)
    {
        return Err(invalid_fault());
    }
    let created_at_ms = safe_u64(object.get("createdAtMs"))?;
    let updated_at_ms = safe_u64(object.get("updatedAtMs"))?;
    if updated_at_ms < created_at_ms {
        return Err(invalid_fault());
    }
    value_digest(object.get("sessionFenceDigest"))?;
    let produced = object.get("producedByAttemptRef");
    let attempt_fence = object.get("attemptFenceDigest");
    if produced.is_some() != attempt_fence.is_some() {
        return Err(invalid_fault());
    }
    if let Some(reference) = produced {
        validate_ref_value(Some(reference), "attempt")?;
    }
    if let Some(digest) = attempt_fence {
        value_digest(Some(digest))?;
    }
    if published {
        let actual = value_digest(object.get("manifestDigest"))?;
        let mut without_digest = object.clone();
        without_digest.remove("manifestDigest");
        let canonical =
            serde_json::to_string(&Value::Object(without_digest)).map_err(|_| invalid_fault())?;
        if canonical.len() > 65_536
            || actual
                != sha256_digest(format!("prologue.resource.manifest.v1\0{canonical}").as_bytes())
        {
            return Err(invalid_fault());
        }
    } else if serde_json::to_string(value)
        .map_err(|_| invalid_fault())?
        .len()
        > 65_536
    {
        return Err(invalid_fault());
    }
    Ok(ManifestWireFacts {
        byte_length,
        content_digest,
    })
}

fn valid_media_type(value: &str) -> bool {
    if value.is_empty() || value.len() > 256 {
        return false;
    }
    let mut segments = value.split(';');
    let Some(base) = segments.next() else {
        return false;
    };
    let mut base = base.split('/');
    let Some(type_name) = base.next() else {
        return false;
    };
    let Some(subtype) = base.next() else {
        return false;
    };
    if base.next().is_some() || !media_token(type_name) || !media_token(subtype) {
        return false;
    }
    segments.all(|parameter| {
        let Some((name, value)) = parameter.split_once('=') else {
            return false;
        };
        media_token(name) && media_token(value)
    })
}

fn media_token(value: &str) -> bool {
    !value.is_empty()
        && value.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(
                    byte,
                    b'!' | b'#' | b'$' | b'&' | b'^' | b'_' | b'.' | b'+' | b'-'
                )
        })
}

fn validate_ref_value(value: Option<&Value>, kind: &str) -> Result<ExactRefV1, WireFault> {
    let reference: ExactRefV1 = serde_json::from_value(value.cloned().ok_or_else(invalid_fault)?)
        .map_err(|_| invalid_fault())?;
    validate_ref(&reference, kind)?;
    Ok(reference)
}

fn validate_ref(reference: &ExactRefV1, kind: &str) -> Result<(), WireFault> {
    if reference.kind != kind || reference.revision == 0 || reference.revision > MAX_REVISION {
        return Err(invalid_fault());
    }
    require_id(&reference.id)
}

fn safe_u64(value: Option<&Value>) -> Result<u64, WireFault> {
    value
        .and_then(Value::as_u64)
        .filter(|value| *value <= MAX_SAFE_INTEGER)
        .ok_or_else(invalid_fault)
}

fn safe_u32(value: Option<&Value>) -> Result<u32, WireFault> {
    u32::try_from(safe_u64(value)?).map_err(|_| invalid_fault())
}

fn value_digest(value: Option<&Value>) -> Result<String, WireFault> {
    let digest = value.and_then(Value::as_str).ok_or_else(invalid_fault)?;
    require_digest(digest)?;
    Ok(digest.to_owned())
}

fn require_digest(value: &str) -> Result<(), WireFault> {
    if value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
    {
        Ok(())
    } else {
        Err(invalid_fault())
    }
}

fn require_id(value: &str) -> Result<(), WireFault> {
    let bytes = value.as_bytes();
    if (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
    {
        Ok(())
    } else {
        Err(invalid_fault())
    }
}

fn encode<T: serde::Serialize>(result: Result<T, StorageError>) -> Result<Value, WireFault> {
    serde_json::to_value(result.map_err(store_fault)?)
        .map_err(|_| WireFault::new("HOST_RESPONSE_INVALID"))
}

fn store_fault(error: StorageError) -> WireFault {
    match error {
        StorageError::RevisionConflict { current_revision } => {
            WireFault::revision(current_revision)
        }
        StorageError::OptionsInvalid => WireFault::new("RUNTIME_OPTIONS_INVALID"),
        StorageError::NotFound => WireFault::new("NOT_FOUND"),
        StorageError::CursorInvalid => WireFault::new("CURSOR_INVALID"),
        StorageError::IdempotencyConflict => WireFault::new("IDEMPOTENCY_CONFLICT"),
        StorageError::SequenceConflict => WireFault::new("SEQUENCE_CONFLICT"),
        StorageError::Corrupt | StorageError::ReconciliationRequired => {
            WireFault::new("STORAGE_CORRUPT")
        }
        StorageError::Unavailable => WireFault::new("STORAGE_UNAVAILABLE"),
        _ => WireFault::new("STORAGE_UNAVAILABLE"),
    }
}

fn crypto_fault(error: ResourceCryptoError) -> WireFault {
    match error {
        ResourceCryptoError::OptionsInvalid => WireFault::new("RUNTIME_OPTIONS_INVALID"),
        ResourceCryptoError::Unavailable => WireFault::new("STORAGE_UNAVAILABLE"),
        ResourceCryptoError::IntegrityFailed => WireFault::new("STORAGE_CORRUPT"),
    }
}
