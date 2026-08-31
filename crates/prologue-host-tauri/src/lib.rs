//! Closed Tauri Host boundary. Every command below has an explicit typed
//! decoder and delegates durable facts to `prologue-storage`; there is no
//! generic business-command dispatcher or application-owned storage fallback.

mod authorization_grant;
mod authorized_root;
mod checkpoint;
#[allow(dead_code)]
mod checkpoint_capture;
mod clock;
mod dispatch_fence;
#[path = "command.rs"]
mod execute_program;
mod file_write;
mod files;
mod handshake;
mod item04_result_resource;
mod item04_session;
mod model_network;
mod network_address;
#[allow(dead_code)]
mod patch_lease_capture;
#[allow(dead_code)]
mod patch_lock;
#[allow(dead_code)]
mod patch_preflight;
#[allow(dead_code)]
mod patch_proposal;
#[allow(dead_code)]
mod patch_scan;
#[allow(dead_code)]
mod patch_swap;
#[allow(dead_code)]
mod patch_write_path;
mod permission_snapshot_relation;
mod planted_resolver;
mod policy_receipt;
pub(crate) mod resource_key_authority;
mod root_guard;
mod route_profile;
mod sandbox;
mod secret_scan;
mod secure_content;
#[allow(dead_code)]
mod staged_patch;

#[cfg(test)]
use std::path::PathBuf;
use std::{fs, sync::Mutex};

use base64::{
    Engine as _,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
};
use getrandom::fill;
use prologue_host_contract::{
    WIRE_SCHEMA_VERSION, decode_canonical_base64, parse_canonical_u64, sha256_digest, success,
    typed_error,
};
use prologue_storage::{
    SqliteStore, StorageError,
    atomic::{
        self, AtomicCommit, AtomicCommitInspection, AtomicCommitRecoveryInspection, AtomicLease,
        AtomicTargetFact,
    },
    atomic_batch::{
        self, AtomicBatchCommit, AtomicBatchCommitItem, AtomicBatchCommitResult,
        AtomicBatchInspect, AtomicBatchInspection, AtomicBatchInspectionItem,
    },
    journal::{self, JournalAppend, JournalAppendIdentity, JournalAppendInspection, JournalLease},
    lease::{self, LeaseClock},
    schema::{self, SchemaApply, SchemaApplyInspection, SchemaApplyRecoveryInspection},
    secure_content::{
        self as secure_store, SecureAuthorize, SecureCreate, SecureDestroyInspection,
        SecureDestroyRecoveryInspection, SecurePublish, SecurePublishRecovery,
        SecurePublishRecoveryInspection, SecureStage, SecureStageInspection, SecureStageRecovery,
        SecureStageRecoveryInspection,
    },
    sqlite::MutationClock,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tauri::{Manager, State, Webview, ipc::Channel};
use zeroize::Zeroize;

use self::{
    authorization_grant::AuthorizationGrantState,
    authorized_root::{AuthorizedRootState, RootAuthority, RootFault},
    checkpoint::CheckpointSnapshotState,
    clock::HostClock,
    dispatch_fence::DispatchFenceState,
    handshake::HandshakeState,
    model_network::ModelNetworkState,
    patch_proposal::PatchProposalState,
    policy_receipt::PolicyReceiptState,
    sandbox::SandboxLeaseState,
    secret_scan::SecretScanDecisionState,
    secure_content::{
        KeychainVault, aad_digest, content_digest, owner_digest, provision_fingerprint,
        provision_material, publish_input_fingerprint, publish_receipt_digest, secure_reference,
        stage_input_fingerprint, stage_receipt_digest, write_material,
    },
};

pub(crate) struct HostState {
    pub(crate) clock: HostClock,
    handshakes: Mutex<HandshakeState>,
    vault: KeychainVault,
    pub(crate) store: SqliteStore,
    pub(crate) roots: AuthorizedRootState,
    pub(crate) policy_receipts: PolicyReceiptState,
    pub(crate) dispatch_fences: DispatchFenceState,
    pub(crate) authorization_grants: AuthorizationGrantState,
    pub(crate) sandbox: SandboxLeaseState,
    pub(crate) checkpoints: CheckpointSnapshotState,
    pub(crate) secret_scans: SecretScanDecisionState,
    pub(crate) proposals: PatchProposalState,
    pub(crate) model_network: ModelNetworkState,
    pub(crate) files: files::FileReadState,
}

impl HostState {
    fn production<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<Self, ()> {
        let directory = app.path().app_data_dir().map_err(|_| ())?;
        fs::create_dir_all(&directory).map_err(|_| ())?;
        let database = directory.join("prologue-host-v1.sqlite3");
        Ok(Self {
            clock: HostClock::new()?,
            handshakes: Mutex::new(HandshakeState::new()?),
            vault: KeychainVault::production(),
            store: SqliteStore::open(&database).map_err(|_| ())?,
            roots: AuthorizedRootState::production(),
            policy_receipts: PolicyReceiptState::new(),
            dispatch_fences: DispatchFenceState::new(),
            authorization_grants: AuthorizationGrantState::new(),
            sandbox: SandboxLeaseState::new(),
            checkpoints: CheckpointSnapshotState::new(),
            secret_scans: SecretScanDecisionState::new(),
            proposals: PatchProposalState::new(),
            model_network: ModelNetworkState::new(),
            files: files::FileReadState::new(),
        })
    }

    #[cfg(test)]
    #[allow(dead_code)]
    fn in_memory(vault: KeychainVault) -> Result<Self, ()> {
        Self::with_store(vault, SqliteStore::open_in_memory().map_err(|_| ())?)
    }

    #[cfg(test)]
    fn with_store(vault: KeychainVault, store: SqliteStore) -> Result<Self, ()> {
        Ok(Self {
            clock: HostClock::new()?,
            handshakes: Mutex::new(HandshakeState::new()?),
            vault,
            store,
            roots: AuthorizedRootState::production(),
            policy_receipts: PolicyReceiptState::new(),
            dispatch_fences: DispatchFenceState::new(),
            authorization_grants: AuthorizationGrantState::new(),
            sandbox: SandboxLeaseState::new(),
            checkpoints: CheckpointSnapshotState::new(),
            secret_scans: SecretScanDecisionState::new(),
            proposals: PatchProposalState::new(),
            model_network: ModelNetworkState::new(),
            files: files::FileReadState::new(),
        })
    }

    fn owner_subject(&self) -> Result<String, WireFault> {
        self.vault
            .owner_subject()
            .map_err(|_| WireFault::new("RUNTIME_IDENTITY_REJECTED"))
    }
}

#[derive(Clone, Copy)]
pub(crate) struct WireFault {
    pub(crate) code: &'static str,
    pub(crate) current_revision: Option<u32>,
}

impl WireFault {
    pub(crate) const fn new(code: &'static str) -> Self {
        Self {
            code,
            current_revision: None,
        }
    }
    pub(crate) const fn revision(current_revision: u32) -> Self {
        Self {
            code: "REVISION_CONFLICT",
            current_revision: Some(current_revision),
        }
    }
}

#[derive(Clone)]
pub(crate) struct Owner {
    app_id: String,
    owner_subject_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AtomicCursor {
    owner_digest: String,
    kind: String,
    query_fingerprint: String,
    codec_id: String,
    codec_version: u32,
    snapshot_digest: String,
    offset: usize,
}

fn build_plugin<R, F>(setup: F) -> tauri::plugin::TauriPlugin<R>
where
    R: tauri::Runtime,
    F: FnOnce(&tauri::AppHandle<R>) -> Result<HostState, ()> + Send + 'static,
{
    tauri::plugin::Builder::new(prologue_host_contract::PLUGIN_IDENTIFIER)
        .setup(move |app, _api| {
            let state =
                setup(app).map_err(|_| std::io::Error::other("prologue host state unavailable"))?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            handshake_v1,
            clock_sample_v1,
            atomic_batch_v1,
            atomic_commit_v1,
            atomic_get_v1,
            atomic_list_v1,
            authorization_grant_inspect_v1,
            authorization_grant_issue_v1,
            authorization_grant_revoke_v1,
            journal_append_v1,
            journal_read_v1,
            lease_acquire_v1,
            lease_release_v1,
            lease_renew_v1,
            root_inspect_v1,
            root_reauthorize_v1,
            root_request_v1,
            root_revoke_v1,
            secure_authorize_use_v1,
            secure_begin_stage_v1,
            secure_destroy_v1,
            secure_inspect_stage_v1,
            secure_list_unpublished_v1,
            secure_provision_key_scope_v1,
            secure_publish_v1,
            secure_write_v1,
            schema_apply_v1,
            schema_inspect_v1,
            policy_receipt_inspect_v1,
            policy_receipt_issue_v1,
            policy_receipt_revoke_v1,
            permission_rule_set_reference_inspect_v1,
            permission_rule_set_tombstone_v1,
            permission_snapshot_get_v1,
            permission_snapshot_publish_v1,
            file_list_v1,
            file_find_v1,
            file_grep_v1,
            file_read_text_v1,
            file_prepare_patch_v1,
            file_commit_patch_v1,
            execute_program_v1,
            cancel_program_v1,
            dispatch_fence_inspect_v1,
            dispatch_fence_issue_v1,
            dispatch_fence_revoke_v1,
            host_sandbox_apply_v1,
            host_sandbox_assert_v1,
            host_sandbox_capabilities_v1,
            host_sandbox_revoke_v1,
            item04_session_get_v1,
            item04_session_commit_v1,
            item04_result_resource_capabilities_v1,
            item04_result_resource_inspect_write_v1,
            item04_result_resource_begin_stage_v1,
            item04_result_resource_append_chunk_v1,
            item04_result_resource_finalize_index_v1,
            item04_result_resource_publish_v1,
            item04_result_resource_get_published_v1,
            item04_result_resource_get_control_v1,
            item04_result_resource_list_published_v1,
            item04_result_resource_read_chunk_v1,
            model_network_cancel_v1,
            model_network_execute_v1,
            model_network_inspect_v1,
            model_network_prepare_v1,
        ])
        .build()
}

/// Installs the closed protocol-v1 command set. The production store is
/// rooted at Tauri's existing app-data path; test-only construction below is
/// deliberately unavailable from this library's public surface.
pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    build_plugin(HostState::production)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_owner_digest(app_id: &str, owner_subject_id: &str) -> String {
    owner_digest(app_id, owner_subject_id)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_content_aad_bytes(
    owner_digest: &str,
    reference: &str,
    revision: u32,
    aad: &str,
) -> Vec<u8> {
    secure_content::content_aad_bytes(owner_digest, reference, revision, aad)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_wrapped_key_aad_bytes(
    owner_digest: &str,
    reference: &str,
    revision: u32,
    aad: &str,
) -> Vec<u8> {
    secure_content::wrapped_key_aad_bytes(owner_digest, reference, revision, aad)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn init_for_test<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    build_plugin(|_| {
        HostState::in_memory(KeychainVault::isolated(
            "com.prologue.test.item02.synthetic".to_owned(),
        ))
    })
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn init_item04_result_resource_for_test<R: tauri::Runtime>(
    database: PathBuf,
    keychain_service: String,
    real_keychain: bool,
) -> tauri::plugin::TauriPlugin<R> {
    build_plugin(move |_| {
        let vault = if real_keychain {
            resource_key_authority::production_isolated_vault(keychain_service)
        } else {
            resource_key_authority::shared_synthetic_vault(keychain_service)
        };
        HostState::with_store(vault, SqliteStore::open(&database).map_err(|_| ())?)
    })
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_delete_item04_result_resource_kek<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    owner_digest: &str,
) -> Result<(), ()> {
    resource_key_authority::delete_test_owner_kek(&app.state::<HostState>().vault, owner_digest)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_item04_result_resource_kek_absent<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    owner_digest: &str,
) -> bool {
    resource_key_authority::owner_kek_absent(&app.state::<HostState>().vault, owner_digest)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_delete_item04_attestation<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<(), ()> {
    app.state::<HostState>()
        .vault
        .delete_test_record("attestation-key")
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_item04_identity_records_absent<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> bool {
    let vault = &app.state::<HostState>().vault;
    vault.test_record_absent("owner-subject") && vault.test_record_absent("attestation-key")
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_delete_item04_owner_subject<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<(), ()> {
    app.state::<HostState>()
        .vault
        .delete_test_record("owner-subject")
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_synthetic_key_effect_count<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> usize {
    app.state::<HostState>().vault.synthetic_key_effect_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_policy_receipt_row_count<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> usize {
    app.state::<HostState>().policy_receipts.row_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_policy_receipt_mint_count<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> u64 {
    app.state::<HostState>().policy_receipts.mint_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_file_io_ops<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> u64 {
    app.state::<HostState>().files.io_ops()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_restart_file_cursors<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    app.state::<HostState>().files.restart();
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_checkpoint_row_count<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> usize {
    app.state::<HostState>().checkpoints.row_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_restart_checkpoints<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    app.state::<HostState>().checkpoints.restart();
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_secret_scan_row_count<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> usize {
    app.state::<HostState>().secret_scans.row_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_restart_secret_scans<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    app.state::<HostState>().secret_scans.restart();
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_lookup_checkpoint_ready<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    transport_id: &str,
    checkpoint_id: &str,
) -> Result<(), &'static str> {
    let state = app.state::<HostState>();
    let authority = state
        .checkpoints
        .authority_for(transport_id)
        .map_err(|error| error.code)?;
    file_write::lookup_checkpoint_ready(&state, &authority, checkpoint_id, 1)
        .map_err(|error| error.code)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_lookup_secret_scan_allow<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    transport_id: &str,
    decision_id: &str,
    revision: u32,
    now_ms: u64,
    content_fingerprint: &str,
    target_fingerprint: &str,
    ruleset_fingerprint: &str,
) -> Result<(), &'static str> {
    let state = app.state::<HostState>();
    let authority = state
        .secret_scans
        .authority_for(transport_id)
        .map_err(|error| error.code)?;
    file_write::lookup_secret_scan_allow(
        &state,
        &authority,
        decision_id,
        revision,
        now_ms,
        content_fingerprint,
        target_fingerprint,
        ruleset_fingerprint,
    )
    .map_err(|error| error.code)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_plant_consumed_grant<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    transport_id: &str,
    input_hash: &str,
) -> Result<String, &'static str> {
    let state = app.state::<HostState>();
    let issued = authorization_grant::handle(
        &state.authorization_grants,
        &state.store,
        transport_id,
        &json!({
            "schemaVersion": 1,
            "sessionRef": { "kind": "session", "id": "session-1", "revision": 1 },
            "operationRef": { "kind": "operation", "id": "op-1", "revision": 1 },
            "effectRef": { "kind": "effect", "id": "effect-1", "revision": 1 },
            "effectClass": "mutating_local",
            "capability": { "kind": "path", "operation": "write" },
            "implementationRef": { "kind": "tool", "id": "write-file", "revision": 1 },
            "inputHash": input_hash,
            "permissionSnapshotHash": input_hash,
            "pendingIssuanceRef": { "kind": "pending", "id": "pending-1", "revision": 1 },
            "respondedPendingRevision": 1,
            "expiresAt": "2099-01-01T00:00:00.000Z",
            "idempotencyKey": "grant-write-1"
        }),
        "issue",
    )
    .map_err(|error| error.code)?;
    let grant_id = issued
        .pointer("/ref/id")
        .and_then(Value::as_str)
        .ok_or("GRANT_PROTOCOL_INVALID")?
        .to_owned();
    let authority = state
        .authorization_grants
        .authority_for(transport_id)
        .map_err(|error| error.code)?;
    let now = state
        .clock
        .sample()
        .map_err(|_| "CLOCK_UNSAFE")?
        .wall_time_ms;
    authorization_grant::consume_nonce(
        &state.store,
        &authority,
        &grant_id,
        1,
        "effect-1",
        1,
        input_hash,
        now,
    )
    .map_err(|error| error.code)?;
    Ok(grant_id)
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_proposal_row_count<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> usize {
    app.state::<HostState>().proposals.row_count()
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_restart_proposals<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    app.state::<HostState>().proposals.restart();
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_insert_workspace_grant<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    owner_digest: &str,
    runtime_instance_id: &str,
    root_id: &str,
    revision: u32,
    canonical_root: std::path::PathBuf,
) {
    let authority = authorized_root::RootAuthority {
        owner_digest: owner_digest.to_owned(),
        runtime_instance_id: runtime_instance_id.to_owned(),
    };
    app.state::<HostState>()
        .roots
        .insert_grant_for_test(&authority, root_id, revision, canonical_root, "Files")
        .expect("insert grant");
}

#[cfg(test)]
#[allow(dead_code)]
pub(crate) fn test_relation_row_counts<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    owner_digest: &str,
) -> (u64, u64, u64, u64, u64) {
    prologue_storage::permission_relation::count_relation_rows(
        &app.state::<HostState>().store,
        owner_digest,
    )
    .unwrap_or((0, 0, 0, 0, 0))
}

#[tauri::command]
fn handshake_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION {
        return err(WireFault::new("HOST_RESPONSE_INVALID"));
    }
    let outcome = (|| {
        handshake::validate_input(&payload).map_err(WireFault::new)?;
        let owner = state.owner_subject()?;
        let mut handshakes = state
            .handshakes
            .lock()
            .map_err(|_| WireFault::new("HOST_TRANSPORT_UNAVAILABLE"))?;
        let response = handshakes
            .handshake(&payload, &owner, &state.vault)
            .map_err(WireFault::new)?;
        let app_id = payload
            .pointer("/request/app/appId")
            .and_then(Value::as_str)
            .ok_or(WireFault::new("HOST_RESPONSE_INVALID"))?;
        let runtime_instance_id = response
            .pointer("/identityProof/runtimeInstanceId")
            .and_then(Value::as_str)
            .ok_or(WireFault::new("HOST_RESPONSE_INVALID"))?;
        let attested_owner = owner_digest(app_id, &owner);
        state
            .roots
            .bind_transport(
                webview.label(),
                &RootAuthority {
                    owner_digest: attested_owner.clone(),
                    runtime_instance_id: runtime_instance_id.to_owned(),
                },
            )
            .map_err(root_fault)?;
        let host_epoch = handshakes.host_instance_id.clone();
        state.policy_receipts.bind_transport(
            webview.label(),
            policy_receipt::ReceiptAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.dispatch_fences.bind_transport(
            webview.label(),
            dispatch_fence::FenceAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.authorization_grants.bind_transport(
            webview.label(),
            authorization_grant::GrantAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.sandbox.bind_transport(
            webview.label(),
            sandbox::SandboxAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.checkpoints.bind_transport(
            webview.label(),
            checkpoint::CheckpointAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.secret_scans.bind_transport(
            webview.label(),
            secret_scan::SecretScanAuthority {
                owner_digest: attested_owner.clone(),
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch.clone(),
            },
        );
        state.model_network.bind_transport(
            webview.label(),
            model_network::NetworkAuthority {
                owner_digest: attested_owner,
                runtime_instance: runtime_instance_id.to_owned(),
                host_instance_epoch: host_epoch,
            },
        );
        Ok(response)
    })();
    envelope(outcome)
}

#[tauri::command]
fn clock_sample_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION || !empty_object(&payload) {
        return err(WireFault::new("HOST_RESPONSE_INVALID"));
    }
    envelope(
        state
            .clock
            .sample()
            .map(|reading| serde_json::to_value(reading).unwrap_or(Value::Null))
            .map_err(|_| WireFault::new("CLOCK_UNSAFE")),
    )
}

#[tauri::command]
fn atomic_commit_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_atomic_commit(&state, &payload))
}

#[tauri::command]
fn atomic_batch_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_atomic_batch(&state, &payload))
}

#[tauri::command]
fn atomic_get_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_atomic_get(&state, &payload))
}

#[tauri::command]
fn atomic_list_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_atomic_list(&state, &payload))
}

#[tauri::command]
fn journal_append_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_journal_append(&state, &payload))
}

#[tauri::command]
fn journal_read_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_journal_read(&state, &payload))
}

#[tauri::command]
fn lease_acquire_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_lease_acquire(&state, &payload))
}

