use std::collections::{BTreeSet, HashMap};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use serde_json::{Map, Value, json};

use prologue_host_contract::{CAPABILITY_COMMANDS, WIRE_SCHEMA_VERSION, sha256_digest};

use super::secure_content::KeychainVault;

#[derive(Clone)]
pub(crate) struct HandshakeState {
    pub(crate) host_instance_id: String,
    pub(crate) attestation_ref: String,
    replays: HashMap<String, Replay>,
    accepted_apps: HashMap<String, String>,
}

#[derive(Clone)]
struct Replay {
    request_fingerprint: String,
    response: Value,
}

impl HandshakeState {
    pub(crate) fn new() -> Result<Self, ()> {
        Ok(Self {
            host_instance_id: random_ref("host")?,
            attestation_ref: "attestation:prologue-host-v1".to_owned(),
            replays: HashMap::new(),
            accepted_apps: HashMap::new(),
        })
    }

    pub(crate) fn app_is_attested(
        &self,
        app_id: &str,
        owner_subject_id: &str,
        expected_owner: &str,
    ) -> bool {
        owner_subject_id == expected_owner
            && self
                .accepted_apps
                .get(app_id)
                .is_some_and(|attested_owner| attested_owner == owner_subject_id)
    }

    pub(crate) fn handshake(
        &mut self,
        payload: &Value,
        owner_subject_id: &str,
        vault: &KeychainVault,
    ) -> Result<Value, &'static str> {
        let (nonce, normalized) = normalized_input(payload)?;
        let request_fingerprint = sha256_digest(normalized.canonical_request().as_bytes());
        if let Some(replay) = self.replays.get(nonce) {
            if replay.request_fingerprint == request_fingerprint {
                return Ok(replay.response.clone());
            }
            return Err("IDEMPOTENCY_CONFLICT");
        }

        let runtime_instance_id =
            random_ref("runtime").map_err(|_| "HOST_TRANSPORT_UNAVAILABLE")?;
        let manifest = manifest_value(&self.host_instance_id, &self.attestation_ref);
        let manifest_digest = manifest
            .get("manifestDigest")
            .and_then(Value::as_str)
            .ok_or("HOST_RESPONSE_INVALID")?;
        // The final negotiation digest binds the opaque proof reference. The
        // proof HMAC uses the same exact canonical frame with a fixed slot,
        // because a MAC cannot include its own output as input.
        let attestation_identity = json!({
            "clientHandshakeNonce": nonce,
            "ownerSubjectId": owner_subject_id,
            "runtimeInstanceId": runtime_instance_id,
            "proofRef": "proof:pending",
        });
        let proof_ref = vault
            .attestation_proof(&normalized.canonical_negotiation(
                &attestation_identity,
                &self.host_instance_id,
                &self.attestation_ref,
                manifest_digest,
            ))
            .map_err(|_| "RUNTIME_IDENTITY_REJECTED")?;
        let identity_proof = json!({
            "clientHandshakeNonce": nonce,
            "ownerSubjectId": owner_subject_id,
            "runtimeInstanceId": runtime_instance_id,
            "proofRef": proof_ref,
        });
        let negotiated = sha256_digest(
            normalized
                .canonical_negotiation(
                    &identity_proof,
                    &self.host_instance_id,
                    &self.attestation_ref,
                    manifest_digest,
                )
                .as_bytes(),
        );
        let response = json!({
            "identityProof": identity_proof,
            "manifest": manifest,
            "negotiatedDigest": negotiated,
        });
        // This is deliberately the last fallible-free state mutation. Every
        // closed-shape/protocol/capability check and all random proof material
        // have already succeeded, so a rejected handshake cannot authorize an
        // app for a later business command.
        self.accepted_apps
            .insert(normalized.app_id.clone(), owner_subject_id.to_owned());
        self.replays.insert(
            nonce.to_owned(),
            Replay {
                request_fingerprint,
                response: response.clone(),
            },
        );
        Ok(response)
    }
}

/// Validates every closed handshake field and capability request before the
/// plugin touches Keychain identity or mutates accepted-app/replay state.
pub(crate) fn validate_input(payload: &Value) -> Result<(), &'static str> {
    normalized_input(payload).map(|_| ())
}

fn normalized_input(payload: &Value) -> Result<(&str, NormalizedRequest), &'static str> {
    let payload = exact(Some(payload), &["clientHandshakeNonce", "request"])?;
    let nonce = text(payload.get("clientHandshakeNonce"))?;
    if !is_nonce(nonce) {
        return Err("HOST_RESPONSE_INVALID");
    }
    let request = payload.get("request").ok_or("RUNTIME_OPTIONS_INVALID")?;
    let normalized = NormalizedRequest::parse(request)?;
    normalized.validate_supported_capabilities()?;
    Ok((nonce, normalized))
}

