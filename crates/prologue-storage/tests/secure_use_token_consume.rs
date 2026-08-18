use std::{
    fs,
    path::PathBuf,
    sync::{
        Arc, Barrier,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    SqliteStore, StorageError,
    secure_content::{
        SecureAuthorize, SecureConsume, SecureConsumeReceipt, SecureCreate, SecureMaterial,
        authorize, consume_use_token, consume_use_token_in, create_with, destroy,
    },
};
use rusqlite::OptionalExtension;
use serde_json::Value;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-02/secure-use-token-consume-v1.json");
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_SECURE: &str = include_str!("../../../packages/sdk/src/host/secure-content.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_LIB: &str = include_str!("../../prologue-host-tauri/src/lib.rs");

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const REQUEST: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const AAD: &str = "sha256:1111111111111111111111111111111111111111111111111111111111111111";
const DIGEST: &str = "sha256:2222222222222222222222222222222222222222222222222222222222222222";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item02-023-{label}-{}-{sequence}.sqlite3",
        std::process::id()
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(path.with_extension("sqlite3-wal"));
    let _ = fs::remove_file(path.with_extension("sqlite3-shm"));
    let _ = fs::remove_file(PathBuf::from(format!("{}-wal", path.display())));
    let _ = fs::remove_file(PathBuf::from(format!("{}-shm", path.display())));
}

fn fixture() -> Value {
    let value: Value = serde_json::from_str(FIXTURE).expect("fixture json");
    assert_eq!(
        object_keys(&value),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-02-018")
    );
    assert_eq!(value.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("plaintext"));
    assert!(!FIXTURE.contains("Authorization"));
    assert!(!FIXTURE.contains("https://"));
    value
}

fn object_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn u64_field(value: &Value, key: &str) -> u64 {
    value
        .get(key)
        .and_then(Value::as_u64)
        .unwrap_or_else(|| panic!("{key}"))
}

fn material() -> SecureMaterial {
    SecureMaterial {
        ciphertext: None,
        ciphertext_nonce: None,
        wrapped_key: vec![7; 32],
        wrapped_key_nonce: vec![8; 12],
    }
}

fn plant(store: &SqliteStore, ref_id: &str, token_ref: &str, purpose: &str, expires: u64) {
    create_with(
        store,
        SecureCreate {
            owner_digest: OWNER,
            operation: "provision",
            idempotency_key: ref_id,
            fingerprint: DIGEST,
            ref_id,
            content_kind: "key-scope",
            aad_digest: AAD,
            digest: DIGEST,
        },
        || Ok(material()),
    )
    .expect("create");
    if token_ref.is_empty() {
        return;
    }
    authorize(
        store,
        SecureAuthorize {
            owner_digest: OWNER,
            ref_id,
            revision: 1,
            token_ref,
            purpose,
            request_digest: REQUEST,
            expires_at_monotonic_ms: expires,
        },
    )
    .expect("authorize");
}

fn consume_input<'a>(case: &'a Value) -> SecureConsume<'a> {
    let setup = case.get("setup").unwrap_or(&Value::Null);
    let input = case.get("input").expect("input");
    let token_ref = match input.get("tokenRef").and_then(Value::as_str) {
        Some(value) => value,
        None => text(setup, "tokenRef"),
    };
    let owner_digest = match input.get("ownerDigest").and_then(Value::as_str) {
        Some(value) => value,
        None => OWNER,
    };
    let purpose = match input.get("purpose").and_then(Value::as_str) {
        Some(value) => value,
        None => text(setup, "purpose"),
    };
    let request_digest = match input.get("requestDigest").and_then(Value::as_str) {
        Some(value) => value,
        None => REQUEST,
    };
    let now_monotonic_ms = input
        .get("nowMonotonicMs")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    SecureConsume {
        token_ref,
        owner_digest,
        purpose,
        request_digest,
        now_monotonic_ms,
    }
}

