use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc, Barrier,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};

use prologue_host_contract::sha256_digest;
use prologue_storage::{
    SqliteStore, StorageError,
    atomic::{AtomicCommit, commit as commit_one},
    atomic_batch::{
        AtomicBatchCommit, AtomicBatchCommitItem, AtomicBatchCommitResult, AtomicBatchInspect,
        AtomicBatchInspection, AtomicBatchInspectionItem, commit_batch, inspect_batch,
    },
    sqlite::MutationClock,
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const KIND: &str = "app-data-header";
const CODEC: &str = "app-data-header-v1";
const FP_A: &str = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const FP_B: &str = "sha256:2222222222222222222222222222222222222222222222222222222222222222";
const ITEM_FP_A: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const ITEM_FP_B: &str = "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn clock(monotonic_ms: u64) -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: monotonic_ms + 1_000,
        monotonic_ms,
        fingerprint: "clock:atomic-batch",
    }
}

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-atomic-batch-{label}-{}-{sequence}.sqlite3",
        std::process::id(),
    ))
}

fn items<'a>(first: &'a [u8], second: &'a [u8], expected: u32) -> [AtomicBatchCommitItem<'a>; 2] {
    [
        AtomicBatchCommitItem {
            id: "collection:a",
            expected_revision: expected,
            value: first,
            input_fingerprint: ITEM_FP_A,
        },
        AtomicBatchCommitItem {
            id: "collection:b",
            expected_revision: expected,
            value: second,
            input_fingerprint: ITEM_FP_B,
        },
    ]
}

fn commit<'a>(
    source: &'a [AtomicBatchCommitItem<'a>],
    key: &'a str,
    fingerprint: &'a str,
    reading: MutationClock<'a>,
) -> AtomicBatchCommit<'a> {
    AtomicBatchCommit {
        owner_digest: OWNER,
        kind: KIND,
        codec_id: CODEC,
        codec_version: 1,
        items: source,
        idempotency_key: key,
        fingerprint,
        clock: reading,
    }
}

fn inspection<'a>(
    source: &'a [AtomicBatchCommitItem<'a>],
    key: &'a str,
    fingerprint: &'a str,
) -> AtomicBatchInspect<'a> {
    let facts = source
        .iter()
        .map(|item| AtomicBatchInspectionItem {
            id: item.id,
            expected_revision: item.expected_revision,
            value_digest: Box::leak(sha256_digest(item.value).into_boxed_str()),
            input_fingerprint: item.input_fingerprint,
        })
        .collect::<Vec<_>>();
    AtomicBatchInspect {
        owner_digest: OWNER,
        kind: KIND,
        codec_id: CODEC,
        codec_version: 1,
        items: Box::leak(facts.into_boxed_slice()),
        idempotency_key: key,
        fingerprint,
    }
}

fn commit_record(
    store: &SqliteStore,
    id: &str,
    expected_revision: u32,
    value: &[u8],
    idempotency_key: &str,
    monotonic_ms: u64,
) {
    commit_one(
        store,
        AtomicCommit {
            owner_digest: OWNER,
            kind: KIND,
            id,
            expected_revision,
            value: Some(value),
            codec_id: CODEC,
            codec_version: 1,
            idempotency_key,
            fingerprint: FP_B,
            lease: None,
            clock: clock(monotonic_ms),
        },
    )
    .expect("ordinary commit");
}

#[test]
fn fx_item_02_024_literal_is_exactly_666_bytes() {
    let literal = concat!(
        "prologue-atomic-batch-commit-v1\0",
        "{\"ownerDigest\":\"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",",
        "\"kind\":\"app-data-header\",\"codecId\":\"app-data-header-v1\",\"codecVersion\":1,",
        "\"itemCount\":2,\"items\":[{\"id\":\"collection:a\",\"expectedRevision\":0,",
        "\"valueDigest\":\"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\",",
        "\"inputFingerprint\":\"sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd\"},",
        "{\"id\":\"collection:b\",\"expectedRevision\":2,",
        "\"valueDigest\":\"sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee\",",
        "\"inputFingerprint\":\"sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff\"}]}",
    );
    assert_eq!(literal.as_bytes().len(), 666);
    assert_eq!(
        sha256_digest(literal.as_bytes()),
        "sha256:1bfadb0306ee17c17772b22bcfb191b8c3282086af889434f2145c5365d2d7ed",
    );
}

