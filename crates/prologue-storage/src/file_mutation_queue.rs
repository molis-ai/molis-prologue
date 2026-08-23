//! Durable unstarted file mutation queue. Generic Atomic commit/list
//! reject this kind. This module does not wrap the Host-private
//! process-private queue table.

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

use crate::{SqliteStore, StorageError, sqlite::to_u64};

pub const MAX_ROWS_PER_AUTHORITY: usize = 16384;
const DIGEST_PREFIX: &str = "sha256:";
const ITEM_PREFIX: &str = "qitem:";
const ITEM_KIND: &str = "file-mutation-queue-item";
const QUEUE_VERSION: &str = "file-mutation-queue-v1";
const MAX_REVISION: u64 = 2_147_483_647;
const QUEUED: &str = "queued";
const CANCELLED: &str = "cancelled";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct QueueAuthority {
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct QueueFault {
    pub code: &'static str,
}

impl QueueFault {
    pub const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, PartialEq, Eq)]
struct QueueBinding {
    root_id: String,
    root_revision: u32,
    path_identity_fingerprint: String,
    operation_id: String,
    operation_revision: u32,
    expected_target_fingerprint: String,
}

struct ApplyFacts {
    binding: QueueBinding,
    idempotency_key: String,
}

struct QueueRow {
    item_id: String,
    binding: QueueBinding,
    enqueue_seq: i64,
    status: String,
}

enum Outcome {
    Snapshot(Value),
    Fault(&'static str),
}

fn map_storage(error: StorageError) -> QueueFault {
    match error {
        StorageError::OptionsInvalid => QueueFault::new("QUEUE_INPUT_INVALID"),
        StorageError::IdempotencyConflict => QueueFault::new("QUEUE_IDEMPOTENCY_CONFLICT"),
        StorageError::NotFound => QueueFault::new("QUEUE_ITEM_NOT_FOUND"),
        StorageError::Corrupt => QueueFault::new("QUEUE_PROTOCOL_INVALID"),
        _ => QueueFault::new("QUEUE_UNAVAILABLE"),
    }
}

fn finish(result: Result<Outcome, StorageError>) -> Result<Value, QueueFault> {
    match result {
        Ok(Outcome::Snapshot(value)) => Ok(value),
        Ok(Outcome::Fault(code)) => Err(QueueFault::new(code)),
        Err(error) => Err(map_storage(error)),
    }
}

fn canonical_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with(DIGEST_PREFIX)
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-' | b'/')
        })
}

