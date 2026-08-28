//! Host-owned durable model-network authority binding and dispatch state.
//!
//! Legacy claim/promote rows remain readable, but only a fully-bound
//! twenty-four-column row may answer the M2 authority inspection APIs.

use prologue_host_contract::sha256_digest;
use rusqlite::{params, OptionalExtension, Row, Transaction};

use crate::secure_content::{consume_use_token_in, SecureConsume};
use crate::{SqliteStore, StorageError};

pub const DISPATCH_KIND: &str = "model-network-dispatch";

const BOUND: &str = "bound";
const CLAIMED: &str = "claimed";
const AMBIGUOUS: &str = "dispatching_ambiguous";
const NOT_DISPATCHED: &str = "known_not_dispatched";
const ACTIVE: &str = "active";
const TERMINAL: &str = "terminal";
const UNKNOWN: &str = "unknown";
const PROVIDER_AUTH: &str = "provider_auth";
const MAX_REVISION: u32 = 2_147_483_647;
const MAX_RECEIPT_SAFE_ATTEMPT_ID_BYTES: usize = 249;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DispatchClaim<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DispatchPromote<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
    pub token_ref: &'a str,
    pub request_digest: &'a str,
    pub now_monotonic_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DispatchClaimReceipt {
    pub status: &'static str,
    pub attempt_id: String,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PreparedAuthorityBinding<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub attempt_id: &'a str,
    pub attempt_revision: u32,
    pub dispatch_fingerprint: &'a str,
    pub original_effect_id: &'a str,
    pub original_effect_revision: u32,
    pub dispatch_fence_id: &'a str,
    pub dispatch_fence_revision: u32,
    pub authority_binding_id: &'a str,
    pub authority_binding_revision: u32,
    pub sandbox_lease_id: &'a str,
    pub sandbox_lease_revision: u32,
    pub policy_receipt_id: &'a str,
    pub policy_receipt_revision: u32,
    pub host_instance_epoch: &'a str,
    pub now_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuthorityBindingLookup<'a> {
    pub owner_digest: &'a str,
    pub authority_binding_id: &'a str,
    pub authority_binding_revision: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DispatchAuthorityLookup<'a> {
    pub owner_digest: &'a str,
    pub authority_binding_id: &'a str,
    pub authority_binding_revision: u32,
    pub authority_binding_digest: &'a str,
    pub current_host_instance_epoch: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DispatchTransition<'a> {
    pub owner_digest: &'a str,
    pub original_runtime_instance: &'a str,
    pub authority_binding_id: &'a str,
    pub authority_binding_revision: u32,
    pub authority_binding_digest: &'a str,
    pub expected_state_revision: u32,
    pub current_host_instance_epoch: &'a str,
    pub now_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthorityBindingSnapshot {
    pub original_runtime_instance: String,
    pub authority_binding_id: String,
    pub authority_binding_revision: u32,
    pub authority_binding_digest: String,
    pub attempt_id: String,
    pub attempt_revision: u32,
    pub sandbox_lease_id: String,
    pub sandbox_lease_revision: u32,
    pub policy_receipt_id: String,
    pub policy_receipt_revision: u32,
    pub original_effect_id: String,
    pub original_effect_revision: u32,
    pub dispatch_fence_id: String,
    pub dispatch_fence_revision: u32,
    pub dispatch_fingerprint: String,
    pub phase: &'static str,
    pub receipt_digest: String,
    pub store_revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DispatchInspection {
    pub status: &'static str,
    pub attempt_id: String,
    pub attempt_revision: u32,
    pub terminal: Option<&'static str>,
    pub reason_code: Option<&'static str>,
    pub receipt_digest: String,
    pub store_revision: u32,
}

#[derive(Debug, Clone)]
struct DurableRow {
    owner_digest: String,
    runtime_instance: String,
    attempt_id: String,
    attempt_revision: u32,
    dispatch_fingerprint: String,
    status: String,
    state_revision: Option<u32>,
    terminal: Option<String>,
    reason_code: Option<String>,
    receipt_digest: Option<String>,
    host_instance_epoch: Option<String>,
    effect_id: Option<String>,
    effect_revision: Option<u32>,
    dispatch_fence_id: Option<String>,
    dispatch_fence_revision: Option<u32>,
    authority_binding_id: Option<String>,
    authority_binding_revision: Option<u32>,
    authority_binding_digest: Option<String>,
    sandbox_lease_id: Option<String>,
    sandbox_lease_revision: Option<u32>,
    policy_receipt_id: Option<String>,
    policy_receipt_revision: Option<u32>,
}

fn canonical_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

fn valid_binding_id(value: &str) -> bool {
    value.len() == 76
        && value.starts_with("m2authority.")
        && value.as_bytes()[12..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn valid_revision(value: u32) -> bool {
    value > 0 && value <= MAX_REVISION
}

fn frame(preimage: &mut Vec<u8>, value: &str) {
    let bytes = value.as_bytes();
    preimage.extend_from_slice(&(bytes.len() as u32).to_be_bytes());
    preimage.extend_from_slice(bytes);
}

fn binding_digest(input: &PreparedAuthorityBinding<'_>) -> String {
    let mut bytes = b"prologue-model-network-authority-binding-v1\0".to_vec();
    frame(&mut bytes, input.owner_digest);
    frame(&mut bytes, "authority-binding");
    frame(&mut bytes, input.authority_binding_id);
    frame(&mut bytes, &input.authority_binding_revision.to_string());
    frame(&mut bytes, "original-effect");
    frame(&mut bytes, input.original_effect_id);
    frame(&mut bytes, &input.original_effect_revision.to_string());
    frame(&mut bytes, "sandbox-lease");
    frame(&mut bytes, input.sandbox_lease_id);
    frame(&mut bytes, &input.sandbox_lease_revision.to_string());
    frame(&mut bytes, "policy-receipt");
    frame(&mut bytes, input.policy_receipt_id);
    frame(&mut bytes, &input.policy_receipt_revision.to_string());
    frame(&mut bytes, "dispatch-fence");
    frame(&mut bytes, input.dispatch_fence_id);
    frame(&mut bytes, &input.dispatch_fence_revision.to_string());
    frame(&mut bytes, input.dispatch_fingerprint);
    sha256_digest(&bytes)
}

fn outward(status: &str) -> Option<(&'static str, Option<&'static str>)> {
    match status {
        BOUND | CLAIMED | NOT_DISPATCHED => Some(("known_not_dispatched", None)),
        AMBIGUOUS => Some(("unknown", Some("DISPATCH_STATE_AMBIGUOUS"))),
        ACTIVE => Some(("active", None)),
        TERMINAL => Some(("dispatched_terminal", None)),
        UNKNOWN => Some(("unknown", Some("HOST_RESTARTED"))),
        _ => None,
    }
}

fn receipt_digest(row: &DurableRow) -> Result<String, StorageError> {
    let binding_id = row
        .authority_binding_id
        .as_deref()
        .ok_or(StorageError::Corrupt)?;
    let binding_revision = row
        .authority_binding_revision
        .ok_or(StorageError::Corrupt)?;
    let binding_digest = row
        .authority_binding_digest
        .as_deref()
        .ok_or(StorageError::Corrupt)?;
    let effect_id = row.effect_id.as_deref().ok_or(StorageError::Corrupt)?;
    let effect_revision = row.effect_revision.ok_or(StorageError::Corrupt)?;
    let fence_id = row
        .dispatch_fence_id
        .as_deref()
        .ok_or(StorageError::Corrupt)?;
    let fence_revision = row.dispatch_fence_revision.ok_or(StorageError::Corrupt)?;
    let state_revision = row.state_revision.ok_or(StorageError::Corrupt)?;
    let (outward_status, default_reason) = outward(&row.status).ok_or(StorageError::Corrupt)?;
    let reason = row
        .reason_code
        .as_deref()
        .or(default_reason)
        .unwrap_or("none");
    let terminal = row.terminal.as_deref().unwrap_or("none");
    let mut bytes = b"prologue-model-network-dispatch-receipt-v1\0".to_vec();
    frame(&mut bytes, &row.owner_digest);
    frame(&mut bytes, &row.runtime_instance);
    frame(&mut bytes, "attempt");
    frame(&mut bytes, &row.attempt_id);
    frame(&mut bytes, &row.attempt_revision.to_string());
    frame(&mut bytes, "authority-binding");
    frame(&mut bytes, binding_id);
    frame(&mut bytes, &binding_revision.to_string());
    frame(&mut bytes, binding_digest);
    frame(&mut bytes, "original-effect");
    frame(&mut bytes, effect_id);
    frame(&mut bytes, &effect_revision.to_string());
    frame(&mut bytes, "dispatch-fence");
    frame(&mut bytes, fence_id);
    frame(&mut bytes, &fence_revision.to_string());
    frame(&mut bytes, &row.dispatch_fingerprint);
    frame(&mut bytes, outward_status);
    frame(&mut bytes, terminal);
    frame(&mut bytes, reason);
    frame(&mut bytes, &state_revision.to_string());
    Ok(sha256_digest(&bytes))
}

fn validate_key(
    owner: &str,
    runtime: &str,
    attempt: &str,
    revision: u32,
) -> Result<(), StorageError> {
    if !canonical_digest(owner)
        || !safe_identifier(runtime)
        || !safe_identifier(attempt)
        || !valid_revision(revision)
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn validate_binding(input: &PreparedAuthorityBinding<'_>) -> Result<(), StorageError> {
    validate_key(
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if input.attempt_id.len() > MAX_RECEIPT_SAFE_ATTEMPT_ID_BYTES
        || input.attempt_revision >= MAX_REVISION
        || !canonical_digest(input.dispatch_fingerprint)
        || !safe_identifier(input.original_effect_id)
        || input.original_effect_revision != 1
        || !safe_identifier(input.dispatch_fence_id)
        || !valid_revision(input.dispatch_fence_revision)
        || !valid_binding_id(input.authority_binding_id)
        || input.authority_binding_revision != 1
        || !safe_identifier(input.sandbox_lease_id)
        || !valid_revision(input.sandbox_lease_revision)
        || !safe_identifier(input.policy_receipt_id)
        || !valid_revision(input.policy_receipt_revision)
        || !safe_identifier(input.host_instance_epoch)
        || input.now_ms > i64::MAX as u64
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn u32_column(row: &Row<'_>, index: usize) -> rusqlite::Result<Option<u32>> {
    row.get::<_, Option<i64>>(index)?
        .map(u32::try_from)
        .transpose()
        .map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                index,
                rusqlite::types::Type::Integer,
                Box::new(error),
            )
        })
}

fn decode_row(row: &Row<'_>) -> rusqlite::Result<DurableRow> {
    let attempt_revision = u32::try_from(row.get::<_, i64>(3)?).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Integer,
            Box::new(error),
        )
    })?;
    Ok(DurableRow {
        owner_digest: row.get(0)?,
        runtime_instance: row.get(1)?,
        attempt_id: row.get(2)?,
        attempt_revision,
        dispatch_fingerprint: row.get(4)?,
        status: row.get(5)?,
        state_revision: u32_column(row, 6)?,
        terminal: row.get(7)?,
        reason_code: row.get(8)?,
        receipt_digest: row.get(9)?,
        host_instance_epoch: row.get(10)?,
        effect_id: row.get(11)?,
        effect_revision: u32_column(row, 12)?,
        dispatch_fence_id: row.get(13)?,
        dispatch_fence_revision: u32_column(row, 14)?,
        authority_binding_id: row.get(15)?,
        authority_binding_revision: u32_column(row, 16)?,
        authority_binding_digest: row.get(17)?,
        sandbox_lease_id: row.get(18)?,
        sandbox_lease_revision: u32_column(row, 19)?,
        policy_receipt_id: row.get(20)?,
        policy_receipt_revision: u32_column(row, 21)?,
    })
}

const SELECT_ROW: &str = "SELECT owner_digest,runtime_instance,attempt_id,attempt_revision,
 dispatch_fingerprint,status,state_revision,terminal,reason_code,receipt_digest,host_instance_epoch,
 effect_id,effect_revision,dispatch_fence_id,dispatch_fence_revision,authority_binding_id,
 authority_binding_revision,authority_binding_digest,sandbox_lease_id,sandbox_lease_revision,
 policy_receipt_id,policy_receipt_revision FROM model_network_dispatch_claims";

fn load_primary(
    tx: &Transaction<'_>,
    owner: &str,
    runtime: &str,
    attempt: &str,
    revision: u32,
) -> Result<Option<DurableRow>, StorageError> {
    tx.query_row(
        &format!("{SELECT_ROW} WHERE owner_digest=?1 AND runtime_instance=?2 AND attempt_id=?3 AND attempt_revision=?4"),
        params![owner, runtime, attempt, i64::from(revision)], decode_row,
    ).optional().map_err(|_| StorageError::Unavailable)
}

fn load_binding(
    tx: &Transaction<'_>,
    owner: &str,
    binding: &str,
    revision: u32,
) -> Result<Option<DurableRow>, StorageError> {
    tx.query_row(
        &format!("{SELECT_ROW} WHERE owner_digest=?1 AND authority_binding_id=?2 AND authority_binding_revision=?3"),
        params![owner, binding, i64::from(revision)], decode_row,
    ).optional().map_err(|_| StorageError::Unavailable)
}

impl DurableRow {
    fn validate(&self) -> Result<(), StorageError> {
        validate_key(
            &self.owner_digest,
            &self.runtime_instance,
            &self.attempt_id,
            self.attempt_revision,
        )?;
        if self.attempt_id.len() > MAX_RECEIPT_SAFE_ATTEMPT_ID_BYTES
            || self.attempt_revision >= MAX_REVISION
            || !canonical_digest(&self.dispatch_fingerprint)
            || self
                .authority_binding_id
                .as_deref()
                .is_none_or(|value| !valid_binding_id(value))
            || self.authority_binding_revision != Some(1)
            || self
                .authority_binding_digest
                .as_deref()
                .is_none_or(|value| !canonical_digest(value))
            || self
                .effect_id
                .as_deref()
                .is_none_or(|value| !safe_identifier(value))
            || self.effect_revision != Some(1)
            || self
                .dispatch_fence_id
                .as_deref()
                .is_none_or(|value| !safe_identifier(value))
            || self
                .dispatch_fence_revision
                .is_none_or(|value| !valid_revision(value))
            || self
                .sandbox_lease_id
                .as_deref()
                .is_none_or(|value| !safe_identifier(value))
            || self
                .sandbox_lease_revision
                .is_none_or(|value| !valid_revision(value))
            || self
                .policy_receipt_id
                .as_deref()
                .is_none_or(|value| !safe_identifier(value))
            || self
                .policy_receipt_revision
                .is_none_or(|value| !valid_revision(value))
            || self
                .host_instance_epoch
                .as_deref()
                .is_none_or(|value| !safe_identifier(value))
            || self
                .state_revision
                .is_none_or(|value| !valid_revision(value))
            || outward(&self.status).is_none()
        {
            return Err(StorageError::Corrupt);
        }
        let exact_phase = match self.status.as_str() {
            BOUND => self.state_revision == Some(1) && self.terminal.is_none() && self.reason_code.is_none(),
            CLAIMED => self.state_revision == Some(2) && self.terminal.is_none() && self.reason_code.is_none(),
            AMBIGUOUS => self.state_revision == Some(3) && self.terminal.is_none() && self.reason_code.as_deref() == Some("DISPATCH_STATE_AMBIGUOUS"),
            NOT_DISPATCHED | ACTIVE => self.state_revision == Some(4) && self.terminal.is_none() && self.reason_code.is_none(),
            TERMINAL => self.state_revision == Some(5) && matches!(self.terminal.as_deref(), Some("ended" | "failed" | "cancelled")) && self.reason_code.is_none(),
            UNKNOWN => self.state_revision == Some(5) && self.terminal.is_none() && matches!(self.reason_code.as_deref(), Some("HOST_RESTARTED" | "DISPATCH_STATE_AMBIGUOUS" | "STREAM_STATE_LOST" | "HOST_CONTRACT_VIOLATION")),
            _ => false,
        };
        if !exact_phase {
            return Err(StorageError::Corrupt);
        }
        let immutable = PreparedAuthorityBinding {
            owner_digest: &self.owner_digest,
            runtime_instance: &self.runtime_instance,
            attempt_id: &self.attempt_id,
            attempt_revision: self.attempt_revision,
            dispatch_fingerprint: &self.dispatch_fingerprint,
            original_effect_id: self.effect_id.as_deref().ok_or(StorageError::Corrupt)?,
            original_effect_revision: self.effect_revision.ok_or(StorageError::Corrupt)?,
            dispatch_fence_id: self.dispatch_fence_id.as_deref().ok_or(StorageError::Corrupt)?,
            dispatch_fence_revision: self.dispatch_fence_revision.ok_or(StorageError::Corrupt)?,
            authority_binding_id: self.authority_binding_id.as_deref().ok_or(StorageError::Corrupt)?,
            authority_binding_revision: self.authority_binding_revision.ok_or(StorageError::Corrupt)?,
            sandbox_lease_id: self.sandbox_lease_id.as_deref().ok_or(StorageError::Corrupt)?,
            sandbox_lease_revision: self.sandbox_lease_revision.ok_or(StorageError::Corrupt)?,
            policy_receipt_id: self.policy_receipt_id.as_deref().ok_or(StorageError::Corrupt)?,
            policy_receipt_revision: self.policy_receipt_revision.ok_or(StorageError::Corrupt)?,
            host_instance_epoch: self.host_instance_epoch.as_deref().ok_or(StorageError::Corrupt)?,
            now_ms: 0,
        };
        if self.authority_binding_digest.as_deref() != Some(binding_digest(&immutable).as_str()) {
            return Err(StorageError::Corrupt);
        }
        let calculated = receipt_digest(self)?;
        if self.receipt_digest.as_deref() != Some(calculated.as_str()) {
            return Err(StorageError::Corrupt);
        }
        Ok(())
    }
}

fn phase(status: &str) -> Option<&'static str> {
    match status {
        BOUND => Some("bound"),
        CLAIMED => Some("claimed"),
        AMBIGUOUS => Some("dispatching_ambiguous"),
        NOT_DISPATCHED => Some("known_not_dispatched"),
        ACTIVE => Some("active"),
        TERMINAL => Some("terminal"),
        UNKNOWN => Some("unknown"),
        _ => None,
    }
}

