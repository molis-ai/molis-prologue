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
SQLite（`rusqlite` 的 `bundled`），不需要系统装库。存储主密钥在钥匙串里，插件第一次用到时取一次、
缓存在 Rust 进程内存里，从不交给 WebView。0.1.0-rc 之前的本机存储不迁移：
旧的 `records/<kind>/<id>.json` 目录既不读也不动。

插件读 `tauri.conf.json` 里 `plugins["prologue-host-tauri"]` 这一节（不写就全按缺省）。目前只有一项：
`processOutputWindowBytes`——后台命令、交互进程（含 stdio MCP）每一路输出最多留多少字节，只留最新的，
缺省 4 MiB，夹紧到 4 KiB..64 MiB；子进程从不因为没人读而卡住，读慢了丢掉的字节数写在
`droppedBytes` / `stderrDroppedBytes` 里。这一节读不出来（写错类型、不是对象）时按缺省起来，从不让插件起不来；
任何 JSON 数都收、夹紧。`init!()` / `init_granted` 返回的插件类型是
`prologue_host_tauri::HostPlugin<R>`。

```json
{ "plugins": { "prologue-host-tauri": { "processOutputWindowBytes": 8388608 } } }
```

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

`default` 那一档是**最小的**：握手、看钟、按声明出网、写入凭证（只进不
出）、加密落盘、读授权根里的文件。

**要改文件或跑命令，显式再加一档：**

```json
"permissions": [
  "prologue-host-tauri:default",
  "prologue-host-tauri:workspace-write",
  "prologue-host-tauri:workspace-command"
]
```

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

### 三个入口

| 入口 | 给谁 | 带 Node 内建模块吗 |
|---|---|---|
| `@prologue/sdk` | 所有人。核心 + 契约，**不含任何 Host 实现** | 不带 |
| `@prologue/sdk/tauri` | 桌面 WebView | 不带 |
| `@prologue/sdk/node` | Node 侧（脚本、CI、服务端） | 带，**它就是给 Node 的** |

拆开的理由很实际：Host 实现不该让每个消费者都替所有 Host 付代价。把
Node Host 放在根入口里，任何浏览器侧打包都会冒出一串「`node:fs` 已被
externalize」的警告，让人以为哪里配错了——而它其实只是死重量。

## 四、几件容易做错的事

**密钥。** `runtime.credentials.write()` 只进不出。写完你拿到一个引用，
**读不回明文**——JavaScript 里从头到尾没有那串字符。认证头由 Host 在派出
那一刻拼上去。所以：不要试着把 key 存在前端 state 里再传给 SDK；直接把用户
输入的那一次写进去。

**授权根。** 每一次 `workspace.authorize()` 各自成立，**额外目录不会并进
原来那个根**。用户选了两个文件夹就是两个根，档位各自绑在自己那份根上。

**能力四态。** `runtime.capabilities` 里 `present` 才算有。`absent`、
`unavailable`、`undetermined` 一律按缺处理——桌面 Host 现在诚实地把
`sandbox` 报成 `absent`（我们没有 OS 级隔离），把 `resource.intake` 报成
`absent`（桌面原生吸入还没做）。**按缺处理，不要按有写代码。**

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
`EFFECT_PAUSED_FOR_RECONCILE`），直到 App 经 `runtime.effects.reconcile(ref, proof)` 收口。模型经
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
