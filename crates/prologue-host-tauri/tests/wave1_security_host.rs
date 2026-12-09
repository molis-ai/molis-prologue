//! Wave 1 Rust Host security & stability live integration tests:
//! - TS-01: Live loopback authenticated `model_network_execute`, 302 cross-origin refusal,
//!   401 body redaction, and cancel clearing `use_tokens`.
//! - TS-02: `is_blocked_env_name` injection & secret-suffix matrix.
//! - TS-03: `hits_hard_sensitive` full matrix (blocked secrets vs allowed templates/public certs).
//! - V-P0-04: AEAD AAD cross-kind / cross-id / cross-version tamper rejection + per-App keychain isolation.
//! - V-P0-03: Dangling intermediate symlinks & escaping intermediate symlinks (read & write).
//! - V-P0-05 / RT-NEW-01: Deterministic canonical-path `rootId` and explicit `id`.
//! - HS-09 / V-P1-08: Foreground PID reap & `close_interactive` pipe-drain semantics.
//! - HS-20: Credential channel separation (`model` vs `mcp`).

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use prologue_host_tauri::testing::{
    Processes, SpawnOptions, Storage, authorize, authorize_with_id, credential_delete_in_service,
    credential_inspect_in_service, credential_service_for_app, credential_write_in_service,
    hits_hard_sensitive, is_blocked_env_name, read_text, resolve_for_write,
    storage_service_for_app,
};
use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

const FRAME_CHANNEL: u32 = 1;

type ChannelLog = Arc<Mutex<Vec<(u32, String)>>>;

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "prologue-wave1-{tag}-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn harness(app_id: &str) -> (tauri::App<tauri::test::MockRuntime>, ChannelLog) {
    let commands = [
        "handshake",
        "network_allow",
        "credential_write",
        "credential_delete",
        "credential_inspect",
        "model_network_prepare",
        "model_network_execute",
        "model_network_cancel",
        "model_network_inspect",
        "workspace_authorize",
    ];
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = app_id.to_owned();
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

struct IpcCredGuard<'a> {
    window: &'a tauri::WebviewWindow<tauri::test::MockRuntime>,
    cred_ref: serde_json::Value,
}

impl Drop for IpcCredGuard<'_> {
    fn drop(&mut self) {
        let _ = invoke(
            self.window,
            "credential_delete",
            json!({ "credentialRef": self.cred_ref }),
        );
    }
}

#[derive(Clone, Debug)]
struct SeenHttp {
    path: String,
    headers: HashMap<String, String>,
}

fn read_http_request(stream: &mut TcpStream) -> Option<SeenHttp> {
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
    let mut buf = Vec::new();
    loop {
        let mut chunk = [0u8; 1024];
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(err)
                if err.kind() == std::io::ErrorKind::WouldBlock
                    || err.kind() == std::io::ErrorKind::TimedOut =>
            {
                break;
            }
            Err(_) => return None,
        }
        if let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&buf[..end]);
            let mut lines = head.split("\r\n");
            let first = lines.next().unwrap_or("");
            let path = first.split_whitespace().nth(1).unwrap_or("/").to_string();
            let mut headers = HashMap::new();
            for line in lines {
                if let Some((name, val)) = line.split_once(':') {
                    headers.insert(name.trim().to_ascii_lowercase(), val.trim().to_string());
                }
            }
            return Some(SeenHttp { path, headers });
        }
    }
    None
}

