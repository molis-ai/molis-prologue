use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES};
use prologue_storage::{
    item04::{attach, ITEM04_STORAGE_NAMESPACE, ITEM04_STORAGE_STEP_ID},
    lease::{acquire, LeaseClock},
    schema::{apply, SchemaApply},
    sqlite::MutationClock,
    transaction::attach as attach_handle,
    SqliteStore, StorageError,
};
use serde_json::Value;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-04/item04-storage-attach-v1.json");
const HOST_CONTRACT: &str = include_str!("../../../packages/sdk/src/host/contract.ts");
const HOST_TAURI: &str = include_str!("../../../packages/sdk/src/host/tauri.ts");
const HOST_ADAPTER: &str = include_str!("../../../packages/sdk/src/host/tauri/adapter.ts");
const HOST_BRIDGE: &str = include_str!("../../../packages/sdk/src/host/tauri/bridge.ts");
const HOST_LIB: &str = include_str!("../../prologue-host-tauri/src/lib.rs");
const SQLITE_SRC: &str = include_str!("../src/sqlite.rs");
const ITEM04_SRC: &str = include_str!("../src/item04.rs");

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_OWNER: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const FINGERPRINT: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn temp_database(label: &str) -> PathBuf {
    let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!(
        "prologue-item04-121-{label}-{}-{sequence}.sqlite3",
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
        Some("FX-ITEM-04-121")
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

fn mutation_clock() -> MutationClock<'static> {
    MutationClock {
        wall_time_ms: 1002,
        monotonic_ms: 1001,
        fingerprint: "clock:test",
    }
}

fn lease_clock() -> LeaseClock<'static> {
    LeaseClock {
        wall_time_ms: 1001,
        monotonic_ms: 1000,
        fingerprint: "clock:test",
    }
}

fn apply_step(store: &SqliteStore, owner: &str, step_id: &str, idempotency_key: &str) {
    let lease = acquire(
        store,
        owner,
        "runtime-schema",
        "item04-attach-test",
        1000,
        lease_clock(),
    )
    .expect("lease");
    let steps = vec![step_id.to_owned()];
    apply(
        store,
        SchemaApply {
            owner_digest: owner,
            namespace: ITEM04_STORAGE_NAMESPACE,
            current_version: 0,
            target_version: 1,
            step_ids: &steps,
            lease_key: "runtime-schema",
            lease_fence: lease.fence,
            idempotency_key,
            fingerprint: FINGERPRINT,
            clock: mutation_clock(),
        },
    )
    .expect("apply");
}

fn debug_is_opaque(store: &SqliteStore) {
    apply_step(store, OWNER, ITEM04_STORAGE_STEP_ID, "item04-storage-v1");
    let handle = attach_handle(store, OWNER).expect("handle");
    let attached = attach(store, &handle).expect("attach");
    let rendered = format!("{attached:?}");
    assert_eq!(rendered, "Item04Storage { .. }");
    assert!(!rendered.contains("sqlite"));
    assert!(!rendered.contains(OWNER));
    assert!(!rendered.contains('/'));
}

fn expected_code(expected: &Value) -> &str {
    expected.get("code").and_then(Value::as_str).expect("code")
}

fn deny_list(expected: &Value) -> Vec<&str> {
    expected
        .get("deny")
        .and_then(Value::as_array)
        .expect("deny")
        .iter()
        .map(|row| row.as_str().expect("deny str"))
        .collect()
}

#[test]
fn fx_item_04_121_item04_storage_attach() {
    let root = fixture();
    let cases = root.get("cases").and_then(Value::as_array).expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "attach-ok",
            "attach-without-schema",
            "attach-wrong-step",
            "reopen",
            "cross-owner",
            "js-no-command",
            "no-session-table",
        ]
    );

    for case in cases {
        let id = text(case, "id");
        let operation = text(case, "operation");
        let expected = case.get("expected").expect("expected");
        match operation {
            "attach-ok" => run_attach_ok(expected),
            "attach-without-schema" => run_attach_without_schema(expected),
            "attach-wrong-step" => run_attach_wrong_step(case, expected),
            "reopen" => run_reopen(expected),
            "cross-owner" => run_cross_owner(expected),
            "source-scan" => source_scan(expected),
            "source-scan-sql" => source_scan_sql(expected),
            other => panic!("unknown operation {other} in {id}"),
        }
    }
}

