use std::{
    cell::Cell,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Barrier,
    },
    thread,
};

use rusqlite::OptionalExtension;

use prologue_host_contract::sha256_digest;
use prologue_storage::{
    atomic::{
        commit, get, inspect_commit, list, AtomicCommit, AtomicCommitInspection,
        AtomicCommitRecoveryInspection, AtomicTargetFact,
    },
    journal::{
        append, inspect_append, read, JournalAppend, JournalAppendIdentity,
        JournalAppendInspection, JournalLease,
    },
    lease::{acquire, assert_current_fence, release, renew, LeaseClock},
    schema::{
        apply, inspect, inspect_apply, SchemaApply, SchemaApplyInspection,
        SchemaApplyRecoveryInspection,
    },
    secure_content::{
        authorize, create_with, destroy, inspect_destroy, load, SecureAuthorize, SecureCreate,
        SecureDestroyInspection, SecureDestroyRecoveryInspection, SecureMaterial,
    },
    sqlite::MutationClock,
    SqliteStore, StorageError,
};

const OWNER: &str = "sha256:owner";
const ATOMIC_FP_A: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ATOMIC_FP_B: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ATOMIC_FP_C: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const ATOMIC_FP_D: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const ATOMIC_FP_E: &str = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-{label}-{}-{sequence}.sqlite3",
        std::process::id()
    ))
}

fn mutation_clock(monotonic_ms: u64) -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: monotonic_ms + 1_000,
        monotonic_ms,
        fingerprint: "clock:test",
    }
}

fn lease_clock(monotonic_ms: u64) -> LeaseClock<'static> {
    lease_clock_named(monotonic_ms, "clock:test")
}

fn lease_clock_named(monotonic_ms: u64, fingerprint: &'static str) -> LeaseClock<'static> {
    LeaseClock {
        wall_time_ms: monotonic_ms + 1_000,
        monotonic_ms,
        fingerprint,
    }
}

fn mutation_clock_named(monotonic_ms: u64, fingerprint: &'static str) -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: monotonic_ms + 1_000,
        monotonic_ms,
        fingerprint,
    }
}

fn mutation_clock_row(path: &std::path::Path) -> (String, i64, i64) {
    rusqlite::Connection::open(path)
        .expect("mutation clock connection")
        .query_row(
            "SELECT clock_fingerprint, wall_time_ms, monotonic_ms
             FROM mutation_clocks WHERE owner_digest = ?1",
            [OWNER],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .expect("mutation clock row")
}

fn lease_row(path: &std::path::Path, key: &str) -> Option<(String, u64, String)> {
    rusqlite::Connection::open(path)
        .expect("lease connection")
        .query_row(
            "SELECT holder, fence, clock_fingerprint FROM leases
             WHERE owner_digest = ?1 AND lease_key = ?2",
            rusqlite::params![OWNER, key],
            |row| Ok((row.get(0)?, row.get::<_, i64>(1)? as u64, row.get(2)?)),
        )
        .optional()
        .expect("lease row")
}

fn schema_fact_snapshot(
    path: &std::path::Path,
) -> (
    Vec<(rusqlite::types::Value, rusqlite::types::Value)>,
    Vec<(rusqlite::types::Value, rusqlite::types::Value)>,
    Vec<(
        rusqlite::types::Value,
        rusqlite::types::Value,
        rusqlite::types::Value,
    )>,
) {
    let connection = rusqlite::Connection::open(path).expect("schema snapshot connection");
    let idempotency = {
        let mut statement = connection
            .prepare(
                "SELECT fingerprint, receipt_json FROM schema_idempotency
                 WHERE owner_digest = ?1 ORDER BY namespace, idempotency_key",
            )
            .expect("prepare idempotency snapshot");
        statement
            .query_map([OWNER], |row| {
                Ok((
                    row.get::<_, rusqlite::types::Value>(0)?,
                    row.get::<_, rusqlite::types::Value>(1)?,
                ))
            })
            .expect("query idempotency snapshot")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect idempotency snapshot")
    };
    let state = {
        let mut statement = connection
            .prepare(
                "SELECT current_version, integrity_digest FROM schema_state
                 WHERE owner_digest = ?1 ORDER BY namespace",
            )
            .expect("prepare state snapshot");
        statement
            .query_map([OWNER], |row| {
                Ok((
                    row.get::<_, rusqlite::types::Value>(0)?,
                    row.get::<_, rusqlite::types::Value>(1)?,
                ))
            })
            .expect("query state snapshot")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect state snapshot")
    };
    let steps = {
        let mut statement = connection
            .prepare(
                "SELECT step_id, state, digest FROM schema_steps
                 WHERE owner_digest = ?1 ORDER BY namespace, step_id",
            )
            .expect("prepare step snapshot");
        statement
            .query_map([OWNER], |row| {
                Ok((
                    row.get::<_, rusqlite::types::Value>(0)?,
                    row.get::<_, rusqlite::types::Value>(1)?,
                    row.get::<_, rusqlite::types::Value>(2)?,
                ))
            })
            .expect("query step snapshot")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect step snapshot")
    };
    (idempotency, state, steps)
}

fn atomic_input<'a>(
    expected_revision: u32,
    value: Option<&'a [u8]>,
    idempotency_key: &'a str,
    fingerprint: &'a str,
    clock_ms: u64,
) -> AtomicCommit<'a> {
    AtomicCommit {
        owner_digest: OWNER,
        kind: "kind",
        id: "id",
        expected_revision,
        value,
        codec_id: "utf8",
        codec_version: 1,
        idempotency_key,
        fingerprint,
        lease: None,
        clock: mutation_clock(clock_ms),
    }
}

#[test]
fn atomic_idempotency_tombstone_clock_and_raw_values_are_transactional() {
    let store = SqliteStore::open_in_memory().expect("store");
    let first =
        commit(&store, atomic_input(0, Some(b"A"), "key-a", ATOMIC_FP_A, 1)).expect("first");
    let second =
        commit(&store, atomic_input(1, Some(b"B"), "key-b", ATOMIC_FP_B, 2)).expect("second");
    let replay =
        commit(&store, atomic_input(0, Some(b"A"), "key-a", ATOMIC_FP_A, 0)).expect("replay");
    assert_eq!(first, replay);
    let record = get(&store, OWNER, "kind", "id")
        .expect("get")
        .expect("record");
    assert_eq!(record.revision, second.revision);
    assert_eq!(record.codec_id, "utf8");
    assert_eq!(record.value, b"B");
    assert_eq!(
        commit(&store, atomic_input(2, Some(b"C"), "key-a", ATOMIC_FP_C, 4),),
        Err(StorageError::IdempotencyConflict)
    );
    assert_eq!(
        commit(&store, atomic_input(2, Some(b"C"), "key-c", ATOMIC_FP_D, 1),),
        Err(StorageError::ClockUnsafe)
    );
    let tombstone =
        commit(&store, atomic_input(2, None, "key-delete", ATOMIC_FP_E, 5)).expect("delete");
    assert_eq!(tombstone.revision, 3);
    assert_eq!(
        get(&store, OWNER, "kind", "id").expect("get after delete"),
        None
    );
    assert!(list(&store, OWNER, "kind", "utf8", 1)
        .expect("list")
        .records
        .is_empty());
}

