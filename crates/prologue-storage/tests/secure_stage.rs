use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc, Barrier,
        atomic::{AtomicUsize, Ordering},
    },
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::sha256_digest;
use prologue_storage::{
    SqliteStore, StorageError,
    secure_content::{
        self, SecureAuthorize, SecureMaterial, SecurePublish, SecurePublishRecovery,
        SecurePublishRecoveryInspection, SecureStage, SecureStageInspection, SecureStageRecovery,
        SecureStageRecoveryInspection,
    },
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const AAD: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const CONTENT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

fn digest(tag: &str, body: &str) -> String {
    sha256_digest(format!("{tag}\0{body}").as_bytes())
}

fn canonical(tag: &str, parts: &[&str]) -> String {
    sha256_digest(format!("{tag}\0{}", parts.join("\0")).as_bytes())
}

fn material() -> SecureMaterial {
    SecureMaterial {
        ciphertext: Some(vec![7; 32]),
        ciphertext_nonce: Some(vec![8; 12]),
        wrapped_key: vec![9; 48],
        wrapped_key_nonce: vec![10; 12],
    }
}

fn path(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!(
        "prologue-secure-stage-{label}-{}-{nonce}.sqlite3",
        std::process::id()
    ))
}

fn plant_unpublished(database: &PathBuf, ref_id: &str, stage_key: &str) {
    let store = SqliteStore::open(database).unwrap();
    let stage_fingerprint = canonical(
        "prologue-secure-stage-input-v1",
        &[OWNER, AAD, CONTENT, stage_key],
    );
    let stage_receipt = canonical(
        "prologue-secure-stage-receipt-v1",
        &[OWNER, "secure-content", ref_id, "1", CONTENT, stage_key],
    );
    secure_content::stage_with(
        &store,
        SecureStage {
            owner_digest: OWNER,
            idempotency_key: stage_key,
            fingerprint: &stage_fingerprint,
            ref_id,
            aad_digest: AAD,
            content_digest: CONTENT,
            receipt_digest: &stage_receipt,
        },
        || Ok(material()),
    )
    .unwrap();
}

fn publish_fingerprint(ref_id: &str, key: &str) -> String {
    canonical(
        "prologue-secure-publish-input-v1",
        &[OWNER, "secure-content", ref_id, "1", "1", key],
    )
}

fn publish_receipt(ref_id: &str, key: &str) -> String {
    canonical(
        "prologue-secure-publish-receipt-v1",
        &[OWNER, "secure-content", ref_id, "1", key],
    )
}

