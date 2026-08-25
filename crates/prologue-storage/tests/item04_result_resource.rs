use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc, Barrier,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use prologue_host_contract::sha256_digest;
use prologue_storage::{
    SqliteStore, StorageError,
    item04_result_resource::{
        self, AcceptedClockV1, AppendChunkInput, BeginStageInput, ExactRefV1, FinalizeIndexInput,
        InspectWriteInput, Item04ResultResourceFailpoint, ListPublishedInput, PublishInput,
        ReadChunkInput,
    },
    resource_crypto::{
        ResourceAuthorityBinding, ResourceAuthorityEnvelopeV1, ResourceChunkBinding,
        ResourceCryptoAuthority, ResourceCryptoError, ResourceCursorMacInput, ResourceCursorMacV1,
        ResourceOpenedChunkV1, ResourceSealedChunkV1, canonical_cursor_mac_v1,
    },
    transaction,
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const COMMAND: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const SESSION_FENCE: &str =
    "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
static SEQUENCE: AtomicU64 = AtomicU64::new(0);

struct TestCrypto;

impl ResourceCryptoAuthority for TestCrypto {
    fn create_authority(
        &self,
        _: &ResourceAuthorityBinding<'_>,
    ) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError> {
        Ok(ResourceAuthorityEnvelopeV1::from_exact_parts(
            [7; 12], [9; 48],
        ))
    }
    fn seal_chunk(
        &self,
        _: &ResourceAuthorityBinding<'_>,
        _: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        plaintext: &[u8],
    ) -> Result<ResourceSealedChunkV1, ResourceCryptoError> {
        if plaintext.len() != chunk.plaintext_length as usize {
            return Err(ResourceCryptoError::OptionsInvalid);
        }
        let mut sealed = plaintext.to_vec();
        sealed.extend_from_slice(&[5; 16]);
        ResourceSealedChunkV1::from_exact_parts([chunk.chunk_index as u8; 12], sealed)
    }
    fn open_chunk(
        &self,
        _: &ResourceAuthorityBinding<'_>,
        _: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        sealed: &ResourceSealedChunkV1,
    ) -> Result<ResourceOpenedChunkV1, ResourceCryptoError> {
        if sealed.nonce() != &[chunk.chunk_index as u8; 12]
            || sealed.ciphertext_and_tag().len() != chunk.plaintext_length as usize + 16
            || !sealed.ciphertext_and_tag().ends_with(&[5; 16])
        {
            return Err(ResourceCryptoError::IntegrityFailed);
        }
        Ok(ResourceOpenedChunkV1::from_zeroizing(Zeroizing::new(
            sealed.ciphertext_and_tag()[..chunk.plaintext_length as usize].to_vec(),
        )))
    }
    fn sign_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
    ) -> Result<ResourceCursorMacV1, ResourceCryptoError> {
        let bytes = canonical_cursor_mac_v1(input)?;
        let mut tag = [0; 32];
        tag.copy_from_slice(&Sha256::digest(bytes));
        Ok(ResourceCursorMacV1::from_exact_bytes(tag))
    }
    fn verify_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
        tag: &ResourceCursorMacV1,
    ) -> Result<(), ResourceCryptoError> {
        if self.sign_cursor(input)?.as_bytes() == tag.as_bytes() {
            Ok(())
        } else {
            Err(ResourceCryptoError::IntegrityFailed)
        }
    }
}

struct CountingCrypto {
    effects: AtomicU64,
}

impl CountingCrypto {
    fn new() -> Self {
        Self {
            effects: AtomicU64::new(0),
        }
    }

    fn effects(&self) -> u64 {
        self.effects.load(Ordering::SeqCst)
    }
}

impl ResourceCryptoAuthority for CountingCrypto {
    fn create_authority(
        &self,
        binding: &ResourceAuthorityBinding<'_>,
    ) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError> {
        self.effects.fetch_add(1, Ordering::SeqCst);
        TestCrypto.create_authority(binding)
    }

    fn seal_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        plaintext: &[u8],
    ) -> Result<ResourceSealedChunkV1, ResourceCryptoError> {
        self.effects.fetch_add(1, Ordering::SeqCst);
        TestCrypto.seal_chunk(authority, envelope, chunk, plaintext)
    }

    fn open_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        sealed: &ResourceSealedChunkV1,
    ) -> Result<ResourceOpenedChunkV1, ResourceCryptoError> {
        self.effects.fetch_add(1, Ordering::SeqCst);
        TestCrypto.open_chunk(authority, envelope, chunk, sealed)
    }

    fn sign_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
    ) -> Result<ResourceCursorMacV1, ResourceCryptoError> {
        self.effects.fetch_add(1, Ordering::SeqCst);
        TestCrypto.sign_cursor(input)
    }

    fn verify_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
        tag: &ResourceCursorMacV1,
    ) -> Result<(), ResourceCryptoError> {
        self.effects.fetch_add(1, Ordering::SeqCst);
        TestCrypto.verify_cursor(input, tag)
    }
}

fn temp(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "prologue-04-024-{label}-{}-{}.sqlite3",
        std::process::id(),
        SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ))
}
fn remove(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(format!("{}-wal", path.display()));
    let _ = fs::remove_file(format!("{}-shm", path.display()));
}
fn raw_schema_snapshot(path: &PathBuf) -> Vec<(String, String, Option<String>)> {
    let connection = rusqlite::Connection::open(path).expect("raw schema");
    let mut statement = connection
        .prepare(
            "SELECT type,name,sql FROM sqlite_master
             WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name",
        )
        .expect("schema statement");
    statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .expect("schema rows")
        .collect::<Result<Vec<_>, _>>()
        .expect("schema snapshot")
}

fn raw_pragma_snapshot(path: &PathBuf) -> (String, i64, i64, i64) {
    let connection = rusqlite::Connection::open(path).expect("raw pragmas");
    (
        connection
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .expect("journal mode"),
        connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .expect("user version"),
        connection
            .query_row("PRAGMA application_id", [], |row| row.get(0))
            .expect("application id"),
        connection
            .query_row("PRAGMA auto_vacuum", [], |row| row.get(0))
            .expect("auto vacuum"),
    )
}

fn raw_business_rows(path: &PathBuf) -> i64 {
    let connection = rusqlite::Connection::open(path).expect("raw business");
    [
        "item04_resource_stages",
        "item04_resource_chunks",
        "item04_resource_index_pages",
        "item04_resource_manifests",
        "item04_resource_write_commands",
        "item04_resource_retention",
        "item04_resource_publish_sequence",
    ]
    .into_iter()
    .try_fold(0_i64, |total, table| {
        let exists = connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
            [table],
            |row| row.get::<_, i64>(0),
        )? != 0;
        if !exists {
            return Ok(total);
        }
        let count = connection.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get::<_, i64>(0)
        })?;
        Ok::<_, rusqlite::Error>(total + count)
    })
    .expect("raw business rows")
}