#[test]
fn atomic_commit_canonical_admission_prevents_poisoned_rows() {
    let path = temp_database("atomic-canonical-admission");
    let store = SqliteStore::open(&path).expect("store");
    let oversized = vec![7_u8; 1_048_577];
    let too_long_kind = "a".repeat(129);
    let too_long_id = "a".repeat(257);
    let too_long_codec = "c".repeat(129);
    let too_long_key = "k".repeat(257);
    let invalid = vec![
        AtomicCommit {
            owner_digest: OWNER,
            kind: "Invalid",
            id: "invalid-kind",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "invalid-kind",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: &too_long_kind,
            id: "long-kind",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "long-kind",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: &too_long_id,
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "long-id",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "invalid-codec",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "Invalid",
            codec_version: 1,
            idempotency_key: "invalid-codec",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "long-codec",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: &too_long_codec,
            codec_version: 1,
            idempotency_key: "long-codec",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "zero-codec-version",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 0,
            idempotency_key: "zero-codec-version",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "high-codec-version",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: u32::MAX,
            idempotency_key: "high-codec-version",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "oversized-value",
            expected_revision: 0,
            value: Some(&oversized),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "oversized-value",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "long-idempotency",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: &too_long_key,
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "invalid-fingerprint",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "invalid-fingerprint",
            fingerprint: "sha256:ABC",
            lease: None,
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "invalid-lease-key",
            expected_revision: 0,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "invalid-lease-key",
            fingerprint: ATOMIC_FP_A,
            lease: Some(prologue_storage::atomic::AtomicLease {
                key: "bad/key",
                fence: 1,
            }),
            clock: mutation_clock(1),
        },
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: "high-revision",
            expected_revision: 2_147_483_648,
            value: Some(b"x"),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "high-revision",
            fingerprint: ATOMIC_FP_A,
            lease: None,
            clock: mutation_clock(1),
        },
    ];

    for input in invalid {
        assert_eq!(commit(&store, input), Err(StorageError::OptionsInvalid));
        let connection = rusqlite::Connection::open(&path).expect("count connection");
        let record_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM atomic_records", [], |row| row.get(0))
            .expect("record count");
        let ledger_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM atomic_idempotency", [], |row| {
                row.get(0)
            })
            .expect("ledger count");
        assert_eq!((record_count, ledger_count), (0, 0));
    }

    for reserved in [
        "permission-snapshot",
        "result-resource-head",
        "result-resource-use",
        "result-resource-refgate",
        "model-network-dispatch",
        "authorization-grant",
        "storage-txn-handle",
    ] {
        assert_eq!(
            commit(
                &store,
                AtomicCommit {
                    owner_digest: OWNER,
                    kind: reserved,
                    id: "reserved",
                    expected_revision: 0,
                    value: Some(b"x"),
                    codec_id: "utf8",
                    codec_version: 1,
                    idempotency_key: "reserved",
                    fingerprint: ATOMIC_FP_A,
                    lease: None,
                    clock: mutation_clock(1),
                },
            ),
            Err(StorageError::OptionsInvalid),
        );
    }

    let kind = "a".repeat(128);
    let id = "i".repeat(256);
    let codec_id = "c".repeat(128);
    let idempotency_key = "k".repeat(256);
    let max_value = vec![5_u8; 1_048_576];
    let value_digest = sha256_digest(&max_value);
    let receipt = commit(
        &store,
        AtomicCommit {
            owner_digest: OWNER,
            kind: &kind,
            id: &id,
            expected_revision: 0,
            value: Some(&max_value),
            codec_id: &codec_id,
            codec_version: 2_147_483_647,
            idempotency_key: &idempotency_key,
            fingerprint: ATOMIC_FP_B,
            lease: None,
            clock: mutation_clock(2),
        },
    )
    .expect("canonical boundary commit");
    assert_eq!(receipt.revision, 1);
    assert!(matches!(
        inspect_commit(
            &store,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: &kind,
                id: &id,
                expected_revision: 0,
                codec_id: &codec_id,
                codec_version: 2_147_483_647,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: &idempotency_key,
                fingerprint: ATOMIC_FP_B,
            },
        ),
        Ok(AtomicCommitRecoveryInspection::Committed { .. })
    ));

    let terminal_id = "revision-max";
    let seed_value = b"seed";
    let seed_digest = sha256_digest(seed_value);
    let connection = rusqlite::Connection::open(&path).expect("terminal seed connection");
    connection
        .execute(
            "INSERT INTO atomic_records
             (owner_digest, kind, id, revision, codec_id, codec_version, value, value_digest, deleted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)",
            rusqlite::params![
                OWNER,
                "settings",
                terminal_id,
                2_147_483_646_i64,
                "utf8",
                1_i64,
                seed_value,
                seed_digest,
            ],
        )
        .expect("seed current MAX-1 record");
    drop(connection);

    let empty_digest = sha256_digest(b"");
    let terminal_receipt = commit(
        &store,
        AtomicCommit {
            owner_digest: OWNER,
            kind: "settings",
            id: terminal_id,
            expected_revision: 2_147_483_646,
            value: Some(b""),
            codec_id: "utf8",
            codec_version: 1,
            idempotency_key: "revision-max-commit",
            fingerprint: ATOMIC_FP_C,
            lease: None,
            clock: mutation_clock(3),
        },
    )
    .expect("MAX-1 to MAX commit");
    assert_eq!(terminal_receipt.revision, 2_147_483_647);
    assert!(matches!(
        inspect_commit(
            &store,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "settings",
                id: terminal_id,
                expected_revision: 2_147_483_646,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&empty_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "revision-max-commit",
                fingerprint: ATOMIC_FP_C,
            },
        ),
        Ok(AtomicCommitRecoveryInspection::Committed { .. })
    ));

    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind: "settings",
                id: "revision-lower",
                expected_revision: 2_147_483_647,
                value: Some(b"next"),
                codec_id: "utf8",
                codec_version: 1,
                idempotency_key: "revision-lower",
                fingerprint: ATOMIC_FP_D,
                lease: None,
                clock: mutation_clock(4),
            },
        ),
        Err(StorageError::RevisionConflict {
            current_revision: 0,
        })
    );
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind: "settings",
                id: terminal_id,
                expected_revision: 2_147_483_647,
                value: Some(b"next"),
                codec_id: "utf8",
                codec_version: 1,
                idempotency_key: "revision-overflow",
                fingerprint: ATOMIC_FP_E,
                lease: None,
                clock: mutation_clock(4),
            },
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        get(&store, OWNER, "settings", terminal_id)
            .expect("terminal row")
            .expect("terminal live row")
            .value,
        b"",
    );
    assert_eq!(
        get(&store, OWNER, "settings", "revision-lower").expect("lower-current row"),
        None,
    );
    let connection = rusqlite::Connection::open(&path).expect("terminal ledger connection");
    let rejected_ledger_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM atomic_idempotency
             WHERE idempotency_key IN ('revision-lower', 'revision-overflow')",
            [],
            |row| row.get(0),
        )
        .expect("rejected terminal ledger count");
    assert_eq!(rejected_ledger_count, 0);
    drop(connection);

    drop(store);
    let _ = fs::remove_file(path);
}