fn write_http(stream: &mut TcpStream, status: u16, headers: &[(&str, &str)], body: &[u8]) {
    let reason = match status {
        200 => "OK",
        302 => "Found",
        401 => "Unauthorized",
        _ => "Status",
    };
    let mut response = format!("HTTP/1.1 {status} {reason}\r\n");
    for (k, v) in headers {
        response.push_str(&format!("{k}: {v}\r\n"));
    }
    response.push_str(&format!(
        "Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    ));
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn start_loopback(
    handler: impl Fn(&SeenHttp, &mut TcpStream) + Send + Sync + 'static,
) -> (u16, Arc<Mutex<Vec<SeenHttp>>>, Arc<AtomicBool>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
    let port = listener.local_addr().expect("addr").port();
    listener.set_nonblocking(true).expect("nonblocking");
    let seen = Arc::new(Mutex::new(Vec::new()));
    let stop = Arc::new(AtomicBool::new(false));
    let seen_bg = Arc::clone(&seen);
    let stop_bg = Arc::clone(&stop);
    let handler = Arc::new(handler);
    thread::spawn(move || {
        while !stop_bg.load(Ordering::SeqCst) {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    stream.set_nonblocking(false).ok();
                    if let Some(req) = read_http_request(&mut stream) {
                        seen_bg.lock().expect("seen").push(req.clone());
                        handler(&req, &mut stream);
                    }
                }
                Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(5));
                }
                Err(_) => break,
            }
        }
    });
    (port, seen, stop)
}

fn frames_of(events: &ChannelLog) -> String {
    events
        .lock()
        .expect("events")
        .iter()
        .filter(|(id, _)| *id == FRAME_CHANNEL)
        .filter_map(|(_, text)| serde_json::from_str::<serde_json::Value>(text).ok())
        .filter(|value| value.get("type").and_then(|k| k.as_str()) == Some("chunk"))
        .filter_map(|value| value.get("text")?.as_str().map(str::to_string))
        .collect::<Vec<_>>()
        .join("")
}

