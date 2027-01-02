//! 桌面 Host：握手、原生凭据、OpenAI-compatible HTTP 流。

mod command_isolation;
mod intake;
mod lease;
mod log;
mod mutation;
mod processes;
mod sandbox;
mod watch;

#[cfg(feature = "testing")]
#[doc(hidden)]
/// 只给同 crate 的集成测试用的窄入口（`testing` 特性）。**不是公开 API**——
/// JS 侧永远经 Tauri 命令，不碰这些类型。
pub mod testing {
    /// 凭据往返落在测试专用的钥匙串服务名下，不碰产品条目。
    pub use crate::credential::test_keychain::{
        credential_delete, credential_replace, credential_write,
    };
    pub use crate::dispatch::{DispatchPermit, DispatchProof, close, inspect, open, settle};
    pub use crate::lease::{Lease, LeaseRecord, LeaseStore};
    pub use crate::mutation::{
        CheckpointSummary, Mutation, PatchReceipt, PathChangeReceipt, PreviewRewindOptions,
        RewindPreview, RewindReceipt,
    };
    pub use crate::processes::{
        BackgroundOutput, CommandGrants, CommandProgress, CommandReceipt, GrantAccess, PathGrant,
        Processes, SpawnOptions,
    };
    /// 存储只能从这里建出测试服务名下的实例（`Storage::with_key_id`）。
    pub use crate::storage::{Storage, TEST_SERVICE as STORAGE_TEST_SERVICE};
    /// 读取侧也要有行为证据：**摘要是这里算的**，命令层只是转发。
    pub use crate::workspace::{
        LineOrigin, TextRange, TextWindow, WorkspaceFile, WorkspaceGrant, authorize,
        authorize_with_id, list, read_bytes, read_text, read_text_selection, read_text_up_to,
        resolve_for_write,
    };

    /// 供安全集成测试直接覆盖环境变量硬拦名单（`TS-02`）。
    pub fn is_blocked_env_name(name: &str) -> bool {
        crate::processes::is_blocked_env_name(name)
    }

    /// 供安全集成测试直接覆盖硬敏感路径名单（`TS-03`）。
    pub fn hits_hard_sensitive(parts: &[&str]) -> bool {
        crate::workspace::hits_hard_sensitive(parts)
    }

    /// 供测试核验按 App identifier 派生的钥匙串隔离（`V-P0-04`）。
    pub fn credential_service_for_app(app_identifier: &str) -> String {
        crate::credential::scoped_service(crate::credential::TEST_SERVICE, app_identifier)
    }

    /// Remove only the test application's storage key.
    pub fn cleanup_test_storage(app_identifier: &str) {
        crate::storage::Storage::open_scoped(
            std::path::PathBuf::new(),
            storage_service_for_app(app_identifier),
            crate::storage::scoped_key_id(app_identifier),
        )
        .forget_key();
    }

    pub fn storage_service_for_app(app_identifier: &str) -> String {
        crate::storage::scoped_service(crate::storage::TEST_SERVICE, app_identifier)
    }

    pub fn credential_write_in_service(
        service: &str,
        label: String,
        secret: Vec<u8>,
        lock: &std::sync::Mutex<()>,
    ) -> Result<crate::CredentialSnapshot, crate::HostError> {
        crate::credential::credential_write(service, label, secret, lock, None)
    }

    pub fn credential_delete_in_service(
        service: &str,
        credential_ref: crate::ExactRef,
        lock: &std::sync::Mutex<()>,
    ) -> Result<crate::CredentialDestruction, crate::HostError> {
        crate::credential::credential_delete(service, credential_ref, lock, None)
    }

    pub fn credential_inspect_in_service(service: &str, id: &str) -> (&'static str, u64) {
        crate::credential::inspect(service, id)
    }

    /// 登记一个 Host 自己的目录（装配时对 App 私有数据目录下的 `store` 做的同一件事），让测试能把它放进临时根里。
    pub fn guard_host_dir(dir: std::path::PathBuf) {
        crate::workspace::guard_host_dir(dir);
    }

    use crate::HostPlugin;
    use tauri::Runtime;

    /// 命令层测试用的插件：和 [`crate::init`] 同一套命令与装配，凭据和
    /// 存储密钥只落在测试服务名下。没有别的服务名可选。
    pub fn init<R: Runtime>() -> HostPlugin<R> {
        init_granted(&[])
    }

    /// 同 [`crate::init_granted`]，钥匙串只落在测试服务名下。
    pub fn init_granted<R: Runtime>(tiers: &[&str]) -> HostPlugin<R> {
        crate::assemble(
            crate::GrantedTiers::from_names(tiers),
            crate::Keychain::TEST,
        )
    }
}

/// 这台 Host 的钥匙串服务名。只有这两组常量：产品装配用 `PRODUCT`，
/// 只有 `testing::init` 用 `TEST`。**不是配置项**，App 改不了。
#[derive(Clone, Copy)]
#[cfg(feature = "system-keyring")]
struct Keychain {
    credential: &'static str,
    storage: &'static str,
}

#[cfg(feature = "system-keyring")]
impl Keychain {
    const PRODUCT: Self = Self {
        credential: credential::SERVICE,
        storage: storage::SERVICE,
    };
    #[cfg(feature = "testing")]
    const TEST: Self = Self {
        credential: credential::TEST_SERVICE,
        storage: storage::TEST_SERVICE,
    };
}

mod command_network;
mod credential;
#[cfg(any(feature = "device-vault", all(test, unix)))]
mod device;
mod dispatch;
#[cfg(feature = "system-keyring")]
mod keychain;
#[cfg(feature = "device-vault")]
pub use device::{DeviceKey, DeviceUnavailable};
#[cfg(all(feature = "system-keyring", feature = "device-vault"))]
compile_error!(
    "Select one native credential backend. Device builds require default-features = false."
);
#[cfg(not(any(feature = "system-keyring", feature = "device-vault")))]
compile_error!("Select a native credential backend.");
mod model_answer;
mod network_calls;
mod network_guard;
mod outbound;
mod storage;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use prologue_host_contract::{
    AppIdentity, ClockReading, CredentialDestruction, CredentialSnapshot, ExactRef,
    HandshakeReceipt, HostCapabilityManifest, HostCapabilityState, HostCapabilityTable, HostError,
    HostErrorDetail, MAX_RESPONSE_CONTENT_TYPE_CHARS, MAX_RESPONSE_SESSION_ID_CHARS,
    ModelAuthScheme, ModelNetworkHandle, ModelNetworkInspect, ModelNetworkMethod,
    ModelNetworkPrepareReceipt, ModelNetworkPrepareRequest, ModelNetworkResponseInfo,
    NetworkChannel, PROVIDER_REJECTION_READ_BYTES, ProtocolVersion, ProviderReason,
    REASON_READ_STATUSES, StorageBatchItem, classify_provider_rejection,
};

mod workspace;
use crate::mutation::{
    CheckpointSummary, Mutation, PatchReceipt, PathChangeReceipt, RewindPreview, RewindReceipt,
};
use crate::network_calls::{
    AnswerSeen, NetworkCalls, PreparedCall, RetryVerdict, StartOutcome, UseToken,
};
use crate::network_guard::{
    CheckedTarget, MAX_REDIRECTS, NetworkAllowance, check_redirect, check_target,
    image_hop_allowance, is_loopback_url,
};
use crate::processes::{
    BackgroundOutput, CommandGrants, CommandProgress, CommandReceipt, Processes, SpawnOptions,
};
use crate::storage::{Storage, StorageListPage, StorageRecord};
use base64::Engine;
use base64::engine::general_purpose::STANDARD as BASE64;
use futures_util::StreamExt;
use http_body_util::BodyExt;
use hyper::Method;
use hyper::body::Body as _;
use hyper::header::{AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use tauri::ipc::Channel;
use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::sync::watch as signal;
use uuid::Uuid;
pub use workspace::WorkspaceGrant;
use zeroize::Zeroizing;

struct HostState {
    /// 这次构建真的授予了哪几档。**握手照它报。**
    grants: GrantedTiers,
    host_instance_id: String,
    /// 单调钟的原点。进程活着期间只增不减。
    started_at: Instant,
    /// App 声明的出网放行。默认全拒，不落盘。
    allowed_private_hosts: Vec<String>,
    outbound: Arc<outbound::Outbound>,
    network: Mutex<NetworkAllowance>,
    /// 本机原子存储。写入串行，避免两条命令同时改同一条记录。
    store: Mutex<Storage>,
    /// 文件修改、检查点与回退的唯一主人。
    mutation: Mutation,
    /// 进程生命周期；前台派出进阻塞线程，取消仍可同时进入。
    processes: Arc<Processes>,
    /// 同一密钥的刷新必须串行。密钥写入是稀有的用户动作，
    /// 一把写锁就够，不为并发写造分片；`Arc` 便于放进阻塞线程避免卡住主线程。
    credential_write: Arc<Mutex<()>>,
    /// 原生凭据后端，装配时按受信任的 App identifier 隔离（`V-P0-04`）。
    credential_service: Arc<credential::Service>,
    watches: Mutex<HashMap<String, watch::Subscription>>,
    intake: Arc<intake::Intake>,
    logs: PathBuf,
    #[cfg(feature = "system-keyring")]
    credential_index: PathBuf,
    /// 派出许可与回执的发号器。单调，不复用。
    next_dispatch: Mutex<u64>,
    /// 出网调用与一次性许可簿：到头立刻释放请求体与未用许可，只留有界终态元数据。
    calls: Mutex<NetworkCalls>,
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
/// 只落在 App 私有数据目录；解析不到就 fail-closed 失败，绝不回落到公共 `/tmp`。
fn store_root<R: Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, HostError> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "The host store could not be used."))?
        .join(STORE_DIR))
}