#[test]
fn journal_offsets_and_lease_fences_share_the_mutation_transaction() {
    let store = SqliteStore::open_in_memory().expect("store");
    append(
        &store,
        JournalAppend {
            owner_digest: OWNER,
            stream_key: "stream",
            expected_physical_offset: 0,
            bytes: b"one",
            lease: None,
            identity: None,
            clock: mutation_clock(10),
        },
    )
    .expect("append");
    assert_eq!(
        append(
            &store,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "stream",
                expected_physical_offset: 0,
                bytes: b"two",
                lease: None,
                identity: None,
                clock: mutation_clock(11),
            }
        ),
        Err(StorageError::SequenceConflict)
    );

    let lease = acquire(
        &store,
        OWNER,
        "journal:stream",
        "holder-a",
        10,
        lease_clock(20),
    )
    .expect("lease");
    append(
        &store,
        JournalAppend {
            owner_digest: OWNER,
            stream_key: "stream",
            expected_physical_offset: 1,
            bytes: b"two",
            lease: Some(JournalLease {
                key: "journal:stream",
                fence: lease.fence,
            }),
            identity: None,
            clock: mutation_clock(21),
        },
    )
    .expect("fenced append");
    assert_eq!(
        append(
            &store,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "stream",
                expected_physical_offset: 2,
                bytes: b"three",
                lease: Some(JournalLease {
                    key: "journal:stream",
                    fence: lease.fence - 1
                }),
                identity: None,
                clock: mutation_clock(22),
            }
        ),
        Err(StorageError::LeaseLost)
    );
    assert_eq!(
        read(&store, OWNER, "stream", None, 10).expect("read").len(),
        2
    );

    assert_eq!(
        renew(
            &store,
            OWNER,
            "journal:stream",
            "holder-a",
            lease.fence - 1,
            10,
            lease_clock(22)
        ),
        Err(StorageError::LeaseLost)
    );
    assert_eq!(
        assert_current_fence(
            &store,
            OWNER,
            "journal:stream",
            lease.fence - 1,
            lease_clock(22)
        ),
        Err(StorageError::LeaseLost)
    );
}

#[test]
fn journal_retained_identity_reopens_replays_and_rejects_corrupt_relations() {
    const FINGERPRINT: &str =
        "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const CHANGED: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let path = temp_database("retained-journal");
    let legacy_path = temp_database("legacy-journal-migration");
    rusqlite::Connection::open(&legacy_path)
        .expect("legacy connection")
        .execute_batch(
            "CREATE TABLE journal_streams (
                owner_digest TEXT NOT NULL, stream_key TEXT NOT NULL, next_offset INTEGER NOT NULL,
                PRIMARY KEY (owner_digest, stream_key)
             );
             CREATE TABLE journal_entries (
                owner_digest TEXT NOT NULL, stream_key TEXT NOT NULL, physical_offset INTEGER NOT NULL,
                bytes BLOB NOT NULL, digest TEXT NOT NULL,
                PRIMARY KEY (owner_digest, stream_key, physical_offset)
             );",
        )
        .expect("legacy schema");
    let legacy_shape = || {
        let connection = rusqlite::Connection::open(&legacy_path).expect("legacy inspect");
        let sql = connection
            .prepare(
                "SELECT name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
            )
            .expect("master")
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
            })
            .expect("master rows")
            .collect::<Result<Vec<_>, _>>()
            .expect("master snapshot");
        let mut columns = Vec::new();
        for table in ["journal_streams", "journal_entries"] {
            let values = connection
                .prepare(&format!("PRAGMA table_info('{table}')"))
                .expect("columns")
                .query_map([], |row| row.get::<_, String>(1))
                .expect("column rows")
                .collect::<Result<Vec<_>, _>>()
                .expect("column snapshot");
            columns.push((table.to_owned(), values));
        }
        (sql, columns)
    };
    let legacy_before = legacy_shape();
    assert!(matches!(
        SqliteStore::open(&legacy_path),
        Err(StorageError::Corrupt)
    ));
    assert_eq!(legacy_shape(), legacy_before);
    let _ = fs::remove_file(legacy_path);
    let identity = JournalAppendIdentity {
        idempotency_key: "command-1",
        input_fingerprint: FINGERPRINT,
    };
    let first = {
        let store = SqliteStore::open(&path).expect("store");
        let lease =
            acquire(&store, OWNER, "retained", "runtime-a", 10, lease_clock(10)).expect("lease");
        let receipt = append(
            &store,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "retained",
                expected_physical_offset: 0,
                bytes: b"one",
                lease: Some(JournalLease {
                    key: "retained",
                    fence: lease.fence,
                }),
                identity: Some(identity),
                clock: mutation_clock(11),
            },
        )
        .expect("identity append");
        append(
            &store,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "retained",
                expected_physical_offset: 1,
                bytes: b"later",
                lease: None,
                identity: None,
                clock: mutation_clock(12),
            },
        )
        .expect("later append");
        receipt
    };
    assert_eq!(first.lease_fence, Some(1));
    assert_eq!(first.digest, sha256_digest(b"one"));
    {
        let reopened = SqliteStore::open(&path).expect("reopen");
        assert_eq!(
            inspect_append(&reopened, OWNER, "retained", identity).expect("inspect"),
            JournalAppendInspection::Committed(first.clone()),
        );
        assert_eq!(
            inspect_append(
                &reopened,
                OWNER,
                "retained",
                JournalAppendIdentity {
                    idempotency_key: "command-1",
                    input_fingerprint: CHANGED
                }
            )
            .expect("conflict inspect"),
            JournalAppendInspection::Conflict,
        );
        assert_eq!(
            inspect_append(&reopened, "sha256:other", "retained", identity)
                .expect("owner isolation"),
            JournalAppendInspection::Absent,
        );
        assert_eq!(
            inspect_append(&reopened, OWNER, "other", identity).expect("stream isolation"),
            JournalAppendInspection::Absent,
        );
        let replay = append(
            &reopened,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "retained",
                expected_physical_offset: 0,
                bytes: b"one",
                lease: Some(JournalLease {
                    key: "retained",
                    fence: 0,
                }),
                identity: Some(identity),
                clock: mutation_clock(0),
            },
        )
        .expect("replay precedes clock, fence, and advanced offset");
        assert_eq!(replay, first);
        assert_eq!(
            append(
                &reopened,
                JournalAppend {
                    owner_digest: OWNER,
                    stream_key: "retained",
                    expected_physical_offset: 0,
                    bytes: b"one",
                    lease: None,
                    identity: Some(JournalAppendIdentity {
                        idempotency_key: "command-1",
                        input_fingerprint: CHANGED
                    }),
                    clock: mutation_clock(13),
                }
            ),
            Err(StorageError::IdempotencyConflict)
        );
        assert_eq!(
            append(
                &reopened,
                JournalAppend {
                    owner_digest: OWNER,
                    stream_key: "retained",
                    expected_physical_offset: 1,
                    bytes: b"one",
                    lease: None,
                    identity: Some(identity),
                    clock: mutation_clock(13),
                }
            ),
            Err(StorageError::Corrupt)
        );
    }

    for (index, mutation) in [
        "UPDATE journal_entries SET idempotency_key = NULL, input_fingerprint = NULL, retained_relation_digest = NULL WHERE idempotency_key = 'command-1'",
        "DELETE FROM journal_entries WHERE owner_digest = 'sha256:owner' AND stream_key = 'retained' AND physical_offset = 0",
        "UPDATE journal_entries SET input_fingerprint = 'rewritten' WHERE idempotency_key = 'command-1'",
        "UPDATE journal_entries SET physical_offset = 7 WHERE idempotency_key = 'command-1'",
        "UPDATE journal_entries SET digest = 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' WHERE idempotency_key = 'command-1'",
        "UPDATE journal_entries SET lease_fence = 2 WHERE idempotency_key = 'command-1'",
    ].into_iter().enumerate() {
        let mutant_path = temp_database(&format!("retained-mutant-{index}"));
        fs::copy(&path, &mutant_path).expect("copy database");
        rusqlite::Connection::open(&mutant_path).expect("mutant connection").execute_batch(mutation).expect("mutate relation");
        let mutant = SqliteStore::open(&mutant_path).expect("open mutant");
        assert_eq!(inspect_append(&mutant, OWNER, "retained", identity), Err(StorageError::Corrupt), "mutant {index}");
        drop(mutant);
        let _ = fs::remove_file(mutant_path);
    }
    let _ = fs::remove_file(path);
}

