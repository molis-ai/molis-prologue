use std::{
    collections::VecDeque,
    fs,
    path::PathBuf,
    sync::{Arc, Condvar, Mutex},
    thread,
};

use serde_json::{Value, json};

#[allow(dead_code)]
#[path = "../src/authorized_root.rs"]
mod authorized_root;

use authorized_root::{AuthorizedRootState, FolderPicker, RootAuthority, RootFault};

struct ScriptedPicker {
    outcomes: Mutex<VecDeque<Result<Option<PathBuf>, RootFault>>>,
}

impl FolderPicker for ScriptedPicker {
    fn pick_folder(&self) -> Result<Option<PathBuf>, RootFault> {
        self.outcomes
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?
            .pop_front()
            .unwrap_or(Err(RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE")))
    }
}

struct ConcurrentPicker {
    immediate: Mutex<VecDeque<PathBuf>>,
    blocked: PathBuf,
    calls: Mutex<usize>,
    entered: Mutex<bool>,
    entered_cvar: Condvar,
    release: Mutex<bool>,
    release_cvar: Condvar,
}

impl ConcurrentPicker {
    fn request_seam(blocked: PathBuf) -> Arc<Self> {
        Self::new(VecDeque::new(), blocked)
    }

    fn reauthorize_seam(first: PathBuf, blocked: PathBuf) -> Arc<Self> {
        Self::new(VecDeque::from([first]), blocked)
    }

    fn new(immediate: VecDeque<PathBuf>, blocked: PathBuf) -> Arc<Self> {
        Arc::new(Self {
            immediate: Mutex::new(immediate),
            blocked,
            calls: Mutex::new(0),
            entered: Mutex::new(false),
            entered_cvar: Condvar::new(),
            release: Mutex::new(false),
            release_cvar: Condvar::new(),
        })
    }

    fn wait_entered(&self) {
        let mut entered = self.entered.lock().expect("entered lock");
        while !*entered {
            entered = self.entered_cvar.wait(entered).expect("entered wait");
        }
    }

    fn release(&self) {
        let mut release = self.release.lock().expect("release lock");
        *release = true;
        self.release_cvar.notify_all();
    }

    fn calls(&self) -> usize {
        *self.calls.lock().expect("call count")
    }
}

impl FolderPicker for ConcurrentPicker {
    fn pick_folder(&self) -> Result<Option<PathBuf>, RootFault> {
        {
            let mut calls = self
                .calls
                .lock()
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
            *calls = calls.saturating_add(1);
        }
        if let Some(path) = self
            .immediate
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?
            .pop_front()
        {
            return Ok(Some(path));
        }
        {
            let mut entered = self
                .entered
                .lock()
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
            *entered = true;
            self.entered_cvar.notify_all();
        }
        let mut release = self
            .release
            .lock()
            .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        while !*release {
            release = self
                .release_cvar
                .wait(release)
                .map_err(|_| RootFault::new("ROOT_NATIVE_PICKER_UNAVAILABLE"))?;
        }
        Ok(Some(self.blocked.clone()))
    }
}

struct TestDirectories(Vec<PathBuf>);

impl TestDirectories {
    fn new(names: &[&str]) -> Self {
        let base = std::env::temp_dir().join(format!(
            "prologue-item13-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|value| value.as_nanos())
                .unwrap_or(0)
        ));
        let directories = names.iter().map(|name| base.join(name)).collect::<Vec<_>>();
        for directory in &directories {
            fs::create_dir_all(directory).expect("test directory");
        }
        Self(directories)
    }
}

impl Drop for TestDirectories {
    fn drop(&mut self) {
        if let Some(parent) = self.0.first().and_then(|value| value.parent()) {
            let _ = fs::remove_dir_all(parent);
        }
    }
}

fn authority(runtime: &str) -> RootAuthority {
    RootAuthority {
        owner_digest: "sha256:item13-owner".to_owned(),
        runtime_instance_id: runtime.to_owned(),
    }
}

fn state(
    outcomes: Vec<Result<Option<PathBuf>, RootFault>>,
    authority: &RootAuthority,
) -> AuthorizedRootState {
    let value = AuthorizedRootState::with_picker(Arc::new(ScriptedPicker {
        outcomes: Mutex::new(outcomes.into()),
    }));
    value
        .register_authority(authority)
        .expect("register authority");
    value
}

fn request(key: &str, purpose: &str, capabilities: Value) -> Value {
    json!({ "schemaVersion": 1, "purpose": purpose, "capabilities": capabilities, "idempotencyKey": key })
}

fn selected_ref(outcome: &Value) -> Value {
    outcome
        .pointer("/grant/rootRef")
        .expect("selected root ref")
        .clone()
}

fn revision(reference: &Value) -> u64 {
    reference
        .get("revision")
        .and_then(Value::as_u64)
        .expect("revision")
}

fn assert_fixture_case(
    id: &str,
    outcome: &str,
    code: Option<&str>,
    counts: (usize, usize),
    revision: Option<u64>,
    id_relation: &str,
) {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json"
    ))
    .expect("fixture JSON");
    let expected = fixture["cases"]
        .as_array()
        .expect("cases")
        .iter()
        .find(|row| row["id"] == id)
        .unwrap_or_else(|| panic!("missing fixture case {id}"))["expected"]
        .clone();
    assert_eq!(
        json!({
            "outcome": outcome,
            "code": code,
            "chooserCalls": counts.0,
            "stateRows": counts.1,
            "revision": revision,
            "idRelation": id_relation,
        }),
        expected,
        "fixture case {id}",
    );
}

