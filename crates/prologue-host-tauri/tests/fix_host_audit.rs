//! 回归测试：覆盖 Host Rust/Tauri 已确认并修复的 P0/P1/P2 真实缺陷。

use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use prologue_host_tauri::testing::{
    CommandGrants, GrantAccess, LeaseStore, Mutation, PathGrant, PreviewRewindOptions, Processes,
    SpawnOptions,
};
use serde_json::{Value, json};
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};
use uuid::Uuid;

struct TempDir(PathBuf);

impl TempDir {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("{prefix}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("create temp dir");
        Self(dir)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
        }
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn harness(commands: &[&str]) -> tauri::App<tauri::test::MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = format!("prologue.audit.test.{}", Uuid::new_v4().as_u128());
    let mut allowed = BTreeMap::new();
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
        .plugin(prologue_host_tauri::testing::init_granted(&[
            "workspace-write",
            "workspace-command",
        ]))
        .build(context)
        .expect("build mock app")
}

fn invoke(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    command: &str,
    payload: Value,
) -> Result<Value, Value> {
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

fn read_http_request(stream: &mut TcpStream) -> String {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf = [0u8; 4096];
    let mut out = Vec::new();
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                out.extend_from_slice(&buf[..n]);
                if out.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[test]
fn p0_01_workspace_read_and_write_enforce_sensitive_boundaries() {
    let app = harness(&[
        "sandbox_declare",
        "workspace_authorize",
        "workspace_read",
        "workspace_apply_patch",
        "workspace_change_path",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    let dir = TempDir::new("p0-01-tauri");
    fs::create_dir_all(dir.0.join(".ssh")).unwrap();
    fs::create_dir_all(dir.0.join(".aws")).unwrap();
    fs::create_dir_all(dir.0.join("src")).unwrap();
    fs::write(dir.0.join(".env"), "NEEDLE=from-env\n").unwrap();
    fs::write(dir.0.join(".ssh/id_rsa"), "NEEDLE=from-ssh\n").unwrap();
    fs::write(dir.0.join(".aws/credentials"), "NEEDLE=from-aws\n").unwrap();
    fs::write(dir.0.join("private.pem"), "NEEDLE=from-pem\n").unwrap();
    fs::write(dir.0.join(".env.example"), "NEEDLE=from-example\n").unwrap();
    fs::write(dir.0.join("cert.pem"), "NEEDLE=from-cert\n").unwrap();
    fs::write(dir.0.join("src/ok.txt"), "NEEDLE=from-ok\n").unwrap();

    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.0.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    for bad in [".env", ".ssh/id_rsa", ".aws/credentials", "private.pem"] {
        let error = invoke(
            &window,
            "workspace_read",
            json!({ "rootRef": root_ref, "path": bad }),
        )
        .expect_err("sensitive file");
        assert_eq!(error["code"], "ROOT_PATH_PROTECTED", "{bad}");
    }
    for (path, text) in [
        (".env.example", "NEEDLE=from-example\n"),
        ("cert.pem", "NEEDLE=from-cert\n"),
        ("src/ok.txt", "NEEDLE=from-ok\n"),
    ] {
        let file = invoke(
            &window,
            "workspace_read",
            json!({ "rootRef": root_ref, "path": path }),
        )
        .expect("visible text");
        assert_eq!(file["text"], text);
    }

    // 新建尚不存在的硬敏感文件 / 移入硬敏感路径必须当场被 ROOT_PATH_PROTECTED 拦住。
    invoke(
        &window,
        "sandbox_declare",
        json!({ "posture": "workspace-write" }),
    )
    .expect("sandbox");
    let write_dir = TempDir::new("p0-01-tauri-write");
    fs::write(write_dir.0.join("plain.txt"), "hi\n").unwrap();
    let wgrant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": write_dir.0.to_string_lossy() }),
    )
    .expect("authorize write");
    let wref = wgrant["ref"].clone();

    for bad in [".env", ".env.local", ".ssh/id_rsa", "secret.pem"] {
        let patch_err = invoke(
            &window,
            "workspace_apply_patch",
            json!({
                "rootRef": wref,
                "path": bad,
                "baseExists": false,
                "baseText": "",
                "nextText": "BAD=1\n",
                "sessionId": null,
                "runId": null
            }),
        )
        .expect_err("patch must deny sensitive path");
        assert_eq!(patch_err["code"], "ROOT_PATH_PROTECTED", "{bad}");
        assert!(!write_dir.0.join(bad).exists());

        let move_err = invoke(
            &window,
            "workspace_change_path",
            json!({
                "rootRef": wref,
                "path": "plain.txt",
                "to": bad,
                "sessionId": null,
                "runId": null
            }),
        )
        .expect_err("move must deny sensitive path");
        assert_eq!(move_err["code"], "ROOT_PATH_PROTECTED", "{bad}");
        assert!(!write_dir.0.join(bad).exists());
    }
}

#[test]
fn p0_07_prepare_captures_credential_snapshot_and_fails_fast_when_missing() {
    let app = harness(&[
        "network_allow",
        "credential_write",
        "credential_replace",
        "credential_delete",
        "model_network_prepare",
        "model_network_execute",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": false, "hook": false, "loopback": true }),
    )
    .expect("allow");

    // 1. 缺凭据在 prepare 阶段当场失败。
    let missing_err = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": "http://127.0.0.1:1/v1/responses",
            "credentialRef": { "kind": "credential", "id": "cred-does-not-exist", "revision": 1 },
            "body": "e30=",
            "timeoutMs": 5000,
            "authScheme": "bearer",
            "extraHeaders": {},
        } }),
    )
    .expect_err("missing cred must fail at prepare");
    assert_eq!(missing_err["code"], "MODEL_NETWORK_FAILED");

    // 2. 准备阶段拍下凭据快照：后续轮换并删除凭据不影响已签发的飞行中许可。
    let first_secret = format!("sk-snap-first-{}", Uuid::new_v4());
    let second_secret = format!("sk-snap-second-{}", Uuid::new_v4());
    let written = invoke(
        &window,
        "credential_write",
        json!({
            "label": format!("audit-snap-{}", Uuid::new_v4()),
            "secret": first_secret.as_bytes(),
        }),
    )
    .expect("write cred");
    let cred_ref = written["ref"].clone();

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().unwrap().port();
    let seen_auth: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let seen_clone = Arc::clone(&seen_auth);
    let server = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let req = read_http_request(&mut stream);
            for line in req.lines() {
                if let Some((name, value)) = line.split_once(':')
                    && name.trim().eq_ignore_ascii_case("authorization")
                {
                    *seen_clone.lock().unwrap() = Some(value.trim().to_string());
                }
            }
            let body = b"{\"ok\":true}";
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: application/json\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body);
            let _ = stream.flush();
        }
    });

    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/v1/responses"),
            "credentialRef": cred_ref,
            "body": "e30=",
            "timeoutMs": 5000,
            "authScheme": "bearer",
            "extraHeaders": {},
        } }),
    )
    .expect("prepare with real cred");
    let handle_id = prepared["id"].as_str().unwrap().to_string();

    // 在 execute 前先轮换再删除原凭据：已签发许可必须仍带准备时拍下的 first_secret。
    invoke(
        &window,
        "credential_replace",
        json!({
            "credentialRef": cred_ref,
            "secret": second_secret.as_bytes(),
            "expectedVersion": 1,
        }),
    )
    .expect("replace cred");
    invoke(
        &window,
        "credential_delete",
        json!({ "credentialRef": cred_ref }),
    )
    .expect("delete cred");

    let outcome = invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": handle_id }, "onFrame": "__CHANNEL__:1" }),
    )
    .expect("execute must succeed with captured snapshot");
    assert_eq!(outcome, "completed");
    let _ = server.join();
    assert_eq!(
        seen_auth.lock().unwrap().as_deref(),
        Some(format!("Bearer {first_secret}").as_str())
    );
}