fn binding_snapshot(row: &DurableRow) -> Result<AuthorityBindingSnapshot, StorageError> {
    row.validate()?;
    Ok(AuthorityBindingSnapshot {
        original_runtime_instance: row.runtime_instance.clone(),
        authority_binding_id: row
            .authority_binding_id
            .clone()
            .ok_or(StorageError::Corrupt)?,
        authority_binding_revision: row
            .authority_binding_revision
            .ok_or(StorageError::Corrupt)?,
        authority_binding_digest: row
            .authority_binding_digest
            .clone()
            .ok_or(StorageError::Corrupt)?,
        attempt_id: row.attempt_id.clone(),
        attempt_revision: row.attempt_revision,
        sandbox_lease_id: row.sandbox_lease_id.clone().ok_or(StorageError::Corrupt)?,
        sandbox_lease_revision: row.sandbox_lease_revision.ok_or(StorageError::Corrupt)?,
        policy_receipt_id: row.policy_receipt_id.clone().ok_or(StorageError::Corrupt)?,
        policy_receipt_revision: row.policy_receipt_revision.ok_or(StorageError::Corrupt)?,
        original_effect_id: row.effect_id.clone().ok_or(StorageError::Corrupt)?,
        original_effect_revision: row.effect_revision.ok_or(StorageError::Corrupt)?,
        dispatch_fence_id: row.dispatch_fence_id.clone().ok_or(StorageError::Corrupt)?,
        dispatch_fence_revision: row.dispatch_fence_revision.ok_or(StorageError::Corrupt)?,
        dispatch_fingerprint: row.dispatch_fingerprint.clone(),
        phase: phase(&row.status).ok_or(StorageError::Corrupt)?,
        receipt_digest: row.receipt_digest.clone().ok_or(StorageError::Corrupt)?,
        store_revision: row.state_revision.ok_or(StorageError::Corrupt)?,
    })
}

