//! Process-private PolicyReceipt authority. This table is the only Host
//! lookup for current owner/runtime/epoch binding; AtomicStore rows and
//! shape-valid refs have no authority.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16_384;
const MINIMUM_TTL_MS: u64 = 1;
const MAXIMUM_TTL_MS: u64 = 300_000;
const DIGEST_PREFIX: &str = "sha256:";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ReceiptAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct ReceiptCapability {
    pub kind: String,
    pub operation: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct ReceiptFault {
    pub code: &'static str,
}

impl ReceiptFault {
    const fn new(code: &'static str) -> Self {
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

struct ReceiptRow {
    ref_id: String,
    authority: ReceiptAuthority,
    decision: String,
    reason_code: String,
    hard: bool,
    capability: ReceiptCapability,
    target_fingerprint: String,
    rules_fingerprint: String,
    issued_at: u64,
    expires_at: u64,
    status: LiveStatus,
    receipt_digest: String,
    issue_fingerprint: String,
}

struct Inner {
    transports: HashMap<String, ReceiptAuthority>,
    rows: HashMap<String, ReceiptRow>,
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

pub(crate) struct PolicyReceiptState {
    inner: Mutex<Inner>,
}

impl PolicyReceiptState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: ReceiptAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<ReceiptAuthority, ReceiptFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(ReceiptFault::new("POLICY_RECEIPT_AUTHORITY_INVALID"))
    }

    #[allow(dead_code)]
    pub(crate) fn restart(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            *inner = Inner::new();
        }
    }

    #[allow(dead_code)]
    pub(crate) fn mint_count(&self) -> u64 {
        self.inner.lock().map(|inner| inner.mint_count).unwrap_or(0)
    }

    #[allow(dead_code)]
    pub(crate) fn row_count(&self) -> usize {
        self.inner.lock().map(|inner| inner.rows.len()).unwrap_or(0)
    }

    pub(crate) fn issue(
        &self,
        authority: &ReceiptAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, ReceiptFault> {
        let facts = decode_issue_facts(payload)?;
        let issue_fingerprint = issue_fingerprint(&facts);
        let scope = issue_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.issue_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get_mut(&ref_id)
                .ok_or(ReceiptFault::new("POLICY_RECEIPT_PROTOCOL_INVALID"))?;
            if row.issue_fingerprint != issue_fingerprint || row.authority != *authority {
                return Err(ReceiptFault::new("POLICY_RECEIPT_IDEMPOTENCY_CONFLICT"));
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
            return Err(ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"));
        }
        let expires_at = now_ms
            .checked_add(facts.ttl_ms)
            .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?;
        let ref_id = mint_ref_id(&mut inner)?;
        let receipt_ref = ExactReceiptRef { id: ref_id.clone() };
        let receipt_digest = receipt_digest(&receipt_ref, &facts, now_ms, expires_at, authority);
        let row = ReceiptRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            decision: facts.decision,
            reason_code: facts.reason_code,
            hard: facts.hard,
            capability: facts.capability,
            target_fingerprint: facts.target_fingerprint,
            rules_fingerprint: facts.rules_fingerprint,
            issued_at: now_ms,
            expires_at,
            status: LiveStatus::Active,
            receipt_digest,
            issue_fingerprint,
        };
        inner.issue_keys.insert(scope, ref_id);
        let snapshot = snapshot(&row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(snapshot)
    }

    pub(crate) fn inspect(
        &self,
        authority: &ReceiptAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, ReceiptFault> {
        let reference = decode_inspect(payload)?;
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get_mut(&reference.id)
            .ok_or(ReceiptFault::new("POLICY_RECEIPT_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(ReceiptFault::new("POLICY_RECEIPT_AUTHORITY_INVALID"));
        }
        promote(row, now_ms);
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &ReceiptAuthority,
        payload: &Value,
        now_ms: u64,
    ) -> Result<Value, ReceiptFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(ReceiptFault::new("POLICY_RECEIPT_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(ReceiptFault::new("POLICY_RECEIPT_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(ReceiptFault::new("POLICY_RECEIPT_AUTHORITY_INVALID"));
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

    #[allow(dead_code)]
    pub(crate) fn assert_active(
        &self,
        authority: &ReceiptAuthority,
        ref_id: &str,
        expected_capability: &ReceiptCapability,
        expected_target_fingerprint: &str,
        now_ms: u64,
    ) -> Result<(), ReceiptFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get_mut(ref_id)
            .ok_or(ReceiptFault::new("POLICY_RECEIPT_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(ReceiptFault::new("POLICY_RECEIPT_AUTHORITY_INVALID"));
        }
        promote(row, now_ms);
        match row.status {
            LiveStatus::Expired => return Err(ReceiptFault::new("POLICY_RECEIPT_EXPIRED")),
            LiveStatus::Revoked => return Err(ReceiptFault::new("POLICY_RECEIPT_REVOKED")),
            LiveStatus::Active => {}
        }
        if row.capability != *expected_capability
            || row.target_fingerprint != expected_target_fingerprint
        {
            return Err(ReceiptFault::new("POLICY_RECEIPT_AUTHORITY_INVALID"));
        }
        Ok(())
    }
}

struct IssueFacts {
    decision: String,
    reason_code: String,
    hard: bool,
    capability: ReceiptCapability,
    target_fingerprint: String,
    rules_fingerprint: String,
    ttl_ms: u64,
    idempotency_key: String,
}

struct ExactReceiptRef {
    id: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

fn promote(row: &mut ReceiptRow, now_ms: u64) {
    if row.status == LiveStatus::Active && now_ms >= row.expires_at {
        row.status = LiveStatus::Expired;
    }
}

fn snapshot(row: &ReceiptRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "receiptVersion".to_owned(),
        Value::String("policy-receipt-v1".to_owned()),
    );
    output.insert("ref".to_owned(), json_ref(&row.ref_id));
    output.insert(
        "evaluatorVersion".to_owned(),
        Value::String("policy-v1".to_owned()),
    );
    output.insert("decision".to_owned(), Value::String(row.decision.clone()));
    output.insert(
        "reasonCode".to_owned(),
        Value::String(row.reason_code.clone()),
    );
    output.insert("hard".to_owned(), Value::Bool(row.hard));
    output.insert("capability".to_owned(), json_capability(&row.capability));
    output.insert(
        "targetFingerprint".to_owned(),
        Value::String(row.target_fingerprint.clone()),
    );
    output.insert(
        "rulesFingerprint".to_owned(),
        Value::String(row.rules_fingerprint.clone()),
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
    output.insert(
        "receiptDigest".to_owned(),
        Value::String(row.receipt_digest.clone()),
    );
    Value::Object(output)
}

fn json_ref(id: &str) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("policy-receipt".to_owned()),
    );
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(1));
    Value::Object(reference)
}

fn json_capability(capability: &ReceiptCapability) -> Value {
    let mut object = Map::new();
    object.insert("kind".to_owned(), Value::String(capability.kind.clone()));
    object.insert(
        "operation".to_owned(),
        Value::String(capability.operation.clone()),
    );
    Value::Object(object)
}

fn issue_scope(authority: &ReceiptAuthority, key: &str) -> String {
    format!(
        "{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &ReceiptAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, ReceiptFault> {
    for _ in 0..8 {
        let mut bytes = [0_u8; 32];
        fill(&mut bytes).map_err(|_| ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))?;
        let candidate = format!("receipt:{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(ReceiptFault::new("POLICY_RECEIPT_UNAVAILABLE"))
}

fn issue_fingerprint(facts: &IssueFacts) -> String {
    let body = format!(
        "{{\"schemaVersion\":1,\"receiptVersion\":\"policy-receipt-v1\",\"evaluatorVersion\":\"policy-v1\",\"decision\":{},\"reasonCode\":{},\"hard\":{},\"capability\":{{\"kind\":{},\"operation\":{}}},\"targetFingerprint\":{},\"rulesFingerprint\":{},\"ttlMs\":{}}}",
        json_string(&facts.decision),
        json_string(&facts.reason_code),
        if facts.hard { "true" } else { "false" },
        json_string(&facts.capability.kind),
        json_string(&facts.capability.operation),
        json_string(&facts.target_fingerprint),
        json_string(&facts.rules_fingerprint),
        facts.ttl_ms,
    );
    sha256_digest(format!("prologue-policy-receipt-issue-v1\0{body}").as_bytes())
}

fn receipt_digest(
    reference: &ExactReceiptRef,
    facts: &IssueFacts,
    issued_at: u64,
    expires_at: u64,
    authority: &ReceiptAuthority,
) -> String {
    let body = format!(
        "{{\"schemaVersion\":1,\"receiptVersion\":\"policy-receipt-v1\",\"ref\":{{\"kind\":\"policy-receipt\",\"id\":{},\"revision\":1}},\"evaluatorVersion\":\"policy-v1\",\"decision\":{},\"reasonCode\":{},\"hard\":{},\"capability\":{{\"kind\":{},\"operation\":{}}},\"targetFingerprint\":{},\"rulesFingerprint\":{},\"issuedAtMonotonicMs\":{},\"expiresAtMonotonicMs\":{},\"issuedStatus\":\"active\",\"ownerDigest\":{},\"runtimeInstance\":{},\"hostInstanceEpoch\":{}}}",
        json_string(&reference.id),
        json_string(&facts.decision),
        json_string(&facts.reason_code),
        if facts.hard { "true" } else { "false" },
        json_string(&facts.capability.kind),
        json_string(&facts.capability.operation),
        json_string(&facts.target_fingerprint),
        json_string(&facts.rules_fingerprint),
        issued_at,
        expires_at,
        json_string(&authority.owner_digest),
        json_string(&authority.runtime_instance),
        json_string(&authority.host_instance_epoch),
    );
    sha256_digest(format!("prologue-policy-receipt-v1\0{body}").as_bytes())
}

fn json_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_owned())
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, ReceiptFault> {
    let object = value
        .as_object()
        .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(object)
}

fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, ReceiptFault> {
    value
        .and_then(Value::as_str)
        .filter(|candidate| !candidate.is_empty() && candidate.len() <= 256)
        .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))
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

fn decode_capability(value: Option<&Value>) -> Result<ReceiptCapability, ReceiptFault> {
    let object = exact(
        value.ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?,
        &["kind", "operation"],
    )?;
    let kind = text(object.get("kind"))?;
    let operation = text(object.get("operation"))?;
    let valid = matches!(
        (kind, operation),
        (
            "path",
            "read" | "list" | "search" | "create" | "write" | "delete"
        ) | ("process", "execute")
            | ("network", "connect")
            | ("tool", "invoke")
    );
    if !valid {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(ReceiptCapability {
        kind: kind.to_owned(),
        operation: operation.to_owned(),
    })
}

fn decode_ref(value: Option<&Value>) -> Result<String, ReceiptFault> {
    let object = exact(
        value.ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != "policy-receipt" {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?;
    if revision != 1 {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(id.to_owned())
}

fn decode_issue_facts(payload: &Value) -> Result<IssueFacts, ReceiptFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "receiptVersion",
            "evaluatorVersion",
            "decision",
            "reasonCode",
            "hard",
            "capability",
            "targetFingerprint",
            "rulesFingerprint",
            "ttlMs",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1))
        || text(body.get("receiptVersion"))? != "policy-receipt-v1"
        || text(body.get("evaluatorVersion"))? != "policy-v1"
    {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let decision = text(body.get("decision"))?;
    if !matches!(decision, "allow" | "ask" | "deny") {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let reason_code = text(body.get("reasonCode"))?;
    if !matches!(
        reason_code,
        "HARD_DENY_MATCHED"
            | "POLICY_RULE_DENY"
            | "POLICY_RULE_ASK"
            | "POLICY_RULE_ALLOW"
            | "POLICY_DEFAULT_DENY"
            | "POLICY_APPROVAL_DISABLED"
    ) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let hard = body
        .get("hard")
        .and_then(Value::as_bool)
        .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?;
    let capability = decode_capability(body.get("capability"))?;
    let target_fingerprint = text(body.get("targetFingerprint"))?;
    let rules_fingerprint = text(body.get("rulesFingerprint"))?;
    if !is_digest(target_fingerprint) || !is_digest(rules_fingerprint) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let ttl_ms = body
        .get("ttlMs")
        .and_then(Value::as_u64)
        .ok_or(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"))?;
    if !(MINIMUM_TTL_MS..=MAXIMUM_TTL_MS).contains(&ttl_ms) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(IssueFacts {
        decision: decision.to_owned(),
        reason_code: reason_code.to_owned(),
        hard,
        capability,
        target_fingerprint: target_fingerprint.to_owned(),
        rules_fingerprint: rules_fingerprint.to_owned(),
        ttl_ms,
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<ExactReceiptRef, ReceiptFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(ExactReceiptRef {
        id: decode_ref(body.get("ref"))?,
    })
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, ReceiptFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(ReceiptFault::new("POLICY_RECEIPT_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id: decode_ref(body.get("ref"))?,
        idempotency_key: idempotency_key.to_owned(),
    })
}