#[tauri::command]
fn lease_release_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_lease_release(&state, &payload))
}

#[tauri::command]
fn lease_renew_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_lease_renew(&state, &payload))
}

#[tauri::command]
fn secure_provision_key_scope_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(schema_version, handle_secure_provision(&state, &payload))
}

#[tauri::command]
fn secure_write_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_secure_write(&state, &payload))
}

#[tauri::command]
fn secure_authorize_use_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(schema_version, handle_secure_authorize(&state, &payload))
}

#[tauri::command]
fn secure_destroy_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_secure_destroy(&state, &payload))
}

#[tauri::command]
fn secure_begin_stage_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_secure_begin_stage(&state, &payload))
}

#[tauri::command]
fn secure_inspect_stage_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_secure_inspect_stage(&state, &payload),
    )
}

#[tauri::command]
fn secure_list_unpublished_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_secure_list_unpublished(&state, &payload),
    )
}

#[tauri::command]
fn secure_publish_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_secure_publish(&state, &payload))
}

#[tauri::command]
fn schema_apply_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_schema_apply(&state, &payload))
}

#[tauri::command]
fn schema_inspect_v1(state: State<'_, HostState>, schema_version: u8, payload: Value) -> Value {
    command(schema_version, handle_schema_inspect(&state, &payload))
}

#[tauri::command]
fn root_inspect_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_root(&state, webview.label(), &payload, "inspect"),
    )
}

#[tauri::command]
fn root_reauthorize_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_root(&state, webview.label(), &payload, "reauthorize"),
    )
}

#[tauri::command]
fn root_request_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_root(&state, webview.label(), &payload, "request"),
    )
}

#[tauri::command]
fn root_revoke_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_root(&state, webview.label(), &payload, "revoke"),
    )
}

#[tauri::command]
fn policy_receipt_inspect_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION {
        return err(WireFault::new("HOST_RESPONSE_INVALID"));
    }
    envelope(handle_policy_receipt(
        &state,
        webview.label(),
        &payload,
        "inspect",
    ))
}

#[tauri::command]
fn policy_receipt_issue_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION {
        return err(WireFault::new("HOST_RESPONSE_INVALID"));
    }
    envelope(handle_policy_receipt(
        &state,
        webview.label(),
        &payload,
        "issue",
    ))
}

#[tauri::command]
fn policy_receipt_revoke_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION {
        return err(WireFault::new("HOST_RESPONSE_INVALID"));
    }
    envelope(handle_policy_receipt(
        &state,
        webview.label(),
        &payload,
        "revoke",
    ))
}

#[tauri::command]
fn permission_rule_set_reference_inspect_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        permission_snapshot_relation::handle_inspect(&state, &payload),
    )
}

#[tauri::command]
fn permission_rule_set_tombstone_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        permission_snapshot_relation::handle_tombstone(&state, &payload),
    )
}

#[tauri::command]
fn permission_snapshot_get_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        permission_snapshot_relation::handle_get(&state, &payload),
    )
}

#[tauri::command]
fn permission_snapshot_publish_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        permission_snapshot_relation::handle_publish(&state, &payload),
    )
}

#[tauri::command]
fn file_list_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        files::handle(&state, webview.label(), &payload, "list"),
    )
}

#[tauri::command]
fn file_find_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        files::handle(&state, webview.label(), &payload, "find"),
    )
}

#[tauri::command]
fn file_grep_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        files::handle(&state, webview.label(), &payload, "grep"),
    )
}

#[tauri::command]
fn file_read_text_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        files::handle(&state, webview.label(), &payload, "readText"),
    )
}

#[tauri::command]
fn file_prepare_patch_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        file_write::handle(&state, webview.label(), &payload, "prepare"),
    )
}

#[tauri::command]
fn file_commit_patch_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        file_write::handle(&state, webview.label(), &payload, "commit"),
    )
}

#[tauri::command]
fn execute_program_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        execute_program::handle(&state, webview.label(), &payload, "execute"),
    )
}

#[tauri::command]
fn cancel_program_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        execute_program::handle(&state, webview.label(), &payload, "cancel"),
    )
}

#[tauri::command]
fn dispatch_fence_inspect_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_dispatch_fence(&state, webview.label(), &payload, "inspect"),
    )
}

#[tauri::command]
fn dispatch_fence_issue_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_dispatch_fence(&state, webview.label(), &payload, "issue"),
    )
}

#[tauri::command]
fn dispatch_fence_revoke_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_dispatch_fence(&state, webview.label(), &payload, "revoke"),
    )
}

#[tauri::command]
fn authorization_grant_inspect_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_authorization_grant(&state, webview.label(), &payload, "inspect"),
    )
}

#[tauri::command]
fn authorization_grant_issue_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_authorization_grant(&state, webview.label(), &payload, "issue"),
    )
}

#[tauri::command]
fn authorization_grant_revoke_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_authorization_grant(&state, webview.label(), &payload, "revoke"),
    )
}

#[tauri::command]
fn host_sandbox_apply_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_sandbox(&state, webview.label(), &payload, "apply"),
    )
}

#[tauri::command]
fn host_sandbox_assert_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_sandbox(&state, webview.label(), &payload, "assert"),
    )
}

#[tauri::command]
fn host_sandbox_capabilities_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_sandbox(&state, webview.label(), &payload, "capabilities"),
    )
}

#[tauri::command]
fn host_sandbox_revoke_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_sandbox(&state, webview.label(), &payload, "revoke"),
    )
}