pub fn bind_prepared_authority(
    store: &SqliteStore,
    input: PreparedAuthorityBinding<'_>,
) -> Result<AuthorityBindingSnapshot, StorageError> {
    validate_binding(&input)?;
    let authority_digest = binding_digest(&input);
    store.immediate(|tx| {
        if let Some(existing) = load_primary(tx, input.owner_digest, input.runtime_instance, input.attempt_id, input.attempt_revision)? {
            existing.validate()?;
            if existing.dispatch_fingerprint != input.dispatch_fingerprint
                || existing.effect_id.as_deref() != Some(input.original_effect_id)
                || existing.dispatch_fence_id.as_deref() != Some(input.dispatch_fence_id)
                || existing.authority_binding_id.as_deref() != Some(input.authority_binding_id)
                || existing.authority_binding_digest.as_deref() != Some(authority_digest.as_str())
                || existing.sandbox_lease_id.as_deref() != Some(input.sandbox_lease_id)
                || existing.policy_receipt_id.as_deref() != Some(input.policy_receipt_id)
            { return Err(StorageError::IdempotencyConflict); }
            return binding_snapshot(&existing);
        }
        if load_binding(
            tx,
            input.owner_digest,
            input.authority_binding_id,
            input.authority_binding_revision,
        )?
        .is_some()
        {
            return Err(StorageError::IdempotencyConflict);
        }
        let mut row = DurableRow {
            owner_digest: input.owner_digest.to_owned(), runtime_instance: input.runtime_instance.to_owned(),
            attempt_id: input.attempt_id.to_owned(), attempt_revision: input.attempt_revision,
            dispatch_fingerprint: input.dispatch_fingerprint.to_owned(), status: BOUND.to_owned(),
            state_revision: Some(1), terminal: None, reason_code: None, receipt_digest: None,
            host_instance_epoch: Some(input.host_instance_epoch.to_owned()),
            effect_id: Some(input.original_effect_id.to_owned()), effect_revision: Some(input.original_effect_revision),
            dispatch_fence_id: Some(input.dispatch_fence_id.to_owned()), dispatch_fence_revision: Some(input.dispatch_fence_revision),
            authority_binding_id: Some(input.authority_binding_id.to_owned()), authority_binding_revision: Some(input.authority_binding_revision),
            authority_binding_digest: Some(authority_digest), sandbox_lease_id: Some(input.sandbox_lease_id.to_owned()),
            sandbox_lease_revision: Some(input.sandbox_lease_revision), policy_receipt_id: Some(input.policy_receipt_id.to_owned()),
            policy_receipt_revision: Some(input.policy_receipt_revision),
        };
        row.receipt_digest = Some(receipt_digest(&row)?);
        tx.execute(
            "INSERT INTO model_network_dispatch_claims
             (owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,status,state_revision,
              terminal,reason_code,receipt_digest,host_instance_epoch,created_at_ms,updated_at_ms,effect_id,effect_revision,
              dispatch_fence_id,dispatch_fence_revision,authority_binding_id,authority_binding_revision,authority_binding_digest,
              sandbox_lease_id,sandbox_lease_revision,policy_receipt_id,policy_receipt_revision)
             VALUES (?1,?2,?3,?4,?5,'bound',1,NULL,NULL,?6,?7,?8,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
            params![input.owner_digest,input.runtime_instance,input.attempt_id,i64::from(input.attempt_revision),
                input.dispatch_fingerprint,row.receipt_digest.as_deref(),input.host_instance_epoch,
                i64::try_from(input.now_ms).map_err(|_| StorageError::OptionsInvalid)?,input.original_effect_id,
                i64::from(input.original_effect_revision),input.dispatch_fence_id,i64::from(input.dispatch_fence_revision),
                input.authority_binding_id,i64::from(input.authority_binding_revision),row.authority_binding_digest.as_deref(),
                input.sandbox_lease_id,i64::from(input.sandbox_lease_revision),input.policy_receipt_id,
                i64::from(input.policy_receipt_revision)],
        ).map_err(|_| StorageError::Unavailable)?;
        binding_snapshot(&row)
    })
}

pub fn inspect_authority_binding(
    store: &SqliteStore,
    input: AuthorityBindingLookup<'_>,
) -> Result<AuthorityBindingSnapshot, StorageError> {
    if !canonical_digest(input.owner_digest)
        || !valid_binding_id(input.authority_binding_id)
        || input.authority_binding_revision != 1
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|tx| {
        binding_snapshot(
            &load_binding(
                tx,
                input.owner_digest,
                input.authority_binding_id,
                input.authority_binding_revision,
            )?
            .ok_or(StorageError::NotFound)?,
        )
    })
}

