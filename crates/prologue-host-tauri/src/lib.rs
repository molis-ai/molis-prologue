//! 桌面 Host：握手、钥匙串写密钥、OpenAI-compatible HTTP 流。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use prologue_host_contract::{
    AppIdentity, ClockReading, CredentialSnapshot, ExactRef, HandshakeReceipt,
    HostCapabilityManifest, HostCapabilityState, HostCapabilityTable, HostError,
    ModelNetworkHandle, ModelNetworkInspect, ProtocolVersion,
};

mod workspace;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use tauri::ipc::Channel;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime, State};
use tokio::sync::watch;
use uuid::Uuid;
use zeroize::Zeroize;

const KEYRING_SERVICE: &str = "prologue.credential";

struct PreparedCall {
    endpoint: String,
    credential_id: String,
    body: Vec<u8>,
    timeout_ms: u64,
    auth_scheme: String,
    extra_headers: HashMap<String, String>,
    status: String,
    cancel: watch::Sender<bool>,
}

struct HostState {
    host_instance_id: String,
    /// 单调钟的原点。进程活着期间只增不减。
    started_at: Instant,
    calls: Mutex<HashMap<String, PreparedCall>>,
    roots: Mutex<HashMap<String, PathBuf>>,
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("prologue-host-tauri")
        .invoke_handler(tauri::generate_handler![
            handshake,
            read_clock,
            credential_write,
            model_network_prepare,
            model_network_execute,
            model_network_cancel,
            model_network_inspect,
            workspace_authorize,
            workspace_list,
            workspace_search,
            workspace_read,
        ])
        .setup(|app, _api| {
            app.manage(HostState {
                host_instance_id: Uuid::new_v4().to_string(),
                calls: Mutex::new(HashMap::new()),
                roots: Mutex::new(HashMap::new()),
                started_at: Instant::now(),
            });
            Ok(())
        })
        .build()
}

#[tauri::command]
fn handshake(app: AppIdentity, state: State<'_, HostState>) -> Result<HandshakeReceipt, HostError> {
    if app.app_id.is_empty() || app.app_version.is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "App identity is required.",
        ));
    }
    let owner_subject_id = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "desktop-user".to_string());
    Ok(HandshakeReceipt {
        owner_subject_id,
        runtime_instance_id: Uuid::new_v4().to_string(),
        host_instance_id: state.host_instance_id.clone(),
        manifest: HostCapabilityManifest {
            schema_version: 1,
            protocol: ProtocolVersion { major: 1, minor: 0 },
            host_instance_id: state.host_instance_id.clone(),
            platform: current_platform().to_string(),
            // 诚实声明。钥匙串和网络这台 Host 真的做了；耐久存储和 OS 级
            // 隔离还没有实现，报 Absent，不让上层把「沙箱」当成已有。
            capabilities: HostCapabilityTable {
                secrets: HostCapabilityState::Present,
                network: HostCapabilityState::Present,
                clock: HostCapabilityState::Present,
                storage: HostCapabilityState::Absent,
                sandbox: HostCapabilityState::Absent,
                workspace_read: HostCapabilityState::Present,
                workspace_write: HostCapabilityState::Absent,
                workspace_command: HostCapabilityState::Absent,
            },
        },
        clock_baseline: read_clock_reading(&state),
    })
}

/// 领域问「现在几点」。墙钟给人看，单调钟给「过了多久」用：
/// `Instant` 不受校时和时区影响，所以过期和租约只能压在它上面。
fn read_clock_reading(state: &HostState) -> ClockReading {
    let wall = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis() as f64)
        .unwrap_or(0.0);
    ClockReading {
        wall_time_ms: wall,
        monotonic_ms: state.started_at.elapsed().as_secs_f64() * 1000.0,
    }
}

#[tauri::command]
fn read_clock(state: State<'_, HostState>) -> Result<ClockReading, HostError> {
    Ok(read_clock_reading(&state))
}

#[tauri::command]
fn credential_write(label: String, secret: Vec<u8>) -> Result<CredentialSnapshot, HostError> {
    let mut secret = secret;
    let result = (|| {
        let key = std::str::from_utf8(&secret).map_err(|_| {
            HostError::new("CREDENTIAL_WRITE_FAILED", "Secret must be UTF-8.")
        })?;
        if key.is_empty() {
            return Err(HostError::new("CREDENTIAL_WRITE_FAILED", "Secret was empty."));
        }
        if label.is_empty() {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "Credential label is required.",
            ));
        }
        let id = format!("cred-{}", Uuid::new_v4());
        let entry = keyring::Entry::new(KEYRING_SERVICE, &id)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;
        entry
            .set_password(key)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Could not store credential."))?;
        Ok(CredentialSnapshot {
            credential_ref: ExactRef {
                kind: "credential".to_string(),
                id,
                revision: 1,
            },
            label,
            state: "ready".to_string(),
        })
    })();
    secret.zeroize();
    result
}

#[tauri::command]
fn model_network_prepare(
    endpoint: String,
    credential_ref: ExactRef,
    body: Vec<u8>,
    timeout_ms: u64,
    auth_scheme: String,
    extra_headers: HashMap<String, String>,
    state: State<'_, HostState>,
) -> Result<ModelNetworkHandle, HostError> {
    if !endpoint.starts_with("https://") {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "endpoint must be an https URL.",
        ));
    }
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    let id = format!("call-{}", Uuid::new_v4());
    let (cancel, _) = watch::channel(false);
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    calls.insert(
        id.clone(),
        PreparedCall {
            endpoint,
            credential_id: credential_ref.id,
            body,
            timeout_ms: timeout_ms.max(1),
            auth_scheme,
            extra_headers,
            status: "prepared".to_string(),
            cancel,
        },
    );
    Ok(ModelNetworkHandle { id })
}

