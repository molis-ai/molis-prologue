//! Host-internal same-command Write path assert then disk capture.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::checkpoint_capture::capture_from_path;
use super::root_guard::{
    assert_path, FrozenGrantSnapshot, GrantSnapshotProvider, HostPrivateGrant, OpaquePathKind,
    PathAssertMode, RootCapability,
};
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const DIGEST_PREFIX: &str = "sha256:";
const MAX_REVISION: u64 = 2147483647;

const GATE_KEYS: [&str; 10] = [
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
];

const CAPTURE_KEYS: [&str; 7] = [
    "schemaVersion",
    "checkpointId",
    "rootRef",
    "pathRef",
    "relativeSegments",
    "targetFingerprint",
    "idempotencyKey",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchPreflightFault {
    pub code: &'static str,
}

impl PatchPreflightFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct GateFacts {
    lease_id: String,
    root_id: String,
    root_revision: u32,
    mode: String,
    digest: String,
    relative_segments: Vec<String>,
    target_fingerprint: String,
    capture_payload: Value,
}

pub(crate) fn preflight_capture_with_write_lease(
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchPreflightFault> {
    let facts = decode_gate(payload)?;
    leases
        .assert_active(
            lease_authority,
            &facts.lease_id,
            &facts.root_id,
            facts.root_revision,
            &facts.mode,
            &facts.digest,
            now_ms,
        )
        .map_err(|error| PatchPreflightFault::new(error.code))?;
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let live: &dyn GrantSnapshotProvider = &live;
    let guarded = assert_path(
        Some(grant),
        grant.revision,
        RootCapability::Write,
        &facts.relative_segments,
        &facts.target_fingerprint,
        PathAssertMode::Existing,
        live,
    )
    .map_err(|error| PatchPreflightFault::new(error.code))?;
    if guarded.kind != OpaquePathKind::File {
        return Err(PatchPreflightFault::new("PATH_UNSUPPORTED_TYPE"));
    }
    capture_from_path(
        snapshots,
        checkpoint_authority,
        grant,
        &facts.capture_payload,
    )
    .map_err(|error| PatchPreflightFault::new(error.code))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchPreflightFault> {
    let object = value
        .as_object()
        .ok_or(PatchPreflightFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchPreflightFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchPreflightFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn is_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with(DIGEST_PREFIX)
        && value[DIGEST_PREFIX.len()..]
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchPreflightFault> {
    let value = value.ok_or(PatchPreflightFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchPreflightFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchPreflightFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchPreflightFault> {
    let object = exact(
        value.ok_or(PatchPreflightFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_segments(value: Option<&Value>) -> Result<Vec<String>, PatchPreflightFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or(PatchPreflightFault::new("PATCH_INVALID"))?;
    let mut segments = Vec::with_capacity(array.len());
    for item in array {
        let text = item
            .as_str()
            .ok_or(PatchPreflightFault::new("PATCH_INVALID"))?;
        segments.push(text.to_owned());
    }
    Ok(segments)
}

fn capture_subset(body: &Map<String, Value>) -> Value {
    let mut subset = Map::new();
    for key in CAPTURE_KEYS {
        subset.insert(
            key.to_owned(),
            body.get(key).expect("closed capture key").clone(),
        );
    }
    Value::Object(subset)
}

fn decode_gate(payload: &Value) -> Result<GateFacts, PatchPreflightFault> {
    let body = exact(payload, &GATE_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    let (lease_id, _) = decode_shape_ref(body.get("leaseRef"), "sandbox-lease")?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let mode = owner_part(body.get("mode"))?;
    let digest = owner_part(body.get("expectedCapabilityDigest"))?;
    if !is_digest(digest) {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    let relative_segments = decode_segments(body.get("relativeSegments"))?;
    let target_fingerprint = owner_part(body.get("targetFingerprint"))?;
    if !is_digest(target_fingerprint) {
        return Err(PatchPreflightFault::new("PATCH_INVALID"));
    }
    Ok(GateFacts {
        lease_id,
        root_id,
        root_revision,
        mode: mode.to_owned(),
        digest: digest.to_owned(),
        relative_segments,
        target_fingerprint: target_fingerprint.to_owned(),
        capture_payload: capture_subset(body),
    })
}