#[cfg(feature = "system-keyring")]
const STORE_DIR: &str = "store";
#[cfg(feature = "device-vault")]
const STORE_DIR: &str = ".prologue-device-v1";

/// 这次构建**真的授予了**哪几档。**握手照它报。**
///
/// `permissions/default.toml` 里 `workspace-write` 和 `workspace-command` 是要显式再加
/// 的两档；授予与否只写在 App 的 capability 文件里，而 Tauri 的 `RuntimeAuthority` 是
/// crate 私有的，插件运行时问不到。所以它在**构建期**从 App 的 `capabilities/` 推出来
/// （`prologue_host_contract::grants`），由 [`init!`] 读进来——只有一份真相，App 不在
/// `main.rs` 里再手写一遍。
#[derive(Debug, Clone, Copy, Default)]
struct GrantedTiers {
    workspace_write: bool,
    workspace_command: bool,
}

impl GrantedTiers {
    fn from_names(tiers: &[&str]) -> Self {
        Self {
            workspace_write: tiers.contains(&prologue_host_contract::grants::WORKSPACE_WRITE),
            workspace_command: tiers.contains(&prologue_host_contract::grants::WORKSPACE_COMMAND),
        }
    }

    fn state(granted: bool) -> HostCapabilityState {
        if granted {
            HostCapabilityState::Present
        } else {
            HostCapabilityState::Absent
        }
    }
}

/// 按 App `capabilities/` 里**真的授予**的那几档装插件。
///
/// App 的 `build.rs` 先调 `prologue_host_contract::grants::emit_host_grants()`，
/// 它把授予的档写进 App 的 `OUT_DIR`；这个宏在 App 那边把它读进来。
#[macro_export]
macro_rules! init {
    ($provider:expr) => {
        $crate::init_with_device(
            include!(concat!(env!("OUT_DIR"), "/prologue-host-grants.rs")),
            $provider,
        )
    };
    () => {
        $crate::init_granted(include!(concat!(
            env!("OUT_DIR"),
            "/prologue-host-grants.rs"
        )))
    };
}

/// 只按默认那一档装。**改文件和跑命令报 `absent`**——App 授予了那两档就用 [`init!`]
/// 或 [`init_granted`]。
#[cfg(feature = "system-keyring")]
pub fn init<R: Runtime>() -> HostPlugin<R> {
    init_granted(&[])
}

/// 按给出的档名装：[`init!`] 展开到这里，传的是构建期从 capability 推出来的那份。
///
/// **App 也可以直接调它**——当它的 capability 不是 `emit_host_grants()` 读得到的那种
/// （在别处拼出来、按环境挑选、写在扫不到的地方）。名字用
/// `prologue_host_contract::grants::{WORKSPACE_WRITE, WORKSPACE_COMMAND}`，认不出的名字不算。
/// 说的必须和 capability 里真的授予的一致：多说只会让 `require` 放行而 ACL 照样拒，少说就提前失败。
#[cfg(feature = "system-keyring")]
pub fn init_granted<R: Runtime>(tiers: &[&str]) -> HostPlugin<R> {
    assemble(GrantedTiers::from_names(tiers), Keychain::PRODUCT)
}

#[derive(Default, Clone, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct HostNetworkConfig {
    allowed_private_hosts: Vec<String>,
    command_hosts: Vec<String>,
    extra_ca_file: Option<String>,
    proxy: Option<outbound::ProxyConfig>,
}

/// App 在 `tauri.conf.json` 的 `plugins["prologue-host-tauri"]` 下能调的几样。没写就全按缺省。
///
/// 显式网络配置错误必须报告，不能悄悄直连。其他可选项忽略无效值。
#[derive(Default)]
pub struct HostPluginConfig {
    /// `processOutputWindowBytes`：后台命令、交互进程每一路输出最多留多少字节，只留最新的（`HP-27`）。
    /// 任何 JSON 数都收，按字符宽度和跨语言整数范围规范；不是数按缺省 4 MiB。
    network: HostNetworkConfig,
    allow_command_escalation: bool,
    /// `commandCaches`：每条隔离命令可写的缓存目录，与 Node Host 的同名选项一致，缺省没有。
    command_caches: Vec<PathBuf>,
    finished_background_count: Option<usize>,
    finished_background_bytes: Option<usize>,
    process_output_window_bytes: Option<f64>,
    foreground_output_bytes: Option<usize>,
}

impl<'de> serde::Deserialize<'de> for HostPluginConfig {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer).unwrap_or_default();
        Ok(Self {
            network: value
                .get("network")
                .cloned()
                .map(serde_json::from_value)
                .transpose()
                .map_err(|_| serde::de::Error::custom("Invalid network configuration."))?
                .unwrap_or_default(),
            allow_command_escalation: value
                .get("allowCommandEscalation")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false),
            command_caches: directories(&value, "commandCaches")
                .map_err(serde::de::Error::custom)?,
            foreground_output_bytes: value
                .get("foregroundOutputBytes")
                .and_then(serde_json::Value::as_u64)
                .and_then(|n| usize::try_from(n).ok()),
            finished_background_count: value
                .get("finishedBackgroundCount")
                .and_then(serde_json::Value::as_u64)
                .and_then(|n| usize::try_from(n).ok()),
            finished_background_bytes: value
                .get("finishedBackgroundBytes")
                .and_then(serde_json::Value::as_u64)
                .and_then(|n| usize::try_from(n).ok()),
            process_output_window_bytes: value
                .get("processOutputWindowBytes")
                .and_then(serde_json::Value::as_f64),
        })
    }
}

/// 显式给了就必须是绝对路径的字符串数组；不给就是没有。目录存在与边界在插件启动时再核。
fn directories(value: &serde_json::Value, key: &str) -> Result<Vec<PathBuf>, String> {
    let Some(given) = value.get(key) else {
        return Ok(Vec::new());
    };
    let invalid = || format!("Invalid {key} configuration.");
    given
        .as_array()
        .ok_or_else(invalid)?
        .iter()
        .map(|item| {
            item.as_str()
                .map(PathBuf::from)
                .filter(|path| path.is_absolute())
                .ok_or_else(invalid)
        })
        .collect()
}

/// 这台 Host 的插件：[`init`]、[`init_granted`]、[`init!`] 给的就是它。配置见 [`HostPluginConfig`]。
pub type HostPlugin<R> = TauriPlugin<R, Option<HostPluginConfig>>;

/// The native app chooses its device implementation at build time, never via IPC.
#[cfg(feature = "device-vault")]
pub fn init_with_device<R: Runtime>(tiers: &[&str], provider: impl DeviceKey) -> HostPlugin<R> {
    assemble(GrantedTiers::from_names(tiers), Arc::new(provider))
}

