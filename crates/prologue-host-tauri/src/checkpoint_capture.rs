//! Host-internal disk capture into the process-private checkpoint snapshot
//! table. Compiled via `#[path]` in focused tests. Not registered on
//! HostState or as a Tauri command.

use std::{fs, path::Path};

use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value};

use super::checkpoint::{CheckpointAuthority, CheckpointSnapshotState};
use super::root_guard::{
    FrozenGrantSnapshot, GrantSnapshotProvider, HostPrivateGrant, PathAssertMode, RootCapability,
    assert_path,
};

const DIGEST_PREFIX: &str = "sha256:";
const MAX_LOGICAL_SIZE: u64 = 16777216;
const MAX_REVISION: u64 = 2147483647;
const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;

#[derive(Clone, Copy, Debug)]
pub(crate) struct CaptureFault {
    pub code: &'static str,
}

impl CaptureFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct CaptureFacts {
    checkpoint_id: String,
    root_id: String,
    root_revision: u32,
    path_id: String,
    path_revision: u32,
    relative_segments: Vec<String>,
    target_fingerprint: String,
    idempotency_key: String,
}

pub(crate) fn capture_from_path(
    state: &CheckpointSnapshotState,
    authority: &CheckpointAuthority,
    grant: &HostPrivateGrant,
    payload: &Value,
) -> Result<Value, CaptureFault> {
    let facts = decode_capture(payload)?;
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let live: &dyn GrantSnapshotProvider = &live;
    let guarded = assert_path(
        Some(grant),
        grant.revision,
        RootCapability::Read,
        &facts.relative_segments,
        &facts.target_fingerprint,
        PathAssertMode::Existing,
        live,
    )
    .map_err(|error| CaptureFault::new(error.code))?;
    let bytes = read_bytes_no_follow(guarded.host_path())?;
    if bytes.len() as u64 > MAX_LOGICAL_SIZE {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let apply_input = apply_payload(&facts, &bytes);
    state
        .apply(authority, &apply_input, &bytes)
        .map_err(|error| CaptureFault::new(error.code))
}

fn apply_payload(facts: &CaptureFacts, bytes: &[u8]) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert(
        "checkpointId".to_owned(),
        Value::String(facts.checkpoint_id.clone()),
    );
    body.insert(
        "rootRef".to_owned(),
        json_kind_ref("authorized-root", &facts.root_id, facts.root_revision),
    );
    body.insert(
        "pathRef".to_owned(),
        json_kind_ref("opaque-path", &facts.path_id, facts.path_revision),
    );
    body.insert("bytesHash".to_owned(), Value::String(sha256_digest(bytes)));
    body.insert("logicalSize".to_owned(), Value::from(bytes.len() as u64));
    body.insert(
        "idempotencyKey".to_owned(),
        Value::String(facts.idempotency_key.clone()),
    );
    Value::Object(body)
}

fn json_kind_ref(kind: &str, id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(kind.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn read_bytes_no_follow(path: &Path) -> Result<Vec<u8>, CaptureFault> {
    let metadata = fs::symlink_metadata(path).map_err(|_| CaptureFault::new("PATH_STALE"))?;
    if metadata.file_type().is_symlink() {
        return Err(CaptureFault::new("PATH_OUTSIDE_ROOT"));
    }
    if !metadata.is_file() {
        return Err(CaptureFault::new("PATH_UNSUPPORTED_TYPE"));
    }
    #[cfg(unix)]
    {
        use std::io::Read;
        use std::os::unix::fs::OpenOptionsExt;
        let no_follow = if cfg!(target_os = "macos") {
            0x0100
        } else {
            0x20000
        };
        let mut file = fs::OpenOptions::new()
            .read(true)
            .custom_flags(no_follow)
            .open(path)
            .map_err(|_| CaptureFault::new("PATH_STALE"))?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)
            .map_err(|_| CaptureFault::new("PATH_STALE"))?;
        Ok(bytes)
    }
    #[cfg(not(unix))]
    {
        fs::read(path).map_err(|_| CaptureFault::new("PATH_STALE"))
    }
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, CaptureFault> {
    let object = value
        .as_object()
        .ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, CaptureFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, CaptureFault> {
    let value = value.ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    value
        .as_u64()
        .ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, CaptureFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), CaptureFault> {
    let object = exact(
        value.ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_segments(value: Option<&Value>) -> Result<Vec<String>, CaptureFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if array.is_empty() || array.len() > MAX_SEGMENTS {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let mut total = 0usize;
    let mut segments = Vec::with_capacity(array.len());
    for item in array {
        let text = item
            .as_str()
            .ok_or(CaptureFault::new("CHECKPOINT_INPUT_INVALID"))?;
        if text.is_empty() || text.len() > MAX_SEGMENT_BYTES {
            return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        if text == "." || text == ".." {
            return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        if text.contains('\0') || text.contains('/') || text.contains('\\') {
            return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        total = total.saturating_add(text.len());
        if total > MAX_SEGMENT_TOTAL_BYTES {
            return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        segments.push(text.to_owned());
    }
    Ok(segments)
}

fn decode_capture(payload: &Value) -> Result<CaptureFacts, CaptureFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "checkpointId",
            "rootRef",
            "pathRef",
            "relativeSegments",
            "targetFingerprint",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let checkpoint_id = owner_part(body.get("checkpointId"))?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let (path_id, path_revision) = decode_shape_ref(body.get("pathRef"), "opaque-path")?;
    let relative_segments = decode_segments(body.get("relativeSegments"))?;
    let target_fingerprint = owner_part(body.get("targetFingerprint"))?;
    if !is_digest(target_fingerprint) {
        return Err(CaptureFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    Ok(CaptureFacts {
        checkpoint_id: checkpoint_id.to_owned(),
        root_id,
        root_revision,
        path_id,
        path_revision,
        relative_segments,
        target_fingerprint: target_fingerprint.to_owned(),
        idempotency_key: idempotency_key.to_owned(),
    })
}
