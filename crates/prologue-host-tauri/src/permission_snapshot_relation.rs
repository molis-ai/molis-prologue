//! Typed permission snapshot relation command decoders. Wire validation
//! happens before any SQLite call.

use prologue_host_contract::canonical_base64;
use prologue_storage::permission_relation::{
    self, BindingWire, ExactRefWire, GetResponse, GuardSnapshot, MAX_BINDINGS, MAX_VALUE_BYTES,
    PublishRequest, PublishResponse, RULE_SET_KIND, RULE_SET_STORED_CODEC_ID, RuleSetBinding,
    SNAPSHOT_CODEC_ID, SNAPSHOT_KIND, SnapshotCommit, TombstoneCommit, TombstoneRequest,
    TombstoneResponse,
};
use prologue_storage::sqlite::MutationClock;
use serde_json::{Map, Value, json};

use super::{
    HostState, WireFault, attested_owner, bytes, exact, parse_owner, storage_fault, text,
    u32_number,
};

const DIGEST_PATTERN_LEN: usize = 71;

fn digest(value: Option<&Value>) -> Result<&str, WireFault> {
    let value = text(value)?;
    if value.len() != DIGEST_PATTERN_LEN
        || !value.starts_with("sha256:")
        || !value[7..]
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(value)
}

fn exact_ref(value: Option<&Value>, expected_kind: &str) -> Result<ExactRefWire, WireFault> {
    let object = exact(
        value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    let kind = text(object.get("kind"))?;
    let id = text(object.get("id"))?;
    let revision = u32_number(object.get("revision"))?;
    if kind != expected_kind || id.is_empty() || revision == 0 {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(ExactRefWire {
        kind: kind.to_owned(),
        id: id.to_owned(),
        revision,
    })
}

fn commit_object<'a>(value: Option<&'a Value>) -> Result<&'a Map<String, Value>, WireFault> {
    exact(
        value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        &[
            "kind",
            "id",
            "expectedRevision",
            "value",
            "codecId",
            "codecVersion",
            "idempotencyKey",
            "inputFingerprint",
        ],
    )
}

fn compare_ref(left: &ExactRefWire, right: &ExactRefWire) -> std::cmp::Ordering {
    left.kind
        .cmp(&right.kind)
        .then_with(|| left.id.cmp(&right.id))
        .then_with(|| left.revision.cmp(&right.revision))
}

fn parse_bindings(value: Option<&Value>) -> Result<Vec<RuleSetBinding>, WireFault> {
    let items = value
        .and_then(Value::as_array)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if items.len() > MAX_BINDINGS {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let mut bindings = Vec::with_capacity(items.len());
    for item in items {
        let object = exact(item, &["ruleSetRef", "contentDigest"])?;
        let rule_set_ref = exact_ref(object.get("ruleSetRef"), RULE_SET_KIND)?;
        let content_digest = digest(object.get("contentDigest"))?.to_owned();
        bindings.push((rule_set_ref, content_digest));
    }
    for window in bindings.windows(2) {
        if compare_ref(&window[0].0, &window[1].0) != std::cmp::Ordering::Less {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
    }
    Ok(bindings
        .into_iter()
        .map(|(rule_set_ref, content_digest)| RuleSetBinding {
            rule_set_id: rule_set_ref.id,
            rule_set_revision: rule_set_ref.revision,
            content_digest,
        })
        .collect())
}

fn parse_relation_clock(value: Option<&Value>) -> Result<MutationClock<'_>, WireFault> {
    let object = exact(
        value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        &["wallTimeMs", "monotonicMs", "clockFingerprint"],
    )?;
    let fingerprint = text(object.get("clockFingerprint"))?;
    let wall_time_ms = object
        .get("wallTimeMs")
        .and_then(Value::as_u64)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let monotonic_ms = object
        .get("monotonicMs")
        .and_then(Value::as_u64)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    Ok(MutationClock {
        wall_time_ms,
        monotonic_ms,
        fingerprint,
    })
}

fn parse_guard(value: Option<&Value>) -> Result<GuardSnapshot, WireFault> {
    let object = exact(
        value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        &[
            "targetRef",
            "guardRevision",
            "referenceCount",
            "referenceSetDigest",
        ],
    )?;
    Ok(GuardSnapshot {
        target_ref: exact_ref(object.get("targetRef"), RULE_SET_KIND)?,
        guard_revision: u32_number(object.get("guardRevision"))?,
        reference_count: u32_number(object.get("referenceCount"))?,
        reference_set_digest: digest(object.get("referenceSetDigest"))?.to_owned(),
    })
}

fn receipt_json(receipt: &permission_relation::StoreReceipt) -> Value {
    json!({
        "ref": {
            "kind": receipt.r#ref.kind,
            "id": receipt.r#ref.id,
            "revision": receipt.r#ref.revision
        },
        "previousRevision": receipt.previous_revision,
        "revision": receipt.revision,
        "inputFingerprint": receipt.input_fingerprint,
        "valueDigest": receipt.value_digest
    })
}

fn guard_json(guard: &GuardSnapshot) -> Value {
    json!({
        "targetRef": {
            "kind": guard.target_ref.kind,
            "id": guard.target_ref.id,
            "revision": guard.target_ref.revision
        },
        "guardRevision": guard.guard_revision,
        "referenceCount": guard.reference_count,
        "referenceSetDigest": guard.reference_set_digest
    })
}

fn publish_json(response: &PublishResponse) -> Value {
    json!({
        "storeReceipt": receipt_json(&response.store_receipt),
        "edgeCount": response.edge_count,
        "edgeSetDigest": response.edge_set_digest
    })
}

fn get_json(response: &GetResponse) -> Value {
    json!({
        "snapshot": {
            "ref": {
                "kind": response.snapshot.r#ref.kind,
                "id": response.snapshot.r#ref.id,
                "revision": response.snapshot.r#ref.revision
            },
            "codecId": response.snapshot.codec_id,
            "codecVersion": response.snapshot.codec_version,
            "value": canonical_base64(&response.snapshot.value),
            "valueDigest": response.snapshot.value_digest
        },
        "ruleSetBindings": response.rule_set_bindings.iter().map(|binding: &BindingWire| json!({
            "ruleSetRef": {
                "kind": binding.rule_set_ref.kind,
                "id": binding.rule_set_ref.id,
                "revision": binding.rule_set_ref.revision
            },
            "contentDigest": binding.content_digest
        })).collect::<Vec<_>>(),
        "edgeCount": response.edge_count,
        "edgeSetDigest": response.edge_set_digest
    })
}

fn tombstone_json(response: &TombstoneResponse) -> Value {
    match response {
        TombstoneResponse::Committed {
            store_receipt,
            committed_guard,
        } => json!({
            "outcome": "committed",
            "storeReceipt": receipt_json(store_receipt),
            "committedGuard": guard_json(committed_guard)
        }),
        TombstoneResponse::ReferencesPresent { reference_count } => json!({
            "outcome": "references_present",
            "referenceCount": reference_count
        }),
        TombstoneResponse::GuardChanged => json!({ "outcome": "guard_changed" }),
        TombstoneResponse::ResourceConflict { current_revision } => json!({
            "outcome": "resource_conflict",
            "currentRevision": current_revision
        }),
        TombstoneResponse::TargetTombstoned => json!({ "outcome": "target_tombstoned" }),
    }
}

pub(crate) fn handle_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "targetRef", "commandFingerprint"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let target = exact_ref(body.get("targetRef"), RULE_SET_KIND)?;
    let _ = digest(body.get("commandFingerprint"))?;
    let guard =
        permission_relation::inspect(&state.store, &owner_digest, &target.id, target.revision)
            .map_err(storage_fault)?;
    Ok(guard_json(&guard))
}

