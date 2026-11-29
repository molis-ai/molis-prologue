# 扩展缝清单

> 集合：程序（不是产品场景）
> 这不是需求分册，也不定义任何新功能。它只回答一件事：**一个 App 想扩展这套 SDK，一共有哪几个口子。**

## 为什么要有这张表

[AGENTS.md §3.7](../../../../AGENTS.md) 把可插拔分成四层。层次说清楚了，但**具体有哪几个口子**散在二十来个文件里——想接一个新东西的人得先读完那二十来个文件才知道有没有现成的口。

散着还有第二个问题：新加一个口子的人不会记得回来登记，于是这张表会慢慢和现实脱节。所以 `extension-seams.test.ts` 逐行核它——**代码里每一个标了「App 提供 / 插件缝」的口，都得在这张表上**，反过来表上每一个落点都得真的打得开。

## 三层口子

按「**怎么交进去**」分，不按模块分：

### 一、槽：换掉一段执行逻辑

闭集，见 `runtime/core/slots.ts` 的 `SLOT_NAMES`。**装配回执上看得见现在装的是哪一份**（`runtime.assembly.slots`）——内置、App 换过、还是明确关掉。

| 槽 | 换的是 | 不给会怎样 |
| --- | --- | --- |
| `model-protocol` | 一份协议 adapter | 那个协议不可用 |
| `host` | 原生能力（**由装配根填，App 传 `createRuntime({ host })`**） | 建不起来 |
| `agent-loop` | 一轮怎么编排 | 用内置那份循环 |
| `context-pack` | 这一轮装什么进上下文 | 用内置那套打包 |
| `context-compaction` | 怎么压 | 用内置那套 |
| `memory-recaller` | 长期记忆怎么召回 | 关键词召回（没有向量化） |
| `memory-extractor` | 从材料里提炼候选 | **明确不可用**，提炼次数为零 |
| `tool-executor` | 工具怎么执行 | 用内置系统工具执行器 |
| `collaboration` | 怎么派活 | 用内置会话编排面 |
| `guardrail` | 放不放行这一段输入/输出 | **照实报 `unavailable`**，不给「默认放行」的假护栏 |
| `hook-transport` | 钩子怎么送出去 | 那条路不可用 |
| `document-parser` | PDF / PPTX 一类怎么解析 | **明确不可用**，解析次数为零 |
| `exporter` | 审计投影往哪儿送（OTel、日志、文件……） | **明确不可用**，调用次数为零；`audit` 注入口照旧 |

### 二、构造参数：装配根上挂一次

| 参数 | 交的是 | 不给会怎样 |
| --- | --- | --- |
| `host` | 这台机器的原生能力 | 建不起来 |
| `slots` | 上面那十三槽 | 全用内置 |
| `extractor` | 按提示从网页抽取 | **明确不可用**，不回落成整页注入 |
| `onRunSettled` | 终态通知落到哪 | 不通知（档位再高也没人接） |
| `onModelRequest` | Agent 运行每一次模型请求在结局定下时交给 App：交给 Host 的原字节（附件仍是占位）、这一跑与会话、调用号（同 `usage-recorded`）、目标与结局 | 不复制请求体，什么都不交；只覆盖循环自己的轮次：压缩摘要、循环外的单次调用、下载回复里的图片不在内；准备阶段就被 Host 拒绝或这一跑关掉的请求没有调用号，也不交；地址只交协议、主机与路径 |
| `onQueuedWork` | 后台队列到点跑什么 | 到点是一次**明确失败**，不是静默不跑 |
| `vectorRecall` | 向量召回后端 | 退关键词，**回执如实说没向量化** |
| `surfaces` | 浏览器/桌面控制的截图策略、脱敏器和上限 | 用默认：截图**脱敏**，而脱敏器没装就是截图**明确不可用** |
| `imageAdapters` | 出图的协议实现（同名的覆盖内置那份） | 只有内置那条 OpenAI 兼容线；点名别的协议**明确不可用**，不悄悄换一条线 |

### 三、模块窄口：那一册自己收

这几样不走 `createRuntime`，由用到它的那一册直接收——因为它们是**那一件事**的实现，不是整台 Runtime 的配置。

