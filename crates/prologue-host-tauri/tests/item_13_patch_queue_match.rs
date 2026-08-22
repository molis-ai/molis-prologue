use prologue_host_contract::{sha256_digest, COMMAND_NAMES};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../src/file_mutation_queue.rs"]
mod file_mutation_queue;

#[allow(dead_code)]
#[path = "../src/patch_proposal.rs"]
mod patch_proposal;

#[allow(dead_code)]
#[path = "../src/patch_queue_match.rs"]
mod patch_queue_match;

use file_mutation_queue::{FileMutationQueueState, QueueAuthority};
use patch_proposal::{PatchProposalAuthority, PatchProposalState};
use patch_queue_match::assert_head_held_proposal;

const FIXTURE: &str =
    include_str!("../../../packages/sdk/test/fixtures/item-13/patch-queue-match.v1.json");
const SOURCE: &str = include_str!("../src/patch_queue_match.rs");
const LIB: &str = include_str!("../src/lib.rs");

const PATH_A: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FINGERPRINT: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const OTHER_FINGERPRINT: &str =
    "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const FACT_KEYS: [&str; 6] = [
    "schemaVersion",
    "snapshotVersion",
    "queueRef",
    "proposalRef",
    "baseFingerprint",
    "status",
];

fn queue_authority() -> QueueAuthority {
    QueueAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:queue".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn proposal_authority() -> PatchProposalAuthority {
    PatchProposalAuthority {
        owner_digest: sha256_digest(b"owner"),
        runtime_instance: "runtime:proposal".to_owned(),
        host_instance_epoch: "host:epoch-1".to_owned(),
    }
}

fn queue_apply_body(
    path_identity: &str,
    operation_id: &str,
    expected_target: &str,
    key: &str,
) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "pathIdentityFingerprint": path_identity,
        "operationRef": { "kind": "operation", "id": operation_id, "revision": 1 },
        "expectedTargetFingerprint": expected_target,
        "idempotencyKey": key
    })
}

fn proposal_apply_body(base_fingerprint: &str, text: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
        "targetRef": {
            "schemaVersion": 1,
            "ref": { "kind": "opaque-path", "id": "path-1", "revision": 1 },
            "rootRef": { "kind": "authorized-root", "id": "root-1", "revision": 1 },
            "grantRevision": 1,
            "kind": "file",
            "sizeClass": "empty",
            "mtimeMs": null,
            "identityFingerprint": PATH_A,
            "safeRelativeDisplay": "notes.txt"
        },
        "baseFingerprint": base_fingerprint,
        "patch": {
            "schemaVersion": 1,
            "grammar": "replace-text-v1",
            "text": text
        },
        "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
        "idempotencyKey": key
    })
}