#[test]
fn schema_steps_are_fenced_and_retained_idempotently() {
    let store = SqliteStore::open_in_memory().expect("store");
    let steps = vec!["add-settings".to_owned()];
    let lease = acquire(
        &store,
        OWNER,
        "runtime-schema",
        "migrator",
        100,
        lease_clock(100),
    )
    .expect("lease");
    let input = SchemaApply {
        owner_digest: OWNER,
        namespace: "settings",
        current_version: 0,
        target_version: 1,
        step_ids: &steps,
        lease_key: "runtime-schema",
        lease_fence: lease.fence,
        idempotency_key: "schema-1",
        fingerprint: "settings:0:1:add-settings",
        clock: mutation_clock(101),
    };
    let first = apply(&store, input.clone()).expect("apply");
    let replay = apply(
        &store,
        SchemaApply {
            clock: mutation_clock(102),
            ..input
        },
    )
    .expect("replay");
    assert_eq!(first, replay);
    assert_eq!(first.step_receipts[0].state, "verified");
    assert_eq!(
        inspect(&store, OWNER, "settings")
            .expect("inspect")
            .current_version,
        1
    );
}

#[test]
fn schema_apply_identity_fence_and_receipt_are_aligned() {
    const NAMESPACE: &str = "runtime";
    const FINGERPRINT: &str =
        "sha256:634a46ef12ab2fbbc04111c1918a0c3667abc861605e6270efb370989a574c8f";
    const CHANGED_FINGERPRINT: &str =
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let path = temp_database("schema-alignment");
    let store = SqliteStore::open(&path).expect("store");
    let steps = vec!["runtime-schema.compat-epoch:0-1".to_owned()];
    assert_eq!(
        sha256_digest(b"prologue-schema-apply-v1\0{\"currentVersion\":0,\"namespace\":\"runtime\",\"ownerDigest\":\"sha256:owner\",\"stepIds\":[\"runtime-schema.compat-epoch:0-1\"],\"targetVersion\":1}"),
        FINGERPRINT,
        "the current private identity uses the exact fence-free five-field preimage",
    );
    let first_lease = acquire(
        &store,
        OWNER,
        "runtime-schema",
        "runtime-a",
        100,
        lease_clock(100),
    )
    .expect("first runtime-schema lease");
    let input = |lease_fence, clock_ms, fingerprint| SchemaApply {
        owner_digest: OWNER,
        namespace: NAMESPACE,
        current_version: 0,
        target_version: 1,
        step_ids: &steps,
        lease_key: "runtime-schema",
        lease_fence,
        idempotency_key: "runtime-schema-migration",
        fingerprint,
        clock: mutation_clock(clock_ms),
    };

    let first = apply(&store, input(first_lease.fence, 101, FINGERPRINT)).expect("first apply");
    assert_eq!(first.current_version, 1, "CASE-01 current is the target");
    assert_eq!(first.target_version, 1);
    assert_eq!(first.step_receipts.len(), 1);
    assert_eq!(first.step_receipts[0].state, "verified");
    let facts_after_first = schema_fact_snapshot(&path);

    let same_fence = apply(&store, input(first_lease.fence, 102, FINGERPRINT))
        .expect("CASE-02 same-fence replay");
    assert_eq!(same_fence, first);
    assert_eq!(schema_fact_snapshot(&path), facts_after_first);
    assert_eq!(
        apply(&store, input(0, 0, CHANGED_FINGERPRINT)),
        Err(StorageError::IdempotencyConflict),
        "CASE-05 identity conflict precedes stale clock and fence",
    );

    let takeover = acquire(
        &store,
        OWNER,
        "runtime-schema",
        "runtime-b",
        100,
        lease_clock(200),
    )
    .expect("take over expired lease");
    assert!(takeover.fence > first_lease.fence);
    assert_eq!(
        apply(&store, input(first_lease.fence, 201, FINGERPRINT)),
        Err(StorageError::MigrationLeaseLost),
        "CASE-04 old fence cannot replay a retained receipt",
    );
    let higher_fence = apply(&store, input(takeover.fence, 202, FINGERPRINT))
        .expect("CASE-03 higher current fence replays retained receipt");
    assert_eq!(higher_fence, first);
    assert_eq!(schema_fact_snapshot(&path), facts_after_first);
    assert_eq!(
        apply(
            &store,
            SchemaApply {
                lease_key: "schema:runtime",
                ..input(takeover.fence, 203, FINGERPRINT)
            },
        ),
        Err(StorageError::OptionsInvalid),
        "only the canonical runtime-schema lease key is accepted",
    );
    assert_eq!(
        inspect(&store, OWNER, NAMESPACE)
            .expect("inspect target state")
            .current_version,
        1,
    );
    drop(store);
    let _ = fs::remove_file(&path);

    for (index, mutation) in [
        "UPDATE schema_idempotency SET receipt_json = '{'",
        "UPDATE schema_idempotency SET receipt_json = X'00'",
        "UPDATE schema_state SET current_version = 0",
        "UPDATE schema_state SET current_version = X'00'",
        "UPDATE schema_state SET integrity_digest = 'sha256:state-drift'",
        "UPDATE schema_state SET integrity_digest = X'00'",
        "DELETE FROM schema_steps",
        "UPDATE schema_steps SET state = 'applied'",
        "UPDATE schema_steps SET state = X'00'",
        "UPDATE schema_steps SET digest = 'sha256:step-drift'",
        "UPDATE schema_steps SET digest = X'00'",
    ]
    .into_iter()
    .enumerate()
    {
        let corrupt_path = temp_database(&format!("schema-corrupt-{index}"));
        {
            let corrupt_store = SqliteStore::open(&corrupt_path).expect("corrupt seed store");
            let lease = acquire(
                &corrupt_store,
                OWNER,
                "runtime-schema",
                "runtime-corrupt",
                100,
                lease_clock(100),
            )
            .expect("corrupt seed lease");
            apply(
                &corrupt_store,
                SchemaApply {
                    owner_digest: OWNER,
                    namespace: NAMESPACE,
                    current_version: 0,
                    target_version: 1,
                    step_ids: &steps,
                    lease_key: "runtime-schema",
                    lease_fence: lease.fence,
                    idempotency_key: "runtime-schema-migration",
                    fingerprint: FINGERPRINT,
                    clock: mutation_clock(101),
                },
            )
            .expect("corrupt seed apply");
        }
        rusqlite::Connection::open(&corrupt_path)
            .expect("corrupt mutation connection")
            .execute_batch(mutation)
            .expect("corrupt retained relation");
        let corrupted_facts = schema_fact_snapshot(&corrupt_path);
        {
            let corrupt_store = SqliteStore::open(&corrupt_path).expect("reopen corrupt store");
            assert_eq!(
                apply(
                    &corrupt_store,
                    SchemaApply {
                        owner_digest: OWNER,
                        namespace: NAMESPACE,
                        current_version: 0,
                        target_version: 1,
                        step_ids: &steps,
                        lease_key: "runtime-schema",
                        lease_fence: 1,
                        idempotency_key: "runtime-schema-migration",
                        fingerprint: FINGERPRINT,
                        clock: mutation_clock(102),
                    },
                ),
                Err(StorageError::Corrupt),
                "CASE-06 retained relation mutant {index} must fail closed",
            );
        }
        assert_eq!(
            schema_fact_snapshot(&corrupt_path),
            corrupted_facts,
            "CASE-06 mutant {index} must not be repaired",
        );
        let _ = fs::remove_file(corrupt_path);
    }

    let legacy_path = temp_database("schema-legacy-fence-fingerprint");
    const LEGACY_FINGERPRINT: &str =
        "sha256:193feeda7cb75e321ac50b90684e4a473b5fa8defc8af5b52487ddfca8fdfc78";
    assert_eq!(
        sha256_digest(b"prologue-schema-apply-v1\0{\"currentVersion\":0,\"leaseFence\":1,\"namespace\":\"runtime\",\"ownerDigest\":\"sha256:owner\",\"stepIds\":[\"runtime-schema.compat-epoch:0-1\"],\"targetVersion\":1}"),
        LEGACY_FINGERPRINT,
        "legacy identity literal includes the old lease fence field",
    );
    {
        let legacy_store = SqliteStore::open(&legacy_path).expect("legacy seed store");
        let lease = acquire(
            &legacy_store,
            OWNER,
            "runtime-schema",
            "runtime-legacy",
            100,
            lease_clock(100),
        )
        .expect("legacy seed lease");
        apply(
            &legacy_store,
            SchemaApply {
                owner_digest: OWNER,
                namespace: NAMESPACE,
                current_version: 0,
                target_version: 1,
                step_ids: &steps,
                lease_key: "runtime-schema",
                lease_fence: lease.fence,
                idempotency_key: "runtime-schema-migration",
                fingerprint: FINGERPRINT,
                clock: mutation_clock(101),
            },
        )
        .expect("legacy seed apply");
    }
    rusqlite::Connection::open(&legacy_path)
        .expect("legacy mutation connection")
        .execute(
            "UPDATE schema_idempotency SET fingerprint = ?1, receipt_json = '{'",
            [LEGACY_FINGERPRINT],
        )
        .expect("write legacy fence-bound identity");
    let legacy_facts = schema_fact_snapshot(&legacy_path);
    {
        let legacy_store = SqliteStore::open(&legacy_path).expect("reopen legacy store");
        assert_eq!(
            apply(
                &legacy_store,
                SchemaApply {
                    owner_digest: OWNER,
                    namespace: NAMESPACE,
                    current_version: 0,
                    target_version: 1,
                    step_ids: &steps,
                    lease_key: "runtime-schema",
                    lease_fence: 0,
                    idempotency_key: "runtime-schema-migration",
                    fingerprint: FINGERPRINT,
                    clock: mutation_clock(0),
                },
            ),
            Err(StorageError::IdempotencyConflict),
            "CASE-07 legacy fence-bound identity is not adopted",
        );
    }
    assert_eq!(schema_fact_snapshot(&legacy_path), legacy_facts);
    let _ = fs::remove_file(legacy_path);
}

