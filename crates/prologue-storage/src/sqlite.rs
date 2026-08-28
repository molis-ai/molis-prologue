use std::{path::Path, sync::Mutex, time::Duration};

use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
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

static SQLITE_OPEN_DDL_OWNER: Mutex<()> = Mutex::new(());

const SECURE_CONTENT_PUBLICATIONS_DDL: &str = "CREATE TABLE IF NOT EXISTS secure_content_publications (
    owner_digest TEXT NOT NULL,
    ref_id TEXT NOT NULL,
    ref_revision INTEGER NOT NULL CHECK (ref_revision BETWEEN 1 AND 2147483647),
    state TEXT NOT NULL CHECK (state IN ('unpublished', 'active')),
    stage_input_fingerprint TEXT NOT NULL,
    stage_receipt_digest TEXT NOT NULL,
    publish_input_fingerprint TEXT,
    publish_receipt_digest TEXT,
    PRIMARY KEY (owner_digest, ref_id),
    FOREIGN KEY (owner_digest, ref_id)
      REFERENCES secure_content(owner_digest, ref_id)
      ON DELETE RESTRICT,
    CHECK (
      (state = 'unpublished' AND publish_input_fingerprint IS NULL AND publish_receipt_digest IS NULL)
      OR
      (state = 'active' AND publish_input_fingerprint IS NOT NULL AND publish_receipt_digest IS NOT NULL)
    )
)";

impl SqliteStore {
    pub fn open_in_memory() -> Result<Self, StorageError> {
        Self::from_connection(Connection::open_in_memory().map_err(|_| StorageError::Unavailable)?)
    }

    pub fn open(path: &Path) -> Result<Self, StorageError> {
        Self::from_connection(Connection::open(path).map_err(|_| StorageError::Unavailable)?)
    }