#[test]
fn p0_17_huge_timeout_ms_does_not_panic_on_instant_overflow() {
    let dir = TempDir::new("p0-17-timeout");
    let processes = Processes::new();
    let receipt = processes
        .run_command(
            "echo",
            &["ok".to_string()],
            &dir.0,
            &["PATH".to_string()],
            u64::MAX,
            None,
            None,
            &SpawnOptions::default(),
        )
        .expect("u64::MAX timeout must not panic");
    assert_eq!(receipt.exit_code, Some(0));
    assert!(!receipt.timed_out);
}

#[test]
fn p1_13_change_path_readonly_order_grants_on_bg_interactive_and_dup_run_id() {
    let app = harness(&[
        "sandbox_declare",
        "workspace_authorize",
        "workspace_change_path",
        "workspace_start_background",
        "workspace_open_interactive",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    let dir = TempDir::new("p1-13-tauri");
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.0.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    // 默认 read-only 姿态下，对不存在的路径调用 workspace_change_path 应先报 COMMAND_DENIED 而非探测路径。
    let ro_err = invoke(
        &window,
        "workspace_change_path",
        json!({
            "rootRef": root_ref,
            "path": "does-not-exist.txt",
            "to": null,
            "sessionId": null,
            "runId": null
        }),
    )
    .expect_err("read-only must deny before resolving path");
    assert_eq!(ro_err["code"], "COMMAND_DENIED");

    invoke(
        &window,
        "sandbox_declare",
        json!({ "posture": "workspace-write" }),
    )
    .expect("sandbox");
    let bad_grants = json!({ "paths": [{ "path": "../escape", "access": "read" }] });
    let bg_err = invoke(
        &window,
        "workspace_start_background",
        json!({
            "rootRef": root_ref,
            "executable": "echo",
            "argv": ["hi"],
            "cwd": ".",
            "envAllowlist": ["PATH"],
            "envWithoutUserinfo": [],
            "stdin": null,
            "timeoutMs": 5000,
            "commandId": null,
            "grants": bad_grants,
        }),
    )
    .expect_err("bad grants on background must fail");
    assert_eq!(bg_err["code"], "COMMAND_DENIED");

    let pty_err = invoke(
        &window,
        "workspace_open_interactive",
        json!({
            "rootRef": root_ref,
            "executable": "cat",
            "argv": [],
            "cwd": ".",
            "envAllowlist": ["PATH"],
            "envWithoutUserinfo": [],
            "commandId": null,
            "grants": bad_grants,
        }),
    )
    .expect_err("bad grants on interactive must fail");
    assert_eq!(pty_err["code"], "COMMAND_DENIED");

    // 重复活跃 command_id 在前台 run_command 中也必须被拒。
    let processes = Processes::new();
    let id = processes
        .start_background(
            "sleep",
            &["5".to_string()],
            &dir.0,
            &["PATH".to_string()],
            "dup-rust-1",
            &SpawnOptions::default(),
        )
        .expect("start bg");
    let dup = processes
        .run_command(
            "echo",
            &["hi".to_string()],
            &dir.0,
            &["PATH".to_string()],
            5000,
            Some(&id),
            None,
            &SpawnOptions::default(),
        )
        .expect_err("duplicate active command_id must fail");
    assert_eq!(dup.code(), "COMMAND_FAILED");
    let _ = processes.cancel_command(&id);
    let _ = processes.wait_background(&id);
}

#[test]
fn p1_13_econnrefused_marks_dispatched_false_and_retryable_true() {
    let app = harness(&[
        "network_allow",
        "model_network_prepare",
        "model_network_execute",
        "model_network_inspect",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": false, "hook": false, "loopback": true }),
    )
    .expect("allow");

    // Keep the listener until preparation completes. A bound but non-listening
    // port times out on macOS, so close immediately before execution.
    let reserved = TcpListener::bind("[::1]:0").expect("bind");
    let port = reserved.local_addr().unwrap().port();
    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://[::1]:{port}/v1/responses"),
            "body": "e30=",
            "timeoutMs": 5000,
            "authScheme": "none",
            "extraHeaders": {},
        } }),
    )
    .expect("prepare");
    let id = prepared["id"].as_str().unwrap().to_string();

    drop(reserved);
    let err = invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": id }, "onFrame": "__CHANNEL__:1" }),
    )
    .expect_err("closed port must fail");
    assert_eq!(err["code"], "MODEL_NETWORK_FAILED");

    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["dispatched"], false);
    assert_eq!(inspected["retryable"], true);
}