#[tauri::command]
fn item04_session_get_v1(schema_version: u8, payload: Value) -> Value {
    command(schema_version, item04_session::handle(&payload))
}

#[tauri::command]
fn item04_session_commit_v1(schema_version: u8, payload: Value) -> Value {
    command(schema_version, item04_session::handle(&payload))
}

#[tauri::command]
fn item04_result_resource_capabilities_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::capabilities(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_inspect_write_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::inspect_write(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_begin_stage_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::begin_stage(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_append_chunk_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::append_chunk(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_finalize_index_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::finalize_index(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_publish_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::publish(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_get_published_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::get_published(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_get_control_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::get_control(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_list_published_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::list_published(&state, &payload),
    )
}
#[tauri::command]
fn item04_result_resource_read_chunk_v1(
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        item04_result_resource::read_chunk(&state, &payload),
    )
}

#[tauri::command]
fn model_network_cancel_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_model_network(&state, webview.label(), &payload, "cancel", None),
    )
}

#[tauri::command]
fn model_network_execute_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
    frames: Channel<Value>,
) -> Value {
    command(
        schema_version,
        handle_model_network(&state, webview.label(), &payload, "execute", Some(&frames)),
    )
}

#[tauri::command]
fn model_network_inspect_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_model_network(&state, webview.label(), &payload, "inspect", None),
    )
}

#[tauri::command]
fn model_network_prepare_v1<R: tauri::Runtime>(
    webview: Webview<R>,
    state: State<'_, HostState>,
    schema_version: u8,
    payload: Value,
) -> Value {
    command(
        schema_version,
        handle_model_network(&state, webview.label(), &payload, "prepare", None),
    )
}

fn command(schema_version: u8, outcome: Result<Value, WireFault>) -> Value {
    if schema_version != WIRE_SCHEMA_VERSION {
        err(WireFault::new("HOST_RESPONSE_INVALID"))
    } else {
        envelope(outcome)
    }
}

fn envelope(outcome: Result<Value, WireFault>) -> Value {
    outcome.map_or_else(err, ok)
}

fn ok(value: Value) -> Value {
    serde_json::to_value(success(value))
        .unwrap_or_else(|_| err(WireFault::new("HOST_RESPONSE_INVALID")))
}

fn policy(code: &str) -> (&'static str, &'static str) {
    match code {
        "RUNTIME_OPTIONS_INVALID" => ("never", "fix_input"),
        "RUNTIME_IDENTITY_REJECTED" => ("never", "reopen_runtime"),
        "HOST_PROTOCOL_INCOMPATIBLE" | "HOST_MANIFEST_INVALID" => ("never", "upgrade_host"),
        "HOST_CAPABILITY_MISSING" | "HOST_COMMAND_MISSING" | "SECURE_CONTENT_UNAVAILABLE" => {
            ("after_capability_change", "upgrade_host")
        }
        "HOST_TRANSPORT_UNAVAILABLE"
        | "HOST_RESPONSE_INVALID"
        | "STORAGE_UNAVAILABLE"
        | "CLOCK_UNSAFE" => ("after_restart", "reopen_runtime"),
        "NOT_FOUND" | "REVISION_CONFLICT" | "SEQUENCE_CONFLICT" | "LEASE_LOST"
        | "KEY_NOT_FOUND" => ("never", "retry_with_current_state"),
        "CURSOR_INVALID" | "IDEMPOTENCY_CONFLICT" | "AAD_MISMATCH" => ("never", "fix_input"),
        "LEASE_HELD" => ("same_input", "retry_with_current_state"),
        "STORAGE_CORRUPT" | "MIGRATION_STEP_FAILED" => ("never", "manual_storage_repair"),
        "SCHEMA_NEWER_THAN_RUNTIME" | "SCHEMA_PATH_UNAVAILABLE" => ("never", "upgrade_runtime"),
        "MIGRATION_LEASE_LOST" => ("never", "retry_with_current_state"),
        "PURGE_UNCERTAIN" => ("never", "reconcile_purge"),
        "ROOT_INPUT_INVALID" => ("never", "fix_input"),
        "ROOT_NATIVE_PICKER_UNAVAILABLE" => ("same_input", "retry_picker"),
        "ROOT_SELECTION_DENIED" => ("same_input", "select_another_root"),
        "ROOT_GRANT_REQUIRED" | "ROOT_GRANT_REVOKED" => ("same_input", "reauthorize"),
        "ROOT_REVISION_CONFLICT" => ("never", "inspect_root"),
        "ROOT_IDEMPOTENCY_CONFLICT" => ("never", "fix_input"),
        "ROOT_PROTOCOL_INVALID" => ("after_restart", "reopen_runtime"),
        "POLICY_RECEIPT_INPUT_INVALID" | "POLICY_RECEIPT_IDEMPOTENCY_CONFLICT" => {
            ("never", "fix_input")
        }
        "POLICY_RECEIPT_NOT_FOUND" | "POLICY_RECEIPT_REVOKED" => ("never", "re_evaluate"),
        "POLICY_RECEIPT_EXPIRED" => ("same_input", "re_evaluate"),
        "POLICY_RECEIPT_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "POLICY_RECEIPT_UNAVAILABLE" | "POLICY_RECEIPT_PROTOCOL_INVALID" => {
            ("after_restart", "reopen_runtime")
        }
        "FENCE_INPUT_INVALID"
        | "FENCE_NOT_FOUND"
        | "FENCE_REVOKED"
        | "FENCE_MISMATCH"
        | "FENCE_IDEMPOTENCY_CONFLICT" => ("never", "fix_input"),
        "FENCE_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "FENCE_UNAVAILABLE" | "FENCE_PROTOCOL_INVALID" => ("after_restart", "reopen_runtime"),
        "GRANT_INPUT_INVALID"
        | "GRANT_NOT_FOUND"
        | "GRANT_REVOKED"
        | "GRANT_MISMATCH"
        | "GRANT_EXPIRED"
        | "GRANT_NONCE_CONSUMED"
        | "GRANT_IDEMPOTENCY_CONFLICT" => ("never", "fix_input"),
        "GRANT_STALE" | "GRANT_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "GRANT_UNAVAILABLE" | "GRANT_PROTOCOL_INVALID" => ("after_restart", "reopen_runtime"),
        "SANDBOX_INPUT_INVALID"
        | "SANDBOX_LEASE_NOT_FOUND"
        | "SANDBOX_LEASE_EXPIRED"
        | "SANDBOX_LEASE_REVOKED"
        | "SANDBOX_ASSERT_MISMATCH"
        | "SANDBOX_IDEMPOTENCY_CONFLICT" => ("never", "fix_input"),
        "SANDBOX_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "SANDBOX_UNAVAILABLE" | "SANDBOX_PROTOCOL_INVALID" => ("after_restart", "reopen_runtime"),
        "MODEL_INPUT_INVALID"
        | "MODEL_NETWORK_IDEMPOTENCY_CONFLICT"
        | "MODEL_NETWORK_NOT_FOUND"
        | "MODEL_NETWORK_MISMATCH"
        | "MODEL_NETWORK_REVOKED" => ("never", "fix_input"),
        "MODEL_NETWORK_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "MODEL_NETWORK_UNAVAILABLE" => ("after_restart", "reopen_runtime"),
        "MODEL_NETWORK_SEND_CLOSED" | "MODEL_NETWORK_TIMEOUT" | "MODEL_NETWORK_CANCELLED" => {
            ("never", "fix_input")
        }
        "FILE_INPUT_INVALID" | "FILE_CURSOR_INVALID" => ("never", "fix_input"),
        "FILE_POLICY_DENIED"
        | "FILE_TOO_LARGE"
        | "PATH_OUTSIDE_ROOT"
        | "PATH_UNSUPPORTED_TYPE"
        | "PATCH_PROPOSAL_REVOKED"
        | "CHECKPOINT_REQUIRED"
        | "SECRET_SCAN_REQUIRED" => ("never", "none"),
        "PATH_STALE" | "PATCH_CONFLICT" => ("same_input", "resume"),
        "PATCH_INVALID"
        | "PATCH_PROPOSAL_NOT_FOUND"
        | "PATCH_IDEMPOTENCY_CONFLICT"
        | "PATCH_PROTOCOL_INVALID"
        | "PATCH_ASSERT_MISMATCH" => ("never", "fix_input"),
        "PATCH_UNAVAILABLE" => ("after_restart", "reopen_runtime"),
        "PATCH_AUTHORITY_INVALID" => ("never", "reopen_runtime"),
        "COMMAND_INTENT_INVALID" | "COMMAND_NOT_FOUND" | "COMMAND_PROTOCOL_INVALID" => {
            ("never", "fix_input")
        }
        "SECRET_INJECTION_UNSUPPORTED" | "COMMAND_DENIED" => ("never", "none"),
        "COMMAND_EXECUTION_UNAVAILABLE" => ("after_restart", "reopen_runtime"),
        _ => ("after_restart", "reopen_runtime"),
    }
}

fn err(fault: WireFault) -> Value {
    let (retry, recovery) = policy(fault.code);
    if let Some(current_revision) = fault.current_revision {
        json!({
            "schemaVersion": WIRE_SCHEMA_VERSION,
            "status": "error",
            "error": { "code": fault.code, "retry": retry, "recovery": recovery, "currentRevision": current_revision },
        })
    } else {
        serde_json::to_value(typed_error(fault.code, retry, recovery)).unwrap_or(Value::Null)
    }
}

pub(crate) fn storage_fault(error: StorageError) -> WireFault {
    match error {
        StorageError::RevisionConflict { current_revision } => {
            WireFault::revision(current_revision)
        }
        StorageError::OptionsInvalid => WireFault::new("RUNTIME_OPTIONS_INVALID"),
        StorageError::NotFound => WireFault::new("NOT_FOUND"),
        StorageError::CursorInvalid => WireFault::new("CURSOR_INVALID"),
        StorageError::IdempotencyConflict => WireFault::new("IDEMPOTENCY_CONFLICT"),
        StorageError::LeaseHeld => WireFault::new("LEASE_HELD"),
        StorageError::LeaseLost => WireFault::new("LEASE_LOST"),
        StorageError::ClockUnsafe => WireFault::new("CLOCK_UNSAFE"),
        StorageError::SequenceConflict => WireFault::new("SEQUENCE_CONFLICT"),
        StorageError::SchemaNewerThanRuntime => WireFault::new("SCHEMA_NEWER_THAN_RUNTIME"),
        StorageError::SchemaPathUnavailable => WireFault::new("SCHEMA_PATH_UNAVAILABLE"),
        StorageError::MigrationLeaseLost => WireFault::new("MIGRATION_LEASE_LOST"),
        StorageError::MigrationStepFailed => WireFault::new("MIGRATION_STEP_FAILED"),
        StorageError::KeyNotFound => WireFault::new("KEY_NOT_FOUND"),
        StorageError::PurgeUncertain => WireFault::new("PURGE_UNCERTAIN"),
        StorageError::SecureContentUnavailable => WireFault::new("SECURE_CONTENT_UNAVAILABLE"),
        StorageError::Corrupt => WireFault::new("STORAGE_CORRUPT"),
        StorageError::Unavailable => WireFault::new("STORAGE_UNAVAILABLE"),
        StorageError::ResourceInUse => WireFault::new("RESOURCE_IN_USE"),
        StorageError::ResourceExpired => WireFault::new("RESOURCE_EXPIRED"),
        StorageError::ReconciliationRequired => WireFault::new("RECONCILIATION_REQUIRED"),
    }
}

fn root_fault(fault: RootFault) -> WireFault {
    WireFault {
        code: fault.code,
        current_revision: fault.current_revision,
    }
}

fn receipt_fault(fault: policy_receipt::ReceiptFault) -> WireFault {
    WireFault::new(fault.code)
}

fn fence_fault(fault: dispatch_fence::FenceFault) -> WireFault {
    WireFault::new(fault.code)
}

fn grant_fault(fault: prologue_storage::authorization_grant::GrantFault) -> WireFault {
    WireFault::new(fault.code)
}

fn sandbox_fault(fault: sandbox::SandboxFault) -> WireFault {
    WireFault::new(fault.code)
}

fn network_fault(fault: model_network::NetworkFault) -> WireFault {
    WireFault::new(fault.code)
}

fn handle_model_network(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
    frames: Option<&Channel<Value>>,
) -> Result<Value, WireFault> {
    let now_ms = state
        .clock
        .sample()
        .map(|reading| reading.monotonic_ms)
        .map_err(|_| WireFault::new("CLOCK_UNSAFE"))?;
    if operation != "execute" {
        return model_network::handle(
            &state.model_network,
            &state.store,
            transport_id,
            payload,
            operation,
            now_ms,
        )
        .map_err(network_fault);
    }
    let _ = &state.vault;
    let assert_touch = |facts: model_network::TouchFacts<'_>| {
        assert_model_network_touch(state, transport_id, facts, now_ms)
    };
    let push = |value: Value| {
        if let Some(channel) = frames {
            channel
                .send(value)
                .map_err(|_| model_network::NetworkFault::new("MODEL_NETWORK_UNAVAILABLE"))?;
        }
        Ok(())
    };
    let env = model_network::TouchEnv {
        assert_touch: &assert_touch,
        push_frame: Some(&push),
    };
    model_network::handle_with_touch(
        &state.model_network,
        &state.store,
        transport_id,
        payload,
        operation,
        now_ms,
        Some(env),
    )
    .map_err(network_fault)
}