    fn from_connection(connection: Connection) -> Result<Self, StorageError> {
        let _ddl_owner = SQLITE_OPEN_DDL_OWNER
            .lock()
            .map_err(|_| StorageError::Unavailable)?;
        connection
            .busy_timeout(Duration::from_secs(5))
            .map_err(|_| StorageError::Unavailable)?;
        connection
            .execute_batch("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;")
            .map_err(|_| StorageError::Unavailable)?;
        let foreign_keys: i64 = connection
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .map_err(|_| StorageError::Corrupt)?;
        if foreign_keys != 1 {
            return Err(StorageError::Corrupt);
        }
        let existing_footprint = connection
            .query_row(
                "SELECT EXISTS(
                   SELECT 1 FROM sqlite_master
                   WHERE type IN ('table', 'index', 'view', 'trigger')
                     AND name NOT LIKE 'sqlite_%'
                 )",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map_err(|_| StorageError::Corrupt)?
            != 0;
        if existing_footprint {
            verify_item04_result_resource_shape(&connection)?;
        }
        if !existing_footprint {
            connection
                .execute_batch(
                "PRAGMA busy_timeout = 5000;
                 PRAGMA foreign_keys = ON;
                 PRAGMA journal_mode = WAL;
                 PRAGMA synchronous = FULL;
                 BEGIN IMMEDIATE;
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
                 CREATE TABLE IF NOT EXISTS item04_resource_stages (
                    owner_digest TEXT NOT NULL,
                    stage_id TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    command_fingerprint TEXT NOT NULL,
                    authority_digest TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    target_revision INTEGER NOT NULL CHECK (target_revision BETWEEN 1 AND 2147483647),
                    session_id TEXT NOT NULL,
                    session_revision INTEGER NOT NULL CHECK (session_revision BETWEEN 1 AND 2147483647),
                    expected_head_revision INTEGER NOT NULL CHECK (expected_head_revision BETWEEN 0 AND 2147483646),
                    max_bytes INTEGER NOT NULL CHECK (max_bytes BETWEEN 1 AND 67108864),
                    wall_time_ms INTEGER NOT NULL,
                    monotonic_ms INTEGER NOT NULL,
                    clock_fingerprint TEXT NOT NULL,
                    session_fence_digest TEXT NOT NULL,
                    attempt_fence_digest TEXT,
                    next_chunk_index INTEGER NOT NULL CHECK (next_chunk_index BETWEEN 0 AND 2147483647),
                    durable_bytes INTEGER NOT NULL CHECK (durable_bytes BETWEEN 0 AND max_bytes),
                    finalized INTEGER NOT NULL CHECK (finalized IN (0, 1)),
                    chunk_count INTEGER,
                    byte_length INTEGER,
                    chunk_index_root_digest TEXT,
                    content_digest TEXT,
                    index_page_count INTEGER,
                    CHECK (
                      (finalized = 0 AND chunk_count IS NULL AND byte_length IS NULL
                       AND chunk_index_root_digest IS NULL AND content_digest IS NULL
                       AND index_page_count IS NULL)
                      OR
                      (finalized = 1 AND chunk_count IS NOT NULL AND chunk_count >= 0
                       AND byte_length IS NOT NULL AND byte_length BETWEEN 0 AND max_bytes
                       AND chunk_index_root_digest IS NOT NULL AND content_digest IS NOT NULL
                       AND index_page_count IS NOT NULL AND index_page_count >= 0)
                    ),
                    PRIMARY KEY (owner_digest, stage_id),
                    UNIQUE (owner_digest, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_chunks (
                    owner_digest TEXT NOT NULL,
                    stage_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 2147483647),
                    plaintext_length INTEGER NOT NULL CHECK (plaintext_length BETWEEN 1 AND 262144),
                    chunk_digest TEXT NOT NULL,
                    nonce BLOB NOT NULL,
                    ciphertext BLOB NOT NULL,
                    CHECK (length(nonce) = 12),
                    CHECK (length(ciphertext) = plaintext_length + 16),
                    PRIMARY KEY (owner_digest, stage_id, chunk_index),
                    FOREIGN KEY (owner_digest, stage_id)
                      REFERENCES item04_resource_stages(owner_digest, stage_id)
                      ON DELETE CASCADE
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_index_pages (
                    owner_digest TEXT NOT NULL,
                    stage_id TEXT NOT NULL,
                    page_index INTEGER NOT NULL CHECK (page_index BETWEEN 0 AND 2147483647),
                    first_chunk_index INTEGER NOT NULL CHECK (first_chunk_index BETWEEN 0 AND 2147483647),
                    entry_count INTEGER NOT NULL CHECK (entry_count BETWEEN 1 AND 512),
                    entries_json TEXT NOT NULL,
                    page_digest TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, stage_id, page_index),
                    FOREIGN KEY (owner_digest, stage_id)
                      REFERENCES item04_resource_stages(owner_digest, stage_id)
                      ON DELETE CASCADE
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_manifests (
                    owner_digest TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    resource_revision INTEGER NOT NULL CHECK (resource_revision BETWEEN 1 AND 2147483647),
                    stage_id TEXT NOT NULL,
                    authority_digest TEXT NOT NULL,
                    command_fingerprint TEXT NOT NULL,
                    session_id TEXT NOT NULL,
                    session_revision INTEGER NOT NULL CHECK (session_revision BETWEEN 1 AND 2147483647),
                    kind TEXT NOT NULL,
                    byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 0 AND 67108864),
                    chunk_count INTEGER NOT NULL CHECK (chunk_count BETWEEN 0 AND 2147483647),
                    content_digest TEXT NOT NULL,
                    chunk_index_root_digest TEXT NOT NULL,
                    manifest_digest TEXT NOT NULL,
                    manifest_json TEXT NOT NULL,
                    created_at_ms INTEGER NOT NULL,
                    publish_ordinal INTEGER NOT NULL CHECK (publish_ordinal >= 1),
                    PRIMARY KEY (owner_digest, resource_id, resource_revision),
                    UNIQUE (owner_digest, publish_ordinal)
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_write_commands (
                    owner_digest TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    command_fingerprint TEXT NOT NULL,
                    state TEXT NOT NULL CHECK (state IN ('staging', 'published')),
                    stage_id TEXT NOT NULL,
                    resource_id TEXT,
                    resource_revision INTEGER,
                    manifest_digest TEXT,
                    CHECK (
                      (state = 'staging' AND resource_id IS NULL AND resource_revision IS NULL AND manifest_digest IS NULL)
                      OR
                      (state = 'published' AND resource_id IS NOT NULL AND resource_revision IS NOT NULL
                       AND resource_revision BETWEEN 1 AND 2147483647 AND manifest_digest IS NOT NULL)
                    ),
                    PRIMARY KEY (owner_digest, idempotency_key)
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_retention (
                    owner_digest TEXT NOT NULL,
                    resource_id TEXT NOT NULL,
                    resource_revision INTEGER NOT NULL CHECK (resource_revision BETWEEN 1 AND 2147483647),
                    manifest_digest TEXT NOT NULL,
                    retention_revision INTEGER NOT NULL CHECK (retention_revision >= 1),
                    retention_kind TEXT NOT NULL CHECK (retention_kind IN ('session', 'until', 'pinned')),
                    state TEXT NOT NULL CHECK (state IN ('available', 'purging', 'purged')),
                    updated_at_ms INTEGER NOT NULL,
                    control_json TEXT NOT NULL,
                    PRIMARY KEY (owner_digest, resource_id, resource_revision),
                    FOREIGN KEY (owner_digest, resource_id, resource_revision)
                      REFERENCES item04_resource_manifests(owner_digest, resource_id, resource_revision)
                      ON DELETE RESTRICT
                 );
                 CREATE TABLE IF NOT EXISTS item04_resource_publish_sequence (
                    owner_digest TEXT NOT NULL PRIMARY KEY,
                    next_ordinal INTEGER NOT NULL CHECK (next_ordinal >= 1)
                 );
                 CREATE INDEX IF NOT EXISTS item04_resource_manifests_by_session
                    ON item04_resource_manifests
                    (owner_digest, session_id, session_revision, publish_ordinal, created_at_ms, resource_id, resource_revision);
                 CREATE TABLE IF NOT EXISTS model_network_dispatch_claims (
                    owner_digest TEXT NOT NULL,
                    runtime_instance TEXT NOT NULL,
                    attempt_id TEXT NOT NULL,
                    attempt_revision INTEGER NOT NULL,
                    dispatch_fingerprint TEXT NOT NULL,
                    status TEXT NOT NULL,
                    state_revision INTEGER,
                    terminal TEXT,
                    reason_code TEXT,
                    receipt_digest TEXT,
                    host_instance_epoch TEXT,
                    created_at_ms INTEGER,
                    updated_at_ms INTEGER,
                    effect_id TEXT,
                    effect_revision INTEGER,
                    dispatch_fence_id TEXT,
                    dispatch_fence_revision INTEGER,
                    authority_binding_id TEXT,
                    authority_binding_revision INTEGER,
                    authority_binding_digest TEXT,
                    sandbox_lease_id TEXT,
                    sandbox_lease_revision INTEGER,
                    policy_receipt_id TEXT,
                    policy_receipt_revision INTEGER,
                    PRIMARY KEY (owner_digest, runtime_instance, attempt_id, attempt_revision)
                 );
                 CREATE UNIQUE INDEX model_network_dispatch_claims_authority_binding
                    ON model_network_dispatch_claims
                    (owner_digest, authority_binding_id, authority_binding_revision)
                    WHERE authority_binding_id IS NOT NULL AND authority_binding_revision IS NOT NULL;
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
                 );
                 CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_retained_identity
                 ON journal_entries(owner_digest, stream_key, idempotency_key)
                 WHERE idempotency_key IS NOT NULL;",
                )
                .map_err(|_| {
                    let _ = connection.execute_batch("ROLLBACK;");
                    StorageError::Unavailable
                })?;
            if let Err(error) = verify_model_network_dispatch_shape(&connection) {
                let _ = connection.execute_batch("ROLLBACK;");
                return Err(error);
            }
            connection
                .execute_batch("COMMIT;")
                .map_err(|_| StorageError::Unavailable)?;
        } else {
            connection
                .execute_batch(
                    "PRAGMA busy_timeout = 5000;
                     PRAGMA foreign_keys = ON;
                     PRAGMA journal_mode = WAL;
                     PRAGMA synchronous = FULL;",
                )
                .map_err(|_| StorageError::Unavailable)?;
        }
        connection
            .execute_batch(&format!(
                "BEGIN IMMEDIATE; {SECURE_CONTENT_PUBLICATIONS_DDL}; COMMIT;"
            ))
            .map_err(|_| StorageError::Unavailable)?;
        ensure_model_network_dispatch_shape(&connection)?;
        verify_item04_result_resource_shape(&connection)?;
        verify_required_table(&connection, &SECURE_CONTENT_PUBLICATIONS_TABLE)?;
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

    pub(crate) fn attest_item04_result_resource_shape(&self) -> Result<(), StorageError> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| StorageError::Unavailable)?;
        verify_item04_result_resource_shape(&connection)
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

const MODEL_NETWORK_DISPATCH_COLUMNS_V14: [&str; 24] = [
    "owner_digest",
    "runtime_instance",
    "attempt_id",
    "attempt_revision",
    "dispatch_fingerprint",
    "status",
    "state_revision",
    "terminal",
    "reason_code",
    "receipt_digest",
    "host_instance_epoch",
    "created_at_ms",
    "updated_at_ms",
    "effect_id",
    "effect_revision",
    "dispatch_fence_id",
    "dispatch_fence_revision",
    "authority_binding_id",
    "authority_binding_revision",
    "authority_binding_digest",
    "sandbox_lease_id",
    "sandbox_lease_revision",
    "policy_receipt_id",
    "policy_receipt_revision",
];

const MODEL_NETWORK_DISPATCH_COLUMNS_LEGACY: [&str; 6] = [
    "owner_digest",
    "runtime_instance",
    "attempt_id",
    "attempt_revision",
    "dispatch_fingerprint",
    "status",
];

fn model_network_dispatch_columns(
    connection: &Connection,
) -> Result<Vec<(String, i64)>, StorageError> {
    let mut statement = connection
        .prepare("PRAGMA table_info(model_network_dispatch_claims)")
        .map_err(|_| StorageError::Corrupt)?;
    statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(1)?, row.get::<_, i64>(5)?))
        })
        .map_err(|_| StorageError::Corrupt)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Corrupt)
}

