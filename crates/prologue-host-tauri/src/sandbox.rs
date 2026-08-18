//! Process-private sandbox-lease table. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! `handle` is the product command entry. OS adapter / same-command
//! touch remain out of scope.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const MINIMUM_TTL_MS: u64 = 1;
const MAXIMUM_TTL_MS: u64 = 300000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SandboxAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct SandboxFault {
    pub code: &'static str,
}

impl SandboxFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Active,
    Expired,
    Revoked,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Expired => "expired",
            Self::Revoked => "revoked",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct LeaseBinding {
    root_id: String,
    root_revision: u32,
    mode: String,
    expected_capability_digest: String,
    ttl_ms: u64,
}

struct LeaseRow {
    ref_id: String,
    authority: SandboxAuthority,
    binding: LeaseBinding,
    issued_at: u64,
    expires_at: u64,
    status: LiveStatus,
}

struct Inner {
    transports: HashMap<String, SandboxAuthority>,
    rows: HashMap<String, LeaseRow>,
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

pub(crate) struct SandboxLeaseState {
    inner: Mutex<Inner>,
}

impl SandboxLeaseState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: SandboxAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<SandboxAuthority, SandboxFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(SandboxFault::new("SANDBOX_AUTHORITY_INVALID"))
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
        authority: &SandboxAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, SandboxFault> {
        let facts = decode_apply(payload)?;
        let scope = apply_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.apply_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get_mut(&ref_id)
                .ok_or(SandboxFault::new("SANDBOX_PROTOCOL_INVALID"))?;
            if row.binding != facts.binding || row.authority != *authority {
                return Err(SandboxFault::new("SANDBOX_IDEMPOTENCY_CONFLICT"));
            }
            promote(row, now_ms);
            return Ok(snapshot(row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(SandboxFault::new("SANDBOX_UNAVAILABLE"));
        }
        let expires_at = now_ms
            .checked_add(facts.binding.ttl_ms)
            .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?;
        let ref_id = mint_ref_id(&mut inner)?;
        let row = LeaseRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            binding: facts.binding,
            issued_at: now_ms,
            expires_at,
            status: LiveStatus::Active,
        };
        inner.apply_keys.insert(scope, ref_id);
        let mut stored = row;
        promote(&mut stored, now_ms);
        let output = snapshot(&stored);
        inner.rows.insert(stored.ref_id.clone(), stored);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &SandboxAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, SandboxFault> {
        let reference = decode_inspect(payload)?;
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get_mut(&reference)
            .ok_or(SandboxFault::new("SANDBOX_LEASE_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(SandboxFault::new("SANDBOX_AUTHORITY_INVALID"));
        }
        promote(row, now_ms);
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &SandboxAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, SandboxFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(SandboxFault::new("SANDBOX_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(SandboxFault::new("SANDBOX_LEASE_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(SandboxFault::new("SANDBOX_AUTHORITY_INVALID"));
            }
            promote(row, now_ms);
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
        authority: &SandboxAuthority,
        lease_id: &str,
        root_id: &str,
        root_revision: u32,
        mode: &str,
        digest: &str,
        now_ms: u64,
    ) -> Result<Value, SandboxFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get_mut(lease_id)
            .ok_or(SandboxFault::new("SANDBOX_LEASE_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(SandboxFault::new("SANDBOX_AUTHORITY_INVALID"));
        }
        promote(row, now_ms);
        if row.status == LiveStatus::Revoked {
            return Err(SandboxFault::new("SANDBOX_LEASE_REVOKED"));
        }
        if row.status == LiveStatus::Expired {
            return Err(SandboxFault::new("SANDBOX_LEASE_EXPIRED"));
        }
        if row.binding.root_id != root_id
            || row.binding.root_revision != root_revision
            || row.binding.mode != mode
            || row.binding.expected_capability_digest != digest
        {
            return Err(SandboxFault::new("SANDBOX_ASSERT_MISMATCH"));
        }
        Ok(assert_fact(&row.ref_id))
    }
}

pub(crate) fn handle(
    state: &SandboxLeaseState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
    now_ms: Result<u64, SandboxFault>,
) -> Result<Value, SandboxFault> {
    let authority = state.authority_for(transport_id)?;
    let now_ms = now_ms?;
    match operation {
        "capabilities" => {
            decode_capabilities(payload)?;
            Ok(capabilities_snapshot())
        }
        "apply" => state.apply(&authority, payload, now_ms),
        "assert" => {
            let request = decode_assert(payload)?;
            state.assert_active(
                &authority,
                &request.lease_id,
                &request.root_id,
                request.root_revision,
                &request.mode,
                &request.digest,
                now_ms,
            )
        }
        "revoke" => state.revoke(&authority, payload, now_ms),
        _ => Err(SandboxFault::new("SANDBOX_PROTOCOL_INVALID")),
    }
}

struct ApplyFacts {
    binding: LeaseBinding,
    idempotency_key: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

struct AssertRequest {
    lease_id: String,
    root_id: String,
    root_revision: u32,
    mode: String,
    digest: String,
}

fn promote(row: &mut LeaseRow, now_ms: u64) {
    if row.status == LiveStatus::Active && now_ms >= row.expires_at {
        row.status = LiveStatus::Expired;
    }
}

fn snapshot(row: &LeaseRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "leaseVersion".to_owned(),
        Value::String("sandbox-lease-v1".to_owned()),
    );
    output.insert("ref".to_owned(), json_lease_ref(&row.ref_id));
    output.insert(
        "rootRef".to_owned(),
        json_root_ref(&row.binding.root_id, row.binding.root_revision),
    );
    output.insert("mode".to_owned(), Value::String(row.binding.mode.clone()));
    output.insert(
        "expectedCapabilityDigest".to_owned(),
        Value::String(row.binding.expected_capability_digest.clone()),
    );
    output.insert("issuedAtMonotonicMs".to_owned(), Value::from(row.issued_at));
    output.insert(
        "expiresAtMonotonicMs".to_owned(),
        Value::from(row.expires_at),
    );
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    Value::Object(output)
}

fn capabilities_snapshot() -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "hostSandboxVersion".to_owned(),
        Value::String("host-sandbox-v1".to_owned()),
    );
    output.insert("osAdapter".to_owned(), Value::String("none".to_owned()));
    output.insert("provenBoundaries".to_owned(), Value::Array(Vec::new()));
    Value::Object(output)
}

fn assert_fact(lease_id: &str) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "leaseVersion".to_owned(),
        Value::String("sandbox-lease-v1".to_owned()),
    );
    output.insert("ref".to_owned(), json_lease_ref(lease_id));
    output.insert("status".to_owned(), Value::String("active".to_owned()));
    Value::Object(output)
}

