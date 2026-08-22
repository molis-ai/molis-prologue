//! Host-internal same-command lease check then Write path assert.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::root_guard::{
    assert_path, FrozenGrantSnapshot, GrantSnapshotProvider, HostPrivateGrant, OpaquePathKind,
    PathAssertMode, RootCapability,
};
use super::sandbox::{SandboxAuthority, SandboxLeaseState};

const DIGEST_PREFIX: &str = "sha256:";
const MAX_REVISION: u64 = 2147483647;
const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;
const SNAPSHOT_VERSION: &str = "write-path-v1";

const PATH_KEYS: [&str; 9] = [
    "schemaVersion",
    "rootRef",
    "relativeSegments",
    "targetFingerprint",
    "leaseRef",
    "mode",
    "expectedCapabilityDigest",
    "kind",
    "idempotencyKey",
];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchWritePathFault {
    pub code: &'static str,
}

impl PatchWritePathFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct PathFacts {
    lease_id: String,
    root_id: String,
    root_revision: u32,
    mode: String,
    digest: String,
    relative_segments: Vec<String>,
    target_fingerprint: String,
    kind: String,
    root_ref: Value,
}

pub(crate) fn assert_write_path_with_lease(
    leases: &SandboxLeaseState,
    lease_authority: &SandboxAuthority,
    grant: &HostPrivateGrant,
    now_ms: u64,
    payload: &Value,
) -> Result<Value, PatchWritePathFault> {
    let facts = decode_path(payload)?;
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
        .map_err(|error| PatchWritePathFault::new(error.code))?;
    let path_mode = match facts.kind.as_str() {
        "file" => PathAssertMode::Existing,
        "absent-leaf" => PathAssertMode::CreateLeaf,
        _ => return Err(PatchWritePathFault::new("PATCH_INVALID")),
    };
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
        path_mode,
        live,
    )
    .map_err(|error| PatchWritePathFault::new(error.code))?;
    match (facts.kind.as_str(), guarded.kind) {
        ("file", OpaquePathKind::File) => {}
        ("absent-leaf", OpaquePathKind::AbsentLeaf) => {}
        ("file", _) => return Err(PatchWritePathFault::new("PATH_UNSUPPORTED_TYPE")),
        ("absent-leaf", _) => return Err(PatchWritePathFault::new("PATH_STALE")),
        _ => return Err(PatchWritePathFault::new("PATCH_INVALID")),
    }
    Ok(write_path_fact(&facts.root_ref, &facts.kind))
}

fn write_path_fact(root_ref: &Value, kind: &str) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("rootRef".to_owned(), root_ref.clone());
    output.insert("kind".to_owned(), Value::String(kind.to_owned()));
    output.insert("status".to_owned(), Value::from("asserted"));
    Value::Object(output)
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchWritePathFault> {
    let object = value
        .as_object()
        .ok_or(PatchWritePathFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchWritePathFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchWritePathFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchWritePathFault> {
    let value = value.ok_or(PatchWritePathFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchWritePathFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchWritePathFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchWritePathFault> {
    let object = exact(
        value.ok_or(PatchWritePathFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_segments(value: Option<&Value>) -> Result<Vec<String>, PatchWritePathFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or(PatchWritePathFault::new("PATCH_INVALID"))?;
    if array.is_empty() || array.len() > MAX_SEGMENTS {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let mut total = 0usize;
    let mut segments = Vec::with_capacity(array.len());
    for item in array {
        let text = item
            .as_str()
            .ok_or(PatchWritePathFault::new("PATCH_INVALID"))?;
        if text.is_empty() || text.len() > MAX_SEGMENT_BYTES {
            return Err(PatchWritePathFault::new("PATCH_INVALID"));
        }
        if text == "." || text == ".." {
            return Err(PatchWritePathFault::new("PATCH_INVALID"));
        }
        if text.contains('\0') || text.contains('/') || text.contains('\\') {
            return Err(PatchWritePathFault::new("PATCH_INVALID"));
        }
        total = total.saturating_add(text.len());
        if total > MAX_SEGMENT_TOTAL_BYTES {
            return Err(PatchWritePathFault::new("PATCH_INVALID"));
        }
        segments.push(text.to_owned());
    }
    Ok(segments)
}

fn decode_path(payload: &Value) -> Result<PathFacts, PatchWritePathFault> {
    let body = exact(payload, &PATH_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let (lease_id, _) = decode_shape_ref(body.get("leaseRef"), "sandbox-lease")?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let relative_segments = decode_segments(body.get("relativeSegments"))?;
    let target_fingerprint = owner_part(body.get("targetFingerprint"))?;
    if !is_digest(target_fingerprint) {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let mode = owner_part(body.get("mode"))?;
    let digest = owner_part(body.get("expectedCapabilityDigest"))?;
    if !is_digest(digest) {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let kind = owner_part(body.get("kind"))?;
    if kind != "file" && kind != "absent-leaf" {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(PatchWritePathFault::new("PATCH_INVALID"));
    }
    Ok(PathFacts {
        lease_id,
        root_id,
        root_revision,
        mode: mode.to_owned(),
        digest: digest.to_owned(),
        relative_segments,
        target_fingerprint: target_fingerprint.to_owned(),
        kind: kind.to_owned(),
        root_ref: body.get("rootRef").expect("closed rootRef").clone(),
    })
}