fn token_count(path: &PathBuf) -> i64 {
    let connection = rusqlite::Connection::open(path).expect("count connection");
    connection
        .query_row("SELECT COUNT(*) FROM secure_use_tokens", [], |row| {
            row.get(0)
        })
        .expect("count")
}

fn consumed_of(path: &PathBuf, token_ref: &str) -> Option<i64> {
    let connection = rusqlite::Connection::open(path).expect("consumed connection");
    connection
        .query_row(
            "SELECT consumed FROM secure_use_tokens WHERE token_ref = ?1",
            [token_ref],
            |row| row.get(0),
        )
        .optional()
        .expect("consumed")
}

fn assert_same_not_found(errors: &[StorageError]) {
    assert!(!errors.is_empty(), "need KEY_NOT_FOUND samples");
    for error in errors {
        assert_eq!(*error, StorageError::KeyNotFound);
        assert_eq!(error.to_string(), "KEY_NOT_FOUND");
        assert_eq!(format!("{error}"), "KEY_NOT_FOUND");
        assert_eq!(*error, errors[0]);
        assert_eq!(error.to_string(), errors[0].to_string());
    }
}

fn source_scan(expected: &Value) {
    assert_eq!(
        expected.get("commandCount").and_then(Value::as_u64),
        Some(42)
    );
    assert_eq!(
        expected.get("capabilityCount").and_then(Value::as_u64),
        Some(13)
    );
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert_eq!(CAPABILITY_COMMANDS.len(), 13);
    assert!(
        !COMMAND_NAMES
            .iter()
            .any(|name| name.contains("consume") && *name != "secure_authorize_use_v1")
    );
    assert!(!COMMAND_NAMES.contains(&"secure_consume_use_v1"));
    let needles = expected
        .get("needles")
        .and_then(Value::as_array)
        .expect("needles");
    for needle in needles {
        let needle = needle.as_str().expect("needle");
        for source in [HOST_CONTRACT, HOST_SECURE, HOST_TAURI, HOST_LIB] {
            assert!(
                !source.contains(needle),
                "{needle} must not appear in JS or host command surface"
            );
        }
    }
    assert!(!HOST_LIB.contains("secure_consume_use_v1"));
    assert!(HOST_LIB.contains("generate_handler!"));
}

#[test]
fn fx_item_02_018_consume_use_token() {
    let root = fixture();
    let cases = root.get("cases").and_then(Value::as_array).expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "consume-ok",
            "consume-duplicate",
            "consume-reopen",
            "consume-expired",
            "consume-wrong-purpose",
            "consume-wrong-digest",
            "consume-missing",
            "consume-wrong-owner",
            "consume-after-destroy",
            "consume-invalid",
            "consume-race",
            "consume-rollback",
            "js-no-consume",
        ]
    );

    let mut not_found = Vec::new();
    for case in cases {
        let id = text(case, "id");
        let operation = text(case, "operation");
        let expected = case.get("expected").expect("expected");
        match operation {
            "source-scan" => source_scan(expected),
            "consume-invalid" => run_invalid(case, expected),
            "race" => run_race(case, expected, &mut not_found),
            "rollback" => run_rollback(case, expected),
            "consume-reopen" => run_reopen(case, expected, &mut not_found),
            "consume-twice" => run_twice(case, expected, &mut not_found),
            "consume-after-destroy" => run_after_destroy(case, expected, &mut not_found),
            "consume-missing" => run_missing(case, expected, &mut not_found),
            "consume" => run_once(case, expected, &mut not_found),
            other => panic!("unknown operation {other} in {id}"),
        }
    }
    assert_same_not_found(&not_found);
}

fn run_once(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        let result = consume_use_token(&store, consume_input(case));
        record_result(result, expected, &path, text(setup, "tokenRef"), not_found);
    }
    remove_store(&path);
}