fn claim_receipt(status: &'static str, row: &DurableRow) -> DispatchClaimReceipt {
    DispatchClaimReceipt {
        status,
        attempt_id: row.attempt_id.clone(),
        attempt_revision: row.attempt_revision,
        dispatch_fingerprint: row.dispatch_fingerprint.clone(),
    }
}

pub fn claim_dispatch(
    store: &SqliteStore,
    input: DispatchClaim<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    validate_key(
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if !canonical_digest(input.dispatch_fingerprint) {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|tx| claim_dispatch_in(tx, input))
}

pub fn claim_dispatch_in(
    tx: &Transaction<'_>,
    input: DispatchClaim<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    if let Some(mut row) = load_primary(
        tx,
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )? {
        if row.dispatch_fingerprint != input.dispatch_fingerprint {
            return Err(StorageError::IdempotencyConflict);
        }
        if row.state_revision.is_none() {
            return match row.status.as_str() {
                CLAIMED => Ok(claim_receipt(CLAIMED, &row)),
                AMBIGUOUS => Ok(claim_receipt(AMBIGUOUS, &row)),
                _ => Err(StorageError::Corrupt),
            };
        }
        row.validate()?;
        if row.status == BOUND {
            row.status = CLAIMED.to_owned();
            row.state_revision = Some(2);
            row.receipt_digest = Some(receipt_digest(&row)?);
            let changed=tx.execute("UPDATE model_network_dispatch_claims SET status='claimed',state_revision=2,receipt_digest=?1
                WHERE owner_digest=?2 AND authority_binding_id=?3 AND authority_binding_revision=1
                AND authority_binding_digest=?4 AND status='bound' AND state_revision=1",
                params![row.receipt_digest.as_deref(),input.owner_digest,row.authority_binding_id.as_deref(),row.authority_binding_digest.as_deref()])
                .map_err(|_| StorageError::Unavailable)?;
            if changed != 1 {
                return Err(StorageError::Unavailable);
            }
        } else if row.status != CLAIMED && row.status != AMBIGUOUS && row.status != NOT_DISPATCHED {
            return Err(StorageError::Corrupt);
        }
        let status = match row.status.as_str() {
            AMBIGUOUS => AMBIGUOUS,
            NOT_DISPATCHED => NOT_DISPATCHED,
            _ => CLAIMED,
        };
        return Ok(claim_receipt(status, &row));
    }
    tx.execute(
        "INSERT INTO model_network_dispatch_claims
        (owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint,status)
        VALUES (?1,?2,?3,?4,?5,'claimed')",
        params![
            input.owner_digest,
            input.runtime_instance,
            input.attempt_id,
            i64::from(input.attempt_revision),
            input.dispatch_fingerprint
        ],
    )
    .map_err(|_| StorageError::Unavailable)?;
    Ok(DispatchClaimReceipt {
        status: CLAIMED,
        attempt_id: input.attempt_id.to_owned(),
        attempt_revision: input.attempt_revision,
        dispatch_fingerprint: input.dispatch_fingerprint.to_owned(),
    })
}

pub fn promote_dispatch_ambiguous(
    store: &SqliteStore,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    validate_key(
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if !canonical_digest(input.dispatch_fingerprint)
        || !safe_identifier(input.token_ref)
        || !canonical_digest(input.request_digest)
        || input.now_monotonic_ms > i64::MAX as u64
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|tx| promote_dispatch_ambiguous_in(tx, input))
}

pub fn promote_dispatch_ambiguous_in(
    tx: &Transaction<'_>,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    let mut row = load_primary(
        tx,
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?
    .ok_or(StorageError::NotFound)?;
    if row.dispatch_fingerprint != input.dispatch_fingerprint {
        return Err(StorageError::IdempotencyConflict);
    }
    if row.status == AMBIGUOUS {
        return Ok(claim_receipt(AMBIGUOUS, &row));
    }
    if row.status != CLAIMED {
        return Err(StorageError::Corrupt);
    }
    consume_use_token_in(
        tx,
        SecureConsume {
            token_ref: input.token_ref,
            owner_digest: input.owner_digest,
            purpose: PROVIDER_AUTH,
            request_digest: input.request_digest,
            now_monotonic_ms: input.now_monotonic_ms,
        },
    )?;
    if row.state_revision.is_none() {
        let changed=tx.execute("UPDATE model_network_dispatch_claims SET status='dispatching_ambiguous'
            WHERE owner_digest=?1 AND runtime_instance=?2 AND attempt_id=?3 AND attempt_revision=?4 AND status='claimed'",
            params![input.owner_digest,input.runtime_instance,input.attempt_id,i64::from(input.attempt_revision)])
            .map_err(|_|StorageError::Unavailable)?;
        if changed != 1 {
            return Err(StorageError::Unavailable);
        }
    } else {
        row.validate()?;
        if row.state_revision != Some(2) {
            return Err(StorageError::Corrupt);
        }
        row.status = AMBIGUOUS.to_owned();
        row.state_revision = Some(3);
        row.reason_code = Some("DISPATCH_STATE_AMBIGUOUS".to_owned());
        row.receipt_digest = Some(receipt_digest(&row)?);
        let changed=tx.execute("UPDATE model_network_dispatch_claims SET status='dispatching_ambiguous',state_revision=3,
            reason_code='DISPATCH_STATE_AMBIGUOUS',receipt_digest=?1,updated_at_ms=?2 WHERE owner_digest=?3
            AND authority_binding_id=?4 AND authority_binding_revision=1 AND authority_binding_digest=?5
            AND status='claimed' AND state_revision=2",params![row.receipt_digest.as_deref(),
                i64::try_from(input.now_monotonic_ms).map_err(|_|StorageError::OptionsInvalid)?,input.owner_digest,
                row.authority_binding_id.as_deref(),row.authority_binding_digest.as_deref()]).map_err(|_|StorageError::Unavailable)?;
        if changed != 1 {
            return Err(StorageError::Unavailable);
        }
    }
    Ok(claim_receipt(AMBIGUOUS, &row))
}

