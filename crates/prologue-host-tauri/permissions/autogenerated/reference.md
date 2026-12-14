## Default Permission

Handshake, clock, declared egress, write-only credentials, encrypted local storage, and reads inside an authorized root. Mutating files and running commands are NOT included; add "workspace-write" or "workspace-command" for those.

#### This default permission set includes the following:

- `allow-handshake`
- `allow-read-clock`
- `allow-network-allow`
- `allow-credential-write`
- `allow-credential-replace`
- `allow-credential-delete`
- `allow-credential-inspect`
- `allow-credential-list`
- `allow-log-open`
- `allow-log-append`
- `allow-log-read`
- `allow-workspace-watch`
- `allow-workspace-unwatch`
- `allow-intake-open`
- `allow-intake-stage`
- `allow-intake-publish`
- `allow-intake-read`
- `allow-intake-discard`
- `allow-intake-destroy`
- `allow-intake-hold`
- `allow-storage-get`
- `allow-storage-list`
- `allow-sandbox-declare`
- `allow-dispatch-open`
- `allow-dispatch-close`
- `allow-dispatch-inspect`
- `allow-dispatch-settle`
- `allow-storage-commit`
- `allow-storage-commit-batch`
- `allow-storage-remove`
- `allow-storage-purge`
- `allow-storage-discard`
- `allow-storage-read-secure`
- `allow-model-network-prepare`
- `allow-model-network-execute`
- `allow-model-network-cancel`
- `allow-model-network-inspect`
- `allow-workspace-authorize`
- `allow-workspace-list`
- `allow-workspace-read`
- `allow-workspace-read-bytes`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`prologue-host-tauri:allow-credential-delete`

</td>
<td>

Enables the credential_delete command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-credential-delete`

</td>
<td>

Denies the credential_delete command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-credential-inspect`

</td>
<td>

Enables the credential_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-credential-inspect`

</td>
<td>

Denies the credential_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-credential-list`

</td>
<td>

Enables the credential_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-credential-list`

</td>
<td>

Denies the credential_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-credential-replace`

</td>
<td>

Enables the credential_replace command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-credential-replace`

</td>
<td>

Denies the credential_replace command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-credential-write`

</td>
<td>

Enables the credential_write command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-credential-write`

</td>
<td>

Denies the credential_write command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-dispatch-close`

</td>
<td>

Enables the dispatch_close command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-dispatch-close`

</td>
<td>

Denies the dispatch_close command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-dispatch-inspect`

</td>
<td>

Enables the dispatch_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-dispatch-inspect`

</td>
<td>

Denies the dispatch_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-dispatch-open`

</td>
<td>

Enables the dispatch_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-dispatch-open`

</td>
<td>

Denies the dispatch_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-dispatch-settle`

</td>
<td>

Enables the dispatch_settle command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-dispatch-settle`

</td>
<td>

Denies the dispatch_settle command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-handshake`

</td>
<td>

Enables the handshake command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-handshake`

</td>
<td>

Denies the handshake command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-destroy`

</td>
<td>

Enables the intake_destroy command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-destroy`

</td>
<td>

Denies the intake_destroy command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-discard`

</td>
<td>

Enables the intake_discard command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-discard`

</td>
<td>

Denies the intake_discard command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-hold`

</td>
<td>

Enables the intake_hold command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-hold`

</td>
<td>

Denies the intake_hold command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-open`

</td>
<td>

Enables the intake_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-open`

</td>
<td>

Denies the intake_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-publish`

</td>
<td>

Enables the intake_publish command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-publish`

</td>
<td>

Denies the intake_publish command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-read`

</td>
<td>

Enables the intake_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-read`

</td>
<td>

Denies the intake_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-intake-stage`

</td>
<td>

Enables the intake_stage command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-intake-stage`

</td>
<td>

Denies the intake_stage command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-acquire`

</td>
<td>

Enables the lease_acquire command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-acquire`

</td>
<td>

Denies the lease_acquire command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-list`

</td>
<td>

Enables the lease_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-list`

</td>
<td>

Denies the lease_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-release`

</td>
<td>

Enables the lease_release command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-release`

</td>
<td>

Denies the lease_release command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-renew`

</td>
<td>

Enables the lease_renew command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-renew`

</td>
<td>

Denies the lease_renew command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-wait`

</td>
<td>

Enables the lease_wait command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-wait`

</td>
<td>

Denies the lease_wait command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-lease-wait-cancel`

</td>
<td>

Enables the lease_wait_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-lease-wait-cancel`

</td>
<td>

Denies the lease_wait_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-log-append`

</td>
<td>

Enables the log_append command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-log-append`

</td>
<td>

Denies the log_append command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-log-open`

</td>
<td>

Enables the log_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-log-open`

</td>
<td>

Denies the log_open command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-log-read`

</td>
<td>

Enables the log_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-log-read`

</td>
<td>

Denies the log_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-model-network-cancel`

</td>
<td>

Enables the model_network_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-model-network-cancel`

</td>
<td>

Denies the model_network_cancel command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-model-network-execute`

