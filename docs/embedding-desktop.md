# 在桌面 App 里嵌 Prologue

写给要在自己的 Tauri 项目里用这套 SDK 的人。**这份文档只讲怎么接线**——
每一块能力做什么、边界在哪，看需求书。

## 三样东西

1. `@prologue/sdk` —— 装在前端。UI-less，它不画任何界面。
2. `prologue-host-tauri` —— Rust 插件。密钥、网络、文件、命令、加密存储的**最终执行者**。
3. 你的 App —— 拥有 UI、产品对象、用户任务。**Prologue 不替你决定文案，也不内置设置页。**

## 一、装 Rust 插件

```toml
# src-tauri/Cargo.toml
[dependencies]
prologue-host-tauri = { path = "../../prologue/crates/prologue-host-tauri" }

[build-dependencies]
prologue-host-contract = { path = "../../prologue/crates/prologue-host-contract", features = ["build"] }
```

```rust
// src-tauri/build.rs：从 capabilities/ 推出这次授予了哪几档，握手照它报。
fn main() {
    prologue_host_contract::grants::emit_host_grants();
    tauri_build::build();
}
```

```rust
// src-tauri/src/lib.rs
tauri::Builder::default()
    .plugin(prologue_host_tauri::init!())
    .run(tauri::generate_context!())
```

加密存储落在 App 数据目录下的一个 `records.sqlite`（WAL），和 Node Host 同一个模型；插件自带
SQLite（`rusqlite` 的 `bundled`），不需要系统装库。存储主密钥与凭据均按受信任的 Tauri `app.config().identifier` 派生独立钥匙串命名空间，插件第一次用到时取一次、缓存在 Rust 进程内存里，从不交给 WebView。

**Host 协议 5.0 成对升级。** 当前 `@prologue/sdk` 与 `prologue-host-tauri` 统一使用 Host 协议 5.0（握手强验 `HOST_PROTOCOL_MAJOR`；混装旧主版本在握手报 `HOST_PROTOCOL_MISMATCH`）。

插件读 `tauri.conf.json` 里 `plugins["prologue-host-tauri"]` 这一节（不写就全按缺省）。共 8 项配置：

- `network`：原生出网与命令联网配置（与 Node Host 对齐）：
  - `proxy`：`{ url, noProxy? }`，仅收 HTTP 代理；省略时自动读进程环境代理（系统代理不接回环或带认证的明文请求）。
  - `extraCaFile`：额外 PEM 根证书路径；省略时读 `NODE_EXTRA_CA_CERTS` / `SSL_CERT_FILE`。
  - `allowedPrivateHosts`：显式放行的内网主机或精确回环主机与端口（云元数据 `169.254.169.254` 永远拦截）。
  - `commandHosts`：命令联网白名单（仅主机或 `host:port`；Rust 端不接收模型提供的名单）。
- `allowCommandEscalation`（`boolean`，默认 `false`）：是否在支持 OS 隔离的 macOS 上逐条审批扩大命令写入范围。
- `commandCaches`（绝对路径数组，默认空）指定额外可写的缓存目录。插件启动时按 Node Host 的同一套规则核对。隔离命令可直接读取、运行主目录等处的普通文件，默认只写工作区、自己的临时目录（`TMPDIR`）和这些缓存。详见[沙箱落地](product/requirements/modules/host/sandbox.md)。
- `processOutputWindowBytes`：后台命令与交互进程（含 stdio MCP）每一路输出最多留多少字节，缺省 4 MiB，夹紧到 `4 B..Number.MAX_SAFE_INTEGER`（`4..9_007_199_254_740_991`）；不反压子进程，读慢丢弃的字节数写在 `droppedBytes` / `stderrDroppedBytes`。
- `foregroundOutputBytes`：前台命令单路 UTF-8 字节上限（省略则完整返回，0 不保留输出）。
- `finishedBackgroundBytes` / `finishedBackgroundCount`：已结束后台命令输出保留量（默认 8 扇窗口 / 256 条，最新一笔始终保留）。

`init!()` / `init_granted` 返回的插件类型是 `prologue_host_tauri::HostPlugin<R>`；配置非法（如显式 `network` 语法错）在装配期拒绝，不会静默降级。

```json
{
  "plugins": {
    "prologue-host-tauri": {
      "processOutputWindowBytes": 8388608,
      "allowCommandEscalation": false,
      "network": {
        "allowedPrivateHosts": ["127.0.0.1:11434"],
        "commandHosts": ["registry.npmjs.org:443"]
      }
    }
  }
}
```

### 原生 Rust 侧辅助入口与伴随二进制

- **受信任原生 Rust 入口**：
  - `prologue_host_tauri::authorize_workspace(app, path)`：App 确认用户已授权后在 Rust 侧直接签发 `WorkspaceGrant`（与 `workspace_authorize` IPC 共用同一根表）。
  - `prologue_host_tauri::set_sandbox_unavailable_consent(app, approved)`：仅在握手报 `sandbox: "absent"` 且取得用户知情同意后调用；传 `false` 撤回，下一次派出前生效，还在跑的命令一并停下；支持隔离时该开关无效。Node Host 的对应入口是 `host.setSandboxUnavailableConsent(approved)`。
  - `prologue_host_tauri::set_command_hosts(app, root_ref, hosts)`：按授权目录替换命令联网白名单（空名单拒绝，不扩张已运行授权）。
