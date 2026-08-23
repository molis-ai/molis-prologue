//! Fail-closed ITEM-04 Session command decoder. Native Session persistence is
//! intentionally absent until its storage contract is accepted.

use serde_json::Value;

use super::{exact, WireFault};

const REQUEST_KEYS: [&str; 2] = ["schemaVersion", "sessionId"];

pub(crate) fn handle(payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &REQUEST_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let session_id = body
        .get("sessionId")
        .and_then(Value::as_str)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if !valid_session_id(session_id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Err(WireFault::new("STORAGE_UNAVAILABLE"))
}

fn valid_session_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    let Some(first) = bytes.first() else {
        return false;
    };
    bytes.len() <= 256
        && first.is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}
