use std::{
    collections::{BTreeSet, HashMap},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
};

#[cfg(test)]
use std::sync::Condvar;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use prologue_host_contract::sha256_digest;
use serde_json::{Map, Value, json};

const MAX_REVISION: u32 = 2_147_483_647;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub(crate) struct RootAuthority {
    pub(crate) owner_digest: String,
    pub(crate) runtime_instance_id: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct RootFault {
    pub(crate) code: &'static str,
    pub(crate) current_revision: Option<u32>,
}

impl RootFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self {
            code,
            current_revision: None,
        }
    }

    pub(crate) const fn revision(current_revision: u32) -> Self {
        Self {
            code: "ROOT_REVISION_CONFLICT",
            current_revision: Some(current_revision),
        }
    }
}

pub(crate) trait FolderPicker: Send + Sync {
    fn pick_folder(&self) -> Result<Option<PathBuf>, RootFault>;
}

#[derive(Default)]
pub(crate) struct RfdFolderPicker;

impl FolderPicker for RfdFolderPicker {
    fn pick_folder(&self) -> Result<Option<PathBuf>, RootFault> {
        #[cfg(target_os = "macos")]
        {
            Ok(rfd::FileDialog::new().pick_folder())
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Purpose {
    AgentWorkspace,
    ReadContext,
}

impl Purpose {
    fn parse(value: Option<&Value>) -> Result<Self, RootFault> {
        match value.and_then(Value::as_str) {
            Some("agent-workspace") => Ok(Self::AgentWorkspace),
            Some("read-context") => Ok(Self::ReadContext),
            _ => Err(RootFault::new("ROOT_INPUT_INVALID")),
        }
    }

    fn as_str(&self) -> &'static str {
        match self {
            Self::AgentWorkspace => "agent-workspace",
            Self::ReadContext => "read-context",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct RequestInput {
    purpose: Purpose,
    capabilities: Vec<String>,
    idempotency_key: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct RootRef {
    id: String,
    revision: u32,
}

#[derive(Clone)]
struct RootRow {
    authority: RootAuthority,
    reference: RootRef,
    purpose: Purpose,
    capabilities: Vec<String>,
    safe_display_name: String,
    #[allow(dead_code)]
    canonical_path: PathBuf,
    revoked: bool,
}

#[derive(Clone)]
struct Replay {
    fingerprint: String,
    outcome: Value,
}

#[derive(Default)]
struct RootInner {
    authorities: BTreeSet<(String, String)>,
    transports: HashMap<String, RootAuthority>,
    rows: HashMap<(String, String, String), RootRow>,
    replays: HashMap<(String, String, &'static str, String), Replay>,
    picker_calls: usize,
}

struct ChooserGate {
    lock: Mutex<()>,
    #[cfg(test)]
    pending: Mutex<usize>,
    #[cfg(test)]
    pending_cvar: Condvar,
}

impl Default for ChooserGate {
    fn default() -> Self {
        Self {
            lock: Mutex::new(()),
            #[cfg(test)]
            pending: Mutex::new(0),
            #[cfg(test)]
            pending_cvar: Condvar::new(),
        }
    }
}

pub(crate) struct AuthorizedRootState {
    inner: Mutex<RootInner>,
    chooser: ChooserGate,
    picker: Arc<dyn FolderPicker>,
}

impl AuthorizedRootState {
    pub(crate) fn production() -> Self {
        Self::with_picker(Arc::new(RfdFolderPicker))
    }

    pub(crate) fn with_picker(picker: Arc<dyn FolderPicker>) -> Self {
        Self {
            inner: Mutex::new(RootInner::default()),
            chooser: ChooserGate::default(),
            picker,
        }
    }

    #[allow(dead_code)]
    pub(crate) fn register_authority(&self, authority: &RootAuthority) -> Result<(), RootFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        inner.authorities.insert(authority_key(authority));
        Ok(())
    }

    pub(crate) fn bind_transport(
        &self,
        transport_id: &str,
        authority: &RootAuthority,
    ) -> Result<(), RootFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        if let Some(existing) = inner.transports.get(transport_id) {
            return if existing == authority {
                Ok(())
            } else {
                Err(RootFault::new("ROOT_GRANT_REQUIRED"))
            };
        }
        if inner
            .transports
            .values()
            .any(|existing| existing == authority)
        {
            return Err(RootFault::new("ROOT_GRANT_REQUIRED"));
        }
        inner.authorities.insert(authority_key(authority));
        inner
            .transports
            .insert(transport_id.to_owned(), authority.clone());
        Ok(())
    }

    pub(crate) fn authority_for_transport(
        &self,
        transport_id: &str,
    ) -> Result<RootAuthority, RootFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        inner
            .transports
            .get(transport_id)
            .cloned()
            .ok_or(RootFault::new("ROOT_GRANT_REQUIRED"))
    }

    pub(crate) fn request(
        &self,
        authority: &RootAuthority,
        input: &Value,
    ) -> Result<Value, RootFault> {
        let request = parse_request(input, false)?;
        let fingerprint = request_fingerprint("request", &request, None);
        let replay_key = replay_key(authority, "request", &request.idempotency_key);
        if let Some(outcome) = self.retained(authority, &replay_key, &fingerprint)? {
            return Ok(outcome);
        }

        let _gate = self.lock_chooser()?;
        if let Some(outcome) = self.retained(authority, &replay_key, &fingerprint)? {
            return Ok(outcome);
        }
        let picked = self.open_picker();
        let mut inner = self.lock_authorized(authority)?;
        inner.picker_calls = inner.picker_calls.saturating_add(1);
        if let Some(outcome) = replay(&inner, &replay_key, &fingerprint)? {
            return Ok(outcome);
        }
        let outcome = if let Some((canonical_path, safe_display_name)) = picked? {
            let reference = RootRef {
                id: random_root_id()?,
                revision: 1,
            };
            let row = RootRow {
                authority: authority.clone(),
                reference: reference.clone(),
                purpose: request.purpose.clone(),
                capabilities: request.capabilities.clone(),
                safe_display_name,
                canonical_path,
                revoked: false,
            };
            inner
                .rows
                .insert(row_key(authority, &reference.id), row.clone());
            json!({ "kind": "selected", "grant": grant_value(&row) })
        } else {
            json!({ "kind": "cancelled" })
        };
        inner.replays.insert(
            replay_key,
            Replay {
                fingerprint,
                outcome: outcome.clone(),
            },
        );
        Ok(outcome)
    }

    pub(crate) fn inspect(
        &self,
        authority: &RootAuthority,
        input: &Value,
    ) -> Result<Value, RootFault> {
        let object = exact(input, &["schemaVersion", "rootRef"])?;
        schema_one(object.get("schemaVersion"))?;
        let reference = parse_root_ref(object.get("rootRef"))?;
        let inner = self.lock_authorized(authority)?;
        let Some(row) = inner.rows.get(&row_key(authority, &reference.id)) else {
            return Ok(json!({
                "kind": "reauthorization-required",
                "rootRef": ref_value(&reference),
                "reason": "host-restarted-or-unknown",
            }));
        };
        if row.authority != *authority {
            return Err(RootFault::new("ROOT_GRANT_REQUIRED"));
        }
        if row.reference.revision != reference.revision {
            return Err(RootFault::revision(row.reference.revision));
        }
        if row.revoked {
            return Ok(json!({
                "kind": "reauthorization-required",
                "rootRef": ref_value(&row.reference),
                "reason": "revoked",
            }));
        }
        Ok(json!({ "kind": "active", "grant": grant_value(row) }))
    }

    pub(crate) fn reauthorize(
        &self,
        authority: &RootAuthority,
        input: &Value,
    ) -> Result<Value, RootFault> {
        let object = exact(
            input,
            &[
                "schemaVersion",
                "purpose",
                "capabilities",
                "idempotencyKey",
                "rootRef",
                "expectedRevision",
            ],
        )?;
        schema_one(object.get("schemaVersion"))?;
        let request = parse_request_fields(object)?;
        let reference = parse_root_ref(object.get("rootRef"))?;
        let expected_revision = revision(object.get("expectedRevision"))?;
        if expected_revision != reference.revision {
            return Err(RootFault::new("ROOT_INPUT_INVALID"));
        }
        let fingerprint = request_fingerprint("reauthorize", &request, Some(&reference));
        let replay_key = replay_key(authority, "reauthorize", &request.idempotency_key);
        if let Some(outcome) = self.reauthorize_preflight(
            authority,
            &replay_key,
            &fingerprint,
            &reference,
            expected_revision,
        )? {
            return Ok(outcome);
        }

        let _gate = self.lock_chooser()?;
        if let Some(outcome) = self.reauthorize_preflight(
            authority,
            &replay_key,
            &fingerprint,
            &reference,
            expected_revision,
        )? {
            return Ok(outcome);
        }
        let picked = self.open_picker();
        let mut inner = self.lock_authorized(authority)?;
        inner.picker_calls = inner.picker_calls.saturating_add(1);
        if let Some(outcome) = replay(&inner, &replay_key, &fingerprint)? {
            return Ok(outcome);
        }
        let existing = inner.rows.get(&row_key(authority, &reference.id)).cloned();
        if let Some(row) = &existing {
            if row.revoked {
                return Err(RootFault::new("ROOT_GRANT_REVOKED"));
            }
            if row.reference.revision != expected_revision {
                return Err(RootFault::revision(row.reference.revision));
            }
        }

        let outcome = if let Some((canonical_path, safe_display_name)) = picked? {
            let new_reference = if let Some(row) = &existing {
                RootRef {
                    id: row.reference.id.clone(),
                    revision: row
                        .reference
                        .revision
                        .checked_add(1)
                        .filter(|value| *value <= MAX_REVISION)
                        .ok_or(RootFault::revision(row.reference.revision))?,
                }
            } else {
                RootRef {
                    id: random_root_id()?,
                    revision: 1,
                }
            };
            let row = RootRow {
                authority: authority.clone(),
                reference: new_reference.clone(),
                purpose: request.purpose.clone(),
                capabilities: request.capabilities.clone(),
                safe_display_name,
                canonical_path,
                revoked: false,
            };
            if let Some(old) = &existing {
                inner.rows.remove(&row_key(authority, &old.reference.id));
            }
            inner
                .rows
                .insert(row_key(authority, &new_reference.id), row.clone());
            json!({ "kind": "selected", "grant": grant_value(&row) })
        } else {
            json!({ "kind": "cancelled" })
        };
        inner.replays.insert(
            replay_key,
            Replay {
                fingerprint,
                outcome: outcome.clone(),
            },
        );
        Ok(outcome)
    }

    pub(crate) fn revoke(
        &self,
        authority: &RootAuthority,
        input: &Value,
    ) -> Result<Value, RootFault> {
        let object = exact(
            input,
            &[
                "schemaVersion",
                "rootRef",
                "expectedRevision",
                "idempotencyKey",
            ],
        )?;
        schema_one(object.get("schemaVersion"))?;
        let reference = parse_root_ref(object.get("rootRef"))?;
        let expected_revision = revision(object.get("expectedRevision"))?;
        let idempotency_key = identifier(object.get("idempotencyKey"))?.to_owned();
        if expected_revision != reference.revision {
            return Err(RootFault::new("ROOT_INPUT_INVALID"));
        }
        let fingerprint = sha256_digest(
            format!(
                "prologue-authorized-root-revoke-v1\0{}\0{}\0{}",
                reference.id, reference.revision, expected_revision
            )
            .as_bytes(),
        );
        let mut inner = self.lock_authorized(authority)?;
        let replay_key = replay_key(authority, "revoke", &idempotency_key);
        if let Some(outcome) = replay(&inner, &replay_key, &fingerprint)? {
            return Ok(outcome);
        }
        let row = inner
            .rows
            .get_mut(&row_key(authority, &reference.id))
            .ok_or(RootFault::new("ROOT_GRANT_REQUIRED"))?;
        if row.revoked {
            return Err(RootFault::new("ROOT_GRANT_REVOKED"));
        }
        if row.reference.revision != expected_revision {
            return Err(RootFault::revision(row.reference.revision));
        }
        row.revoked = true;
        let outcome = json!({
            "schemaVersion": 1,
            "rootRef": ref_value(&row.reference),
            "revokedRevision": row.reference.revision,
            "state": "revoked",
        });
        inner.replays.insert(
            replay_key,
            Replay {
                fingerprint,
                outcome: outcome.clone(),
            },
        );
        Ok(outcome)
    }

    fn lock_authorized(
        &self,
        authority: &RootAuthority,
    ) -> Result<MutexGuard<'_, RootInner>, RootFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        if !inner.authorities.contains(&authority_key(authority)) {
            return Err(RootFault::new("ROOT_GRANT_REQUIRED"));
        }
        Ok(inner)
    }

    fn retained(
        &self,
        authority: &RootAuthority,
        replay_key: &(String, String, &'static str, String),
        fingerprint: &str,
    ) -> Result<Option<Value>, RootFault> {
        let inner = self.lock_authorized(authority)?;
        replay(&inner, replay_key, fingerprint)
    }

    fn reauthorize_preflight(
        &self,
        authority: &RootAuthority,
        replay_key: &(String, String, &'static str, String),
        fingerprint: &str,
        reference: &RootRef,
        expected_revision: u32,
    ) -> Result<Option<Value>, RootFault> {
        let inner = self.lock_authorized(authority)?;
        if let Some(outcome) = replay(&inner, replay_key, fingerprint)? {
            return Ok(Some(outcome));
        }
        if let Some(row) = inner.rows.get(&row_key(authority, &reference.id)) {
            if row.revoked {
                return Err(RootFault::new("ROOT_GRANT_REVOKED"));
            }
            if row.reference.revision != expected_revision {
                return Err(RootFault::revision(row.reference.revision));
            }
        }
        Ok(None)
    }

    fn lock_chooser(&self) -> Result<MutexGuard<'_, ()>, RootFault> {
        #[cfg(test)]
        {
            let mut pending = self
                .chooser
                .pending
                .lock()
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
            *pending = pending.saturating_add(1);
            self.chooser.pending_cvar.notify_all();
        }
        let gate = self
            .chooser
            .lock
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        #[cfg(test)]
        {
            let mut pending = self
                .chooser
                .pending
                .lock()
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
            *pending = pending.saturating_sub(1);
            self.chooser.pending_cvar.notify_all();
        }
        Ok(gate)
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn wait_for_chooser_pending(&self, minimum: usize) -> Result<(), RootFault> {
        let mut pending = self
            .chooser
            .pending
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        while *pending < minimum {
            pending = self
                .chooser
                .pending_cvar
                .wait(pending)
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        }
        Ok(())
    }

    fn open_picker(&self) -> Result<Option<(PathBuf, String)>, RootFault> {
        let Some(selected) = self.picker.pick_folder()? else {
            return Ok(None);
        };
        let canonical =
            std::fs::canonicalize(selected).map_err(|_| RootFault::new("ROOT_SELECTION_DENIED"))?;
        if !canonical.is_dir() || canonical.parent().is_none() {
            return Err(RootFault::new("ROOT_SELECTION_DENIED"));
        }
        let display = safe_display_name(&canonical);
        Ok(Some((canonical, display)))
    }

    #[allow(dead_code)]
    pub(crate) fn counts(&self) -> Result<(usize, usize), RootFault> {
        let inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        Ok((inner.picker_calls, inner.rows.len()))
    }

    pub(crate) fn current_grant(
        &self,
        authority: &RootAuthority,
        root_id: &str,
    ) -> Result<GrantSnapshot, RootFault> {
        let inner = self.lock_authorized(authority)?;
        let row = inner
            .rows
            .get(&row_key(authority, root_id))
            .ok_or(RootFault::new("ROOT_GRANT_REQUIRED"))?;
        if row.authority != *authority {
            return Err(RootFault::new("ROOT_GRANT_REQUIRED"));
        }
        Ok(GrantSnapshot {
            id: row.reference.id.clone(),
            revision: row.reference.revision,
            purpose: row.purpose.clone(),
            capabilities: row.capabilities.clone(),
            canonical_root: row.canonical_path.clone(),
            revoked: row.revoked,
        })
    }

    #[cfg(test)]
    pub(crate) fn insert_grant_for_test(
        &self,
        authority: &RootAuthority,
        root_id: &str,
        revision: u32,
        canonical_root: PathBuf,
        safe_display_name: &str,
    ) -> Result<(), RootFault> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        inner.authorities.insert(authority_key(authority));
        let row = RootRow {
            authority: authority.clone(),
            reference: RootRef {
                id: root_id.to_owned(),
                revision,
            },
            purpose: Purpose::AgentWorkspace,
            capabilities: vec![
                "read".to_owned(),
                "write".to_owned(),
                "execute".to_owned(),
            ],
            safe_display_name: safe_display_name.to_owned(),
            canonical_path: canonical_root,
            revoked: false,
        };
        inner
            .rows
            .insert(row_key(authority, &row.reference.id), row);
        Ok(())
    }
}

fn replay(
    inner: &RootInner,
    key: &(String, String, &'static str, String),
    fingerprint: &str,
) -> Result<Option<Value>, RootFault> {
    match inner.replays.get(key) {
        Some(replay) if replay.fingerprint == fingerprint => Ok(Some(replay.outcome.clone())),
        Some(_) => Err(RootFault::new("ROOT_IDEMPOTENCY_CONFLICT")),
        None => Ok(None),
    }
}

fn parse_request(input: &Value, reauthorize: bool) -> Result<RequestInput, RootFault> {
    let keys = if reauthorize {
        &[
            "schemaVersion",
            "purpose",
            "capabilities",
            "idempotencyKey",
            "rootRef",
            "expectedRevision",
        ][..]
    } else {
        &["schemaVersion", "purpose", "capabilities", "idempotencyKey"][..]
    };
    let object = exact(input, keys)?;
    schema_one(object.get("schemaVersion"))?;
    parse_request_fields(object)
}

fn parse_request_fields(object: &Map<String, Value>) -> Result<RequestInput, RootFault> {
    let purpose = Purpose::parse(object.get("purpose"))?;
    let capabilities = capabilities(object.get("capabilities"), &purpose)?;
    let idempotency_key = identifier(object.get("idempotencyKey"))?.to_owned();
    Ok(RequestInput {
        purpose,
        capabilities,
        idempotency_key,
    })
}

fn capabilities(value: Option<&Value>, purpose: &Purpose) -> Result<Vec<String>, RootFault> {
    let array = value
        .and_then(Value::as_array)
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))?;
    let values = array
        .iter()
        .map(|value| value.as_str().map(ToOwned::to_owned))
        .collect::<Option<Vec<_>>>()
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))?;
    let accepted = match purpose {
        Purpose::ReadContext => values.as_slice() == ["read"],
        Purpose::AgentWorkspace => {
            values.as_slice() == ["read"]
                || values.as_slice() == ["read", "write"]
                || values.as_slice() == ["read", "write", "execute"]
        }
    };
    accepted
        .then_some(values)
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))
}