fn verify_model_network_dispatch_shape(connection: &Connection) -> Result<(), StorageError> {
    let columns = model_network_dispatch_columns(connection)?;
    let names: Vec<&str> = columns.iter().map(|(name, _)| name.as_str()).collect();
    if names != MODEL_NETWORK_DISPATCH_COLUMNS_V14 {
        return Err(StorageError::Corrupt);
    }
    let primary_key: Vec<&str> = columns
        .iter()
        .filter(|(_, position)| *position > 0)
        .map(|(name, _)| name.as_str())
        .collect();
    if primary_key
        != [
            "owner_digest",
            "runtime_instance",
            "attempt_id",
            "attempt_revision",
        ]
    {
        return Err(StorageError::Corrupt);
    }
    let mut indexes = connection
        .prepare("SELECT name,sql FROM sqlite_master WHERE type='index' AND tbl_name='model_network_dispatch_claims' AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name")
        .map_err(|_| StorageError::Corrupt)?;
    let indexes = indexes
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?)))
        .map_err(|_| StorageError::Corrupt)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Corrupt)?;
    if indexes.len() != 1 || indexes[0].0 != "model_network_dispatch_claims_authority_binding" {
        return Err(StorageError::Corrupt);
    }
    let Some(index_sql) = indexes[0].1.as_ref() else { return Err(StorageError::Corrupt); };
    if !index_sql.contains("owner_digest, authority_binding_id, authority_binding_revision")
        || !index_sql.contains(
            "WHERE authority_binding_id IS NOT NULL AND authority_binding_revision IS NOT NULL",
        )
    {
        return Err(StorageError::Corrupt);
    }
    Ok(())
}

fn ensure_model_network_dispatch_shape(connection: &Connection) -> Result<(), StorageError> {
    connection.execute_batch("BEGIN IMMEDIATE;").map_err(|_| StorageError::Unavailable)?;
    let result = ensure_model_network_dispatch_shape_in_transaction(connection);
    match result {
        Ok(()) => connection.execute_batch("COMMIT;").map_err(|_| StorageError::Unavailable),
        Err(error) => {
            let _ = connection.execute_batch("ROLLBACK;");
            Err(error)
        }
    }
}

fn ensure_model_network_dispatch_shape_in_transaction(connection: &Connection) -> Result<(), StorageError> {
    let columns = model_network_dispatch_columns(connection)?;
    let names: Vec<&str> = columns.iter().map(|(name, _)| name.as_str()).collect();
    if names == MODEL_NETWORK_DISPATCH_COLUMNS_V14 {
        return verify_model_network_dispatch_shape(connection);
    }
    if names != MODEL_NETWORK_DISPATCH_COLUMNS_LEGACY {
        return Err(StorageError::Corrupt);
    }
    connection
        .execute_batch(
            "ALTER TABLE model_network_dispatch_claims ADD COLUMN state_revision INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN terminal TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN reason_code TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN receipt_digest TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN host_instance_epoch TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN created_at_ms INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN updated_at_ms INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN effect_id TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN effect_revision INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN dispatch_fence_id TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN dispatch_fence_revision INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN authority_binding_id TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN authority_binding_revision INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN authority_binding_digest TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN sandbox_lease_id TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN sandbox_lease_revision INTEGER;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN policy_receipt_id TEXT;
             ALTER TABLE model_network_dispatch_claims ADD COLUMN policy_receipt_revision INTEGER;
             CREATE UNIQUE INDEX model_network_dispatch_claims_authority_binding
                ON model_network_dispatch_claims
                (owner_digest, authority_binding_id, authority_binding_revision)
                WHERE authority_binding_id IS NOT NULL AND authority_binding_revision IS NOT NULL;",
        )
        .map_err(|_| StorageError::Unavailable)?;
    verify_model_network_dispatch_shape(connection)
}