#[test]
fn p1_14_classifies_401_403_404_429_disables_retry_on_quota_and_cancels_stalled_rejection() {
    let app = harness(&[
        "network_allow",
        "model_network_prepare",
        "model_network_execute",
        "model_network_cancel",
        "model_network_inspect",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": false, "hook": false, "loopback": true }),
    )
    .expect("allow");

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().unwrap().port();
    let stop = Arc::new(AtomicBool::new(false));
    let stop_bg = Arc::clone(&stop);
    let stalled_accepted = Arc::new(AtomicBool::new(false));
    let stalled_bg = Arc::clone(&stalled_accepted);
    listener.set_nonblocking(true).ok();
    let server = thread::spawn(move || {
        let mut held_streams = Vec::new();
        while !stop_bg.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false).ok();
                    let req = read_http_request(&mut stream);
                    let path = req
                        .lines()
                        .next()
                        .and_then(|l| l.split_whitespace().nth(1))
                        .unwrap_or("/");
                    if path == "/stall" {
                        let head = "HTTP/1.1 400 Bad Request\r\nContent-Length: 1024\r\nContent-Type: application/json\r\n\r\n";
                        let _ = stream.write_all(head.as_bytes());
                        let _ = stream.flush();
                        stalled_bg.store(true, Ordering::SeqCst);
                        // 故意不发正文也不关连接，等待客户端 cancel 打断 provider_rejection。
                        held_streams.push(stream);
                        continue;
                    }
                    let (status, extra, body) = match path {
                        "/401" => (
                            "401 Unauthorized",
                            "",
                            r#"{"error":{"code":"invalid_api_key"}}"#,
                        ),
                        "/403" => (
                            "403 Forbidden",
                            "",
                            r#"{"error":{"message":"permission_denied"}}"#,
                        ),
                        "/404" => (
                            "404 Not Found",
                            "",
                            r#"{"error":{"code":"model_not_found"}}"#,
                        ),
                        "/429-quota" => (
                            "429 Too Many Requests",
                            "Retry-After: 5\r\n",
                            r#"{"error":{"code":"insufficient_quota"}}"#,
                        ),
                        _ => (
                            "429 Too Many Requests",
                            "Retry-After: 2\r\n",
                            r#"{"error":{"message":"rate limit reached"}}"#,
                        ),
                    };
                    let head = format!(
                        "HTTP/1.1 {status}\r\n{extra}Content-Length: {}\r\nContent-Type: application/json\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(head.as_bytes());
                    let _ = stream.write_all(body.as_bytes());
                    let _ = stream.flush();
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(_) => break,
            }
        }
        drop(held_streams);
    });

    let cases = [
        ("/401", Some("auth-invalid"), false),
        ("/403", Some("auth-invalid"), false),
        ("/404", Some("model-not-found"), false),
        ("/429-quota", Some("quota-exceeded"), false),
        ("/429-rate", None, true),
    ];
    for (path, expected_reason, expected_retryable) in cases {
        let prepared = invoke(
            &window,
            "model_network_prepare",
            json!({ "request": {
                "channel": "model",
                "endpoint": format!("http://127.0.0.1:{port}{path}"),
                "body": "e30=",
                "timeoutMs": 5000,
                "authScheme": "none",
                "extraHeaders": {},
            } }),
        )
        .expect("prepare");
        let id = prepared["id"].as_str().unwrap().to_string();
        let err = invoke(
            &window,
            "model_network_execute",
            json!({ "handle": { "id": id }, "onFrame": "__CHANNEL__:1" }),
        )
        .expect_err("non-2xx must fail");
        assert_eq!(err["code"], "MODEL_HTTP_ERROR", "{path}");
        assert_eq!(err["providerReason"].as_str(), expected_reason, "{path}");
        let inspected = invoke(
            &window,
            "model_network_inspect",
            json!({ "handle": { "id": id } }),
        )
        .expect("inspect");
        assert_eq!(
            inspected["retryable"].as_bool(),
            Some(expected_retryable),
            "{path}"
        );
    }

    // 取消卡住的拒绝正文读取必须在毫秒级打断（远小于 15s 的 idleTimeoutMs）。
    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/stall"),
            "body": "e30=",
            "timeoutMs": 15000,
            "idleTimeoutMs": 15000,
            "authScheme": "none",
            "extraHeaders": {},
        } }),
    )
    .expect("prepare stall");
    let stall_id = prepared["id"].as_str().unwrap().to_string();
    let cancel_win = window.clone();
    let cancel_id = stall_id.clone();
    let stalled_watch = Arc::clone(&stalled_accepted);
    let canceller = thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(3);
        while !stalled_watch.load(Ordering::SeqCst) && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(5));
        }
        thread::sleep(Duration::from_millis(20));
        let _ = invoke(
            &cancel_win,
            "model_network_cancel",
            json!({ "handle": { "id": cancel_id } }),
        );
    });

    let started = Instant::now();
    let outcome = invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": stall_id }, "onFrame": "__CHANNEL__:1" }),
    )
    .expect("cancelled rejection returns cancelled");
    let elapsed = started.elapsed();
    assert_eq!(outcome, "cancelled");
    assert!(
        elapsed < Duration::from_secs(3),
        "cancel took too long: {elapsed:?}"
    );
    // #11: Cancelling a 429 during rejection body read must never report retryable: true.
    let inspected_stall = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": stall_id } }),
    )
    .expect("inspect cancelled stall");
    assert_eq!(inspected_stall["status"], "cancelled");
    assert_eq!(inspected_stall["retryable"], false);
    assert!(inspected_stall["retryAfterMs"].is_null());

    let _ = canceller.join();
    stop.store(true, Ordering::SeqCst);
    let _ = server.join();
}

