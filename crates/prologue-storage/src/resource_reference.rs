//! Owner-bound resource-reference transaction. One `BEGIN IMMEDIATE`
//! either publishes fence+uses+aggregate CAS, closes uses, or
//! closes the purge-prepare gate. Generic Atomic commit/list stay reserved.

#[cfg(test)]
use std::cell::Cell;

use prologue_host_contract::sha256_digest;
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::{
    SqliteStore, StorageError,
    atomic::{
        RESERVED_RESOURCE_HEAD_KIND, RESERVED_RESOURCE_REFGATE_KIND, RESERVED_RESOURCE_USE_KIND,
        get_record_in_transaction, insert_idempotency, lookup_idempotency,
        upsert_record_in_transaction,
    },
    sqlite::{MutationClock, to_i64},
    transaction::{StorageReadSession, StorageWriteSession},
};

pub const AGGREGATE_KIND: &str = "operation.aggregate";
pub const HEAD_CODEC: &str = "prologue.result-resource-head.v1";
pub const USE_CODEC: &str = "prologue.result-resource-use.v1";
pub const GATE_CODEC: &str = "prologue.result-resource-refgate.v1";

const HEAD_OP: &str = "resource-reference-head-put-v1";
const FENCE_OP: &str = "resource-reference-fence-v1";
const CLOSE_OP: &str = "resource-reference-close-v1";
const PURGE_OP: &str = "resource-reference-purge-prepare-v1";

#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResourceReferenceFailpoint {
    AfterOpenBeforeCas,
}

#[cfg(test)]
thread_local! {
    static FAILPOINT: Cell<Option<ResourceReferenceFailpoint>> = const { Cell::new(None) };
}

