//! **握手回执报的能力，得是这次构建真的授予的那几档。**
//!
//! `permissions/default.toml` 里 `workspace-write` / `workspace-command` 是**要显式再加的
//! 两档**。授予与否只写在 App 的 capability 文件里，插件运行时问不到（Tauri 的
//! `RuntimeAuthority` 是 crate 私有的）。所以它在**构建期**照 Tauri 的规则从 App 的配置推出来
//! （`capabilities/`、`tauri.conf.json` 里内联的、`app.security.capabilities` 启用名单）：
//! App 的 `build.rs` 调 `prologue_host_contract::grants::emit_host_grants()`，`init!()` 读进来。
//! 这里走同一条链：契约 crate 的那个 helper 读一份真的 App 目录，结果交给插件。

use std::path::{Path, PathBuf};

use prologue_host_contract::grants::{GENERATED_FILE, scan_grants, write_grants};
use serde_json::json;
use tauri::WebviewWindowBuilder;
use tauri::test::{mock_builder, mock_context, noop_assets};

/// 一个临时的 App crate 目录：`capabilities/` 和（可选的）`tauri.conf.json` 按 Tauri 的写法放。
struct Capabilities(PathBuf);

impl Capabilities {
    fn empty() -> Self {
        let dir = std::env::temp_dir().join(format!("prologue-app-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("capabilities")).expect("app dir");
        Self(dir)
    }

    /// `capabilities/desktop/main.json` 里一份 capability。
    fn granting(permissions: &[&str]) -> Self {
        let app = Self::empty();
        app.file(
            "capabilities/desktop/main.json",
            &serde_json::to_string_pretty(&json!({
                "identifier": "main",
                "windows": ["main"],
                "permissions": permissions,
            }))
            .unwrap(),
        );
        app
    }

    fn file(&self, relative: &str, text: &str) -> &Self {
        let path = self.0.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).expect("write app file");
        self
    }

    fn tiers(&self) -> Vec<&'static str> {
        scan_grants(&self.0).expect("read capabilities").tiers
    }
}

impl Drop for Capabilities {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn app_with(
    plugin: prologue_host_tauri::HostPlugin<tauri::test::MockRuntime>,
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
    app_with(prologue_host_tauri::testing::init_granted(
        &capabilities.tiers(),
    ))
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
    let out = capabilities.0.join("out");
    std::fs::create_dir_all(&out).unwrap();
    write_grants(&capabilities.0, &out).expect("write grants");
    let generated = std::fs::read_to_string(out.join(GENERATED_FILE)).unwrap();
    assert_eq!(
        generated.trim(),
        r#"&["workspace-write", "workspace-command"]"#
    );
    // 没有 capabilities/ 也没有 tauri.conf.json 的 App：只有默认档。
    write_grants(Path::new("./no-such-app"), &out).expect("write default");
    assert_eq!(
        std::fs::read_to_string(out.join(GENERATED_FILE))
            .unwrap()
            .trim(),
        "&[]"
    );
}

#[test]
fn inline_capabilities_in_tauri_conf_count() {
    let app = Capabilities::empty();
    app.file(
        "tauri.conf.json",
        &json!({ "app": { "security": { "capabilities": [{
            "identifier": "inline",
            "windows": ["main"],
            "permissions": ["prologue-host-tauri:default", "prologue-host-tauri:workspace-command"],
        }] } } })
        .to_string(),
    );
    assert_eq!(app.tiers(), vec!["workspace-command"]);
    let receipt = shake(&app_granting(&app));
    assert_eq!(capability(&receipt, "workspace.command"), "present");
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
}

#[test]
fn only_the_capabilities_tauri_conf_enables_count() {
    // `app.security.capabilities` 非空时，Tauri 只启用它点了名的那几份。
    let app = Capabilities::empty();
    app.file(
        "capabilities/writer.json",
        &json!({ "identifier": "writer", "permissions": ["prologue-host-tauri:workspace-write"] })
            .to_string(),
    )
    .file(
        "capabilities/runner.json",
        &json!({ "identifier": "runner", "permissions": ["prologue-host-tauri:workspace-command"] })
            .to_string(),
    );
    assert_eq!(app.tiers(), vec!["workspace-write", "workspace-command"]);
    app.file(
        "tauri.conf.json",
        &json!({ "app": { "security": { "capabilities": ["writer"] } } }).to_string(),
    );
    assert_eq!(app.tiers(), vec!["workspace-write"]);
    // 空名单就是全部启用（Tauri 的规则）。
    app.file(
        "tauri.conf.json",
        &json!({ "app": { "security": { "capabilities": [] } } }).to_string(),
    );
    assert_eq!(app.tiers(), vec!["workspace-write", "workspace-command"]);
}

#[test]
fn files_that_are_not_capabilities_do_not_count() {
    let app = Capabilities::empty();
    app.file(
        "capabilities/README.md",
        "Add \"prologue-host-tauri:workspace-write\" to grant writes.",
    )
    .file(
        "capabilities/notes.json",
        &json!({ "note": "prologue-host-tauri:workspace-command" }).to_string(),
    )
    .file(
        "capabilities/main.json",
        &json!({ "identifier": "main", "description": "prologue-host-tauri:workspace-write", "permissions": ["core:default"] })
            .to_string(),
    );
    assert!(app.tiers().is_empty());
    // 读不动的配置文件被点名（构建时给一条警告），按没授予算。
    app.file("capabilities/broken.json", "{ \"permissions\": [");
    let scan = scan_grants(&app.0).unwrap();
    assert!(scan.tiers.is_empty());
    assert_eq!(scan.unreadable.len(), 1);
}

#[test]
fn a_non_utf8_file_is_reported_not_fatal() {
    let app = Capabilities::granting(&["prologue-host-tauri:workspace-write"]);
    std::fs::write(app.0.join("capabilities/legacy.json"), [0xff, 0xfe, 0x00]).unwrap();
    let scan = scan_grants(&app.0).expect("scan does not fail the build");
    assert_eq!(scan.tiers, vec!["workspace-write"]);
    assert_eq!(scan.unreadable.len(), 1);
}

#[test]
fn an_unreadable_tauri_conf_reports_only_the_default_set() {
    // 启用名单读不出来，就说不清哪几份算——不把全部都当授予。
    let app = Capabilities::granting(&[
        "prologue-host-tauri:workspace-write",
        "prologue-host-tauri:workspace-command",
    ]);
    app.file("tauri.conf.json", "{ \"app\": { \"security\": ");
    let scan = scan_grants(&app.0).unwrap();
    assert!(scan.tiers.is_empty());
    assert_eq!(scan.unreadable, vec![app.0.join("tauri.conf.json")]);
    let receipt = shake(&app_granting(&app));
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
}

#[test]
fn json5_and_toml_capabilities_are_read_and_scoping_still_grants() {
    let app = Capabilities::empty();
    app.file(
        "capabilities/main.json5",
        r#"{
  // 只在 Linux 的主窗口上——这一档在这次构建里照样算授予。
  "identifier": "main",
  "windows": ["main"],
  "platforms": ["linux"],
  "permissions": [
    "prologue-host-tauri:default",
    /* 改文件 */ "prologue-host-tauri:workspace-write",
  ],
}"#,
    )
    .file(
        "capabilities/runner.toml",
        "identifier = \"runner\"\nwindows = [\"tools\"]\npermissions = [{ identifier = \"prologue-host-tauri:workspace-command\" }]\n",
    );
    assert_eq!(app.tiers(), vec!["workspace-write", "workspace-command"]);
}

