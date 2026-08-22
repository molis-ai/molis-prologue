//! Host-internal SCAN capture then STAGE fingerprint CAS.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_scan::preflight_held_capture;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};
use super::staged_patch::stage_proposal;

const SCAN_KEYS: [&str; 11] = [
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
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchLockFault {
    pub code: &'static str,
}

impl PatchLockFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn preflight_held_capture_then_stage(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchLockFault> {
    let (proposal_ref, idempotency_key) = decode_scan_keys(payload)?;
    let capture = preflight_held_capture(
        proposals,
        leases,
        snapshots,
        proposal_authority,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        payload,
    )
    .map_err(|error| PatchLockFault::new(error.code))?;
    let snapshot_ref = capture
        .get("ref")
        .cloned()
        .ok_or(PatchLockFault::new("PATCH_UNAVAILABLE"))?;
    let mut stage_body = Map::new();
    stage_body.insert("schemaVersion".to_owned(), Value::from(1));
    stage_body.insert("proposalRef".to_owned(), proposal_ref);
    stage_body.insert("snapshotRef".to_owned(), snapshot_ref);
    stage_body.insert("idempotencyKey".to_owned(), idempotency_key);
    stage_proposal(
        proposals,
        snapshots,
        proposal_authority,
        checkpoint_authority,
        &Value::Object(stage_body),
    )
    .map_err(|error| PatchLockFault::new(error.code))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchLockFault> {
    let object = value
        .as_object()
        .ok_or(PatchLockFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchLockFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn decode_scan_keys(payload: &Value) -> Result<(Value, Value), PatchLockFault> {
    let body = exact(payload, &SCAN_KEYS)?;
    Ok((
        body.get("proposalRef").expect("closed proposalRef").clone(),
        body.get("idempotencyKey")
            .expect("closed idempotencyKey")
            .clone(),
    ))
}