fn dispatch_inspection(row: &DurableRow) -> Result<DispatchInspection, StorageError> {
    row.validate()?;
    let (status, default_reason) = outward(&row.status).ok_or(StorageError::Corrupt)?;
    let terminal = match row.terminal.as_deref() {
        Some("ended") => Some("ended"),
        Some("failed") => Some("failed"),
        Some("cancelled") => Some("cancelled"),
        None => None,
        _ => return Err(StorageError::Corrupt),
    };
    let reason_code = match row.reason_code.as_deref().or(default_reason) {
        Some("HOST_RESTARTED") => Some("HOST_RESTARTED"),
        Some("DISPATCH_STATE_AMBIGUOUS") => Some("DISPATCH_STATE_AMBIGUOUS"),
        Some("STREAM_STATE_LOST") => Some("STREAM_STATE_LOST"),
        Some("HOST_CONTRACT_VIOLATION") => Some("HOST_CONTRACT_VIOLATION"),
        None => None,
        _ => return Err(StorageError::Corrupt),
    };
    Ok(DispatchInspection {
        status,
        attempt_id: row.attempt_id.clone(),
        attempt_revision: row.attempt_revision,
        terminal,
        reason_code,
        receipt_digest: row.receipt_digest.clone().ok_or(StorageError::Corrupt)?,
        store_revision: row.state_revision.ok_or(StorageError::Corrupt)?,
    })
}

