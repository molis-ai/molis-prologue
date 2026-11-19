//! 桌面 Host：握手、钥匙串写密钥、OpenAI-compatible HTTP 流。

mod lease;
mod mutation;
mod processes;
mod sandbox;

/// 只给同 crate 的集成测试用的窄入口。**不是公开 API**——
/// JS 侧永远经 Tauri 命令，不碰这些类型。
pub mod testing {
    pub use crate::credential::{credential_delete, credential_replace, credential_write};
    pub use crate::dispatch::{DispatchPermit, DispatchProof, close, inspect, open, settle};
    pub use crate::lease::{Lease, LeaseRecord, LeaseStore};
    pub use crate::mutation::{
        CheckpointSummary, Mutation, PatchReceipt, PathChangeReceipt, PreviewRewindOptions,
        RewindPreview, RewindReceipt,
    };
    pub use crate::processes::{
        BackgroundOutput, CommandGrants, CommandReceipt, GrantAccess, PathGrant, Processes,
    };
    pub use crate::storage::Storage;
    /// 读取侧也要有行为证据：**摘要是这里算的**，命令层只是转发。
    pub use crate::workspace::{
        WorkspaceFile, WorkspaceGrant, authorize, read_text, read_text_up_to, search,
    };
}

mod credential;
mod dispatch;
mod network_guard;
mod storage;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use prologue_host_contract::{
    AppIdentity, ClockReading, CredentialDestruction, CredentialSnapshot, ExactRef,
    HandshakeReceipt, HostCapabilityManifest, HostCapabilityState, HostCapabilityTable, HostError,
    ModelNetworkHandle, ModelNetworkInspect, ModelNetworkResponseInfo, ProtocolVersion,
    StorageBatchItem,
};

mod workspace;
use crate::mutation::{
    CheckpointSummary, Mutation, PatchReceipt, PathChangeReceipt, RewindPreview, RewindReceipt,
};
use crate::network_guard::{
    CheckedTarget, MAX_REDIRECTS, NetworkAllowance, check_redirect, check_target,
};
use crate::processes::{BackgroundOutput, CommandGrants, CommandReceipt, Processes};
use crate::storage::{Storage, StorageListPage, StorageRecord};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use futures_util::StreamExt;
use reqwest::Method;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use tauri::ipc::Channel;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::sync::watch;
use uuid::Uuid;
pub use workspace::WorkspaceGrant;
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
    method: String,
    channel: String,
    status: String,
    /// 确定没上线才是 false；其余保守 true。
    dispatched: bool,
    cancel: watch::Sender<bool>,
}

/// 出网前签发的一次性许可。消费一次就从表里删掉，不能存成可重放的密钥。
struct UseToken {
    credential_id: String,
    expires_at_ms: f64,
}

struct HostState {
    /// 这次构建真的授予了哪几档。**握手照它报。**
    grants: HostGrants,
    host_instance_id: String,
    /// 单调钟的原点。进程活着期间只增不减。
    started_at: Instant,
    /// 未消费的一次性许可。进程退出即全部失效——不落盘。
    use_tokens: Mutex<HashMap<String, UseToken>>,
    /// App 声明的出网放行。默认全拒，不落盘。
    network: Mutex<NetworkAllowance>,
    /// 本机原子存储。写入串行，避免两条命令同时改同一条记录。
    store: Mutex<Storage>,
    /// 文件修改、检查点与回退的唯一主人。
    mutation: Mutation,
    /// 进程生命周期；前台派出进阻塞线程，取消仍可同时进入。
    processes: Arc<Processes>,
    /// 同一密钥的刷新必须串行。密钥写入是稀有的用户动作，
    /// 一把写锁就够，不为并发写造分片。
    credential_write: Mutex<()>,
    /// 派出许可与回执的发号器。单调，不复用。
    next_dispatch: Mutex<u64>,
    calls: Mutex<HashMap<String, PreparedCall>>,
    /// 授权根的表，和进程主人共用一份（命令的 `PATH` 要躲开这些根）。
    roots: Arc<Mutex<HashMap<String, PathBuf>>>,
    /// 这一次的沙箱档。**默认最严**——不声明就是只读。
    sandbox: Arc<Mutex<String>>,
    /// 跨进程租约。落在 App 私有数据目录，锁在原生这一侧。
    ///
    /// `Arc`：排队等租约要丢到阻塞线程里等，取消 IPC 才能同时进来。
    leases: Arc<crate::lease::LeaseStore>,
    /// 正在排队的等待，按 JS 给的 `waitId`。取消命令翻这一位，等待当场返回。
    lease_waits: Mutex<HashMap<String, Arc<std::sync::atomic::AtomicBool>>>,
}

/// 落盘根目录。这是 Host 的内部事实，**不出现在任何回执里**。
fn store_root<R: Runtime, M: Manager<R>>(app: &M) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("prologue"))
        .join("store")
}

/// 租约只落在 App 私有数据目录。解析不到就失败，不和别人共用临时目录。
fn lease_root<R: Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, HostError> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "The lease store could not be used."))?
        .join("store")
        .join("leases"))
}

/// 检查点只落在 App 私有数据目录。解析不到就失败，不落公共临时目录。
fn checkpoint_root<R: Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, HostError> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| {
            HostError::new(
                "STORAGE_UNAVAILABLE",
                "The checkpoint store could not be used.",
            )
        })?
        .join("store")
        .join("checkpoints"))
}

/// 这次构建**真的授予了**哪几档。
///
/// 存在的理由是一条对不上的账：`permissions/default.toml` 里
/// `workspace-write` 和 `workspace-command` 是**要显式再加的两档**，
/// 而握手回执从前无条件报它们 `present`。于是 Runtime 的 `require`
/// 检查在这台 Host 上永远通过，真正的拒绝要等到第一次写盘——那时
/// 「有没有这个能力」已经被当成「有」用了一路。
///
/// 消费 App 自己写 capability 文件，所以**只有它说得出授予了哪几档**。
/// 插件问不到：Tauri 的 `RuntimeAuthority` 是 crate 私有的，`Context`
/// 上那个入口标着不稳定且只在构建期。
///
/// **默认是最小的那一档**，和 `default.toml` 对齐。这样一个什么都不说
/// 的 App 拿到的是一份诚实的表；要多的得自己开口，而它正是知道答案的
/// 那一个。说谎仍然可能——但那得是一次主动的谎，不是一个没人改得动的
/// 常量。
#[derive(Debug, Clone, Copy, Default)]
pub struct HostGrants {
    /// 加了 `prologue-host-tauri:workspace-write` 那一档。
    pub workspace_write: bool,
    /// 加了 `prologue-host-tauri:workspace-command` 那一档。
    pub workspace_command: bool,
}

