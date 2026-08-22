//! Host-internal held proposal inspect then Write+CAPTURE.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_preflight::preflight_capture_with_write_lease;
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const MAX_REVISION: u64 = 2147483647;
const PROPOSAL_KIND: &str = "patch-proposal";
const PROPOSAL_PREFIX: &str = "proposal:";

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
pub(crate) struct PatchScanFault {
    pub code: &'static str,
}

impl PatchScanFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn preflight_held_capture(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchScanFault> {
    let (proposal_ref, pair_payload) = decode_scan(payload)?;
    let snapshot = proposals
        .inspect(proposal_authority, &inspect_payload(&proposal_ref))
        .map_err(|error| PatchScanFault::new(error.code))?;
    if snapshot.get("status") != Some(&Value::from("held")) {
        return Err(PatchScanFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    preflight_capture_with_write_lease(
        leases,
        snapshots,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        &pair_payload,
    )
    .map_err(|error| PatchScanFault::new(error.code))
}

fn inspect_payload(reference: &Value) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("ref".to_owned(), reference.clone());
    Value::Object(body)
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchScanFault> {
    let object = value
        .as_object()
        .ok_or(PatchScanFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchScanFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchScanFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchScanFault> {
    let value = value.ok_or(PatchScanFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    value.as_u64().ok_or(PatchScanFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchScanFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_proposal_ref(value: Option<&Value>) -> Result<(), PatchScanFault> {
    let object = exact(
        value.ok_or(PatchScanFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != PROPOSAL_KIND {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    if !id.starts_with(PROPOSAL_PREFIX) {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    let revision = decode_revision(object.get("revision"))?;
    if revision != 1 {
        return Err(PatchScanFault::new("PATCH_INVALID"));
    }
    Ok(())
}

fn decode_scan(payload: &Value) -> Result<(Value, Value), PatchScanFault> {
    let body = exact(payload, &SCAN_KEYS)?;
    decode_proposal_ref(body.get("proposalRef"))?;
    let proposal_ref = body.get("proposalRef").expect("closed proposalRef").clone();
    let mut pair_body = body.clone();
    pair_body.remove("proposalRef");
    Ok((proposal_ref, Value::Object(pair_body)))
}
