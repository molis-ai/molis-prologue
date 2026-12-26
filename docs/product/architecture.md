# Prologue 技术架构

> 状态：active architecture constraints
> 本文只定义稳定结构、依赖方向和安全边界，不记录排期、历史实现或完成状态。

## 1. 架构结论

Prologue 采用一个公开 SDK facade、按真实职责形成的内部模块，以及原生 Host 强边界：

```text
Consumer App
→ @prologue/sdk public API
→ Runtime / Application use case
→ narrow Port
→ Host or protocol Adapter
→ Provider / filesystem / process / storage
```

核心原则：

- App 只消费公开 API，不知道 Provider raw frame、Host command、内部路径或数据库。
- Runtime 编排执行，Domain/状态机保持纯净，Port 只描述当前 use case 真正需要的外部能力。
- Adapter 处理协议差异；Host 最终强制 secret、网络、文件、命令和 OS 权限。
- 所有外部副作用共享一条准备、策略/审批、执行和回执链。
- 目录、抽象和物理 package 只在真实职责或边界成立时创建。

## 2. 系统责任

| 层 | 拥有什么 | 不拥有 |
|---|---|---|
| Consumer App | UI、Project、用户任务、产品对象、审批交互和展示状态 | Secret、Runtime 状态机、Provider 协议、原生执行真值 |
| Public SDK | 稳定命令、query、event、handle、error 和 receipt | 网络/文件实现、产品文案、UI 状态 |
| Runtime/Application | Session/Run 编排、Agent loop、Effect 控制顺序和 owner 协调 | OS 能力、Provider raw protocol、产品业务对象 |
| Domain | 纯状态、不变量和值对象 | I/O、时间/随机直取、UI、外部 SDK |
| Port | 当前 owner 所需的最窄外部能力 | 万能调用通道、底层对象泄漏 |
| Adapter | OpenAI/Anthropic 等协议映射 | Runtime 状态、产品策略、secret 存储 |
| Native Host | Credential、网络、授权根、文件、命令和原生持久化真值 | 消费 App 的产品对象和交互语义 |

一个事实只有一个写 owner。跨层交换经过验证的输入、稳定引用、事件或回执，不共享可变内部对象。

## 3. 物理结构

唯一 npm 发布包是 `@prologue/sdk`：

```text
packages/sdk/                    # 唯一正式 npm 包 @prologue/sdk

crates/
├── Cargo.toml                   # Rust workspace
├── prologue-host-contract/      # Host 线协议：命令名、握手、信封
└── prologue-host-tauri/         # 桌面 Host：真正碰电脑
```

### 3.1 终态分包

`packages/sdk/src/` 下的模块是一个**封闭集合，29 个，不可增删改名**。清单按需求父分册 1:1 推出：**内核 8**（`kernel` 是架构要求的共用原语层，无对应分册；`runtime`、`composition` 对应 `kernel/runtime/`，其余对应 `kernel/` 下同名父分册）、**引擎 3**、**通用模块 17**、**测试替身 1**。**纵向场景不占包**——场景只组合横向能力，不拥有实现。

完整清单和各自唯一职责在 [`packages/sdk/src/README.md`](../../packages/sdk/src/README.md)。

封闭的目的是限定发散：每一项需求开工前就知道落点在哪，不会临时新建目录、不会同一件事在两处各写一半、不会靠名字对称长出没有主人的模块。想不出落点或觉得需要第 30 个模块，说明该项职责没想清楚——**先想清楚，不要新建目录**。

改这份清单要三处同改：本文、`packages/sdk/src/README.md`、`packages/sdk/test/live-tree.test.ts`。缺一处测试就红。

### 3.2 名字预先钉死，实现按队列出现

- 29 个模块目录和各自 README **一直存在**，用来钉死落点和职责边界。
- **未开工的模块里只有一份 README**：不放代码，不建 `core/`/`api/`/`plugin/`，不留占位文件。目录存在不是开工理由——什么时候做由执行队列决定。
- 已开工的模块内有三个固定落点：`core/` 内部实现与状态，`api/` 该模块对外的入口和类型，`plugin/` 真实适配器。**只创建真的有内容的那几个**——没有适配器就没有 `plugin/`。不为对称生成空目录，也不生成空的 domain / application / ports / adapters。
- 反向的约束禁止：不得用测试、脚本或 README 要求现役树补齐历史 `Archive/`（已于 `#136` 移出工作树）里存在过的旧包。旧包名的去向在 `packages/sdk/src/README.md` 有对照表。

以上由现役结构测试守住，不靠人记得。

增加新的 workspace package/crate 必须至少满足一个真实条件：不同语言、权限边界、独立平台依赖、独立发布价值或已有第二消费者。文件多、名字对称和“以后可能复用”都不是理由。落盘、存储、策略这类 crate 或模块，等真的有切片需要时再建。

## 4. 公共运行模型

公开概念使用人能理解的名字：

- `Runtime`：App 与 Host 完成握手后可用的执行入口。
- `Session`：连续交互和上下文范围。
- `Run`：一次用户请求到终态结果的执行。
- `Model`：明确协议、endpoint 和 model 的调用目标。
- `Agent`：在一个 Run 内消费模型事件、请求 Tool、观察结果并继续。
- `Tool`：有 schema、风险、权限和 owner 的能力。
- `Effect`：尚未执行的外部副作用。
- `Approval`：对一个具体、已准备 Effect 的用户决定。
- `Receipt`：Host 对已执行或拒绝操作给出的稳定事实。
- `ResultResource`：大正文、二进制或多模态内容的有界引用。

不要用迁移代号、阶段编号或实现补丁名作为生产概念。

## 5. Runtime 启动

最小启动顺序：

```text
create Runtime
→ validate public options
→ Host handshake and capability check
→ bind App identity / authorized scope
→ create ready Runtime
```

