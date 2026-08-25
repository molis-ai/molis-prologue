use std::{
    fs,
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};

use prologue_storage::{SqliteStore, StorageError};
use serde_json::{Value, json};
use tauri::{
    Manager, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use plugin_under_test::HostState;

const APP_ID: &str = "com.prologue.schema-namespace";
const HANDSHAKE: &str = "plugin:prologue-host|handshake_v1";
const CLOCK: &str = "plugin:prologue-host|clock_sample_v1";
const LEASE: &str = "plugin:prologue-host|lease_acquire_v1";
const INSPECT: &str = "plugin:prologue-host|schema_inspect_v1";
const APPLY: &str = "plugin:prologue-host|schema_apply_v1";
static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

fn request(command: &str, payload: Value) -> InvokeRequest {
    InvokeRequest {
        cmd: command.to_owned(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().expect("local url"),
        body: InvokeBody::Json(payload),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    }
}

fn invoke(webview: &tauri::WebviewWindow<MockRuntime>, command: &str, payload: Value) -> Value {
    get_ipc_response(webview, request(command, payload))
        .expect("authorized IPC response")
        .deserialize::<Value>()
        .expect("JSON response")
}

fn envelope(payload: Value) -> Value {
    json!({"schemaVersion": 1, "payload": payload})
}

fn handshake_request() -> Value {
    envelope(json!({
        "clientHandshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "request": {
            "clientProtocol": {
                "min": {"major": 1, "minor": 0},
                "max": {"major": 1, "minor": 0}
            },
            "app": {
                "appId": APP_ID,
                "appVersion": "1.0.0",
                "dataCompatibilityVersion": 1
            },
            "requiredCapabilities": [
                {"id": "storage.lease@1", "minMajor": 1, "minMinor": 0, "required": true},
                {"id": "storage.schema-migration@1", "minMajor": 1, "minMinor": 0, "required": true}
            ],
            "optionalCapabilities": []
        }
    }))
}

fn error_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
}

fn total_changes(app: &tauri::App<MockRuntime>) -> i64 {
    app.state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .query_row("SELECT total_changes()", [], |row| row.get(0))
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("total changes")
}

fn schema_row_count(store: &SqliteStore, owner: &str, namespace: &str) -> i64 {
    store
        .immediate(|transaction| {
            transaction
                .query_row(
                    "SELECT COUNT(*) FROM schema_state WHERE owner_digest=?1 AND namespace=?2",
                    [owner, namespace],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)
        })
        .expect("schema row count")
}

fn temp_snapshot() -> PathBuf {
    std::env::temp_dir().join(format!(
        "prologue-schema-namespace-{}-{}.sqlite3",
        std::process::id(),
        TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed),
    ))
}

fn remove_store(path: &PathBuf) {
    let _ = fs::remove_file(path);
    let _ = fs::remove_file(format!("{}-wal", path.display()));
    let _ = fs::remove_file(format!("{}-shm", path.display()));
}

fn persist_schema_snapshot(app: &tauri::App<MockRuntime>, path: &PathBuf) {
    app.state::<HostState>()
        .store
        .immediate(|transaction| {
            transaction
                .execute(
                    "ATTACH DATABASE ?1 AS reopened",
                    [path.to_string_lossy().as_ref()],
                )
                .map_err(|_| StorageError::Unavailable)?;
            transaction
                .execute_batch(
                    "CREATE TABLE reopened.schema_state (
               owner_digest TEXT NOT NULL,
               namespace TEXT NOT NULL,
               current_version INTEGER NOT NULL,
               integrity_digest TEXT NOT NULL,
               PRIMARY KEY (owner_digest, namespace)
             );
             CREATE TABLE reopened.schema_steps (
               owner_digest TEXT NOT NULL,
               namespace TEXT NOT NULL,
               step_id TEXT NOT NULL,
               state TEXT NOT NULL,
               digest TEXT NOT NULL,
               PRIMARY KEY (owner_digest, namespace, step_id)
             );
             CREATE TABLE reopened.schema_idempotency (
               owner_digest TEXT NOT NULL,
               namespace TEXT NOT NULL,
               idempotency_key TEXT NOT NULL,
               fingerprint TEXT NOT NULL,
               receipt_json TEXT NOT NULL,
               PRIMARY KEY (owner_digest, namespace, idempotency_key)
             );
             INSERT INTO reopened.schema_state SELECT * FROM main.schema_state;
             INSERT INTO reopened.schema_steps SELECT * FROM main.schema_steps;
             INSERT INTO reopened.schema_idempotency SELECT * FROM main.schema_idempotency;",
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(())
        })
        .expect("persist schema snapshot");
}