#[derive(Clone, Copy)]
struct RequiredColumn {
    name: &'static str,
    sql_type: &'static str,
    not_null: bool,
    primary_key_position: i64,
}

#[derive(Debug, PartialEq, Eq)]
struct RequiredForeignKey {
    columns: &'static [(&'static str, &'static str)],
    target_table: &'static str,
    on_update: &'static str,
    on_delete: &'static str,
    match_kind: &'static str,
}

struct RequiredTable {
    name: &'static str,
    columns: &'static [RequiredColumn],
    indexes: &'static [(bool, &'static [&'static str])],
    foreign_keys: &'static [RequiredForeignKey],
    checks: &'static [&'static str],
}

const fn required(
    name: &'static str,
    sql_type: &'static str,
    not_null: bool,
    pk: i64,
) -> RequiredColumn {
    RequiredColumn {
        name,
        sql_type,
        not_null,
        primary_key_position: pk,
    }
}

const ITEM04_RESULT_RESOURCE_TABLES: &[RequiredTable] = &[
    RequiredTable {
        name: "atomic_records",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("kind", "TEXT", true, 2),
            required("id", "TEXT", true, 3),
            required("revision", "INTEGER", true, 0),
            required("codec_id", "TEXT", true, 0),
            required("codec_version", "INTEGER", true, 0),
            required("value", "BLOB", false, 0),
            required("value_digest", "TEXT", false, 0),
            required("deleted", "INTEGER", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[],
    },
    RequiredTable {
        name: "atomic_idempotency",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("operation", "TEXT", true, 2),
            required("idempotency_key", "TEXT", true, 3),
            required("fingerprint", "TEXT", true, 0),
            required("receipt_json", "TEXT", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[],
    },
    RequiredTable {
        name: "mutation_clocks",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("wall_time_ms", "INTEGER", true, 0),
            required("monotonic_ms", "INTEGER", true, 0),
            required("clock_fingerprint", "TEXT", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[],
    },
    RequiredTable {
        name: "resource_content_authority",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("resource_id", "TEXT", true, 2),
            required("resource_rev", "INTEGER", true, 3),
            required("manifest_digest", "TEXT", true, 0),
            required("state", "TEXT", true, 0),
            required("key_blob", "BLOB", true, 0),
            required("destruction_receipt_digest", "TEXT", false, 0),
            required("cleanup", "TEXT", false, 0),
            required("idempotency_key", "TEXT", true, 0),
            required("input_fingerprint", "TEXT", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[],
    },
    RequiredTable {
        name: "resource_orphan_authority",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("stage_id", "TEXT", true, 2),
            required("authority_digest", "TEXT", true, 0),
            required("state", "TEXT", true, 0),
            required("key_blob", "BLOB", true, 0),
            required("destruction_receipt_digest", "TEXT", false, 0),
            required("cleanup", "TEXT", false, 0),
            required("last_command_fingerprint", "TEXT", false, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[],
    },
    RequiredTable {
        name: "item04_resource_stages",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("stage_id", "TEXT", true, 2),
            required("idempotency_key", "TEXT", true, 0),
            required("command_fingerprint", "TEXT", true, 0),
            required("authority_digest", "TEXT", true, 0),
            required("resource_id", "TEXT", true, 0),
            required("target_revision", "INTEGER", true, 0),
            required("session_id", "TEXT", true, 0),
            required("session_revision", "INTEGER", true, 0),
            required("expected_head_revision", "INTEGER", true, 0),
            required("max_bytes", "INTEGER", true, 0),
            required("wall_time_ms", "INTEGER", true, 0),
            required("monotonic_ms", "INTEGER", true, 0),
            required("clock_fingerprint", "TEXT", true, 0),
            required("session_fence_digest", "TEXT", true, 0),
            required("attempt_fence_digest", "TEXT", false, 0),
            required("next_chunk_index", "INTEGER", true, 0),
            required("durable_bytes", "INTEGER", true, 0),
            required("finalized", "INTEGER", true, 0),
            required("chunk_count", "INTEGER", false, 0),
            required("byte_length", "INTEGER", false, 0),
            required("chunk_index_root_digest", "TEXT", false, 0),
            required("content_digest", "TEXT", false, 0),
            required("index_page_count", "INTEGER", false, 0),
        ],
        indexes: &[(true, &["owner_digest", "idempotency_key"])],
        foreign_keys: &[],
        checks: &[
            "target_revisionbetween1and2147483647",
            "session_revisionbetween1and2147483647",
            "expected_head_revisionbetween0and2147483646",
            "max_bytesbetween1and67108864",
            "next_chunk_indexbetween0and2147483647",
            "durable_bytesbetween0andmax_bytes",
            "finalizedin(0,1)",
            "(finalized=0andchunk_countisnullandbyte_lengthisnullandchunk_index_root_digestisnullandcontent_digestisnullandindex_page_countisnull)or(finalized=1andchunk_countisnotnullandchunk_count>=0andbyte_lengthisnotnullandbyte_lengthbetween0andmax_bytesandchunk_index_root_digestisnotnullandcontent_digestisnotnullandindex_page_countisnotnullandindex_page_count>=0)",
        ],
    },
    RequiredTable {
        name: "item04_resource_chunks",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("stage_id", "TEXT", true, 2),
            required("chunk_index", "INTEGER", true, 3),
            required("plaintext_length", "INTEGER", true, 0),
            required("chunk_digest", "TEXT", true, 0),
            required("nonce", "BLOB", true, 0),
            required("ciphertext", "BLOB", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[RequiredForeignKey {
            columns: &[("owner_digest", "owner_digest"), ("stage_id", "stage_id")],
            target_table: "item04_resource_stages",
            on_update: "NO ACTION",
            on_delete: "CASCADE",
            match_kind: "NONE",
        }],
        checks: &[
            "chunk_indexbetween0and2147483647",
            "plaintext_lengthbetween1and262144",
            "length(nonce)=12",
            "length(ciphertext)=plaintext_length+16",
        ],
    },
    RequiredTable {
        name: "item04_resource_index_pages",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("stage_id", "TEXT", true, 2),
            required("page_index", "INTEGER", true, 3),
            required("first_chunk_index", "INTEGER", true, 0),
            required("entry_count", "INTEGER", true, 0),
            required("entries_json", "TEXT", true, 0),
            required("page_digest", "TEXT", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[RequiredForeignKey {
            columns: &[("owner_digest", "owner_digest"), ("stage_id", "stage_id")],
            target_table: "item04_resource_stages",
            on_update: "NO ACTION",
            on_delete: "CASCADE",
            match_kind: "NONE",
        }],
        checks: &[
            "page_indexbetween0and2147483647",
            "first_chunk_indexbetween0and2147483647",
            "entry_countbetween1and512",
        ],
    },
    RequiredTable {
        name: "item04_resource_manifests",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("resource_id", "TEXT", true, 2),
            required("resource_revision", "INTEGER", true, 3),
            required("stage_id", "TEXT", true, 0),
            required("authority_digest", "TEXT", true, 0),
            required("command_fingerprint", "TEXT", true, 0),
            required("session_id", "TEXT", true, 0),
            required("session_revision", "INTEGER", true, 0),
            required("kind", "TEXT", true, 0),
            required("byte_length", "INTEGER", true, 0),
            required("chunk_count", "INTEGER", true, 0),
            required("content_digest", "TEXT", true, 0),
            required("chunk_index_root_digest", "TEXT", true, 0),
            required("manifest_digest", "TEXT", true, 0),
            required("manifest_json", "TEXT", true, 0),
            required("created_at_ms", "INTEGER", true, 0),
            required("publish_ordinal", "INTEGER", true, 0),
        ],
        indexes: &[
            (true, &["owner_digest", "publish_ordinal"]),
            (
                false,
                &[
                    "owner_digest",
                    "session_id",
                    "session_revision",
                    "publish_ordinal",
                    "created_at_ms",
                    "resource_id",
                    "resource_revision",
                ],
            ),
        ],
        foreign_keys: &[],
        checks: &[
            "resource_revisionbetween1and2147483647",
            "session_revisionbetween1and2147483647",
            "byte_lengthbetween0and67108864",
            "chunk_countbetween0and2147483647",
            "publish_ordinal>=1",
        ],
    },
    RequiredTable {
        name: "item04_resource_write_commands",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("idempotency_key", "TEXT", true, 2),
            required("command_fingerprint", "TEXT", true, 0),
            required("state", "TEXT", true, 0),
            required("stage_id", "TEXT", true, 0),
            required("resource_id", "TEXT", false, 0),
            required("resource_revision", "INTEGER", false, 0),
            required("manifest_digest", "TEXT", false, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &[
            "statein('staging','published')",
            "(state='staging'andresource_idisnullandresource_revisionisnullandmanifest_digestisnull)or(state='published'andresource_idisnotnullandresource_revisionisnotnullandresource_revisionbetween1and2147483647andmanifest_digestisnotnull)",
        ],
    },
    RequiredTable {
        name: "item04_resource_retention",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("resource_id", "TEXT", true, 2),
            required("resource_revision", "INTEGER", true, 3),
            required("manifest_digest", "TEXT", true, 0),
            required("retention_revision", "INTEGER", true, 0),
            required("retention_kind", "TEXT", true, 0),
            required("state", "TEXT", true, 0),
            required("updated_at_ms", "INTEGER", true, 0),
            required("control_json", "TEXT", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[RequiredForeignKey {
            columns: &[
                ("owner_digest", "owner_digest"),
                ("resource_id", "resource_id"),
                ("resource_revision", "resource_revision"),
            ],
            target_table: "item04_resource_manifests",
            on_update: "NO ACTION",
            on_delete: "RESTRICT",
            match_kind: "NONE",
        }],
        checks: &[
            "resource_revisionbetween1and2147483647",
            "retention_revision>=1",
            "retention_kindin('session','until','pinned')",
            "statein('available','purging','purged')",
        ],
    },
    RequiredTable {
        name: "item04_resource_publish_sequence",
        columns: &[
            required("owner_digest", "TEXT", true, 1),
            required("next_ordinal", "INTEGER", true, 0),
        ],
        indexes: &[],
        foreign_keys: &[],
        checks: &["next_ordinal>=1"],
    },
];

const SECURE_CONTENT_PUBLICATIONS_TABLE: RequiredTable = RequiredTable {
    name: "secure_content_publications",
    columns: &[
        required("owner_digest", "TEXT", true, 1),
        required("ref_id", "TEXT", true, 2),
        required("ref_revision", "INTEGER", true, 0),
        required("state", "TEXT", true, 0),
        required("stage_input_fingerprint", "TEXT", true, 0),
        required("stage_receipt_digest", "TEXT", true, 0),
        required("publish_input_fingerprint", "TEXT", false, 0),
        required("publish_receipt_digest", "TEXT", false, 0),
    ],
    indexes: &[],
    foreign_keys: &[RequiredForeignKey {
        columns: &[("owner_digest", "owner_digest"), ("ref_id", "ref_id")],
        target_table: "secure_content",
        on_update: "NO ACTION",
        on_delete: "RESTRICT",
        match_kind: "NONE",
    }],
    checks: &[
        "ref_revisionbetween1and2147483647",
        "statein('unpublished','active')",
        "(state='unpublished'andpublish_input_fingerprintisnullandpublish_receipt_digestisnull)or(state='active'andpublish_input_fingerprintisnotnullandpublish_receipt_digestisnotnull)",
    ],
};

fn verify_item04_result_resource_shape(connection: &Connection) -> Result<(), StorageError> {
    for table in ITEM04_RESULT_RESOURCE_TABLES {
        verify_required_table(connection, table)?;
    }
    Ok(())
}

fn verify_required_table(
    connection: &Connection,
    table: &RequiredTable,
) -> Result<(), StorageError> {
    let table_sql: Option<String> = connection
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1",
            [table.name],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::Corrupt)?;
    let table_sql = table_sql.ok_or(StorageError::Corrupt)?;
    let pragma = format!("PRAGMA table_xinfo('{}')", table.name);
    let mut statement = connection
        .prepare(&pragma)
        .map_err(|_| StorageError::Corrupt)?;
    let actual_columns = statement
        .query_map([], |row| {
            Ok(ActualColumn {
                name: row.get(1)?,
                sql_type: row.get(2)?,
                not_null: row.get::<_, i64>(3)? != 0,
                default_value: row.get(4)?,
                primary_key_position: row.get(5)?,
                hidden: row.get(6)?,
            })
        })
        .map_err(|_| StorageError::Corrupt)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Corrupt)?;
    for expected in table.columns {
        let actual = actual_columns
            .iter()
            .find(|column| column.name == expected.name)
            .ok_or(StorageError::Corrupt)?;
        if !actual.sql_type.eq_ignore_ascii_case(expected.sql_type)
            || actual.not_null != expected.not_null
            || actual.primary_key_position != expected.primary_key_position
            || actual.default_value.is_some()
            || actual.hidden != 0
        {
            return Err(StorageError::Corrupt);
        }
    }
    for actual in &actual_columns {
        if !table
            .columns
            .iter()
            .any(|expected| expected.name == actual.name)
            && !safe_additive_column(actual)
        {
            return Err(StorageError::Corrupt);
        }
    }
    let indexes = read_indexes(connection, table.name)?;
    let mut matched_unique = vec![false; indexes.len()];
    let mut primary_key = table
        .columns
        .iter()
        .filter(|column| column.primary_key_position > 0)
        .collect::<Vec<_>>();
    primary_key.sort_by_key(|column| column.primary_key_position);
    let primary_key = primary_key
        .into_iter()
        .map(|column| column.name)
        .collect::<Vec<_>>();
    if !primary_key.is_empty() {
        let index = indexes
            .iter()
            .enumerate()
            .find(|(_, index)| {
                index.unique && index.origin == "pk" && canonical_index_columns(index, &primary_key)
            })
            .map(|(position, _)| position)
            .ok_or(StorageError::Corrupt)?;
        matched_unique[index] = true;
    }
    for (required_unique, required_columns) in table.indexes {
        let found = indexes.iter().enumerate().find(|(position, index)| {
            index.unique == *required_unique
                && (!required_unique || !matched_unique[*position])
                && index.origin == if *required_unique { "u" } else { "c" }
                && canonical_index_columns(index, required_columns)
        });
        let Some((position, _)) = found else {
            return Err(StorageError::Corrupt);
        };
        if *required_unique {
            matched_unique[position] = true;
        }
    }
    if indexes
        .iter()
        .enumerate()
        .any(|(position, index)| index.unique && !matched_unique[position])
    {
        return Err(StorageError::Corrupt);
    }
    let foreign_keys = read_foreign_keys(connection, table.name)?;
    let expected_foreign_keys = table
        .foreign_keys
        .iter()
        .map(|foreign_key| ActualForeignKey {
            target_table: foreign_key.target_table.to_owned(),
            on_update: foreign_key.on_update.to_owned(),
            on_delete: foreign_key.on_delete.to_owned(),
            match_kind: foreign_key.match_kind.to_owned(),
            columns: foreign_key
                .columns
                .iter()
                .map(|(from, to)| ((*from).to_owned(), (*to).to_owned()))
                .collect(),
        })
        .collect::<Vec<_>>();
    if foreign_keys != expected_foreign_keys {
        return Err(StorageError::Corrupt);
    }
    let unexpected_triggers: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND tbl_name=?1",
            [table.name],
            |row| row.get(0),
        )
        .map_err(|_| StorageError::Corrupt)?;
    if unexpected_triggers != 0 {
        return Err(StorageError::Corrupt);
    }
    let mut actual_checks = extract_check_expressions(&table_sql)?;
    actual_checks.sort();
    let mut expected_checks = table
        .checks
        .iter()
        .map(|check| (*check).to_owned())
        .collect::<Vec<_>>();
    expected_checks.sort();
    if actual_checks != expected_checks {
        return Err(StorageError::Corrupt);
    }
    Ok(())
}

struct ActualColumn {
    name: String,
    sql_type: String,
    not_null: bool,
    default_value: Option<String>,
    primary_key_position: i64,
    hidden: i64,
}

struct ActualIndex {
    unique: bool,
    origin: String,
    partial: bool,
    columns: Vec<ActualIndexColumn>,
}

struct ActualIndexColumn {
    name: String,
    descending: bool,
    collation: String,
}

#[derive(Debug, PartialEq, Eq)]
struct ActualForeignKey {
    target_table: String,
    on_update: String,
    on_delete: String,
    match_kind: String,
    columns: Vec<(String, String)>,
}

fn safe_additive_column(column: &ActualColumn) -> bool {
    if column.primary_key_position != 0 || column.hidden != 0 {
        return false;
    }
    match column.default_value.as_deref() {
        None => !column.not_null,
        Some(value) if !column.not_null && null_constant_default(value) => true,
        Some(value) => non_null_constant_default(value),
    }
}

fn null_constant_default(value: &str) -> bool {
    let mut value = value.trim();
    while value.starts_with('(') && value.ends_with(')') {
        let Some(inner) = outer_parenthesized(value) else {
            return false;
        };
        value = inner.trim();
    }
    value.eq_ignore_ascii_case("null")
}

fn non_null_constant_default(value: &str) -> bool {
    let mut value = value.trim();
    while value.starts_with('(') && value.ends_with(')') {
        let Some(inner) = outer_parenthesized(value) else {
            return false;
        };
        value = inner.trim();
    }
    if value.is_empty() || value.eq_ignore_ascii_case("null") {
        return false;
    }
    if value.eq_ignore_ascii_case("true") || value.eq_ignore_ascii_case("false") {
        return true;
    }
    if value.starts_with('\'') && value.ends_with('\'') {
        return quoted_sql_literal(value);
    }
    if value.len() >= 3
        && matches!(value.as_bytes()[0], b'x' | b'X')
        && value.as_bytes()[1] == b'\''
        && value.ends_with('\'')
    {
        let hex = &value[2..value.len() - 1];
        return hex.len() % 2 == 0 && hex.bytes().all(|byte| byte.is_ascii_hexdigit());
    }
    numeric_sql_literal(value)
}

fn outer_parenthesized(value: &str) -> Option<&str> {
    let bytes = value.as_bytes();
    let mut depth = 0_i32;
    let mut quote = false;
    let mut index = 0;
    while index < bytes.len() {
        if quote {
            if bytes[index] == b'\'' {
                if bytes.get(index + 1) == Some(&b'\'') {
                    index += 2;
                    continue;
                }
                quote = false;
            }
        } else {
            match bytes[index] {
                b'\'' => quote = true,
                b'(' => depth += 1,
                b')' => {
                    depth -= 1;
                    if depth == 0 && index + 1 != bytes.len() {
                        return None;
                    }
                    if depth < 0 {
                        return None;
                    }
                }
                _ => {}
            }
        }
        index += 1;
    }
    (depth == 0 && !quote).then(|| &value[1..value.len() - 1])
}

fn quoted_sql_literal(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut index = 1;
    while index + 1 < bytes.len() {
        if bytes[index] == b'\'' {
            if bytes.get(index + 1) != Some(&b'\'') {
                return false;
            }
            index += 2;
        } else {
            index += 1;
        }
    }
    true
}

fn numeric_sql_literal(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut index = usize::from(matches!(bytes.first(), Some(b'+' | b'-')));
    let integer_start = index;
    while bytes.get(index).is_some_and(u8::is_ascii_digit) {
        index += 1;
    }
    let mut digits = index > integer_start;
    if bytes.get(index) == Some(&b'.') {
        index += 1;
        let fraction_start = index;
        while bytes.get(index).is_some_and(u8::is_ascii_digit) {
            index += 1;
        }
        digits |= index > fraction_start;
    }
    if !digits {
        return false;
    }
    if matches!(bytes.get(index), Some(b'e' | b'E')) {
        index += 1;
        if matches!(bytes.get(index), Some(b'+' | b'-')) {
            index += 1;
        }
        let exponent_start = index;
        while bytes.get(index).is_some_and(u8::is_ascii_digit) {
            index += 1;
        }
        if index == exponent_start {
            return false;
        }
    }
    index == bytes.len()
}

fn canonical_index_columns(index: &ActualIndex, expected: &[&str]) -> bool {
    !index.partial
        && index.columns.len() == expected.len()
        && index
            .columns
            .iter()
            .zip(expected)
            .all(|(actual, expected)| {
                actual.name == *expected
                    && !actual.descending
                    && actual.collation.eq_ignore_ascii_case("BINARY")
            })
}

fn read_indexes(connection: &Connection, table: &str) -> Result<Vec<ActualIndex>, StorageError> {
    let pragma = format!("PRAGMA index_list('{}')", table);
    let mut statement = connection
        .prepare(&pragma)
        .map_err(|_| StorageError::Corrupt)?;
    let index_rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)? != 0,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)? != 0,
            ))
        })
        .map_err(|_| StorageError::Corrupt)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Corrupt)?;
    let mut indexes = Vec::with_capacity(index_rows.len());
    for (name, unique, origin, partial) in index_rows {
        let pragma = format!("PRAGMA index_xinfo('{}')", name.replace('\'', "''"));
        let mut columns_statement = connection
            .prepare(&pragma)
            .map_err(|_| StorageError::Corrupt)?;
        let columns = columns_statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, i64>(3)? != 0,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, i64>(5)? != 0,
                ))
            })
            .map_err(|_| StorageError::Corrupt)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| StorageError::Corrupt)?;
        let mut key_columns = Vec::new();
        for (sequence, column_id, column_name, descending, collation, key) in columns {
            if !key {
                continue;
            }
            if sequence != key_columns.len() as i64 || column_id < 0 {
                return Err(StorageError::Corrupt);
            }
            key_columns.push(ActualIndexColumn {
                name: column_name.ok_or(StorageError::Corrupt)?,
                descending,
                collation: collation.ok_or(StorageError::Corrupt)?,
            });
        }
        indexes.push(ActualIndex {
            unique,
            origin,
            partial,
            columns: key_columns,
        });
    }
    Ok(indexes)
}

