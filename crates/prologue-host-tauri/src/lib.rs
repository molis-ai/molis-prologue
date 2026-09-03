//! 桌面 Host：握手、钥匙串写密钥、OpenAI-compatible HTTP 流。

mod mutation;

/// 只给同 crate 的集成测试用的窄入口。**不是公开 API**——
/// JS 侧永远经 Tauri 命令，不碰这些类型。
pub mod testing {
    pub use crate::mutation::{CommandReceipt, Mutation, PatchReceipt, RewindReceipt};
    pub use crate::storage::Storage;
    /// 读取侧也要有行为证据：**摘要是这里算的**，命令层只是转发。
    pub use crate::workspace::{authorize, read_text, WorkspaceFile, WorkspaceGrant};
}

mod network_guard;
mod storage;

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
use crate::mutation::{CommandReceipt, Mutation, PatchReceipt, RewindReceipt};
use crate::storage::{Storage, StorageRecord};
use crate::network_guard::{
    check_redirect, check_target, CheckedTarget, NetworkAllowance, MAX_REDIRECTS,
};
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
    /// 签发许可时的来源。重定向换了来源就不能把认证头带过去。
    credential_origin: String,
    /// 一次性许可的 id，不是长期密钥的 id。用过即废。
    use_token_id: String,
    body: Vec<u8>,
    timeout_ms: u64,
    auth_scheme: String,
    extra_headers: HashMap<String, String>,
    status: String,
    cancel: watch::Sender<bool>,
}

/// 出网前签发的一次性许可。消费一次就从表里删掉，不能存成可重放的密钥。
struct UseToken {
    credential_id: String,
    expires_at_ms: f64,
}

struct HostState {
    host_instance_id: String,
    /// 单调钟的原点。进程活着期间只增不减。
    started_at: Instant,
    /// 未消费的一次性许可。进程退出即全部失效——不落盘。
    use_tokens: Mutex<HashMap<String, UseToken>>,
    /// App 声明的出网放行。默认全拒，不落盘。
    network: Mutex<NetworkAllowance>,
    /// 本机原子存储。写入串行，避免两条命令同时改同一条记录。
    store: Mutex<Storage>,
    /// 工作区写入与命令。检查点和写入串行都在它里面。
    mutation: Mutation,
    /// 同一密钥的刷新必须串行。密钥写入是稀有的用户动作，
    /// 一把写锁就够，不为并发写造分片。
    credential_write: Mutex<()>,
    calls: Mutex<HashMap<String, PreparedCall>>,
    roots: Mutex<HashMap<String, PathBuf>>,
}

