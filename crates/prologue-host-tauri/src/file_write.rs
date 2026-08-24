//! Host file-write prepare/commit commands. Prepare persists HOLD with
//! write=0. Commit fail-closed lookups 7–9, then refuses while a
//! conditional existing-file replace primitive is unavailable.

use prologue_host_contract::sha256_digest;
use serde_json::{json, Map, Value};

use super::{
    authorized_root::{GrantSnapshot, RootAuthority},
    checkpoint::CheckpointAuthority,
    dispatch_fence::FenceAuthority,
    patch_proposal::PatchProposalAuthority,
    policy_receipt::ReceiptCapability,
    root_guard::{
        assert_path, CallbackGrantSnapshot, HostPrivateGrant, PathAssertMode, RootCapability,
        RootPurpose,
    },
    sandbox::SandboxAuthority,
    secret_scan::SecretScanAuthority,
    HostState, WireFault,
};

const PREPARE_KEYS: [&str; 7] = [
    "schemaVersion",
    "rootRef",
    "targetRef",
    "baseFingerprint",
    "patch",
    "operationRef",
    "idempotencyKey",
];
const COMMIT_KEYS: [&str; 11] = [
    "schemaVersion",
    "proposalRef",
    "expectedProposalRevision",
    "expectedTargetFingerprint",
    "effectRef",
    "authorizationGrantRef",
    "policyReceiptRef",
    "sandboxLeaseRef",
    "dispatchFenceRef",
    "checkpointRef",
    "secretScanDecisionRef",
];
const SNAPSHOT_KEYS: [&str; 9] = [
    "schemaVersion",
    "snapshotVersion",
    "ref",
    "rootRef",
    "operationRef",
    "baseFingerprint",
    "textHash",
    "textLength",
    "status",
];
const POLICY_TARGET_PREFIX: &str = "prologue-policy-target-v1\0";
const FENCE_PREIMAGE_PREFIX: &str = "prologue-file-commit-v1";
const MAX_REVISION: u64 = 2147483647;
const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;
const PROPOSAL_PREFIX: &str = "proposal:";
const DIGEST_PREFIX: &str = "sha256:";
const RULESET_ID: &[u8] = b"secret-scan-ruleset.v1";

pub(crate) struct FileWriteFault {
    pub(crate) code: &'static str,
    current_revision: Option<u32>,
}

impl FileWriteFault {
    const fn new(code: &'static str) -> Self {
        Self {
            code,
            current_revision: None,
        }
    }

    fn revision(current_revision: u32) -> Self {
        Self {
            code: "ROOT_REVISION_CONFLICT",
            current_revision: Some(current_revision),
        }
    }
}

struct CommitFacts {
    proposal_id: String,
    proposal_revision: u32,
    expected_target_fingerprint: String,
    effect_id: String,
    effect_revision: u32,
    grant_id: String,
    grant_revision: u32,
    receipt_id: String,
    lease_id: String,
    fence_id: String,
    checkpoint_id: String,
    checkpoint_revision: u32,
    secret_id: String,
    secret_revision: u32,
}

pub(crate) fn handle(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    match operation {
        "prepare" => prepare(state, transport_id, payload).map_err(to_wire),
        "commit" => commit(state, transport_id, payload).map_err(to_wire),
        _ => Err(to_wire(FileWriteFault::new("PATCH_PROTOCOL_INVALID"))),
    }
}