fn match_body(queue_id: &str, proposal_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "queueRef": { "kind": "file-mutation-queue-item", "id": queue_id, "revision": 1 },
        "proposalRef": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn proposal_revoke_body(proposal_id: &str, key: &str) -> Value {
    json!({
        "schemaVersion": 1,
        "ref": { "kind": "patch-proposal", "id": proposal_id, "revision": 1 },
        "idempotencyKey": key
    })
}

fn ref_id(value: &Value) -> String {
    value
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .expect("id")
        .to_owned()
}

fn own_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .expect("object")
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

fn assert_no_leak(rendered: &str) {
    assert!(!rendered.contains("\"text\":"));
    assert!(!rendered.contains("/Users/"));
    assert!(!rendered.contains("/tmp/"));
}

fn seed_queue(
    queue: &FileMutationQueueState,
    expected_target: &str,
    operation_id: &str,
    key: &str,
) -> Value {
    queue
        .apply(
            &queue_authority(),
            &queue_apply_body(PATH_A, operation_id, expected_target, key),
        )
        .expect("queue apply")
}

fn seed_proposal(
    proposals: &PatchProposalState,
    base_fingerprint: &str,
    text: &str,
    key: &str,
) -> Value {
    proposals
        .apply(
            &proposal_authority(),
            &proposal_apply_body(base_fingerprint, text, key),
        )
        .expect("proposal apply")
}

fn with_live_refs(input: &Value, queued: Option<&Value>, proposal: Option<&Value>) -> Value {
    let mut payload = input.clone();
    let object = payload.as_object_mut().expect("object");
    if let Some(applied) = queued {
        object.insert(
            "queueRef".to_owned(),
            applied.get("ref").expect("queue ref").clone(),
        );
    }
    if let Some(applied) = proposal {
        object.insert(
            "proposalRef".to_owned(),
            applied.get("ref").expect("proposal ref").clone(),
        );
    }
    payload
}

fn match_head(
    queue: &FileMutationQueueState,
    proposals: &PatchProposalState,
    payload: &Value,
) -> Result<Value, patch_queue_match::PatchQueueMatchFault> {
    assert_head_held_proposal(
        queue,
        proposals,
        &queue_authority(),
        &proposal_authority(),
        payload,
    )
}

fn assert_closed_fact(value: &Value, queued: &Value, proposal: &Value) {
    let mut expected = FACT_KEYS.to_vec();
    expected.sort_unstable();
    assert_eq!(own_keys(value), expected);
    assert_eq!(value.as_object().map(|object| object.len()), Some(6));
    assert_eq!(value.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        value.get("snapshotVersion").and_then(Value::as_str),
        Some("queue-proposal-match-v1")
    );
    assert_eq!(value.get("queueRef"), queued.get("ref"));
    assert_eq!(value.get("proposalRef"), proposal.get("ref"));
    assert_eq!(
        value.pointer("/queueRef/kind").and_then(Value::as_str),
        Some("file-mutation-queue-item")
    );
    let queue_id = value
        .pointer("/queueRef/id")
        .and_then(Value::as_str)
        .expect("queue id");
    assert!(queue_id.starts_with("qitem:"));
    assert_eq!(value.pointer("/queueRef/revision"), Some(&Value::from(1)));
    assert_eq!(
        value.pointer("/proposalRef/kind").and_then(Value::as_str),
        Some("patch-proposal")
    );
    let proposal_id = value
        .pointer("/proposalRef/id")
        .and_then(Value::as_str)
        .expect("proposal id");
    assert!(proposal_id.starts_with("proposal:"));
    assert_eq!(
        value.pointer("/proposalRef/revision"),
        Some(&Value::from(1))
    );
    assert_eq!(
        value.get("baseFingerprint"),
        proposal.get("baseFingerprint")
    );
    assert_eq!(
        value.get("baseFingerprint"),
        queued.get("expectedTargetFingerprint")
    );
    assert_eq!(value.get("status").and_then(Value::as_str), Some("matched"));
    assert_eq!(queued.get("status").and_then(Value::as_str), Some("queued"));
    assert_eq!(proposal.get("status").and_then(Value::as_str), Some("held"));
    assert!(value.get("text").is_none());
    assert!(value.get("path").is_none());
    assert!(value.get("bytes").is_none());
    assert!(value.get("owner").is_none());
    assert!(value.get("lease").is_none());
    assert_no_leak(&value.to_string());
    assert_no_leak(&queued.to_string());
    assert_no_leak(&proposal.to_string());
}

#[test]
fn accepted_command_count_is_forty_two() {
    assert_eq!(COMMAND_NAMES.len(), 42);
    assert!(!COMMAND_NAMES.iter().any(|name| {
        name.contains("patch_queue_match")
            || name.contains("assert_head_held")
            || name.contains("file_mutation")
            || name.contains("patch_proposal")
    }));
}

#[test]
fn lib_does_not_register_patch_queue_match() {
    assert!(!LIB.contains("patch_queue_match"));
    assert!(!LIB.contains("mod patch_queue_match"));
    assert!(!LIB.contains("assert_head_held_proposal"));
}

#[test]
fn source_surface_has_required_tokens() {
    assert!(SOURCE.contains(".inspect("));
    assert_eq!(SOURCE.matches(".inspect(").count(), 2);
    let first = SOURCE.find(".inspect(").expect("first inspect");
    assert!(SOURCE[..first].contains("queue"));
    let rest = &SOURCE[first + ".inspect(".len()..];
    let second_at = rest.find(".inspect(").expect("second inspect");
    assert!(rest[..second_at].contains("proposals"));
    assert!(SOURCE.contains(".assert_head("));
    assert_eq!(SOURCE.matches(".assert_head(").count(), 1);
    let revoked = SOURCE.find("PATCH_PROPOSAL_REVOKED").expect("revoked");
    let cas = SOURCE.find("PATCH_ASSERT_MISMATCH").expect("cas");
    let head = SOURCE.find(".assert_head(").expect("assert_head");
    assert!(revoked < cas, "revoked before CAS");
    assert!(cas < head, "assert_head after CAS");
    assert!(!SOURCE.contains("assert_path"));
    assert!(!SOURCE.contains("capture_from_path"));
    assert!(!SOURCE.contains("stored_text"));
    assert!(!SOURCE.contains("fs::write"));
    assert!(!SOURCE.contains("std::fs"));
    assert!(!SOURCE.contains("std::process"));
    assert!(!SOURCE.contains("https://"));
    assert!(!SOURCE.contains("fetch("));
    assert!(!SOURCE.contains("new Date"));
    assert!(!SOURCE.contains("1_048_576"));
    assert!(!SOURCE.contains("16_777_216"));
    assert!(!SOURCE.contains("2_147_483_647"));
    assert!(!SOURCE.contains("004-C"));
    assert!(!SOURCE.contains("005-B"));
    assert!(!SOURCE.contains("005-E"));
    assert!(!SOURCE.contains("COMMAND_NAMES"));
    assert!(!SOURCE.contains("lib.rs"));
}

#[test]
fn fixture_root_and_match_cases() {
    let fixture: Value = serde_json::from_str(FIXTURE).expect("fixture");
    assert_eq!(
        own_keys(&fixture),
        ["cases", "contractVersion", "fixtureId", "schemaVersion"]
    );
    assert_eq!(fixture.get("schemaVersion"), Some(&Value::from(1)));
    assert_eq!(
        fixture.get("fixtureId").and_then(Value::as_str),
        Some("FX-ITEM-13-019")
    );
    assert_eq!(fixture.get("contractVersion"), Some(&Value::from(1)));
    assert!(!FIXTURE.contains("/Users/"));
    assert!(!FIXTURE.contains("/tmp/"));
    assert!(!FIXTURE.contains("FX-ITEM-13-003"));
    assert!(!FIXTURE.contains("FX-ITEM-13-005"));
    assert!(!FIXTURE.contains("FX-ITEM-13-008"));
    assert!(!FIXTURE.contains("FX-ITEM-13-009"));
    assert!(!FIXTURE.contains("FX-ITEM-13-010"));
    assert!(!FIXTURE.contains("FX-ITEM-13-011"));
    assert!(!FIXTURE.contains("FX-ITEM-13-012"));
    assert!(!FIXTURE.contains("FX-ITEM-13-013"));
    assert!(!FIXTURE.contains("FX-ITEM-13-014"));
    assert!(!FIXTURE.contains("FX-ITEM-13-015"));
    assert!(!FIXTURE.contains("FX-ITEM-13-016"));
    assert!(!FIXTURE.contains("FX-ITEM-13-017"));
    assert!(!FIXTURE.contains("FX-ITEM-13-018"));
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    let ids: Vec<&str> = cases
        .iter()
        .map(|row| row.get("id").and_then(Value::as_str).expect("id"))
        .collect();
    assert_eq!(
        ids,
        [
            "legal-min",
            "fingerprint-mismatch",
            "missing-proposal",
            "extra-bytes",
            "extra-path",
            "extra-text"
        ]
    );

    for row in cases {
        assert_eq!(
            row.get("operation").and_then(Value::as_str),
            Some("assert-head-held-proposal")
        );
        let case_id = row.get("id").and_then(Value::as_str).expect("id");
        let input = row.get("input").expect("input");
        let expected = row.get("expected").expect("expected");
        let queue = FileMutationQueueState::new();
        let proposals = PatchProposalState::new();
        let payload = match case_id {
            "legal-min" => {
                let queued = seed_queue(&queue, FINGERPRINT, "op-1", "fx-legal-min-queue");
                let proposal = seed_proposal(&proposals, FINGERPRINT, "", "fx-legal-min-prop");
                with_live_refs(input, Some(&queued), Some(&proposal))
            }
            "fingerprint-mismatch" => {
                let queued = seed_queue(&queue, FINGERPRINT, "op-1", "fx-mismatch-queue");
                let proposal = seed_proposal(&proposals, OTHER_FINGERPRINT, "", "fx-mismatch-prop");
                with_live_refs(input, Some(&queued), Some(&proposal))
            }
            "missing-proposal" => {
                let queued = seed_queue(&queue, FINGERPRINT, "op-1", "fx-missing-queue");
                with_live_refs(input, Some(&queued), None)
            }
            _ => input.clone(),
        };
        let before_queue = queue.row_count();
        let before_proposals = proposals.row_count();
        let before_queue_mints = queue.mint_count();
        let before_proposal_mints = proposals.mint_count();
        match expected.get("status").and_then(Value::as_str) {
            Some("ok") => {
                let queued_ref = payload.get("queueRef").expect("queue ref").clone();
                let proposal_ref = payload.get("proposalRef").expect("proposal ref").clone();
                let output = match_head(&queue, &proposals, &payload).expect("match");
                let queued = queue
                    .inspect(
                        &queue_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": queued_ref
                        }),
                    )
                    .expect("queue inspect");
                let proposal = proposals
                    .inspect(
                        &proposal_authority(),
                        &json!({
                            "schemaVersion": 1,
                            "ref": proposal_ref
                        }),
                    )
                    .expect("proposal inspect");
                assert_closed_fact(&output, &queued, &proposal);
                assert_eq!(
                    output.get("baseFingerprint").and_then(Value::as_str),
                    Some(FINGERPRINT)
                );
            }
            Some("error") => {
                let error = match_head(&queue, &proposals, &payload).expect_err("error");
                assert_eq!(
                    error.code,
                    expected.get("code").and_then(Value::as_str).expect("code")
                );
                assert_no_leak(&format!("{error:?}"));
            }
            other => panic!("status {other:?}"),
        }
        assert_eq!(queue.row_count(), before_queue);
        assert_eq!(proposals.row_count(), before_proposals);
        assert_eq!(queue.mint_count(), before_queue_mints);
        assert_eq!(proposals.mint_count(), before_proposal_mints);
    }
}