fn assemble<R: Runtime>(
    grants: GrantedTiers,
    #[cfg(feature = "system-keyring")] keychain: Keychain,
    #[cfg(feature = "device-vault")] device: Arc<dyn DeviceKey>,
) -> HostPlugin<R> {
    Builder::<R, Option<HostPluginConfig>>::new("prologue-host-tauri")
        .invoke_handler(tauri::generate_handler![
            handshake,
            read_clock,
            network_allow,
            log_open,
            log_append,
            log_read,
            workspace_watch,
            workspace_unwatch,
            intake_open,
            intake_stage,
            intake_publish,
            intake_read,
            intake_discard,
            intake_destroy,
            intake_hold,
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
            credential_list,
            credential_inspect,
            model_network_prepare,
            model_network_execute,
            model_network_cancel,
            model_network_inspect,
            workspace_authorize,
            workspace_list,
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
        .setup(move |app, api| {
            let window = prologue_host_contract::clamp_process_output_window(
                api.config()
                    .as_ref()
                    .and_then(|one| one.process_output_window_bytes),
            );
            let roots = Arc::new(Mutex::new(HashMap::new()));
            let sandbox = Arc::new(Mutex::new("read-only".to_string()));
            // 存储、检查点、租约都在这下面：只有 Host 一个写主人，工作区经任何一份根都碰不到。
            let store_dir = store_root(app)?;
            #[cfg(feature = "system-keyring")]
            let credential_index = store_dir.join("credential-index.sqlite");
            // V-P0-04：按受信任的 Tauri `app.config().identifier` 派生本 App 专属命名空间，
            // 避免同一台机器上多个消费 App 共用全局存储密钥与凭据槽。
            let app_identifier = app.config().identifier.as_str();
            #[cfg(feature = "system-keyring")]
            let (credential_service, storage) = (
                Arc::<str>::from(credential::scoped_service(
                    keychain.credential,
                    app_identifier,
                )),
                Storage::open_scoped(
                    store_dir.clone(),
                    storage::scoped_service(keychain.storage, app_identifier),
                    storage::scoped_key_id(app_identifier),
                ),
            );
            #[cfg(feature = "device-vault")]
            let (credential_service, storage) = {
                let vault = Arc::new(device::Vault::new(
                    store_dir.clone(),
                    app_identifier,
                    device.clone(),
                ));
                vault.prepare()?;
                let storage = Storage::with_device(store_dir.clone(), vault.clone());
                (vault, storage)
            };
            // Registration may create the directory. Private backends must set its mode first.
            workspace::guard_host_dir(store_dir.clone());
            let routes = api
                .config()
                .as_ref()
                .map(|cfg| cfg.network.clone())
                .unwrap_or_default();
            let outbound = Arc::new(outbound::Outbound::new(&routes)?);
            let command_network = command_network::CommandNetwork::new(&routes, outbound.clone());
            // Checked here, before anything runs: a directory that is missing or crosses a boundary refuses the plugin.
            let command_caches = command_isolation::command_caches(
                api.config()
                    .as_ref()
                    .map_or(&[][..], |cfg| &cfg.command_caches),
                &store_dir,
            )?;
            app.manage(HostState {
                grants,
                watches: Mutex::default(),
                intake: Arc::new(intake::Intake::new(store_dir.clone())),
                logs: store_dir.join("logs"),
                host_instance_id: Uuid::new_v4().to_string(),
                calls: Mutex::new(NetworkCalls::new()),
                roots: Arc::clone(&roots),
                started_at: Instant::now(),
                allowed_private_hosts: routes.allowed_private_hosts,
                outbound,
                network: Mutex::new(NetworkAllowance::default()),
                store: Mutex::new(storage),
                mutation: Mutation::with_checkpoint_dir(Some(store_dir.join("checkpoints"))),
                processes: Arc::new(
                    Processes::with_roots(roots)
                        .with_network(command_network)
                        .with_sandbox(
                            Arc::clone(&sandbox),
                            store_dir.clone(),
                            api.config()
                                .as_ref()
                                .is_some_and(|cfg| cfg.allow_command_escalation),
                            command_caches,
                        )
                        .with_output_window(window)
                        .with_finished_retention(
                            api.config()
                                .as_ref()
                                .and_then(|cfg| cfg.finished_background_bytes),
                            api.config()
                                .as_ref()
                                .and_then(|cfg| cfg.finished_background_count),
                        )
                        .with_foreground_output_bytes(
                            api.config()
                                .as_ref()
                                .and_then(|one| one.foreground_output_bytes),
                        ),
                ),
                credential_write: Arc::new(Mutex::new(())),
                credential_service,
                #[cfg(feature = "system-keyring")]
                credential_index,
                next_dispatch: Mutex::new(1),
                sandbox,
                leases: Arc::new(crate::lease::LeaseStore::open(store_dir.join("leases"))?),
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
            protocol: ProtocolVersion::current(),
            host_instance_id: state.host_instance_id.clone(),
            platform: current_platform().to_string(),
            command_escalation: state
                .processes
                .isolation
                .as_ref()
                .is_some_and(|host| host.command_escalation()),
            capabilities: HostCapabilityTable {
                secrets: HostCapabilityState::Present,
                network: HostCapabilityState::Present,
                clock: HostCapabilityState::Present,
                storage: HostCapabilityState::Present,
                sandbox: state
                    .processes
                    .isolation
                    .as_ref()
                    .map_or(HostCapabilityState::Absent, |i| i.capability()),
                workspace_read: HostCapabilityState::Present,
                /*
                 * **照这次构建真的授予的那几档报。**
                 *
                 * 这两样在 `default.toml` 里是要显式再加的档。从前
                 * 无条件报 `present`，于是 `require` 那道门在这台 Host
                 * 上永远通过，真正的拒绝要等到第一次写盘。
                 */
                workspace_write: GrantedTiers::state(state.grants.workspace_write),
                workspace_command: GrantedTiers::state(state.grants.workspace_command),
                // 桌面原生大文件吸入已由 `intake` 模块提供。
                resource_intake: HostCapabilityState::Present,
            },
            enterprise_network: Some(state.outbound.declaration),
            // 托管在桌面壳里的进程跟着窗口一起没。
            detached: false,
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
    hook: bool,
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
        hook,
        loopback,
        named_lan: false,
    };
    Ok(())
}

/// Whether this Host has seen a storage-key denial. Never contacts the keychain.
#[cfg(all(target_os = "macos", feature = "system-keyring"))]
pub fn storage_access_required<R: Runtime>(app: &tauri::AppHandle<R>) -> bool {
    app.try_state::<HostState>().is_some_and(|state| {
        state
            .store
            .lock()
            .is_ok_and(|store| store.access_required())
    })
}

/// Explicit native user action only. This is deliberately not a plugin IPC command.
/// A successful read reuses the same Host and never exports the storage key.
#[cfg(all(target_os = "macos", feature = "system-keyring"))]
pub fn request_storage_access<R: Runtime>(app: &tauri::AppHandle<R>) -> Result<(), HostError> {
    let state = app
        .try_state::<HostState>()
        .ok_or_else(storage::key_unavailable)?;
    storage::request_access(&state.store, keychain::read_with_consent)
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
async fn intake_open(
    root_ref: ExactRef,
    path: String,
    max_bytes: Option<u64>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    let root = workspace::root_path(&root_ref, &state.roots)?;
    let owner = Arc::clone(&state.intake);
    tauri::async_runtime::spawn_blocking(move || owner.open(root, path, max_bytes))
        .await
        .map_err(|_| intake::denied())?
}

#[tauri::command]
async fn intake_stage(
    source: ExactRef,
    stage_id: String,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    let owner = Arc::clone(&state.intake);
    tauri::async_runtime::spawn_blocking(move || owner.stage(source, stage_id))
        .await
        .map_err(|_| intake::denied())?
}

#[tauri::command]
fn intake_publish(stage_ids: Vec<String>, state: State<'_, HostState>) -> Result<(), HostError> {
    state.intake.publish(stage_ids)
}

#[tauri::command]
fn intake_read(
    stage_id: String,
    offset: u64,
    length: u64,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    state.intake.read(&stage_id, offset, length)
}

#[tauri::command]
fn intake_discard(
    stage_ids: Vec<String>,
    sources: Option<Vec<ExactRef>>,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    state.intake.retire(stage_ids, sources, false).map(|_| ())
}

#[tauri::command]
fn intake_destroy(
    stage_ids: Vec<String>,
    sources: Option<Vec<ExactRef>>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    state.intake.retire(stage_ids, sources, true)
}

#[tauri::command]
async fn intake_hold(
    stage_id: String,
    body: String,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    let owner = Arc::clone(&state.intake);
    tauri::async_runtime::spawn_blocking(move || owner.hold(stage_id, body))
        .await
        .map_err(|_| intake::denied())?
}

#[tauri::command]
fn log_open(name: String, state: State<'_, HostState>) -> Result<u64, HostError> {
    log::end(&state.logs, &name)
}

#[tauri::command]
fn log_append(
    name: String,
    body: String,
    max_record_bytes: Option<u64>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    log::append(&state.logs, &name, body, max_record_bytes)
}

#[tauri::command]
fn log_read(
    name: String,
    at: u64,
    max_bytes: u64,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    log::read(&state.logs, &name, at, max_bytes)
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
    secure_body: Option<String>,
    state: State<'_, HostState>,
) -> Result<StorageRecord, HostError> {
    reject_reserved_storage_kind(&kind)?;
    let secure_body = secure_body
        .map(|body| {
            BASE64
                .decode(body)
                .map_err(|_| HostError::new("STORAGE_KEY_INVALID", "Invalid storage bytes."))
        })
        .transpose()?;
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
    with_store(&state, |store| store.commit_batch(items))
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
fn storage_discard(kind: String, id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.discard(&kind, &id))
}

#[tauri::command]
fn storage_read_secure(
    kind: String,
    id: String,
    state: State<'_, HostState>,
) -> Result<tauri::ipc::Response, HostError> {
    reject_reserved_storage_kind(&kind)?;
    with_store(&state, |store| store.read_secure(&kind, &id)).map(tauri::ipc::Response::new)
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
    // 先检沙箱姿态再解路径：只读态下立刻拒，不探测目标是否存在（与 workspace_apply_patch / workspace_rewind 一致）。
    let _access = crate::sandbox::write_access(&state.sandbox)?;
    // 删、挪的两头都按「会删会挪」解析：Host 自己的存储在它下面也拒。
    let absolute = crate::workspace::resolve_for_removal(&root_ref, &path, &state.roots)?;
    // 挪过去那一头**也走同一道解析**：只核来源的话，一次移动就成了
    // 往授权根外面写东西的办法。
    let target = match to.as_deref() {
        Some(one) => Some((
            crate::workspace::resolve_for_removal(&root_ref, one, &state.roots)?,
            one,
        )),
        None => None,
    };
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
async fn workspace_start_background(
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    env_without_userinfo: Option<Vec<String>>,
    stdin: Option<String>,
    timeout_ms: u64,
    command_id: Option<String>,
    grants: Option<CommandGrants>,
    escalate: Option<bool>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    // 后台没有超时那一档：它就是「不等」。参数留着是为了和前台同形，
    // 少一个键会让线上两条路的形状对不上。
    let _ = timeout_ms;
    // 先检只读沙箱姿态再解析 cwd，避免只读态探测目录存在性；立即放锁，spawn 时由 Processes 再持锁。
    drop(crate::sandbox::write_access(&state.sandbox)?);
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    let id = command_id.unwrap_or_else(|| format!("bg-{}", uuid::Uuid::new_v4()));
    let processes = Arc::clone(&state.processes);
    let dispatch = processes.reserve(Some(&id))?;
    let options = SpawnOptions {
        root: Some(workspace::root_path(&root_ref, &state.roots)?),
        checkout: None,
        escalate: escalate.unwrap_or(false),
        env_without_userinfo: env_without_userinfo.unwrap_or_default(),
        stdin,
        progress: None,
    };
    let held = tauri::async_runtime::spawn_blocking(move || {
        processes.spawn_background(
            &executable,
            &argv,
            &dir,
            &env_allowlist,
            dispatch,
            grants.as_ref(),
            &options,
            false,
        )
    })
    .await
    .map_err(|_| HostError::new("COMMAND_FAILED", "The command task did not finish."))??;
    Ok(serde_json::json!({ "commandId": held }))
}

/// 窗口可以有几 MiB：拷出来、解码放到阻塞线程上，不占着命令线程（和交互读一样）。
#[tauri::command]
async fn workspace_read_background(
    command_id: String,
    cursor: usize,
    stderr_cursor: Option<usize>,
    state: State<'_, HostState>,
) -> Result<BackgroundOutput, HostError> {
    let processes = Arc::clone(&state.processes);
    tauri::async_runtime::spawn_blocking(move || {
        processes.read_background(&command_id, cursor, stderr_cursor)
    })
    .await
    .map_err(|_| HostError::new("COMMAND_FAILED", "The background read task did not finish."))?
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
#[expect(
    clippy::too_many_arguments,
    reason = "Mirrors the existing Host wire operation; grouping would change its contract"
)]
async fn workspace_open_interactive(
    root_ref: Option<ExactRef>,
    temporary_directory: Option<bool>,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    env_without_userinfo: Option<Vec<String>>,
    command_id: Option<String>,
    grants: Option<CommandGrants>,
    escalate: Option<bool>,
    state: State<'_, HostState>,
) -> Result<serde_json::Value, HostError> {
    drop(crate::sandbox::write_access(&state.sandbox)?);
    let id = command_id.unwrap_or_else(|| format!("pty-{}", uuid::Uuid::new_v4()));
    let processes = Arc::clone(&state.processes);
    let mut dispatch = processes.reserve(Some(&id))?;
    let (root, dir) = match (root_ref, temporary_directory.unwrap_or(false)) {
        (Some(root), false) => (
            workspace::root_path(&root, &state.roots)?,
            workspace::resolve_for_write(&root, &cwd, &state.roots)?,
        ),
        (None, true)
            if cwd == "."
                && !executable.contains(['/', '\\'])
                && !escalate.unwrap_or(false)
                && grants.is_none() =>
        {
            let dir = dispatch.empty_directory()?;
            (dir.clone(), dir)
        }
        _ => {
            return Err(HostError::new(
                "COMMAND_DENIED",
                "This command needs an authorized workspace.",
            ));
        }
    };
    let options = SpawnOptions {
        root: Some(root),
        checkout: None,
        escalate: escalate.unwrap_or(false),
        env_without_userinfo: env_without_userinfo.unwrap_or_default(),
        stdin: None,
        progress: None,
    };
    let held = tauri::async_runtime::spawn_blocking(move || {
        processes.spawn_background(
            &executable,
            &argv,
            &dir,
            &env_allowlist,
            dispatch,
            grants.as_ref(),
            &options,
            true,
        )
    })
    .await
    .map_err(|_| HostError::new("COMMAND_FAILED", "The command task did not finish."))??;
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

/// 给了 `wait_ms` 时在原生那侧等（有新输出、结束、关掉或到点）：放到阻塞线程上，不占着命令线程。
#[tauri::command]
async fn workspace_read_interactive(
    session_id: String,
    cursor: usize,
    stderr_cursor: Option<usize>,
    wait_ms: Option<u64>,
    state: State<'_, HostState>,
) -> Result<BackgroundOutput, HostError> {
    let processes = Arc::clone(&state.processes);
    tauri::async_runtime::spawn_blocking(move || {
        processes.read_interactive(&session_id, cursor, stderr_cursor, wait_ms)
    })
    .await
    .map_err(|_| {
        HostError::new(
            "COMMAND_FAILED",
            "The interactive read task did not finish.",
        )
    })?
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
async fn workspace_run_command<R: Runtime>(
    webview: tauri::Webview<R>,
    root_ref: ExactRef,
    executable: String,
    argv: Vec<String>,
    cwd: String,
    env_allowlist: Vec<String>,
    env_without_userinfo: Option<Vec<String>>,
    stdin: Option<String>,
    timeout_ms: u64,
    command_id: Option<String>,
    grants: Option<CommandGrants>,
    checkout: Option<processes::Checkout>,
    escalate: Option<bool>,
    on_progress: Option<tauri::ipc::JavaScriptChannelId>,
    state: State<'_, HostState>,
) -> Result<CommandReceipt, HostError> {
    drop(crate::sandbox::write_access(&state.sandbox)?);
    let dir = crate::workspace::resolve_for_write(&root_ref, &cwd, &state.roots)?;
    let processes = Arc::clone(&state.processes);
    let dispatch = processes.reserve(command_id.as_deref())?;
    let options = SpawnOptions {
        root: Some(workspace::root_path(&root_ref, &state.roots)?),
        checkout,
        escalate: escalate.unwrap_or(false),
        progress: on_progress.map(|id| {
            let channel: Channel<CommandProgress> = id.channel_on(webview);
            Arc::new(move |snapshot| {
                let _ = channel.send(snapshot);
            }) as Arc<dyn Fn(CommandProgress) + Send + Sync>
        }),
        stdin,
        env_without_userinfo: env_without_userinfo.unwrap_or_default(),
    };
    tauri::async_runtime::spawn_blocking(move || {
        processes.run_reserved(
            &executable,
            &argv,
            &dir,
            &env_allowlist,
            timeout_ms,
            dispatch,
            grants.as_ref(),
            &options,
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
    dispatch::close(&*store_of(&state)?, &permit, ok, id)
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
async fn credential_write(
    label: String,
    secret: Option<Vec<u8>>,
    temporary_secret: Option<Vec<u8>>,
    state: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    let input = (
        secret.map(Zeroizing::new),
        temporary_secret.map(Zeroizing::new),
    );
    let (secret, _temporary) = match input {
        (Some(value), None) => (value, false),
        #[cfg(feature = "device-vault")]
        (None, Some(value)) => (value, true),
        _ => {
            return Err(HostError::new(
                "CREDENTIAL_WRITE_FAILED",
                "The supplied credential input is not supported.",
            ));
        }
    };
    let service = Arc::clone(&state.credential_service);
    let lock = Arc::clone(&state.credential_write);
    #[cfg(feature = "system-keyring")]
    let index = state.credential_index.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential::credential_write(
            &service,
            label,
            secret,
            &lock,
            #[cfg(feature = "system-keyring")]
            Some(&index),
            #[cfg(feature = "device-vault")]
            _temporary,
        )
    })
    .await
    .map_err(|_| {
        HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "The credential write task did not finish.",
        )
    })?
}

#[tauri::command]
async fn credential_replace(
    credential_ref: ExactRef,
    secret: Vec<u8>,
    expected_version: Option<u64>,
    state: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    let secret = Zeroizing::new(secret);
    let service = Arc::clone(&state.credential_service);
    let lock = Arc::clone(&state.credential_write);
    #[cfg(feature = "system-keyring")]
    let index = state.credential_index.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential::credential_replace(
            &service,
            credential_ref,
            secret,
            expected_version,
            &lock,
            #[cfg(feature = "system-keyring")]
            Some(&index),
        )
    })
    .await
    .map_err(|_| {
        HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "The credential replace task did not finish.",
        )
    })?
}

#[tauri::command]
async fn credential_delete(
    credential_ref: ExactRef,
    state: State<'_, HostState>,
) -> Result<CredentialDestruction, HostError> {
    let service = Arc::clone(&state.credential_service);
    let lock = Arc::clone(&state.credential_write);
    #[cfg(feature = "system-keyring")]
    let index = state.credential_index.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential::credential_delete(
            &service,
            credential_ref,
            &lock,
            #[cfg(feature = "system-keyring")]
            Some(&index),
        )
    })
    .await
    .map_err(|_| {
        HostError::new(
            "CREDENTIAL_WRITE_FAILED",
            "The credential delete task did not finish.",
        )
    })?
}

#[tauri::command]
async fn credential_list(
    state: State<'_, HostState>,
) -> Result<Vec<CredentialSnapshot>, HostError> {
    let service = Arc::clone(&state.credential_service);
    let lock = Arc::clone(&state.credential_write);
    #[cfg(feature = "system-keyring")]
    let index = state.credential_index.clone();
    tauri::async_runtime::spawn_blocking(move || {
        credential::credential_list(
            #[cfg(feature = "system-keyring")]
            &index,
            &service,
            &lock,
        )
    })
    .await
    .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "Credential metadata is unavailable."))?
}

#[tauri::command]
async fn credential_inspect(
    credential_ref: ExactRef,
    label: String,
    host: State<'_, HostState>,
) -> Result<CredentialSnapshot, HostError> {
    if credential_ref.kind != "credential" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "credentialRef is invalid.",
        ));
    }
    let service = Arc::clone(&host.credential_service);
    let id = credential_ref.id.clone();
    let (state, version) =
        tauri::async_runtime::spawn_blocking(move || credential::inspect(&service, &id))
            .await
            .map_err(|_| {
                HostError::new(
                    "HOST_RESPONSE_INVALID",
                    "The credential inspect task did not finish.",
                )
            })?;
    Ok(CredentialSnapshot {
        credential_ref,
        label,
        state: state.to_string(),
        version,
    })
}

