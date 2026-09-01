use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::{
    SqliteStore, StorageError,
    lease::{LeaseClock, assert_current_fence_in_transaction},
    sqlite::{MutationClock, to_i64},
};

const MAX_SCHEMA_VERSION: u32 = 2_147_483_647;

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

fn unique_safe_identifiers<'a>(values: impl IntoIterator<Item = &'a str>) -> bool {
    let mut seen = std::collections::BTreeSet::new();
    values
        .into_iter()
        .all(|value| safe_identifier(value) && seen.insert(value))
}

fn schema_read_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::InvalidColumnType(..)
        | rusqlite::Error::IntegralValueOutOfRange(..)
        | rusqlite::Error::FromSqlConversionFailure(..) => StorageError::Corrupt,
        _ => StorageError::Unavailable,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SchemaInspection {
    pub current_version: u32,
    pub integrity_digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct SchemaStepReceipt {
    pub step_id: String,
    pub state: String,
    pub digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct SchemaApplyReceipt {
    pub current_version: u32,
    pub target_version: u32,
    pub integrity_digest: String,
    pub step_receipts: Vec<SchemaStepReceipt>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SchemaApply<'a> {
    pub owner_digest: &'a str,
    pub namespace: &'a str,
    pub current_version: u32,
    pub target_version: u32,
    pub step_ids: &'a [String],
    pub lease_key: &'a str,
    pub lease_fence: u64,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SchemaApplyInspection<'a> {
    pub owner_digest: &'a str,
    pub namespace: &'a str,
    pub current_version: u32,
    pub target_version: u32,
    pub step_ids: &'a [String],
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SchemaApplyRecoveryInspection {
    Absent { state: SchemaInspection },
    Committed { receipt: SchemaApplyReceipt },
    Conflict,
}

fn lease_clock(clock: MutationClock<'_>) -> LeaseClock<'_> {
    LeaseClock {
        wall_time_ms: clock.wall_time_ms,
        monotonic_ms: clock.monotonic_ms,
        fingerprint: clock.fingerprint,
    }
}

pub fn inspect(
    store: &SqliteStore,
    owner_digest: &str,
    namespace: &str,
) -> Result<SchemaInspection, StorageError> {
    if owner_digest.is_empty() || namespace.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let state = transaction
            .query_row(
                "SELECT current_version, integrity_digest FROM schema_state WHERE owner_digest = ?1 AND namespace = ?2",
                params![owner_digest, namespace],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(schema_read_error)?;
        match state {
            Some((current_version, integrity_digest)) => Ok(SchemaInspection {
                current_version: u32::try_from(current_version).map_err(|_| StorageError::Corrupt)?,
                integrity_digest,
            }),
            None => Ok(SchemaInspection {
                current_version: 0,
                integrity_digest: sha256_digest(b"prologue-schema-empty-v1"),
            }),
        }
    })
}

/// Performs the retained identity comparison before the Host authorizes the
/// attempt clock. `apply` repeats this check in its mutation transaction; this
/// read-only seam only establishes conflict precedence and never authorizes a
/// clock, fence, replay, or mutation.
pub fn preflight_identity(
    store: &SqliteStore,
    owner_digest: &str,
    namespace: &str,
    idempotency_key: &str,
    fingerprint: &str,
) -> Result<(), StorageError> {
    store.immediate(|transaction| {
        let retained_fingerprint = transaction
            .query_row(
                "SELECT fingerprint FROM schema_idempotency
                 WHERE owner_digest = ?1 AND namespace = ?2 AND idempotency_key = ?3",
                params![owner_digest, namespace, idempotency_key],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(schema_read_error)?;
        if retained_fingerprint
            .as_deref()
            .is_some_and(|retained| retained != fingerprint)
        {
            return Err(StorageError::IdempotencyConflict);
        }
        Ok(())
    })
}

/// Reads the retained apply receipt, schema state and every ordered step in a
/// single transaction without consulting a clock/fence or resuming a step.
pub fn inspect_apply(
    store: &SqliteStore,
    input: SchemaApplyInspection<'_>,
) -> Result<SchemaApplyRecoveryInspection, StorageError> {
    if input.owner_digest.is_empty()
        || !safe_identifier(input.namespace)
        || !safe_identifier(input.idempotency_key)
        || !canonical_digest(input.fingerprint)
        || input.current_version >= MAX_SCHEMA_VERSION
        || input.target_version > MAX_SCHEMA_VERSION
        || input.target_version <= input.current_version
        || input.step_ids.len()
            != usize::try_from(input.target_version - input.current_version)
                .map_err(|_| StorageError::OptionsInvalid)?
        || !unique_safe_identifiers(input.step_ids.iter().map(String::as_str))
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let retained: Option<(String, String)> = transaction
            .query_row(
                "SELECT fingerprint, receipt_json FROM schema_idempotency
                 WHERE owner_digest = ?1 AND namespace = ?2 AND idempotency_key = ?3",
                params![input.owner_digest, input.namespace, input.idempotency_key],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(schema_read_error)?;
        let Some((retained_fingerprint, receipt_json)) = retained else {
            let state = transaction
                .query_row(
                    "SELECT current_version, integrity_digest FROM schema_state
                     WHERE owner_digest = ?1 AND namespace = ?2",
                    params![input.owner_digest, input.namespace],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(schema_read_error)?;
            let state = match state {
                Some((version, integrity_digest)) => {
                    let current_version =
                        u32::try_from(version).map_err(|_| StorageError::Corrupt)?;
                    if current_version > MAX_SCHEMA_VERSION || !canonical_digest(&integrity_digest)
                    {
                        return Err(StorageError::Corrupt);
                    }
                    SchemaInspection {
                        current_version,
                        integrity_digest,
                    }
                }
                None => SchemaInspection {
                    current_version: 0,
                    integrity_digest: sha256_digest(b"prologue-schema-empty-v1"),
                },
            };
            return Ok(SchemaApplyRecoveryInspection::Absent { state });
        };
        let receipt: SchemaApplyReceipt =
            serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
        if !canonical_digest(&retained_fingerprint)
            || receipt.current_version != receipt.target_version
            || receipt.target_version == 0
            || receipt.target_version > MAX_SCHEMA_VERSION
            || !canonical_digest(&receipt.integrity_digest)
            || receipt.step_receipts.is_empty()
            || !unique_safe_identifiers(
                receipt
                    .step_receipts
                    .iter()
                    .map(|step| step.step_id.as_str()),
            )
            || receipt
                .step_receipts
                .iter()
                .any(|step| step.state != "verified" || !canonical_digest(&step.digest))
        {
            return Err(StorageError::Corrupt);
        }
        if retained_fingerprint != input.fingerprint {
            return Ok(SchemaApplyRecoveryInspection::Conflict);
        }
        let expected_integrity = sha256_digest(input.step_ids.join("\u{0}").as_bytes());
        if receipt.current_version != input.target_version
            || receipt.target_version != input.target_version
            || receipt.integrity_digest != expected_integrity
            || receipt.step_receipts.len() != input.step_ids.len()
        {
            return Err(StorageError::Corrupt);
        }
        let state = transaction
            .query_row(
                "SELECT current_version, integrity_digest FROM schema_state
                 WHERE owner_digest = ?1 AND namespace = ?2",
                params![input.owner_digest, input.namespace],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(schema_read_error)?;
        let (state_version, state_integrity) = state.ok_or(StorageError::Corrupt)?;
        let state_version = u32::try_from(state_version).map_err(|_| StorageError::Corrupt)?;
        if state_version > MAX_SCHEMA_VERSION
            || !canonical_digest(&state_integrity)
            || state_version < input.target_version
            || (state_version == input.target_version && state_integrity != expected_integrity)
        {
            return Err(StorageError::Corrupt);
        }
        for (offset, (step_id, step_receipt)) in input
            .step_ids
            .iter()
            .zip(&receipt.step_receipts)
            .enumerate()
        {
            let version = input
                .current_version
                .checked_add(u32::try_from(offset).map_err(|_| StorageError::Corrupt)?)
                .and_then(|value| value.checked_add(1))
                .ok_or(StorageError::Corrupt)?;
            let expected_digest = sha256_digest(
                format!(
                    "prologue-schema-step-v1\0{}\0{}\0{version}",
                    input.namespace, step_id
                )
                .as_bytes(),
            );
            if step_receipt.step_id != *step_id
                || step_receipt.state != "verified"
                || step_receipt.digest != expected_digest
            {
                return Err(StorageError::Corrupt);
            }
            let retained_step = transaction
                .query_row(
                    "SELECT state, digest FROM schema_steps
                     WHERE owner_digest = ?1 AND namespace = ?2 AND step_id = ?3",
                    params![input.owner_digest, input.namespace, step_id],
                    |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(schema_read_error)?
                .ok_or(StorageError::Corrupt)?;
            if retained_step.0 != "verified" || retained_step.1 != expected_digest {
                return Err(StorageError::Corrupt);
            }
        }
        Ok(SchemaApplyRecoveryInspection::Committed { receipt })
    })
}

/// Applies the full ordered migration path under the caller's current lease
/// fence. Idempotency is retained in the same transaction as every step state
/// and the final schema fact.
pub fn apply(
    store: &SqliteStore,
    input: SchemaApply<'_>,
) -> Result<SchemaApplyReceipt, StorageError> {
    if input.lease_key != "runtime-schema" {
        return Err(StorageError::OptionsInvalid);
    }
    if input.owner_digest.is_empty()
        || input.namespace.is_empty()
        || input.idempotency_key.is_empty()
        || input.fingerprint.is_empty()
        || input.target_version < input.current_version
        || input.step_ids.len()
            != usize::try_from(input.target_version - input.current_version)
                .map_err(|_| StorageError::OptionsInvalid)?
    {
        return Err(StorageError::SchemaPathUnavailable);
    }
    store.immediate(|transaction| {
        let replay_fingerprint: Option<String> = transaction
            .query_row(
                "SELECT fingerprint FROM schema_idempotency
                 WHERE owner_digest = ?1 AND namespace = ?2 AND idempotency_key = ?3",
                params![input.owner_digest, input.namespace, input.idempotency_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(schema_read_error)?;
        if let Some(fingerprint) = &replay_fingerprint {
            if fingerprint != input.fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
        }
        assert_current_fence_in_transaction(
            transaction,
            input.owner_digest,
            input.lease_key,
            input.lease_fence,
            lease_clock(input.clock),
        )
        .map_err(|error| match error {
            StorageError::LeaseLost => StorageError::MigrationLeaseLost,
            other => other,
        })?;
        if replay_fingerprint.is_some() {
            let receipt_json = transaction
                .query_row(
                    "SELECT receipt_json FROM schema_idempotency
                     WHERE owner_digest = ?1 AND namespace = ?2 AND idempotency_key = ?3",
                    params![input.owner_digest, input.namespace, input.idempotency_key],
                    |row| row.get::<_, String>(0),
                )
                .optional()
                .map_err(schema_read_error)?
                .ok_or(StorageError::Corrupt)?;
            let receipt: SchemaApplyReceipt =
                serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
            let expected_integrity = sha256_digest(input.step_ids.join("\u{0}").as_bytes());
            if receipt.current_version != input.target_version
                || receipt.target_version != input.target_version
                || receipt.integrity_digest != expected_integrity
                || receipt.step_receipts.len() != input.step_ids.len()
            {
                return Err(StorageError::Corrupt);
            }
            let state = transaction
                .query_row(
                    "SELECT current_version, integrity_digest FROM schema_state
                     WHERE owner_digest = ?1 AND namespace = ?2",
                    params![input.owner_digest, input.namespace],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()
                .map_err(schema_read_error)?
                .ok_or(StorageError::Corrupt)?;
            if state.0 != i64::from(input.target_version) || state.1 != expected_integrity {
                return Err(StorageError::Corrupt);
            }
            for (offset, (step_id, step_receipt)) in input
                .step_ids
                .iter()
                .zip(&receipt.step_receipts)
                .enumerate()
            {
                let version = input
                    .current_version
                    .checked_add(
                        u32::try_from(offset).map_err(|_| StorageError::Corrupt)?,
                    )
                    .and_then(|value| value.checked_add(1))
                    .ok_or(StorageError::Corrupt)?;
                let expected_digest = sha256_digest(
                    format!(
                        "prologue-schema-step-v1\0{}\0{}\0{version}",
                        input.namespace, step_id
                    )
                    .as_bytes(),
                );
                if step_receipt.step_id != *step_id
                    || step_receipt.state != "verified"
                    || step_receipt.digest != expected_digest
                {
                    return Err(StorageError::Corrupt);
                }
                let retained_step = transaction
                    .query_row(
                        "SELECT state, digest FROM schema_steps
                         WHERE owner_digest = ?1 AND namespace = ?2 AND step_id = ?3",
                        params![input.owner_digest, input.namespace, step_id],
                        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
                    )
                    .optional()
                    .map_err(schema_read_error)?
                    .ok_or(StorageError::Corrupt)?;
                if retained_step.0 != "verified" || retained_step.1 != expected_digest {
                    return Err(StorageError::Corrupt);
                }
            }
            return Ok(receipt);
        }
        let state = transaction
            .query_row(
                "SELECT current_version FROM schema_state WHERE owner_digest = ?1 AND namespace = ?2",
                params![input.owner_digest, input.namespace],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(schema_read_error)?
            .unwrap_or(0);
        if state > i64::from(input.target_version) {
            return Err(StorageError::SchemaNewerThanRuntime);
        }
        if state != i64::from(input.current_version) {
            return Err(StorageError::MigrationLeaseLost);
        }
        let mut step_receipts = Vec::with_capacity(input.step_ids.len());
        for (offset, step_id) in input.step_ids.iter().enumerate() {
            if step_id.is_empty() {
                return Err(StorageError::MigrationStepFailed);
            }
            let version = input
                .current_version
                .checked_add(u32::try_from(offset).map_err(|_| StorageError::MigrationStepFailed)?)
                .and_then(|value| value.checked_add(1))
                .ok_or(StorageError::MigrationStepFailed)?;
            let digest = sha256_digest(
                format!("prologue-schema-step-v1\0{}\0{}\0{version}", input.namespace, step_id).as_bytes(),
            );
            transaction
                .execute(
                    "INSERT INTO schema_steps (owner_digest, namespace, step_id, state, digest)
                     VALUES (?1, ?2, ?3, 'prepared', ?4)
                     ON CONFLICT(owner_digest, namespace, step_id) DO UPDATE SET
                       state = 'prepared', digest = excluded.digest",
                    params![input.owner_digest, input.namespace, step_id, digest],
                )
                .map_err(|_| StorageError::Unavailable)?;
            transaction
                .execute(
                    "UPDATE schema_steps SET state = 'applied'
                     WHERE owner_digest = ?1 AND namespace = ?2 AND step_id = ?3 AND state = 'prepared'",
                    params![input.owner_digest, input.namespace, step_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            let verified = transaction
                .execute(
                    "UPDATE schema_steps SET state = 'verified'
                     WHERE owner_digest = ?1 AND namespace = ?2 AND step_id = ?3 AND state = 'applied'",
                    params![input.owner_digest, input.namespace, step_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            if verified != 1 {
                return Err(StorageError::MigrationStepFailed);
            }
            step_receipts.push(SchemaStepReceipt {
                step_id: step_id.clone(),
                state: "verified".to_owned(),
                digest,
            });
        }
        let bytes = input.step_ids.join("\u{0}");
        let integrity_digest = sha256_digest(bytes.as_bytes());
        transaction
            .execute(
                "INSERT INTO schema_state (owner_digest, namespace, current_version, integrity_digest)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(owner_digest, namespace) DO UPDATE SET
                   current_version = excluded.current_version, integrity_digest = excluded.integrity_digest",
                params![
                    input.owner_digest,
                    input.namespace,
                    to_i64(u64::from(input.target_version))?,
                    integrity_digest,
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        let receipt = SchemaApplyReceipt {
            current_version: input.target_version,
            target_version: input.target_version,
            integrity_digest,
            step_receipts,
        };
        transaction
            .execute(
                "INSERT INTO schema_idempotency (owner_digest, namespace, idempotency_key, fingerprint, receipt_json)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    input.owner_digest,
                    input.namespace,
                    input.idempotency_key,
                    input.fingerprint,
                    serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?,
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(receipt)
    })
}