#[test]
fn ts01_authenticated_model_network_redirect_strip_401_redact_and_cancel_clears_permit() {
    let target_seen: Arc<Mutex<Vec<SeenHttp>>> = Arc::new(Mutex::new(Vec::new()));
    let target_seen_clone = Arc::clone(&target_seen);
    let (other_port, _, other_stop) = start_loopback(move |req, stream| {
        target_seen_clone.lock().unwrap().push(req.clone());
        write_http(stream, 200, &[("Content-Type", "text/plain")], b"hijacked");
    });

    let secret_value = format!("sk-live-ts01-{}", uuid::Uuid::new_v4().as_u128());
    let leak_body = format!(
        "{{\"error\":\"invalid_api_key\",\"detail\":\"leaked {secret_value} /Users/secret/key.pem\"}}"
    );
    let leak_body_bg = leak_body.clone();
    let (port, seen, stop) = start_loopback(move |req, stream| match req.path.as_str() {
        "/ok" => write_http(
            stream,
            200,
            &[("Content-Type", "application/json")],
            b"{\"choices\":[\"ok\"]}",
        ),
        "/redirect" => {
            let loc = format!("http://127.0.0.1:{other_port}/steal");
            write_http(stream, 302, &[("Location", loc.as_str())], b"");
        }
        "/unauth" => write_http(
            stream,
            401,
            &[("Content-Type", "application/json")],
            leak_body_bg.as_bytes(),
        ),
        _ => write_http(stream, 404, &[], b""),
    });

    let app_id = format!("prologue.ts01.{}", uuid::Uuid::new_v4().as_u128());
    let (app, events) = harness(&app_id);
    let win = window(&app);
    invoke(
        &win,
        "handshake",
        json!({ "app": { "appId": "prologue.ts01", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    invoke(
        &win,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": true, "hook": false, "loopback": true }),
    )
    .expect("allow");

    let cred = invoke(
        &win,
        "credential_write",
        json!({ "label": "openai-primary", "secret": secret_value.as_bytes().to_vec() }),
    )
    .expect("write model credential");
    let _guard = IpcCredGuard {
        window: &win,
        cred_ref: cred["ref"].clone(),
    };
    assert!(
        !serde_json::to_string(&cred)
            .unwrap()
            .contains(&secret_value),
        "credential snapshot must never expose plaintext"
    );

    // 1. Authenticated happy path: Authorization Bearer header injected natively, never in JS receipt.
    let ok_handle = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/ok"),
            "credentialRef": cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("prepare ok");
    let outcome = invoke(
        &win,
        "model_network_execute",
        json!({
            "handle": ok_handle,
            "onFrame": format!("__CHANNEL__:{FRAME_CHANNEL}"),
            "withResponse": false
        }),
    )
    .expect("execute ok");
    assert_eq!(outcome, "completed");
    assert_eq!(frames_of(&events), "{\"choices\":[\"ok\"]}");
    {
        let reqs = seen.lock().unwrap();
        assert_eq!(reqs.len(), 1);
        assert_eq!(
            reqs[0].headers.get("authorization").map(String::as_str),
            Some(format!("Bearer {secret_value}").as_str())
        );
    }

    // 2. Cross-origin 302 redirect refuses and NEVER forwards Authorization header to redirect target.
    let redir_handle = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/redirect"),
            "credentialRef": cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("prepare redirect");
    let redir_err = invoke(
        &win,
        "model_network_execute",
        json!({
            "handle": redir_handle,
            "onFrame": format!("__CHANNEL__:{FRAME_CHANNEL}"),
            "withResponse": false
        }),
    )
    .expect_err("cross-origin redirect with credential must fail");
    assert_eq!(redir_err["code"], "NETWORK_CREDENTIAL_ORIGIN_MISMATCH");
    assert!(
        target_seen.lock().unwrap().is_empty(),
        "redirect target must receive zero requests and zero credentials"
    );

    // 3. 401 rejection redacts raw provider body and secret.
    let unauth_handle = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/unauth"),
            "credentialRef": cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("prepare unauth");
    let unauth_err = invoke(
        &win,
        "model_network_execute",
        json!({
            "handle": unauth_handle,
            "onFrame": format!("__CHANNEL__:{FRAME_CHANNEL}"),
            "withResponse": false
        }),
    )
    .expect_err("401 must error");
    assert_eq!(unauth_err["code"], "MODEL_HTTP_ERROR");
    let err_json = serde_json::to_string(&unauth_err).unwrap();
    assert!(!err_json.contains(&secret_value));
    assert!(!err_json.contains("/Users/secret/key.pem"));

    // 4. Cancel before execute clears use_token immediately and sends zero bytes.
    let hits_before_cancel = seen.lock().unwrap().len();
    let cancel_handle = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/ok"),
            "credentialRef": cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("prepare cancel");
    invoke(
        &win,
        "model_network_cancel",
        json!({ "handle": cancel_handle }),
    )
    .expect("cancel");
    let cancelled_outcome = invoke(
        &win,
        "model_network_execute",
        json!({
            "handle": cancel_handle,
            "onFrame": format!("__CHANNEL__:{FRAME_CHANNEL}"),
            "withResponse": false
        }),
    )
    .expect("cancelled execute returns cancelled");
    assert_eq!(cancelled_outcome, "cancelled");
    assert_eq!(seen.lock().unwrap().len(), hits_before_cancel);

    stop.store(true, Ordering::SeqCst);
    other_stop.store(true, Ordering::SeqCst);
}

#[test]
fn ts02_blocked_env_name_matrix() {
    for blocked in [
        "LD_PRELOAD",
        "ld_library_path",
        "DYLD_INSERT_LIBRARIES",
        "DYLD_FRAMEWORK_PATH",
        "NODE_OPTIONS",
        "node_options",
        "RUBYOPT",
        "PERL5OPT",
        "SSH_AUTH_SOCK",
        "AWS_ACCESS_KEY_ID",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "APP_SECRET",
        "GITHUB_TOKEN",
        "DB_PASSWORD",
        "SERVICE_CREDENTIAL",
        "GOOGLE_APPLICATION_CREDENTIALS",
        "MY_SECRET_VALUE",
        "OAUTH_TOKEN_SEED",
        "USER_PASSWORD_HASH",
        "CLOUD_CREDENTIAL_FILE",
    ] {
        assert!(is_blocked_env_name(blocked), "{blocked} must be blocked");
    }
    for allowed in [
        "PATH",
        "HOME",
        "USER",
        "TERM",
        "PYTHONPATH",
        "AWS_REGION",
        "GITHUB_REF",
        "CARGO_HOME",
        "RUST_LOG",
        "LANG",
    ] {
        assert!(!is_blocked_env_name(allowed), "{allowed} must be allowed");
    }
}

#[test]
fn ts03_hits_hard_sensitive_full_matrix() {
    for blocked in [
        &[".env"][..],
        &["sub", ".env"],
        &[".ENV"],
        &[".env.local"],
        &[".env.production"],
        &[".npmrc"],
        &[".netrc"],
        &[".git-credentials"],
        &[".pypirc"],
        &[".pgpass"],
        &["id_rsa"],
        &["ID_RSA"],
        &["id_ed25519"],
        &["id_ecdsa"],
        &["id_dsa"],
        &["private.pem"],
        &["server-key.pem"],
        &["bundle.p12"],
        &["cert.pfx"],
        &[".aws", "credentials"],
        &[".ssh", "config"],
    ] {
        assert!(
            hits_hard_sensitive(blocked),
            "{blocked:?} must hit hard-sensitive"
        );
    }
    for allowed in [
        &[".env.example"][..],
        &[".env.sample"],
        &[".env.template"],
        &["cert.pem"],
        &["ca.pem"],
        &["chain.pem"],
        &["fullchain.pem"],
        &["id_rsa.pub"],
        &["server_pub.pem"],
        &["src", "main.rs"],
    ] {
        assert!(
            !hits_hard_sensitive(allowed),
            "{allowed:?} must NOT hit hard-sensitive"
        );
    }
}

#[test]
fn vp0_04_aead_aad_rejects_cross_row_cross_kind_and_cross_version_tampering() {
    let dir = temp_dir("aad");
    let key_id = format!("wave1-aad-{}", uuid::Uuid::new_v4().as_u128());
    let store = Storage::with_key_id(dir.clone(), &key_id);
    struct CleanKey<'a>(&'a Storage);
    impl Drop for CleanKey<'_> {
        fn drop(&mut self) {
            self.0.forget_key();
        }
    }
    let _clean = CleanKey(&store);

    store
        .commit(
            "secret-kind",
            "row-a",
            0,
            json!({ "tag": "orig" }),
            Some(b"top-secret-payload".to_vec()),
        )
        .expect("commit row-a");
    assert_eq!(
        store
            .read_secure("secret-kind", "row-a")
            .expect("read orig"),
        b"top-secret-payload"
    );

    // Open SQLite directly and clone row-a's envelope into (same kind, other id), (other kind, same id),
    // and mutate version 1 -> 2 on row-a.
    let db_path = dir.join("records.sqlite");
    let conn = rusqlite::Connection::open(&db_path).expect("open sqlite");
    let raw: Vec<u8> = conn
        .query_row(
            "SELECT envelope FROM records WHERE kind='secret-kind' AND id='row-a'",
            [],
            |r| r.get(0),
        )
        .expect("select raw");

    // 1. Same kind, different id -> AAD mismatch.
    conn.execute(
        "INSERT INTO records(kind,id,envelope) VALUES('secret-kind','row-b',?1)",
        rusqlite::params![&raw],
    )
    .expect("insert row-b");
    let err_id = store
        .read_secure("secret-kind", "row-b")
        .expect_err("swapped id must fail AEAD auth");
    assert_eq!(err_id.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");

    // 2. Different kind, same id -> AAD mismatch.
    conn.execute(
        "INSERT INTO records(kind,id,envelope) VALUES('other-kind','row-a',?1)",
        rusqlite::params![&raw],
    )
    .expect("insert other-kind");
    let err_kind = store
        .read_secure("other-kind", "row-a")
        .expect_err("swapped kind must fail AEAD auth");
    assert_eq!(err_kind.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");

    // 3. Same kind & id, mutated version 1 -> 2 -> AAD mismatch.
    let mut envelope: serde_json::Value = serde_json::from_slice(&raw).expect("parse envelope");
    envelope["version"] = json!(2);
    let mutated = serde_json::to_vec(&envelope).expect("serialize");
    conn.execute(
        "UPDATE records SET envelope=?1 WHERE kind='secret-kind' AND id='row-a'",
        rusqlite::params![&mutated],
    )
    .expect("update version");
    let err_ver = store
        .read_secure("secret-kind", "row-a")
        .expect_err("mutated version must fail AEAD auth");
    assert_eq!(err_ver.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");

    drop(conn);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn vp0_04_per_app_keychain_isolation() {
    let app_a = format!("com.acme.alpha.{}", uuid::Uuid::new_v4().as_u128());
    let app_b = format!("com.acme.beta.{}", uuid::Uuid::new_v4().as_u128());

    let cred_svc_a = credential_service_for_app(&app_a);
    let cred_svc_b = credential_service_for_app(&app_b);
    assert_ne!(cred_svc_a, cred_svc_b);
    assert_ne!(
        storage_service_for_app(&app_a),
        storage_service_for_app(&app_b)
    );

    let lock = Mutex::new(());
    let written = credential_write_in_service(
        &cred_svc_a,
        "openai".to_owned(),
        b"sk-alpha-only".to_vec(),
        &lock,
    )
    .expect("write in app A service");
    struct CleanCred<'a> {
        svc: String,
        cred_ref: prologue_host_contract::ExactRef,
        lock: &'a Mutex<()>,
    }
    impl Drop for CleanCred<'_> {
        fn drop(&mut self) {
            let _ = credential_delete_in_service(&self.svc, self.cred_ref.clone(), self.lock);
        }
    }
    let _clean_cred = CleanCred {
        svc: cred_svc_a.clone(),
        cred_ref: written.credential_ref.clone(),
        lock: &lock,
    };

    assert_eq!(
        credential_inspect_in_service(&cred_svc_a, &written.credential_ref.id),
        ("ready", 1)
    );
    assert_eq!(
        credential_inspect_in_service(&cred_svc_b, &written.credential_ref.id),
        ("missing", 0)
    );

    // Distinct Storage instances scoped to distinct app IDs mint independent keys and cannot decrypt each other.
    let dir_a = temp_dir("app-a-store");
    let store_a = Storage::for_test_app(dir_a.clone(), &app_a);
    let store_b = Storage::for_test_app(dir_a.clone(), &app_b);
    struct CleanStores<'a>(&'a Storage, &'a Storage);
    impl Drop for CleanStores<'_> {
        fn drop(&mut self) {
            self.0.forget_key();
            self.1.forget_key();
        }
    }
    let _clean_stores = CleanStores(&store_a, &store_b);

    store_a
        .commit("k", "item-1", 0, json!({}), Some(b"alpha-secret".to_vec()))
        .expect("app A commit");
    assert_eq!(
        store_a.read_secure("k", "item-1").expect("app A decrypts"),
        b"alpha-secret"
    );
    let cross_err = store_b
        .read_secure("k", "item-1")
        .expect_err("app B key must not decrypt app A ciphertext");
    assert_eq!(cross_err.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");

    std::fs::remove_dir_all(&dir_a).ok();
}

#[cfg(unix)]
#[test]
fn vp0_03_dangling_and_escaping_intermediate_symlinks_are_rejected_for_read_and_write() {
    use std::os::unix::fs::symlink;

    let root_dir = temp_dir("symlink-root");
    let outside_dir = temp_dir("symlink-outside");
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(root_dir.to_string_lossy().into_owned(), &roots).expect("authorize");

    // 1. Dangling intermediate symlink pointing outside root
    symlink(
        outside_dir.join("does-not-exist-yet"),
        root_dir.join("dangling_out"),
    )
    .expect("symlink dangling_out");
    // 2. Dangling intermediate symlink pointing to missing relative target
    symlink("missing-target", root_dir.join("dangling_rel")).expect("symlink dangling_rel");
    // 3. Existing escaping intermediate symlink
    symlink(&outside_dir, root_dir.join("escape_dir")).expect("symlink escape_dir");

    for path in [
        "dangling_out/file.txt",
        "dangling_out/sub/file.txt",
        "dangling_rel/file.txt",
        "escape_dir/new-file.txt",
    ] {
        let write_err = resolve_for_write(&grant.root_ref, path, &roots)
            .expect_err(&format!("write must deny {path}"));
        assert_eq!(write_err.code(), "ROOT_PATH_DENIED", "write {path}");

        let read_err = read_text(grant.root_ref.clone(), path.to_owned(), &roots)
            .err()
            .unwrap_or_else(|| panic!("read must deny {path}"));
        assert_eq!(read_err.code(), "ROOT_PATH_DENIED", "read {path}");
    }

    std::fs::remove_dir_all(&root_dir).ok();
    std::fs::remove_dir_all(&outside_dir).ok();
}

#[test]
fn vp0_05_and_rt_new_01_deterministic_root_id_and_explicit_id() {
    let dir = temp_dir("stable-root");
    let roots_a = Mutex::new(HashMap::new());
    let roots_b = Mutex::new(HashMap::new());

    let g1 = authorize(dir.to_string_lossy().into_owned(), &roots_a).expect("g1");
    let g2 = authorize(dir.to_string_lossy().into_owned(), &roots_b).expect("g2");
    assert_ne!(
        g1.root_ref.id, g2.root_ref.id,
        "each authorization must issue a fresh per-authorization capability handle"
    );
    assert_eq!(
        g1.durable_key, g2.durable_key,
        "two processes / restarts on same canonical path must derive identical durableKey"
    );
    let expected_key = g1.durable_key.as_deref().expect("durable_key present");
    assert!(expected_key.starts_with("root-"));
    assert_eq!(g1.lease_key, g2.lease_key);

    let custom = authorize_with_id(
        dir.to_string_lossy().into_owned(),
        Some("workspace.main-1"),
        &roots_a,
    )
    .expect("custom id");
    assert_ne!(custom.root_ref.id, g1.root_ref.id);
    assert_eq!(custom.durable_key.as_deref(), Some("workspace.main-1"));
    assert_eq!(custom.lease_key, g1.lease_key);

    let bad = authorize_with_id(dir.to_string_lossy().into_owned(), Some("../bad"), &roots_a)
        .expect_err("invalid id must fail");
    assert_eq!(bad.code(), "RUNTIME_OPTIONS_INVALID");

    // Also verify IPC workspace_authorize accepts optional id and emits durableKey.
    let app_id = format!("prologue.rootid.{}", uuid::Uuid::new_v4().as_u128());
    let (app, _) = harness(&app_id);
    let win = window(&app);
    let ipc_auto = invoke(
        &win,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy(), "id": null }),
    )
    .expect("ipc auto");
    assert_eq!(ipc_auto["durableKey"], expected_key);
    assert_ne!(ipc_auto["ref"]["id"], g1.root_ref.id);
    let ipc_explicit = invoke(
        &win,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy(), "id": "ipc-stable-root" }),
    )
    .expect("ipc explicit");
    assert_eq!(ipc_explicit["durableKey"], "ipc-stable-root");
    assert_eq!(ipc_explicit["leaseKey"], g1.lease_key);
    assert_eq!(ipc_auto["leaseKey"], g1.lease_key);

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn hs09_and_vp1_08_foreground_reap_and_close_interactive_pipe_drain() {
    let dir = temp_dir("proc-drain");
    let processes = Processes::new();

    // HS-09: foreground command exits and reaps cleanly; late cancel returns false.
    let receipt = processes
        .run_command(
            "echo",
            &["reaped-ok".into()],
            &dir,
            &["PATH".into()],
            5_000,
            Some("fg-hs09"),
            None,
            &SpawnOptions::default(),
        )
        .expect("run_command");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout.trim(), "reaped-ok");
    assert!(
        !processes.cancel_command("fg-hs09").expect("late cancel"),
        "reaped command must not be cancellable"
    );

    // V-P1-08: close_interactive drains buffered stdout before reporting done == true.
    processes
        .open_interactive(
            "sh",
            &[
                "-c".into(),
                "printf 'BEFORE_CLOSE_MARKER\\n'; sleep 30".into(),
            ],
            &dir,
            &["PATH".into()],
            "drain-session",
            &[],
        )
        .expect("open interactive");
    // Give the shell a moment to flush BEFORE_CLOSE_MARKER into the stdout pipe before killing it.
    let mut saw_marker = false;
    let mut cursor = 0;
    for _ in 0..40 {
        let out = processes
            .read_interactive("drain-session", cursor, Some(50))
            .expect("poll");
        cursor = out.cursor;
        if out.stdout.contains("BEFORE_CLOSE_MARKER") {
            saw_marker = true;
            break;
        }
    }
    assert!(saw_marker, "initial output should arrive");
    processes
        .close_interactive("drain-session")
        .expect("close_interactive");
    let final_out = processes
        .read_background("drain-session", cursor)
        .expect("read after close");
    assert!(
        final_out.done,
        "after close_interactive drains pipes, done must be true"
    );

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn hs20_credential_channel_separation_enforced_on_tauri_host() {
    let (port, _, stop) = start_loopback(|_req, stream| {
        write_http(stream, 200, &[("Content-Type", "application/json")], b"{}");
    });

    let app_id = format!("prologue.hs20.{}", uuid::Uuid::new_v4().as_u128());
    let (app, _) = harness(&app_id);
    let win = window(&app);
    invoke(
        &win,
        "handshake",
        json!({ "app": { "appId": "prologue.hs20", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    invoke(
        &win,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": true, "hook": false, "loopback": true }),
    )
    .expect("allow");

    let model_cred = invoke(
        &win,
        "credential_write",
        json!({ "label": "openai-key", "secret": b"sk-model-only".to_vec() }),
    )
    .expect("write model cred");
    let _g1 = IpcCredGuard {
        window: &win,
        cred_ref: model_cred["ref"].clone(),
    };

    let mcp_cred = invoke(
        &win,
        "credential_write",
        json!({ "label": "mcp-oauth:remote-server", "secret": b"mcp-tok-only".to_vec() }),
    )
    .expect("write mcp cred");
    let _g2 = IpcCredGuard {
        window: &win,
        cred_ref: mcp_cred["ref"].clone(),
    };

    // Same-channel succeeds
    invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/v1"),
            "credentialRef": model_cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("model cred on model channel");
    invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "mcp",
            "endpoint": format!("http://127.0.0.1:{port}/mcp"),
            "credentialRef": mcp_cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect("mcp cred on mcp channel");

    // Cross-channel rejected
    let model_on_mcp = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "mcp",
            "endpoint": format!("http://127.0.0.1:{port}/mcp"),
            "credentialRef": model_cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect_err("model cred on mcp channel must fail");
    assert_eq!(model_on_mcp["code"], "MODEL_NETWORK_FAILED");

    let mcp_on_model = invoke(
        &win,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": format!("http://127.0.0.1:{port}/v1"),
            "credentialRef": mcp_cred["ref"],
            "body": BASE64.encode(b"{}"),
            "timeoutMs": 3000,
            "authScheme": "bearer",
            "extraHeaders": {}
        } }),
    )
    .expect_err("mcp cred on model channel must fail");
    assert_eq!(mcp_on_model["code"], "MODEL_NETWORK_FAILED");

    stop.store(true, Ordering::SeqCst);
}