fn run_twice(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        let first = consume_use_token(&store, consume_input(case)).expect("first consume");
        assert_eq!(first.ref_id, text(setup, "refId"));
        let result = consume_use_token(&store, consume_input(case));
        record_result(result, expected, &path, text(setup, "tokenRef"), not_found);
    }
    remove_store(&path);
}

fn run_reopen(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        consume_use_token(&store, consume_input(case)).expect("first consume");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        let result = consume_use_token(&store, consume_input(case));
        record_result(result, expected, &path, text(setup, "tokenRef"), not_found);
    }
    remove_store(&path);
}

fn run_missing(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        create_with(
            &store,
            SecureCreate {
                owner_digest: OWNER,
                operation: "provision",
                idempotency_key: text(setup, "refId"),
                fingerprint: DIGEST,
                ref_id: text(setup, "refId"),
                content_kind: "key-scope",
                aad_digest: AAD,
                digest: DIGEST,
            },
            || Ok(material()),
        )
        .expect("create");
        let result = consume_use_token(&store, consume_input(case));
        record_result(result, expected, &path, text(setup, "tokenRef"), not_found);
        assert!(consumed_of(&path, text(setup, "tokenRef")).is_none());
    }
    remove_store(&path);
}

fn run_after_destroy(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        destroy(
            &store,
            OWNER,
            text(setup, "refId"),
            1,
            "destroy-1",
            "destroy",
            DIGEST,
        )
        .expect("destroy");
        let result = consume_use_token(&store, consume_input(case));
        record_result(result, expected, &path, text(setup, "tokenRef"), not_found);
    }
    remove_store(&path);
}

fn run_invalid(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        let before = token_count(&path);
        let probes = case
            .pointer("/input/probes")
            .and_then(Value::as_array)
            .expect("probes");
        assert_eq!(probes.len(), 3);
        for probe in probes {
            let input = SecureConsume {
                token_ref: text(probe, "tokenRef"),
                owner_digest: OWNER,
                purpose: text(probe, "purpose"),
                request_digest: probe
                    .get("requestDigest")
                    .and_then(Value::as_str)
                    .unwrap_or(REQUEST),
                now_monotonic_ms: probe
                    .get("nowMonotonicMs")
                    .and_then(Value::as_u64)
                    .unwrap_or(0),
            };
            let error = consume_use_token(&store, input).expect_err("invalid");
            assert_eq!(error, StorageError::OptionsInvalid);
            assert_eq!(error.to_string(), "RUNTIME_OPTIONS_INVALID");
            assert_eq!(
                expected.get("code").and_then(Value::as_str),
                Some("RUNTIME_OPTIONS_INVALID")
            );
        }
        assert_eq!(token_count(&path), before);
        assert_eq!(expected.get("newRows").and_then(Value::as_i64), Some(0));
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(
                expected
                    .get("consumed")
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
            )
        );
    }
    remove_store(&path);
}