#[test]
fn commit_replay_inspect_and_conflict_preserve_atomic_relations() {
    let store = SqliteStore::open_in_memory().expect("store");
    let source = items(b"alpha", b"beta", 0);
    assert!(matches!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)).expect("absent"),
        AtomicBatchInspection::Absent { current } if current.len() == 2
    ));

    let first =
        commit_batch(&store, commit(&source, "batch:key", FP_A, clock(10))).expect("commit");
    let replay = commit_batch(&store, commit(&source, "batch:key", FP_A, clock(1)))
        .expect("ledger-first replay");
    assert_eq!(first, replay);
    assert!(matches!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)).expect("inspect committed"),
        AtomicBatchInspection::Committed(receipt) if receipt.items.len() == 2
    ));
    assert_eq!(
        commit_batch(&store, commit(&source, "batch:key", FP_B, clock(11))),
        Err(StorageError::IdempotencyConflict),
    );

    let conflict = commit_batch(&store, commit(&source, "batch:loser", FP_B, clock(20)))
        .expect("closed conflict");
    assert_eq!(
        conflict,
        AtomicBatchCommitResult::RevisionConflict {
            id: "collection:a".to_owned(),
            current_revision: 1,
        },
    );
    let fresh = items(b"gamma", b"delta", 0);
    let fresh = [
        AtomicBatchCommitItem {
            id: "collection:c",
            ..fresh[0]
        },
        AtomicBatchCommitItem {
            id: "collection:d",
            ..fresh[1]
        },
    ];
    assert!(matches!(
        commit_batch(
            &store,
            commit(&fresh, "batch:after-conflict", FP_B, clock(15))
        )
        .expect("conflict clock rolled back"),
        AtomicBatchCommitResult::Committed(_)
    ));
}

#[test]
fn second_record_abort_rolls_back_records_ledger_and_clock() {
    let path = temp_database("trigger-rollback");
    let store = SqliteStore::open(&path).expect("store");
    let connection = rusqlite::Connection::open(&path).expect("trigger connection");
    connection
        .execute_batch(
            "CREATE TRIGGER atomic_batch_fail_second
         BEFORE INSERT ON atomic_records
         WHEN NEW.id = 'collection:b'
         BEGIN SELECT RAISE(ABORT, 'atomic batch injected failure'); END;",
        )
        .expect("trigger");
    drop(connection);

    let source = items(b"alpha", b"beta", 0);
    assert_eq!(
        commit_batch(&store, commit(&source, "batch:trigger", FP_A, clock(10))),
        Err(StorageError::Unavailable),
    );
    drop(store);
    let connection = rusqlite::Connection::open(&path).expect("inspect connection");
    for table in ["atomic_records", "atomic_idempotency", "mutation_clocks"] {
        let count: i64 = connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .expect("count");
        assert_eq!(count, 0, "{table}");
    }
    drop(connection);
    let _ = fs::remove_file(path);
}

#[test]
fn inspect_rejects_target_without_ledger_and_malformed_retained_receipt() {
    let path = temp_database("inspect-corrupt");
    let store = SqliteStore::open(&path).expect("store");
    let source = items(b"alpha", b"beta", 0);
    commit_batch(&store, commit(&source, "batch:key", FP_A, clock(10))).expect("commit");
    drop(store);

    let connection = rusqlite::Connection::open(&path).expect("mutation connection");
    connection.execute(
        "DELETE FROM atomic_idempotency WHERE owner_digest = ?1 AND operation = 'atomic-batch-commit-v1'",
        [OWNER],
    ).expect("remove ledger");
    drop(connection);
    let store = SqliteStore::open(&path).expect("reopen");
    assert_eq!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)),
        Err(StorageError::Corrupt),
    );
    drop(store);
    let _ = fs::remove_file(path);
}

