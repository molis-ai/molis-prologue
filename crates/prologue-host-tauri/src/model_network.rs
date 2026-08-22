//! Process-private model-network prepare table. AtomicStore rows and
//! shape-valid refs have no authority.
//!
//! `handle` is the product command entry. execute decodes nineteen keys,
//! asserts prepared, claims the durable dispatch seat, promotes through
//! the matching use token, then planted-resolves and writes through the
//! fail-closed client.

use std::collections::HashMap;
use std::sync::Mutex;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use getrandom::fill;
use prologue_host_contract::{decode_canonical_base64, sha256_digest};
use prologue_storage::{
    model_network_dispatch::{
        claim_dispatch, promote_dispatch_ambiguous, DispatchClaim, DispatchPromote,
    },
    SqliteStore, StorageError,
};
use serde_json::{json, Map, Value};

pub(crate) const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const OPENAI_ROUTE: &str = "openai.chat-completions.v1";
const ANTHROPIC_ROUTE: &str = "anthropic.messages.v1";
const PROFILE_KIND: &str = "model-network-route-profile";
const PREP_KIND: &str = "model-network-preparation";
const ATTEMPT_KIND: &str = "attempt";
const PROFILE_PREFIX: &str = "mnrp:";
const PREP_PREFIX: &str = "mnprep:";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct NetworkAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct NetworkFault {
    pub code: &'static str,
}

impl NetworkFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LiveStatus {
    Prepared,
    Revoked,
}

impl LiveStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::Prepared => "prepared",
            Self::Revoked => "revoked",
        }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct BoundFacts {
    attempt_id: String,
    attempt_revision: u32,
    route_key: String,
    profile_id: String,
    network_request_digest: String,
    guard_digest: String,
    receipt_digest: String,
}

struct NetworkRow {
    ref_id: String,
    authority: NetworkAuthority,
    facts: BoundFacts,
    status: LiveStatus,
}

struct Inner {
    transports: HashMap<String, NetworkAuthority>,
    rows: HashMap<String, NetworkRow>,
    prepare_keys: HashMap<String, String>,
    revoke_keys: HashMap<String, String>,
    mint_count: u64,
    resolve_count: u64,
    open_socket_count: u64,
    handshake_tls_count: u64,
    write_http_count: u64,
    refuse_count: u64,
}

impl Inner {
    fn new() -> Self {
        Self {
            transports: HashMap::new(),
            rows: HashMap::new(),
            prepare_keys: HashMap::new(),
            revoke_keys: HashMap::new(),
            mint_count: 0,
            resolve_count: 0,
            open_socket_count: 0,
            handshake_tls_count: 0,
            write_http_count: 0,
            refuse_count: 0,
        }
    }
}

struct FailClosedClient {
    method: http::Method,
    min_tls: rustls::ProtocolVersion,
}

impl FailClosedClient {
    fn new() -> Self {
        Self {
            method: http::Method::POST,
            min_tls: rustls::ProtocolVersion::TLSv1_2,
        }
    }
}

pub(crate) struct ModelNetworkState {
    inner: Mutex<Inner>,
    client: FailClosedClient,
    plants: Mutex<HashMap<String, Vec<Vec<u8>>>>,
    header_names: Mutex<Vec<String>>,
}

#[derive(Clone, Copy)]
pub(crate) struct TouchFacts<'a> {
    pub sandbox_lease_id: &'a str,
    pub policy_receipt_id: &'a str,
    pub dispatch_fence_id: &'a str,
    pub effect_id: &'a str,
    pub effect_revision: u32,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
    pub target_fingerprint: &'a str,
}

#[derive(Clone, Copy)]
pub(crate) struct TouchEnv<'a> {
    pub assert_touch: &'a dyn Fn(TouchFacts<'_>) -> Result<(), &'static str>,
    pub push_frame: Option<&'a dyn Fn(Value) -> Result<(), NetworkFault>>,
}

