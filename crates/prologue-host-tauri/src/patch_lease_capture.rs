//! Host-internal same-command lease check then disk capture into the
//! process-private checkpoint snapshot table. Compiled via `#[path]` in
//! focused tests. Not registered on HostState or as a Tauri command.

use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::checkpoint_capture::capture_from_path;
use super::root_guard::HostPrivateGrant;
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
pub(crate) struct PatchLeaseCaptureFault {
    pub code: &'static str,
}

impl PatchLeaseCaptureFault {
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
    capture_payload: Value,
}

pub(crate) fn capture_with_lease(
    leases: &SandboxLeaseState,
    snapshots: &CheckpointSnapshotState,
    lease_authority: &SandboxAuthority,
    checkpoint_authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchLeaseCaptureFault> {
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
        .map_err(|error| PatchLeaseCaptureFault::new(error.code))?;
    capture_from_path(
        snapshots,
        checkpoint_authority,
        grant,
        &facts.capture_payload,
    )
    .map_err(|error| PatchLeaseCaptureFault::new(error.code))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchLeaseCaptureFault> {
    let object = value
        .as_object()
        .ok_or(PatchLeaseCaptureFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchLeaseCaptureFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchLeaseCaptureFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchLeaseCaptureFault> {
    let value = value.ok_or(PatchLeaseCaptureFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchLeaseCaptureFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchLeaseCaptureFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchLeaseCaptureFault> {
    let object = exact(
        value.ok_or(PatchLeaseCaptureFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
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

fn decode_gate(payload: &Value) -> Result<GateFacts, PatchLeaseCaptureFault> {
    let body = exact(payload, &GATE_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    let (lease_id, _) = decode_shape_ref(body.get("leaseRef"), "sandbox-lease")?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let mode = owner_part(body.get("mode"))?;
    let digest = owner_part(body.get("expectedCapabilityDigest"))?;
    if !is_digest(digest) {
        return Err(PatchLeaseCaptureFault::new("PATCH_INVALID"));
    }
    Ok(GateFacts {
        lease_id,
        root_id,
        root_revision,
        mode: mode.to_owned(),
        digest: digest.to_owned(),
        capture_payload: capture_subset(body),
    })
}