#[test]
fn stage_publish_authority_and_replay_are_durable() {
    let store = SqliteStore::open_in_memory().unwrap();
    let stage_fingerprint = canonical(
        "prologue-secure-stage-input-v1",
        &[OWNER, AAD, CONTENT, "stage-one"],
    );
    let stage_receipt = canonical(
        "prologue-secure-stage-receipt-v1",
        &[
            OWNER,
            "secure-content",
            "secure:stage-one",
            "1",
            CONTENT,
            "stage-one",
        ],
    );
    let effects = AtomicUsize::new(0);
    let stage = || SecureStage {
        owner_digest: OWNER,
        idempotency_key: "stage-one",
        fingerprint: &stage_fingerprint,
        ref_id: "secure:stage-one",
        aad_digest: AAD,
        content_digest: CONTENT,
        receipt_digest: &stage_receipt,
    };
    let first = secure_content::stage_with(&store, stage(), || {
        effects.fetch_add(1, Ordering::SeqCst);
        Ok(material())
    })
    .unwrap();
    let replay = secure_content::stage_with(&store, stage(), || {
        effects.fetch_add(1, Ordering::SeqCst);
        Ok(material())
    })
    .unwrap();
    assert_eq!(first, replay);
    assert_eq!(effects.load(Ordering::SeqCst), 1);
    assert!(matches!(
        secure_content::inspect_stage(&store, OWNER, &first.ref_id, 1).unwrap(),
        SecureStageInspection::Unpublished { .. }
    ));
    assert_eq!(
        secure_content::authorize(
            &store,
            SecureAuthorize {
                owner_digest: OWNER,
                ref_id: &first.ref_id,
                revision: 1,
                token_ref: "token:before",
                purpose: "resource_decrypt",
                request_digest: CONTENT,
                expires_at_monotonic_ms: 10,
            }
        ),
        Err(StorageError::KeyNotFound)
    );

    let publish_fingerprint = canonical(
        "prologue-secure-publish-input-v1",
        &[
            OWNER,
            "secure-content",
            "secure:stage-one",
            "1",
            "1",
            "publish-one",
        ],
    );
    let publish_receipt = canonical(
        "prologue-secure-publish-receipt-v1",
        &[
            OWNER,
            "secure-content",
            "secure:stage-one",
            "1",
            "publish-one",
        ],
    );
    let published = secure_content::publish(
        &store,
        SecurePublish {
            owner_digest: OWNER,
            ref_id: &first.ref_id,
            expected_revision: 1,
            idempotency_key: "publish-one",
            fingerprint: &publish_fingerprint,
            receipt_digest: &publish_receipt,
        },
    )
    .unwrap();
    assert_eq!(published.ref_id, first.ref_id);
    assert_eq!(published.revision, 1);
    assert!(matches!(
        secure_content::inspect_stage(&store, OWNER, &first.ref_id, 1).unwrap(),
        SecureStageInspection::Active { .. }
    ));
    assert!(
        secure_content::authorize(
            &store,
            SecureAuthorize {
                owner_digest: OWNER,
                ref_id: &first.ref_id,
                revision: 1,
                token_ref: "token:after",
                purpose: "resource_decrypt",
                request_digest: CONTENT,
                expires_at_monotonic_ms: 10,
            }
        )
        .is_ok()
    );
    assert!(
        secure_content::list_unpublished(&store, OWNER, 10)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn same_key_concurrency_runs_material_once() {
    let database = path("concurrent");
    let _ = SqliteStore::open(&database).unwrap();
    let effects = Arc::new(AtomicUsize::new(0));
    let barrier = Arc::new(Barrier::new(2));
    let fingerprint = canonical(
        "prologue-secure-stage-input-v1",
        &[OWNER, AAD, CONTENT, "stage-concurrent"],
    );
    let receipt = canonical(
        "prologue-secure-stage-receipt-v1",
        &[
            OWNER,
            "secure-content",
            "secure:concurrent",
            "1",
            CONTENT,
            "stage-concurrent",
        ],
    );
    let mut workers = Vec::new();
    for _ in 0..2 {
        let database = database.clone();
        let effects = Arc::clone(&effects);
        let barrier = Arc::clone(&barrier);
        let fingerprint = fingerprint.clone();
        let receipt = receipt.clone();
        workers.push(thread::spawn(move || {
            let store = SqliteStore::open(&database).unwrap();
            barrier.wait();
            secure_content::stage_with(
                &store,
                SecureStage {
                    owner_digest: OWNER,
                    idempotency_key: "stage-concurrent",
                    fingerprint: &fingerprint,
                    ref_id: "secure:concurrent",
                    aad_digest: AAD,
                    content_digest: CONTENT,
                    receipt_digest: &receipt,
                },
                || {
                    effects.fetch_add(1, Ordering::SeqCst);
                    Ok(material())
                },
            )
        }));
    }
    let left = workers.remove(0).join().unwrap().unwrap();
    let right = workers.remove(0).join().unwrap().unwrap();
    assert_eq!(left, right);
    assert_eq!(effects.load(Ordering::SeqCst), 1);
    let _ = fs::remove_file(database);
}

#[test]
fn same_publish_key_concurrency_applies_once_and_replays_same_receipt() {
    let database = path("publish-same-key-concurrent");
    let ref_id = "secure:publish-same-key-concurrent";
    let publish_key = "publish-same-key-concurrent";
    plant_unpublished(&database, ref_id, "stage-publish-same-key-concurrent");
    let barrier = Arc::new(Barrier::new(2));
    let mut workers = Vec::new();
    for _ in 0..2 {
        let database = database.clone();
        let barrier = Arc::clone(&barrier);
        workers.push(thread::spawn(move || {
            let store = SqliteStore::open(&database).unwrap();
            let fingerprint = publish_fingerprint(ref_id, publish_key);
            let receipt_digest = publish_receipt(ref_id, publish_key);
            barrier.wait();
            secure_content::publish(
                &store,
                SecurePublish {
                    owner_digest: OWNER,
                    ref_id,
                    expected_revision: 1,
                    idempotency_key: publish_key,
                    fingerprint: &fingerprint,
                    receipt_digest: &receipt_digest,
                },
            )
        }));
    }
    let first = workers.remove(0).join().unwrap().unwrap();
    let second = workers.remove(0).join().unwrap().unwrap();
    assert_eq!(first, second);
    assert_eq!(first.digest, publish_receipt(ref_id, publish_key));

    let connection = rusqlite::Connection::open(&database).unwrap();
    let ledger_rows: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM secure_idempotency WHERE owner_digest=?1 AND operation='secure-publish' AND idempotency_key=?2",
            [OWNER, publish_key],
            |row| row.get(0),
        )
        .unwrap();
    let publication_rows: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM secure_content_publications WHERE owner_digest=?1 AND ref_id=?2 AND state='active' AND publish_input_fingerprint=?3 AND publish_receipt_digest=?4",
            rusqlite::params![
                OWNER,
                ref_id,
                publish_fingerprint(ref_id, publish_key),
                publish_receipt(ref_id, publish_key),
            ],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(ledger_rows, 1, "same-key publish has one durable apply");
    assert_eq!(
        publication_rows, 1,
        "same-key publish has one active relation"
    );
    drop(connection);
    let _ = fs::remove_file(database);
}

#[test]
fn different_publish_keys_have_one_winner_and_loser_stays_not_found() {
    let database = path("publish-different-key-concurrent");
    let ref_id = "secure:publish-different-key-concurrent";
    plant_unpublished(&database, ref_id, "stage-publish-different-key-concurrent");
    let barrier = Arc::new(Barrier::new(2));
    let mut workers = Vec::new();
    for publish_key in ["publish-concurrent-left", "publish-concurrent-right"] {
        let database = database.clone();
        let barrier = Arc::clone(&barrier);
        workers.push(thread::spawn(move || {
            let store = SqliteStore::open(&database).unwrap();
            let fingerprint = publish_fingerprint(ref_id, publish_key);
            let receipt_digest = publish_receipt(ref_id, publish_key);
            barrier.wait();
            (
                publish_key,
                secure_content::publish(
                    &store,
                    SecurePublish {
                        owner_digest: OWNER,
                        ref_id,
                        expected_revision: 1,
                        idempotency_key: publish_key,
                        fingerprint: &fingerprint,
                        receipt_digest: &receipt_digest,
                    },
                ),
            )
        }));
    }
    let mut winner = None;
    let mut loser = None;
    for worker in workers {
        let (publish_key, result) = worker.join().unwrap();
        match result {
            Ok(receipt) => {
                assert!(winner.replace((publish_key, receipt)).is_none());
            }
            Err(error) => {
                assert_eq!(error, StorageError::KeyNotFound);
                assert!(loser.replace(publish_key).is_none());
            }
        }
    }
    let (winner_key, winner_receipt) = winner.expect("one publish winner");
    let loser_key = loser.expect("one publish loser");
    assert_ne!(winner_key, loser_key);
    assert_eq!(winner_receipt.digest, publish_receipt(ref_id, winner_key));

    let reopened = SqliteStore::open(&database).unwrap();
    let loser_fingerprint = publish_fingerprint(ref_id, loser_key);
    let loser_receipt = publish_receipt(ref_id, loser_key);
    assert_eq!(
        secure_content::publish(
            &reopened,
            SecurePublish {
                owner_digest: OWNER,
                ref_id,
                expected_revision: 1,
                idempotency_key: loser_key,
                fingerprint: &loser_fingerprint,
                receipt_digest: &loser_receipt,
            },
        ),
        Err(StorageError::KeyNotFound),
        "active relation without this key's ledger remains not found",
    );
    drop(reopened);

    let connection = rusqlite::Connection::open(&database).unwrap();
    let ledger_rows: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM secure_idempotency WHERE owner_digest=?1 AND operation='secure-publish'",
            [OWNER],
            |row| row.get(0),
        )
        .unwrap();
    let winner_rows: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM secure_idempotency WHERE owner_digest=?1 AND operation='secure-publish' AND idempotency_key=?2",
            [OWNER, winner_key],
            |row| row.get(0),
        )
        .unwrap();
    let loser_rows: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM secure_idempotency WHERE owner_digest=?1 AND operation='secure-publish' AND idempotency_key=?2",
            [OWNER, loser_key],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(ledger_rows, 1);
    assert_eq!(winner_rows, 1);
    assert_eq!(loser_rows, 0);
    drop(connection);
    let _ = fs::remove_file(database);
}