struct NormalizedRequest {
    client_max_minor: u64,
    app_id: String,
    app_version: String,
    data_compatibility_version: u64,
    required: Vec<CapabilityRequest>,
    optional: Vec<CapabilityRequest>,
}

#[derive(Clone)]
struct CapabilityRequest {
    id: String,
    min_major: u64,
    min_minor: u64,
    required: bool,
}

impl NormalizedRequest {
    fn parse(value: &Value) -> Result<Self, &'static str> {
        let request = exact(
            Some(value),
            &[
                "clientProtocol",
                "app",
                "requiredCapabilities",
                "optionalCapabilities",
            ],
        )?;
        let protocol = exact(request.get("clientProtocol"), &["min", "max"])?;
        let min = exact(protocol.get("min"), &["major", "minor"])?;
        let max = exact(protocol.get("max"), &["major", "minor"])?;
        if number(min.get("major"))? != 1
            || number(min.get("minor"))? != 0
            || number(max.get("major"))? != 1
        {
            return Err("HOST_PROTOCOL_INCOMPATIBLE");
        }
        let client_max_minor = number(max.get("minor"))?;
        let app = exact(
            request.get("app"),
            &["appId", "appVersion", "dataCompatibilityVersion"],
        )?;
        let app_id = text(app.get("appId"))?.to_owned();
        let app_version = text(app.get("appVersion"))?.to_owned();
        let data_compatibility_version = number(app.get("dataCompatibilityVersion"))?;
        if app_id.is_empty() || app_version.is_empty() || data_compatibility_version == 0 {
            return Err("RUNTIME_OPTIONS_INVALID");
        }
        let required = capabilities(request.get("requiredCapabilities"), true)?;
        let optional = capabilities(request.get("optionalCapabilities"), false)?;
        if client_max_minor != 0 {
            return Err("HOST_PROTOCOL_INCOMPATIBLE");
        }
        let required_ids: BTreeSet<_> = required.iter().map(|entry| entry.id.as_str()).collect();
        if optional
            .iter()
            .any(|entry| required_ids.contains(entry.id.as_str()))
        {
            return Err("RUNTIME_OPTIONS_INVALID");
        }
        Ok(Self {
            client_max_minor,
            app_id,
            app_version,
            data_compatibility_version,
            required,
            optional,
        })
    }

    fn validate_supported_capabilities(&self) -> Result<(), &'static str> {
        for request in &self.required {
            let supported = CAPABILITY_COMMANDS.iter().find(|(id, _)| *id == request.id);
            if supported.is_none() || request.min_major != 1 || request.min_minor > 0 {
                return Err("HOST_CAPABILITY_MISSING");
            }
        }
        for request in &self.optional {
            if let Some(_) = CAPABILITY_COMMANDS.iter().find(|(id, _)| *id == request.id) {
                if request.min_major != 1 {
                    return Err("HOST_CAPABILITY_MISSING");
                }
            }
        }
        Ok(())
    }

    fn canonical_request(&self) -> String {
        let required = self
            .required
            .iter()
            .map(CapabilityRequest::canonical)
            .collect::<Vec<_>>()
            .join(",");
        let optional = self
            .optional
            .iter()
            .map(CapabilityRequest::canonical)
            .collect::<Vec<_>>()
            .join(",");
        format!(
            "{{\"clientProtocol\":{{\"min\":{{\"major\":1,\"minor\":0}},\"max\":{{\"major\":1,\"minor\":{}}}}},\"app\":{{\"appId\":{},\"appVersion\":{},\"dataCompatibilityVersion\":{}}},\"requiredCapabilities\":[{}],\"optionalCapabilities\":[{}]}}",
            self.client_max_minor,
            json_string(&self.app_id),
            json_string(&self.app_version),
            self.data_compatibility_version,
            required,
            optional,
        )
    }

    fn canonical_negotiation(
        &self,
        identity_proof: &Value,
        host_instance_id: &str,
        attestation_ref: &str,
        manifest_digest: &str,
    ) -> String {
        let proof = serde_json::to_string(identity_proof).unwrap_or_default();
        let required = self
            .required
            .iter()
            .map(CapabilityRequest::canonical)
            .collect::<Vec<_>>()
            .join(",");
        let optional = self
            .optional
            .iter()
            .map(CapabilityRequest::canonical)
            .collect::<Vec<_>>()
            .join(",");
        format!(
            "prologue-host-negotiation-v1\0{{\"clientProtocol\":{{\"min\":{{\"major\":1,\"minor\":0}},\"max\":{{\"major\":1,\"minor\":{}}}}},\"app\":{{\"appId\":{},\"appVersion\":{},\"dataCompatibilityVersion\":{}}},\"requiredCapabilities\":[{}],\"optionalCapabilities\":[{}],\"identityProof\":{},\"hostInstanceId\":{},\"attestationRef\":{},\"manifestDigest\":{}}}",
            self.client_max_minor,
            json_string(&self.app_id),
            json_string(&self.app_version),
            self.data_compatibility_version,
            required,
            optional,
            proof,
            json_string(host_instance_id),
            json_string(attestation_ref),
            json_string(manifest_digest),
        )
    }
}

