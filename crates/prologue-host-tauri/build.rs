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
    "credential_inspect",
    "storage_get",
    "storage_list",
    "storage_commit",
    "storage_remove",
    "storage_purge",
    "storage_read_secure",
    "model_network_prepare",
    "model_network_execute",
    "model_network_cancel",
    "model_network_inspect",
    "workspace_authorize",
    "workspace_list",
    "workspace_search",
    "workspace_read",
    "workspace_apply_patch",
    "workspace_rewind",
    "workspace_run_command",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