#[test]
fn legacy_database_is_upgraded_and_legacy_rows_remain_active() {
    let database = path("upgrade");
    let store = SqliteStore::open(&database).unwrap();
    let fingerprint = digest("legacy-input", "one");
    let receipt = digest("legacy-receipt", "one");
    secure_content::create_with(
        &store,
        secure_content::SecureCreate {
            owner_digest: OWNER,
            operation: "write",
            idempotency_key: "legacy-write",
            fingerprint: &fingerprint,
            ref_id: "secure:legacy",
            content_kind: "content",
            aad_digest: AAD,
            digest: &receipt,
        },
        || Ok(material()),
    )
    .unwrap();
    let key_scope_fingerprint = digest("legacy-key-scope-input", "one");
    let key_scope_receipt = digest("legacy-key-scope-receipt", "one");
    secure_content::create_with(
        &store,
        secure_content::SecureCreate {
            owner_digest: OWNER,
            operation: "provision",
            idempotency_key: "legacy-key-scope",
            fingerprint: &key_scope_fingerprint,
            ref_id: "secure:legacy-key-scope",
            content_kind: "key-scope",
            aad_digest: AAD,
            digest: &key_scope_receipt,
        },
        || Ok(material()),
    )
    .unwrap();
    drop(store);
    let connection = rusqlite::Connection::open(&database).unwrap();
    connection
        .execute_batch("PRAGMA foreign_keys=ON; DROP TABLE secure_content_publications;")
        .unwrap();
    drop(connection);
    let reopened = SqliteStore::open(&database).unwrap();
    assert!(matches!(
        secure_content::inspect_stage(&reopened, OWNER, "secure:legacy", 1).unwrap(),
        SecureStageInspection::Active { .. }
    ));
    assert!(matches!(
        secure_content::inspect_stage(&reopened, OWNER, "secure:legacy-key-scope", 1).unwrap(),
        SecureStageInspection::Unknown { .. }
    ));
    assert!(
        secure_content::authorize(
            &reopened,
            SecureAuthorize {
                owner_digest: OWNER,
                ref_id: "secure:legacy",
                revision: 1,
                token_ref: "token:legacy",
                purpose: "provider_auth",
                request_digest: CONTENT,
                expires_at_monotonic_ms: 10,
            }
        )
        .is_ok()
    );
    let _ = fs::remove_file(database);
}