fn parse_root_ref(value: Option<&Value>) -> Result<RootRef, RootFault> {
    let object = exact(
        value.ok_or(RootFault::new("ROOT_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if object.get("kind").and_then(Value::as_str) != Some("authorized-root") {
        return Err(RootFault::new("ROOT_INPUT_INVALID"));
    }
    let id = root_id(object.get("id"))?.to_owned();
    Ok(RootRef {
        id,
        revision: revision(object.get("revision"))?,
    })
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, RootFault> {
    let object = value
        .as_object()
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(RootFault::new("ROOT_INPUT_INVALID"));
    }
    Ok(object)
}

fn schema_one(value: Option<&Value>) -> Result<(), RootFault> {
    (value.and_then(Value::as_u64) == Some(1))
        .then_some(())
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))
}

fn revision(value: Option<&Value>) -> Result<u32, RootFault> {
    value
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| (1..=MAX_REVISION).contains(value))
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))
}

fn identifier(value: Option<&Value>) -> Result<&str, RootFault> {
    let value = value
        .and_then(Value::as_str)
        .ok_or(RootFault::new("ROOT_INPUT_INVALID"))?;
    if value.is_empty()
        || value.len() > 256
        || !value.bytes().enumerate().all(|(index, byte)| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' => true,
            b'.' | b'_' | b':' | b'@' | b'/' | b'-' => index > 0,
            _ => false,
        })
    {
        return Err(RootFault::new("ROOT_INPUT_INVALID"));
    }
    Ok(value)
}