impl HostGrants {
    /// 只有默认那一档。**读得了，改不了，跑不了命令。**
    pub fn default_set() -> Self {
        Self::default()
    }

    /// 默认那一档加上改文件。
    pub fn with_workspace_write(mut self) -> Self {
        self.workspace_write = true;
        self
    }

    /// 默认那一档加上跑命令。
    pub fn with_workspace_command(mut self) -> Self {
        self.workspace_command = true;
        self
    }

    fn state(granted: bool) -> HostCapabilityState {
        if granted {
            HostCapabilityState::Present
        } else {
            HostCapabilityState::Absent
        }
    }
}

/// 按默认权限档装。**改文件和跑命令报 `absent`**——要它们用
/// [`init_with_grants`]，并且记得在 capability 文件里也加上那一档。
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    init_with_grants(HostGrants::default_set())
}

/// 按这次构建**真的授予**的那几档装。
pub fn init_with_grants<R: Runtime>(grants: HostGrants) -> TauriPlugin<R> {
    Builder::new("prologue-host-tauri")
        .invoke_handler(tauri::generate_handler![
            handshake,
            read_clock,
            network_allow,
            storage_get,
            storage_list,
            sandbox_declare,
            storage_commit,
            storage_commit_batch,
            storage_remove,
            storage_purge,
            storage_discard,
            storage_read_secure,
            credential_write,
            dispatch_open,
            dispatch_close,
            dispatch_inspect,
            dispatch_settle,
            credential_replace,
            credential_delete,
            credential_inspect,
            model_network_prepare,
            model_network_execute,
            model_network_cancel,
            model_network_inspect,
            workspace_authorize,
            workspace_list,
            workspace_search,
            workspace_read,
            workspace_read_bytes,
            workspace_apply_patch,
            workspace_change_path,
            workspace_list_checkpoints,
            workspace_preview_rewind,
            workspace_rewind,
            workspace_run_command,
            workspace_cancel_command,
            workspace_start_background,
            workspace_read_background,
            workspace_wait_background,
            workspace_open_interactive,
            workspace_write_interactive,
            workspace_read_interactive,
            workspace_close_interactive,
            lease_acquire,
            lease_wait,
            lease_wait_cancel,
            lease_renew,
            lease_release,
            lease_list,
        ])
        .setup(move |app, _api| {
            let roots = Arc::new(Mutex::new(HashMap::new()));
            let sandbox = Arc::new(Mutex::new("read-only".to_string()));
            app.manage(HostState {
                grants,
                host_instance_id: Uuid::new_v4().to_string(),
                calls: Mutex::new(HashMap::new()),
                roots: Arc::clone(&roots),
                started_at: Instant::now(),
                use_tokens: Mutex::new(HashMap::new()),
                network: Mutex::new(NetworkAllowance::default()),
                store: Mutex::new(Storage::new(store_root(app))),
                mutation: Mutation::with_checkpoint_dir(Some(checkpoint_root(app)?)),
                processes: Arc::new(
                    Processes::with_roots(roots).with_sandbox(Arc::clone(&sandbox)),
                ),
                credential_write: Mutex::new(()),
                next_dispatch: Mutex::new(1),
                sandbox,
                leases: Arc::new(crate::lease::LeaseStore::open(lease_root(app)?)?),
                lease_waits: Mutex::new(HashMap::new()),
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
                /*
                 * **照这次构建真的授予的那几档报。**
                 *
                 * 这两样在 `default.toml` 里是要显式再加的档。从前
                 * 无条件报 `present`，于是 `require` 那道门在这台 Host
                 * 上永远通过，真正的拒绝要等到第一次写盘。
                 */
                workspace_write: HostGrants::state(state.grants.workspace_write),
                workspace_command: HostGrants::state(state.grants.workspace_command),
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
    mcp: bool,
    loopback: bool,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    let mut allowance = state
        .network
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    *allowance = NetworkAllowance {
        model,
        web,
        mcp,
        loopback,
    };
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

/// Reserved internal kinds owned by native Host subsystems (such as the dispatch fence)
/// cannot be read, forged, or wiped through generic JS storage IPC commands.
fn reject_reserved_storage_kind(kind: &str) -> Result<(), HostError> {
    if kind.eq_ignore_ascii_case("dispatch") {
        return Err(HostError::new(
            "STORAGE_KEY_INVALID",
            "That storage kind is reserved for the native Host.",
        ));
    }
    Ok(())
}

#[tauri::command]
fn storage_get(
    kind: String,
    id: String,
    state: State<'_, HostState>,
) -> Result<Option<StorageRecord>, HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.get(&kind, &id))
}

#[tauri::command]
fn storage_list(
    kind: String,
    limit: usize,
    cursor: Option<String>,
    state: State<'_, HostState>,
) -> Result<StorageListPage, HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.list(&kind, limit, cursor.as_deref()))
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
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| {
        store.commit(&kind, &id, expected_version, metadata, secure_body)
    })
}

/// 一批要么全成要么全不成。逐条提交会留下半张表。
/// JS 声明这一次的沙箱档。**收紧，不是授权**——Host 自己那道仍独立生效。
///
/// 声明之后，每一次写和跑命令之前都再核一遍：只在开始核一次，等于把
/// 跨过边界之后的每一步都放行了。
#[tauri::command]
fn sandbox_declare(posture: String, state: State<'_, HostState>) -> Result<(), HostError> {
    if !matches!(
        posture.as_str(),
        "read-only" | "workspace-write" | "danger-full-access"
    ) {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "That is not a sandbox posture this Host knows.",
        ));
    }
    let mut held = state
        .sandbox
        .lock()
        .map_err(|_| HostError::new("RUNTIME_OPTIONS_INVALID", "Host state is poisoned."))?;
    *held = posture;
    Ok(())
}

