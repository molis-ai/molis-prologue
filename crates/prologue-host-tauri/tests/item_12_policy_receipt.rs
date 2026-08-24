use std::collections::BTreeSet;

use prologue_host_contract::{
    CAPABILITY_COMMANDS, COMMAND_NAMES, DEFAULT_COMMAND_NAMES, FULL_COMMAND_IDS, sha256_digest,
};
use serde_json::{Value, json};
use tauri::{
    WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};

#[allow(dead_code)]
#[path = "../src/policy_receipt.rs"]
mod policy_receipt;

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use policy_receipt::{
    MAX_ROWS_PER_AUTHORITY, PolicyReceiptState, ReceiptAuthority, ReceiptCapability,
};

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-12/policy-receipt.v1.json");

const POLICY_RECEIPT_COMMANDS: [&str; 3] = [
    "plugin:prologue-host|policy_receipt_inspect_v1",
    "plugin:prologue-host|policy_receipt_issue_v1",
    "plugin:prologue-host|policy_receipt_revoke_v1",
];

const CASE_IDS: [&str; 18] = [
    "ISSUE-ALLOW",
    "ISSUE-ASK",
    "ISSUE-DENY",
    "ISSUE-REPLAY",
    "ISSUE-CONFLICT",
    "INSPECT-ACTIVE",
    "REVOKE-ACTIVE",
    "REVOKE-REPLAY",
    "EXPIRE-TTL-ONE",
    "TTL-MAX",
    "TTL-ZERO-INVALID",
    "TTL-OVER-INVALID",
    "RESTART-NOT-FOUND",
    "OWNER-MISMATCH",
    "CAPABILITY-MISMATCH",
    "TARGET-MISMATCH",
    "HOSTILE-DESCRIPTOR-ZERO-IPC",
    "CAPACITY-FAIL-CLOSED",
];

const MUTANT_IDS: [&str; 8] = [
    "M01-trust-caller-decision",
    "M02-shape-only-ref",
    "M03-ignore-runtime-binding",
    "M04-ignore-expiry",
    "M05-ignore-revoke",
    "M06-ignore-capability-target",
    "M07-retain-across-restart",
    "M08-default-acl-allows-receipt",
];

fn fixture() -> Value {
    serde_json::from_str(FIXTURE).expect("fixture json")
}

fn authority() -> ReceiptAuthority {
    ReceiptAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:receipt".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn capability_of(case: &Value) -> ReceiptCapability {
    let capability = case
        .get("capability")
        .and_then(Value::as_object)
        .expect("capability");
    ReceiptCapability {
        kind: capability
            .get("kind")
            .and_then(Value::as_str)
            .expect("kind")
            .to_owned(),
        operation: capability
            .get("operation")
            .and_then(Value::as_str)
            .expect("operation")
            .to_owned(),
    }
}

fn oracle_decision(case: &Value) -> (&'static str, &'static str, bool) {
    let rules = case.get("rules").and_then(Value::as_array).expect("rules");
    if rules.is_empty() {
        return ("deny", "POLICY_DEFAULT_DENY", false);
    }
    let action = rules[0]
        .get("action")
        .and_then(Value::as_str)
        .expect("action");
    match action {
        "allow" => ("allow", "POLICY_RULE_ALLOW", false),
        "ask" => ("ask", "POLICY_RULE_ASK", false),
        _ => ("deny", "POLICY_RULE_DENY", false),
    }
}

fn oracle_rules_fingerprint(case: &Value) -> String {
    let mut items = case
        .get("rules")
        .and_then(Value::as_array)
        .expect("rules")
        .iter()
        .map(|rule| {
            let reference = rule.get("ref").expect("ref");
            (
                reference
                    .get("kind")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                reference
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                reference
                    .get("revision")
                    .and_then(Value::as_u64)
                    .unwrap_or(0),
                rule.get("fingerprint")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
            )
        })
        .collect::<Vec<_>>();
    items.sort_by(|left, right| {
        left.0
            .cmp(&right.0)
            .then(left.1.cmp(&right.1))
            .then(left.2.cmp(&right.2))
    });
    items.dedup_by(|left, right| left.0 == right.0 && left.1 == right.1 && left.2 == right.2);
    let rendered = items
        .into_iter()
        .map(|item| {
            format!(
                "{{\"ref\":{{\"kind\":{},\"id\":{},\"revision\":{}}},\"fingerprint\":{}}}",
                serde_json::to_string(&item.0).unwrap(),
                serde_json::to_string(&item.1).unwrap(),
                item.2,
                serde_json::to_string(&item.3).unwrap()
            )
        })
        .collect::<Vec<_>>()
        .join(",");
    sha256_digest(
        format!("prologue-policy-receipt-rules-v1\0{{\"schemaVersion\":1,\"rules\":[{rendered}]}}")
            .as_bytes(),
    )
}