fn json_lease_ref(id: &str) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("sandbox-lease".to_owned()),
    );
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(1));
    Value::Object(reference)
}

fn json_root_ref(id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("authorized-root".to_owned()),
    );
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn apply_scope(authority: &SandboxAuthority, key: &str) -> String {
    format!(
        "{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &SandboxAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, SandboxFault> {
    for _ in 0..8 {
        let mut bytes = [0u8; 32];
        fill(&mut bytes).map_err(|_| SandboxFault::new("SANDBOX_UNAVAILABLE"))?;
        let candidate = format!("lease:{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(SandboxFault::new("SANDBOX_UNAVAILABLE"))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, SandboxFault> {
    let object = value
        .as_object()
        .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(object)
}

fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, SandboxFault> {
    value
        .and_then(Value::as_str)
        .filter(|candidate| !candidate.is_empty() && candidate.len() <= 256)
        .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))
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

fn is_mode(value: &str) -> bool {
    matches!(
        value,
        "read_only" | "workspace_write" | "danger_full_access"
    )
}

fn decode_root_ref(value: Option<&Value>) -> Result<(String, u32), SandboxFault> {
    let object = exact(
        value.ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != "authorized-root" {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?;
    if revision < 1 || revision > 2147483647 {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok((id.to_owned(), revision as u32))
}

fn decode_lease_ref(value: Option<&Value>) -> Result<String, SandboxFault> {
    let object = exact(
        value.ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != "sandbox-lease" {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !id.starts_with("lease:") || !is_safe_ascii(id) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?;
    if revision != 1 {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(id.to_owned())
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, SandboxFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "rootRef",
            "mode",
            "expectedCapabilityDigest",
            "ttlMs",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let (root_id, root_revision) = decode_root_ref(body.get("rootRef"))?;
    let mode = text(body.get("mode"))?;
    if !is_mode(mode) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let digest = text(body.get("expectedCapabilityDigest"))?;
    if !is_digest(digest) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let ttl_ms = body
        .get("ttlMs")
        .and_then(Value::as_u64)
        .ok_or(SandboxFault::new("SANDBOX_INPUT_INVALID"))?;
    if !(MINIMUM_TTL_MS..=MAXIMUM_TTL_MS).contains(&ttl_ms) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(ApplyFacts {
        binding: LeaseBinding {
            root_id,
            root_revision,
            mode: mode.to_owned(),
            expected_capability_digest: digest.to_owned(),
            ttl_ms,
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, SandboxFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    decode_lease_ref(body.get("ref"))
}

fn decode_capabilities(payload: &Value) -> Result<(), SandboxFault> {
    let body = exact(payload, &["schemaVersion"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(())
}

fn decode_assert(payload: &Value) -> Result<AssertRequest, SandboxFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "ref",
            "rootRef",
            "mode",
            "expectedCapabilityDigest",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let lease_id = decode_lease_ref(body.get("ref"))?;
    let (root_id, root_revision) = decode_root_ref(body.get("rootRef"))?;
    let mode = text(body.get("mode"))?;
    if !is_mode(mode) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let digest = text(body.get("expectedCapabilityDigest"))?;
    if !is_digest(digest) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(AssertRequest {
        lease_id,
        root_id,
        root_revision,
        mode: mode.to_owned(),
        digest: digest.to_owned(),
    })
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, SandboxFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    let ref_id = decode_lease_ref(body.get("ref"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(SandboxFault::new("SANDBOX_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