#[test]
fn p1_15_lease_list_and_renew_tolerate_corrupt_entries() {
    let dir = TempDir::new("p1-15-lease");
    let store = LeaseStore::open(dir.0.clone()).expect("open lease store");
    let good = store.acquire("patch:/good.ts", 30_000.0).expect("acquire");
    // 放一个半截损坏的 .lease 文件，模拟并发撕裂/脏文件；其他资源的 list/renew/release 必须照常成功。
    fs::write(dir.0.join("corrupt-entry.lease"), b"{truncated").unwrap();

    let listed = store.list().expect("list must skip corrupt entries");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].id, good.id);

    let renewed = store
        .renew(&good.id, 60_000.0)
        .expect("renew must skip corrupt entries");
    assert_eq!(renewed.id, good.id);
    store
        .release(&good.id)
        .expect("release must skip corrupt entries");
}

#[test]
fn p2_bodyless_get_omits_default_content_type() {
    let app = harness(&[
        "network_allow",
        "model_network_prepare",
        "model_network_execute",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    invoke(
        &window,
        "network_allow",
        json!({ "model": false, "web": false, "mcp": true, "hook": false, "loopback": true }),
    )
    .expect("allow");

    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let port = listener.local_addr().unwrap().port();
    let saw_ct = Arc::new(Mutex::new(None::<String>));
    let saw_bg = Arc::clone(&saw_ct);
    let server = thread::spawn(move || {
        if let Ok((mut stream, _)) = listener.accept() {
            let req = read_http_request(&mut stream);
            for line in req.lines() {
                if let Some((name, value)) = line.split_once(':')
                    && name.trim().eq_ignore_ascii_case("content-type")
                {
                    *saw_bg.lock().unwrap() = Some(value.trim().to_string());
                }
            }
            let body = b"ok";
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: text/plain\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body);
            let _ = stream.flush();
        }
    });

    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "mcp",
            "method": "GET",
            "endpoint": format!("http://127.0.0.1:{port}/sse"),
            "body": "",
            "timeoutMs": 5000,
            "authScheme": "none",
            "extraHeaders": {},
        } }),
    )
    .expect("prepare get");
    let id = prepared["id"].as_str().unwrap().to_string();
    let outcome = invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": id }, "onFrame": "__CHANNEL__:1" }),
    )
    .expect("execute get");
    assert_eq!(outcome, "completed");
    let _ = server.join();
    assert_eq!(*saw_ct.lock().unwrap(), None);
}

