//! Host-internal LOCK then stored_text then atomic replace.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use std::{
    fs,
    io::Write,
    path::Path,
    sync::atomic::{AtomicU64, Ordering},
};

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::patch_lock::preflight_held_capture_then_stage;
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};
use super::root_guard::{
    assert_path, FrozenGrantSnapshot, GrantSnapshotProvider, HostPrivateGrant, PathAssertMode,
    RootCapability,
};
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const SNAPSHOT_VERSION: &str = "held-text-write-v1";
static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

const SWAP_KEYS: [&str; 12] = [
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
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchSwapFault {
    pub code: &'static str,
}

impl PatchSwapFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct SwapRequest {
    scan_payload: Value,
    relative_segments: Vec<String>,
    target_fingerprint: String,
}

pub(crate) fn apply_held_text_atomically(
    proposals: &PatchProposalState,
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    proposal_authority: &PatchProposalAuthority,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchSwapFault> {
    let request = decode_swap(payload)?;
    let staged = preflight_held_capture_then_stage(
        proposals,
        leases,
        snapshots,
        proposal_authority,
        lease_authority,
        checkpoint_authority,
        grant,
        now_ms,
        &request.scan_payload,
    )
    .map_err(|error| PatchSwapFault::new(error.code))?;
    let proposal_ref = staged
        .get("proposalRef")
        .cloned()
        .ok_or(PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    let snapshot_ref = staged
        .get("snapshotRef")
        .cloned()
        .ok_or(PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    let proposal_id = proposal_ref
        .get("id")
        .and_then(Value::as_str)
        .ok_or(PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    let text = proposals
        .stored_text(proposal_authority, proposal_id)
        .map_err(|error| PatchSwapFault::new(error.code))?;
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let live: &dyn GrantSnapshotProvider = &live;
    let guarded = assert_path(
        Some(grant),
        grant.revision,
        RootCapability::Write,
        &request.relative_segments,
        &request.target_fingerprint,
        PathAssertMode::Existing,
        live,
    )
    .map_err(|error| PatchSwapFault::new(error.code))?;
    replace_target_atomically(guarded.host_path(), &text)?;
    Ok(written_fact(proposal_ref, snapshot_ref))
}

fn written_fact(proposal_ref: Value, snapshot_ref: Value) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("proposalRef".to_owned(), proposal_ref);
    output.insert("snapshotRef".to_owned(), snapshot_ref);
    output.insert("status".to_owned(), Value::from("written"));
    Value::Object(output)
}

fn replace_target_atomically(target: &Path, text: &str) -> Result<(), PatchSwapFault> {
    let parent = target
        .parent()
        .ok_or(PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let temp = parent.join(format!(
        ".prologue-held-text-write-{}-{}",
        std::process::id(),
        seq
    ));
    let result = write_temp(&temp, text).and_then(|()| {
        fs::rename(&temp, target).map_err(|_| PatchSwapFault::new("PATCH_UNAVAILABLE"))
    });
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn write_temp(path: &Path, text: &str) -> Result<(), PatchSwapFault> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    file.write_all(text.as_bytes())
        .map_err(|_| PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    file.sync_all()
        .map_err(|_| PatchSwapFault::new("PATCH_UNAVAILABLE"))?;
    Ok(())
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, PatchSwapFault> {
    let object = value
        .as_object()
        .ok_or(PatchSwapFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchSwapFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchSwapFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchSwapFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchSwapFault::new("PATCH_INVALID"));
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

fn decode_segments(value: Option<&Value>) -> Result<Vec<String>, PatchSwapFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or(PatchSwapFault::new("PATCH_INVALID"))?;
    let mut segments = Vec::with_capacity(array.len());
    for item in array {
        let text = item.as_str().ok_or(PatchSwapFault::new("PATCH_INVALID"))?;
        segments.push(text.to_owned());
    }
    Ok(segments)
}

fn decode_swap(payload: &Value) -> Result<SwapRequest, PatchSwapFault> {
    let body = exact(payload, &SWAP_KEYS)?;
    let write_key = owner_part(body.get("writeIdempotencyKey"))?;
    if !is_safe_ascii(write_key) {
        return Err(PatchSwapFault::new("PATCH_INVALID"));
    }
    let scan_key = owner_part(body.get("idempotencyKey"))?;
    if write_key == scan_key {
        return Err(PatchSwapFault::new("PATCH_INVALID"));
    }
    let target_fingerprint = owner_part(body.get("targetFingerprint"))?;
    let relative_segments = decode_segments(body.get("relativeSegments"))?;
    let mut scan_body = body.clone();
    scan_body.remove("writeIdempotencyKey");
    Ok(SwapRequest {
        scan_payload: Value::Object(scan_body),
        relative_segments,
        target_fingerprint: target_fingerprint.to_owned(),
    })
}