#[tauri::command]
fn storage_commit_batch(
    items: Vec<StorageBatchItem>,
    state: State<'_, HostState>,
) -> Result<Vec<StorageRecord>, HostError> {
    for one in &items {
        reject_reserved_storage_kind(&one.kind)?;
    }
    with_store(&state, |store| {
        store.commit_batch(
            items
                .iter()
                .map(|one| {
                    (
                        one.kind.clone(),
                        one.id.clone(),
                        one.expected_version,
                        one.metadata.clone(),
                        one.secure_body.clone(),
                    )
                })
                .collect(),
        )
    })
}

#[tauri::command]
fn storage_remove(
    kind: String,
    id: String,
    expected_version: u64,
    state: State<'_, HostState>,
) -> Result<StorageRecord, HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.remove(&kind, &id, expected_version))
}

#[tauri::command]
fn storage_purge(kind: String, id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.purge(&kind, &id))
}

#[tauri::command]
fn storage_discard(
    kind: String,
    id: String,
    sync_directory: bool,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.discard(&kind, &id, sync_directory))
}

#[tauri::command]
fn storage_read_secure(
    kind: String,
    id: String,
    state: State<'_, HostState>,
) -> Result<Vec<u8>, HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.read_secure(&kind, &id))
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Mirrors the existing Host wire operation; grouping would change its contract"
)]
fn workspace_apply_patch(
    root_ref: ExactRef,
    path: String,
    base_exists: bool,
    base_text: String,
    next_text: String,
    session_id: Option<String>,
    run_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<PatchReceipt, HostError> {
    let _access = crate::sandbox::write_access(&state.sandbox)?;
    let root = crate::workspace::resolve_for_write(&root_ref, ".", &state.roots)?;
    let absolute = crate::workspace::resolve_for_write(&root_ref, &path, &state.roots)?;
    state.mutation.apply_patch(
        &root,
        &absolute,
        &path,
        base_exists,
        &base_text,
        &next_text,
        session_id.as_deref(),
        run_id.as_deref(),
    )
}

#[tauri::command]
fn workspace_list_checkpoints(
    root_ref: ExactRef,
    session_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<Vec<CheckpointSummary>, HostError> {
    let root = crate::workspace::resolve_for_write(&root_ref, ".", &state.roots)?;
    state
        .mutation
        .list_checkpoints(&root, session_id.as_deref())
}

#[tauri::command]
fn workspace_preview_rewind(
    root_ref: ExactRef,
    checkpoint_id: String,
    session_id: Option<String>,
    include_contents: Option<bool>,
    max_bytes: Option<u64>,
    state: State<'_, HostState>,
) -> Result<RewindPreview, HostError> {
    let root = crate::workspace::resolve_for_write(&root_ref, ".", &state.roots)?;
    let options = crate::mutation::PreviewRewindOptions {
        session_id,
        include_contents: include_contents == Some(true),
        max_bytes,
    };
    state
        .mutation
        .preview_rewind_with(&root, &checkpoint_id, options, |path| {
            crate::workspace::resolve_for_write(&root_ref, path, &state.roots)
        })
}

#[tauri::command]
fn workspace_change_path(
    root_ref: ExactRef,
    path: String,
    to: Option<String>,
    session_id: Option<String>,
    run_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<PathChangeReceipt, HostError> {
    let absolute = crate::workspace::resolve_for_write(&root_ref, &path, &state.roots)?;
    // 挪过去那一头**也走同一道解析**：只核来源的话，一次移动就成了
    // 往授权根外面写东西的办法。
    let target = match to.as_deref() {
        Some(one) => Some((
            crate::workspace::resolve_for_write(&root_ref, one, &state.roots)?,
            one,
        )),
        None => None,
    };
    let _access = crate::sandbox::write_access(&state.sandbox)?;
    let root = crate::workspace::resolve_for_write(&root_ref, ".", &state.roots)?;
    state.mutation.change_path(
        &root,
        &absolute,
        &path,
        target
            .as_ref()
            .map(|(absolute, path)| (absolute.as_path(), *path)),
        session_id.as_deref(),
        run_id.as_deref(),
    )
}

#[tauri::command]
fn workspace_rewind(
    root_ref: ExactRef,
    checkpoint_id: String,
    expect_preview: Option<String>,
    session_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<RewindReceipt, HostError> {
    let _access = crate::sandbox::write_access(&state.sandbox)?;
    let root = crate::workspace::resolve_for_write(&root_ref, ".", &state.roots)?;
    let root_ref_for_resolve = root_ref.clone();
    state.mutation.rewind_with(
        &root,
        &checkpoint_id,
        expect_preview.as_deref(),
        session_id.as_deref(),
        |path| crate::workspace::resolve_for_write(&root_ref_for_resolve, path, &state.roots),
    )
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Mirrors the existing Host wire operation; grouping would change its contract"
)]
fn workspace_start_background(
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    timeout_ms: u64,
    command_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    // 后台没有超时那一档：它就是「不等」。参数留着是为了和前台同形，
    // 少一个键会让线上两条路的形状对不上。
    let _ = timeout_ms;
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    let id = command_id.unwrap_or_else(|| format!("bg-{}", uuid::Uuid::new_v4()));
    let held = state
        .processes
        .start_background(&executable, &argv, &dir, &env_allowlist, &id)?;
    Ok(serde_json::json!({ "commandId": held }))
}

#[tauri::command]
fn workspace_read_background(
    command_id: String,
    cursor: usize,
    state: State<'_, HostState>,
) -> Result<BackgroundOutput, HostError> {
    state.processes.read_background(&command_id, cursor)
}

#[tauri::command]
async fn workspace_wait_background(
    command_id: String,
    state: State<'_, HostState>,
) -> Result<CommandReceipt, HostError> {
    let processes = Arc::clone(&state.processes);
    tauri::async_runtime::spawn_blocking(move || processes.wait_background(&command_id))
        .await
        .map_err(|_| HostError::new("COMMAND_FAILED", "The background wait task did not finish."))?
}

#[tauri::command]
fn workspace_open_interactive(
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    command_id: Option<String>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    let id = command_id.unwrap_or_else(|| format!("pty-{}", uuid::Uuid::new_v4()));
    let held = state
        .processes
        .open_interactive(&executable, &argv, &dir, &env_allowlist, &id)?;
    Ok(serde_json::json!({ "sessionId": held }))
}

#[tauri::command]
fn workspace_write_interactive(
    session_id: String,
    text: String,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    state.processes.write_interactive(&session_id, &text)
}

#[tauri::command]
fn workspace_read_interactive(
    session_id: String,
    cursor: usize,
    state: State<'_, HostState>,
) -> Result<BackgroundOutput, HostError> {
    state.processes.read_background(&session_id, cursor)
}

#[tauri::command]
fn workspace_close_interactive(
    session_id: String,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    state.processes.close_interactive(&session_id)
}

#[tauri::command]
fn lease_acquire(
    resource: String,
    ttl_ms: f64,
    state: State<'_, HostState>,
) -> Result<crate::lease::Lease, HostError> {
    state.leases.acquire(&resource, ttl_ms)
}

#[tauri::command]
async fn lease_wait(
    resource: String,
    ttl_ms: f64,
    timeout_ms: f64,
    wait_id: String,
    state: State<'_, HostState>,
) -> Result<crate::lease::Lease, HostError> {
    use std::sync::atomic::{AtomicBool, Ordering};
    if wait_id.is_empty() || wait_id.len() > 128 {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Lease waitId is invalid.",
        ));
    }
    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut waits = state
            .lease_waits
            .lock()
            .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "Host state is poisoned."))?;
        if waits.contains_key(&wait_id) {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "That lease waitId is already waiting.",
            ));
        }
        waits.insert(wait_id.clone(), Arc::clone(&flag));
    }
    let leases = Arc::clone(&state.leases);
    let check = Arc::clone(&flag);
    let result = tauri::async_runtime::spawn_blocking(move || {
        leases.wait(&resource, ttl_ms, timeout_ms, &|| {
            check.load(Ordering::SeqCst)
        })
    })
    .await
    .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "The lease wait task did not finish."));
    if let Ok(mut waits) = state.lease_waits.lock() {
        waits.remove(&wait_id);
    }
    result?
}