fn rewrite_table_schema(path: &PathBuf, table: &str, from: &str, to: &str) {
    let connection = rusqlite::Connection::open(path).expect("raw schema rewrite");
    connection
        .execute_batch("PRAGMA writable_schema=ON")
        .expect("writable schema");
    let changed = connection
        .execute(
            "UPDATE sqlite_master SET sql=replace(sql,?2,?3)
             WHERE type='table' AND name=?1 AND instr(sql,?2)>0",
            rusqlite::params![table, from, to],
        )
        .expect("rewrite");
    assert_eq!(changed, 1, "rewrite {table}");
    connection
        .execute_batch("PRAGMA schema_version=1001; PRAGMA writable_schema=OFF")
        .expect("seal schema");
}

fn append_table_constraint(path: &PathBuf, table: &str, constraint: &str) {
    let connection = rusqlite::Connection::open(path).expect("raw schema append");
    connection
        .execute_batch("PRAGMA writable_schema=ON")
        .expect("writable schema");
    let changed = connection
        .execute(
            "UPDATE sqlite_master
             SET sql=rtrim(substr(sql,1,length(sql)-1)) || ', ' || ?2 || ')'
             WHERE type='table' AND name=?1 AND substr(rtrim(sql),-1)=')'",
            rusqlite::params![table, constraint],
        )
        .expect("append constraint");
    assert_eq!(changed, 1, "append constraint {table}");
    connection
        .execute_batch("PRAGMA schema_version=1002; PRAGMA writable_schema=OFF")
        .expect("seal appended schema");
}
fn old_module_schema_rows(store: &SqliteStore) -> i64 {
    store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT COUNT(*) FROM schema_state
                     WHERE namespace IN ('item04-storage', 'item04-result-resource-storage')",
                    [],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("schema rows")
}

fn result_resource_business_rows(store: &SqliteStore) -> i64 {
    store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT
                       (SELECT COUNT(*) FROM item04_resource_stages) +
                       (SELECT COUNT(*) FROM item04_resource_chunks) +
                       (SELECT COUNT(*) FROM item04_resource_index_pages) +
                       (SELECT COUNT(*) FROM item04_resource_manifests) +
                       (SELECT COUNT(*) FROM item04_resource_write_commands) +
                       (SELECT COUNT(*) FROM item04_resource_retention) +
                       (SELECT COUNT(*) FROM item04_resource_publish_sequence)",
                    [],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("business rows")
}

fn session() -> ExactRefV1 {
    ExactRefV1 {
        kind: "session".into(),
        id: "session-one".into(),
        revision: 1,
    }
}
fn begin(resource: &str, key: &str, command: &str, expected: u32) -> BeginStageInput {
    BeginStageInput {
        idempotency_key: key.into(),
        command_fingerprint: command.into(),
        resource_id: resource.into(),
        session_ref: session(),
        expected_head_revision: expected,
        max_bytes: 1_000_000,
        clock_reading: AcceptedClockV1 {
            wall_time_ms: 10,
            monotonic_ms: 10,
            clock_fingerprint: "clock:test".into(),
        },
        session_fence_digest: SESSION_FENCE.into(),
        attempt_fence_digest: None,
    }
}
fn chunk_digest(index: u32, bytes: &[u8]) -> String {
    let mut digest = Sha256::new();
    digest.update(b"prologue.resource.chunk.v1\0");
    digest.update(u64::from(index).to_be_bytes());
    digest.update(bytes);
    format!("sha256:{:x}", digest.finalize())
}
fn manifest(resource: &str, revision: u32, body: &[u8], root: &str) -> Value {
    json!({"schemaVersion":1,"ref":{"kind":"result-resource","id":resource,"revision":revision},"sessionRef":session(),"kind":"binary","mediaType":"application/octet-stream","byteLength":body.len(),"contentDigest":sha256_digest(body),"chunkSize":262144,"chunkCount":if body.is_empty(){0}else{1},"chunkIndexRootDigest":root,"lineage":[],"retention":{"kind":"session"},"createdAtMs":10,"updatedAtMs":10,"sessionFenceDigest":SESSION_FENCE})
}

fn staged<'a>(
    store: &'a SqliteStore,
    owner: &str,
    resource: &str,
    key: &str,
    command: &str,
    body: &[u8],
    expected: u32,
) -> (
    transaction::StorageTransactionHandle<'a>,
    String,
    item04_result_resource::FinalizeIndexReceipt,
) {
    let handle = transaction::attach(store, owner).expect("handle");
    let crypto = Box::leak(Box::new(TestCrypto));
    let attached = item04_result_resource::attach(store, &handle, crypto).expect("attach");
    let stage = attached
        .begin_stage(&begin(resource, key, command, expected))
        .expect("begin")
        .stage_ref;
    if !body.is_empty() {
        let receipt = attached
            .append_chunk(&AppendChunkInput {
                stage_ref: stage.clone(),
                command_fingerprint: command.into(),
                chunk_index: 0,
                expected_durable_bytes: 0,
                bytes: body.to_vec(),
            })
            .expect("append");
        assert_eq!(receipt.chunk_digest, chunk_digest(0, body));
    }
    let final_receipt = attached
        .finalize_index(&FinalizeIndexInput {
            stage_ref: stage.clone(),
            command_fingerprint: command.into(),
            chunk_count: if body.is_empty() { 0 } else { 1 },
            byte_length: body.len() as u64,
        })
        .expect("finalize");
    drop(attached);
    (handle, stage, final_receipt)
}

fn publish(
    attached: &item04_result_resource::Item04ResultResourceStorage<'_, '_>,
    stage: &str,
    resource: &str,
    key: &str,
    command: &str,
    body: &[u8],
    expected: u32,
    root: &str,
) -> item04_result_resource::PublishReceipt {
    attached
        .publish(&PublishInput {
            stage_ref: stage.into(),
            idempotency_key: key.into(),
            command_fingerprint: command.into(),
            expected_head_revision: expected,
            expected_byte_length: body.len() as u64,
            expected_content_digest: sha256_digest(body),
            manifest: manifest(resource, expected + 1, body, root),
        })
        .expect("publish")
}

fn publish_one(store: &SqliteStore, resource: &str, key: &str, body: &[u8]) -> Value {
    let (handle, stage, finalized) = staged(store, OWNER, resource, key, COMMAND, body, 0);
    let crypto = TestCrypto;
    let attached = item04_result_resource::attach(store, &handle, &crypto).expect("attach");
    publish(
        &attached,
        &stage,
        resource,
        key,
        COMMAND,
        body,
        0,
        &finalized.chunk_index_root_digest,
    )
    .manifest
}

