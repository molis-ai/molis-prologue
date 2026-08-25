use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_storage::{
    SqliteStore, StorageError,
    resource_content_authority::{
        CleanupInput, CleanupTarget, ContentAuthorityFailpoint, ContentInspection,
        DestroyOrphanInput, DestroyPublishedInput, InspectOrphanInput, InspectPublishedInput,
        OrphanInspection, PutOrphanInput, PutPublishedInput, cleanup_ciphertext,
        destroy_content_authority, destroy_orphan_authority, inject_inconsistent_published,
        inspect_content_destruction, inspect_orphan_destruction, put_content_authority,
        put_orphan_authority, set_test_failpoint,
    },
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MANIFEST: &str = "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332";
const GUARD: &str = "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb";
const COMMAND: &str = "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869";
const PUT_FP: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const CONFLICT_FP: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item02-014-{label}-{}-{sequence}.sqlite3",
        std::process::id()
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(path.with_extension("sqlite3-wal"));
    let _ = fs::remove_file(path.with_extension("sqlite3-shm"));
    let wal = PathBuf::from(format!("{}-wal", path.display()));
    let shm = PathBuf::from(format!("{}-shm", path.display()));
    let _ = fs::remove_file(wal);
    let _ = fs::remove_file(shm);
}

fn put_published(store: &SqliteStore, key: &str) {
    put_content_authority(
        store,
        PutPublishedInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_rev: 1,
            manifest_digest: MANIFEST,
            idempotency_key: key,
            input_fingerprint: PUT_FP,
        },
    )
    .expect("put");
}

fn destroy_published(
    store: &SqliteStore,
    key: &str,
    fingerprint: &str,
) -> Result<prologue_storage::resource_content_authority::DestroyedPublished, StorageError> {
    destroy_content_authority(
        store,
        DestroyPublishedInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_rev: 1,
            manifest_digest: MANIFEST,
            purge_guard_digest: GUARD,
            command_fingerprint: fingerprint,
            idempotency_key: key,
        },
    )
}

fn inspect_published(store: &SqliteStore) -> Result<ContentInspection, StorageError> {
    inspect_content_destruction(
        store,
        InspectPublishedInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_rev: 1,
            manifest_digest: MANIFEST,
            purge_guard_digest: GUARD,
            command_fingerprint: COMMAND,
        },
    )
}

#[test]
fn put_then_inspect_is_active() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    assert_eq!(
        inspect_published(&store).expect("inspect"),
        ContentInspection::Active
    );
}

#[test]
fn destroy_ok_returns_key_destroyed_pending() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    let proof = destroy_published(&store, "destroy-1", COMMAND).expect("destroy");
    assert!(proof.key_destroyed);
    assert_eq!(proof.cleanup, "pending");
    match inspect_published(&store).expect("inspect") {
        ContentInspection::Destroyed(inspected) => {
            assert_eq!(
                inspected.destruction_receipt_digest,
                proof.destruction_receipt_digest
            );
            assert!(inspected.key_destroyed);
        }
        other => panic!("expected destroyed, got {other:?}"),
    }
}

#[test]
fn destroy_replay_returns_original_proof() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    let first = destroy_published(&store, "destroy-1", COMMAND).expect("destroy");
    let second = destroy_published(&store, "destroy-1", COMMAND).expect("replay");
    assert_eq!(first, second);
}

#[test]
fn destroy_conflict_keeps_active() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    let error = destroy_published(&store, "put-1", CONFLICT_FP).expect_err("conflict");
    assert_eq!(error, StorageError::IdempotencyConflict);
    assert_eq!(
        inspect_published(&store).expect("inspect"),
        ContentInspection::Active
    );
}

#[test]
fn destroy_missing_is_not_found() {
    let store = SqliteStore::open_in_memory().expect("store");
    let error = destroy_published(&store, "destroy-1", COMMAND).expect_err("missing");
    assert_eq!(error, StorageError::NotFound);
}

#[test]
fn inspect_unknown_after_inconsistent_inject() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    inject_inconsistent_published(&store, OWNER, "resource-one", 1).expect("inject");
    assert_eq!(
        inspect_published(&store).expect("inspect"),
        ContentInspection::Unknown
    );
    let error = destroy_published(&store, "destroy-1", COMMAND).expect_err("uncertain");
    assert_eq!(error, StorageError::PurgeUncertain);
}

