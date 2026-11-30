//! **JSON 是默认，不是强制。**
//!
//! 这一层原来无条件把 `content-type` 盖成 `application/json`，而且是在
//! `apply_extra_headers` **之后**盖——于是调用方明写的类型被**静默丢掉**：
//! 它以为自己声明了 multipart，发出去的仍标着 JSON，对方按标着的那个解。
//!
//! 声明了等于什么也不做，是这套 SDK 一直在挡的那种。Node Host 那侧有一份
//! 同语义的用例——**两个 Host 认同一份合同**。

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

fn harness() -> tauri::App<tauri::test::MockRuntime> {
    let commands = [
        "handshake",
        "network_allow",
        "model_network_prepare",
        "model_network_execute",
    ];
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier =
        format!("prologue.content.test.{}", uuid::Uuid::new_v4().as_u128());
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
    mock_builder()
        .plugin(prologue_host_tauri::testing::init())
        .build(context)
        .expect("build mock app")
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

/// 起一台只记下「对方标了什么类型」的服务器。
fn start_loopback() -> (u16, Arc<Mutex<Vec<String>>>, Arc<AtomicBool>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let seen: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let stop = Arc::new(AtomicBool::new(false));
    let seen_thread = seen.clone();
    let stop_thread = stop.clone();
    listener.set_nonblocking(true).ok();
    thread::spawn(move || {
        while !stop_thread.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false).ok();
                    if let Some(kind) = read_content_type(&mut stream) {
                        seen_thread.lock().expect("seen").push(kind);
                    }
                    let body = b"{\"ok\":true}";
                    let head = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/json\r\n\r\n",
                        body.len()
                    );
                    stream.write_all(head.as_bytes()).ok();
                    stream.write_all(body).ok();
                    stream.flush().ok();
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

fn read_content_type(stream: &mut TcpStream) -> Option<String> {
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    let mut buf = Vec::new();
    loop {
        let mut tmp = [0u8; 1024];
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&tmp[..n]),
            Err(_) => break,
        }
        if let Some(at) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&buf[..at]);
            let mut headers = HashMap::new();
            for line in head.split("\r\n").skip(1) {
                if let Some((name, value)) = line.split_once(':') {
                    headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
                }
            }
            return headers.get("content-type").cloned();
        }
        if buf.len() > 64 * 1024 {
            break;
        }
    }
    None
}

fn sent_with(extra: serde_json::Value) -> String {
    let (port, seen, stop) = start_loopback();
    let app = harness();
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": true, "mcp": true, "hook": false, "loopback": true }),
    )
    .expect("allow");
    // `mcp` 通道不要钥匙——这一条测的是内容类型，不是凭据那条路。
    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "mcp",
            "endpoint": format!("http://127.0.0.1:{port}/thing"),
            "body": "aGk=",
            "timeoutMs": 20000,
            "authScheme": "none",
            "extraHeaders": extra,
        } }),
    )
    .expect("prepare");
    let id = prepared["id"].as_str().expect("id").to_string();
    invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": id }, "onFrame": "__CHANNEL__:1", "withResponse": true }),
    )
    .expect("execute");
    thread::sleep(Duration::from_millis(120));
    stop.store(true, Ordering::SeqCst);
    let held = seen.lock().expect("seen");
    held.first().cloned().unwrap_or_default()
}

#[test]
fn defaults_to_json_when_nobody_said() {
    assert_eq!(sent_with(json!({})), "application/json");
}

#[test]
fn an_explicit_content_type_is_not_overwritten() {
    // 盖掉的那一版这里会是 `application/json`。
    assert_eq!(
        sent_with(json!({ "content-type": "multipart/form-data; boundary=abc123" })),
        "multipart/form-data; boundary=abc123"
    );
}
