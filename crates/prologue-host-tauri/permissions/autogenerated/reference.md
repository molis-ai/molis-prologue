## Default Permission

Handshake, clock, declared egress, write-only credentials, encrypted local storage, and reads inside an authorized root. Mutating files and running commands are NOT included; add "workspace-write" or "workspace-command" for those.

#### This default permission set includes the following:

- `allow-handshake`
- `allow-read-clock`
- `allow-network-allow`
- `allow-credential-write`
- `allow-credential-inspect`
- `allow-storage-get`
- `allow-storage-list`
- `allow-storage-commit`
- `allow-storage-remove`
- `allow-storage-purge`
- `allow-storage-read-secure`
- `allow-model-network-prepare`
- `allow-model-network-execute`
- `allow-model-network-cancel`
- `allow-model-network-inspect`
- `allow-workspace-authorize`
- `allow-workspace-list`
- `allow-workspace-search`
- `allow-workspace-read`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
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

`prologue-host-tauri:allow-workspace-search`

</td>
<td>

Enables the workspace_search command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:deny-workspace-search`

</td>
<td>

Denies the workspace_search command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`prologue-host-tauri:workspace-write`

</td>
<td>

Apply patches inside an authorized root and rewind to a checkpoint.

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
