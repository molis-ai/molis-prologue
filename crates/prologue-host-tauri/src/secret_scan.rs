//! Process-private secret-scan decision table. Memory receipts have no
//! Host authority. Not exposed as a Tauri command.

#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const MAX_REVISION: u64 = 2147483647;
const MAX_EXPIRES: u64 = 9007199254740991;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct SecretScanAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct SecretScanFault {
    pub code: &'static str,
}

impl SecretScanFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct DecisionBinding {
    decision_id: String,
    revision: u32,
    decision: String,
    expires_at_ms: u64,
    content_fingerprint: Option<String>,
    target_fingerprint: Option<String>,
    ruleset_fingerprint: Option<String>,
}

struct DecisionRow {
    authority: SecretScanAuthority,
    binding: DecisionBinding,
}

struct Inner {
    transports: HashMap<String, SecretScanAuthority>,
    rows: HashMap<String, DecisionRow>,
    apply_keys: HashMap<String, String>,
}

impl Inner {
    fn new() -> Self {
        Self {
            transports: HashMap::new(),
            rows: HashMap::new(),
            apply_keys: HashMap::new(),
        }
    }
}

pub(crate) struct SecretScanDecisionState {
    inner: Mutex<Inner>,
}

impl SecretScanDecisionState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: SecretScanAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<SecretScanAuthority, SecretScanFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(SecretScanFault::new("SECRET_SCAN_AUTHORITY_INVALID"))
    }

    pub(crate) fn restart(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            *inner = Inner::new();
        }
    }

    pub(crate) fn row_count(&self) -> usize {
        self.inner.lock().map(|inner| inner.rows.len()).unwrap_or(0)
    }

    pub(crate) fn apply(
        &self,
        authority: &SecretScanAuthority,
        payload: &Value,
    ) -> Result<Value, SecretScanFault> {
        let facts = decode_apply(payload)?;
        let scope = apply_scope(authority, &facts.idempotency_key);
        let row_key = row_key(
            authority,
            &facts.binding.decision_id,
            facts.binding.revision,
        );
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"))?;
        if let Some(bound) = inner.apply_keys.get(&scope) {
            if bound != &row_key {
                return Err(SecretScanFault::new("SECRET_SCAN_IDEMPOTENCY_CONFLICT"));
            }
            let row = inner
                .rows
                .get(bound)
                .ok_or(SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"))?;
            if row.authority != *authority || row.binding != facts.binding {
                return Err(SecretScanFault::new("SECRET_SCAN_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(&row.binding));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"));
        }
        if inner.rows.contains_key(&row_key) {
            return Err(SecretScanFault::new("SECRET_SCAN_IDEMPOTENCY_CONFLICT"));
        }
        let row = DecisionRow {
            authority: authority.clone(),
            binding: facts.binding,
        };
        inner.apply_keys.insert(scope, row_key.clone());
        let output = snapshot(&row.binding);
        inner.rows.insert(row_key, row);
        Ok(output)
    }

    pub(crate) fn lookup_allow(
        &self,
        authority: &SecretScanAuthority,
        decision_id: &str,
        revision: u32,
        now_ms: u64,
    ) -> Result<(), SecretScanFault> {
        if decision_id.contains('\0') || decision_id.is_empty() || decision_id.len() > 256 {
            return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
        }
        if revision < 1 {
            return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
        }
        let inner = self
            .inner
            .lock()
            .map_err(|_| SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"))?;
        let row_key = row_key(authority, decision_id, revision);
        let Some(row) = inner.rows.get(&row_key) else {
            return Err(SecretScanFault::new("SECRET_SCAN_REQUIRED"));
        };
        if row.authority != *authority {
            return Err(SecretScanFault::new("SECRET_SCAN_AUTHORITY_INVALID"));
        }
        if row.binding.decision != "allow" || now_ms >= row.binding.expires_at_ms {
            return Err(SecretScanFault::new("SECRET_SCAN_REQUIRED"));
        }
        Ok(())
    }

    pub(crate) fn lookup_allow_bound(
        &self,
        authority: &SecretScanAuthority,
        decision_id: &str,
        revision: u32,
        now_ms: u64,
        content_fingerprint: &str,
        target_fingerprint: &str,
        ruleset_fingerprint: &str,
    ) -> Result<(), SecretScanFault> {
        if !is_digest(content_fingerprint)
            || !is_digest(target_fingerprint)
            || !is_digest(ruleset_fingerprint)
        {
            return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
        }
        if decision_id.contains('\0') || decision_id.is_empty() || decision_id.len() > 256 {
            return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
        }
        if revision < 1 {
            return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
        }
        let inner = self
            .inner
            .lock()
            .map_err(|_| SecretScanFault::new("SECRET_SCAN_UNAVAILABLE"))?;
        let row_key = row_key(authority, decision_id, revision);
        let Some(row) = inner.rows.get(&row_key) else {
            return Err(SecretScanFault::new("SECRET_SCAN_REQUIRED"));
        };
        if row.authority != *authority {
            return Err(SecretScanFault::new("SECRET_SCAN_AUTHORITY_INVALID"));
        }
        if row.binding.decision != "allow" || now_ms >= row.binding.expires_at_ms {
            return Err(SecretScanFault::new("SECRET_SCAN_REQUIRED"));
        }
        match (
            row.binding.content_fingerprint.as_deref(),
            row.binding.target_fingerprint.as_deref(),
            row.binding.ruleset_fingerprint.as_deref(),
        ) {
            (Some(content), Some(target), Some(ruleset))
                if content == content_fingerprint
                    && target == target_fingerprint
                    && ruleset == ruleset_fingerprint =>
            {
                Ok(())
            }
            _ => Err(SecretScanFault::new("SECRET_SCAN_REQUIRED")),
        }
    }
}

struct ApplyFacts {
    binding: DecisionBinding,
    idempotency_key: String,
}

fn snapshot(binding: &DecisionBinding) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "ref".to_owned(),
        json_ref(&binding.decision_id, binding.revision),
    );
    output.insert(
        "decision".to_owned(),
        Value::String(binding.decision.clone()),
    );
    output.insert("expiresAtMs".to_owned(), Value::from(binding.expires_at_ms));
    output.insert("status".to_owned(), Value::String("ready".to_owned()));
    Value::Object(output)
}