fn fixture_is_closed_and_every_expected_field_and_mutant_is_consumed() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../../packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json"
    ))
    .expect("fixture JSON");
    assert_eq!(fixture.get("schemaVersion"), Some(&json!(1)));
    assert_eq!(
        fixture.get("fixtureId"),
        Some(&json!("item-13-authorized-root-lifecycle/1"))
    );
    let cases = fixture
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases");
    assert_eq!(cases.len(), 14);
    for row in cases {
        let object = row.as_object().expect("case row");
        assert_eq!(object.len(), 2);
        assert!(object.contains_key("id"));
        let expected = object
            .get("expected")
            .and_then(Value::as_object)
            .expect("expected");
        assert_eq!(expected.len(), 6);
        for key in [
            "outcome",
            "code",
            "chooserCalls",
            "stateRows",
            "revision",
            "idRelation",
        ] {
            assert!(expected.contains_key(key), "missing {key}");
        }
        assert!(expected["outcome"].is_string());
        assert!(expected["code"].is_null() || expected["code"].is_string());
        assert!(expected["chooserCalls"].is_u64());
        assert!(expected["stateRows"].is_u64());
        assert!(expected["revision"].is_null() || expected["revision"].is_u64());
        assert!(expected["idRelation"].is_string());
    }
    assert_eq!(
        fixture["mutants"],
        json!([
            "MUT-ROOT-DEFAULT-WRITE",
            "MUT-CANCEL-CREATES-ROW",
            "MUT-REPLAY-OPENS-PICKER",
            "MUT-REAUTH-REUSES-OLD-REVISION",
            "MUT-RESTART-RESTORES-PATH",
            "MUT-ERROR-LEAKS-PATH"
        ])
    );
}