#[test]
fn secure_material_is_ledgered_before_generation_and_destroy_is_a_tombstone() {
    let store = SqliteStore::open_in_memory().expect("store");
    let generated = Cell::new(0_u8);
    let input = SecureCreate {
        owner_digest: OWNER,
        operation: "provision",
        idempotency_key: "secure-1",
        fingerprint: "same-input",
        ref_id: "key:1",
        content_kind: "key-scope",
        aad_digest: "sha256:aad",
        digest: "sha256:receipt",
    };
    let first = create_with(&store, input.clone(), || {
        generated.set(generated.get() + 1);
        Ok(SecureMaterial {
            ciphertext: None,
            ciphertext_nonce: None,
            wrapped_key: vec![7; 32],
            wrapped_key_nonce: vec![8; 12],
        })
    })
    .expect("create");
    let replay = create_with(&store, input, || {
        generated.set(generated.get() + 1);
        Ok(SecureMaterial {
            ciphertext: None,
            ciphertext_nonce: None,
            wrapped_key: vec![9; 32],
            wrapped_key_nonce: vec![10; 12],
        })
    })
    .expect("replay");
    assert_eq!(first, replay);
    assert_eq!(generated.get(), 1, "replay must not generate another key");
    let token = authorize(
        &store,
        SecureAuthorize {
            owner_digest: OWNER,
            ref_id: "key:1",
            revision: 1,
            token_ref: "token:1",
            purpose: "test",
            request_digest: "sha256:request",
            expires_at_monotonic_ms: 200,
        },
    )
    .expect("authorize");
    assert_eq!(token.use_token_ref, "token:1");
    let destroyed = destroy(
        &store,
        OWNER,
        "key:1",
        1,
        "destroy-1",
        "destroy",
        "sha256:destroy",
    )
    .expect("destroy");
    assert_eq!(destroyed.cleanup, "pending");
    let tombstone = load(&store, OWNER, "key:1").expect("tombstone");
    assert!(tombstone.destroyed);
    assert!(tombstone.wrapped_key.is_none());
}

#[test]
fn permission_snapshot_kind_is_reserved_before_clock_and_sql() {
    let store = SqliteStore::open_in_memory().expect("store");
    let unsafe_clock = MutationClock {
        wall_time_ms: 1,
        monotonic_ms: 1,
        fingerprint: "clock:other",
    };
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind: "permission-snapshot",
                id: "snap.reserved",
                expected_revision: 0,
                value: Some(b"x".as_slice()),
                codec_id: "permission-snapshot-value-v1",
                codec_version: 1,
                idempotency_key: "reserved",
                fingerprint:
                    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                lease: None,
                clock: unsafe_clock,
            },
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        list(
            &store,
            OWNER,
            "permission-snapshot",
            "permission-snapshot-value-v1",
            1
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert!(get(&store, OWNER, "permission-snapshot", "snap.reserved")
        .expect("generic get remains available")
        .is_none());
}

#[test]
fn model_network_dispatch_kind_is_reserved_before_clock_and_sql() {
    let store = SqliteStore::open_in_memory().expect("store");
    let unsafe_clock = MutationClock {
        wall_time_ms: 1,
        monotonic_ms: 1,
        fingerprint: "clock:other",
    };
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind: "model-network-dispatch",
                id: "dispatch.reserved",
                expected_revision: 0,
                value: Some(b"x".as_slice()),
                codec_id: "model-network-dispatch-value-v1",
                codec_version: 1,
                idempotency_key: "reserved",
                fingerprint:
                    "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                lease: None,
                clock: unsafe_clock,
            },
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        list(
            &store,
            OWNER,
            "model-network-dispatch",
            "model-network-dispatch-value-v1",
            1
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert!(
        get(&store, OWNER, "model-network-dispatch", "dispatch.reserved")
            .expect("generic get remains available")
            .is_none()
    );
}