fn read_foreign_keys(
    connection: &Connection,
    table: &str,
) -> Result<Vec<ActualForeignKey>, StorageError> {
    let pragma = format!("PRAGMA foreign_key_list('{}')", table);
    let mut statement = connection
        .prepare(&pragma)
        .map_err(|_| StorageError::Corrupt)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
            ))
        })
        .map_err(|_| StorageError::Corrupt)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Corrupt)?;
    let mut grouped: Vec<(i64, ActualForeignKey)> = Vec::new();
    for (id, sequence, target, from, to, on_update, on_delete, match_kind) in rows {
        if let Some(group) = grouped.iter_mut().find(|group| group.0 == id) {
            if group.1.target_table != target
                || !group.1.on_update.eq_ignore_ascii_case(&on_update)
                || !group.1.on_delete.eq_ignore_ascii_case(&on_delete)
                || !group.1.match_kind.eq_ignore_ascii_case(&match_kind)
                || sequence != group.1.columns.len() as i64
            {
                return Err(StorageError::Corrupt);
            }
            group.1.columns.push((from, to));
        } else {
            if sequence != 0 {
                return Err(StorageError::Corrupt);
            }
            grouped.push((
                id,
                ActualForeignKey {
                    target_table: target,
                    on_update,
                    on_delete,
                    match_kind,
                    columns: vec![(from, to)],
                },
            ));
        }
    }
    Ok(grouped
        .into_iter()
        .map(|(_, foreign_key)| foreign_key)
        .collect())
}

