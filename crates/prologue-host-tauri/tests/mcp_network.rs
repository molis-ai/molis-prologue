//! Native 命令层 + 本机 TCP：无认证出网（MCP、钩子、回环上的本机模型）、元数据、UTF-8、取消、DELETE、
//! 重试字段、拒绝归类、连接 / 空闲计时、改图下载。不读钥匙串、不写凭据。Channel 观察走 MockRuntime 的 interceptor。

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
        "intake_hold",
        "intake_destroy",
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
        json!({ "model": true, "web": true, "mcp": true, "hook": false, "loopback": true }),
    )
    .expect("allow");
}

#[derive(Clone, Debug)]
struct SeenRequest {
    method: String,
    path: String,
    body: Vec<u8>,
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
                    path,
                    body: Vec::new(),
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
                    if let Some((mut request, body)) = read_request(&mut stream) {
                        request.body = body;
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
        json!({ "request": {
            "channel": "mcp",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": "",
            "timeoutMs": 3000,
            "authScheme": "none",
            "extraHeaders": { "accept": "application/json, text/event-stream" },
            "method": method
        } }),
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
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": "",
            "timeoutMs": 1000,
            "authScheme": "none",
            "extraHeaders": {},
            "method": "DELETE"
        } }),
    )
    .expect_err("model delete");
    assert_eq!(denied["code"], "MODEL_NETWORK_FAILED");
    assert_eq!(seen.lock().expect("s").len(), 0);

    let none_model = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": "",
            "timeoutMs": 1000,
            "authScheme": "none",
            "extraHeaders": {},
            "method": "POST",
            "credentialRef": { "kind": "credential", "id": "cred-fabricated", "revision": 1 }
        } }),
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
        json!({"model":false,"web":false,"mcp":true,"hook":false,"loopback":false}),
    )
    .unwrap();
    for endpoint in [
        "https://[fd00::1]",
        "https://[fe80::1]",
        "https://[::ffff:10.0.0.1]",
        "https://[::ffff:127.0.0.1]",
    ] {
        assert_eq!(invoke(&window, "model_network_prepare", json!({ "request": {"channel":"mcp","endpoint":endpoint,"body":"","timeoutMs":3000,"authScheme":"none","extraHeaders":{}} })).unwrap_err()["code"], "NETWORK_TARGET_DENIED");
    }
    // The trailing dot is a DNS name, not an IP or a localhost-name shortcut.
    let handle = invoke(&window, "model_network_prepare", json!({ "request": {"channel":"mcp","endpoint":format!("https://localhost.:{port}/"),"body":"","timeoutMs":3000,"authScheme":"none","extraHeaders":{}} })).unwrap();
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
        json!({"model":false,"web":false,"mcp":true,"hook":false,"loopback":true}),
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

fn allow(window: &tauri::WebviewWindow<tauri::test::MockRuntime>, allowance: serde_json::Value) {
    let mut full =
        json!({ "model": false, "web": false, "mcp": false, "hook": false, "loopback": false });
    for (key, value) in allowance.as_object().expect("allowance") {
        full[key] = value.clone();
    }
    invoke(window, "network_allow", full).expect("allow");
}

/// 回环上的一次不带钥匙的模型调用（无密码 Ollama / LM Studio）。
fn prepare_keyless_model(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    endpoint: &str,
    extra: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    let mut request = json!({
        "channel": "model",
        "endpoint": endpoint,
        "body": "e30=",
        "timeoutMs": 3000,
        "authScheme": "none"
    });
    for (key, value) in extra.as_object().expect("extra") {
        request[key] = value.clone();
    }
    invoke(
        window,
        "model_network_prepare",
        json!({ "request": request }),
    )
}