fn assert_model_network_touch(
    state: &HostState,
    transport_id: &str,
    facts: model_network::TouchFacts<'_>,
    now_ms: u64,
) -> Result<(), &'static str> {
    let sandbox_authority = state
        .sandbox
        .authority_for(transport_id)
        .map_err(|fault| fault.code)?;
    let mut reference = serde_json::Map::new();
    reference.insert("kind".to_owned(), Value::String("sandbox-lease".to_owned()));
    reference.insert(
        "id".to_owned(),
        Value::String(facts.sandbox_lease_id.to_owned()),
    );
    reference.insert("revision".to_owned(), Value::from(1));
    let mut inspect = serde_json::Map::new();
    inspect.insert("schemaVersion".to_owned(), Value::from(1));
    inspect.insert("ref".to_owned(), Value::Object(reference));
    let lease = state
        .sandbox
        .inspect(&sandbox_authority, &Value::Object(inspect), now_ms)
        .map_err(|fault| fault.code)?;
    let root_id = lease
        .pointer("/rootRef/id")
        .and_then(Value::as_str)
        .ok_or("SANDBOX_PROTOCOL_INVALID")?;
    let root_revision = lease
        .pointer("/rootRef/revision")
        .and_then(Value::as_u64)
        .ok_or("SANDBOX_PROTOCOL_INVALID")?;
    let mode = lease
        .get("mode")
        .and_then(Value::as_str)
        .ok_or("SANDBOX_PROTOCOL_INVALID")?;
    let digest = lease
        .get("expectedCapabilityDigest")
        .and_then(Value::as_str)
        .ok_or("SANDBOX_PROTOCOL_INVALID")?;
    state
        .sandbox
        .assert_active(
            &sandbox_authority,
            facts.sandbox_lease_id,
            root_id,
            root_revision as u32,
            mode,
            digest,
            now_ms,
        )
        .map_err(|fault| fault.code)?;
    let policy_authority = state
        .policy_receipts
        .authority_for(transport_id)
        .map_err(|fault| fault.code)?;
    state
        .policy_receipts
        .assert_active(
            &policy_authority,
            facts.policy_receipt_id,
            &policy_receipt::ReceiptCapability {
                kind: "network".to_owned(),
                operation: "connect".to_owned(),
            },
            facts.target_fingerprint,
            now_ms,
        )
        .map_err(|fault| fault.code)?;
    let fence_authority = state
        .dispatch_fences
        .authority_for(transport_id)
        .map_err(|fault| fault.code)?;
    let fence_hash = sha256_digest(
        format!(
            "prologue-model-network-execute-v1\0{}\0{}\0{}",
            facts.attempt_id, facts.attempt_revision, facts.dispatch_fingerprint
        )
        .as_bytes(),
    );
    state
        .dispatch_fences
        .assert_active(
            &fence_authority,
            facts.dispatch_fence_id,
            facts.effect_id,
            facts.effect_revision,
            &fence_hash,
        )
        .map_err(|fault| fault.code)?;
    Ok(())
}

fn handle_sandbox(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    let now_ms = state
        .clock
        .sample()
        .map(|reading| reading.monotonic_ms)
        .map_err(|_| sandbox::SandboxFault::new("CLOCK_UNSAFE"));
    sandbox::handle(&state.sandbox, transport_id, payload, operation, now_ms).map_err(sandbox_fault)
}

fn handle_dispatch_fence(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    let authority = state
        .dispatch_fences
        .authority_for(transport_id)
        .map_err(fence_fault)?;
    match operation {
        "issue" => state.dispatch_fences.issue(&authority, payload),
        "inspect" => state.dispatch_fences.inspect(&authority, payload),
        "revoke" => state.dispatch_fences.revoke(&authority, payload),
        _ => Err(dispatch_fence::FenceFault::new("FENCE_PROTOCOL_INVALID")),
    }
    .map_err(fence_fault)
}

fn handle_authorization_grant(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    authorization_grant::handle(
        &state.authorization_grants,
        &state.store,
        transport_id,
        payload,
        operation,
    )
    .map_err(grant_fault)
}

fn handle_policy_receipt(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    let authority = state
        .policy_receipts
        .authority_for(transport_id)
        .map_err(receipt_fault)?;
    let now_ms = state
        .clock
        .sample()
        .map_err(|_| WireFault::new("CLOCK_UNSAFE"))?
        .monotonic_ms;
    match operation {
        "issue" => state.policy_receipts.issue(&authority, payload, now_ms),
        "inspect" => state.policy_receipts.inspect(&authority, payload, now_ms),
        "revoke" => state.policy_receipts.revoke(&authority, payload, now_ms),
        _ => Err(policy_receipt::ReceiptFault {
            code: "POLICY_RECEIPT_PROTOCOL_INVALID",
        }),
    }
    .map_err(receipt_fault)
}

fn handle_root(
    state: &HostState,
    transport_id: &str,
    payload: &Value,
    operation: &'static str,
) -> Result<Value, WireFault> {
    let body = payload
        .as_object()
        .filter(|body| {
            body.len() == 2 && body.contains_key("authority") && body.contains_key("input")
        })
        .ok_or(WireFault::new("ROOT_INPUT_INVALID"))?;
    let authority_value = body
        .get("authority")
        .and_then(Value::as_object)
        .filter(|authority| {
            authority.len() == 2
                && authority.contains_key("owner")
                && authority.contains_key("runtimeInstanceId")
        })
        .ok_or(WireFault::new("ROOT_INPUT_INVALID"))?;
    let owner = parse_owner(authority_value.get("owner"))
        .map_err(|_| WireFault::new("ROOT_INPUT_INVALID"))?;
    let runtime_instance_id = text(authority_value.get("runtimeInstanceId"))
        .map_err(|_| WireFault::new("ROOT_INPUT_INVALID"))?;
    let presented_authority = RootAuthority {
        owner_digest: attested_owner(state, &owner)
            .map_err(|_| WireFault::new("ROOT_GRANT_REQUIRED"))?,
        runtime_instance_id: runtime_instance_id.to_owned(),
    };
    let authority = state
        .roots
        .authority_for_transport(transport_id)
        .map_err(root_fault)?;
    if presented_authority != authority {
        return Err(WireFault::new("ROOT_GRANT_REQUIRED"));
    }
    let input = body
        .get("input")
        .ok_or(WireFault::new("ROOT_INPUT_INVALID"))?;
    match operation {
        "inspect" => state.roots.inspect(&authority, input),
        "reauthorize" => state.roots.reauthorize(&authority, input),
        "request" => state.roots.request(&authority, input),
        "revoke" => state.roots.revoke(&authority, input),
        _ => Err(RootFault::new("ROOT_PROTOCOL_INVALID")),
    }
    .map_err(root_fault)
}

pub(crate) fn exact<'a>(
    value: &'a Value,
    keys: &[&str],
) -> Result<&'a Map<String, Value>, WireFault> {
    let object = value
        .as_object()
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if object.len() != keys.len()
        || keys.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !keys.contains(&key.as_str()))
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(object)
}

fn exact_allowed<'a>(
    value: &'a Value,
    required: &[&str],
    allowed: &[&str],
) -> Result<&'a Map<String, Value>, WireFault> {
    let object = value
        .as_object()
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if required.iter().any(|key| !object.contains_key(*key))
        || object.keys().any(|key| !allowed.contains(&key.as_str()))
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(object)
}

fn empty_object(value: &Value) -> bool {
    value.as_object().is_some_and(Map::is_empty)
}

pub(crate) fn text<'a>(value: Option<&'a Value>) -> Result<&'a str, WireFault> {
    let value = value
        .and_then(Value::as_str)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if value.is_empty() || value.len() > 4_096 {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(value)
}

pub(crate) fn u32_number(value: Option<&Value>) -> Result<u32, WireFault> {
    value
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok())
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))
}

fn u64_number(value: Option<&Value>) -> Result<u64, WireFault> {
    value
        .and_then(Value::as_u64)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))
}

fn u64_decimal(value: Option<&Value>) -> Result<u64, WireFault> {
    parse_canonical_u64(value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?)
        .map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))
}

pub(crate) fn bytes(value: Option<&Value>, maximum: usize) -> Result<Vec<u8>, WireFault> {
    decode_canonical_base64(
        value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        maximum,
    )
    .map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))
}

pub(crate) fn parse_owner(value: Option<&Value>) -> Result<Owner, WireFault> {
    let value = value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let object = exact(value, &["appId", "ownerSubjectId"])?;
    Ok(Owner {
        app_id: text(object.get("appId"))?.to_owned(),
        owner_subject_id: text(object.get("ownerSubjectId"))?.to_owned(),
    })
}

pub(crate) fn attested_owner(state: &HostState, owner: &Owner) -> Result<String, WireFault> {
    let expected_owner = state.owner_subject()?;
    let handshakes = state
        .handshakes
        .lock()
        .map_err(|_| WireFault::new("HOST_TRANSPORT_UNAVAILABLE"))?;
    if !handshakes.app_is_attested(&owner.app_id, &owner.owner_subject_id, &expected_owner) {
        return Err(WireFault::new("RUNTIME_IDENTITY_REJECTED"));
    }
    Ok(owner_digest(&owner.app_id, &owner.owner_subject_id))
}

fn recovery_owner_digest(state: &HostState, owner: &Owner) -> Result<String, WireFault> {
    if !valid_owner_shape(owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let handshakes = state
        .handshakes
        .lock()
        .map_err(|_| WireFault::new("HOST_TRANSPORT_UNAVAILABLE"))?;
    if !handshakes.app_is_attested(
        &owner.app_id,
        &owner.owner_subject_id,
        &owner.owner_subject_id,
    ) {
        return Err(WireFault::new("RUNTIME_IDENTITY_REJECTED"));
    }
    Ok(owner_digest(&owner.app_id, &owner.owner_subject_id))
}

fn parse_clock_shape(value: Option<&Value>) -> Result<MutationClock<'_>, WireFault> {
    let value = value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let object = exact(value, &["wallTimeMs", "monotonicMs", "clockFingerprint"])?;
    let fingerprint = text(object.get("clockFingerprint"))?;
    Ok(MutationClock {
        wall_time_ms: u64_number(object.get("wallTimeMs"))?,
        monotonic_ms: u64_number(object.get("monotonicMs"))?,
        fingerprint,
    })
}

fn authorize_clock(state: &HostState, clock: MutationClock<'_>) -> Result<(), WireFault> {
    if !state.clock.matches_fingerprint(clock.fingerprint) {
        return Err(WireFault::new("CLOCK_UNSAFE"));
    }
    Ok(())
}

pub(crate) fn parse_clock<'a>(
    state: &HostState,
    value: Option<&'a Value>,
) -> Result<MutationClock<'a>, WireFault> {
    let clock = parse_clock_shape(value)?;
    authorize_clock(state, clock)?;
    Ok(clock)
}

fn parse_ref(value: Option<&Value>) -> Result<(String, u32), WireFault> {
    let value = value.ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let object = exact(value, &["kind", "id", "revision"])?;
    if text(object.get("kind"))? != "secure-content" {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok((
        text(object.get("id"))?.to_owned(),
        u32_number(object.get("revision"))?,
    ))
}

fn string_array(value: Option<&Value>) -> Result<Vec<String>, WireFault> {
    let values = value
        .and_then(Value::as_array)
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let mut output = Vec::with_capacity(values.len());
    let mut seen = std::collections::BTreeSet::new();
    for entry in values {
        let step_id = text(Some(entry))?.to_owned();
        if !seen.insert(step_id.clone()) {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
        output.push(step_id);
    }
    Ok(output)
}

fn canonical_sha256(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

fn valid_aad(value: &str) -> bool {
    (1..=1_024).contains(&value.len()) && !value.chars().any(char::is_control)
}

fn safe_reference(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'/' | b'-')
        })
}

fn atomic_kind(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=128).contains(&bytes.len())
        && (bytes[0].is_ascii_lowercase() || bytes[0].is_ascii_digit())
        && (bytes[bytes.len() - 1].is_ascii_lowercase() || bytes[bytes.len() - 1].is_ascii_digit())
        && bytes.windows(2).all(|pair| {
            !(matches!(pair[0], b'.' | b'_' | b':' | b'-')
                && matches!(pair[1], b'.' | b'_' | b':' | b'-'))
        })
        && bytes.iter().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
}

