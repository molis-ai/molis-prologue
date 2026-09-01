//! Process-private checkpoint snapshot table. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! Registered on `HostState` as `checkpoints`. Not exposed as a Tauri
//! command.

#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const SNAPSHOT_PREFIX: &str = "snapshot:";
const SNAPSHOT_KIND: &str = "checkpoint-snapshot";
const SNAPSHOT_VERSION: &str = "checkpoint-snapshot-v1";
const MAX_LOGICAL_SIZE: u64 = 16777216;
const MAX_REVISION: u64 = 2147483647;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct CheckpointAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct CheckpointFault {
    pub code: &'static str,
}

impl CheckpointFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Ready,
    Revoked,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Ready => "ready",
            Self::Revoked => "revoked",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct SnapshotBinding {
    checkpoint_id: String,
    root_id: String,
    root_revision: u32,
    path_id: String,
    path_revision: u32,
    bytes_hash: String,
    logical_size: u64,
}

struct SnapshotRow {
    ref_id: String,
    authority: CheckpointAuthority,
    binding: SnapshotBinding,
    #[allow(dead_code)]
    bytes: Vec<u8>,
    status: LiveStatus,
}

struct Inner {
    transports: HashMap<String, CheckpointAuthority>,
    rows: HashMap<String, SnapshotRow>,
    apply_keys: HashMap<String, String>,
    revoke_keys: HashMap<String, String>,
    mint_count: u64,
}

impl Inner {
    fn new() -> Self {
        Self {
            transports: HashMap::new(),
            rows: HashMap::new(),
            apply_keys: HashMap::new(),
            revoke_keys: HashMap::new(),
            mint_count: 0,
        }
    }
}

pub(crate) struct CheckpointSnapshotState {
    inner: Mutex<Inner>,
}

