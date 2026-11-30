//! Native 命令层 + 本机 TCP：无认证 MCP 出网、元数据、UTF-8、取消、DELETE。
//! 不读钥匙串、不写凭据。Channel 观察走 MockRuntime 的 interceptor。

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use prologue_host_contract::ModelNetworkResponseInfo;
use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

const FRAME_CHANNEL: u32 = 1;

type ChannelLog = Arc<Mutex<Vec<(u32, String)>>>;

fn harness() -> (tauri::App<tauri::test::MockRuntime>, ChannelLog) {
    let commands = [
        "handshake",
        "network_allow",
        "model_network_prepare",
        "model_network_execute",
        "model_network_cancel",
        "model_network_inspect",
    ];
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier =
        format!("prologue.mcp.http.test.{}", uuid::Uuid::new_v4().as_u128());
    let mut allowed = std::collections::BTreeMap::new();
    for command in commands {
        allowed.insert(
            format!("plugin:prologue-host-tauri|{command}"),
            vec![tauri::utils::acl::resolved::ResolvedCommand {
                windows: vec![glob::Pattern::new("*").unwrap()],
                webviews: vec![glob::Pattern::new("*").unwrap()],
                ..Default::default()
            }],
        );
    }
    *context.runtime_authority_mut() = tauri::ipc::RuntimeAuthority::new(
        Default::default(),
        tauri::utils::acl::resolved::Resolved {
            allowed_commands: allowed,
            ..Default::default()
        },
    );
    let events: ChannelLog = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let app = mock_builder()
        .channel_interceptor(move |_, callback, _, body| {
            let text = match body {
                tauri::ipc::InvokeResponseBody::Json(text) => text.clone(),
                tauri::ipc::InvokeResponseBody::Raw(bytes) => {
                    String::from_utf8_lossy(bytes).into_owned()
                }
            };
            sink.lock().expect("events").push((callback.0, text));
            true
        })
        .plugin(prologue_host_tauri::testing::init())
        .build(context)
        .expect("build mock app");
    (app, events)
}

fn invoke(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    command: &str,
    payload: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    tauri::test::get_ipc_response(
        window,
        tauri::webview::InvokeRequest {
            cmd: format!("plugin:prologue-host-tauri|{command}"),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(payload),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .map(|body| match body {
        tauri::ipc::InvokeResponseBody::Json(text) => {
            serde_json::from_str(&text).unwrap_or(json!(null))
        }
        tauri::ipc::InvokeResponseBody::Raw(bytes) => json!(bytes),
    })
}

fn window(
    app: &tauri::App<tauri::test::MockRuntime>,
) -> tauri::WebviewWindow<tauri::test::MockRuntime> {
    WebviewWindowBuilder::new(app, "main", Default::default())
        .build()
        .expect("window")
}

fn ready(window: &tauri::WebviewWindow<tauri::test::MockRuntime>) {
    invoke(
        window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    invoke(
        window,
        "network_allow",
        json!({ "model": true, "web": true, "mcp": true, "loopback": true }),
    )
    .expect("allow");
}

#[derive(Clone, Debug)]
struct SeenRequest {
    method: String,
    _path: String,
    authorization: Option<String>,
}

fn read_request(stream: &mut TcpStream) -> Option<(SeenRequest, Vec<u8>)> {
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    let mut buf = Vec::new();
    loop {
        let mut tmp = [0u8; 1024];
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&tmp[..n]),
            Err(error)
                if error.kind() == std::io::ErrorKind::WouldBlock
                    || error.kind() == std::io::ErrorKind::TimedOut =>
            {
                break;
            }
            Err(_) => return None,
        }
        if let Some(at) = find_header_end(&buf) {
            let head = String::from_utf8_lossy(&buf[..at]);
            let mut lines = head.split("\r\n");
            let start = lines.next().unwrap_or("");
            let mut parts = start.split_whitespace();
            let method = parts.next().unwrap_or("").to_string();
            let path = parts.next().unwrap_or("").to_string();
            let mut headers = HashMap::new();
            for line in lines {
                if let Some((name, value)) = line.split_once(':') {
                    headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
                }
            }
            let length = headers
                .get("content-length")
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(0);
            while buf.len() < at + length {
                let mut more = [0u8; 1024];
                match stream.read(&mut more) {
                    Ok(0) => break,
                    Ok(n) => buf.extend_from_slice(&more[..n]),
                    Err(_) => break,
                }
            }
            let body = buf.get(at..at + length).unwrap_or(&[]).to_vec();
            return Some((
                SeenRequest {
                    method,
                    _path: path,
                    authorization: headers.get("authorization").cloned(),
                },
                body,
            ));
        }
        if buf.len() > 64 * 1024 {
            break;
        }
    }
    None
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4)
        .position(|window| window == b"\r\n\r\n")
        .map(|at| at + 4)
}