fn extract_check_expressions(table_sql: &str) -> Result<Vec<String>, StorageError> {
    let segments = table_definition_segments(table_sql)?;
    let mut checks = Vec::new();
    for segment in segments {
        let bytes = segment.as_bytes();
        let mut index = 0;
        while index < bytes.len() {
            if bytes[index] == b'\'' || bytes[index] == b'"' || bytes[index] == b'`' {
                index = skip_quoted(bytes, index, bytes[index])?;
                continue;
            }
            if bytes[index] == b'[' {
                index = skip_bracketed(bytes, index)?;
                continue;
            }
            if keyword_at(bytes, index, b"check") {
                let mut open = index + 5;
                while bytes.get(open).is_some_and(u8::is_ascii_whitespace) {
                    open += 1;
                }
                if bytes.get(open) != Some(&b'(') {
                    return Err(StorageError::Corrupt);
                }
                let close = matching_parenthesis(bytes, open)?;
                checks.push(normalize_check_expression(&segment[open + 1..close]));
                index = close + 1;
                continue;
            }
            index += 1;
        }
    }
    Ok(checks)
}

fn table_definition_segments(table_sql: &str) -> Result<Vec<&str>, StorageError> {
    let bytes = table_sql.as_bytes();
    let open = bytes
        .iter()
        .position(|byte| *byte == b'(')
        .ok_or(StorageError::Corrupt)?;
    let close = matching_parenthesis(bytes, open)?;
    if table_sql[close + 1..]
        .trim_matches(|value: char| value.is_ascii_whitespace() || value == ';')
        .is_empty()
        == false
    {
        return Err(StorageError::Corrupt);
    }
    let mut segments = Vec::new();
    let mut start = open + 1;
    let mut depth = 0_i32;
    let mut index = start;
    while index < close {
        match bytes[index] {
            b'\'' | b'"' | b'`' => {
                index = skip_quoted(bytes, index, bytes[index])?;
                continue;
            }
            b'[' => {
                index = skip_bracketed(bytes, index)?;
                continue;
            }
            b'(' => depth += 1,
            b')' => {
                depth -= 1;
                if depth < 0 {
                    return Err(StorageError::Corrupt);
                }
            }
            b',' if depth == 0 => {
                let segment = table_sql[start..index].trim();
                if segment.is_empty() {
                    return Err(StorageError::Corrupt);
                }
                segments.push(segment);
                start = index + 1;
            }
            b'-' if bytes.get(index + 1) == Some(&b'-') => return Err(StorageError::Corrupt),
            b'/' if bytes.get(index + 1) == Some(&b'*') => return Err(StorageError::Corrupt),
            _ => {}
        }
        index += 1;
    }
    let segment = table_sql[start..close].trim();
    if segment.is_empty() || depth != 0 {
        return Err(StorageError::Corrupt);
    }
    segments.push(segment);
    Ok(segments)
}

