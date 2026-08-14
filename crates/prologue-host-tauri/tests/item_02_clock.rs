use serde_json::{Value, json};
use tauri::{
    WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-02/clock-port-v1.json");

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

fn invoke(
    webview: &tauri::WebviewWindow<MockRuntime>,
    command: &str,
    payload: Value,
) -> Result<Value, Value> {
    get_ipc_response(webview, request(command, payload))
        .map(|body| body.deserialize::<Value>().expect("json response"))
}

fn rust_row() -> Value {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("clock fixture json");
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("fixture cases");
    let rust_cases: Vec<&Value> = cases
        .iter()
        .filter(|row| row.get("target").and_then(Value::as_str) == Some("rust"))
        .collect();
    assert_eq!(rust_cases.len(), 1, "exactly one rust fixture row");
    rust_cases[0].clone()
}

fn handshake_request(input: &Value) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "clientHandshakeNonce": input["handshakeNonce"],
            "request": {
                "clientProtocol": {
                    "min": { "major": 1, "minor": 0 },
                    "max": { "major": 1, "minor": 0 }
                },
                "app": {
                    "appId": input["appId"],
                    "appVersion": input["appVersion"],
                    "dataCompatibilityVersion": input["dataCompatibilityVersion"]
                },
                "requiredCapabilities": [{
                    "id": input["requiredCapability"],
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn closed_reading(value: &Value) -> Option<(&Value, &Value, &str)> {
    let object = value.as_object()?;
    if object.len() != 3 {
        return None;
    }
    let wall = object.get("wallTimeMs")?;
    let monotonic = object.get("monotonicMs")?;
    if !wall.is_u64() || !monotonic.is_u64() {
        return None;
    }
    let fingerprint = object.get("clockFingerprint")?.as_str()?;
    if fingerprint.is_empty()
        || fingerprint.len() > 256
        || !fingerprint
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_alphanumeric())
        || !fingerprint
            .chars()
            .all(|item| item.is_ascii_alphanumeric() || matches!(item, '.' | '_' | ':' | '@' | '/' | '-'))
    {
        return None;
    }
    Some((wall, monotonic, fingerprint))
}

#[test]
fn rust_two_sample_via_init_for_test() {
    let row = rust_row();
    let input = row.get("input").expect("rust input");
    let expected = row.get("expected").expect("rust expected");
    let facts = expected.get("facts").expect("rust facts");
    assert_eq!(input.get("pluginEntry").and_then(Value::as_str), Some("init_for_test"));
    assert_eq!(facts.get("sampleCount").and_then(Value::as_u64), Some(2));
    assert_eq!(facts.get("sameFingerprint"), Some(&Value::Bool(true)));
    assert_eq!(facts.get("nonDecreasing"), Some(&Value::Bool(true)));
    assert_eq!(facts.get("closedReading"), Some(&Value::Bool(true)));
    assert_eq!(facts.get("productionKeychain"), Some(&Value::Bool(false)));

    let mut context = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|clock_sample_v1",
    ] {
        context
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(context)
        .expect("clock plugin test app");
    let webview = WebviewWindowBuilder::new(&app, "clock", Default::default())
        .build()
        .expect("clock webview");

    let handshake = invoke(
        &webview,
        "plugin:prologue-host|handshake_v1",
        handshake_request(input),
    )
    .expect("clock handshake");
    assert_eq!(
        handshake.get("status"),
        Some(&Value::String("ok".to_owned())),
        "unexpected handshake envelope: {handshake}",
    );

    let first = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("first clock sample");
    let second = invoke(
        &webview,
        "plugin:prologue-host|clock_sample_v1",
        json!({ "schemaVersion": 1, "payload": {} }),
    )
    .expect("second clock sample");
    assert_eq!(first.get("status"), Some(&Value::String("ok".to_owned())));
    assert_eq!(second.get("status"), Some(&Value::String("ok".to_owned())));

    let first_value = first.get("value").expect("first reading");
    let second_value = second.get("value").expect("second reading");
    let (first_wall, first_monotonic, first_fingerprint) =
        closed_reading(first_value).expect("closed first reading");
    let (second_wall, second_monotonic, second_fingerprint) =
        closed_reading(second_value).expect("closed second reading");
    assert_eq!(first_fingerprint, second_fingerprint);
    assert!(second_wall.as_u64() >= first_wall.as_u64());
    assert!(second_monotonic.as_u64() >= first_monotonic.as_u64());
    let _ = app;
}