fn valid_owner_shape(owner: &Owner) -> bool {
    atomic_kind(&owner.app_id) && safe_reference(&owner.owner_subject_id)
}

fn bounded_revision(value: Option<&Value>, allow_zero: bool) -> Result<u32, WireFault> {
    let value = u32_number(value)?;
    if value > 2_147_483_647 || (!allow_zero && value == 0) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    Ok(value)
}

fn atomic_caller_fingerprint(
    owner_digest: &str,
    kind: &str,
    id: &str,
    expected_revision: u32,
    codec_id: &str,
    codec_version: u32,
    value_digest: Option<&str>,
    lease_key: Option<&str>,
    lease_fence: Option<u64>,
) -> Result<String, WireFault> {
    let quoted = |value: &str| {
        serde_json::to_string(value).map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))
    };
    let value_digest = value_digest
        .map(quoted)
        .transpose()?
        .unwrap_or_else(|| "null".to_owned());
    let lease_key = lease_key
        .map(quoted)
        .transpose()?
        .unwrap_or_else(|| "null".to_owned());
    let lease_fence = lease_fence
        .map(|value| quoted(&value.to_string()))
        .transpose()?
        .unwrap_or_else(|| "null".to_owned());
    let frame = format!(
        "{{\"ownerDigest\":{},\"kind\":{},\"id\":{},\"expectedRevision\":{},\"codecId\":{},\"codecVersion\":{},\"valueDigest\":{},\"leaseKey\":{},\"leaseFence\":{}}}",
        quoted(owner_digest)?,
        quoted(kind)?,
        quoted(id)?,
        expected_revision,
        quoted(codec_id)?,
        codec_version,
        value_digest,
        lease_key,
        lease_fence,
    );
    Ok(sha256_digest(
        format!("prologue-atomic-commit-v1\0{frame}").as_bytes(),
    ))
}

fn fingerprint(prefix: &str, input: Value) -> String {
    sha256_digest(
        format!(
            "{prefix}\0{}",
            serde_json::to_string(&input).unwrap_or_default()
        )
        .as_bytes(),
    )
}

fn atomic_server_fingerprint(
    owner_digest: &str,
    kind: &str,
    id: &str,
    expected_revision: u32,
    value_digest: Option<&str>,
    codec_id: &str,
    codec_version: u32,
    lease_key: Option<&str>,
    lease_fence: Option<u64>,
) -> String {
    fingerprint(
        "prologue-atomic-commit-v1",
        json!({
            "ownerDigest": owner_digest,
            "kind": kind,
            "id": id,
            "expectedRevision": expected_revision,
            "valueDigest": value_digest,
            "codecId": codec_id,
            "codecVersion": codec_version,
            "leaseKey": lease_key,
            "leaseFence": lease_fence,
        }),
    )
}

fn schema_apply_server_fingerprint(
    owner_digest: &str,
    namespace: &str,
    current_version: u32,
    target_version: u32,
    step_ids: &[String],
) -> String {
    fingerprint(
        "prologue-schema-apply-v1",
        json!({
            "ownerDigest": owner_digest,
            "namespace": namespace,
            "currentVersion": current_version,
            "targetVersion": target_version,
            "stepIds": step_ids,
        }),
    )
}

fn secure_destroy_server_fingerprint(
    owner_digest: &str,
    ref_id: &str,
    expected_revision: u32,
) -> String {
    fingerprint(
        "prologue-secure-destroy-v1",
        json!({
            "ownerDigest": owner_digest,
            "refId": ref_id,
            "expectedRevision": expected_revision,
        }),
    )
}

fn snapshot_cursor(cursor: &AtomicCursor) -> Result<String, WireFault> {
    let bytes = serde_json::to_vec(cursor).map_err(|_| WireFault::new("CURSOR_INVALID"))?;
    Ok(STANDARD.encode(bytes))
}

fn parse_cursor(value: &str) -> Result<AtomicCursor, WireFault> {
    let bytes = decode_canonical_base64(&Value::String(value.to_owned()), 4_096)
        .map_err(|_| WireFault::new("CURSOR_INVALID"))?;
    serde_json::from_slice(&bytes).map_err(|_| WireFault::new("CURSOR_INVALID"))
}

#[derive(Debug)]
struct DecodedAtomicBatchCommitItem {
    id: String,
    expected_revision: u32,
    value: Vec<u8>,
    input_fingerprint: String,
    value_digest: String,
}

#[derive(Debug)]
struct DecodedAtomicBatchInspectItem {
    id: String,
    expected_revision: u32,
    value_digest: String,
    input_fingerprint: String,
}

fn atomic_batch_caller_fingerprint<'a>(
    owner_digest: &str,
    kind: &str,
    codec_id: &str,
    codec_version: u32,
    items: impl IntoIterator<Item = (&'a str, u32, &'a str, &'a str)>,
) -> Result<String, WireFault> {
    let quoted = |value: &str| {
        serde_json::to_string(value).map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))
    };
    let items = items.into_iter().collect::<Vec<_>>();
    if !(1..=100).contains(&items.len()) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let mut encoded_items = String::from("[");
    for (index, (id, expected_revision, value_digest, input_fingerprint)) in
        items.iter().enumerate()
    {
        if index > 0 {
            encoded_items.push(',');
        }
        encoded_items.push_str(&format!(
            "{{\"id\":{},\"expectedRevision\":{},\"valueDigest\":{},\"inputFingerprint\":{}}}",
            quoted(id)?,
            expected_revision,
            quoted(value_digest)?,
            quoted(input_fingerprint)?,
        ));
    }
    encoded_items.push(']');
    let frame = format!(
        "{{\"ownerDigest\":{},\"kind\":{},\"codecId\":{},\"codecVersion\":{},\"itemCount\":{},\"items\":{}}}",
        quoted(owner_digest)?,
        quoted(kind)?,
        quoted(codec_id)?,
        codec_version,
        items.len(),
        encoded_items,
    );
    Ok(sha256_digest(
        format!("prologue-atomic-batch-commit-v1\0{frame}").as_bytes(),
    ))
}

fn atomic_batch_receipt_value(receipt: atomic_batch::AtomicBatchReceipt) -> Value {
    json!({
        "schemaVersion": receipt.schema_version,
        "inputFingerprint": receipt.input_fingerprint,
        "items": receipt.items.into_iter().map(|item| json!({
            "ref": {
                "kind": item.r#ref.kind,
                "id": item.r#ref.id,
                "revision": item.r#ref.revision,
            },
            "previousRevision": item.previous_revision,
            "revision": item.revision,
            "inputFingerprint": item.input_fingerprint,
            "valueDigest": item.value_digest,
        })).collect::<Vec<_>>(),
    })
}

fn atomic_batch_target_fact_value(fact: AtomicTargetFact) -> Value {
    match fact {
        AtomicTargetFact::Absent => json!({ "kind": "absent" }),
        AtomicTargetFact::Live {
            revision,
            codec_id,
            codec_version,
            value_digest,
        } => json!({
            "kind": "live",
            "revision": revision,
            "codecId": codec_id,
            "codecVersion": codec_version,
            "valueDigest": value_digest,
        }),
        AtomicTargetFact::Tombstone {
            revision,
            codec_id,
            codec_version,
        } => json!({
            "kind": "tombstone",
            "revision": revision,
            "codecId": codec_id,
            "codecVersion": codec_version,
        }),
    }
}