fn transition(
    store: &SqliteStore,
    input: DispatchTransition<'_>,
    expected: &str,
    next: &str,
    next_revision: u32,
    terminal: Option<&str>,
    reason: Option<&str>,
) -> Result<DispatchInspection, StorageError> {
    if !canonical_digest(input.owner_digest)
        || !safe_identifier(input.original_runtime_instance)
        || !valid_binding_id(input.authority_binding_id)
        || input.authority_binding_revision != 1
        || !canonical_digest(input.authority_binding_digest)
        || !valid_revision(input.expected_state_revision)
        || !safe_identifier(input.current_host_instance_epoch)
        || input.now_ms > i64::MAX as u64
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|tx|{
        let mut row=load_binding(tx,input.owner_digest,input.authority_binding_id,input.authority_binding_revision)?
            .ok_or(StorageError::NotFound)?;row.validate()?;
        if row.runtime_instance!=input.original_runtime_instance||row.authority_binding_digest.as_deref()!=Some(input.authority_binding_digest){
            return Err(StorageError::IdempotencyConflict)}
        if row.status==next&&row.state_revision==Some(next_revision)&&row.terminal.as_deref()==terminal&&row.reason_code.as_deref()==reason{
            return dispatch_inspection(&row)}
        if row.status!=expected||row.state_revision!=Some(input.expected_state_revision){return Err(StorageError::IdempotencyConflict)}
        row.status=next.to_owned();row.state_revision=Some(next_revision);row.terminal=terminal.map(ToOwned::to_owned);
        row.reason_code=reason.map(ToOwned::to_owned);row.host_instance_epoch=Some(input.current_host_instance_epoch.to_owned());
        row.receipt_digest=Some(receipt_digest(&row)?);
        let changed=tx.execute("UPDATE model_network_dispatch_claims SET status=?1,state_revision=?2,terminal=?3,reason_code=?4,
            receipt_digest=?5,host_instance_epoch=?6,updated_at_ms=?7 WHERE owner_digest=?8 AND authority_binding_id=?9
            AND authority_binding_revision=?10 AND authority_binding_digest=?11 AND status=?12 AND state_revision=?13",
            params![next,i64::from(next_revision),terminal,reason,row.receipt_digest.as_deref(),input.current_host_instance_epoch,
                i64::try_from(input.now_ms).map_err(|_|StorageError::OptionsInvalid)?,input.owner_digest,input.authority_binding_id,
                i64::from(input.authority_binding_revision),input.authority_binding_digest,expected,i64::from(input.expected_state_revision)])
            .map_err(|_|StorageError::Unavailable)?;
        if changed!=1{return Err(StorageError::Unavailable)} dispatch_inspection(&row)
    })
}