#[cfg(test)]
pub fn set_test_failpoint(point: Option<ResourceReferenceFailpoint>) {
    FAILPOINT.with(|cell| cell.set(point));
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExactRefDto {
    pub kind: String,
    pub id: String,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RetentionDto {
    Session,
    Pinned,
    Until { expires_at_ms: u64 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadValue {
    pub session_ref: ExactRefDto,
    pub manifest_digest: String,
    pub retention: RetentionDto,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UseValue {
    pub r#ref: ExactRefDto,
    pub session_ref: ExactRefDto,
    pub attempt_ref: ExactRefDto,
    pub purpose: String,
    pub use_guard_digest: String,
    pub batch_guard_digest: String,
    pub state: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateValue {
    pub state: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CloseReceipt {
    closed: u32,
    aggregate_revision: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublishedHeadInput<'a> {
    pub owner_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_kind: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub retention: RetentionDto,
    pub expected_revision: u32,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

pub(crate) struct PublishedHeadTxnInput<'a> {
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_kind: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub retention: RetentionDto,
    pub expected_revision: u32,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

pub(crate) struct PublishedHeadTxnReceipt {
    pub revision: u32,
    pub replayed: bool,
}

#[allow(dead_code)]
pub(crate) struct PublishedHeadReadRelation<'a> {
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_kind: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub retention: &'a RetentionDto,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BindingInput<'a> {
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub manifest_digest: &'a str,
    pub use_guard_digest: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FenceInput<'a> {
    pub owner_digest: &'a str,
    pub aggregate_id: &'a str,
    pub expected_aggregate_revision: u32,
    pub aggregate_codec_id: &'a str,
    pub aggregate_value: &'a [u8],
    pub attempt_id: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub purpose: &'a str,
    pub bindings: &'a [BindingInput<'a>],
    pub batch_guard_digest: &'a str,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CloseInput<'a> {
    pub owner_digest: &'a str,
    pub attempt_id: &'a str,
    pub aggregate: Option<OpaquePut<'a>>,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OpaquePut<'a> {
    pub id: &'a str,
    pub expected_revision: u32,
    pub codec_id: &'a str,
    pub value: &'a [u8],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PurgeInput<'a> {
    pub owner_digest: &'a str,
    pub resource_id: &'a str,
    pub resource_revision: u32,
    pub retention_control: Option<OpaquePut<'a>>,
    pub command_fact: Option<OpaquePut<'a>>,
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

fn digest_of(bytes: &[u8]) -> String {
    sha256_digest(bytes)
}

fn encode<T: Serialize>(value: &T) -> Result<Vec<u8>, StorageError> {
    serde_json::to_vec(value).map_err(|_| StorageError::Unavailable)
}

fn replay_or_conflict(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    operation: &str,
    key: &str,
    fingerprint: &str,
) -> Result<Option<String>, StorageError> {
    match lookup_idempotency(transaction, owner, operation, key)? {
        None => Ok(None),
        Some((stored, receipt)) if stored == fingerprint => Ok(Some(receipt)),
        Some(_) => Err(StorageError::IdempotencyConflict),
    }
}

fn cas_kind(
    transaction: &rusqlite::Transaction<'_>,
    owner: &str,
    kind: &str,
    put: &OpaquePut<'_>,
) -> Result<u32, StorageError> {
    let current = get_record_in_transaction(transaction, owner, kind, put.id)?;
    let current_revision = current.as_ref().map(|row| row.revision).unwrap_or(0);
    if current_revision != put.expected_revision {
        return Err(StorageError::RevisionConflict { current_revision });
    }
    let next = current_revision + 1;
    let digest = digest_of(put.value);
    upsert_record_in_transaction(
        transaction,
        owner,
        kind,
        put.id,
        next,
        put.codec_id,
        1,
        Some(put.value),
        Some(&digest),
        false,
    )?;
    Ok(next)
}

pub fn put_published_head(
    store: &SqliteStore,
    input: PublishedHeadInput<'_>,
) -> Result<u32, StorageError> {
    if input.owner_digest.is_empty() || input.resource_id.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        put_published_head_in_transaction(
            transaction,
            input.owner_digest,
            PublishedHeadTxnInput {
                resource_id: input.resource_id,
                resource_revision: input.resource_revision,
                session_kind: input.session_kind,
                session_id: input.session_id,
                session_revision: input.session_revision,
                manifest_digest: input.manifest_digest,
                retention: input.retention,
                expected_revision: input.expected_revision,
                idempotency_key: input.idempotency_key,
                fingerprint: input.fingerprint,
                clock: input.clock,
            },
        )
        .map(|receipt| receipt.revision)
    })
}

pub(crate) fn put_published_head_in_write_session(
    session: &StorageWriteSession<'_>,
    input: PublishedHeadTxnInput<'_>,
) -> Result<PublishedHeadTxnReceipt, StorageError> {
    put_published_head_in_transaction(session.transaction(), session.owner_digest(), input)
}

#[allow(dead_code)]
pub(crate) fn verify_published_head_in_read_session(
    session: &StorageReadSession<'_>,
    relation: PublishedHeadReadRelation<'_>,
) -> Result<(), StorageError> {
    validate_published_head_read_relation(&relation)?;
    let row = get_record_in_transaction(
        session.transaction(),
        session.owner_digest(),
        RESERVED_RESOURCE_HEAD_KIND,
        relation.resource_id,
    )
    .map_err(published_head_read_error)?
    .ok_or(StorageError::ReconciliationRequired)?;
    if row.revision != relation.resource_revision
        || row.codec_id != HEAD_CODEC
        || row.codec_version != 1
        || row.deleted
    {
        return Err(StorageError::ReconciliationRequired);
    }
    let (Some(bytes), Some(value_digest)) = (row.value.as_deref(), row.value_digest.as_deref())
    else {
        return Err(StorageError::ReconciliationRequired);
    };
    if digest_of(bytes) != value_digest {
        return Err(StorageError::ReconciliationRequired);
    }
    let value: HeadValue =
        serde_json::from_slice(bytes).map_err(|_| StorageError::ReconciliationRequired)?;
    let canonical = encode(&value).map_err(|_| StorageError::ReconciliationRequired)?;
    if canonical.as_slice() != bytes
        || digest_of(&canonical) != value_digest
        || value.revision != relation.resource_revision
        || value.session_ref.kind != relation.session_kind
        || value.session_ref.id != relation.session_id
        || value.session_ref.revision != relation.session_revision
        || value.manifest_digest != relation.manifest_digest
        || value.retention != *relation.retention
    {
        return Err(StorageError::ReconciliationRequired);
    }
    Ok(())
}

#[allow(dead_code)]
fn published_head_read_error(error: StorageError) -> StorageError {
    match error {
        StorageError::Corrupt => StorageError::ReconciliationRequired,
        other => other,
    }
}

#[allow(dead_code)]
fn validate_published_head_read_relation(
    relation: &PublishedHeadReadRelation<'_>,
) -> Result<(), StorageError> {
    const MAX_REVISION: u32 = 2_147_483_647;
    const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
    if !safe_reference_identifier(relation.resource_id)
        || !(1..=MAX_REVISION).contains(&relation.resource_revision)
        || relation.session_kind != "session"
        || !safe_reference_identifier(relation.session_id)
        || !(1..=MAX_REVISION).contains(&relation.session_revision)
        || !canonical_reference_digest(relation.manifest_digest)
        || matches!(
            relation.retention,
            RetentionDto::Until { expires_at_ms } if *expires_at_ms > MAX_SAFE_INTEGER
        )
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

#[allow(dead_code)]
fn safe_reference_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

#[allow(dead_code)]
fn canonical_reference_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn put_published_head_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    input: PublishedHeadTxnInput<'_>,
) -> Result<PublishedHeadTxnReceipt, StorageError> {
    if owner_digest.is_empty() || input.resource_id.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    let value = HeadValue {
        session_ref: ExactRefDto {
            kind: input.session_kind.to_string(),
            id: input.session_id.to_string(),
            revision: input.session_revision,
        },
        manifest_digest: input.manifest_digest.to_string(),
        retention: input.retention,
        revision: input.resource_revision,
    };
    let bytes = encode(&value)?;
    let digest = digest_of(&bytes);

    let replay = replay_or_conflict(
        transaction,
        owner_digest,
        HEAD_OP,
        input.idempotency_key,
        input.fingerprint,
    )
    .map_err(|error| match error {
        StorageError::Corrupt => StorageError::ReconciliationRequired,
        other => other,
    })?;
    if let Some(receipt) = replay {
        let revision = receipt
            .parse::<u32>()
            .map_err(|_| StorageError::ReconciliationRequired)?;
        let row = get_record_in_transaction(
            transaction,
            owner_digest,
            RESERVED_RESOURCE_HEAD_KIND,
            input.resource_id,
        )
        .map_err(|error| match error {
            StorageError::Corrupt => StorageError::ReconciliationRequired,
            other => other,
        })?
        .ok_or(StorageError::ReconciliationRequired)?;
        if revision == 0
            || row.revision != revision
            || row.codec_id != HEAD_CODEC
            || row.codec_version != 1
            || row.deleted
            || row.value.as_deref() != Some(bytes.as_slice())
            || row.value_digest.as_deref() != Some(digest.as_str())
        {
            return Err(StorageError::ReconciliationRequired);
        }
        return Ok(PublishedHeadTxnReceipt {
            revision,
            replayed: true,
        });
    }

    let current = get_record_in_transaction(
        transaction,
        owner_digest,
        RESERVED_RESOURCE_HEAD_KIND,
        input.resource_id,
    )?;
    let current_revision = current.as_ref().map(|row| row.revision).unwrap_or(0);
    if current_revision != input.expected_revision {
        return Err(StorageError::RevisionConflict { current_revision });
    }
    let next = current_revision + 1;
    upsert_record_in_transaction(
        transaction,
        owner_digest,
        RESERVED_RESOURCE_HEAD_KIND,
        input.resource_id,
        next,
        HEAD_CODEC,
        1,
        Some(&bytes),
        Some(&digest),
        false,
    )?;
    insert_idempotency(
        transaction,
        owner_digest,
        HEAD_OP,
        input.idempotency_key,
        input.fingerprint,
        &next.to_string(),
    )?;
    let _ = input.clock;
    Ok(PublishedHeadTxnReceipt {
        revision: next,
        replayed: false,
    })
}

pub fn commit_dispatched_with_use(
    store: &SqliteStore,
    input: FenceInput<'_>,
) -> Result<(u32, u32), StorageError> {
    if input.bindings.is_empty() || input.bindings.len() > 32 {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        if let Some(receipt) = replay_or_conflict(
            transaction,
            input.owner_digest,
            FENCE_OP,
            input.idempotency_key,
            input.fingerprint,
        )? {
            let opened = receipt.parse::<u32>().unwrap_or(1);
            return Ok((opened, input.expected_aggregate_revision + 1));
        }
        for binding in input.bindings {
            let head_row = get_record_in_transaction(
                transaction,
                input.owner_digest,
                RESERVED_RESOURCE_HEAD_KIND,
                binding.resource_id,
            )?;
            let gate_row = get_record_in_transaction(
                transaction,
                input.owner_digest,
                RESERVED_RESOURCE_REFGATE_KIND,
                binding.resource_id,
            )?;
            let Some(head_row) = head_row else {
                return Err(StorageError::NotFound);
            };
            let Some(bytes) = head_row.value else {
                return Err(StorageError::ReconciliationRequired);
            };
            let head: HeadValue =
                serde_json::from_slice(&bytes).map_err(|_| StorageError::ReconciliationRequired)?;
            if let Some(gate_row) = gate_row {
                if let Some(gate_bytes) = gate_row.value {
                    let gate: GateValue = serde_json::from_slice(&gate_bytes)
                        .map_err(|_| StorageError::ReconciliationRequired)?;
                    if gate.state == "closed" {
                        return Err(StorageError::NotFound);
                    }
                }
            }
            if head.session_ref.id != binding.session_id
                || head.session_ref.revision != binding.session_revision
                || head.revision != binding.resource_revision
            {
                return Err(StorageError::NotFound);
            }
            if let RetentionDto::Until { expires_at_ms } = head.retention {
                if expires_at_ms <= input.clock.wall_time_ms {
                    return Err(StorageError::ResourceExpired);
                }
            }
            if head.manifest_digest != binding.manifest_digest
                || head.session_ref.id != input.session_id
            {
                return Err(StorageError::ReconciliationRequired);
            }
            let open: i64 = transaction
                .query_row(
                    "SELECT COUNT(*) FROM resource_use_index
                     WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3
                       AND attempt_id = ?4 AND state = 'open'",
                    params![
                        input.owner_digest,
                        binding.resource_id,
                        to_i64(u64::from(binding.resource_revision))?,
                        input.attempt_id
                    ],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)?;
            if open > 0 {
                return Err(StorageError::RevisionConflict {
                    current_revision: 1,
                });
            }
        }
        for binding in input.bindings {
            let use_id = format!(
                "{}\0{}\0{}",
                input.attempt_id, binding.resource_id, binding.resource_revision
            );
            let use_value = UseValue {
                r#ref: ExactRefDto {
                    kind: "result-resource".into(),
                    id: binding.resource_id.into(),
                    revision: binding.resource_revision,
                },
                session_ref: ExactRefDto {
                    kind: "session".into(),
                    id: binding.session_id.into(),
                    revision: binding.session_revision,
                },
                attempt_ref: ExactRefDto {
                    kind: "attempt".into(),
                    id: input.attempt_id.into(),
                    revision: 1,
                },
                purpose: input.purpose.into(),
                use_guard_digest: binding.use_guard_digest.into(),
                batch_guard_digest: input.batch_guard_digest.into(),
                state: "open".into(),
            };
            let bytes = encode(&use_value)?;
            let digest = digest_of(&bytes);
            upsert_record_in_transaction(
                transaction,
                input.owner_digest,
                RESERVED_RESOURCE_USE_KIND,
                &use_id,
                1,
                USE_CODEC,
                1,
                Some(&bytes),
                Some(&digest),
                false,
            )?;
            transaction
                .execute(
                    "INSERT INTO resource_use_index
                     (owner_digest, resource_id, resource_rev, attempt_id, state)
                     VALUES (?1, ?2, ?3, ?4, 'open')
                     ON CONFLICT(owner_digest, resource_id, resource_rev, attempt_id)
                     DO UPDATE SET state = 'open'",
                    params![
                        input.owner_digest,
                        binding.resource_id,
                        to_i64(u64::from(binding.resource_revision))?,
                        input.attempt_id
                    ],
                )
                .map_err(|_| StorageError::Unavailable)?;
        }
        #[cfg(test)]
        {
            let hit = FAILPOINT
                .with(|cell| cell.get() == Some(ResourceReferenceFailpoint::AfterOpenBeforeCas));
            if hit {
                return Err(StorageError::Unavailable);
            }
        }
        let opened = u32::try_from(input.bindings.len()).unwrap_or(0);
        let put = OpaquePut {
            id: input.aggregate_id,
            expected_revision: input.expected_aggregate_revision,
            codec_id: input.aggregate_codec_id,
            value: input.aggregate_value,
        };
        let revision = cas_kind(transaction, input.owner_digest, AGGREGATE_KIND, &put)?;
        insert_idempotency(
            transaction,
            input.owner_digest,
            FENCE_OP,
            input.idempotency_key,
            input.fingerprint,
            &opened.to_string(),
        )?;
        Ok((opened, revision))
    })
}

pub fn close_attempt_uses(
    store: &SqliteStore,
    input: CloseInput<'_>,
) -> Result<(u32, Option<u32>), StorageError> {
    store.immediate(|transaction| {
        if let Some(receipt) = replay_or_conflict(
            transaction,
            input.owner_digest,
            CLOSE_OP,
            input.idempotency_key,
            input.fingerprint,
        )? {
            let parsed: CloseReceipt =
                serde_json::from_str(&receipt).map_err(|_| StorageError::ReconciliationRequired)?;
            return Ok((parsed.closed, parsed.aggregate_revision));
        }
        let mut rows = transaction
            .prepare(
                "SELECT resource_id, resource_rev FROM resource_use_index
                 WHERE owner_digest = ?1 AND attempt_id = ?2 AND state = 'open'",
            )
            .map_err(|_| StorageError::Unavailable)?;
        let open_rows: Vec<(String, i64)> = rows
            .query_map(params![input.owner_digest, input.attempt_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })
            .map_err(|_| StorageError::Unavailable)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StorageError::Unavailable)?;
        drop(rows);
        for (resource_id, resource_rev) in &open_rows {
            let use_id = format!("{}\0{}\0{}", input.attempt_id, resource_id, resource_rev);
            if let Some(existing) = get_record_in_transaction(
                transaction,
                input.owner_digest,
                RESERVED_RESOURCE_USE_KIND,
                &use_id,
            )? {
                if let Some(bytes) = existing.value {
                    let mut value: UseValue = serde_json::from_slice(&bytes)
                        .map_err(|_| StorageError::ReconciliationRequired)?;
                    value.state = "closed".into();
                    let encoded = encode(&value)?;
                    let digest = digest_of(&encoded);
                    upsert_record_in_transaction(
                        transaction,
                        input.owner_digest,
                        RESERVED_RESOURCE_USE_KIND,
                        &use_id,
                        existing.revision.saturating_add(1).max(1),
                        USE_CODEC,
                        1,
                        Some(&encoded),
                        Some(&digest),
                        false,
                    )?;
                }
            }
        }
        let closed = transaction
            .execute(
                "UPDATE resource_use_index SET state = 'closed'
                 WHERE owner_digest = ?1 AND attempt_id = ?2 AND state = 'open'",
                params![input.owner_digest, input.attempt_id],
            )
            .map_err(|_| StorageError::Unavailable)?;
        let mut revision = None;
        if let Some(put) = input.aggregate {
            revision = Some(cas_kind(
                transaction,
                input.owner_digest,
                AGGREGATE_KIND,
                &put,
            )?);
        }
        let receipt = CloseReceipt {
            closed: u32::try_from(closed).unwrap_or(0),
            aggregate_revision: revision,
        };
        insert_idempotency(
            transaction,
            input.owner_digest,
            CLOSE_OP,
            input.idempotency_key,
            input.fingerprint,
            &serde_json::to_string(&receipt).map_err(|_| StorageError::Unavailable)?,
        )?;
        let _ = input.clock;
        Ok((receipt.closed, receipt.aggregate_revision))
    })
}

pub fn prepare_published_purge(
    store: &SqliteStore,
    input: PurgeInput<'_>,
) -> Result<(), StorageError> {
    store.immediate(|transaction| {
        if replay_or_conflict(
            transaction,
            input.owner_digest,
            PURGE_OP,
            input.idempotency_key,
            input.fingerprint,
        )?
        .is_some()
        {
            return Ok(());
        }
        let open: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM resource_use_index
                 WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3 AND state = 'open'",
                params![
                    input.owner_digest,
                    input.resource_id,
                    to_i64(u64::from(input.resource_revision))?
                ],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        if open > 0 {
            return Err(StorageError::ResourceInUse);
        }
        let gate = GateValue {
            state: "closed".into(),
        };
        let bytes = encode(&gate)?;
        let digest = digest_of(&bytes);
        upsert_record_in_transaction(
            transaction,
            input.owner_digest,
            RESERVED_RESOURCE_REFGATE_KIND,
            input.resource_id,
            1,
            GATE_CODEC,
            1,
            Some(&bytes),
            Some(&digest),
            false,
        )?;
        if let Some(put) = input.retention_control {
            cas_kind(transaction, input.owner_digest, "result-resource.retention", &put)?;
        }
        if let Some(put) = input.command_fact {
            cas_kind(transaction, input.owner_digest, "operation-command-fact", &put)?;
        }
        insert_idempotency(
            transaction,
            input.owner_digest,
            PURGE_OP,
            input.idempotency_key,
            input.fingerprint,
            "closed",
        )?;
        let _ = input.clock;
        Ok(())
    })
}

pub fn inspect_open(
    store: &SqliteStore,
    owner_digest: &str,
    resource_id: &str,
    resource_revision: u32,
) -> Result<&'static str, StorageError> {
    store.immediate(|transaction| {
        let open: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM resource_use_index
                 WHERE owner_digest = ?1 AND resource_id = ?2 AND resource_rev = ?3 AND state = 'open'",
                params![
                    owner_digest,
                    resource_id,
                    to_i64(u64::from(resource_revision))?
                ],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(if open > 0 { "in-use" } else { "none" })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SqliteStore;
    use std::{fs, path::Path, time::SystemTime};

    const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const FINGERPRINT: &str =
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const MANIFEST: &str =
        "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332";
    const USE_GUARD: &str =
        "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb";
    const BATCH: &str = "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869";

    fn clock() -> MutationClock<'static> {
        MutationClock {
            wall_time_ms: 1000,
            monotonic_ms: 1000,
            fingerprint: "clock-main",
        }
    }

    #[test]
    fn failpoint_rolls_back_open_uses() {
        let store = SqliteStore::open_in_memory().expect("store");
        put_published_head(
            &store,
            PublishedHeadInput {
                owner_digest: OWNER,
                resource_id: "resource-one",
                resource_revision: 1,
                session_kind: "session",
                session_id: "session-main",
                session_revision: 1,
                manifest_digest: MANIFEST,
                retention: RetentionDto::Session,
                expected_revision: 0,
                idempotency_key: "h4",
                fingerprint: FINGERPRINT,
                clock: clock(),
            },
        )
        .expect("head");
        set_test_failpoint(Some(ResourceReferenceFailpoint::AfterOpenBeforeCas));
        let binding = BindingInput {
            resource_id: "resource-one",
            resource_revision: 1,
            session_id: "session-main",
            session_revision: 1,
            manifest_digest: MANIFEST,
            use_guard_digest: USE_GUARD,
        };
        let error = commit_dispatched_with_use(
            &store,
            FenceInput {
                owner_digest: OWNER,
                aggregate_id: "operation-one",
                expected_aggregate_revision: 0,
                aggregate_codec_id: "prologue.operation.aggregate",
                aggregate_value: b"aggregate-v1",
                attempt_id: "attempt-one",
                session_id: "session-main",
                session_revision: 1,
                purpose: "model-input",
                bindings: std::slice::from_ref(&binding),
                batch_guard_digest: BATCH,
                idempotency_key: "f4",
                fingerprint: FINGERPRINT,
                clock: clock(),
            },
        )
        .expect_err("failpoint");
        assert_eq!(error, StorageError::Unavailable);
        set_test_failpoint(None);
        assert_eq!(
            inspect_open(&store, OWNER, "resource-one", 1).expect("inspect"),
            "none"
        );
    }

    #[test]
    fn published_head_write_session_reports_commit_and_replay() {
        let store = SqliteStore::open_in_memory().expect("store");
        let handle = crate::transaction::attach(&store, OWNER).expect("attach");
        let first = handle
            .write(|session| {
                put_published_head_in_write_session(
                    session,
                    PublishedHeadTxnInput {
                        resource_id: "resource-session-helper",
                        resource_revision: 1,
                        session_kind: "session",
                        session_id: "session-main",
                        session_revision: 1,
                        manifest_digest: MANIFEST,
                        retention: RetentionDto::Session,
                        expected_revision: 0,
                        idempotency_key: "head-session-helper",
                        fingerprint: FINGERPRINT,
                        clock: clock(),
                    },
                )
            })
            .expect("first");
        assert_eq!(first.revision, 1);
        assert!(!first.replayed);
        let replay = handle
            .write(|session| {
                put_published_head_in_write_session(
                    session,
                    PublishedHeadTxnInput {
                        resource_id: "resource-session-helper",
                        resource_revision: 1,
                        session_kind: "session",
                        session_id: "session-main",
                        session_revision: 1,
                        manifest_digest: MANIFEST,
                        retention: RetentionDto::Session,
                        expected_revision: 0,
                        idempotency_key: "head-session-helper",
                        fingerprint: FINGERPRINT,
                        clock: clock(),
                    },
                )
            })
            .expect("replay");
        assert_eq!(replay.revision, 1);
        assert!(replay.replayed);
    }

    fn published_head_read_relation<'a>(
        retention: &'a RetentionDto,
    ) -> PublishedHeadReadRelation<'a> {
        PublishedHeadReadRelation {
            resource_id: "resource-read-relation",
            resource_revision: 1,
            session_kind: "session",
            session_id: "session-main",
            session_revision: 1,
            manifest_digest: MANIFEST,
            retention,
        }
    }

    fn published_head_read_relation_put(store: &SqliteStore, retention: RetentionDto) {
        put_published_head(
            store,
            PublishedHeadInput {
                owner_digest: OWNER,
                resource_id: "resource-read-relation",
                resource_revision: 1,
                session_kind: "session",
                session_id: "session-main",
                session_revision: 1,
                manifest_digest: MANIFEST,
                retention,
                expected_revision: 0,
                idempotency_key: "head-read-relation",
                fingerprint: FINGERPRINT,
                clock: clock(),
            },
        )
        .expect("published head");
    }

    fn published_head_read_relation_verify(
        store: &SqliteStore,
        relation: PublishedHeadReadRelation<'_>,
    ) -> Result<(), StorageError> {
        let handle = crate::transaction::attach(store, OWNER).expect("attach");
        handle.read(|session| verify_published_head_in_read_session(session, relation))
    }

    fn published_head_read_relation_bytes(value: HeadValue) -> Vec<u8> {
        encode(&value).expect("encode")
    }

    fn published_head_read_relation_value(retention: RetentionDto) -> HeadValue {
        HeadValue {
            session_ref: ExactRefDto {
                kind: "session".into(),
                id: "session-main".into(),
                revision: 1,
            },
            manifest_digest: MANIFEST.into(),
            retention,
            revision: 1,
        }
    }

    fn published_head_read_relation_overwrite(
        store: &SqliteStore,
        row_revision: u32,
        codec_id: &str,
        codec_version: u32,
        value: Option<&[u8]>,
        value_digest: Option<&str>,
        deleted: bool,
    ) {
        store
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RESERVED_RESOURCE_HEAD_KIND,
                    "resource-read-relation",
                    row_revision,
                    codec_id,
                    codec_version,
                    value,
                    value_digest,
                    deleted,
                )
            })
            .expect("overwrite head");
    }

    fn published_head_read_relation_path() -> std::path::PathBuf {
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        std::env::temp_dir().join(format!(
            "prologue-item02-038-{}-{nonce}.sqlite3",
            std::process::id()
        ))
    }

    fn published_head_read_relation_remove_store(path: &Path) {
        let _ = fs::remove_file(path);
        let _ = fs::remove_file(format!("{}-wal", path.display()));
        let _ = fs::remove_file(format!("{}-shm", path.display()));
    }

    #[test]
    fn published_head_read_relation_exact_success_and_reopen() {
        let retention = RetentionDto::Session;
        let store = SqliteStore::open_in_memory().expect("store");
        published_head_read_relation_put(&store, retention.clone());
        published_head_read_relation_verify(&store, published_head_read_relation(&retention))
            .expect("exact relation");

        for expires_at_ms in [1_774_915_200_000, 9_007_199_254_740_991] {
            let retention = RetentionDto::Until { expires_at_ms };
            let store = SqliteStore::open_in_memory().expect("until store");
            published_head_read_relation_put(&store, retention.clone());
            published_head_read_relation_verify(&store, published_head_read_relation(&retention))
                .expect("until relation");
        }

        let path = published_head_read_relation_path();
        published_head_read_relation_remove_store(&path);
        {
            let store = SqliteStore::open(&path).expect("file store");
            published_head_read_relation_put(&store, retention.clone());
        }
        {
            let reopened = SqliteStore::open(&path).expect("reopen");
            published_head_read_relation_verify(
                &reopened,
                published_head_read_relation(&retention),
            )
            .expect("reopened relation");
        }
        published_head_read_relation_remove_store(&path);
    }

    #[test]
    fn published_head_read_relation_rejects_invalid_caller_grammar_before_read() {
        let store = SqliteStore::open_in_memory().expect("store");
        let session = RetentionDto::Session;
        let until_too_large = RetentionDto::Until {
            expires_at_ms: 9_007_199_254_740_992,
        };
        let mut cases = Vec::new();

        let mut relation = published_head_read_relation(&session);
        relation.resource_id = "unsafe/id";
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.resource_revision = 0;
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.resource_revision = u32::MAX;
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.session_kind = "attempt";
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.session_id = "unsafe/id";
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.session_revision = 0;
        cases.push(relation);
        let mut relation = published_head_read_relation(&session);
        relation.manifest_digest =
            "sha256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        cases.push(relation);
        cases.push(published_head_read_relation(&until_too_large));

        for relation in cases {
            assert_eq!(
                published_head_read_relation_verify(&store, relation).expect_err("invalid caller"),
                StorageError::OptionsInvalid
            );
        }
    }

    #[test]
    fn published_head_read_relation_rejects_missing_deleted_and_row_shape_drift() {
        let store = SqliteStore::open_in_memory().expect("store");
        let retention = RetentionDto::Session;
        let relation = || published_head_read_relation(&retention);
        assert_eq!(
            published_head_read_relation_verify(&store, relation()).expect_err("missing"),
            StorageError::ReconciliationRequired
        );

        let bytes = published_head_read_relation_bytes(published_head_read_relation_value(
            retention.clone(),
        ));
        let digest = digest_of(&bytes);
        let cases = [
            (1, HEAD_CODEC, 1, None, None, true),
            (
                2,
                HEAD_CODEC,
                1,
                Some(bytes.as_slice()),
                Some(digest.as_str()),
                false,
            ),
            (
                1,
                "prologue.result-resource-head.v2",
                1,
                Some(bytes.as_slice()),
                Some(digest.as_str()),
                false,
            ),
            (
                1,
                HEAD_CODEC,
                2,
                Some(bytes.as_slice()),
                Some(digest.as_str()),
                false,
            ),
            (1, HEAD_CODEC, 1, None, Some(digest.as_str()), false),
            (1, HEAD_CODEC, 1, Some(bytes.as_slice()), None, false),
            (
                1,
                HEAD_CODEC,
                1,
                Some(bytes.as_slice()),
                Some(MANIFEST),
                false,
            ),
        ];
        for (row_revision, codec, version, value, value_digest, deleted) in cases {
            published_head_read_relation_overwrite(
                &store,
                row_revision,
                codec,
                version,
                value,
                value_digest,
                deleted,
            );
            assert_eq!(
                published_head_read_relation_verify(&store, relation())
                    .expect_err("row shape drift"),
                StorageError::ReconciliationRequired
            );
        }
    }

    #[test]
    fn published_head_read_relation_rejects_malformed_noncanonical_and_extra_field_bytes() {
        let store = SqliteStore::open_in_memory().expect("store");
        let retention = RetentionDto::Session;
        let relation = || published_head_read_relation(&retention);
        let canonical = published_head_read_relation_bytes(published_head_read_relation_value(
            retention.clone(),
        ));
        let mut noncanonical = b" ".to_vec();
        noncanonical.extend_from_slice(&canonical);
        let mut extra: serde_json::Value =
            serde_json::from_slice(&canonical).expect("canonical JSON");
        extra
            .as_object_mut()
            .expect("head object")
            .insert("extra".into(), serde_json::Value::Bool(true));
        let extra = serde_json::to_vec(&extra).expect("extra JSON");

        for bytes in [b"{".to_vec(), noncanonical, extra] {
            let digest = digest_of(&bytes);
            published_head_read_relation_overwrite(
                &store,
                1,
                HEAD_CODEC,
                1,
                Some(&bytes),
                Some(&digest),
                false,
            );
            assert_eq!(
                published_head_read_relation_verify(&store, relation())
                    .expect_err("noncanonical bytes"),
                StorageError::ReconciliationRequired
            );
        }
    }

    #[test]
    fn published_head_read_relation_rejects_every_decoded_relation_drift() {
        let store = SqliteStore::open_in_memory().expect("store");
        let expected_retention = RetentionDto::Session;
        let mut values = Vec::new();

        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.revision = 2;
        values.push(value);
        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.session_ref.kind = "attempt".into();
        values.push(value);
        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.session_ref.id = "session-other".into();
        values.push(value);
        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.session_ref.revision = 2;
        values.push(value);
        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.manifest_digest = FINGERPRINT.into();
        values.push(value);
        let mut value = published_head_read_relation_value(expected_retention.clone());
        value.retention = RetentionDto::Pinned;
        values.push(value);

        for value in values {
            let bytes = published_head_read_relation_bytes(value);
            let digest = digest_of(&bytes);
            published_head_read_relation_overwrite(
                &store,
                1,
                HEAD_CODEC,
                1,
                Some(&bytes),
                Some(&digest),
                false,
            );
            assert_eq!(
                published_head_read_relation_verify(
                    &store,
                    published_head_read_relation(&expected_retention),
                )
                .expect_err("decoded relation drift"),
                StorageError::ReconciliationRequired
            );
        }

        let stored_until = RetentionDto::Until {
            expires_at_ms: 1000,
        };
        let expected_until = RetentionDto::Until {
            expires_at_ms: 1001,
        };
        let bytes =
            published_head_read_relation_bytes(published_head_read_relation_value(stored_until));
        let digest = digest_of(&bytes);
        published_head_read_relation_overwrite(
            &store,
            1,
            HEAD_CODEC,
            1,
            Some(&bytes),
            Some(&digest),
            false,
        );
        assert_eq!(
            published_head_read_relation_verify(
                &store,
                published_head_read_relation(&expected_until),
            )
            .expect_err("expiry drift"),
            StorageError::ReconciliationRequired
        );
    }
}