#[test]
fn cleanup_after_destroy_is_complete_and_idempotent() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    let proof = destroy_published(&store, "destroy-1", COMMAND).expect("destroy");
    let first = cleanup_ciphertext(
        &store,
        CleanupInput {
            owner_digest: OWNER,
            target: CleanupTarget::Published {
                resource_id: "resource-one",
                resource_rev: 1,
            },
            purge_guard_digest: GUARD,
            destruction_receipt_digest: &proof.destruction_receipt_digest,
            command_fingerprint: COMMAND,
        },
    )
    .expect("cleanup");
    let second = cleanup_ciphertext(
        &store,
        CleanupInput {
            owner_digest: OWNER,
            target: CleanupTarget::Published {
                resource_id: "resource-one",
                resource_rev: 1,
            },
            purge_guard_digest: GUARD,
            destruction_receipt_digest: &proof.destruction_receipt_digest,
            command_fingerprint: COMMAND,
        },
    )
    .expect("replay");
    assert_eq!(first.cleanup, "complete");
    assert_eq!(first, second);
}

#[test]
fn cleanup_before_destroy_is_not_found() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    let error = cleanup_ciphertext(
        &store,
        CleanupInput {
            owner_digest: OWNER,
            target: CleanupTarget::Published {
                resource_id: "resource-one",
                resource_rev: 1,
            },
            purge_guard_digest: GUARD,
            destruction_receipt_digest: COMMAND,
            command_fingerprint: COMMAND,
        },
    )
    .expect_err("before destroy");
    assert_eq!(error, StorageError::NotFound);
}

#[test]
fn orphan_destroy_ok_and_inspect() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_orphan_authority(
        &store,
        PutOrphanInput {
            owner_digest: OWNER,
            stage_id: "stage-one",
            authority_digest: MANIFEST,
            idempotency_key: "orphan-put-1",
            input_fingerprint: PUT_FP,
        },
    )
    .expect("put orphan");
    let proof = destroy_orphan_authority(
        &store,
        DestroyOrphanInput {
            owner_digest: OWNER,
            stage_id: "stage-one",
            authority_digest: MANIFEST,
            purge_guard_digest: GUARD,
            command_fingerprint: COMMAND,
        },
    )
    .expect("destroy orphan");
    assert!(proof.key_destroyed);
    assert_eq!(proof.cleanup, "pending");
    match inspect_orphan_destruction(
        &store,
        InspectOrphanInput {
            owner_digest: OWNER,
            stage_id: "stage-one",
            authority_digest: MANIFEST,
            purge_guard_digest: GUARD,
            command_fingerprint: COMMAND,
        },
    )
    .expect("inspect")
    {
        OrphanInspection::Destroyed(inspected) => {
            assert_eq!(
                inspected.destruction_receipt_digest,
                proof.destruction_receipt_digest
            );
        }
        other => panic!("expected destroyed, got {other:?}"),
    }
}

#[test]
fn after_wipe_before_commit_reopens_active() {
    let path = temp_database("wipe");
    remove_store(&path);
    {
        let store = SqliteStore::open(&path).expect("store");
        put_published(&store, "put-1");
        set_test_failpoint(Some(ContentAuthorityFailpoint::AfterWipeBeforeCommit));
        let error = destroy_published(&store, "destroy-1", COMMAND).expect_err("failpoint");
        assert_eq!(error, StorageError::Unavailable);
        set_test_failpoint(None);
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        assert_eq!(
            inspect_published(&store).expect("inspect"),
            ContentInspection::Active
        );
    }
    remove_store(&path);
}

#[test]
fn after_commit_before_receipt_inspects_destroyed() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-1");
    set_test_failpoint(Some(ContentAuthorityFailpoint::AfterCommitBeforeReceipt));
    let error = destroy_published(&store, "destroy-1", COMMAND).expect_err("response loss");
    assert_eq!(error, StorageError::Unavailable);
    set_test_failpoint(None);
    match inspect_published(&store).expect("inspect") {
        ContentInspection::Destroyed(proof) => assert!(proof.key_destroyed),
        other => panic!("expected destroyed, got {other:?}"),
    }
}

#[test]
fn legacy_occupancy_authority_remains_destroyable() {
    let store = SqliteStore::open_in_memory().expect("store");
    put_published(&store, "put-legacy");
    let proof = destroy_published(&store, "destroy-legacy", COMMAND).expect("destroy legacy");
    assert!(proof.key_destroyed);
    assert_eq!(proof.cleanup, "pending");
}
