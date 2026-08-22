//! Typed authorization-grant issue/inspect/revoke. Durable rows live in
//! `prologue-storage`. Lookup/consume are crate-internal, not JS commands.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use prologue_storage::authorization_grant::{
    compute_channel_proof_digest, consume_authorization_grant_nonce, inspect_grant, issue_grant,
    lookup_authorization_grant, revoke_grant, GrantFault, GrantIssueRow, GrantRecord,
};
use prologue_storage::SqliteStore;
use serde_json::{json, Map, Value};

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct GrantAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

struct Inner {
    transports: HashMap<String, GrantAuthority>,
}

pub(crate) struct AuthorizationGrantState {
    inner: Mutex<Inner>,
}

impl AuthorizationGrantState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner {
                transports: HashMap::new(),
            }),
        }
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: GrantAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(&self, transport_id: &str) -> Result<GrantAuthority, GrantFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| GrantFault::new("GRANT_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(GrantFault::new("GRANT_AUTHORITY_INVALID"))
    }
}

pub(crate) fn handle(
    state: &AuthorizationGrantState,
    store: &SqliteStore,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, GrantFault> {
    let authority = state.authority_for(transport_id)?;
    match operation {
        "issue" => issue(store, &authority, payload),
        "inspect" => inspect(store, &authority, payload),
        "revoke" => revoke(store, &authority, payload),
        _ => Err(GrantFault::new("GRANT_PROTOCOL_INVALID")),
    }
}

pub(crate) fn lookup_for_file_write(
    store: &SqliteStore,
    owner_digest: &str,
    host_instance_epoch: &str,
    grant_id: &str,
    revision: u32,
    now_wall_ms: u64,
) -> Result<(), GrantFault> {
    lookup_authorization_grant(
        store,
        owner_digest,
        host_instance_epoch,
        grant_id,
        revision,
        now_wall_ms,
    )
    .map(|_| ())
}

#[allow(dead_code)]
pub(crate) fn consume_nonce(
    store: &SqliteStore,
    authority: &GrantAuthority,
    grant_id: &str,
    revision: u32,
    expected_effect_id: &str,
    expected_effect_revision: u32,
    expected_input_hash: &str,
    now_wall_ms: u64,
) -> Result<GrantRecord, GrantFault> {
    consume_authorization_grant_nonce(
        store,
        &authority.owner_digest,
        &authority.host_instance_epoch,
        grant_id,
        revision,
        expected_effect_id,
        expected_effect_revision,
        expected_input_hash,
        now_wall_ms,
    )
}

fn issue(
    store: &SqliteStore,
    authority: &GrantAuthority,
    payload: &Value,
) -> Result<Value, GrantFault> {
    let facts = decode_issue(payload)?;
    let digest = compute_channel_proof_digest(
        &authority.owner_digest,
        &facts.session_id,
        facts.session_revision,
        &facts.operation_id,
        facts.operation_revision,
        &facts.pending_id,
        1,
        facts.responded_pending_revision,
    )?;
    let mut last = GrantFault::new("GRANT_UNAVAILABLE");
    for _ in 0..8 {
        let grant_id = mint_grant_id()?;
        let nonce_digest = mint_nonce_digest()?;
        match issue_grant(
            store,
            GrantIssueRow {
                owner_digest: &authority.owner_digest,
                runtime_instance: &authority.runtime_instance,
                host_instance_epoch: &authority.host_instance_epoch,
                grant_id: &grant_id,
                session_id: &facts.session_id,
                session_revision: facts.session_revision,
                operation_id: &facts.operation_id,
                operation_revision: facts.operation_revision,
                effect_id: &facts.effect_id,
                effect_revision: facts.effect_revision,
                effect_class: &facts.effect_class,
                capability_kind: &facts.capability_kind,
                capability_operation: &facts.capability_operation,
                implementation_kind: &facts.implementation_kind,
                implementation_id: &facts.implementation_id,
                implementation_revision: facts.implementation_revision,
                input_hash: &facts.input_hash,
                permission_snapshot_hash: &facts.permission_snapshot_hash,
                pending_id: &facts.pending_id,
                responded_pending_revision: facts.responded_pending_revision,
                expires_at: &facts.expires_at,
                channel_proof_digest: &digest,
                nonce_digest: &nonce_digest,
                idempotency_key: &facts.idempotency_key,
            },
        ) {
            Ok(row) => return Ok(snapshot(&row)),
            Err(fault) if fault.code == "GRANT_UNAVAILABLE" => {
                last = fault;
                continue;
            }
            Err(fault) => return Err(fault),
        }
    }
    Err(last)
}

fn inspect(
    store: &SqliteStore,
    authority: &GrantAuthority,
    payload: &Value,
) -> Result<Value, GrantFault> {
    let grant_id = decode_inspect(payload)?;
    let row = inspect_grant(store, &authority.owner_digest, &grant_id)?;
    Ok(snapshot(&row))
}

fn revoke(
    store: &SqliteStore,
    authority: &GrantAuthority,
    payload: &Value,
) -> Result<Value, GrantFault> {
    let request = decode_revoke(payload)?;
    let row = revoke_grant(
        store,
        &authority.owner_digest,
        &request.grant_id,
        &request.idempotency_key,
    )?;
    Ok(snapshot(&row))
}

struct IssueFacts {
    session_id: String,
    session_revision: u32,
    operation_id: String,
    operation_revision: u32,
    effect_id: String,
    effect_revision: u32,
    effect_class: String,
    capability_kind: String,
    capability_operation: String,
    implementation_kind: String,
    implementation_id: String,
    implementation_revision: u32,
    input_hash: String,
    permission_snapshot_hash: String,
    pending_id: String,
    responded_pending_revision: u32,
    expires_at: String,
    idempotency_key: String,
}

struct RevokeRequest {
    grant_id: String,
    idempotency_key: String,
}

fn snapshot(row: &GrantRecord) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "grantVersion".to_owned(),
        Value::String("authorization-grant-v1".to_owned()),
    );
    output.insert(
        "ref".to_owned(),
        json_ref("authorization-grant", &row.grant_id, 1),
    );
    output.insert(
        "ownerNamespaceDigest".to_owned(),
        Value::String(row.owner_digest.clone()),
    );
    output.insert(
        "sessionRef".to_owned(),
        json_ref("session", &row.session_id, row.session_revision),
    );
    output.insert(
        "operationRef".to_owned(),
        json_ref("operation", &row.operation_id, row.operation_revision),
    );
    output.insert(
        "effectRef".to_owned(),
        json_ref("effect", &row.effect_id, row.effect_revision),
    );
    output.insert(
        "effectClass".to_owned(),
        Value::String(row.effect_class.clone()),
    );
    output.insert(
        "capability".to_owned(),
        json!({
            "kind": row.capability_kind,
            "operation": row.capability_operation
        }),
    );
    output.insert(
        "implementationRef".to_owned(),
        json_ref(
            &row.implementation_kind,
            &row.implementation_id,
            row.implementation_revision,
        ),
    );
    output.insert(
        "inputHash".to_owned(),
        Value::String(row.input_hash.clone()),
    );
    output.insert(
        "permissionSnapshotHash".to_owned(),
        Value::String(row.permission_snapshot_hash.clone()),
    );
    output.insert(
        "pendingIssuanceRef".to_owned(),
        json_ref("pending", &row.pending_id, 1),
    );
    output.insert(
        "respondedPendingRevision".to_owned(),
        Value::from(row.responded_pending_revision),
    );
    output.insert(
        "expiresAt".to_owned(),
        Value::String(row.expires_at.clone()),
    );
    output.insert(
        "channelProofDigest".to_owned(),
        Value::String(row.channel_proof_digest.clone()),
    );
    output.insert("nonceConsumed".to_owned(), Value::Bool(row.nonce_consumed));
    output.insert("status".to_owned(), Value::String(row.status.clone()));
    Value::Object(output)
}