#[tauri::command]
async fn model_network_execute(
    handle: ModelNetworkHandle,
    on_frame: Channel<String>,
    state: State<'_, HostState>,
) -> Result<String, HostError> {
    let (endpoint, credential_id, body, timeout_ms, auth_scheme, extra_headers, mut cancel_rx) = {
        let mut calls = state
            .calls
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        let call = calls
            .get_mut(&handle.id)
            .ok_or_else(|| HostError::new("MODEL_NETWORK_FAILED", "Unknown model network handle."))?;
        call.status = "running".to_string();
        (
            call.endpoint.clone(),
            call.credential_id.clone(),
            call.body.clone(),
            call.timeout_ms,
            call.auth_scheme.clone(),
            call.extra_headers.clone(),
            call.cancel.subscribe(),
        )
    };

    let mut secret = read_secret(&credential_id)?;
    let mut headers = HeaderMap::new();
    apply_auth_header(&mut headers, &auth_scheme, &secret)?;
    secret.zeroize();
    apply_extra_headers(&mut headers, &extra_headers)?;
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Could not start HTTP client."))?;

    let started = Instant::now();
    let response = tokio::select! {
        _ = wait_cancel(&mut cancel_rx) => {
            set_status(&state, &handle.id, "cancelled")?;
            return Ok("cancelled".to_string());
        }
        response = client.post(&endpoint).headers(headers).body(body).send() => {
            response.map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "The model request failed."))?
        }
    };

    if !response.status().is_success() {
        set_status(&state, &handle.id, "failed")?;
        return Err(HostError::new(
            "MODEL_HTTP_ERROR",
            format!("The model provider rejected the request ({}).", response.status().as_u16()),
        ));
    }

    let mut stream = response.bytes_stream();
    while let Some(chunk) = tokio::select! {
        _ = wait_cancel(&mut cancel_rx) => {
            set_status(&state, &handle.id, "cancelled")?;
            return Ok("cancelled".to_string());
        }
        next = stream.next() => next,
    } {
        if started.elapsed() > Duration::from_millis(timeout_ms) {
            set_status(&state, &handle.id, "failed")?;
            return Err(HostError::new("MODEL_NETWORK_FAILED", "The model request timed out."));
        }
        let bytes = chunk.map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "The model stream broke."))?;
        let text = String::from_utf8_lossy(&bytes).into_owned();
        on_frame
            .send(text)
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Could not deliver stream frames."))?;
    }

    set_status(&state, &handle.id, "completed")?;
    Ok("completed".to_string())
}

#[tauri::command]
fn model_network_cancel(
    handle: ModelNetworkHandle,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    let calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if let Some(call) = calls.get(&handle.id) {
        let _ = call.cancel.send(true);
    }
    Ok(())
}

#[tauri::command]
fn model_network_inspect(
    handle: ModelNetworkHandle,
    state: State<'_, HostState>,
) -> Result<ModelNetworkInspect, HostError> {
    let calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    let status = calls
        .get(&handle.id)
        .map(|call| call.status.clone())
        .unwrap_or_else(|| "failed".to_string());
    Ok(ModelNetworkInspect { status })
}

fn apply_auth_header(headers: &mut HeaderMap, scheme: &str, secret: &str) -> Result<(), HostError> {
    if scheme == "x-api-key" {
        headers.insert(
            HeaderName::from_static("x-api-key"),
            HeaderValue::from_str(secret)
                .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "x-api-key header was invalid."))?,
        );
        return Ok(());
    }
    let mut auth = format!("Bearer {secret}");
    headers.insert(
        AUTHORIZATION,
        HeaderValue::from_str(&auth)
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Authorization header was invalid."))?,
    );
    auth.zeroize();
    Ok(())
}

fn apply_extra_headers(
    headers: &mut HeaderMap,
    extra: &HashMap<String, String>,
) -> Result<(), HostError> {
    for (name, value) in extra {
        let lower = name.to_ascii_lowercase();
        if lower == "authorization" || lower == "x-api-key" || lower == "cookie" {
            continue;
        }
        let header_name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "An extra header name was invalid."))?;
        let header_value = HeaderValue::from_str(value)
            .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "An extra header value was invalid."))?;
        headers.insert(header_name, header_value);
    }
    Ok(())
}

fn read_secret(id: &str) -> Result<String, HostError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, id)
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Keyring is unavailable."))?;
    entry
        .get_password()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Credential is not available."))
}

fn set_status(state: &HostState, id: &str, status: &str) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if let Some(call) = calls.get_mut(id) {
        call.status = status.to_string();
    }
    Ok(())
}

async fn wait_cancel(rx: &mut watch::Receiver<bool>) {
    loop {
        if *rx.borrow() {
            return;
        }
        if rx.changed().await.is_err() {
            return;
        }
    }
}

#[tauri::command]
fn workspace_authorize(
    path: String,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceGrant, HostError> {
    workspace::authorize(path, &state.roots)
}

#[tauri::command]
fn workspace_list(
    root_ref: ExactRef,
    path: String,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceList, HostError> {
    workspace::list(root_ref, path, &state.roots)
}

#[tauri::command]
fn workspace_search(
    root_ref: ExactRef,
    query: String,
    path: String,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceSearch, HostError> {
    workspace::search(root_ref, query, path, &state.roots)
}

#[tauri::command]
fn workspace_read(
    root_ref: ExactRef,
    path: String,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceFile, HostError> {
    workspace::read_text(root_ref, path, &state.roots)
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "unknown"
    }
}