pub(crate) fn handle_get(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "snapshotRef"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let snapshot = exact_ref(body.get("snapshotRef"), SNAPSHOT_KIND)?;
    if snapshot.revision != 1 {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let record = permission_relation::get(&state.store, &owner_digest, &snapshot.id)
        .map_err(storage_fault)?;
    Ok(get_json(&record))
}

pub(crate) fn handle_publish(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &["owner", "snapshotCommit", "ruleSetBindings", "clock"],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let commit = commit_object(body.get("snapshotCommit"))?;
    if text(commit.get("kind"))? != SNAPSHOT_KIND {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let id = text(commit.get("id"))?;
    let expected_revision = u32_number(commit.get("expectedRevision"))?;
    if expected_revision != 0 {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let value = bytes(commit.get("value"), MAX_VALUE_BYTES)?;
    if value.is_empty() {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    if text(commit.get("codecId"))? != SNAPSHOT_CODEC_ID {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_version = u32_number(commit.get("codecVersion"))?;
    let idempotency_key = text(commit.get("idempotencyKey"))?;
    let input_fingerprint = digest(commit.get("inputFingerprint"))?;
    let bindings = parse_bindings(body.get("ruleSetBindings"))?;
    let clock = parse_relation_clock(body.get("clock"))?;
    let host_clock_matches = state.clock.matches_fingerprint(clock.fingerprint);
    let response = permission_relation::publish_with_host_clock(
        &state.store,
        PublishRequest {
            owner_digest: &owner_digest,
            commit: SnapshotCommit {
                kind: SNAPSHOT_KIND,
                id,
                expected_revision,
                value: &value,
                codec_id: SNAPSHOT_CODEC_ID,
                codec_version,
                idempotency_key,
                input_fingerprint,
            },
            bindings: &bindings,
            clock,
        },
        host_clock_matches,
    )
    .map_err(storage_fault)?;
    Ok(publish_json(&response))
}

pub(crate) fn handle_tombstone(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "policy", "prepared", "commit", "clock"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let policy = text(body.get("policy"))?;
    if !matches!(
        policy,
        "preserve_frozen_snapshot" | "revoke_on_next_use" | "deny_while_referenced"
    ) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let prepared = parse_guard(body.get("prepared"))?;
    let commit = commit_object(body.get("commit"))?;
    if text(commit.get("kind"))? != RULE_SET_KIND {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let id = text(commit.get("id"))?;
    if id != prepared.target_ref.id {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let expected_revision = u32_number(commit.get("expectedRevision"))?;
    let value = bytes(commit.get("value"), MAX_VALUE_BYTES)?;
    if value.is_empty() {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    if text(commit.get("codecId"))? != RULE_SET_STORED_CODEC_ID {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_version = u32_number(commit.get("codecVersion"))?;
    let idempotency_key = text(commit.get("idempotencyKey"))?;
    let input_fingerprint = digest(commit.get("inputFingerprint"))?;
    let clock = parse_relation_clock(body.get("clock"))?;
    let host_clock_matches = state.clock.matches_fingerprint(clock.fingerprint);
    let response = permission_relation::tombstone_with_host_clock(
        &state.store,
        TombstoneRequest {
            owner_digest: &owner_digest,
            policy,
            prepared,
            commit: TombstoneCommit {
                kind: RULE_SET_KIND,
                id,
                expected_revision,
                value: &value,
                codec_id: RULE_SET_STORED_CODEC_ID,
                codec_version,
                idempotency_key,
                input_fingerprint,
            },
            clock,
        },
        host_clock_matches,
    )
    .map_err(storage_fault)?;
    Ok(tombstone_json(&response))
}