#[test]
fn stage_publish_recovery_and_destroy_survive_reopen() {
    let database = path("recovery");
    let ref_id = "secure:recovery";
    let stage_key = "stage-recovery";
    let stage_fingerprint = canonical(
        "prologue-secure-stage-input-v1",
        &[OWNER, AAD, CONTENT, stage_key],
    );
    let stage_receipt = canonical(
        "prologue-secure-stage-receipt-v1",
        &[OWNER, "secure-content", ref_id, "1", CONTENT, stage_key],
    );
    let store = SqliteStore::open(&database).unwrap();
    let staged = secure_content::stage_with(
        &store,
        SecureStage {
            owner_digest: OWNER,
            idempotency_key: stage_key,
            fingerprint: &stage_fingerprint,
            ref_id,
            aad_digest: AAD,
            content_digest: CONTENT,
            receipt_digest: &stage_receipt,
        },
        || Ok(material()),
    )
    .unwrap();
    drop(store);

    let reopened = SqliteStore::open(&database).unwrap();
    assert!(matches!(
        secure_content::inspect_stage_recovery(
            &reopened,
            SecureStageRecovery {
                owner_digest: OWNER,
                aad_digest: AAD,
                content_digest: CONTENT,
                idempotency_key: stage_key,
                fingerprint: &stage_fingerprint,
            },
        )
        .unwrap(),
        SecureStageRecoveryInspection::Committed { state, .. } if state == "unpublished"
    ));
    let publish_key = "publish-recovery";
    let publish_fingerprint = canonical(
        "prologue-secure-publish-input-v1",
        &[OWNER, "secure-content", ref_id, "1", "1", publish_key],
    );
    let publish_receipt = canonical(
        "prologue-secure-publish-receipt-v1",
        &[OWNER, "secure-content", ref_id, "1", publish_key],
    );
    secure_content::publish(
        &reopened,
        SecurePublish {
            owner_digest: OWNER,
            ref_id,
            expected_revision: 1,
            idempotency_key: publish_key,
            fingerprint: &publish_fingerprint,
            receipt_digest: &publish_receipt,
        },
    )
    .unwrap();
    drop(reopened);

    let reopened = SqliteStore::open(&database).unwrap();
    assert!(matches!(
        secure_content::inspect_publish_recovery(
            &reopened,
            SecurePublishRecovery {
                owner_digest: OWNER,
                ref_id,
                expected_revision: 1,
                idempotency_key: publish_key,
                fingerprint: &publish_fingerprint,
            },
        )
        .unwrap(),
        SecurePublishRecoveryInspection::Committed { .. }
    ));
    let destroy_fingerprint = digest("destroy-input", "recovery");
    let destroy_receipt = digest("destroy-receipt", "recovery");
    secure_content::destroy(
        &reopened,
        OWNER,
        ref_id,
        1,
        "destroy-recovery",
        &destroy_fingerprint,
        &destroy_receipt,
    )
    .unwrap();
    assert!(matches!(
        secure_content::inspect_stage(&reopened, OWNER, &staged.ref_id, 1).unwrap(),
        SecureStageInspection::Destroyed { revision: 2, .. }
    ));
    assert!(matches!(
        secure_content::inspect_stage_recovery(
            &reopened,
            SecureStageRecovery {
                owner_digest: OWNER,
                aad_digest: AAD,
                content_digest: CONTENT,
                idempotency_key: stage_key,
                fingerprint: &stage_fingerprint,
            },
        )
        .unwrap(),
        SecureStageRecoveryInspection::Committed { state, .. } if state == "destroyed"
    ));
    assert!(matches!(
        secure_content::inspect_publish_recovery(
            &reopened,
            SecurePublishRecovery {
                owner_digest: OWNER,
                ref_id,
                expected_revision: 1,
                idempotency_key: publish_key,
                fingerprint: &publish_fingerprint,
            },
        )
        .unwrap(),
        SecurePublishRecoveryInspection::Unknown
    ));
    let _ = fs::remove_file(database);
}