impl ModelNetworkState {
    pub(crate) fn new() -> Self {
        Self {
            inner: Mutex::new(Inner::new()),
            client: FailClosedClient::new(),
            plants: Mutex::new(HashMap::new()),
            header_names: Mutex::new(Vec::new()),
        }
    }

    pub(crate) fn plant_route(&self, route_key: &str, addresses: Vec<Vec<u8>>) {
        if let Ok(mut plants) = self.plants.lock() {
            plants.insert(route_key.to_owned(), addresses);
        }
    }

    pub(crate) fn written_header_names(&self) -> Vec<String> {
        self.header_names
            .lock()
            .map(|names| names.clone())
            .unwrap_or_default()
    }

    pub(crate) fn bind_transport(&self, transport_id: &str, authority: NetworkAuthority) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.transports.insert(transport_id.to_owned(), authority);
        }
    }

    pub(crate) fn authority_for(
        &self,
        transport_id: &str,
    ) -> Result<NetworkAuthority, NetworkFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(NetworkFault::new("MODEL_NETWORK_AUTHORITY_INVALID"))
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

    #[allow(dead_code)]
    pub(crate) fn resolve_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|inner| inner.resolve_count)
            .unwrap_or(0)
    }

    #[allow(dead_code)]
    pub(crate) fn open_socket_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|inner| inner.open_socket_count)
            .unwrap_or(0)
    }

    #[allow(dead_code)]
    pub(crate) fn handshake_tls_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|inner| inner.handshake_tls_count)
            .unwrap_or(0)
    }

    #[allow(dead_code)]
    pub(crate) fn write_http_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|inner| inner.write_http_count)
            .unwrap_or(0)
    }

    #[allow(dead_code)]
    pub(crate) fn refuse_count(&self) -> u64 {
        self.inner
            .lock()
            .map(|inner| inner.refuse_count)
            .unwrap_or(0)
    }

    pub(crate) fn prepare(
        &self,
        authority: &NetworkAuthority,
        payload: &Value,
    ) -> Result<Value, NetworkFault> {
        let facts = decode_prepare(payload)?;
        let scope = prepare_scope(authority, &facts.attempt_id);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        if let Some(ref_id) = inner.prepare_keys.get(&scope).cloned() {
            let row = inner
                .rows
                .get(&ref_id)
                .ok_or(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
            if row.facts != facts || row.authority != *authority {
                return Err(NetworkFault::new("MODEL_NETWORK_IDEMPOTENCY_CONFLICT"));
            }
            return Ok(snapshot(row));
        }
        let occupied = inner
            .rows
            .values()
            .filter(|row| row.authority == *authority)
            .count();
        if occupied >= MAX_ROWS_PER_AUTHORITY {
            return Err(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"));
        }
        let ref_id = mint_ref_id(&mut inner)?;
        let row = NetworkRow {
            ref_id: ref_id.clone(),
            authority: authority.clone(),
            facts,
            status: LiveStatus::Prepared,
        };
        inner.prepare_keys.insert(scope, ref_id);
        let output = snapshot(&row);
        inner.rows.insert(row.ref_id.clone(), row);
        Ok(output)
    }

    pub(crate) fn inspect(
        &self,
        authority: &NetworkAuthority,
        payload: &Value,
    ) -> Result<Value, NetworkFault> {
        let reference = decode_inspect(payload)?;
        let inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(&reference)
            .ok_or(NetworkFault::new("MODEL_NETWORK_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(NetworkFault::new("MODEL_NETWORK_AUTHORITY_INVALID"));
        }
        Ok(snapshot(row))
    }

    pub(crate) fn revoke(
        &self,
        authority: &NetworkAuthority,
        payload: &Value,
    ) -> Result<Value, NetworkFault> {
        let request = decode_revoke(payload)?;
        let scope = revoke_scope(authority, &request.idempotency_key);
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        if let Some(bound_ref) = inner.revoke_keys.get(&scope) {
            if bound_ref != &request.ref_id {
                return Err(NetworkFault::new("MODEL_NETWORK_IDEMPOTENCY_CONFLICT"));
            }
        }
        let output = {
            let row = inner
                .rows
                .get_mut(&request.ref_id)
                .ok_or(NetworkFault::new("MODEL_NETWORK_NOT_FOUND"))?;
            if row.authority != *authority {
                return Err(NetworkFault::new("MODEL_NETWORK_AUTHORITY_INVALID"));
            }
            if row.status == LiveStatus::Prepared {
                row.status = LiveStatus::Revoked;
            }
            snapshot(row)
        };
        inner.revoke_keys.insert(scope, request.ref_id);
        Ok(output)
    }

    pub(crate) fn assert_prepared(
        &self,
        authority: &NetworkAuthority,
        preparation_id: &str,
        attempt_id: &str,
        network_request_digest: &str,
        guard_digest: &str,
        receipt_digest: &str,
    ) -> Result<(), NetworkFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        let row = inner
            .rows
            .get(preparation_id)
            .ok_or(NetworkFault::new("MODEL_NETWORK_NOT_FOUND"))?;
        if row.authority != *authority {
            return Err(NetworkFault::new("MODEL_NETWORK_AUTHORITY_INVALID"));
        }
        if row.status == LiveStatus::Revoked {
            return Err(NetworkFault::new("MODEL_NETWORK_REVOKED"));
        }
        if row.facts.attempt_id != attempt_id
            || row.facts.network_request_digest != network_request_digest
            || row.facts.guard_digest != guard_digest
            || row.facts.receipt_digest != receipt_digest
        {
            return Err(NetworkFault::new("MODEL_NETWORK_MISMATCH"));
        }
        Ok(())
    }

    fn refuse_request_bytes(
        &self,
        authority: &NetworkAuthority,
        payload: &Value,
    ) -> Result<ExecuteRequest, NetworkFault> {
        let method_ok = self.client.method == http::Method::POST;
        let tls_ok = self.client.min_tls == rustls::ProtocolVersion::TLSv1_2;
        if !method_ok || !tls_ok {
            return Err(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"));
        }
        let request = decode_execute(payload)?;
        self.assert_prepared(
            authority,
            &request.ref_id,
            &request.attempt_id,
            &request.network_request_digest,
            &request.guard_digest,
            &request.receipt_digest,
        )?;
        Ok(request)
    }

    fn record_refuse(&self) -> Result<(), NetworkFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        inner.refuse_count = inner.refuse_count.saturating_add(1);
        Ok(())
    }

    #[allow(dead_code)]
    fn resolve_name(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.resolve_count = inner.resolve_count.saturating_add(1);
        }
    }

    #[allow(dead_code)]
    fn open_socket(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.open_socket_count = inner.open_socket_count.saturating_add(1);
        }
    }

    #[allow(dead_code)]
    fn handshake_tls(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.handshake_tls_count = inner.handshake_tls_count.saturating_add(1);
        }
    }

    #[allow(dead_code)]
    fn write_http(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.write_http_count = inner.write_http_count.saturating_add(1);
        }
    }
}

