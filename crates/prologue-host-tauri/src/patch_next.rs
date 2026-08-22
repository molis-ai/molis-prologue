//! Host-internal SCAN capture then RESULT inject of the next snapshot.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_result_snapshot::materialize_result_snapshot;
use super::patch_scan::preflight_held_capture;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const NEXT_KEYS: [&str; 12] = [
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
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchNextFault {
    pub code: &'static str,
}

impl PatchNextFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn preflight_held_capture_then_result(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchNextFault> {
    let (scan_payload, proposal_ref, result_key) = decode_next(payload)?;
    let capture = preflight_held_capture(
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
    .map_err(|error| PatchNextFault::new(error.code))?;
    let snapshot_ref = capture
        .get("ref")
        .cloned()
        .ok_or(PatchNextFault::new("PATCH_UNAVAILABLE"))?;
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("proposalRef".to_owned(), proposal_ref);
    body.insert("snapshotRef".to_owned(), snapshot_ref);
    body.insert("idempotencyKey".to_owned(), Value::String(result_key));
    materialize_result_snapshot(
        proposals,
        snapshots,
        proposal_authority,
        checkpoint_authority,
        &Value::Object(body),
    )
    .map_err(|error| PatchNextFault::new(error.code))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchNextFault> {
    let object = value
        .as_object()
        .ok_or(PatchNextFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchNextFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchNextFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchNextFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchNextFault::new("PATCH_INVALID"));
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

fn decode_next(payload: &Value) -> Result<(Value, Value, String), PatchNextFault> {
    let body = exact(payload, &NEXT_KEYS)?;
    let result_key = owner_part(body.get("resultIdempotencyKey"))?;
    if !is_safe_ascii(result_key) {
        return Err(PatchNextFault::new("PATCH_INVALID"));
    }
    let proposal_ref = body.get("proposalRef").expect("closed proposalRef").clone();
    let mut scan_body = body.clone();
    scan_body.remove("resultIdempotencyKey");
    Ok((
        Value::Object(scan_body),
        proposal_ref,
        result_key.to_owned(),
    ))
}
