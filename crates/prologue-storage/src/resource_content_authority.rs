//! Owner-bound ResultResource / orphan content authority.
//! Key-first destroy; the blob never appears on a receipt.

use std::cell::Cell;

use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};
use zeroize::Zeroize;

use crate::{
    SqliteStore, StorageError,
    resource_crypto::{
        ResourceAuthorityEnvelopeV1, decode_authority_envelope_v1, encode_authority_envelope_v1,
    },
    sqlite::to_i64,
    transaction::{StorageReadSession, StorageWriteSession},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContentAuthorityFailpoint {
    AfterWipeBeforeCommit,
    AfterCommitBeforeReceipt,
}

thread_local! {
    static FAILPOINT: Cell<Option<ContentAuthorityFailpoint>> = const { Cell::new(None) };
}

pub fn set_test_failpoint(point: Option<ContentAuthorityFailpoint>) {
    FAILPOINT.with(|cell| cell.set(point));
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DestroyedPublished {
    pub resource_id: String,
    pub resource_rev: u32,
    pub manifest_digest: String,
    pub purge_guard_digest: String,
    pub key_destroyed: bool,
    pub destruction_receipt_digest: String,
    pub cleanup: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DestroyedOrphan {
    pub stage_id: String,
    pub purge_guard_digest: String,
    pub key_destroyed: bool,
    pub destruction_receipt_digest: String,
    pub cleanup: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ContentInspection {
    Active,
    Unknown,
    Destroyed(DestroyedPublished),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OrphanInspection {
    Active,
    Unknown,
    Destroyed(DestroyedOrphan),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanupReceipt {
    pub cleanup: &'static str,
    pub cleanup_receipt_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PutPublishedInput<'a> {
    pub owner_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_rev: u32,
    pub manifest_digest: &'a str,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DestroyPublishedInput<'a> {
    pub owner_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_rev: u32,
    pub manifest_digest: &'a str,
    pub purge_guard_digest: &'a str,
    pub command_fingerprint: &'a str,
    pub idempotency_key: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InspectPublishedInput<'a> {
    pub owner_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_rev: u32,
    pub manifest_digest: &'a str,
    pub purge_guard_digest: &'a str,
    pub command_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PutOrphanInput<'a> {
    pub owner_digest: &'a str,
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

pub(crate) struct InsertOrphanAuthorityTxnInput<'a> {
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub command_fingerprint: &'a str,
    pub envelope: &'a ResourceAuthorityEnvelopeV1,
}

pub(crate) struct PromoteOrphanAuthorityTxnInput<'a> {
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub manifest_digest: &'a str,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct AuthorityTxnReceipt {
    pub revision: u32,
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DestroyOrphanInput<'a> {
    pub owner_digest: &'a str,
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub purge_guard_digest: &'a str,
    pub command_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InspectOrphanInput<'a> {
    pub owner_digest: &'a str,
    pub stage_id: &'a str,
    pub authority_digest: &'a str,
    pub purge_guard_digest: &'a str,
    pub command_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CleanupTarget<'a> {
    Published {
        resource_id: &'a str,
        resource_rev: u32,
    },
    Orphan {
        stage_id: &'a str,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanupInput<'a> {
    pub owner_digest: &'a str,
    pub target: CleanupTarget<'a>,
    pub purge_guard_digest: &'a str,
    pub destruction_receipt_digest: &'a str,
    pub command_fingerprint: &'a str,
}

struct PublishedRow {
    manifest_digest: String,
    state: String,
    key_len: usize,
    destruction_receipt_digest: Option<String>,
    cleanup: Option<String>,
    idempotency_key: String,
    input_fingerprint: String,
}

struct OrphanRow {
    authority_digest: String,
    state: String,
    key_len: usize,
    destruction_receipt_digest: Option<String>,
    cleanup: Option<String>,
    last_command_fingerprint: Option<String>,
}

struct PublishedAuthorityBlobRow {
    manifest_digest: String,
    state: String,
    key_blob: zeroize::Zeroizing<Vec<u8>>,
    destruction_receipt_digest: Option<String>,
    cleanup: Option<String>,
    idempotency_key: String,
    input_fingerprint: String,
}

struct OrphanAuthorityBlobRow {
    authority_digest: String,
    state: String,
    key_blob: zeroize::Zeroizing<Vec<u8>>,
    destruction_receipt_digest: Option<String>,
    cleanup: Option<String>,
    last_command_fingerprint: Option<String>,
}

fn digest_ok(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn safe_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

fn require_digest(value: &str) -> Result<(), StorageError> {
    if digest_ok(value) {
        Ok(())
    } else {
        Err(StorageError::OptionsInvalid)
    }
}

fn require_id(value: &str) -> Result<(), StorageError> {
    if safe_id(value) {
        Ok(())
    } else {
        Err(StorageError::OptionsInvalid)
    }
}

fn require_rev(revision: u32) -> Result<(), StorageError> {
    if (1..=2_147_483_647u32).contains(&revision) {
        Ok(())
    } else {
        Err(StorageError::OptionsInvalid)
    }
}

fn occupancy_blob(owner: &str, id: &str, rev: u32) -> Vec<u8> {
    Sha256::digest(
        format!("prologue-resource-content-authority-slot-v1\0{owner}\0{id}\0{rev}").as_bytes(),
    )
    .to_vec()
}

fn occupancy_orphan_blob(owner: &str, stage_id: &str) -> Vec<u8> {
    Sha256::digest(
        format!("prologue-resource-orphan-authority-slot-v1\0{owner}\0{stage_id}").as_bytes(),
    )
    .to_vec()
}

fn destroy_published_digest(
    owner: &str,
    id: &str,
    rev: u32,
    manifest: &str,
    guard: &str,
    command: &str,
) -> String {
    sha256_digest(
        format!(
            "prologue-resource-content-authority-destroy-v1\0{owner}\0{id}\0{rev}\0{manifest}\0{guard}\0{command}"
        )
        .as_bytes(),
    )
}

fn destroy_orphan_digest(
    owner: &str,
    stage_id: &str,
    authority: &str,
    guard: &str,
    command: &str,
) -> String {
    sha256_digest(
        format!(
            "prologue-resource-orphan-authority-destroy-v1\0{owner}\0{stage_id}\0{authority}\0{guard}\0{command}"
        )
        .as_bytes(),
    )
}

fn cleanup_published_digest(owner: &str, id: &str, rev: u32, receipt: &str) -> String {
    sha256_digest(
        format!("prologue-resource-content-authority-cleanup-v1\0{owner}\0{id}\0{rev}\0{receipt}")
            .as_bytes(),
    )
}

fn cleanup_orphan_digest(owner: &str, stage_id: &str, receipt: &str) -> String {
    sha256_digest(
        format!("prologue-resource-orphan-authority-cleanup-v1\0{owner}\0{stage_id}\0{receipt}")
            .as_bytes(),
    )
}

fn classify(
    state: &str,
    key_len: usize,
    receipt: Option<&str>,
    cleanup: Option<&str>,
) -> &'static str {
    if state == "active" && key_len > 0 && receipt.is_none() && cleanup.is_none() {
        "active"
    } else if state == "destroyed"
        && key_len == 0
        && receipt.is_some_and(digest_ok)
        && matches!(cleanup, Some("pending" | "complete"))
    {
        "destroyed"
    } else {
        "unknown"
    }
}

fn cleanup_label(value: &str) -> Result<&'static str, StorageError> {
    match value {
        "pending" => Ok("pending"),
        "complete" => Ok("complete"),
        _ => Err(StorageError::PurgeUncertain),
    }
}

fn read_published(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    resource_id: &str,
    resource_rev: i64,
) -> Result<Option<PublishedRow>, StorageError> {
    let row: Option<(
        String,
        String,
        Vec<u8>,
        Option<String>,
        Option<String>,
        String,
        String,
    )> = transaction
        .query_row(
            "SELECT manifest_digest, state, key_blob, destruction_receipt_digest, cleanup,
                    idempotency_key, input_fingerprint
             FROM resource_content_authority
             WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3",
            params![owner, resource_id, resource_rev],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    let Some((
        manifest_digest,
        state,
        mut key_blob,
        destruction_receipt_digest,
        cleanup,
        idempotency_key,
        input_fingerprint,
    )) = row
    else {
        return Ok(None);
    };
    let key_len = key_blob.len();
    key_blob.zeroize();
    Ok(Some(PublishedRow {
        manifest_digest,
        state,
        key_len,
        destruction_receipt_digest,
        cleanup,
        idempotency_key,
        input_fingerprint,
    }))
}

fn read_orphan(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    stage_id: &str,
) -> Result<Option<OrphanRow>, StorageError> {
    let row: Option<(
        String,
        String,
        Vec<u8>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = transaction
        .query_row(
            "SELECT authority_digest, state, key_blob, destruction_receipt_digest, cleanup,
                    last_command_fingerprint
             FROM resource_orphan_authority
             WHERE owner_digest = ?1 AND stage_id = ?2",
            params![owner, stage_id],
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
    let Some((
        authority_digest,
        state,
        mut key_blob,
        destruction_receipt_digest,
        cleanup,
        last_command_fingerprint,
    )) = row
    else {
        return Ok(None);
    };
    let key_len = key_blob.len();
    key_blob.zeroize();
    Ok(Some(OrphanRow {
        authority_digest,
        state,
        key_len,
        destruction_receipt_digest,
        cleanup,
        last_command_fingerprint,
    }))
}

fn read_published_authority_blob(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    resource_id: &str,
    resource_rev: i64,
) -> Result<Option<PublishedAuthorityBlobRow>, StorageError> {
    transaction
        .query_row(
            "SELECT manifest_digest, state, key_blob, destruction_receipt_digest, cleanup,
                    idempotency_key, input_fingerprint
             FROM resource_content_authority
             WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3",
            params![owner, resource_id, resource_rev],
            |row| {
                Ok(PublishedAuthorityBlobRow {
                    manifest_digest: row.get(0)?,
                    state: row.get(1)?,
                    key_blob: zeroize::Zeroizing::new(row.get(2)?),
                    destruction_receipt_digest: row.get(3)?,
                    cleanup: row.get(4)?,
                    idempotency_key: row.get(5)?,
                    input_fingerprint: row.get(6)?,
                })
            },
        )
        .optional()
        .map_err(authority_read_error)
}

fn read_orphan_authority_blob(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    stage_id: &str,
) -> Result<Option<OrphanAuthorityBlobRow>, StorageError> {
    transaction
        .query_row(
            "SELECT authority_digest, state, key_blob, destruction_receipt_digest, cleanup,
                    last_command_fingerprint
             FROM resource_orphan_authority
             WHERE owner_digest = ?1 AND stage_id = ?2",
            params![owner, stage_id],
            |row| {
                Ok(OrphanAuthorityBlobRow {
                    authority_digest: row.get(0)?,
                    state: row.get(1)?,
                    key_blob: zeroize::Zeroizing::new(row.get(2)?),
                    destruction_receipt_digest: row.get(3)?,
                    cleanup: row.get(4)?,
                    last_command_fingerprint: row.get(5)?,
                })
            },
        )
        .optional()
        .map_err(authority_read_error)
}

fn authority_read_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::InvalidColumnType(..)
        | rusqlite::Error::IntegralValueOutOfRange(..)
        | rusqlite::Error::FromSqlConversionFailure(..)
        | rusqlite::Error::InvalidQuery => StorageError::ReconciliationRequired,
        _ => StorageError::Unavailable,
    }
}

fn active_envelope(
    state: &str,
    destruction_receipt_digest: Option<&str>,
    cleanup: Option<&str>,
    key_blob: &[u8],
) -> Result<ResourceAuthorityEnvelopeV1, StorageError> {
    if state == "destroyed"
        && key_blob.is_empty()
        && destruction_receipt_digest.is_some_and(digest_ok)
        && matches!(cleanup, Some("pending" | "complete"))
    {
        return Err(StorageError::NotFound);
    }
    if state != "active"
        || key_blob.is_empty()
        || destruction_receipt_digest.is_some()
        || cleanup.is_some()
    {
        return Err(StorageError::ReconciliationRequired);
    }
    decode_authority_envelope_v1(key_blob).map_err(|_| StorageError::ReconciliationRequired)
}

pub(crate) fn insert_orphan_authority_in_write_session(
    session: &StorageWriteSession<'_>,
    input: InsertOrphanAuthorityTxnInput<'_>,
) -> Result<AuthorityTxnReceipt, StorageError> {
    require_digest(session.owner_digest())?;
    require_id(input.stage_id)?;
    require_digest(input.authority_digest)?;
    require_digest(input.command_fingerprint)?;
    let transaction = session.transaction();
    let encoded = encode_authority_envelope_v1(input.envelope);

    if let Some(row) =
        read_orphan_authority_blob(transaction, session.owner_digest(), input.stage_id)?
    {
        let _ = active_envelope(
            &row.state,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
            &row.key_blob,
        )?;
        if row.authority_digest != input.authority_digest
            || row.last_command_fingerprint.as_deref() != Some(input.command_fingerprint)
            || row.key_blob.as_slice() != encoded.as_slice()
        {
            return Err(StorageError::IdempotencyConflict);
        }
        return Ok(AuthorityTxnReceipt {
            revision: 1,
            replayed: true,
        });
    }

    transaction
        .execute(
            "INSERT INTO resource_orphan_authority (
                owner_digest, stage_id, authority_digest, state, key_blob,
                destruction_receipt_digest, cleanup, last_command_fingerprint
             ) VALUES (?1, ?2, ?3, 'active', ?4, NULL, NULL, ?5)",
            params![
                session.owner_digest(),
                input.stage_id,
                input.authority_digest,
                encoded.as_slice(),
                input.command_fingerprint
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(AuthorityTxnReceipt {
        revision: 1,
        replayed: false,
    })
}

pub(crate) fn promote_orphan_authority_in_write_session(
    session: &StorageWriteSession<'_>,
    input: PromoteOrphanAuthorityTxnInput<'_>,
) -> Result<AuthorityTxnReceipt, StorageError> {
    require_digest(session.owner_digest())?;
    require_id(input.stage_id)?;
    require_digest(input.authority_digest)?;
    require_id(input.resource_id)?;
    require_rev(input.resource_revision)?;
    require_digest(input.manifest_digest)?;
    require_id(input.idempotency_key)?;
    require_digest(input.input_fingerprint)?;

    let transaction = session.transaction();
    let revision = to_i64(u64::from(input.resource_revision))?;
    let orphan = read_orphan_authority_blob(transaction, session.owner_digest(), input.stage_id)?;
    let published = read_published_authority_blob(
        transaction,
        session.owner_digest(),
        input.resource_id,
        revision,
    )?;

    if orphan.is_some() && published.is_some() {
        return Err(StorageError::ReconciliationRequired);
    }

    if let Some(row) = published {
        let _ = active_envelope(
            &row.state,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
            &row.key_blob,
        )?;
        if row.idempotency_key == input.idempotency_key {
            if row.input_fingerprint != input.input_fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            if row.manifest_digest != input.manifest_digest {
                return Err(StorageError::ReconciliationRequired);
            }
            return Ok(AuthorityTxnReceipt {
                revision: 1,
                replayed: true,
            });
        }
        return Err(StorageError::RevisionConflict {
            current_revision: input.resource_revision,
        });
    }

    let Some(orphan) = orphan else {
        return Err(StorageError::NotFound);
    };
    let _ = active_envelope(
        &orphan.state,
        orphan.destruction_receipt_digest.as_deref(),
        orphan.cleanup.as_deref(),
        &orphan.key_blob,
    )?;
    if orphan.authority_digest != input.authority_digest {
        return Err(StorageError::IdempotencyConflict);
    }

    transaction
        .execute(
            "INSERT INTO resource_content_authority (
                owner_digest, resource_id, resource_rev, manifest_digest, state, key_blob,
                destruction_receipt_digest, cleanup, idempotency_key, input_fingerprint
             ) VALUES (?1, ?2, ?3, ?4, 'active', ?5, NULL, NULL, ?6, ?7)",
            params![
                session.owner_digest(),
                input.resource_id,
                revision,
                input.manifest_digest,
                orphan.key_blob.as_slice(),
                input.idempotency_key,
                input.input_fingerprint
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    let deleted = transaction
        .execute(
            "DELETE FROM resource_orphan_authority
             WHERE owner_digest = ?1 AND stage_id = ?2 AND state = 'active'",
            params![session.owner_digest(), input.stage_id],
        )
        .map_err(|_| StorageError::Unavailable)?;
    if deleted != 1 {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok(AuthorityTxnReceipt {
        revision: 1,
        replayed: false,
    })
}

pub(crate) fn with_active_orphan_authority_in_write_session<T>(
    session: &StorageWriteSession<'_>,
    stage_id: &str,
    authority_digest: &str,
    command_fingerprint: &str,
    action: impl FnOnce(&ResourceAuthorityEnvelopeV1) -> Result<T, StorageError>,
) -> Result<T, StorageError> {
    require_id(stage_id)?;
    require_digest(authority_digest)?;
    require_digest(command_fingerprint)?;
    let row = read_orphan_authority_blob(session.transaction(), session.owner_digest(), stage_id)?
        .ok_or(StorageError::NotFound)?;
    let envelope = active_envelope(
        &row.state,
        row.destruction_receipt_digest.as_deref(),
        row.cleanup.as_deref(),
        &row.key_blob,
    )?;
    if row.authority_digest != authority_digest
        || row.last_command_fingerprint.as_deref() != Some(command_fingerprint)
    {
        return Err(StorageError::IdempotencyConflict);
    }
    action(&envelope)
}

pub(crate) fn with_active_published_authority_in_read_session<T>(
    session: &StorageReadSession<'_>,
    resource_id: &str,
    resource_revision: u32,
    manifest_digest: &str,
    action: impl FnOnce(&ResourceAuthorityEnvelopeV1) -> Result<T, StorageError>,
) -> Result<T, StorageError> {
    require_id(resource_id)?;
    require_rev(resource_revision)?;
    require_digest(manifest_digest)?;
    let row = read_published_authority_blob(
        session.transaction(),
        session.owner_digest(),
        resource_id,
        to_i64(u64::from(resource_revision))?,
    )?
    .ok_or(StorageError::NotFound)?;
    if row.manifest_digest != manifest_digest {
        return Err(StorageError::NotFound);
    }
    let envelope = active_envelope(
        &row.state,
        row.destruction_receipt_digest.as_deref(),
        row.cleanup.as_deref(),
        &row.key_blob,
    )?;
    action(&envelope)
}

fn published_proof(
    resource_id: &str,
    resource_rev: u32,
    manifest_digest: &str,
    purge_guard_digest: &str,
    receipt: &str,
    cleanup: &str,
) -> Result<DestroyedPublished, StorageError> {
    Ok(DestroyedPublished {
        resource_id: resource_id.to_owned(),
        resource_rev,
        manifest_digest: manifest_digest.to_owned(),
        purge_guard_digest: purge_guard_digest.to_owned(),
        key_destroyed: true,
        destruction_receipt_digest: receipt.to_owned(),
        cleanup: cleanup_label(cleanup)?,
    })
}

fn orphan_proof(
    stage_id: &str,
    purge_guard_digest: &str,
    receipt: &str,
    cleanup: &str,
) -> Result<DestroyedOrphan, StorageError> {
    Ok(DestroyedOrphan {
        stage_id: stage_id.to_owned(),
        purge_guard_digest: purge_guard_digest.to_owned(),
        key_destroyed: true,
        destruction_receipt_digest: receipt.to_owned(),
        cleanup: cleanup_label(cleanup)?,
    })
}

pub fn put_content_authority(
    store: &SqliteStore,
    input: PutPublishedInput<'_>,
) -> Result<u32, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.resource_id)?;
    require_rev(input.resource_rev)?;
    require_digest(input.manifest_digest)?;
    require_id(input.idempotency_key)?;
    require_digest(input.input_fingerprint)?;
    let revision = to_i64(u64::from(input.resource_rev))?;
    store.immediate(|transaction| {
        let existing =
            read_published(transaction, input.owner_digest, input.resource_id, revision)?;
        if let Some(row) = existing {
            if row.idempotency_key == input.idempotency_key {
                if row.input_fingerprint != input.input_fingerprint {
                    return Err(StorageError::IdempotencyConflict);
                }
                return Ok(1);
            }
            if row.state == "destroyed" {
                return Err(StorageError::NotFound);
            }
            return Ok(1);
        }
        let blob = occupancy_blob(input.owner_digest, input.resource_id, input.resource_rev);
        transaction
            .execute(
                "INSERT INTO resource_content_authority (
                    owner_digest, resource_id, resource_rev, manifest_digest, state, key_blob,
                    destruction_receipt_digest, cleanup, idempotency_key, input_fingerprint
                 ) VALUES (?1, ?2, ?3, ?4, 'active', ?5, NULL, NULL, ?6, ?7)",
                params![
                    input.owner_digest,
                    input.resource_id,
                    revision,
                    input.manifest_digest,
                    blob,
                    input.idempotency_key,
                    input.input_fingerprint
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(1)
    })
}

pub fn destroy_content_authority(
    store: &SqliteStore,
    input: DestroyPublishedInput<'_>,
) -> Result<DestroyedPublished, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.resource_id)?;
    require_rev(input.resource_rev)?;
    require_digest(input.manifest_digest)?;
    require_digest(input.purge_guard_digest)?;
    require_digest(input.command_fingerprint)?;
    require_id(input.idempotency_key)?;
    let revision = to_i64(u64::from(input.resource_rev))?;
    let proof = store.immediate(|transaction| {
        let existing =
            read_published(transaction, input.owner_digest, input.resource_id, revision)?;
        let Some(row) = existing.filter(|row| row.manifest_digest == input.manifest_digest) else {
            return Err(StorageError::NotFound);
        };
        let kind = classify(
            &row.state,
            row.key_len,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
        );
        if kind == "destroyed" {
            let receipt = row
                .destruction_receipt_digest
                .as_deref()
                .ok_or(StorageError::PurgeUncertain)?;
            let cleanup = row.cleanup.as_deref().ok_or(StorageError::PurgeUncertain)?;
            return published_proof(
                input.resource_id,
                input.resource_rev,
                &row.manifest_digest,
                input.purge_guard_digest,
                receipt,
                cleanup,
            );
        }
        if kind == "active"
            && row.idempotency_key == input.idempotency_key
            && row.input_fingerprint != input.command_fingerprint
        {
            return Err(StorageError::IdempotencyConflict);
        }
        if kind == "unknown" {
            return Err(StorageError::PurgeUncertain);
        }
        if kind != "active" {
            return Err(StorageError::NotFound);
        }
        let mut occupied =
            occupancy_blob(input.owner_digest, input.resource_id, input.resource_rev);
        occupied.zeroize();
        occupied.clear();
        let receipt = destroy_published_digest(
            input.owner_digest,
            input.resource_id,
            input.resource_rev,
            input.manifest_digest,
            input.purge_guard_digest,
            input.command_fingerprint,
        );
        transaction
            .execute(
                "UPDATE resource_content_authority
                 SET state = 'destroyed',
                     key_blob = ?1,
                     destruction_receipt_digest = ?2,
                     cleanup = 'pending',
                     idempotency_key = ?3,
                     input_fingerprint = ?4
                 WHERE owner_digest = ?5 AND resource_id = ?6 AND resource_rev = ?7",
                params![
                    occupied.as_slice(),
                    receipt,
                    input.idempotency_key,
                    input.command_fingerprint,
                    input.owner_digest,
                    input.resource_id,
                    revision
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        if FAILPOINT
            .with(|cell| cell.get() == Some(ContentAuthorityFailpoint::AfterWipeBeforeCommit))
        {
            return Err(StorageError::Unavailable);
        }
        published_proof(
            input.resource_id,
            input.resource_rev,
            input.manifest_digest,
            input.purge_guard_digest,
            &receipt,
            "pending",
        )
    })?;
    if FAILPOINT
        .with(|cell| cell.get() == Some(ContentAuthorityFailpoint::AfterCommitBeforeReceipt))
    {
        return Err(StorageError::Unavailable);
    }
    Ok(proof)
}

pub fn inspect_content_destruction(
    store: &SqliteStore,
    input: InspectPublishedInput<'_>,
) -> Result<ContentInspection, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.resource_id)?;
    require_rev(input.resource_rev)?;
    require_digest(input.manifest_digest)?;
    require_digest(input.purge_guard_digest)?;
    require_digest(input.command_fingerprint)?;
    let revision = to_i64(u64::from(input.resource_rev))?;
    store.immediate(|transaction| {
        let existing =
            read_published(transaction, input.owner_digest, input.resource_id, revision)?;
        let Some(row) = existing.filter(|row| row.manifest_digest == input.manifest_digest) else {
            return Err(StorageError::NotFound);
        };
        match classify(
            &row.state,
            row.key_len,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
        ) {
            "active" => Ok(ContentInspection::Active),
            "unknown" => Ok(ContentInspection::Unknown),
            "destroyed" => {
                let receipt = row
                    .destruction_receipt_digest
                    .as_deref()
                    .ok_or(StorageError::PurgeUncertain)?;
                let cleanup = row.cleanup.as_deref().ok_or(StorageError::PurgeUncertain)?;
                Ok(ContentInspection::Destroyed(published_proof(
                    input.resource_id,
                    input.resource_rev,
                    &row.manifest_digest,
                    input.purge_guard_digest,
                    receipt,
                    cleanup,
                )?))
            }
            _ => Ok(ContentInspection::Unknown),
        }
    })
}

pub fn put_orphan_authority(
    store: &SqliteStore,
    input: PutOrphanInput<'_>,
) -> Result<u32, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.stage_id)?;
    require_digest(input.authority_digest)?;
    require_id(input.idempotency_key)?;
    require_digest(input.input_fingerprint)?;
    store.immediate(|transaction| {
        let existing = read_orphan(transaction, input.owner_digest, input.stage_id)?;
        if let Some(row) = existing {
            if row.state == "destroyed" {
                return Err(StorageError::NotFound);
            }
            return Ok(1);
        }
        let blob = occupancy_orphan_blob(input.owner_digest, input.stage_id);
        transaction
            .execute(
                "INSERT INTO resource_orphan_authority (
                    owner_digest, stage_id, authority_digest, state, key_blob,
                    destruction_receipt_digest, cleanup, last_command_fingerprint
                 ) VALUES (?1, ?2, ?3, 'active', ?4, NULL, NULL, NULL)",
                params![
                    input.owner_digest,
                    input.stage_id,
                    input.authority_digest,
                    blob
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(1)
    })
}

pub fn destroy_orphan_authority(
    store: &SqliteStore,
    input: DestroyOrphanInput<'_>,
) -> Result<DestroyedOrphan, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.stage_id)?;
    require_digest(input.authority_digest)?;
    require_digest(input.purge_guard_digest)?;
    require_digest(input.command_fingerprint)?;
    store.immediate(|transaction| {
        let existing = read_orphan(transaction, input.owner_digest, input.stage_id)?;
        let Some(row) = existing.filter(|row| row.authority_digest == input.authority_digest)
        else {
            return Err(StorageError::NotFound);
        };
        let kind = classify(
            &row.state,
            row.key_len,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
        );
        if kind == "destroyed" {
            let receipt = row
                .destruction_receipt_digest
                .as_deref()
                .ok_or(StorageError::PurgeUncertain)?;
            let cleanup = row.cleanup.as_deref().ok_or(StorageError::PurgeUncertain)?;
            if row.last_command_fingerprint.as_deref() == Some(input.command_fingerprint) {
                return orphan_proof(input.stage_id, input.purge_guard_digest, receipt, cleanup);
            }
            return orphan_proof(input.stage_id, input.purge_guard_digest, receipt, cleanup);
        }
        if kind == "unknown" {
            return Err(StorageError::PurgeUncertain);
        }
        if kind != "active" {
            return Err(StorageError::NotFound);
        }
        let mut occupied = occupancy_orphan_blob(input.owner_digest, input.stage_id);
        occupied.zeroize();
        occupied.clear();
        let receipt = destroy_orphan_digest(
            input.owner_digest,
            input.stage_id,
            input.authority_digest,
            input.purge_guard_digest,
            input.command_fingerprint,
        );
        transaction
            .execute(
                "UPDATE resource_orphan_authority
                 SET state = 'destroyed',
                     key_blob = ?1,
                     destruction_receipt_digest = ?2,
                     cleanup = 'pending',
                     last_command_fingerprint = ?3
                 WHERE owner_digest = ?4 AND stage_id = ?5",
                params![
                    occupied.as_slice(),
                    receipt,
                    input.command_fingerprint,
                    input.owner_digest,
                    input.stage_id
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        if FAILPOINT
            .with(|cell| cell.get() == Some(ContentAuthorityFailpoint::AfterWipeBeforeCommit))
        {
            return Err(StorageError::Unavailable);
        }
        orphan_proof(
            input.stage_id,
            input.purge_guard_digest,
            &receipt,
            "pending",
        )
    })
}

pub fn inspect_orphan_destruction(
    store: &SqliteStore,
    input: InspectOrphanInput<'_>,
) -> Result<OrphanInspection, StorageError> {
    require_digest(input.owner_digest)?;
    require_id(input.stage_id)?;
    require_digest(input.authority_digest)?;
    require_digest(input.purge_guard_digest)?;
    require_digest(input.command_fingerprint)?;
    store.immediate(|transaction| {
        let existing = read_orphan(transaction, input.owner_digest, input.stage_id)?;
        let Some(row) = existing.filter(|row| row.authority_digest == input.authority_digest)
        else {
            return Err(StorageError::NotFound);
        };
        match classify(
            &row.state,
            row.key_len,
            row.destruction_receipt_digest.as_deref(),
            row.cleanup.as_deref(),
        ) {
            "active" => Ok(OrphanInspection::Active),
            "unknown" => Ok(OrphanInspection::Unknown),
            "destroyed" => {
                let receipt = row
                    .destruction_receipt_digest
                    .as_deref()
                    .ok_or(StorageError::PurgeUncertain)?;
                let cleanup = row.cleanup.as_deref().ok_or(StorageError::PurgeUncertain)?;
                Ok(OrphanInspection::Destroyed(orphan_proof(
                    input.stage_id,
                    input.purge_guard_digest,
                    receipt,
                    cleanup,
                )?))
            }
            _ => Ok(OrphanInspection::Unknown),
        }
    })
}

pub fn cleanup_ciphertext(
    store: &SqliteStore,
    input: CleanupInput<'_>,
) -> Result<CleanupReceipt, StorageError> {
    require_digest(input.owner_digest)?;
    require_digest(input.purge_guard_digest)?;
    require_digest(input.destruction_receipt_digest)?;
    require_digest(input.command_fingerprint)?;
    store.immediate(|transaction| match input.target {
        CleanupTarget::Published {
            resource_id,
            resource_rev,
        } => {
            require_id(resource_id)?;
            require_rev(resource_rev)?;
            let revision = to_i64(u64::from(resource_rev))?;
            let existing = read_published(transaction, input.owner_digest, resource_id, revision)?;
            let Some(row) = existing else {
                return Err(StorageError::NotFound);
            };
            if classify(
                &row.state,
                row.key_len,
                row.destruction_receipt_digest.as_deref(),
                row.cleanup.as_deref(),
            ) != "destroyed"
            {
                return Err(StorageError::NotFound);
            }
            if row.destruction_receipt_digest.as_deref() != Some(input.destruction_receipt_digest) {
                return Err(StorageError::ReconciliationRequired);
            }
            transaction
                .execute(
                    "UPDATE resource_content_authority SET cleanup = 'complete'
                     WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3",
                    params![input.owner_digest, resource_id, revision],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(CleanupReceipt {
                cleanup: "complete",
                cleanup_receipt_digest: cleanup_published_digest(
                    input.owner_digest,
                    resource_id,
                    resource_rev,
                    input.destruction_receipt_digest,
                ),
            })
        }
        CleanupTarget::Orphan { stage_id } => {
            require_id(stage_id)?;
            let existing = read_orphan(transaction, input.owner_digest, stage_id)?;
            let Some(row) = existing else {
                return Err(StorageError::NotFound);
            };
            if classify(
                &row.state,
                row.key_len,
                row.destruction_receipt_digest.as_deref(),
                row.cleanup.as_deref(),
            ) != "destroyed"
            {
                return Err(StorageError::NotFound);
            }
            if row.destruction_receipt_digest.as_deref() != Some(input.destruction_receipt_digest) {
                return Err(StorageError::ReconciliationRequired);
            }
            transaction
                .execute(
                    "UPDATE resource_orphan_authority SET cleanup = 'complete'
                     WHERE owner_digest = ?1 AND stage_id = ?2",
                    params![input.owner_digest, stage_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(CleanupReceipt {
                cleanup: "complete",
                cleanup_receipt_digest: cleanup_orphan_digest(
                    input.owner_digest,
                    stage_id,
                    input.destruction_receipt_digest,
                ),
            })
        }
    })
}

pub fn inject_inconsistent_published(
    store: &SqliteStore,
    owner_digest: &str,
    resource_id: &str,
    resource_rev: u32,
) -> Result<(), StorageError> {
    require_digest(owner_digest)?;
    require_id(resource_id)?;
    require_rev(resource_rev)?;
    let revision = to_i64(u64::from(resource_rev))?;
    store.immediate(|transaction| {
        let existing = read_published(transaction, owner_digest, resource_id, revision)?;
        if existing.is_none() {
            return Err(StorageError::NotFound);
        }
        let changed = transaction
            .execute(
                "UPDATE resource_content_authority SET state = 'destroyed'
                 WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3",
                params![owner_digest, resource_id, revision],
            )
            .map_err(|_| StorageError::Unavailable)?;
        if changed != 1 {
            return Err(StorageError::Unavailable);
        }
        Ok(())
    })
}

#[cfg(test)]
mod transaction_tests {
    use std::sync::{Arc, Barrier};

    use super::*;
    use crate::{resource_crypto::ResourceAuthorityEnvelopeV1, transaction};

    const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const AUTHORITY: &str =
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const COMMAND: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
    const OTHER_COMMAND: &str =
        "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
    const MANIFEST: &str =
        "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

    fn envelope(byte: u8) -> ResourceAuthorityEnvelopeV1 {
        ResourceAuthorityEnvelopeV1::from_exact_parts([byte; 12], [byte; 48])
    }

    #[test]
    fn orphan_insert_replays_exact_and_rejects_collision_and_legacy() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = transaction::attach(&store, OWNER).expect("attach");
        let first_envelope = envelope(1);
        let first = handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-one",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &first_envelope,
                    },
                )
            })
            .expect("insert");
        assert_eq!(first.revision, 1);
        assert!(!first.replayed);

        let replay_envelope = envelope(1);
        let replay = handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-one",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &replay_envelope,
                    },
                )
            })
            .expect("replay");
        assert!(replay.replayed);

        let conflicting = envelope(2);
        let error = handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-one",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &conflicting,
                    },
                )
            })
            .expect_err("conflict");
        assert_eq!(error, StorageError::IdempotencyConflict);

        put_orphan_authority(
            &store,
            PutOrphanInput {
                owner_digest: OWNER,
                stage_id: "stage-legacy",
                authority_digest: AUTHORITY,
                idempotency_key: "legacy",
                input_fingerprint: COMMAND,
            },
        )
        .expect("legacy occupancy");
        let error = handle
            .write(|session| {
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-legacy",
                    AUTHORITY,
                    COMMAND,
                    |_| Ok(()),
                )
            })
            .expect_err("legacy rejected");
        assert_eq!(error, StorageError::ReconciliationRequired);
    }

    #[test]
    fn promotion_is_atomic_loadable_and_replay_closed() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = transaction::attach(&store, OWNER).expect("attach");
        let authority = envelope(7);
        handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-publish",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &authority,
                    },
                )?;
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-publish",
                    AUTHORITY,
                    COMMAND,
                    |loaded| {
                        assert_eq!(loaded.wrap_nonce(), &[7; 12]);
                        Ok(())
                    },
                )
            })
            .expect("stage");

        let published = handle
            .write(|session| {
                promote_orphan_authority_in_write_session(
                    session,
                    PromoteOrphanAuthorityTxnInput {
                        stage_id: "stage-publish",
                        authority_digest: AUTHORITY,
                        resource_id: "resource-one",
                        resource_revision: 1,
                        manifest_digest: MANIFEST,
                        idempotency_key: "publish-one",
                        input_fingerprint: COMMAND,
                    },
                )
            })
            .expect("promote");
        assert!(!published.replayed);
        handle
            .read(|session| {
                with_active_published_authority_in_read_session(
                    session,
                    "resource-one",
                    1,
                    MANIFEST,
                    |loaded| {
                        assert_eq!(loaded.wrapped_dek(), &[7; 48]);
                        Ok(())
                    },
                )
            })
            .expect("published load");

        let replay = handle
            .write(|session| {
                promote_orphan_authority_in_write_session(
                    session,
                    PromoteOrphanAuthorityTxnInput {
                        stage_id: "stage-publish",
                        authority_digest: AUTHORITY,
                        resource_id: "resource-one",
                        resource_revision: 1,
                        manifest_digest: MANIFEST,
                        idempotency_key: "publish-one",
                        input_fingerprint: COMMAND,
                    },
                )
            })
            .expect("replay");
        assert!(replay.replayed);

        let conflict = handle
            .write(|session| {
                promote_orphan_authority_in_write_session(
                    session,
                    PromoteOrphanAuthorityTxnInput {
                        stage_id: "stage-publish",
                        authority_digest: AUTHORITY,
                        resource_id: "resource-one",
                        resource_revision: 1,
                        manifest_digest: MANIFEST,
                        idempotency_key: "publish-one",
                        input_fingerprint: OTHER_COMMAND,
                    },
                )
            })
            .expect_err("conflict");
        assert_eq!(conflict, StorageError::IdempotencyConflict);
    }

    #[test]
    fn caller_error_rolls_back_insert_and_promotion() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = transaction::attach(&store, OWNER).expect("attach");
        let first = envelope(4);
        let error = handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-rollback-insert",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &first,
                    },
                )?;
                Err::<(), _>(StorageError::Unavailable)
            })
            .expect_err("rollback insert");
        assert_eq!(error, StorageError::Unavailable);
        let second = envelope(4);
        let inserted = handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-rollback-insert",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &second,
                    },
                )
            })
            .expect("fresh insert");
        assert!(!inserted.replayed);

        let error = handle
            .write(|session| {
                promote_orphan_authority_in_write_session(
                    session,
                    PromoteOrphanAuthorityTxnInput {
                        stage_id: "stage-rollback-insert",
                        authority_digest: AUTHORITY,
                        resource_id: "resource-rollback",
                        resource_revision: 1,
                        manifest_digest: MANIFEST,
                        idempotency_key: "publish-rollback",
                        input_fingerprint: COMMAND,
                    },
                )?;
                Err::<(), _>(StorageError::Unavailable)
            })
            .expect_err("rollback promote");
        assert_eq!(error, StorageError::Unavailable);
        handle
            .write(|session| {
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-rollback-insert",
                    AUTHORITY,
                    COMMAND,
                    |_| Ok(()),
                )
            })
            .expect("orphan restored");
        let not_published = handle
            .read(|session| {
                with_active_published_authority_in_read_session(
                    session,
                    "resource-rollback",
                    1,
                    MANIFEST,
                    |_| Ok(()),
                )
            })
            .expect_err("published rolled back");
        assert_eq!(not_published, StorageError::NotFound);
    }

    #[test]
    fn destroyed_production_authority_cannot_be_loaded() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = transaction::attach(&store, OWNER).expect("attach");
        let authority = envelope(8);
        handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-destroyed",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &authority,
                    },
                )
            })
            .expect("insert");
        destroy_orphan_authority(
            &store,
            DestroyOrphanInput {
                owner_digest: OWNER,
                stage_id: "stage-destroyed",
                authority_digest: AUTHORITY,
                purge_guard_digest: MANIFEST,
                command_fingerprint: COMMAND,
            },
        )
        .expect("destroy");
        let error = handle
            .write(|session| {
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-destroyed",
                    AUTHORITY,
                    COMMAND,
                    |_| Ok(()),
                )
            })
            .expect_err("destroyed load");
        assert_eq!(error, StorageError::NotFound);
    }

    #[test]
    fn concurrent_orphan_writers_linearize_without_last_writer_wins() {
        let store = Arc::new(SqliteStore::open_in_memory().expect("store"));
        let barrier = Arc::new(Barrier::new(3));
        let mut workers = Vec::new();
        for byte in [10_u8, 11_u8] {
            let store = Arc::clone(&store);
            let barrier = Arc::clone(&barrier);
            workers.push(std::thread::spawn(move || {
                let handle = transaction::attach(&store, OWNER).expect("attach");
                let authority = envelope(byte);
                barrier.wait();
                let result = handle.write(|session| {
                    insert_orphan_authority_in_write_session(
                        session,
                        InsertOrphanAuthorityTxnInput {
                            stage_id: "stage-concurrent",
                            authority_digest: AUTHORITY,
                            command_fingerprint: if byte == 10 { COMMAND } else { OTHER_COMMAND },
                            envelope: &authority,
                        },
                    )
                });
                (byte, result)
            }));
        }
        barrier.wait();
        let results = workers
            .into_iter()
            .map(|worker| worker.join().expect("worker"))
            .collect::<Vec<_>>();
        assert_eq!(
            results.iter().filter(|(_, result)| result.is_ok()).count(),
            1
        );
        assert_eq!(
            results
                .iter()
                .filter(|(_, result)| matches!(result, Err(StorageError::IdempotencyConflict)))
                .count(),
            1
        );
        let (winner, _) = results
            .iter()
            .find(|(_, result)| result.is_ok())
            .expect("winner");
        let command = if *winner == 10 {
            COMMAND
        } else {
            OTHER_COMMAND
        };
        let handle = transaction::attach(&store, OWNER).expect("attach");
        handle
            .write(|session| {
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-concurrent",
                    AUTHORITY,
                    command,
                    |loaded| {
                        assert_eq!(loaded.wrap_nonce(), &[*winner; 12]);
                        Ok(())
                    },
                )
            })
            .expect("winner retained");
    }

    #[test]
    fn half_state_orphan_and_published_rows_never_load_as_active_or_destroyed() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = transaction::attach(&store, OWNER).expect("attach");
        let orphan_envelope = envelope(12);
        handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-half-orphan",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &orphan_envelope,
                    },
                )
            })
            .expect("orphan");
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE resource_orphan_authority SET state = 'destroyed'
                         WHERE owner_digest = ?1 AND stage_id = 'stage-half-orphan'",
                        params![OWNER],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("half orphan");
        let orphan_error = handle
            .write(|session| {
                with_active_orphan_authority_in_write_session(
                    session,
                    "stage-half-orphan",
                    AUTHORITY,
                    COMMAND,
                    |_| Ok(()),
                )
            })
            .expect_err("half orphan closed");
        assert_eq!(orphan_error, StorageError::ReconciliationRequired);

        let published_envelope = envelope(13);
        handle
            .write(|session| {
                insert_orphan_authority_in_write_session(
                    session,
                    InsertOrphanAuthorityTxnInput {
                        stage_id: "stage-half-published",
                        authority_digest: AUTHORITY,
                        command_fingerprint: COMMAND,
                        envelope: &published_envelope,
                    },
                )?;
                promote_orphan_authority_in_write_session(
                    session,
                    PromoteOrphanAuthorityTxnInput {
                        stage_id: "stage-half-published",
                        authority_digest: AUTHORITY,
                        resource_id: "resource-half-published",
                        resource_revision: 1,
                        manifest_digest: MANIFEST,
                        idempotency_key: "publish-half",
                        input_fingerprint: COMMAND,
                    },
                )?;
                Ok(())
            })
            .expect("published");
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE resource_content_authority
                         SET destruction_receipt_digest = ?1, cleanup = 'pending'
                         WHERE owner_digest = ?2 AND resource_id = 'resource-half-published'
                           AND resource_rev = 1",
                        params![MANIFEST, OWNER],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("half published");
        let published_error = handle
            .read(|session| {
                with_active_published_authority_in_read_session(
                    session,
                    "resource-half-published",
                    1,
                    MANIFEST,
                    |_| Ok(()),
                )
            })
            .expect_err("half published closed");
        assert_eq!(published_error, StorageError::ReconciliationRequired);
    }
}