#[test]
fn revoked_proposal_rejected() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let queued = seed_queue(&queue, FINGERPRINT, "op-1", "q-revoked");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "hello-patch", "prop-revoked");
    let proposal_id = ref_id(&proposal);
    proposals
        .revoke(
            &proposal_authority(),
            &proposal_revoke_body(&proposal_id, "revoke-prop"),
        )
        .expect("revoke proposal");
    let error = match_head(
        &queue,
        &proposals,
        &match_body(&ref_id(&queued), &proposal_id, "match-revoked"),
    )
    .expect_err("revoked proposal");
    assert_eq!(error.code, "PATCH_PROPOSAL_REVOKED");
    assert_eq!(queue.row_count(), 1);
    assert_eq!(proposals.row_count(), 1);
    assert_no_leak(&format!("{error:?}"));
    assert!(!format!("{error:?}").contains("hello-patch"));
}

#[test]
fn non_head_is_queue_not_head() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let first = seed_queue(&queue, FINGERPRINT, "op-1", "q-head");
    let second = seed_queue(&queue, FINGERPRINT, "op-1", "q-tail");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "", "prop-head");
    let error = match_head(
        &queue,
        &proposals,
        &match_body(&ref_id(&second), &ref_id(&proposal), "match-tail"),
    )
    .expect_err("not head");
    assert_eq!(error.code, "QUEUE_NOT_HEAD");
    assert_eq!(queue.row_count(), 2);
    assert_eq!(proposals.row_count(), 1);
    let output = match_head(
        &queue,
        &proposals,
        &match_body(&ref_id(&first), &ref_id(&proposal), "match-head"),
    )
    .expect("head");
    assert_closed_fact(&output, &first, &proposal);
    assert_eq!(queue.row_count(), 2);
    assert_eq!(proposals.row_count(), 1);
}