#[test]
fn lifecycle_replay_list_range_and_file_reopen_are_durable() {
    let path = temp("lifecycle");
    let body = b"known production resource body";
    {
        let store = SqliteStore::open(&path).expect("store");
        assert_eq!(old_module_schema_rows(&store), 0);
        let (handle, stage, finalized) = staged(
            &store,
            OWNER,
            "resource-one",
            "command-one",
            COMMAND,
            body,
            0,
        );
        let crypto = TestCrypto;
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        assert!(matches!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: "command-one".into(),
                    command_fingerprint: COMMAND.into()
                })
                .expect("inspect"),
            item04_result_resource::WriteInspection::Staging { .. }
        ));
        let receipt = publish(
            &attached,
            &stage,
            "resource-one",
            "command-one",
            COMMAND,
            body,
            0,
            &finalized.chunk_index_root_digest,
        );
        assert!(!receipt.replayed);
        assert!(
            publish(
                &attached,
                &stage,
                "resource-one",
                "command-one",
                COMMAND,
                body,
                0,
                &finalized.chunk_index_root_digest
            )
            .replayed
        );
        let reference = ExactRefV1 {
            kind: "result-resource".into(),
            id: "resource-one".into(),
            revision: 1,
        };
        assert_eq!(
            attached.get_published(&reference).expect("get"),
            Some(receipt.manifest.clone())
        );
        assert_eq!(
            attached.get_control(&reference).expect("control").unwrap()["state"],
            "available"
        );
        let page = attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 1,
                cursor: None,
                snapshot_wall_time_ms: 10,
            })
            .expect("list");
        assert_eq!(page.manifests.len(), 1);
        let read = attached
            .read_chunk(&ReadChunkInput {
                manifest: receipt.manifest,
                offset: 6,
                length: 10,
                response_chunk_index: 0,
            })
            .expect("read");
        assert_eq!(read.bytes, &body[6..16]);
        assert_eq!(read.chunk_digest, chunk_digest(0, &body[6..16]));
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        assert_eq!(old_module_schema_rows(&store), 0);
        let handle = transaction::attach(&store, OWNER).expect("handle");
        let crypto = TestCrypto;
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        let inspected = attached
            .inspect_write(&InspectWriteInput {
                idempotency_key: "command-one".into(),
                command_fingerprint: COMMAND.into(),
            })
            .expect("inspect");
        assert!(matches!(
            inspected,
            item04_result_resource::WriteInspection::Published { .. }
        ));
    }
    remove(&path);
}

#[test]
fn begin_append_finalize_replay_and_conflicts_are_closed() {
    let store = SqliteStore::open_in_memory().expect("store");
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = TestCrypto;
    let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
    let input = begin("resource-one", "command-one", COMMAND, 0);
    let first = attached.begin_stage(&input).expect("begin");
    assert!(attached.begin_stage(&input).expect("replay").replayed);
    let bytes = b"abc".to_vec();
    let append = AppendChunkInput {
        stage_ref: first.stage_ref.clone(),
        command_fingerprint: COMMAND.into(),
        chunk_index: 0,
        expected_durable_bytes: 0,
        bytes: bytes.clone(),
    };
    assert!(!attached.append_chunk(&append).expect("append").replayed);
    assert!(attached.append_chunk(&append).expect("replay").replayed);
    let mut different = append.clone();
    different.bytes = b"abd".to_vec();
    assert_eq!(
        attached.append_chunk(&different).expect_err("conflict"),
        StorageError::IdempotencyConflict
    );
    let second = AppendChunkInput {
        stage_ref: first.stage_ref.clone(),
        command_fingerprint: COMMAND.into(),
        chunk_index: 1,
        expected_durable_bytes: 3,
        bytes: b"def".to_vec(),
    };
    assert!(!attached.append_chunk(&second).expect("second").replayed);
    let rows_before_wrong_prefix = result_resource_business_rows(&store);
    let mut wrong_prefix = second.clone();
    wrong_prefix.expected_durable_bytes = 0;
    assert_eq!(
        attached
            .append_chunk(&wrong_prefix)
            .expect_err("wrong replay prefix"),
        StorageError::SequenceConflict
    );
    assert_eq!(
        result_resource_business_rows(&store),
        rows_before_wrong_prefix
    );
    let replay = attached.append_chunk(&second).expect("second replay");
    assert!(replay.replayed);
    assert_eq!(replay.durable_bytes, 6);
    let final_input = FinalizeIndexInput {
        stage_ref: first.stage_ref,
        command_fingerprint: COMMAND.into(),
        chunk_count: 2,
        byte_length: 6,
    };
    assert!(
        !attached
            .finalize_index(&final_input)
            .expect("final")
            .replayed
    );
    assert!(
        attached
            .finalize_index(&final_input)
            .expect("replay")
            .replayed
    );
}

#[test]
fn every_publish_boundary_rolls_back_to_complete_staging() {
    for (index, point) in [
        Item04ResultResourceFailpoint::PublishAfterManifest,
        Item04ResultResourceFailpoint::PublishAfterRetention,
        Item04ResultResourceFailpoint::PublishAfterHead,
        Item04ResultResourceFailpoint::PublishAfterAuthority,
        Item04ResultResourceFailpoint::PublishAfterCommand,
    ]
    .into_iter()
    .enumerate()
    {
        let store = SqliteStore::open_in_memory().expect("store");
        let key = format!("command-{index}");
        let body = b"rollback marker";
        let (handle, stage, finalized) =
            staged(&store, OWNER, "resource-one", &key, COMMAND, body, 0);
        let crypto = TestCrypto;
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        item04_result_resource::set_test_failpoint(Some(point));
        let result = attached.publish(&PublishInput {
            stage_ref: stage.clone(),
            idempotency_key: key.clone(),
            command_fingerprint: COMMAND.into(),
            expected_head_revision: 0,
            expected_byte_length: body.len() as u64,
            expected_content_digest: sha256_digest(body),
            manifest: manifest("resource-one", 1, body, &finalized.chunk_index_root_digest),
        });
        item04_result_resource::set_test_failpoint(None);
        assert_eq!(result.expect_err("fault"), StorageError::Unavailable);
        assert!(matches!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: key.clone(),
                    command_fingerprint: COMMAND.into()
                })
                .expect("inspect"),
            item04_result_resource::WriteInspection::Staging { .. }
        ));
        assert!(
            attached
                .get_published(&ExactRefV1 {
                    kind: "result-resource".into(),
                    id: "resource-one".into(),
                    revision: 1
                })
                .expect("get")
                .is_none()
        );
        publish(
            &attached,
            &stage,
            "resource-one",
            &key,
            COMMAND,
            body,
            0,
            &finalized.chunk_index_root_digest,
        );
    }
}