#[test]
fn mutation_recovery_inspection_reopens_and_rejects_corrupt_relations() {
    const FINGERPRINT: &str =
        "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const CHANGED: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    let path = temp_database("mutation-recovery-inspection");
    let value_digest = sha256_digest(b"A");
    let schema_steps = vec!["runtime-schema.compat-epoch:0-1".to_owned()];
    let schema_fingerprint = sha256_digest(b"prologue-schema-apply-v1\0schema-recovery-inspection");
    let secure_fingerprint =
        sha256_digest(b"prologue-secure-destroy-v1\0secure-recovery-inspection");
    let secure_receipt_digest = sha256_digest(
        format!("prologue-secure-destroy-receipt-v1\0{OWNER}\0secure:recovery\01").as_bytes(),
    );

    {
        let store = SqliteStore::open(&path).expect("store");
        assert_eq!(
            inspect_commit(
                &store,
                AtomicCommitInspection {
                    owner_digest: OWNER,
                    kind: "kind",
                    id: "id",
                    expected_revision: 0,
                    codec_id: "utf8",
                    codec_version: 1,
                    value_digest: Some(&value_digest),
                    lease_key: None,
                    lease_fence: None,
                    idempotency_key: "atomic-recovery",
                    fingerprint: FINGERPRINT,
                },
            ),
            Ok(AtomicCommitRecoveryInspection::Absent {
                current: AtomicTargetFact::Absent,
            }),
        );
        commit(
            &store,
            atomic_input(0, Some(b"A"), "atomic-recovery", FINGERPRINT, 1),
        )
        .expect("atomic commit");

        let lease = acquire(
            &store,
            OWNER,
            "runtime-schema",
            "recovery",
            100,
            lease_clock(10),
        )
        .expect("schema lease");
        assert!(matches!(
            inspect_apply(
                &store,
                SchemaApplyInspection {
                    owner_digest: OWNER,
                    namespace: "runtime",
                    current_version: 0,
                    target_version: 1,
                    step_ids: &schema_steps,
                    idempotency_key: "schema-recovery",
                    fingerprint: &schema_fingerprint,
                },
            ),
            Ok(SchemaApplyRecoveryInspection::Absent {
                state: prologue_storage::schema::SchemaInspection {
                    current_version: 0,
                    ..
                },
            })
        ));
        apply(
            &store,
            SchemaApply {
                owner_digest: OWNER,
                namespace: "runtime",
                current_version: 0,
                target_version: 1,
                step_ids: &schema_steps,
                lease_key: "runtime-schema",
                lease_fence: lease.fence,
                idempotency_key: "schema-recovery",
                fingerprint: &schema_fingerprint,
                clock: mutation_clock(11),
            },
        )
        .expect("schema apply");

        create_with(
            &store,
            SecureCreate {
                owner_digest: OWNER,
                operation: "provision",
                idempotency_key: "secure-create",
                fingerprint: FINGERPRINT,
                ref_id: "secure:recovery",
                content_kind: "key_scope",
                aad_digest: FINGERPRINT,
                digest: FINGERPRINT,
            },
            || {
                Ok(SecureMaterial {
                    ciphertext: None,
                    ciphertext_nonce: None,
                    wrapped_key: vec![7; 32],
                    wrapped_key_nonce: vec![8; 12],
                })
            },
        )
        .expect("secure create");
        assert_eq!(
            inspect_destroy(
                &store,
                SecureDestroyInspection {
                    owner_digest: OWNER,
                    ref_id: "secure:recovery",
                    expected_revision: 1,
                    idempotency_key: "secure-destroy",
                    fingerprint: &secure_fingerprint,
                },
            ),
            Ok(SecureDestroyRecoveryInspection::NotCommitted { active_revision: 1 }),
        );
        destroy(
            &store,
            OWNER,
            "secure:recovery",
            1,
            "secure-destroy",
            &secure_fingerprint,
            &secure_receipt_digest,
        )
        .expect("secure destroy");
    }

    let reopened = SqliteStore::open(&path).expect("reopen");
    assert!(matches!(
        inspect_commit(
            &reopened,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "atomic-recovery",
                fingerprint: FINGERPRINT,
            },
        ),
        Ok(AtomicCommitRecoveryInspection::Committed { .. })
    ));
    assert_eq!(
        inspect_commit(
            &reopened,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "atomic-recovery",
                fingerprint: CHANGED,
            },
        ),
        Ok(AtomicCommitRecoveryInspection::Conflict),
    );
    assert!(matches!(
        inspect_apply(
            &reopened,
            SchemaApplyInspection {
                owner_digest: OWNER,
                namespace: "runtime",
                current_version: 0,
                target_version: 1,
                step_ids: &schema_steps,
                idempotency_key: "schema-recovery",
                fingerprint: &schema_fingerprint,
            },
        ),
        Ok(SchemaApplyRecoveryInspection::Committed { .. })
    ));
    assert_eq!(
        inspect_apply(
            &reopened,
            SchemaApplyInspection {
                owner_digest: OWNER,
                namespace: "runtime",
                current_version: 0,
                target_version: 1,
                step_ids: &schema_steps,
                idempotency_key: "schema-recovery",
                fingerprint: CHANGED,
            },
        ),
        Ok(SchemaApplyRecoveryInspection::Conflict),
    );
    assert!(matches!(
        inspect_destroy(
            &reopened,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:recovery",
                expected_revision: 1,
                idempotency_key: "secure-destroy",
                fingerprint: &secure_fingerprint,
            },
        ),
        Ok(SecureDestroyRecoveryInspection::Committed { .. })
    ));
    assert_eq!(
        inspect_destroy(
            &reopened,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:recovery",
                expected_revision: 1,
                idempotency_key: "secure-destroy",
                fingerprint: CHANGED,
            },
        ),
        Ok(SecureDestroyRecoveryInspection::Conflict),
    );
    commit(
        &reopened,
        atomic_input(1, Some(b"B"), "atomic-higher", CHANGED, 12),
    )
    .expect("later atomic mutation");
    assert!(matches!(
        inspect_commit(
            &reopened,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "atomic-recovery",
                fingerprint: FINGERPRINT,
            },
        ),
        Ok(AtomicCommitRecoveryInspection::Committed { .. })
    ));
    drop(reopened);

    let connection = rusqlite::Connection::open(&path).expect("invalid boolean connection");
    connection
        .execute(
            "UPDATE atomic_records SET deleted = 2 WHERE owner_digest = ?1 AND kind = 'kind' AND id = 'id'",
            [OWNER],
        )
        .expect("corrupt atomic deleted flag");
    drop(connection);
    let invalid_boolean = SqliteStore::open(&path).expect("invalid boolean reopen");
    assert_eq!(
        inspect_commit(
            &invalid_boolean,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "atomic-recovery",
                fingerprint: FINGERPRINT,
            },
        ),
        Err(StorageError::Corrupt),
    );
    drop(invalid_boolean);
    rusqlite::Connection::open(&path)
        .expect("restore boolean connection")
        .execute(
            "UPDATE atomic_records SET deleted = 0 WHERE owner_digest = ?1 AND kind = 'kind' AND id = 'id'",
            [OWNER],
        )
        .expect("restore atomic deleted flag");

    let connection = rusqlite::Connection::open(&path).expect("corruption connection");
    connection
        .execute(
            "UPDATE atomic_idempotency SET receipt_json = '{}' WHERE idempotency_key = 'atomic-recovery'",
            [],
        )
        .expect("corrupt atomic receipt");
    connection
        .execute(
            "DELETE FROM schema_steps WHERE step_id = 'runtime-schema.compat-epoch:0-1'",
            [],
        )
        .expect("remove schema step");
    connection
        .execute(
            "UPDATE secure_content SET wrapped_key = X'01' WHERE ref_id = 'secure:recovery'",
            [],
        )
        .expect("restore half secure key");
    drop(connection);
    let corrupt = SqliteStore::open(&path).expect("corrupt reopen");
    assert_eq!(
        inspect_commit(
            &corrupt,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&value_digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "atomic-recovery",
                fingerprint: FINGERPRINT,
            },
        ),
        Err(StorageError::Corrupt),
    );
    assert_eq!(
        inspect_apply(
            &corrupt,
            SchemaApplyInspection {
                owner_digest: OWNER,
                namespace: "runtime",
                current_version: 0,
                target_version: 1,
                step_ids: &schema_steps,
                idempotency_key: "schema-recovery",
                fingerprint: &schema_fingerprint,
            },
        ),
        Err(StorageError::Corrupt),
    );
    assert_eq!(
        inspect_destroy(
            &corrupt,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:recovery",
                expected_revision: 1,
                idempotency_key: "secure-destroy",
                fingerprint: &secure_fingerprint,
            },
        ),
        Err(StorageError::PurgeUncertain),
    );
    drop(corrupt);
    let _ = fs::remove_file(path);

    let concurrent = Arc::new(SqliteStore::open_in_memory().expect("concurrent store"));
    let barrier = Arc::new(Barrier::new(2));
    let writer_store = Arc::clone(&concurrent);
    let writer_barrier = Arc::clone(&barrier);
    let writer = thread::spawn(move || {
        writer_barrier.wait();
        commit(
            &writer_store,
            atomic_input(0, Some(b"A"), "concurrent-recovery", FINGERPRINT, 1),
        )
    });
    let reader_store = Arc::clone(&concurrent);
    let reader_barrier = Arc::clone(&barrier);
    let reader = thread::spawn(move || {
        let digest = sha256_digest(b"A");
        reader_barrier.wait();
        inspect_commit(
            &reader_store,
            AtomicCommitInspection {
                owner_digest: OWNER,
                kind: "kind",
                id: "id",
                expected_revision: 0,
                codec_id: "utf8",
                codec_version: 1,
                value_digest: Some(&digest),
                lease_key: None,
                lease_fence: None,
                idempotency_key: "concurrent-recovery",
                fingerprint: FINGERPRINT,
            },
        )
    });
    writer
        .join()
        .expect("writer thread")
        .expect("writer result");
    match reader
        .join()
        .expect("reader thread")
        .expect("reader result")
    {
        AtomicCommitRecoveryInspection::Absent {
            current: AtomicTargetFact::Absent,
        }
        | AtomicCommitRecoveryInspection::Committed { .. } => {}
        other => panic!("inspection observed a half relation: {other:?}"),
    }

    let concurrent_schema = Arc::new(SqliteStore::open_in_memory().expect("schema concurrent"));
    let schema_lease = acquire(
        &concurrent_schema,
        OWNER,
        "runtime-schema",
        "schema-concurrent",
        100,
        lease_clock(20),
    )
    .expect("schema concurrent lease");
    let schema_barrier = Arc::new(Barrier::new(2));
    let writer_store = Arc::clone(&concurrent_schema);
    let writer_barrier = Arc::clone(&schema_barrier);
    let writer = thread::spawn(move || {
        let steps = vec!["runtime-schema.concurrent:0-1".to_owned()];
        let fingerprint = sha256_digest(b"prologue-schema-apply-v1\0schema-concurrent");
        writer_barrier.wait();
        apply(
            &writer_store,
            SchemaApply {
                owner_digest: OWNER,
                namespace: "runtime-concurrent",
                current_version: 0,
                target_version: 1,
                step_ids: &steps,
                lease_key: "runtime-schema",
                lease_fence: schema_lease.fence,
                idempotency_key: "schema-concurrent",
                fingerprint: &fingerprint,
                clock: mutation_clock(21),
            },
        )
    });
    let reader_store = Arc::clone(&concurrent_schema);
    let reader_barrier = Arc::clone(&schema_barrier);
    let reader = thread::spawn(move || {
        let steps = vec!["runtime-schema.concurrent:0-1".to_owned()];
        let fingerprint = sha256_digest(b"prologue-schema-apply-v1\0schema-concurrent");
        reader_barrier.wait();
        inspect_apply(
            &reader_store,
            SchemaApplyInspection {
                owner_digest: OWNER,
                namespace: "runtime-concurrent",
                current_version: 0,
                target_version: 1,
                step_ids: &steps,
                idempotency_key: "schema-concurrent",
                fingerprint: &fingerprint,
            },
        )
    });
    writer
        .join()
        .expect("schema writer thread")
        .expect("schema writer result");
    match reader
        .join()
        .expect("schema reader thread")
        .expect("schema reader result")
    {
        SchemaApplyRecoveryInspection::Absent { state } if state.current_version == 0 => {}
        SchemaApplyRecoveryInspection::Committed { .. } => {}
        other => panic!("schema inspection observed a half relation: {other:?}"),
    }

    let concurrent_secure = Arc::new(SqliteStore::open_in_memory().expect("secure concurrent"));
    create_with(
        &concurrent_secure,
        SecureCreate {
            owner_digest: OWNER,
            operation: "provision",
            idempotency_key: "secure-concurrent-create",
            fingerprint: FINGERPRINT,
            ref_id: "secure:concurrent",
            content_kind: "key_scope",
            aad_digest: FINGERPRINT,
            digest: FINGERPRINT,
        },
        || {
            Ok(SecureMaterial {
                ciphertext: None,
                ciphertext_nonce: None,
                wrapped_key: vec![9; 32],
                wrapped_key_nonce: vec![10; 12],
            })
        },
    )
    .expect("secure concurrent create");
    let secure_barrier = Arc::new(Barrier::new(2));
    let writer_store = Arc::clone(&concurrent_secure);
    let writer_barrier = Arc::clone(&secure_barrier);
    let writer = thread::spawn(move || {
        let fingerprint = sha256_digest(b"prologue-secure-destroy-v1\0secure-concurrent");
        let receipt_digest = sha256_digest(
            format!("prologue-secure-destroy-receipt-v1\0{OWNER}\0secure:concurrent\01").as_bytes(),
        );
        writer_barrier.wait();
        destroy(
            &writer_store,
            OWNER,
            "secure:concurrent",
            1,
            "secure-concurrent-destroy",
            &fingerprint,
            &receipt_digest,
        )
    });
    let reader_store = Arc::clone(&concurrent_secure);
    let reader_barrier = Arc::clone(&secure_barrier);
    let reader = thread::spawn(move || {
        let fingerprint = sha256_digest(b"prologue-secure-destroy-v1\0secure-concurrent");
        reader_barrier.wait();
        inspect_destroy(
            &reader_store,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:concurrent",
                expected_revision: 1,
                idempotency_key: "secure-concurrent-destroy",
                fingerprint: &fingerprint,
            },
        )
    });
    writer
        .join()
        .expect("secure writer thread")
        .expect("secure writer result");
    match reader
        .join()
        .expect("secure reader thread")
        .expect("secure reader result")
    {
        SecureDestroyRecoveryInspection::NotCommitted { active_revision: 1 }
        | SecureDestroyRecoveryInspection::Committed { .. } => {}
        other => panic!("secure inspection observed a half relation: {other:?}"),
    }
}

