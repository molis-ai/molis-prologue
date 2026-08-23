//! Host execute-program commands. Leftover spawn allowlists `true` after
//! same-command asserts. Cancel has no started process table.

use std::process::{Command, Stdio};

use prologue_host_contract::sha256_digest;
use serde_json::{json, Map, Value};

use super::{
    authorized_root::{GrantSnapshot, RootAuthority},
    dispatch_fence::FenceAuthority,
    policy_receipt::ReceiptCapability,
    root_guard::{
        assert_path, CallbackGrantSnapshot, HostPrivateGrant, OpaquePathKind, PathAssertMode,
        RootCapability, RootPurpose,
    },
    sandbox::SandboxAuthority,
    HostState, WireFault,
};

const REQUIRED_EXECUTE_KEYS: [&str; 11] = [
    "schemaVersion",
    "sessionRef",
    "operationRef",
    "rootRef",
    "intent",
    "effectRef",
    "policyReceiptRef",
    "sandboxLeaseRef",
    "dispatchFenceRef",
    "canonicalInputHash",
    "idempotencyKey",
];
const OPTIONAL_EXECUTE_KEYS: [&str; 2] = ["authorizationGrantRef", "secretInjectionPlan"];
const CANCEL_KEYS: [&str; 5] = [
    "schemaVersion",
    "executionRef",
    "expectedRevision",
    "operationRef",
    "idempotencyKey",
];
const INTENT_KEYS: [&str; 2] = ["kind", "spec"];
const SPEC_KEYS: [&str; 6] = [
    "executable",
    "argv",
    "cwdRef",
    "env",
    "timeoutMs",
    "outputLimitBytes",
];
const EXECUTABLE_KEYS: [&str; 1] = ["basename"];
const CWD_KEYS: [&str; 9] = [
    "schemaVersion",
    "ref",
    "rootRef",
    "grantRevision",
    "kind",
    "sizeClass",
    "mtimeMs",
    "identityFingerprint",
    "safeRelativeDisplay",
];
const FORBIDDEN: [&str; 9] = [
    "shell", "eval", "-e", "-c", "origin", "command", "path", "fetch", "execute",
];
const ENV_FORBIDDEN: [&str; 3] = ["origin", "fetch", "shell"];
const FENCE_PREIMAGE_PREFIX: &str = "prologue-execute-program-v1";
const POLICY_TARGET_PREFIX: &str = "prologue-policy-target-v1\0";
const DIGEST_PREFIX: &str = "sha256:";
const TRUE_PROGRAM: &str = "/usr/bin/true";
const MAX_REVISION: u64 = 2_147_483_647;
const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;
const BASENAME_MAX: usize = 128;
const ARGV_MAX: usize = 64;
const ARG_MAX: usize = 4096;
const ARGV_TOTAL_MAX: usize = 32_768;
const ENV_MAX: usize = 16;
const ENV_VALUE_MAX: usize = 256;
const TIMEOUT_MAX: u64 = 600_000;
const OUTPUT_MAX: u64 = 16_777_216;

struct CommandFault {
    code: &'static str,
    current_revision: Option<u32>,
}