fn json_ref(id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("secret-scan-decision".to_owned()),
    );
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn apply_scope(authority: &SecretScanAuthority, key: &str) -> String {
    format!(
        "apply\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn row_key(authority: &SecretScanAuthority, decision_id: &str, revision: u32) -> String {
    format!(
        "{}\0{}\0{}\0{}\0{}",
        authority.owner_digest,
        authority.runtime_instance,
        authority.host_instance_epoch,
        decision_id,
        revision
    )
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, SecretScanFault> {
    let object = value
        .as_object()
        .ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, SecretScanFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    Ok(text)
}

fn decode_u64(value: Option<&Value>) -> Result<u64, SecretScanFault> {
    let value = value.ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    value
        .as_u64()
        .ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, SecretScanFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    Ok(revision as u32)
}

fn is_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with(DIGEST_PREFIX)
        && value[DIGEST_PREFIX.len()..]
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn decode_digest(value: Option<&Value>) -> Result<String, SecretScanFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))?;
    if !is_digest(text) {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    Ok(text.to_owned())
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, SecretScanFault> {
    let object = payload
        .as_object()
        .ok_or(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"))?;
    let bound = object.contains_key("contentFingerprint")
        || object.contains_key("targetFingerprint")
        || object.contains_key("rulesetFingerprint");
    let keys: &[&str] = if bound {
        &[
            "schemaVersion",
            "decisionId",
            "revision",
            "decision",
            "expiresAtMs",
            "idempotencyKey",
            "contentFingerprint",
            "targetFingerprint",
            "rulesetFingerprint",
        ]
    } else {
        &[
            "schemaVersion",
            "decisionId",
            "revision",
            "decision",
            "expiresAtMs",
            "idempotencyKey",
        ]
    };
    let body = exact(payload, keys)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    let decision_id = owner_part(body.get("decisionId"))?;
    let revision = decode_revision(body.get("revision"))?;
    let decision = owner_part(body.get("decision"))?;
    if decision != "allow" && decision != "block" && decision != "unavailable" {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    let expires_at_ms = decode_u64(body.get("expiresAtMs"))?;
    if expires_at_ms < 1 || expires_at_ms > MAX_EXPIRES {
        return Err(SecretScanFault::new("SECRET_SCAN_INPUT_INVALID"));
    }
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    let (content_fingerprint, target_fingerprint, ruleset_fingerprint) = if bound {
        (
            Some(decode_digest(body.get("contentFingerprint"))?),
            Some(decode_digest(body.get("targetFingerprint"))?),
            Some(decode_digest(body.get("rulesetFingerprint"))?),
        )
    } else {
        (None, None, None)
    };
    Ok(ApplyFacts {
        binding: DecisionBinding {
            decision_id: decision_id.to_owned(),
            revision,
            decision: decision.to_owned(),
            expires_at_ms,
            content_fingerprint,
            target_fingerprint,
            ruleset_fingerprint,
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}
