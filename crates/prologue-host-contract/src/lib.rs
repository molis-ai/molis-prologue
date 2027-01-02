//! Host 线协议：命令名、握手信封、能力四态和成功/失败形状。
//! 只描述两边怎么说话，不执行。命令按队列增加，不预留空位。
//!
//! **和 JS 侧 `packages/sdk/src/host/core/contract.ts` 一一对应**：一边改了另一边
//! 跟着改，同一次发布出去。协议版本号也是两边同一对。

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

pub mod grants;
mod process_io;
mod provider_reason;

pub use process_io::{
    DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES, FINISHED_BACKGROUND_OUTPUT_WINDOWS,
    PROCESS_OUTPUT_WINDOW_MAX_BYTES, PROCESS_OUTPUT_WINDOW_MIN_BYTES, clamp_process_output_window,
};

pub use provider_reason::{
    PROVIDER_REJECTION_READ_BYTES, ProviderReason, REASON_READ_STATUSES,
    classify_provider_rejection,
};

/// 响应头 `content-type` 字符上限（与 JS 侧 `contract.ts` 一致）。
pub const MAX_RESPONSE_CONTENT_TYPE_CHARS: usize = 256;
/// 响应头 `mcp-session-id` 字符上限（与 JS 侧 `contract.ts` 一致）。
pub const MAX_RESPONSE_SESSION_ID_CHARS: usize = 4096;

