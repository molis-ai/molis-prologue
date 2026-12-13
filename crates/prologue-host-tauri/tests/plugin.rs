//! **命令层**的行为证据。
//!
//! 这些走真正的 Tauri 插件与命令分发（`mock_builder` 给出一个无窗口的
//! app），所以它们证明的是「JS 侧发过来的那条调用真的能落到原生实现」——
//! 而不只是原生函数本身能跑。

use serde_json::json;
use tauri::test::{mock_builder, mock_context, noop_assets};
use tauri::{Manager, WebviewWindowBuilder};

/// 这个插件对外的全部命令。ACL 要逐条放行。
const COMMANDS: [&str; 14] = [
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
    "workspace_authorize",
    "workspace_read",
    "workspace_apply_patch",
];

fn app() -> tauri::App<tauri::test::MockRuntime> {
    app_allowing(
        COMMANDS
            .iter()
            .copied()
            .chain([
                "workspace_list",
                "workspace_rewind",
                "workspace_run_command",
                "sandbox_declare",
                "workspace_change_path",
                "workspace_read_bytes",
                "workspace_start_background",
                "workspace_open_interactive",
                "workspace_write_interactive",
                "workspace_close_interactive",
                "workspace_cancel_command",
            ])
            .chain([
                "model_network_prepare",
                "model_network_execute",
                "model_network_cancel",
                "model_network_inspect",
            ])
            .chain([
                "lease_acquire",
                "lease_renew",
                "lease_release",
                "lease_list",
            ])
            .chain(["credential_delete"]),
    )
}

fn app_allowing(
    commands: impl IntoIterator<Item = &'static str>,
) -> tauri::App<tauri::test::MockRuntime> {
    // mock app 没有 capabilities/ 目录，Tauri 的 ACL 会挡住插件命令。
    // 这里手搓一份**只给测试用**的放行表——线上的那份仍由消费 App
    // 自己在 `capabilities/` 里写，这里不替它决定。
    //
    // 每次一个新的 identifier，避免落到用户默认的 Application Support。
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier =
        format!("prologue.lease.test.{}", uuid::Uuid::new_v4().as_u128());
    let mut allowed = std::collections::BTreeMap::new();
    for command in commands {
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

    // 测试装配：同一套命令，凭据和存储密钥只落在测试服务名下。
    mock_builder()
        .plugin(prologue_host_tauri::testing::init())
        .build(context)
        .expect("build mock app")
}

/// 经命令层写下的那一把：测试怎么结束（断言失败也算），都经命令层删掉。
struct WrittenOverIpc<'a> {
    window: &'a tauri::WebviewWindow<tauri::test::MockRuntime>,
    credential_ref: serde_json::Value,
}

impl Drop for WrittenOverIpc<'_> {
    fn drop(&mut self) {
        let _ = invoke(
            self.window,
            "credential_delete",
            json!({ "credentialRef": self.credential_ref }),
        );
    }
}

/// 经真实命令分发调一次插件命令。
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

#[test]
fn handshake_reports_an_honest_capability_table() {
    let app = app();
    let window = window(&app);

    let receipt = invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");

    // 身份由握手派生，App 传不进来。
    assert!(
        receipt["ownerSubjectId"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
    );
    assert!(
        receipt["runtimeInstanceId"]
            .as_str()
            .is_some_and(|s| !s.is_empty())
    );

    let caps = &receipt["manifest"]["capabilities"];
    // 有的报 present。
    for present in ["secrets", "network", "clock", "storage", "workspace.read"] {
        assert_eq!(caps[present], "present", "{present}");
    }
    // **没有 OS 级隔离就诚实报 absent**——不假称有。
    assert_eq!(caps["sandbox"], "absent");

    // 单调钟真的在走，不是硬编码 0。
    let baseline = receipt["clockBaseline"]["monotonicMs"]
        .as_f64()
        .expect("monotonic");
    let later = invoke(&window, "read_clock", json!({})).expect("clock")["monotonicMs"]
        .as_f64()
        .expect("monotonic");
    assert!(later >= baseline);
}

#[test]
fn handshake_refuses_an_empty_app_identity() {
    let app = app();
    let window = window(&app);
    let error = invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "", "appVersion": "0.1.0" } }),
    )
    .expect_err("should refuse");
    assert_eq!(error["code"], "RUNTIME_OPTIONS_INVALID");
}

