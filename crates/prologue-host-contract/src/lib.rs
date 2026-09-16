//! Host 线协议：命令名、握手信封、能力四态和成功/失败形状。
//! 只描述两边怎么说话，不执行。命令按队列增加，不预留空位。

use serde::{Deserialize, Serialize};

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
    pub capabilities: HostCapabilityTable,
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
    /// 本机大文件吸入。桌面原生实现还没做——诚实报 `absent`。
    #[serde(rename = "resource.intake")]
    pub resource_intake: HostCapabilityState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProtocolVersion {
    pub major: u32,
    pub minor: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandshakeRequest {
    pub app: AppIdentity,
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
#[serde(rename_all = "camelCase")]
pub struct CredentialWriteRequest {
    pub label: String,
    pub secret: Vec<u8>,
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

/// 毁钥回执。`destroyed` 是 Host 说的：钥匙串里那份材料**真的没了**。
///
/// 「没报错就算毁了」不成立——那只能证明调用没抛。
/// 批量提交里的一条。形状和单条提交一致。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBatchItem {
    pub kind: String,
    pub id: String,
    pub expected_version: u64,
    pub metadata: serde_json::Value,
    pub secure_body: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialDestruction {
    #[serde(rename = "ref")]
    pub credential_ref: ExactRef,
    pub destroyed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkPrepareRequest {
    pub endpoint: String,
    pub credential_ref: Option<ExactRef>,
    pub body: Vec<u8>,
    pub timeout_ms: u64,
    pub method: Option<String>,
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
    pub retryable: bool,
    pub retry_after_ms: Option<f64>,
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

#[derive(Debug, thiserror::Error)]
pub enum HostError {
    #[error("{message}")]
    Failed { code: &'static str, message: String },
}

impl HostError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self::Failed {
            code,
            message: message.into(),
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::Failed { code, .. } => code,
        }
    }
}

impl serde::Serialize for HostError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        #[derive(Serialize)]
        struct Body<'a> {
            code: &'a str,
            message: &'a str,
        }
        match self {
            Self::Failed { code, message } => Body { code, message }.serialize(serializer),
        }
    }
}
