//! Host-internal MATCH then SWAP atomic replace.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_queue_match::assert_head_held_proposal;
use super::patch_swap::apply_held_text_atomically;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const HEAVE_KEYS: [&str; 13] = [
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
    "writeIdempotencyKey",
    "queueRef",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchHeaveFault {
    pub code: &'static str,
}

impl PatchHeaveFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn assert_head_then_swap(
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
) -> Result<Value, PatchHeaveFault> {
    let (match_payload, swap_payload) = decode_heave(payload)?;
    assert_head_held_proposal(
        queue,
        proposals,
        queue_authority,
        proposal_authority,
        &match_payload,
    )
    .map_err(|error| PatchHeaveFault::new(error.code))?;
    apply_held_text_atomically(
        proposals,
        leases,
        snapshots,
        proposal_authority,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        &swap_payload,
    )
    .map_err(|error| PatchHeaveFault::new(error.code))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchHeaveFault> {
    let object = value
        .as_object()
        .ok_or(PatchHeaveFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchHeaveFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn decode_heave(payload: &Value) -> Result<(Value, Value), PatchHeaveFault> {
    let body = exact(payload, &HEAVE_KEYS)?;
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
    let mut swap_body = body.clone();
    swap_body.remove("queueRef");
    Ok((Value::Object(match_body), Value::Object(swap_body)))
}