#[test]
fn two_writers_head_cas_owner_isolation_cursor_and_cipher_tamper_fail_closed() {
    let store = SqliteStore::open_in_memory().expect("store");
    let body = b"one";
    let (h1, s1, f1) = staged(&store, OWNER, "shared", "writer-one", COMMAND, body, 0);
    let other_command = "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
    let (h2, s2, f2) = staged(
        &store,
        OWNER,
        "shared",
        "writer-two",
        other_command,
        body,
        0,
    );
    let crypto = TestCrypto;
    let a1 = item04_result_resource::attach(&store, &h1, &crypto).expect("a1");
    publish(
        &a1,
        &s1,
        "shared",
        "writer-one",
        COMMAND,
        body,
        0,
        &f1.chunk_index_root_digest,
    );
    let a2 = item04_result_resource::attach(&store, &h2, &crypto).expect("a2");
    let error = a2
        .publish(&PublishInput {
            stage_ref: s2,
            idempotency_key: "writer-two".into(),
            command_fingerprint: other_command.into(),
            expected_head_revision: 0,
            expected_byte_length: 3,
            expected_content_digest: sha256_digest(body),
            manifest: manifest("shared", 1, body, &f2.chunk_index_root_digest),
        })
        .expect_err("cas");
    assert_eq!(
        error,
        StorageError::RevisionConflict {
            current_revision: 1
        }
    );
    let other = transaction::attach(&store, OTHER).expect("other");
    let other_store =
        item04_result_resource::attach(&store, &other, &crypto).expect("other attach");
    assert!(
        other_store
            .get_published(&ExactRefV1 {
                kind: "result-resource".into(),
                id: "shared".into(),
                revision: 1
            })
            .expect("foreign")
            .is_none()
    );
    let first = a1
        .list_published(&ListPublishedInput {
            session_ref: session(),
            kinds: None,
            retention_kinds: None,
            limit: 1,
            cursor: None,
            snapshot_wall_time_ms: 10,
        })
        .expect("first");
    if let Some(cursor) = first.next_cursor {
        let mut tampered = cursor.into_bytes();
        let last = tampered.len() - 1;
        tampered[last] = if tampered[last] == b'A' { b'B' } else { b'A' };
        let error = a1
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 1,
                cursor: Some(String::from_utf8(tampered).unwrap()),
                snapshot_wall_time_ms: 10,
            })
            .expect_err("cursor");
        assert_eq!(error, StorageError::CursorInvalid);
    }
    store
        .immediate(|transaction| {
            transaction
                .execute(
                    "UPDATE item04_resource_chunks
                 SET ciphertext=zeroblob(length(ciphertext)) WHERE owner_digest=?1",
                    [OWNER],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(())
        })
        .expect("tamper");
    let manifest = a1
        .get_published(&ExactRefV1 {
            kind: "result-resource".into(),
            id: "shared".into(),
            revision: 1,
        })
        .expect("get")
        .unwrap();
    let error = a1
        .read_chunk(&ReadChunkInput {
            manifest,
            offset: 0,
            length: 1,
            response_chunk_index: 0,
        })
        .err()
        .expect("tamper");
    assert_eq!(error, StorageError::ReconciliationRequired);
}

#[test]
fn physical_schema_attaches_without_module_gates_and_orphan_is_not_public() {
    let store = SqliteStore::open_in_memory().expect("store");
    assert_eq!(old_module_schema_rows(&store), 0);
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = TestCrypto;
    let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
    attached
        .begin_stage(&begin("orphan", "orphan-command", COMMAND, 0))
        .expect("begin");
    assert!(
        attached
            .get_published(&ExactRefV1 {
                kind: "result-resource".into(),
                id: "orphan".into(),
                revision: 1
            })
            .expect("get")
            .is_none()
    );
    assert!(
        attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 10,
                cursor: None,
                snapshot_wall_time_ms: 10
            })
            .expect("list")
            .manifests
            .is_empty()
    );
    assert_eq!(old_module_schema_rows(&store), 0);
}