启动本身不发模型请求、不执行 Tool、不静默恢复一次性批准，也不自动重放未确定副作用。持久化和重启恢复只有在真实切片需要时加入；加入后必须先辨别已完成、可恢复和需要 reconciliation 的状态。

## 6. 模型调用

`@prologue/sdk/native` 允许原生应用按 `model-only` 装配时钟、存储、凭据引用与模型网络。应用签发的短期图片票据可经 `resources.claimModelImage` 绑定既有资源和模型附件。密钥、字节、请求目标与取消由原生端控制，派发时再核对授权。这里不启用工作区、通用文件导入、命令或其他网络通道，不增加 Tauri IPC。

```text
App or Agent input
→ validate public request
→ create Run
→ resolve explicit protocol / endpoint / model
→ Host obtains opaque credential
→ protocol Adapter builds request
→ Host enforces network policy and injects auth
→ parse provider stream
→ emit canonical public events
→ terminal result or public error
```

### 6.1 协议 adapter

首轮有两个独立、窄 adapter：

- OpenAI-compatible
- Anthropic-compatible

它们只归一化当前公共 API 实际消费的语义，例如文本 delta、工具请求、usage、stop reason 和 error。Provider 特有语义无法安全表达时应显式 unsupported，不塞进无约束 metadata，也不静默丢弃。

协议由 App 明确选择。单次 Run 和 Agent 每轮调用都交给 Model 的 [同一份派发逻辑](../../packages/sdk/src/model/core/attempts.ts)。同目标重试保留请求体，只有 App 显式提供[备选链](requirements/kernel/model/fallback.md)时才按序重建目标请求。Session 拥有事件账，Agent 拥有轮次和工具执行，两者都不再包一层重试。

Host 仍决定能否出网和是否已派出。每次发送前，Model 经 `ModelNetworkPort` 传递当次事实。Node Host 可通过 `beforeModelDispatch` 交给 App 在连接时限内复核，Tauri 暂无此钩子。跨源不继承初始凭据。拒绝或取消即停。备选首次实际派出时，以同一 `callId` 关联切换事件、服务方模型和最终用量，回放不再派发。

