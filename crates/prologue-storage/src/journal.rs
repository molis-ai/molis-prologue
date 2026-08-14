use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};

use crate::{
    SqliteStore, StorageError,
    lease::{LeaseClock, assert_current_fence_in_transaction},
    sqlite::{MutationClock, assert_mutation_clock, to_i64, to_u64},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JournalLease<'a> {
    pub key: &'a str,
    pub fence: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JournalAppendIdentity<'a> {
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalAppend<'a> {
    pub owner_digest: &'a str,
    pub stream_key: &'a str,
    pub expected_physical_offset: u64,
    pub bytes: &'a [u8],
    pub lease: Option<JournalLease<'a>>,
    pub identity: Option<JournalAppendIdentity<'a>>,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalReceipt {
    pub stream_key: String,
    pub physical_offset: u64,
    pub digest: String,
    pub lease_fence: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JournalAppendInspection {
    Absent,
    Committed(JournalReceipt),
    Conflict,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalEntry {
    pub physical_offset: u64,
    pub bytes: Vec<u8>,
    pub digest: String,
}

fn lease_clock(clock: MutationClock<'_>) -> LeaseClock<'_> {
    LeaseClock {
        wall_time_ms: clock.wall_time_ms,
        monotonic_ms: clock.monotonic_ms,
        fingerprint: clock.fingerprint,
    }
}

fn valid_identity_key(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 256
        && value
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && value
            .as_bytes()
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._:@-".contains(byte))
}

fn valid_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn append_relation_part(preimage: &mut Vec<u8>, value: &[u8]) -> Result<(), StorageError> {
    let length = u64::try_from(value.len()).map_err(|_| StorageError::Corrupt)?;
    preimage.extend_from_slice(&length.to_be_bytes());
    preimage.extend_from_slice(value);
    Ok(())
}

fn retained_relation_digest(
    owner_digest: &str,
    stream_key: &str,
    idempotency_key: &str,
    input_fingerprint: &str,
    physical_offset: u64,
    bytes_digest: &str,
    lease_fence: Option<u64>,
) -> Result<String, StorageError> {
    let mut preimage = b"prologue-journal-retained-relation-v1\0".to_vec();
    for value in [
        owner_digest,
        stream_key,
        idempotency_key,
        input_fingerprint,
        bytes_digest,
    ] {
        append_relation_part(&mut preimage, value.as_bytes())?;
    }
    preimage.extend_from_slice(&physical_offset.to_be_bytes());
    match lease_fence {
        Some(fence) => {
            preimage.push(1);
            preimage.extend_from_slice(&fence.to_be_bytes());
        }
        None => preimage.push(0),
    }
    Ok(sha256_digest(&preimage))
}

fn assert_identity_columns(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    stream_key: &str,
) -> Result<(), StorageError> {
    let malformed: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM journal_entries
             WHERE owner_digest = ?1 AND stream_key = ?2
             AND NOT (
                (idempotency_key IS NULL AND input_fingerprint IS NULL AND retained_relation_digest IS NULL)
                OR
                (idempotency_key IS NOT NULL AND input_fingerprint IS NOT NULL AND retained_relation_digest IS NOT NULL)
             )",
            params![owner_digest, stream_key],
            |row| row.get(0),
        )
        .map_err(|_| StorageError::Unavailable)?;
    if malformed != 0 {
        return Err(StorageError::Corrupt);
    }
    let stream: Option<(i64, i64)> = transaction
        .query_row(
            "SELECT next_offset, retained_identity_count FROM journal_streams
             WHERE owner_digest = ?1 AND stream_key = ?2",
            params![owner_digest, stream_key],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    let mut statement = transaction
        .prepare(
            "SELECT physical_offset, bytes, digest, idempotency_key, input_fingerprint,
                    lease_fence, retained_relation_digest
             FROM journal_entries
             WHERE owner_digest = ?1 AND stream_key = ?2 ORDER BY physical_offset ASC",
        )
        .map_err(|_| StorageError::Unavailable)?;
    let rows = statement
        .query_map(params![owner_digest, stream_key], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Vec<u8>>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<i64>>(5)?,
                row.get::<_, Option<String>>(6)?,
            ))
        })
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    match stream {
        None if rows.is_empty() => {}
        Some((next, retained_count))
            if to_u64(next)? == u64::try_from(rows.len()).map_err(|_| StorageError::Corrupt)? =>
        {
            let retained_count = to_u64(retained_count)?;
            let mut observed_retained_count = 0_u64;
            for (
                expected,
                (offset, bytes, digest, key, fingerprint, lease_fence, relation_digest),
            ) in rows.into_iter().enumerate()
            {
                let offset = to_u64(offset)?;
                if offset != u64::try_from(expected).map_err(|_| StorageError::Corrupt)?
                    || !valid_digest(&digest)
                    || sha256_digest(&bytes) != digest
                {
                    return Err(StorageError::Corrupt);
                }
                match (key, fingerprint, relation_digest) {
                    (None, None, None) => {}
                    (Some(key), Some(fingerprint), Some(relation_digest)) => {
                        let lease_fence = lease_fence.map(to_u64).transpose()?;
                        if !valid_identity_key(&key)
                            || !valid_digest(&fingerprint)
                            || !valid_digest(&relation_digest)
                            || retained_relation_digest(
                                owner_digest,
                                stream_key,
                                &key,
                                &fingerprint,
                                offset,
                                &digest,
                                lease_fence,
                            )? != relation_digest
                        {
                            return Err(StorageError::Corrupt);
                        }
                        observed_retained_count = observed_retained_count
                            .checked_add(1)
                            .ok_or(StorageError::Corrupt)?;
                    }
                    _ => return Err(StorageError::Corrupt),
                }
            }
            if observed_retained_count != retained_count {
                return Err(StorageError::Corrupt);
            }
        }
        _ => return Err(StorageError::Corrupt),
    }
    Ok(())
}

