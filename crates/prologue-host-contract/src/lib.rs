//! Host 线协议：本切片只用握手、只写密钥和模型发网。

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
    pub capabilities: Vec<String>,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNetworkPrepareRequest {
    pub endpoint: String,
    pub credential_ref: ExactRef,
    pub body: Vec<u8>,
    pub timeout_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelNetworkHandle {
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelNetworkInspect {
    pub status: String,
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
