//! Process-private file mutation queue table. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! This module is compiled into focused tests via `#[path]`. It is not
//! registered on `HostState` or as a Tauri command.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use getrandom::fill;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const ITEM_PREFIX: &str = "qitem:";
const ITEM_KIND: &str = "file-mutation-queue-item";
const QUEUE_VERSION: &str = "file-mutation-queue-v1";
const MAX_REVISION: u64 = 2147483647;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct QueueAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct QueueFault {
    pub code: &'static str,
}

impl QueueFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Queued,
    Cancelled,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Cancelled => "cancelled",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct QueueBinding {
    root_id: String,
    root_revision: u32,
    path_identity_fingerprint: String,
    operation_id: String,
    operation_revision: u32,
    expected_target_fingerprint: String,
}

impl QueueBinding {
    fn same_group(&self, other: &Self) -> bool {
        self.root_id == other.root_id
            && self.root_revision == other.root_revision
            && self.path_identity_fingerprint == other.path_identity_fingerprint
    }
}

struct QueueRow {
    ref_id: String,
    authority: QueueAuthority,
    binding: QueueBinding,
    enqueue_seq: u64,
    status: LiveStatus,
}

struct Inner {
    rows: HashMap<String, QueueRow>,
    apply_keys: HashMap<String, String>,
    revoke_keys: HashMap<String, String>,
    mint_count: u64,
    next_seq: u64,
}

impl Inner {
    fn new() -> Self {
        Self {
            rows: HashMap::new(),
            apply_keys: HashMap::new(),
            revoke_keys: HashMap::new(),
            mint_count: 0,
            next_seq: 1,
        }
    }
}

pub(crate) struct FileMutationQueueState {
    inner: Mutex<Inner>,
}