#[test]
fn secure_destroy_inspection_separates_operational_reads_from_ambiguous_types() {
    const FINGERPRINT: &str =
        "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let unavailable_path = temp_database("secure-inspection-unavailable");
    let unavailable_store = SqliteStore::open(&unavailable_path).expect("unavailable seed store");
    rusqlite::Connection::open(&unavailable_path)
        .expect("unavailable mutation connection")
        .execute_batch("DROP TABLE secure_idempotency")
        .expect("remove secure inspection ledger");
    assert_eq!(
        inspect_destroy(
            &unavailable_store,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:unavailable",
                expected_revision: 1,
                idempotency_key: "secure-unavailable",
                fingerprint: FINGERPRINT,
            },
        ),
        Err(StorageError::SecureContentUnavailable),
    );
    drop(unavailable_store);
    let _ = fs::remove_file(unavailable_path);

    let ambiguous_path = temp_database("secure-inspection-ambiguous-type");
    let ambiguous_store = SqliteStore::open(&ambiguous_path).expect("ambiguous seed store");
    rusqlite::Connection::open(&ambiguous_path)
        .expect("ambiguous mutation connection")
        .execute(
            "INSERT INTO secure_idempotency
             (owner_digest, operation, idempotency_key, fingerprint, receipt_json)
             VALUES (?1, 'destroy', 'secure-ambiguous', ?2, X'00')",
            [OWNER, FINGERPRINT],
        )
        .expect("insert type-ambiguous secure receipt");
    assert_eq!(
        inspect_destroy(
            &ambiguous_store,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:ambiguous",
                expected_revision: 1,
                idempotency_key: "secure-ambiguous",
                fingerprint: FINGERPRINT,
            },
        ),
        Err(StorageError::PurgeUncertain),
    );
    drop(ambiguous_store);
    let _ = fs::remove_file(ambiguous_path);

    let corrupt_path = temp_database("secure-inspection-native-corrupt");
    let corrupt_store = SqliteStore::open(&corrupt_path).expect("native corruption seed store");
    rusqlite::Connection::open(&corrupt_path)
        .expect("native corruption connection")
        .execute_batch(
            "PRAGMA writable_schema = ON;
             UPDATE sqlite_schema SET rootpage = 2147483647
             WHERE type = 'table' AND name = 'secure_idempotency';
             PRAGMA schema_version = 2147483646;
             PRAGMA writable_schema = OFF;",
        )
        .expect("install native corrupt root page");
    assert_eq!(
        inspect_destroy(
            &corrupt_store,
            SecureDestroyInspection {
                owner_digest: OWNER,
                ref_id: "secure:corrupt",
                expected_revision: 1,
                idempotency_key: "secure-corrupt",
                fingerprint: FINGERPRINT,
            },
        ),
        Err(StorageError::PurgeUncertain),
    );
    drop(corrupt_store);
    let _ = fs::remove_file(corrupt_path);
}

