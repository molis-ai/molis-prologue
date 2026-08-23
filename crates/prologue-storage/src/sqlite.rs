use std::{path::Path, sync::Mutex};

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum StorageError {
    #[error("RUNTIME_OPTIONS_INVALID")]
    OptionsInvalid,
    #[error("NOT_FOUND")]
    NotFound,
    #[error("REVISION_CONFLICT")]
    RevisionConflict { current_revision: u32 },
    #[error("CURSOR_INVALID")]
    CursorInvalid,
    #[error("IDEMPOTENCY_CONFLICT")]
    IdempotencyConflict,
    #[error("LEASE_HELD")]
    LeaseHeld,
    #[error("LEASE_LOST")]
    LeaseLost,
    #[error("CLOCK_UNSAFE")]
    ClockUnsafe,
    #[error("SEQUENCE_CONFLICT")]
    SequenceConflict,
    #[error("SCHEMA_NEWER_THAN_RUNTIME")]
    SchemaNewerThanRuntime,
    #[error("SCHEMA_PATH_UNAVAILABLE")]
    SchemaPathUnavailable,
    #[error("MIGRATION_LEASE_LOST")]
    MigrationLeaseLost,
    #[error("MIGRATION_STEP_FAILED")]
    MigrationStepFailed,
    #[error("KEY_NOT_FOUND")]
    KeyNotFound,
    #[error("PURGE_UNCERTAIN")]
    PurgeUncertain,
    #[error("SECURE_CONTENT_UNAVAILABLE")]
    SecureContentUnavailable,
    #[error("STORAGE_CORRUPT")]
    Corrupt,
    #[error("STORAGE_UNAVAILABLE")]
    Unavailable,
    #[error("RESOURCE_IN_USE")]
    ResourceInUse,
    #[error("RESOURCE_EXPIRED")]
    ResourceExpired,
    #[error("RECONCILIATION_REQUIRED")]
    ReconciliationRequired,
}

/// A Host-attested dual-clock reading carried by every durable mutation.
/// It is deliberately a borrowed value so callers cannot cache a mutable
/// clock fact across a transaction boundary.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MutationClock<'a> {
    pub wall_time_ms: u64,
    pub monotonic_ms: u64,
    pub fingerprint: &'a str,
}

/// Process-owned SQLite connection. Every mutation acquires this lock and starts
/// `BEGIN IMMEDIATE`, which makes CAS/idempotency/fence publication one owner.
pub struct SqliteStore {
    connection: Mutex<Connection>,
}

impl SqliteStore {
    pub fn open_in_memory() -> Result<Self, StorageError> {
        Self::from_connection(Connection::open_in_memory().map_err(|_| StorageError::Unavailable)?)
    }

    pub fn open(path: &Path) -> Result<Self, StorageError> {
        Self::from_connection(Connection::open(path).map_err(|_| StorageError::Unavailable)?)
    }

