//! Process-private dispatch-fence authority. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! Issue/inspect/revoke/assert are consumed by focused tests and future
//! native commands; they are not registered as JS commands in this slice.

#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const INPUT_HASH_PREFIX: &str = "sha256:";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct FenceAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct FenceFault {
    pub code: &'static str,
}

impl FenceFault {
    const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Active,
    Revoked,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Revoked => "revoked",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct EffectTriple {
    effect_id: String,
    effect_revision: u32,
    input_hash: String,
}

struct FenceRow {
    ref_id: String,
    authority: FenceAuthority,
    triple: EffectTriple,
    status: LiveStatus,
}

struct Inner {
    transports: HashMap<String, FenceAuthority>,
    rows: HashMap<String, FenceRow>,
    issue_keys: HashMap<String, String>,
    revoke_keys: HashMap<String, String>,
    mint_count: u64,
}

impl Inner {
    fn new() -> Self {
        Self {
            transports: HashMap::new(),
            rows: HashMap::new(),
            issue_keys: HashMap::new(),
            revoke_keys: HashMap::new(),
            mint_count: 0,
        }
    }
}

pub(crate) struct DispatchFenceState {
    inner: Mutex<Inner>,
}

impl DispatchFenceState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: FenceAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<FenceAuthority, FenceFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(FenceFault::new("FENCE_AUTHORITY_INVALID"))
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

    pub(crate) fn issue(
        &self,
        authority: &FenceAuthority,
        payload: &Value,
    ) -> Result<Value, FenceFault> {
        let facts = decode_issue(payload)?;
        let scope = issue_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.issue_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get(&ref_id)
                .ok_or(FenceFault::new("FENCE_PROTOCOL_INVALID"))?;
            if row.triple != facts.triple || row.authority != *authority {
                return Err(FenceFault::new("FENCE_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(FenceFault::new("FENCE_UNAVAILABLE"));
        }
        let ref_id = mint_ref_id(&mut inner)?;
        let row = FenceRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            triple: facts.triple,
            status: LiveStatus::Active,
        };
        inner.issue_keys.insert(scope, ref_id);
        let output = snapshot(&row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &FenceAuthority,
        payload: &Value,
    ) -> Result<Value, FenceFault> {
        let reference = decode_inspect(payload)?;
        let inner = self
            .inner
            .lock()
            .map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(&reference)
            .ok_or(FenceFault::new("FENCE_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(FenceFault::new("FENCE_AUTHORITY_INVALID"));
        }
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &FenceAuthority,
        payload: &Value,
    ) -> Result<Value, FenceFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(FenceFault::new("FENCE_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(FenceFault::new("FENCE_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(FenceFault::new("FENCE_AUTHORITY_INVALID"));
            }
            if row.status == LiveStatus::Active {
                row.status = LiveStatus::Revoked;
            }
            snapshot(row)
        };
        inner.revoke_keys.insert(scope, request.ref_id);
        Ok(output)
    }

    pub(crate) fn assert_active(
        &self,
        authority: &FenceAuthority,
        fence_id: &str,
        expected_effect_id: &str,
        expected_effect_revision: u32,
        expected_input_hash: &str,
    ) -> Result<(), FenceFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(fence_id)
            .ok_or(FenceFault::new("FENCE_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(FenceFault::new("FENCE_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Revoked {
            return Err(FenceFault::new("FENCE_REVOKED"));
        }
        if row.triple.effect_id != expected_effect_id
            || row.triple.effect_revision != expected_effect_revision
            || row.triple.input_hash != expected_input_hash
        {
            return Err(FenceFault::new("FENCE_MISMATCH"));
        }
        Ok(())
    }
}

struct IssueFacts {
    triple: EffectTriple,
    idempotency_key: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

fn snapshot(row: &FenceRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "fenceVersion".to_owned(),
        Value::String("dispatch-fence-v1".to_owned()),
    );
    output.insert("ref".to_owned(), json_fence_ref(&row.ref_id));
    output.insert(
        "effectRef".to_owned(),
        json_effect_ref(&row.triple.effect_id, row.triple.effect_revision),
    );
    output.insert(
        "effectRevision".to_owned(),
        Value::from(row.triple.effect_revision),
    );
    output.insert(
        "inputHash".to_owned(),
        Value::String(row.triple.input_hash.clone()),
    );
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    Value::Object(output)
}

fn json_fence_ref(id: &str) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("dispatch-fence".to_owned()),
    );
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(1));
    Value::Object(reference)
}

fn json_effect_ref(id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String("effect".to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn issue_scope(authority: &FenceAuthority, key: &str) -> String {
    format!(
        "{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &FenceAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, FenceFault> {
    for _ in 0..8 {
        let mut bytes = [0_u8; 32];
        fill(&mut bytes).map_err(|_| FenceFault::new("FENCE_UNAVAILABLE"))?;
        let candidate = format!("fence:{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(FenceFault::new("FENCE_UNAVAILABLE"))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, FenceFault> {
    let object = value
        .as_object()
        .ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    Ok(object)
}

fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, FenceFault> {
    value
        .and_then(Value::as_str)
        .filter(|candidate| !candidate.is_empty() && candidate.len() <= 256)
        .ok_or(FenceFault::new("FENCE_INPUT_INVALID"))
}

fn is_input_hash(value: &str) -> bool {
    value.len() == 71
        && value.starts_with(INPUT_HASH_PREFIX)
        && value[INPUT_HASH_PREFIX.len()..]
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

fn decode_effect_ref(value: Option<&Value>) -> Result<(String, u32), FenceFault> {
    let object = exact(
        value.ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != "effect" {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?;
    if revision < 1 || revision > 2147483647 {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    Ok((id.to_owned(), revision as u32))
}

fn decode_fence_ref(value: Option<&Value>) -> Result<String, FenceFault> {
    let object = exact(
        value.ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != "dispatch-fence" {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?;
    if revision != 1 {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    Ok(id.to_owned())
}

fn decode_issue(payload: &Value) -> Result<IssueFacts, FenceFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "effectRef",
            "effectRevision",
            "inputHash",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let (effect_id, effect_revision) = decode_effect_ref(body.get("effectRef"))?;
    let declared_revision = body
        .get("effectRevision")
        .and_then(Value::as_u64)
        .ok_or(FenceFault::new("FENCE_INPUT_INVALID"))?;
    if declared_revision != u64::from(effect_revision) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let input_hash = text(body.get("inputHash"))?;
    if !is_input_hash(input_hash) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    Ok(IssueFacts {
        triple: EffectTriple {
            effect_id,
            effect_revision,
            input_hash: input_hash.to_owned(),
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, FenceFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    decode_fence_ref(body.get("ref"))
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, FenceFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(FenceFault::new("FENCE_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id: decode_fence_ref(body.get("ref"))?,
        idempotency_key: idempotency_key.to_owned(),
    })
}