/// 本协议版本。major 对不上就失败，不降级成「先用着」。握手只看 major，所以**线形状变了就升 major**。
///
/// 2：握手带上 `detached` 与 `enterpriseNetwork`；`hook` 通道；准备请求是一份结构；
/// 正文与字节走 base64；错误带有界的 `status` / `providerReason` / `retryable`。
///
/// 3：命令请求带 `stdin` 与 `envWithoutUserinfo`，交互读带 `waitMs`，后台 / 交互输出是滑动窗口
/// （`droppedBytes` / `stderrDroppedBytes`）。老壳会悄悄丢掉 `stdin`（只会拦的命令型钩子变成什么也不做）
/// 和 `envWithoutUserinfo`（带凭据的代理地址交给子进程），所以握手就拒。
///
/// 4：工作区支持文本选区和显式字节条件。3.x 会忽略选区及进度，缺省 64 KiB。
/// 5：凭据元数据枚举、命令双游标和 Host 对等。
pub const HOST_PROTOCOL_MAJOR: u32 = 5;
/// minor 只给「多报几样、老的一侧照样读得懂」的变化。
pub const HOST_PROTOCOL_MINOR: u32 = 0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppIdentity {
    pub app_id: String,
    pub app_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockReading {
    pub wall_time_ms: f64,
    pub monotonic_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExactRef {
    pub kind: String,
    pub id: String,
    pub revision: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostCapabilityManifest {
    pub schema_version: u32,
    pub protocol: ProtocolVersion,
    pub host_instance_id: String,
    pub platform: String,
    #[serde(default)]
    pub command_escalation: bool,
    pub capabilities: HostCapabilityTable,
    /// 出网怎么走、信谁签的证书。**照实报**——证书字节和代理口令永远不在这里。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enterprise_network: Option<EnterpriseNetworkDeclaration>,
    /// 图形窗口关掉之后这台 Host 还在不在。**拿不准就报 `false`**：说大了是让人
    /// 关掉窗口去睡觉，而那件事根本没在跑。
    pub detached: bool,
}

/// 出网走不走代理。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EgressProxy {
    /// 直连。
    None,
    /// Host 自己配了一台。
    Configured,
    /// 跟操作系统或进程环境里的代理设置。
    System,
}

/// 信谁签的证书。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CertificateTrust {
    /// 只认内置根。
    #[serde(rename = "bundled")]
    Bundled,
    /// 内置根之上再加 Host 配的一份。
    #[serde(rename = "bundled+extra")]
    BundledExtra,
    /// 操作系统信任库。
    #[serde(rename = "system")]
    System,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct EnterpriseNetworkDeclaration {
    pub proxy: EgressProxy,
    pub trust: CertificateTrust,
}

/// 每一项的四态。`Undetermined` 是「探不出来」，消费方必须按缺处理，
/// 不能当有——这条是硬边界，不是提示。
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostCapabilityState {
    Present,
    Absent,
    Unavailable,
    Undetermined,
}

/// 能力闭集。字段名与 JS 侧 `HostCapability` 一一对应；
/// 新增能力要先有需求分册，不用自由字符串。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostCapabilityTable {
    pub secrets: HostCapabilityState,
    pub network: HostCapabilityState,
    pub clock: HostCapabilityState,
    pub storage: HostCapabilityState,
    pub sandbox: HostCapabilityState,
    #[serde(rename = "workspace.read")]
    pub workspace_read: HostCapabilityState,
    #[serde(rename = "workspace.write")]
    pub workspace_write: HostCapabilityState,
    #[serde(rename = "workspace.command")]
    pub workspace_command: HostCapabilityState,
    /// 本机大文件吸入（由 Host 实态回报 `present` / `absent`）。
    #[serde(rename = "resource.intake")]
    pub resource_intake: HostCapabilityState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProtocolVersion {
    pub major: u32,
    pub minor: u32,
}

impl ProtocolVersion {
    /// 这一版协议。
    pub fn current() -> Self {
        Self {
            major: HOST_PROTOCOL_MAJOR,
            minor: HOST_PROTOCOL_MINOR,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandshakeReceipt {
    pub owner_subject_id: String,
    pub runtime_instance_id: String,
    pub host_instance_id: String,
    pub manifest: HostCapabilityManifest,
    pub clock_baseline: ClockReading,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CredentialSnapshot {
    #[serde(rename = "ref")]
    pub credential_ref: ExactRef,
    pub label: String,
    pub state: String,
    /// 这一把钥匙被换过几次。**替换按它做 CAS**。
    ///
    /// 没有版本就说不出「我要换的是我刚读到的那一份」——两个并发的
    /// 轮换会互相盖掉，而且谁都不知道。
    pub version: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StorageBatchAction {
    Compare,
    Discard,
}

/// 只比较或移除已退出索引的分项时，回执为原记录。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBatchItem {
    pub batch_action: Option<StorageBatchAction>,
    pub kind: String,
    pub id: String,
    pub expected_version: u64,
    pub metadata: serde_json::Value,
    #[serde(default, with = "storage_bytes")]
    pub secure_body: Option<Vec<u8>>,
}

mod storage_bytes {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use serde::{Deserialize, Deserializer, Serializer};
    pub fn serialize<S: Serializer>(bytes: &Option<Vec<u8>>, s: S) -> Result<S::Ok, S::Error> {
        match bytes {
            Some(raw) => s.serialize_some(&STANDARD.encode(raw)),
            None => s.serialize_none(),
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<u8>>, D::Error> {
        Option::<String>::deserialize(d)?
            .map(|body| STANDARD.decode(body).map_err(serde::de::Error::custom))
            .transpose()
    }
}

/// 毁钥回执。`destroyed` 是 Host 说的：钥匙串里那份材料**真的没了**。
///
/// 「没报错就算毁了」不成立——那只能证明调用没抛。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialDestruction {
    #[serde(rename = "ref")]
    pub credential_ref: ExactRef,
    pub destroyed: bool,
}

/// 出网通道。四类不能互相冒充：放行了模型不等于放行了网页，也不等于放行了钩子往外发。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkChannel {
    Model,
    Web,
    Mcp,
    Hook,
}

impl NetworkChannel {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Model => "model",
            Self::Web => "web",
            Self::Mcp => "mcp",
            Self::Hook => "hook",
        }
    }
}

/// 钥匙怎么放进请求。`None` 是**这一次没有钥匙**：公开网页、本机 MCP，以及回环上的
/// 本机模型（无密码 Ollama / LM Studio）。模型通道上不带钥匙只许打回环。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ModelAuthScheme {
    #[serde(rename = "mcpHeader")]
    McpHeader(String),
    Bearer,
    XApiKey,
    XGoogApiKey,
    XSubscriptionToken,
    None,
}

impl ModelAuthScheme {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::McpHeader(_) => "mcpHeader",
            Self::Bearer => "bearer",
            Self::XApiKey => "x-api-key",
            Self::XGoogApiKey => "x-goog-api-key",
            Self::XSubscriptionToken => "x-subscription-token",
            Self::None => "none",
        }
    }
}

/// 出网允许的 HTTP 方法。缺省 POST；DELETE 只给 MCP 结束会话；GET 给网页、MCP 和改图下载。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum ModelNetworkMethod {
    Post,
    Delete,
    Get,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentSubstitution {
    pub placeholder: String,
    pub stage_id: String,
}

/// 一次出网的准备。与 JS 侧 `ModelNetworkPrepareInput` 的线形状一一对应。
///
/// `body` 是 **base64**：这条 IPC 是 JSON 的，数字数组是字节数的四倍多。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkPrepareRequest {
    pub channel: NetworkChannel,
    pub endpoint: String,
    pub address_policy: Option<NetworkAddressPolicy>,
    pub credential_ref: Option<ExactRef>,
    pub method: Option<ModelNetworkMethod>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<AttachmentSubstitution>,
    pub body: String,
    /// 下面两张表的缺省值。不是整条流的总时长。
    pub timeout_ms: u64,
    /// 发出到拿到最终响应头（含重定向各跳）的上限，**拿到头就撤**。
    pub connect_timeout_ms: Option<u64>,
    /// 拿到头之后，两块正文之间最长静默多久。
    pub idle_timeout_ms: Option<u64>,
    /// App 点了名要从答复里读的字段。没点名的不出 Host。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer_fields: Option<ModelAnswerFields>,
    pub auth_scheme: ModelAuthScheme,
    #[serde(default)]
    pub extra_headers: HashMap<String, String>,
    /// 声明的和收到的正文字节都不许超过它。
    pub max_response_bytes: Option<u64>,
    /// 只 GET 这次已完成的模型调用返回的那张图：不带钥匙、不带正文、不带头。
    pub image_download_of: Option<ModelNetworkHandle>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAddressPolicy {
    pub loopback: bool,
    pub private_network: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkPrepareReceipt {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub address_policy_applied: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelNetworkHandle {
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkInspect {
    pub status: String,
    pub dispatched: bool,
    /// 对方**明确说**这次可以再发一次（408/429/500/502/503/504/529），或连接在第一个
    /// 回答字节之前断了。不是「我们猜它幂等」。
    pub retryable: bool,
    pub retry_after_ms: Option<f64>,
    /// 断时一个回答字节都没收到（对方可能已收下并计费）：重试按小上限算。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unanswered: Option<bool>,
    /// 等太久没有新字节，掐断了：一直不回头，或回了头之后静默。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub idle_timed_out: Option<bool>,
    /// 最终响应头到手之后，点了名的那几个字段。
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<ModelAnswer>,
}

/// 与 JS 侧 `ModelAnswerFields` 一一对应：响应头的名字，和拒绝正文 JSON 里的字段路径（`error.code`）。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelAnswerFields {
    #[serde(default)]
    pub headers: Vec<String>,
    #[serde(default)]
    pub rejection: Vec<String>,
}

/// 与 JS 侧 `ModelAnswer` 一一对应。只有点了名的字段。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelAnswer {
    pub status: u16,
    pub headers: std::collections::BTreeMap<String, String>,
    pub rejection: std::collections::BTreeMap<String, serde_json::Value>,
}

/// 最终 HTTP 响应头里 MCP 要的三个有界字段。不是任意 headers。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkResponseInfo {
    pub status: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mcp_session_id: Option<String>,
}

/// 错误信封上除错误码和消息外允许的结构化信息。都是有界的标签，对方原文永远不在这里。
#[derive(Debug, Clone, Copy, Default)]
pub struct HostErrorDetail {
    /// The Host obtained a key but could not authenticate this encrypted body.
    pub body_rejected: bool,
    /// Existing storage key needs user authorization. Never report this for a rejected body.
    pub storage_key_access_denied: bool,
    /// 对方回的 HTTP 状态码（400–599）。
    pub status: Option<u16>,
    /// 在本机归好类的闭集标签。
    pub provider_reason: Option<ProviderReason>,
    /// 同一请求可以再发一次。
    pub retryable: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum HostError {
    #[error("{message}")]
    Failed {
        code: &'static str,
        message: String,
        detail: HostErrorDetail,
    },
}

impl HostError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self::Failed {
            code,
            message: message.into(),
            detail: HostErrorDetail::default(),
        }
    }

    /// 带上有界的细节。超出 400–599 的状态码不带。
    pub fn with_detail(self, detail: HostErrorDetail) -> Self {
        match self {
            Self::Failed { code, message, .. } => Self::Failed {
                code,
                message,
                detail: HostErrorDetail {
                    status: detail.status.filter(|status| (400..=599).contains(status)),
                    ..detail
                },
            },
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::Failed { code, .. } => code,
        }
    }

    pub fn detail(&self) -> HostErrorDetail {
        match self {
            Self::Failed { detail, .. } => *detail,
        }
    }
}