#[tauri::command]
async fn model_network_prepare(
    request: ModelNetworkPrepareRequest,
    state: State<'_, HostState>,
) -> Result<ModelNetworkPrepareReceipt, HostError> {
    let ModelNetworkPrepareRequest {
        address_policy,
        channel,
        endpoint,
        credential_ref,
        method,
        attachments,
        body,
        timeout_ms,
        connect_timeout_ms,
        idle_timeout_ms,
        answer_fields,
        auth_scheme,
        extra_headers,
        max_response_bytes,
        image_download_of,
    } = request;
    if answer_fields.is_some() && channel != NetworkChannel::Model {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Only a model call's answer is read by name.",
        ));
    }
    let answer_fields = answer_fields.map(model_answer::checked).transpose()?;
    if auth_scheme == ModelAuthScheme::XSubscriptionToken
        && (channel != NetworkChannel::Web || credential_ref.is_none())
    {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "A subscription token requires a web credential.",
        ));
    }
    if let ModelAuthScheme::McpHeader(name) = &auth_scheme {
        let lower = name.to_ascii_lowercase();
        if channel != NetworkChannel::Mcp
            || credential_ref.is_none()
            || HeaderName::from_bytes(name.as_bytes()).is_err()
            || lower.starts_with("proxy-")
            || lower.starts_with("content-")
            || matches!(
                lower.as_str(),
                "mcp-session-id"
                    | "mcp-protocol-version"
                    | "host"
                    | "accept"
                    | "connection"
                    | "cookie"
                    | "transfer-encoding"
                    | "upgrade"
                    | "te"
                    | "trailer"
                    | "expect"
                    | "keep-alive"
            )
            || extra_headers
                .keys()
                .any(|entry| entry.eq_ignore_ascii_case(name))
        {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "Invalid MCP credential header.",
            ));
        }
    }
    let allowance = *state
        .network
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if !allowance.allows(channel) {
        return Err(HostError::new(
            "NETWORK_CHANNEL_DENIED",
            format!(
                "Egress on the \"{}\" channel was never allowed for this Runtime.",
                channel.as_str()
            ),
        ));
    }
    // 网页通道不吃回环开关（113-7 R4-01）：地址闸按关着算。
    let mut allowance = allowance.for_channel(channel);
    let private_allowed = address_policy
        .as_ref()
        .is_none_or(|policy| policy.private_network);
    let call_loopback = address_policy.as_ref().is_none_or(|policy| policy.loopback);
    allowance.loopback &= call_loopback;
    let method = method.unwrap_or(ModelNetworkMethod::Post);
    match (method, channel) {
        (ModelNetworkMethod::Post, _) | (ModelNetworkMethod::Delete, NetworkChannel::Mcp) => {}
        // 网页与 MCP 读一页就是 GET（`HP-21`，和 Node 侧同一条）。
        (ModelNetworkMethod::Get, NetworkChannel::Web | NetworkChannel::Mcp) => {}
        // 模型通道的 GET 只留给改图下载。
        (ModelNetworkMethod::Get, NetworkChannel::Model) if image_download_of.is_some() => {}
        (ModelNetworkMethod::Get, NetworkChannel::Model) => {
            return Err(HostError::new(
                "MODEL_REQUEST_INVALID",
                "GET on the model channel is reserved for image downloads.",
            ));
        }
        _ => {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                "That HTTP method is not allowed on this network channel.",
            ));
        }
    }
    if max_response_bytes == Some(0) {
        return Err(HostError::new(
            "MODEL_REQUEST_INVALID",
            "A response bound must be a positive byte count.",
        ));
    }
    let body = BASE64
        .decode(body)
        .map_err(|_| HostError::new("MODEL_REQUEST_INVALID", "The request body was not base64."))?;
    let download = {
        let calls = state
            .calls
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        image_download_of
            .as_ref()
            .map(|parent| calls.parent(&parent.id))
    };
    if let Some(parent) = &download {
        let parent_ok = parent.as_ref().is_some_and(|one| {
            one.channel == NetworkChannel::Model && one.status == "completed" && !one.image_download
        });
        if channel != NetworkChannel::Model
            || method != ModelNetworkMethod::Get
            || !parent_ok
            || auth_scheme != ModelAuthScheme::None
            || credential_ref.is_some()
            || !body.is_empty()
            || !extra_headers.is_empty()
            || max_response_bytes.is_none()
        {
            return Err(HostError::new(
                "MODEL_REQUEST_INVALID",
                "Image downloads require a completed model call and no credentials or request content.",
            ));
        }
    }
    let download_origin = download.flatten().map(|parent| parent.origin);
    let wanted = url::Url::parse(&endpoint).map_err(|_| {
        HostError::new(
            "NETWORK_TARGET_DENIED",
            "The request target was not a usable URL.",
        )
    })?;
    let wanted_loopback = is_loopback_url(&wanted);
    let allowance = allowance.at_url(
        &wanted,
        &state.allowed_private_hosts,
        call_loopback,
        private_allowed,
    );
    let local_no_auth = allowance.loopback && wanted_loopback && credential_ref.is_none();
    let same_origin =
        download_origin.as_deref() == Some(wanted.origin().ascii_serialization().as_str());
    if download_origin.is_some()
        && (!wanted.username().is_empty()
            || wanted.password().is_some()
            || (wanted.scheme() != "https" && !(local_no_auth && same_origin))
            || (wanted_loopback && !same_origin))
    {
        return Err(HostError::new(
            "NETWORK_TARGET_DENIED",
            "An image download needs public HTTPS or its original loopback model origin.",
        ));
    }
    if channel == NetworkChannel::Model {
        let keyless_allowed = credential_ref.is_none()
            && auth_scheme == ModelAuthScheme::None
            && (download_origin.is_some() || local_no_auth || allowance.named_lan);
        let keyed = credential_ref.is_some() && auth_scheme != ModelAuthScheme::None;
        if !keyless_allowed && !keyed {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                "Egress on the \"model\" channel needs a credential.",
            ));
        }
    }
    // 地址闸在准备阶段就过一次：不放行的目标出网次数为零。改图下载只许回到原模型来源那个回环。
    let target_allowance = if download_origin.is_some() {
        NetworkAllowance {
            loopback: local_no_auth && same_origin,
            ..allowance
        }
    } else {
        allowance
    };
    let target = check_target(&endpoint, &target_allowance)?;
    let credential_id = match credential_ref {
        None => None,
        Some(credential_ref) => {
            if credential_ref.kind != "credential" {
                return Err(HostError::new(
                    "RUNTIME_OPTIONS_INVALID",
                    "credentialRef is invalid.",
                ));
            }
            Some(credential_ref.id)
        }
    };
    // 准备阶段即读取凭据快照并由 `Zeroizing` 托管：缺凭据或通道不匹配（HS-20）当场失败，
    // 后续轮换或删除不影响已签发的飞行中许可（对齐 `contract.ts` 与 Node Host），取消或过期释放时自动清零。
    let secret = if let Some(cred_id) = credential_id {
        let service = Arc::clone(&state.credential_service);
        let (label, secret) = tauri::async_runtime::spawn_blocking(move || {
            credential::read_secret_with_label(&service, &cred_id)
        })
        .await
        .map_err(|_| {
            HostError::new(
                "MODEL_NETWORK_FAILED",
                "The credential read task did not finish.",
            )
        })??;
        let is_mcp = credential::is_mcp_credential_label(&label);
        if channel == NetworkChannel::Mcp && !is_mcp {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                "A model credential cannot be used on the \"mcp\" channel.",
            ));
        }
        if channel != NetworkChannel::Mcp && is_mcp {
            return Err(HostError::new(
                "MODEL_NETWORK_FAILED",
                format!(
                    "An MCP credential cannot be used on the \"{}\" channel.",
                    channel.as_str()
                ),
            ));
        }
        if auth_scheme == ModelAuthScheme::None {
            Zeroizing::new(String::new())
        } else {
            secret
        }
    } else if auth_scheme == ModelAuthScheme::None {
        Zeroizing::new(String::new())
    } else {
        return Err(HostError::new(
            "MODEL_NETWORK_FAILED",
            "That auth scheme requires a credential.",
        ));
    };
    // 出网前签发一次性许可。prepared call 只握许可 id；
    // 凭据快照留在许可表里，execute 消费一次、取消或过期即随 Drop 清零。
    // 没钥匙的那一次也签一张——派出栅栏对两种出网一视同仁。
    let use_token_id = format!("use-{}", Uuid::new_v4());
    let now_ms = state.started_at.elapsed().as_secs_f64() * 1000.0;
    let id = format!("call-{}", Uuid::new_v4());
    let (cancel, _) = signal::channel(false);
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    calls.prepare(
        id.clone(),
        PreparedCall {
            endpoint: target.url.to_string(),
            credential_origin: target.origin,
            use_token_id: use_token_id.clone(),
            attachments,
            body,
            connect_timeout_ms: connect_timeout_ms.unwrap_or(timeout_ms).max(1),
            idle_timeout_ms: idle_timeout_ms.unwrap_or(timeout_ms).max(1),
            auth_scheme,
            extra_headers,
            method,
            channel,
            max_response_bytes,
            image_download: download_origin.is_some(),
            private_allowed,
            loopback_allowed: if download_origin.is_some() {
                target_allowance.loopback
            } else {
                call_loopback
            },
            status: "prepared".to_string(),
            dispatched: false,
            retry: RetryVerdict::default(),
            answer_fields,
            seen: AnswerSeen::default(),
            executing: false,
            cancel,
        },
        use_token_id,
        UseToken {
            secret,
            expires_at_ms: now_ms + USE_TOKEN_TTL_MS,
        },
        now_ms,
    );
    Ok(ModelNetworkPrepareReceipt {
        id,
        address_policy_applied: address_policy.map(|_| true),
    })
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