#[test]
fn storage_list_command_returns_a_page_and_consumes_the_cursor_argument() {
    let app = app();
    let window = window(&app);
    invoke(&window, "storage_commit", json!({ "kind": "page-notes", "id": "a", "expectedVersion": 0, "metadata": {}, "secureBody": null })).expect("seed");
    let page = invoke(
        &window,
        "storage_list",
        json!({ "kind": "page-notes", "limit": 1, "cursor": null }),
    )
    .expect("list page");
    assert_eq!(page["records"][0]["id"], "a");
    assert_eq!(page["cost"]["scanned"], 1);
    assert_eq!(page["cost"]["directoryEntries"], 0);
    assert_eq!(page["cost"]["metadataReads"], 1);
    assert_eq!(page["cost"]["directoryTraversal"], "bounded");
    assert!(page.get("cursor").is_none());
    let error = invoke(
        &window,
        "storage_list",
        json!({ "kind": "page-notes", "limit": 1, "cursor": "../invalid" }),
    )
    .expect_err("cursor is validated, not ignored");
    assert_eq!(error["code"], "STORAGE_KEY_INVALID");
    std::fs::remove_dir_all(app.path().app_data_dir().expect("isolated app directory")).unwrap();
}

#[test]
fn egress_is_denied_until_it_is_allowed() {
    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");

    // 经命令层写一把真钥匙串（测试服务名）。钥匙串开不出来就失败，不跳过。
    let credential = invoke(
        &window,
        "credential_write",
        json!({ "label": "probe", "secret": b"sk-probe".to_vec() }),
    )
    .expect("credential_write through the command layer");
    let _written = WrittenOverIpc {
        window: &window,
        credential_ref: credential["ref"].clone(),
    };
    // C-02：过了 IPC 边界的回执里也没有明文。
    assert!(
        !serde_json::to_string(&credential)
            .unwrap()
            .contains("sk-probe")
    );

    // 还没放行：出网准备必须被拒。
    let denied = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": "https://api.example.com/v1",
            "credentialRef": credential["ref"],
            "body": "e30=",
            "timeoutMs": 1000,
            "authScheme": "x-api-key",
            "extraHeaders": {}
        } }),
    )
    .expect_err("should deny");
    assert_eq!(denied["code"], "NETWORK_CHANNEL_DENIED");

    // 放行之后，私网地址仍然被地址闸挡住。
    invoke(
        &window,
        "network_allow",
        json!({ "model": true, "web": false, "mcp": false, "hook": false, "loopback": false }),
    )
    .expect("allow");
    let blocked = invoke(
        &window,
        "model_network_prepare",
        json!({ "request": {
            "channel": "model",
            "endpoint": "https://169.254.169.254/latest/meta-data",
            "credentialRef": credential["ref"],
            "body": "e30=",
            "timeoutMs": 1000,
            "authScheme": "x-api-key",
            "extraHeaders": {}
        } }),
    )
    .expect_err("should deny");
    assert_eq!(blocked["code"], "NETWORK_TARGET_DENIED");
}