#[test]
fn inspect_absent_relation_rejects_missing_target_mixed_and_later_states() {
    let missing = SqliteStore::open_in_memory().expect("missing store");
    let expected_one = items(b"next-a", b"next-b", 1);
    assert_eq!(
        inspect_batch(&missing, inspection(&expected_one, "batch:missing", FP_A)),
        Err(StorageError::Corrupt),
    );

    let pre_state = SqliteStore::open_in_memory().expect("pre-state store");
    commit_record(&pre_state, "collection:a", 0, b"old-a", "ordinary:a", 10);
    commit_record(&pre_state, "collection:b", 0, b"old-b", "ordinary:b", 20);
    assert!(matches!(
        inspect_batch(
            &pre_state,
            inspection(&expected_one, "batch:all-pre", FP_A)
        )
        .expect("all pre-state"),
        AtomicBatchInspection::Absent { current }
            if current.len() == 2
                && current.iter().all(|item| matches!(
                    item.fact,
                    prologue_storage::atomic::AtomicTargetFact::Live { revision: 1, .. }
                ))
    ));

    let relations = SqliteStore::open_in_memory().expect("relation store");
    let expected_zero = items(b"alpha", b"beta", 0);
    commit_record(
        &relations,
        "collection:a",
        0,
        b"alpha",
        "ordinary:single-target",
        10,
    );
    assert_eq!(
        inspect_batch(
            &relations,
            inspection(&expected_zero[..1], "batch:single-target", FP_A)
        ),
        Err(StorageError::Corrupt),
    );
    assert_eq!(
        inspect_batch(&relations, inspection(&expected_zero, "batch:mixed", FP_A)),
        Err(StorageError::Corrupt),
    );
    commit_record(
        &relations,
        "collection:b",
        0,
        b"beta",
        "ordinary:all-target",
        20,
    );
    assert_eq!(
        inspect_batch(
            &relations,
            inspection(&expected_zero, "batch:all-target", FP_A)
        ),
        Err(StorageError::Corrupt),
    );
    commit_record(
        &relations,
        "collection:a",
        1,
        b"later",
        "ordinary:later",
        30,
    );
    assert_eq!(
        inspect_batch(
            &relations,
            inspection(&expected_zero[..1], "batch:later", FP_A)
        ),
        Err(StorageError::Corrupt),
    );
}

#[test]
fn file_reopen_replays_and_inspects_the_retained_batch() {
    let path = temp_database("reopen");
    let source = items(b"alpha", b"beta", 0);
    let first = {
        let store = SqliteStore::open(&path).expect("store");
        commit_batch(&store, commit(&source, "batch:reopen", FP_A, clock(10))).expect("commit")
    };
    let reopened = SqliteStore::open(&path).expect("reopen");
    let replay =
        commit_batch(&reopened, commit(&source, "batch:reopen", FP_A, clock(1))).expect("replay");
    assert_eq!(replay, first);
    assert!(matches!(
        inspect_batch(&reopened, inspection(&source, "batch:reopen", FP_A)).expect("inspect"),
        AtomicBatchInspection::Committed(_)
    ));
    drop(reopened);
    let _ = fs::remove_file(path);
}

#[test]
fn two_connections_serialize_to_replay_or_first_ordered_conflict() {
    let same_path = temp_database("concurrent-same-key");
    let barrier = Arc::new(Barrier::new(2));
    let mut handles = Vec::new();
    for _ in 0..2 {
        let path = same_path.clone();
        let barrier = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            let store = SqliteStore::open(&path).expect("connection");
            let source = items(b"alpha", b"beta", 0);
            barrier.wait();
            commit_batch(&store, commit(&source, "batch:same", FP_A, clock(10)))
                .expect("same-key result")
        }));
    }
    let left = handles.remove(0).join().expect("left");
    let right = handles.remove(0).join().expect("right");
    assert_eq!(left, right);
    assert!(matches!(left, AtomicBatchCommitResult::Committed(_)));
    let connection = rusqlite::Connection::open(&same_path).expect("inspect same-key");
    let counts = ["atomic_records", "atomic_idempotency", "mutation_clocks"].map(|table| {
        connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get::<_, i64>(0)
            })
            .expect("count")
    });
    assert_eq!(counts, [2, 1, 1]);
    drop(connection);
    let _ = fs::remove_file(same_path);

    let different_path = temp_database("concurrent-different-key");
    let barrier = Arc::new(Barrier::new(2));
    let mut handles = Vec::new();
    for (key, fingerprint) in [("batch:left", FP_A), ("batch:right", FP_B)] {
        let path = different_path.clone();
        let barrier = Arc::clone(&barrier);
        handles.push(thread::spawn(move || {
            let store = SqliteStore::open(&path).expect("connection");
            let source = items(b"alpha", b"beta", 0);
            barrier.wait();
            commit_batch(&store, commit(&source, key, fingerprint, clock(20)))
                .expect("different-key result")
        }));
    }
    let results = handles
        .into_iter()
        .map(|handle| handle.join().expect("worker"))
        .collect::<Vec<_>>();
    assert_eq!(
        results
            .iter()
            .filter(|result| matches!(result, AtomicBatchCommitResult::Committed(_)))
            .count(),
        1,
    );
    assert_eq!(
        results
            .iter()
            .filter(|result| matches!(
                result,
                AtomicBatchCommitResult::RevisionConflict { id, current_revision: 1 }
                    if id == "collection:a"
            ))
            .count(),
        1,
    );
    let connection = rusqlite::Connection::open(&different_path).expect("inspect different-key");
    let counts = ["atomic_records", "atomic_idempotency", "mutation_clocks"].map(|table| {
        connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get::<_, i64>(0)
            })
            .expect("count")
    });
    assert_eq!(counts, [2, 1, 1]);
    drop(connection);
    let _ = fs::remove_file(different_path);
}

