//! **握手回执报的能力，得是这次构建真的授予的那几档。**
//!
//! `permissions/default.toml` 里 `workspace-write` / `workspace-command` 是**要显式再加的
//! 两档**。授予与否只写在 App 的 capability 文件里，插件运行时问不到（Tauri 的
//! `RuntimeAuthority` 是 crate 私有的）。所以它在**构建期**从 App 的 `capabilities/` 推出来：
//! App 的 `build.rs` 调 `prologue_host_contract::grants::emit_host_grants()`，`init!()` 读进来。
//! 这里走同一条链：契约 crate 的那个 helper 读一份真的 capability 目录，结果交给插件。

use std::path::{Path, PathBuf};

use prologue_host_contract::grants::{GENERATED_FILE, granted_tiers, write_grants};
use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

/// 一个临时的 App `capabilities/` 目录，里面是一份按 Tauri 写法写的 capability。
struct Capabilities(PathBuf);

impl Capabilities {
    fn granting(permissions: &[&str]) -> Self {
        let dir = std::env::temp_dir()
            .join(format!("prologue-capabilities-{}", uuid::Uuid::new_v4()))
            .join("capabilities");
        std::fs::create_dir_all(dir.join("desktop")).expect("capabilities dir");
        std::fs::write(
            dir.join("desktop").join("main.json"),
            serde_json::to_string_pretty(&json!({
                "identifier": "main",
                "windows": ["main"],
                "permissions": permissions,
            }))
            .unwrap(),
        )
        .expect("capability file");
        Self(dir)
    }

    fn tiers(&self) -> Vec<&'static str> {
        granted_tiers(&self.0).expect("read capabilities")
    }
}

impl Drop for Capabilities {
    fn drop(&mut self) {
        if let Some(parent) = self.0.parent() {
            let _ = std::fs::remove_dir_all(parent);
        }
    }
}

fn app_with(
    plugin: tauri::plugin::TauriPlugin<tauri::test::MockRuntime>,
) -> tauri::App<tauri::test::MockRuntime> {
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
        .plugin(plugin)
        .build(context)
        .expect("build mock app")
}

fn app_granting(capabilities: &Capabilities) -> tauri::App<tauri::test::MockRuntime> {
    app_with(prologue_host_tauri::init_granted(&capabilities.tiers()))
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
    // **默认那一档不含改文件和跑命令**，所以握手不该说有。`init!()` 读的是本 crate 构建期
    // 生成的那份：这里没有 `capabilities/`，所以只有默认档。
    let app = app_with(prologue_host_tauri::init!());
    let receipt = shake(&app);
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
    // 默认档里真的有的那几样照旧报 present。
    assert_eq!(capability(&receipt, "workspace.read"), "present");
    assert_eq!(capability(&receipt, "secrets"), "present");
    assert_eq!(capability(&receipt, "storage"), "present");
}

#[test]
fn default_set_in_capabilities_reports_write_and_command_absent() {
    let capabilities = Capabilities::granting(&["core:default", "prologue-host-tauri:default"]);
    let receipt = shake(&app_granting(&capabilities));
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn declared_write_grant_is_reported() {
    let capabilities = Capabilities::granting(&[
        "prologue-host-tauri:default",
        "prologue-host-tauri:workspace-write",
    ]);
    let receipt = shake(&app_granting(&capabilities));
    assert_eq!(capability(&receipt, "workspace.write"), "present");
    // **只开了写，没开命令。** 两档分开，不连坐。
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn declared_command_grant_is_reported() {
    let capabilities = Capabilities::granting(&[
        "prologue-host-tauri:default",
        "prologue-host-tauri:workspace-command",
    ]);
    let receipt = shake(&app_granting(&capabilities));
    assert_eq!(capability(&receipt, "workspace.command"), "present");
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
}

#[test]
fn a_single_command_permission_is_not_a_whole_tier() {
    // 只放了一条改文件的命令，不等于整档都有：握手不替它说「能写」。
    let capabilities = Capabilities::granting(&["prologue-host-tauri:allow-workspace-apply-patch"]);
    let receipt = shake(&app_granting(&capabilities));
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
}

#[test]
fn build_output_is_the_expression_init_reads() {
    let capabilities = Capabilities::granting(&[
        "prologue-host-tauri:workspace-command",
        "prologue-host-tauri:workspace-write",
    ]);
    let out = capabilities.0.parent().expect("temp root").join("out");
    std::fs::create_dir_all(&out).unwrap();
    write_grants(&capabilities.0, &out).expect("write grants");
    let generated = std::fs::read_to_string(out.join(GENERATED_FILE)).unwrap();
    assert_eq!(
        generated.trim(),
        r#"&["workspace-write", "workspace-command"]"#
    );
    // 没有 capabilities/ 目录的 App：只有默认档。
    write_grants(Path::new("./no-such-capabilities"), &out).expect("write default");
    assert_eq!(
        std::fs::read_to_string(out.join(GENERATED_FILE))
            .unwrap()
            .trim(),
        "&[]"
    );
}

#[test]
fn plain_init_is_the_default_set() {
    // `init()` 就是默认那一档。**换成它不会静默变宽。**
    let receipt = shake(&app_with(prologue_host_tauri::init()));
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn things_this_host_does_not_do_stay_absent() {
    // 声明能力表这件事**不给 App 一个把没实现的东西说成有的口**。
    let capabilities = Capabilities::granting(&[
        "prologue-host-tauri:workspace-write",
        "prologue-host-tauri:workspace-command",
    ]);
    let receipt = shake(&app_granting(&capabilities));
    assert_eq!(capability(&receipt, "sandbox"), "absent");
    assert_eq!(capability(&receipt, "resource.intake"), "absent");
}

#[test]
fn handshake_reports_how_egress_really_goes() {
    let receipt = shake(&app_with(prologue_host_tauri::init()));
    let manifest = &receipt["manifest"];
    assert_eq!(
        manifest["protocol"]["major"],
        prologue_host_contract::HOST_PROTOCOL_MAJOR
    );
    assert_eq!(
        manifest["protocol"]["minor"],
        prologue_host_contract::HOST_PROTOCOL_MINOR
    );
    // 托管在桌面壳里：关窗口就没了。
    assert_eq!(manifest["detached"], false);
    // 显式不走代理，只认内置根。
    assert_eq!(
        manifest["enterpriseNetwork"],
        json!({ "proxy": "none", "trust": "bundled" })
    );
}
