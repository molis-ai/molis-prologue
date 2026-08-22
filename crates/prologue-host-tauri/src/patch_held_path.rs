//! Host-internal held proposal inspect then Write path assert.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::patch_write_path::assert_write_path_with_lease;
use super::root_guard::HostPrivateGrant;
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const MAX_REVISION: u64 = 2147483647;
const PROPOSAL_KIND: &str = "patch-proposal";
const PROPOSAL_PREFIX: &str = "proposal:";

const HELD_KEYS: [&str; 10] = [
    "schemaVersion",
    "rootRef",
    "relativeSegments",
    "targetFingerprint",
    "leaseRef",
    "mode",
    "expectedCapabilityDigest",
    "kind",
    "idempotencyKey",
    "proposalRef",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchHeldPathFault {
    pub code: &'static str,
}

impl PatchHeldPathFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

pub(crate) fn assert_held_write_path(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchHeldPathFault> {
    let (proposal_ref, path_payload) = decode_held(payload)?;
    let snapshot = proposals
        .inspect(proposal_authority, &inspect_payload(&proposal_ref))
        .map_err(|error| PatchHeldPathFault::new(error.code))?;
    if snapshot.get("status") != Some(&Value::from("held")) {
        return Err(PatchHeldPathFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    assert_write_path_with_lease(leases, lease_authority, grant, now_ms, &path_payload)
        .map_err(|error| PatchHeldPathFault::new(error.code))
}

fn inspect_payload(reference: &Value) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("ref".to_owned(), reference.clone());
    Value::Object(body)
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchHeldPathFault> {
    let object = value
        .as_object()
        .ok_or(PatchHeldPathFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchHeldPathFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchHeldPathFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchHeldPathFault> {
    let value = value.ok_or(PatchHeldPathFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchHeldPathFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchHeldPathFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_proposal_ref(value: Option<&Value>) -> Result<(), PatchHeldPathFault> {
    let object = exact(
        value.ok_or(PatchHeldPathFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != PROPOSAL_KIND {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    if !id.starts_with(PROPOSAL_PREFIX) {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    let revision = decode_revision(object.get("revision"))?;
    if revision != 1 {
        return Err(PatchHeldPathFault::new("PATCH_INVALID"));
    }
    Ok(())
}

fn decode_held(payload: &Value) -> Result<(Value, Value), PatchHeldPathFault> {
    let body = exact(payload, &HELD_KEYS)?;
    decode_proposal_ref(body.get("proposalRef"))?;
    let proposal_ref = body.get("proposalRef").expect("closed proposalRef").clone();
    let mut path_body = body.clone();
    path_body.remove("proposalRef");
    Ok((proposal_ref, Value::Object(path_body)))
}