/// 落盘根目录。这是 Host 的内部事实，**不出现在任何回执里**。
fn store_root<R: Runtime, M: Manager<R>>(app: &M) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("prologue"))
        .join("store")
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("prologue-host-tauri")
        .invoke_handler(tauri::generate_handler![
            handshake,
            read_clock,
            network_allow,
            storage_get,
            storage_list,
            storage_commit,
            storage_remove,
            storage_purge,
            storage_read_secure,
            credential_write,
            credential_inspect,
            model_network_prepare,
            model_network_execute,
            model_network_cancel,
            model_network_inspect,
            workspace_authorize,
            workspace_list,
            workspace_search,
            workspace_read,
            workspace_apply_patch,
            workspace_rewind,
            workspace_run_command,
        ])
        .setup(|app, _api| {
            app.manage(HostState {
                host_instance_id: Uuid::new_v4().to_string(),
                calls: Mutex::new(HashMap::new()),
                roots: Mutex::new(HashMap::new()),
                started_at: Instant::now(),
                use_tokens: Mutex::new(HashMap::new()),
                network: Mutex::new(NetworkAllowance::default()),
                store: Mutex::new(Storage::new(store_root(app))),
                mutation: Mutation::new(),
                credential_write: Mutex::new(()),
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
                storage: HostCapabilityState::Present,
                sandbox: HostCapabilityState::Absent,
                workspace_read: HostCapabilityState::Present,
                workspace_write: HostCapabilityState::Present,
                workspace_command: HostCapabilityState::Present,
                // 桌面原生吸入还没做。不写成有。
                resource_intake: HostCapabilityState::Absent,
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

/// App 声明它要用哪些出网通道。这是收紧，不是授权——
/// 声明了通道，地址闸照样过。
#[tauri::command]
fn network_allow(
    model: bool,
    web: bool,
    loopback: bool,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    let mut allowance = state
        .network
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    *allowance = NetworkAllowance { model, web, loopback };
    Ok(())
}

fn with_store<T>(
    state: &State<'_, HostState>,
    run: impl FnOnce(&Storage) -> Result<T, HostError>,
) -> Result<T, HostError> {
    let store = state
        .store
        .lock()
        .map_err(|_| HostError::new("STORAGE_RECONCILE_REQUIRED", "Host state is poisoned."))?;
    run(&store)
}

#[tauri::command]
fn storage_get(kind: String, id: String, state: State<'_, HostState>) -> Result<Option<StorageRecord>, HostError> {
    with_store(&state, |store| store.get(&kind, &id))
}

#[tauri::command]
fn storage_list(kind: String, limit: usize, state: State<'_, HostState>) -> Result<Vec<StorageRecord>, HostError> {
    with_store(&state, |store| store.list(&kind, limit))
}

#[tauri::command]
fn storage_commit(
    kind: String,
    id: String,
    expected_version: u64,
    metadata: serde_json::Value,
    secure_body: Option<Vec<u8>>,
    state: State<'_, HostState>,
) -> Result<StorageRecord, HostError> {
    with_store(&state, |store| {
        store.commit(&kind, &id, expected_version, metadata, secure_body)
    })
}

#[tauri::command]
fn storage_remove(
    kind: String,
    id: String,
    expected_version: u64,
    state: State<'_, HostState>,
) -> Result<StorageRecord, HostError> {
    with_store(&state, |store| store.remove(&kind, &id, expected_version))
}

#[tauri::command]
fn storage_purge(kind: String, id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    with_store(&state, |store| store.purge(&kind, &id))
}

#[tauri::command]
fn storage_read_secure(kind: String, id: String, state: State<'_, HostState>) -> Result<Vec<u8>, HostError> {
    with_store(&state, |store| store.read_secure(&kind, &id))
}

#[tauri::command]
fn workspace_apply_patch(
    root_ref: ExactRef,
    path: String,
    base_text: String,
    next_text: String,
    state: State<'_, HostState>,
) -> Result<PatchReceipt, HostError> {
    let absolute = crate::workspace::resolve_for_write(&root_ref, &path, &state.roots)?;
    state
        .mutation
        .apply_patch(&root_ref.id, &absolute, &path, &base_text, &next_text)
}

#[tauri::command]
fn workspace_rewind(
    root_ref: ExactRef,
    checkpoint_id: String,
    state: State<'_, HostState>,
) -> Result<RewindReceipt, HostError> {
    let root_ref_for_resolve = root_ref.clone();
    state.mutation.rewind(&root_ref.id, &checkpoint_id, |path| {
        crate::workspace::resolve_for_write(&root_ref_for_resolve, path, &state.roots)
    })
}

#[tauri::command]
fn workspace_run_command(
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    timeout_ms: u64,
    state: State<'_, HostState>,
) -> Result<CommandReceipt, HostError> {
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    state
        .mutation
        .run_command(&executable, &argv, &dir, &env_allowlist, timeout_ms)
}

#[tauri::command]
fn read_clock(state: State<'_, HostState>) -> Result<ClockReading, HostError> {
    Ok(read_clock_reading(&state))
}

/// 一次性许可的存活时间。prepare 到 execute 是同一个用户动作，
/// 给足余量即可；久到能被捡起来重放就失去意义了。
const USE_TOKEN_TTL_MS: f64 = 60_000.0;

#[tauri::command]
fn credential_write(
    label: String,
    secret: Vec<u8>,
    state: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    if label.is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Credential label is required.",
        ));
    }
    // 同一密钥的刷新串行。轮换中正在飞的请求已经拿着自己的许可，
    // 不会串用新旧两把钥匙。
    let _serial = state
        .credential_write
        .lock()
        .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Host state is poisoned."))?;

    let mut secret = secret;
    let result = (|| {
        let key = std::str::from_utf8(&secret)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Secret must be UTF-8."))?;
        let id = format!("cred-{}", Uuid::new_v4());
        let entry = keyring::Entry::new(KEYRING_SERVICE, &id)
            .map_err(|_| HostError::new("CREDENTIAL_WRITE_FAILED", "Keyring is unavailable."))?;

        // 空字符串是清除，不是错误。清掉之后状态就是 missing。
        if key.is_empty() {
            let _ = entry.delete_credential();
            return Ok(CredentialSnapshot {
                credential_ref: ExactRef {
                    kind: "credential".to_string(),
                    id,
                    revision: 1,
                },
                label,
                state: "missing".to_string(),
            });
        }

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

/// 查状态，不是读明文。返回值里永远没有那串字符。
#[tauri::command]
fn credential_inspect(credential_ref: ExactRef, label: String) -> Result<CredentialSnapshot, HostError> {
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    let state = match keyring::Entry::new(KEYRING_SERVICE, &credential_ref.id) {
        // 钥匙串本身开不出来：是 unavailable，不是 missing。
        // 两者对 App 的意思不同——一个该让用户重填，一个不该。
        Err(_) => "unavailable",
        Ok(entry) => match entry.get_password() {
            Ok(_) => "ready",
            Err(keyring::Error::NoEntry) => "missing",
            Err(_) => "unavailable",
        },
    };
    Ok(CredentialSnapshot {
        credential_ref,
        label,
        state: state.to_string(),
    })
}

#[tauri::command]
fn model_network_prepare(
    channel: String,
    endpoint: String,
    credential_ref: ExactRef,
    body: Vec<u8>,
    timeout_ms: u64,
    auth_scheme: String,
    extra_headers: HashMap<String, String>,
    state: State<'_, HostState>,
) -> Result<ModelNetworkHandle, HostError> {
    let allowance = *state
        .network
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if !allowance.allows(&channel) {
        return Err(HostError::new(
            "NETWORK_CHANNEL_DENIED",
            format!("Egress on the \"{channel}\" channel was never allowed for this Runtime."),
        ));
    }
    // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。
    let target = check_target(&endpoint, &allowance)?;
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    // 出网前签发一次性许可。prepared call 只握许可 id；
    // 长期密钥的 id 留在许可表里，execute 消费一次就删掉。
    let use_token_id = format!("use-{}", Uuid::new_v4());
    let now_ms = state.started_at.elapsed().as_secs_f64() * 1000.0;
    state
        .use_tokens
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?
        .insert(
            use_token_id.clone(),
            UseToken {
                credential_id: credential_ref.id,
                expires_at_ms: now_ms + USE_TOKEN_TTL_MS,
            },
        );

    let id = format!("call-{}", Uuid::new_v4());
    let (cancel, _) = watch::channel(false);
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    calls.insert(
        id.clone(),
        PreparedCall {
            endpoint: target.url.to_string(),
            credential_origin: target.origin,
            use_token_id,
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
    let (endpoint, credential_origin, use_token_id, body, timeout_ms, auth_scheme, extra_headers, mut cancel_rx) = {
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
            call.credential_origin.clone(),
            call.use_token_id.clone(),
            call.body.clone(),
            call.timeout_ms,
            call.auth_scheme.clone(),
            call.extra_headers.clone(),
            call.cancel.subscribe(),
        )
    };

    // 消费许可：从表里取走（用过即废），再核过期。
    // 重放同一个 handle 时表里已经没有它了，出网次数为零。
    let credential_id = {
        let now_ms = state.started_at.elapsed().as_secs_f64() * 1000.0;
        let token = state
            .use_tokens
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?
            .remove(&use_token_id)
            .ok_or_else(|| {
                HostError::new(
                    "CREDENTIAL_USE_TOKEN_SPENT",
                    "This request's one-time credential permit was already used or never issued.",
                )
            })?;
        if now_ms > token.expires_at_ms {
            return Err(HostError::new(
                "CREDENTIAL_USE_TOKEN_EXPIRED",
                "This request's one-time credential permit expired before dispatch.",
            ));
        }
        token.credential_id
    };

    let mut secret = read_secret(&credential_id)?;
    let mut headers = HeaderMap::new();
    apply_auth_header(&mut headers, &auth_scheme, &secret)?;
    secret.zeroize();
    apply_extra_headers(&mut headers, &extra_headers)?;
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    // 关掉自动重定向。自动跟随会把认证头一路带过去——一个 302 就能
    // 把密钥送到别的主机，或把请求引到元数据地址。所以手动跟：每一跳
    // 重新过地址闸并核来源，第一跳干净不代表后面还干净。
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Could not start HTTP client."))?;

    let allowance = *state
        .network
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;

    let started = Instant::now();
    let mut target: CheckedTarget = check_target(&endpoint, &allowance)?;
    let mut hop = 0usize;
    let response = loop {
        let attempt = tokio::select! {
            _ = wait_cancel(&mut cancel_rx) => {
                set_status(&state, &handle.id, "cancelled")?;
                return Ok("cancelled".to_string());
            }
            response = client
                .post(target.url.clone())
                .headers(headers.clone())
                .body(body.clone())
                .send() => {
                response.map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "The model request failed."))?
            }
        };

        if !attempt.status().is_redirection() {
            break attempt;
        }
        if hop >= MAX_REDIRECTS {
            set_status(&state, &handle.id, "failed")?;
            return Err(HostError::new(
                "NETWORK_TARGET_DENIED",
                "The request kept redirecting past the hop limit.",
            ));
        }
        let location = attempt
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| {
                HostError::new(
                    "MODEL_NETWORK_FAILED",
                    "The provider returned a redirect without a target.",
                )
            })?
            .to_string();
        // 换来源就在这里失败，认证头不会送到新来源去。
        target = match check_redirect(&location, &target, &credential_origin, &allowance) {
            Ok(next) => next,
            Err(error) => {
                set_status(&state, &handle.id, "failed")?;
                return Err(error);
            }
        };
        hop += 1;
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
