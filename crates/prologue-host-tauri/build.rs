/// 这个插件对外暴露的命令。
///
/// **这份名单就是 App 能不能授权的边界。** 漏一个的后果是：JS 侧叫得出
/// 那个名字，Tauri 那边生成不出对应的权限，于是 App 在 `capabilities/`
/// 里**根本写不出一条能放行它的规则**——装到消费者项目里，第一次点到
/// 那条路就是「not allowed」。
///
/// 所以它必须和 `generate_handler!` 里注册的那批一字不差。有一条测试
/// 机械地对这件事（`packages/sdk/test/tauri-contract.test.ts`）。
const COMMANDS: &[&str] = &[
    "handshake",
    "read_clock",
    "network_allow",
    "credential_write",
    "credential_replace",
    "credential_delete",
    // 派出权威：问和收口都要能调。
    "dispatch_open",
    "dispatch_close",
    "dispatch_inspect",
    "dispatch_settle",
    "credential_inspect",
    "storage_get",
    "storage_list",
    "sandbox_declare",
    "storage_commit",
    "storage_commit_batch",
    "storage_remove",
    "storage_purge",
    "storage_discard",
    "storage_read_secure",
    "model_network_prepare",
    "model_network_execute",
    "model_network_cancel",
    "model_network_inspect",
    "workspace_authorize",
    "workspace_list",
    "workspace_search",
    "workspace_read",
    "workspace_read_bytes",
    "workspace_apply_patch",
    "workspace_change_path",
    "workspace_list_checkpoints",
    "workspace_preview_rewind",
    "workspace_rewind",
    "workspace_run_command",
    "workspace_cancel_command",
    "workspace_start_background",
    "workspace_read_background",
    "workspace_wait_background",
    "workspace_open_interactive",
    "workspace_write_interactive",
    "workspace_read_interactive",
    "workspace_close_interactive",
    "lease_acquire",
    // 排队等租约，和取消那一次排队。
    "lease_wait",
    "lease_wait_cancel",
    "lease_renew",
    "lease_release",
    "lease_list",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