/// 取消一次排队。**已经拿到的那份由 JS 当场放开**——这里只翻位。
#[tauri::command]
fn lease_wait_cancel(wait_id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    use std::sync::atomic::Ordering;
    let waits = state
        .lease_waits
        .lock()
        .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "Host state is poisoned."))?;
    if let Some(flag) = waits.get(&wait_id) {
        flag.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
fn lease_renew(
    lease_id: String,
    ttl_ms: f64,
    state: State<'_, HostState>,
) -> Result<crate::lease::Lease, HostError> {
    state.leases.renew(&lease_id, ttl_ms)
}

#[tauri::command]
fn lease_release(lease_id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    state.leases.release(&lease_id)
}

#[tauri::command]
fn lease_list(state: State<'_, HostState>) -> Result<Vec<crate::lease::LeaseRecord>, HostError> {
    state.leases.list()
}

#[tauri::command]
fn workspace_cancel_command(
    command_id: String,
    state: State<'_, HostState>,
) -> Result<bool, HostError> {
    state.processes.cancel_command(&command_id)
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Mirrors the existing Host wire operation; grouping would change its contract"
)]
async fn workspace_run_command(
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    timeout_ms: u64,
    command_id: Option<String>,
    grants: Option<CommandGrants>,
    state: State<'_, HostState>,
) -> Result<CommandReceipt, HostError> {
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    let processes = Arc::clone(&state.processes);
    tauri::async_runtime::spawn_blocking(move || {
        processes.run_command(
            &executable,
            &argv,
            &dir,
            &env_allowlist,
            timeout_ms,
            command_id.as_deref(),
            grants.as_ref(),
        )
    })
    .await
    .map_err(|_| HostError::new("COMMAND_FAILED", "The command task did not finish."))?
}

#[tauri::command]
fn read_clock(state: State<'_, HostState>) -> Result<ClockReading, HostError> {
    Ok(read_clock_reading(&state))
}

/// 一次性许可的存活时间。prepare 到 execute 是同一个用户动作，
/// 给足余量即可；久到能被捡起来重放就失去意义了。
const USE_TOKEN_TTL_MS: f64 = 60_000.0;

/// 单调取号。**不复用**——复用的号码会让两笔回执撞成一个。
fn next_dispatch(state: &State<'_, HostState>) -> Result<u64, HostError> {
    let mut held = state
        .next_dispatch
        .lock()
        .map_err(|_| HostError::new("HOST_RESPONSE_INVALID", "Host state is poisoned."))?;
    *held += 1;
    Ok(*held)
}

fn store_of<'a>(
    state: &'a State<'_, HostState>,
) -> Result<std::sync::MutexGuard<'a, Storage>, HostError> {
    state
        .store
        .lock()
        .map_err(|_| HostError::new("HOST_RESPONSE_INVALID", "Host state is poisoned."))
}

#[tauri::command]
fn dispatch_open(
    fingerprint: String,
    policy_receipt: String,
    ttl_ms: f64,
    state: State<'_, HostState>,
) -> Result<dispatch::DispatchPermit, HostError> {
    let id = next_dispatch(&state)?;
    let now = state.started_at.elapsed().as_secs_f64() * 1000.0;
    dispatch::open(
        &*store_of(&state)?,
        &fingerprint,
        &policy_receipt,
        ttl_ms,
        now,
        id,
    )
}