#[test]
fn workspace_reads_stay_inside_the_authorized_root() {
    let dir = std::env::temp_dir().join(format!("prologue-plugin-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.ts"), "export const a = 1;\n").unwrap();

    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");

    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    let file = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "a.ts" }),
    )
    .expect("read");
    assert!(
        file["text"]
            .as_str()
            .unwrap()
            .contains("export const a = 1;")
    );

    let text = format!("A📎\n{}\nlast line\n", "content".repeat(350_000));
    std::fs::write(dir.join("log.txt"), &text).unwrap();
    let last = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "log.txt", "lines":{"from":"tail","take":1} }),
    )
    .expect("tail");
    assert_eq!(last["text"], "last line");
    assert_eq!(
        last["range"],
        json!({"firstLine":3,"lastLine":3,"totalLines":3,"truncated":true})
    );
    let prefix = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "log.txt", "previewBytes":4 }),
    )
    .expect("UTF-8 preview");
    assert_eq!(prefix["text"], "A");
    assert_eq!(
        prefix["range"],
        json!({"firstLine":1,"lastLine":1,"totalLines":3,"truncated":true,"partialFirstLine":true})
    );
    assert_eq!(prefix["digest"], last["digest"]);
    let limited = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "log.txt", "maxBytes":64 }),
    )
    .expect_err("explicit maximum");
    assert_eq!(limited["code"], "WORKSPACE_TOO_LARGE");

    // 越根失败。
    let denied = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "../../../etc/passwd" }),
    )
    .expect_err("should deny");
    assert_eq!(denied["code"], "ROOT_PATH_DENIED");

    // 受保护元数据：拒绝理由**诚实**——不说「越根」。
    let protected = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": ".git/config" }),
    )
    .expect_err("should deny");
    assert_eq!(protected["code"], "ROOT_PATH_PROTECTED");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn patches_and_commands_round_trip_through_the_command_layer() {
    let dir = std::env::temp_dir().join(format!("prologue-plugin-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.ts"), "export const a = 1;\n").unwrap();

    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"workspace-write"}),
    )
    .expect("declare writes");
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    // 基础内容对得上：真的改到磁盘。
    let receipt = invoke(
        &window,
        "workspace_apply_patch",
        json!({
            "rootRef": root_ref,
            "path": "a.ts",
            "baseExists": true,
            "baseText": "export const a = 1;\n",
            "nextText": "export const a = 2;\n"
        }),
    )
    .expect("apply");
    assert_eq!(
        std::fs::read_to_string(dir.join("a.ts")).unwrap(),
        "export const a = 2;\n"
    );

    // 基础内容不对：冲突，且不覆盖。
    let conflict = invoke(
        &window,
        "workspace_apply_patch",
        json!({
            "rootRef": root_ref,
            "path": "a.ts",
            "baseExists": true,
            "baseText": "something else\n",
            "nextText": "clobbered\n"
        }),
    )
    .expect_err("should conflict");
    assert_eq!(conflict["code"], "PATCH_BASE_CHANGED");
    assert_eq!(
        std::fs::read_to_string(dir.join("a.ts")).unwrap(),
        "export const a = 2;\n"
    );

    // 回退还原。
    invoke(
        &window,
        "workspace_rewind",
        json!({ "rootRef": root_ref, "checkpointId": receipt["checkpointId"] }),
    )
    .expect("rewind");
    assert_eq!(
        std::fs::read_to_string(dir.join("a.ts")).unwrap(),
        "export const a = 1;\n"
    );

    // 命令真的跑起来。
    let ran = invoke(
        &window,
        "workspace_run_command",
        json!({
            "rootRef": root_ref,
            "executable": "echo",
            "argv": ["hello"],
            "cwd": ".",
            "envAllowlist": ["PATH"],
            "timeoutMs": 5000
        }),
    )
    .expect("run");
    assert_eq!(ran["exitCode"], 0);
    assert_eq!(ran["stdout"].as_str().unwrap().trim(), "hello");

    std::fs::remove_dir_all(&dir).ok();
}

