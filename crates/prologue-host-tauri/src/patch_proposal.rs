//! Process-private patch proposal table. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! This module is compiled into focused tests via `#[path]`. It is not
//! registered on `HostState` or as a Tauri command.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const PROPOSAL_PREFIX: &str = "proposal:";
const PROPOSAL_KIND: &str = "patch-proposal";
const SNAPSHOT_VERSION: &str = "patch-proposal-v1";
const MAX_REVISION: u64 = 2147483647;
const MAX_TEXT: usize = 1048576;
const MAX_DISPLAY: usize = 4351;
const MAX_MTIME: u64 = 9007199254740991;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PatchProposalAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchProposalFault {
    pub code: &'static str,
}

impl PatchProposalFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Held,
    Revoked,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Held => "held",
            Self::Revoked => "revoked",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum TargetKind {
    File,
    AbsentLeaf,
}

impl TargetKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::File => "file",
            Self::AbsentLeaf => "absent-leaf",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SizeClass {
    Empty,
    Bounded,
    Large,
}

#[derive(Clone, PartialEq, Eq)]
struct ProposalBinding {
    root_id: String,
    root_revision: u32,
    path_id: String,
    path_revision: u32,
    target_kind: TargetKind,
    size_class: SizeClass,
    mtime_ms: Option<u64>,
    identity_fingerprint: String,
    safe_relative_display: String,
    base_fingerprint: String,
    operation_id: String,
    operation_revision: u32,
    text_hash: String,
    text_length: u64,
}

struct ProposalRow {
    ref_id: String,
    authority: PatchProposalAuthority,
    binding: ProposalBinding,
    text: String,
    status: LiveStatus,
}

struct Inner {
    rows: HashMap<String, ProposalRow>,
    apply_keys: HashMap<String, String>,
    revoke_keys: HashMap<String, String>,
    mint_count: u64,
}

impl Inner {
    fn new() -> Self {
        Self {
            rows: HashMap::new(),
            apply_keys: HashMap::new(),
            revoke_keys: HashMap::new(),
            mint_count: 0,
        }
    }
}

pub(crate) struct PatchProposalState {
    inner: Mutex<Inner>,
}