fn target_fingerprint(case: &Value) -> String {
    sha256_digest(
        format!(
            "prologue-policy-target-v1\0{}",
            serde_json::to_string(case.get("target").unwrap_or(&Value::Null)).unwrap_or_default()
        )
        .as_bytes(),
    )
}

fn issue_facts(case: &Value, ttl_override: Option<u64>) -> Value {
    let (decision, reason, hard) = oracle_decision(case);
    let ttl = ttl_override.unwrap_or_else(|| case.get("ttlMs").and_then(Value::as_u64).unwrap());
    json!({
        "schemaVersion": 1,
        "receiptVersion": "policy-receipt-v1",
        "evaluatorVersion": "policy-v1",
        "decision": decision,
        "reasonCode": reason,
        "hard": hard,
        "capability": case.get("capability"),
        "targetFingerprint": target_fingerprint(case),
        "rulesFingerprint": oracle_rules_fingerprint(case),
        "ttlMs": ttl,
        "idempotencyKey": case.get("idempotencyKey"),
    })
}

fn golden_receipt_digest(authority: &ReceiptAuthority, snapshot: &Value) -> String {
    let reference = snapshot.get("ref").and_then(Value::as_object).expect("ref");
    let capability = snapshot
        .get("capability")
        .and_then(Value::as_object)
        .expect("capability");
    let body = format!(
        "{{\"schemaVersion\":1,\"receiptVersion\":\"policy-receipt-v1\",\"ref\":{{\"kind\":\"policy-receipt\",\"id\":{},\"revision\":1}},\"evaluatorVersion\":\"policy-v1\",\"decision\":{},\"reasonCode\":{},\"hard\":{},\"capability\":{{\"kind\":{},\"operation\":{}}},\"targetFingerprint\":{},\"rulesFingerprint\":{},\"issuedAtMonotonicMs\":{},\"expiresAtMonotonicMs\":{},\"issuedStatus\":\"active\",\"ownerDigest\":{},\"runtimeInstance\":{},\"hostInstanceEpoch\":{}}}",
        serde_json::to_string(reference.get("id").and_then(Value::as_str).expect("id")).unwrap(),
        serde_json::to_string(
            snapshot
                .get("decision")
                .and_then(Value::as_str)
                .expect("decision")
        )
        .unwrap(),
        serde_json::to_string(
            snapshot
                .get("reasonCode")
                .and_then(Value::as_str)
                .expect("reason")
        )
        .unwrap(),
        if snapshot.get("hard") == Some(&json!(true)) {
            "true"
        } else {
            "false"
        },
        serde_json::to_string(
            capability
                .get("kind")
                .and_then(Value::as_str)
                .expect("kind")
        )
        .unwrap(),
        serde_json::to_string(
            capability
                .get("operation")
                .and_then(Value::as_str)
                .expect("operation")
        )
        .unwrap(),
        serde_json::to_string(
            snapshot
                .get("targetFingerprint")
                .and_then(Value::as_str)
                .expect("target")
        )
        .unwrap(),
        serde_json::to_string(
            snapshot
                .get("rulesFingerprint")
                .and_then(Value::as_str)
                .expect("rules")
        )
        .unwrap(),
        snapshot
            .get("issuedAtMonotonicMs")
            .and_then(Value::as_u64)
            .expect("issued"),
        snapshot
            .get("expiresAtMonotonicMs")
            .and_then(Value::as_u64)
            .expect("expires"),
        serde_json::to_string(&authority.owner_digest).unwrap(),
        serde_json::to_string(&authority.runtime_instance).unwrap(),
        serde_json::to_string(&authority.host_instance_epoch).unwrap(),
    );
    sha256_digest(format!("prologue-policy-receipt-v1\0{body}").as_bytes())
}

fn assert_receipt_digest(authority: &ReceiptAuthority, snapshot: &Value) {
    assert_eq!(
        snapshot.get("receiptDigest"),
        Some(&json!(golden_receipt_digest(authority, snapshot)))
    );
}

fn assert_public(value: &Value) {
    let serialized = value.to_string();
    for token in [
        "ownerDigest",
        "runtimeInstance",
        "hostInstanceEpoch",
        "issueFingerprint",
        "relativeSegments",
        "argv",
        "/Users/",
    ] {
        assert!(
            !serialized.contains(token),
            "leaked {token} in {serialized}"
        );
    }
    assert_eq!(value.get("schemaVersion"), Some(&json!(1)));
    assert_eq!(
        value.get("receiptVersion"),
        Some(&json!("policy-receipt-v1"))
    );
}

