use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    SqliteStore, StorageError,
    atomic::{AtomicCommit, commit, list},
    sqlite::MutationClock,
    transaction::{
        StorageTxnHandleFailpoint, TXN_HANDLE_KIND, attach, commit_two_probes, set_test_failpoint,
    },
};
use serde_json::Value;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-02/storage-transaction-handle-v1.json");
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_ADAPTER: &str = include_str!("../../../packages/sdk/src/host/tauri/adapter.ts");
const HOST_BRIDGE: &str = include_str!("../../../packages/sdk/src/host/tauri/bridge.ts");
const HOST_LIB: &str = include_str!("../../prologue-host-tauri/src/lib.rs");

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_OWNER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const FINGERPRINT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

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
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    assert_eq!(
        keys,
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-02-023")
    );
    assert_eq!(value.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("plaintext"));
    assert!(!FIXTURE.contains("authorization"));
    assert!(!FIXTURE.contains("https://"));
    value
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn clock() -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: 1,
        monotonic_ms: 1,
        fingerprint: "clock:test",
    }
}

fn probe_pair(input: &Value) -> (&str, &[u8], &str, &[u8]) {
    (
        text(input, "firstId"),
        text(input, "firstValue").as_bytes(),
        text(input, "secondId"),
        text(input, "secondValue").as_bytes(),
    )
}

fn read_probe(store: &SqliteStore, owner: &str, id: &str) -> Option<Vec<u8>> {
    let handle = attach(store, owner).expect("attach");
    handle.read(|session| session.get_probe(id)).expect("read")
}

fn debug_is_opaque(store: &SqliteStore) {
    let handle = attach(store, OWNER).expect("attach");
    let rendered = format!("{handle:?}");
    assert_eq!(rendered, "StorageTransactionHandle { .. }");
    assert!(!rendered.contains("sqlite"));
    assert!(!rendered.contains(OWNER));
}

#[test]
fn fx_item_02_023_storage_transaction_handle() {
    let root = fixture();
    let cases = root.get("cases").and_then(Value::as_array).expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "commit-two-ok",
            "failpoint-after-first",
            "reserved-kind",
            "attach-invalid",
            "reopen",
            "cross-owner",
            "js-no-handle",
        ]
    );

    for case in cases {
        let id = text(case, "id");
        let operation = text(case, "operation");
        let expected = case.get("expected").expect("expected");
        match operation {
            "commit-two" => run_commit_two(case, expected),
            "failpoint" => run_failpoint(case, expected),
            "reserved-kind" => run_reserved_kind(case, expected),
            "attach-invalid" => run_attach_invalid(case, expected),
            "reopen" => run_reopen(case, expected),
            "cross-owner" => run_cross_owner(case, expected),
            "source-scan" => source_scan(expected),
            other => panic!("unknown operation {other} in {id}"),
        }
    }
}

fn run_commit_two(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    debug_is_opaque(&store);
    let input = case.get("input").expect("input");
    let (first_id, first_value, second_id, second_value) = probe_pair(input);
    let handle = attach(&store, OWNER).expect("attach");
    commit_two_probes(&handle, first_id, first_value, second_id, second_value).expect("commit");
    assert_eq!(
        read_probe(&store, OWNER, first_id).as_deref(),
        Some(text(expected, "firstValue").as_bytes())
    );
    assert_eq!(
        read_probe(&store, OWNER, second_id).as_deref(),
        Some(text(expected, "secondValue").as_bytes())
    );
}

fn run_failpoint(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let input = case.get("input").expect("input");
    let (first_id, first_value, second_id, second_value) = probe_pair(input);
    let handle = attach(&store, OWNER).expect("attach");
    set_test_failpoint(Some(StorageTxnHandleFailpoint::AfterFirstUpsert));
    let error = commit_two_probes(&handle, first_id, first_value, second_id, second_value)
        .expect_err("failpoint");
    set_test_failpoint(None);
    assert_eq!(error, StorageError::Unavailable);
    assert_eq!(
        expected.get("code").and_then(Value::as_str),
        Some("STORAGE_UNAVAILABLE")
    );
    assert_eq!(read_probe(&store, OWNER, first_id), None);
    assert_eq!(read_probe(&store, OWNER, second_id), None);
    assert_eq!(
        expected.get("firstPresent").and_then(Value::as_bool),
        Some(false)
    );
    assert_eq!(
        expected.get("secondPresent").and_then(Value::as_bool),
        Some(false)
    );
}