#[test]
fn plain_init_is_the_default_set() {
    // `init()` 就是默认那一档。**换成它不会静默变宽。**
    // 命令层装配走 `testing::init`（同一套命令与装配，钥匙串只落在测试服务名下）。
    let receipt = shake(&app_with(prologue_host_tauri::testing::init()));
    assert_eq!(capability(&receipt, "workspace.write"), "absent");
    assert_eq!(capability(&receipt, "workspace.command"), "absent");
}

#[test]
fn grants_do_not_override_sandbox_or_built_in_intake() {
    // 声明能力表这件事**不给 App 一个把没实现的东西说成有的口**。
    let capabilities = Capabilities::granting(&[
        "prologue-host-tauri:workspace-write",
        "prologue-host-tauri:workspace-command",
    ]);
    let receipt = shake(&app_granting(&capabilities));
    let basic = shake(&app_with(prologue_host_tauri::testing::init()));
    assert_eq!(
        capability(&receipt, "sandbox"),
        capability(&basic, "sandbox")
    );
    assert_eq!(capability(&receipt, "resource.intake"), "present");
    assert_eq!(capability(&basic, "resource.intake"), "present");
}

#[test]
fn handshake_reports_how_egress_really_goes() {
    // Never mutate the environment of concurrent tests.
    if std::env::var_os("PROLOGUE_TEST_EGRESS_ENV").is_none() {
        for mode in ["direct", "system"] {
            let mut child = std::process::Command::new(std::env::current_exe().unwrap());
            child
                .args(["--exact", "handshake_reports_how_egress_really_goes"])
                .env("PROLOGUE_TEST_EGRESS_ENV", mode);
            for name in [
                "all_proxy",
                "ALL_PROXY",
                "http_proxy",
                "https_proxy",
                "HTTPS_PROXY",
                "SSL_CERT_FILE",
                "NODE_EXTRA_CA_CERTS",
            ] {
                child.env_remove(name);
            }
            if mode == "system" {
                child.env("HTTPS_PROXY", "http://127.0.0.1:8443");
            }
            assert!(child.status().unwrap().success());
        }
        return;
    }
    let receipt = shake(&app_with(prologue_host_tauri::testing::init()));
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
    let proxy = if std::env::var("PROLOGUE_TEST_EGRESS_ENV").unwrap() == "system" {
        "system"
    } else {
        "none"
    };
    assert_eq!(
        manifest["enterpriseNetwork"],
        json!({ "proxy": proxy, "trust": "bundled" })
    );
}