impl serde::Serialize for HostError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Body<'a> {
            code: &'a str,
            message: &'a str,
            #[serde(skip_serializing_if = "Option::is_none")]
            status: Option<u16>,
            #[serde(skip_serializing_if = "Option::is_none")]
            provider_reason: Option<ProviderReason>,
            #[serde(skip_serializing_if = "std::ops::Not::not")]
            retryable: bool,
            #[serde(skip_serializing_if = "std::ops::Not::not")]
            body_rejected: bool,
            #[serde(skip_serializing_if = "std::ops::Not::not")]
            storage_key_access_denied: bool,
        }
        match self {
            Self::Failed {
                code,
                message,
                detail,
            } => Body {
                code,
                message,
                status: detail.status,
                provider_reason: detail.provider_reason,
                retryable: detail.retryable,
                body_rejected: *code == "STORAGE_ENCRYPTION_UNAVAILABLE" && detail.body_rejected,
                storage_key_access_denied: *code == "STORAGE_ENCRYPTION_UNAVAILABLE"
                    && !detail.body_rejected
                    && detail.storage_key_access_denied,
            }
            .serialize(serializer),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_envelope_carries_only_bounded_labels() {
        let plain = serde_json::to_value(HostError::new("MODEL_HTTP_ERROR", "rejected")).unwrap();
        assert_eq!(
            plain,
            serde_json::json!({ "code": "MODEL_HTTP_ERROR", "message": "rejected" })
        );
        let detailed = serde_json::to_value(
            HostError::new("MODEL_HTTP_ERROR", "rejected").with_detail(HostErrorDetail {
                status: Some(400),
                provider_reason: Some(ProviderReason::ContextOverflow),
                retryable: true,
                ..Default::default()
            }),
        )
        .unwrap();
        let rejected = serde_json::to_value(
            HostError::new("STORAGE_ENCRYPTION_UNAVAILABLE", "failed").with_detail(
                HostErrorDetail {
                    body_rejected: true,
                    ..Default::default()
                },
            ),
        )
        .unwrap();
        assert_eq!(rejected["bodyRejected"], true);
        let denied = serde_json::to_value(
            HostError::new("STORAGE_ENCRYPTION_UNAVAILABLE", "unavailable").with_detail(
                HostErrorDetail {
                    storage_key_access_denied: true,
                    ..Default::default()
                },
            ),
        )
        .unwrap();
        assert_eq!(denied["storageKeyAccessDenied"], true);
        assert!(denied.get("bodyRejected").is_none());
        assert!(rejected.get("storageKeyAccessDenied").is_none());
        assert!(detailed.get("bodyRejected").is_none());
        assert_eq!(detailed["status"], 400);
        assert_eq!(detailed["providerReason"], "context-overflow");
        assert_eq!(detailed["retryable"], true);
        let odd = serde_json::to_value(HostError::new("MODEL_HTTP_ERROR", "x").with_detail(
            HostErrorDetail {
                status: Some(200),
                ..Default::default()
            },
        ))
        .unwrap();
        assert!(odd.get("status").is_none());
    }

    #[test]
    fn wire_names_match_the_js_contract() {
        let manifest = HostCapabilityManifest {
            schema_version: 1,
            protocol: ProtocolVersion::current(),
            host_instance_id: "h".into(),
            platform: "macos".into(),
            command_escalation: false,
            capabilities: HostCapabilityTable {
                secrets: HostCapabilityState::Present,
                network: HostCapabilityState::Present,
                clock: HostCapabilityState::Present,
                storage: HostCapabilityState::Present,
                sandbox: HostCapabilityState::Absent,
                workspace_read: HostCapabilityState::Present,
                workspace_write: HostCapabilityState::Absent,
                workspace_command: HostCapabilityState::Absent,
                resource_intake: HostCapabilityState::Absent,
            },
            enterprise_network: Some(EnterpriseNetworkDeclaration {
                proxy: EgressProxy::None,
                trust: CertificateTrust::BundledExtra,
            }),
            detached: false,
        };
        let value = serde_json::to_value(&manifest).unwrap();
        assert_eq!(value["protocol"]["minor"], HOST_PROTOCOL_MINOR);
        assert_eq!(value["enterpriseNetwork"]["proxy"], "none");
        assert_eq!(value["enterpriseNetwork"]["trust"], "bundled+extra");
        assert_eq!(value["detached"], false);

        let request: ModelNetworkPrepareRequest = serde_json::from_value(serde_json::json!({
            "channel": "hook",
            "endpoint": "https://hooks.example.com/",
            "body": "aGk=",
            "timeoutMs": 1000,
            "authScheme": "x-goog-api-key",
            "method": "GET"
        }))
        .unwrap();
        assert_eq!(request.channel, NetworkChannel::Hook);
        assert_eq!(request.auth_scheme, ModelAuthScheme::XGoogApiKey);
        assert_eq!(request.method, Some(ModelNetworkMethod::Get));
        assert!(request.extra_headers.is_empty());
        assert!(request.image_download_of.is_none());
    }
}