fn request_cancel_replay_conflict_and_closed_tuple_are_process_local() {
    let directories = TestDirectories::new(&["read-context", "workspace"]);
    let owner = authority("runtime:item13-a");
    let roots = state(vec![Ok(Some(directories.0[0].clone())), Ok(None)], &owner);
    let input = request("request-1", "read-context", json!(["read"]));
    let selected = roots.request(&owner, &input).expect("selected");
    assert_eq!(selected["kind"], "selected");
    assert_eq!(selected.pointer("/grant/rootRef/revision"), Some(&json!(1)));
    assert_eq!(
        selected.pointer("/grant/capabilities"),
        Some(&json!(["read"]))
    );
    assert_ne!(
        selected.pointer("/grant/capabilities"),
        Some(&json!(["read", "write"]))
    );
    assert_eq!(
        selected.pointer("/grant/safeDisplayName"),
        Some(&json!("read-context"))
    );
    assert!(
        !selected.to_string().contains(
            directories.0[0]
                .parent()
                .unwrap()
                .to_string_lossy()
                .as_ref()
        )
    );
    assert_fixture_case(
        "request-read-context",
        "selected",
        None,
        roots.counts().expect("counts"),
        Some(1),
        "new",
    );
    let replayed = roots.request(&owner, &input).expect("replay");
    assert_eq!(replayed, selected);
    assert_eq!(
        replayed.pointer("/grant/capabilities"),
        Some(&json!(["read"]))
    );
    let inspected = roots
        .inspect(
            &owner,
            &json!({ "schemaVersion": 1, "rootRef": selected_ref(&selected) }),
        )
        .expect("inspect selected grant");
    assert_eq!(
        inspected.pointer("/grant/capabilities"),
        Some(&json!(["read"]))
    );
    assert_eq!(roots.counts().expect("counts"), (1, 1));
    assert_fixture_case(
        "request-replay",
        "selected",
        None,
        roots.counts().expect("counts"),
        Some(1),
        "same",
    );
    let changed = request("request-1", "agent-workspace", json!(["read", "write"]));
    assert_eq!(
        roots.request(&owner, &changed).expect_err("conflict").code,
        "ROOT_IDEMPOTENCY_CONFLICT"
    );
    assert_eq!(roots.counts().expect("unchanged"), (1, 1));
    assert_fixture_case(
        "request-idempotency-conflict",
        "error",
        Some("ROOT_IDEMPOTENCY_CONFLICT"),
        roots.counts().expect("counts"),
        Some(1),
        "same",
    );

    let workspace = state(vec![Ok(Some(directories.0[1].clone()))], &owner);
    let workspace_outcome = workspace
        .request(
            &owner,
            &request("workspace", "agent-workspace", json!(["read", "write"])),
        )
        .expect("workspace grant");
    assert_eq!(
        workspace_outcome.pointer("/grant/capabilities"),
        Some(&json!(["read", "write"]))
    );
    assert_fixture_case(
        "request-workspace-write",
        workspace_outcome["kind"].as_str().expect("kind"),
        None,
        workspace.counts().expect("counts"),
        Some(revision(&selected_ref(&workspace_outcome))),
        "new",
    );

    let invalid = state(vec![Ok(Some(directories.0[1].clone()))], &owner);
    let invalid_error = invalid
        .request(
            &owner,
            &request("bad", "read-context", json!(["read", "write"])),
        )
        .expect_err("invalid");
    assert_eq!(invalid_error.code, "ROOT_INPUT_INVALID");
    assert_fixture_case(
        "invalid-capability-tuple",
        "error",
        Some(invalid_error.code),
        invalid.counts().expect("counts"),
        None,
        "none",
    );

    let cancelled_state = state(vec![Ok(None)], &owner);
    let cancelled = cancelled_state
        .request(
            &owner,
            &request("cancel-1", "agent-workspace", json!(["read"])),
        )
        .expect("cancelled");
    assert_eq!(cancelled, json!({ "kind": "cancelled" }));
    assert_fixture_case(
        "cancel-zero-row",
        "cancelled",
        None,
        cancelled_state.counts().expect("counts"),
        None,
        "none",
    );
    assert_eq!(
        cancelled_state
            .request(
                &owner,
                &request("cancel-1", "agent-workspace", json!(["read"]))
            )
            .expect("cancel replay"),
        cancelled
    );
    assert_eq!(
        cancelled_state.counts().expect("cancel replay count"),
        (1, 0)
    );

    let protocol_state = state(vec![Ok(Some(directories.0[1].clone()))], &owner);
    let protocol_error = protocol_state
        .request(
            &owner,
            &json!({
                "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"],
                "idempotencyKey": "proxy", "path": "/Users/secret/path"
            }),
        )
        .expect_err("extra path rejected");
    assert_eq!(protocol_error.code, "ROOT_INPUT_INVALID");
    assert!(!format!("{protocol_error:?}").contains("/Users/secret/path"));
    assert!(!format!("{protocol_error:?}").contains("secret"));
    assert_fixture_case(
        "protocol-proxy-redaction",
        "error",
        Some(protocol_error.code),
        protocol_state.counts().expect("counts"),
        None,
        "none",
    );
}