impl FileMutationQueueState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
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
        authority: &QueueAuthority,
        payload: &Value,
    ) -> Result<Value, QueueFault> {
        let facts = decode_apply(payload)?;
        let scope = apply_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| QueueFault::new("QUEUE_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.apply_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get(&ref_id)
                .ok_or(QueueFault::new("QUEUE_PROTOCOL_INVALID"))?;
            if row.binding != facts.binding || row.authority != *authority {
                return Err(QueueFault::new("QUEUE_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(&inner, row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(QueueFault::new("QUEUE_UNAVAILABLE"));
        }
        let ref_id = mint_ref_id(&mut inner)?;
        let enqueue_seq = inner.next_seq;
        inner.next_seq = inner.next_seq.saturating_add(1);
        let row = QueueRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            binding: facts.binding,
            enqueue_seq,
            status: LiveStatus::Queued,
        };
        inner.apply_keys.insert(scope, ref_id);
        let output = snapshot(&inner, &row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &QueueAuthority,
        payload: &Value,
    ) -> Result<Value, QueueFault> {
        let reference = decode_inspect(payload)?;
        let inner = self
            .inner
            .lock()
            .map_err(|_| QueueFault::new("QUEUE_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(&reference)
            .ok_or(QueueFault::new("QUEUE_ITEM_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(QueueFault::new("QUEUE_AUTHORITY_INVALID"));
        }
        Ok(snapshot(&inner, row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &QueueAuthority,
        payload: &Value,
    ) -> Result<Value, QueueFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| QueueFault::new("QUEUE_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(QueueFault::new("QUEUE_IDEMPOTENCY_CONFLICT"));
            }
        }
        {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(QueueFault::new("QUEUE_ITEM_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(QueueFault::new("QUEUE_AUTHORITY_INVALID"));
            }
            if row.status == LiveStatus::Queued {
                row.status = LiveStatus::Cancelled;
            }
        }
        let output = inner
            .rows
            .get(&request.ref_id)
            .map(|row| snapshot(&inner, row))
            .ok_or(QueueFault::new("QUEUE_PROTOCOL_INVALID"))?;
        inner.revoke_keys.insert(scope, request.ref_id);
        Ok(output)
    }

    pub(crate) fn assert_head(
        &self,
        authority: &QueueAuthority,
        item_id: &str,
        root_id: &str,
        root_revision: u32,
        path_identity_fingerprint: &str,
    ) -> Result<Value, QueueFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| QueueFault::new("QUEUE_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(item_id)
            .ok_or(QueueFault::new("QUEUE_ITEM_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(QueueFault::new("QUEUE_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Cancelled {
            return Err(QueueFault::new("QUEUE_ITEM_CANCELLED"));
        }
        if row.binding.root_id != root_id
            || row.binding.root_revision != root_revision
            || row.binding.path_identity_fingerprint != path_identity_fingerprint
        {
            return Err(QueueFault::new("QUEUE_ASSERT_MISMATCH"));
        }
        if queue_position(&inner, row) != Some(1) {
            return Err(QueueFault::new("QUEUE_NOT_HEAD"));
        }
        Ok(assert_fact(&row.ref_id))
    }
}

struct ApplyFacts {
    binding: QueueBinding,
    idempotency_key: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

fn same_group(left: &QueueRow, right: &QueueRow) -> bool {
    left.authority == right.authority && left.binding.same_group(&right.binding)
}

fn queue_position(inner: &Inner, row: &QueueRow) -> Option<u32> {
    if row.status == LiveStatus::Cancelled {
        return None;
    }
    let mut rank = 1u32;
    for other in inner.rows.values() {
        if other.status == LiveStatus::Queued
            && same_group(other, row)
            && other.enqueue_seq < row.enqueue_seq
        {
            rank = rank.saturating_add(1);
        }
    }
    Some(rank)
}

fn snapshot(inner: &Inner, row: &QueueRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "queueVersion".to_owned(),
        Value::String(QUEUE_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_item_ref(&row.ref_id));
    output.insert(
        "rootRef".to_owned(),
        json_kind_ref(
            "authorized-root",
            &row.binding.root_id,
            row.binding.root_revision,
        ),
    );
    output.insert(
        "pathIdentityFingerprint".to_owned(),
        Value::String(row.binding.path_identity_fingerprint.clone()),
    );
    output.insert(
        "operationRef".to_owned(),
        json_kind_ref(
            "operation",
            &row.binding.operation_id,
            row.binding.operation_revision,
        ),
    );
    output.insert(
        "expectedTargetFingerprint".to_owned(),
        Value::String(row.binding.expected_target_fingerprint.clone()),
    );
    output.insert(
        "queuePosition".to_owned(),
        match queue_position(inner, row) {
            Some(position) => Value::from(position),
            None => Value::Null,
        },
    );
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    Value::Object(output)
}

fn assert_fact(item_id: &str) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "queueVersion".to_owned(),
        Value::String(QUEUE_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_item_ref(item_id));
    output.insert("status".to_owned(), Value::String("queued".to_owned()));
    Value::Object(output)
}

fn json_item_ref(id: &str) -> Value {
    json_kind_ref(ITEM_KIND, id, 1)
}

fn json_kind_ref(kind: &str, id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(kind.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn apply_scope(authority: &QueueAuthority, key: &str) -> String {
    format!(
        "apply\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &QueueAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, QueueFault> {
    for _ in 0..8 {
        let mut bytes = [0u8; 32];
        fill(&mut bytes).map_err(|_| QueueFault::new("QUEUE_UNAVAILABLE"))?;
        let candidate = format!("{ITEM_PREFIX}{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(QueueFault::new("QUEUE_UNAVAILABLE"))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, QueueFault> {
    let object = value
        .as_object()
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, QueueFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, QueueFault> {
    let value = value.ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    value.as_u64().ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, QueueFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), QueueFault> {
    let object = exact(
        value.ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_item_ref(value: Option<&Value>) -> Result<String, QueueFault> {
    let (id, revision) = decode_shape_ref(value, ITEM_KIND)?;
    if revision != 1 || !id.starts_with(ITEM_PREFIX) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(id)
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, QueueFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "rootRef",
            "pathIdentityFingerprint",
            "operationRef",
            "expectedTargetFingerprint",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let path_identity_fingerprint = owner_part(body.get("pathIdentityFingerprint"))?;
    if !is_digest(path_identity_fingerprint) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (operation_id, operation_revision) =
        decode_shape_ref(body.get("operationRef"), "operation")?;
    let expected_target_fingerprint = owner_part(body.get("expectedTargetFingerprint"))?;
    if !is_digest(expected_target_fingerprint) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(ApplyFacts {
        binding: QueueBinding {
            root_id,
            root_revision,
            path_identity_fingerprint: path_identity_fingerprint.to_owned(),
            operation_id,
            operation_revision,
            expected_target_fingerprint: expected_target_fingerprint.to_owned(),
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, QueueFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    decode_item_ref(body.get("ref"))
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, QueueFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let ref_id = decode_item_ref(body.get("ref"))?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