impl PatchProposalState {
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
        authority: &PatchProposalAuthority,
        payload: &Value,
    ) -> Result<Value, PatchProposalFault> {
        let facts = decode_apply(payload)?;
        let scope = apply_scope(authority, &facts.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.apply_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get(&ref_id)
                .ok_or(PatchProposalFault::new("PATCH_PROTOCOL_INVALID"))?;
            if row.binding != facts.binding || row.authority != *authority {
                return Err(PatchProposalFault::new("PATCH_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(PatchProposalFault::new("PATCH_UNAVAILABLE"));
        }
        let ref_id = mint_ref_id(&mut inner)?;
        let row = ProposalRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            binding: facts.binding,
            text: facts.text,
            status: LiveStatus::Held,
        };
        inner.apply_keys.insert(scope, ref_id);
        let output = snapshot(&row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &PatchProposalAuthority,
        payload: &Value,
    ) -> Result<Value, PatchProposalFault> {
        let reference = decode_inspect(payload)?;
        let inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(&reference)
            .ok_or(PatchProposalFault::new("PATCH_PROPOSAL_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(PatchProposalFault::new("PATCH_AUTHORITY_INVALID"));
        }
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &PatchProposalAuthority,
        payload: &Value,
    ) -> Result<Value, PatchProposalFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(PatchProposalFault::new("PATCH_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(PatchProposalFault::new("PATCH_PROPOSAL_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(PatchProposalFault::new("PATCH_AUTHORITY_INVALID"));
            }
            if row.status == LiveStatus::Held {
                row.status = LiveStatus::Revoked;
            }
            snapshot(row)
        };
        inner.revoke_keys.insert(scope, request.ref_id);
        Ok(output)
    }

    pub(crate) fn assert_held(
        &self,
        authority: &PatchProposalAuthority,
        proposal_id: &str,
        root_id: &str,
        root_revision: u32,
        operation_id: &str,
        operation_revision: u32,
        base_fingerprint: &str,
        text_hash: &str,
        text_length: u64,
    ) -> Result<Value, PatchProposalFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(proposal_id)
            .ok_or(PatchProposalFault::new("PATCH_PROPOSAL_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(PatchProposalFault::new("PATCH_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Revoked {
            return Err(PatchProposalFault::new("PATCH_PROPOSAL_REVOKED"));
        }
        if row.binding.root_id != root_id
            || row.binding.root_revision != root_revision
            || row.binding.operation_id != operation_id
            || row.binding.operation_revision != operation_revision
            || row.binding.base_fingerprint != base_fingerprint
            || row.binding.text_hash != text_hash
            || row.binding.text_length != text_length
        {
            return Err(PatchProposalFault::new("PATCH_ASSERT_MISMATCH"));
        }
        Ok(assert_fact(&row.ref_id))
    }

    pub(crate) fn stored_text(
        &self,
        authority: &PatchProposalAuthority,
        proposal_id: &str,
    ) -> Result<String, PatchProposalFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(proposal_id)
            .ok_or(PatchProposalFault::new("PATCH_PROPOSAL_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(PatchProposalFault::new("PATCH_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Revoked {
            return Err(PatchProposalFault::new("PATCH_PROPOSAL_REVOKED"));
        }
        Ok(row.text.clone())
    }

    pub(crate) fn binding(
        &self,
        authority: &PatchProposalAuthority,
        proposal_id: &str,
    ) -> Result<HeldProposalBinding, PatchProposalFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(proposal_id)
            .ok_or(PatchProposalFault::new("PATCH_PROPOSAL_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(PatchProposalFault::new("PATCH_AUTHORITY_INVALID"));
        }
        Ok(HeldProposalBinding {
            root_id: row.binding.root_id.clone(),
            root_revision: row.binding.root_revision,
            path_id: row.binding.path_id.clone(),
            path_revision: row.binding.path_revision,
            kind: row.binding.target_kind.as_str(),
            identity_fingerprint: row.binding.identity_fingerprint.clone(),
            safe_relative_display: row.binding.safe_relative_display.clone(),
            base_fingerprint: row.binding.base_fingerprint.clone(),
            status: row.status.as_str(),
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct HeldProposalBinding {
    pub root_id: String,
    pub root_revision: u32,
    pub path_id: String,
    pub path_revision: u32,
    pub kind: &'static str,
    pub identity_fingerprint: String,
    pub safe_relative_display: String,
    pub base_fingerprint: String,
    pub status: &'static str,
}

struct ApplyFacts {
    binding: ProposalBinding,
    text: String,
    idempotency_key: String,
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

fn snapshot(row: &ProposalRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_proposal_ref(&row.ref_id));
    output.insert(
        "rootRef".to_owned(),
        json_kind_ref(
            "authorized-root",
            &row.binding.root_id,
            row.binding.root_revision,
        ),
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
        "baseFingerprint".to_owned(),
        Value::String(row.binding.base_fingerprint.clone()),
    );
    output.insert(
        "textHash".to_owned(),
        Value::String(row.binding.text_hash.clone()),
    );
    output.insert(
        "textLength".to_owned(),
        Value::from(row.binding.text_length),
    );
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    Value::Object(output)
}

fn assert_fact(proposal_id: &str) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_proposal_ref(proposal_id));
    output.insert("status".to_owned(), Value::String("held".to_owned()));
    Value::Object(output)
}

fn json_proposal_ref(id: &str) -> Value {
    json_kind_ref(PROPOSAL_KIND, id, 1)
}

fn json_kind_ref(kind: &str, id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(kind.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn apply_scope(authority: &PatchProposalAuthority, key: &str) -> String {
    format!(
        "apply\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn revoke_scope(authority: &PatchProposalAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, PatchProposalFault> {
    for _ in 0..8 {
        let mut bytes = [0u8; 32];
        fill(&mut bytes).map_err(|_| PatchProposalFault::new("PATCH_UNAVAILABLE"))?;
        let candidate = format!("{PROPOSAL_PREFIX}{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(PatchProposalFault::new("PATCH_UNAVAILABLE"))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchProposalFault> {
    let object = value
        .as_object()
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchProposalFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchProposalFault> {
    let value = value.ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchProposalFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_mtime(value: Option<&Value>) -> Result<Option<u64>, PatchProposalFault> {
    let value = value.ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if value.is_null() {
        return Ok(None);
    }
    if value.to_string() == "-0" {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let ms = value
        .as_u64()
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if ms > MAX_MTIME {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(Some(ms))
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchProposalFault> {
    let object = exact(
        value.ok_or(PatchProposalFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_proposal_ref(value: Option<&Value>) -> Result<String, PatchProposalFault> {
    let (id, revision) = decode_shape_ref(value, PROPOSAL_KIND)?;
    if revision != 1 || !id.starts_with(PROPOSAL_PREFIX) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(id)
}

fn decode_display(value: Option<&Value>) -> Result<String, PatchProposalFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if text.is_empty() || text.len() > MAX_DISPLAY || text.contains('\0') {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    if text.bytes().any(|byte| byte < 32 || byte == 127) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(text.to_owned())
}

fn decode_patch_text(value: Option<&Value>) -> Result<String, PatchProposalFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchProposalFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.len() > MAX_TEXT {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(text.to_owned())
}

fn decode_target(
    value: Option<&Value>,
    root_id: &str,
    root_revision: u32,
) -> Result<
    (
        String,
        u32,
        TargetKind,
        SizeClass,
        Option<u64>,
        String,
        String,
    ),
    PatchProposalFault,
> {
    let object = exact(
        value.ok_or(PatchProposalFault::new("PATCH_INVALID"))?,
        &[
            "schemaVersion",
            "ref",
            "rootRef",
            "grantRevision",
            "kind",
            "sizeClass",
            "mtimeMs",
            "identityFingerprint",
            "safeRelativeDisplay",
        ],
    )?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let (path_id, path_revision) = decode_shape_ref(object.get("ref"), "opaque-path")?;
    let (target_root_id, target_root_revision) =
        decode_shape_ref(object.get("rootRef"), "authorized-root")?;
    if target_root_id != root_id || target_root_revision != root_revision {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let grant_revision = decode_revision(object.get("grantRevision"))?;
    if grant_revision != root_revision {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let target_kind = match owner_part(object.get("kind"))? {
        "file" => TargetKind::File,
        "absent-leaf" => TargetKind::AbsentLeaf,
        _ => return Err(PatchProposalFault::new("PATCH_INVALID")),
    };
    let size_class = match owner_part(object.get("sizeClass"))? {
        "empty" => SizeClass::Empty,
        "bounded" => SizeClass::Bounded,
        "large" => SizeClass::Large,
        _ => return Err(PatchProposalFault::new("PATCH_INVALID")),
    };
    let mtime_ms = decode_mtime(object.get("mtimeMs"))?;
    let identity_fingerprint = owner_part(object.get("identityFingerprint"))?;
    if !is_digest(identity_fingerprint) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let safe_relative_display = decode_display(object.get("safeRelativeDisplay"))?;
    Ok((
        path_id,
        path_revision,
        target_kind,
        size_class,
        mtime_ms,
        identity_fingerprint.to_owned(),
        safe_relative_display,
    ))
}

fn decode_patch(value: Option<&Value>) -> Result<String, PatchProposalFault> {
    let object = exact(
        value.ok_or(PatchProposalFault::new("PATCH_INVALID"))?,
        &["schemaVersion", "grammar", "text"],
    )?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    if owner_part(object.get("grammar"))? != "replace-text-v1" {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    decode_patch_text(object.get("text"))
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, PatchProposalFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "rootRef",
            "targetRef",
            "baseFingerprint",
            "patch",
            "operationRef",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let (
        path_id,
        path_revision,
        target_kind,
        size_class,
        mtime_ms,
        identity_fingerprint,
        safe_relative_display,
    ) = decode_target(body.get("targetRef"), &root_id, root_revision)?;
    let base_fingerprint = owner_part(body.get("baseFingerprint"))?;
    if !is_digest(base_fingerprint) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let text = decode_patch(body.get("patch"))?;
    let (operation_id, operation_revision) =
        decode_shape_ref(body.get("operationRef"), "operation")?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let text_hash = sha256_digest(text.as_bytes());
    let text_length = text.len() as u64;
    Ok(ApplyFacts {
        binding: ProposalBinding {
            root_id,
            root_revision,
            path_id,
            path_revision,
            target_kind,
            size_class,
            mtime_ms,
            identity_fingerprint,
            safe_relative_display,
            base_fingerprint: base_fingerprint.to_owned(),
            operation_id,
            operation_revision,
            text_hash,
            text_length,
        },
        text,
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, PatchProposalFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    decode_proposal_ref(body.get("ref"))
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, PatchProposalFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    let ref_id = decode_proposal_ref(body.get("ref"))?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(PatchProposalFault::new("PATCH_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
