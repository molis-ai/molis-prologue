//! 公开原生授权入口的行为证据。
//!
//! 走 `authorize_workspace`，不走 testing。和 IPC 共用当前插件那份根表。

use serde_json::json;
use std::path::PathBuf;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

const COMMANDS: [&str; 4] = [
    "handshake",
    "workspace_authorize",
    "workspace_list",
    "workspace_read",
];

fn app() -> tauri::App<tauri::test::MockRuntime> {
    let mut context = mock_context(noop_assets());
    let mut allowed = std::collections::BTreeMap::new();
    for command in COMMANDS {
        allowed.insert(
            format!("plugin:prologue-host-tauri|{command}"),
            vec![tauri::utils::acl::resolved::ResolvedCommand {
                windows: vec![glob::Pattern::new("*").unwrap()],
                webviews: vec![glob::Pattern::new("*").unwrap()],
                ..Default::default()
            }],
        );
    }
    *context.runtime_authority_mut() = tauri::ipc::RuntimeAuthority::new(
        Default::default(),
        tauri::utils::acl::resolved::Resolved {
            allowed_commands: allowed,
            ..Default::default()
        },
    );

    mock_builder()
        .plugin(prologue_host_tauri::testing::init())
        .build(context)
        .expect("build mock app")
}

fn app_without_plugin() -> tauri::App<tauri::test::MockRuntime> {
    mock_builder()
        .build(mock_context(noop_assets()))
        .expect("build mock app")
}

fn invoke(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    command: &str,
    payload: serde_json::Value,
) -> Result<serde_json::Value, serde_json::Value> {
    tauri::test::get_ipc_response(
        window,
        tauri::webview::InvokeRequest {
            cmd: format!("plugin:prologue-host-tauri|{command}"),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(payload),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .map(|body| match body {
        tauri::ipc::InvokeResponseBody::Json(text) => {
            serde_json::from_str(&text).unwrap_or(json!(null))
        }
        tauri::ipc::InvokeResponseBody::Raw(bytes) => json!(bytes),
    })
}

fn window(
    app: &tauri::App<tauri::test::MockRuntime>,
) -> tauri::WebviewWindow<tauri::test::MockRuntime> {
    WebviewWindowBuilder::new(app, "main", Default::default())
        .build()
        .expect("window")
}

fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "prologue-grant-{tag}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn public_authorize_uses_the_same_roots_as_ipc() {
    let dir = temp_dir("shared");
    std::fs::write(dir.join("a.ts"), "export const a = 1;\n").unwrap();

    let app = app();
    let handle = app.handle().clone();
    let grant = prologue_host_tauri::authorize_workspace(&handle, dir.clone()).expect("authorize");
    assert!(!grant.display_name.is_empty());
    let receipt = serde_json::to_string(&grant).unwrap();
    assert!(!receipt.contains(&dir.to_string_lossy().to_string()));

    let window = window(&app);
    let file = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": grant.root_ref, "path": "a.ts" }),
    )
    .expect("read");
    assert_eq!(file["text"], "export const a = 1;\n");

    let denied = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": grant.root_ref, "path": "../../../etc/passwd" }),
    )
    .expect_err("should deny");
    assert_eq!(denied["code"], "ROOT_PATH_DENIED");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_directory_rebuilt_at_the_same_path_keeps_its_grant() {
    let parent = temp_dir("rebuild");
    let dir = parent.join("project");
    std::fs::create_dir(&dir).unwrap();
    let app = app();
    let grant = prologue_host_tauri::authorize_workspace(app.handle(), dir.clone()).unwrap();
    std::fs::rename(&dir, parent.join("previous")).unwrap();
    std::fs::create_dir(&dir).unwrap();
    std::fs::write(dir.join("current.txt"), "rebuilt").unwrap();

    let file = invoke(
        &window(&app),
        "workspace_read",
        json!({ "rootRef": grant.root_ref, "path": "current.txt" }),
    )
    .expect("read rebuilt directory");
    assert_eq!(file["text"], "rebuilt");

    std::fs::remove_dir_all(parent).unwrap();
}

#[test]
fn public_authorize_keeps_two_roots_apart() {
    let first = temp_dir("a");
    let second = temp_dir("b");
    std::fs::write(first.join("only-a.ts"), "a\n").unwrap();
    std::fs::write(second.join("only-b.ts"), "b\n").unwrap();

    let app = app();
    let handle = app.handle().clone();
    let grant_a = prologue_host_tauri::authorize_workspace(&handle, first.clone()).expect("a");
    let grant_b = prologue_host_tauri::authorize_workspace(&handle, second.clone()).expect("b");
    assert_ne!(grant_a.root_ref.id, grant_b.root_ref.id);

    let window = window(&app);
    let from_a = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": grant_a.root_ref, "path": "only-a.ts" }),
    )
    .expect("read a");
    assert_eq!(from_a["text"], "a\n");
    let mixed = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": grant_a.root_ref, "path": "only-b.ts" }),
    )
    .expect_err("should not mix");
    assert_eq!(mixed["code"], "ROOT_NOT_FOUND");

    std::fs::remove_dir_all(&first).ok();
    std::fs::remove_dir_all(&second).ok();
}

#[test]
fn public_authorize_fails_clearly_without_leaking_paths() {
    let missing = std::env::temp_dir().join(format!(
        "prologue-grant-missing-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0)
    ));
    let app = app();
    let handle = app.handle().clone();
    let error = prologue_host_tauri::authorize_workspace(&handle, missing.clone()).unwrap_err();
    assert_eq!(error.code(), "ROOT_NOT_FOUND");
    assert!(
        !serde_json::to_string(&error)
            .unwrap()
            .contains(&missing.to_string_lossy().to_string())
    );

    let file = temp_dir("file");
    let not_dir = file.join("note.txt");
    std::fs::write(&not_dir, "not a directory\n").unwrap();
    let error = prologue_host_tauri::authorize_workspace(&handle, not_dir.clone()).unwrap_err();
    assert_eq!(error.code(), "RUNTIME_OPTIONS_INVALID");
    assert!(
        !serde_json::to_string(&error)
            .unwrap()
            .contains(&not_dir.to_string_lossy().to_string())
    );

    std::fs::remove_dir_all(&file).ok();
}

#[test]
fn public_authorize_fails_when_the_plugin_is_missing() {
    let dir = temp_dir("unplugged");
    let app = app_without_plugin();
    let handle = app.handle().clone();
    let error = prologue_host_tauri::authorize_workspace(&handle, dir.clone()).unwrap_err();
    assert_eq!(error.code(), "HOST_TRANSPORT_UNAVAILABLE");
    assert!(
        !serde_json::to_string(&error)
            .unwrap()
            .contains(&dir.to_string_lossy().to_string())
    );
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_new_app_does_not_accept_another_apps_root_ref() {
    let dir = temp_dir("stale");
    std::fs::write(dir.join("a.ts"), "export const a = 1;\n").unwrap();

    let first = app();
    let first_handle = first.handle().clone();
    let grant =
        prologue_host_tauri::authorize_workspace(&first_handle, dir.clone()).expect("authorize");

    let second = app();
    let window = window(&second);
    let denied = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": grant.root_ref, "path": "a.ts" }),
    )
    .expect_err("old grant is not in the new host");
    assert_eq!(denied["code"], "ROOT_NOT_FOUND");

    std::fs::remove_dir_all(&dir).ok();
}