#[test]
fn malformed_preexisting_shape_fails_open_and_additive_shape_remains_compatible() {
    let base_only = temp("base-only-shape");
    rusqlite::Connection::open(&base_only)
        .expect("raw base database")
        .execute_batch("CREATE TABLE existing_base_marker (id TEXT PRIMARY KEY)")
        .expect("base marker");
    let base_before = raw_schema_snapshot(&base_only);
    assert!(matches!(
        SqliteStore::open(&base_only),
        Err(StorageError::Corrupt)
    ));
    assert_eq!(raw_schema_snapshot(&base_only), base_before);
    remove(&base_only);

    let malformed = temp("malformed-shape");
    {
        let connection = rusqlite::Connection::open(&malformed).expect("raw malformed database");
        connection
            .execute_batch(
                "CREATE TABLE item04_resource_stages (
                   owner_digest TEXT NOT NULL,
                   stage_id TEXT NOT NULL,
                   PRIMARY KEY (owner_digest, stage_id)
                 );",
            )
            .expect("malformed table");
    }
    let malformed_before = raw_schema_snapshot(&malformed);
    assert!(matches!(
        SqliteStore::open(&malformed),
        Err(StorageError::Corrupt)
    ));
    assert_eq!(raw_schema_snapshot(&malformed), malformed_before);
    remove(&malformed);

    let compatible = temp("additive-shape");
    let store = SqliteStore::open(&compatible).expect("store");
    store
        .immediate(|transaction| {
            transaction
                .execute_batch(
                    "ALTER TABLE item04_resource_stages ADD COLUMN compatible_nullable TEXT;
                     ALTER TABLE item04_resource_stages
                       ADD COLUMN compatible_nullable_default TEXT DEFAULT NULL;
                     ALTER TABLE item04_resource_chunks
                       ADD COLUMN compatible_defaulted INTEGER NOT NULL DEFAULT 0;",
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("compatible additive shape");
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = CountingCrypto::new();
    let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
    assert_eq!(
        attached
            .capabilities()
            .expect("capabilities")
            .schema_version,
        1
    );
    assert_eq!(crypto.effects(), 0);
    assert_eq!(result_resource_business_rows(&store), 0);
    assert_eq!(old_module_schema_rows(&store), 0);
    drop(attached);
    drop(handle);
    drop(store);
    SqliteStore::open(&compatible).expect("compatible reopen");
    remove(&compatible);
}

#[test]
fn existing_shape_missing_or_semantically_drifted_constraints_are_never_repaired() {
    for (label, mutation) in [
        ("missing-table", "table"),
        ("missing-index", "index"),
        ("missing-column", "column"),
        ("foreign-key-drift", "foreign-key"),
        ("stage-check-drift", "stage-check"),
        ("chunk-check-drift", "chunk-check"),
        ("index-check-drift", "index-check"),
        ("manifest-check-drift", "manifest-check"),
        ("command-check-drift", "command-check"),
        ("retention-check-drift", "retention-check"),
        ("sequence-check-drift", "sequence-check"),
        ("check-bypass", "check-bypass"),
        ("check-literal-case-drift", "check-literal-case"),
        ("partial-required-index", "partial-required-index"),
        ("required-index-semantics", "required-index-semantics"),
        ("extra-partial-unique", "extra-partial-unique"),
        ("extra-unique", "extra-unique"),
        ("unexpected-trigger", "trigger"),
        ("unexpected-foreign-key", "extra-foreign-key"),
        ("not-null-default-null-additive", "not-null-default-null"),
        ("expression-default-additive", "expression-default"),
        ("generated-additive", "generated"),
    ] {
        let path = temp(label);
        drop(SqliteStore::open(&path).expect("canonical fresh install"));
        match mutation {
            "table" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch("DROP TABLE item04_resource_publish_sequence")
                    .expect("drop table");
            }
            "index" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch("DROP INDEX item04_resource_manifests_by_session")
                    .expect("drop index");
            }
            "column" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch("ALTER TABLE item04_resource_stages DROP COLUMN wall_time_ms")
                    .expect("drop column");
            }
            "foreign-key" => rewrite_table_schema(
                &path,
                "item04_resource_chunks",
                "ON DELETE CASCADE",
                "ON DELETE RESTRICT",
            ),
            "stage-check" => rewrite_table_schema(
                &path,
                "item04_resource_stages",
                "CHECK (max_bytes BETWEEN 1 AND 67108864)",
                "CHECK (max_bytes >= 1)",
            ),
            "chunk-check" => rewrite_table_schema(
                &path,
                "item04_resource_chunks",
                "CHECK (plaintext_length BETWEEN 1 AND 262144)",
                "CHECK (plaintext_length >= 1)",
            ),
            "index-check" => rewrite_table_schema(
                &path,
                "item04_resource_index_pages",
                "CHECK (entry_count BETWEEN 1 AND 512)",
                "CHECK (entry_count >= 1)",
            ),
            "manifest-check" => rewrite_table_schema(
                &path,
                "item04_resource_manifests",
                "CHECK (byte_length BETWEEN 0 AND 67108864)",
                "CHECK (byte_length >= 0)",
            ),
            "command-check" => rewrite_table_schema(
                &path,
                "item04_resource_write_commands",
                "CHECK (state IN ('staging', 'published'))",
                "CHECK (state IN ('staging', 'published', 'other'))",
            ),
            "retention-check" => rewrite_table_schema(
                &path,
                "item04_resource_retention",
                "CHECK (state IN ('available', 'purging', 'purged'))",
                "CHECK (state IN ('available', 'purging', 'purged', 'other'))",
            ),
            "sequence-check" => rewrite_table_schema(
                &path,
                "item04_resource_publish_sequence",
                "CHECK (next_ordinal >= 1)",
                "CHECK (next_ordinal >= 0)",
            ),
            "check-bypass" => rewrite_table_schema(
                &path,
                "item04_resource_stages",
                "CHECK (max_bytes BETWEEN 1 AND 67108864)",
                "CHECK (max_bytes BETWEEN 1 AND 67108864 OR 1=1)",
            ),
            "check-literal-case" => rewrite_table_schema(
                &path,
                "item04_resource_write_commands",
                "CHECK (state IN ('staging', 'published'))",
                "CHECK (state IN ('STAGING', 'published'))",
            ),
            "partial-required-index" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "DROP INDEX item04_resource_manifests_by_session;
                         CREATE INDEX item04_resource_manifests_by_session
                         ON item04_resource_manifests
                         (owner_digest,session_id,session_revision,publish_ordinal,created_at_ms,resource_id,resource_revision)
                         WHERE 0;",
                    )
                    .expect("partial required index");
            }
            "required-index-semantics" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "DROP INDEX item04_resource_manifests_by_session;
                         CREATE INDEX item04_resource_manifests_by_session
                         ON item04_resource_manifests
                         (owner_digest COLLATE NOCASE DESC,session_id,session_revision,publish_ordinal,created_at_ms,resource_id,resource_revision);",
                    )
                    .expect("noncanonical required index");
            }
            "extra-partial-unique" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "CREATE UNIQUE INDEX unsafe_partial_unique
                         ON item04_resource_stages(owner_digest,idempotency_key) WHERE 0;",
                    )
                    .expect("partial unique");
            }
            "extra-unique" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "CREATE UNIQUE INDEX unsafe_extra_unique
                         ON item04_resource_chunks(owner_digest,chunk_digest);",
                    )
                    .expect("extra unique");
            }
            "trigger" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "CREATE TRIGGER unsafe_stage_trigger AFTER INSERT ON item04_resource_stages
                         BEGIN UPDATE item04_resource_stages SET max_bytes=max_bytes; END;",
                    )
                    .expect("unexpected trigger");
            }
            "extra-foreign-key" => append_table_constraint(
                &path,
                "item04_resource_retention",
                "FOREIGN KEY (owner_digest,resource_id,resource_revision)
                 REFERENCES item04_resource_manifests(owner_digest,resource_id,resource_revision)
                 ON DELETE CASCADE",
            ),
            "not-null-default-null" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "ALTER TABLE item04_resource_stages
                         ADD COLUMN unsafe_default_null TEXT NOT NULL DEFAULT NULL;",
                    )
                    .expect("not-null default null additive");
            }
            "expression-default" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "ALTER TABLE item04_resource_stages
                         ADD COLUMN unsafe_default_expression TEXT DEFAULT CURRENT_TIMESTAMP;",
                    )
                    .expect("expression default additive");
            }
            "generated" => {
                rusqlite::Connection::open(&path)
                    .expect("raw")
                    .execute_batch(
                        "ALTER TABLE item04_resource_stages
                         ADD COLUMN unsafe_generated INTEGER GENERATED ALWAYS AS (max_bytes + 1);",
                    )
                    .expect("generated additive");
            }
            _ => unreachable!(),
        }
        let before = raw_schema_snapshot(&path);
        let pragmas_before = raw_pragma_snapshot(&path);
        let business_before = raw_business_rows(&path);
        assert!(
            matches!(SqliteStore::open(&path), Err(StorageError::Corrupt)),
            "{label}"
        );
        assert_eq!(raw_schema_snapshot(&path), before, "no repair for {label}");
        assert_eq!(
            raw_pragma_snapshot(&path),
            pragmas_before,
            "no pragma for {label}"
        );
        assert_eq!(
            raw_business_rows(&path),
            business_before,
            "no rows for {label}"
        );
        remove(&path);
    }
}