fn start_loopback(
    handler: impl Fn(&SeenRequest, &mut TcpStream) + Send + Sync + 'static,
) -> (u16, Arc<Mutex<Vec<SeenRequest>>>, Arc<AtomicBool>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let stop = Arc::new(AtomicBool::new(false));
    let seen_thread = seen.clone();
    let stop_thread = stop.clone();
    let handler = Arc::new(handler);
    listener.set_nonblocking(true).ok();
    thread::spawn(move || {
        while !stop_thread.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false).ok();
                    if let Some((request, _body)) = read_request(&mut stream) {
                        seen_thread.lock().expect("seen").push(request.clone());
                        handler(&request, &mut stream);
                    }
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(_) => break,
            }
        }
    });
    (port, seen, stop)
}

fn write_http(stream: &mut TcpStream, status: u16, headers: &[(&str, &str)], body: &[u8]) {
    let reason = if status == 200 { "OK" } else { "ERR" };
    let mut head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Length: {}\r\n",
        body.len()
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).ok();
    stream.write_all(body).ok();
    stream.flush().ok();
}

fn event_values(events: &ChannelLog) -> Vec<serde_json::Value> {
    events
        .lock()
        .expect("events")
        .iter()
        .filter(|(id, _)| *id == FRAME_CHANNEL)
        .map(|(_, text)| serde_json::from_str(text).unwrap_or(json!(null)))
        .collect()
}

fn frames_of(events: &ChannelLog) -> String {
    event_values(events)
        .iter()
        .filter(|value| value.get("type").and_then(|kind| kind.as_str()) == Some("chunk"))
        .filter_map(|value| value.get("text")?.as_str().map(str::to_string))
        .collect()
}

fn meta_of(events: &ChannelLog) -> Vec<ModelNetworkResponseInfo> {
    event_values(events)
        .iter()
        .filter(|value| value.get("type").and_then(|kind| kind.as_str()) == Some("response"))
        .filter_map(|value| serde_json::from_value(value.get("info")?.clone()).ok())
        .collect()
}

fn finished_of(events: &ChannelLog) -> Vec<String> {
    event_values(events)
        .iter()
        .filter(|value| value.get("type").and_then(|kind| kind.as_str()) == Some("finished"))
        .filter_map(|value| value.get("outcome")?.as_str().map(str::to_string))
        .collect()
}

fn event_types(events: &ChannelLog) -> Vec<String> {
    event_values(events)
        .iter()
        .filter_map(|value| value.get("type")?.as_str().map(str::to_string))
        .collect()
}

fn prepare_mcp(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    port: u16,
    method: &str,
) -> String {
    let raw = invoke(
        window,
        "model_network_prepare",
        json!({
            "channel": "mcp",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": [],
            "timeoutMs": 3000,
            "authScheme": "none",
            "extraHeaders": { "accept": "application/json, text/event-stream" },
            "method": method
        }),
    )
    .expect("prepare");
    raw["id"].as_str().expect("id").to_string()
}

fn execute_network(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    id: &str,
    with_response: bool,
) -> Result<serde_json::Value, serde_json::Value> {
    invoke(
        window,
        "model_network_execute",
        json!({
            "handle": { "id": id },
            "onFrame": format!("__CHANNEL__:{FRAME_CHANNEL}"),
            "withResponse": with_response
        }),
    )
}

fn execute_mcp(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    id: &str,
) -> Result<serde_json::Value, serde_json::Value> {
    execute_network(window, id, true)
}