/// `W-02`：`.prologue` 是项目自己的配置，能读能写；`.git` 照旧连写都拒（`C-03`）。和 Node Host 同一条规则。
#[test]
fn project_config_dirs_are_writable_but_git_is_not() {
    let dir = std::env::temp_dir().join(format!("prologue-plugin-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(dir.join(".prologue")).unwrap();
    std::fs::create_dir_all(dir.join(".git/hooks")).unwrap();
    std::fs::write(dir.join(".prologue/instructions.md"), "old\n").unwrap();
    std::fs::write(dir.join(".git/config"), "[core]\n").unwrap();

    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"workspace-write"}),
    )
    .expect("declare writes");
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    let read = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": ".prologue/instructions.md" }),
    )
    .expect("read .prologue");
    assert_eq!(read["text"], "old\n");
    invoke(
        &window,
        "workspace_apply_patch",
        json!({
            "rootRef": root_ref,
            "path": ".prologue/instructions.md",
            "baseExists": true,
            "baseText": "old\n",
            "nextText": "new\n"
        }),
    )
    .expect("write .prologue");
    assert_eq!(
        std::fs::read_to_string(dir.join(".prologue/instructions.md")).unwrap(),
        "new\n"
    );

    for (path, base_exists, base) in [
        (".git/config", true, "[core]\n"),
        (".git/hooks/pre-commit", false, ""),
    ] {
        let refused = invoke(
            &window,
            "workspace_apply_patch",
            json!({
                "rootRef": root_ref,
                "path": path,
                "baseExists": base_exists,
                "baseText": base,
                "nextText": "pwned\n"
            }),
        )
        .expect_err("git stays protected");
        assert_eq!(refused["code"], "ROOT_PATH_PROTECTED", "{path}");
    }
    assert_eq!(
        std::fs::read_to_string(dir.join(".git/config")).unwrap(),
        "[core]\n"
    );
    assert!(!dir.join(".git/hooks/pre-commit").exists());

    std::fs::remove_dir_all(&dir).ok();
}

/// 单一写主人：根里装着 Host 自己的存储（App 私有数据目录下的 `store`）时，读、写、授权都进不去；
/// 旁边的照常。和 Node Host 同一条规则（按真实路径，与目录名无关）。
#[test]
fn the_host_store_is_unreachable_through_a_root_that_contains_it() {
    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"workspace-write"}),
    )
    .expect("declare writes");
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    let data = app.path().app_data_dir().expect("app data dir");
    std::fs::create_dir_all(data.join("store")).unwrap();
    std::fs::write(data.join("store/probe.txt"), "STORE_ONLY_TOKEN\n").unwrap();
    std::fs::write(data.join("other.txt"), "sibling\n").unwrap();
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": data.to_string_lossy() }),
    )
    .expect("authorize the data dir");
    let root_ref = grant["ref"].clone();

    for (command, args) in [
        (
            "workspace_read",
            json!({ "rootRef": root_ref, "path": "store/probe.txt" }),
        ),
        (
            "workspace_read",
            json!({ "rootRef": root_ref, "path": "store/missing.txt" }),
        ),
        (
            "workspace_list",
            json!({ "rootRef": root_ref, "path": "store" }),
        ),
        (
            "workspace_apply_patch",
            json!({ "rootRef": root_ref, "path": "store/new.txt", "baseExists": false, "baseText": "", "nextText": "x" }),
        ),
        (
            "workspace_apply_patch",
            json!({ "rootRef": root_ref, "path": "store/probe.txt", "baseExists": true, "baseText": "STORE_ONLY_TOKEN\n", "nextText": "x" }),
        ),
        (
            "workspace_read_bytes",
            json!({ "rootRef": root_ref, "path": "store/probe.txt", "offset": 0, "length": 4 }),
        ),
        (
            "workspace_change_path",
            json!({ "rootRef": root_ref, "path": "other.txt", "to": "store/moved.txt" }),
        ),
        (
            "workspace_authorize",
            json!({ "path": data.join("store").to_string_lossy() }),
        ),
    ] {
        let refused = invoke(&window, command, args).expect_err("the store stays the Host's");
        assert_eq!(refused["code"], "ROOT_PATH_PROTECTED", "{command}");
    }
    assert_eq!(
        std::fs::read_to_string(data.join("store/probe.txt")).unwrap(),
        "STORE_ONLY_TOKEN\n"
    );
    assert!(!data.join("store/new.txt").exists());
    let sibling = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "other.txt" }),
    )
    .expect("a sibling of the store reads");
    assert_eq!(sibling["text"], "sibling\n");
    // 存储目录还没建出来（这里删掉它来模拟）时，往它里面写照样拒：按完整路径判，不靠它先存在。
    std::fs::remove_dir_all(data.join("store")).unwrap();
    let early = invoke(
        &window,
        "workspace_apply_patch",
        json!({ "rootRef": root_ref, "path": "store/x/new.txt", "baseExists": false, "baseText": "", "nextText": "x" }),
    )
    .expect_err("writing into a store that is not there yet");
    assert_eq!(early["code"], "ROOT_PATH_PROTECTED");
    assert!(!data.join("store").exists());
    cleanup_app_data(&app);
}