- **平台伴随二进制**（位于 `crates/prologue-host-tauri/src/bin/`）：
  - **Linux 命令联网**：使用 `commandHosts` 时，将 `prologue-connect-relay` 与主程序装在同一目录（在命令私有网络命名空间内通过宿主机 Unix socket 转发受控 HTTP CONNECT）。
  - **Windows 进程生命周期**：在 Windows 上获得用户知情同意无沙箱跑命令时，需同目录安装 `prologue-command-job.exe`（通过 Job Object 管控子进程树生命周期；它不是文件/网络沙箱）。

## 二、在 capabilities 里放行

**这一步不能省。** Tauri 的 ACL 是按命令放行的，没放行的命令在窗口里叫
不通——而且报的是「not allowed」，不是「功能没装」。

```json
{
  "identifier": "prologue",
  "windows": ["main"],
  "permissions": ["prologue-host-tauri:default"]
}
```

`default` 那一档是**最小的**：握手、看钟、按声明出网、凭据管理（只进不出及安全元数据枚举）、加密落盘、私有物理日志、工作区监听、原生资源吸入（`resource.intake`）以及读授权根里的文件。

**要改文件、跑命令或独立操作跨进程租约，显式再加对应档：**

```json
"permissions": [
  "prologue-host-tauri:default",
  "prologue-host-tauri:workspace-write",
  "prologue-host-tauri:workspace-command",
  "prologue-host-tauri:leases"
]
```

（`workspace-write` 已包含写路径所需的租约获取/等待/释放；仅独立管理租约元数据时另加 `leases` 档。）

分档不是为了好看：改文件和跑命令的后果和读文件不一样，不该跟着「装上这个
插件」一起获得。**你放行了什么，用户就可能遇到什么。**

握手里的 `workspace.write` / `workspace.command` 跟着这里走：`build.rs` 里那一句照 Tauri 的规则读
`capabilities/` 和 `tauri.conf.json`（`app.security.capabilities` 非空时只算它点了名的、内联的也算），
不用在代码里再写一遍。只开了某一条命令的单项权限不算整档。capability 不是这样写的 App，改用
`prologue_host_tauri::init_granted(&[...])` 直接说清授予了哪几档。

## 三、前端起一个 Runtime

**Host 从它自己的子入口拿。** 根入口是 host-agnostic 的——这样你的 WebView
包不会被拖进 `node:fs`。

```ts
import { createRuntime } from "@prologue/sdk";
import { createTauriHost } from "@prologue/sdk/tauri";

const runtime = await createRuntime({
  app: { appId: "notes.desktop", appVersion: "1.0.0" },
  host: createTauriHost(),
  preset: "local-agent",
  // 出网默认全关。**不声明就一次也出不去。**
  network: { model: true },
  // 两轴正交：沙箱档（posture）× 审批档（approvalPolicy）。
  posture: { sandbox: "workspace-write" },
  // 读和本机写同域默认放行，跑命令问一声，往外送和破坏一律问。
  approvalPolicy: { tier: "ask-external" },
  // 缺这些能力就创建失败，而不是先建出一个少了半截的 Runtime。
  require: ["secrets", "network", "storage", "workspace.read"],
});
```

**App 身份只由握手派生。** 你传的 `app` 是身份声明，隔离是 Host 那边做的
——不是你自己说「我是谁」就算。

### 公开入口

| 入口 | 给谁 | 带 Node 内建模块吗 |
|---|---|---|
| `@prologue/sdk` | 所有人。稳定核心 + 契约，**不含任何 Host 实现** | 不带 |
| `@prologue/sdk/tauri` | 桌面 WebView（`createTauriHost` 与 Host 合同类型） | 不带 |
| `@prologue/sdk/node` | Node 侧（脚本、CI、headless 服务：`createNodeHost`、`createNodeMcpAuthPort`、`DEVELOPMENT_PACKAGE_HOSTS`） | 带，**它就是给 Node 的** |
| `@prologue/sdk/native` | 由原生应用提供模型传输 | 不带 |
| `@prologue/sdk/illustration` | 按需取用绘图技法、生成独立 SVG、解析交互图稿 | 不带 |
| `@prologue/sdk/testing` | 测试替身（`createMemoryHost` 等，不具备原生安全） | 不带 |
| `@prologue/sdk/experimental` | 试验性积木，无稳定性承诺 | 不带 |

拆开的理由很实际：Host 实现不该让每个消费者都替所有 Host 付代价。把
Node Host 放在根入口里，任何浏览器侧打包都会冒出一串「`node:fs` 已被
externalize」的警告，让人以为哪里配错了——而它其实只是死重量（`scripts/clean-consumer.mjs` 与 `live-tree.test.ts` 机械保证根入口、`./experimental`、`./native`、`./illustration` 与 `./tauri` 传递闭包零 `node:` 引用）。

