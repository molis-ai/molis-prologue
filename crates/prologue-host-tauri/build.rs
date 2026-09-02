const COMMANDS: &[&str] = &[
    "handshake",
    "credential_write",
    "model_network_prepare",
    "model_network_execute",
    "model_network_cancel",
    "model_network_inspect",
    "workspace_authorize",
    "workspace_list",
    "workspace_search",
    "workspace_read",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).build();
}