fn root_id(value: Option<&Value>) -> Result<&str, RootFault> {
    let value = identifier(value)?;
    if value.as_bytes().contains(&b'/') {
        return Err(RootFault::new("ROOT_INPUT_INVALID"));
    }
    Ok(value)
}

fn request_fingerprint(method: &str, input: &RequestInput, reference: Option<&RootRef>) -> String {
    let capabilities = input.capabilities.join(",");
    let root = reference.map_or_else(String::new, |value| {
        format!("{}:{}", value.id, value.revision)
    });
    sha256_digest(
        format!(
            "prologue-authorized-root-{method}-v1\0{}\0{}\0{}",
            input.purpose.as_str(),
            capabilities,
            root
        )
        .as_bytes(),
    )
}

fn random_root_id() -> Result<String, RootFault> {
    let mut bytes = [0_u8; 24];
    fill(&mut bytes).map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
    Ok(format!("root:{}", URL_SAFE_NO_PAD.encode(bytes)))
}

fn safe_display_name(path: &Path) -> String {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return "Selected folder".to_owned();
    };
    if name.is_empty()
        || name.as_bytes().len() > 255
        || name
            .chars()
            .any(|character| character.is_control() || character == '/' || character == '\\')
    {
        "Selected folder".to_owned()
    } else {
        name.to_owned()
    }
}

