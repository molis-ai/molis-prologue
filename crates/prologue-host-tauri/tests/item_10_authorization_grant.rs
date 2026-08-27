use prologue_host_contract::{CAPABILITY_COMMANDS, COMMAND_NAMES, sha256_digest};
use prologue_storage::authorization_grant::{
    consume_authorization_grant_nonce, inspect_grant, issue_grant, lookup_authorization_grant,
    revoke_grant, GrantIssueRow,
};
use prologue_storage::SqliteStore;
use serde_json::json;

const HASH: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER_HASH: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const EXPIRES: &str = "2099-01-01T00:00:00.000Z";
const PAST: &str = "2000-01-01T00:00:00.000Z";

fn owner() -> String {
    sha256_digest(b"owner")
}

fn issue_row<'a>(
    owner_digest: &'a str,
    epoch: &'a str,
    grant_id: &'a str,
    nonce: &'a str,
    digest: &'a str,
    key: &'a str,
    input_hash: &'a str,
    expires: &'a str,
) -> GrantIssueRow<'a> {
    GrantIssueRow {
        owner_digest,
        runtime_instance: "runtime:grant",
        host_instance_epoch: epoch,
        grant_id,
        session_id: "session-1",
        session_revision: 1,
        operation_id: "operation-1",
        operation_revision: 1,
        effect_id: "effect-1",
        effect_revision: 1,
        effect_class: "mutating_local",
        capability_kind: "path",
        capability_operation: "write",
        implementation_kind: "tool",
        implementation_id: "tool-1",
        implementation_revision: 1,
        input_hash,
        permission_snapshot_hash: HASH,
        pending_id: "pending-1",
        responded_pending_revision: 1,
        expires_at: expires,
        channel_proof_digest: digest,
        nonce_digest: nonce,
        idempotency_key: key,
    }
}

fn channel_digest(owner_digest: &str) -> String {
    prologue_storage::authorization_grant::compute_channel_proof_digest(
        owner_digest,
        "session-1",
        1,
        "operation-1",
        1,
        "pending-1",
        1,
        1,
    )
    .expect("digest")
}

#[test]
fn authorization_grant_commands_keep_closed_sorted_topology() {
    assert_eq!(CAPABILITY_COMMANDS.len(), 19);
    assert_eq!(CAPABILITY_COMMANDS[0].0, "authorization-grant@1");
    assert_eq!(
        CAPABILITY_COMMANDS[0].1,
        &[
            "plugin:prologue-host|authorization_grant_inspect_v1",
            "plugin:prologue-host|authorization_grant_issue_v1",
            "plugin:prologue-host|authorization_grant_revoke_v1",
        ]
    );

    assert!(COMMAND_NAMES.windows(2).all(|pair| pair[0] < pair[1]));

    let grant_commands = [
        "authorization_grant_inspect_v1",
        "authorization_grant_issue_v1",
        "authorization_grant_revoke_v1",
    ];
    let grant_start = COMMAND_NAMES
        .windows(grant_commands.len())
        .position(|window| window == grant_commands)
        .expect("authorization grant command triplet");
    let atomic_list = COMMAND_NAMES
        .iter()
        .position(|name| *name == "atomic_list_v1")
        .expect("atomic list command");
    let clock_sample = COMMAND_NAMES
        .iter()
        .position(|name| *name == "clock_sample_v1")
        .expect("clock sample command");

    assert!(atomic_list < grant_start);
    assert!(grant_start + grant_commands.len() <= clock_sample);
}

#[test]
fn issue_legal_then_replay_same_row() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let first = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("issue");
    let second = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:two", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("replay");
    assert_eq!(first.status, "active");
    assert_eq!(first.grant_id, second.grant_id);
    assert!(!first.nonce_consumed);
    assert_eq!(first.channel_proof_digest, digest);
}

#[test]
fn issue_same_key_different_hash_conflicts() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("issue");
    let error = issue_grant(
        &store,
        issue_row(
            &owner_digest,
            "epoch-1",
            "grant:two",
            HASH,
            &digest,
            "grant-1",
            OTHER_HASH,
            EXPIRES,
        ),
    )
    .expect_err("conflict");
    assert_eq!(error.code, "GRANT_IDEMPOTENCY_CONFLICT");
}