#[tauri::command]
fn dispatch_close(
    permit: dispatch::DispatchPermit,
    ok: bool,
    state: State<'_, HostState>,
) -> Result<dispatch::DispatchReceipt, HostError> {
    let id = next_dispatch(&state)?;
    let now = state.started_at.elapsed().as_secs_f64() * 1000.0;
    dispatch::close(&*store_of(&state)?, &permit, ok, now, id)
}

#[tauri::command]
fn dispatch_inspect(
    fingerprint: String,
    state: State<'_, HostState>,
) -> Result<dispatch::DispatchReceipt, HostError> {
    dispatch::inspect(&*store_of(&state)?, &fingerprint)
}

#[tauri::command]
fn dispatch_settle(
    fingerprint: String,
    proof: dispatch::DispatchProof,
    state: State<'_, HostState>,
) -> Result<dispatch::DispatchReceipt, HostError> {
    dispatch::settle(&*store_of(&state)?, &fingerprint, &proof)
}

#[tauri::command]
fn credential_write(
    label: String,
    secret: Vec<u8>,
    state: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    credential::credential_write(label, secret, &state.credential_write)
}

#[tauri::command]
fn credential_replace(
    credential_ref: ExactRef,
    secret: Vec<u8>,
    expected_version: Option<u64>,
    state: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    credential::credential_replace(
        credential_ref,
        secret,
        expected_version,
        &state.credential_write,
    )
}

#[tauri::command]
fn credential_delete(
    credential_ref: ExactRef,
    state: State<'_, HostState>,
) -> Result<CredentialDestruction, HostError> {
    credential::credential_delete(credential_ref, &state.credential_write)
}

#[tauri::command]
fn credential_inspect(
    credential_ref: ExactRef,
    label: String,
) -> Result<CredentialSnapshot, HostError> {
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
    let version = credential::current_version(&credential_ref.id);
    Ok(CredentialSnapshot {
        credential_ref,
        label,
        state: state.to_string(),
        version,
    })
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Mirrors the existing Host wire operation; grouping would change its contract"
)]
fn model_network_prepare(
    channel: String,
    endpoint: String,
    credential_ref: Option<ExactRef>,
    body: Vec<u8>,
    timeout_ms: u64,
    auth_scheme: String,
    extra_headers: HashMap<String, String>,
    method: Option<String>,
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
    let method = match method.as_deref() {
        None | Some("POST") => "POST".to_string(),
        Some("DELETE") if channel == "mcp" => "DELETE".to_string(),
        _ => {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                "That HTTP method is not allowed on this network channel.",
            ));
        }
    };
    if channel == "model" && auth_scheme == "none" {
        return Err(HostError::new(
            "MODEL_NETWORK_FAILED",
            "Egress on the \"model\" channel needs a credential.",
        ));
    }
    // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。
    let target = check_target(&endpoint, &allowance)?;
    let credential_id = match credential_ref {
        None => {
            if channel == "model" {
                return Err(HostError::new(
                    "MODEL_NETWORK_FAILED",
                    format!("Egress on the \"{channel}\" channel needs a credential."),
                ));
            }
            String::new()
        }
        Some(credential_ref) => {
            if credential_ref.kind != "credential" {
                return Err(HostError::new(
                    "RUNTIME_OPTIONS_INVALID",
                    "credentialRef is invalid.",
                ));
            }
            credential_ref.id
        }
    };
    // 出网前签发一次性许可。prepared call 只握许可 id；
    // 长期密钥的 id 留在许可表里，execute 消费一次就删掉。
    // 没钥匙的那一次也签一张——派出栅栏对两种出网一视同仁。
    let use_token_id = format!("use-{}", Uuid::new_v4());
    let now_ms = state.started_at.elapsed().as_secs_f64() * 1000.0;
    state
        .use_tokens
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?
        .insert(
            use_token_id.clone(),
            UseToken {
                credential_id,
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
            method,
            channel,
            status: "prepared".to_string(),
            dispatched: false,
            cancel,
        },
    );
    Ok(ModelNetworkHandle { id })
}

#[derive(serde::Serialize)]
#[serde(tag = "type")]
enum ModelNetworkTransportEvent {
    #[serde(rename = "response")]
    Response { info: ModelNetworkResponseInfo },
    #[serde(rename = "chunk")]
    Chunk { text: String },
    /// 正文按**字节**交，base64 编着走。
    ///
    /// 这条 IPC 是 JSON 的，一份一兆的音频编成数字数组是四兆多，base64
    /// 是一点四兆。**要字节的那一次一个 `chunk` 都不发**——半份解码过的
    /// 音频不是坏掉的音频，它是一份别的东西，而坏在哪要到播放才看得出来。
    #[serde(rename = "bytes")]
    Bytes { base64: String },
    #[serde(rename = "finished")]
    Finished { outcome: String },
}

fn send_network_event(
    on_frame: &Channel<ModelNetworkTransportEvent>,
    event: ModelNetworkTransportEvent,
) -> Result<(), HostError> {
    on_frame
        .send(event)
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Could not deliver stream frames."))
}

fn finish_network(
    on_frame: &Channel<ModelNetworkTransportEvent>,
    outcome: &'static str,
) -> Result<String, HostError> {
    send_network_event(
        on_frame,
        ModelNetworkTransportEvent::Finished {
            outcome: outcome.to_string(),
        },
    )?;
    Ok(outcome.to_string())
}