#[test]
fn destructive_shape_drift_fails_attach_before_business_crypto_or_plaintext() {
    let store = SqliteStore::open_in_memory().expect("store");
    store
        .immediate(|transaction| {
            transaction
                .execute_batch("DROP INDEX item04_resource_manifests_by_session")
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("destructive drift");
    let before = result_resource_business_rows(&store);
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = CountingCrypto::new();
    assert_eq!(
        item04_result_resource::attach(&store, &handle, &crypto).expect_err("shape drift"),
        StorageError::Corrupt
    );
    assert_eq!(result_resource_business_rows(&store), before);
    assert_eq!(crypto.effects(), 0);
    assert_eq!(old_module_schema_rows(&store), 0);
}

#[test]
fn concurrent_fresh_open_serializes_one_ddl_owner_and_reopens_cleanly() {
    let path = temp("concurrent-open");
    let barrier = Arc::new(Barrier::new(2));
    let mut workers = Vec::new();
    for _ in 0..2 {
        let path = path.clone();
        let barrier = Arc::clone(&barrier);
        workers.push(thread::spawn(move || {
            barrier.wait();
            let store = SqliteStore::open(&path).map_err(|error| ("open", error))?;
            let handle = transaction::attach(&store, OWNER).map_err(|error| ("handle", error))?;
            let crypto = TestCrypto;
            item04_result_resource::attach(&store, &handle, &crypto)
                .map_err(|error| ("resource", error))?;
            Ok::<_, (&'static str, StorageError)>(())
        }));
    }
    for worker in workers {
        worker.join().expect("worker").expect("concurrent open");
    }
    let reopened = SqliteStore::open(&path).expect("reopen");
    assert_eq!(old_module_schema_rows(&reopened), 0);
    assert_eq!(result_resource_business_rows(&reopened), 0);
    remove(&path);
}

#[test]
fn binary_cursor_pages_real_watermark_reopen_and_closed_failures() {
    let path = temp("binary-cursor");
    let maximum_id = format!("z{}", "x".repeat(255));
    let cursor = {
        let store = SqliteStore::open(&path).expect("store");
        for (resource, key) in [
            ("resource-a", "cursor-a"),
            ("resource-b", "cursor-b"),
            ("resource-c", "cursor-c"),
            (maximum_id.as_str(), "cursor-max"),
        ] {
            publish_one(&store, resource, key, resource.as_bytes());
        }
        let handle = transaction::attach(&store, OWNER).expect("handle");
        let crypto = TestCrypto;
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        let first = attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 2,
                cursor: None,
                snapshot_wall_time_ms: 10,
            })
            .expect("first page");
        assert_eq!(
            first
                .manifests
                .iter()
                .map(|value| value.pointer("/ref/id").and_then(Value::as_str).unwrap())
                .collect::<Vec<_>>(),
            ["resource-a", "resource-b"]
        );
        let cursor = first.next_cursor.expect("cursor");
        assert_eq!(cursor.len(), 76);
        assert_eq!(URL_SAFE_NO_PAD.decode(&cursor).expect("binary").len(), 57);
        publish_one(&store, "zz-new-after-watermark", "cursor-new", b"new");
        cursor
    };

    let store = SqliteStore::open(&path).expect("reopen");
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = TestCrypto;
    let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
    let page = |cursor: String| {
        attached.list_published(&ListPublishedInput {
            session_ref: session(),
            kinds: None,
            retention_kinds: None,
            limit: 2,
            cursor: Some(cursor),
            snapshot_wall_time_ms: 10,
        })
    };
    let second = page(cursor.clone()).expect("real second page");
    assert_eq!(
        second
            .manifests
            .iter()
            .map(|value| value.pointer("/ref/id").and_then(Value::as_str).unwrap())
            .collect::<Vec<_>>(),
        ["resource-c", maximum_id.as_str()]
    );
    assert!(second.next_cursor.is_none());

    let mut tampered = cursor.clone().into_bytes();
    let last = tampered.len() - 1;
    tampered[last] = if tampered[last] == b'A' { b'B' } else { b'A' };
    assert_eq!(
        page(String::from_utf8(tampered).unwrap()).expect_err("tamper"),
        StorageError::CursorInvalid
    );
    let other_handle = transaction::attach(&store, OTHER).expect("other handle");
    let other = item04_result_resource::attach(&store, &other_handle, &crypto).expect("other");
    assert_eq!(
        other
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 2,
                cursor: Some(cursor.clone()),
                snapshot_wall_time_ms: 10,
            })
            .expect_err("foreign"),
        StorageError::CursorInvalid
    );
    assert_eq!(
        attached
            .list_published(&ListPublishedInput {
                session_ref: ExactRefV1 {
                    kind: "session".into(),
                    id: "session-foreign".into(),
                    revision: 1,
                },
                kinds: None,
                retention_kinds: None,
                limit: 2,
                cursor: Some(cursor.clone()),
                snapshot_wall_time_ms: 10,
            })
            .expect_err("foreign session"),
        StorageError::CursorInvalid
    );
    assert_eq!(
        attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: Some(vec!["binary".into()]),
                retention_kinds: None,
                limit: 2,
                cursor: Some(cursor.clone()),
                snapshot_wall_time_ms: 10,
            })
            .expect_err("foreign filter"),
        StorageError::CursorInvalid
    );
    assert_eq!(
        attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: None,
                limit: 2,
                cursor: Some(cursor.clone()),
                snapshot_wall_time_ms: 11,
            })
            .expect_err("foreign snapshot"),
        StorageError::CursorInvalid
    );
    let mut bad_anchor = URL_SAFE_NO_PAD.decode(&cursor).expect("decode");
    bad_anchor[17..25].copy_from_slice(&999_u64.to_be_bytes());
    assert_eq!(
        page(URL_SAFE_NO_PAD.encode(bad_anchor)).expect_err("bad anchor"),
        StorageError::CursorInvalid
    );
    assert_eq!(
        page(format!("{cursor}=")).expect_err("noncanonical"),
        StorageError::CursorInvalid
    );
    remove(&path);
}