#[test]
fn validation_rejects_duplicate_overflow_and_reserved_kind_without_writes() {
    let path = temp_database("validation-zero-write");
    let store = SqliteStore::open(&path).expect("store");
    let duplicate = [
        AtomicBatchCommitItem {
            id: "same",
            expected_revision: 0,
            value: b"a",
            input_fingerprint: ITEM_FP_A,
        },
        AtomicBatchCommitItem {
            id: "same",
            expected_revision: 0,
            value: b"b",
            input_fingerprint: ITEM_FP_B,
        },
    ];
    assert_eq!(
        commit_batch(
            &store,
            commit(&duplicate, "batch:duplicate", FP_A, clock(10))
        ),
        Err(StorageError::OptionsInvalid),
    );
    let repeated = AtomicBatchCommitItem {
        id: "item",
        expected_revision: 0,
        value: b"value",
        input_fingerprint: ITEM_FP_A,
    };
    let overflow = vec![repeated; 101];
    assert_eq!(
        commit_batch(&store, commit(&overflow, "batch:overflow", FP_A, clock(10))),
        Err(StorageError::OptionsInvalid),
    );
    let one = [repeated];
    let reserved = AtomicBatchCommit {
        kind: "storage-txn-handle",
        ..commit(&one, "batch:reserved", FP_A, clock(10))
    };
    assert_eq!(
        commit_batch(&store, reserved),
        Err(StorageError::OptionsInvalid)
    );
    drop(store);
    let connection = rusqlite::Connection::open(&path).expect("inspect validation store");
    for table in ["atomic_records", "atomic_idempotency", "mutation_clocks"] {
        let count: i64 = connection
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .expect("count");
        assert_eq!(count, 0, "{table}");
    }
    drop(connection);
    let _ = fs::remove_file(path);
}

#[test]
fn matching_ledger_allows_later_revision_but_rejects_malformed_receipt() {
    let path = temp_database("later-and-malformed");
    let store = SqliteStore::open(&path).expect("store");
    let source = items(b"alpha", b"beta", 0);
    commit_batch(&store, commit(&source, "batch:key", FP_A, clock(10))).expect("commit");
    commit_one(
        &store,
        AtomicCommit {
            owner_digest: OWNER,
            kind: KIND,
            id: "collection:a",
            expected_revision: 1,
            value: Some(b"later"),
            codec_id: CODEC,
            codec_version: 1,
            idempotency_key: "ordinary:later",
            fingerprint: FP_B,
            lease: None,
            clock: clock(20),
        },
    )
    .expect("later ordinary mutation");
    assert!(matches!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)).expect("later inspect"),
        AtomicBatchInspection::Committed(_)
    ));
    drop(store);

    let connection = rusqlite::Connection::open(&path).expect("corrupt connection");
    connection
        .execute(
            "UPDATE atomic_idempotency SET receipt_json = '{\"schemaVersion\":1}'
         WHERE owner_digest = ?1 AND operation = 'atomic-batch-commit-v1'",
            [OWNER],
        )
        .expect("malform receipt");
    drop(connection);
    let store = SqliteStore::open(&path).expect("reopen");
    assert_eq!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)),
        Err(StorageError::Corrupt),
    );
    drop(store);
    let _ = fs::remove_file(path);
}

#[test]
fn matching_ledger_rejects_a_half_record_relation() {
    let path = temp_database("half-relation");
    let store = SqliteStore::open(&path).expect("store");
    let source = items(b"alpha", b"beta", 0);
    commit_batch(&store, commit(&source, "batch:key", FP_A, clock(10))).expect("commit");
    drop(store);

    let connection = rusqlite::Connection::open(&path).expect("corrupt connection");
    connection
        .execute(
            "DELETE FROM atomic_records
             WHERE owner_digest = ?1 AND kind = ?2 AND id = 'collection:b'",
            [OWNER, KIND],
        )
        .expect("remove one target record");
    drop(connection);
    let store = SqliteStore::open(&path).expect("reopen");
    assert_eq!(
        inspect_batch(&store, inspection(&source, "batch:key", FP_A)),
        Err(StorageError::Corrupt),
    );
    drop(store);
    let _ = fs::remove_file(path);
}