fn prepare(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
) -> Result<Value, FileWriteFault> {
    let body = exact(payload, &PREPARE_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let proposal_authority = proposal_authority(state, transport_id)?;
    let root_authority = state
        .roots
        .authority_for_transport(transport_id)
        .map_err(root_to_write)?;
    let grant = host_grant(
        state
            .roots
            .current_grant(&root_authority, &root_id)
            .map_err(root_to_write)?,
    );
    verify_grant(&grant, root_revision, RootCapability::Write)?;
    let snapshot = state
        .proposals
        .apply(&proposal_authority, payload)
        .map_err(proposal_to_write)?;
    assert_prepare_snapshot(&snapshot)?;
    Ok(snapshot)
}

fn commit(state: &HostState, transport_id: &str, payload: &Value) -> Result<Value, FileWriteFault> {
    let facts = decode_commit(payload)?;
    let root_authority = state
        .roots
        .authority_for_transport(transport_id)
        .map_err(root_to_write)?;
    let proposal_authority = proposal_authority(state, transport_id)?;
    let lease_authority = sandbox_authority(state, transport_id)?;
    let receipt_authority = state
        .policy_receipts
        .authority_for(transport_id)
        .map_err(|_| FileWriteFault::new("FILE_POLICY_DENIED"))?;
    let fence_authority = fence_authority(state, transport_id)?;
    let checkpoint_authority = checkpoint_authority(state, transport_id)?;
    let secret_scan_authority = secret_scan_authority(state, transport_id)?;
    let clock = state
        .clock
        .sample()
        .map_err(|_| FileWriteFault::new("CLOCK_UNSAFE"))?;
    let now_ms = clock.monotonic_ms;
    let wall_ms = clock.wall_time_ms;

    let inspect = state
        .proposals
        .inspect(
            &proposal_authority,
            &json!({
                "schemaVersion": 1,
                "ref": {
                    "kind": "patch-proposal",
                    "id": facts.proposal_id,
                    "revision": facts.proposal_revision
                }
            }),
        )
        .map_err(proposal_to_write)?;
    let status = inspect
        .get("status")
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("PATCH_PROTOCOL_INVALID"))?;
    if status != "held" {
        return Err(FileWriteFault::new("PATCH_PROPOSAL_REVOKED"));
    }
    let live_revision = inspect
        .pointer("/ref/revision")
        .and_then(Value::as_u64)
        .ok_or(FileWriteFault::new("PATCH_PROTOCOL_INVALID"))?;
    if live_revision != u64::from(facts.proposal_revision) {
        return Err(FileWriteFault::new("PATCH_CONFLICT"));
    }
    let held = state
        .proposals
        .binding(&proposal_authority, &facts.proposal_id)
        .map_err(proposal_to_write)?;
    if held.identity_fingerprint != facts.expected_target_fingerprint {
        return Err(FileWriteFault::new("PATCH_CONFLICT"));
    }
    let relative_segments = split_display(&held.safe_relative_display)?;
    let grant = host_grant(
        state
            .roots
            .current_grant(&root_authority, &held.root_id)
            .map_err(root_to_write)?,
    );
    verify_grant(&grant, held.root_revision, RootCapability::Write)?;

    let lease = state
        .sandbox
        .inspect(
            &lease_authority,
            &json!({
                "schemaVersion": 1,
                "ref": {
                    "kind": "sandbox-lease",
                    "id": facts.lease_id,
                    "revision": 1
                }
            }),
            now_ms,
        )
        .map_err(sandbox_to_write)?;
    let lease_status = lease
        .get("status")
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    match lease_status {
        "expired" => return Err(FileWriteFault::new("SANDBOX_LEASE_EXPIRED")),
        "revoked" => return Err(FileWriteFault::new("SANDBOX_LEASE_REVOKED")),
        "active" => {}
        _ => return Err(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID")),
    }
    let lease_root_id = lease
        .pointer("/rootRef/id")
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    let lease_root_revision = lease
        .pointer("/rootRef/revision")
        .and_then(Value::as_u64)
        .ok_or(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    if lease_root_id != held.root_id || lease_root_revision != u64::from(held.root_revision) {
        return Err(FileWriteFault::new("SANDBOX_ASSERT_MISMATCH"));
    }
    let _mode = lease
        .get("mode")
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID"))?
        .to_owned();
    let _digest = lease
        .get("expectedCapabilityDigest")
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("SANDBOX_PROTOCOL_INVALID"))?
        .to_owned();

    let path_fingerprint =
        policy_target_fingerprint(&held.root_id, held.root_revision, &relative_segments)?;
    let live = live_provider(state, &root_authority, &held.root_id);
    assert_path(
        Some(&grant),
        grant.revision,
        RootCapability::Write,
        &relative_segments,
        &path_fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .map_err(path_to_write)?;

    state
        .policy_receipts
        .assert_active(
            &receipt_authority,
            &facts.receipt_id,
            &ReceiptCapability {
                kind: "path".to_owned(),
                operation: "write".to_owned(),
            },
            &held.identity_fingerprint,
            now_ms,
        )
        .map_err(|_| FileWriteFault::new("FILE_POLICY_DENIED"))?;

    let fence_input_hash = fence_input_hash(
        &facts.proposal_id,
        facts.proposal_revision,
        &facts.expected_target_fingerprint,
    );
    state
        .dispatch_fences
        .assert_active(
            &fence_authority,
            &facts.fence_id,
            &facts.effect_id,
            facts.effect_revision,
            &fence_input_hash,
        )
        .map_err(|_| FileWriteFault::new("FILE_POLICY_DENIED"))?;

    lookup_authorization_grant(
        state,
        &fence_authority,
        &facts.grant_id,
        facts.grant_revision,
        wall_ms,
    )?;
    let stored = state
        .proposals
        .stored_text(&proposal_authority, &facts.proposal_id)
        .map_err(proposal_to_write)?;
    lookup_secret_scan_allow(
        state,
        &secret_scan_authority,
        &facts.secret_id,
        facts.secret_revision,
        wall_ms,
        &sha256_digest(stored.as_bytes()),
        &facts.expected_target_fingerprint,
        &sha256_digest(RULESET_ID),
    )?;
    lookup_checkpoint_ready(
        state,
        &checkpoint_authority,
        &facts.checkpoint_id,
        facts.checkpoint_revision,
    )?;
    fail_closed_registered_commit()
}

fn fail_closed_registered_commit() -> Result<Value, FileWriteFault> {
    // macOS has no primitive that conditionally replaces an existing directory
    // entry while comparing the destination inode and the source bytes. Calling
    // the legacy path-based SWAP would reintroduce F-22, so the registered Host
    // command remains unavailable before temp creation, rename, or cleanup.
    Err(FileWriteFault::new("PATCH_UNAVAILABLE"))
}

fn lookup_authorization_grant(
    state: &HostState,
    authority: &FenceAuthority,
    grant_id: &str,
    revision: u32,
    now_wall_ms: u64,
) -> Result<(), FileWriteFault> {
    super::authorization_grant::lookup_for_file_write(
        &state.store,
        &authority.owner_digest,
        &authority.host_instance_epoch,
        grant_id,
        revision,
        now_wall_ms,
    )
    .map_err(|_| FileWriteFault::new("FILE_POLICY_DENIED"))
}

pub(crate) fn lookup_secret_scan_allow(
    state: &HostState,
    authority: &SecretScanAuthority,
    decision_id: &str,
    revision: u32,
    now_ms: u64,
    content_fingerprint: &str,
    target_fingerprint: &str,
    ruleset_fingerprint: &str,
) -> Result<(), FileWriteFault> {
    state
        .secret_scans
        .lookup_allow_bound(
            authority,
            decision_id,
            revision,
            now_ms,
            content_fingerprint,
            target_fingerprint,
            ruleset_fingerprint,
        )
        .map_err(|_| FileWriteFault::new("SECRET_SCAN_REQUIRED"))
}

pub(crate) fn lookup_checkpoint_ready(
    state: &HostState,
    authority: &CheckpointAuthority,
    checkpoint_id: &str,
    _revision: u32,
) -> Result<(), FileWriteFault> {
    state
        .checkpoints
        .lookup_ready_by_checkpoint_id(authority, checkpoint_id)
        .map(|_| ())
        .map_err(|_| FileWriteFault::new("CHECKPOINT_REQUIRED"))
}

fn fence_input_hash(proposal_id: &str, revision: u32, fingerprint: &str) -> String {
    sha256_digest(
        format!("{FENCE_PREIMAGE_PREFIX}\0{proposal_id}\0{revision}\0{fingerprint}").as_bytes(),
    )
}

fn proposal_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<PatchProposalAuthority, FileWriteFault> {
    let sandbox = sandbox_authority(state, transport_id)?;
    Ok(PatchProposalAuthority {
        owner_digest: sandbox.owner_digest,
        runtime_instance: sandbox.runtime_instance,
        host_instance_epoch: sandbox.host_instance_epoch,
    })
}

fn sandbox_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<SandboxAuthority, FileWriteFault> {
    state
        .sandbox
        .authority_for(transport_id)
        .map_err(sandbox_to_write)
}

fn fence_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<FenceAuthority, FileWriteFault> {
    state
        .dispatch_fences
        .authority_for(transport_id)
        .map_err(|_| FileWriteFault::new("FILE_POLICY_DENIED"))
}

fn checkpoint_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<CheckpointAuthority, FileWriteFault> {
    state
        .checkpoints
        .authority_for(transport_id)
        .map_err(|_| FileWriteFault::new("CHECKPOINT_REQUIRED"))
}

fn secret_scan_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<SecretScanAuthority, FileWriteFault> {
    state
        .secret_scans
        .authority_for(transport_id)
        .map_err(|_| FileWriteFault::new("SECRET_SCAN_REQUIRED"))
}

fn verify_grant(
    grant: &HostPrivateGrant,
    expected_revision: u32,
    required: RootCapability,
) -> Result<(), FileWriteFault> {
    if grant.revoked {
        return Err(FileWriteFault::new("ROOT_GRANT_REVOKED"));
    }
    if grant.revision != expected_revision {
        return Err(FileWriteFault::revision(grant.revision));
    }
    if !grant.capabilities.contains(&required) {
        return Err(FileWriteFault::new("ROOT_GRANT_REQUIRED"));
    }
    Ok(())
}

fn host_grant(snapshot: GrantSnapshot) -> HostPrivateGrant {
    let purpose = if snapshot.capabilities.iter().any(|value| value == "write") {
        RootPurpose::AgentWorkspace
    } else {
        RootPurpose::ReadContext
    };
    HostPrivateGrant {
        id: snapshot.id,
        revision: snapshot.revision,
        purpose,
        capabilities: snapshot
            .capabilities
            .iter()
            .filter_map(|value| match value.as_str() {
                "read" => Some(RootCapability::Read),
                "write" => Some(RootCapability::Write),
                "execute" => Some(RootCapability::Execute),
                _ => None,
            })
            .collect(),
        canonical_root: snapshot.canonical_root,
        revoked: snapshot.revoked,
    }
}

fn live_provider<'a>(
    state: &'a HostState,
    authority: &'a RootAuthority,
    root_id: &'a str,
) -> CallbackGrantSnapshot<impl Fn() -> Option<HostPrivateGrant> + 'a> {
    CallbackGrantSnapshot::new(move || {
        state
            .roots
            .current_grant(authority, root_id)
            .ok()
            .map(host_grant)
    })
}

