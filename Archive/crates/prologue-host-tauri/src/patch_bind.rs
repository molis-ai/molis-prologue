//! Host-internal MATCH then LOCK capture+STAGE.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use super::patch_lock::preflight_held_capture_then_stage;
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_queue_match::assert_head_held_proposal;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const BIND_KEYS: [&str; 12] = [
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
    "queueRef",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchBindFault {
    pub code: &'static str,
}

impl PatchBindFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn assert_head_then_lock(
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
) -> Result<Value, PatchBindFault> {
    let (match_payload, scan_payload) = decode_bind(payload)?;
    assert_head_held_proposal(
        queue,
        proposals,
        queue_authority,
        proposal_authority,
        &match_payload,
    )
    .map_err(|error| PatchBindFault::new(error.code))?;
    preflight_held_capture_then_stage(
        proposals,
        leases,
        snapshots,
        proposal_authority,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        &scan_payload,
    )
    .map_err(|error| PatchBindFault::new(error.code))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchBindFault> {
    let object = value
        .as_object()
        .ok_or(PatchBindFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchBindFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn decode_bind(payload: &Value) -> Result<(Value, Value), PatchBindFault> {
    let body = exact(payload, &BIND_KEYS)?;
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
    let mut scan_body = body.clone();
    scan_body.remove("queueRef");
    Ok((Value::Object(match_body), Value::Object(scan_body)))
}
