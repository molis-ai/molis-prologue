//! **握手回执报的能力，得是这次构建真的授予的那几档。**
//!
//! 从前那张表是编译期常量，`workspace_write` / `workspace_command` 无条件
//! 报 `present`——而 `permissions/default.toml` 里那两样是**要显式再加的
//! 两档**。于是 Runtime 的 `require` 检查在这台 Host 上永远通过，真正的
//! 拒绝要等到第一次写盘：那时「有没有这个能力」已经被当成「有」用了一路。
//!
//! 消费 App 自己写 capability 文件，所以只有它说得出授予了哪几档。插件
//! 问不到：Tauri 的 `RuntimeAuthority` 是 crate 私有的。

use prologue_host_tauri::HostGrants;
use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

fn app_with(grants: HostGrants) -> tauri::App<tauri::test::MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = format!(
        "prologue.capability.test.{}",
        uuid::Uuid::new_v4().as_u128()
    );
    let mut allowed = std::collections::BTreeMap::new();
    allowed.insert(
        "plugin:prologue-host-tauri|handshake".to_string(),
        vec![tauri::utils::acl::resolved::ResolvedCommand {
            windows: vec![glob::Pattern::new("*").unwrap()],
            webviews: vec![glob::Pattern::new("*").unwrap()],
            ..Default::default()
        }],
    );
    *context.runtime_authority_mut() = tauri::ipc::RuntimeAuthority::new(
        Default::default(),
        tauri::utils::acl::resolved::Resolved {
            allowed_commands: allowed,
            ..Default::default()
        },
    );
    mock_builder()
        .plugin(prologue_host_tauri::testing::init_with_grants(grants))
        .build(context)
        .expect("build mock app")
}

fn shake(app: &tauri::App<tauri::test::MockRuntime>) -> serde_json::Value {
    let window = WebviewWindowBuilder::new(app, "main", Default::default())
        .build()
        .expect("window");
    let body = tauri::test::get_ipc_response(
        &window,
        tauri::webview::InvokeRequest {
            cmd: "plugin:prologue-host-tauri|handshake".into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: tauri::ipc::InvokeBody::Json(
                json!({ "app": { "appId": "acme.app", "appVersion": "1.0.0" } }),
            ),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
    .expect("handshake");
    match body {
        tauri::ipc::InvokeResponseBody::Json(text) => serde_json::from_str(&text).expect("json"),
        other => panic!("unexpected body: {other:?}"),
    }
}

fn capability(receipt: &serde_json::Value, name: &str) -> String {
    receipt["manifest"]["capabilities"][name]
        .as_str()
        .unwrap_or("(missing)")
        .to_string()
}

#[test]
fn default_grants_report_write_and_command_absent() {
    // **默认那一档不含改文件和跑命令**，所以握手不该说有。
    let app = app_with(HostGrants::default_set());
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
    // 默认档里真的有的那几样照旧报 present。
    assert_eq!(capability(&receipt, "workspace.read"), "present");
    assert_eq!(capability(&receipt, "secrets"), "present");
    assert_eq!(capability(&receipt, "storage"), "present");
}

#[test]
fn declared_write_grant_is_reported() {
    let app = app_with(HostGrants::default_set().with_workspace_write());
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "workspace.write"), "present");
    // **只开了写，没开命令。** 两档分开，不连坐。
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn declared_command_grant_is_reported() {
    let app = app_with(HostGrants::default_set().with_workspace_command());
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "workspace.command"), "present");
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
}

#[test]
fn plain_init_is_the_default_set() {
    // `init()` 就是默认那一档。**换成它不会静默变宽。**
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = format!(
        "prologue.capability.plain.{}",
        uuid::Uuid::new_v4().as_u128()
    );
    let mut allowed = std::collections::BTreeMap::new();
    allowed.insert(
        "plugin:prologue-host-tauri|handshake".to_string(),
        vec![tauri::utils::acl::resolved::ResolvedCommand {
            windows: vec![glob::Pattern::new("*").unwrap()],
            webviews: vec![glob::Pattern::new("*").unwrap()],
            ..Default::default()
        }],
    );
    *context.runtime_authority_mut() = tauri::ipc::RuntimeAuthority::new(
        Default::default(),
        tauri::utils::acl::resolved::Resolved {
            allowed_commands: allowed,
            ..Default::default()
        },
    );
    let app = mock_builder()
        .plugin(prologue_host_tauri::testing::init())
        .build(context)
        .expect("build mock app");
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn things_this_host_does_not_do_stay_absent() {
    // 声明能力表这件事**不给 App 一个把没实现的东西说成有的口**。
    let app = app_with(
        HostGrants::default_set()
            .with_workspace_write()
            .with_workspace_command(),
    );
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "sandbox"), "absent");
    assert_eq!(capability(&receipt, "resource.intake"), "absent");
}