#[test]
fn published_relation_drift_reconciles_before_manifest_or_plaintext_escape() {
    for drift in [
        "head",
        "authority",
        "manifest",
        "manifest-json",
        "control",
        "control-json",
        "command",
    ] {
        let store = SqliteStore::open_in_memory().expect("store");
        let published = publish_one(&store, "relation-resource", "relation-command", b"body");
        store
            .immediate(|transaction| {
                let sql = match drift {
                    "head" => {
                        "UPDATE atomic_records SET value_digest='sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND kind='result-resource-head' AND id='relation-resource'"
                    }
                    "authority" => {
                        "UPDATE resource_content_authority
                         SET manifest_digest='sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    "manifest" => {
                        "UPDATE item04_resource_manifests SET byte_length=999
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    "manifest-json" => {
                        "UPDATE item04_resource_manifests
                         SET manifest_json=json_set(manifest_json,'$.createdAtMs',11)
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    "control" => {
                        "UPDATE item04_resource_retention SET retention_revision=2
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    "control-json" => {
                        "UPDATE item04_resource_retention
                         SET control_json=json_set(control_json,'$.updatedAtMs',11)
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    "command" => {
                        "UPDATE item04_resource_manifests
                         SET command_fingerprint='sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
                         WHERE owner_digest='sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
                           AND resource_id='relation-resource'"
                    }
                    _ => unreachable!(),
                };
                transaction
                    .execute_batch(sql)
                    .map_err(|_| StorageError::Unavailable)
            })
            .expect("inject relation drift");
        let handle = transaction::attach(&store, OWNER).expect("handle");
        let crypto = CountingCrypto::new();
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        let stage_ref = store
            .immediate(|transaction| {
                transaction
                    .query_row(
                        "SELECT stage_id FROM item04_resource_write_commands
                         WHERE owner_digest=?1 AND idempotency_key='relation-command'",
                        [OWNER],
                        |row| row.get::<_, String>(0),
                    )
                    .map_err(|_| StorageError::Unavailable)
            })
            .expect("published stage");
        let root = published
            .get("chunkIndexRootDigest")
            .and_then(Value::as_str)
            .expect("published root");
        assert_eq!(
            attached
                .publish(&PublishInput {
                    stage_ref,
                    idempotency_key: "relation-command".into(),
                    command_fingerprint: COMMAND.into(),
                    expected_head_revision: 0,
                    expected_byte_length: 4,
                    expected_content_digest: sha256_digest(b"body"),
                    manifest: manifest("relation-resource", 1, b"body", root),
                })
                .expect_err("publish replay relation drift"),
            StorageError::ReconciliationRequired,
            "publish replay {drift}"
        );
        let reference = ExactRefV1 {
            kind: "result-resource".into(),
            id: "relation-resource".into(),
            revision: 1,
        };
        assert_eq!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: "relation-command".into(),
                    command_fingerprint: COMMAND.into(),
                })
                .expect_err(drift),
            StorageError::ReconciliationRequired,
            "inspect {drift}"
        );
        assert_eq!(
            attached.get_published(&reference).expect_err(drift),
            StorageError::ReconciliationRequired,
            "get {drift}"
        );
        assert_eq!(
            attached.get_control(&reference).expect_err(drift),
            StorageError::ReconciliationRequired,
            "control {drift}"
        );
        assert_eq!(
            attached
                .list_published(&ListPublishedInput {
                    session_ref: session(),
                    kinds: None,
                    retention_kinds: None,
                    limit: 10,
                    cursor: None,
                    snapshot_wall_time_ms: 10,
                })
                .expect_err(drift),
            StorageError::ReconciliationRequired,
            "list {drift}"
        );
        assert_eq!(
            attached
                .read_chunk(&ReadChunkInput {
                    manifest: published.clone(),
                    offset: 0,
                    length: 1,
                    response_chunk_index: 0,
                })
                .err()
                .expect(drift),
            StorageError::ReconciliationRequired,
            "read {drift}"
        );
        assert_eq!(crypto.effects(), 0, "plaintext/crypto effect {drift}");
    }
}

#[test]
fn current_available_retention_changes_keep_initial_head_and_drive_projection_filter_and_expiry() {
    let store = SqliteStore::open_in_memory().expect("store");
    let published = publish_one(
        &store,
        "current-retention-resource",
        "current-retention-command",
        b"body",
    );
    let manifest_digest = published
        .get("manifestDigest")
        .and_then(Value::as_str)
        .expect("manifest digest");
    let reference = ExactRefV1 {
        kind: "result-resource".into(),
        id: "current-retention-resource".into(),
        revision: 1,
    };
    for (revision, retention, updated_at_ms) in [
        (2, json!({"kind":"pinned"}), 11_u64),
        (3, json!({"kind":"until","expiresAtMs":20}), 12_u64),
    ] {
        let control = json!({
            "schemaVersion":1,
            "ref":reference,
            "sessionRef":session(),
            "manifestDigest":manifest_digest,
            "retentionRevision":revision,
            "retention":retention,
            "updatedAtMs":updated_at_ms,
            "state":"available",
        });
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE item04_resource_retention
                         SET retention_revision=?2,retention_kind=?3,updated_at_ms=?4,control_json=?5
                         WHERE owner_digest=?1 AND resource_id='current-retention-resource'",
                        rusqlite::params![
                            OWNER,
                            revision,
                            retention.get("kind").and_then(Value::as_str).unwrap(),
                            updated_at_ms,
                            serde_json::to_string(&control).unwrap(),
                        ],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("change current retention");
        let handle = transaction::attach(&store, OWNER).expect("handle");
        let crypto = CountingCrypto::new();
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        assert!(matches!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: "current-retention-command".into(),
                    command_fingerprint: COMMAND.into(),
                })
                .expect("inspect with changed current retention"),
            item04_result_resource::WriteInspection::Published { .. }
        ));
        assert_eq!(
            attached
                .get_published(&reference)
                .expect("get with changed current retention")
                .expect("published")["ref"],
            json!(reference)
        );
        assert_eq!(
            attached
                .get_control(&reference)
                .expect("control with changed current retention")
                .expect("control")["retention"],
            retention
        );
        let current_kind = retention
            .get("kind")
            .and_then(Value::as_str)
            .expect("retention kind")
            .to_owned();
        assert_eq!(
            attached
                .list_published(&ListPublishedInput {
                    session_ref: session(),
                    kinds: None,
                    retention_kinds: Some(vec![current_kind]),
                    limit: 10,
                    cursor: None,
                    snapshot_wall_time_ms: 10,
                })
                .expect("list current retention")
                .manifests
                .len(),
            1
        );
        assert!(
            attached
                .list_published(&ListPublishedInput {
                    session_ref: session(),
                    kinds: None,
                    retention_kinds: Some(vec!["session".into()]),
                    limit: 10,
                    cursor: None,
                    snapshot_wall_time_ms: 10,
                })
                .expect("initial retention must not filter")
                .manifests
                .is_empty()
        );
        assert_eq!(
            attached
                .read_chunk(&ReadChunkInput {
                    manifest: published.clone(),
                    offset: 0,
                    length: 1,
                    response_chunk_index: 0,
                })
                .expect("read with changed current retention")
                .bytes,
            b"b"
        );
        assert_eq!(crypto.effects(), 1);
    }
    let handle = transaction::attach(&store, OWNER).expect("handle");
    let crypto = TestCrypto;
    let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
    assert!(
        attached
            .list_published(&ListPublishedInput {
                session_ref: session(),
                kinds: None,
                retention_kinds: Some(vec!["until".into()]),
                limit: 10,
                cursor: None,
                snapshot_wall_time_ms: 20,
            })
            .expect("expired current retention")
            .manifests
            .is_empty()
    );
}

