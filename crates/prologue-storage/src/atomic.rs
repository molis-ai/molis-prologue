use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::{
    SqliteStore, StorageError,
    lease::{LeaseClock, assert_current_fence_in_transaction},
    sqlite::{MutationClock, assert_mutation_clock, to_i64, to_u64},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicLease<'a> {
    pub key: &'a str,
    pub fence: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomicCommit<'a> {
    pub owner_digest: &'a str,
    pub kind: &'a str,
    pub id: &'a str,
    pub expected_revision: u32,
    pub value: Option<&'a [u8]>,
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub lease: Option<AtomicLease<'a>>,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AtomicReceipt {
    pub kind: String,
    pub id: String,
    pub previous_revision: u32,
    pub revision: u32,
    pub value_digest: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomicRecord {
    pub revision: u32,
    pub codec_id: String,
    pub codec_version: u32,
    pub value: Vec<u8>,
    pub value_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomicListRecord {
    pub id: String,
    pub revision: u32,
    pub codec_id: String,
    pub codec_version: u32,
    pub value: Vec<u8>,
    pub value_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomicList {
    pub records: Vec<AtomicListRecord>,
    pub snapshot_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicCommitInspection<'a> {
    pub owner_digest: &'a str,
    pub kind: &'a str,
    pub id: &'a str,
    pub expected_revision: u32,
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub value_digest: Option<&'a str>,
    pub lease_key: Option<&'a str>,
    pub lease_fence: Option<u64>,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtomicTargetFact {
    Absent,
    Live {
        revision: u32,
        codec_id: String,
        codec_version: u32,
        value_digest: String,
    },
    Tombstone {
        revision: u32,
        codec_id: String,
        codec_version: u32,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtomicCommitRecoveryInspection {
    Absent { current: AtomicTargetFact },
    Committed { receipt: AtomicReceipt },
    Conflict,
}

pub(crate) const RESERVED_SNAPSHOT_KIND: &str = "permission-snapshot";
pub(crate) const RESERVED_RESOURCE_HEAD_KIND: &str = "result-resource-head";
pub(crate) const RESERVED_RESOURCE_USE_KIND: &str = "result-resource-use";
pub(crate) const RESERVED_RESOURCE_REFGATE_KIND: &str = "result-resource-refgate";
pub(crate) const RESERVED_MODEL_NETWORK_DISPATCH_KIND: &str = "model-network-dispatch";
pub(crate) const RESERVED_AUTHORIZATION_GRANT_KIND: &str = "authorization-grant";
pub(crate) const RESERVED_TXN_HANDLE_KIND: &str = "storage-txn-handle";
const MAX_REVISION: u32 = 2_147_483_647;
const MAX_VALUE_BYTES: usize = 1_048_576;

fn atomic_read_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::InvalidColumnType(..)
        | rusqlite::Error::IntegralValueOutOfRange(..)
        | rusqlite::Error::FromSqlConversionFailure(..)
        | rusqlite::Error::InvalidQuery => StorageError::Corrupt,
        _ => StorageError::Unavailable,
    }
}

pub fn is_reserved_kind(kind: &str) -> bool {
    kind == RESERVED_SNAPSHOT_KIND
        || kind == RESERVED_RESOURCE_HEAD_KIND
        || kind == RESERVED_RESOURCE_USE_KIND
        || kind == RESERVED_RESOURCE_REFGATE_KIND
        || kind == RESERVED_MODEL_NETWORK_DISPATCH_KIND
        || kind == RESERVED_AUTHORIZATION_GRANT_KIND
        || kind == RESERVED_TXN_HANDLE_KIND
}

pub(crate) fn reject_reserved_kind(kind: &str) -> Result<(), StorageError> {
    if is_reserved_kind(kind) {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn validate_input(input: &AtomicCommit<'_>) -> Result<(), StorageError> {
    if input.owner_digest.is_empty()
        || !atomic_kind(input.kind)
        || !safe_identifier(input.id)
        || input.expected_revision > MAX_REVISION
        || input
            .value
            .is_some_and(|value| value.len() > MAX_VALUE_BYTES)
        || !atomic_kind(input.codec_id)
        || input.codec_version == 0
        || input.codec_version > MAX_REVISION
        || !safe_identifier(input.idempotency_key)
        || !canonical_digest(input.fingerprint)
        || input.lease.is_some_and(|lease| !safe_identifier(lease.key))
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

pub(crate) fn canonical_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

pub(crate) fn atomic_kind(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=128).contains(&bytes.len())
        && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
        && (bytes[bytes.len() - 1].is_ascii_lowercase() || bytes[bytes.len() - 1].is_ascii_digit())
        && bytes.windows(2).all(|pair| {
            !(matches!(pair[0], b'.' | b'_' | b':' | b'-')
                && matches!(pair[1], b'.' | b'_' | b':' | b'-'))
        })
        && bytes.iter().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
}

pub(crate) fn safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

pub(crate) fn validate_raw_record(row: &AtomicRecordRow) -> Result<(), StorageError> {
    if row.revision == 0
        || row.revision > MAX_REVISION
        || !atomic_kind(&row.codec_id)
        || row.codec_version == 0
        || row.codec_version > MAX_REVISION
        || !matches!(row.deleted_raw, 0 | 1)
    {
        return Err(StorageError::Corrupt);
    }
    if row.deleted {
        if row.value.is_some() || row.value_digest.is_some() {
            return Err(StorageError::Corrupt);
        }
        return Ok(());
    }
    let (Some(value), Some(value_digest)) = (&row.value, &row.value_digest) else {
        return Err(StorageError::Corrupt);
    };
    if !canonical_digest(value_digest) || sha256_digest(value) != *value_digest {
        return Err(StorageError::Corrupt);
    }
    Ok(())
}

fn validate_retained_receipt(receipt: &AtomicReceipt) -> Result<(), StorageError> {
    if !atomic_kind(&receipt.kind)
        || is_reserved_kind(&receipt.kind)
        || !safe_identifier(&receipt.id)
        || receipt.revision == 0
        || receipt.revision > MAX_REVISION
        || receipt.previous_revision > MAX_REVISION
        || receipt.previous_revision.checked_add(1) != Some(receipt.revision)
        || receipt
            .value_digest
            .as_deref()
            .is_some_and(|digest| !canonical_digest(digest))
    {
        return Err(StorageError::Corrupt);
    }
    Ok(())
}

/// Reads one retained commit identity and its primary record in the same
/// transaction. It never validates a clock/fence and never writes or repairs.
pub fn inspect_commit(
    store: &SqliteStore,
    input: AtomicCommitInspection<'_>,
) -> Result<AtomicCommitRecoveryInspection, StorageError> {
    reject_reserved_kind(input.kind)?;
    if input.owner_digest.is_empty()
        || !atomic_kind(input.kind)
        || !safe_identifier(input.id)
        || !atomic_kind(input.codec_id)
        || input.codec_version == 0
        || input.expected_revision > MAX_REVISION
        || input.codec_version > MAX_REVISION
        || !safe_identifier(input.idempotency_key)
        || !canonical_digest(input.fingerprint)
        || input
            .value_digest
            .is_some_and(|digest| !canonical_digest(digest))
        || input.lease_key.is_some() != input.lease_fence.is_some()
        || input.lease_key.is_some_and(|key| !safe_identifier(key))
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let retained = lookup_idempotency(
            transaction,
            input.owner_digest,
            "commit",
            input.idempotency_key,
        )?;
        let Some((fingerprint, receipt_json)) = retained else {
            let record =
                get_record_in_transaction(transaction, input.owner_digest, input.kind, input.id)?;
            let current = match record {
                None => AtomicTargetFact::Absent,
                Some(row) => {
                    validate_raw_record(&row)?;
                    if row.deleted {
                        AtomicTargetFact::Tombstone {
                            revision: row.revision,
                            codec_id: row.codec_id,
                            codec_version: row.codec_version,
                        }
                    } else {
                        AtomicTargetFact::Live {
                            revision: row.revision,
                            codec_id: row.codec_id,
                            codec_version: row.codec_version,
                            value_digest: row.value_digest.ok_or(StorageError::Corrupt)?,
                        }
                    }
                }
            };
            return Ok(AtomicCommitRecoveryInspection::Absent { current });
        };
        if !canonical_digest(&fingerprint) {
            return Err(StorageError::Corrupt);
        }
        let receipt: AtomicReceipt =
            serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
        validate_retained_receipt(&receipt)?;
        if fingerprint != input.fingerprint {
            return Ok(AtomicCommitRecoveryInspection::Conflict);
        }
        if receipt.kind != input.kind
            || receipt.id != input.id
            || receipt.previous_revision != input.expected_revision
            || receipt.revision
                != input
                    .expected_revision
                    .checked_add(1)
                    .ok_or(StorageError::Corrupt)?
            || receipt.value_digest.as_deref() != input.value_digest
        {
            return Err(StorageError::Corrupt);
        }
        let row = get_record_in_transaction(transaction, input.owner_digest, input.kind, input.id)?
            .ok_or(StorageError::Corrupt)?;
        validate_raw_record(&row)?;
        if row.revision < receipt.revision {
            return Err(StorageError::Corrupt);
        }
        if row.revision == receipt.revision
            && (row.codec_id != input.codec_id
                || row.codec_version != input.codec_version
                || row.deleted != input.value_digest.is_none()
                || row.value_digest.as_deref() != input.value_digest)
        {
            return Err(StorageError::Corrupt);
        }
        Ok(AtomicCommitRecoveryInspection::Committed { receipt })
    })
}

fn lease_clock(clock: MutationClock<'_>) -> LeaseClock<'_> {
    LeaseClock {
        wall_time_ms: clock.wall_time_ms,
        monotonic_ms: clock.monotonic_ms,
        fingerprint: clock.fingerprint,
    }
}

/// Writes exactly one atomic record (or a durable deletion tombstone) under
/// retained idempotency, an attested clock epoch and optional current fence.
pub fn commit(store: &SqliteStore, input: AtomicCommit<'_>) -> Result<AtomicReceipt, StorageError> {
    reject_reserved_kind(input.kind)?;
    validate_input(&input)?;
    store.immediate(|transaction| {
        let replay: Option<(String, String)> = transaction
            .query_row(
                "SELECT fingerprint, receipt_json FROM atomic_idempotency
                 WHERE owner_digest = ?1 AND operation = 'commit' AND idempotency_key = ?2",
                params![input.owner_digest, input.idempotency_key],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?;
        if let Some((fingerprint, receipt)) = replay {
            if fingerprint != input.fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            return serde_json::from_str(&receipt).map_err(|_| StorageError::Corrupt);
        }
        // An explicit same-key recovery publishes no new clock or fence fact.
        // It must survive a later writer and an expired lease exactly as its
        // retained receipt did, before any current-state authorization check.
        assert_mutation_clock(transaction, input.owner_digest, input.clock)?;
        if let Some(lease) = input.lease {
            assert_current_fence_in_transaction(
                transaction,
                input.owner_digest,
                lease.key,
                lease.fence,
                lease_clock(input.clock),
            )?;
        }

        let current: Option<i64> = transaction
            .query_row(
                "SELECT revision FROM atomic_records WHERE owner_digest = ?1 AND kind = ?2 AND id = ?3",
                params![input.owner_digest, input.kind, input.id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?;
        let observed = current.map(to_u64).transpose()?.unwrap_or(0);
        if observed != u64::from(input.expected_revision) {
            return Err(StorageError::RevisionConflict {
                current_revision: u32::try_from(observed).map_err(|_| StorageError::Corrupt)?,
            });
        }
        let revision = input
            .expected_revision
            .checked_add(1)
            .filter(|revision| *revision <= MAX_REVISION)
            .ok_or(StorageError::OptionsInvalid)?;
        let value_digest = input.value.map(sha256_digest);
        let deleted = i64::from(input.value.is_none());
        transaction
            .execute(
                "INSERT INTO atomic_records (owner_digest, kind, id, revision, codec_id, codec_version, value, value_digest, deleted)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(owner_digest, kind, id) DO UPDATE SET
                   revision = excluded.revision, codec_id = excluded.codec_id,
                   codec_version = excluded.codec_version, value = excluded.value,
                   value_digest = excluded.value_digest, deleted = excluded.deleted",
                params![
                    input.owner_digest,
                    input.kind,
                    input.id,
                    to_i64(u64::from(revision))?,
                    input.codec_id,
                    to_i64(u64::from(input.codec_version))?,
                    input.value,
                    value_digest,
                    deleted,
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        let receipt = AtomicReceipt {
            kind: input.kind.to_owned(),
            id: input.id.to_owned(),
            previous_revision: input.expected_revision,
            revision,
            value_digest,
        };
        let receipt_json = serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?;
        transaction
            .execute(
                "INSERT INTO atomic_idempotency (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
                 VALUES (?1, 'commit', ?2, ?3, ?4)",
                params![input.owner_digest, input.idempotency_key, input.fingerprint, receipt_json],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(receipt)
    })
}

pub fn get(
    store: &SqliteStore,
    owner_digest: &str,
    kind: &str,
    id: &str,
) -> Result<Option<AtomicRecord>, StorageError> {
    if owner_digest.is_empty() || kind.is_empty() || id.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        transaction
            .query_row(
                "SELECT revision, codec_id, codec_version, value, value_digest, deleted
                 FROM atomic_records WHERE owner_digest = ?1 AND kind = ?2 AND id = ?3",
                params![owner_digest, kind, id],
                |row| {
                    let deleted = row.get::<_, i64>(5)? != 0;
                    if deleted {
                        return Err(rusqlite::Error::QueryReturnedNoRows);
                    }
                    Ok(AtomicRecord {
                        revision: u32::try_from(row.get::<_, i64>(0)?)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?,
                        codec_id: row.get(1)?,
                        codec_version: u32::try_from(row.get::<_, i64>(2)?)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?,
                        value: row.get(3)?,
                        value_digest: row.get(4)?,
                    })
                },
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)
    })
}

/// Returns the full raw window for a Host-owned cursor. The caller may slice
/// it after validating its opaque cursor; this function never decodes a domain
/// value.
pub fn list(
    store: &SqliteStore,
    owner_digest: &str,
    kind: &str,
    codec_id: &str,
    codec_version: u32,
) -> Result<AtomicList, StorageError> {
    reject_reserved_kind(kind)?;
    if owner_digest.is_empty() || kind.is_empty() || codec_id.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let mut statement = transaction
            .prepare(
                "SELECT id, revision, codec_id, codec_version, value, value_digest
                 FROM atomic_records
                 WHERE owner_digest = ?1 AND kind = ?2 AND codec_id = ?3 AND codec_version = ?4 AND deleted = 0
                 ORDER BY id COLLATE BINARY ASC, revision ASC",
            )
            .map_err(|_| StorageError::Unavailable)?;
        let rows = statement
            .query_map(
                params![owner_digest, kind, codec_id, to_i64(u64::from(codec_version))?],
                |row| {
                    Ok(AtomicListRecord {
                        id: row.get(0)?,
                        revision: u32::try_from(row.get::<_, i64>(1)?)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?,
                        codec_id: row.get(2)?,
                        codec_version: u32::try_from(row.get::<_, i64>(3)?)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?,
                        value: row.get(4)?,
                        value_digest: row.get(5)?,
                    })
                },
            )
            .map_err(|_| StorageError::Unavailable)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StorageError::Unavailable)?;
        let mut preimage = String::from("prologue-atomic-window-v1\0");
        preimage.push_str(owner_digest);
        preimage.push('\u{0}');
        preimage.push_str(kind);
        for row in &rows {
            preimage.push('\u{0}');
            preimage.push_str(&row.id);
            preimage.push('\u{0}');
            preimage.push_str(&row.revision.to_string());
            preimage.push('\u{0}');
            preimage.push_str(&row.value_digest);
        }
        Ok(AtomicList { records: rows, snapshot_digest: sha256_digest(preimage.as_bytes()) })
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AtomicRecordRow {
    pub revision: u32,
    pub codec_id: String,
    pub codec_version: u32,
    pub value: Option<Vec<u8>>,
    pub value_digest: Option<String>,
    pub deleted: bool,
    deleted_raw: i64,
}

pub(crate) fn lookup_idempotency(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    operation: &str,
    idempotency_key: &str,
) -> Result<Option<(String, String)>, StorageError> {
    transaction
        .query_row(
            "SELECT fingerprint, receipt_json FROM atomic_idempotency
             WHERE owner_digest = ?1 AND operation = ?2 AND idempotency_key = ?3",
            params![owner_digest, operation, idempotency_key],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(atomic_read_error)
}

pub(crate) fn insert_idempotency(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    operation: &str,
    idempotency_key: &str,
    fingerprint: &str,
    receipt_json: &str,
) -> Result<(), StorageError> {
    transaction
        .execute(
            "INSERT INTO atomic_idempotency (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                owner_digest,
                operation,
                idempotency_key,
                fingerprint,
                receipt_json
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(())
}

pub(crate) fn get_record_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    kind: &str,
    id: &str,
) -> Result<Option<AtomicRecordRow>, StorageError> {
    transaction
        .query_row(
            "SELECT revision, codec_id, codec_version, value, value_digest, deleted
             FROM atomic_records WHERE owner_digest = ?1 AND kind = ?2 AND id = ?3",
            params![owner_digest, kind, id],
            |row| {
                let deleted_raw = row.get::<_, i64>(5)?;
                Ok(AtomicRecordRow {
                    revision: u32::try_from(row.get::<_, i64>(0)?)
                        .map_err(|_| rusqlite::Error::InvalidQuery)?,
                    codec_id: row.get(1)?,
                    codec_version: u32::try_from(row.get::<_, i64>(2)?)
                        .map_err(|_| rusqlite::Error::InvalidQuery)?,
                    value: row.get(3)?,
                    value_digest: row.get(4)?,
                    deleted: deleted_raw != 0,
                    deleted_raw,
                })
            },
        )
        .optional()
        .map_err(atomic_read_error)
}

pub(crate) fn upsert_record_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    kind: &str,
    id: &str,
    revision: u32,
    codec_id: &str,
    codec_version: u32,
    value: Option<&[u8]>,
    value_digest: Option<&str>,
    deleted: bool,
) -> Result<(), StorageError> {
    transaction
        .execute(
            "INSERT INTO atomic_records (owner_digest, kind, id, revision, codec_id, codec_version, value, value_digest, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(owner_digest, kind, id) DO UPDATE SET
               revision = excluded.revision, codec_id = excluded.codec_id,
               codec_version = excluded.codec_version, value = excluded.value,
               value_digest = excluded.value_digest, deleted = excluded.deleted",
            params![
                owner_digest,
                kind,
                id,
                to_i64(u64::from(revision))?,
                codec_id,
                to_i64(u64::from(codec_version))?,
                value,
                value_digest,
                i64::from(deleted),
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(())
}

pub(crate) fn list_commit_receipts_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
) -> Result<Vec<(String, String, String)>, StorageError> {
    let mut statement = transaction
        .prepare(
            "SELECT idempotency_key, fingerprint, receipt_json FROM atomic_idempotency
             WHERE owner_digest = ?1 AND operation = 'commit'",
        )
        .map_err(|_| StorageError::Unavailable)?;
    let rows = statement
        .query_map(params![owner_digest], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    Ok(rows)
}