fn inspect(window: &tauri::WebviewWindow<tauri::test::MockRuntime>, id: &str) -> serde_json::Value {
    invoke(
        window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect")
}

#[test]
fn hook_channel_passes_the_same_address_gate() {
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    let hook = |endpoint: &str| {
        invoke(
            &window,
            "model_network_prepare",
            json!({ "request": {
                "channel": "hook",
                "endpoint": endpoint,
                "body": "e30=",
                "timeoutMs": 1000,
                "authScheme": "none"
            } }),
        )
    };
    // 没放行钩子：一条也出不去。
    allow(
        &window,
        json!({ "web": true, "mcp": true, "loopback": true }),
    );
    assert_eq!(
        hook("https://hooks.example.com/").unwrap_err()["code"],
        "NETWORK_CHANNEL_DENIED"
    );
    // 放行了钩子，地址闸照旧：没放行回环就到不了回环；私网、云元数据一律到不了。
    allow(&window, json!({ "hook": true }));
    for endpoint in [
        "http://127.0.0.1:9/",
        "https://localhost/",
        "https://[::1]/",
        "https://10.0.0.5/",
        "https://192.168.1.8/",
        "https://169.254.169.254/latest/meta-data",
        "https://[::ffff:169.254.169.254]/",
        "http://hooks.example.com/",
    ] {
        assert_eq!(
            hook(endpoint).unwrap_err()["code"],
            "NETWORK_TARGET_DENIED",
            "{endpoint}"
        );
    }
    // 名字是公网写法、解析到回环的那一类：准备过得去，派出前按解析出的地址拒，一个字节不发。
    let (port, seen, stop) = start_loopback(|_, stream| {
        write_http(stream, 200, &[], b"{}");
    });
    let handle = hook(&format!("https://localhost.:{port}/")).expect("prepare");
    let id = handle["id"].as_str().unwrap();
    assert_eq!(
        execute_mcp(&window, id).unwrap_err()["code"],
        "NETWORK_TARGET_DENIED"
    );
    assert_eq!(inspect(&window, id)["dispatched"], false);
    stop.store(true, Ordering::SeqCst);
    assert!(seen.lock().unwrap().is_empty());
}

#[test]
fn native_intake_splices_at_dispatch_and_checks_retirement() {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use tauri::Manager;
    let (port, seen, stop) = start_loopback(|_, stream| {
        write_http(stream, 200, &[("Content-Type", "text/plain")], b"ok")
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({"model":true,"loopback":true}));
    let picture = STANDARD.encode([&b"\x89PNG\r\n\x1a\n"[..], &[45u8; 131072]].concat());
    invoke(
        &window,
        "intake_hold",
        json!({"stageId":"frame","body":picture}),
    )
    .unwrap();
    let prepare = |text: &str| {
        prepare_keyless_model(&window,&format!("http://127.0.0.1:{port}/model"),
        json!({"body":STANDARD.encode(text),"attachments":[{"stageId":"frame","placeholder":"__pic__"}]})).unwrap()
    };
    let send = |handle: &serde_json::Value| {
        execute_network(&window, handle["id"].as_str().unwrap(), false)
    };
    assert!(send(&prepare("__pic__ __pic__")).is_err());
    assert_eq!(send(&prepare("frame=__pic__!")).unwrap(), "completed");
    let late = prepare("__pic__");
    invoke(&window, "intake_destroy", json!({"stageIds":["frame"]})).unwrap();
    assert!(send(&late).is_err());
    stop.store(true, Ordering::SeqCst);
    let seen = seen.lock().unwrap();
    assert_eq!(seen.len(), 1);
    assert!(seen[0].body == format!("frame={picture}!").as_bytes());
    let _ = std::fs::remove_dir_all(app.path().app_data_dir().unwrap());
}

#[test]
fn keyless_model_reaches_loopback_only() {
    let (port, seen, stop) = start_loopback(|_, stream| {
        write_http(
            stream,
            200,
            &[("Content-Type", "text/plain")],
            b"local answer",
        );
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let handle = prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/v1"), json!({}))
        .expect("keyless loopback model");
    let outcome = execute_network(&window, handle["id"].as_str().unwrap(), false).expect("execute");
    assert_eq!(outcome, "completed");
    assert_eq!(frames_of(&events), "local answer");
    assert!(
        seen.lock()
            .unwrap()
            .iter()
            .all(|one| one.authorization.is_none())
    );
    stop.store(true, Ordering::SeqCst);

    // 不是回环的模型调用不带钥匙：准备就拒，出网次数为零。
    for endpoint in ["https://api.example.com/v1", "https://192.168.1.20/v1"] {
        assert_eq!(
            prepare_keyless_model(&window, endpoint, json!({})).unwrap_err()["code"],
            "MODEL_NETWORK_FAILED",
            "{endpoint}"
        );
    }
    // 回环没放行时也不行。
    allow(&window, json!({ "model": true }));
    assert!(
        prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/v1"), json!({})).is_err()
    );
}

#[test]
fn retry_after_matches_node_host() {
    let cases: Vec<(String, Option<f64>)> =
        serde_json::from_str(include_str!("fixtures/retry-after.json")).unwrap();
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    for (value, expected) in cases {
        let header = value.clone();
        let (port, _, stop) = start_loopback(move |_, stream| {
            write_http(stream, 429, &[("Retry-After", &header)], b"busy");
        });
        let endpoint = format!("http://127.0.0.1:{port}/busy");
        let busy = prepare_keyless_model(&window, &endpoint, json!({})).unwrap();
        let id = busy["id"].as_str().unwrap();
        execute_network(&window, id, false).unwrap_err();
        let result = inspect(&window, id);
        stop.store(true, Ordering::SeqCst);
        assert_eq!(result["retryable"], true);
        assert_eq!(result["retryAfterMs"], json!(expected), "{value:?}");
    }
}

#[test]
fn provider_retry_answers_are_recorded_for_inspect() {
    let (port, _seen, stop) = start_loopback(|request, stream| {
        if request.path == "/busy" {
            write_http(stream, 503, &[("Retry-After", "7")], b"busy");
        } else {
            write_http(stream, 401, &[("Retry-After", "7")], b"no");
        }
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let busy = prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/busy"), json!({}))
        .unwrap();
    let busy_id = busy["id"].as_str().unwrap();
    let error = execute_network(&window, busy_id, false).unwrap_err();
    assert_eq!(error["code"], "MODEL_HTTP_ERROR");
    assert_eq!(error["status"], 503);
    let inspected = inspect(&window, busy_id);
    assert_eq!(inspected["status"], "failed");
    assert_eq!(inspected["retryable"], true);
    assert_eq!(inspected["retryAfterMs"], 7000.0);
    // 401 是请求本身不对：不许重发，也不读 Retry-After。
    let denied = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/denied"),
        json!({}),
    )
    .unwrap();
    let denied_id = denied["id"].as_str().unwrap();
    execute_network(&window, denied_id, false).unwrap_err();
    let inspected = inspect(&window, denied_id);
    assert_eq!(inspected["retryable"], false);
    assert!(inspected["retryAfterMs"].is_null());
    stop.store(true, Ordering::SeqCst);
}

#[test]
fn provider_reason_is_a_closed_label_never_the_raw_text() {
    let raw = "This model's maximum context length is 8192 tokens; secret-provider-detail-91ab";
    let (port, _seen, stop) = start_loopback(move |_, stream| {
        let body =
            format!("{{\"error\":{{\"code\":\"context_length_exceeded\",\"message\":\"{raw}\"}}}}");
        write_http(
            stream,
            400,
            &[("Content-Type", "application/json")],
            body.as_bytes(),
        );
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let handle =
        prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/v1"), json!({})).unwrap();
    let error = execute_network(&window, handle["id"].as_str().unwrap(), false).unwrap_err();
    stop.store(true, Ordering::SeqCst);
    assert_eq!(error["code"], "MODEL_HTTP_ERROR");
    assert_eq!(error["status"], 400);
    assert_eq!(error["providerReason"], "context-overflow");
    let text = error.to_string();
    assert!(!text.contains("secret-provider-detail"), "{text}");
    assert!(!text.contains("maximum context length"), "{text}");
}

#[test]
fn a_drop_before_the_first_answer_byte_is_unanswered_and_retryable() {
    let (port, _seen, stop) = start_loopback(|request, stream| {
        if request.path == "/partial" {
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nhalf")
                .ok();
        } else if request.path == "/rejected" {
            stream
                .write_all(b"HTTP/1.1 400 ERR\r\nContent-Length: 100\r\n\r\n")
                .ok();
        } else {
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n")
                .ok();
        }
        stream.flush().ok();
        // 关掉连接：头到了，正文没到齐。
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let empty = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/empty"),
        json!({}),
    )
    .unwrap();
    let empty_id = empty["id"].as_str().unwrap();
    let error = execute_network(&window, empty_id, false).unwrap_err();
    assert_eq!(error["code"], "MODEL_NETWORK_FAILED");
    assert_eq!(error["retryable"], true);
    let inspected = inspect(&window, empty_id);
    assert_eq!(inspected["retryable"], true);
    assert_eq!(inspected["unanswered"], true);
    assert_eq!(inspected["dispatched"], true);
    // 吐出过字节的：**绝不重发**，否则新回答会接在残段后面。
    let partial = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/partial"),
        json!({}),
    )
    .unwrap();
    let partial_id = partial["id"].as_str().unwrap();
    let error = execute_network(&window, partial_id, false).unwrap_err();
    assert!(error.get("retryable").is_none());
    let inspected = inspect(&window, partial_id);
    assert_eq!(inspected["retryable"], false);
    assert!(inspected.get("unanswered").is_none());
    // 对方答的是拒绝（非 2xx）、拒绝的正文断了：不是「回答还没开始」，不许重发。
    let rejected = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/rejected"),
        json!({}),
    )
    .unwrap();
    let rejected_id = rejected["id"].as_str().unwrap();
    let error = execute_network(&window, rejected_id, true).unwrap_err();
    assert!(error.get("retryable").is_none());
    let inspected = inspect(&window, rejected_id);
    assert_eq!(inspected["retryable"], false);
    assert!(inspected.get("unanswered").is_none());
    stop.store(true, Ordering::SeqCst);
}

/// 先回头，再隔 `gap` 吐一块，一共 `chunks` 块（chunked 编码）。
fn slow_stream(stream: &mut TcpStream, chunks: usize, gap: Duration) {
    stream
        .write_all(
            b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n",
        )
        .ok();
    stream.flush().ok();
    for _ in 0..chunks {
        thread::sleep(gap);
        stream.write_all(b"1\r\nx\r\n").ok();
        stream.flush().ok();
    }
    stream.write_all(b"0\r\n\r\n").ok();
    stream.flush().ok();
}

#[test]
fn connect_timer_stops_at_the_headers_and_idle_times_the_gaps() {
    let (port, _seen, stop) = start_loopback(|request, stream| {
        if request.path == "/quiet" {
            slow_stream(stream, 1, Duration::from_millis(600));
        } else {
            slow_stream(stream, 5, Duration::from_millis(100));
        }
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    // 一条一直在吐字的长流：总时长远超连接表，不被掐掉。
    let steady = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/steady"),
        json!({ "connectTimeoutMs": 150, "idleTimeoutMs": 400 }),
    )
    .unwrap();
    let outcome = execute_network(&window, steady["id"].as_str().unwrap(), false).expect("steady");
    assert_eq!(outcome, "completed");
    assert_eq!(frames_of(&events), "xxxxx");
    // 停了才算挂了。
    let quiet = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/quiet"),
        json!({ "connectTimeoutMs": 150, "idleTimeoutMs": 200 }),
    )
    .unwrap();
    let error = execute_network(&window, quiet["id"].as_str().unwrap(), false).unwrap_err();
    assert_eq!(error["code"], "MODEL_NETWORK_FAILED");
    assert!(error["message"].as_str().unwrap().contains("went quiet"));
    assert_eq!(
        inspect(&window, quiet["id"].as_str().unwrap())["idleTimedOut"],
        true
    );
    stop.store(true, Ordering::SeqCst);
}

/// 收了请求一直不回头：按静默时限停，查得到是等太久，不重发。
#[test]
fn a_provider_that_never_answers_is_reported_as_quiet() {
    let (port, _seen, stop) = start_loopback(|_, _| thread::sleep(Duration::from_millis(600)));
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let handle = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/silent"),
        json!({ "idleTimeoutMs": 150 }),
    )
    .unwrap();
    let id = handle["id"].as_str().unwrap();
    let error = execute_network(&window, id, false).unwrap_err();
    assert_eq!(error["code"], "MODEL_NETWORK_FAILED");
    let inspected = inspect(&window, id);
    assert_eq!(inspected["idleTimedOut"], true);
    assert_eq!(inspected["dispatched"], true);
    assert_eq!(inspected["retryable"], false);
    stop.store(true, Ordering::SeqCst);
}

/// 拒了却不把正文收尾：不等它，仍按状态码报，能不能重发照旧。
#[test]
fn a_rejection_whose_body_never_ends_is_still_that_rejection() {
    let (port, _seen, stop) = start_loopback(|_, stream| {
        stream
            .write_all(b"HTTP/1.1 503 ERR\r\nContent-Length: 500\r\n\r\n{\"code\":\"charged\"}")
            .ok();
        stream.flush().ok();
        thread::sleep(Duration::from_millis(600));
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let handle = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/v1"),
        json!({ "idleTimeoutMs": 200, "answerFields": { "rejection": ["code"] } }),
    )
    .unwrap();
    let id = handle["id"].as_str().unwrap();
    let error = execute_network(&window, id, false).unwrap_err();
    assert_eq!(error["code"], "MODEL_HTTP_ERROR");
    assert_eq!(error["status"], 503);
    let inspected = inspect(&window, id);
    assert!(inspected["idleTimedOut"].is_null());
    assert_eq!(
        inspected["answer"]["rejection"],
        json!({ "code": "charged" })
    );
    stop.store(true, Ordering::SeqCst);
}

/// App 点了名的字段交回来，只有那几个；没点名的不出 Host。
#[test]
fn an_app_reads_the_answer_fields_it_named_and_no_others() {
    let (port, _seen, stop) = start_loopback(|request, stream| {
        let headers = [
            ("X-Gateway-Max", "4096"),
            ("X-Gateway-Trace", "private-trace"),
        ];
        if request.path == "/busy" {
            write_http(
                stream,
                503,
                &headers,
                br#"{"code":"busy","retryable":true,"detail":"private words"}"#,
            );
        } else {
            write_http(stream, 200, &headers, b"hello");
        }
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let asked = json!({ "answerFields": { "headers": ["x-gateway-max"], "rejection": ["code", "retryable"] } });
    let read = |path: &str| {
        let handle = prepare_keyless_model(
            &window,
            &format!("http://127.0.0.1:{port}{path}"),
            asked.clone(),
        )
        .unwrap();
        let id = handle["id"].as_str().unwrap().to_string();
        execute_network(&window, &id, false).ok();
        inspect(&window, &id)["answer"].clone()
    };
    assert_eq!(
        read("/busy"),
        json!({ "status": 503, "headers": { "x-gateway-max": "4096" }, "rejection": { "code": "busy", "retryable": true } })
    );
    assert_eq!(
        read("/fine"),
        json!({ "status": 200, "headers": { "x-gateway-max": "4096" }, "rejection": {} })
    );
    let refused = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/fine"),
        json!({ "answerFields": { "headers": ["set-cookie"] } }),
    )
    .unwrap_err();
    assert_eq!(refused["code"], "RUNTIME_OPTIONS_INVALID");
    allow(&window, json!({ "mcp": true, "loopback": true }));
    let mcp = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/fine"),
        json!({ "channel": "mcp", "answerFields": { "rejection": ["code"] } }),
    )
    .unwrap_err();
    assert_eq!(mcp["code"], "RUNTIME_OPTIONS_INVALID");
    stop.store(true, Ordering::SeqCst);
}

#[test]
fn response_byte_bound_is_enforced_at_the_host() {
    let (port, _seen, stop) = start_loopback(|_, stream| {
        write_http(stream, 200, &[("Content-Type", "text/plain")], &[b'z'; 64]);
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let handle = prepare_keyless_model(
        &window,
        &format!("http://127.0.0.1:{port}/v1"),
        json!({ "maxResponseBytes": 16 }),
    )
    .unwrap();
    let error = execute_network(&window, handle["id"].as_str().unwrap(), false).unwrap_err();
    assert_eq!(error["code"], "MODEL_RESPONSE_INVALID");
    assert_eq!(
        prepare_keyless_model(
            &window,
            &format!("http://127.0.0.1:{port}/v1"),
            json!({ "maxResponseBytes": 0 })
        )
        .unwrap_err()["code"],
        "MODEL_REQUEST_INVALID"
    );
    stop.store(true, Ordering::SeqCst);
}

#[test]
fn image_download_redirects_are_rechecked_every_hop() {
    let (port, seen, stop) = start_loopback(|request, stream| match request.path.as_str() {
        "/v1" => write_http(stream, 200, &[("Content-Type", "application/json")], b"{}"),
        "/img" => write_http(stream, 200, &[("Content-Type", "image/png")], b"\x89PNG"),
        "/meta" => write_http(
            stream,
            302,
            &[("Location", "https://169.254.169.254/latest/meta-data")],
            b"",
        ),
        _ => write_http(stream, 302, &[("Location", "/img")], b""),
    });
    let (app, events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let model =
        prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/v1"), json!({})).unwrap();
    let model_id = model["id"].as_str().unwrap().to_string();
    assert_eq!(
        execute_network(&window, &model_id, false).unwrap(),
        "completed"
    );
    let download = |path: &str| {
        invoke(
            &window,
            "model_network_prepare",
            json!({ "request": {
                "channel": "model",
                "method": "GET",
                "endpoint": format!("http://127.0.0.1:{port}{path}"),
                "body": "",
                "timeoutMs": 3000,
                "authScheme": "none",
                "maxResponseBytes": 1024,
                "imageDownloadOf": { "id": model_id }
            } }),
        )
    };
    // 同一个回环来源上的跳转：每一跳过闸后照常拿到图。
    let hop = download("/hop").expect("prepare download");
    assert_eq!(
        execute_network(&window, hop["id"].as_str().unwrap(), false).expect("download"),
        "completed"
    );
    assert!(frames_of(&events).ends_with("PNG"));
    // 跳到云元数据地址：在那一跳拒，一个字节都不发过去。
    let meta = download("/meta").expect("prepare download");
    assert_eq!(
        execute_network(&window, meta["id"].as_str().unwrap(), false).unwrap_err()["code"],
        "NETWORK_TARGET_DENIED"
    );
    assert!(
        seen.lock()
            .unwrap()
            .iter()
            .all(|one| one.path != "/latest/meta-data")
    );
    // 父调用必须是一次完成了的模型调用；下载不能带正文。
    assert_eq!(
        invoke(
            &window,
            "model_network_prepare",
            json!({ "request": {
                "channel": "model", "method": "GET", "endpoint": format!("http://127.0.0.1:{port}/img"),
                "body": "e30=", "timeoutMs": 3000, "authScheme": "none", "maxResponseBytes": 1024,
                "imageDownloadOf": { "id": model_id }
            } }),
        )
        .unwrap_err()["code"],
        "MODEL_REQUEST_INVALID"
    );
    stop.store(true, Ordering::SeqCst);
}

#[test]
fn image_download_may_not_hop_onto_another_loopback_port() {
    // 另一个回环服务：同一台机器、别的端口。改图下载一个字节都不该送到它那儿。
    let (other, other_seen, stop_other) = start_loopback(|_, stream| {
        write_http(stream, 200, &[("Content-Type", "image/png")], b"\x89PNG");
    });
    let (port, _seen, stop) = start_loopback(move |request, stream| match request.path.as_str() {
        "/v1" => write_http(stream, 200, &[("Content-Type", "application/json")], b"{}"),
        "/by-address" => write_http(
            stream,
            302,
            &[("Location", &format!("http://127.0.0.1:{other}/a.png"))],
            b"",
        ),
        _ => write_http(
            stream,
            302,
            &[("Location", &format!("http://localhost:{other}/a.png"))],
            b"",
        ),
    });
    let (app, _events) = harness();
    let window = window(&app);
    ready(&window);
    allow(&window, json!({ "model": true, "loopback": true }));
    let model =
        prepare_keyless_model(&window, &format!("http://127.0.0.1:{port}/v1"), json!({})).unwrap();
    let model_id = model["id"].as_str().unwrap().to_string();
    assert_eq!(
        execute_network(&window, &model_id, false).unwrap(),
        "completed"
    );
    for path in ["/by-address", "/by-name"] {
        let download = invoke(
            &window,
            "model_network_prepare",
            json!({ "request": {
                "channel": "model",
                "method": "GET",
                "endpoint": format!("http://127.0.0.1:{port}{path}"),
                "body": "",
                "timeoutMs": 3000,
                "authScheme": "none",
                "maxResponseBytes": 1024,
                "imageDownloadOf": { "id": model_id }
            } }),
        )
        .expect("prepare download");
        assert_eq!(
            execute_network(&window, download["id"].as_str().unwrap(), false).unwrap_err()["code"],
            "NETWORK_TARGET_DENIED",
            "{path}"
        );
    }
    assert!(other_seen.lock().unwrap().is_empty());
    stop.store(true, Ordering::SeqCst);
    stop_other.store(true, Ordering::SeqCst);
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
            json!({ "request": {"channel":"web","endpoint":endpoint,"body":"","timeoutMs":3000,"authScheme":"none","extraHeaders":{},"method":"GET"} }),
        )
        .unwrap_err();
        assert_eq!(refused["code"], "NETWORK_TARGET_DENIED", "{endpoint}");
    }
    assert!(!prepare_mcp(&window, port, "POST").is_empty());
    assert_eq!(seen.lock().unwrap().len(), 0);
    stop.store(true, Ordering::SeqCst);
}

#[test]
fn native_prepare_applies_and_acknowledges_the_call_address_policy() {
    let (port, seen, stop) = start_loopback(|_, stream| write_http(stream, 200, &[], b"token"));
    let (app, _) = harness();
    let window = window(&app);
    ready(&window);
    let request = |loopback| {
        json!({ "request": {
            "channel": "mcp", "endpoint": format!("http://127.0.0.1:{port}/"),
            "body": "", "timeoutMs": 3000, "authScheme": "none",
            "addressPolicy": { "loopback": loopback, "privateNetwork": false }
        } })
    };
    let refusal = invoke(&window, "model_network_prepare", request(false)).unwrap_err();
    assert_eq!(refusal["code"], "NETWORK_TARGET_DENIED");
    assert!(seen.lock().unwrap().is_empty());
    let prepared = invoke(&window, "model_network_prepare", request(true)).unwrap();
    assert_eq!(prepared["addressPolicyApplied"], true);
    execute_mcp(&window, prepared["id"].as_str().unwrap()).unwrap();
    assert_eq!(seen.lock().unwrap().len(), 1);
    stop.store(true, Ordering::SeqCst);
}

/// 网页通道每一跳的地址闸（`model_network_execute` 里那一处 `for_channel`）：一个不是回环名的名字
/// （`localhost.`，带尾点是 DNS 名）准备时过得去，执行时解析到回环——开着回环开关也按网页通道拒，零派出。
#[test]
fn web_channel_execute_resolving_to_loopback_is_refused_even_with_loopback_allowed() {
    let (port, seen, stop) = start_loopback(|_, stream| write_http(stream, 200, &[], b"reached"));
    let (app, _) = harness();
    let window = window(&app);
    ready(&window);
    let handle = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {"channel":"web","endpoint":format!("https://localhost.:{port}/"),"body":"","timeoutMs":3000,"authScheme":"none","extraHeaders":{},"method":"GET"} }),
    )
    .expect("a DNS name passes the prepare-time gate");
    let id = handle["id"].as_str().expect("id").to_string();
    let refused = execute_network(&window, &id, false).unwrap_err();
    // 地址闸按策略拒（解析出来是回环），不是解析失败（`NETWORK_RESOLVE_FAILED`）。
    assert_eq!(refused["code"], "NETWORK_TARGET_DENIED", "{refused}");
    assert!(
        refused.to_string().contains("Loopback egress is off"),
        "{refused}"
    );
    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({"handle":{"id":id}}),
    )
    .unwrap();
    assert_eq!(inspected["dispatched"], false);
    assert_eq!(seen.lock().unwrap().len(), 0);
    stop.store(true, Ordering::SeqCst);
}