/// `C-03`：点名一条链到真凭据的路径（`dist/cfg -> ../.env`）也读不到、写不进——按真实路径再判。
/// 模板（`.env.example`）不是凭据，链过去照读。和 Node Host 同一条规则。
#[test]
fn a_symlink_to_a_credential_file_is_refused_by_its_real_path() {
    let dir = std::env::temp_dir().join(format!("prologue-plugin-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(dir.join("dist")).unwrap();
    std::fs::write(dir.join(".env"), "SECRET_TOKEN=must-not-be-seen\n").unwrap();
    std::fs::write(dir.join(".env.example"), "API_KEY=\n").unwrap();
    std::os::unix::fs::symlink(dir.join(".env"), dir.join("dist/cfg")).unwrap();
    std::os::unix::fs::symlink(dir.join(".env.example"), dir.join("dist/example")).unwrap();

    let app = app();
    let window = window(&app);
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"workspace-write"}),
    )
    .expect("declare writes");
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({ "path": dir.to_string_lossy() }),
    )
    .expect("authorize");
    let root_ref = grant["ref"].clone();

    let read = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "dist/cfg" }),
    )
    .expect_err("credential via symlink");
    assert_eq!(read["code"], "ROOT_PATH_PROTECTED");
    let write = invoke(
        &window,
        "workspace_apply_patch",
        json!({
            "rootRef": root_ref,
            "path": "dist/cfg",
            "baseExists": true,
            "baseText": "SECRET_TOKEN=must-not-be-seen\n",
            "nextText": "pwned\n"
        }),
    )
    .expect_err("credential via symlink");
    assert_eq!(write["code"], "ROOT_PATH_PROTECTED");
    assert_eq!(
        std::fs::read_to_string(dir.join(".env")).unwrap(),
        "SECRET_TOKEN=must-not-be-seen\n"
    );
    let template = invoke(
        &window,
        "workspace_read",
        json!({ "rootRef": root_ref, "path": "dist/example" }),
    )
    .expect("a template reads");
    assert_eq!(template["text"], "API_KEY=\n");

    std::fs::remove_dir_all(&dir).ok();
}

