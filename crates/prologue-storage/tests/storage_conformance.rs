use std::{
    cell::Cell,
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::sha256_digest;
use prologue_storage::{
    SqliteStore, StorageError,
    atomic::{AtomicCommit, commit, get, list},
    journal::{
        JournalAppend, JournalAppendIdentity, JournalAppendInspection, JournalLease, append,
        inspect_append, read,
    },
    lease::{LeaseClock, acquire, assert_current_fence, renew},
    schema::{SchemaApply, apply, inspect},
    secure_content::{
        SecureAuthorize, SecureCreate, SecureMaterial, authorize, create_with, destroy, load,
    },
    sqlite::MutationClock,
};

const OWNER: &str = "sha256:owner";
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
    LeaseClock {
        wall_time_ms: monotonic_ms + 1_000,
        monotonic_ms,
        fingerprint: "clock:test",
    }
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
    let first = commit(&store, atomic_input(0, Some(b"A"), "key-a", "A", 1)).expect("first");
    let second = commit(&store, atomic_input(1, Some(b"B"), "key-b", "B", 2)).expect("second");
    let replay = commit(&store, atomic_input(0, Some(b"A"), "key-a", "A", 0)).expect("replay");
    assert_eq!(first, replay);
    let record = get(&store, OWNER, "kind", "id")
        .expect("get")
        .expect("record");
    assert_eq!(record.revision, second.revision);
    assert_eq!(record.codec_id, "utf8");
    assert_eq!(record.value, b"B");
    assert_eq!(
        commit(&store, atomic_input(2, Some(b"C"), "key-a", "changed", 4)),
        Err(StorageError::IdempotencyConflict)
    );
    assert_eq!(
        commit(&store, atomic_input(2, Some(b"C"), "key-c", "C", 1)),
        Err(StorageError::ClockUnsafe)
    );
    let tombstone =
        commit(&store, atomic_input(2, None, "key-delete", "delete", 5)).expect("delete");
    assert_eq!(tombstone.revision, 3);
    assert_eq!(
        get(&store, OWNER, "kind", "id").expect("get after delete"),
        None
    );
    assert!(
        list(&store, OWNER, "kind", "utf8", 1)
            .expect("list")
            .records
            .is_empty()
    );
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
    let migrated = SqliteStore::open(&legacy_path).expect("additive migration");
    append(
        &migrated,
        JournalAppend {
            owner_digest: OWNER,
            stream_key: "migrated",
            expected_physical_offset: 0,
            bytes: b"migrated",
            lease: None,
            identity: Some(JournalAppendIdentity {
                idempotency_key: "migrated-command",
                input_fingerprint: FINGERPRINT,
            }),
            clock: mutation_clock(1),
        },
    )
    .expect("append after additive migration");
    assert!(matches!(
        inspect_append(
            &migrated,
            OWNER,
            "migrated",
            JournalAppendIdentity {
                idempotency_key: "migrated-command",
                input_fingerprint: FINGERPRINT,
            },
        ),
        Ok(JournalAppendInspection::Committed(_))
    ));
    drop(migrated);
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
                fingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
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
    assert!(
        get(&store, OWNER, "permission-snapshot", "snap.reserved")
            .expect("generic get remains available")
            .is_none()
    );
}