#[test]
fn lease_epoch_restart_after_release() {
    const KEY: &str = "runtime-schema";
    let path = temp_database("lease-epoch-restart-release");
    let store = SqliteStore::open(&path).expect("store");
    let first = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-a",
        100,
        lease_clock_named(100, "clock:epoch-a"),
    )
    .expect("first acquire");
    assert_eq!(first.fence, 1);
    assert_eq!(first.clock_fingerprint, "clock:epoch-a");
    release(&store, OWNER, KEY, "runtime-a", first.fence).expect("release");
    assert_eq!(lease_row(&path, KEY), None);
    let (fingerprint, _, _) = mutation_clock_row(&path);
    assert_eq!(fingerprint, "clock:epoch-a");

    let second = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-b",
        100,
        lease_clock_named(10, "clock:epoch-b"),
    )
    .expect("epoch restart acquire");
    assert!(second.fence > first.fence);
    assert_eq!(second.holder, "runtime-b");
    assert_eq!(second.clock_fingerprint, "clock:epoch-b");
    let (fingerprint, wall, monotonic) = mutation_clock_row(&path);
    assert_eq!(fingerprint, "clock:epoch-b");
    assert_eq!(wall, 1_010);
    assert_eq!(monotonic, 10);
    drop(store);
    let _ = fs::remove_file(&path);
}

#[test]
fn lease_epoch_restart_live_fingerprint_is_clock_unsafe() {
    const KEY: &str = "runtime-schema";
    let path = temp_database("lease-epoch-restart-live");
    let store = SqliteStore::open(&path).expect("store");
    let first = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-a",
        100,
        lease_clock_named(100, "clock:epoch-a"),
    )
    .expect("first acquire");
    let before = mutation_clock_row(&path);
    let before_lease = lease_row(&path, KEY).expect("live lease");
    assert_eq!(
        acquire(
            &store,
            OWNER,
            KEY,
            "runtime-b",
            100,
            lease_clock_named(110, "clock:epoch-b"),
        ),
        Err(StorageError::ClockUnsafe)
    );
    assert_eq!(mutation_clock_row(&path), before);
    assert_eq!(
        lease_row(&path, KEY).expect("unchanged lease"),
        before_lease
    );
    let replay = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-a",
        100,
        lease_clock_named(120, "clock:epoch-a"),
    )
    .expect("same-epoch holder replay");
    assert_eq!(replay.fence, first.fence);
    drop(store);
    let _ = fs::remove_file(&path);
}

#[test]
fn lease_epoch_restart_wall_expired_takeover() {
    const KEY: &str = "runtime-schema";
    let path = temp_database("lease-epoch-restart-expired");
    let store = SqliteStore::open(&path).expect("store");
    let first = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-a",
        10,
        lease_clock_named(100, "clock:epoch-a"),
    )
    .expect("first acquire");
    assert_eq!(first.expires_at_ms, 1_110);
    let second = acquire(
        &store,
        OWNER,
        KEY,
        "runtime-b",
        10,
        lease_clock_named(110, "clock:epoch-b"),
    )
    .expect("wall-expired leftover takeover");
    assert!(second.fence > first.fence);
    assert_eq!(second.holder, "runtime-b");
    assert_eq!(second.clock_fingerprint, "clock:epoch-b");
    let (fingerprint, _, _) = mutation_clock_row(&path);
    assert_eq!(fingerprint, "clock:epoch-b");
    drop(store);
    let _ = fs::remove_file(&path);
}

#[test]
fn lease_epoch_restart_same_fingerprint_regression() {
    let store = SqliteStore::open_in_memory().expect("store");
    acquire(
        &store,
        OWNER,
        "runtime-schema",
        "runtime-a",
        100,
        lease_clock_named(100, "clock:epoch-a"),
    )
    .expect("first acquire");
    assert_eq!(
        acquire(
            &store,
            OWNER,
            "runtime-schema",
            "runtime-a",
            100,
            lease_clock_named(50, "clock:epoch-a"),
        ),
        Err(StorageError::ClockUnsafe)
    );
}

#[test]
fn lease_epoch_restart_atomic_and_journal_without_acquire() {
    let path = temp_database("lease-epoch-restart-no-acquire");
    let store = SqliteStore::open(&path).expect("store");
    let first = acquire(
        &store,
        OWNER,
        "runtime-schema",
        "runtime-a",
        100,
        lease_clock_named(100, "clock:epoch-a"),
    )
    .expect("first acquire");
    release(&store, OWNER, "runtime-schema", "runtime-a", first.fence).expect("release");
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                clock: mutation_clock_named(20, "clock:epoch-b"),
                ..atomic_input(0, Some(b"A"), "key-epoch-b", ATOMIC_FP_A, 20)
            },
        ),
        Err(StorageError::ClockUnsafe)
    );
    assert_eq!(
        append(
            &store,
            JournalAppend {
                owner_digest: OWNER,
                stream_key: "stream",
                expected_physical_offset: 0,
                bytes: b"one",
                lease: None,
                identity: None,
                clock: mutation_clock_named(21, "clock:epoch-b"),
            },
        ),
        Err(StorageError::ClockUnsafe)
    );
    let (fingerprint, _, _) = mutation_clock_row(&path);
    assert_eq!(fingerprint, "clock:epoch-a");
    drop(store);
    let _ = fs::remove_file(&path);
}