fn inspect_reauthorize_cancel_revoke_and_revision_rules_are_linearized() {
    let directories = TestDirectories::new(&["old", "new"]);
    let owner = authority("runtime:item13-b");
    let roots = state(
        vec![
            Ok(Some(directories.0[0].clone())),
            Ok(None),
            Ok(Some(directories.0[1].clone())),
        ],
        &owner,
    );
    let first = roots
        .request(&owner, &request("request", "read-context", json!(["read"])))
        .expect("first");
    let first_ref = selected_ref(&first);
    assert_eq!(
        roots
            .inspect(&owner, &json!({ "schemaVersion": 1, "rootRef": first_ref }))
            .expect("active")["kind"],
        "active"
    );
    assert_fixture_case(
        "inspect-active",
        "active",
        None,
        roots.counts().expect("counts"),
        Some(1),
        "same",
    );
    let cancelled = roots
        .reauthorize(
            &owner,
            &json!({
                "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"], "idempotencyKey": "reauth-cancel",
                "rootRef": first_ref, "expectedRevision": 1
            }),
        )
        .expect("reauth cancel");
    assert_eq!(cancelled["kind"], "cancelled");
    assert_eq!(
        roots
            .inspect(&owner, &json!({ "schemaVersion": 1, "rootRef": first_ref }))
            .expect("still active")
            .pointer("/grant/rootRef/revision"),
        Some(&json!(1))
    );
    assert_fixture_case(
        "reauthorize-cancel-preserves-old",
        "cancelled",
        None,
        roots.counts().expect("counts"),
        Some(1),
        "same",
    );

    let selected_roots = state(
        vec![
            Ok(Some(directories.0[0].clone())),
            Ok(Some(directories.0[1].clone())),
        ],
        &owner,
    );
    let selected_first = selected_roots
        .request(
            &owner,
            &request("selected-first", "read-context", json!(["read"])),
        )
        .expect("selected first");
    let selected_first_ref = selected_ref(&selected_first);
    let second = selected_roots
        .reauthorize(
            &owner,
            &json!({
                "schemaVersion": 1, "purpose": "agent-workspace", "capabilities": ["read", "write"], "idempotencyKey": "reauth-selected",
                "rootRef": selected_first_ref, "expectedRevision": 1
            }),
        )
        .expect("reauth selected");
    let second_ref = selected_ref(&second);
    assert_eq!(second_ref["id"], selected_first_ref["id"]);
    assert_eq!(revision(&second_ref), 2);
    assert_ne!(revision(&second_ref), 1);
    assert_fixture_case(
        "reauthorize-same-process",
        "selected",
        None,
        selected_roots.counts().expect("counts"),
        Some(2),
        "same",
    );
    assert_eq!(
        selected_roots
            .inspect(
                &owner,
                &json!({ "schemaVersion": 1, "rootRef": selected_first_ref })
            )
            .expect_err("stale")
            .code,
        "ROOT_REVISION_CONFLICT"
    );

    let revoke_roots = state(vec![Ok(Some(directories.0[0].clone()))], &owner);
    let revoke_grant = revoke_roots
        .request(
            &owner,
            &request("revoke-first", "read-context", json!(["read"])),
        )
        .expect("revoke grant");
    let revoke_ref = selected_ref(&revoke_grant);
    let revoke_input = json!({ "schemaVersion": 1, "rootRef": revoke_ref, "expectedRevision": 1, "idempotencyKey": "revoke" });
    let receipt = revoke_roots.revoke(&owner, &revoke_input).expect("revoke");
    assert_eq!(receipt["state"], "revoked");
    assert_fixture_case(
        "revoke-invalidates-old",
        "revoked",
        None,
        revoke_roots.counts().expect("counts"),
        Some(1),
        "same",
    );
    assert_eq!(
        revoke_roots.revoke(&owner, &revoke_input).expect("replay"),
        receipt
    );
    assert_eq!(revoke_roots.counts().expect("revoke replay"), (1, 1));
    assert_fixture_case(
        "revoke-replay",
        "revoked",
        None,
        revoke_roots.counts().expect("counts"),
        Some(1),
        "same",
    );
    let snapshot = revoke_roots
        .inspect(
            &owner,
            &json!({ "schemaVersion": 1, "rootRef": revoke_ref }),
        )
        .expect("revoked snapshot");
    assert_eq!(snapshot["reason"], "revoked");
    assert_eq!(
        revoke_roots
            .reauthorize(
                &owner,
                &json!({
                    "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"],
                    "idempotencyKey": "reauth-revoked", "rootRef": revoke_ref, "expectedRevision": 1
                })
            )
            .expect_err("revoked cannot reauthorize in place")
            .code,
        "ROOT_GRANT_REVOKED"
    );
}