pub fn mark_dispatch_known_not_dispatched(
    store: &SqliteStore,
    input: DispatchTransition<'_>,
) -> Result<DispatchInspection, StorageError> {
    transition(store, input, AMBIGUOUS, NOT_DISPATCHED, 4, None, None)
}
pub fn mark_dispatch_active(
    store: &SqliteStore,
    input: DispatchTransition<'_>,
) -> Result<DispatchInspection, StorageError> {
    transition(store, input, AMBIGUOUS, ACTIVE, 4, None, None)
}
pub fn settle_dispatch_terminal(
    store: &SqliteStore,
    input: DispatchTransition<'_>,
    terminal: &'static str,
) -> Result<DispatchInspection, StorageError> {
    if !matches!(terminal, "ended" | "failed" | "cancelled") {
        return Err(StorageError::OptionsInvalid);
    }
    transition(store, input, ACTIVE, TERMINAL, 5, Some(terminal), None)
}
pub fn mark_dispatch_unknown(
    store: &SqliteStore,
    input: DispatchTransition<'_>,
    reason: &'static str,
) -> Result<DispatchInspection, StorageError> {
    if !matches!(
        reason,
        "HOST_RESTARTED"
            | "DISPATCH_STATE_AMBIGUOUS"
            | "STREAM_STATE_LOST"
            | "HOST_CONTRACT_VIOLATION"
    ) {
        return Err(StorageError::OptionsInvalid);
    }
    transition(store, input, ACTIVE, UNKNOWN, 5, None, Some(reason))
}

