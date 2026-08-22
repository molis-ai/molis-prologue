//! Host-internal inspect of a held patch proposal then a ready checkpoint
//! snapshot, then inject stored UTF-8 text into the next 001-K apply.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};

const MAX_REVISION: u64 = 2147483647;
const PROPOSAL_KIND: &str = "patch-proposal";
const PROPOSAL_PREFIX: &str = "proposal:";
const SNAPSHOT_KIND: &str = "checkpoint-snapshot";
const SNAPSHOT_PREFIX: &str = "snapshot:";

const RESULT_KEYS: [&str; 4] = [
    "schemaVersion",
    "proposalRef",
    "snapshotRef",
    "idempotencyKey",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchResultSnapshotFault {
    pub code: &'static str,
}

impl PatchResultSnapshotFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct ResultRequest {
    proposal_ref: Value,
    snapshot_ref: Value,
    proposal_id: String,
    idempotency_key: String,
}

pub(crate) fn materialize_result_snapshot(
    proposals: &PatchProposalState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    checkpoint_authority: &CheckpointAuthority,
    payload: &Value,
) -> Result<Value, PatchResultSnapshotFault> {
    let request = decode_result(payload)?;
    let proposal = proposals
        .inspect(proposal_authority, &inspect_payload(&request.proposal_ref))
        .map_err(|error| PatchResultSnapshotFault::new(error.code))?;
    let snapshot = snapshots
        .inspect(
            checkpoint_authority,
            &inspect_payload(&request.snapshot_ref),
        )
        .map_err(|error| PatchResultSnapshotFault::new(error.code))?;
    if proposal.get("status") != Some(&Value::from("held")) {
        return Err(PatchResultSnapshotFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    if snapshot.get("status") != Some(&Value::from("ready")) {
        return Err(PatchResultSnapshotFault::new("CHECKPOINT_SNAPSHOT_REVOKED"));
    }
    if proposal.get("rootRef") != snapshot.get("rootRef") {
        return Err(PatchResultSnapshotFault::new("PATCH_ASSERT_MISMATCH"));
    }
    if proposal.get("baseFingerprint") != snapshot.get("bytesHash") {
        return Err(PatchResultSnapshotFault::new("PATCH_ASSERT_MISMATCH"));
    }
    let text = proposals
        .stored_text(proposal_authority, &request.proposal_id)
        .map_err(|error| PatchResultSnapshotFault::new(error.code))?;
    let text_hash = proposal
        .get("textHash")
        .and_then(Value::as_str)
        .ok_or(PatchResultSnapshotFault::new("PATCH_PROTOCOL_INVALID"))?;
    let text_length = proposal
        .get("textLength")
        .and_then(Value::as_u64)
        .ok_or(PatchResultSnapshotFault::new("PATCH_PROTOCOL_INVALID"))?;
    if sha256_digest(text.as_bytes()) != text_hash || text.len() as u64 != text_length {
        return Err(PatchResultSnapshotFault::new("PATCH_PROTOCOL_INVALID"));
    }
    let apply_payload = next_apply_payload(&snapshot, &proposal, &request.idempotency_key)?;
    snapshots
        .apply(checkpoint_authority, &apply_payload, text.as_bytes())
        .map_err(|error| PatchResultSnapshotFault::new(error.code))
}

fn inspect_payload(reference: &Value) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("ref".to_owned(), reference.clone());
    Value::Object(body)
}

fn next_apply_payload(
    snapshot: &Value,
    proposal: &Value,
    idempotency_key: &str,
) -> Result<Value, PatchResultSnapshotFault> {
    let checkpoint_id = snapshot
        .get("checkpointId")
        .cloned()
        .ok_or(PatchResultSnapshotFault::new("PATCH_UNAVAILABLE"))?;
    let root_ref = snapshot
        .get("rootRef")
        .cloned()
        .ok_or(PatchResultSnapshotFault::new("PATCH_UNAVAILABLE"))?;
    let path_ref = snapshot
        .get("pathRef")
        .cloned()
        .ok_or(PatchResultSnapshotFault::new("PATCH_UNAVAILABLE"))?;
    let bytes_hash = proposal
        .get("textHash")
        .cloned()
        .ok_or(PatchResultSnapshotFault::new("PATCH_UNAVAILABLE"))?;
    let logical_size = proposal
        .get("textLength")
        .cloned()
        .ok_or(PatchResultSnapshotFault::new("PATCH_UNAVAILABLE"))?;
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("checkpointId".to_owned(), checkpoint_id);
    body.insert("rootRef".to_owned(), root_ref);
    body.insert("pathRef".to_owned(), path_ref);
    body.insert("bytesHash".to_owned(), bytes_hash);
    body.insert("logicalSize".to_owned(), logical_size);
    body.insert(
        "idempotencyKey".to_owned(),
        Value::String(idempotency_key.to_owned()),
    );
    Ok(Value::Object(body))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchResultSnapshotFault> {
    let object = value
        .as_object()
        .ok_or(PatchResultSnapshotFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchResultSnapshotFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchResultSnapshotFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn is_safe_ascii(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > 256 {
        return false;
    }
    bytes.iter().enumerate().all(|(index, byte)| match byte {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' => true,
        b'.' | b'_' | b':' | b'@' | b'/' | b'-' => index > 0,
        _ => false,
    })
}

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchResultSnapshotFault> {
    let value = value.ok_or(PatchResultSnapshotFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchResultSnapshotFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchResultSnapshotFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchResultSnapshotFault> {
    let object = exact(
        value.ok_or(PatchResultSnapshotFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_typed_ref(
    value: Option<&Value>,
    kind: &str,
    prefix: &str,
) -> Result<String, PatchResultSnapshotFault> {
    let (id, revision) = decode_shape_ref(value, kind)?;
    if revision != 1 || !id.starts_with(prefix) {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    Ok(id)
}

fn decode_result(payload: &Value) -> Result<ResultRequest, PatchResultSnapshotFault> {
    let body = exact(payload, &RESULT_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    let proposal_id = decode_typed_ref(body.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_PREFIX)?;
    decode_typed_ref(body.get("snapshotRef"), SNAPSHOT_KIND, SNAPSHOT_PREFIX)?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(PatchResultSnapshotFault::new("PATCH_INVALID"));
    }
    Ok(ResultRequest {
        proposal_ref: body.get("proposalRef").expect("closed proposalRef").clone(),
        snapshot_ref: body.get("snapshotRef").expect("closed snapshotRef").clone(),
        proposal_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