#[test]
fn p2_binary_change_path_rewind_ghost_checkpoints_and_apply_patch_o_nofollow() {
    let dir = TempDir::new("p2-mutation");
    let cp_dir = TempDir::new("p2-mutation-cp");
    let mutation = Mutation::with_checkpoint_dir(Some(cp_dir.0.clone()));

    let src_bytes: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff];
    let dst_bytes: Vec<u8> = vec![0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, b'J', b'F', 0x00, 0x80];
    let src = dir.0.join("src.bin");
    let dst = dir.0.join("dst.bin");
    fs::write(&src, &src_bytes).unwrap();
    fs::write(&dst, &dst_bytes).unwrap();

    let moved = mutation
        .change_path(&dir.0, &src, "src.bin", Some((&dst, "dst.bin")), None, None)
        .expect("binary change_path");
    assert!(!src.exists());
    assert_eq!(fs::read(&dst).unwrap(), src_bytes);

    // 文本审查仍对二进制报 WORKSPACE_NOT_TEXT；纯摘要预览与回退无损还原两端二进制。
    let text_preview = mutation.preview_rewind_with(
        &dir.0,
        &moved.checkpoint_id,
        PreviewRewindOptions {
            include_contents: true,
            max_bytes: Some(64 * 1024),
            ..Default::default()
        },
        |rel| Ok(dir.0.join(rel)),
    );
    assert_eq!(text_preview.unwrap_err().code(), "WORKSPACE_NOT_TEXT");

    let digest_preview = mutation
        .preview_rewind(&dir.0, &moved.checkpoint_id, |rel| Ok(dir.0.join(rel)))
        .expect("digest preview");
    mutation
        .rewind(
            &dir.0,
            &moved.checkpoint_id,
            Some(&digest_preview.fingerprint),
            |rel| Ok(dir.0.join(rel)),
        )
        .expect("binary rewind");
    assert_eq!(fs::read(&src).unwrap(), src_bytes);
    assert_eq!(fs::read(&dst).unwrap(), dst_bytes);

    // apply_patch 使用 O_NOFOLLOW 拒绝符号链接目标。
    #[cfg(unix)]
    {
        let real = dir.0.join("real.txt");
        let link = dir.0.join("link.txt");
        fs::write(&real, "hello").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let err = mutation
            .apply_patch(&dir.0, &link, "link.txt", true, "hello", "bye", None, None)
            .expect_err("symlink patch must fail");
        assert_eq!(err.code(), "ROOT_PATH_DENIED");
    }

    // 写盘失败不得留下幽灵检查点（内存与磁盘均清理）。
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let ghost_dir = TempDir::new("p2-ghost");
        let ghost_cp = TempDir::new("p2-ghost-cp");
        let ro = ghost_dir.0.join("ro");
        fs::create_dir_all(&ro).unwrap();
        let target = ro.join("a.txt");
        fs::write(&target, "before").unwrap();
        let ghost_mut = Mutation::with_checkpoint_dir(Some(ghost_cp.0.clone()));
        fs::set_permissions(&ro, fs::Permissions::from_mode(0o555)).unwrap();
        let err = ghost_mut.apply_patch(
            &ghost_dir.0,
            &target,
            "ro/a.txt",
            true,
            "before",
            "after",
            None,
            None,
        );
        let rm_err = ghost_mut.change_path(&ghost_dir.0, &target, "ro/a.txt", None, None, None);
        fs::set_permissions(&ro, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(err.is_err());
        assert!(rm_err.is_err());
        assert!(
            ghost_mut
                .list_checkpoints(&ghost_dir.0, None)
                .unwrap()
                .is_empty()
        );
        assert!(fs::read_dir(&ghost_cp.0).unwrap().next().is_none());
    }
}