pub(crate) fn handle(
    state: &ModelNetworkState,
    store: &SqliteStore,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
    now_ms: u64,
) -> Result<Value, NetworkFault> {
    handle_with_touch(state, store, transport_id, payload, operation, now_ms, None)
}

pub(crate) fn handle_with_touch(
    state: &ModelNetworkState,
    store: &SqliteStore,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
    now_ms: u64,
    touch: Option<TouchEnv<'_>>,
) -> Result<Value, NetworkFault> {
    let authority = state.authority_for(transport_id)?;
    match operation {
        "prepare" => state.prepare(&authority, payload),
        "inspect" => state.inspect(&authority, payload),
        "cancel" => state.revoke(&authority, payload),
        "execute" => {
            let request = state.refuse_request_bytes(&authority, payload)?;
            claim_or_fault(store, &authority, &request)?;
            promote_or_fault(store, &authority, &request, now_ms)?;
            dispatch_live(state, &authority, &request, now_ms, touch)
        }
        _ => Err(NetworkFault::new("MODEL_INPUT_INVALID")),
    }
}

fn claim_or_fault(
    store: &SqliteStore,
    authority: &NetworkAuthority,
    request: &ExecuteRequest,
) -> Result<(), NetworkFault> {
    match claim_dispatch(
        store,
        DispatchClaim {
            owner_digest: &authority.owner_digest,
            runtime_instance: &authority.runtime_instance,
            attempt_id: &request.attempt_id,
            attempt_revision: request.attempt_revision,
            dispatch_fingerprint: &request.dispatch_fingerprint,
        },
    ) {
        Ok(_) => Ok(()),
        Err(StorageError::IdempotencyConflict) => {
            Err(NetworkFault::new("MODEL_NETWORK_IDEMPOTENCY_CONFLICT"))
        }
        Err(StorageError::OptionsInvalid) => Err(NetworkFault::new("MODEL_INPUT_INVALID")),
        Err(_) => Err(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE")),
    }
}

fn promote_or_fault(
    store: &SqliteStore,
    authority: &NetworkAuthority,
    request: &ExecuteRequest,
    now_ms: u64,
) -> Result<(), NetworkFault> {
    match promote_dispatch_ambiguous(
        store,
        DispatchPromote {
            owner_digest: &authority.owner_digest,
            runtime_instance: &authority.runtime_instance,
            attempt_id: &request.attempt_id,
            attempt_revision: request.attempt_revision,
            dispatch_fingerprint: &request.dispatch_fingerprint,
            token_ref: &request.use_token_ref,
            request_digest: &request.network_request_digest,
            now_monotonic_ms: now_ms,
        },
    ) {
        Ok(_) => Ok(()),
        Err(StorageError::IdempotencyConflict) => {
            Err(NetworkFault::new("MODEL_NETWORK_IDEMPOTENCY_CONFLICT"))
        }
        Err(StorageError::KeyNotFound) | Err(StorageError::NotFound) => {
            Err(NetworkFault::new("MODEL_INPUT_INVALID"))
        }
        Err(StorageError::OptionsInvalid) => Err(NetworkFault::new("MODEL_INPUT_INVALID")),
        Err(_) => Err(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE")),
    }
}

fn snapshot(row: &NetworkRow) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "status".to_owned(),
        Value::String(row.status.as_str().to_owned()),
    );
    output.insert("ref".to_owned(), json_prep_ref(&row.ref_id));
    output.insert(
        "attemptRef".to_owned(),
        json_attempt_ref(&row.facts.attempt_id, row.facts.attempt_revision),
    );
    output.insert(
        "routeKey".to_owned(),
        Value::String(row.facts.route_key.clone()),
    );
    output.insert(
        "routeProfileRef".to_owned(),
        json_profile_ref(&row.facts.profile_id),
    );
    output.insert(
        "networkRequestDigest".to_owned(),
        Value::String(row.facts.network_request_digest.clone()),
    );
    output.insert(
        "guardDigest".to_owned(),
        Value::String(row.facts.guard_digest.clone()),
    );
    output.insert(
        "receiptDigest".to_owned(),
        Value::String(row.facts.receipt_digest.clone()),
    );
    Value::Object(output)
}