fn run_case(state: &PolicyReceiptState, case: &Value, now: u64) {
    let authority = authority();
    if case.get("hostileDescriptor") == Some(&json!("accessor")) {
        let mut hostile = issue_facts(case, None);
        let mut capability = hostile
            .get("capability")
            .and_then(Value::as_object)
            .cloned()
            .expect("capability");
        capability.insert("decision".to_owned(), json!("allow"));
        hostile
            .as_object_mut()
            .unwrap()
            .insert("capability".to_owned(), Value::Object(capability));
        let before_mint = state.mint_count();
        let before_rows = state.row_count();
        let error = state.issue(&authority, &hostile, now).unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_INPUT_INVALID");
        assert_eq!(state.mint_count(), before_mint);
        assert_eq!(state.row_count(), before_rows);
        return;
    }
    let ttl = case.get("ttlMs").and_then(Value::as_u64).unwrap_or(0);
    if !(1..=300_000).contains(&ttl) {
        let before = state.mint_count();
        let error = state
            .issue(&authority, &issue_facts(case, Some(ttl)), now)
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_INPUT_INVALID");
        assert_eq!(state.mint_count(), before);
        return;
    }
    if let Some(ceiling) = case.get("capacityCeiling").and_then(Value::as_u64) {
        assert_eq!(ceiling as usize, MAX_ROWS_PER_AUTHORITY);
        for index in 0..MAX_ROWS_PER_AUTHORITY {
            let mut facts = issue_facts(case, None);
            facts.as_object_mut().unwrap().insert(
                "idempotencyKey".to_owned(),
                json!(format!("capacity-{index}")),
            );
            state.issue(&authority, &facts, now).expect("fill");
        }
        assert_eq!(state.row_count(), MAX_ROWS_PER_AUTHORITY);
        let mints = state.mint_count();
        let mut overflow = issue_facts(case, None);
        overflow
            .as_object_mut()
            .unwrap()
            .insert("idempotencyKey".to_owned(), json!("capacity-overflow"));
        let error = state.issue(&authority, &overflow, now).unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_UNAVAILABLE");
        assert_eq!(state.row_count(), MAX_ROWS_PER_AUTHORITY);
        assert_eq!(state.mint_count(), mints);
        return;
    }

    let issued = state
        .issue(&authority, &issue_facts(case, None), now)
        .expect("issue");
    let (decision, reason, hard) = oracle_decision(case);
    assert_eq!(issued.get("decision"), Some(&json!(decision)));
    assert_eq!(issued.get("reasonCode"), Some(&json!(reason)));
    assert_eq!(issued.get("hard"), Some(&json!(hard)));
    assert_eq!(
        issued.get("rulesFingerprint"),
        Some(&json!(oracle_rules_fingerprint(case)))
    );
    assert_eq!(issued.get("status"), Some(&json!("active")));
    assert_public(&issued);
    assert_receipt_digest(&authority, &issued);

    if case.get("replay") == Some(&json!(true)) && case.get("operation") == Some(&json!("issue")) {
        let mints = state.mint_count();
        let replayed = state
            .issue(&authority, &issue_facts(case, None), now)
            .expect("replay");
        assert_eq!(replayed.get("ref"), issued.get("ref"));
        assert_eq!(replayed.get("receiptDigest"), issued.get("receiptDigest"));
        assert_receipt_digest(&authority, &replayed);
        assert_eq!(state.mint_count(), mints);
        return;
    }
    if case.get("conflict") == Some(&json!(true)) {
        let conflict_ttl = case.get("conflictTtlMs").and_then(Value::as_u64);
        let error = state
            .issue(&authority, &issue_facts(case, conflict_ttl), now)
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_IDEMPOTENCY_CONFLICT");
        assert_eq!(state.mint_count(), 1);
        return;
    }
    let inspect_input = json!({ "schemaVersion": 1, "ref": issued.get("ref") });
    if case.get("expireAfterIssue") == Some(&json!(true)) {
        let expired = state
            .inspect(&authority, &inspect_input, now + ttl)
            .expect("expired inspect");
        assert_eq!(expired.get("status"), Some(&json!("expired")));
        assert_eq!(expired.get("receiptDigest"), issued.get("receiptDigest"));
        assert_receipt_digest(&authority, &expired);
        let error = state
            .assert_active(
                &authority,
                issued["ref"]["id"].as_str().unwrap(),
                &capability_of(case),
                issued["targetFingerprint"].as_str().unwrap(),
                now + ttl,
            )
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_EXPIRED");
        return;
    }
    if case.get("restart") == Some(&json!(true)) {
        let shape = json!({ "schemaVersion": 1, "ref": case.get("shapeOnlyRef") });
        let missing = state.inspect(&authority, &shape, now).unwrap_err();
        assert_eq!(missing.code, "POLICY_RECEIPT_NOT_FOUND");
        state.restart();
        let gone = state.inspect(&authority, &inspect_input, now).unwrap_err();
        assert_eq!(gone.code, "POLICY_RECEIPT_NOT_FOUND");
        return;
    }
    if case.get("operation") == Some(&json!("inspect")) {
        let inspected = state
            .inspect(&authority, &inspect_input, now)
            .expect("inspect");
        assert_eq!(inspected.get("ref"), issued.get("ref"));
        assert_eq!(inspected.get("status"), Some(&json!("active")));
        assert_receipt_digest(&authority, &inspected);
        return;
    }
    if case.get("operation") == Some(&json!("revoke")) {
        let revoke_input = json!({
            "schemaVersion": 1,
            "ref": issued.get("ref"),
            "idempotencyKey": case.get("revokeIdempotencyKey"),
        });
        let revoked = state
            .revoke(&authority, &revoke_input, now)
            .expect("revoke");
        assert_eq!(revoked.get("status"), Some(&json!("revoked")));
        assert_eq!(revoked.get("receiptDigest"), issued.get("receiptDigest"));
        assert_receipt_digest(&authority, &revoked);
        if case.get("replay") == Some(&json!(true)) {
            let replayed = state
                .revoke(&authority, &revoke_input, now)
                .expect("revoke replay");
            assert_eq!(replayed, revoked);
            assert_receipt_digest(&authority, &replayed);
        }
        let error = state
            .assert_active(
                &authority,
                issued["ref"]["id"].as_str().unwrap(),
                &capability_of(case),
                issued["targetFingerprint"].as_str().unwrap(),
                now,
            )
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_REVOKED");
        return;
    }
    if case.get("authorityMismatch") == Some(&json!("owner")) {
        let other = ReceiptAuthority {
            owner_digest: sha256_digest(b"other-owner"),
            runtime_instance: authority.runtime_instance.clone(),
            host_instance_epoch: authority.host_instance_epoch.clone(),
        };
        let error = state
            .assert_active(
                &other,
                issued["ref"]["id"].as_str().unwrap(),
                &capability_of(case),
                issued["targetFingerprint"].as_str().unwrap(),
                now,
            )
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_AUTHORITY_INVALID");
        return;
    }
    if case.get("authorityMismatch") == Some(&json!("capability")) {
        let error = state
            .assert_active(
                &authority,
                issued["ref"]["id"].as_str().unwrap(),
                &ReceiptCapability {
                    kind: "path".to_owned(),
                    operation: "read".to_owned(),
                },
                issued["targetFingerprint"].as_str().unwrap(),
                now,
            )
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_AUTHORITY_INVALID");
        return;
    }
    if case.get("authorityMismatch") == Some(&json!("target")) {
        let error = state
            .assert_active(
                &authority,
                issued["ref"]["id"].as_str().unwrap(),
                &capability_of(case),
                &sha256_digest(b"other-target"),
                now,
            )
            .unwrap_err();
        assert_eq!(error.code, "POLICY_RECEIPT_AUTHORITY_INVALID");
    }
}