impl CapabilityRequest {
    fn canonical(&self) -> String {
        format!(
            "{{\"id\":{},\"minMajor\":{},\"minMinor\":{},\"required\":{}}}",
            json_string(&self.id),
            self.min_major,
            self.min_minor,
            self.required
        )
    }
}

fn capabilities(
    value: Option<&Value>,
    required: bool,
) -> Result<Vec<CapabilityRequest>, &'static str> {
    let rows = value
        .and_then(Value::as_array)
        .ok_or("RUNTIME_OPTIONS_INVALID")?;
    let mut parsed = Vec::with_capacity(rows.len());
    for row in rows {
        let row = exact(Some(row), &["id", "minMajor", "minMinor", "required"])?;
        let row_required = row
            .get("required")
            .and_then(Value::as_bool)
            .ok_or("RUNTIME_OPTIONS_INVALID")?;
        let id = text(row.get("id"))?.to_owned();
        let min_major = number(row.get("minMajor"))?;
        let min_minor = number(row.get("minMinor"))?;
        if row_required != required || id.is_empty() {
            return Err("RUNTIME_OPTIONS_INVALID");
        }
        parsed.push(CapabilityRequest {
            id,
            min_major,
            min_minor,
            required,
        });
    }
    parsed.sort_by(|left, right| left.id.cmp(&right.id));
    if parsed.windows(2).any(|window| window[0].id == window[1].id) {
        return Err("RUNTIME_OPTIONS_INVALID");
    }
    Ok(parsed)
}

fn manifest_value(host_instance_id: &str, attestation_ref: &str) -> Value {
    let capabilities = CAPABILITY_COMMANDS
        .iter()
        .map(|(id, commands)| json!({ "id": id, "major": 1, "minor": 0, "commandIds": commands }))
        .collect::<Vec<_>>();
    let preimage = format!(
        "prologue-host-manifest-v1\0{{\"schemaVersion\":1,\"protocol\":{{\"major\":1,\"minor\":0}},\"hostInstanceId\":{},\"platform\":\"macos\",\"capabilities\":{},\"attestationRef\":{}}}",
        json_string(host_instance_id),
        serde_json::to_string(&capabilities).unwrap_or_default(),
        json_string(attestation_ref),
    );
    json!({
        "schemaVersion": WIRE_SCHEMA_VERSION,
        "protocol": { "major": 1, "minor": 0 },
        "hostInstanceId": host_instance_id,
        "platform": "macos",
        "capabilities": capabilities,
        "attestationRef": attestation_ref,
        "manifestDigest": sha256_digest(preimage.as_bytes()),
    })
}

fn random_ref(prefix: &str) -> Result<String, ()> {
    let mut bytes = [0_u8; 24];
    fill(&mut bytes).map_err(|_| ())?;
    Ok(format!("{prefix}:{}", URL_SAFE_NO_PAD.encode(bytes)))
}

fn exact<'a>(
    value: Option<&'a Value>,
    expected: &[&str],
) -> Result<&'a Map<String, Value>, &'static str> {
    let object = value
        .and_then(Value::as_object)
        .ok_or("HOST_RESPONSE_INVALID")?;
    if object.len() != expected.len()
        || expected.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !expected.contains(&key.as_str()))
    {
        return Err("HOST_RESPONSE_INVALID");
    }
    Ok(object)
}

fn text(value: Option<&Value>) -> Result<&str, &'static str> {
    value
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or("RUNTIME_OPTIONS_INVALID")
}

fn number(value: Option<&Value>) -> Result<u64, &'static str> {
    value
        .and_then(Value::as_u64)
        .ok_or("RUNTIME_OPTIONS_INVALID")
}

fn is_nonce(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        && URL_SAFE_NO_PAD
            .decode(value)
            .map(|bytes| bytes.len() == 32 && URL_SAFE_NO_PAD.encode(bytes) == value)
            .unwrap_or(false)
}

fn json_string(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".to_owned())
}