## 四、几件容易做错的事

**密钥。** `runtime.credentials.write()` 只进不出。写完你拿到一个引用，
**读不回明文**——JavaScript 里从头到尾没有那串字符。认证头由 Host 在派出
那一刻拼上去。所以：不要试着把 key 存在前端 state 里再传给 SDK；直接把用户
输入的那一次写进去。

**授权根。** 每一次 `workspace.authorize()` 各自成立，**额外目录不会并进
原来那个根**。用户选了两个文件夹就是两个根，档位各自绑在自己那份根上。

**能力四态与 OS 命令隔离。** `runtime.capabilities` 里只有 `present` 算有，`absent` / `unavailable` / `undetermined` 一律按缺处理：
- `resource.intake`：桌面 Host 已实现并报 `present`（随 `default` 权限档开放）。
- `sandbox`：启动时按当前平台真探——macOS（Seatbelt）与 Linux（`/usr/bin/bwrap` + seccomp BPF，x86_64/aarch64）可用时报 `present`；Windows 或缺少 `bwrap`/受限环境报 `absent`。报 `absent` 时未授权的裸命令会在进程创建前直接报 `HOST_CAPABILITY_MISSING`；App 必须向用户提示风险并在取得明确知情同意后调用原生 `set_sandbox_unavailable_consent(app, true)`（Node Host 为装配选项 `sandboxUnavailable: "user-approved"` 或运行中的 `host.setSandboxUnavailableConsent(true)`）才能运行无沙箱命令；传 `false` 撤回时还在跑的命令一并停下（且该选择永不满足 `require: ["sandbox"]`）。
- `workspace.write` / `workspace.command`：严格按 `capabilities/` 授予档位诚实上报。
- `manifest.enterpriseNetwork`：按 `network.proxy` / `extraCaFile` 及系统环境诚实上报，不硬编码直连。

**审批。** 需要人点的东西以「待处理实体」出现在 `runtime.effects.pendings`
上。四种形态（文本 / 单选 / 确认 / 副作用批准），四种答法（允许 / 调整 /
拒绝 / 稍后）。**「稍后」永远不是批准。** 你的 UI 负责把它画出来并把人的
决定送回来；SDK 不内置任何对话框。

**工具清单是闭集。** 未装配的项**标不可用，不会从清单里消失**。所以别把
「清单里没有」当成「这台机器不会做这件事」——那两件事不一样。

## 五、事件与回执

一次 Run 的事件从 `run.subscribe()` 出来，已终态之后可以按精确引用回放
（`session.replay(run.ref)`），**Provider 调用次数为零**。事件账落盘且加密，
所以**重启之后仍然回放得出来**。

安全摘要挂 `audit`（`createRuntime({ audit })`）。有些失败只能事后报——
例如事件账没落下去——它们走这条路，**不会被吞掉**。

**结果未知的写要由 App 收口。** 一笔写派出去了、回执丢了，它所在的整棵会话树停写（`effect-unknown` 事件、
`EFFECT_PAUSED_FOR_RECONCILE`），直到 App 经 `runtime.effects.reconcile(ref, proof)` 收口，或动手的执行器事后交出它确知的结果（`lateOutcome`）、
Runtime 自己收口。两种都由 `runtime.effects.subscribeSettled` 通知，收口卡片听它撤下。模型经
`session-create` / `session-fork` 建出来的会话算进建它的那棵树：它的未知写停的是那整棵树，
`effect-unknown.rootSession` 是那棵树的根，收口卡片挂在这个根会话下面。Tauri Host 的
`dispatch_settle` 认三种证明：`host-receipt`、`known-not-happened`（`why` 可省），以及人确认已经发生的
`{ kind: "person-confirmed-happened", why? }`（Rust `DispatchProof::PersonConfirmedHappened`，把派出栅栏收成
「已派出、成功、无回执 id」）。插件不用改 capabilities：仍是同一个 `dispatch_settle` 命令。

## 六、`file:` 依赖要先构建

如果你像 消费 App 那样用 `"@prologue/sdk": "file:../prologue/packages/sdk"`，
那 **Prologue 得先构建过**——`exports` 指向 `dist/`，而 `dist/` 不进版本库。

```bash
cd ../prologue && pnpm --filter @prologue/sdk build
```

**不要**在 `tsconfig.json` 里加一条 `paths` 把 `@prologue/sdk` 指到它的
`src/`。那是 deep import：你会用自己的 tsconfig 去编译 Prologue 的 Node 侧
代码（`fetch` 的 Uint8Array body、`ReadableStream` 异步迭代、`findLast`），
必然一堆错——而且那些错看起来像是 SDK 有问题。

## 七、这份 SDK 不做什么

不画界面、不内置设置页、不替你决定文案、不定义你的产品对象、不做后台
调度、不自动上传任何东西。导出会给你一个已脱敏的包，**送不送出去是你的事**。