fn run_attach_ok(expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    debug_is_opaque(&store);
    let store = SqliteStore::open_in_memory().expect("fresh");
    apply_step(&store, OWNER, ITEM04_STORAGE_STEP_ID, "item04-storage-v1");
    let handle = attach_handle(&store, OWNER).expect("handle");
    let attached = attach(&store, &handle).expect("attach");
    assert_eq!(attached.namespace(), text(expected, "namespace"));
    assert_eq!(attached.step_id(), text(expected, "stepId"));
    assert_eq!(
        attached.schema_version().expect("version"),
        expected
            .get("schemaVersion")
            .and_then(Value::as_u64)
            .expect("schemaVersion") as u32
    );
    assert_eq!(attached.owner_digest(), OWNER);
}

fn run_attach_without_schema(expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let handle = attach_handle(&store, OWNER).expect("handle");
    let error = attach(&store, &handle).expect_err("denied");
    assert_eq!(error, StorageError::OptionsInvalid);
    assert_eq!(error.to_string(), expected_code(expected));
}

fn run_attach_wrong_step(case: &Value, expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    let step_id = text(case.get("input").expect("input"), "stepId");
    apply_step(&store, OWNER, step_id, "item04-storage-other");
    let handle = attach_handle(&store, OWNER).expect("handle");
    let error = attach(&store, &handle).expect_err("denied");
    assert_eq!(error, StorageError::OptionsInvalid);
    assert_eq!(error.to_string(), expected_code(expected));
}

fn run_reopen(expected: &Value) {
    let path = temp_database("reopen");
    let store = SqliteStore::open(&path).expect("store");
    apply_step(&store, OWNER, ITEM04_STORAGE_STEP_ID, "item04-storage-v1");
    drop(store);
    let store = SqliteStore::open(&path).expect("reopen");
    let handle = attach_handle(&store, OWNER).expect("handle");
    let attached = attach(&store, &handle).expect("attach");
    assert_eq!(attached.namespace(), text(expected, "namespace"));
    assert_eq!(attached.step_id(), text(expected, "stepId"));
    assert_eq!(
        attached.schema_version().expect("version"),
        expected
            .get("schemaVersion")
            .and_then(Value::as_u64)
            .expect("schemaVersion") as u32
    );
    drop(store);
    remove_store(&path);
}

fn run_cross_owner(expected: &Value) {
    let store = SqliteStore::open_in_memory().expect("store");
    apply_step(&store, OWNER, ITEM04_STORAGE_STEP_ID, "item04-storage-v1");
    let handle = attach_handle(&store, OTHER_OWNER).expect("handle");
    let error = attach(&store, &handle).expect_err("denied");
    assert_eq!(error, StorageError::OptionsInvalid);
    assert_eq!(error.to_string(), expected_code(expected));
    let owner_handle = attach_handle(&store, OWNER).expect("owner handle");
    attach(&store, &owner_handle).expect("owner attach");
}

fn source_scan(expected: &Value) {
    assert_eq!(COMMAND_NAMES.len(), 49);
    assert_eq!(CAPABILITY_COMMANDS.len(), 16);
    for token in deny_list(expected) {
        assert!(
            !HOST_CONTRACT.contains(token),
            "host contract leaked {token}"
        );
        assert!(!HOST_TAURI.contains(token), "host tauri leaked {token}");
        assert!(!HOST_ADAPTER.contains(token), "host adapter leaked {token}");
        assert!(!HOST_BRIDGE.contains(token), "host bridge leaked {token}");
        assert!(!HOST_LIB.contains(token), "host lib leaked {token}");
        assert!(
            !COMMAND_NAMES.iter().any(|name| name.contains(token)),
            "command name leaked {token}"
        );
    }
}

fn source_scan_sql(expected: &Value) {
    for token in deny_list(expected) {
        assert!(!SQLITE_SRC.contains(token), "sqlite schema leaked {token}");
        assert!(!ITEM04_SRC.contains(token), "item04 source leaked {token}");
    }
    assert!(ITEM04_SRC.contains("item04-storage-v1"));
    assert!(!ITEM04_SRC.contains("commitMany"));
}