#[test]
fn p2_case_insensitive_env_without_userinfo() {
    let dir = TempDir::new("p2-env-case");
    let processes = Processes::new();
    let var = format!("PROLOGUE_AUDIT_PROXY_{}", Uuid::new_v4().simple());
    // SAFETY: unique env var name used only within this single test.
    unsafe {
        std::env::set_var(&var, "http://user:pass@proxy.local:8080");
    }
    let receipt = processes
        .run_command(
            "sh",
            &["-c".to_string(), format!("printf '%s' \"${var}\"")],
            &dir.0,
            &["PATH".to_string(), var.clone()],
            5000,
            None,
            None,
            &SpawnOptions {
                progress: None,
                stdin: None,
                env_without_userinfo: vec![var.to_ascii_lowercase()],
                ..Default::default()
            },
        )
        .expect("run sh");
    // SAFETY: cleanup of the unique test env var.
    unsafe {
        std::env::remove_var(&var);
    }
    assert_eq!(receipt.stdout, "");
}

#[test]
fn r2_1_pre_dispatch_failure_marks_failed_and_replay_rejects_spent() {
    let app = harness(&[
        "network_allow",
        "model_network_prepare",
        "model_network_cancel",
        "model_network_inspect",
        "model_network_execute",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": false, "hook": false, "loopback": true }),
    )
    .expect("allow");

    let prepared = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "method": "POST",
            "endpoint": "http://127.0.0.1:9/v1/messages",
            "body": "e30=",
            "timeoutMs": 5000,
            "authScheme": "none",
            "extraHeaders": {},
        } }),
    )
    .expect("prepare");
    let id = prepared["id"].as_str().unwrap().to_string();

    invoke(
        &window,
        "model_network_cancel",
        json!({ "handle": { "id": id }, "failed": true }),
    )
    .expect("fail before dispatch");

    let inspected = invoke(
        &window,
        "model_network_inspect",
        json!({ "handle": { "id": id } }),
    )
    .expect("inspect");
    assert_eq!(inspected["status"], "failed");
    assert_eq!(inspected["dispatched"], false);

    let err = invoke(
        &window,
        "model_network_execute",
        json!({ "handle": { "id": id }, "onFrame": "__CHANNEL__:1" }),
    )
    .expect_err("replay after failed pre-dispatch must reject SPENT");
    assert_eq!(err["code"], "CREDENTIAL_USE_TOKEN_SPENT");
}