Model 按 Host 返回的传输结果结束解析，按 Run 的停机状态裁决当次结算。两者交错时，由 Agent 对已收完的[工具调用](requirements/engines/agent/loop.md#流式边收边跑)逐条报告中断，停机后不再执行工具。

### 6.2 Credential

- API Key 通过 write-only Host 入口提交。
- JavaScript 只得到 opaque credential ref 或成功/失败状态。
- Host 在发送请求的最后边界注入 auth。
- event、error、log、receipt、测试输出和持久化配置均不得包含 secret。

endpoint、model 和非敏感 capability metadata 可以由 App 读取和展示。

### 6.3 业务用量

同一 Runtime 由装配根把 App 的 `config.model.priceEstimator` 交给 Model 用量账。一次实际派出结算一次，Run 预算累加结算值，事件、明细和回放不另算。App 供价函数只接触实际发出的模型、协议和源站。按[用量合同](requirements/kernel/model/usage.md)处理计数、费用与未知。探活独立于业务预算。

## 7. Agent 与 Tool 循环

```text
user input
→ model call
→ text event or tool request
→ validate tool name and arguments
→ prepare read/effect
→ policy / approval when required
→ Host execute
→ tool result / receipt
→ same Run continues
→ terminal result
```

Agent loop 只编排事件和 use case，不直接读文件、执行命令或持有 secret。Tool 不能通过 callback 取得无限 Host 能力；每个 Tool 的输入、owner、权限和返回边界明确。

首版单 Agent 即可。多 Agent、TaskBoard、Skill、MCP 和 Harness 后续必须复用同一 Session/Run/Effect/Host 语义，不能复制第二套执行内核。

## 8. Effect、审批与回执

写文件、运行命令和其他外部副作用遵循：

```text
prepare
→ bind exact user-visible proposal
→ policy and Host capability intersection
→ user approval when needed
→ Host recheck current facts
→ execute at most once
→ receipt or reconciliation_required
```

关键规则：

- 准备阶段不产生目标副作用。
- Approval 绑定具体操作；操作关键内容改变后旧 Approval 失效。
- Host 执行前重新检查授权根、cwd、文件当前内容和能力。
- 明确拒绝是终态事实。
- 网络断开或进程中断导致结果未知时，不自动重试可能已发生的写入或命令。
- Receipt 只含调用方需要的安全事实，不含 secret 和不必要正文。

## 9. 文件和命令

### 9.1 授权根

- 用户显式选择本地项目，由 Host 建立授权根。
- 所有路径在 Host 内解析和检查，防止 `..`、符号链接或别名逃逸。
- JavaScript 可以显示 App 已授权的安全路径信息，但不自行判定权限。

### 9.2 读取

搜索、列举和读取返回有界内容以及必要来源信息。二进制或大文件通过资源引用或明确 unsupported 处理，不把无限正文塞进事件。

### 9.3 修改

Agent 先基于读取到的内容生成变更提案和 Diff。Host 应用前验证提案仍对应当前内容；不一致返回 conflict，不做 last-write-wins。

首轮使用能检测基础内容变化的直接语义，不为流程证明增加 SHA、inode/mtime 证据链或全局版本系统。真实并发需求出现后，再选择合适的 revision/CAS 机制。

### 9.4 命令

首轮命令输入是明确的 executable、argv、cwd、允许的 env 和 timeout。Host 不默认调用 shell 解释字符串。输出有界并区分 stdout/stderr、exit、cancel 和 timeout。

## 10. 错误、取消和事件

- 公开错误使用稳定机器码和可理解的安全上下文。
- Provider raw error、绝对内部路径、secret 和大正文不进入普通 error。
- 取消是显式状态，不写成 Provider failure 或 success。
- 迟到事件不能覆盖已经终止或被替换的 Run。
- 事件只携带消费者实际需要的信息；大内容使用 ref。
- UI 文案属于消费 App，SDK 只提供稳定事实和建议的可操作分类。

## 11. 状态、持久化与恢复

首轮先保持必要状态最小化。只有真实用户结果需要跨重启时才引入持久化 owner。

一旦持久化进入切片，必须明确：

- 谁是唯一写 owner；
- 哪些状态可恢复、哪些只能终止；
- schema/version 如何演进；
- 执行中断后如何区分未执行、已执行和结果未知；
- 并发修改怎样避免 last-write-wins。

不能用内存 Mock 或“重启后重新跑一次”冒充恢复。

## 12. 校验原则

需要 closed validation 的边界：

- public API 输入；
- Host IPC；
- Provider response/stream；
- 文件、命令和权限输入；
- 持久化或版本升级；
- 外部插件/MCP 等未来不可信扩展。

同一信任边界内，原始输入由一个 owner 解码和映射错误；下游消费已验证类型。不重复解析，不为每层复制 validator。只有协议字节兼容、内容完整性或真实安全需求要求时才使用 digest/checksum。

**存储记录的 `metadata` 就是持久化边界。** 存储只保证「是个对象」，各读者各有各的形状：读者用 `decodeMetadata`（`host/core/storage-contract.ts`）读成自己的形状，守卫**只核要解引用的字段**——认得的字段类型不对才算坏，缺省的可选字段（旧记录没有后来才加的字段）和多出来的字段都放行；形状不对是 `STORAGE_RECONCILE_REQUIRED`（和 Host 存储解不开一条记录同一个码），消息只说记录种类，不带 id 和路径。写者用 `encodeMetadata` 交出去，仍用 `satisfies <形状>` 让编译器核字段。不再在各处 `as unknown as` 强转。读者各自选怎么对待坏记录：按 id 读就失败；扫一批的，已有「记一笔」口子的（会话搜索的 `unreadable`）就记，没有的（登记表按作用域列）只放过**说不清自己属于哪个作用域**的那一条，属于本作用域而形状坏了的仍然失败（给了 `onUnreadable` 的调用方逐行容错：只有那一行自己坏了才交出去、别的照常，存储读不了照旧整次失败）；启动恢复读的效果 / 等待账、Run 记录、会话树与子任务登记表一条坏了单独跳过、记 `stored-row-skipped`，按「说不清」收紧（停那棵树的写、那一跑按没结束算），App 看得见是哪一条、有清掉的出口（`effects.resolveUnreadable`、`recoverRun` 墓碑读不出的 Run 记录），不整机拒跑；启动时读回来的血缘图坏了就让建 Runtime 失败——父母找不到，就不能装作链还完整；函数结果缓存只是缓存，读不出的那一条单独跳过，那把键下次重跑，不拖垮建 Runtime。

## 13. Composition 与依赖方向

- 唯一 composition root 构造 Runtime 并注入实际 Adapter/Host。
- core/use case 不反向 import public UI、testing、composition 或可选 adapter。
- Adapter 实现 owner Port；Provider adapter 不拥有 Session 或 Agent 状态。
- 消费 App 的 adapter 只把 Prologue public fact 映射为产品交互，不 deep import internal。
- 测试 double 实现相同 Port，但不能宣称具备真实 Host 安全。

**层方向与模块间依赖。** 每个模块的 README 声明自己属于哪一层（内核层 / 引擎层 / 模块层 / 测试替身）。方向是：

- **内核层只依赖内核层**，外加 `host/core`——Host 的合同与 Port 是最底层。
- **模块层不依赖引擎层。**
- **谁都不依赖装配根（`composition`）和测试替身（`testing`）。** 装配根和测试替身可以依赖任何模块。
- **跨模块只走对方的 `core/index.ts`。** 只有两处点名的例外：装配根接各模块的 `plugin/`（适配器），测试替身复用 Host 的真实路径规则。公开入口只从各模块的 `api/index.ts` 转出。
- **模块之间不成环。** 静态 import、`export … from`、`import type`、动态 `import()` 和 `import("…").X` 类型表达式都算一条边，任意长度的环都不许。

这几条**没有存量例外**，由 `packages/sdk/test/live-tree.test.ts` 机械守住。两个模块互相需要同一样东西时，把它沉到下层，或让装配根接线；不要用类型 import 绕开——类型 import 也是边。

不要引入全局 DI container、Service Locator、任意动态模块加载或无第二实现需求的 strategy registry。

## 14. 测试和发布

验证从低到高按真实风险执行：

1. TypeScript/Rust 静态检查、现役结构与依赖边界。
2. 当前 use case 的行为测试。
3. package/build 与 clean install。
4. Provider、credential、文件和命令的真实 Host 证据（真实网络、真实磁盘、真实进程）。
5. 有消费 App 时，加上该 App 的生产调用链。

第 4 条是完成证据的下限：内存假 Host 只能证明状态机，不能证明安全或原生行为。缺 Key、缺环境导致真实证据没跑时必须写明「未跑」，不得用跳过或 Mock 顶替。

测试断言公开输入、输出、事件、状态变化、副作用和回执。source/AST 检查只用于依赖方向、公开 exports 和硬安全禁令，不替代产品行为。

**公开面是快照守着的。** 唯一权威是 `scripts/public-api.mjs`：`package.json` 的 `exports` 列出的每个入口，其导出名与完整 `.d.ts` 类型形状写在 `packages/sdk/test/public-api.snapshot.txt`；增删改名或改形状都要有意更新（`pnpm quality:api:update`）。`Runtime` 句柄上标 `@internal` 的成员是基础设施 / 诊断回显，不是稳定的 App 合同；没有真实消费者的 experimental 名字不承诺稳定，见 [`packages/sdk/README.md`](../../packages/sdk/README.md)。

`Archive/` 已于 `#136` 移出工作树（需对照历史行为时按 Git 历史检索），永不迁回或进入 build、typecheck、test、package 或发布输入。

## 15. 演进规则

- 新能力从真实 App 场景进入，先定义用户结果，再补最小完整调用链。
- 一个切片在生产入口可达并验收后，才选择下一块。
- 抽象需要已有重复、第二实现或清楚的安全边界作为证据。
- 发现需要改变 public Contract、owner 或安全语义时先更新本文，再实现。
- 未阻塞当前主链的问题进入 later，不机会式扩大当前切片。

---

## 16. 限制前移细则、SDK 插件槽、三级装配与配置链

本节承接根目录 [`AGENTS.md`](../../AGENTS.md) 下沉的详细架构细则，内容与长期行为约束保持 100% 一致。

### 16.1 五条硬安全底线与限制前移（Shift-Left）细则

SDK 执行笼仅用于硬守不可退让的五条硬安全底线（永不可配掉、不可被插件或消费 App 绕过）：

1. **密钥只进不出（Secret Isolation）**：API Key、OAuth Token 与原生凭据留在原生 Host 钥匙串（Tauri 按受信任 `app.config().identifier` 派生独立命名空间，本地存储使用规范 AEAD AAD `prologue-record-v1\0${kind}\0${id}\0${version}` 并 `Zeroizing` 清零）或同进程 Node Host 闭包中，永不进入 JavaScript 返回值、模型上下文、事件、日志、导出或报错；取消时立即清零飞行中 `useTokens`；MCP OAuth 令牌与模型密钥严格分槽；写前保留真密钥扫描（`HARD_SECRET_PATTERNS`，`D-31`），不误拦样例占位符。
2. **Host 路径、SSRF、命令注入与 OS 隔离边界（Host Hard Cage）**：`realpath` + `O_NOFOLLOW` 硬拦 `../` 与符号链接越根逃逸（命令 `cwd` 在启动前同样经 `realpath` 复核）；`WorkspaceGrant.ref` 与持久化 `durableKey` 分离；硬保 `~/.ssh`、真私钥（非 `.pub`）、真实 `.env`（非 `.env.example`）与 `.git` 核心对象库；默认拦截云元数据 `169.254.169.254` 及未显式授权的内网探测，重定向逐跳复验且跨源剥认证头；严禁 `shell: true`，硬拦 `LD_*`/`DYLD_*`/`NODE_OPTIONS`/`RUBYOPT`/`PERL5OPT` 动态库注入与 `.`/空项/相对 `PATH`（绝对路径条目如 `$HOME` 工具链或 `.venv/bin` 照常保留）；**OS 命令隔离（`D-28`）**：macOS 由 Seatbelt、Linux（x86_64/aarch64）由 `/usr/bin/bwrap` + seccomp BPF 强制执行，Windows/无沙箱平台诚实报 `sandbox: "absent"`，未获用户明确知情同意前在进程创建前即拒（`HOST_CAPABILITY_MISSING`；Windows 同意模式下经 `prologue-command-job.exe` 托管生命周期）；命令联网默认离线零代理，启用 `commandHosts` 时经宿主机受控 HTTP CONNECT 中继（Linux 经 `prologue-connect-relay`），保持 `169.254.169.254` 硬拦截并兼容企业代理/VPN；Git 技能安装保留 `SAFE_GIT_FLAGS`（`core.hooksPath=/dev/null`）；OAuth 仅回环回调 + `state`/PKCE。
3. **不可逆外部写副作用单链与真未知不自动重放（Single Side-Effect Chain）**：修改外部世界的写动作统一走 `准备 → 策略 / 审批 → 执行 → 回执` 单链（钩子只能加严、改参后重算指纹与 `replayKey`）；`code-mode` 与静态配方内层未知写同步上抛并推进对账；仅当确实存在已派出且回执真丢失的外部写副作用时才进入对账态，纯只读、问答过期、纯流式中断绝不推进对账态（单次只读读取不投机触发落盘流式写）。
4. **单一写主人、跨作用域隔离与取消 / 撤权零写入及迟到结果隔离**：跨 App / 跨项目 / 跨作用域存储强隔离；取消、撤权、停用或清除后立即阻断后续业务写盘；已终态、已取消或已换代的 Run 不被迟到模型帧、迟到工具观察或旧句柄改写；子代理与场景包默认继承父级与同作用域已启用能力（只禁止越权扩权与跨作用域，绝不静默清零父权或叠设二次白名单）。
5. **指令与不可信数据来源分级（Instruction vs Data Trust Boundary）**：工具观察、外部网页、召回记忆、子代理结果、跨会话投递与 MCP Resource/Prompt 保持不可信数据级，不提权为系统指令，模型永不自批正式记忆入库。

可验证安全不变量到代码/测试/门禁的完整映射见 [`docs/development/SECURITY-INVARIANTS.md`](../development/SECURITY-INVARIANTS.md)。

五条底线之外的限制前移原则（详参 [`docs/development/CODE-QUALITY-AND-ANTICORRUPTION.md`](../development/CODE-QUALITY-AND-ANTICORRUPTION.md)）：

- **宽容解析与开发期左移**：仅安全越界 `fail-closed`；非安全格式偏差、未知扩展字段、可选插件缺失、模型多传参数、单条损坏记录、超长文本优先宽容解析、白名单剥离、求交降级、安全夹紧截断、单条隔离跳过与合理默认值。面向开发者的契约规范前移至 TS 类型、构建期检查 CLI、静态 Lint 与开发期非阻断诊断。
- **单机同进程信任假设**：不把同进程可信消费 App 当敌对攻击者（禁热路径原型/getter/未知键警察、对明文游标做加密认证、单次读多轮重复鉴权与盘重读、宽泛正则误杀正常开发文本或 SQL）。
- **无业务低上限与非机械熔断（`D-32`）**：除五条硬底线与 `L5` 真实物理/DoS 护栏（压缩炸弹比、ReDoS、栈深、POSIX 路径、V8 缓冲 / JS 32 位定时器、SQLite 锁等待、防 OOM）外，不设业务大小/条数/长度/速率硬顶与静默截断，**不对命令与查询设机械业务墙钟强杀、不因重复调用或连续失败自动中止 Run（如实写入上下文交模型与用户手动停止）、流中途断线自动重试默认上限 2 次（可配）、存盘可回看产物不占 512 MiB 运行时内存共用池**；轮次预算耗尽以 `AGENT_BUDGET_EXCEEDED` 收尾；凡会进入 `reconcile-required` 或锁定态的机制必须成对提供核销/自愈出口；删除与取消默认幂等。
- **授权默认长期有效与薄三口收口**：除用户显式选 `once` 或手动撤销（即时触发 `onRevoked` 零后续写入）外，所有已授予权限与自然意图行为默认长期有效，跨 Run、跨会话、跨重启、跨升级与同 UUID 卸载重装均不清理、不设人工审批 TTL、不因无关环境/inode/分支/可选参数作废；`PluginInstaller.disable()` / `uninstall()` 严禁向权限层发出撤销长期授权的指令。跨时间执行（队列、停泊等待、后台任务、跨回合编排与记住规则）统一经极薄 `check / recordGrant / onRevoked` 对接消费 App `UnifiedPermissionService`，SDK 侧策略 Port 只做求值适配。
- **唯一 UUID、无版本与去运行期 Schema 硬锁**：插件、场景包、技能、角色与工具统一用唯一 UUID `id` 识别并允许同名，彻底取消 SemVer、整数 `version`、`id@version` 键、草稿/发布双态锁及运行期签名/信任分级/摘要/扫描硬拒门；技能与角色只留最新版、保存即生效，修改权由消费 App 权限层控制；插件升级视作安装新 UUID 插件（按需通过可选 `supersedes` 轻迁移）；移除系统工具 `additionalProperties: false`、16 关键字白名单、`MCP_SHAPE_DRIFTED`、`strictFields` 及刚性 `schemaVersion`/`formatVersion` 拒读（仅留 Tauri Rust↔TS IPC 握手二进制不匹配防护）。
- **反过度分类、同域默认有权与原语解耦**：`plugin/`、`scenario-pack/`、`skill/` 共享 `PackageSource` + `ToolRegistration`（最多带只读展示标签 `official`，零行为差异）；收敛为 2 态 `AgentMode`、1 套 `ApprovalPolicy`、3 态 `RuleEffect`、5 档 `EffectKind`（`read | local_write | exec | external_send | destructive`）、1 个 `subjectOf?(args)` 门、1 本 2 态 `ToolRegistry`、以可选 `rootRef` 取代 3 态 `workspace` 模式、Host 统一单一 SQLite WAL（废弃 `memoryStorageFormat: "indexed-v1"` 与 `.json.cas`）、单表 `MemoryRecord(status: "candidate" | "active" | "disabled")`；同作用域内已启用能力互调默认放行（`via: "scope_default"`，删 `effect-policy/core/rules.ts` 禁通配放行 `POLICY_RULE_INVALID` 与 `inputGlob` 锁）；子代理/分叉/技能/`code-mode` 默认继承父级已授权能力。SDK 仅定义执行、`AbortSignal`、流式/分块、游标分页与事件原语，绝不硬编码刷新/轮询策略、业务限额或针对特定消费 App 插件的特例分支。
- **废除机械行数与文件数硬锁（`D-59`）**：静态与结构守卫只保留真正防退化的架构与安全不变量——跨模块禁 deep import、层依赖方向、Tarjan SCC 无环、领域层确定性时钟/随机源、AST 禁裸 `setTimeout`/`AbortSignal.timeout`、Host 副作用单链（`host-call-sites`）、TS↔Rust IPC/ACL 契约（`tauri-contract`）、公开 API 唯一快照（`scripts/public-api.mjs`）以及增量改动文件上的类型安全计数（`explicit-any` / `as unknown as` / `@ts-ignore`）。

### 16.2 插件槽形态与当前落地状态

「插件」一词区分三件事：**槽（slot）**（装配时替换一段执行逻辑，槽名闭集 `SLOT_NAMES`，`impl` 类型编译期由 `SlotImplementations` 约束）、模块内 `plugin/`（内置可替换实现落点）、`plugin/` 模块（App 扩展包声明式清单与工具贡献合同）。

| 槽 | 状态 |
|---|---|
| `host` | ✅ 经 `createRuntime({ host })` 注入（不在面向 App 的 `SLOT_NAMES` 闭集内） |
| `model-protocol` | ✅ `slots[…].impl` 收一串 `ProtocolAdapter`；自带的盖掉同名内置，新协议名直接加一条；目录就绪按实际装配算 |
| `tool-executor` | ✅ Runtime 级默认 + `startAgentRun({ runTool })` 按次覆盖——三级依次让位 |
| `guardrail` | ✅ 收一串 `Guardrail`；提供可选官方默认件 `createTermGuardrail({ name, terms })`（词由 App 给）；默认超时 `30 s`（`DEFAULT_GUARDRAIL_TIMEOUT_MS`），出错/超时按 `config.agent.guardrailOnError` 处理（默认 `"trip"`，`"allow"` 跳过该条继续下一条，不附额外警告字段）；显式 `disabled` 或未挂时调用为零 |
| `hook-transport` | ✅ 收一份 `HookBus`；钩子只能加严，关掉不回落；事后观测 Hook 默认异步非阻塞不杀业务（`D-52`） |
| `context-pack` | ✅ 收一份 `AssembleAgentContext`；换的是装什么，不是能不能装 |
| `agent-loop` | ✅ 收一份 `AgentLoop`；入参分五组（往哪儿发 / 发什么 / 活谁干 / 谁在拦 / 结果往哪儿走） |
| `context-compaction` | ✅ 收一份 `ContextCompactor`（循环与分支摘要共用）；提供可选默认件 `createSameModelCompactor({ sessions, target })`（`D-46`）；压缩失败或压完仍放不下默认不杀 Run：放得下就接着用，放不下就丢掉旧内容接着做（`continueWhenCompactionFails` 默认 `true`）；停着的会话用 `runtime.compactSession` 当场整理；`beforeCompaction` 报错或超时不阻断执行 |
| `collaboration` | ✅ 收一份 `SessionControlSurface`；关掉不回落，未接时 7 个 `session-*` 报 `TOOL_UNAVAILABLE` |
| `document-parser` | ✅ 收一串 `DocumentParser`；提供可选默认件 `createBasicTextDocumentParser()`（`D-46`），Node 与 Tauri Host 均按 `.txt`/`.md`/`.markdown`/`.json` 扩展名提供 MIME 提示，未知类型中的合法 UTF-8 文本由 `text/plain` 解析器承接 |
| `exporter` | ✅ 收一份 `AuditExporter`；送出前再脱敏一遍，炸了只记 `exporter-failed` 不改业务结果；内置 `createLineExporter` 仅做 JSONL 序列化 |
| `memory-extractor` | ✅ 记忆策略活对象；只从授权有界材料产出候选草稿，不写库、不批准（见 [`memory/README.md`](../../packages/sdk/src/memory/README.md)） |
| `memory-recaller` | ✅ 记忆策略活对象；只走授权候选窄口，返回 canonical ref/version；硬过滤、状态复核、token 与最终回执归 SDK |

- SDK 提供可选官方标准默认件包（`D-46`：`createSameModelCompactor`、`createBasicTextDocumentParser`、`createLocalMemoryAuthority`、`createTermGuardrail`），由 App 按需装配或逐槽覆盖；安全硬底线与显式 `disabled` 槽永不静默回落。
- 不做全局可变注册表；槽实现换不掉笼子（`tool-executor` 替换执行方式，不绕过副作用单链）。

### 16.3 三级装配与每 Run 冻结

| 层 | 谁定 | 何时冻 | 装什么 |
|---|---|---|---|
| Runtime | App 装配 | `createRuntime` 时 | Host、协议 adapter、硬边界、组织与项目地板 |
| Session | 场景包 | 每个 Run 开跑时快照 | 声明式包标识（仅 `packId`，无 `packVersion`）、配置、工具与技能名单、规则 |
| Run | 当次覆盖 | 开跑即冻 | 一次性替换，例如 `runTool`、`resolveCheck`、`resolveBatchChecks` |

- `sessions.create({ pack, tools })` 把预设交给配置链，`DynamicTool` 随会话持有。Run 冻结时在本次目录上叠加工具，复用同一条策略、审批和执行链。换装只影响后续 Run。
- 持久化包身份仅记 `packId`，重启时 `packResolver` 返回 `{ pack, tools }`（回调不落盘）；无法还原时会话可打开，未挂载的工具不可调用。
- **废除永久进程墓碑与形状/版本失效锁（`D-48`）**：持久授权锚定 `(scope, subject_id, capability)` 与稳定 `toolName`，可选参数增加、热重装或同 UUID 重装不作废既有批准（仅风险跨越硬底线时重新过门），注销后允许重新注册。
- **以可选 `rootRef` 取代三态 `workspace` 模式**：传 `rootRef` 启用本机工作区文件/命令能力，省略时仅工作区工具不可用，Skill/MCP/Sources/Artifacts/场景包/动态工具/`runTool`/子代理照常可用。

### 16.4 按模块分组的配置树与优先级链

所有阈值统一收口到 `createRuntime({ config })` 下的 **16 个模块分组**（`packages/sdk/src/composition/core/config.ts`）：
`agent` / `context` / `tool` / `skill` / `session` / `orchestration` / `resource` / `"ui-control"` / `delivery` / `background` / `waits` / `source` / `character` / `memory` / `workspace` / `model`。

- **Host 选项不在 `config` 中**：机器与原生环境事实（代理、额外 CA、`allowedPrivateHosts`、`commandHosts`、`commandLocalPorts`、`sandboxUnavailable`、`allowCommandEscalation`、`commandCaches`、`privatePaths`、`readOnlyPaths`、输出滑动窗口、租约轮询间隔）通过 `createNodeHost({...})` 或 Tauri `tauri.conf.json` 的 `plugins["prologue-host-tauri"]` 注入；缺失隔离的知情同意另可在运行中由受信 App 改（Node `host.setSandboxUnavailableConsent`、原生 `set_sandbox_unavailable_consent`）。
- **顶层 `CreateRuntimeInput` 只留实现注入、策略/权限口与装配声明**：如 `host`、`preset`、`slots`、`require`、`network`、`posture`、`rules`、`approvalPolicy`、`permissions`、`audit`、`packResolver`、`vectorRecall`、`memoryAuthority`、`typeSafeAdapters`/`imageAdapters`/`speechAdapters`/`transcriptAdapters`/`webSearchAdapters`、`objectiveVerifiers`、`boardAccess`、`sessionsReach`、`conditionCheckers`、`storageGuard` 等。
- **默认值归各模块**（`DEFAULT_*`，装配根 `composition/core/config.ts` 在 `createRuntime` 首个异步操作前同步快照，只挂引用不抄数字）：
  - `agent.maxTurns` 默认 `20`，`agent.maxWallClockMs` 默认 `15 min`；
  - `tool.maxTimeoutMs`、`tool.quickTimeoutMs` 与 `workspace.commandTimeoutMs` 默认 `Number.MAX_SAFE_INTEGER`（不设业务墙钟强杀）；
  - `model.timeoutMs` 默认 `180_000`（180 s）；
  - `workspace.leaseWaitMs` 默认 `0`（不排队；NodeHost 跨进程复核间隔 `leaseWaitPollMs` 默认 `50 ms`）；
  - `context.maxUntrustedChars` 默认不设（支持固定数字、`{ windowRatio }` 或 `Infinity`）；
  - 单次请求或配置越界时优先安全夹紧并记开发期诊断，而非拒跑。
- **优先级链（无例外）**：`硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认`。

### 16.5 每个模块开工前必答四问（写入模块 README「可配与可换」与短合同）

1. 这个模块有没有一段执行逻辑，第二家 App 或另一个场景几乎一定要换掉？有则对应已有槽，闭集无对应槽则提规格变更。
2. 哪些阈值、清单、档位是当前场景习惯而非语义本身？（判断尺：**换一个场景这个数会不会变？**会变则进 `config.<模块>`。）
3. 哪几样绝对不能配掉？（硬敏感名单、副作用单链、Host 路径/SSRF 边界、导出脱敏等；系统工具名单属可装配清单，不作为硬笼锁死。）
4. 人在界面上能改的是哪几样？（归消费 App UI，SDK 只收决定结果。）

---

## 17. 应用公开面与核心执行边界

### 17.1 应用公开面与内部执行口收口

消费 App 拿到的 `Runtime` 子面均为**物理收窄的对象**（不仅做 TypeScript 类型省略，运行时也不向外部暴露内部写入口）。内部引擎与 App 共用同一份领域实例；所有带授权的命令进入原主人时核验范围、版本与撤权。协议适配、启动恢复与关机统一由装配根驱动。

| 领域 | 应用操作 | 应用读取与观察 | 收回到领域或装配根 |
|---|---|---|---|
| 排程（`queue`） | `enqueue`、`cancel`、`resolveReconcile`、按当前 Host 时钟查到期 | `claim`、`get`、`find`、`list` | `tick(now)`、`hydrate`、`detachTimers`。固定 Goal 树与独立 Heartbeat 注册表已退役；单会话目标归 `SessionObjective`，执行图归 `TaskBoard`，周期唤醒复用 `LocalQueue` + Host 时钟 |
| 等待（`waits`） | `arm`、`cancel`、`continueEarly` | `get`、`list`、`subscribe` | `check`、`runCheck`、`hasWaitingSession`、`hydrate`、`close` |
| 后台命令（`background`） | `stop`、等待完成 | `get`、`list`、`peek`、`subscribe` | `admit`、`started`、`hydrate`、`close`、`flush` |
| 效果与批准（`effects`） | 受信提交、批准答复、派发前复核、取消、核销（含已报告不可读记录）与长期授权撤回 | `get`、`find`、`openEffects`、`inspectDispatch`、`readRecovery`、审批来源与待答状态 | 策略求值、挂起登记、`settle`、`endLiveWaits`、`stopOnRevoke`、`endRun`、`releaseRun`、`hydrate`、底层坏行写与失败处理（用户主动撤权与 Run 自动释放分离） |
| 送达（`delivery`） | 发送、受信注入、确认收取、回应、完结、取消、`flush` | `get`、`list`、`subscribe`、收件箱与回执 | 原始状态跳转、重放与 `hydrate`；App 确认仅在材料真实收取后发生 |
| 资源（`resources`） | `stage`、`stageDerived`、`lease`、`releaseLease`、`expireAt`、`revoke`、`collectResources`、`beginIntake` | `read`、`readChunk`、`inspect`、`lineageOf`、`lifeOf`、容量 | Host 字节采纳与发布、底层 Host 引用、`life` 写主人、`hydrate`、`settle`、内部准入检查；独立工厂已退出包入口 |
| 产物（`artifacts`） | `registerType`、`create`、`harvest`、`promote`、`discard`、`update`、`preview`、`commit`、`revert` | `types`、`get`、`list` | `hydrate`、产物底表、独立工厂与底层资源发布；预览时钟与存储版本归 SDK 与 Host |
| 记忆（`memory` / `memoryCandidates`） | 限域写入、批量变更、生命周期、候选提炼/合并/拒绝（绑定候选身份、所见版本与一次性操作标识） | `page`、`preview`、`get`、`history`、`getMany`、`list`、`recall` 与有权限范围预览 | `hydrate`、拼上下文、无范围枚举、原始候选与正式条目的内部写事务 |
| 会话（`sessions`） | `startRun`、`fork`、`archive`、`restore`、`setObjective`、`closeObjective`、`appendEntry`、`updateMetadata`、`purge`、`deleteIfEmpty`、`queueInput`、`withdrawQueuedInput`、`setQueuedInputCarry`、`handoffSession` | `ref`、`state`、`ephemeral`、`replay`、`readRunProgress`、`terminalRuns`、`conversation`、`exportPackage`、`rewinds`、`objective`、`entries`、`metadata`、`previewPurge`、`inputQueue`、`locateInput`、`knownInputKeys` | `adoptRun`、`adoptEntries`、`acceptInjected`、`pendingInjections`、`noteRewound`、内部目标判定、驱动器与排队输入结转 |
| 子代理（`subagents`） | `send`、`cancel`、`continue` | `list`、`get`、`subscribe` | 原独立 `createSubagentRegistry` / `SubagentRegistry` / `SubagentControls` 仅内部使用；恢复由 Runtime 打开时完成 |
| 应用数据（`collections`） | 限域注册、写入、删除与版本比较（映射至 `app.` 前缀） | 分页、读取、历史与冲突 | 原始 Runtime 存储与密文入口；凭据仍走凭据引用 |
| 有限函数（`functions`） | `register`、`runFunction`、`replayFunction` | 合同查询 | 原独立 `createFunctionRegistry` / `createFunctionEngine` 已退出包入口 |

### 17.2 Host 协议 5.0、OS 命令隔离与工作区检索

- **Host 协议 5.0 成对采用**：当前 SDK 与原生桌面 Host 统一使用 Host 协议 5.0，升级与回退成对进行，旧主版本在握手报 `HOST_PROTOCOL_MISMATCH`。
- **OS 命令隔离的执行主人**：Node 与桌面 Host 通过握手诚实报告真实 OS 命令隔离能力（macOS Seatbelt / Linux `bwrap`+seccomp）；消费 App 负责缺失风险提示与用户知情选择。Host 在进程启动边界对冻结请求执行隔离，普通命令、后台、交互、写后检查、Hook 与 stdio MCP 复用同一入口；未授权的无隔离启动在进程创建前失败，隔离启动后绝不以裸进程重试。隔离命令可以读取、执行工作区外的普通文件，默认只写工作区、各自的临时目录和 App 声明的缓存。按次扩大写入范围（`allowCommandEscalation`）与缺失隔离知情选择彼此独立，见 [工作区命令](requirements/modules/workspace/command.md)。
- **工作区文本选区与检索**：应用与模型统一经 `WorkspaceReader.search` / `find`。Host 只经 `listDir`、`readFile`（支持行窗选区与全文摘要）按授权根强制真实路径与权限，不再提供原生 `workspace_search` IPC；`Workspace` 仅在交付可访问全文后登记版本，观测表对外部只读。
- **持久检查点与代理建连复核**：持久检查点由 Host 持有，冷启动仅按需建元数据索引、不预载快照，确认回退时重读并验原件。代理建连（Node HTTPS 隧道建立后、Tauri IPC 连接后）刷新派出前同步复核，把建连事实与目标是否收到正文分开核验。
- **Node OAuth 私有存储与凭据枚举**：凭据枚举（`listCredentials`）与 Skill 准备共用 Host 元数据，只有 Host 读密钥并核实标签；Node OAuth 在应用专属私有存储中用单份 AEAD 正文和单一版本保存访问/刷新材料，刷新前按版本取权，销毁一次撤整份。

### 17.3 编排、目标、上下文压缩与执行链协同

- **运行中目标与校验（`SessionObjective`）**：Agent 持有单次运行内的目标检查次序、进度摘要与等待判断，优先级遵循 `park > stalled > continue > met`；Session 持有目标、条件语义与带版本终态提交；TaskBoard 与 Effect 只向验证器暴露只读与订阅口，App 验证器（`objectiveVerifiers`）只收不可变证据与 `AbortSignal`。
- **等待合并与会话观察**：会话观察（`session` 分支）与任务格等待（`board-step` 分支）共用观察、存储、事件、取消与恢复入口；仅 `board-step` 进入任务板与接续，归档/交接/取消/撤权后 `continuationCoalesceMs` 合并窗口零派发。
- **写后检查与串行工具执行**：App 在 `startAgentRun` 交入类型化 `resolveCheck`（`checkAfterWriteCommand`），Agent 确认落盘回执后按当前身份与路径请求检查声明并经工作区与策略链执行；要看整个项目的检查用 `resolveBatchChecks`，一次回复的工具全部跑完后问一次，几条命令依次走同一条链；普通工具、场景包与异步钩子不参与选择。脚本与静态配方各自预检后共用 `tool` 的 `runToolSequence`，超时、取消与已知/未知写沿同一条链保留已完成步骤。
- **上下文预算与冷热压缩**：
  - `Context` 拥有窗口到单条外来正文上限的保守换算（支持固定字符数、`{ windowRatio }` 或 `Infinity`）；`Delivery` 持有信封原文，`Context` 仅关联信封引用；跨会话压缩材料带随机边界 nonce 且强制保持 `data` 不可信级（`source: "cross-session"`）。
  - 会话检查点、工作快照与 `createSameModelCompactor` 共用可选 `config.context.compaction.maxSummaryBytes`（无声明时以模型窗口与严格缩短为准），压缩器不接管费用账与权限；自定义 `agent-loop` 不持有检查点写口。
  - 临时单次模型会话支持 `sessions.create({ ephemeral: true, beforeSingleDispatch })` 附上派出前来源复核（仅收紧、异步准备后可返同步围栏），冷热摘要共用同一派发复核，撤权后旧快照/记忆/工具资源零出站。
- **逐行原子落盘**：独立资源血缘按资源逐行提交（持久资源与直接来源同批提交），关闭前排空待提交批次；Session 输入队列按输入逐行加密，队列头修订号串行化修改，批量提交经 Host 事务内 `batchAction: "compare" | "discard"` 核对会话版本，交接与未读回队和 Run 终态不可分割。
- [干净交接](./requirements/kernel/session/lifecycle.md#干净交接)由 Session 保存加密的待查清单。提交前复核子树，在事务外尽力查询 Host 派出状态，在交接事务内比较原 Effect 记录版本。Effect 仍归原副作用链。停写关系在派发前登记，按回执和重启读回的继任关系恢复，通信、读历史与授权的范围保持不变。
- **原生问答协议**：`Runtime` 经 `typeSafeAdapters` 注入原生问答适配器，`runtime.typesafe.evaluate` 走 `model-protocol` 槽状态检查与 `ModelResponses`，与语音、图像共享适配器选择逻辑，问答正文不进语言模型流解析器。