#[test]
fn fixture_rows_and_host_table_match_the_independent_oracle() {
    let root = fixture();
    assert_eq!(root["fixtureId"], "FX-ITEM-12-007");
    assert_eq!(root["caseCount"], 18);
    assert_eq!(root["mutantCount"], 8);
    let cases = root["cases"].as_array().expect("cases");
    let mutants = root["mutants"].as_array().expect("mutants");
    assert_eq!(cases.len(), 18);
    assert_eq!(mutants.len(), 8);
    for (index, case) in cases.iter().enumerate() {
        assert_eq!(case["caseId"], CASE_IDS[index]);
    }
    for (index, mutant) in mutants.iter().enumerate() {
        assert_eq!(mutant["mutantId"], MUTANT_IDS[index]);
        assert_eq!(mutant["expectedKilled"], true);
    }
    assert!(
        cases
            .iter()
            .any(|case| case.get("hostileDescriptor").is_some())
    );
    assert!(
        cases
            .iter()
            .any(|case| case.get("aclBeforeState") == Some(&json!(true)))
    );
    assert!(cases.iter().any(|case| case.get("shapeOnlyRef").is_some()));
    assert!(
        cases
            .iter()
            .any(|case| case.get("authorityMismatch") == Some(&json!("owner")))
    );
    assert!(
        cases
            .iter()
            .any(|case| case.get("expireAfterIssue") == Some(&json!(true)))
    );
    assert!(
        cases
            .iter()
            .any(|case| case.get("capacityCeiling") == Some(&json!(16384)))
    );

    for case in cases {
        if case.get("aclBeforeState") == Some(&json!(true)) {
            default_acl_invoke_before_state("fixture-acl-before-state", case);
        }
        let state = PolicyReceiptState::new();
        run_case(&state, case, 10);
    }
}

