//! Production SQLite owner for ITEM-04 ResultResource staging, publication,
//! listing and verified reads. Cryptography is delegated to the storage-owned
//! `ResourceCryptoAuthority`; this module never knows about Host or Keychain.

use std::collections::BTreeSet;

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::{
    SqliteStore, StorageError,
    resource_content_authority::{
        InsertOrphanAuthorityTxnInput, PromoteOrphanAuthorityTxnInput,
        insert_orphan_authority_in_write_session, promote_orphan_authority_in_write_session,
        with_active_orphan_authority_in_write_session,
        with_active_published_authority_in_read_session,
    },
    resource_crypto::{
        RESOURCE_CRYPTO_CODEC_VERSION_V1, ResourceAuthorityBinding, ResourceChunkBinding,
        ResourceCryptoAuthority, ResourceCryptoError, ResourceCursorLast, ResourceCursorMacInput,
        ResourceCursorMacV1, ResourceSealedChunkV1,
    },
    resource_reference::{
        PublishedHeadReadRelation, PublishedHeadTxnInput, RetentionDto,
        put_published_head_in_write_session, verify_published_head_in_read_session,
    },
    sqlite::{MutationClock, assert_mutation_clock, to_i64, to_u64},
    transaction::{StorageReadSession, StorageTransactionHandle, StorageWriteSession},
};

