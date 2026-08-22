//! Host-internal inspect of a held patch proposal then a ready checkpoint
//! snapshot, binding next-content identity. Compiled via `#[path]` in
//! focused tests. Not registered on HostState or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};

const MAX_REVISION: u64 = 2147483647;
const SNAPSHOT_VERSION: &str = "staged-patch-v1";
const PROPOSAL_KIND: &str = "patch-proposal";
const PROPOSAL_PREFIX: &str = "proposal:";
const SNAPSHOT_KIND: &str = "checkpoint-snapshot";
const SNAPSHOT_PREFIX: &str = "snapshot:";

const STAGE_KEYS: [&str; 4] = [
    "schemaVersion",
    "proposalRef",
    "snapshotRef",
    "idempotencyKey",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct StagedPatchFault {
    pub code: &'static str,
}

impl StagedPatchFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct StageRequest {
    proposal_ref: Value,
    snapshot_ref: Value,
}

pub(crate) fn stage_proposal(
    proposals: &PatchProposalState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    checkpoint_authority: &CheckpointAuthority,
    payload: &Value,
) -> Result<Value, StagedPatchFault> {
    let request = decode_stage(payload)?;
    let proposal = proposals
        .inspect(proposal_authority, &inspect_payload(&request.proposal_ref))
        .map_err(|error| StagedPatchFault::new(error.code))?;
    let snapshot = snapshots
        .inspect(
            checkpoint_authority,
            &inspect_payload(&request.snapshot_ref),
        )
        .map_err(|error| StagedPatchFault::new(error.code))?;
    if proposal.get("status") != Some(&Value::from("held")) {
        return Err(StagedPatchFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    if snapshot.get("status") != Some(&Value::from("ready")) {
        return Err(StagedPatchFault::new("CHECKPOINT_SNAPSHOT_REVOKED"));
    }
    if proposal.get("rootRef") != snapshot.get("rootRef") {
        return Err(StagedPatchFault::new("PATCH_ASSERT_MISMATCH"));
    }
    if proposal.get("baseFingerprint") != snapshot.get("bytesHash") {
        return Err(StagedPatchFault::new("PATCH_ASSERT_MISMATCH"));
    }
    staged_fact(&proposal, &snapshot)
}

fn inspect_payload(reference: &Value) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("ref".to_owned(), reference.clone());
    Value::Object(body)
}

fn staged_fact(proposal: &Value, snapshot: &Value) -> Result<Value, StagedPatchFault> {
    let proposal_ref = proposal
        .get("ref")
        .cloned()
        .ok_or(StagedPatchFault::new("PATCH_UNAVAILABLE"))?;
    let snapshot_ref = snapshot
        .get("ref")
        .cloned()
        .ok_or(StagedPatchFault::new("PATCH_UNAVAILABLE"))?;
    let base_fingerprint = proposal
        .get("baseFingerprint")
        .cloned()
        .ok_or(StagedPatchFault::new("PATCH_UNAVAILABLE"))?;
    let next_fingerprint = proposal
        .get("textHash")
        .cloned()
        .ok_or(StagedPatchFault::new("PATCH_UNAVAILABLE"))?;
    let next_logical_size = proposal
        .get("textLength")
        .cloned()
        .ok_or(StagedPatchFault::new("PATCH_UNAVAILABLE"))?;
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("proposalRef".to_owned(), proposal_ref);
    output.insert("snapshotRef".to_owned(), snapshot_ref);
    output.insert("baseFingerprint".to_owned(), base_fingerprint);
    output.insert("nextFingerprint".to_owned(), next_fingerprint);
    output.insert("nextLogicalSize".to_owned(), next_logical_size);
    output.insert("status".to_owned(), Value::from("staged"));
    Ok(Value::Object(output))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, StagedPatchFault> {
    let object = value
        .as_object()
        .ok_or(StagedPatchFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, StagedPatchFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(StagedPatchFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, StagedPatchFault> {
    let value = value.ok_or(StagedPatchFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    value.as_u64().ok_or(StagedPatchFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, StagedPatchFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), StagedPatchFault> {
    let object = exact(
        value.ok_or(StagedPatchFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_typed_ref(
    value: Option<&Value>,
    kind: &str,
    prefix: &str,
) -> Result<(), StagedPatchFault> {
    let (id, revision) = decode_shape_ref(value, kind)?;
    if revision != 1 || !id.starts_with(prefix) {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    Ok(())
}

fn decode_stage(payload: &Value) -> Result<StageRequest, StagedPatchFault> {
    let body = exact(payload, &STAGE_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    decode_typed_ref(body.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_PREFIX)?;
    decode_typed_ref(body.get("snapshotRef"), SNAPSHOT_KIND, SNAPSHOT_PREFIX)?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(StagedPatchFault::new("PATCH_INVALID"));
    }
    Ok(StageRequest {
        proposal_ref: body.get("proposalRef").expect("closed proposalRef").clone(),
        snapshot_ref: body.get("snapshotRef").expect("closed snapshotRef").clone(),
    })
}