fn restart_discards_path_and_reauthorize_mints_new_id_revision_one() {
    let directories = TestDirectories::new(&["old", "after-restart"]);
    let old_authority = authority("runtime:item13-old");
    let old = state(vec![Ok(Some(directories.0[0].clone()))], &old_authority);
    let old_ref = selected_ref(
        &old.request(
            &old_authority,
            &request("old", "read-context", json!(["read"])),
        )
        .expect("old grant"),
    );
    let old_path = directories.0[0].to_string_lossy().into_owned();

    let new_authority = authority("runtime:item13-new");
    let restarted = state(vec![Ok(Some(directories.0[1].clone()))], &new_authority);
    let required = restarted
        .inspect(
            &new_authority,
            &json!({ "schemaVersion": 1, "rootRef": old_ref }),
        )
        .expect("unknown after restart");
    assert_eq!(required["reason"], "host-restarted-or-unknown");
    assert_ne!(required["kind"], "active");
    assert!(!required.to_string().contains(&old_path));
    assert_eq!(restarted.counts().expect("empty"), (0, 0));
    assert_fixture_case(
        "restart-inspect-requires-reauth",
        "reauthorization-required",
        None,
        restarted.counts().expect("counts"),
        Some(1),
        "old",
    );
    let new_grant = restarted
        .reauthorize(
            &new_authority,
            &json!({
                "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"], "idempotencyKey": "reauth-new",
                "rootRef": old_ref, "expectedRevision": 1
            }),
        )
        .expect("reauth after restart");
    let new_ref = selected_ref(&new_grant);
    assert_ne!(new_ref["id"], old_ref["id"]);
    assert_eq!(revision(&new_ref), 1);
    assert!(!new_grant.to_string().contains(&old_path));
    assert_eq!(restarted.counts().expect("new row"), (1, 1));
    assert_fixture_case(
        "restart-reauth-new-id-rev1",
        "selected",
        None,
        restarted.counts().expect("counts"),
        Some(1),
        "different",
    );
}

