//! Host-internal durable model-network claim / promote primitive.
//! Generic Atomic commit/list reject `model-network-dispatch`.

use rusqlite::{params, OptionalExtension};

use crate::secure_content::{consume_use_token_in, SecureConsume};
use crate::{SqliteStore, StorageError};

pub const DISPATCH_KIND: &str = "model-network-dispatch";

const CLAIMED: &str = "claimed";
const DISPATCHING_AMBIGUOUS: &str = "dispatching_ambiguous";
const PROVIDER_AUTH: &str = "provider_auth";
const MAX_REVISION: u32 = 2147483647;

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

fn validate_key(
    owner_digest: &str,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Result<(), StorageError> {
    if !canonical_digest(owner_digest)
        || !safe_identifier(runtime_instance)
        || !safe_identifier(attempt_id)
        || attempt_revision == 0
        || attempt_revision > MAX_REVISION
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn validate_claim(input: &DispatchClaim<'_>) -> Result<(), StorageError> {
    validate_key(
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if !canonical_digest(input.dispatch_fingerprint) {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn validate_promote(input: &DispatchPromote<'_>) -> Result<(), StorageError> {
    validate_key(
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if !canonical_digest(input.dispatch_fingerprint)
        || !safe_identifier(input.token_ref)
        || !canonical_digest(input.request_digest)
    {
        return Err(StorageError::OptionsInvalid);
    }
    let _ = crate::sqlite::to_i64(input.now_monotonic_ms)?;
    Ok(())
}

fn accepted_status(status: &str) -> Option<&'static str> {
    if status == CLAIMED {
        Some(CLAIMED)
    } else if status == DISPATCHING_AMBIGUOUS {
        Some(DISPATCHING_AMBIGUOUS)
    } else {
        None
    }
}

fn receipt(
    status: &'static str,
    attempt_id: &str,
    attempt_revision: u32,
    dispatch_fingerprint: &str,
) -> DispatchClaimReceipt {
    DispatchClaimReceipt {
        status,
        attempt_id: attempt_id.to_owned(),
        attempt_revision,
        dispatch_fingerprint: dispatch_fingerprint.to_owned(),
    }
}

fn load_claim(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Result<Option<(String, String)>, StorageError> {
    transaction
        .query_row(
            "SELECT dispatch_fingerprint, status FROM model_network_dispatch_claims
             WHERE owner_digest = ?1 AND runtime_instance = ?2 AND attempt_id = ?3 AND attempt_revision = ?4",
            params![
                owner_digest,
                runtime_instance,
                attempt_id,
                i64::from(attempt_revision)
            ],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)
}

pub fn claim_dispatch(
    store: &SqliteStore,
    input: DispatchClaim<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    store.immediate(|transaction| claim_dispatch_in(transaction, input))
}

pub fn claim_dispatch_in(
    transaction: &rusqlite::Transaction<'_>,
    input: DispatchClaim<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    validate_claim(&input)?;
    let existing = load_claim(
        transaction,
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    if let Some((fingerprint, status)) = existing {
        if fingerprint != input.dispatch_fingerprint {
            return Err(StorageError::IdempotencyConflict);
        }
        if let Some(status) = accepted_status(&status) {
            return Ok(receipt(
                status,
                input.attempt_id,
                input.attempt_revision,
                &fingerprint,
            ));
        }
        return Err(StorageError::Corrupt);
    }
    transaction
        .execute(
            "INSERT INTO model_network_dispatch_claims
             (owner_digest, runtime_instance, attempt_id, attempt_revision, dispatch_fingerprint, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                input.owner_digest,
                input.runtime_instance,
                input.attempt_id,
                i64::from(input.attempt_revision),
                input.dispatch_fingerprint,
                CLAIMED
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(receipt(
        CLAIMED,
        input.attempt_id,
        input.attempt_revision,
        input.dispatch_fingerprint,
    ))
}

pub fn promote_dispatch_ambiguous(
    store: &SqliteStore,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    store.immediate(|transaction| promote_dispatch_ambiguous_in(transaction, input))
}

pub fn promote_dispatch_ambiguous_in(
    transaction: &rusqlite::Transaction<'_>,
    input: DispatchPromote<'_>,
) -> Result<DispatchClaimReceipt, StorageError> {
    validate_promote(&input)?;
    let existing = load_claim(
        transaction,
        input.owner_digest,
        input.runtime_instance,
        input.attempt_id,
        input.attempt_revision,
    )?;
    let Some((fingerprint, status)) = existing else {
        return Err(StorageError::NotFound);
    };
    if fingerprint != input.dispatch_fingerprint {
        return Err(StorageError::IdempotencyConflict);
    }
    if status == DISPATCHING_AMBIGUOUS {
        return Ok(receipt(
            DISPATCHING_AMBIGUOUS,
            input.attempt_id,
            input.attempt_revision,
            &fingerprint,
        ));
    }
    if status != CLAIMED {
        return Err(StorageError::Corrupt);
    }
    consume_use_token_in(
        transaction,
        SecureConsume {
            token_ref: input.token_ref,
            owner_digest: input.owner_digest,
            purpose: PROVIDER_AUTH,
            request_digest: input.request_digest,
            now_monotonic_ms: input.now_monotonic_ms,
        },
    )?;
    let changed = transaction
        .execute(
            "UPDATE model_network_dispatch_claims SET status = ?1
             WHERE owner_digest = ?2 AND runtime_instance = ?3 AND attempt_id = ?4
               AND attempt_revision = ?5 AND status = ?6",
            params![
                DISPATCHING_AMBIGUOUS,
                input.owner_digest,
                input.runtime_instance,
                input.attempt_id,
                i64::from(input.attempt_revision),
                CLAIMED
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    if changed != 1 {
        return Err(StorageError::Unavailable);
    }
    Ok(receipt(
        DISPATCHING_AMBIGUOUS,
        input.attempt_id,
        input.attempt_revision,
        &fingerprint,
    ))
}

pub fn inspect_dispatch(
    store: &SqliteStore,
    owner_digest: &str,
    runtime_instance: &str,
    attempt_id: &str,
    attempt_revision: u32,
) -> Result<Option<DispatchClaimReceipt>, StorageError> {
    validate_key(owner_digest, runtime_instance, attempt_id, attempt_revision)?;
    store.immediate(|transaction| {
        let Some((fingerprint, status)) = load_claim(
            transaction,
            owner_digest,
            runtime_instance,
            attempt_id,
            attempt_revision,
        )?
        else {
            return Ok(None);
        };
        let Some(status) = accepted_status(&status) else {
            return Err(StorageError::Corrupt);
        };
        Ok(Some(receipt(
            status,
            attempt_id,
            attempt_revision,
            &fingerprint,
        )))
    })
}