    fn from_connection(connection: Connection) -> Result<Self, StorageError> {
        connection
            .execute_batch(
                "PRAGMA foreign_keys = ON;
                 PRAGMA journal_mode = WAL;
                 PRAGMA synchronous = FULL;
                 PRAGMA busy_timeout = 5000;
                 CREATE TABLE IF NOT EXISTS atomic_records (
                    owner_digest TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    id TEXT NOT NULL,
                    revision INTEGER NOT NULL,
                    codec_id TEXT NOT NULL,
                    codec_version INTEGER NOT NULL,
                    value BLOB,
                    value_digest TEXT,
                    deleted INTEGER NOT NULL,
                    PRIMARY KEY (owner_digest, kind, id)
                 );
                 CREATE TABLE IF NOT EXISTS atomic_idempotency (
                    owner_digest TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    receipt_json TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, operation, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS journal_streams (
                    owner_digest TEXT NOT NULL,
                    stream_key TEXT NOT NULL,
                    next_offset INTEGER NOT NULL,
                    retained_identity_count INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (owner_digest, stream_key)
                 );
                 CREATE TABLE IF NOT EXISTS journal_entries (
                    owner_digest TEXT NOT NULL,
                    stream_key TEXT NOT NULL,
                    physical_offset INTEGER NOT NULL,
                    bytes BLOB NOT NULL,
                    digest TEXT NOT NULL,
                    idempotency_key TEXT,
                    input_fingerprint TEXT,
                    lease_fence INTEGER,
                    retained_relation_digest TEXT,
                    PRIMARY KEY (owner_digest, stream_key, physical_offset)
                 );
                 CREATE TABLE IF NOT EXISTS leases (
                    owner_digest TEXT NOT NULL,
                    lease_key TEXT NOT NULL,
                    holder TEXT NOT NULL,
                    fence INTEGER NOT NULL,
                    expires_at_ms INTEGER NOT NULL,
                    expires_at_monotonic_ms INTEGER NOT NULL,
                    clock_fingerprint TEXT NOT NULL,
                    last_monotonic_ms INTEGER NOT NULL,
                    PRIMARY KEY (owner_digest, lease_key)
                 );
                 CREATE TABLE IF NOT EXISTS lease_fences (
                    owner_digest TEXT NOT NULL,
                    lease_key TEXT NOT NULL,
                    max_fence INTEGER NOT NULL,
                    PRIMARY KEY (owner_digest, lease_key)
                 );
                 CREATE TABLE IF NOT EXISTS schema_state (
                    owner_digest TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    current_version INTEGER NOT NULL,
                    integrity_digest TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, namespace)
                 );
                 CREATE TABLE IF NOT EXISTS schema_steps (
                    owner_digest TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    step_id TEXT NOT NULL,
                    state TEXT NOT NULL,
                    digest TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, namespace, step_id)
                 );
                 CREATE TABLE IF NOT EXISTS schema_idempotency (
                    owner_digest TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    receipt_json TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, namespace, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS mutation_clocks (
                    owner_digest TEXT NOT NULL PRIMARY KEY,
                    wall_time_ms INTEGER NOT NULL,
                    monotonic_ms INTEGER NOT NULL,
                    clock_fingerprint TEXT NOT NULL
                 );
                 CREATE TABLE IF NOT EXISTS secure_content (
                    owner_digest TEXT NOT NULL,
                    ref_id TEXT NOT NULL,
                    revision INTEGER NOT NULL,
                    content_kind TEXT NOT NULL,
                    aad_digest TEXT NOT NULL,
                    ciphertext BLOB,
                    ciphertext_nonce BLOB,
                    wrapped_key BLOB,
                    wrapped_key_nonce BLOB,
                    destroyed INTEGER NOT NULL,
                    cleanup TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, ref_id)
                 );
                 CREATE TABLE IF NOT EXISTS secure_idempotency (
                    owner_digest TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    receipt_json TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, operation, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS secure_use_tokens (
                    token_ref TEXT NOT NULL PRIMARY KEY,
                    owner_digest TEXT NOT NULL,
                    ref_id TEXT NOT NULL,
                    purpose TEXT NOT NULL,
                    request_digest TEXT NOT NULL,
                    expires_at_monotonic_ms INTEGER NOT NULL,
                    consumed INTEGER NOT NULL
                 );
                 CREATE TABLE IF NOT EXISTS permission_snapshot_publications (
                    owner_digest TEXT NOT NULL,
                    snapshot_id TEXT NOT NULL,
                    snapshot_revision INTEGER NOT NULL CHECK (snapshot_revision = 1),
                    snapshot_value_digest TEXT NOT NULL,
                    edge_count INTEGER NOT NULL CHECK (edge_count BETWEEN 0 AND 2147483647),
                    edge_set_digest TEXT NOT NULL,
                    publication_input_fingerprint TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, snapshot_id, snapshot_revision)
                 );
                 CREATE TABLE IF NOT EXISTS permission_snapshot_rule_set_edges (
                    owner_digest TEXT NOT NULL,
                    snapshot_id TEXT NOT NULL,
                    snapshot_revision INTEGER NOT NULL CHECK (snapshot_revision = 1),
                    rule_set_id TEXT NOT NULL,
                    rule_set_revision INTEGER NOT NULL CHECK (rule_set_revision BETWEEN 1 AND 2147483647),
                    rule_set_content_digest TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, snapshot_id, snapshot_revision, rule_set_id, rule_set_revision),
                    FOREIGN KEY (owner_digest, snapshot_id, snapshot_revision)
                      REFERENCES permission_snapshot_publications(owner_digest, snapshot_id, snapshot_revision)
                      ON DELETE CASCADE
                 );
                 CREATE INDEX IF NOT EXISTS permission_snapshot_rule_set_edges_by_target
                    ON permission_snapshot_rule_set_edges
                    (owner_digest, rule_set_id, rule_set_revision, snapshot_id, snapshot_revision);
                 CREATE TABLE IF NOT EXISTS permission_rule_set_reference_guards (
                    owner_digest TEXT NOT NULL,
                    rule_set_id TEXT NOT NULL,
                    rule_set_revision INTEGER NOT NULL CHECK (rule_set_revision BETWEEN 1 AND 2147483647),
                    guard_revision INTEGER NOT NULL CHECK (guard_revision BETWEEN 1 AND 2147483647),
                    PRIMARY KEY (owner_digest, rule_set_id, rule_set_revision)
                 );
                 CREATE TABLE IF NOT EXISTS resource_use_index (
                    owner_digest TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    resource_rev INTEGER NOT NULL,
                    attempt_id TEXT NOT NULL,
                    state TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, resource_id, resource_rev, attempt_id)
                 );
                 CREATE TABLE IF NOT EXISTS resource_content_authority (
                    owner_digest TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    resource_rev INTEGER NOT NULL,
                    manifest_digest TEXT NOT NULL,
                    state TEXT NOT NULL,
                    key_blob BLOB NOT NULL,
                    destruction_receipt_digest TEXT,
                    cleanup TEXT,
                    idempotency_key TEXT NOT NULL,
                    input_fingerprint TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, resource_id, resource_rev)
                 );
                 CREATE TABLE IF NOT EXISTS resource_orphan_authority (
                    owner_digest TEXT NOT NULL,
                    stage_id TEXT NOT NULL,
                    authority_digest TEXT NOT NULL,
                    state TEXT NOT NULL,
                    key_blob BLOB NOT NULL,
                    destruction_receipt_digest TEXT,
                    cleanup TEXT,
                    last_command_fingerprint TEXT,
                    PRIMARY KEY (owner_digest, stage_id)
                 );
                 CREATE TABLE IF NOT EXISTS model_network_dispatch_claims (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    attempt_id TEXT NOT NULL,
                    attempt_revision INTEGER NOT NULL,
                    dispatch_fingerprint TEXT NOT NULL,
                    status TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, runtime_instance, attempt_id, attempt_revision)
                 );
                 CREATE TABLE IF NOT EXISTS authorization_grants (
                    owner_digest TEXT NOT NULL,
                    grant_id TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    host_instance_epoch TEXT NOT NULL,
                    session_id TEXT NOT NULL,
                    session_revision INTEGER NOT NULL,
                    operation_id TEXT NOT NULL,
                    operation_revision INTEGER NOT NULL,
                    effect_id TEXT NOT NULL,
                    effect_revision INTEGER NOT NULL,
                    effect_class TEXT NOT NULL,
                    capability_kind TEXT NOT NULL,
                    capability_operation TEXT NOT NULL,
                    implementation_kind TEXT NOT NULL,
                    implementation_id TEXT NOT NULL,
                    implementation_revision INTEGER NOT NULL,
                    input_hash TEXT NOT NULL,
                    permission_snapshot_hash TEXT NOT NULL,
                    pending_id TEXT NOT NULL,
                    pending_revision INTEGER NOT NULL,
                    responded_pending_revision INTEGER NOT NULL,
                    expires_at TEXT NOT NULL,
                    channel_proof_digest TEXT NOT NULL,
                    nonce_digest TEXT NOT NULL,
                    nonce_consumed INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    issue_idempotency_key TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, grant_id)
                 );
                 CREATE UNIQUE INDEX IF NOT EXISTS authorization_grants_issue_key
                    ON authorization_grants (owner_digest, issue_idempotency_key);
                 CREATE TABLE IF NOT EXISTS authorization_grant_revoke_keys (
                    owner_digest TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    grant_id TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS file_mutation_queue_items (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    host_instance_epoch TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    root_id TEXT NOT NULL,
                    root_revision INTEGER NOT NULL,
                    path_identity_fingerprint TEXT NOT NULL,
                    operation_id TEXT NOT NULL,
                    operation_revision INTEGER NOT NULL,
                    expected_target_fingerprint TEXT NOT NULL,
                    enqueue_seq INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, runtime_instance, host_instance_epoch, item_id)
                 );
                 CREATE TABLE IF NOT EXISTS file_mutation_queue_apply_keys (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    host_instance_epoch TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, runtime_instance, host_instance_epoch, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS file_mutation_queue_revoke_keys (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    host_instance_epoch TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, runtime_instance, host_instance_epoch, idempotency_key)
                 );",
            )
            .map_err(|_| StorageError::Unavailable)?;
        let journal_entry_columns = {
            let mut statement = connection
                .prepare("PRAGMA table_info(journal_entries)")
                .map_err(|_| StorageError::Unavailable)?;
            statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|_| StorageError::Unavailable)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| StorageError::Unavailable)?
        };
        for (name, declaration) in [
            (
                "idempotency_key",
                "ALTER TABLE journal_entries ADD COLUMN idempotency_key TEXT",
            ),
            (
                "input_fingerprint",
                "ALTER TABLE journal_entries ADD COLUMN input_fingerprint TEXT",
            ),
            (
                "lease_fence",
                "ALTER TABLE journal_entries ADD COLUMN lease_fence INTEGER",
            ),
            (
                "retained_relation_digest",
                "ALTER TABLE journal_entries ADD COLUMN retained_relation_digest TEXT",
            ),
        ] {
            if !journal_entry_columns.iter().any(|column| column == name) {
                connection
                    .execute_batch(declaration)
                    .map_err(|_| StorageError::Unavailable)?;
            }
        }
        let journal_stream_columns = {
            let mut statement = connection
                .prepare("PRAGMA table_info(journal_streams)")
                .map_err(|_| StorageError::Unavailable)?;
            statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|_| StorageError::Unavailable)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| StorageError::Unavailable)?
        };
        if !journal_stream_columns
            .iter()
            .any(|column| column == "retained_identity_count")
        {
            connection
                .execute_batch(
                    "ALTER TABLE journal_streams
                     ADD COLUMN retained_identity_count INTEGER NOT NULL DEFAULT 0",
                )
                .map_err(|_| StorageError::Unavailable)?;
        }
        connection
            .execute_batch(
                "CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_retained_identity
                 ON journal_entries(owner_digest, stream_key, idempotency_key)
                 WHERE idempotency_key IS NOT NULL;",
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    pub fn immediate<T>(
        &self,
        action: impl FnOnce(&Transaction<'_>) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        self.transact(TransactionBehavior::Immediate, action)
    }

    pub(crate) fn deferred<T>(
        &self,
        action: impl FnOnce(&Transaction<'_>) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        self.transact(TransactionBehavior::Deferred, action)
    }

    fn transact<T>(
        &self,
        behavior: TransactionBehavior,
        action: impl FnOnce(&Transaction<'_>) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        let mut connection = self
            .connection
            .lock()
            .map_err(|_| StorageError::Unavailable)?;
        let transaction = connection
            .transaction_with_behavior(behavior)
            .map_err(|_| StorageError::Unavailable)?;
        match action(&transaction) {
            Ok(value) => {
                transaction
                    .commit()
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(value)
            }
            Err(error) => {
                let _ = transaction.rollback();
                Err(error)
            }
        }
    }
}

pub(crate) fn to_i64(value: u64) -> Result<i64, StorageError> {
    i64::try_from(value).map_err(|_| StorageError::OptionsInvalid)
}

pub(crate) fn to_u64(value: i64) -> Result<u64, StorageError> {
    u64::try_from(value).map_err(|_| StorageError::Corrupt)
}

fn clock_to_i64(value: u64) -> Result<i64, StorageError> {
    i64::try_from(value).map_err(|_| StorageError::ClockUnsafe)
}

/// Revalidates the monotonic epoch in the same transaction as the mutation it
/// authorizes. A rejected operation rolls this update back with its business
/// mutation, so a failed request cannot poison a later valid clock fact.
pub(crate) fn assert_mutation_clock(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    clock: MutationClock<'_>,
) -> Result<(), StorageError> {
    if owner_digest.is_empty() || clock.fingerprint.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    let current: Option<(i64, i64, String)> = transaction
        .query_row(
            "SELECT wall_time_ms, monotonic_ms, clock_fingerprint
             FROM mutation_clocks WHERE owner_digest = ?1",
            [owner_digest],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    if let Some((wall_time_ms, monotonic_ms, fingerprint)) = current {
        if fingerprint != clock.fingerprint
            || clock.wall_time_ms < to_u64(wall_time_ms)?
            || clock.monotonic_ms < to_u64(monotonic_ms)?
        {
            return Err(StorageError::ClockUnsafe);
        }
    }
    let wall_time_ms = clock_to_i64(clock.wall_time_ms)?;
    let monotonic_ms = clock_to_i64(clock.monotonic_ms)?;
    transaction
        .execute(
            "INSERT INTO mutation_clocks (owner_digest, wall_time_ms, monotonic_ms, clock_fingerprint)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(owner_digest) DO UPDATE SET
               wall_time_ms = excluded.wall_time_ms,
               monotonic_ms = excluded.monotonic_ms,
               clock_fingerprint = excluded.clock_fingerprint",
            params![owner_digest, wall_time_ms, monotonic_ms, clock.fingerprint],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(())
}