fn named_mutants_are_killed_by_behavior() {
    let directories = TestDirectories::new(&["read-context", "after-restart"]);
    let owner = authority("runtime:item13-mutants");

    let default_write = state(vec![Ok(Some(directories.0[0].clone()))], &owner);
    let granted = default_write
        .request(
            &owner,
            &request("mut-default", "read-context", json!(["read"])),
        )
        .expect("read-context grant");
    assert_eq!(
        granted.pointer("/grant/capabilities"),
        Some(&json!(["read"])),
        "MUT-ROOT-DEFAULT-WRITE"
    );
    assert_ne!(
        granted.pointer("/grant/capabilities"),
        Some(&json!(["read", "write"])),
        "MUT-ROOT-DEFAULT-WRITE"
    );

    let cancel = state(vec![Ok(None)], &owner);
    let cancelled = cancel
        .request(
            &owner,
            &request("mut-cancel", "read-context", json!(["read"])),
        )
        .expect("cancel");
    assert_eq!(cancelled, json!({ "kind": "cancelled" }));
    assert_eq!(
        cancel.counts().expect("cancel rows"),
        (1, 0),
        "MUT-CANCEL-CREATES-ROW"
    );

    let replay = state(vec![Ok(Some(directories.0[0].clone()))], &owner);
    let first = request("mut-replay", "read-context", json!(["read"]));
    let _ = replay.request(&owner, &first).expect("first");
    let _ = replay.request(&owner, &first).expect("replay");
    assert_eq!(
        replay.counts().expect("replay picker"),
        (1, 1),
        "MUT-REPLAY-OPENS-PICKER"
    );

    let reauth = state(
        vec![
            Ok(Some(directories.0[0].clone())),
            Ok(Some(directories.0[1].clone())),
        ],
        &owner,
    );
    let original = reauth
        .request(
            &owner,
            &request("mut-reauth", "read-context", json!(["read"])),
        )
        .expect("original");
    let original_ref = selected_ref(&original);
    let next = reauth
        .reauthorize(
            &owner,
            &json!({
                "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"],
                "idempotencyKey": "mut-reauth-2", "rootRef": original_ref, "expectedRevision": 1
            }),
        )
        .expect("reauth");
    assert_eq!(
        revision(&selected_ref(&next)),
        2,
        "MUT-REAUTH-REUSES-OLD-REVISION"
    );
    assert_ne!(
        revision(&selected_ref(&next)),
        1,
        "MUT-REAUTH-REUSES-OLD-REVISION"
    );

    let old = state(vec![Ok(Some(directories.0[0].clone()))], &owner);
    let old_ref = selected_ref(
        &old.request(
            &owner,
            &request("mut-restart", "read-context", json!(["read"])),
        )
        .expect("old"),
    );
    let old_path = directories.0[0].to_string_lossy().into_owned();
    let restarted = state(vec![Ok(Some(directories.0[1].clone()))], &owner);
    let after_restart = restarted
        .inspect(&owner, &json!({ "schemaVersion": 1, "rootRef": old_ref }))
        .expect("restart inspect");
    assert_eq!(
        after_restart["kind"], "reauthorization-required",
        "MUT-RESTART-RESTORES-PATH"
    );
    assert_ne!(after_restart["kind"], "active", "MUT-RESTART-RESTORES-PATH");
    assert!(
        !after_restart.to_string().contains(&old_path),
        "MUT-RESTART-RESTORES-PATH"
    );

    let leak = state(vec![Ok(Some(directories.0[0].clone()))], &owner);
    let leaked = leak
        .request(
            &owner,
            &json!({
                "schemaVersion": 1, "purpose": "read-context", "capabilities": ["read"],
                "idempotencyKey": "mut-leak", "path": "/Users/secret/path"
            }),
        )
        .expect_err("closed extra path");
    assert_eq!(leaked.code, "ROOT_INPUT_INVALID", "MUT-ERROR-LEAKS-PATH");
    assert!(
        !format!("{leaked:?}").contains("/Users/secret/path"),
        "MUT-ERROR-LEAKS-PATH"
    );
    assert!(
        !format!("{leaked:?}").contains("secret"),
        "MUT-ERROR-LEAKS-PATH"
    );
    assert_eq!(leak.counts().expect("leak counts"), (0, 0));
}

fn concurrent_same_key_request_opens_chooser_once() {
    let directories = TestDirectories::new(&["shared"]);
    let owner = authority("runtime:item13-concurrent-request");
    let picker = ConcurrentPicker::request_seam(directories.0[0].clone());
    let roots = AuthorizedRootState::with_picker(picker.clone());
    roots.register_authority(&owner).expect("authority");
    let input = request("concurrent-request", "read-context", json!(["read"]));

    thread::scope(|scope| {
        let first = scope.spawn(|| roots.request(&owner, &input));
        picker.wait_entered();
        let second = scope.spawn(|| roots.request(&owner, &input));
        roots
            .wait_for_chooser_pending(1)
            .expect("second request waits on chooser");
        picker.release();
        let first_outcome = first.join().expect("first thread").expect("first request");
        let second_outcome = second
            .join()
            .expect("second thread")
            .expect("second request");
        assert_eq!(first_outcome, second_outcome);
        assert_eq!(first_outcome["kind"], "selected");
        assert_eq!(picker.calls(), 1);
        assert_eq!(roots.counts().expect("counts"), (1, 1));
    });
}