fn run_race(case: &Value, expected: &Value, not_found: &mut Vec<StorageError>) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    let store = Arc::new(SqliteStore::open(&path).expect("store"));
    plant(
        &store,
        text(setup, "refId"),
        text(setup, "tokenRef"),
        text(setup, "purpose"),
        u64_field(setup, "expiresAtMonotonicMs"),
    );
    let barrier = Arc::new(Barrier::new(2));
    let input = consume_input(case);
    let token_ref = input.token_ref.to_owned();
    let owner_digest = input.owner_digest.to_owned();
    let purpose = input.purpose.to_owned();
    let request_digest = input.request_digest.to_owned();
    let now_monotonic_ms = input.now_monotonic_ms;
    let workers: Vec<_> = (0..2)
        .map(|_| {
            let store = Arc::clone(&store);
            let barrier = Arc::clone(&barrier);
            let token_ref = token_ref.clone();
            let owner_digest = owner_digest.clone();
            let purpose = purpose.clone();
            let request_digest = request_digest.clone();
            thread::spawn(move || {
                barrier.wait();
                consume_use_token(
                    &store,
                    SecureConsume {
                        token_ref: &token_ref,
                        owner_digest: &owner_digest,
                        purpose: &purpose,
                        request_digest: &request_digest,
                        now_monotonic_ms,
                    },
                )
            })
        })
        .collect();
    let mut ok = 0_u64;
    let mut failed = 0_u64;
    for worker in workers {
        match worker.join().expect("join") {
            Ok(receipt) => {
                ok += 1;
                assert_eq!(receipt.ref_id, text(setup, "refId"));
                assert_eq!(receipt.purpose, text(setup, "purpose"));
                assert_eq!(receipt.request_digest, REQUEST);
            }
            Err(error) => {
                failed += 1;
                not_found.push(error);
            }
        }
    }
    assert_eq!(ok, expected.get("okCount").and_then(Value::as_u64).unwrap());
    assert_eq!(
        failed,
        expected
            .get("notFoundCount")
            .and_then(Value::as_u64)
            .unwrap()
    );
    assert_eq!(
        consumed_of(&path, text(setup, "tokenRef")),
        Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
    );
    drop(store);
    remove_store(&path);
}

fn run_rollback(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let setup = case.get("setup").expect("setup");
    {
        let store = SqliteStore::open(&path).expect("store");
        plant(
            &store,
            text(setup, "refId"),
            text(setup, "tokenRef"),
            text(setup, "purpose"),
            u64_field(setup, "expiresAtMonotonicMs"),
        );
        let input = consume_input(case);
        let rolled: Result<SecureConsumeReceipt, StorageError> = store.immediate(|transaction| {
            consume_use_token_in(transaction, input)?;
            Err(StorageError::Unavailable)
        });
        assert_eq!(rolled, Err(StorageError::Unavailable));
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(
                expected
                    .get("consumedAfterRollback")
                    .and_then(Value::as_i64)
                    .unwrap()
            )
        );
        let receipt = consume_use_token(&store, input).expect("standalone after rollback");
        assert_eq!(receipt.ref_id, text(setup, "refId"));
        assert_eq!(expected.get("status").and_then(Value::as_str), Some("ok"));
        assert_eq!(
            consumed_of(&path, text(setup, "tokenRef")),
            Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
        );
    }
    remove_store(&path);
}

fn record_result(
    result: Result<SecureConsumeReceipt, StorageError>,
    expected: &Value,
    path: &PathBuf,
    token_ref: &str,
    not_found: &mut Vec<StorageError>,
) {
    match expected.get("status").and_then(Value::as_str) {
        Some("ok") => {
            let receipt = result.expect("ok");
            assert_eq!(
                receipt.ref_id,
                expected.get("refId").and_then(Value::as_str).unwrap()
            );
            assert_eq!(
                receipt.purpose,
                expected.get("purpose").and_then(Value::as_str).unwrap()
            );
            if let Some(digest) = expected.get("requestDigest").and_then(Value::as_str) {
                assert_eq!(receipt.request_digest, digest);
            } else {
                assert_eq!(receipt.request_digest, REQUEST);
            }
            assert_eq!(
                consumed_of(path, token_ref),
                Some(expected.get("consumed").and_then(Value::as_i64).unwrap())
            );
        }
        Some("error") => {
            let error = result.expect_err("error");
            assert_eq!(
                error.to_string(),
                expected.get("code").and_then(Value::as_str).unwrap()
            );
            if expected.get("code").and_then(Value::as_str) == Some("KEY_NOT_FOUND") {
                assert_eq!(error, StorageError::KeyNotFound);
                not_found.push(error);
            }
            if let Some(consumed) = expected.get("consumed").and_then(Value::as_i64) {
                assert_eq!(consumed_of(path, token_ref), Some(consumed));
            }
        }
        other => panic!("unexpected status {other:?}"),
    }
}