fn json_ref(kind: &str, id: &str, revision: u32) -> Value {
    json!({ "kind": kind, "id": id, "revision": revision })
}

fn mint_grant_id() -> Result<String, GrantFault> {
    let mut bytes = [0_u8; 32];
    fill(&mut bytes).map_err(|_| GrantFault::new("GRANT_UNAVAILABLE"))?;
    Ok(format!("grant:{}", URL_SAFE_NO_PAD.encode(bytes)))
}

fn mint_nonce_digest() -> Result<String, GrantFault> {
    let mut raw = [0_u8; 32];
    fill(&mut raw).map_err(|_| GrantFault::new("GRANT_UNAVAILABLE"))?;
    let mut preimage = Vec::from(*b"prologue-grant-nonce-v1\0");
    preimage.extend_from_slice(&raw);
    Ok(sha256_digest(&preimage))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, GrantFault> {
    let object = value
        .as_object()
        .ok_or(GrantFault::new("GRANT_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok(object)
}

fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, GrantFault> {
    value
        .and_then(Value::as_str)
        .filter(|candidate| !candidate.is_empty() && candidate.len() <= 256)
        .ok_or(GrantFault::new("GRANT_INPUT_INVALID"))
}

fn is_hash(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value[7..]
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

fn is_expires_at(value: &str) -> bool {
    value.len() == 24
        && value.as_bytes()[10] == b'T'
        && value.as_bytes()[23] == b'Z'
        && value.as_bytes()[4] == b'-'
        && value.as_bytes()[7] == b'-'
        && value.as_bytes()[13] == b':'
        && value.as_bytes()[16] == b':'
        && value.as_bytes()[19] == b'.'
}

fn revision(value: Option<&Value>) -> Result<u32, GrantFault> {
    let parsed = value
        .and_then(Value::as_u64)
        .ok_or(GrantFault::new("GRANT_INPUT_INVALID"))?;
    if parsed < 1 || parsed > 2147483647 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok(parsed as u32)
}

fn decode_kind_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), GrantFault> {
    let object = exact(
        value.ok_or(GrantFault::new("GRANT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != kind {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok((id.to_owned(), revision(object.get("revision"))?))
}

fn decode_implementation(value: Option<&Value>) -> Result<(String, String, u32), GrantFault> {
    let object = exact(
        value.ok_or(GrantFault::new("GRANT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    let kind = text(object.get("kind"))?;
    match kind {
        "tool" | "mcp-tool" | "hook" | "artifact-driver" | "data-source-driver" | "command"
        | "script" => {}
        _ => return Err(GrantFault::new("GRANT_INPUT_INVALID")),
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok((
        kind.to_owned(),
        id.to_owned(),
        revision(object.get("revision"))?,
    ))
}

fn decode_capability(value: Option<&Value>) -> Result<(String, String), GrantFault> {
    let object = exact(
        value.ok_or(GrantFault::new("GRANT_INPUT_INVALID"))?,
        &["kind", "operation"],
    )?;
    let kind = text(object.get("kind"))?;
    let operation = text(object.get("operation"))?;
    let legal = matches!(
        (kind, operation),
        (
            "path",
            "read" | "list" | "search" | "create" | "write" | "delete"
        ) | ("process", "execute")
            | ("network", "connect")
            | ("tool", "invoke")
    );
    if !legal {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok((kind.to_owned(), operation.to_owned()))
}

fn decode_issue(payload: &Value) -> Result<IssueFacts, GrantFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "sessionRef",
            "operationRef",
            "effectRef",
            "effectClass",
            "capability",
            "implementationRef",
            "inputHash",
            "permissionSnapshotHash",
            "pendingIssuanceRef",
            "respondedPendingRevision",
            "expiresAt",
            "idempotencyKey",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let (session_id, session_revision) = decode_kind_ref(body.get("sessionRef"), "session")?;
    let (operation_id, operation_revision) =
        decode_kind_ref(body.get("operationRef"), "operation")?;
    let (effect_id, effect_revision) = decode_kind_ref(body.get("effectRef"), "effect")?;
    let effect_class = text(body.get("effectClass"))?;
    match effect_class {
        "safe_read"
        | "mutating_local"
        | "mutating_external"
        | "user_visible_effect"
        | "unknown" => {}
        _ => return Err(GrantFault::new("GRANT_INPUT_INVALID")),
    }
    let (capability_kind, capability_operation) = decode_capability(body.get("capability"))?;
    let (implementation_kind, implementation_id, implementation_revision) =
        decode_implementation(body.get("implementationRef"))?;
    let input_hash = text(body.get("inputHash"))?;
    let permission_snapshot_hash = text(body.get("permissionSnapshotHash"))?;
    if !is_hash(input_hash) || !is_hash(permission_snapshot_hash) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let (pending_id, pending_revision) =
        decode_kind_ref(body.get("pendingIssuanceRef"), "pending")?;
    if pending_revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let responded_pending_revision = revision(body.get("respondedPendingRevision"))?;
    let expires_at = text(body.get("expiresAt"))?;
    if !is_expires_at(expires_at) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok(IssueFacts {
        session_id,
        session_revision,
        operation_id,
        operation_revision,
        effect_id,
        effect_revision,
        effect_class: effect_class.to_owned(),
        capability_kind,
        capability_operation,
        implementation_kind,
        implementation_id,
        implementation_revision,
        input_hash: input_hash.to_owned(),
        permission_snapshot_hash: permission_snapshot_hash.to_owned(),
        pending_id,
        responded_pending_revision,
        expires_at: expires_at.to_owned(),
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, GrantFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let (grant_id, revision) = decode_kind_ref(body.get("ref"), "authorization-grant")?;
    if revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok(grant_id)
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, GrantFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let (grant_id, revision) = decode_kind_ref(body.get("ref"), "authorization-grant")?;
    if revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        grant_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}
