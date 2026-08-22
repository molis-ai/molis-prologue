//! Host-internal queue head assert against a held patch proposal.
//! Compiled via `#[path]` in focused tests. Not registered on HostState
//! or as a Tauri command.

use serde_json::{Map, Value};

use super::file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use super::patch_proposal::{PatchProposalAuthority, PatchProposalState};

const MAX_REVISION: u64 = 2147483647;
const ITEM_KIND: &str = "file-mutation-queue-item";
const ITEM_PREFIX: &str = "qitem:";
const PROPOSAL_KIND: &str = "patch-proposal";
const PROPOSAL_PREFIX: &str = "proposal:";
const SNAPSHOT_VERSION: &str = "queue-proposal-match-v1";

const MATCH_KEYS: [&str; 4] = ["schemaVersion", "queueRef", "proposalRef", "idempotencyKey"];

#[derive(Clone, Copy, Debug)]
pub(crate) struct PatchQueueMatchFault {
    pub code: &'static str,
}

impl PatchQueueMatchFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

struct MatchRequest {
    queue_ref: Value,
    proposal_ref: Value,
}

pub(crate) fn assert_head_held_proposal(
    queue: &FileMutationQueueState,
    proposals: &PatchProposalState,
    queue_authority: &QueueAuthority,
    proposal_authority: &PatchProposalAuthority,
    payload: &Value,
) -> Result<Value, PatchQueueMatchFault> {
    let request = decode_match(payload)?;
    let queued = queue
        .inspect(queue_authority, &inspect_payload(&request.queue_ref))
        .map_err(|error| PatchQueueMatchFault::new(error.code))?;
    let proposal = proposals
        .inspect(proposal_authority, &inspect_payload(&request.proposal_ref))
        .map_err(|error| PatchQueueMatchFault::new(error.code))?;
    if proposal.get("status") != Some(&Value::from("held")) {
        return Err(PatchQueueMatchFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    if queued.get("rootRef") != proposal.get("rootRef") {
        return Err(PatchQueueMatchFault::new("PATCH_ASSERT_MISMATCH"));
    }
    if queued.get("operationRef") != proposal.get("operationRef") {
        return Err(PatchQueueMatchFault::new("PATCH_ASSERT_MISMATCH"));
    }
    if queued.get("expectedTargetFingerprint") != proposal.get("baseFingerprint") {
        return Err(PatchQueueMatchFault::new("PATCH_ASSERT_MISMATCH"));
    }
    let (item_id, root_id, root_revision, path_identity_fingerprint) =
        extract_head_binding(&queued)?;
    queue
        .assert_head(
            queue_authority,
            &item_id,
            &root_id,
            root_revision,
            &path_identity_fingerprint,
        )
        .map_err(|error| PatchQueueMatchFault::new(error.code))?;
    match_fact(&queued, &proposal)
}

fn inspect_payload(reference: &Value) -> Value {
    let mut body = Map::new();
    body.insert("schemaVersion".to_owned(), Value::from(1));
    body.insert("ref".to_owned(), reference.clone());
    Value::Object(body)
}

fn extract_head_binding(
    queued: &Value,
) -> Result<(String, String, u32, String), PatchQueueMatchFault> {
    let item_id = queued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?
        .to_owned();
    let root_id = queued
        .pointer("/rootRef/id")
        .and_then(Value::as_str)
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?
        .to_owned();
    let root_revision = queued
        .pointer("/rootRef/revision")
        .and_then(Value::as_u64)
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?;
    if root_revision < 1 || root_revision > MAX_REVISION {
        return Err(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"));
    }
    let path_identity_fingerprint = queued
        .get("pathIdentityFingerprint")
        .and_then(Value::as_str)
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?
        .to_owned();
    Ok((
        item_id,
        root_id,
        root_revision as u32,
        path_identity_fingerprint,
    ))
}

fn match_fact(queued: &Value, proposal: &Value) -> Result<Value, PatchQueueMatchFault> {
    let queue_ref = queued
        .get("ref")
        .cloned()
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?;
    let proposal_ref = proposal
        .get("ref")
        .cloned()
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?;
    let base_fingerprint = proposal
        .get("baseFingerprint")
        .cloned()
        .ok_or(PatchQueueMatchFault::new("PATCH_UNAVAILABLE"))?;
    let mut output = Map::new();
    output.insert("schemaVersion".to_owned(), Value::from(1));
    output.insert(
        "snapshotVersion".to_owned(),
        Value::String(SNAPSHOT_VERSION.to_owned()),
    );
    output.insert("queueRef".to_owned(), queue_ref);
    output.insert("proposalRef".to_owned(), proposal_ref);
    output.insert("baseFingerprint".to_owned(), base_fingerprint);
    output.insert("status".to_owned(), Value::from("matched"));
    Ok(Value::Object(output))
}

fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, PatchQueueMatchFault> {
    let object = value
        .as_object()
        .ok_or(PatchQueueMatchFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, PatchQueueMatchFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(PatchQueueMatchFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn is_safe_ascii(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || bytes.len() > 256 {
        return false;
    }
    bytes.iter().enumerate().all(|(index, byte)| match byte {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' => true,
        b'.' | b'_' | b':' | b'@' | b'/' | b'-' => index > 0,
        _ => false,
    })
}

fn decode_u64(value: Option<&Value>) -> Result<u64, PatchQueueMatchFault> {
    let value = value.ok_or(PatchQueueMatchFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    value
        .as_u64()
        .ok_or(PatchQueueMatchFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, PatchQueueMatchFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(
    value: Option<&Value>,
    kind: &str,
) -> Result<(String, u32), PatchQueueMatchFault> {
    let object = exact(
        value.ok_or(PatchQueueMatchFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn decode_typed_ref(
    value: Option<&Value>,
    kind: &str,
    prefix: &str,
) -> Result<(), PatchQueueMatchFault> {
    let (id, revision) = decode_shape_ref(value, kind)?;
    if revision != 1 || !id.starts_with(prefix) {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    Ok(())
}

fn decode_match(payload: &Value) -> Result<MatchRequest, PatchQueueMatchFault> {
    let body = exact(payload, &MATCH_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    decode_typed_ref(body.get("queueRef"), ITEM_KIND, ITEM_PREFIX)?;
    decode_typed_ref(body.get("proposalRef"), PROPOSAL_KIND, PROPOSAL_PREFIX)?;
    let idempotency_key = owner_part(body.get("idempotencyKey"))?;
    if !is_safe_ascii(idempotency_key) {
        return Err(PatchQueueMatchFault::new("PATCH_INVALID"));
    }
    Ok(MatchRequest {
        queue_ref: body.get("queueRef").expect("closed queueRef").clone(),
        proposal_ref: body.get("proposalRef").expect("closed proposalRef").clone(),
    })
}
