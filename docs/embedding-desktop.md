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
```

```rust
// src-tauri/src/lib.rs
tauri::Builder::default()
    .plugin(prologue_host_tauri::init())
    .run(tauri::generate_context!())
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

## 三、前端起一个 Runtime

```ts
import { createRuntime, createTauriHost } from "@prologue/sdk";

const runtime = await createRuntime({
  app: { appId: "flyleaf.desktop", appVersion: "1.0.0" },
  host: createTauriHost(),
  preset: "local-agent",
  // 出网默认全关。**不声明就一次也出不去。**
  network: { model: true },
  // 两轴正交：沙箱档 × 审批档。
  posture: { sandbox: "workspace-write", approval: "untrusted" },
  // 缺这些能力就创建失败，而不是先建出一个少了半截的 Runtime。
  require: ["secrets", "network", "storage", "workspace.read"],
});
```

**App 身份只由握手派生。** 你传的 `app` 是身份声明，隔离是 Host 那边做的
——不是你自己说「我是谁」就算。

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

## 六、这份 SDK 不做什么

不画界面、不内置设置页、不替你决定文案、不定义你的产品对象、不做后台
调度、不自动上传任何东西。导出会给你一个已脱敏的包，**送不送出去是你的事**。
