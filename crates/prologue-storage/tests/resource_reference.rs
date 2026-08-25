use prologue_storage::{
    SqliteStore, StorageError,
    atomic::{AtomicCommit, commit},
    resource_reference::{
        BindingInput, CloseInput, FenceInput, PublishedHeadInput, PurgeInput, RetentionDto,
        close_attempt_uses, commit_dispatched_with_use, inspect_open, prepare_published_purge,
        put_published_head,
    },
    sqlite::MutationClock,
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FINGERPRINT: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const MANIFEST: &str = "sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332";
const USE_GUARD: &str = "sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb";
const BATCH: &str = "sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869";

fn clock() -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: 1000,
        monotonic_ms: 1000,
        fingerprint: "clock-main",
    }
}

fn plant_head(store: &SqliteStore, key: &str, retention: RetentionDto) {
    put_published_head(
        store,
        PublishedHeadInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_revision: 1,
            session_kind: "session",
            session_id: "session-main",
            session_revision: 1,
            manifest_digest: MANIFEST,
            retention,
            expected_revision: 0,
            idempotency_key: key,
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect("head");
}

fn binding() -> BindingInput<'static> {
    BindingInput {
        resource_id: "resource-one",
        resource_revision: 1,
        session_id: "session-main",
        session_revision: 1,
        manifest_digest: MANIFEST,
        use_guard_digest: USE_GUARD,
    }
}

fn fence(store: &SqliteStore, key: &str, expected: u32) -> Result<(u32, u32), StorageError> {
    let binding = binding();
    commit_dispatched_with_use(
        store,
        FenceInput {
            owner_digest: OWNER,
            aggregate_id: "operation-one",
            expected_aggregate_revision: expected,
            aggregate_codec_id: "prologue.operation.aggregate",
            aggregate_value: b"aggregate-v1",
            attempt_id: "attempt-one",
            session_id: "session-main",
            session_revision: 1,
            purpose: "model-input",
            bindings: std::slice::from_ref(&binding),
            batch_guard_digest: BATCH,
            idempotency_key: key,
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
}

#[test]
fn reserved_kind_fails_closed() {
    let store = SqliteStore::open_in_memory().expect("store");
    let error = commit(
        &store,
        AtomicCommit {
            owner_digest: OWNER,
            kind: "result-resource-head",
            id: "resource-one",
            expected_revision: 0,
            value: Some(b"{}"),
            codec_id: "prologue.result-resource-head.v1",
            codec_version: 1,
            idempotency_key: "generic",
            fingerprint: FINGERPRINT,
            lease: None,
            clock: clock(),
        },
    )
    .expect_err("reserved");
    assert_eq!(error, StorageError::OptionsInvalid);
}

#[test]
fn fence_then_purge_is_in_use() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "h1", RetentionDto::Session);
    let (opened, revision) = fence(&store, "f1", 0).expect("fence");
    assert_eq!(opened, 1);
    assert_eq!(revision, 1);
    assert_eq!(
        inspect_open(&store, OWNER, "resource-one", 1).expect("inspect"),
        "in-use"
    );
    let error = prepare_published_purge(
        &store,
        PurgeInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_revision: 1,
            retention_control: None,
            command_fact: None,
            idempotency_key: "p1",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect_err("in use");
    assert_eq!(error, StorageError::ResourceInUse);
}

#[test]
fn close_then_purge_ok() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "h2", RetentionDto::Session);
    fence(&store, "f2", 0).expect("fence");
    let (closed, _) = close_attempt_uses(
        &store,
        CloseInput {
            owner_digest: OWNER,
            attempt_id: "attempt-one",
            aggregate: None,
            idempotency_key: "c1",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect("close");
    assert_eq!(closed, 1);
    assert_eq!(
        inspect_open(&store, OWNER, "resource-one", 1).expect("inspect"),
        "none"
    );
    prepare_published_purge(
        &store,
        PurgeInput {
            owner_digest: OWNER,
            resource_id: "resource-one",
            resource_revision: 1,
            retention_control: None,
            command_fact: None,
            idempotency_key: "p2",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect("purge");
}

#[test]
fn close_with_aggregate_replays_revision() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "h-replay", RetentionDto::Session);
    fence(&store, "f-replay", 0).expect("fence");
    let put = prologue_storage::resource_reference::OpaquePut {
        id: "operation-one",
        expected_revision: 1,
        codec_id: "prologue.operation.aggregate",
        value: b"aggregate-v2",
    };
    let first = close_attempt_uses(
        &store,
        CloseInput {
            owner_digest: OWNER,
            attempt_id: "attempt-one",
            aggregate: Some(put),
            idempotency_key: "c-replay",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect("close");
    let second = close_attempt_uses(
        &store,
        CloseInput {
            owner_digest: OWNER,
            attempt_id: "attempt-one",
            aggregate: Some(put),
            idempotency_key: "c-replay",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect("replay");
    assert_eq!(first, second);
    assert_eq!(first.1, Some(2));
}

#[test]
fn expired_head_denies_fence() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "h3", RetentionDto::Until { expires_at_ms: 900 });
    let error = fence(&store, "f3", 0).expect_err("expired");
    assert_eq!(error, StorageError::ResourceExpired);
}

#[test]
fn published_head_replay_fails_closed_on_corrupt_receipt() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "head-corrupt", RetentionDto::Session);
    store
        .immediate(|transaction| {
            transaction
                .execute(
                    "UPDATE atomic_idempotency SET receipt_json = 'not-a-revision'
                     WHERE owner_digest = ?1 AND operation = 'resource-reference-head-put-v1'
                       AND idempotency_key = 'head-corrupt'",
                    rusqlite::params![OWNER],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(())
        })
        .expect("corrupt receipt");
    let error = put_published_head(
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
            idempotency_key: "head-corrupt",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect_err("closed replay");
    assert_eq!(error, StorageError::ReconciliationRequired);
}

#[test]
fn published_head_replay_fails_closed_on_relation_drift() {
    let store = SqliteStore::open_in_memory().expect("store");
    plant_head(&store, "head-drift", RetentionDto::Session);
    store
        .immediate(|transaction| {
            transaction
                .execute(
                    "UPDATE atomic_records SET value = x'7b7d', value_digest = ?1
                     WHERE owner_digest = ?2 AND kind = 'result-resource-head'
                       AND id = 'resource-one'",
                    rusqlite::params![prologue_host_contract::sha256_digest(b"{}"), OWNER],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(())
        })
        .expect("drift head");
    let error = put_published_head(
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
            idempotency_key: "head-drift",
            fingerprint: FINGERPRINT,
            clock: clock(),
        },
    )
    .expect_err("relation drift");
    assert_eq!(error, StorageError::ReconciliationRequired);
}
