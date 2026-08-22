//! Host-internal MATCH then NEXT capture+RESULT of the next snapshot.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use super::patch_next::preflight_held_capture_then_result;
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_queue_match::assert_head_held_proposal;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const SEAL_KEYS: [&str; 13] = [
    "schemaVersion",
    "checkpointId",
    "rootRef",
    "pathRef",
    "relativeSegments",
    "targetFingerprint",
    "idempotencyKey",
    "leaseRef",
    "mode",
    "expectedCapabilityDigest",
    "proposalRef",
    "resultIdempotencyKey",
    "queueRef",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchSealFault {
    pub code: &'static str,
}

impl PatchSealFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn assert_head_then_result(
    queue: &FileMutationQueueState,
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    queue_authority: &QueueAuthority,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchSealFault> {
    let (match_payload, next_payload) = decode_seal(payload)?;
    assert_head_held_proposal(
        queue,
        proposals,
        queue_authority,
        proposal_authority,
        &match_payload,
    )
    .map_err(|error| PatchSealFault::new(error.code))?;
    preflight_held_capture_then_result(
        proposals,
        leases,
        snapshots,
        proposal_authority,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        &next_payload,
    )
    .map_err(|error| PatchSealFault::new(error.code))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchSealFault> {
    let object = value
        .as_object()
        .ok_or(PatchSealFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchSealFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchSealFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchSealFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchSealFault::new("PATCH_INVALID"));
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

fn decode_seal(payload: &Value) -> Result<(Value, Value), PatchSealFault> {
    let body = exact(payload, &SEAL_KEYS)?;
    let result_key = owner_part(body.get("resultIdempotencyKey"))?;
    if !is_safe_ascii(result_key) {
        return Err(PatchSealFault::new("PATCH_INVALID"));
    }
    let mut match_body = Map::new();
    match_body.insert(
        "schemaVersion".to_owned(),
        body.get("schemaVersion")
            .expect("closed schemaVersion")
            .clone(),
    );
    match_body.insert(
        "queueRef".to_owned(),
        body.get("queueRef").expect("closed queueRef").clone(),
    );
    match_body.insert(
        "proposalRef".to_owned(),
        body.get("proposalRef").expect("closed proposalRef").clone(),
    );
    match_body.insert(
        "idempotencyKey".to_owned(),
        body.get("idempotencyKey")
            .expect("closed idempotencyKey")
            .clone(),
    );
    let mut next_body = body.clone();
    next_body.remove("queueRef");
    Ok((Value::Object(match_body), Value::Object(next_body)))
}