| 口 | 落点 | 交的是 | 不给会怎样 |
| --- | --- | --- | --- |
| `DataSourceDriver` | `packages/sdk/src/data-source/core/registry.ts` | 一套数据库驱动（`read` / `explain` / `mutate` 都可选） | 登记不上；缺哪一样就那一样明确失败 |
| `UiSurface` | `packages/sdk/src/ui-control/core/control.ts` | 一台能被观察和操作的浏览器或桌面（挂在 `runtime.surfaces.attach`；要报 `identity` 和 `scope` **两样**——前者精确不外流，后者粗粒度进回执） | 一台都没挂就没有目标可观察；`surface-list` 照实回空，不是一次失败 |
| `redactScreenshot` | `packages/sdk/src/ui-control/core/control.ts` | 截图脱敏器 | 截图**明确不可用**（默认脱敏），不是悄悄给原图 |
| `Reviewer` | `packages/sdk/src/orchestration/core/refine.ts` | 隔离评审者 | 这一档就是没打开，`open` 当场失败 |
| `Harness` | `packages/sdk/src/orchestration/core/harness.ts` | 另一种本机执行循环 | 用内置那份；选一台不在的**失败，不悄悄回落** |
| `QueueDeps.runner` | `packages/sdk/src/orchestration/core/queue.ts` | 后台任务到点跑什么 | 到点明确失败 |
| `CatalogReader` | `packages/sdk/src/plugin/core/catalog.ts` | 去列一遍目录源 | 列不出来 |
| `InstallDeps.fetch` | `packages/sdk/src/plugin/core/install.ts` | 去取一包（**只把字节拿回来，不许执行包里任何东西**） | 取不回来就装不上，而且**零执行 payload** |
| `InstallDeps.scan` | `packages/sdk/src/plugin/core/install.ts` | 内容扫描（**可选**） | 不扫；摘要那一关照样过 |
| `DomainRegistrar` | `packages/sdk/src/plugin/core/install.ts` | 各域真正的运行时登记表（`admit` / `withdraw`；不是权限层，停用卸载不撤授权） | 那一域收不到贡献 |
| `PackTool.executor` | `packages/sdk/src/scenario-pack/core/pack.ts` | 场景包贡献的工具的执行器 | 那一样**留在目录里但报不可用** |
| `ModelAdapter` | `packages/sdk/src/model/core/adapter.ts` | 一份协议 adapter（也是 `model-protocol` 那一槽收的东西） | 那个协议不可用 |
| `ImageAdapter` | `packages/sdk/src/model/core/image.ts` | 一份**出图**协议（和上面那份平级，两张表各自独立：消息形状、解析、计费单位都不同） | 那个协议不可用；SDK 自带的那条 OpenAI 兼容线仍在 |
| `FunctionContract` | `packages/sdk/src/function/core/contract.ts` | 函数形状怎么算合法 | 那个函数登记不上 |
| `AppData` 升级步 | `packages/sdk/src/app-data/core/collection.ts` | 一步形状升级 | 升不上去，落后形状的行不当新行改 |
| `ToolRunner` | `packages/sdk/src/agent/core/system-tools.ts` | 工具怎么执行（也是 `tool-executor` 那一槽收的东西） | 用内置那套 |
| 循环里那个 `runTool` | `packages/sdk/src/agent/core/loop.ts` | **按次覆盖**的工具执行器（`startAgentRun({ runTool })`） | 用这台 Runtime 的默认那份；换不掉的是它下游那条副作用链 |
| `StorageGuard` | `packages/sdk/src/composition/core/runtime.ts` | 消费方存储写入前的同步授权栅栏与在途写观察（`createRuntime({ storageGuard })`） | 仅保留 Runtime/Host 自身存储边界，不附加消费方写前检查 |
| `DynamicTool` | `packages/sdk/src/tool/core/invoke.ts` | Session/Run 级临时动态工具（`sessions.create({ tools })` / `startAgentRun({ tools })`） | 不注入临时工具，仍仅可见系统工具与目录已登记工具 |
| `CommandDispatchGuard` | `packages/sdk/src/host/plugin/node.ts` | Node Host 进程派生前的消费方复核栅栏（`createNodeHost({ beforeCommandDispatch })`） | 仅保留 Host 沙箱档位与硬拒绝名单，不附加消费方派发复核 |
| `McpRequestGuard` | `packages/sdk/src/mcp/core/lifecycle.ts` | MCP stdio/HTTP 逐请求同步授权与派发/响应复核（`spec.guard`） | 仅保留 Host 网络/进程门与 MCP 协议校验，不附加消费方逐请求复核 |

## 一条贯穿全篇的规矩

**没挂上就照实报不可用，不静默降级。** 上面每一行的「不给会怎样」都不是「悄悄跳过」——要么明确失败，要么明说用的是内置那一份。这条不是风格，是这套 SDK 最常被误用的那一处：一个静默降级的口子，会让人以为自己接上了，而实际跑的是另一条路。