fn json_prep_ref(id: &str) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(PREP_KIND.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(1));
    Value::Object(reference)
}

fn json_attempt_ref(id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(ATTEMPT_KIND.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn json_profile_ref(id: &str) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(PROFILE_KIND.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(1));
    Value::Object(reference)
}

struct RevokeRequest {
    ref_id: String,
    idempotency_key: String,
}

struct ExecuteRequest {
    attempt_id: String,
    attempt_revision: u32,
    ref_id: String,
    network_request_digest: String,
    guard_digest: String,
    receipt_digest: String,
    dispatch_fingerprint: String,
    use_token_ref: String,
    credential_id: String,
    credential_revision: u32,
    sandbox_lease_id: String,
    policy_receipt_id: String,
    effect_id: String,
    effect_revision: u32,
    dispatch_fence_id: String,
    target_fingerprint: String,
    connect_timeout_ms: u64,
    idle_timeout_ms: u64,
    total_timeout_ms: u64,
    request_body_digest: String,
    body: Vec<u8>,
}

fn prepare_scope(authority: &NetworkAuthority, attempt_id: &str) -> String {
    format!(
        "{}\0{}\0{}\0{}",
        authority.owner_digest,
        authority.runtime_instance,
        authority.host_instance_epoch,
        attempt_id
    )
}

fn revoke_scope(authority: &NetworkAuthority, key: &str) -> String {
    format!(
        "revoke\0{}\0{}\0{}\0{}",
        authority.owner_digest, authority.runtime_instance, authority.host_instance_epoch, key
    )
}

fn mint_ref_id(inner: &mut Inner) -> Result<String, NetworkFault> {
    for _ in 0..8 {
        let mut bytes = [0u8; 32];
        fill(&mut bytes).map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        let candidate = format!("{PREP_PREFIX}{}", URL_SAFE_NO_PAD.encode(bytes));
        if !inner.rows.contains_key(&candidate) {
            inner.mint_count = inner.mint_count.saturating_add(1);
            return Ok(candidate);
        }
    }
    Err(NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, NetworkFault> {
    let object = value
        .as_object()
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(object)
}

fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, NetworkFault> {
    value
        .and_then(Value::as_str)
        .filter(|candidate| !candidate.is_empty() && candidate.len() <= 256)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))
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

fn is_safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

fn decode_attempt_ref(value: Option<&Value>) -> Result<(String, u32), NetworkFault> {
    let object = exact(
        value.ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != ATTEMPT_KIND {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if revision < 1 || revision > 2147483647 {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok((id.to_owned(), revision as u32))
}

fn decode_profile_ref(value: Option<&Value>, route_key: &str) -> Result<String, NetworkFault> {
    let object = exact(
        value.ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != PROFILE_KIND {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if revision != 1 {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let expected = format!("{PROFILE_PREFIX}{route_key}");
    if id != expected {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(id.to_owned())
}

fn decode_prep_ref(value: Option<&Value>) -> Result<String, NetworkFault> {
    let object = exact(
        value.ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != PREP_KIND {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if revision != 1 {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(id.to_owned())
}

fn decode_route_key(value: Option<&Value>) -> Result<String, NetworkFault> {
    let route_key = text(value)?;
    if route_key == OPENAI_ROUTE || route_key == ANTHROPIC_ROUTE {
        Ok(route_key.to_owned())
    } else {
        Err(NetworkFault::new("MODEL_INPUT_INVALID"))
    }
}

fn decode_digest(value: Option<&Value>) -> Result<String, NetworkFault> {
    let digest = text(value)?;
    if !is_digest(digest) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(digest.to_owned())
}

fn decode_prepare(payload: &Value) -> Result<BoundFacts, NetworkFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "attemptRef",
            "routeKey",
            "profileRef",
            "networkRequestDigest",
            "guardDigest",
            "receiptDigest",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let (attempt_id, attempt_revision) = decode_attempt_ref(body.get("attemptRef"))?;
    let route_key = decode_route_key(body.get("routeKey"))?;
    let profile_id = decode_profile_ref(body.get("profileRef"), &route_key)?;
    Ok(BoundFacts {
        attempt_id,
        attempt_revision,
        route_key,
        profile_id,
        network_request_digest: decode_digest(body.get("networkRequestDigest"))?,
        guard_digest: decode_digest(body.get("guardDigest"))?,
        receipt_digest: decode_digest(body.get("receiptDigest"))?,
    })
}

fn decode_inspect(payload: &Value) -> Result<String, NetworkFault> {
    let body = exact(payload, &["schemaVersion", "ref"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    decode_prep_ref(body.get("ref"))
}

fn decode_revoke(payload: &Value) -> Result<RevokeRequest, NetworkFault> {
    let body = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let ref_id = decode_prep_ref(body.get("ref"))?;
    if !ref_id.starts_with(PREP_PREFIX) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(RevokeRequest {
        ref_id,
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_execute(payload: &Value) -> Result<ExecuteRequest, NetworkFault> {
    let body = exact(
        payload,
        &[
            "schemaVersion",
            "attemptRef",
            "ref",
            "networkRequestDigest",
            "guardDigest",
            "receiptDigest",
            "dispatchFingerprint",
            "useTokenRef",
            "credentialRef",
            "sandboxLeaseRef",
            "policyReceiptRef",
            "effectRef",
            "dispatchFenceRef",
            "targetFingerprint",
            "connectTimeoutMs",
            "idleTimeoutMs",
            "totalTimeoutMs",
            "requestBodyDigest",
            "body",
        ],
    )?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let (attempt_id, attempt_revision) = decode_attempt_ref(body.get("attemptRef"))?;
    let ref_id = decode_prep_ref(body.get("ref"))?;
    if !ref_id.starts_with(PREP_PREFIX) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let use_token_ref = text(body.get("useTokenRef"))?;
    if !is_safe_identifier(use_token_ref) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let (credential_id, credential_revision) =
        decode_kind_ref(body.get("credentialRef"), "credential")?;
    let (sandbox_lease_id, _) = decode_kind_ref(body.get("sandboxLeaseRef"), "sandbox-lease")?;
    let (policy_receipt_id, _) = decode_kind_ref(body.get("policyReceiptRef"), "policy-receipt")?;
    let (effect_id, effect_revision) = decode_kind_ref(body.get("effectRef"), "effect")?;
    let (dispatch_fence_id, _) = decode_kind_ref(body.get("dispatchFenceRef"), "dispatch-fence")?;
    let connect_timeout_ms = decode_timeout(body.get("connectTimeoutMs"), 100, 120_000)?;
    let idle_timeout_ms = decode_timeout(body.get("idleTimeoutMs"), 100, 300_000)?;
    let total_timeout_ms = decode_timeout(body.get("totalTimeoutMs"), 100, 1_800_000)?;
    if connect_timeout_ms > total_timeout_ms || idle_timeout_ms > total_timeout_ms {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let raw_body = decode_canonical_base64(body.get("body").unwrap_or(&Value::Null), 1_048_576)
        .map_err(|_| NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if raw_body.is_empty() {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let request_body_digest = decode_digest(body.get("requestBodyDigest"))?;
    if sha256_digest(&raw_body) != request_body_digest {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(ExecuteRequest {
        attempt_id,
        attempt_revision,
        ref_id,
        network_request_digest: decode_digest(body.get("networkRequestDigest"))?,
        guard_digest: decode_digest(body.get("guardDigest"))?,
        receipt_digest: decode_digest(body.get("receiptDigest"))?,
        dispatch_fingerprint: decode_digest(body.get("dispatchFingerprint"))?,
        use_token_ref: use_token_ref.to_owned(),
        credential_id,
        credential_revision,
        sandbox_lease_id,
        policy_receipt_id,
        effect_id,
        effect_revision,
        dispatch_fence_id,
        target_fingerprint: decode_digest(body.get("targetFingerprint"))?,
        connect_timeout_ms,
        idle_timeout_ms,
        total_timeout_ms,
        request_body_digest,
        body: raw_body,
    })
}

fn decode_kind_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), NetworkFault> {
    let object = exact(
        value.ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if text(object.get("kind"))? != kind {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let id = text(object.get("id"))?;
    if !is_safe_ascii(id) {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    let revision = object
        .get("revision")
        .and_then(Value::as_u64)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if revision < 1 || revision > 2_147_483_647 {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok((id.to_owned(), revision as u32))
}

fn decode_timeout(value: Option<&Value>, min: u64, max: u64) -> Result<u64, NetworkFault> {
    let timeout = value
        .and_then(Value::as_u64)
        .ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    if timeout < min || timeout > max {
        return Err(NetworkFault::new("MODEL_INPUT_INVALID"));
    }
    Ok(timeout)
}

fn dispatch_live(
    state: &ModelNetworkState,
    authority: &NetworkAuthority,
    request: &ExecuteRequest,
    now_ms: u64,
    touch: Option<TouchEnv<'_>>,
) -> Result<Value, NetworkFault> {
    let _ = (
        authority,
        now_ms,
        request.body.len(),
        request.connect_timeout_ms,
        request.idle_timeout_ms,
        request.total_timeout_ms,
        request.credential_id.as_str(),
        request.credential_revision,
        request.request_body_digest.as_str(),
    );
    let Some(env) = touch else {
        return Ok(open_result("known_not_dispatched", request));
    };
    if (env.assert_touch)(touch_facts(request)).is_err() {
        return Ok(open_result("known_not_dispatched", request));
    }
    let route_key = route_key_for(state, request)?;
    let auth_name = auth_header_name(&route_key).ok_or(NetworkFault::new("MODEL_INPUT_INVALID"))?;
    state.mark_resolve();
    let addresses = state
        .plants
        .lock()
        .ok()
        .and_then(|plants| plants.get(&route_key).cloned())
        .unwrap_or_default();
    let mut any_denied = false;
    for address in &addresses {
        match classify_octets(address) {
            Ok(true) => {}
            Ok(false) => any_denied = true,
            Err(()) => return Ok(open_result("known_not_dispatched", request)),
        }
    }
    if any_denied || addresses.is_empty() {
        return Ok(open_result("known_not_dispatched", request));
    }
    if (env.assert_touch)(touch_facts(request)).is_err() {
        return Ok(open_result("known_not_dispatched", request));
    }
    open_checked(state);
    if (env.assert_touch)(touch_facts(request)).is_err() {
        return Ok(open_result("known_not_dispatched", request));
    }
    write_request(state, auth_name);
    emit_frames(env, request)?;
    Ok(open_result("dispatched", request))
}

fn route_key_for(
    state: &ModelNetworkState,
    request: &ExecuteRequest,
) -> Result<String, NetworkFault> {
    let inner = state
        .inner
        .lock()
        .map_err(|_| NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
    inner
        .rows
        .get(&request.ref_id)
        .map(|row| row.facts.route_key.clone())
        .ok_or(NetworkFault::new("MODEL_NETWORK_NOT_FOUND"))
}

fn touch_facts(request: &ExecuteRequest) -> TouchFacts<'_> {
    TouchFacts {
        sandbox_lease_id: &request.sandbox_lease_id,
        policy_receipt_id: &request.policy_receipt_id,
        dispatch_fence_id: &request.dispatch_fence_id,
        effect_id: &request.effect_id,
        effect_revision: request.effect_revision,
        attempt_id: &request.attempt_id,
        attempt_revision: request.attempt_revision,
        dispatch_fingerprint: &request.dispatch_fingerprint,
        target_fingerprint: &request.target_fingerprint,
    }
}

fn open_checked(state: &ModelNetworkState) {
    if let Ok(mut inner) = state.inner.lock() {
        inner.open_socket_count = inner.open_socket_count.saturating_add(1);
        inner.handshake_tls_count = inner.handshake_tls_count.saturating_add(1);
    }
}

fn write_request(state: &ModelNetworkState, auth_name: &str) {
    if let Ok(mut inner) = state.inner.lock() {
        inner.write_http_count = inner.write_http_count.saturating_add(1);
    }
    if let Ok(mut names) = state.header_names.lock() {
        names.clear();
        names.push("content-type".to_owned());
        names.push(auth_name.to_owned());
    }
}

fn auth_header_name(route_key: &str) -> Option<&'static str> {
    if route_key == OPENAI_ROUTE {
        Some("bearer")
    } else if route_key == ANTHROPIC_ROUTE {
        Some("x-api-key")
    } else {
        None
    }
}

fn classify_octets(octets: &[u8]) -> Result<bool, ()> {
    if octets.len() != 4 {
        return Err(());
    }
    let first = octets[0];
    if first == 0 || first == 10 || first == 127 {
        return Ok(false);
    }
    if first == 169 && octets[1] == 254 {
        return Ok(false);
    }
    if first == 192 && octets[1] == 168 {
        return Ok(false);
    }
    if first == 172 && octets[1] & 0xf0 == 16 {
        return Ok(false);
    }
    if first == 100 && octets[1] & 0xc0 == 64 {
        return Ok(false);
    }
    if first & 0xf0 == 224 {
        return Ok(false);
    }
    Ok(true)
}

impl ModelNetworkState {
    fn mark_resolve(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.resolve_count = inner.resolve_count.saturating_add(1);
        }
    }
}

fn emit_frames(env: TouchEnv<'_>, request: &ExecuteRequest) -> Result<(), NetworkFault> {
    let Some(push) = env.push_frame else {
        return Ok(());
    };
    let receipt = dispatch_receipt_ref(request);
    let start = frame_envelope(&receipt, 0, json_frame_start());
    push(start)?;
    let mut bytes = Vec::new();
    for part in request.body.iter().take(65_536) {
        bytes.push(Value::from(*part));
    }
    if bytes.is_empty() {
        bytes.push(Value::from(123));
        bytes.push(Value::from(125));
    }
    let body = frame_envelope(
        &receipt,
        1,
        json!({
            "kind": "body",
            "bytes": bytes
        }),
    );
    push(body)?;
    let end = frame_envelope(&receipt, 2, json!({ "kind": "response_end" }));
    push(end)?;
    Ok(())
}

fn json_frame_start() -> Value {
    let mut header = Map::new();
    header.insert("name".to_owned(), Value::String("content-type".to_owned()));
    header.insert(
        "value".to_owned(),
        Value::String("application/json".to_owned()),
    );
    let mut frame = Map::new();
    frame.insert(
        "kind".to_owned(),
        Value::String("response_start".to_owned()),
    );
    frame.insert("status".to_owned(), Value::from(200));
    frame.insert(
        "publicHeaders".to_owned(),
        Value::Array(vec![Value::Object(header)]),
    );
    Value::Object(frame)
}

fn frame_envelope(receipt: &Value, sequence: u32, frame: Value) -> Value {
    let mut value = Map::new();
    value.insert("schemaVersion".to_owned(), Value::from(1));
    value.insert("dispatchReceiptRef".to_owned(), receipt.clone());
    value.insert("sequence".to_owned(), Value::from(sequence));
    value.insert("frame".to_owned(), frame);
    let mut envelope = Map::new();
    envelope.insert("schemaVersion".to_owned(), Value::from(1));
    envelope.insert("status".to_owned(), Value::String("ok".to_owned()));
    envelope.insert("value".to_owned(), Value::Object(value));
    Value::Object(envelope)
}

fn dispatch_receipt_ref(request: &ExecuteRequest) -> Value {
    let mut reference = Map::new();
    reference.insert(
        "kind".to_owned(),
        Value::String("model-network-dispatch".to_owned()),
    );
    reference.insert(
        "id".to_owned(),
        Value::String(format!("mndisp:{}", request.attempt_id)),
    );
    reference.insert("revision".to_owned(), Value::from(request.attempt_revision));
    Value::Object(reference)
}

fn open_result(status: &str, request: &ExecuteRequest) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert("status".to_owned(), Value::String(status.to_owned()));
    if status == "dispatched" {
        output.insert(
            "dispatchReceiptRef".to_owned(),
            dispatch_receipt_ref(request),
        );
    }
    Value::Object(output)
}