fn decode_commit(payload: &Value) -> Result<CommitFacts, FileWriteFault> {
    let body = exact(payload, &COMMIT_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let (proposal_id, proposal_revision) =
        decode_shape_ref(body.get("proposalRef"), "patch-proposal")?;
    if !proposal_id.starts_with(PROPOSAL_PREFIX) || proposal_revision != 1 {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let expected_revision = decode_revision(body.get("expectedProposalRevision"))?;
    if expected_revision != proposal_revision {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let expected_target_fingerprint = owner_part(body.get("expectedTargetFingerprint"))?;
    if !is_digest(expected_target_fingerprint) {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let (effect_id, effect_revision) = decode_shape_ref(body.get("effectRef"), "effect")?;
    let (grant_id, grant_revision) =
        decode_shape_ref(body.get("authorizationGrantRef"), "authorization-grant")?;
    let (receipt_id, _) = decode_shape_ref(body.get("policyReceiptRef"), "policy-receipt")?;
    let (lease_id, _) = decode_shape_ref(body.get("sandboxLeaseRef"), "sandbox-lease")?;
    let (fence_id, _) = decode_shape_ref(body.get("dispatchFenceRef"), "dispatch-fence")?;
    let (checkpoint_id, checkpoint_revision) =
        decode_shape_ref(body.get("checkpointRef"), "checkpoint")?;
    let (secret_id, secret_revision) =
        decode_shape_ref(body.get("secretScanDecisionRef"), "secret-scan-decision")?;
    Ok(CommitFacts {
        proposal_id,
        proposal_revision,
        expected_target_fingerprint: expected_target_fingerprint.to_owned(),
        effect_id,
        effect_revision,
        grant_id,
        grant_revision,
        receipt_id,
        lease_id,
        fence_id,
        checkpoint_id,
        checkpoint_revision,
        secret_id,
        secret_revision,
    })
}

fn assert_prepare_snapshot(value: &Value) -> Result<(), FileWriteFault> {
    let object = exact(value, &SNAPSHOT_KEYS)?;
    if object.get("schemaVersion") != Some(&Value::from(1))
        || object.get("snapshotVersion") != Some(&Value::String("patch-proposal-v1".to_owned()))
        || object.get("text").is_some()
        || object.get("patch").is_some()
    {
        return Err(FileWriteFault::new("PATCH_PROTOCOL_INVALID"));
    }
    Ok(())
}

fn split_display(display: &str) -> Result<Vec<String>, FileWriteFault> {
    if display.is_empty() || display.starts_with('/') || display.ends_with('/') {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let mut segments = Vec::new();
    let mut total = 0usize;
    for part in display.split('/') {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.as_bytes().len() > MAX_SEGMENT_BYTES
            || part.contains('\0')
        {
            return Err(FileWriteFault::new("PATCH_INVALID"));
        }
        total = total
            .checked_add(part.len())
            .ok_or(FileWriteFault::new("PATCH_INVALID"))?;
        if total > MAX_SEGMENT_TOTAL_BYTES {
            return Err(FileWriteFault::new("PATCH_INVALID"));
        }
        segments.push(part.to_owned());
    }
    if !(1..=MAX_SEGMENTS).contains(&segments.len()) {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    Ok(segments)
}

fn policy_target_fingerprint(
    root_id: &str,
    revision: u32,
    segments: &[String],
) -> Result<String, FileWriteFault> {
    let id_json =
        serde_json::to_string(root_id).map_err(|_| FileWriteFault::new("PATCH_INVALID"))?;
    let segments_json =
        serde_json::to_string(segments).map_err(|_| FileWriteFault::new("PATCH_INVALID"))?;
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = Vec::with_capacity(POLICY_TARGET_PREFIX.len() + json.len());
    preimage.extend_from_slice(POLICY_TARGET_PREFIX.as_bytes());
    preimage.extend_from_slice(json.as_bytes());
    Ok(sha256_digest(&preimage))
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, FileWriteFault> {
    let object = value
        .as_object()
        .ok_or(FileWriteFault::new("PATCH_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, FileWriteFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(FileWriteFault::new("PATCH_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    Ok(text)
}

fn is_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with(DIGEST_PREFIX)
        && value[DIGEST_PREFIX.len()..]
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

fn decode_u64(value: Option<&Value>) -> Result<u64, FileWriteFault> {
    let value = value.ok_or(FileWriteFault::new("PATCH_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    value.as_u64().ok_or(FileWriteFault::new("PATCH_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, FileWriteFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), FileWriteFault> {
    let object = exact(
        value.ok_or(FileWriteFault::new("PATCH_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(FileWriteFault::new("PATCH_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn to_wire(fault: FileWriteFault) -> WireFault {
    WireFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn root_to_write(fault: super::authorized_root::RootFault) -> FileWriteFault {
    FileWriteFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn proposal_to_write(fault: super::patch_proposal::PatchProposalFault) -> FileWriteFault {
    FileWriteFault::new(fault.code)
}

fn sandbox_to_write(fault: super::sandbox::SandboxFault) -> FileWriteFault {
    FileWriteFault::new(fault.code)
}

fn path_to_write(error: super::root_guard::PathGuardError) -> FileWriteFault {
    FileWriteFault {
        code: error.code,
        current_revision: error.actual_revision,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        io::{Seek, SeekFrom, Write},
        os::unix::fs::{symlink, MetadataExt},
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };

    fn scratch(label: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "prologue-item13-f22-{label}-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir(&path).expect("scratch");
        path
    }

    fn refuse() -> FileWriteFault {
        fail_closed_registered_commit().expect_err("registered commit is disabled")
    }

    #[test]
    fn registered_commit_gate_is_a_stable_zero_write_error() {
        let error = refuse();
        assert_eq!(error.code, "PATCH_UNAVAILABLE");
        assert_eq!(error.current_revision, None);
    }

    #[test]
    fn same_inode_content_tamper_before_refusal_is_not_overwritten() {
        let root = scratch("same-inode");
        let target = root.join("target.txt");
        fs::write(&target, b"original").expect("target");
        let before = fs::symlink_metadata(&target).expect("before");
        let mut writer = fs::OpenOptions::new()
            .write(true)
            .open(&target)
            .expect("same-inode writer");
        writer.seek(SeekFrom::Start(0)).expect("seek");
        writer.write_all(b"tampered").expect("tamper");
        writer.sync_all().expect("tamper sync");

        assert_eq!(refuse().code, "PATCH_UNAVAILABLE");
        let after = fs::symlink_metadata(&target).expect("after");
        assert_eq!((after.dev(), after.ino()), (before.dev(), before.ino()));
        assert_eq!(fs::read(&target).expect("bytes"), b"tampered");
        assert_eq!(fs::read_dir(&root).expect("entries").count(), 1);
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn former_final_check_to_rename_replacement_is_not_overwritten() {
        let root = scratch("final-window");
        let target = root.join("target.txt");
        let moved = root.join("moved-original.txt");
        fs::write(&target, b"original").expect("target");
        fs::rename(&target, &moved).expect("external move");
        fs::write(&target, b"replacement").expect("external replacement");
        let replacement = fs::symlink_metadata(&target).expect("replacement metadata");

        assert_eq!(refuse().code, "PATCH_UNAVAILABLE");
        let after = fs::symlink_metadata(&target).expect("after");
        assert_eq!(
            (after.dev(), after.ino()),
            (replacement.dev(), replacement.ino())
        );
        assert_eq!(
            fs::read(&target).expect("replacement bytes"),
            b"replacement"
        );
        assert_eq!(fs::read(&moved).expect("original bytes"), b"original");
        assert_eq!(fs::read_dir(&root).expect("entries").count(), 2);
        fs::remove_dir_all(root).expect("cleanup");
    }

    #[test]
    fn former_cleanup_check_to_unlink_entries_are_not_removed_or_followed() {
        let root = scratch("cleanup-window");
        let target = root.join("target.txt");
        let regular = root.join(".prologue-held-text-write-regular-decoy");
        let link = root.join(".prologue-held-text-write-symlink-decoy");
        let canary = root.join("outside-canary.txt");
        fs::write(&target, b"original").expect("target");
        fs::write(&regular, b"external-regular").expect("regular decoy");
        fs::write(&canary, b"outside-canary").expect("canary");
        symlink(&canary, &link).expect("symlink decoy");

        assert_eq!(refuse().code, "PATCH_UNAVAILABLE");
        assert_eq!(fs::read(&target).expect("target bytes"), b"original");
        assert_eq!(
            fs::read(&regular).expect("regular bytes"),
            b"external-regular"
        );
        assert_eq!(fs::read_link(&link).expect("link target"), canary);
        assert_eq!(fs::read(&canary).expect("canary bytes"), b"outside-canary");
        assert_eq!(fs::read_dir(&root).expect("entries").count(), 4);
        fs::remove_dir_all(root).expect("cleanup");
    }
}