#[test]
fn direct_ipc_fences_schema_namespace_before_clock_lease_or_storage_effect() {
    let mut context = mock_context(noop_assets());
    for command in [HANDSHAKE, CLOCK, LEASE, INSPECT, APPLY] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("schema namespace app");
    let webview = WebviewWindowBuilder::new(&app, "schema-namespace", Default::default())
        .build()
        .expect("schema namespace webview");

    let handshake = invoke(&webview, HANDSHAKE, handshake_request());
    let owner_subject = handshake
        .pointer("/value/identityProof/ownerSubjectId")
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("attested owner subject: {handshake}"));
    let owner = json!({"appId": APP_ID, "ownerSubjectId": owner_subject});
    let owner_digest = plugin_under_test::test_owner_digest(APP_ID, owner_subject);

    let initial = invoke(
        &webview,
        INSPECT,
        envelope(json!({
            "owner": owner,
            "namespace": owner_digest
        })),
    );
    assert_eq!(initial.pointer("/value/currentVersion"), Some(&json!(0)));

    let sampled = invoke(&webview, CLOCK, envelope(json!({})));
    let clock = sampled.get("value").expect("clock").clone();
    let lease = invoke(
        &webview,
        LEASE,
        envelope(json!({
            "owner": owner,
            "key": "runtime-schema",
            "holder": "schema-namespace-test",
            "ttlMs": 10_000,
            "clock": clock
        })),
    );
    let fence = lease
        .pointer("/value/fence")
        .and_then(Value::as_str)
        .expect("lease fence");
    let before_denials = total_changes(&app);

    for foreign_namespace in ["arbitrary-safe-namespace", "item04-storage"] {
        let inspect = invoke(
            &webview,
            INSPECT,
            envelope(json!({
                "owner": owner,
                "namespace": foreign_namespace
            })),
        );
        assert_eq!(error_code(&inspect), Some("RUNTIME_OPTIONS_INVALID"));
        let serialized = inspect.to_string();
        assert!(!serialized.contains(foreign_namespace));
        assert!(!serialized.contains(owner_subject));

        let apply = invoke(
            &webview,
            APPLY,
            envelope(json!({
                "owner": owner,
                "namespace": foreign_namespace,
                "currentVersion": 0,
                "targetVersion": 1,
                "stepIds": ["runtime-schema.compat-epoch:0-1"],
                "leaseFence": "999999",
                "idempotencyKey": "foreign-schema-marker",
                "clock": {
                    "wallTimeMs": 0,
                    "monotonicMs": 0,
                    "clockFingerprint": "clock:must-not-be-read"
                }
            })),
        );
        assert_eq!(error_code(&apply), Some("RUNTIME_OPTIONS_INVALID"));
        let serialized = apply.to_string();
        assert!(!serialized.contains(foreign_namespace));
        assert!(!serialized.contains(owner_subject));
    }
    assert_eq!(total_changes(&app), before_denials);
    for namespace in ["arbitrary-safe-namespace", "item04-storage"] {
        assert_eq!(
            schema_row_count(&app.state::<HostState>().store, &owner_digest, namespace),
            0
        );
    }

    let applied = invoke(
        &webview,
        APPLY,
        envelope(json!({
            "owner": owner,
            "namespace": owner_digest,
            "currentVersion": 0,
            "targetVersion": 1,
            "stepIds": ["runtime-schema.compat-epoch:0-1"],
            "leaseFence": fence,
            "idempotencyKey": "canonical-schema-migration",
            "clock": clock
        })),
    );
    assert_eq!(applied.pointer("/value/currentVersion"), Some(&json!(1)));
    assert_eq!(applied.pointer("/value/targetVersion"), Some(&json!(1)));
    assert_eq!(
        applied.pointer("/value/stepReceipts/0/state"),
        Some(&json!("verified"))
    );
    let canonical = invoke(
        &webview,
        INSPECT,
        envelope(json!({
            "owner": owner,
            "namespace": owner_digest
        })),
    );
    assert_eq!(canonical.pointer("/value/currentVersion"), Some(&json!(1)));

    let path = temp_snapshot();
    persist_schema_snapshot(&app, &path);
    let reopened = SqliteStore::open(&path).expect("reopen durable schema snapshot");
    assert_eq!(schema_row_count(&reopened, &owner_digest, &owner_digest), 1);
    assert_eq!(
        schema_row_count(&reopened, &owner_digest, "arbitrary-safe-namespace"),
        0
    );
    assert_eq!(
        schema_row_count(&reopened, &owner_digest, "item04-storage"),
        0
    );
    drop(reopened);
    remove_store(&path);
}