pub const ITEM04_RESULT_RESOURCE_MAX_BYTES: u64 = 67_108_864;
pub const ITEM04_RESULT_RESOURCE_MAX_OPEN_STAGES: u32 = 256;
pub const ITEM04_RESULT_RESOURCE_CHUNK_BYTES: usize = 262_144;
const INDEX_ENTRIES_PER_PAGE: usize = 512;
const MAX_LIST_LIMIT: u32 = 200;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
const MAX_LINEAGE: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExactRefV1 {
    pub kind: String,
    pub id: String,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcceptedClockV1 {
    pub wall_time_ms: u64,
    pub monotonic_ms: u64,
    pub clock_fingerprint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum ResultResourceRetentionV1 {
    Session,
    Until {
        #[serde(rename = "expiresAtMs")]
        expires_at_ms: u64,
    },
    Pinned,
}

impl ResultResourceRetentionV1 {
    fn kind(&self) -> &'static str {
        match self {
            Self::Session => "session",
            Self::Until { .. } => "until",
            Self::Pinned => "pinned",
        }
    }

    fn to_reference(&self) -> RetentionDto {
        match self {
            Self::Session => RetentionDto::Session,
            Self::Until { expires_at_ms } => RetentionDto::Until {
                expires_at_ms: *expires_at_ms,
            },
            Self::Pinned => RetentionDto::Pinned,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BeginStageInput {
    pub idempotency_key: String,
    pub command_fingerprint: String,
    pub resource_id: String,
    pub session_ref: ExactRefV1,
    pub expected_head_revision: u32,
    pub max_bytes: u64,
    pub clock_reading: AcceptedClockV1,
    pub session_fence_digest: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub attempt_fence_digest: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppendChunkInput {
    pub stage_ref: String,
    pub command_fingerprint: String,
    pub chunk_index: u32,
    pub expected_durable_bytes: u64,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinalizeIndexInput {
    pub stage_ref: String,
    pub command_fingerprint: String,
    pub chunk_count: u32,
    pub byte_length: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublishInput {
    pub stage_ref: String,
    pub idempotency_key: String,
    pub command_fingerprint: String,
    pub expected_head_revision: u32,
    pub expected_byte_length: u64,
    pub expected_content_digest: String,
    pub manifest: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InspectWriteInput {
    pub idempotency_key: String,
    pub command_fingerprint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListPublishedInput {
    pub session_ref: ExactRefV1,
    #[serde(default)]
    pub kinds: Option<Vec<String>>,
    #[serde(default)]
    pub retention_kinds: Option<Vec<String>>,
    pub limit: u32,
    #[serde(default)]
    pub cursor: Option<String>,
    pub snapshot_wall_time_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadChunkInput {
    pub manifest: Value,
    pub offset: u64,
    pub length: u32,
    pub response_chunk_index: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreCapabilities {
    pub schema_version: u8,
    pub max_resource_bytes: u64,
    pub max_open_stages: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeginStageReceipt {
    pub stage_ref: String,
    pub next_chunk_index: u32,
    pub accepted_clock: AcceptedClockV1,
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppendChunkReceipt {
    pub chunk_index: u32,
    pub chunk_digest: String,
    pub durable_bytes: u64,
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FinalizeIndexReceipt {
    pub chunk_index_root_digest: String,
    pub content_digest: String,
    pub index_page_count: u32,
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishReceipt {
    pub manifest: Value,
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WriteInspection {
    Absent,
    Staging {
        command_fingerprint: String,
        stage_ref: String,
        next_chunk_index: u32,
        durable_bytes: u64,
        accepted_clock: AcceptedClockV1,
    },
    Published {
        command_fingerprint: String,
        manifest: Value,
        replayed: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPublishedReceipt {
    pub manifests: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadChunkReceipt {
    pub chunk_index: u32,
    pub absolute_offset: u64,
    pub bytes: Vec<u8>,
    pub chunk_digest: String,
    pub chunk_index_root_digest: String,
}

#[derive(Clone)]
struct StageRow {
    stage_id: String,
    idempotency_key: String,
    command_fingerprint: String,
    authority_digest: String,
    resource_id: String,
    target_revision: u32,
    session_id: String,
    session_revision: u32,
    expected_head_revision: u32,
    max_bytes: u64,
    clock: AcceptedClockV1,
    session_fence_digest: String,
    attempt_fence_digest: Option<String>,
    next_chunk_index: u32,
    durable_bytes: u64,
    finalized: bool,
    chunk_count: Option<u32>,
    byte_length: Option<u64>,
    chunk_index_root_digest: Option<String>,
    content_digest: Option<String>,
    index_page_count: Option<u32>,
}

struct ManifestFacts {
    resource_id: String,
    resource_revision: u32,
    session_id: String,
    session_revision: u32,
    kind: String,
    byte_length: u64,
    chunk_count: u32,
    content_digest: String,
    chunk_index_root_digest: String,
    retention: ResultResourceRetentionV1,
    created_at_ms: u64,
    updated_at_ms: u64,
    session_fence_digest: String,
    attempt_fence_digest: Option<String>,
    manifest_digest: Option<String>,
}

struct ManifestRow {
    manifest: Value,
    stage_id: String,
    authority_digest: String,
    command_fingerprint: String,
    session_id: String,
    session_revision: u32,
    kind: String,
    byte_length: u64,
    chunk_count: u32,
    content_digest: String,
    chunk_index_root_digest: String,
    manifest_digest: String,
    created_at_ms: u64,
    publish_ordinal: u64,
}

struct ControlFacts {
    value: Value,
    retention: ResultResourceRetentionV1,
    state: String,
}

enum PublishedRelation {
    Available {
        manifest: Value,
        facts: ManifestFacts,
        control: ControlFacts,
        stage: StageRow,
        publish_ordinal: u64,
    },
    Unavailable {
        manifest: Value,
        control: ControlFacts,
    },
}

enum PublishAttempt {
    Committed(PublishReceipt),
    InspectReplay,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Item04ResultResourceFailpoint {
    PublishAfterManifest,
    PublishAfterRetention,
    PublishAfterHead,
    PublishAfterAuthority,
    PublishAfterCommand,
}

thread_local! {
    static FAILPOINT: std::cell::Cell<Option<Item04ResultResourceFailpoint>> = const { std::cell::Cell::new(None) };
}

pub fn set_test_failpoint(point: Option<Item04ResultResourceFailpoint>) {
    FAILPOINT.with(|cell| cell.set(point));
}

fn fail(point: Item04ResultResourceFailpoint) -> Result<(), StorageError> {
    if FAILPOINT.with(|cell| cell.get()) == Some(point) {
        return Err(StorageError::Unavailable);
    }
    Ok(())
}

pub struct Item04ResultResourceStorage<'store, 'crypto> {
    store: &'store SqliteStore,
    handle: &'store StorageTransactionHandle<'store>,
    crypto: &'crypto dyn ResourceCryptoAuthority,
    owner_digest: String,
}

impl std::fmt::Debug for Item04ResultResourceStorage<'_, '_> {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Item04ResultResourceStorage")
            .finish_non_exhaustive()
    }
}

pub fn attach<'store, 'crypto>(
    store: &'store SqliteStore,
    handle: &'store StorageTransactionHandle<'store>,
    crypto: &'crypto dyn ResourceCryptoAuthority,
) -> Result<Item04ResultResourceStorage<'store, 'crypto>, StorageError> {
    store.attest_item04_result_resource_shape()?;
    let owner_digest = handle.owner_digest();
    Ok(Item04ResultResourceStorage {
        store,
        handle,
        crypto,
        owner_digest: owner_digest.to_owned(),
    })
}

impl Item04ResultResourceStorage<'_, '_> {
    pub fn capabilities(&self) -> Result<StoreCapabilities, StorageError> {
        self.assert_schema()?;
        Ok(StoreCapabilities {
            schema_version: 1,
            max_resource_bytes: ITEM04_RESULT_RESOURCE_MAX_BYTES,
            max_open_stages: ITEM04_RESULT_RESOURCE_MAX_OPEN_STAGES,
        })
    }

    pub fn inspect_write(
        &self,
        input: &InspectWriteInput,
    ) -> Result<WriteInspection, StorageError> {
        require_id(&input.idempotency_key)?;
        require_digest(&input.command_fingerprint)?;
        self.handle
            .read(|session| inspect_write_in_read_session(session, input))
    }

    pub fn begin_stage(&self, input: &BeginStageInput) -> Result<BeginStageReceipt, StorageError> {
        validate_begin(input)?;
        let stage_id = stage_id(&self.owner_digest, &input.idempotency_key);
        let authority_digest = authority_digest(&self.owner_digest, &stage_id, input);
        let target_revision = input
            .expected_head_revision
            .checked_add(1)
            .ok_or(StorageError::OptionsInvalid)?;
        self.handle.write(|session| {
            if let Some(existing) = read_command(session, &input.idempotency_key)? {
                if existing.0 != input.command_fingerprint {
                    return Err(StorageError::IdempotencyConflict);
                }
                if existing.1 == "published" {
                    return Err(StorageError::Unavailable);
                }
                let row = read_stage(session, &existing.2)?.ok_or(StorageError::ReconciliationRequired)?;
                validate_stage_replay(&row, input, &stage_id, &authority_digest, target_revision)?;
                return Ok(BeginStageReceipt {
                    stage_ref: row.stage_id,
                    next_chunk_index: 0,
                    accepted_clock: row.clock,
                    replayed: true,
                });
            }
            let open: i64 = session
                .transaction()
                .query_row(
                    "SELECT COUNT(*) FROM item04_resource_write_commands WHERE owner_digest = ?1 AND state = 'staging'",
                    [session.owner_digest()],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)?;
            if open >= i64::from(ITEM04_RESULT_RESOURCE_MAX_OPEN_STAGES) {
                return Err(StorageError::Unavailable);
            }
            let clock = MutationClock {
                wall_time_ms: input.clock_reading.wall_time_ms,
                monotonic_ms: input.clock_reading.monotonic_ms,
                fingerprint: &input.clock_reading.clock_fingerprint,
            };
            assert_mutation_clock(session.transaction(), session.owner_digest(), clock)?;
            let binding = ResourceAuthorityBinding {
                owner_digest: session.owner_digest(),
                authority_digest: &authority_digest,
                stage_id: &stage_id,
                target_resource_id: &input.resource_id,
                target_revision,
                command_fingerprint: &input.command_fingerprint,
                codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
            };
            let envelope = self
                .crypto
                .create_authority(&binding)
                .map_err(map_crypto_create)?;
            insert_orphan_authority_in_write_session(
                session,
                InsertOrphanAuthorityTxnInput {
                    stage_id: &stage_id,
                    authority_digest: &authority_digest,
                    command_fingerprint: &input.command_fingerprint,
                    envelope: &envelope,
                },
            )?;
            session
                .transaction()
                .execute(
                    "INSERT INTO item04_resource_stages (
                       owner_digest, stage_id, idempotency_key, command_fingerprint,
                       authority_digest, resource_id, target_revision, session_id,
                       session_revision, expected_head_revision, max_bytes, wall_time_ms,
                       monotonic_ms, clock_fingerprint, session_fence_digest,
                       attempt_fence_digest, next_chunk_index, durable_bytes, finalized
                     ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,0,0,0)",
                    params![
                        session.owner_digest(), stage_id, input.idempotency_key,
                        input.command_fingerprint, authority_digest, input.resource_id,
                        to_i64(u64::from(target_revision))?, input.session_ref.id,
                        to_i64(u64::from(input.session_ref.revision))?,
                        to_i64(u64::from(input.expected_head_revision))?,
                        to_i64(input.max_bytes)?, to_i64(input.clock_reading.wall_time_ms)?,
                        to_i64(input.clock_reading.monotonic_ms)?, input.clock_reading.clock_fingerprint,
                        input.session_fence_digest, input.attempt_fence_digest,
                    ],
                )
                .map_err(|_| StorageError::Unavailable)?;
            session
                .transaction()
                .execute(
                    "INSERT INTO item04_resource_write_commands (
                       owner_digest,idempotency_key,command_fingerprint,state,stage_id
                     ) VALUES (?1,?2,?3,'staging',?4)",
                    params![session.owner_digest(), input.idempotency_key, input.command_fingerprint, stage_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(BeginStageReceipt {
                stage_ref: stage_id,
                next_chunk_index: 0,
                accepted_clock: input.clock_reading.clone(),
                replayed: false,
            })
        })
    }

    pub fn append_chunk(
        &self,
        input: &AppendChunkInput,
    ) -> Result<AppendChunkReceipt, StorageError> {
        require_id(&input.stage_ref)?;
        require_digest(&input.command_fingerprint)?;
        if input.bytes.is_empty() || input.bytes.len() > ITEM04_RESULT_RESOURCE_CHUNK_BYTES {
            return Err(StorageError::OptionsInvalid);
        }
        self.handle.write(|session| {
            let row = read_stage(session, &input.stage_ref)?.ok_or(StorageError::NotFound)?;
            if row.command_fingerprint != input.command_fingerprint || row.finalized {
                return Err(StorageError::IdempotencyConflict);
            }
            if input.chunk_index < row.next_chunk_index {
                return replay_chunk(session, self.crypto, &row, input);
            }
            if input.chunk_index != row.next_chunk_index
                || input.expected_durable_bytes != row.durable_bytes
            {
                return Err(StorageError::SequenceConflict);
            }
            let next_bytes = row
                .durable_bytes
                .checked_add(input.bytes.len() as u64)
                .ok_or(StorageError::OptionsInvalid)?;
            if next_bytes > row.max_bytes || next_bytes > ITEM04_RESULT_RESOURCE_MAX_BYTES {
                return Err(StorageError::Unavailable);
            }
            let digest = chunk_digest(input.chunk_index, &input.bytes);
            let binding = authority_binding(session.owner_digest(), &row);
            with_active_orphan_authority_in_write_session(
                session,
                &row.stage_id,
                &row.authority_digest,
                &row.command_fingerprint,
                |envelope| {
                    let sealed = self.crypto.seal_chunk(
                        &binding,
                        envelope,
                        ResourceChunkBinding {
                            chunk_index: input.chunk_index,
                            plaintext_length: input.bytes.len() as u32,
                            codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
                        },
                        &input.bytes,
                    ).map_err(map_crypto_write)?;
                    let (nonce, ciphertext) = sealed.into_zeroizing_parts();
                    session.transaction().execute(
                        "INSERT INTO item04_resource_chunks (
                           owner_digest,stage_id,chunk_index,plaintext_length,chunk_digest,nonce,ciphertext
                         ) VALUES (?1,?2,?3,?4,?5,?6,?7)",
                        params![session.owner_digest(), row.stage_id, to_i64(u64::from(input.chunk_index))?,
                            to_i64(input.bytes.len() as u64)?, digest, nonce.as_slice(), ciphertext.as_slice()],
                    ).map_err(|_| StorageError::Unavailable)?;
                    Ok(())
                },
            )?;
            let updated = session.transaction().execute(
                "UPDATE item04_resource_stages SET next_chunk_index=?3,durable_bytes=?4
                 WHERE owner_digest=?1 AND stage_id=?2 AND next_chunk_index=?5 AND durable_bytes=?6 AND finalized=0",
                params![session.owner_digest(), row.stage_id, to_i64(u64::from(input.chunk_index + 1))?,
                    to_i64(next_bytes)?, to_i64(u64::from(input.chunk_index))?, to_i64(input.expected_durable_bytes)?],
            ).map_err(|_| StorageError::Unavailable)?;
            if updated != 1 { return Err(StorageError::SequenceConflict); }
            Ok(AppendChunkReceipt { chunk_index: input.chunk_index, chunk_digest: digest, durable_bytes: next_bytes, replayed: false })
        })
    }

    pub fn finalize_index(
        &self,
        input: &FinalizeIndexInput,
    ) -> Result<FinalizeIndexReceipt, StorageError> {
        require_id(&input.stage_ref)?;
        require_digest(&input.command_fingerprint)?;
        self.handle.write(|session| {
            let row = read_stage(session, &input.stage_ref)?.ok_or(StorageError::NotFound)?;
            if row.command_fingerprint != input.command_fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            if row.next_chunk_index != input.chunk_count || row.durable_bytes != input.byte_length {
                return Err(StorageError::SequenceConflict);
            }
            if row.finalized {
                return finalized_receipt(&row, input, true);
            }
            let chunks = read_chunks(session.transaction(), session.owner_digest(), &row.stage_id)?;
            if chunks.len() != input.chunk_count as usize {
                return Err(StorageError::ReconciliationRequired);
            }
            let binding = authority_binding(session.owner_digest(), &row);
            let mut content = Sha256::new();
            let mut digests = Vec::with_capacity(chunks.len());
            with_active_orphan_authority_in_write_session(
                session,
                &row.stage_id,
                &row.authority_digest,
                &row.command_fingerprint,
                |envelope| {
                    for chunk in &chunks {
                        let sealed = sealed_chunk(chunk)?;
                        let opened = self
                            .crypto
                            .open_chunk(
                                &binding,
                                envelope,
                                ResourceChunkBinding {
                                    chunk_index: chunk.index,
                                    plaintext_length: chunk.plaintext_length,
                                    codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
                                },
                                &sealed,
                            )
                            .map_err(map_crypto_read)?;
                        let expected = chunk_digest(chunk.index, opened.as_bytes());
                        if expected != chunk.digest {
                            return Err(StorageError::ReconciliationRequired);
                        }
                        content.update(opened.as_bytes());
                        digests.push(expected);
                    }
                    Ok(())
                },
            )?;
            let content_digest = format!("sha256:{:x}", content.finalize());
            let root = index_root(&digests);
            let pages = write_index_pages(session, &row.stage_id, &digests)?;
            session
                .transaction()
                .execute(
                    "UPDATE item04_resource_stages SET finalized=1,chunk_count=?3,byte_length=?4,
                   chunk_index_root_digest=?5,content_digest=?6,index_page_count=?7
                 WHERE owner_digest=?1 AND stage_id=?2 AND finalized=0",
                    params![
                        session.owner_digest(),
                        row.stage_id,
                        to_i64(u64::from(input.chunk_count))?,
                        to_i64(input.byte_length)?,
                        root,
                        content_digest,
                        to_i64(u64::from(pages))?
                    ],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(FinalizeIndexReceipt {
                chunk_index_root_digest: root,
                content_digest,
                index_page_count: pages,
                replayed: false,
            })
        })
    }

    pub fn publish(&self, input: &PublishInput) -> Result<PublishReceipt, StorageError> {
        require_id(&input.stage_ref)?;
        require_id(&input.idempotency_key)?;
        require_digest(&input.command_fingerprint)?;
        require_digest(&input.expected_content_digest)?;
        let (manifest, facts) = validate_manifest_without_digest(&input.manifest)?;
        let published_digest = manifest_digest(&manifest)?;
        let mut published_manifest = manifest.clone();
        published_manifest
            .as_object_mut()
            .ok_or(StorageError::OptionsInvalid)?
            .insert(
                "manifestDigest".to_owned(),
                Value::String(published_digest.clone()),
            );
        let manifest_json = canonical_json(&published_manifest)?;
        let attempt = self.handle.write(|session| {
            if let Some((fingerprint, state, stage_id)) =
                read_command(session, &input.idempotency_key)?
            {
                if fingerprint != input.command_fingerprint || stage_id != input.stage_ref {
                    return Err(StorageError::IdempotencyConflict);
                }
                if state == "published" {
                    return Ok(PublishAttempt::InspectReplay);
                }
                if state != "staging" {
                    return Err(StorageError::ReconciliationRequired);
                }
            }
            let row = read_stage(session, &input.stage_ref)?.ok_or(StorageError::NotFound)?;
            validate_publish_relation(&row, input, &facts)?;
            if manifest_digest(&manifest)? != published_digest {
                return Err(StorageError::ReconciliationRequired);
            }
            let clock = MutationClock { wall_time_ms: row.clock.wall_time_ms, monotonic_ms: row.clock.monotonic_ms, fingerprint: &row.clock.clock_fingerprint };
            let head = put_published_head_in_write_session(session, PublishedHeadTxnInput {
                resource_id: &facts.resource_id,
                resource_revision: facts.resource_revision,
                session_kind: "session",
                session_id: &facts.session_id,
                session_revision: facts.session_revision,
                manifest_digest: &published_digest,
                retention: facts.retention.to_reference(),
                expected_revision: input.expected_head_revision,
                idempotency_key: &input.idempotency_key,
                fingerprint: &input.command_fingerprint,
                clock,
            })?;
            if head.replayed || head.revision != facts.resource_revision {
                return Err(StorageError::ReconciliationRequired);
            }
            let ordinal = next_publish_ordinal(session)?;
            session.transaction().execute(
                "INSERT INTO item04_resource_manifests (
                  owner_digest,resource_id,resource_revision,stage_id,authority_digest,command_fingerprint,
                  session_id,session_revision,kind,byte_length,chunk_count,content_digest,
                  chunk_index_root_digest,manifest_digest,manifest_json,created_at_ms,publish_ordinal
                 ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![session.owner_digest(), facts.resource_id, to_i64(u64::from(facts.resource_revision))?,
                    row.stage_id, row.authority_digest, row.command_fingerprint, facts.session_id,
                    to_i64(u64::from(facts.session_revision))?, facts.kind, to_i64(facts.byte_length)?,
                    to_i64(u64::from(facts.chunk_count))?, facts.content_digest, facts.chunk_index_root_digest,
                    published_digest, manifest_json, to_i64(facts.created_at_ms)?, to_i64(ordinal)?],
            ).map_err(|_| StorageError::Unavailable)?;
            fail(Item04ResultResourceFailpoint::PublishAfterManifest)?;
            let control = control_json(&published_manifest, &facts, &published_digest)?;
            session.transaction().execute(
                "INSERT INTO item04_resource_retention (
                  owner_digest,resource_id,resource_revision,manifest_digest,retention_revision,
                  retention_kind,state,updated_at_ms,control_json
                 ) VALUES (?1,?2,?3,?4,1,?5,'available',?6,?7)",
                params![session.owner_digest(), facts.resource_id, to_i64(u64::from(facts.resource_revision))?,
                    published_digest, facts.retention.kind(), to_i64(facts.updated_at_ms)?,
                    canonical_json(&control)?],
            ).map_err(|_| StorageError::Unavailable)?;
            fail(Item04ResultResourceFailpoint::PublishAfterRetention)?;
            fail(Item04ResultResourceFailpoint::PublishAfterHead)?;
            promote_orphan_authority_in_write_session(session, PromoteOrphanAuthorityTxnInput {
                stage_id: &row.stage_id,
                authority_digest: &row.authority_digest,
                resource_id: &facts.resource_id,
                resource_revision: facts.resource_revision,
                manifest_digest: &published_digest,
                idempotency_key: &input.idempotency_key,
                input_fingerprint: &input.command_fingerprint,
            })?;
            fail(Item04ResultResourceFailpoint::PublishAfterAuthority)?;
            let changed = session.transaction().execute(
                "UPDATE item04_resource_write_commands SET state='published',resource_id=?3,
                   resource_revision=?4,manifest_digest=?5
                 WHERE owner_digest=?1 AND idempotency_key=?2 AND command_fingerprint=?6
                   AND state='staging' AND stage_id=?7",
                params![session.owner_digest(), input.idempotency_key, facts.resource_id,
                    to_i64(u64::from(facts.resource_revision))?, published_digest,
                    input.command_fingerprint, row.stage_id],
            ).map_err(|_| StorageError::Unavailable)?;
            if changed != 1 { return Err(StorageError::ReconciliationRequired); }
            fail(Item04ResultResourceFailpoint::PublishAfterCommand)?;
            commit_publish_ordinal(session, ordinal)?;
            Ok(PublishAttempt::Committed(PublishReceipt {
                manifest: published_manifest.clone(),
                replayed: false,
            }))
        })?;
        match attempt {
            PublishAttempt::Committed(receipt) => Ok(receipt),
            PublishAttempt::InspectReplay => {
                match self.inspect_write(&InspectWriteInput {
                    idempotency_key: input.idempotency_key.clone(),
                    command_fingerprint: input.command_fingerprint.clone(),
                })? {
                    WriteInspection::Published {
                        command_fingerprint,
                        manifest,
                        ..
                    } if command_fingerprint == input.command_fingerprint
                        && manifest == published_manifest =>
                    {
                        Ok(PublishReceipt {
                            manifest,
                            replayed: true,
                        })
                    }
                    WriteInspection::Published { .. } => Err(StorageError::IdempotencyConflict),
                    _ => Err(StorageError::ReconciliationRequired),
                }
            }
        }
    }

    pub fn get_published(&self, reference: &ExactRefV1) -> Result<Option<Value>, StorageError> {
        validate_ref(reference, "result-resource", false)?;
        self.handle.read(
            |session| match read_published_relation(session, reference, None)? {
                None => Ok(None),
                Some(PublishedRelation::Available { manifest, .. }) => Ok(Some(manifest)),
                Some(PublishedRelation::Unavailable { manifest, control }) => {
                    let _ = manifest;
                    if control.state == "purged" {
                        Ok(None)
                    } else {
                        Err(StorageError::Unavailable)
                    }
                }
            },
        )
    }

    pub fn get_control(&self, reference: &ExactRefV1) -> Result<Option<Value>, StorageError> {
        validate_ref(reference, "result-resource", false)?;
        self.handle.read(|session| {
            Ok(match read_published_relation(session, reference, None)? {
                None => None,
                Some(PublishedRelation::Available { control, .. })
                | Some(PublishedRelation::Unavailable { control, .. }) => Some(control.value),
            })
        })
    }

    pub fn list_published(
        &self,
        input: &ListPublishedInput,
    ) -> Result<ListPublishedReceipt, StorageError> {
        validate_list(input)?;
        self.handle
            .read(|session| list_in_session(session, self.crypto, input))
    }

    pub fn read_chunk(&self, input: &ReadChunkInput) -> Result<ReadChunkReceipt, StorageError> {
        if input.length == 0 || input.length as usize > ITEM04_RESULT_RESOURCE_CHUNK_BYTES {
            return Err(StorageError::OptionsInvalid);
        }
        let (_, facts) = validate_published_manifest(&input.manifest)?;
        let end = input
            .offset
            .checked_add(u64::from(input.length))
            .ok_or(StorageError::OptionsInvalid)?;
        if end > facts.byte_length {
            return Err(StorageError::OptionsInvalid);
        }
        self.handle
            .read(|session| read_verified_chunk(session, self.crypto, input, &facts))
    }

    fn assert_schema(&self) -> Result<(), StorageError> {
        self.store.attest_item04_result_resource_shape()
    }
}

fn validate_begin(input: &BeginStageInput) -> Result<(), StorageError> {
    require_id(&input.idempotency_key)?;
    require_digest(&input.command_fingerprint)?;
    require_id(&input.resource_id)?;
    validate_ref(&input.session_ref, "session", false)?;
    if input.expected_head_revision >= i32::MAX as u32
        || input.max_bytes == 0
        || input.max_bytes > ITEM04_RESULT_RESOURCE_MAX_BYTES
        || input.clock_reading.wall_time_ms > MAX_SAFE_INTEGER
        || input.clock_reading.monotonic_ms > MAX_SAFE_INTEGER
    {
        return Err(StorageError::OptionsInvalid);
    }
    require_id(&input.clock_reading.clock_fingerprint)?;
    require_digest(&input.session_fence_digest)?;
    if let Some(value) = &input.attempt_fence_digest {
        require_digest(value)?;
    }
    Ok(())
}

fn validate_stage_replay(
    row: &StageRow,
    input: &BeginStageInput,
    stage_id: &str,
    authority_digest: &str,
    target_revision: u32,
) -> Result<(), StorageError> {
    if row.stage_id != stage_id
        || row.idempotency_key != input.idempotency_key
        || row.command_fingerprint != input.command_fingerprint
        || row.authority_digest != authority_digest
        || row.resource_id != input.resource_id
        || row.target_revision != target_revision
        || row.session_id != input.session_ref.id
        || row.session_revision != input.session_ref.revision
        || row.expected_head_revision != input.expected_head_revision
        || row.max_bytes != input.max_bytes
        || row.clock != input.clock_reading
        || row.session_fence_digest != input.session_fence_digest
        || row.attempt_fence_digest != input.attempt_fence_digest
    {
        return Err(StorageError::IdempotencyConflict);
    }
    Ok(())
}

fn validate_publish_relation(
    row: &StageRow,
    input: &PublishInput,
    facts: &ManifestFacts,
) -> Result<(), StorageError> {
    if row.stage_id != input.stage_ref
        || row.idempotency_key != input.idempotency_key
        || row.command_fingerprint != input.command_fingerprint
        || !row.finalized
        || row.expected_head_revision != input.expected_head_revision
        || row.byte_length != Some(input.expected_byte_length)
        || row.content_digest.as_deref() != Some(&input.expected_content_digest)
        || row.resource_id != facts.resource_id
        || row.target_revision != facts.resource_revision
        || row.session_id != facts.session_id
        || row.session_revision != facts.session_revision
        || row.byte_length != Some(facts.byte_length)
        || row.chunk_count != Some(facts.chunk_count)
        || row.content_digest.as_deref() != Some(&facts.content_digest)
        || row.chunk_index_root_digest.as_deref() != Some(&facts.chunk_index_root_digest)
        || row.clock.wall_time_ms != facts.created_at_ms
        || facts.created_at_ms != facts.updated_at_ms
        || row.session_fence_digest != facts.session_fence_digest
        || row.attempt_fence_digest != facts.attempt_fence_digest
    {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok(())
}

fn stage_id(owner: &str, idempotency_key: &str) -> String {
    let digest = sha256_digest(
        format!("prologue.result-resource.stage.v1\0{owner}\0{idempotency_key}").as_bytes(),
    );
    format!("stage:{}", &digest[7..])
}

fn authority_digest(owner: &str, stage_id: &str, input: &BeginStageInput) -> String {
    sha256_digest(
        format!(
            "prologue.result-resource.authority.v1\0{owner}\0{stage_id}\0{}\0{}",
            input.resource_id, input.command_fingerprint
        )
        .as_bytes(),
    )
}

fn authority_binding<'a>(owner_digest: &'a str, row: &'a StageRow) -> ResourceAuthorityBinding<'a> {
    ResourceAuthorityBinding {
        owner_digest,
        authority_digest: &row.authority_digest,
        stage_id: &row.stage_id,
        target_resource_id: &row.resource_id,
        target_revision: row.target_revision,
        command_fingerprint: &row.command_fingerprint,
        codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
    }
}

fn chunk_digest(index: u32, bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(b"prologue.resource.chunk.v1\0");
    digest.update(u64::from(index).to_be_bytes());
    digest.update(bytes);
    format!("sha256:{:x}", digest.finalize())
}

fn index_root(digests: &[String]) -> String {
    sha256_digest(format!("prologue.resource.index.v1:{}", digests.join(":")).as_bytes())
}

fn canonical_json(value: &Value) -> Result<String, StorageError> {
    serde_json::to_string(value).map_err(|_| StorageError::OptionsInvalid)
}

fn manifest_digest(value: &Value) -> Result<String, StorageError> {
    let canonical = canonical_json(value)?;
    if canonical.len() > 65_536 {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(sha256_digest(
        format!("prologue.resource.manifest.v1\0{canonical}").as_bytes(),
    ))
}

fn validate_manifest_without_digest(value: &Value) -> Result<(Value, ManifestFacts), StorageError> {
    let facts = manifest_facts(value, false)?;
    Ok((value.clone(), facts))
}

fn validate_published_manifest(value: &Value) -> Result<(Value, ManifestFacts), StorageError> {
    let facts = manifest_facts(value, true)?;
    let object = value.as_object().ok_or(StorageError::OptionsInvalid)?;
    let mut without = object.clone();
    without.remove("manifestDigest");
    let expected = manifest_digest(&Value::Object(without))?;
    if facts.manifest_digest.as_deref() != Some(expected.as_str()) {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok((value.clone(), facts))
}

fn manifest_facts(value: &Value, published: bool) -> Result<ManifestFacts, StorageError> {
    let object = value.as_object().ok_or(StorageError::OptionsInvalid)?;
    let required = [
        "schemaVersion",
        "ref",
        "sessionRef",
        "kind",
        "mediaType",
        "byteLength",
        "contentDigest",
        "chunkSize",
        "chunkCount",
        "chunkIndexRootDigest",
        "lineage",
        "retention",
        "createdAtMs",
        "updatedAtMs",
        "sessionFenceDigest",
    ];
    let optional = [
        "producedByAttemptRef",
        "attemptFenceDigest",
        "manifestDigest",
    ];
    let expected = required.len()
        + usize::from(object.contains_key("producedByAttemptRef"))
        + usize::from(object.contains_key("attemptFenceDigest"))
        + usize::from(object.contains_key("manifestDigest"));
    if object.len() != expected
        || object
            .keys()
            .any(|key| !required.contains(&key.as_str()) && !optional.contains(&key.as_str()))
        || required.iter().any(|key| !object.contains_key(*key))
        || object.get("schemaVersion") != Some(&Value::from(1))
        || object.get("chunkSize") != Some(&Value::from(ITEM04_RESULT_RESOURCE_CHUNK_BYTES as u64))
        || object.contains_key("manifestDigest") != published
    {
        return Err(StorageError::OptionsInvalid);
    }
    let reference = parse_ref(object.get("ref"), "result-resource", false)?;
    let session = parse_ref(object.get("sessionRef"), "session", false)?;
    let kind = object
        .get("kind")
        .and_then(Value::as_str)
        .ok_or(StorageError::OptionsInvalid)?;
    if !["text", "binary", "json", "multimodal", "evidence"].contains(&kind) {
        return Err(StorageError::OptionsInvalid);
    }
    let media = object
        .get("mediaType")
        .and_then(Value::as_str)
        .ok_or(StorageError::OptionsInvalid)?;
    if media.is_empty() || media.len() > 256 || !media.is_ascii() || !media.contains('/') {
        return Err(StorageError::OptionsInvalid);
    }
    let byte_length = safe_u64(object.get("byteLength"))?;
    let chunk_count = safe_u32(object.get("chunkCount"))?;
    let expected_chunks = if byte_length == 0 {
        0
    } else {
        ((byte_length - 1) / ITEM04_RESULT_RESOURCE_CHUNK_BYTES as u64 + 1) as u32
    };
    if chunk_count != expected_chunks || byte_length > ITEM04_RESULT_RESOURCE_MAX_BYTES {
        return Err(StorageError::OptionsInvalid);
    }
    let content_digest = value_digest(object.get("contentDigest"))?;
    let root = value_digest(object.get("chunkIndexRootDigest"))?;
    let lineage = object
        .get("lineage")
        .and_then(Value::as_array)
        .ok_or(StorageError::OptionsInvalid)?;
    if lineage.len() > MAX_LINEAGE {
        return Err(StorageError::OptionsInvalid);
    }
    for item in lineage {
        parse_ref(Some(item), "result-resource", false)?;
    }
    let retention: ResultResourceRetentionV1 = serde_json::from_value(
        object
            .get("retention")
            .cloned()
            .ok_or(StorageError::OptionsInvalid)?,
    )
    .map_err(|_| StorageError::OptionsInvalid)?;
    validate_retention(&retention)?;
    let created_at_ms = safe_u64(object.get("createdAtMs"))?;
    let updated_at_ms = safe_u64(object.get("updatedAtMs"))?;
    if updated_at_ms < created_at_ms {
        return Err(StorageError::OptionsInvalid);
    }
    let session_fence_digest = value_digest(object.get("sessionFenceDigest"))?;
    let produced = object.get("producedByAttemptRef");
    let attempt_fence = object.get("attemptFenceDigest");
    if produced.is_some() != attempt_fence.is_some() {
        return Err(StorageError::OptionsInvalid);
    }
    if let Some(value) = produced {
        parse_ref(Some(value), "attempt", false)?;
    }
    let attempt_fence_digest = attempt_fence
        .map(|value| value_digest(Some(value)))
        .transpose()?;
    let manifest_digest = object
        .get("manifestDigest")
        .map(|value| value_digest(Some(value)))
        .transpose()?;
    Ok(ManifestFacts {
        resource_id: reference.id,
        resource_revision: reference.revision,
        session_id: session.id,
        session_revision: session.revision,
        kind: kind.to_owned(),
        byte_length,
        chunk_count,
        content_digest,
        chunk_index_root_digest: root,
        retention,
        created_at_ms,
        updated_at_ms,
        session_fence_digest,
        attempt_fence_digest,
        manifest_digest,
    })
}

fn validate_retention(retention: &ResultResourceRetentionV1) -> Result<(), StorageError> {
    if let ResultResourceRetentionV1::Until { expires_at_ms } = retention {
        if *expires_at_ms > MAX_SAFE_INTEGER {
            return Err(StorageError::OptionsInvalid);
        }
    }
    Ok(())
}

fn control_json(
    manifest: &Value,
    facts: &ManifestFacts,
    digest: &str,
) -> Result<Value, StorageError> {
    let object = manifest.as_object().ok_or(StorageError::OptionsInvalid)?;
    Ok(json!({
        "schemaVersion": 1,
        "ref": object.get("ref").cloned().ok_or(StorageError::OptionsInvalid)?,
        "sessionRef": object.get("sessionRef").cloned().ok_or(StorageError::OptionsInvalid)?,
        "manifestDigest": digest,
        "retentionRevision": 1,
        "retention": object.get("retention").cloned().ok_or(StorageError::OptionsInvalid)?,
        "updatedAtMs": facts.updated_at_ms,
        "state": "available",
    }))
}

fn validate_ref(value: &ExactRefV1, kind: &str, allow_zero: bool) -> Result<(), StorageError> {
    if value.kind != kind || !safe_id(&value.id) || (!allow_zero && value.revision == 0) {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn parse_ref(
    value: Option<&Value>,
    kind: &str,
    allow_zero: bool,
) -> Result<ExactRefV1, StorageError> {
    let reference: ExactRefV1 =
        serde_json::from_value(value.cloned().ok_or(StorageError::OptionsInvalid)?)
            .map_err(|_| StorageError::OptionsInvalid)?;
    validate_ref(&reference, kind, allow_zero)?;
    Ok(reference)
}

fn safe_u64(value: Option<&Value>) -> Result<u64, StorageError> {
    let value = value
        .and_then(Value::as_u64)
        .ok_or(StorageError::OptionsInvalid)?;
    if value > MAX_SAFE_INTEGER {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(value)
}

fn safe_u32(value: Option<&Value>) -> Result<u32, StorageError> {
    u32::try_from(safe_u64(value)?).map_err(|_| StorageError::OptionsInvalid)
}

fn value_digest(value: Option<&Value>) -> Result<String, StorageError> {
    let value = value
        .and_then(Value::as_str)
        .ok_or(StorageError::OptionsInvalid)?;
    require_digest(value)?;
    Ok(value.to_owned())
}

fn require_digest(value: &str) -> Result<(), StorageError> {
    if value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
    {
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

fn safe_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

fn read_command(
    session: &StorageWriteSession<'_>,
    key: &str,
) -> Result<Option<(String, String, String)>, StorageError> {
    session.transaction().query_row(
        "SELECT command_fingerprint,state,stage_id FROM item04_resource_write_commands WHERE owner_digest=?1 AND idempotency_key=?2",
        params![session.owner_digest(), key], |row| Ok((row.get(0)?,row.get(1)?,row.get(2)?)),
    ).optional().map_err(|_| StorageError::Unavailable)
}

fn read_stage(
    session: &StorageWriteSession<'_>,
    stage_id: &str,
) -> Result<Option<StageRow>, StorageError> {
    read_stage_tx(session.transaction(), session.owner_digest(), stage_id)
}

fn read_stage_tx(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    stage_id: &str,
) -> Result<Option<StageRow>, StorageError> {
    transaction.query_row(
        "SELECT stage_id,idempotency_key,command_fingerprint,authority_digest,resource_id,target_revision,
          session_id,session_revision,expected_head_revision,max_bytes,wall_time_ms,monotonic_ms,
          clock_fingerprint,session_fence_digest,attempt_fence_digest,next_chunk_index,durable_bytes,
          finalized,chunk_count,byte_length,chunk_index_root_digest,content_digest,index_page_count
         FROM item04_resource_stages WHERE owner_digest=?1 AND stage_id=?2",
        params![owner, stage_id], |row| {
            Ok(StageRow { stage_id: row.get(0)?, idempotency_key: row.get(1)?, command_fingerprint: row.get(2)?, authority_digest: row.get(3)?, resource_id: row.get(4)?,
                target_revision: i64_to_u32(row.get(5)?)?, session_id: row.get(6)?, session_revision: i64_to_u32(row.get(7)?)?, expected_head_revision: i64_to_u32(row.get(8)?)?,
                max_bytes: i64_to_u64(row.get(9)?)?, clock: AcceptedClockV1 { wall_time_ms: i64_to_u64(row.get(10)?)?, monotonic_ms: i64_to_u64(row.get(11)?)?, clock_fingerprint: row.get(12)? },
                session_fence_digest: row.get(13)?, attempt_fence_digest: row.get(14)?, next_chunk_index: i64_to_u32(row.get(15)?)?, durable_bytes: i64_to_u64(row.get(16)?)?,
                finalized: row.get::<_,i64>(17)? == 1, chunk_count: row.get::<_,Option<i64>>(18)?.map(i64_to_u32).transpose()?, byte_length: row.get::<_,Option<i64>>(19)?.map(i64_to_u64).transpose()?,
                chunk_index_root_digest: row.get(20)?, content_digest: row.get(21)?, index_page_count: row.get::<_,Option<i64>>(22)?.map(i64_to_u32).transpose()? })
        }
    ).optional().map_err(|_| StorageError::Unavailable)
}

fn i64_to_u64(value: i64) -> rusqlite::Result<u64> {
    u64::try_from(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            0,
            rusqlite::types::Type::Integer,
            Box::new(error),
        )
    })
}
fn i64_to_u32(value: i64) -> rusqlite::Result<u32> {
    u32::try_from(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            0,
            rusqlite::types::Type::Integer,
            Box::new(error),
        )
    })
}

struct ChunkRow {
    index: u32,
    plaintext_length: u32,
    digest: String,
    nonce: Vec<u8>,
    ciphertext: Vec<u8>,
}

fn read_chunks(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    stage: &str,
) -> Result<Vec<ChunkRow>, StorageError> {
    let mut statement = transaction.prepare(
        "SELECT chunk_index,plaintext_length,chunk_digest,nonce,ciphertext FROM item04_resource_chunks
         WHERE owner_digest=?1 AND stage_id=?2 ORDER BY chunk_index",
    ).map_err(|_| StorageError::Unavailable)?;
    let rows = statement
        .query_map(params![owner, stage], |row| {
            Ok(ChunkRow {
                index: i64_to_u32(row.get(0)?)?,
                plaintext_length: i64_to_u32(row.get(1)?)?,
                digest: row.get(2)?,
                nonce: row.get(3)?,
                ciphertext: row.get(4)?,
            })
        })
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    Ok(rows)
}

fn sealed_chunk(row: &ChunkRow) -> Result<ResourceSealedChunkV1, StorageError> {
    let nonce: [u8; 12] = row
        .nonce
        .as_slice()
        .try_into()
        .map_err(|_| StorageError::ReconciliationRequired)?;
    ResourceSealedChunkV1::from_exact_parts(nonce, row.ciphertext.clone())
        .map_err(|_| StorageError::ReconciliationRequired)
}

fn replay_chunk(
    session: &StorageWriteSession<'_>,
    crypto: &dyn ResourceCryptoAuthority,
    row: &StageRow,
    input: &AppendChunkInput,
) -> Result<AppendChunkReceipt, StorageError> {
    let chunks = read_chunks(session.transaction(), session.owner_digest(), &row.stage_id)?;
    let chunk = chunks
        .get(input.chunk_index as usize)
        .ok_or(StorageError::ReconciliationRequired)?;
    let durable_prefix = chunks
        .iter()
        .take(input.chunk_index as usize)
        .enumerate()
        .try_fold(0_u64, |sum, (position, item)| {
            if item.index != position as u32 {
                return Err(StorageError::ReconciliationRequired);
            }
            sum.checked_add(u64::from(item.plaintext_length))
                .ok_or(StorageError::ReconciliationRequired)
        })?;
    if chunk.index != input.chunk_index || input.expected_durable_bytes != durable_prefix {
        return Err(StorageError::SequenceConflict);
    }
    let binding = authority_binding(session.owner_digest(), row);
    with_active_orphan_authority_in_write_session(
        session,
        &row.stage_id,
        &row.authority_digest,
        &row.command_fingerprint,
        |envelope| {
            let sealed = sealed_chunk(chunk)?;
            let opened = crypto
                .open_chunk(
                    &binding,
                    envelope,
                    ResourceChunkBinding {
                        chunk_index: chunk.index,
                        plaintext_length: chunk.plaintext_length,
                        codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
                    },
                    &sealed,
                )
                .map_err(map_crypto_read)?;
            if opened.as_bytes() != input.bytes
                || chunk.digest != chunk_digest(chunk.index, opened.as_bytes())
            {
                return Err(StorageError::IdempotencyConflict);
            }
            let durable = chunks
                .iter()
                .take(input.chunk_index as usize + 1)
                .try_fold(0_u64, |sum, item| {
                    sum.checked_add(u64::from(item.plaintext_length))
                        .ok_or(StorageError::ReconciliationRequired)
                })?;
            Ok(AppendChunkReceipt {
                chunk_index: input.chunk_index,
                chunk_digest: chunk.digest.clone(),
                durable_bytes: durable,
                replayed: true,
            })
        },
    )
}

fn write_index_pages(
    session: &StorageWriteSession<'_>,
    stage: &str,
    digests: &[String],
) -> Result<u32, StorageError> {
    for (page, entries) in digests.chunks(INDEX_ENTRIES_PER_PAGE).enumerate() {
        let json = serde_json::to_string(entries).map_err(|_| StorageError::Unavailable)?;
        let digest = sha256_digest(format!("prologue.resource.index-page.v1\0{json}").as_bytes());
        session.transaction().execute(
            "INSERT INTO item04_resource_index_pages (owner_digest,stage_id,page_index,first_chunk_index,entry_count,entries_json,page_digest)
             VALUES (?1,?2,?3,?4,?5,?6,?7)",
            params![session.owner_digest(),stage,to_i64(page as u64)?,to_i64((page*INDEX_ENTRIES_PER_PAGE) as u64)?,to_i64(entries.len() as u64)?,json,digest],
        ).map_err(|_| StorageError::Unavailable)?;
    }
    u32::try_from(digests.len().div_ceil(INDEX_ENTRIES_PER_PAGE))
        .map_err(|_| StorageError::Unavailable)
}

fn finalized_receipt(
    row: &StageRow,
    input: &FinalizeIndexInput,
    replayed: bool,
) -> Result<FinalizeIndexReceipt, StorageError> {
    if row.chunk_count != Some(input.chunk_count) || row.byte_length != Some(input.byte_length) {
        return Err(StorageError::IdempotencyConflict);
    }
    Ok(FinalizeIndexReceipt {
        chunk_index_root_digest: row
            .chunk_index_root_digest
            .clone()
            .ok_or(StorageError::ReconciliationRequired)?,
        content_digest: row
            .content_digest
            .clone()
            .ok_or(StorageError::ReconciliationRequired)?,
        index_page_count: row
            .index_page_count
            .ok_or(StorageError::ReconciliationRequired)?,
        replayed,
    })
}

fn next_publish_ordinal(session: &StorageWriteSession<'_>) -> Result<u64, StorageError> {
    let current: Option<i64> = session
        .transaction()
        .query_row(
            "SELECT next_ordinal FROM item04_resource_publish_sequence WHERE owner_digest=?1",
            [session.owner_digest()],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    Ok(current.map(to_u64).transpose()?.unwrap_or(1))
}

fn commit_publish_ordinal(
    session: &StorageWriteSession<'_>,
    ordinal: u64,
) -> Result<(), StorageError> {
    let next = ordinal.checked_add(1).ok_or(StorageError::Unavailable)?;
    let changed = session.transaction().execute(
        "INSERT INTO item04_resource_publish_sequence (owner_digest,next_ordinal) VALUES (?1,?2)
         ON CONFLICT(owner_digest) DO UPDATE SET next_ordinal=excluded.next_ordinal WHERE next_ordinal=?3",
        params![session.owner_digest(),to_i64(next)?,to_i64(ordinal)?],
    ).map_err(|_| StorageError::Unavailable)?;
    if changed != 1 {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok(())
}

fn inspect_write_in_read_session(
    session: &StorageReadSession<'_>,
    input: &InspectWriteInput,
) -> Result<WriteInspection, StorageError> {
    let command: Option<(String, String, String, Option<String>, Option<i64>, Option<String>)> =
        session
            .transaction()
            .query_row(
                "SELECT command_fingerprint,state,stage_id,resource_id,resource_revision,manifest_digest
                 FROM item04_resource_write_commands
                 WHERE owner_digest=?1 AND idempotency_key=?2",
                params![session.owner_digest(), input.idempotency_key],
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
            .map_err(relation_read_error)?;
    let Some((fingerprint, state, stage, resource_id, revision, manifest_digest)) = command else {
        return Ok(WriteInspection::Absent);
    };
    if fingerprint != input.command_fingerprint {
        return Err(StorageError::IdempotencyConflict);
    }
    if state == "staging" {
        if resource_id.is_some() || revision.is_some() || manifest_digest.is_some() {
            return Err(StorageError::ReconciliationRequired);
        }
        let row = read_stage_tx(session.transaction(), session.owner_digest(), &stage)?
            .ok_or(StorageError::ReconciliationRequired)?;
        if row.idempotency_key != input.idempotency_key
            || row.command_fingerprint != input.command_fingerprint
        {
            return Err(StorageError::ReconciliationRequired);
        }
        return Ok(WriteInspection::Staging {
            command_fingerprint: fingerprint,
            stage_ref: stage,
            next_chunk_index: row.next_chunk_index,
            durable_bytes: row.durable_bytes,
            accepted_clock: row.clock,
        });
    }
    if state != "published" {
        return Err(StorageError::ReconciliationRequired);
    }
    let id = resource_id.ok_or(StorageError::ReconciliationRequired)?;
    let revision = revision
        .map(i64_to_u32)
        .transpose()
        .map_err(|_| StorageError::ReconciliationRequired)?
        .ok_or(StorageError::ReconciliationRequired)?;
    let digest = manifest_digest.ok_or(StorageError::ReconciliationRequired)?;
    let reference = ExactRefV1 {
        kind: "result-resource".to_owned(),
        id,
        revision,
    };
    match read_published_relation(
        session,
        &reference,
        Some((&input.idempotency_key, &input.command_fingerprint)),
    )?
    .ok_or(StorageError::ReconciliationRequired)?
    {
        PublishedRelation::Available {
            manifest, facts, ..
        } => {
            if facts.manifest_digest.as_deref() != Some(digest.as_str()) {
                return Err(StorageError::ReconciliationRequired);
            }
            Ok(WriteInspection::Published {
                command_fingerprint: fingerprint,
                manifest,
                replayed: true,
            })
        }
        PublishedRelation::Unavailable { control, .. } => match control.state.as_str() {
            "purging" => Err(StorageError::Unavailable),
            "purged" => Err(StorageError::NotFound),
            _ => Err(StorageError::ReconciliationRequired),
        },
    }
}

fn read_published_relation(
    session: &StorageReadSession<'_>,
    reference: &ExactRefV1,
    expected_command: Option<(&str, &str)>,
) -> Result<Option<PublishedRelation>, StorageError> {
    let row: Option<(
        String,
        String,
        String,
        String,
        String,
        i64,
        String,
        i64,
        i64,
        String,
        String,
        String,
        String,
        i64,
        i64,
    )> = session
        .transaction()
        .query_row(
            "SELECT manifest_json,stage_id,authority_digest,command_fingerprint,session_id,
                    session_revision,kind,byte_length,chunk_count,content_digest,
                    chunk_index_root_digest,manifest_digest,resource_id,created_at_ms,publish_ordinal
             FROM item04_resource_manifests
             WHERE owner_digest=?1 AND resource_id=?2 AND resource_revision=?3",
            params![
                session.owner_digest(),
                reference.id,
                to_i64(u64::from(reference.revision))?
            ],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get(11)?,
                    row.get(12)?,
                    row.get(13)?,
                    row.get(14)?,
                ))
            },
        )
        .optional()
        .map_err(relation_read_error)?;
    let Some((
        manifest_json,
        stage_id,
        authority_digest,
        command_fingerprint,
        session_id,
        session_revision,
        kind,
        byte_length,
        chunk_count,
        content_digest,
        chunk_index_root_digest,
        manifest_digest,
        resource_id,
        created_at_ms,
        publish_ordinal,
    )) = row
    else {
        let orphan_control: bool = session
            .transaction()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM item04_resource_retention
                 WHERE owner_digest=?1 AND resource_id=?2 AND resource_revision=?3)",
                params![
                    session.owner_digest(),
                    reference.id,
                    to_i64(u64::from(reference.revision))?
                ],
                |row| row.get(0),
            )
            .map_err(relation_read_error)?;
        return if orphan_control {
            Err(StorageError::ReconciliationRequired)
        } else {
            Ok(None)
        };
    };
    let manifest: Value =
        serde_json::from_str(&manifest_json).map_err(|_| StorageError::ReconciliationRequired)?;
    if canonical_json(&manifest).map_err(|_| StorageError::ReconciliationRequired)? != manifest_json
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let (_, facts) =
        validate_published_manifest(&manifest).map_err(|_| StorageError::ReconciliationRequired)?;
    let row = ManifestRow {
        manifest,
        stage_id,
        authority_digest,
        command_fingerprint,
        session_id,
        session_revision: i64_to_u32(session_revision)
            .map_err(|_| StorageError::ReconciliationRequired)?,
        kind,
        byte_length: i64_to_u64(byte_length).map_err(|_| StorageError::ReconciliationRequired)?,
        chunk_count: i64_to_u32(chunk_count).map_err(|_| StorageError::ReconciliationRequired)?,
        content_digest,
        chunk_index_root_digest,
        manifest_digest,
        created_at_ms: i64_to_u64(created_at_ms)
            .map_err(|_| StorageError::ReconciliationRequired)?,
        publish_ordinal: i64_to_u64(publish_ordinal)
            .map_err(|_| StorageError::ReconciliationRequired)?,
    };
    if resource_id != reference.id
        || facts.resource_id != reference.id
        || facts.resource_revision != reference.revision
        || row.session_id != facts.session_id
        || row.session_revision != facts.session_revision
        || row.kind != facts.kind
        || row.byte_length != facts.byte_length
        || row.chunk_count != facts.chunk_count
        || row.content_digest != facts.content_digest
        || row.chunk_index_root_digest != facts.chunk_index_root_digest
        || facts.manifest_digest.as_deref() != Some(row.manifest_digest.as_str())
        || row.created_at_ms != facts.created_at_ms
        || row.publish_ordinal == 0
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let stage = read_stage_tx(session.transaction(), session.owner_digest(), &row.stage_id)?
        .ok_or(StorageError::ReconciliationRequired)?;
    if !stage.finalized
        || stage.authority_digest != row.authority_digest
        || stage.command_fingerprint != row.command_fingerprint
        || stage.resource_id != facts.resource_id
        || stage.target_revision != facts.resource_revision
        || stage.session_id != facts.session_id
        || stage.session_revision != facts.session_revision
        || stage.chunk_count != Some(facts.chunk_count)
        || stage.byte_length != Some(facts.byte_length)
        || stage.content_digest.as_deref() != Some(facts.content_digest.as_str())
        || stage.chunk_index_root_digest.as_deref() != Some(facts.chunk_index_root_digest.as_str())
        || stage.session_fence_digest != facts.session_fence_digest
        || stage.attempt_fence_digest != facts.attempt_fence_digest
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let command_count: i64 = session
        .transaction()
        .query_row(
            "SELECT COUNT(*) FROM item04_resource_write_commands
             WHERE owner_digest=?1 AND stage_id=?2",
            params![session.owner_digest(), row.stage_id],
            |value| value.get(0),
        )
        .map_err(relation_read_error)?;
    if command_count != 1 {
        return Err(StorageError::ReconciliationRequired);
    }
    let command: Option<(String, String, String, Option<String>, Option<i64>, Option<String>)> =
        session
            .transaction()
            .query_row(
                "SELECT idempotency_key,command_fingerprint,state,resource_id,resource_revision,manifest_digest
                 FROM item04_resource_write_commands
                 WHERE owner_digest=?1 AND stage_id=?2",
                params![session.owner_digest(), row.stage_id],
                |command| {
                    Ok((
                        command.get(0)?,
                        command.get(1)?,
                        command.get(2)?,
                        command.get(3)?,
                        command.get(4)?,
                        command.get(5)?,
                    ))
                },
            )
            .optional()
            .map_err(relation_read_error)?;
    let Some((idempotency_key, fingerprint, state, command_id, command_revision, command_digest)) =
        command
    else {
        return Err(StorageError::ReconciliationRequired);
    };
    if state != "published"
        || fingerprint != row.command_fingerprint
        || idempotency_key != stage.idempotency_key
        || command_id.as_deref() != Some(facts.resource_id.as_str())
        || command_revision
            .map(i64_to_u32)
            .transpose()
            .map_err(|_| StorageError::ReconciliationRequired)?
            != Some(facts.resource_revision)
        || command_digest.as_deref() != facts.manifest_digest.as_deref()
        || expected_command
            .is_some_and(|(key, digest)| idempotency_key != key || fingerprint != digest)
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let control = read_control_facts(session, reference, &facts)?;
    let initial_retention = facts.retention.to_reference();
    verify_published_head_in_read_session(
        session,
        PublishedHeadReadRelation {
            resource_id: &facts.resource_id,
            resource_revision: facts.resource_revision,
            session_kind: "session",
            session_id: &facts.session_id,
            session_revision: facts.session_revision,
            manifest_digest: facts
                .manifest_digest
                .as_deref()
                .ok_or(StorageError::ReconciliationRequired)?,
            retention: &initial_retention,
        },
    )
    .map_err(relation_integrity_error)?;
    if control.state != "available" {
        return Ok(Some(PublishedRelation::Unavailable {
            manifest: row.manifest,
            control,
        }));
    }
    with_active_published_authority_in_read_session(
        session,
        &facts.resource_id,
        facts.resource_revision,
        facts
            .manifest_digest
            .as_deref()
            .ok_or(StorageError::ReconciliationRequired)?,
        |_| Ok(()),
    )
    .map_err(relation_integrity_error)?;
    Ok(Some(PublishedRelation::Available {
        manifest: row.manifest,
        facts,
        control,
        stage,
        publish_ordinal: row.publish_ordinal,
    }))
}

fn read_control_facts(
    session: &StorageReadSession<'_>,
    reference: &ExactRefV1,
    facts: &ManifestFacts,
) -> Result<ControlFacts, StorageError> {
    let row: Option<(String, i64, String, String, i64, String)> = session
        .transaction()
        .query_row(
            "SELECT manifest_digest,retention_revision,retention_kind,state,updated_at_ms,control_json
             FROM item04_resource_retention
             WHERE owner_digest=?1 AND resource_id=?2 AND resource_revision=?3",
            params![
                session.owner_digest(),
                reference.id,
                to_i64(u64::from(reference.revision))?
            ],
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
        .map_err(relation_read_error)?;
    let (
        manifest_digest,
        retention_revision,
        retention_kind,
        state,
        stored_updated_at_ms,
        control_json,
    ) = row.ok_or(StorageError::ReconciliationRequired)?;
    let control: Value =
        serde_json::from_str(&control_json).map_err(|_| StorageError::ReconciliationRequired)?;
    if canonical_json(&control).map_err(|_| StorageError::ReconciliationRequired)? != control_json {
        return Err(StorageError::ReconciliationRequired);
    }
    let object = control
        .as_object()
        .ok_or(StorageError::ReconciliationRequired)?;
    let parsed_retention: ResultResourceRetentionV1 = serde_json::from_value(
        object
            .get("retention")
            .cloned()
            .ok_or(StorageError::ReconciliationRequired)?,
    )
    .map_err(|_| StorageError::ReconciliationRequired)?;
    validate_retention(&parsed_retention).map_err(|_| StorageError::ReconciliationRequired)?;
    let parsed_revision = object
        .get("retentionRevision")
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| *value > 0)
        .ok_or(StorageError::ReconciliationRequired)?;
    let updated_at_ms = object
        .get("updatedAtMs")
        .and_then(Value::as_u64)
        .filter(|value| *value <= MAX_SAFE_INTEGER)
        .ok_or(StorageError::ReconciliationRequired)?;
    let state_shape_valid = match state.as_str() {
        "available" => object.len() == 8,
        "purging" => {
            object.len() == 12
                && object
                    .get("purgeCommandFingerprint")
                    .and_then(Value::as_str)
                    .is_some_and(|value| require_digest(value).is_ok())
                && object
                    .get("purgeGuardDigest")
                    .and_then(Value::as_str)
                    .is_some_and(|value| require_digest(value).is_ok())
                && object
                    .get("preparedAtMs")
                    .and_then(Value::as_u64)
                    .is_some_and(|value| value <= MAX_SAFE_INTEGER)
                && matches!(
                    object.get("keyDestruction").and_then(Value::as_str),
                    Some("pending" | "unknown")
                )
        }
        "purged" => {
            object.len() == 13
                && object
                    .get("purgeCommandFingerprint")
                    .and_then(Value::as_str)
                    .is_some_and(|value| require_digest(value).is_ok())
                && object
                    .get("purgeGuardDigest")
                    .and_then(Value::as_str)
                    .is_some_and(|value| require_digest(value).is_ok())
                && object.get("keyDestroyed") == Some(&Value::Bool(true))
                && matches!(
                    object.get("cleanup").and_then(Value::as_str),
                    Some("pending" | "complete")
                )
                && object
                    .get("purgedAtMs")
                    .and_then(Value::as_u64)
                    .is_some_and(|value| value <= MAX_SAFE_INTEGER)
        }
        _ => false,
    };
    if !state_shape_valid
        || object.get("schemaVersion") != Some(&Value::from(1))
        || object.get("state").and_then(Value::as_str) != Some(state.as_str())
        || !["available", "purging", "purged"].contains(&state.as_str())
        || object.get("manifestDigest").and_then(Value::as_str) != facts.manifest_digest.as_deref()
        || manifest_digest != facts.manifest_digest.as_deref().unwrap_or_default()
        || parsed_revision
            != i64_to_u32(retention_revision).map_err(|_| StorageError::ReconciliationRequired)?
        || parsed_retention.kind() != retention_kind
        || updated_at_ms < facts.created_at_ms
        || i64_to_u64(stored_updated_at_ms).map_err(|_| StorageError::ReconciliationRequired)?
            != updated_at_ms
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let reference = parse_ref(object.get("ref"), "result-resource", false)
        .map_err(|_| StorageError::ReconciliationRequired)?;
    let session = parse_ref(object.get("sessionRef"), "session", false)
        .map_err(|_| StorageError::ReconciliationRequired)?;
    if reference.id != facts.resource_id
        || reference.revision != facts.resource_revision
        || session.id != facts.session_id
        || session.revision != facts.session_revision
    {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok(ControlFacts {
        value: control,
        retention: parsed_retention,
        state,
    })
}

fn relation_read_error(error: rusqlite::Error) -> StorageError {
    match error {
        rusqlite::Error::InvalidColumnType(..)
        | rusqlite::Error::IntegralValueOutOfRange(..)
        | rusqlite::Error::FromSqlConversionFailure(..)
        | rusqlite::Error::InvalidQuery => StorageError::ReconciliationRequired,
        _ => StorageError::Unavailable,
    }
}

fn relation_integrity_error(error: StorageError) -> StorageError {
    match error {
        StorageError::Unavailable => StorageError::Unavailable,
        _ => StorageError::ReconciliationRequired,
    }
}

fn validate_list(input: &ListPublishedInput) -> Result<(), StorageError> {
    validate_ref(&input.session_ref, "session", false)?;
    if input.limit == 0
        || input.limit > MAX_LIST_LIMIT
        || input.snapshot_wall_time_ms > MAX_SAFE_INTEGER
    {
        return Err(StorageError::OptionsInvalid);
    }
    if input
        .cursor
        .as_ref()
        .is_some_and(|cursor| !(1..=256).contains(&cursor.len()))
    {
        return Err(StorageError::CursorInvalid);
    }
    validate_filter(
        input.kinds.as_deref(),
        &["text", "binary", "json", "multimodal", "evidence"],
    )?;
    validate_filter(
        input.retention_kinds.as_deref(),
        &["session", "until", "pinned"],
    )?;
    Ok(())
}

fn validate_filter(values: Option<&[String]>, allowed: &[&str]) -> Result<(), StorageError> {
    if let Some(values) = values {
        if values.is_empty()
            || values.len() > allowed.len()
            || values
                .iter()
                .any(|value| !allowed.contains(&value.as_str()))
            || values.iter().collect::<BTreeSet<_>>().len() != values.len()
        {
            return Err(StorageError::OptionsInvalid);
        }
    }
    Ok(())
}

struct CursorPosition {
    snapshot_wall_time_ms: u64,
    publish_watermark: u64,
    last_created_at_ms: u64,
    last_resource_id: String,
    last_resource_revision: u32,
    anchor_ordinal: u64,
}

fn query_digest(input: &ListPublishedInput) -> String {
    let mut kinds = input.kinds.clone().unwrap_or_default();
    kinds.sort();
    let mut retention = input.retention_kinds.clone().unwrap_or_default();
    retention.sort();
    sha256_digest(
        canonical_json(&json!({"kinds":kinds,"retentionKinds":retention}))
            .unwrap_or_default()
            .as_bytes(),
    )
}

fn list_in_session(
    session: &StorageReadSession<'_>,
    crypto: &dyn ResourceCryptoAuthority,
    input: &ListPublishedInput,
) -> Result<ListPublishedReceipt, StorageError> {
    let query = query_digest(input);
    let (watermark, last) = if let Some(cursor) = &input.cursor {
        let position = decode_cursor(session, crypto, input, &query, cursor)?;
        (position.publish_watermark, Some(position))
    } else {
        let value: Option<i64> = session
            .transaction()
            .query_row(
                "SELECT next_ordinal FROM item04_resource_publish_sequence WHERE owner_digest=?1",
                [session.owner_digest()],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?;
        (
            value
                .map(to_u64)
                .transpose()?
                .unwrap_or(1)
                .saturating_sub(1),
            None,
        )
    };
    let mut statement=session.transaction().prepare("SELECT manifest_json,created_at_ms,resource_id,resource_revision,publish_ordinal FROM item04_resource_manifests WHERE owner_digest=?1 AND session_id=?2 AND session_revision=?3 AND publish_ordinal<=?4 ORDER BY created_at_ms,resource_id,resource_revision").map_err(relation_read_error)?;
    let rows = statement
        .query_map(
            params![
                session.owner_digest(),
                input.session_ref.id,
                to_i64(u64::from(input.session_ref.revision))?,
                to_i64(watermark)?
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    i64_to_u64(row.get(1)?)?,
                    row.get::<_, String>(2)?,
                    i64_to_u32(row.get(3)?)?,
                    i64_to_u64(row.get(4)?)?,
                ))
            },
        )
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    let mut candidates = Vec::new();
    for (manifest_json, created, id, revision, ordinal) in rows {
        if let Some(last) = &last {
            if (created, id.as_str(), revision)
                <= (
                    last.last_created_at_ms,
                    last.last_resource_id.as_str(),
                    last.last_resource_revision,
                )
            {
                continue;
            }
        }
        let reference = ExactRefV1 {
            kind: "result-resource".into(),
            id: id.clone(),
            revision,
        };
        let relation = read_published_relation(session, &reference, None)?
            .ok_or(StorageError::ReconciliationRequired)?;
        let PublishedRelation::Available {
            manifest,
            facts,
            control,
            publish_ordinal,
            ..
        } = relation
        else {
            continue;
        };
        if canonical_json(&manifest).map_err(|_| StorageError::ReconciliationRequired)?
            != manifest_json
            || publish_ordinal != ordinal
            || facts.session_id != input.session_ref.id
            || facts.session_revision != input.session_ref.revision
        {
            return Err(StorageError::ReconciliationRequired);
        }
        if input
            .kinds
            .as_ref()
            .is_some_and(|values| !values.contains(&facts.kind))
            || input
                .retention_kinds
                .as_ref()
                .is_some_and(|values| !values.iter().any(|value| value == control.retention.kind()))
        {
            continue;
        }
        if matches!(control.retention,ResultResourceRetentionV1::Until{expires_at_ms} if expires_at_ms<=input.snapshot_wall_time_ms)
        {
            continue;
        }
        candidates.push((manifest, created, id, revision, ordinal));
    }
    let more = candidates.len() > input.limit as usize;
    let selected = candidates
        .into_iter()
        .take(input.limit as usize)
        .collect::<Vec<_>>();
    let next_cursor = if more {
        let (_, created, id, revision, ordinal) = selected
            .last()
            .ok_or(StorageError::ReconciliationRequired)?;
        Some(encode_cursor(
            session,
            crypto,
            input,
            &query,
            &CursorPosition {
                snapshot_wall_time_ms: input.snapshot_wall_time_ms,
                publish_watermark: watermark,
                last_created_at_ms: *created,
                last_resource_id: id.clone(),
                last_resource_revision: *revision,
                anchor_ordinal: *ordinal,
            },
        )?)
    } else {
        None
    };
    Ok(ListPublishedReceipt {
        manifests: selected.into_iter().map(|row| row.0).collect(),
        next_cursor,
    })
}

fn cursor_mac_input<'a>(
    owner: &'a str,
    input: &'a ListPublishedInput,
    query_digest: &'a str,
    position: &'a CursorPosition,
) -> ResourceCursorMacInput<'a> {
    ResourceCursorMacInput {
        owner_digest: owner,
        session_id: &input.session_ref.id,
        session_revision: input.session_ref.revision,
        query_digest,
        snapshot_wall_time_ms: position.snapshot_wall_time_ms,
        publish_watermark: position.publish_watermark,
        last: ResourceCursorLast {
            created_at_ms: position.last_created_at_ms,
            resource_id: &position.last_resource_id,
            resource_revision: position.last_resource_revision,
        },
    }
}

fn encode_cursor(
    session: &StorageReadSession<'_>,
    crypto: &dyn ResourceCryptoAuthority,
    input: &ListPublishedInput,
    query_digest: &str,
    position: &CursorPosition,
) -> Result<String, StorageError> {
    if position.anchor_ordinal == 0 || position.anchor_ordinal > position.publish_watermark {
        return Err(StorageError::ReconciliationRequired);
    }
    let tag = crypto
        .sign_cursor(&cursor_mac_input(
            session.owner_digest(),
            input,
            query_digest,
            position,
        ))
        .map_err(map_crypto_cursor)?;
    let mut bytes = [0_u8; 57];
    bytes[0] = 1;
    bytes[1..9].copy_from_slice(&position.snapshot_wall_time_ms.to_be_bytes());
    bytes[9..17].copy_from_slice(&position.publish_watermark.to_be_bytes());
    bytes[17..25].copy_from_slice(&position.anchor_ordinal.to_be_bytes());
    bytes[25..57].copy_from_slice(tag.as_bytes());
    let encoded = URL_SAFE_NO_PAD.encode(bytes);
    if encoded.len() != 76 {
        return Err(StorageError::Unavailable);
    }
    Ok(encoded)
}

fn decode_cursor(
    session: &StorageReadSession<'_>,
    crypto: &dyn ResourceCryptoAuthority,
    input: &ListPublishedInput,
    query_digest: &str,
    cursor: &str,
) -> Result<CursorPosition, StorageError> {
    if cursor.len() != 76 || !cursor.is_ascii() {
        return Err(StorageError::CursorInvalid);
    }
    let bytes = URL_SAFE_NO_PAD
        .decode(cursor)
        .map_err(|_| StorageError::CursorInvalid)?;
    if bytes.len() != 57 || URL_SAFE_NO_PAD.encode(&bytes) != cursor || bytes[0] != 1 {
        return Err(StorageError::CursorInvalid);
    }
    let snapshot_wall_time_ms = u64::from_be_bytes(
        bytes[1..9]
            .try_into()
            .map_err(|_| StorageError::CursorInvalid)?,
    );
    let publish_watermark = u64::from_be_bytes(
        bytes[9..17]
            .try_into()
            .map_err(|_| StorageError::CursorInvalid)?,
    );
    let anchor_ordinal = u64::from_be_bytes(
        bytes[17..25]
            .try_into()
            .map_err(|_| StorageError::CursorInvalid)?,
    );
    if snapshot_wall_time_ms != input.snapshot_wall_time_ms
        || snapshot_wall_time_ms > MAX_SAFE_INTEGER
        || anchor_ordinal == 0
        || anchor_ordinal > publish_watermark
    {
        return Err(StorageError::CursorInvalid);
    }
    let anchor: Option<(i64, String, i64, String, i64)> = session
        .transaction()
        .query_row(
            "SELECT created_at_ms,resource_id,resource_revision,session_id,session_revision
             FROM item04_resource_manifests
             WHERE owner_digest=?1 AND publish_ordinal=?2",
            params![
                session.owner_digest(),
                to_i64(anchor_ordinal).map_err(|_| StorageError::CursorInvalid)?
            ],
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
        .map_err(|_| StorageError::CursorInvalid)?;
    let (created_at_ms, resource_id, resource_revision, session_id, session_revision) =
        anchor.ok_or(StorageError::CursorInvalid)?;
    let position = CursorPosition {
        snapshot_wall_time_ms,
        publish_watermark,
        last_created_at_ms: i64_to_u64(created_at_ms).map_err(|_| StorageError::CursorInvalid)?,
        last_resource_id: resource_id,
        last_resource_revision: i64_to_u32(resource_revision)
            .map_err(|_| StorageError::CursorInvalid)?,
        anchor_ordinal,
    };
    if session_id != input.session_ref.id
        || i64_to_u32(session_revision).map_err(|_| StorageError::CursorInvalid)?
            != input.session_ref.revision
        || !safe_id(&position.last_resource_id)
    {
        return Err(StorageError::CursorInvalid);
    }
    let tag_array: [u8; 32] = bytes[25..57]
        .try_into()
        .map_err(|_| StorageError::CursorInvalid)?;
    let mac = ResourceCursorMacV1::from_exact_bytes(tag_array);
    crypto
        .verify_cursor(
            &cursor_mac_input(session.owner_digest(), input, query_digest, &position),
            &mac,
        )
        .map_err(map_crypto_cursor)?;
    Ok(position)
}

fn read_verified_chunk(
    session: &StorageReadSession<'_>,
    crypto: &dyn ResourceCryptoAuthority,
    input: &ReadChunkInput,
    facts: &ManifestFacts,
) -> Result<ReadChunkReceipt, StorageError> {
    let reference = ExactRefV1 {
        kind: "result-resource".into(),
        id: facts.resource_id.clone(),
        revision: facts.resource_revision,
    };
    let relation =
        read_published_relation(session, &reference, None)?.ok_or(StorageError::NotFound)?;
    let (manifest, verified_facts, stage) = match relation {
        PublishedRelation::Available {
            manifest,
            facts,
            stage,
            ..
        } => (manifest, facts, stage),
        PublishedRelation::Unavailable { control, .. } => {
            return match control.state.as_str() {
                "purging" => Err(StorageError::Unavailable),
                "purged" => Err(StorageError::NotFound),
                _ => Err(StorageError::ReconciliationRequired),
            };
        }
    };
    if manifest != input.manifest
        || verified_facts.resource_id != facts.resource_id
        || verified_facts.resource_revision != facts.resource_revision
        || verified_facts.manifest_digest != facts.manifest_digest
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let chunks = read_chunks(
        session.transaction(),
        session.owner_digest(),
        &stage.stage_id,
    )?;
    if chunks.len() != verified_facts.chunk_count as usize {
        return Err(StorageError::ReconciliationRequired);
    }
    verify_index_pages(session, &stage.stage_id, &chunks, &verified_facts)?;
    let binding = authority_binding(session.owner_digest(), &stage);
    let mut content = Sha256::new();
    let mut response = Zeroizing::new(Vec::new());
    let requested_end = input.offset + u64::from(input.length);
    let mut absolute = 0_u64;
    with_active_published_authority_in_read_session(
        session,
        &verified_facts.resource_id,
        verified_facts.resource_revision,
        verified_facts
            .manifest_digest
            .as_deref()
            .ok_or(StorageError::ReconciliationRequired)?,
        |envelope| {
            for chunk in &chunks {
                let sealed = sealed_chunk(chunk)?;
                let opened = crypto
                    .open_chunk(
                        &binding,
                        envelope,
                        ResourceChunkBinding {
                            chunk_index: chunk.index,
                            plaintext_length: chunk.plaintext_length,
                            codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
                        },
                        &sealed,
                    )
                    .map_err(map_crypto_read)?;
                if chunk_digest(chunk.index, opened.as_bytes()) != chunk.digest {
                    return Err(StorageError::ReconciliationRequired);
                }
                content.update(opened.as_bytes());
                let chunk_end = absolute + u64::from(chunk.plaintext_length);
                let start = input.offset.max(absolute);
                let end = requested_end.min(chunk_end);
                if start < end {
                    response.extend_from_slice(
                        &opened.as_bytes()[(start - absolute) as usize..(end - absolute) as usize],
                    );
                }
                absolute = chunk_end;
            }
            Ok(())
        },
    )?;
    if format!("sha256:{:x}", content.finalize()) != verified_facts.content_digest
        || response.len() != input.length as usize
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let digest = chunk_digest(input.response_chunk_index, &response);
    Ok(ReadChunkReceipt {
        chunk_index: input.response_chunk_index,
        absolute_offset: input.offset,
        bytes: response.to_vec(),
        chunk_digest: digest,
        chunk_index_root_digest: verified_facts.chunk_index_root_digest.clone(),
    })
}

fn verify_index_pages(
    session: &StorageReadSession<'_>,
    stage: &str,
    chunks: &[ChunkRow],
    facts: &ManifestFacts,
) -> Result<(), StorageError> {
    let digests = chunks
        .iter()
        .map(|row| row.digest.clone())
        .collect::<Vec<_>>();
    if index_root(&digests) != facts.chunk_index_root_digest {
        return Err(StorageError::ReconciliationRequired);
    }
    let mut statement=session.transaction().prepare("SELECT page_index,first_chunk_index,entry_count,entries_json,page_digest FROM item04_resource_index_pages WHERE owner_digest=?1 AND stage_id=?2 ORDER BY page_index").map_err(|_|StorageError::Unavailable)?;
    let pages = statement
        .query_map(params![session.owner_digest(), stage], |row| {
            Ok((
                i64_to_u32(row.get(0)?)?,
                i64_to_u32(row.get(1)?)?,
                i64_to_u32(row.get(2)?)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    if pages.len() != digests.len().div_ceil(INDEX_ENTRIES_PER_PAGE) {
        return Err(StorageError::ReconciliationRequired);
    }
    for (page, (page_index, first, count, json, digest)) in pages.into_iter().enumerate() {
        let expected = &digests[page * INDEX_ENTRIES_PER_PAGE
            ..(digests.len().min((page + 1) * INDEX_ENTRIES_PER_PAGE))];
        let expected_json =
            serde_json::to_string(expected).map_err(|_| StorageError::Unavailable)?;
        if page_index != page as u32
            || first != (page * INDEX_ENTRIES_PER_PAGE) as u32
            || count != expected.len() as u32
            || json != expected_json
            || digest
                != sha256_digest(
                    format!("prologue.resource.index-page.v1\0{expected_json}").as_bytes(),
                )
        {
            return Err(StorageError::ReconciliationRequired);
        }
    }
    Ok(())
}

fn map_crypto_create(error: ResourceCryptoError) -> StorageError {
    match error {
        ResourceCryptoError::OptionsInvalid => StorageError::OptionsInvalid,
        ResourceCryptoError::Unavailable => StorageError::Unavailable,
        ResourceCryptoError::IntegrityFailed => StorageError::ReconciliationRequired,
    }
}
fn map_crypto_write(error: ResourceCryptoError) -> StorageError {
    match error {
        ResourceCryptoError::OptionsInvalid => StorageError::OptionsInvalid,
        ResourceCryptoError::Unavailable => StorageError::Unavailable,
        ResourceCryptoError::IntegrityFailed => StorageError::ReconciliationRequired,
    }
}
fn map_crypto_read(error: ResourceCryptoError) -> StorageError {
    match error {
        ResourceCryptoError::OptionsInvalid => StorageError::ReconciliationRequired,
        ResourceCryptoError::Unavailable => StorageError::Unavailable,
        ResourceCryptoError::IntegrityFailed => StorageError::ReconciliationRequired,
    }
}
fn map_crypto_cursor(error: ResourceCryptoError) -> StorageError {
    match error {
        ResourceCryptoError::Unavailable => StorageError::Unavailable,
        ResourceCryptoError::OptionsInvalid | ResourceCryptoError::IntegrityFailed => {
            StorageError::CursorInvalid
        }
    }
}