#[tauri::command]
async fn model_network_execute(
    handle: ModelNetworkHandle,
    on_frame: Channel<ModelNetworkTransportEvent>,
    with_response: Option<bool>,
    // 这一次要不要按字节交。不给就是原来的行为（文本）。
    binary: Option<bool>,
    state: State<'_, HostState>,
) -> Result<String, HostError> {
    let with_response = with_response.unwrap_or(false);
    let binary = binary.unwrap_or(false);
    let (
        endpoint,
        credential_origin,
        use_token_id,
        body,
        timeout_ms,
        auth_scheme,
        extra_headers,
        method,
        channel,
        already_cancelled,
        mut cancel_rx,
    ) = {
        let calls = state
            .calls
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        let call = calls.get(&handle.id).ok_or_else(|| {
            HostError::new("MODEL_NETWORK_FAILED", "Unknown model network handle.")
        })?;
        (
            call.endpoint.clone(),
            call.credential_origin.clone(),
            call.use_token_id.clone(),
            call.body.clone(),
            call.timeout_ms,
            call.auth_scheme.clone(),
            call.extra_headers.clone(),
            call.method.clone(),
            call.channel.clone(),
            call.status == "cancelled",
            call.cancel.subscribe(),
        )
    };

    // 消费许可：从表里取走（用过即废），再核过期。
    // 重放同一个 handle 时表里已经没有它了，出网次数为零。
    // **先占许可，再改成 running**：重复执行被拒时必须留下原来的终态。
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
    if already_cancelled || *cancel_rx.borrow() {
        set_status(&state, &handle.id, "cancelled")?;
        return finish_network(&on_frame, "cancelled");
    }
    set_status(&state, &handle.id, "running")?;

    // running 之后任何失败都要结束 PreparedCall；cancelled / dispatched 不改写。
    let executed = async {
        let mut headers = HeaderMap::new();
        if auth_scheme == "none" {
            apply_auth_header(&mut headers, &auth_scheme, "")?;
        } else {
            let mut secret = credential::read_secret(&credential_id)?;
            apply_auth_header(&mut headers, &auth_scheme, &secret)?;
            secret.zeroize();
        }
        apply_extra_headers(&mut headers, &extra_headers)?;
        /*
         * **JSON 是默认，不是强制。**
         *
         * 原来这一句无条件盖上去，于是调用方在 extra_headers 里明写的
         * 类型会被**静默丢掉**——它以为自己声明了 multipart，发出去的
         * 仍然标着 JSON，而对方按标着的那个解。
         *
         * 现在只在没人说过的时候填。和 Node Host 那侧同一条语义——
         * 两个 Host 认同一份合同。
         */
        if !headers.contains_key(CONTENT_TYPE) {
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        }

        let http_method = if method == "DELETE" {
            Method::DELETE
        } else {
            Method::POST
        };

        // 关掉自动重定向。自动跟随会把认证头一路带过去——一个 302 就能
        // 把密钥送到别的主机，或把请求引到元数据地址。所以手动跟：每一跳
        // 重新过地址闸并核来源，第一跳干净不代表后面还干净。
        let allowance = *state
            .network
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        if !allowance.allows(&channel) {
            return Err(HostError::new(
                "NETWORK_CHANNEL_DENIED",
                format!("Egress on the \"{channel}\" channel is not allowed for this Runtime."),
            ));
        }

        let started = Instant::now();
        let mut target: CheckedTarget = check_target(&endpoint, &allowance)?;
        let mut hop = 0usize;
        let response = loop {
            if *cancel_rx.borrow() {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            let remaining = Duration::from_millis(timeout_ms).checked_sub(started.elapsed())
                .filter(|remaining| !remaining.is_zero())
                .ok_or_else(|| HostError::new("MODEL_NETWORK_FAILED", "The model request timed out."))?;
            let addresses = tokio::select! {
                _ = wait_cancel(&mut cancel_rx) => {
                    set_status(&state, &handle.id, "cancelled")?;
                    return finish_network(&on_frame, "cancelled");
                }
                resolved = tokio::time::timeout(remaining, crate::network_guard::resolve_target(&target, &allowance)) =>
                    resolved.map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "The model request timed out."))??,
            };
            let remaining = Duration::from_millis(timeout_ms).checked_sub(started.elapsed())
                .filter(|remaining| !remaining.is_zero())
                .ok_or_else(|| HostError::new("MODEL_NETWORK_FAILED", "The model request timed out."))?;
            let client = reqwest::Client::builder()
                .no_proxy()
                .resolve_to_addrs(target.url.host_str().expect("checked host"), &addresses)
                .timeout(remaining)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Could not start HTTP client."))?;
            if *cancel_rx.borrow() {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            mark_dispatched(&state, &handle.id)?;
            let attempt = tokio::select! {
                _ = wait_cancel(&mut cancel_rx) => {
                    set_status(&state, &handle.id, "cancelled")?;
                    return finish_network(&on_frame, "cancelled");
                }
                response = client
                    .request(http_method.clone(), target.url.clone())
                    .headers(headers.clone())
                    .body(body.clone())
                    .send() => {
                    response.map_err(|_| {
                        let _ = set_status(&state, &handle.id, "failed");
                        HostError::new("MODEL_NETWORK_FAILED", "The model request failed.")
                    })?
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

        if *cancel_rx.borrow() {
            set_status(&state, &handle.id, "cancelled")?;
            return finish_network(&on_frame, "cancelled");
        }
        if with_response {
            let info = read_response_info(&response, &channel)?;
            on_frame
                .send(ModelNetworkTransportEvent::Response { info })
                .map_err(|_| {
                    HostError::new(
                        "MODEL_NETWORK_FAILED",
                        "Could not deliver response metadata.",
                    )
                })?;
        }
        if !response.status().is_success() && !with_response {
            set_status(&state, &handle.id, "failed")?;
            return Err(HostError::new(
                "MODEL_HTTP_ERROR",
                format!(
                    "The model provider rejected the request ({}).",
                    response.status().as_u16()
                ),
            ));
        }

        let mut decoder = Utf8Stream::new();
        let mut stream = response.bytes_stream();
        while let Some(chunk) = tokio::select! {
            _ = wait_cancel(&mut cancel_rx) => {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            next = stream.next() => next,
        } {
            if *cancel_rx.borrow() {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            if started.elapsed() > Duration::from_millis(timeout_ms) {
                set_status(&state, &handle.id, "failed")?;
                return Err(HostError::new(
                    "MODEL_NETWORK_FAILED",
                    "The model request timed out.",
                ));
            }
            let bytes = chunk.map_err(|_| {
                let _ = set_status(&state, &handle.id, "failed");
                HostError::new("MODEL_NETWORK_FAILED", "The model stream broke.")
            })?;
            if binary {
                if bytes.is_empty() {
                    continue;
                }
                send_network_event(
                    &on_frame,
                    ModelNetworkTransportEvent::Bytes {
                        base64: BASE64.encode(&bytes),
                    },
                )?;
                continue;
            }
            let text = decoder.push(&bytes);
            if text.is_empty() {
                continue;
            }
            send_network_event(&on_frame, ModelNetworkTransportEvent::Chunk { text })?;
        }

        if *cancel_rx.borrow() {
            set_status(&state, &handle.id, "cancelled")?;
            return finish_network(&on_frame, "cancelled");
        }
        // 解码器手里可能还压着半个字符，收尾时送出去。
        //
        // **按字节那条路走到这儿是空的**：那条路一次都没喂过解码器。
        // 不为它加一道判断——一道永远不改变结果的判断和没有它一样。
        let tail = decoder.finish();
        if !tail.is_empty() {
            send_network_event(&on_frame, ModelNetworkTransportEvent::Chunk { text: tail })?;
        }
        if *cancel_rx.borrow() {
            set_status(&state, &handle.id, "cancelled")?;
            return finish_network(&on_frame, "cancelled");
        }

        set_status(&state, &handle.id, "completed")?;
        finish_network(&on_frame, "completed")
    }
    .await;
    match executed {
        Ok(outcome) => Ok(outcome),
        Err(error) => {
            let _ = set_status(&state, &handle.id, "failed");
            Err(error)
        }
    }
}

#[tauri::command]
fn model_network_cancel(
    handle: ModelNetworkHandle,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if let Some(call) = calls.get_mut(&handle.id) {
        if call.status != "completed" && call.status != "failed" {
            call.status = "cancelled".to_string();
        }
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
    Ok(match calls.get(&handle.id) {
        Some(call) => ModelNetworkInspect {
            status: call.status.clone(),
            dispatched: call.dispatched,
            retryable: false,
            retry_after_ms: None,
        },
        None => ModelNetworkInspect {
            status: "failed".to_string(),
            dispatched: true,
            retryable: false,
            retry_after_ms: None,
        },
    })
}

fn apply_auth_header(headers: &mut HeaderMap, scheme: &str, secret: &str) -> Result<(), HostError> {
    if scheme == "none" {
        return Ok(());
    }
    if scheme == "x-api-key" || scheme == "x-goog-api-key" {
        let name = if scheme == "x-api-key" {
            HeaderName::from_static("x-api-key")
        } else {
            HeaderName::from_static("x-goog-api-key")
        };
        let mut value = HeaderValue::from_str(secret)
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "API key header was invalid."))?;
        value.set_sensitive(true);
        headers.insert(name, value);
        return Ok(());
    }
    let mut auth = format!("Bearer {secret}");
    let header_value = HeaderValue::from_str(&auth);
    auth.zeroize();
    let mut value = header_value
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Authorization header was invalid."))?;
    value.set_sensitive(true);
    headers.insert(AUTHORIZATION, value);
    Ok(())
}

fn apply_extra_headers(
    headers: &mut HeaderMap,
    extra: &HashMap<String, String>,
) -> Result<(), HostError> {
    for (name, value) in extra {
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "authorization"
                | "x-api-key"
                | "x-goog-api-key"
                | "cookie"
                | "proxy-authorization"
                | "host"
                | "transfer-encoding"
                | "content-length"
        ) {
            continue;
        }
        let header_name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| {
            HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "An extra header name was invalid.",
            )
        })?;
        let header_value = HeaderValue::from_str(value).map_err(|_| {
            HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "An extra header value was invalid.",
            )
        })?;
        headers.insert(header_name, header_value);
    }
    Ok(())
}