struct SettleOnDrop<'a> {
    state: &'a HostState,
    id: &'a str,
}

impl Drop for SettleOnDrop<'_> {
    fn drop(&mut self) {
        if let Ok(mut calls) = self.state.calls.lock() {
            calls.settle(self.id);
        }
    }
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
    let now_ms = state.started_at.elapsed().as_secs_f64() * 1000.0;
    let started_call = {
        let mut calls = state
            .calls
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        calls.start(&handle.id, now_ms)?
    };
    let live = match started_call {
        StartOutcome::Cancelled => return finish_network(&on_frame, "cancelled"),
        StartOutcome::Execute(live) => live,
    };
    let settle_guard = SettleOnDrop {
        state: &state,
        id: &handle.id,
    };
    let crate::network_calls::StartedLiveCall {
        endpoint,
        credential_origin,
        secret,
        attachments,
        body,
        connect_timeout_ms,
        idle_timeout_ms,
        auth_scheme,
        extra_headers,
        method,
        channel,
        max_response_bytes,
        answer_fields,
        image_download,
        loopback_allowed,
        private_allowed,
        mut cancel_rx,
    } = *live;

    // running 之后任何失败都要结束 PreparedCall；cancelled / dispatched 不改写。
    let executed = async {
        let mut headers = HeaderMap::new();
        // `secret` 是 `Zeroizing<String>`：即使 `apply_auth_header` 返回 Err 也会在离开作用域时自动清零。
        apply_auth_header(&mut headers, auth_scheme, &secret)?;
        // 只有要读答复时才留着它：答复里带着它的值不交出去。
        let secret = answer_fields.is_some().then_some(secret);
        apply_extra_headers(&mut headers, &extra_headers)?;
        /*
         * **JSON 是默认，不是强制。**
         *
         * 原来这一句无条件盖上去，于是调用方在 extra_headers 里明写的
         * 类型会被**静默丢掉**——它以为自己声明了 multipart，发出去的
         * 仍然标着 JSON，而对方按标着的那个解。
         *
         * 无体 GET 不附带默认 `application/json`，其余在未显式声明时默认补上。
         * 和 Node Host 那侧同一条语义——两个 Host 认同一份合同。
         */
        if !(headers.contains_key(CONTENT_TYPE)
            || method == ModelNetworkMethod::Get && body.is_empty())
        {
            headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        }

        let http_method = match method {
            ModelNetworkMethod::Delete => Method::DELETE,
            ModelNetworkMethod::Get => Method::GET,
            ModelNetworkMethod::Post => Method::POST,
        };

        // 关掉自动重定向。自动跟随会把认证头一路带过去——一个 302 就能
        // 把密钥送到别的主机，或把请求引到元数据地址。所以手动跟：每一跳
        // 重新过地址闸并核来源，第一跳干净不代表后面还干净。
        let current = *state
            .network
            .lock()
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
        if !current.allows(channel) {
            return Err(HostError::new(
                "NETWORK_CHANNEL_DENIED",
                format!(
                    "Egress on the \"{}\" channel is not allowed for this Runtime.",
                    channel.as_str()
                ),
            ));
        }
        // 网页通道不吃回环开关（113-7 R4-01）：每一跳的地址闸都按关着算。
        let mut current = current.for_channel(channel);
        current.loopback &= loopback_allowed;
        // 每一跳的地址闸口径。改图下载只许回到准备时核过的那一个回环来源（原模型来源），
        // **按来源判，不按名字**：同一台机器上别的端口、解析到 127.0.0.1 的别的名字都不是它。
        let allowance_for = |url:&url::Url| {
            let origin=url.origin().ascii_serialization();
            let hop=if image_download {
                image_hop_allowance(current,loopback_allowed && current.loopback,&credential_origin,&origin)
            } else {
                current
            };
            let named=if image_download && origin!=credential_origin {
                &[][..]
            }else{
                &state.allowed_private_hosts
            };
            hop.at_url(url,named,loopback_allowed,private_allowed)
        };

        /*
         * **连接和空闲分开计时。** 连接表管发出到拿到最终响应头（含各跳重定向），**拿到头就撤**；
         * 之后只有空闲表，每收到一块重新计——停了才算挂了，收得慢不算。
         */
        let body = if attachments.is_empty() {body} else {
            let owner=Arc::clone(&state.intake);
            let cancel=cancel_rx.clone();
            let assembled=tauri::async_runtime::spawn_blocking(move || owner.splice(body,attachments,||*cancel.borrow())).await.map_err(|_|intake::denied())?;
            if *cancel_rx.borrow() {
                set_status(&state,&handle.id,"cancelled")?;
                return finish_network(&on_frame,"cancelled");
            }
            assembled?
        };
        let body=hyper::body::Bytes::from(body);
        let connect_deadline =
            Instant::now().checked_add(Duration::from_millis(connect_timeout_ms));
        let connect_timeout = || {
            HostError::new(
                "MODEL_NETWORK_FAILED",
                format!("No response arrived within {connect_timeout_ms}ms."),
            )
        };
        let connect_remaining = || match connect_deadline {
            // 加不上就是远到没有意义的将来：tokio 自己按「永不」处理。
            None => Ok(Duration::MAX),
            Some(deadline) => deadline
                .checked_duration_since(Instant::now())
                .filter(|remaining| !remaining.is_zero())
                .ok_or_else(connect_timeout),
        };
        let idle = Duration::from_millis(idle_timeout_ms);
        // 模型通道：请求发出去之后，等第一个字节也归空闲表（hyper 不说正文何时发完，所以从开始发送起算）。
        let unanswered = || {
            note_seen(&state, &handle.id, |seen| seen.idle_timed_out = true);
            HostError::new(
                "MODEL_NETWORK_FAILED",
                format!("Nothing was answered for {idle_timeout_ms}ms after the request went out."),
            )
        };
        let mut target: CheckedTarget =
            check_target(&endpoint, &allowance_for(&url::Url::parse(&endpoint).map_err(|_|HostError::new("NETWORK_TARGET_DENIED","Invalid URL."))?))?;
        let mut hop = 0usize;
        let (response,_connection) = loop {
            if *cancel_rx.borrow() {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            let allowance = allowance_for(&target.url);
            let addresses = tokio::select! {
                _ = wait_cancel(&mut cancel_rx) => {
                    set_status(&state, &handle.id, "cancelled")?;
                    return finish_network(&on_frame, "cancelled");
                }
                resolved = tokio::time::timeout(connect_remaining()?, crate::network_guard::resolve_target(&target, &allowance)) =>
                    resolved.map_err(|_| connect_timeout())??,
            };
            let prepare=state.outbound.prepare(&target.url,&addresses,http_method.clone(),headers.clone(),body.clone());
            let request=tokio::select!{
                _=wait_cancel(&mut cancel_rx)=>{
                    set_status(&state,&handle.id,"cancelled")?;
                    return finish_network(&on_frame,"cancelled");
                }
                prepared=tokio::time::timeout(connect_remaining()?,prepare)=>{
                    match prepared.map_err(|_|connect_timeout())?{
                        Ok(request)=>request,
                        Err(error)=>{
                            if hop==0 && error.kind()==std::io::ErrorKind::ConnectionRefused{
                                set_retry(&state,&handle.id,RetryVerdict{retryable:true,retry_after_ms:None,unanswered:false})?;
                            }
                            return Err(HostError::new("MODEL_NETWORK_FAILED","The connection failed."));
                        }
                    }
                }
            };
            if *cancel_rx.borrow(){
                set_status(&state,&handle.id,"cancelled")?;
                return finish_network(&on_frame,"cancelled");
            }
            let remaining=connect_remaining()?;
            let active=*state.network.lock().map_err(|_|HostError::new("MODEL_NETWORK_FAILED","Host state is poisoned."))?;
            if !active.allows(channel) || (allowance.loopback && !active.loopback && !network_guard::listed(&target.url,&state.allowed_private_hosts,true)){
                return Err(HostError::new("NETWORK_CHANNEL_DENIED","Network authorization was withdrawn."));
            }
            mark_dispatched(&state,&handle.id)?;
            let quiet=channel==NetworkChannel::Model && idle<remaining;
            let (attempt,connection)=tokio::select!{
                _=wait_cancel(&mut cancel_rx)=>{
                    set_status(&state,&handle.id,"cancelled")?;
                    return finish_network(&on_frame,"cancelled");
                }
                sent=tokio::time::timeout(if quiet {idle} else {remaining},request.send())=>sent.map_err(|_|if quiet {unanswered()} else {connect_timeout()})?
                    .map_err(|_|HostError::new("MODEL_NETWORK_FAILED","The model request failed."))?,
            };

            if !attempt.status().is_redirection() {
                break (attempt,connection);
            }
            if channel == NetworkChannel::Mcp
                && method == ModelNetworkMethod::Post
                && extra_headers.iter().any(|(k, v)| {
                    k.eq_ignore_ascii_case("content-type")
                        && v.to_ascii_lowercase()
                            .starts_with("application/x-www-form-urlencoded")
                })
            {
                break (attempt,connection);
            }
            if hop >= MAX_REDIRECTS {
                return Err(HostError::new(
                    "NETWORK_TARGET_DENIED",
                    "The request kept redirecting past the hop limit.",
                ));
            }
            let location = attempt
                .headers()
                .get(hyper::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| {
                    HostError::new(
                        "MODEL_NETWORK_FAILED",
                        "The provider returned a redirect without a target.",
                    )
                })?
                .to_string();
            // 带钥匙的那一次换来源就在这里失败，认证头不会送到新来源去。改图下载一个头都不带，
            // 可以换到图床，但每一跳照样过地址闸（https；回环只许原模型来源那一个）。
            let next = target.url.join(&location).map_err(|_|HostError::new("NETWORK_TARGET_DENIED","Invalid redirect URL."))?;
            target = check_redirect(
                &location,
                &target,
                (!image_download).then_some(credential_origin.as_str()),
                &allowance_for(&next),
            )?;
            hop += 1;
        };
        // 最终响应头到手：连接表到此为止，后面归空闲表。
        let idle_error = || {
            note_seen(&state, &handle.id, |seen| seen.idle_timed_out = true);
            HostError::new(
                "MODEL_NETWORK_FAILED",
                format!("The model stream went quiet for more than {idle_timeout_ms}ms."),
            )
        };

        if *cancel_rx.borrow() {
            set_status(&state, &handle.id, "cancelled")?;
            return finish_network(&on_frame, "cancelled");
        }
        let status = response.status();
        let answered = response.headers().clone();
        let note_answer = |body: Option<&[u8]>| {
            if let Some(fields) = &answer_fields {
                let answer = model_answer::read(
                    fields,
                    status.as_u16(),
                    &answered,
                    secret.as_ref().map_or("", |held| held.as_str()),
                    body,
                );
                note_seen(&state, &handle.id, |seen| seen.answer = Some(answer));
            }
        };
        note_answer(None);
        let retry_verdict = (!status.is_success()).then(|| {
            // 只认对方自己说的。400 这类是请求本身不对，重发一百次也一样。
            RetryVerdict::from_response(
                status.as_u16(),
                response
                    .headers()
                    .get(hyper::header::RETRY_AFTER)
                    .and_then(|value| value.to_str().ok()),
            )
        });
        if let (Some(limit), Some(declared)) = (max_response_bytes, response.body().size_hint().exact())
            && declared > limit
        {
            return Err(HostError::new(
                "MODEL_RESPONSE_INVALID",
                "The model response exceeded its byte limit.",
            ));
        }
        if with_response {
            if let Some(verdict) = retry_verdict {
                set_retry(&state, &handle.id, verdict)?;
            }
            let info = read_response_info(&response, channel)?;
            on_frame
                .send(ModelNetworkTransportEvent::Response { info })
                .map_err(|_| {
                    HostError::new(
                        "MODEL_NETWORK_FAILED",
                        "Could not deliver response metadata.",
                    )
                })?;
        }
        if !status.is_success() && !with_response {
            return match provider_rejection(
                response,
                idle.min(REJECTION_READ),
                &mut cancel_rx,
                answer_fields.as_ref().is_some_and(|asked| !asked.rejection.is_empty()),
                &note_answer,
            )
            .await
            {
                RejectionOutcome::Cancelled => {
                    set_status(&state, &handle.id, "cancelled")?;
                    finish_network(&on_frame, "cancelled")
                }
                RejectionOutcome::Error(error) => {
                    // 429 但对方明确是配额/余额耗尽（insufficient_quota）：不是瞬态限流，不再盲目重试。
                    if let Some(verdict) = retry_verdict
                        && error.detail().provider_reason != Some(ProviderReason::QuotaExceeded)
                    {
                        set_retry(&state, &handle.id, verdict)?;
                    }
                    Err(error)
                }
            };
        }

        let mut decoder = Utf8Stream::new();
        let mut stream = response.into_body().into_data_stream();
        let mut received: u64 = 0;
        loop {
            let next = tokio::select! {
                _ = wait_cancel(&mut cancel_rx) => {
                    set_status(&state, &handle.id, "cancelled")?;
                    return finish_network(&on_frame, "cancelled");
                }
                next = tokio::time::timeout(idle, stream.next()) => next,
            };
            let Some(chunk) = next.map_err(|_| idle_error())? else {
                break;
            };
            if *cancel_rx.borrow() {
                set_status(&state, &handle.id, "cancelled")?;
                return finish_network(&on_frame, "cancelled");
            }
            let bytes = match chunk {
                Ok(bytes) => bytes,
                // 收了头、一个字节都没到就断：可重发，次数归「没回答」那一档的小上限。
                // **收到过字节的绝不重发**——新的回答会接在残段后面，拼成一个看着完整、其实是两段的回答。
                // 只有对方答的是 2xx 才算「回答还没开始」；拒绝的正文断了不是没回答。
                Err(_) if received == 0 && channel == NetworkChannel::Model && status.is_success() => {
                    set_retry(&state, &handle.id, RetryVerdict::unanswered())?;
                    return Err(HostError::new(
                        "MODEL_NETWORK_FAILED",
                        "The connection dropped before the answer started; the same request can be sent again.",
                    )
                    .with_detail(HostErrorDetail {
                        retryable: true,
                        ..Default::default()
                    }));
                }
                Err(_) => {
                    return Err(HostError::new(
                        "MODEL_NETWORK_FAILED",
                        "The model stream broke.",
                    ));
                }
            };
            received += bytes.len() as u64;
            if max_response_bytes.is_some_and(|limit| received > limit) {
                return Err(HostError::new(
                    "MODEL_RESPONSE_INVALID",
                    "The model response exceeded its byte limit.",
                ));
            }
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
    let outcome = match executed {
        Ok(outcome) => Ok(outcome),
        Err(error) => {
            let _ = set_status(&state, &handle.id, "failed");
            Err(error)
        }
    };
    drop(settle_guard);
    outcome
}

/// 对方已经拒了，正文只是说明：读它最多花这么久（两台 Host 同一口径）。
const REJECTION_READ: Duration = Duration::from_secs(5);

enum RejectionOutcome {
    Error(HostError),
    Cancelled,
}

/// 不交给调用方处理的非 2xx：可归类的、App 点了字段的读至多 4 KiB，其余直接丢掉正文。
/// 交出去的错误只带状态码、闭集标签和对方说的「能不能再发」——**对方原文不出这个函数**。
async fn provider_rejection(
    response: outbound::Response,
    limit: Duration,
    cancel_rx: &mut signal::Receiver<bool>,
    wanted: bool,
    note_answer: &(impl Fn(Option<&[u8]>) + Sync),
) -> RejectionOutcome {
    let status = response.status().as_u16();
    let mut provider_reason = None;
    let classified = REASON_READ_STATUSES.contains(&status);
    if classified || wanted {
        let mut said: Vec<u8> = Vec::new();
        let mut stream = response.into_body().into_data_stream();
        let deadline = tokio::time::Instant::now() + limit;
        while said.len() < PROVIDER_REJECTION_READ_BYTES {
            let next = tokio::select! {
                _ = wait_cancel(cancel_rx) => return RejectionOutcome::Cancelled,
                next = tokio::time::timeout_at(deadline, stream.next()) => next,
            };
            match next {
                Ok(Some(Ok(chunk))) => {
                    let take = chunk.len().min(PROVIDER_REJECTION_READ_BYTES - said.len());
                    said.extend_from_slice(&chunk[..take]);
                }
                // 读不动、读完了、对方回了头却不给正文：就按读到的那一截归，仍按状态码报。
                Ok(Some(Err(_))) | Ok(None) | Err(_) => break,
            }
        }
        if classified {
            provider_reason = classify_provider_rejection(&String::from_utf8_lossy(&said));
        }
        note_answer(Some(&said));
    }
    let label = provider_reason
        .map(|reason| format!(", {}", reason.as_str()))
        .unwrap_or_default();
    RejectionOutcome::Error(
        HostError::new(
            "MODEL_HTTP_ERROR",
            format!("The model provider rejected the request ({status}{label})."),
        )
        .with_detail(HostErrorDetail {
            status: Some(status),
            provider_reason,
            ..Default::default()
        }),
    )
}

#[tauri::command]
fn model_network_cancel(
    handle: ModelNetworkHandle,
    failed: Option<bool>,
    state: State<'_, HostState>,
) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    if failed == Some(true) {
        calls.fail_before_dispatch(&handle.id);
    } else {
        calls.cancel(&handle.id);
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
    Ok(calls.inspect(&handle.id))
}

fn apply_auth_header(
    headers: &mut HeaderMap,
    scheme: ModelAuthScheme,
    secret: &str,
) -> Result<(), HostError> {
    let name = match scheme {
        // `none`：**一个认证头都不加。**
        ModelAuthScheme::None => return Ok(()),
        ModelAuthScheme::XApiKey => Some(HeaderName::from_static("x-api-key")),
        ModelAuthScheme::XGoogApiKey => Some(HeaderName::from_static("x-goog-api-key")),
        ModelAuthScheme::XSubscriptionToken => {
            Some(HeaderName::from_static("x-subscription-token"))
        }
        ModelAuthScheme::McpHeader(name) => {
            Some(HeaderName::from_bytes(name.as_bytes()).map_err(|_| {
                HostError::new("RUNTIME_OPTIONS_INVALID", "Invalid MCP credential header.")
            })?)
        }
        ModelAuthScheme::Bearer => None,
    };
    if let Some(name) = name {
        let mut value = HeaderValue::from_str(secret)
            .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "API key header was invalid."))?;
        value.set_sensitive(true);
        headers.insert(name, value);
        return Ok(());
    }
    let auth = Zeroizing::new(format!("Bearer {secret}"));
    let mut value = HeaderValue::from_str(&auth)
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
                | "x-subscription-token"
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
    calls.set_status(id, status);
    Ok(())
}