#[test]
fn root_mismatch_is_assert_mismatch() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let mut body = queue_apply_body(PATH_A, "op-1", FINGERPRINT, "q-root");
    body.as_object_mut().expect("object").insert(
        "rootRef".to_owned(),
        json!({ "kind": "authorized-root", "id": "root-2", "revision": 1 }),
    );
    let queued = queue.apply(&queue_authority(), &body).expect("queue apply");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "", "prop-root");
    let error = match_head(
        &queue,
        &proposals,
        &match_body(&ref_id(&queued), &ref_id(&proposal), "match-root"),
    )
    .expect_err("root");
    assert_eq!(error.code, "PATCH_ASSERT_MISMATCH");
    assert_eq!(queue.row_count(), 1);
    assert_eq!(proposals.row_count(), 1);
    assert_no_leak(&format!("{error:?}"));
}

#[test]
fn operation_mismatch_is_assert_mismatch() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let queued = seed_queue(&queue, FINGERPRINT, "op-2", "q-op");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "", "prop-op");
    let error = match_head(
        &queue,
        &proposals,
        &match_body(&ref_id(&queued), &ref_id(&proposal), "match-op"),
    )
    .expect_err("operation");
    assert_eq!(error.code, "PATCH_ASSERT_MISMATCH");
    assert_eq!(queue.row_count(), 1);
    assert_eq!(proposals.row_count(), 1);
}