pub fn inspect_dispatch(
    store: &SqliteStore,
    input: DispatchAuthorityLookup<'_>,
) -> Result<DispatchInspection, StorageError> {
    if !canonical_digest(input.owner_digest)
        || !valid_binding_id(input.authority_binding_id)
        || input.authority_binding_revision != 1
        || !canonical_digest(input.authority_binding_digest)
        || !safe_identifier(input.current_host_instance_epoch)
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|tx|{
        let mut row=load_binding(tx,input.owner_digest,input.authority_binding_id,input.authority_binding_revision)?
            .ok_or(StorageError::NotFound)?;row.validate()?;
        if row.authority_binding_digest.as_deref()!=Some(input.authority_binding_digest){return Err(StorageError::IdempotencyConflict)}
        if row.status==ACTIVE&&row.host_instance_epoch.as_deref()!=Some(input.current_host_instance_epoch){
            let previous=row.host_instance_epoch.clone().ok_or(StorageError::Corrupt)?;row.status=UNKNOWN.to_owned();
            row.state_revision=Some(5);row.reason_code=Some("HOST_RESTARTED".to_owned());row.receipt_digest=Some(receipt_digest(&row)?);
            let changed=tx.execute("UPDATE model_network_dispatch_claims SET status='unknown',state_revision=5,
                reason_code='HOST_RESTARTED',receipt_digest=?1 WHERE owner_digest=?2 AND authority_binding_id=?3
                AND authority_binding_revision=1 AND authority_binding_digest=?4 AND status='active' AND state_revision=4
                AND host_instance_epoch=?5",params![row.receipt_digest.as_deref(),input.owner_digest,input.authority_binding_id,
                    input.authority_binding_digest,previous]).map_err(|_|StorageError::Unavailable)?;
            if changed!=1{row=load_binding(tx,input.owner_digest,input.authority_binding_id,input.authority_binding_revision)?
                .ok_or(StorageError::NotFound)?;}
        }
        dispatch_inspection(&row)
    })
}

/// Compatibility read for the pre-binding claim/promote tests. M2 callers must
/// use `inspect_dispatch` with the stable authority binding instead.
pub fn inspect_legacy_dispatch(
    store: &SqliteStore,
    owner_digest: &str,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Result<Option<DispatchClaimReceipt>, StorageError> {
    validate_key(owner_digest, runtime_instance, attempt_id, attempt_revision)?;
    store.immediate(|tx| {
        let Some(row) = load_primary(
            tx,
            owner_digest,
            runtime_instance,
            attempt_id,
            attempt_revision,
        )?
        else {
            return Ok(None);
        };
        let status = match row.status.as_str() {
            CLAIMED => CLAIMED,
            AMBIGUOUS => AMBIGUOUS,
            _ => return Err(StorageError::Corrupt),
        };
        Ok(Some(claim_receipt(status, &row)))
    })
}