fn run_reserved_kind(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let kind = text(case.get("input").expect("input"), "kind");
    assert_eq!(kind, TXN_HANDLE_KIND);
    assert_eq!(
        commit(
            &store,
            AtomicCommit {
                owner_digest: OWNER,
                kind,
                id: "probe.reserved",
                expected_revision: 0,
                value: Some(b"x".as_slice()),
                codec_id: "prologue.storage-txn-handle.v1",
                codec_version: 1,
                idempotency_key: "reserved",
                fingerprint: FINGERPRINT,
                lease: None,
                clock: clock(),
            },
        ),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        list(&store, OWNER, kind, "prologue.storage-txn-handle.v1", 1),
        Err(StorageError::OptionsInvalid)
    );
    assert_eq!(
        expected.get("code").and_then(Value::as_str),
        Some("RUNTIME_OPTIONS_INVALID")
    );
}

fn run_attach_invalid(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let owners = case
        .get("input")
        .and_then(|input| input.get("owners"))
        .and_then(Value::as_array)
        .expect("owners");
    for owner in owners {
        let owner = owner.as_str().expect("owner");
        assert_eq!(
            attach(&store, owner).expect_err("invalid"),
            StorageError::OptionsInvalid
        );
    }
    assert_eq!(
        expected.get("code").and_then(Value::as_str),
        Some("RUNTIME_OPTIONS_INVALID")
    );
}

fn run_reopen(case: &Value, expected: &Value) {
    let path = temp_database(text(case, "id"));
    let input = case.get("input").expect("input");
    let (first_id, first_value, second_id, second_value) = probe_pair(input);
    {
        let store = SqliteStore::open(&path).expect("store");
        let handle = attach(&store, OWNER).expect("attach");
        commit_two_probes(&handle, first_id, first_value, second_id, second_value).expect("commit");
    }
    {
        let store = SqliteStore::open(&path).expect("reopen");
        assert_eq!(
            read_probe(&store, OWNER, first_id).as_deref(),
            Some(text(expected, "firstValue").as_bytes())
        );
        assert_eq!(
            read_probe(&store, OWNER, second_id).as_deref(),
            Some(text(expected, "secondValue").as_bytes())
        );
    }
    remove_store(&path);
}

fn run_cross_owner(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let input = case.get("input").expect("input");
    let (first_id, first_value, second_id, second_value) = probe_pair(input);
    let handle = attach(&store, OWNER).expect("attach");
    commit_two_probes(&handle, first_id, first_value, second_id, second_value).expect("commit");
    assert_eq!(read_probe(&store, OTHER_OWNER, first_id), None);
    assert_eq!(read_probe(&store, OTHER_OWNER, second_id), None);
    assert_eq!(
        expected.get("firstPresent").and_then(Value::as_bool),
        Some(false)
    );
    assert_eq!(
        expected.get("secondPresent").and_then(Value::as_bool),
        Some(false)
    );
}

fn source_scan(expected: &Value) {
    assert!(
        !COMMAND_NAMES
            .iter()
            .any(|name| name.contains("storage_txn") || name.contains("attach_write"))
    );
    assert!(
        !CAPABILITY_COMMANDS
            .iter()
            .any(|(name, _)| name.contains("storage-txn"))
    );
    let needles = expected
        .get("needles")
        .and_then(Value::as_array)
        .expect("needles");
    for needle in needles {
        let needle = needle.as_str().expect("needle");
        for source in [
            HOST_CONTRACT,
            HOST_TAURI,
            HOST_ADAPTER,
            HOST_BRIDGE,
            HOST_LIB,
        ] {
            assert!(
                !source.contains(needle),
                "{needle} must not appear in JS or host command surface"
            );
        }
    }
}