fn set_retry(state: &HostState, id: &str, verdict: RetryVerdict) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    calls.set_retry(id, verdict);
    Ok(())
}

fn note_seen(state: &HostState, id: &str, change: impl FnOnce(&mut AnswerSeen)) {
    if let Ok(mut calls) = state.calls.lock() {
        calls.note(id, change);
    }
}

fn mark_dispatched(state: &HostState, id: &str) -> Result<(), HostError> {
    let mut calls = state
        .calls
        .lock()
        .map_err(|_| HostError::new("MODEL_NETWORK_FAILED", "Host state is poisoned."))?;
    calls.set_dispatched(id, true);
    Ok(())
}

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
    response: &outbound::Response,
    network_channel: NetworkChannel,
) -> Result<ModelNetworkResponseInfo, HostError> {
    Ok(ModelNetworkResponseInfo {
        status: response.status().as_u16(),
        content_type: bounded_header(
            response.headers().get(CONTENT_TYPE),
            MAX_RESPONSE_CONTENT_TYPE_CHARS,
            "content type",
        )?,
        mcp_session_id: if network_channel == NetworkChannel::Mcp {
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

async fn wait_cancel(rx: &mut signal::Receiver<bool>) {
    loop {
        if *rx.borrow() {
            return;
        }
        if rx.changed().await.is_err() {
            return;
        }
    }
}

/// Native App decision for an authorized directory. Applies immediately to
/// subsequent dispatches and narrows new connections on active commands.
pub fn set_command_hosts<R: Runtime>(
    app: &AppHandle<R>,
    root_ref: &ExactRef,
    hosts: Vec<String>,
) -> Result<(), HostError> {
    let state = app
        .try_state::<HostState>()
        .ok_or_else(|| HostError::new("HOST_TRANSPORT_UNAVAILABLE", "Missing Host."))?;
    let root = workspace::root_path(root_ref, &state.roots)?;
    state.processes.network.replace(root, hosts)
}

/// Native-only. Record the user's informed decision for subsequent commands
/// when OS isolation is missing. Withdrawing it also stops every command still
/// running on a Host without isolation. This cannot turn off working isolation.
pub fn set_sandbox_unavailable_consent<R: Runtime>(
    app: &AppHandle<R>,
    approved: bool,
) -> Result<(), HostError> {
    let state = app.try_state::<HostState>().ok_or_else(|| {
        HostError::new(
            "HOST_TRANSPORT_UNAVAILABLE",
            "The desktop Host is not installed in this app.",
        )
    })?;
    let isolation = state.processes.isolation.as_ref().ok_or_else(|| {
        HostError::new(
            "HOST_CAPABILITY_MISSING",
            "Command isolation has not been initialized.",
        )
    })?;
    isolation.set_consent(approved);
    if !approved && matches!(isolation.capability(), HostCapabilityState::Absent) {
        state.processes.cancel_all()?;
    }
    Ok(())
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
    id: Option<String>,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceGrant, HostError> {
    workspace::authorize_with_id(path, id.as_deref(), &state.roots)
}

#[tauri::command]
fn workspace_watch(
    root_ref: ExactRef,
    on_change: Channel<serde_json::Value>,
    state: State<'_, HostState>,
) -> Result<String, HostError> {
    let root = workspace::root_path(&root_ref, &state.roots)?;
    let id = Uuid::new_v4().to_string();
    let watch = watch::subscribe(root, on_change)?;
    state
        .watches
        .lock()
        .map_err(|_| watch::unavailable())?
        .insert(id.clone(), watch);
    Ok(id)
}

#[tauri::command]
fn workspace_unwatch(watch_id: String, state: State<'_, HostState>) -> Result<(), HostError> {
    let watch = state
        .watches
        .lock()
        .map_err(|_| watch::unavailable())?
        .remove(&watch_id);
    drop(watch);
    Ok(())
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
async fn workspace_read(
    root_ref: ExactRef,
    path: String,
    max_bytes: Option<u64>,
    lines: Option<workspace::TextWindow>,
    preview_bytes: Option<u64>,
    state: State<'_, HostState>,
) -> Result<workspace::WorkspaceFile, HostError> {
    let roots = Arc::clone(&state.roots);
    tauri::async_runtime::spawn_blocking(move || {
        workspace::read_text_selection(root_ref, path, max_bytes, lines, preview_bytes, &roots)
    })
    .await
    .map_err(|_| {
        HostError::new(
            "WORKSPACE_READ_FAILED",
            "The workspace text read task did not finish.",
        )
    })?
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceBytesWire {
    bytes: String,
    total_bytes: u64,
    digest: String,
    media_type: Option<String>,
}

#[tauri::command]
async fn workspace_read_bytes(
    root_ref: ExactRef,
    path: String,
    offset: u64,
    length: u64,
    state: State<'_, HostState>,
) -> Result<WorkspaceBytesWire, HostError> {
    let roots = Arc::clone(&state.roots);
    tauri::async_runtime::spawn_blocking(move || {
        let read = workspace::read_bytes(root_ref, path, offset, length, &roots)?;
        Ok(WorkspaceBytesWire {
            bytes: BASE64.encode(&read.bytes),
            total_bytes: read.total_bytes,
            digest: read.digest,
            media_type: read.media_type,
        })
    })
    .await
    .map_err(|_| {
        HostError::new(
            "WORKSPACE_READ_FAILED",
            "The workspace byte read task did not finish.",
        )
    })?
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
        AUTHORIZATION, ExactRef, HeaderMap, HeaderName, ModelAuthScheme, Mutex, Uuid,
        apply_auth_header, credential,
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
                credential::TEST_SERVICE,
                format!("prologue-test-{}", Uuid::new_v4()),
                secret.as_bytes().to_vec(),
                &lock,
                None,
            )
            .expect("synthetic credential_write must succeed on the real keychain");
            Self {
                credential_ref: snapshot.credential_ref,
                lock,
            }
        }

        fn replace(&self, secret: &str, expected_version: u64) {
            credential::credential_replace(
                credential::TEST_SERVICE,
                self.credential_ref.clone(),
                secret.as_bytes().to_vec(),
                Some(expected_version),
                &self.lock,
                None,
            )
            .expect("synthetic credential_replace must succeed");
        }

        fn delete(&self) {
            credential::credential_delete(
                credential::TEST_SERVICE,
                self.credential_ref.clone(),
                &self.lock,
                None,
            )
            .expect("synthetic credential_delete must succeed");
        }

        fn network_headers(&self, scheme: ModelAuthScheme) -> HeaderMap {
            let secret = credential::read_secret(credential::TEST_SERVICE, &self.credential_ref.id)
                .expect("production read_secret");
            let mut headers = HeaderMap::new();
            let applied = apply_auth_header(&mut headers, scheme, &secret);
            drop(secret);
            applied.expect("production apply_auth_header");
            headers
        }
    }

    impl Drop for SyntheticCredential {
        fn drop(&mut self) {
            let _ = credential::credential_delete(
                credential::TEST_SERVICE,
                self.credential_ref.clone(),
                &self.lock,
                None,
            );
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

        let api_headers = held.network_headers(ModelAuthScheme::XApiKey);
        assert_header_matches(&api_headers, HeaderName::from_static("x-api-key"), &secret);

        let search = held.network_headers(ModelAuthScheme::XSubscriptionToken);
        assert_header_matches(
            &search,
            HeaderName::from_static("x-subscription-token"),
            &secret,
        );
        let bearer_headers = held.network_headers(ModelAuthScheme::Bearer);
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

        let headers = held.network_headers(ModelAuthScheme::XApiKey);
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
        let after = credential::read_secret(credential::TEST_SERVICE, &held.credential_ref.id);
        secret.zeroize();
        if let Ok(leaked) = after {
            drop(leaked);
            panic!("deleted credential still produced a network secret");
        }
    }
}

#[cfg(test)]
mod plugin_config {
    use super::HostPluginConfig;
    use prologue_host_contract::{
        DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES, PROCESS_OUTPUT_WINDOW_MAX_BYTES,
        PROCESS_OUTPUT_WINDOW_MIN_BYTES, clamp_process_output_window,
    };

    fn window(raw: serde_json::Value) -> usize {
        let config: HostPluginConfig = serde_json::from_value(raw).expect("never fails");
        clamp_process_output_window(config.process_output_window_bytes)
    }

    #[test]
    fn foreground_is_independent_of_background() {
        for limit in [None, Some(0), Some(12_345_678)] {
            let config: HostPluginConfig = serde_json::from_value(serde_json::json!({
                "foregroundOutputBytes": limit, "processOutputWindowBytes": 9000
            }))
            .unwrap();
            assert_eq!(config.foreground_output_bytes, limit);
        }
    }

    #[test]
    fn any_json_number_is_clamped_and_nothing_fails_the_parse() {
        use serde_json::json;
        assert_eq!(
            window(json!({ "processOutputWindowBytes": 134217728 })),
            134217728
        );
        assert_eq!(window(json!({ "processOutputWindowBytes": 65536 })), 65536);
        assert_eq!(
            window(json!({ "processOutputWindowBytes": -1 })),
            PROCESS_OUTPUT_WINDOW_MIN_BYTES
        );
        assert_eq!(
            window(json!({ "processOutputWindowBytes": 1e30 })),
            PROCESS_OUTPUT_WINDOW_MAX_BYTES
        );
        assert_eq!(window(json!({ "processOutputWindowBytes": 8192.9 })), 8192);
        for odd in [
            json!({ "processOutputWindowBytes": "big" }),
            json!({ "somethingElse": true }),
            json!("not an object"),
            json!(null),
        ] {
            assert_eq!(window(odd), DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES);
        }
    }
}