fn validate_authority(authority: &QueueAuthority) -> Result<(), QueueFault> {
    if !canonical_digest(&authority.owner_digest)
        || !safe_identifier(&authority.runtime_instance)
        || !safe_identifier(&authority.host_instance_epoch)
    {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(())
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, QueueFault> {
    let object = value
        .as_object()
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(object)
}

fn decode_u64(value: Option<&Value>) -> Result<u64, QueueFault> {
    let value = value.ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    value.as_u64().ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, QueueFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), QueueFault> {
    let object = exact(
        value.ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    let found_kind = object
        .get("kind")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if found_kind != kind {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let id = object
        .get("id")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if !safe_identifier(id) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok((id.to_owned(), decode_revision(object.get("revision"))?))
}

fn decode_apply(payload: &Value) -> Result<ApplyFacts, QueueFault> {
    let object = exact(
        payload,
        &[
            "schemaVersion",
            "rootRef",
            "pathIdentityFingerprint",
            "operationRef",
            "expectedTargetFingerprint",
            "idempotencyKey",
        ],
    )?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (root_id, root_revision) = decode_shape_ref(object.get("rootRef"), "authorized-root")?;
    let path_identity_fingerprint = object
        .get("pathIdentityFingerprint")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    let expected_target_fingerprint = object
        .get("expectedTargetFingerprint")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if !canonical_digest(path_identity_fingerprint)
        || !canonical_digest(expected_target_fingerprint)
    {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (operation_id, operation_revision) =
        decode_shape_ref(object.get("operationRef"), "operation")?;
    let idempotency_key = object
        .get("idempotencyKey")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if !safe_identifier(idempotency_key) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(ApplyFacts {
        binding: QueueBinding {
            root_id,
            root_revision,
            path_identity_fingerprint: path_identity_fingerprint.to_owned(),
            operation_id,
            operation_revision,
            expected_target_fingerprint: expected_target_fingerprint.to_owned(),
        },
        idempotency_key: idempotency_key.to_owned(),
    })
}

fn decode_inspect(payload: &Value) -> Result<String, QueueFault> {
    let object = exact(payload, &["schemaVersion", "ref"])?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (item_id, revision) = decode_shape_ref(object.get("ref"), ITEM_KIND)?;
    if revision != 1 || !item_id.starts_with(ITEM_PREFIX) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok(item_id)
}

fn decode_revoke(payload: &Value) -> Result<(String, String), QueueFault> {
    let object = exact(payload, &["schemaVersion", "ref", "idempotencyKey"])?;
    if object.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let (item_id, revision) = decode_shape_ref(object.get("ref"), ITEM_KIND)?;
    if revision != 1 || !item_id.starts_with(ITEM_PREFIX) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    let idempotency_key = object
        .get("idempotencyKey")
        .and_then(Value::as_str)
        .ok_or(QueueFault::new("QUEUE_INPUT_INVALID"))?;
    if !safe_identifier(idempotency_key) {
        return Err(QueueFault::new("QUEUE_INPUT_INVALID"));
    }
    Ok((item_id, idempotency_key.to_owned()))
}

fn mint_item_id(authority: &QueueAuthority, facts: &ApplyFacts) -> String {
    let mut hasher = Sha256::new();
    hasher.update(authority.owner_digest.as_bytes());
    hasher.update(b"\0");
    hasher.update(authority.runtime_instance.as_bytes());
    hasher.update(b"\0");
    hasher.update(authority.host_instance_epoch.as_bytes());
    hasher.update(b"\0");
    hasher.update(facts.idempotency_key.as_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.root_id.as_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.root_revision.to_le_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.path_identity_fingerprint.as_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.operation_id.as_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.operation_revision.to_le_bytes());
    hasher.update(b"\0");
    hasher.update(facts.binding.expected_target_fingerprint.as_bytes());
    format!("{ITEM_PREFIX}{}", URL_SAFE_NO_PAD.encode(hasher.finalize()))
}

fn json_kind_ref(kind: &str, id: &str, revision: u32) -> Value {
    let mut reference = Map::new();
    reference.insert("kind".to_owned(), Value::String(kind.to_owned()));
    reference.insert("id".to_owned(), Value::String(id.to_owned()));
    reference.insert("revision".to_owned(), Value::from(revision));
    Value::Object(reference)
}

fn snapshot(row: &QueueRow, position: Option<u32>) -> Value {
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "queueVersion".to_owned(),
        Value::String(QUEUE_VERSION.to_owned()),
    );
    output.insert("ref".to_owned(), json_kind_ref(ITEM_KIND, &row.item_id, 1));
    output.insert(
        "rootRef".to_owned(),
        json_kind_ref(
            "authorized-root",
            &row.binding.root_id,
            row.binding.root_revision,
        ),
    );
    output.insert(
        "pathIdentityFingerprint".to_owned(),
        Value::String(row.binding.path_identity_fingerprint.clone()),
    );
    output.insert(
        "operationRef".to_owned(),
        json_kind_ref(
            "operation",
            &row.binding.operation_id,
            row.binding.operation_revision,
        ),
    );
    output.insert(
        "expectedTargetFingerprint".to_owned(),
        Value::String(row.binding.expected_target_fingerprint.clone()),
    );
    output.insert(
        "queuePosition".to_owned(),
        match position {
            Some(rank) => Value::from(rank),
            None => Value::Null,
        },
    );
    output.insert("status".to_owned(), Value::String(row.status.clone()));
    Value::Object(output)
}

fn load_row(
    transaction: &Transaction<'_>,
    authority: &QueueAuthority,
    item_id: &str,
) -> Result<Option<QueueRow>, StorageError> {
    let loaded = transaction
        .query_row(
            "SELECT item_id, root_id, root_revision, path_identity_fingerprint,
                    operation_id, operation_revision, expected_target_fingerprint,
                    enqueue_seq, status
             FROM file_mutation_queue_items
             WHERE owner_digest = ?1 AND runtime_instance = ?2
               AND host_instance_epoch = ?3 AND item_id = ?4",
            params![
                authority.owner_digest,
                authority.runtime_instance,
                authority.host_instance_epoch,
                item_id
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, i64>(7)?,
                    row.get::<_, String>(8)?,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    loaded
        .map(
            |(
                item_id,
                root_id,
                root_revision,
                path_identity_fingerprint,
                operation_id,
                operation_revision,
                expected_target_fingerprint,
                enqueue_seq,
                status,
            )| {
                Ok(QueueRow {
                    item_id,
                    binding: QueueBinding {
                        root_id,
                        root_revision: u32::try_from(to_u64(root_revision)?)
                            .map_err(|_| StorageError::Corrupt)?,
                        path_identity_fingerprint,
                        operation_id,
                        operation_revision: u32::try_from(to_u64(operation_revision)?)
                            .map_err(|_| StorageError::Corrupt)?,
                        expected_target_fingerprint,
                    },
                    enqueue_seq,
                    status,
                })
            },
        )
        .transpose()
}

fn queue_position(
    transaction: &Transaction<'_>,
    authority: &QueueAuthority,
    row: &QueueRow,
) -> Result<Option<u32>, StorageError> {
    if row.status != QUEUED {
        return Ok(None);
    }
    let ahead: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM file_mutation_queue_items
             WHERE owner_digest = ?1 AND runtime_instance = ?2
               AND host_instance_epoch = ?3
               AND root_id = ?4 AND root_revision = ?5
               AND path_identity_fingerprint = ?6
               AND status = ?7 AND enqueue_seq < ?8",
            params![
                authority.owner_digest,
                authority.runtime_instance,
                authority.host_instance_epoch,
                row.binding.root_id,
                i64::from(row.binding.root_revision),
                row.binding.path_identity_fingerprint,
                QUEUED,
                row.enqueue_seq
            ],
            |count| count.get(0),
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(Some((ahead as u32).saturating_add(1)))
}

fn occupied(
    transaction: &Transaction<'_>,
    authority: &QueueAuthority,
) -> Result<usize, StorageError> {
    let count: i64 = transaction
        .query_row(
            "SELECT COUNT(*) FROM file_mutation_queue_items
             WHERE owner_digest = ?1 AND runtime_instance = ?2 AND host_instance_epoch = ?3",
            params![
                authority.owner_digest,
                authority.runtime_instance,
                authority.host_instance_epoch
            ],
            |row| row.get(0),
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(count as usize)
}

pub fn apply_file_mutation_queue(
    store: &SqliteStore,
    authority: &QueueAuthority,
    payload: &Value,
) -> Result<Value, QueueFault> {
    validate_authority(authority)?;
    let facts = decode_apply(payload)?;
    let item_id = mint_item_id(authority, &facts);
    finish(store.immediate(|transaction| {
        if let Some(existing_id) = transaction
            .query_row(
                "SELECT item_id FROM file_mutation_queue_apply_keys
                 WHERE owner_digest = ?1 AND runtime_instance = ?2
                   AND host_instance_epoch = ?3 AND idempotency_key = ?4",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch,
                    facts.idempotency_key
                ],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?
        {
            let existing =
                load_row(transaction, authority, &existing_id)?.ok_or(StorageError::Corrupt)?;
            if existing.binding != facts.binding {
                return Ok(Outcome::Fault("QUEUE_IDEMPOTENCY_CONFLICT"));
            }
            let position = queue_position(transaction, authority, &existing)?;
            return Ok(Outcome::Snapshot(snapshot(&existing, position)));
        }
        if occupied(transaction, authority)? >= MAX_ROWS_PER_AUTHORITY {
            return Ok(Outcome::Fault("QUEUE_UNAVAILABLE"));
        }
        let next_seq: i64 = transaction
            .query_row(
                "SELECT COALESCE(MAX(enqueue_seq), 0) + 1 FROM file_mutation_queue_items
                 WHERE owner_digest = ?1 AND runtime_instance = ?2 AND host_instance_epoch = ?3",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch
                ],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        transaction
            .execute(
                "INSERT INTO file_mutation_queue_items (
                    owner_digest, runtime_instance, host_instance_epoch, item_id,
                    root_id, root_revision, path_identity_fingerprint,
                    operation_id, operation_revision, expected_target_fingerprint,
                    enqueue_seq, status
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch,
                    item_id,
                    facts.binding.root_id,
                    i64::from(facts.binding.root_revision),
                    facts.binding.path_identity_fingerprint,
                    facts.binding.operation_id,
                    i64::from(facts.binding.operation_revision),
                    facts.binding.expected_target_fingerprint,
                    next_seq,
                    QUEUED
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        transaction
            .execute(
                "INSERT INTO file_mutation_queue_apply_keys (
                    owner_digest, runtime_instance, host_instance_epoch, idempotency_key, item_id
                 ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch,
                    facts.idempotency_key,
                    item_id
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        let row = QueueRow {
            item_id,
            binding: facts.binding,
            enqueue_seq: next_seq,
            status: QUEUED.to_owned(),
        };
        let position = queue_position(transaction, authority, &row)?;
        Ok(Outcome::Snapshot(snapshot(&row, position)))
    }))
}

pub fn inspect_file_mutation_queue(
    store: &SqliteStore,
    authority: &QueueAuthority,
    payload: &Value,
) -> Result<Value, QueueFault> {
    validate_authority(authority)?;
    let item_id = decode_inspect(payload)?;
    finish(store.immediate(|transaction| {
        let Some(row) = load_row(transaction, authority, &item_id)? else {
            let other: i64 = transaction
                .query_row(
                    "SELECT COUNT(*) FROM file_mutation_queue_items WHERE item_id = ?1",
                    params![item_id],
                    |count| count.get(0),
                )
                .map_err(|_| StorageError::Unavailable)?;
            if other > 0 {
                return Ok(Outcome::Fault("QUEUE_AUTHORITY_INVALID"));
            }
            return Ok(Outcome::Fault("QUEUE_ITEM_NOT_FOUND"));
        };
        let position = queue_position(transaction, authority, &row)?;
        Ok(Outcome::Snapshot(snapshot(&row, position)))
    }))
}

pub fn revoke_file_mutation_queue(
    store: &SqliteStore,
    authority: &QueueAuthority,
    payload: &Value,
) -> Result<Value, QueueFault> {
    validate_authority(authority)?;
    let (item_id, idempotency_key) = decode_revoke(payload)?;
    finish(store.immediate(|transaction| {
        if let Some(bound) = transaction
            .query_row(
                "SELECT item_id FROM file_mutation_queue_revoke_keys
                 WHERE owner_digest = ?1 AND runtime_instance = ?2
                   AND host_instance_epoch = ?3 AND idempotency_key = ?4",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch,
                    idempotency_key
                ],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|_| StorageError::Unavailable)?
        {
            if bound != item_id {
                return Ok(Outcome::Fault("QUEUE_IDEMPOTENCY_CONFLICT"));
            }
        }
        let Some(mut row) = load_row(transaction, authority, &item_id)? else {
            return Ok(Outcome::Fault("QUEUE_ITEM_NOT_FOUND"));
        };
        if row.status == QUEUED {
            transaction
                .execute(
                    "UPDATE file_mutation_queue_items SET status = ?1
                     WHERE owner_digest = ?2 AND runtime_instance = ?3
                       AND host_instance_epoch = ?4 AND item_id = ?5",
                    params![
                        CANCELLED,
                        authority.owner_digest,
                        authority.runtime_instance,
                        authority.host_instance_epoch,
                        item_id
                    ],
                )
                .map_err(|_| StorageError::Unavailable)?;
            row.status = CANCELLED.to_owned();
        }
        transaction
            .execute(
                "INSERT OR IGNORE INTO file_mutation_queue_revoke_keys (
                    owner_digest, runtime_instance, host_instance_epoch, idempotency_key, item_id
                 ) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    authority.owner_digest,
                    authority.runtime_instance,
                    authority.host_instance_epoch,
                    idempotency_key,
                    item_id
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        let position = queue_position(transaction, authority, &row)?;
        Ok(Outcome::Snapshot(snapshot(&row, position)))
    }))
}