fn retained_receipt(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    stream_key: &str,
    identity: JournalAppendIdentity<'_>,
) -> Result<Option<(String, JournalReceipt)>, StorageError> {
    assert_identity_columns(transaction, owner_digest, stream_key)?;
    let row: Option<(i64, Vec<u8>, String, String, Option<i64>)> = transaction
        .query_row(
            "SELECT physical_offset, bytes, digest, input_fingerprint, lease_fence
             FROM journal_entries
             WHERE owner_digest = ?1 AND stream_key = ?2 AND idempotency_key = ?3",
            params![owner_digest, stream_key, identity.idempotency_key],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    let Some((physical_offset, bytes, digest, fingerprint, lease_fence)) = row else {
        return Ok(None);
    };
    let physical_offset = to_u64(physical_offset)?;
    let lease_fence = lease_fence.map(to_u64).transpose()?;
    if !valid_digest(&digest) || !valid_digest(&fingerprint) || sha256_digest(&bytes) != digest {
        return Err(StorageError::Corrupt);
    }
    Ok(Some((
        fingerprint,
        JournalReceipt {
            stream_key: stream_key.to_owned(),
            physical_offset,
            digest,
            lease_fence,
        },
    )))
}

pub fn append(
    store: &SqliteStore,
    input: JournalAppend<'_>,
) -> Result<JournalReceipt, StorageError> {
    if input.owner_digest.is_empty()
        || input.stream_key.is_empty()
        || input.bytes.is_empty()
        || input.bytes.len() > 1_048_576
        || input.lease.is_some_and(|lease| lease.key.is_empty())
        || input.identity.is_some_and(|identity| {
            !valid_identity_key(identity.idempotency_key)
                || !valid_digest(identity.input_fingerprint)
        })
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        assert_identity_columns(transaction, input.owner_digest, input.stream_key)?;
        if let Some(identity) = input.identity {
            if let Some((fingerprint, receipt)) = retained_receipt(transaction, input.owner_digest, input.stream_key, identity)? {
                if fingerprint != identity.input_fingerprint {
                    return Err(StorageError::IdempotencyConflict);
                }
                if receipt.physical_offset != input.expected_physical_offset || receipt.digest != sha256_digest(input.bytes) {
                    return Err(StorageError::Corrupt);
                }
                return Ok(receipt);
            }
        }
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
        let next: Option<i64> = transaction
            .query_row(
                "SELECT next_offset FROM journal_streams WHERE owner_digest = ?1 AND stream_key = ?2",
                params![input.owner_digest, input.stream_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?;
        let physical_offset = next.map(to_u64).transpose()?.unwrap_or(0);
        if physical_offset != input.expected_physical_offset {
            return Err(StorageError::SequenceConflict);
        }
        let next_offset = physical_offset.checked_add(1).ok_or(StorageError::OptionsInvalid)?;
        let digest = sha256_digest(input.bytes);
        let lease_fence = input.lease.map(|lease| lease.fence);
        let relation_digest = input
            .identity
            .map(|identity| {
                retained_relation_digest(
                    input.owner_digest,
                    input.stream_key,
                    identity.idempotency_key,
                    identity.input_fingerprint,
                    physical_offset,
                    &digest,
                    lease_fence,
                )
            })
            .transpose()?;
        transaction
            .execute(
                "INSERT INTO journal_entries (owner_digest, stream_key, physical_offset, bytes, digest, idempotency_key, input_fingerprint, lease_fence, retained_relation_digest)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    input.owner_digest,
                    input.stream_key,
                    to_i64(physical_offset)?,
                    input.bytes,
                    digest,
                    input.identity.map(|identity| identity.idempotency_key),
                    input.identity.map(|identity| identity.input_fingerprint),
                    input.lease.map(|lease| to_i64(lease.fence)).transpose()?,
                    relation_digest,
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        transaction
            .execute(
                "INSERT INTO journal_streams (owner_digest, stream_key, next_offset, retained_identity_count)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(owner_digest, stream_key) DO UPDATE SET
                    next_offset = excluded.next_offset,
                    retained_identity_count = journal_streams.retained_identity_count + excluded.retained_identity_count",
                params![
                    input.owner_digest,
                    input.stream_key,
                    to_i64(next_offset)?,
                    if input.identity.is_some() { 1_i64 } else { 0_i64 },
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(JournalReceipt {
            stream_key: input.stream_key.to_owned(),
            physical_offset,
            digest,
            lease_fence,
        })
    })
}

pub fn inspect_append(
    store: &SqliteStore,
    owner_digest: &str,
    stream_key: &str,
    identity: JournalAppendIdentity<'_>,
) -> Result<JournalAppendInspection, StorageError> {
    if owner_digest.is_empty()
        || stream_key.is_empty()
        || !valid_identity_key(identity.idempotency_key)
        || !valid_digest(identity.input_fingerprint)
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        match retained_receipt(transaction, owner_digest, stream_key, identity)? {
            None => Ok(JournalAppendInspection::Absent),
            Some((fingerprint, _)) if fingerprint != identity.input_fingerprint => {
                Ok(JournalAppendInspection::Conflict)
            }
            Some((_, receipt)) => Ok(JournalAppendInspection::Committed(receipt)),
        }
    })
}

pub fn read(
    store: &SqliteStore,
    owner_digest: &str,
    stream_key: &str,
    after_physical_offset: Option<u64>,
    limit: usize,
) -> Result<Vec<JournalEntry>, StorageError> {
    if owner_digest.is_empty() || stream_key.is_empty() || limit == 0 || limit > 200 {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let after = after_physical_offset.map(to_i64).transpose()?.unwrap_or(-1);
        let mut statement = transaction
            .prepare(
                "SELECT physical_offset, bytes, digest FROM journal_entries
                 WHERE owner_digest = ?1 AND stream_key = ?2 AND physical_offset > ?3
                 ORDER BY physical_offset ASC LIMIT ?4",
            )
            .map_err(|_| StorageError::Unavailable)?;
        let entries = statement
            .query_map(
                params![
                    owner_digest,
                    stream_key,
                    after,
                    i64::try_from(limit).map_err(|_| StorageError::OptionsInvalid)?
                ],
                |row| {
                    Ok(JournalEntry {
                        physical_offset: u64::try_from(row.get::<_, i64>(0)?)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?,
                        bytes: row.get(1)?,
                        digest: row.get(2)?,
                    })
                },
            )
            .map_err(|_| StorageError::Unavailable)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StorageError::Unavailable)?;
        let byte_count = entries.iter().try_fold(0_usize, |total, entry| {
            total
                .checked_add(entry.bytes.len())
                .ok_or(StorageError::OptionsInvalid)
        })?;
        if byte_count > 8 * 1_024 * 1_024 {
            return Err(StorageError::OptionsInvalid);
        }
        Ok(entries)
    })
}