#[test]
fn malformed_publication_relation_fails_closed() {
    let database = path("corrupt-relation");
    let stage_fingerprint = digest("stage-input", "corrupt");
    let stage_receipt = digest("stage-receipt", "corrupt");
    let store = SqliteStore::open(&database).unwrap();
    secure_content::stage_with(
        &store,
        SecureStage {
            owner_digest: OWNER,
            idempotency_key: "stage-corrupt",
            fingerprint: &stage_fingerprint,
            ref_id: "secure:corrupt",
            aad_digest: AAD,
            content_digest: CONTENT,
            receipt_digest: &stage_receipt,
        },
        || Ok(material()),
    )
    .unwrap();
    drop(store);
    let connection = rusqlite::Connection::open(&database).unwrap();
    connection
        .execute(
            "UPDATE secure_content_publications SET stage_receipt_digest='malformed'",
            [],
        )
        .unwrap();
    drop(connection);
    let reopened = SqliteStore::open(&database).unwrap();
    assert_eq!(
        secure_content::authorize(
            &reopened,
            SecureAuthorize {
                owner_digest: OWNER,
                ref_id: "secure:corrupt",
                revision: 1,
                token_ref: "token:corrupt",
                purpose: "resource_decrypt",
                request_digest: CONTENT,
                expires_at_monotonic_ms: 10,
            },
        ),
        Err(StorageError::PurgeUncertain)
    );
    assert_eq!(
        secure_content::list_unpublished(&reopened, OWNER, 10),
        Err(StorageError::PurgeUncertain)
    );
    let _ = fs::remove_file(database);
}