fn set_status(state: &HostState, id: &str, status: &str) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if let Some(call) = calls.get_mut(id)
        && (call.status != "cancelled" || status == "cancelled")
    {
        call.status = status.to_string();
    }
    Ok(())
}

fn mark_dispatched(state: &HostState, id: &str) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if let Some(call) = calls.get_mut(id) {
        call.dispatched = true;
    }
    Ok(())
}

const MAX_RESPONSE_CONTENT_TYPE_CHARS: usize = 256;
const MAX_RESPONSE_SESSION_ID_CHARS: usize = 4096;

fn bounded_header(
    value: Option<&HeaderValue>,
    limit: usize,
    label: &'static str,
) -> Result<Option<String>, HostError> {
    let Some(value) = value else {
        return Ok(None);
    };
    let text = value.to_str().map_err(|_| {
        HostError::new(
            "MODEL_NETWORK_FAILED",
            format!("The HTTP {label} was not usable."),
        )
    })?;
    if text.len() > limit {
        return Err(HostError::new(
            "MODEL_NETWORK_FAILED",
            format!("The HTTP {label} was too large to accept."),
        ));
    }
    Ok(Some(text.to_string()))
}

fn read_response_info(
    response: &reqwest::Response,
    network_channel: &str,
) -> Result<ModelNetworkResponseInfo, HostError> {
    Ok(ModelNetworkResponseInfo {
        status: response.status().as_u16(),
        content_type: bounded_header(
            response.headers().get(CONTENT_TYPE),
            MAX_RESPONSE_CONTENT_TYPE_CHARS,
            "content type",
        )?,
        mcp_session_id: if network_channel == "mcp" {
            bounded_header(
                response.headers().get("mcp-session-id"),
                MAX_RESPONSE_SESSION_ID_CHARS,
                "session id",
            )?
        } else {
            None
        },
    })
}

struct Utf8Stream {
    leftover: Vec<u8>,
}

impl Utf8Stream {
    fn new() -> Self {
        Self {
            leftover: Vec::new(),
        }
    }

    fn push(&mut self, bytes: &[u8]) -> String {
        self.leftover.extend_from_slice(bytes);
        decode_utf8_prefix(&mut self.leftover, false)
    }

    fn finish(&mut self) -> String {
        decode_utf8_prefix(&mut self.leftover, true)
    }
}