</td>
<td>

Enables the model_network_execute command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-model-network-execute`

</td>
<td>

Denies the model_network_execute command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-model-network-inspect`

</td>
<td>

Enables the model_network_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-model-network-inspect`

</td>
<td>

Denies the model_network_inspect command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-model-network-prepare`

</td>
<td>

Enables the model_network_prepare command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-model-network-prepare`

</td>
<td>

Denies the model_network_prepare command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-network-allow`

</td>
<td>

Enables the network_allow command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-network-allow`

</td>
<td>

Denies the network_allow command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-read-clock`

</td>
<td>

Enables the read_clock command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-read-clock`

</td>
<td>

Denies the read_clock command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-sandbox-declare`

</td>
<td>

Enables the sandbox_declare command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-sandbox-declare`

</td>
<td>

Denies the sandbox_declare command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-commit`

</td>
<td>

Enables the storage_commit command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-commit`

</td>
<td>

Denies the storage_commit command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-commit-batch`

</td>
<td>

Enables the storage_commit_batch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-commit-batch`

</td>
<td>

Denies the storage_commit_batch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-discard`

</td>
<td>

Enables the storage_discard command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-discard`

</td>
<td>

Denies the storage_discard command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-get`

</td>
<td>

Enables the storage_get command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-get`

</td>
<td>

Denies the storage_get command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-list`

</td>
<td>

Enables the storage_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-list`

</td>
<td>

Denies the storage_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-purge`

</td>
<td>

Enables the storage_purge command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-purge`

</td>
<td>

Denies the storage_purge command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-read-secure`

</td>
<td>

Enables the storage_read_secure command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-read-secure`

</td>
<td>

Denies the storage_read_secure command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-storage-remove`

</td>
<td>

Enables the storage_remove command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-storage-remove`

</td>
<td>

Denies the storage_remove command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-apply-patch`

</td>
<td>

Enables the workspace_apply_patch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-apply-patch`

</td>
<td>

Denies the workspace_apply_patch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-authorize`

</td>
<td>

Enables the workspace_authorize command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-authorize`

</td>
<td>

Denies the workspace_authorize command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-cancel-command`

</td>
<td>

Enables the workspace_cancel_command command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-cancel-command`

</td>
<td>

Denies the workspace_cancel_command command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-change-path`

</td>
<td>

Enables the workspace_change_path command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-change-path`

</td>
<td>

Denies the workspace_change_path command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-close-interactive`

</td>
<td>

Enables the workspace_close_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-close-interactive`

</td>
<td>

Denies the workspace_close_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-list`

</td>
<td>

Enables the workspace_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-list`

</td>
<td>

Denies the workspace_list command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-list-checkpoints`

</td>
<td>

Enables the workspace_list_checkpoints command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-list-checkpoints`

</td>
<td>

Denies the workspace_list_checkpoints command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-open-interactive`

</td>
<td>

Enables the workspace_open_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-open-interactive`

</td>
<td>

Denies the workspace_open_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-preview-rewind`

</td>
<td>

Enables the workspace_preview_rewind command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-preview-rewind`

</td>
<td>

Denies the workspace_preview_rewind command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-read`

</td>
<td>

Enables the workspace_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-read`

</td>
<td>

Denies the workspace_read command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-read-background`

</td>
<td>

Enables the workspace_read_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-read-background`

</td>
<td>

Denies the workspace_read_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-read-bytes`

</td>
<td>

Enables the workspace_read_bytes command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-read-bytes`

</td>
<td>

Denies the workspace_read_bytes command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-read-interactive`

</td>
<td>

Enables the workspace_read_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-read-interactive`

</td>
<td>

Denies the workspace_read_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-rewind`

</td>
<td>

Enables the workspace_rewind command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-rewind`

</td>
<td>

Denies the workspace_rewind command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-run-command`

</td>
<td>

Enables the workspace_run_command command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-run-command`

</td>
<td>

Denies the workspace_run_command command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-start-background`

</td>
<td>

Enables the workspace_start_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-start-background`

</td>
<td>

Denies the workspace_start_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-unwatch`

</td>
<td>

Enables the workspace_unwatch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-unwatch`

</td>
<td>

Denies the workspace_unwatch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-wait-background`

</td>
<td>

Enables the workspace_wait_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-wait-background`

</td>
<td>

Denies the workspace_wait_background command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-watch`

</td>
<td>

Enables the workspace_watch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-watch`

</td>
<td>

Denies the workspace_watch command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:allow-workspace-write-interactive`

</td>
<td>

Enables the workspace_write_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-write-interactive`

</td>
<td>

Denies the workspace_write_interactive command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:workspace-write`

</td>
<td>

Apply patches, delete or move paths inside an authorized root, rewind to a checkpoint, and take, wait for, or release the matching workspace lease.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:leases`

</td>
<td>

Acquire, wait for, renew, release, and list Host-owned cross-process leases. File writes and commands are NOT included.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:workspace-command`

</td>
<td>

Run one bounded command inside an authorized root.

</td>
</tr>
</table>