impl CommandFault {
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

struct ExecuteFacts {
    root_id: String,
    root_revision: u32,
    effect_id: String,
    effect_revision: u32,
    receipt_id: String,
    lease_id: String,
    fence_id: String,
    canonical_input_hash: String,
    cwd_fingerprint: String,
    cwd_display: String,
    basename: String,
    argv: Vec<String>,
    env: Vec<(String, String)>,
    output_limit: u64,
    has_secret_plan: bool,
}

pub(crate) fn handle(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    match operation {
        "execute" => execute(state, transport_id, payload).map_err(to_wire),
        "cancel" => cancel(payload).map_err(to_wire),
        _ => Err(to_wire(CommandFault::new("COMMAND_PROTOCOL_INVALID"))),
    }
}

fn execute(state: &HostState, transport_id: &str, payload: &Value) -> Result<Value, CommandFault> {
    let facts = decode_execute(payload)?;
    if facts.has_secret_plan {
        return Err(CommandFault::new("SECRET_INJECTION_UNSUPPORTED"));
    }
    let root_authority = state
        .roots
        .authority_for_transport(transport_id)
        .map_err(root_to_command)?;
    let grant = host_grant(
        state
            .roots
            .current_grant(&root_authority, &facts.root_id)
            .map_err(root_to_command)?,
    );
    verify_grant(&grant, facts.root_revision, RootCapability::Execute)?;

    let lease_authority = sandbox_authority(state, transport_id)?;
    let receipt_authority = state
        .policy_receipts
        .authority_for(transport_id)
        .map_err(|_| CommandFault::new("COMMAND_DENIED"))?;
    let fence_authority = fence_authority(state, transport_id)?;
    let clock = state
        .clock
        .sample()
        .map_err(|_| CommandFault::new("CLOCK_UNSAFE"))?;
    let now_ms = clock.monotonic_ms;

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
        .map_err(sandbox_to_command)?;
    let lease_status = lease
        .get("status")
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    match lease_status {
        "expired" => return Err(CommandFault::new("SANDBOX_LEASE_EXPIRED")),
        "revoked" => return Err(CommandFault::new("SANDBOX_LEASE_REVOKED")),
        "active" => {}
        _ => return Err(CommandFault::new("SANDBOX_PROTOCOL_INVALID")),
    }
    let lease_root_id = lease
        .pointer("/rootRef/id")
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    let lease_root_revision = lease
        .pointer("/rootRef/revision")
        .and_then(Value::as_u64)
        .ok_or(CommandFault::new("SANDBOX_PROTOCOL_INVALID"))?;
    if lease_root_id != facts.root_id || lease_root_revision != u64::from(facts.root_revision) {
        return Err(CommandFault::new("SANDBOX_ASSERT_MISMATCH"));
    }
    let mode = lease
        .get("mode")
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("SANDBOX_PROTOCOL_INVALID"))?
        .to_owned();
    let digest = lease
        .get("expectedCapabilityDigest")
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("SANDBOX_PROTOCOL_INVALID"))?
        .to_owned();
    state
        .sandbox
        .assert_active(
            &lease_authority,
            &facts.lease_id,
            &facts.root_id,
            facts.root_revision,
            &mode,
            &digest,
            now_ms,
        )
        .map_err(sandbox_to_command)?;

    state
        .policy_receipts
        .assert_active(
            &receipt_authority,
            &facts.receipt_id,
            &ReceiptCapability {
                kind: "process".to_owned(),
                operation: "execute".to_owned(),
            },
            &facts.cwd_fingerprint,
            now_ms,
        )
        .map_err(|_| CommandFault::new("COMMAND_DENIED"))?;

    let fence_input_hash = fence_input_hash(
        &facts.canonical_input_hash,
        &facts.effect_id,
        facts.effect_revision,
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
        .map_err(|_| CommandFault::new("COMMAND_DENIED"))?;

    spawn_allowlisted(state, &root_authority, &grant, &facts)
}