fn concurrent_same_key_reauthorize_opens_chooser_once() {
    let directories = TestDirectories::new(&["old", "new"]);
    let owner = authority("runtime:item13-concurrent-reauth");
    let picker =
        ConcurrentPicker::reauthorize_seam(directories.0[0].clone(), directories.0[1].clone());
    let roots = AuthorizedRootState::with_picker(picker.clone());
    roots.register_authority(&owner).expect("authority");
    let seed = roots
        .request(&owner, &request("seed", "read-context", json!(["read"])))
        .expect("seed");
    let seed_ref = selected_ref(&seed);
    let reauth = json!({
        "schemaVersion": 1,
        "purpose": "read-context",
        "capabilities": ["read"],
        "idempotencyKey": "concurrent-reauth",
        "rootRef": seed_ref,
        "expectedRevision": 1
    });

    thread::scope(|scope| {
        let first = scope.spawn(|| roots.reauthorize(&owner, &reauth));
        picker.wait_entered();
        let second = scope.spawn(|| roots.reauthorize(&owner, &reauth));
        roots
            .wait_for_chooser_pending(1)
            .expect("second reauthorize waits on chooser");
        picker.release();
        let first_outcome = first.join().expect("first thread").expect("first reauth");
        let second_outcome = second
            .join()
            .expect("second thread")
            .expect("second reauth");
        assert_eq!(first_outcome, second_outcome);
        assert_eq!(revision(&selected_ref(&first_outcome)), 2);
        assert_eq!(picker.calls(), 2);
        assert_eq!(roots.counts().expect("counts"), (2, 1));
    });
}

fn real_macos_root_picker_smoke() {
    assert_eq!(
        std::env::var("PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE").as_deref(),
        Ok("1"),
        "official smoke gate must set PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1"
    );
    assert_eq!(std::env::consts::OS, "macos");
    let owner = authority("runtime:item13-real-picker");
    let roots = AuthorizedRootState::production();
    roots.register_authority(&owner).expect("authority");
    eprintln!("Select one non-root folder in the macOS picker.");
    let selected = roots
        .request(
            &owner,
            &request("real-selected", "read-context", json!(["read"])),
        )
        .expect("picker selected");
    assert_eq!(selected["kind"], "selected");
    assert_eq!(selected.pointer("/grant/rootRef/revision"), Some(&json!(1)));
    assert!(selected.get("path").is_none());
    assert!(selected.pointer("/grant/path").is_none());
    eprintln!("Cancel the second macOS picker.");
    let cancelled = roots
        .request(
            &owner,
            &request("real-cancel", "read-context", json!(["read"])),
        )
        .expect("picker cancel");
    assert_eq!(cancelled, json!({ "kind": "cancelled" }));
    assert_eq!(roots.counts().expect("one row"), (2, 1));
    let selected_text = selected.to_string();
    let cancelled_text = cancelled.to_string();
    assert!(!selected_text.contains("/Users"));
    assert!(!selected_text.contains("/Volumes"));
    assert!(!cancelled_text.contains("/Users"));
    assert!(!cancelled_text.contains("/Volumes"));
}

fn argv_has_exact(token: &str) -> bool {
    std::env::args().any(|argument| argument == token)
}

fn main() {
    // rfd 0.17.2 pick_folder is a sync AppKit call and must run on process main.
    // Cargo libtest workers are not the main thread; this harness=false binary is.
    // --ignored is a smoke-conjunction token, not a libtest ignore flag.
    let wants_smoke_filter = argv_has_exact("real_macos_root_picker_smoke");
    let wants_ignored = argv_has_exact("--ignored");
    let opted_in = std::env::var("PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE").as_deref() == Ok("1");

    if wants_smoke_filter || wants_ignored {
        if !(wants_smoke_filter && wants_ignored && opted_in) {
            eprintln!(
                "fail closed: real picker smoke requires exact argv token real_macos_root_picker_smoke, --ignored, and PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1"
            );
            std::process::exit(1);
        }
        real_macos_root_picker_smoke();
        return;
    }

    fixture_is_closed_and_every_expected_field_and_mutant_is_consumed();
    request_cancel_replay_conflict_and_closed_tuple_are_process_local();
    inspect_reauthorize_cancel_revoke_and_revision_rules_are_linearized();
    restart_discards_path_and_reauthorize_mints_new_id_revision_one();
    named_mutants_are_killed_by_behavior();
    concurrent_same_key_request_opens_chooser_once();
    concurrent_same_key_reauthorize_opens_chooser_once();
}