#[test]
fn extra_closed_keys_are_invalid() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let queued = seed_queue(&queue, FINGERPRINT, "op-1", "q-extra");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "", "prop-extra");
    for key in [
        "lease", "execute", "touch", "commit", "queue", "grant", "content", "patch",
    ] {
        let mut payload = match_body(&ref_id(&queued), &ref_id(&proposal), "match-extra");
        payload
            .as_object_mut()
            .expect("object")
            .insert(key.to_owned(), json!(true));
        let error = match_head(&queue, &proposals, &payload).expect_err(key);
        assert_eq!(error.code, "PATCH_INVALID");
    }
    assert_eq!(queue.row_count(), 1);
    assert_eq!(proposals.row_count(), 1);
}

#[test]
fn same_input_twice_replays_fact() {
    let queue = FileMutationQueueState::new();
    let proposals = PatchProposalState::new();
    let queued = seed_queue(&queue, FINGERPRINT, "op-1", "q-replay");
    let proposal = seed_proposal(&proposals, FINGERPRINT, "", "prop-replay");
    let payload = match_body(&ref_id(&queued), &ref_id(&proposal), "match-replay");
    let first = match_head(&queue, &proposals, &payload).expect("first");
    let second = match_head(&queue, &proposals, &payload).expect("second");
    assert_eq!(first, second);
    assert_closed_fact(&first, &queued, &proposal);
    assert_eq!(queue.row_count(), 1);
    assert_eq!(proposals.row_count(), 1);
    assert_eq!(queue.mint_count(), 1);
    assert_eq!(proposals.mint_count(), 1);
}