#[test]
fn r2_4_assert_grants_rejects_dotdot_and_malformed_unc() {
    let dir = TempDir::new("r2-grants");
    let processes = Processes::new();
    for bad in [
        "/tmp/../etc/passwd",
        r"C:\work\..\secret",
        r"\\server\..\secret",
        r"\\..\..\Windows\System32",
        r"\\server\.",
        r"\\.\pipe\secret",
        r"\\?\C:\Windows",
        r"\\\server\share",
        r"\\server\\share",
        r"\\server",
    ] {
        let grants = CommandGrants {
            paths: vec![PathGrant {
                path: bad.to_string(),
                access: GrantAccess::Read,
            }],
            network: false,
        };
        let err = processes
            .run_command(
                "true",
                &[],
                &dir.0,
                &["PATH".to_string()],
                5000,
                None,
                Some(&grants),
                &SpawnOptions::default(),
            )
            .expect_err(&format!("grant {bad:?} must be denied"));
        assert_eq!(err.code(), "COMMAND_DENIED", "grant={bad:?}");
    }

    let valid_unc = CommandGrants {
        paths: vec![PathGrant {
            path: r"\\fileserver\share\dir".to_string(),
            access: GrantAccess::Read,
        }],
        network: false,
    };
    let receipt = processes
        .run_command(
            "true",
            &[],
            &dir.0,
            &["PATH".to_string()],
            5000,
            None,
            Some(&valid_unc),
            &SpawnOptions::default(),
        )
        .expect("valid normalized UNC grant must pass");
    assert_eq!(receipt.exit_code, Some(0));
}

