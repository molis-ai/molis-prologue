use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

use crate::{SqliteStore, StorageError};

const MAX_REVISION: u32 = 2_147_483_647;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SecureReceipt {
    pub ref_id: String,
    pub revision: u32,
    pub digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct SecureDestroyReceipt {
    pub ref_id: String,
    pub revision: u32,
    pub digest: String,
    pub cleanup: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureRecord {
    pub ref_id: String,
    pub revision: u32,
    pub content_kind: String,
    pub aad_digest: String,
    pub ciphertext: Option<Vec<u8>>,
    pub ciphertext_nonce: Option<Vec<u8>>,
    pub wrapped_key: Option<Vec<u8>>,
    pub wrapped_key_nonce: Option<Vec<u8>>,
    pub destroyed: bool,
    pub cleanup: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureMaterial {
    pub ciphertext: Option<Vec<u8>>,
    pub ciphertext_nonce: Option<Vec<u8>>,
    pub wrapped_key: Vec<u8>,
    pub wrapped_key_nonce: Vec<u8>,
}

impl SecureMaterial {
    fn zeroize(&mut self) {
        if let Some(value) = &mut self.ciphertext {
            value.zeroize();
        }
        if let Some(value) = &mut self.ciphertext_nonce {
            value.zeroize();
        }
        self.wrapped_key.zeroize();
        self.wrapped_key_nonce.zeroize();
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureCreate<'a> {
    pub owner_digest: &'a str,
    pub operation: &'a str,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub ref_id: &'a str,
    pub content_kind: &'a str,
    pub aad_digest: &'a str,
    pub digest: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureAuthorize<'a> {
    pub owner_digest: &'a str,
    pub ref_id: &'a str,
    pub revision: u32,
    pub token_ref: &'a str,
    pub purpose: &'a str,
    pub request_digest: &'a str,
    pub expires_at_monotonic_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SecureConsume<'a> {
    pub token_ref: &'a str,
    pub owner_digest: &'a str,
    pub purpose: &'a str,
    pub request_digest: &'a str,
    pub now_monotonic_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureConsumeReceipt {
    pub ref_id: String,
    pub purpose: String,
    pub request_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SecureUseToken {
    pub use_token_ref: String,
    pub expires_at_monotonic_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SecureDestroyInspection<'a> {
    pub owner_digest: &'a str,
    pub ref_id: &'a str,
    pub expected_revision: u32,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SecureDestroyRecoveryInspection {
    NotCommitted { active_revision: u32 },
    Committed { receipt: SecureDestroyReceipt },
    Conflict,
    Unknown,
}

fn empty(values: &[&str]) -> bool {
    values.iter().any(|value| value.is_empty())
}

fn secure_inspection_read_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::InvalidColumnType(..)
        | rusqlite::Error::IntegralValueOutOfRange(..)
        | rusqlite::Error::FromSqlConversionFailure(..) => StorageError::PurgeUncertain,
        rusqlite::Error::SqliteFailure(failure, _)
            if matches!(
                failure.code,
                rusqlite::ErrorCode::DatabaseCorrupt
                    | rusqlite::ErrorCode::NotADatabase
                    | rusqlite::ErrorCode::TypeMismatch
            ) =>
        {
            StorageError::PurgeUncertain
        }
        _ => StorageError::SecureContentUnavailable,
    }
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

fn safe_reference(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

/// The callback runs only after retained idempotency lookup in the same
/// immediate transaction, so a same-input replay has zero key-generation
/// effect even under concurrent callers.
pub fn create_with(
    store: &SqliteStore,
    input: SecureCreate<'_>,
    material: impl FnOnce() -> Result<SecureMaterial, StorageError>,
) -> Result<SecureReceipt, StorageError> {
    if empty(&[
        input.owner_digest,
        input.operation,
        input.idempotency_key,
        input.fingerprint,
        input.ref_id,
        input.content_kind,
        input.aad_digest,
        input.digest,
    ]) {
        return Err(StorageError::OptionsInvalid);
    }
    store
        .immediate(|transaction| {
        let replay: Option<(String, String)> = transaction.query_row(
            "SELECT fingerprint, receipt_json FROM secure_idempotency WHERE owner_digest = ?1 AND operation = ?2 AND idempotency_key = ?3",
            params![input.owner_digest, input.operation, input.idempotency_key],
            |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional().map_err(|_| StorageError::Unavailable)?;
        if let Some((fingerprint, receipt_json)) = replay {
            if fingerprint != input.fingerprint { return Err(StorageError::IdempotencyConflict); }
            return serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt);
        }
        let mut generated = material()?;
        let outcome = (|| {
            if generated.wrapped_key.len() < 16 || generated.wrapped_key_nonce.len() != 12
                || generated.ciphertext.is_some() != generated.ciphertext_nonce.is_some()
                || generated.ciphertext_nonce.as_ref().is_some_and(|value| value.len() != 12)
            { return Err(StorageError::SecureContentUnavailable); }
            let receipt = SecureReceipt { ref_id: input.ref_id.to_owned(), revision: 1, digest: input.digest.to_owned() };
            let receipt_json = serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?;
            transaction.execute(
                "INSERT INTO secure_content (owner_digest, ref_id, revision, content_kind, aad_digest, ciphertext, ciphertext_nonce, wrapped_key, wrapped_key_nonce, destroyed, cleanup)
                 VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8, 0, 'complete')",
                params![input.owner_digest, input.ref_id, input.content_kind, input.aad_digest,
                    generated.ciphertext, generated.ciphertext_nonce, generated.wrapped_key, generated.wrapped_key_nonce],
            ).map_err(|_| StorageError::Unavailable)?;
            transaction.execute(
                "INSERT INTO secure_idempotency (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![input.owner_digest, input.operation, input.idempotency_key, input.fingerprint, receipt_json],
            ).map_err(|_| StorageError::Unavailable)?;
            Ok(receipt)
        })();
        generated.zeroize();
        outcome
    })
}

pub fn load(
    store: &SqliteStore,
    owner_digest: &str,
    ref_id: &str,
) -> Result<SecureRecord, StorageError> {
    if empty(&[owner_digest, ref_id]) {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        transaction.query_row(
            "SELECT revision, content_kind, aad_digest, ciphertext, ciphertext_nonce, wrapped_key, wrapped_key_nonce, destroyed, cleanup FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
            params![owner_digest, ref_id],
            |row| Ok(SecureRecord {
                ref_id: ref_id.to_owned(),
                revision: u32::try_from(row.get::<_, i64>(0)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                content_kind: row.get(1)?, aad_digest: row.get(2)?, ciphertext: row.get(3)?,
                ciphertext_nonce: row.get(4)?, wrapped_key: row.get(5)?, wrapped_key_nonce: row.get(6)?,
                destroyed: row.get::<_, i64>(7)? != 0, cleanup: row.get(8)?,
            }),
        ).optional().map_err(|_| StorageError::Unavailable)?.ok_or(StorageError::KeyNotFound)
    })
}

pub fn authorize(
    store: &SqliteStore,
    input: SecureAuthorize<'_>,
) -> Result<SecureUseToken, StorageError> {
    if empty(&[
        input.owner_digest,
        input.ref_id,
        input.token_ref,
        input.purpose,
        input.request_digest,
    ]) || input.expires_at_monotonic_ms == 0
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let record: Option<(i64, i64, Option<Vec<u8>>)> = transaction.query_row(
            "SELECT revision, destroyed, wrapped_key FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
            params![input.owner_digest, input.ref_id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        ).optional().map_err(|_| StorageError::Unavailable)?;
        let Some((revision, destroyed, wrapped_key)) = record else { return Err(StorageError::KeyNotFound); };
        if destroyed != 0 || wrapped_key.is_none() || revision != i64::from(input.revision) { return Err(StorageError::KeyNotFound); }
        transaction.execute(
            "INSERT INTO secure_use_tokens (token_ref, owner_digest, ref_id, purpose, request_digest, expires_at_monotonic_ms, consumed)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)",
            params![input.token_ref, input.owner_digest, input.ref_id, input.purpose, input.request_digest,
                i64::try_from(input.expires_at_monotonic_ms).map_err(|_| StorageError::OptionsInvalid)?],
        ).map_err(|_| StorageError::Unavailable)?;
        Ok(SecureUseToken { use_token_ref: input.token_ref.to_owned(), expires_at_monotonic_ms: input.expires_at_monotonic_ms })
    })
}

/// Host-internal single-use consume. Receipt has no token, owner, or key material.
pub fn consume_use_token(
    store: &SqliteStore,
    input: SecureConsume<'_>,
) -> Result<SecureConsumeReceipt, StorageError> {
    store.immediate(|transaction| consume_use_token_in(transaction, input))
}

pub fn consume_use_token_in(
    transaction: &rusqlite::Transaction<'_>,
    input: SecureConsume<'_>,
) -> Result<SecureConsumeReceipt, StorageError> {
    let now = crate::sqlite::to_i64(input.now_monotonic_ms)?;
    if !safe_identifier(input.token_ref)
        || !canonical_digest(input.owner_digest)
        || (input.purpose != "provider_auth" && input.purpose != "resource_decrypt")
        || !canonical_digest(input.request_digest)
    {
        return Err(StorageError::OptionsInvalid);
    }
    let row: Option<(String, String, String, String, i64, i64)> = transaction
        .query_row(
            "SELECT owner_digest, ref_id, purpose, request_digest, expires_at_monotonic_ms, consumed
             FROM secure_use_tokens WHERE token_ref = ?1",
            params![input.token_ref],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    let Some((owner_digest, ref_id, purpose, request_digest, expires_at, consumed)) = row else {
        return Err(StorageError::KeyNotFound);
    };
    if consumed != 0
        || owner_digest != input.owner_digest
        || purpose != input.purpose
        || request_digest != input.request_digest
        || now >= expires_at
    {
        return Err(StorageError::KeyNotFound);
    }
    let content: Option<(i64, Option<Vec<u8>>)> = transaction
        .query_row(
            "SELECT destroyed, wrapped_key FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
            params![input.owner_digest, ref_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    match content {
        Some((destroyed, Some(wrapped_key))) if destroyed == 0 && !wrapped_key.is_empty() => {}
        _ => return Err(StorageError::KeyNotFound),
    }
    let changed = transaction
        .execute(
            "UPDATE secure_use_tokens SET consumed = 1 WHERE token_ref = ?1 AND consumed = 0",
            params![input.token_ref],
        )
        .map_err(|_| StorageError::Unavailable)?;
    if changed != 1 {
        return Err(StorageError::KeyNotFound);
    }
    Ok(SecureConsumeReceipt {
        ref_id,
        purpose,
        request_digest,
    })
}

/// Atomically invalidates wrapped-key material and records a durable tombstone.
/// Cleanup stays pending rather than ever recreating a key after uncertainty.
pub fn destroy(
    store: &SqliteStore,
    owner_digest: &str,
    ref_id: &str,
    expected_revision: u32,
    idempotency_key: &str,
    fingerprint: &str,
    digest: &str,
) -> Result<SecureDestroyReceipt, StorageError> {
    if empty(&[owner_digest, ref_id, idempotency_key, fingerprint, digest]) {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let replay: Option<(String, String)> = transaction.query_row(
            "SELECT fingerprint, receipt_json FROM secure_idempotency WHERE owner_digest = ?1 AND operation = 'destroy' AND idempotency_key = ?2",
            params![owner_digest, idempotency_key], |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional().map_err(|_| StorageError::Unavailable)?;
        if let Some((existing, receipt_json)) = replay {
            if existing != fingerprint { return Err(StorageError::IdempotencyConflict); }
            return serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt);
        }
        let current: Option<(i64, i64)> = transaction.query_row(
            "SELECT revision, destroyed FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
            params![owner_digest, ref_id], |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional().map_err(|_| StorageError::Unavailable)?;
        let Some((revision, destroyed)) = current else { return Err(StorageError::KeyNotFound); };
        if destroyed != 0 { return Err(StorageError::KeyNotFound); }
        if revision != i64::from(expected_revision) {
            return Err(StorageError::RevisionConflict { current_revision: u32::try_from(revision).map_err(|_| StorageError::Corrupt)? });
        }
        let next_revision = expected_revision.checked_add(1).ok_or(StorageError::Corrupt)?;
        transaction.execute(
            "UPDATE secure_content SET revision = ?1, wrapped_key = NULL, wrapped_key_nonce = NULL, destroyed = 1, cleanup = 'pending' WHERE owner_digest = ?2 AND ref_id = ?3",
            params![i64::from(next_revision), owner_digest, ref_id],
        ).map_err(|_| StorageError::Unavailable)?;
        let receipt = SecureDestroyReceipt { ref_id: ref_id.to_owned(), revision: next_revision, digest: digest.to_owned(), cleanup: "pending".to_owned() };
        transaction.execute(
            "INSERT INTO secure_idempotency (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
             VALUES (?1, 'destroy', ?2, ?3, ?4)",
            params![owner_digest, idempotency_key, fingerprint, serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?],
        ).map_err(|_| StorageError::Unavailable)?;
        Ok(receipt)
    })
}

/// Reads the destroy ledger and wrapped-key tombstone authority together. A
/// half purge is never repaired or treated as successful.
pub fn inspect_destroy(
    store: &SqliteStore,
    input: SecureDestroyInspection<'_>,
) -> Result<SecureDestroyRecoveryInspection, StorageError> {
    if empty(&[input.owner_digest, input.fingerprint])
        || !safe_reference(input.ref_id)
        || !safe_identifier(input.idempotency_key)
        || input.expected_revision == 0
        || input.expected_revision > MAX_REVISION
        || !canonical_digest(input.fingerprint)
    {
        return Err(StorageError::OptionsInvalid);
    }
    store
        .immediate(|transaction| {
            let retained: Option<(String, String)> = transaction
                .query_row(
                    "SELECT fingerprint, receipt_json FROM secure_idempotency
                 WHERE owner_digest = ?1 AND operation = 'destroy' AND idempotency_key = ?2",
                    params![input.owner_digest, input.idempotency_key],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(secure_inspection_read_error)?;
            let Some((retained_fingerprint, receipt_json)) = retained else {
                let record: Option<(i64, i64, Option<Vec<u8>>, Option<Vec<u8>>, String)> =
                    transaction
                        .query_row(
                            "SELECT revision, destroyed, wrapped_key, wrapped_key_nonce, cleanup
                         FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
                            params![input.owner_digest, input.ref_id],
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
                        .map_err(secure_inspection_read_error)?;
                let Some((revision, destroyed, wrapped_key, wrapped_key_nonce, cleanup)) = record
                else {
                    return Ok(SecureDestroyRecoveryInspection::Unknown);
                };
                let revision = u32::try_from(revision).map_err(|_| StorageError::PurgeUncertain)?;
                if revision > MAX_REVISION {
                    return Ok(SecureDestroyRecoveryInspection::Unknown);
                }
                if destroyed == 0
                    && revision == input.expected_revision
                    && wrapped_key.as_ref().is_some_and(|value| !value.is_empty())
                    && wrapped_key_nonce
                        .as_ref()
                        .is_some_and(|value| value.len() == 12)
                    && cleanup == "complete"
                {
                    return Ok(SecureDestroyRecoveryInspection::NotCommitted {
                        active_revision: revision,
                    });
                }
                return Ok(SecureDestroyRecoveryInspection::Unknown);
            };
            let receipt: SecureDestroyReceipt =
                serde_json::from_str(&receipt_json).map_err(|_| StorageError::PurgeUncertain)?;
            if !canonical_digest(&retained_fingerprint)
                || !safe_reference(&receipt.ref_id)
                || receipt.revision == 0
                || receipt.revision > MAX_REVISION
                || !canonical_digest(&receipt.digest)
                || (receipt.cleanup != "pending" && receipt.cleanup != "complete")
            {
                return Err(StorageError::PurgeUncertain);
            }
            if retained_fingerprint != input.fingerprint {
                return Ok(SecureDestroyRecoveryInspection::Conflict);
            }
            let next_revision = input
                .expected_revision
                .checked_add(1)
                .ok_or(StorageError::PurgeUncertain)?;
            let expected_digest = sha256_digest(
                format!(
                    "prologue-secure-destroy-receipt-v1\0{}\0{}\0{}",
                    input.owner_digest, input.ref_id, input.expected_revision
                )
                .as_bytes(),
            );
            if receipt.ref_id != input.ref_id
                || receipt.revision != next_revision
                || receipt.digest != expected_digest
            {
                return Err(StorageError::PurgeUncertain);
            }
            let record: Option<(i64, i64, Option<Vec<u8>>, Option<Vec<u8>>, String)> = transaction
                .query_row(
                    "SELECT revision, destroyed, wrapped_key, wrapped_key_nonce, cleanup
                 FROM secure_content WHERE owner_digest = ?1 AND ref_id = ?2",
                    params![input.owner_digest, input.ref_id],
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
                .map_err(secure_inspection_read_error)?;
            let Some((revision, destroyed, wrapped_key, wrapped_key_nonce, cleanup)) = record
            else {
                return Err(StorageError::PurgeUncertain);
            };
            if u32::try_from(revision).map_err(|_| StorageError::PurgeUncertain)? != next_revision
                || destroyed != 1
                || wrapped_key.is_some()
                || wrapped_key_nonce.is_some()
                || (cleanup != "pending" && cleanup != "complete")
                || (receipt.cleanup == "complete" && cleanup != "complete")
            {
                return Err(StorageError::PurgeUncertain);
            }
            Ok(SecureDestroyRecoveryInspection::Committed { receipt })
        })
        .map_err(|error| match error {
            StorageError::Unavailable => StorageError::SecureContentUnavailable,
            other => other,
        })
}