#[test]
fn ask_allow_deny_receipts_are_not_touch_authority() {
    let state = PolicyReceiptState::new();
    let authority = authority();
    for (decision, reason, key) in [
        ("allow", "POLICY_RULE_ALLOW", "pin-allow"),
        ("ask", "POLICY_RULE_ASK", "pin-ask"),
        ("deny", "POLICY_DEFAULT_DENY", "pin-deny"),
    ] {
        let facts = json!({
            "schemaVersion": 1,
            "receiptVersion": "policy-receipt-v1",
            "evaluatorVersion": "policy-v1",
            "decision": decision,
            "reasonCode": reason,
            "hard": false,
            "capability": { "kind": "tool", "operation": "invoke" },
            "targetFingerprint": sha256_digest(b"target"),
            "rulesFingerprint": sha256_digest(b"rules"),
            "ttlMs": 60_000,
            "idempotencyKey": key,
        });
        let issued = state.issue(&authority, &facts, 1).expect("pin");
        assert_eq!(issued["decision"], decision);
        assert_eq!(issued["status"], "active");
        assert_public(&issued);
    }
}

#[test]
fn concurrent_issue_uses_unique_rows_and_one_mutex() {
    use std::sync::Arc;
    use std::thread;
    let state = Arc::new(PolicyReceiptState::new());
    let authority = authority();
    let mut handles = Vec::new();
    for index in 0..16 {
        let state = Arc::clone(&state);
        let authority = authority.clone();
        handles.push(thread::spawn(move || {
            let facts = json!({
                "schemaVersion": 1,
                "receiptVersion": "policy-receipt-v1",
                "evaluatorVersion": "policy-v1",
                "decision": "deny",
                "reasonCode": "POLICY_DEFAULT_DENY",
                "hard": false,
                "capability": { "kind": "tool", "operation": "invoke" },
                "targetFingerprint": sha256_digest(b"target"),
                "rulesFingerprint": sha256_digest(b"rules"),
                "ttlMs": 60_000,
                "idempotencyKey": format!("concurrent-{index}"),
            });
            state
                .issue(&authority, &facts, 1)
                .expect("concurrent issue")
        }));
    }
    let refs = handles
        .into_iter()
        .map(|handle| {
            handle.join().expect("join")["ref"]["id"]
                .as_str()
                .unwrap()
                .to_owned()
        })
        .collect::<BTreeSet<_>>();
    assert_eq!(refs.len(), 16);
    assert_eq!(state.row_count(), 16);
}

fn request(command: &str, payload: Value) -> InvokeRequest {
    InvokeRequest {
        cmd: command.to_owned(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: "tauri://localhost".parse().expect("local url"),
        body: InvokeBody::Json(payload),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    }
}

fn invoke(
    webview: &tauri::WebviewWindow<MockRuntime>,
    command: &str,
    payload: Value,
) -> Result<Value, Value> {
    get_ipc_response(webview, request(command, payload))
        .map(|body| body.deserialize::<Value>().expect("json response"))
}

fn handshake_request(nonce: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "payload": {
            "clientHandshakeNonce": nonce,
            "request": {
                "clientProtocol": {
                    "min": { "major": 1, "minor": 0 },
                    "max": { "major": 1, "minor": 0 }
                },
                "app": {
                    "appId": "com.prologue.policy-receipt",
                    "appVersion": "1.0.0",
                    "dataCompatibilityVersion": 1
                },
                "requiredCapabilities": [{
                    "id": "policy-receipt@1",
                    "minMajor": 1,
                    "minMinor": 0,
                    "required": true
                }],
                "optionalCapabilities": []
            }
        }
    })
}