#[test]
fn r2_5_lease_acquire_and_wait_recover_from_corrupt_and_find_resource_skips_non_files() {
    use sha2::{Digest, Sha256};

    let dir = TempDir::new("r2-lease");
    let store = LeaseStore::open(dir.0.clone()).expect("open");
    let resource = "patch:/corrupt-rust.ts";
    let stem: String = Sha256::digest(resource.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let lease_file = dir.0.join(format!("{stem}.lease"));

    // Corrupt JSON `.lease` must be overwritten by `acquire()` rather than deadlocking.
    fs::write(&lease_file, b"{corrupt").unwrap();
    let acquired = store.acquire(resource, 30_000.0).expect("acquire recovers");
    assert_eq!(acquired.resource, resource);

    // Non-file `.lease` directory or symlink in root must not break `renew()` / `release()` via `find_resource()`.
    fs::create_dir(dir.0.join("rogue-dir.lease")).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(dir.0.join("nowhere"), dir.0.join("rogue-link.lease")).unwrap();

    let renewed = store
        .renew(&acquired.id, 60_000.0)
        .expect("renew skips non-files");
    assert_eq!(renewed.id, acquired.id);
    store
        .release(&acquired.id)
        .expect("release skips non-files");

    // 0-byte corrupt `.lease` must also be recovered by `wait()`.
    fs::write(&lease_file, b"").unwrap();
    let waited = store
        .wait(resource, 30_000.0, 5_000.0, &|| false)
        .expect("wait recovers from 0-byte corrupt lease");
    assert_eq!(waited.resource, resource);
    store.release(&waited.id).expect("release waited");
}

#[test]
fn r2_6_processes_cancelled_cleanup_and_duplicate_id_during_teardown() {
    let dir = TempDir::new("r2-proc-cancel");
    let processes = Arc::new(Processes::new());

    // Start a foreground sleep command, cancel it, then ensure reusing the same id after completion works (not poisoned).
    let p_run = Arc::clone(&processes);
    let cwd = dir.0.clone();
    let handle = thread::spawn(move || {
        p_run.run_command(
            "sleep",
            &["5".to_string()],
            &cwd,
            &["PATH".to_string()],
            10_000,
            Some("reusable-id"),
            None,
            &SpawnOptions::default(),
        )
    });
    let deadline = Instant::now() + Duration::from_secs(3);
    while !processes.cancel_command("reusable-id").unwrap() {
        assert!(
            Instant::now() < deadline,
            "command never became cancellable"
        );
        thread::sleep(Duration::from_millis(10));
    }
    let receipt = handle.join().expect("join").expect("cancelled receipt");
    assert!(receipt.cancelled);

    // Reusing `reusable-id` after completion must run normally (not permanently poisoned in `self.cancelled`).
    let rerun = processes
        .run_command(
            "sh",
            &["-c".to_string(), "printf ok".to_string()],
            &dir.0,
            &["PATH".to_string()],
            5_000,
            Some("reusable-id"),
            None,
            &SpawnOptions::default(),
        )
        .expect("reused id must run");
    assert!(!rerun.cancelled);
    assert_eq!(rerun.stdout, "ok");

    // Background command cancelled while still in `background`: duplicate `run_command` must reject COMMAND_FAILED.
    processes
        .start_background(
            "sleep",
            &["5".to_string()],
            &dir.0,
            &["PATH".to_string()],
            "bg-dup",
            &SpawnOptions::default(),
        )
        .expect("start bg");
    assert!(processes.cancel_command("bg-dup").unwrap());
    let dup = processes
        .run_command(
            "true",
            &[],
            &dir.0,
            &["PATH".to_string()],
            5_000,
            Some("bg-dup"),
            None,
            &SpawnOptions::default(),
        )
        .expect_err("duplicate active/cancelled background id must fail");
    assert_eq!(dup.code(), "COMMAND_FAILED");
    assert!(dup.to_string().contains("already in use"), "{dup}");
    let _ = processes.wait_background("bg-dup");
}

#[test]
fn r2_8_mutation_self_move_deduplicates_checkpoint_entries() {
    let dir = TempDir::new("r2-self-move");
    let file = dir.0.join("a.txt");
    fs::write(&file, "hello").unwrap();
    let mutation = Mutation::new();
    let receipt = mutation
        .change_path(&dir.0, &file, "a.txt", Some((&file, "./a.txt")), None, None)
        .expect("self move");
    let listed = mutation.list_checkpoints(&dir.0, None).expect("list");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].paths, vec!["a.txt"]);
    let preview = mutation
        .preview_rewind(&dir.0, &receipt.checkpoint_id, |rel| Ok(dir.0.join(rel)))
        .expect("preview");
    assert_eq!(preview.files.len(), 1);
}

#[test]
fn r2_14_readonly_sandbox_rejects_commands_before_resolving_cwd() {
    let dir = TempDir::new("r2-readonly-cmd");
    let app = harness(&[
        "workspace_authorize",
        "workspace_run_command",
        "workspace_start_background",
        "workspace_open_interactive",
    ]);
    let window = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("window");

    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.0.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    // Default sandbox posture is `read-only`: even with an invalid traversal `cwd`, commands must fail COMMAND_DENIED first.
    let run_err = invoke(
        &window,
        "workspace_run_command",
        json!({
            "rootRef": root_ref,
            "executable": "true",
            "argv": [],
            "cwd": "../outside",
            "envAllowlist": [],
            "timeoutMs": 5000,
        }),
    )
    .expect_err("read-only run_command must fail COMMAND_DENIED");
    assert_eq!(run_err["code"], "COMMAND_DENIED");

    let bg_err = invoke(
        &window,
        "workspace_start_background",
        json!({
            "rootRef": root_ref,
            "executable": "true",
            "argv": [],
            "cwd": "../outside",
            "envAllowlist": [],
            "timeoutMs": 5000,
        }),
    )
    .expect_err("read-only start_background must fail COMMAND_DENIED");
    assert_eq!(bg_err["code"], "COMMAND_DENIED");

    let pty_err = invoke(
        &window,
        "workspace_open_interactive",
        json!({
            "rootRef": root_ref,
            "executable": "true",
            "argv": [],
            "cwd": "../outside",
            "envAllowlist": [],
        }),
    )
    .expect_err("read-only open_interactive must fail COMMAND_DENIED");
    assert_eq!(pty_err["code"], "COMMAND_DENIED");
}