#[test]
fn genuinely_unavailable_controls_are_mapped_without_plaintext_or_manifest_escape() {
    for state in ["purging", "purged"] {
        let store = SqliteStore::open_in_memory().expect("store");
        let published = publish_one(
            &store,
            "unavailable-resource",
            "unavailable-command",
            b"body",
        );
        let mut control = json!({
            "schemaVersion":1,
            "ref":{"kind":"result-resource","id":"unavailable-resource","revision":1},
            "sessionRef":session(),
            "manifestDigest":published.get("manifestDigest").cloned().unwrap(),
            "retentionRevision":2,
            "retention":{"kind":"session"},
            "updatedAtMs":11,
            "state":state,
            "purgeCommandFingerprint":COMMAND,
            "purgeGuardDigest":SESSION_FENCE,
        });
        if state == "purging" {
            control.as_object_mut().unwrap().extend([
                ("preparedAtMs".into(), json!(11)),
                ("keyDestruction".into(), json!("pending")),
            ]);
        } else {
            control.as_object_mut().unwrap().extend([
                ("keyDestroyed".into(), json!(true)),
                ("cleanup".into(), json!("pending")),
                ("purgedAtMs".into(), json!(11)),
            ]);
        }
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE item04_resource_retention
                         SET retention_revision=2,state=?2,updated_at_ms=11,control_json=?3
                         WHERE owner_digest=?1 AND resource_id='unavailable-resource'",
                        rusqlite::params![OWNER, state, serde_json::to_string(&control).unwrap()],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("current control");
        let handle = transaction::attach(&store, OWNER).expect("handle");
        let crypto = CountingCrypto::new();
        let attached = item04_result_resource::attach(&store, &handle, &crypto).expect("attach");
        let reference = ExactRefV1 {
            kind: "result-resource".into(),
            id: "unavailable-resource".into(),
            revision: 1,
        };
        let stage_ref = store
            .immediate(|transaction| {
                transaction
                    .query_row(
                        "SELECT stage_id FROM item04_resource_write_commands
                         WHERE owner_digest=?1 AND idempotency_key='unavailable-command'",
                        [OWNER],
                        |row| row.get::<_, String>(0),
                    )
                    .map_err(|_| StorageError::Unavailable)
            })
            .expect("published stage");
        let mut replay_manifest = published.clone();
        replay_manifest
            .as_object_mut()
            .expect("manifest")
            .remove("manifestDigest");
        let replay_input = PublishInput {
            stage_ref,
            idempotency_key: "unavailable-command".into(),
            command_fingerprint: COMMAND.into(),
            expected_head_revision: 0,
            expected_byte_length: 4,
            expected_content_digest: sha256_digest(b"body"),
            manifest: replay_manifest,
        };
        let unavailable_error = if state == "purged" {
            StorageError::NotFound
        } else {
            StorageError::Unavailable
        };
        assert_eq!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: "unavailable-command".into(),
                    command_fingerprint: COMMAND.into(),
                })
                .expect_err("unavailable inspect"),
            unavailable_error
        );
        assert_eq!(
            attached
                .publish(&replay_input)
                .expect_err("unavailable publish replay"),
            unavailable_error
        );
        if state == "purged" {
            assert!(
                attached
                    .get_published(&reference)
                    .expect("purged hidden")
                    .is_none()
            );
        } else {
            assert_eq!(
                attached
                    .get_published(&reference)
                    .expect_err("purging unavailable"),
                StorageError::Unavailable
            );
        }
        assert_eq!(
            attached.get_control(&reference).expect("control").unwrap()["state"],
            state
        );
        assert!(
            attached
                .list_published(&ListPublishedInput {
                    session_ref: session(),
                    kinds: None,
                    retention_kinds: None,
                    limit: 10,
                    cursor: None,
                    snapshot_wall_time_ms: 11,
                })
                .expect("hidden list")
                .manifests
                .is_empty()
        );
        assert_eq!(
            attached
                .read_chunk(&ReadChunkInput {
                    manifest: published.clone(),
                    offset: 0,
                    length: 1,
                    response_chunk_index: 0,
                })
                .err()
                .expect("unavailable read"),
            unavailable_error
        );
        assert_eq!(crypto.effects(), 0);
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE item04_resource_retention SET control_json=?2
                         WHERE owner_digest=?1 AND resource_id='unavailable-resource'",
                        rusqlite::params![OWNER, serde_json::to_string_pretty(&control).unwrap()],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("noncanonical control json");
        assert_eq!(
            attached
                .get_control(&reference)
                .expect_err("noncanonical control bytes"),
            StorageError::ReconciliationRequired
        );
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE item04_resource_retention SET control_json=?2
                         WHERE owner_digest=?1 AND resource_id='unavailable-resource'",
                        rusqlite::params![OWNER, serde_json::to_string(&control).unwrap()],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                transaction
                    .execute(
                        "UPDATE atomic_records
                         SET value_digest='sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
                         WHERE owner_digest=?1 AND kind='result-resource-head'
                           AND id='unavailable-resource'",
                        [OWNER],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("unavailable head drift");
        assert_eq!(
            attached
                .inspect_write(&InspectWriteInput {
                    idempotency_key: "unavailable-command".into(),
                    command_fingerprint: COMMAND.into(),
                })
                .expect_err("unavailable head inspect"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(
            attached
                .publish(&replay_input)
                .expect_err("unavailable head publish replay"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(
            attached
                .get_published(&reference)
                .expect_err("unavailable head get"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(
            attached
                .get_control(&reference)
                .expect_err("unavailable head control"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(
            attached
                .list_published(&ListPublishedInput {
                    session_ref: session(),
                    kinds: None,
                    retention_kinds: None,
                    limit: 10,
                    cursor: None,
                    snapshot_wall_time_ms: 11,
                })
                .expect_err("unavailable head list"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(
            attached
                .read_chunk(&ReadChunkInput {
                    manifest: published,
                    offset: 0,
                    length: 1,
                    response_chunk_index: 0,
                })
                .err()
                .expect("unavailable head read"),
            StorageError::ReconciliationRequired
        );
        assert_eq!(crypto.effects(), 0);
    }
}