fn handle_atomic_batch(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let header = exact_allowed(
        payload,
        &["mode"],
        &[
            "mode",
            "owner",
            "kind",
            "codecId",
            "codecVersion",
            "items",
            "idempotencyKey",
            "inputFingerprint",
            "clock",
        ],
    )?;
    let mode = text(header.get("mode"))?;
    let body = match mode {
        "commit" => exact(
            payload,
            &[
                "mode",
                "owner",
                "kind",
                "codecId",
                "codecVersion",
                "items",
                "idempotencyKey",
                "inputFingerprint",
                "clock",
            ],
        )?,
        "inspect" => exact(
            payload,
            &[
                "mode",
                "owner",
                "kind",
                "codecId",
                "codecVersion",
                "items",
                "idempotencyKey",
                "inputFingerprint",
            ],
        )?,
        _ => return Err(WireFault::new("RUNTIME_OPTIONS_INVALID")),
    };
    let owner = parse_owner(body.get("owner"))?;
    if !valid_owner_shape(&owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let kind = text(body.get("kind"))?;
    if !atomic_kind(kind) || atomic::is_reserved_kind(kind) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_id = text(body.get("codecId"))?;
    if !atomic_kind(codec_id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_version = bounded_revision(body.get("codecVersion"), false)?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let input_fingerprint = text(body.get("inputFingerprint"))?;
    if !canonical_sha256(input_fingerprint) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = owner_digest(&owner.app_id, &owner.owner_subject_id);
    let raw_items = body
        .get("items")
        .and_then(Value::as_array)
        .filter(|items| (1..=100).contains(&items.len()))
        .ok_or(WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let mut seen = std::collections::BTreeSet::new();

    if mode == "commit" {
        let mut decoded = Vec::with_capacity(raw_items.len());
        for raw_item in raw_items {
            let item = exact(
                raw_item,
                &["id", "expectedRevision", "value", "inputFingerprint"],
            )?;
            let id = text(item.get("id"))?.to_owned();
            if !safe_identifier(&id) || !seen.insert(id.clone()) {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            let expected_revision = bounded_revision(item.get("expectedRevision"), true)?;
            let value = bytes(item.get("value"), 1_048_576)?;
            let item_fingerprint = text(item.get("inputFingerprint"))?.to_owned();
            if !canonical_sha256(&item_fingerprint) {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            let value_digest = sha256_digest(&value);
            if atomic_caller_fingerprint(
                &owner_digest,
                kind,
                &id,
                expected_revision,
                codec_id,
                codec_version,
                Some(&value_digest),
                None,
                None,
            )? != item_fingerprint
            {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            decoded.push(DecodedAtomicBatchCommitItem {
                id,
                expected_revision,
                value,
                input_fingerprint: item_fingerprint,
                value_digest,
            });
        }
        let expected_batch_fingerprint = atomic_batch_caller_fingerprint(
            &owner_digest,
            kind,
            codec_id,
            codec_version,
            decoded.iter().map(|item| {
                (
                    item.id.as_str(),
                    item.expected_revision,
                    item.value_digest.as_str(),
                    item.input_fingerprint.as_str(),
                )
            }),
        )?;
        if expected_batch_fingerprint != input_fingerprint {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
        let attested_digest = attested_owner(state, &owner)?;
        debug_assert_eq!(attested_digest, owner_digest);
        let clock = parse_clock(state, body.get("clock"))?;
        let storage_items = decoded
            .iter()
            .map(|item| AtomicBatchCommitItem {
                id: &item.id,
                expected_revision: item.expected_revision,
                value: &item.value,
                input_fingerprint: &item.input_fingerprint,
            })
            .collect::<Vec<_>>();
        let result = atomic_batch::commit_batch(
            &state.store,
            AtomicBatchCommit {
                owner_digest: &owner_digest,
                kind,
                codec_id,
                codec_version,
                items: &storage_items,
                idempotency_key,
                fingerprint: &expected_batch_fingerprint,
                clock,
            },
        )
        .map_err(storage_fault)?;
        return Ok(match result {
            AtomicBatchCommitResult::Committed(receipt) => json!({
                "kind": "committed",
                "receipt": atomic_batch_receipt_value(receipt),
            }),
            AtomicBatchCommitResult::RevisionConflict {
                id,
                current_revision,
            } => json!({
                "kind": "revision_conflict",
                "id": id,
                "currentRevision": current_revision,
            }),
        });
    }

    let mut decoded = Vec::with_capacity(raw_items.len());
    for raw_item in raw_items {
        let item = exact(
            raw_item,
            &["id", "expectedRevision", "valueDigest", "inputFingerprint"],
        )?;
        let id = text(item.get("id"))?.to_owned();
        if !safe_identifier(&id) || !seen.insert(id.clone()) {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
        let expected_revision = bounded_revision(item.get("expectedRevision"), true)?;
        let value_digest = text(item.get("valueDigest"))?.to_owned();
        let item_fingerprint = text(item.get("inputFingerprint"))?.to_owned();
        if !canonical_sha256(&value_digest) || !canonical_sha256(&item_fingerprint) {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
        if atomic_caller_fingerprint(
            &owner_digest,
            kind,
            &id,
            expected_revision,
            codec_id,
            codec_version,
            Some(&value_digest),
            None,
            None,
        )? != item_fingerprint
        {
            return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
        }
        decoded.push(DecodedAtomicBatchInspectItem {
            id,
            expected_revision,
            value_digest,
            input_fingerprint: item_fingerprint,
        });
    }
    let expected_batch_fingerprint = atomic_batch_caller_fingerprint(
        &owner_digest,
        kind,
        codec_id,
        codec_version,
        decoded.iter().map(|item| {
            (
                item.id.as_str(),
                item.expected_revision,
                item.value_digest.as_str(),
                item.input_fingerprint.as_str(),
            )
        }),
    )?;
    if expected_batch_fingerprint != input_fingerprint {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let attested_digest = attested_owner(state, &owner)?;
    debug_assert_eq!(attested_digest, owner_digest);
    let storage_items = decoded
        .iter()
        .map(|item| AtomicBatchInspectionItem {
            id: &item.id,
            expected_revision: item.expected_revision,
            value_digest: &item.value_digest,
            input_fingerprint: &item.input_fingerprint,
        })
        .collect::<Vec<_>>();
    let result = atomic_batch::inspect_batch(
        &state.store,
        AtomicBatchInspect {
            owner_digest: &owner_digest,
            kind,
            codec_id,
            codec_version,
            items: &storage_items,
            idempotency_key,
            fingerprint: &expected_batch_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match result {
        AtomicBatchInspection::Conflict => json!({ "kind": "conflict" }),
        AtomicBatchInspection::Committed(receipt) => json!({
            "kind": "committed",
            "receipt": atomic_batch_receipt_value(receipt),
        }),
        AtomicBatchInspection::Absent { current } => json!({
            "kind": "absent",
            "current": current.into_iter().map(|item| json!({
                "id": item.id,
                "fact": atomic_batch_target_fact_value(item.fact),
            })).collect::<Vec<_>>(),
        }),
    })
}

fn handle_atomic_commit(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact_allowed(
        payload,
        &[
            "owner",
            "kind",
            "id",
            "expectedRevision",
            "value",
            "codecId",
            "codecVersion",
            "idempotencyKey",
            "inputFingerprint",
            "clock",
        ],
        &[
            "owner",
            "kind",
            "id",
            "expectedRevision",
            "value",
            "codecId",
            "codecVersion",
            "idempotencyKey",
            "inputFingerprint",
            "leaseKey",
            "leaseFence",
            "clock",
        ],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    if !valid_owner_shape(&owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let kind = text(body.get("kind"))?;
    if !atomic_kind(kind) || atomic::is_reserved_kind(kind) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let id = text(body.get("id"))?;
    if !safe_identifier(id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let value = match body.get("value") {
        Some(Value::Null) => None,
        value => Some(bytes(value, 1_048_576)?),
    };
    let codec_id = text(body.get("codecId"))?;
    if !atomic_kind(codec_id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_version = bounded_revision(body.get("codecVersion"), false)?;
    let expected_revision = bounded_revision(body.get("expectedRevision"), true)?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let input_fingerprint = text(body.get("inputFingerprint"))?;
    if !canonical_sha256(input_fingerprint) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let (lease_key, lease_fence) = match (body.get("leaseKey"), body.get("leaseFence")) {
        (None, None) => (None, None),
        (Some(key), Some(fence)) => {
            let key = text(Some(key))?;
            if !safe_identifier(key) {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            (Some(key), Some(u64_decimal(Some(fence))?))
        }
        _ => return Err(WireFault::new("RUNTIME_OPTIONS_INVALID")),
    };
    let value_digest = value.as_ref().map(|bytes| sha256_digest(bytes));
    let owner_digest = owner_digest(&owner.app_id, &owner.owner_subject_id);
    if atomic_caller_fingerprint(
        &owner_digest,
        kind,
        id,
        expected_revision,
        codec_id,
        codec_version,
        value_digest.as_deref(),
        lease_key,
        lease_fence,
    )? != input_fingerprint
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let attested_digest = attested_owner(state, &owner)?;
    debug_assert_eq!(attested_digest, owner_digest);
    let clock = parse_clock(state, body.get("clock"))?;
    let lease = lease_key
        .zip(lease_fence)
        .map(|(key, fence)| AtomicLease { key, fence });
    let server_fingerprint = atomic_server_fingerprint(
        &owner_digest,
        kind,
        id,
        expected_revision,
        value_digest.as_deref(),
        codec_id,
        codec_version,
        lease_key,
        lease_fence,
    );
    let receipt = atomic::commit(
        &state.store,
        AtomicCommit {
            owner_digest: &owner_digest,
            kind,
            id,
            expected_revision,
            value: value.as_deref(),
            codec_id,
            codec_version,
            idempotency_key,
            fingerprint: &server_fingerprint,
            lease,
            clock,
        },
    )
    .map_err(storage_fault)?;
    Ok(match lease_fence {
        Some(fence) => json!({
            "ref": { "kind": kind, "id": id, "revision": receipt.revision },
            "previousRevision": receipt.previous_revision, "revision": receipt.revision,
            "inputFingerprint": input_fingerprint, "valueDigest": receipt.value_digest,
            "leaseFence": fence.to_string(),
        }),
        None => json!({
            "ref": { "kind": kind, "id": id, "revision": receipt.revision },
            "previousRevision": receipt.previous_revision, "revision": receipt.revision,
            "inputFingerprint": input_fingerprint, "valueDigest": receipt.value_digest,
        }),
    })
}

fn handle_atomic_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact_allowed(
        payload,
        &[
            "mode",
            "owner",
            "kind",
            "id",
            "expectedRevision",
            "codecId",
            "codecVersion",
            "valueDigest",
            "idempotencyKey",
            "inputFingerprint",
        ],
        &[
            "mode",
            "owner",
            "kind",
            "id",
            "expectedRevision",
            "codecId",
            "codecVersion",
            "valueDigest",
            "leaseKey",
            "leaseFence",
            "idempotencyKey",
            "inputFingerprint",
        ],
    )?;
    if body.get("mode").and_then(Value::as_str) != Some("inspect") {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    if !valid_owner_shape(&owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let kind = text(body.get("kind"))?;
    if !atomic_kind(kind) || kind == prologue_storage::permission_relation::SNAPSHOT_KIND {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let id = text(body.get("id"))?;
    if !safe_identifier(id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let expected_revision = bounded_revision(body.get("expectedRevision"), true)?;
    let codec_id = text(body.get("codecId"))?;
    if !atomic_kind(codec_id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let codec_version = bounded_revision(body.get("codecVersion"), false)?;
    let value_digest = match body.get("valueDigest") {
        Some(Value::Null) => None,
        value => {
            let digest = text(value)?;
            if !canonical_sha256(digest) {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            Some(digest)
        }
    };
    let (lease_key, lease_fence) = match (body.get("leaseKey"), body.get("leaseFence")) {
        (None, None) => (None, None),
        (Some(key), Some(fence)) => {
            let key = text(Some(key))?;
            if !safe_identifier(key) {
                return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
            }
            (Some(key), Some(u64_decimal(Some(fence))?))
        }
        _ => return Err(WireFault::new("RUNTIME_OPTIONS_INVALID")),
    };
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let caller_fingerprint = text(body.get("inputFingerprint"))?;
    if !canonical_sha256(caller_fingerprint) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = owner_digest(&owner.app_id, &owner.owner_subject_id);
    if atomic_caller_fingerprint(
        &owner_digest,
        kind,
        id,
        expected_revision,
        codec_id,
        codec_version,
        value_digest,
        lease_key,
        lease_fence,
    )? != caller_fingerprint
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    attested_owner(state, &owner)?;
    let server_fingerprint = atomic_server_fingerprint(
        &owner_digest,
        kind,
        id,
        expected_revision,
        value_digest,
        codec_id,
        codec_version,
        lease_key,
        lease_fence,
    );
    let inspection = atomic::inspect_commit(
        &state.store,
        AtomicCommitInspection {
            owner_digest: &owner_digest,
            kind,
            id,
            expected_revision,
            codec_id,
            codec_version,
            value_digest,
            lease_key,
            lease_fence,
            idempotency_key,
            fingerprint: &server_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match inspection {
        AtomicCommitRecoveryInspection::Conflict => json!({ "kind": "conflict" }),
        AtomicCommitRecoveryInspection::Committed { receipt } => json!({
            "kind": "committed",
            "receipt": {
                "ref": { "kind": receipt.kind, "id": receipt.id, "revision": receipt.revision },
                "previousRevision": receipt.previous_revision,
                "revision": receipt.revision,
                "inputFingerprint": caller_fingerprint,
                "valueDigest": receipt.value_digest,
            },
        }),
        AtomicCommitRecoveryInspection::Absent { current } => {
            let current = match current {
                AtomicTargetFact::Absent => json!({ "kind": "absent" }),
                AtomicTargetFact::Live {
                    revision,
                    codec_id,
                    codec_version,
                    value_digest,
                } => json!({
                    "kind": "live",
                    "revision": revision,
                    "codecId": codec_id,
                    "codecVersion": codec_version,
                    "valueDigest": value_digest,
                }),
                AtomicTargetFact::Tombstone {
                    revision,
                    codec_id,
                    codec_version,
                } => json!({
                    "kind": "tombstone",
                    "revision": revision,
                    "codecId": codec_id,
                    "codecVersion": codec_version,
                }),
            };
            json!({ "kind": "absent", "current": current })
        }
    })
}

fn handle_atomic_get(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    if payload
        .as_object()
        .and_then(|body| body.get("mode"))
        .is_some()
    {
        return handle_atomic_inspect(state, payload);
    }
    let body = exact(payload, &["owner", "kind", "id", "codecId", "codecVersion"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let kind = text(body.get("kind"))?;
    let id = text(body.get("id"))?;
    let codec_id = text(body.get("codecId"))?;
    let codec_version = u32_number(body.get("codecVersion"))?;
    let record = atomic::get(&state.store, &owner_digest, kind, id).map_err(storage_fault)?;
    let Some(record) = record else {
        return Ok(Value::Null);
    };
    if record.codec_id != codec_id || record.codec_version != codec_version {
        return Err(WireFault::new("STORAGE_CORRUPT"));
    }
    Ok(json!({
        "ref": { "kind": kind, "id": id, "revision": record.revision },
        "ownerDigest": owner_digest, "codecVersion": record.codec_version,
        "value": STANDARD.encode(record.value), "valueDigest": record.value_digest,
    }))
}

fn handle_atomic_list(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact_allowed(
        payload,
        &[
            "owner",
            "kind",
            "queryFingerprint",
            "limit",
            "codecId",
            "codecVersion",
        ],
        &[
            "owner",
            "kind",
            "queryFingerprint",
            "limit",
            "cursor",
            "codecId",
            "codecVersion",
        ],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let kind = text(body.get("kind"))?;
    if kind == prologue_storage::permission_relation::SNAPSHOT_KIND {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let query_fingerprint = text(body.get("queryFingerprint"))?;
    let codec_id = text(body.get("codecId"))?;
    let codec_version = u32_number(body.get("codecVersion"))?;
    let limit = usize::try_from(u32_number(body.get("limit"))?)
        .map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    if limit == 0 || limit > 200 {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let window = atomic::list(&state.store, &owner_digest, kind, codec_id, codec_version)
        .map_err(storage_fault)?;
    let offset = if let Some(cursor) = body.get("cursor") {
        let cursor = parse_cursor(text(Some(cursor))?)?;
        if cursor.owner_digest != owner_digest
            || cursor.kind != kind
            || cursor.query_fingerprint != query_fingerprint
            || cursor.codec_id != codec_id
            || cursor.codec_version != codec_version
            || cursor.snapshot_digest != window.snapshot_digest
            || cursor.offset > window.records.len()
        {
            return Err(WireFault::new("CURSOR_INVALID"));
        }
        cursor.offset
    } else {
        0
    };
    let end = offset.saturating_add(limit).min(window.records.len());
    let items = window.records[offset..end]
        .iter()
        .map(|record| {
            json!({
                "ref": { "kind": kind, "id": record.id, "revision": record.revision },
                "ownerDigest": owner_digest, "codecVersion": record.codec_version,
                "value": STANDARD.encode(&record.value), "valueDigest": record.value_digest,
            })
        })
        .collect::<Vec<_>>();
    let mut output = Map::new();
    output.insert("items".to_owned(), Value::Array(items));
    output.insert(
        "snapshotDigest".to_owned(),
        Value::String(window.snapshot_digest.clone()),
    );
    if end < window.records.len() {
        output.insert(
            "nextCursor".to_owned(),
            Value::String(snapshot_cursor(&AtomicCursor {
                owner_digest,
                kind: kind.to_owned(),
                query_fingerprint: query_fingerprint.to_owned(),
                codec_id: codec_id.to_owned(),
                codec_version,
                snapshot_digest: window.snapshot_digest,
                offset: end,
            })?),
        );
    }
    Ok(Value::Object(output))
}

fn handle_journal_append(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let mode_body = exact_allowed(
        payload,
        &["mode", "owner", "streamKey"],
        &[
            "mode",
            "owner",
            "streamKey",
            "expectedPhysicalOffset",
            "bytes",
            "leaseFence",
            "identity",
            "clock",
        ],
    )?;
    let mode = text(mode_body.get("mode"))?;
    let body = match mode {
        "append" => exact_allowed(
            payload,
            &[
                "mode",
                "owner",
                "streamKey",
                "expectedPhysicalOffset",
                "bytes",
                "clock",
            ],
            &[
                "mode",
                "owner",
                "streamKey",
                "expectedPhysicalOffset",
                "bytes",
                "leaseFence",
                "identity",
                "clock",
            ],
        )?,
        "inspect" => exact(payload, &["mode", "owner", "streamKey", "identity"])?,
        _ => return Err(WireFault::new("RUNTIME_OPTIONS_INVALID")),
    };
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let stream_key = text(body.get("streamKey"))?;
    let identity = body
        .get("identity")
        .map(|value| -> Result<JournalAppendIdentity<'_>, WireFault> {
            let identity = exact(value, &["idempotencyKey", "inputFingerprint"])?;
            Ok(JournalAppendIdentity {
                idempotency_key: text(identity.get("idempotencyKey"))?,
                input_fingerprint: text(identity.get("inputFingerprint"))?,
            })
        })
        .transpose()?;
    if mode == "inspect" {
        return match journal::inspect_append(
            &state.store,
            &owner_digest,
            stream_key,
            identity.ok_or_else(|| WireFault::new("RUNTIME_OPTIONS_INVALID"))?,
        )
        .map_err(storage_fault)?
        {
            JournalAppendInspection::Absent => Ok(json!({ "kind": "absent" })),
            JournalAppendInspection::Conflict => Ok(json!({ "kind": "conflict" })),
            JournalAppendInspection::Committed(receipt) => {
                Ok(json!({ "kind": "committed", "receipt": journal_receipt_value(receipt) }))
            }
        };
    }
    let lease = body
        .get("leaseFence")
        .map(|fence| -> Result<JournalLease<'_>, WireFault> {
            Ok(JournalLease {
                key: stream_key,
                fence: u64_decimal(Some(fence))?,
            })
        })
        .transpose()?;
    let receipt = journal::append(
        &state.store,
        JournalAppend {
            owner_digest: &owner_digest,
            stream_key,
            expected_physical_offset: u64_decimal(body.get("expectedPhysicalOffset"))?,
            bytes: &bytes(body.get("bytes"), 1_048_576)?,
            lease,
            identity,
            clock: parse_clock(state, body.get("clock"))?,
        },
    )
    .map_err(storage_fault)?;
    Ok(journal_receipt_value(receipt))
}

fn journal_receipt_value(receipt: journal::JournalReceipt) -> Value {
    let mut output = Map::from_iter([
        ("streamKey".to_owned(), Value::String(receipt.stream_key)),
        (
            "physicalOffset".to_owned(),
            Value::String(receipt.physical_offset.to_string()),
        ),
        ("digest".to_owned(), Value::String(receipt.digest)),
    ]);
    if let Some(lease_fence) = receipt.lease_fence {
        output.insert(
            "leaseFence".to_owned(),
            Value::String(lease_fence.to_string()),
        );
    }
    Value::Object(output)
}

fn handle_journal_read(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact_allowed(
        payload,
        &["owner", "streamKey", "limit"],
        &["owner", "streamKey", "afterPhysicalOffset", "limit"],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let limit = usize::try_from(u32_number(body.get("limit"))?)
        .map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))?;
    let entries = journal::read(
        &state.store,
        &owner_digest,
        text(body.get("streamKey"))?,
        body.get("afterPhysicalOffset")
            .map(|value| u64_decimal(Some(value)))
            .transpose()?,
        limit,
    )
    .map_err(storage_fault)?;
    let end = entries.len() < limit;
    Ok(
        json!({ "entries": entries.into_iter().map(|entry| json!({ "physicalOffset": entry.physical_offset.to_string(), "bytes": STANDARD.encode(entry.bytes), "digest": entry.digest })).collect::<Vec<_>>(), "end": end }),
    )
}

fn parse_lease_clock(clock: MutationClock<'_>) -> LeaseClock<'_> {
    LeaseClock {
        wall_time_ms: clock.wall_time_ms,
        monotonic_ms: clock.monotonic_ms,
        fingerprint: clock.fingerprint,
    }
}

fn lease_value(snapshot: lease::LeaseSnapshot) -> Value {
    json!({ "key": snapshot.key, "holder": snapshot.holder, "fence": snapshot.fence.to_string(), "expiresAtMs": snapshot.expires_at_ms, "expiresAtMonotonicMs": snapshot.expires_at_monotonic_ms, "clockFingerprint": snapshot.clock_fingerprint })
}

fn handle_lease_acquire(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "key", "holder", "ttlMs", "clock"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let clock = parse_clock(state, body.get("clock"))?;
    lease::acquire(
        &state.store,
        &owner_digest,
        text(body.get("key"))?,
        text(body.get("holder"))?,
        u64_number(body.get("ttlMs"))?,
        parse_lease_clock(clock),
    )
    .map(lease_value)
    .map_err(storage_fault)
}

fn handle_lease_renew(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &["owner", "key", "holder", "fence", "ttlMs", "clock"],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let clock = parse_clock(state, body.get("clock"))?;
    lease::renew(
        &state.store,
        &owner_digest,
        text(body.get("key"))?,
        text(body.get("holder"))?,
        u64_decimal(body.get("fence"))?,
        u64_number(body.get("ttlMs"))?,
        parse_lease_clock(clock),
    )
    .map(lease_value)
    .map_err(storage_fault)
}

fn handle_lease_release(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "key", "holder", "fence"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let key = text(body.get("key"))?;
    let holder = text(body.get("holder"))?;
    let fence = u64_decimal(body.get("fence"))?;
    lease::release(&state.store, &owner_digest, key, holder, fence).map_err(storage_fault)?;
    Ok(json!({ "key": key, "holder": holder, "fence": fence.to_string(), "released": true }))
}

fn handle_schema_apply_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &[
            "mode",
            "owner",
            "namespace",
            "currentVersion",
            "targetVersion",
            "stepIds",
            "idempotencyKey",
        ],
    )?;
    if body.get("mode").and_then(Value::as_str) != Some("inspect") {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    if !valid_owner_shape(&owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let namespace = text(body.get("namespace"))?;
    let current_version = bounded_revision(body.get("currentVersion"), true)?;
    let target_version = bounded_revision(body.get("targetVersion"), false)?;
    if target_version <= current_version {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let step_ids = string_array(body.get("stepIds"))?;
    if step_ids.len()
        != usize::try_from(target_version - current_version)
            .map_err(|_| WireFault::new("RUNTIME_OPTIONS_INVALID"))?
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if step_ids.iter().any(|step_id| !safe_identifier(step_id)) || !safe_identifier(idempotency_key)
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = owner_digest(&owner.app_id, &owner.owner_subject_id);
    if namespace != owner_digest {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    attested_owner(state, &owner)?;
    let server_fingerprint = schema_apply_server_fingerprint(
        &owner_digest,
        namespace,
        current_version,
        target_version,
        &step_ids,
    );
    let inspection = schema::inspect_apply(
        &state.store,
        SchemaApplyInspection {
            owner_digest: &owner_digest,
            namespace,
            current_version,
            target_version,
            step_ids: &step_ids,
            idempotency_key,
            fingerprint: &server_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match inspection {
        SchemaApplyRecoveryInspection::Conflict => json!({ "kind": "conflict" }),
        SchemaApplyRecoveryInspection::Absent { state } => json!({
            "kind": "absent",
            "state": {
                "currentVersion": state.current_version,
                "integrityDigest": state.integrity_digest,
            },
        }),
        SchemaApplyRecoveryInspection::Committed { receipt } => json!({
            "kind": "committed",
            "receipt": {
                "currentVersion": receipt.current_version,
                "targetVersion": receipt.target_version,
                "stepReceipts": receipt.step_receipts.into_iter().map(|step| json!({
                    "stepId": step.step_id,
                    "state": step.state,
                    "digest": step.digest,
                })).collect::<Vec<_>>(),
            },
        }),
    })
}

fn handle_schema_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    if payload
        .as_object()
        .and_then(|body| body.get("mode"))
        .is_some()
    {
        return handle_schema_apply_inspect(state, payload);
    }
    let body = exact(payload, &["owner", "namespace"])?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let namespace = text(body.get("namespace"))?;
    if namespace != owner_digest {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let inspection =
        schema::inspect(&state.store, &owner_digest, namespace).map_err(storage_fault)?;
    Ok(
        json!({ "currentVersion": inspection.current_version, "integrityDigest": inspection.integrity_digest }),
    )
}

fn handle_schema_apply(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &[
            "owner",
            "namespace",
            "currentVersion",
            "targetVersion",
            "stepIds",
            "leaseFence",
            "idempotencyKey",
            "clock",
        ],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let namespace = text(body.get("namespace"))?;
    if namespace != owner_digest {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let current_version = u32_number(body.get("currentVersion"))?;
    let target_version = u32_number(body.get("targetVersion"))?;
    let step_ids = string_array(body.get("stepIds"))?;
    let lease_fence = u64_decimal(body.get("leaseFence"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    let clock = parse_clock_shape(body.get("clock"))?;
    let server_fingerprint = schema_apply_server_fingerprint(
        &owner_digest,
        namespace,
        current_version,
        target_version,
        &step_ids,
    );
    schema::preflight_identity(
        &state.store,
        &owner_digest,
        namespace,
        idempotency_key,
        &server_fingerprint,
    )
    .map_err(storage_fault)?;
    authorize_clock(state, clock)?;
    let receipt = schema::apply(
        &state.store,
        SchemaApply {
            owner_digest: &owner_digest,
            namespace,
            current_version,
            target_version,
            step_ids: &step_ids,
            lease_key: "runtime-schema",
            lease_fence,
            idempotency_key,
            fingerprint: &server_fingerprint,
            clock,
        },
    )
    .map_err(storage_fault)?;
    Ok(
        json!({ "currentVersion": receipt.current_version, "targetVersion": receipt.target_version, "stepReceipts": receipt.step_receipts.into_iter().map(|step| json!({ "stepId": step.step_id, "state": step.state, "digest": step.digest })).collect::<Vec<_>>() }),
    )
}

fn handle_secure_provision(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "aad", "purpose", "idempotencyKey"])?;
    if body.get("purpose") != Some(&Value::String("session".to_owned())) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    let aad = text(body.get("aad"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !valid_owner_shape(&owner) || !valid_aad(aad) || !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let reference = secure_reference().map_err(storage_fault)?;
    let receipt_digest = sha256_digest(
        format!(
            "prologue-secure-provision-receipt-v1\0{owner_digest}\0{reference}\0{idempotency_key}"
        )
        .as_bytes(),
    );
    let receipt = secure_store::create_with(
        &state.store,
        SecureCreate {
            owner_digest: &owner_digest,
            operation: "provision-key-scope",
            idempotency_key,
            fingerprint: &provision_fingerprint(&owner_digest, aad),
            ref_id: &reference,
            content_kind: "key_scope",
            aad_digest: &aad_digest(aad),
            digest: &receipt_digest,
        },
        || provision_material(&state.vault, &owner_digest, &reference, aad),
    )
    .map_err(storage_fault)?;
    Ok(
        json!({ "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision }, "digest": receipt.digest }),
    )
}

fn handle_secure_write(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "aad", "plaintext", "idempotencyKey"])?;
    let owner = parse_owner(body.get("owner"))?;
    let aad = text(body.get("aad"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !valid_owner_shape(&owner) || !valid_aad(aad) || !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let reference = secure_reference().map_err(storage_fault)?;
    let mut plaintext = bytes(body.get("plaintext"), 65_536)?;
    let server_fingerprint = state
        .vault
        .write_fingerprint(&owner_digest, aad, &plaintext)
        .map_err(storage_fault)?;
    let receipt_digest = sha256_digest(
        format!("prologue-secure-write-receipt-v1\0{owner_digest}\0{reference}\0{idempotency_key}")
            .as_bytes(),
    );
    let outcome = secure_store::create_with(
        &state.store,
        SecureCreate {
            owner_digest: &owner_digest,
            operation: "write",
            idempotency_key,
            fingerprint: &server_fingerprint,
            ref_id: &reference,
            content_kind: "content",
            aad_digest: &aad_digest(aad),
            digest: &receipt_digest,
        },
        || write_material(&state.vault, &owner_digest, &reference, aad, &plaintext),
    );
    plaintext.zeroize();
    let receipt = outcome.map_err(storage_fault)?;
    Ok(
        json!({ "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision }, "digest": receipt.digest }),
    )
}

fn handle_secure_begin_stage_inspect(
    state: &HostState,
    payload: &Value,
) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &[
            "mode",
            "owner",
            "aadDigest",
            "contentDigest",
            "idempotencyKey",
            "inputFingerprint",
        ],
    )?;
    if body.get("mode").and_then(Value::as_str) != Some("inspect") {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = recovery_owner_digest(state, &owner)?;
    let aad_digest = text(body.get("aadDigest"))?;
    let content_digest = text(body.get("contentDigest"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    let input_fingerprint = text(body.get("inputFingerprint"))?;
    if !canonical_sha256(aad_digest)
        || !canonical_sha256(content_digest)
        || !safe_identifier(idempotency_key)
        || !canonical_sha256(input_fingerprint)
        || stage_input_fingerprint(&owner_digest, aad_digest, content_digest, idempotency_key)
            != input_fingerprint
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let inspection = secure_store::inspect_stage_recovery(
        &state.store,
        SecureStageRecovery {
            owner_digest: &owner_digest,
            aad_digest,
            content_digest,
            idempotency_key,
            fingerprint: input_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match inspection {
        SecureStageRecoveryInspection::Absent => json!({ "kind": "absent" }),
        SecureStageRecoveryInspection::Conflict => json!({ "kind": "conflict" }),
        SecureStageRecoveryInspection::Unknown => json!({ "kind": "unknown" }),
        SecureStageRecoveryInspection::Committed { receipt, state } => json!({
            "kind": "committed",
            "receipt": {
                "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision },
                "digest": receipt.digest,
            },
            "state": state,
        }),
    })
}

fn handle_secure_begin_stage(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    if payload
        .as_object()
        .and_then(|body| body.get("mode"))
        .is_some()
    {
        return handle_secure_begin_stage_inspect(state, payload);
    }
    let body = exact(payload, &["owner", "aad", "plaintext", "idempotencyKey"])?;
    let owner = parse_owner(body.get("owner"))?;
    let aad = text(body.get("aad"))?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    let mut plaintext = bytes(body.get("plaintext"), 65_536)?;
    if !valid_owner_shape(&owner)
        || !valid_aad(aad)
        || !safe_identifier(idempotency_key)
        || plaintext.is_empty()
    {
        plaintext.zeroize();
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = match attested_owner(state, &owner) {
        Ok(digest) => digest,
        Err(error) => {
            plaintext.zeroize();
            return Err(error);
        }
    };
    let reference = match secure_reference().map_err(storage_fault) {
        Ok(reference) => reference,
        Err(error) => {
            plaintext.zeroize();
            return Err(error);
        }
    };
    let aad_digest = aad_digest(aad);
    let content_digest = content_digest(&plaintext);
    let input_fingerprint =
        stage_input_fingerprint(&owner_digest, &aad_digest, &content_digest, idempotency_key);
    let receipt_digest = stage_receipt_digest(
        &owner_digest,
        &reference,
        1,
        &content_digest,
        idempotency_key,
    );
    let outcome = secure_store::stage_with(
        &state.store,
        SecureStage {
            owner_digest: &owner_digest,
            idempotency_key,
            fingerprint: &input_fingerprint,
            ref_id: &reference,
            aad_digest: &aad_digest,
            content_digest: &content_digest,
            receipt_digest: &receipt_digest,
        },
        || write_material(&state.vault, &owner_digest, &reference, aad, &plaintext),
    );
    plaintext.zeroize();
    let receipt = outcome.map_err(storage_fault)?;
    Ok(json!({
        "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision },
        "digest": receipt.digest,
    }))
}

fn handle_secure_inspect_stage(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "ref"])?;
    let owner = parse_owner(body.get("owner"))?;
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    if !valid_owner_shape(&owner)
        || !safe_reference(&ref_id)
        || revision == 0
        || revision > 2_147_483_647
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let inspection = secure_store::inspect_stage(&state.store, &owner_digest, &ref_id, revision)
        .map_err(storage_fault)?;
    let (state, id, revision) = match inspection {
        SecureStageInspection::Unpublished { ref_id, revision } => {
            ("unpublished", ref_id, revision)
        }
        SecureStageInspection::Active { ref_id, revision } => ("active", ref_id, revision),
        SecureStageInspection::Destroyed { ref_id, revision } => ("destroyed", ref_id, revision),
        SecureStageInspection::Unknown { ref_id, revision } => ("unknown", ref_id, revision),
    };
    Ok(json!({
        "schemaVersion": 1,
        "state": state,
        "ref": { "kind": "secure-content", "id": id, "revision": revision },
    }))
}

fn handle_secure_list_unpublished(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(payload, &["owner", "limit"])?;
    let owner = parse_owner(body.get("owner"))?;
    let limit = u32_number(body.get("limit"))?;
    if !valid_owner_shape(&owner) || !(1..=200).contains(&limit) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let receipts = secure_store::list_unpublished(&state.store, &owner_digest, limit)
        .map_err(storage_fault)?;
    Ok(json!({
        "schemaVersion": 1,
        "refs": receipts.into_iter().map(|receipt| json!({
            "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision,
        })).collect::<Vec<_>>(),
    }))
}

fn handle_secure_publish_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &[
            "mode",
            "owner",
            "ref",
            "expectedRevision",
            "idempotencyKey",
            "inputFingerprint",
        ],
    )?;
    if body.get("mode").and_then(Value::as_str) != Some("inspect") {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = recovery_owner_digest(state, &owner)?;
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    let expected_revision = bounded_revision(body.get("expectedRevision"), false)?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    let input_fingerprint = text(body.get("inputFingerprint"))?;
    if !safe_reference(&ref_id)
        || revision != expected_revision
        || !safe_identifier(idempotency_key)
        || !canonical_sha256(input_fingerprint)
        || publish_input_fingerprint(
            &owner_digest,
            &ref_id,
            revision,
            expected_revision,
            idempotency_key,
        ) != input_fingerprint
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let inspection = secure_store::inspect_publish_recovery(
        &state.store,
        SecurePublishRecovery {
            owner_digest: &owner_digest,
            ref_id: &ref_id,
            expected_revision,
            idempotency_key,
            fingerprint: input_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match inspection {
        SecurePublishRecoveryInspection::Absent => json!({ "kind": "absent" }),
        SecurePublishRecoveryInspection::Conflict => json!({ "kind": "conflict" }),
        SecurePublishRecoveryInspection::Unknown => json!({ "kind": "unknown" }),
        SecurePublishRecoveryInspection::Committed { receipt } => json!({
            "kind": "committed",
            "receipt": {
                "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision },
                "digest": receipt.digest,
            },
        }),
    })
}

fn handle_secure_publish(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    if payload
        .as_object()
        .and_then(|body| body.get("mode"))
        .is_some()
    {
        return handle_secure_publish_inspect(state, payload);
    }
    let body = exact(
        payload,
        &["owner", "ref", "expectedRevision", "idempotencyKey"],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    let expected_revision = bounded_revision(body.get("expectedRevision"), false)?;
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !valid_owner_shape(&owner)
        || !safe_reference(&ref_id)
        || revision == 0
        || revision > 2_147_483_647
        || revision != expected_revision
        || !safe_identifier(idempotency_key)
    {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let input_fingerprint = publish_input_fingerprint(
        &owner_digest,
        &ref_id,
        revision,
        expected_revision,
        idempotency_key,
    );
    let receipt_digest = publish_receipt_digest(&owner_digest, &ref_id, revision, idempotency_key);
    let receipt = secure_store::publish(
        &state.store,
        SecurePublish {
            owner_digest: &owner_digest,
            ref_id: &ref_id,
            expected_revision,
            idempotency_key,
            fingerprint: &input_fingerprint,
            receipt_digest: &receipt_digest,
        },
    )
    .map_err(storage_fault)?;
    Ok(json!({
        "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision },
        "digest": receipt.digest,
    }))
}

fn token_reference() -> Result<String, WireFault> {
    let mut bytes = [0_u8; 24];
    fill(&mut bytes).map_err(|_| WireFault::new("SECURE_CONTENT_UNAVAILABLE"))?;
    let reference = format!("use:{}", URL_SAFE_NO_PAD.encode(bytes));
    bytes.zeroize();
    Ok(reference)
}

fn handle_secure_authorize(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &[
            "owner",
            "ref",
            "purpose",
            "requestDigest",
            "issuedAt",
            "ttlMs",
            "expiresAtMs",
            "expiresAtMonotonicMs",
            "singleUse",
        ],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    let purpose = text(body.get("purpose"))?;
    if purpose != "provider_auth" && purpose != "resource_decrypt" {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let issued = parse_clock(state, body.get("issuedAt"))?;
    let ttl_ms = u64_number(body.get("ttlMs"))?;
    let expires_at_ms = u64_number(body.get("expiresAtMs"))?;
    let expires_at_monotonic_ms = u64_number(body.get("expiresAtMonotonicMs"))?;
    if ttl_ms != 60_000
        || body.get("singleUse") != Some(&Value::Bool(true))
        || issued.wall_time_ms.checked_add(ttl_ms) != Some(expires_at_ms)
        || issued.monotonic_ms.checked_add(ttl_ms) != Some(expires_at_monotonic_ms)
    {
        return Err(WireFault::new("CLOCK_UNSAFE"));
    }
    let token = token_reference()?;
    secure_store::authorize(
        &state.store,
        SecureAuthorize {
            owner_digest: &owner_digest,
            ref_id: &ref_id,
            revision,
            token_ref: &token,
            purpose,
            request_digest: text(body.get("requestDigest"))?,
            expires_at_monotonic_ms,
        },
    )
    .map_err(storage_fault)?;
    Ok(json!({ "useTokenRef": token, "expiresAtMs": expires_at_ms }))
}

fn handle_secure_destroy_inspect(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    let body = exact(
        payload,
        &["mode", "owner", "ref", "expectedRevision", "idempotencyKey"],
    )?;
    if body.get("mode").and_then(Value::as_str) != Some("inspect") {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner = parse_owner(body.get("owner"))?;
    if !valid_owner_shape(&owner) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    if !safe_reference(&ref_id) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let expected_revision = bounded_revision(body.get("expectedRevision"), false)?;
    if revision != expected_revision {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    if !safe_identifier(idempotency_key) {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let owner_digest = attested_owner(state, &owner)?;
    let server_fingerprint =
        secure_destroy_server_fingerprint(&owner_digest, &ref_id, expected_revision);
    let inspection = secure_store::inspect_destroy(
        &state.store,
        SecureDestroyInspection {
            owner_digest: &owner_digest,
            ref_id: &ref_id,
            expected_revision,
            idempotency_key,
            fingerprint: &server_fingerprint,
        },
    )
    .map_err(storage_fault)?;
    Ok(match inspection {
        SecureDestroyRecoveryInspection::Conflict => json!({ "kind": "conflict" }),
        SecureDestroyRecoveryInspection::Unknown => json!({ "kind": "unknown" }),
        SecureDestroyRecoveryInspection::NotCommitted { active_revision } => json!({
            "kind": "not_committed",
            "activeRevision": active_revision,
        }),
        SecureDestroyRecoveryInspection::Committed { receipt } => json!({
            "kind": "committed",
            "receipt": {
                "ref": {
                    "kind": "secure-content",
                    "id": receipt.ref_id,
                    "revision": receipt.revision,
                },
                "keyDestroyed": true,
                "cleanup": receipt.cleanup,
                "idempotencyKey": idempotency_key,
            },
        }),
    })
}

fn handle_secure_destroy(state: &HostState, payload: &Value) -> Result<Value, WireFault> {
    if payload
        .as_object()
        .and_then(|body| body.get("mode"))
        .is_some()
    {
        return handle_secure_destroy_inspect(state, payload);
    }
    let body = exact(
        payload,
        &["owner", "ref", "expectedRevision", "idempotencyKey"],
    )?;
    let owner = parse_owner(body.get("owner"))?;
    let owner_digest = attested_owner(state, &owner)?;
    let (ref_id, revision) = parse_ref(body.get("ref"))?;
    let expected_revision = u32_number(body.get("expectedRevision"))?;
    if revision != expected_revision {
        return Err(WireFault::new("RUNTIME_OPTIONS_INVALID"));
    }
    let idempotency_key = text(body.get("idempotencyKey"))?;
    let server_fingerprint =
        secure_destroy_server_fingerprint(&owner_digest, &ref_id, expected_revision);
    let digest = sha256_digest(
        format!(
            "prologue-secure-destroy-receipt-v1\0{owner_digest}\0{ref_id}\0{expected_revision}"
        )
        .as_bytes(),
    );
    let receipt = secure_store::destroy(
        &state.store,
        &owner_digest,
        &ref_id,
        expected_revision,
        idempotency_key,
        &server_fingerprint,
        &digest,
    )
    .map_err(storage_fault)?;
    Ok(
        json!({ "ref": { "kind": "secure-content", "id": receipt.ref_id, "revision": receipt.revision }, "keyDestroyed": true, "cleanup": receipt.cleanup, "idempotencyKey": idempotency_key }),
    )
}