fn default_acl_invoke_before_state(label: &str, case: &Value) {
    let mut denied = mock_context(noop_assets());
    denied.runtime_authority_mut().__allow_command(
        "plugin:prologue-host|handshake_v1".to_owned(),
        Default::default(),
    );
    let denied_app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(denied)
        .expect("denied app");
    let denied_view = WebviewWindowBuilder::new(&denied_app, label, Default::default())
        .build()
        .expect("denied view");
    let payload = json!({
        "schemaVersion": 1,
        "payload": issue_facts(case, None)
    });
    assert!(
        invoke(
            &denied_view,
            "plugin:prologue-host|policy_receipt_issue_v1",
            payload
        )
        .is_err(),
        "default ACL must deny receipt before handler"
    );
    assert_eq!(
        plugin_under_test::test_policy_receipt_row_count(denied_app.handle()),
        0
    );
    assert_eq!(
        plugin_under_test::test_policy_receipt_mint_count(denied_app.handle()),
        0
    );
}

fn envelope_code(value: &Value) -> Option<&str> {
    value.pointer("/error/code").and_then(Value::as_str)
}

#[test]
fn default_acl_denies_receipt_before_handler_and_explicit_acl_reaches_state() {
    let mut receipt_capabilities = CAPABILITY_COMMANDS
        .iter()
        .filter(|(capability, _)| *capability == "policy-receipt@1");
    let capability_commands = receipt_capabilities
        .next()
        .map(|(_, commands)| *commands)
        .expect("policy receipt capability");
    assert!(
        receipt_capabilities.next().is_none(),
        "policy receipt capability owner must be unique"
    );
    assert_eq!(capability_commands, POLICY_RECEIPT_COMMANDS.as_slice());

    let mut command_positions = Vec::with_capacity(POLICY_RECEIPT_COMMANDS.len());
    for full_command_id in POLICY_RECEIPT_COMMANDS {
        let command_name = full_command_id
            .strip_prefix("plugin:prologue-host|")
            .expect("policy receipt command uses the plugin namespace");
        let command_position = COMMAND_NAMES
            .iter()
            .position(|candidate| *candidate == command_name)
            .expect("policy receipt command is registered");
        assert_eq!(
            FULL_COMMAND_IDS.get(command_position),
            Some(&full_command_id),
            "command name and full id must stay paired"
        );
        assert!(
            !DEFAULT_COMMAND_NAMES.contains(&command_name),
            "policy receipt authority must remain explicit"
        );
        command_positions.push(command_position);
    }
    assert!(
        command_positions
            .windows(2)
            .all(|positions| positions[0] < positions[1]),
        "policy receipt commands must retain canonical command order"
    );

    let acl_case = fixture()["cases"]
        .as_array()
        .expect("cases")
        .iter()
        .find(|case| case.get("aclBeforeState") == Some(&json!(true)))
        .cloned()
        .expect("aclBeforeState fixture field");
    default_acl_invoke_before_state("denied-receipt", &acl_case);

    let mut allowed = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|policy_receipt_inspect_v1",
        "plugin:prologue-host|policy_receipt_issue_v1",
        "plugin:prologue-host|policy_receipt_revoke_v1",
    ] {
        allowed
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let allowed_app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(allowed)
        .expect("allowed app");
    let allowed_view =
        WebviewWindowBuilder::new(&allowed_app, "allowed-receipt", Default::default())
            .build()
            .expect("allowed view");
    let handshake = invoke(
        &allowed_view,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("handshake");
    assert_eq!(handshake.get("status"), Some(&json!("ok")));
    let issued = invoke(
        &allowed_view,
        "plugin:prologue-host|policy_receipt_issue_v1",
        json!({ "schemaVersion": 1, "payload": issue_facts(&acl_case, None) }),
    )
    .expect("issue");
    assert_eq!(issued.get("status"), Some(&json!("ok")));
    assert_eq!(issued["value"]["decision"], "deny");
    assert_eq!(issued["value"]["status"], "active");
    assert_public(&issued["value"]);
    assert_eq!(
        plugin_under_test::test_policy_receipt_row_count(allowed_app.handle()),
        1
    );
}

#[test]
fn mutants_are_killed_by_host_private_lookup() {
    let state = PolicyReceiptState::new();
    let authority = authority();
    let facts = json!({
        "schemaVersion": 1,
        "receiptVersion": "policy-receipt-v1",
        "evaluatorVersion": "policy-v1",
        "decision": "deny",
        "reasonCode": "POLICY_DEFAULT_DENY",
        "hard": false,
        "capability": { "kind": "tool", "operation": "invoke" },
        "targetFingerprint": sha256_digest(b"target"),
        "rulesFingerprint": sha256_digest(b"rules"),
        "ttlMs": 1,
        "idempotencyKey": "mutant-base"
    });
    let issued = state.issue(&authority, &facts, 0).expect("issue");
    let ref_id = issued["ref"]["id"].as_str().unwrap();
    let capability = ReceiptCapability {
        kind: "tool".to_owned(),
        operation: "invoke".to_owned(),
    };

    let missing = state
        .inspect(
            &authority,
            &json!({
                "schemaVersion": 1,
                "ref": { "kind": "policy-receipt", "id": "receipt:shape-only-never-issued", "revision": 1 }
            }),
            0,
        )
        .unwrap_err();
    assert_eq!(missing.code, "POLICY_RECEIPT_NOT_FOUND");

    let wrong_runtime = ReceiptAuthority {
        owner_digest: authority.owner_digest.clone(),
        runtime_instance: "runtime:other".to_owned(),
        host_instance_epoch: authority.host_instance_epoch.clone(),
    };
    assert_eq!(
        state
            .assert_active(
                &wrong_runtime,
                ref_id,
                &capability,
                issued["targetFingerprint"].as_str().unwrap(),
                0
            )
            .unwrap_err()
            .code,
        "POLICY_RECEIPT_AUTHORITY_INVALID"
    );
    assert_eq!(
        state
            .assert_active(
                &authority,
                ref_id,
                &ReceiptCapability {
                    kind: "path".to_owned(),
                    operation: "write".to_owned()
                },
                issued["targetFingerprint"].as_str().unwrap(),
                0
            )
            .unwrap_err()
            .code,
        "POLICY_RECEIPT_AUTHORITY_INVALID"
    );
    assert_eq!(
        state
            .assert_active(
                &authority,
                ref_id,
                &capability,
                issued["targetFingerprint"].as_str().unwrap(),
                1
            )
            .unwrap_err()
            .code,
        "POLICY_RECEIPT_EXPIRED"
    );

    let revoke_state = PolicyReceiptState::new();
    let live = revoke_state.issue(&authority, &facts, 0).expect("live");
    revoke_state
        .revoke(
            &authority,
            &json!({
                "schemaVersion": 1,
                "ref": live.get("ref"),
                "idempotencyKey": "mutant-revoke"
            }),
            0,
        )
        .expect("revoke");
    assert_eq!(
        revoke_state
            .assert_active(
                &authority,
                live["ref"]["id"].as_str().unwrap(),
                &capability,
                live["targetFingerprint"].as_str().unwrap(),
                0
            )
            .unwrap_err()
            .code,
        "POLICY_RECEIPT_REVOKED"
    );
    state.restart();
    assert_eq!(
        state
            .inspect(
                &authority,
                &json!({ "schemaVersion": 1, "ref": issued.get("ref") }),
                0
            )
            .unwrap_err()
            .code,
        "POLICY_RECEIPT_NOT_FOUND"
    );

    let acl_case = fixture()["cases"]
        .as_array()
        .expect("cases")
        .iter()
        .find(|case| case.get("aclBeforeState") == Some(&json!(true)))
        .cloned()
        .expect("aclBeforeState");
    default_acl_invoke_before_state("mutant-m08-acl", &acl_case);
}

#[test]
fn expiry_overflow_fails_closed_before_csprng_mint() {
    let state = PolicyReceiptState::new();
    let authority = authority();
    let facts = json!({
        "schemaVersion": 1,
        "receiptVersion": "policy-receipt-v1",
        "evaluatorVersion": "policy-v1",
        "decision": "deny",
        "reasonCode": "POLICY_DEFAULT_DENY",
        "hard": false,
        "capability": { "kind": "tool", "operation": "invoke" },
        "targetFingerprint": sha256_digest(b"target"),
        "rulesFingerprint": sha256_digest(b"rules"),
        "ttlMs": 1,
        "idempotencyKey": "overflow-ttl"
    });
    let error = state.issue(&authority, &facts, u64::MAX).unwrap_err();
    assert_eq!(error.code, "POLICY_RECEIPT_INPUT_INVALID");
    assert_eq!(state.mint_count(), 0);
    assert_eq!(state.row_count(), 0);
}

#[test]
fn wrong_schema_rejects_before_authority_clock_or_state() {
    let mut allowed = mock_context(noop_assets());
    for command in [
        "plugin:prologue-host|handshake_v1",
        "plugin:prologue-host|policy_receipt_inspect_v1",
        "plugin:prologue-host|policy_receipt_issue_v1",
        "plugin:prologue-host|policy_receipt_revoke_v1",
    ] {
        allowed
            .runtime_authority_mut()
            .__allow_command(command.to_owned(), Default::default());
    }
    let app = mock_builder()
        .plugin(plugin_under_test::init_for_test())
        .build(allowed)
        .expect("schema app");
    let view = WebviewWindowBuilder::new(&app, "schema-receipt", Default::default())
        .build()
        .expect("schema view");
    let handshake = invoke(
        &view,
        "plugin:prologue-host|handshake_v1",
        handshake_request(&"A".repeat(43)),
    )
    .expect("handshake");
    assert_eq!(handshake.get("status"), Some(&json!("ok")));

    let facts = json!({
        "schemaVersion": 1,
        "receiptVersion": "policy-receipt-v1",
        "evaluatorVersion": "policy-v1",
        "decision": "deny",
        "reasonCode": "POLICY_DEFAULT_DENY",
        "hard": false,
        "capability": { "kind": "tool", "operation": "invoke" },
        "targetFingerprint": sha256_digest(b"target"),
        "rulesFingerprint": sha256_digest(b"rules"),
        "ttlMs": 60_000,
        "idempotencyKey": "schema-live"
    });
    let issued = invoke(
        &view,
        "plugin:prologue-host|policy_receipt_issue_v1",
        json!({ "schemaVersion": 1, "payload": facts }),
    )
    .expect("issue");
    assert_eq!(issued.get("status"), Some(&json!("ok")));
    let attested = ReceiptAuthority {
        owner_digest: plugin_under_test::test_owner_digest(
            "com.prologue.policy-receipt",
            handshake
                .pointer("/value/identityProof/ownerSubjectId")
                .and_then(Value::as_str)
                .expect("owner"),
        ),
        runtime_instance: handshake
            .pointer("/value/identityProof/runtimeInstanceId")
            .and_then(Value::as_str)
            .expect("runtime")
            .to_owned(),
        host_instance_epoch: handshake
            .pointer("/value/manifest/hostInstanceId")
            .and_then(Value::as_str)
            .expect("epoch")
            .to_owned(),
    };
    assert_receipt_digest(&attested, &issued["value"]);
    let live_ref = issued["value"]["ref"].clone();
    let before_rows = plugin_under_test::test_policy_receipt_row_count(app.handle());
    let before_mints = plugin_under_test::test_policy_receipt_mint_count(app.handle());
    assert_eq!(before_rows, 1);
    assert_eq!(before_mints, 1);

    let mut overflow = facts.clone();
    overflow
        .as_object_mut()
        .unwrap()
        .insert("idempotencyKey".to_owned(), json!("schema-overflow"));
    let wrong_issue = invoke(
        &view,
        "plugin:prologue-host|policy_receipt_issue_v1",
        json!({ "schemaVersion": 2, "payload": overflow }),
    )
    .expect("wrong schema issue envelope");
    assert_eq!(envelope_code(&wrong_issue), Some("HOST_RESPONSE_INVALID"));

    let wrong_inspect = invoke(
        &view,
        "plugin:prologue-host|policy_receipt_inspect_v1",
        json!({
            "schemaVersion": 2,
            "payload": { "schemaVersion": 1, "ref": live_ref }
        }),
    )
    .expect("wrong schema inspect envelope");
    assert_eq!(envelope_code(&wrong_inspect), Some("HOST_RESPONSE_INVALID"));

    let wrong_revoke = invoke(
        &view,
        "plugin:prologue-host|policy_receipt_revoke_v1",
        json!({
            "schemaVersion": 2,
            "payload": {
                "schemaVersion": 1,
                "ref": live_ref,
                "idempotencyKey": "schema-revoke"
            }
        }),
    )
    .expect("wrong schema revoke envelope");
    assert_eq!(envelope_code(&wrong_revoke), Some("HOST_RESPONSE_INVALID"));

    assert_eq!(
        plugin_under_test::test_policy_receipt_row_count(app.handle()),
        before_rows
    );
    assert_eq!(
        plugin_under_test::test_policy_receipt_mint_count(app.handle()),
        before_mints
    );

    let inspected = invoke(
        &view,
        "plugin:prologue-host|policy_receipt_inspect_v1",
        json!({
            "schemaVersion": 1,
            "payload": { "schemaVersion": 1, "ref": live_ref }
        }),
    )
    .expect("live inspect");
    assert_eq!(inspected.get("status"), Some(&json!("ok")));
    assert_eq!(inspected["value"]["status"], "active");
    assert_eq!(
        inspected["value"]["receiptDigest"],
        issued["value"]["receiptDigest"]
    );
}