fn matching_parenthesis(bytes: &[u8], open: usize) -> Result<usize, StorageError> {
    let mut depth = 0_i32;
    let mut index = open;
    while index < bytes.len() {
        match bytes[index] {
            b'\'' | b'"' | b'`' => {
                index = skip_quoted(bytes, index, bytes[index])?;
                continue;
            }
            b'[' => {
                index = skip_bracketed(bytes, index)?;
                continue;
            }
            b'(' => depth += 1,
            b')' => {
                depth -= 1;
                if depth == 0 {
                    return Ok(index);
                }
                if depth < 0 {
                    return Err(StorageError::Corrupt);
                }
            }
            b'-' if bytes.get(index + 1) == Some(&b'-') => return Err(StorageError::Corrupt),
            b'/' if bytes.get(index + 1) == Some(&b'*') => return Err(StorageError::Corrupt),
            _ => {}
        }
        index += 1;
    }
    Err(StorageError::Corrupt)
}

fn skip_quoted(bytes: &[u8], start: usize, quote: u8) -> Result<usize, StorageError> {
    let mut index = start + 1;
    while index < bytes.len() {
        if bytes[index] == quote {
            if bytes.get(index + 1) == Some(&quote) {
                index += 2;
                continue;
            }
            return Ok(index + 1);
        }
        index += 1;
    }
    Err(StorageError::Corrupt)
}