impl CheckpointSnapshotState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: CheckpointAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<CheckpointAuthority, CheckpointFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(CheckpointFault::new("CHECKPOINT_AUTHORITY_INVALID"))
    }

    pub(crate) fn restart(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            *inner = Inner::new();
        }
    }

    pub(crate) fn mint_count(&self) -> u64 {
        self.inner.lock().map(|inner| inner.mint_count).unwrap_or(0)
    }

    pub(crate) fn row_count(&self) -> usize {
        self.inner.lock().map(|inner| inner.rows.len()).unwrap_or(0)
    }

    pub(crate) fn apply(
        &self,
        authority: &CheckpointAuthority,
        payload: &Value,
        bytes: &[u8],
    ) -> Result<Value, CheckpointFault> {
        let facts = decode_apply(payload)?;
        let scope = apply_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.apply_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get(&ref_id)
                .ok_or(CheckpointFault::new("CHECKPOINT_PROTOCOL_INVALID"))?;
            if row.binding != facts.binding || row.authority != *authority {
                return Err(CheckpointFault::new("CHECKPOINT_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(CheckpointFault::new("CHECKPOINT_UNAVAILABLE"));
        }
        if facts.binding.logical_size as usize != bytes.len() {
            return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        if sha256_digest(bytes) != facts.binding.bytes_hash {
            return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        let ref_id = mint_ref_id(&mut inner)?;
        let row = SnapshotRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            binding: facts.binding,
            bytes: bytes.to_vec(),
            status: LiveStatus::Ready,
        };
        inner.apply_keys.insert(scope, ref_id);
        let output = snapshot(&row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &CheckpointAuthority,
        payload: &Value,
    ) -> Result<Value, CheckpointFault> {
        let reference = decode_inspect(payload)?;
        let inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(&reference)
            .ok_or(CheckpointFault::new("CHECKPOINT_SNAPSHOT_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(CheckpointFault::new("CHECKPOINT_AUTHORITY_INVALID"));
        }
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &CheckpointAuthority,
        payload: &Value,
    ) -> Result<Value, CheckpointFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(CheckpointFault::new("CHECKPOINT_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(CheckpointFault::new("CHECKPOINT_SNAPSHOT_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(CheckpointFault::new("CHECKPOINT_AUTHORITY_INVALID"));
            }
            if row.status == LiveStatus::Ready {
                row.status = LiveStatus::Revoked;
            }
            snapshot(row)
        };
        inner.revoke_keys.insert(scope, request.ref_id);
        Ok(output)
    }

    pub(crate) fn assert_ready(
        &self,
        authority: &CheckpointAuthority,
        snapshot_id: &str,
        checkpoint_id: &str,
        root_id: &str,
        root_revision: u32,
        path_id: &str,
        path_revision: u32,
        bytes_hash: &str,
        logical_size: u64,
    ) -> Result<Value, CheckpointFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(snapshot_id)
            .ok_or(CheckpointFault::new("CHECKPOINT_SNAPSHOT_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(CheckpointFault::new("CHECKPOINT_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Revoked {
            return Err(CheckpointFault::new("CHECKPOINT_SNAPSHOT_REVOKED"));
        }
        let expected = SnapshotBinding {
            checkpoint_id: checkpoint_id.to_owned(),
            root_id: root_id.to_owned(),
            root_revision,
            path_id: path_id.to_owned(),
            path_revision,
            bytes_hash: bytes_hash.to_owned(),
            logical_size,
        };
        if row.binding != expected {
            return Err(CheckpointFault::new("CHECKPOINT_ASSERT_MISMATCH"));
        }
        Ok(assert_fact(&row.ref_id))
    }

    pub(crate) fn lookup_ready_by_checkpoint_id(
        &self,
        authority: &CheckpointAuthority,
        checkpoint_id: &str,
    ) -> Result<Value, CheckpointFault> {
        if checkpoint_id.contains('\0') || checkpoint_id.is_empty() || checkpoint_id.len() > 256 {
            return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
        }
        let inner = self
            .inner
            .lock()
            .map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        let mut ready: Option<&SnapshotRow> = None;
        let mut saw_revoked = false;
        for row in inner.rows.values() {
            if row.authority != *authority {
                continue;
            }
            if row.binding.checkpoint_id != checkpoint_id {
                continue;
            }
            match row.status {
                LiveStatus::Ready => {
                    if ready.is_some() {
                        return Err(CheckpointFault::new("CHECKPOINT_PROTOCOL_INVALID"));
                    }
                    ready = Some(row);
                }
                LiveStatus::Revoked => {
                    saw_revoked = true;
                }
            }
        }
        if let Some(row) = ready {
            return Ok(assert_fact(&row.ref_id));
        }
        if saw_revoked {
            return Err(CheckpointFault::new("CHECKPOINT_SNAPSHOT_REVOKED"));
        }
        Err(CheckpointFault::new("CHECKPOINT_SNAPSHOT_NOT_FOUND"))
    }
}

struct ApplyFacts {
    binding: SnapshotBinding,
    idempotency_key: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

fn snapshot(row: &SnapshotRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_snapshot_ref(&row.ref_id));
    output.insert(
        "checkpointId".to_owned(),
        Value::String(row.binding.checkpoint_id.clone()),
    );
    output.insert(
        "rootRef".to_owned(),
        json_kind_ref(
            "authorized-root",
            &row.binding.root_id,
            row.binding.root_revision,
        ),
    );
    output.insert(
        "pathRef".to_owned(),
        json_kind_ref(
            "opaque-path",
            &row.binding.path_id,
            row.binding.path_revision,
        ),
    );
    output.insert(
        "bytesHash".to_owned(),
        Value::String(row.binding.bytes_hash.clone()),
    );
    output.insert(
        "logicalSize".to_owned(),
        Value::from(row.binding.logical_size),
    );
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    Value::Object(output)
}

fn assert_fact(snapshot_id: &str) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_snapshot_ref(snapshot_id));
    output.insert("status".to_owned(), Value::String("ready".to_owned()));
    Value::Object(output)
}

fn json_snapshot_ref(id: &str) -> Value {
    json_kind_ref(SNAPSHOT_KIND, id, 1)
}

fn json_kind_ref(kind: &str, id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(kind.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn apply_scope(authority: &CheckpointAuthority, key: &str) -> String {
    format!(
        "apply\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &CheckpointAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, CheckpointFault> {
    for _ in 0..8 {
        let mut bytes = [0u8; 32];
        fill(&mut bytes).map_err(|_| CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))?;
        let candidate = format!("{SNAPSHOT_PREFIX}{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(CheckpointFault::new("CHECKPOINT_UNAVAILABLE"))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, CheckpointFault> {
    let object = value
        .as_object()
        .ok_or(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, CheckpointFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, CheckpointFault> {
    let value = value.ok_or(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    value
        .as_u64()
        .ok_or(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, CheckpointFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), CheckpointFault> {
    let object = exact(
        value.ok_or(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_snapshot_ref(value: Option<&Value>) -> Result<String, CheckpointFault> {
    let (id, revision) = decode_shape_ref(value, SNAPSHOT_KIND)?;
    if revision != 1 || !id.starts_with(SNAPSHOT_PREFIX) {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    Ok(id)
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, CheckpointFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "checkpointId",
            "rootRef",
            "pathRef",
            "bytesHash",
            "logicalSize",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let checkpoint_id = owner_part(body.get("checkpointId"))?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let (path_id, path_revision) = decode_shape_ref(body.get("pathRef"), "opaque-path")?;
    let bytes_hash = owner_part(body.get("bytesHash"))?;
    if !is_digest(bytes_hash) {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let logical_size = decode_u64(body.get("logicalSize"))?;
    if logical_size > MAX_LOGICAL_SIZE {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    Ok(ApplyFacts {
        binding: SnapshotBinding {
            checkpoint_id: checkpoint_id.to_owned(),
            root_id,
            root_revision,
            path_id,
            path_revision,
            bytes_hash: bytes_hash.to_owned(),
            logical_size,
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, CheckpointFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    decode_snapshot_ref(body.get("ref"))
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, CheckpointFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CheckpointFault::new("CHECKPOINT_INPUT_INVALID"));
    }
    let ref_id = decode_snapshot_ref(body.get("ref"))?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    Ok(RevokeRequest {
        ref_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