fn cancel(payload: &Value) -> Result<Value, CommandFault> {
    let body = exact(payload, &CANCEL_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let _ = decode_shape_ref(body.get("executionRef"), "host-execution")?;
    let _ = decode_revision(body.get("expectedRevision"))?;
    let _ = decode_shape_ref(body.get("operationRef"), "operation")?;
    let key = owner_part(body.get("idempotencyKey"))?;
    if key.is_empty() {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Err(CommandFault::new("COMMAND_NOT_FOUND"))
}

fn decode_execute(payload: &Value) -> Result<ExecuteFacts, CommandFault> {
    reject_forbidden(payload)?;
    let body = exact_with_optional(payload, &REQUIRED_EXECUTE_KEYS, &OPTIONAL_EXECUTE_KEYS)?;
    if body.get("schemaVersion") != Some(&Value::from(1)) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let (_, _) = decode_shape_ref(body.get("sessionRef"), "session")?;
    let (_, _) = decode_shape_ref(body.get("operationRef"), "operation")?;
    let (root_id, root_revision) = decode_shape_ref(body.get("rootRef"), "authorized-root")?;
    let intent = decode_intent(body.get("intent"), &root_id, root_revision)?;
    let (effect_id, effect_revision) = decode_shape_ref(body.get("effectRef"), "effect")?;
    let (receipt_id, _) = decode_shape_ref(body.get("policyReceiptRef"), "policy-receipt")?;
    let (lease_id, _) = decode_shape_ref(body.get("sandboxLeaseRef"), "sandbox-lease")?;
    let (fence_id, _) = decode_shape_ref(body.get("dispatchFenceRef"), "dispatch-fence")?;
    let canonical_input_hash = owner_part(body.get("canonicalInputHash"))?;
    if !is_digest(canonical_input_hash) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let key = owner_part(body.get("idempotencyKey"))?;
    if key.is_empty() {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    if body.get("authorizationGrantRef").is_some() {
        let _ = decode_shape_ref(body.get("authorizationGrantRef"), "authorization-grant")?;
    }
    Ok(ExecuteFacts {
        root_id,
        root_revision,
        effect_id,
        effect_revision,
        receipt_id,
        lease_id,
        fence_id,
        canonical_input_hash: canonical_input_hash.to_owned(),
        cwd_fingerprint: intent.cwd_fingerprint,
        cwd_display: intent.cwd_display,
        basename: intent.basename,
        argv: intent.argv,
        env: intent.env,
        output_limit: intent.output_limit,
        has_secret_plan: body.get("secretInjectionPlan").is_some(),
    })
}

struct IntentFacts {
    cwd_fingerprint: String,
    cwd_display: String,
    basename: String,
    argv: Vec<String>,
    env: Vec<(String, String)>,
    output_limit: u64,
}

fn decode_intent(
    value: Option<&Value>,
    expected_root: &str,
    expected_revision: u32,
) -> Result<IntentFacts, CommandFault> {
    let intent = value.ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    reject_forbidden(intent)?;
    let body = exact(intent, &INTENT_KEYS)?;
    if body.get("kind") != Some(&Value::String("execute-program".to_owned())) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let spec = body
        .get("spec")
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    reject_forbidden(spec)?;
    let spec_body = exact(spec, &SPEC_KEYS)?;
    let executable = spec_body
        .get("executable")
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    reject_forbidden(executable)?;
    let executable_body = exact(executable, &EXECUTABLE_KEYS)?;
    let basename = owner_part(executable_body.get("basename"))?;
    if basename.is_empty()
        || basename.len() > BASENAME_MAX
        || basename.contains('/')
        || basename.contains('\\')
    {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let argv = decode_argv(spec_body.get("argv"))?;
    let env = decode_env(spec_body.get("env"))?;
    let timeout = decode_u64(spec_body.get("timeoutMs"))?;
    if !(1..=TIMEOUT_MAX).contains(&timeout) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let output_limit = decode_u64(spec_body.get("outputLimitBytes"))?;
    if !(1..=OUTPUT_MAX).contains(&output_limit) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let cwd = spec_body
        .get("cwdRef")
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    reject_forbidden(cwd)?;
    let cwd_body = exact(cwd, &CWD_KEYS)?;
    if cwd_body.get("schemaVersion") != Some(&Value::from(1))
        || cwd_body.get("kind") != Some(&Value::String("directory".to_owned()))
    {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let (_, _) = decode_shape_ref(cwd_body.get("ref"), "opaque-path")?;
    let (cwd_root_id, cwd_root_revision) =
        decode_shape_ref(cwd_body.get("rootRef"), "authorized-root")?;
    if cwd_root_id != expected_root || cwd_root_revision != expected_revision {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let grant_revision = decode_revision(cwd_body.get("grantRevision"))?;
    if grant_revision != expected_revision {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let fingerprint = owner_part(cwd_body.get("identityFingerprint"))?;
    if !is_digest(fingerprint) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let cwd_display = display_part(cwd_body.get("safeRelativeDisplay"))?;
    Ok(IntentFacts {
        cwd_fingerprint: fingerprint.to_owned(),
        cwd_display: cwd_display.to_owned(),
        basename: basename.to_owned(),
        argv,
        env,
        output_limit,
    })
}

fn decode_argv(value: Option<&Value>) -> Result<Vec<String>, CommandFault> {
    let items = value
        .and_then(Value::as_array)
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if items.len() > ARGV_MAX {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let mut total = 0usize;
    let mut argv = Vec::new();
    for item in items {
        let text = item
            .as_str()
            .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
        if text.is_empty() || text.contains('\0') || text.len() > ARG_MAX {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        total = total
            .checked_add(text.len())
            .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
        if total > ARGV_TOTAL_MAX {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        argv.push(text.to_owned());
    }
    Ok(argv)
}

fn decode_env(value: Option<&Value>) -> Result<Vec<(String, String)>, CommandFault> {
    let object = value
        .and_then(Value::as_object)
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if object.len() > ENV_MAX {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let mut env = Vec::new();
    for (key, item) in object {
        if FORBIDDEN.contains(&key.as_str()) || ENV_FORBIDDEN.contains(&key.as_str()) {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        if key.is_empty() || key.contains('\0') || key.len() > ENV_VALUE_MAX {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        let text = item
            .as_str()
            .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
        if text.is_empty() || text.contains('\0') || text.len() > ENV_VALUE_MAX {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        env.push((key.to_owned(), text.to_owned()));
    }
    Ok(env)
}

fn reject_forbidden(value: &Value) -> Result<(), CommandFault> {
    let Some(object) = value.as_object() else {
        return Ok(());
    };
    if object.keys().any(|key| FORBIDDEN.contains(&key.as_str())) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Ok(())
}

fn verify_grant(
    grant: &HostPrivateGrant,
    expected_revision: u32,
    required: RootCapability,
) -> Result<(), CommandFault> {
    if grant.revoked {
        return Err(CommandFault::new("ROOT_GRANT_REVOKED"));
    }
    if grant.revision != expected_revision {
        return Err(CommandFault::revision(grant.revision));
    }
    if !grant.capabilities.contains(&required) {
        return Err(CommandFault::new("ROOT_GRANT_REQUIRED"));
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

fn sandbox_authority(
    state: &HostState,
    transport_id: &str,
) -> Result<SandboxAuthority, CommandFault> {
    state
        .sandbox
        .authority_for(transport_id)
        .map_err(sandbox_to_command)
}

fn fence_authority(state: &HostState, transport_id: &str) -> Result<FenceAuthority, CommandFault> {
    state
        .dispatch_fences
        .authority_for(transport_id)
        .map_err(|_| CommandFault::new("COMMAND_DENIED"))
}

fn fence_input_hash(canonical_input_hash: &str, effect_id: &str, revision: u32) -> String {
    sha256_digest(
        format!("{FENCE_PREIMAGE_PREFIX}\0{canonical_input_hash}\0{effect_id}\0{revision}")
            .as_bytes(),
    )
}

fn exact<'a>(value: &'a Value, keys: &[&str]) -> Result<&'a Map<String, Value>, CommandFault> {
    let object = value
        .as_object()
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Ok(object)
}

fn exact_with_optional<'a>(
    value: &'a Value,
    required: &[&str],
    optional: &[&str],
) -> Result<&'a Map<String, Value>, CommandFault> {
    let object = value
        .as_object()
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if required.iter().any(|key| !object.contains_key(*key)) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    for key in object.keys() {
        if !required.contains(&key.as_str()) && !optional.contains(&key.as_str()) {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
    }
    Ok(object)
}

fn owner_part<'a>(value: Option<&'a Value>) -> Result<&'a str, CommandFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 256 {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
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

fn decode_u64(value: Option<&Value>) -> Result<u64, CommandFault> {
    let value = value.ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if value.to_string() == "-0" {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    value
        .as_u64()
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))
}

fn decode_revision(value: Option<&Value>) -> Result<u32, CommandFault> {
    let revision = decode_u64(value)?;
    if revision < 1 || revision > MAX_REVISION {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Ok(revision as u32)
}

fn decode_shape_ref(value: Option<&Value>, kind: &str) -> Result<(String, u32), CommandFault> {
    let object = exact(
        value.ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?,
        &["kind", "id", "revision"],
    )?;
    if owner_part(object.get("kind"))? != kind {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    let id = owner_part(object.get("id"))?;
    let revision = decode_revision(object.get("revision"))?;
    Ok((id.to_owned(), revision))
}

fn spawn_allowlisted(
    state: &HostState,
    root_authority: &RootAuthority,
    grant: &HostPrivateGrant,
    facts: &ExecuteFacts,
) -> Result<Value, CommandFault> {
    let segments = split_display(&facts.cwd_display)?;
    let path_fingerprint =
        policy_target_fingerprint(&facts.root_id, facts.root_revision, &segments)?;
    let live = live_provider(state, root_authority, &facts.root_id);
    let guarded = assert_path(
        Some(grant),
        grant.revision,
        RootCapability::Execute,
        &segments,
        &path_fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .map_err(path_to_command)?;
    if guarded.kind != OpaquePathKind::Directory {
        return Err(CommandFault::new("PATH_UNSUPPORTED_TYPE"));
    }
    if facts.basename != "true" {
        return Err(CommandFault::new("COMMAND_DENIED"));
    }
    let mut command = Command::new(TRUE_PROGRAM);
    command.current_dir(guarded.host_path());
    command.args(&facts.argv);
    command.env_clear();
    for (key, value) in &facts.env {
        command.env(key, value);
    }
    command.stdin(Stdio::null());
    command.stdout(Stdio::piped());
    command.stderr(Stdio::piped());
    let child = command
        .spawn()
        .map_err(|_| CommandFault::new("COMMAND_EXECUTION_UNAVAILABLE"))?;
    match child.wait_with_output() {
        Ok(output) => Ok(leftover_receipt(&output, facts.output_limit)),
        Err(_) => Ok(json!({
            "schemaVersion": 1,
            "classification": "unknown",
            "exitCode": Value::Null,
            "spawnCount": 1,
            "observedBytes": 0,
            "retainedBytes": 0
        })),
    }
}

fn leftover_receipt(output: &std::process::Output, output_limit: u64) -> Value {
    let observed = (output.stdout.len() as u64).saturating_add(output.stderr.len() as u64);
    let retained = observed.min(output_limit);
    let classification = if output.status.success() {
        "succeeded"
    } else {
        "failed"
    };
    json!({
        "schemaVersion": 1,
        "classification": classification,
        "exitCode": output.status.code(),
        "spawnCount": 1,
        "observedBytes": observed,
        "retainedBytes": retained
    })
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

fn split_display(display: &str) -> Result<Vec<String>, CommandFault> {
    if display.is_empty() || display.starts_with('/') || display.ends_with('/') {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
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
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        total = total
            .checked_add(part.len())
            .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
        if total > MAX_SEGMENT_TOTAL_BYTES {
            return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
        }
        segments.push(part.to_owned());
    }
    if !(1..=MAX_SEGMENTS).contains(&segments.len()) {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Ok(segments)
}

fn policy_target_fingerprint(
    root_id: &str,
    revision: u32,
    segments: &[String],
) -> Result<String, CommandFault> {
    let id_json =
        serde_json::to_string(root_id).map_err(|_| CommandFault::new("COMMAND_INTENT_INVALID"))?;
    let segments_json =
        serde_json::to_string(segments).map_err(|_| CommandFault::new("COMMAND_INTENT_INVALID"))?;
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = Vec::with_capacity(POLICY_TARGET_PREFIX.len() + json.len());
    preimage.extend_from_slice(POLICY_TARGET_PREFIX.as_bytes());
    preimage.extend_from_slice(json.as_bytes());
    Ok(sha256_digest(&preimage))
}

fn display_part<'a>(value: Option<&'a Value>) -> Result<&'a str, CommandFault> {
    let text = value
        .and_then(Value::as_str)
        .ok_or(CommandFault::new("COMMAND_INTENT_INVALID"))?;
    if text.contains('\0') || text.is_empty() || text.len() > 4351 {
        return Err(CommandFault::new("COMMAND_INTENT_INVALID"));
    }
    Ok(text)
}

fn path_to_command(error: super::root_guard::PathGuardError) -> CommandFault {
    CommandFault {
        code: error.code,
        current_revision: error.actual_revision,
    }
}

fn to_wire(fault: CommandFault) -> WireFault {
    WireFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn root_to_command(fault: super::authorized_root::RootFault) -> CommandFault {
    CommandFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn sandbox_to_command(fault: super::sandbox::SandboxFault) -> CommandFault {
    CommandFault::new(fault.code)
}