fn decode_utf8_prefix(buf: &mut Vec<u8>, finish: bool) -> String {
    let mut out = String::new();
    loop {
        match std::str::from_utf8(buf) {
            Ok(text) => {
                out.push_str(text);
                buf.clear();
                return out;
            }
            Err(error) => {
                let valid = error.valid_up_to();
                if valid > 0 {
                    out.push_str(std::str::from_utf8(&buf[..valid]).unwrap_or(""));
                    buf.drain(..valid);
                    continue;
                }
                match error.error_len() {
                    Some(len) => {
                        out.push('\u{FFFD}');
                        let skip = len.min(buf.len()).max(1);
                        buf.drain(..skip);
                    }
                    None => {
                        if finish && !buf.is_empty() {
                            out.push('\u{FFFD}');
                            buf.clear();
                        }
                        return out;
                    }
                }
            }
        }
    }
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

/// 给受信任消费 App 原生代码的公开授权入口。
///
/// 调用方必须先核验用户已授权该目录。本函数不替 App 判断信任，
/// 只把已经核过的目录登进当前插件的同一份根表。
///
/// 插件未安装、目录不存在或不是目录时明确失败。回执和错误不含原始路径。
pub fn authorize_workspace<R: Runtime>(
    app: &AppHandle<R>,
    path: PathBuf,
) -> Result<WorkspaceGrant, HostError> {
    let state = app.try_state::<HostState>().ok_or_else(|| {
        HostError::new(
            "HOST_TRANSPORT_UNAVAILABLE",
            "The desktop Host is not installed in this app.",
        )
    })?;
    let Some(text) = path.to_str() else {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "path is required.",
        ));
    };
    workspace::authorize(text.to_string(), &state.roots)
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
    max_bytes: Option<u64>,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceFile, HostError> {
    workspace::read_text_up_to(root_ref, path, max_bytes, &state.roots)
}

#[tauri::command]
fn workspace_read_bytes(
    root_ref: ExactRef,
    path: String,
    offset: u64,
    length: u64,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceBytes, HostError> {
    workspace::read_bytes(root_ref, path, offset, length, &state.roots)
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

#[cfg(test)]
mod credential_to_network {
    use super::{
        AUTHORIZATION, ExactRef, HeaderMap, HeaderName, Mutex, Uuid, apply_auth_header, credential,
    };
    use zeroize::Zeroize;

    struct SyntheticCredential {
        credential_ref: ExactRef,
        lock: Mutex<()>,
    }

    impl SyntheticCredential {
        fn write(secret: &str) -> Self {
            let lock = Mutex::new(());
            let snapshot = credential::credential_write(
                format!("prologue-test-{}", Uuid::new_v4()),
                secret.as_bytes().to_vec(),
                &lock,
            )
            .expect("synthetic credential_write must succeed on the real keychain");
            Self {
                credential_ref: snapshot.credential_ref,
                lock,
            }
        }

        fn replace(&self, secret: &str, expected_version: u64) {
            credential::credential_replace(
                self.credential_ref.clone(),
                secret.as_bytes().to_vec(),
                Some(expected_version),
                &self.lock,
            )
            .expect("synthetic credential_replace must succeed");
        }

        fn delete(&self) {
            credential::credential_delete(self.credential_ref.clone(), &self.lock)
                .expect("synthetic credential_delete must succeed");
        }

        fn network_headers(&self, scheme: &str) -> HeaderMap {
            let mut secret =
                credential::read_secret(&self.credential_ref.id).expect("production read_secret");
            let mut headers = HeaderMap::new();
            let applied = apply_auth_header(&mut headers, scheme, &secret);
            secret.zeroize();
            applied.expect("production apply_auth_header");
            headers
        }
    }

    impl Drop for SyntheticCredential {
        fn drop(&mut self) {
            let _ = credential::credential_delete(self.credential_ref.clone(), &self.lock);
        }
    }

    fn header_text(headers: &HeaderMap, name: HeaderName) -> String {
        headers
            .get(&name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .to_string()
    }

    fn assert_header_matches(headers: &HeaderMap, name: HeaderName, expected: &str) {
        let mut got = header_text(headers, name.clone());
        let had_newline = got.contains('\n');
        let matched = got == expected;
        got.zeroize();
        if had_newline {
            panic!("{} header contained a newline", name);
        }
        if !matched {
            panic!("{} header did not match the written secret", name);
        }
    }

    #[test]
    fn versioned_write_feeds_x_api_key_and_bearer_without_storage_prefix() {
        let mut secret = format!("sk-test-{}", Uuid::new_v4());
        let held = SyntheticCredential::write(&secret);

        let api_headers = held.network_headers("x-api-key");
        assert_header_matches(&api_headers, HeaderName::from_static("x-api-key"), &secret);

        let bearer_headers = held.network_headers("bearer");
        let mut bearer_expected = format!("Bearer {secret}");
        assert_header_matches(&bearer_headers, AUTHORIZATION, &bearer_expected);
        bearer_expected.zeroize();
        secret.zeroize();
    }

    #[test]
    fn replace_feeds_the_rotated_secret_into_the_network_header() {
        let mut first = format!("sk-first-{}", Uuid::new_v4());
        let mut second = format!("sk-second-{}", Uuid::new_v4());
        let held = SyntheticCredential::write(&first);
        held.replace(&second, 1);

        let headers = held.network_headers("x-api-key");
        let mut got = header_text(&headers, HeaderName::from_static("x-api-key"));
        let used_old = got == first;
        let had_newline = got.contains('\n');
        let matched_new = got == second;
        got.zeroize();
        first.zeroize();
        second.zeroize();
        if used_old {
            panic!("x-api-key header used the rotated-out secret");
        }
        if had_newline {
            panic!("x-api-key header contained a newline");
        }
        if !matched_new {
            panic!("x-api-key header did not match the rotated secret");
        }
    }

    #[test]
    fn delete_makes_production_read_secret_fail() {
        let mut secret = format!("sk-delete-{}", Uuid::new_v4());
        let held = SyntheticCredential::write(&secret);
        held.delete();
        let after = credential::read_secret(&held.credential_ref.id);
        secret.zeroize();
        if let Ok(mut leaked) = after {
            leaked.zeroize();
            panic!("deleted credential still produced a network secret");
        }
    }
}