fn skip_bracketed(bytes: &[u8], start: usize) -> Result<usize, StorageError> {
    bytes[start + 1..]
        .iter()
        .position(|byte| *byte == b']')
        .map(|offset| start + offset + 2)
        .ok_or(StorageError::Corrupt)
}

fn keyword_at(bytes: &[u8], index: usize, keyword: &[u8]) -> bool {
    bytes
        .get(index..index + keyword.len())
        .is_some_and(|value| value.eq_ignore_ascii_case(keyword))
        && index
            .checked_sub(1)
            .and_then(|position| bytes.get(position))
            .is_none_or(|byte| !byte.is_ascii_alphanumeric() && *byte != b'_')
        && bytes
            .get(index + keyword.len())
            .is_none_or(|byte| !byte.is_ascii_alphanumeric() && *byte != b'_')
}

fn normalize_check_expression(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut normalized = String::with_capacity(value.len());
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'\'' | b'"' | b'`' => {
                let quote = bytes[index];
                normalized.push(quote as char);
                index += 1;
                while index < bytes.len() {
                    normalized.push(bytes[index] as char);
                    if bytes[index] == quote {
                        if bytes.get(index + 1) == Some(&quote) {
                            normalized.push(quote as char);
                            index += 2;
                            continue;
                        }
                        index += 1;
                        break;
                    }
                    index += 1;
                }
            }
            b'[' => {
                while index < bytes.len() {
                    normalized.push(bytes[index] as char);
                    let closed = bytes[index] == b']';
                    index += 1;
                    if closed {
                        break;
                    }
                }
            }
            byte if byte.is_ascii_whitespace() => index += 1,
            byte => {
                normalized.push(byte.to_ascii_lowercase() as char);
                index += 1;
            }
        }
    }
    normalized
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