fn cleanup_app_data(app: &tauri::App<tauri::test::MockRuntime>) {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[test]
fn leases_round_trip_through_the_command_layer() {
    let app = app();
    let window = window(&app);

    let held = invoke(
        &window,
        "lease_acquire",
        json!({ "resource": "patch:/a.ts", "ttlMs": 60_000 }),
    )
    .expect("acquire");
    assert_eq!(held["resource"], "patch:/a.ts");
    assert!(held["id"].as_str().is_some_and(|s| s.starts_with("lease-")));
    assert!(
        held["holder"]
            .as_str()
            .is_some_and(|s| s.starts_with("pid-"))
    );
    assert!(held["expiresAtMs"].as_u64().is_some());

    let blocked = invoke(
        &window,
        "lease_acquire",
        json!({ "resource": "patch:/a.ts", "ttlMs": 60_000 }),
    )
    .expect_err("held");
    assert_eq!(blocked["code"], "LEASE_HELD");

    let listed = invoke(&window, "lease_list", json!({})).expect("list");
    assert!(listed.as_array().is_some_and(|rows| {
        rows.iter()
            .any(|row| row["resource"] == "patch:/a.ts" && row["expired"] == false)
    }));

    let renewed = invoke(
        &window,
        "lease_renew",
        json!({ "leaseId": held["id"], "ttlMs": 60_000 }),
    )
    .expect("renew");
    assert_eq!(renewed["id"], held["id"]);

    invoke(&window, "lease_release", json!({ "leaseId": held["id"] })).expect("release");
    invoke(
        &window,
        "lease_acquire",
        json!({ "resource": "patch:/a.ts", "ttlMs": 60_000 }),
    )
    .expect("reacquire");

    let invalid = invoke(
        &window,
        "lease_acquire",
        json!({ "resource": "", "ttlMs": 1000 }),
    )
    .expect_err("empty resource");
    assert_eq!(invalid["code"], "RUNTIME_OPTIONS_INVALID");

    cleanup_app_data(&app);
}

#[test]
fn lease_commands_are_denied_without_acl() {
    let app = app_allowing(["handshake"]);
    let window = window(&app);
    invoke(
        &window,
        "handshake",
        json!({ "app": { "appId": "prologue.harness", "appVersion": "0.1.0" } }),
    )
    .expect("handshake");
    invoke(
        &window,
        "lease_acquire",
        json!({ "resource": "patch:/a.ts", "ttlMs": 60_000 }),
    )
    .expect_err("acl");
    cleanup_app_data(&app);
}

#[test]
fn sys17_read_only_refuses_files_processes_and_interactive_input_without_effects() {
    let dir = std::env::temp_dir().join(format!("prologue-sys17-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.txt"), "before").unwrap();
    let app = app();
    let window = window(&app);
    let grant = invoke(
        &window,
        "workspace_authorize",
        json!({"path":dir.to_string_lossy()}),
    )
    .unwrap();
    let root = &grant["ref"];
    let patch = json!({"rootRef":root,"path":"a.txt","baseExists":true,"baseText":"before","nextText":"after"});
    let command = json!({"rootRef":root,"executable":"touch","argv":["spawned"],"cwd":".","envAllowlist":["PATH"],"timeoutMs":3000,"commandId":"blocked"});
    for (name, payload) in [
        ("workspace_apply_patch", patch.clone()),
        (
            "workspace_change_path",
            json!({"rootRef":root,"path":"a.txt","to":"moved.txt"}),
        ),
        ("workspace_run_command", command.clone()),
        ("workspace_start_background", command.clone()),
        ("workspace_open_interactive", command.clone()),
    ] {
        assert_eq!(
            invoke(&window, name, payload).unwrap_err()["code"],
            "COMMAND_DENIED",
            "{name}"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("a.txt")).unwrap(),
            "before"
        );
        assert!(!dir.join("moved.txt").exists());
        assert!(!dir.join("spawned").exists());
    }
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"workspace-write"}),
    )
    .unwrap();
    let receipt = invoke(&window, "workspace_apply_patch", patch).unwrap();
    assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "after");
    let interactive = json!({"rootRef":root,"executable":"python3","argv":["-c","import sys; from pathlib import Path; line=sys.stdin.readline(); Path('input').write_text(line)"],"cwd":".","envAllowlist":["PATH"],"commandId":"interactive"});
    invoke(&window, "workspace_open_interactive", interactive).unwrap();
    // A process waiting for input must not hold the posture lock for its lifetime.
    invoke(&window, "sandbox_declare", json!({"posture":"read-only"})).unwrap();
    assert_eq!(
        invoke(
            &window,
            "workspace_write_interactive",
            json!({"sessionId":"interactive","text":"must not arrive\n"})
        )
        .unwrap_err()["code"],
        "COMMAND_DENIED"
    );
    assert!(!dir.join("input").exists());
    assert_eq!(
        invoke(
            &window,
            "workspace_rewind",
            json!({"rootRef":root,"checkpointId":receipt["checkpointId"]})
        )
        .unwrap_err()["code"],
        "COMMAND_DENIED"
    );
    assert_eq!(std::fs::read_to_string(dir.join("a.txt")).unwrap(), "after");
    invoke(
        &window,
        "workspace_close_interactive",
        json!({"sessionId":"interactive"}),
    )
    .unwrap();
    invoke(
        &window,
        "sandbox_declare",
        json!({"posture":"danger-full-access"}),
    )
    .unwrap();
    invoke(&window, "workspace_run_command", command).unwrap();
    assert!(dir.join("spawned").exists());
    invoke(
        &window,
        "workspace_rewind",
        json!({"rootRef":root,"checkpointId":receipt["checkpointId"]}),
    )
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("a.txt")).unwrap(),
        "before"
    );
    std::fs::remove_dir_all(dir).unwrap();
    cleanup_app_data(&app);
}