fn authority_key(authority: &RootAuthority) -> (String, String) {
    (
        authority.owner_digest.clone(),
        authority.runtime_instance_id.clone(),
    )
}

fn row_key(authority: &RootAuthority, id: &str) -> (String, String, String) {
    (
        authority.owner_digest.clone(),
        authority.runtime_instance_id.clone(),
        id.to_owned(),
    )
}

fn replay_key(
    authority: &RootAuthority,
    method: &'static str,
    idempotency_key: &str,
) -> (String, String, &'static str, String) {
    (
        authority.owner_digest.clone(),
        authority.runtime_instance_id.clone(),
        method,
        idempotency_key.to_owned(),
    )
}

fn ref_value(reference: &RootRef) -> Value {
    json!({
        "kind": "authorized-root",
        "id": reference.id,
        "revision": reference.revision,
    })
}

#[derive(Clone)]
pub(crate) struct GrantSnapshot {
    pub id: String,
    pub revision: u32,
    #[allow(dead_code)]
    purpose: Purpose,
    pub capabilities: Vec<String>,
    pub canonical_root: PathBuf,
    pub revoked: bool,
}

fn grant_value(row: &RootRow) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": ref_value(&row.reference),
        "purpose": row.purpose.as_str(),
        "capabilities": row.capabilities,
        "safeDisplayName": row.safe_display_name,
    })
}