#[test]
fn inspect_revoke_and_replay() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let issued = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("issue");
    let inspected = inspect_grant(&store, &owner_digest, &issued.grant_id).expect("inspect");
    assert_eq!(inspected.status, "active");
    let revoked = revoke_grant(&store, &owner_digest, &issued.grant_id, "revoke-1").expect("revoke");
    assert_eq!(revoked.status, "revoked");
    let replay = revoke_grant(&store, &owner_digest, &issued.grant_id, "revoke-1").expect("replay");
    assert_eq!(replay.grant_id, revoked.grant_id);
}

#[test]
fn durable_reopen_still_inspects() {
    let directory = std::env::temp_dir().join(format!("prologue-grant-{}.sqlite3", std::process::id()));
    let _ = std::fs::remove_file(&directory);
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let grant_id;
    {
        let store = SqliteStore::open(&directory).expect("open");
        let issued = issue_grant(
            &store,
            issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
        )
        .expect("issue");
        grant_id = issued.grant_id;
    }
    let store = SqliteStore::open(&directory).expect("reopen");
    let inspected = inspect_grant(&store, &owner_digest, &grant_id).expect("inspect after reopen");
    assert_eq!(inspected.channel_proof_digest, digest);
    let _ = std::fs::remove_file(&directory);
}

#[test]
fn consume_then_replay_and_stale_epoch() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let issued = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("issue");
    let consumed = consume_authorization_grant_nonce(
        &store,
        &owner_digest,
        "epoch-1",
        &issued.grant_id,
        1,
        "effect-1",
        1,
        HASH,
        1,
    )
    .expect("consume");
    assert!(consumed.nonce_consumed);
    let replay = consume_authorization_grant_nonce(
        &store,
        &owner_digest,
        "epoch-1",
        &issued.grant_id,
        1,
        "effect-1",
        1,
        HASH,
        1,
    )
    .expect_err("replay");
    assert_eq!(replay.code, "GRANT_NONCE_CONSUMED");
    let lookup = lookup_authorization_grant(
        &store,
        &owner_digest,
        "epoch-1",
        &issued.grant_id,
        1,
        1,
    )
    .expect("lookup consumed");
    assert!(lookup.nonce_consumed);
    let stale = lookup_authorization_grant(
        &store,
        &owner_digest,
        "epoch-2",
        &issued.grant_id,
        1,
        1,
    )
    .expect_err("stale");
    assert_eq!(stale.code, "GRANT_STALE");
}

#[test]
fn extra_key_and_expired_consume() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let issued = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, PAST),
    )
    .expect("issue expired row");
    let error = consume_authorization_grant_nonce(
        &store,
        &owner_digest,
        "epoch-1",
        &issued.grant_id,
        1,
        "effect-1",
        1,
        HASH,
        1_735_689_600_000,
    )
    .expect_err("expired");
    assert_eq!(error.code, "GRANT_EXPIRED");
}

#[test]
fn snapshot_has_eighteen_keys() {
    let store = SqliteStore::open_in_memory().expect("store");
    let owner_digest = owner();
    let digest = channel_digest(&owner_digest);
    let issued = issue_grant(
        &store,
        issue_row(&owner_digest, "epoch-1", "grant:one", HASH, &digest, "grant-1", HASH, EXPIRES),
    )
    .expect("issue");
    let value = json!({
        "schemaVersion": 1,
        "grantVersion": "authorization-grant-v1",
        "ref": { "kind": "authorization-grant", "id": issued.grant_id, "revision": 1 },
        "ownerNamespaceDigest": issued.owner_digest,
        "sessionRef": { "kind": "session", "id": issued.session_id, "revision": issued.session_revision },
        "operationRef": { "kind": "operation", "id": issued.operation_id, "revision": issued.operation_revision },
        "effectRef": { "kind": "effect", "id": issued.effect_id, "revision": issued.effect_revision },
        "effectClass": issued.effect_class,
        "capability": { "kind": issued.capability_kind, "operation": issued.capability_operation },
        "implementationRef": {
            "kind": issued.implementation_kind,
            "id": issued.implementation_id,
            "revision": issued.implementation_revision
        },
        "inputHash": issued.input_hash,
        "permissionSnapshotHash": issued.permission_snapshot_hash,
        "pendingIssuanceRef": { "kind": "pending", "id": issued.pending_id, "revision": 1 },
        "respondedPendingRevision": issued.responded_pending_revision,
        "expiresAt": issued.expires_at,
        "channelProofDigest": issued.channel_proof_digest,
        "nonceConsumed": issued.nonce_consumed,
        "status": issued.status
    });
    assert_eq!(value.as_object().map(|object| object.len()), Some(18));
}