#[test]
fn unauthenticated_mcp_roundtrip_does_not_read_keychain() {
    let (port, seen, stop) = start_loopback(|_request, stream| {
        write_http(
            stream,
            200,
            &[("Content-Type", "application/json")],
            b"{\"ok\":true}",
        );
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    let outcome = execute_mcp(&window, &id).expect("execute");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "completed");
    assert_eq!(frames_of(&events), "{\"ok\":true}");
    assert_eq!(finished_of(&events), vec!["completed".to_string()]);
    let requests = seen.lock().expect("seen");
    assert!(requests.iter().all(|one| one.authorization.is_none()));
    assert!(requests.iter().any(|one| one.method == "POST"));
}

#[test]
fn response_metadata_arrives_before_body() {
    let (port, _seen, stop) = start_loopback(|_request, stream| {
        let body = b"hello-body";
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nMcp-Session-Id: sess-native\r\nContent-Length: {}\r\n\r\n",
            body.len()
        );
        stream.write_all(head.as_bytes()).ok();
        stream.flush().ok();
        thread::sleep(Duration::from_millis(40));
        stream.write_all(body).ok();
        stream.flush().ok();
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    execute_mcp(&window, &id).expect("execute");
    stop.store(true, Ordering::SeqCst);
    let types = event_types(&events);
    assert!(!types.is_empty());
    assert_eq!(types[0], "response");
    let response_at = types.iter().position(|kind| kind == "response").unwrap();
    let chunk_at = types.iter().position(|kind| kind == "chunk").unwrap();
    let finished_at = types.iter().position(|kind| kind == "finished").unwrap();
    assert!(response_at < chunk_at);
    assert!(chunk_at < finished_at);
    assert_eq!(types.last().map(String::as_str), Some("finished"));
    assert_eq!(finished_of(&events), vec!["completed".to_string()]);
    let info = meta_of(&events);
    assert_eq!(info[0].status, 200);
    assert_eq!(info[0].mcp_session_id.as_deref(), Some("sess-native"));
    assert_eq!(frames_of(&events), "hello-body");
}

#[test]
fn utf8_split_across_chunks_is_the_same_text() {
    let payload = "你好世界".as_bytes().to_vec();
    let (port, _seen, stop) = start_loopback(move |_request, stream| {
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n\r\n",
            payload.len()
        );
        stream.write_all(head.as_bytes()).ok();
        stream.write_all(&payload[..2]).ok();
        stream.flush().ok();
        thread::sleep(Duration::from_millis(30));
        stream.write_all(&payload[2..]).ok();
        stream.flush().ok();
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    execute_mcp(&window, &id).expect("execute");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(frames_of(&events), "你好世界");
    assert_eq!(finished_of(&events), vec!["completed".to_string()]);
}

#[test]
fn duplicate_execute_dispatches_once() {
    let (port, seen, stop) = start_loopback(|_request, stream| {
        write_http(stream, 200, &[("Content-Type", "text/plain")], b"once");
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    execute_mcp(&window, &id).expect("first");
    let second = execute_mcp(&window, &id);
    stop.store(true, Ordering::SeqCst);
    let error = second.expect_err("spent");
    assert_eq!(error["code"], "CREDENTIAL_USE_TOKEN_SPENT");
    assert_eq!(seen.lock().expect("s").len(), 1);
    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["status"], "completed");
}

#[test]
fn cancel_before_execute_is_zero_outbound() {
    let (port, seen, stop) = start_loopback(|_request, stream| {
        write_http(stream, 200, &[("Content-Type", "text/plain")], b"nope");
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    invoke(
        &window,
        "model_network_cancel",
        json!({ "handle": { "id": id } }),
    )
    .expect("cancel");
    let outcome = execute_mcp(&window, &id).expect("execute");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "cancelled");
    assert_eq!(seen.lock().expect("s").len(), 0);
    assert_eq!(frames_of(&events), "");
    assert_eq!(finished_of(&events), vec!["cancelled".to_string()]);
    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["status"], "cancelled");
    assert_eq!(inspected["dispatched"], false);
}

#[test]
fn cancel_during_execute_drops_late_frames() {
    let started = Arc::new(Mutex::new(false));
    let started_flag = started.clone();
    let (port, _seen, stop) = start_loopback(move |_request, stream| {
        let body = b"earlyLATE";
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\n\r\n",
            body.len()
        );
        stream.write_all(head.as_bytes()).ok();
        stream.write_all(&body[..5]).ok();
        stream.flush().ok();
        *started_flag.lock().expect("s") = true;
        thread::sleep(Duration::from_millis(200));
        stream.write_all(&body[5..]).ok();
        stream.flush().ok();
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    let window2 = window.clone();
    let id2 = id.clone();
    thread::spawn(move || {
        for _ in 0..40 {
            if *started.lock().expect("s") {
                break;
            }
            thread::sleep(Duration::from_millis(10));
        }
        let _ = invoke(
            &window2,
            "model_network_cancel",
            json!({ "handle": { "id": id2 } }),
        );
    });
    let outcome = execute_mcp(&window, &id).expect("execute");
    thread::sleep(Duration::from_millis(250));
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "cancelled");
    assert!(!frames_of(&events).contains("LATE"));
    assert_eq!(finished_of(&events), vec!["cancelled".to_string()]);
    assert_ne!(finished_of(&events), vec!["completed".to_string()]);
    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["status"], "cancelled");
}

#[test]
fn healthy_follow_up_request_still_works() {
    let (port, _seen, stop) = start_loopback(|_request, stream| {
        write_http(stream, 200, &[("Content-Type", "text/plain")], b"ok");
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    let first = prepare_mcp(&window, port, "POST");
    execute_mcp(&window, &first).expect("first");
    let second = prepare_mcp(&window, port, "POST");
    let outcome = execute_mcp(&window, &second).expect("second");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "completed");
}

#[test]
fn delete_is_mcp_only() {
    let (port, seen, stop) = start_loopback(|request, stream| {
        let status = if request.method == "DELETE" { 405 } else { 200 };
        write_http(stream, status, &[("Content-Type", "text/plain")], b"");
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let denied = invoke(
        &window,
        "model_network_prepare",
        json!({
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": [],
            "timeoutMs": 1000,
            "authScheme": "none",
            "extraHeaders": {},
            "method": "DELETE"
        }),
    )
    .expect_err("model delete");
    assert_eq!(denied["code"], "MODEL_NETWORK_FAILED");
    assert_eq!(seen.lock().expect("s").len(), 0);

    let none_model = invoke(
        &window,
        "model_network_prepare",
        json!({
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": [],
            "timeoutMs": 1000,
            "authScheme": "none",
            "extraHeaders": {},
            "method": "POST",
            "credentialRef": { "kind": "credential", "id": "cred-fabricated", "revision": 1 }
        }),
    )
    .expect_err("model none");
    assert_eq!(none_model["code"], "MODEL_NETWORK_FAILED");
    assert_eq!(seen.lock().expect("s").len(), 0);

    let id = prepare_mcp(&window, port, "DELETE");
    let outcome = execute_mcp(&window, &id).expect("delete");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "completed");
    assert_eq!(meta_of(&events).last().map(|one| one.status), Some(405));
    assert_eq!(finished_of(&events), vec!["completed".to_string()]);
    assert!(
        seen.lock()
            .expect("s")
            .iter()
            .any(|one| one.method == "DELETE")
    );
}

#[test]
fn oversized_mcp_session_header_finishes_inspect_not_running() {
    let session = "s".repeat(4097);
    let session_header = session.clone();
    let (port, _seen, stop) = start_loopback(move |_request, stream| {
        write_http(
            stream,
            200,
            &[
                ("Content-Type", "application/json"),
                ("Mcp-Session-Id", &session_header),
            ],
            b"{}",
        );
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    let error = execute_mcp(&window, &id).expect_err("oversized session");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(error["code"], "MODEL_NETWORK_FAILED");
    assert!(!error.to_string().contains(&session));
    assert!(finished_of(&events).is_empty());
    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["status"], "failed");
    assert_ne!(inspected["status"], "running");
    assert_eq!(inspected["dispatched"], true);
}

#[test]
fn unrequested_metadata_is_not_emitted() {
    let (port, _seen, stop) = start_loopback(|_request, stream| {
        write_http(
            stream,
            200,
            &[
                ("Content-Type", "text/plain"),
                ("Mcp-Session-Id", "sess-hidden"),
            ],
            b"plain-body",
        );
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    let outcome = execute_network(&window, &id, false).expect("execute");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(outcome, "completed");
    assert!(meta_of(&events).is_empty());
    assert_eq!(frames_of(&events), "plain-body");
    assert_eq!(finished_of(&events), vec!["completed".to_string()]);
    assert_eq!(
        event_types(&events).first().map(String::as_str),
        Some("chunk")
    );
}

#[test]
fn non_2xx_without_response_callback_is_http_error() {
    let (port, _seen, stop) = start_loopback(|_request, stream| {
        write_http(stream, 404, &[("Content-Type", "text/plain")], b"missing");
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    let id = prepare_mcp(&window, port, "POST");
    let error = execute_network(&window, &id, false).expect_err("http error");
    stop.store(true, Ordering::SeqCst);
    assert_eq!(error["code"], "MODEL_HTTP_ERROR");
    assert!(finished_of(&events).is_empty());
    assert_eq!(frames_of(&events), "");
}

#[test]
fn sys16_native_dispatch_refuses_private_dns_and_redirects() {
    let (port, seen, stop) = start_loopback(|_, stream| {
        write_http(
            stream,
            302,
            &[("Location", "https://[::ffff:169.254.169.254]/")],
            b"",
        );
    });
    let (app, _) = harness();
    let window = window(&app);
    ready(&window);
    invoke(
        &window,
        "network_allow",
        json!({"model":false,"web":false,"mcp":true,"loopback":false}),
    )
    .unwrap();
    for endpoint in [
        "https://[fd00::1]",
        "https://[fe80::1]",
        "https://[::ffff:10.0.0.1]",
        "https://[::ffff:127.0.0.1]",
    ] {
        assert_eq!(invoke(&window, "model_network_prepare", json!({"channel":"mcp","endpoint":endpoint,"body":[],"timeoutMs":3000,"authScheme":"none","extraHeaders":{}})).unwrap_err()["code"], "NETWORK_TARGET_DENIED");
    }
    // The trailing dot is a DNS name, not an IP or a localhost-name shortcut.
    let handle = invoke(&window, "model_network_prepare", json!({"channel":"mcp","endpoint":format!("https://localhost.:{port}/"),"body":[],"timeoutMs":3000,"authScheme":"none","extraHeaders":{}})).unwrap();
    assert_eq!(
        execute_mcp(&window, handle["id"].as_str().unwrap()).unwrap_err()["code"],
        "NETWORK_TARGET_DENIED"
    );
    let inspected = invoke(&window, "model_network_inspect", json!({"handle":handle})).unwrap();
    assert_eq!(inspected["dispatched"], false);
    assert_eq!(seen.lock().unwrap().len(), 0);
    invoke(
        &window,
        "network_allow",
        json!({"model":false,"web":false,"mcp":true,"loopback":true}),
    )
    .unwrap();
    let id = prepare_mcp(&window, port, "POST");
    assert_eq!(
        execute_mcp(&window, &id).unwrap_err()["code"],
        "NETWORK_TARGET_DENIED"
    );
    assert_eq!(seen.lock().unwrap().len(), 1);
    stop.store(true, Ordering::SeqCst);
}

/// 网页通道不吃 Runtime 级回环开关（113-7 R4-01）：在命令层守住，`allows` / `for_channel` 之后怎么改写都不能
/// 让 `model_network_prepare` 的 `web` 通道到回环；同一个回环端点走 `mcp` 通道照旧能准备。
#[test]
fn web_channel_prepare_to_loopback_is_refused_even_with_loopback_allowed() {
    let (port, seen, stop) = start_loopback(|_, stream| write_http(stream, 200, &[], b"reached"));
    let (app, _) = harness();
    let window = window(&app);
    ready(&window);
    for endpoint in [
        format!("http://127.0.0.1:{port}/"),
        format!("https://127.0.0.1:{port}/"),
        format!("http://localhost:{port}/"),
        format!("https://[::1]:{port}/"),
    ] {
        let refused = invoke(
            &window,
            "model_network_prepare",
            json!({"channel":"web","endpoint":endpoint,"body":[],"timeoutMs":3000,"authScheme":"none","extraHeaders":{},"method":"GET"}),
        )
        .unwrap_err();
        assert_eq!(refused["code"], "NETWORK_TARGET_DENIED", "{endpoint}");
    }
    assert!(!prepare_mcp(&window, port, "POST").is_empty());
    assert_eq!(seen.lock().unwrap().len(), 0);
    stop.store(true, Ordering::SeqCst);
}
