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

协议由用户明确选择。首轮不自动探测、不自动 fallback、不根据失败偷偷切换格式。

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

**存储记录的 `metadata` 就是持久化边界。** 存储只保证「是个对象」，各读者各有各的形状：读者用 `decodeMetadata`（`host/core/storage-contract.ts`）读成自己的形状，守卫**只核要解引用的字段**——认得的字段类型不对才算坏，缺省的可选字段（旧记录没有后来才加的字段）和多出来的字段都放行；形状不对是 `STORAGE_RECONCILE_REQUIRED`（和 Host 存储解不开一条记录同一个码），消息只说记录种类，不带 id 和路径。写者用 `encodeMetadata` 交出去，仍用 `satisfies <形状>` 让编译器核字段。不再在各处 `as unknown as` 强转。读者各自选怎么对待坏记录：按 id 读就失败；扫一批的，已有「记一笔」口子的（会话搜索的 `unreadable`）就记，没有的（登记表按作用域列）只放过**说不清自己属于哪个作用域**的那一条，属于本作用域而形状坏了的仍然失败（给了 `onUnreadable` 的调用方逐行容错：只有那一行自己坏了才交出去、别的照常，存储读不了照旧整次失败）；启动恢复读的效果 / 等待账、Run 记录、会话树与子任务登记表一条坏了单独跳过、记 `stored-row-skipped`，按「说不清」收紧（停那棵树的写、那一跑按没结束算），App 看得见是哪一条、有清掉的出口（`effects.resolveUnreadable`、`recoverRun` 墓碑读不出的 Run 记录），不整机拒跑（113-7 R4-10）；启动时读回来的血缘图坏了就让建 Runtime 失败——父母找不到，就不能装作链还完整；函数结果缓存只是缓存，读不出的那一条单独跳过，那把键下次重跑，不拖垮建 Runtime。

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

1. **密钥只进不出（Secret Isolation）**：API Key、OAuth Token 与原生凭据留在原生 Host 钥匙串或同进程 Node Host 闭包中，永不进入 JavaScript 返回值、模型上下文、事件、日志、导出或报错；取消时立即清零飞行中 `useTokens`；MCP OAuth 令牌与模型密钥严格分槽。
2. **Host 路径、SSRF 与命令注入边界（Host Hard Cage）**：`realpath` + `O_NOFOLLOW` 硬拦 `../` 与符号链接越根逃逸；硬保 `~/.ssh`、真私钥（非 `.pub`）、真实 `.env`（非 `.env.example`）与 `.git` 核心对象库；默认拦截云元数据 `169.254.169.254` 及未显式授权的内网探测，重定向逐跳复验且跨源剥认证头；命令执行严禁 `shell: true`，硬拦 `LD_*`/`DYLD_*`/`NODE_OPTIONS`/`RUBYOPT`/`PERL5OPT` 动态库注入与 `.`/相对 `PATH`；Git 技能安装保留 `SAFE_GIT_FLAGS`（`core.hooksPath=/dev/null`）；OAuth 仅回环回调 + `state`/PKCE。
3. **不可逆外部写副作用单链与真未知不自动重放（Single Side-Effect Chain）**：修改外部世界的写动作统一走 `准备 → 策略 / 审批 → 执行 → 回执` 单链（钩子只能加严、改参重算指纹）；仅当确实存在已派出且回执真丢失的外部写副作用时才进入对账态，纯只读、问答过期、纯流式中断绝不推进对账态。
4. **单一写主人、跨作用域隔离与取消 / 撤权零写入及迟到结果隔离**：跨 App / 跨项目 / 跨作用域存储强隔离；取消、撤权、停用或清除后立即阻断后续业务写盘；已终态、已取消或已换代的 Run 不被迟到模型帧、迟到工具观察或旧句柄改写；子代理与场景包默认继承父级与同作用域已启用能力（只禁止越权扩权与跨作用域，绝不静默清零父权或叠设二次白名单）。
5. **指令与不可信数据来源分级（Instruction vs Data Trust Boundary）**：工具观察、外部网页、召回记忆、子代理结果与 MCP Resource/Prompt 保持不可信数据级，不提权为系统指令，模型永不自批正式记忆入库。

五条底线之外的限制前移原则：

- **宽容解析与开发期左移**：仅安全越界 `fail-closed`；非安全格式偏差、未知扩展字段、可选插件缺失、模型多传参数、单条损坏记录、超长文本优先宽容解析、白名单剥离、求交降级、安全夹紧截断、单条隔离跳过与合理默认值。面向开发者的契约规范前移至 TS 类型、构建期检查 CLI、静态 Lint 与开发期非阻断诊断。
- **单机同进程信任假设**：不把同进程可信消费 App 当敌对攻击者（禁热路径原型/getter/未知键警察、对明文游标做加密认证、单次读多轮重复鉴权与盘重读、宽泛正则误杀正常开发文本或 SQL）。
- **无业务低上限与非机械熔断**：除五条硬底线与 `L5` 真实物理/DoS 护栏（压缩炸弹比、ReDoS、栈深、POSIX 路径、V8 缓冲 / JS 32 位定时器、SQLite 锁等待、防 OOM）外，不设业务大小/条数/长度/速率硬顶与静默截断，**不对命令与查询设机械业务墙钟强杀、不因重复调用或连续失败自动中止 Run（如实写入上下文交模型与用户手动停止）、流中途断线自动重试默认上限 2 次（可配）、存盘可回看产物不占 512 MiB 运行时内存共用池**；凡会进入 `reconcile-required` 或锁定态的机制必须成对提供核销/自愈出口；删除与取消默认幂等。
- **授权默认长期有效与薄三口收口**：除用户显式选 `once` 或手动撤销（即时触发 `onRevoked` 零后续写入）外，所有已授予权限与自然意图行为默认长期有效，跨 Run、跨会话、跨重启、跨升级与同 UUID 卸载重装均不清理、不设人工审批 TTL、不因无关环境/inode/分支/可选参数作废；`PluginInstaller.disable()` / `uninstall()` 严禁向权限层发出撤销长期授权的指令。跨时间执行（队列、停泊等待、后台任务、跨回合编排与记住规则）统一经极薄 `check / recordGrant / onRevoked` 对接消费 App `UnifiedPermissionService`，SDK 侧策略 Port 只做求值适配。
- **唯一 UUID、无版本与去运行期 Schema 硬锁**：插件、场景包、技能、角色与工具统一用唯一 UUID `id` 识别并允许同名，彻底取消 SemVer、整数 `version`、`id@version` 键、草稿/发布双态锁及运行期签名/信任分级/摘要/扫描硬拒门；技能与角色只留最新版、保存即生效，修改权由消费 App 权限层控制；插件升级视作安装新 UUID 插件（按需通过可选 `supersedes` 轻迁移）；移除系统工具 `additionalProperties: false`、16 关键字白名单、`MCP_SHAPE_DRIFTED`、`strictFields` 及刚性 `schemaVersion`/`formatVersion` 拒读（仅留 Tauri Rust↔TS IPC 握手二进制不匹配防护）。
- **反过度分类、同域默认有权与原语解耦**：`plugin/`、`scenario-pack/`、`skill/` 共享 `PackageSource` + `ToolRegistration`（最多带只读展示标签 `official`，零行为差异）；收敛为 2 态 `AgentMode`、1 套 `ApprovalPolicy`、3 态 `RuleEffect`、5 档 `EffectKind`（`read | local_write | exec | external_send | destructive`）、1 个 `subjectOf?(args)` 门、1 本 2 态 `ToolRegistry`、以可选 `rootRef` 取代 3 态 `workspace` 模式、Host 统一单一 SQLite WAL（废弃 `memoryStorageFormat: "indexed-v1"` 与 `.json.cas`）、单表 `MemoryRecord(status: "candidate" | "active" | "disabled")`；同作用域内已启用能力互调默认放行（`via: "scope_default"`，删 `effect-policy/core/rules.ts` 禁通配放行 `POLICY_RULE_INVALID` 与 `inputGlob` 锁）；子代理/分叉/技能/`code-mode` 默认继承父级已授权能力。SDK 仅定义执行、`AbortSignal`、流式/分块、游标分页与事件原语，绝不硬编码刷新/轮询策略、业务限额或针对特定消费 App 插件的特例分支。
- **废除机械行数与文件数硬锁（`D-59`）**：退役 `scripts/quality-ratchet.mjs` 的 800/150/300 行机械行数棘轮与 `packages/sdk/test/live-tree.test.ts` 对 `composition/core` 40 文件 / 13,500 行的机械硬锁（以及扫中文注释、文档表格字数与重复符号表的形式主义测试）；静态与结构守卫只保留真正防退化的架构与安全不变量——跨模块禁 deep import、层依赖方向、Tarjan SCC 无环、领域层确定性时钟/随机源、Host 副作用单链（`host-call-sites`）、TS↔Rust IPC/ACL 契约（`tauri-contract`）、公开 API 唯一快照（`scripts/public-api.mjs`）以及增量改动文件上的类型安全计数（`explicit-any` / `as unknown as` / `@ts-ignore`）。

### 16.2 插件槽形态与当前落地状态

「插件」一词区分三件事：**槽（slot）**（装配时替换一段执行逻辑，槽名闭集 `SLOT_NAMES`，`impl` 类型编译期由 `SlotImplementations` 约束）、模块内 `plugin/`（内置可替换实现落点）、`plugin/` 模块（App 扩展包声明式清单与工具贡献合同）。

| 槽 | 状态 |
|---|---|
| `host` | ✅ 经 `createRuntime({ host })` 注入（不放入面向 App 的 `slots` 闭集，消除 `ASSEMBLED_ONLY_SLOTS` 矛盾与 `resolvePreset` 死 `disable[]` 参数） |
| `model-protocol` | ✅ `slots[…].impl` 收一串 adapter；自带的盖掉同名内置，新协议名直接加一条；目录就绪按实际装配算 |
| `tool-executor` | ✅ Runtime 级默认 + `startAgentRun({ runTool })` 按次覆盖——三级依次让位 |
| `guardrail` | ✅ 收一串护栏；提供可选官方默认件 `createTermGuardrail({ name, terms })`（词由 App 给）；超时可配且支持 `warn-and-continue`（`D-46`）；显式 `disabled` 或未挂时调用为零 |
| `hook-transport` | ✅ 收一份 `HookBus`；钩子只能加严，关掉不回落；事后观测 Hook 默认异步非阻塞不杀业务（`D-52`） |
| `context-pack` | ✅ 收一份打包；换的是装什么，不是能不能装 |
| `agent-loop` | ✅ 收一份 `AgentLoop`；入参分五组（往哪儿发 / 发什么 / 活谁干 / 谁在拦 / 结果往哪儿走） |
| `context-compaction` | ✅ 收一份 `ContextCompactor`（循环与分支摘要共用）；提供可选默认件 `createSameModelCompactor({ sessions, target })`（`D-46`）；窗口可容纳时压缩偶发抖动默认不杀 Run（`continueWhenCompactionFails` 默认 `true`） |
| `collaboration` | ✅ 收一份 `SessionControlSurface`；关掉不回落，未接时 7 个 `session-*` 报 `TOOL_UNAVAILABLE` |
| `document-parser` | ✅ 收一串 `DocumentParser`；提供可选默认件 `createBasicTextDocumentParser()`（`D-46`；经 Runtime 槽暂不可达 `.txt`/`.md`/`.json`，需 Host 后缀映射，见 `docs/slices/slimming-batch-113-work-swap/not-done.md`） |
| `exporter` | ✅ 收一份 `AuditExporter`；送出前再脱敏一遍，炸了只记 `exporter-failed` 不改业务结果；内置 `createLineExporter` 仅做 JSONL 序列化 |
| `memory-extractor` | ✅ 记忆策略活对象；只从授权有界材料产出候选草稿，不写库、不批准（见 `docs/slices/memory-strategy.md`） |
| `memory-recaller` | ✅ 记忆策略活对象；只走授权候选窄口，返回 canonical ref/version；硬过滤、状态复核、token 与最终回执归 SDK |

- SDK 提供可选官方标准默认件包（`D-46`：`createSameModelCompactor`、`createBasicTextDocumentParser`、`createLocalMemoryAuthority`、`createTermGuardrail`），由 App 按需装配或逐槽覆盖；安全硬底线与显式 `disabled` 槽永不静默回落。
- 不做全局可变注册表；槽实现换不掉笼子（`tool-executor` 替换执行方式，不绕过副作用单链）。

### 16.3 三级装配与每 Run 冻结

| 层 | 谁定 | 何时冻 | 装什么 |
|---|---|---|---|
| Runtime | App 装配 | `createRuntime` 时 | Host、协议 adapter、硬边界、组织与项目地板 |
| Session | 场景包 | 每个 Run 开跑时快照 | 声明式包标识（仅 `packId`，无 `packVersion`）、配置、工具与技能名单、规则 |
| Run | 当次覆盖 | 开跑即冻 | 一次性替换，例如 `runTool` |

- `sessions.create({ pack, tools })` 把预设交给配置链，DynamicTool 随会话持有。Run 冻结时在本次目录上叠加工具，复用同一条策略、审批和执行链。换装只影响后续 Run。
- D-48 持久化包身份 packId，重启时 packResolver 返回 { pack, tools }。回调不落盘。无法还原时会话可打开，未挂载的工具不可调用。
- **废除永久进程墓碑与形状/版本失效锁（`D-48`）**：持久授权锚定 `(scope, subject_id, capability)` 与稳定 `toolName`，可选参数增加、热重装或同 UUID 重装不作废既有批准（仅风险跨越硬底线时重新过门），注销后允许重新注册。
- **以可选 `rootRef` 取代三态 `workspace` 模式**：传 `rootRef` 启用本机工作区文件/命令能力，省略时仅工作区工具不可用，Skill/MCP/Sources/Artifacts/场景包/动态工具/`runTool`/子代理照常可用。

### 16.4 按模块分组的配置树与优先级链

所有阈值统一收口到 `createRuntime({ config })` 下按模块分组（`context` / `tool` / `agent` / `host` / `resource` / `orchestration` / `delivery` / `model`），顶层只留实现注入（`host`、`vectorRecall`）、策略与权限 Port（`rules` / `approvalPolicy` / `permissions`）及 `slots` / `preset` / `audit`。

- **默认值归各模块**（`DEFAULT_*`，装配根 `composition/core/config.ts` 只挂引用不抄数字）；默认值面向真实交互与编码放宽（`D-50`：`agent.maxTurns` 默认 `20`、`tool.maxTimeoutMs` 默认 `180_000`、`leaseWaitMs` 默认 `500`），单次请求超限时自动夹紧并记开发期诊断而非拒跑。
- **优先级链（无例外）**：`硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认`。

### 16.5 每个模块开工前必答四问（写入模块 README「可配与可换」与短合同）

1. 这个模块有没有一段执行逻辑，第二家 App 或另一个场景几乎一定要换掉？有则对应已有槽，闭集无对应槽则提规格变更。
2. 哪些阈值、清单、档位是当前场景习惯而非语义本身？（判断尺：**换一个场景这个数会不会变？**会变则进 `config.<模块>`。）
3. 哪几样绝对不能配掉？（硬敏感名单、副作用单链、Host 路径/SSRF 边界、导出脱敏等；系统工具名单属可装配清单，不作为硬笼锁死。）
4. 人在界面上能改的是哪几样？（归消费 App UI，SDK 只收决定结果。）

## 应用与内部执行口的边界

下面列出平台升级中需要逐项切换的公开面。当前安装包的形状以公开声明为准。应用拿到实际收窄的对象，只做类型省略仍能从 JavaScript 触及写入口。内部与 App 共用一份领域实例。凡是带授权的命令，进入原主人时还须检查范围、版本和撤权。协议适配、存储恢复与关机统一由装配根驱动。

| 领域 | 应用操作 | 应用读取与观察 | 收回到领域或装配根 |
| --- | --- | --- | --- |
| 排程 | enqueue、cancel、resolveReconcile、从当前 Host 时钟检查到期 | claim、get、find、list | tick(now)、hydrate、detachTimers。无人消费的 Goal 和 Heartbeat 注册器退役。单会话目标与任务板仍各自保留 |
| 等待 | arm、cancel、continueEarly | get、list、subscribe | check、runCheck、hasWaitingSession、hydrate、close |
| 后台命令 | stop、等待完成 | get、list、peek、subscribe | admit、started、hydrate、close、flush |
| 效果与批准 | 受信提交、批准答复、派发前复核、取消、核销（含已报告的不可读记录）与长期授权撤回 | get、find、openEffects、inspectDispatch、readRecovery、审批来源与待答状态 | 策略求值、挂起登记、settle、endLiveWaits、stopOnRevoke、endRun、releaseRun、hydrate、底层坏行写与失败处理。用户明确收回一次授权与 Run 自动释放分开 |
| 送达 | 发送、受信注入、确认收取、回应、完结、取消、flush | get、list、subscribe、收件箱与回执 | 原始状态跳转、重放和 hydrate。App 的确认只在材料真正收取后发生 |
| 资源 | stage、stageDerived、lease、releaseLease、expireAt、revoke、collectResources | read、readChunk、inspect、lineageOf、lifeOf、容量 | Host 字节采纳与发布、底层 Host 引用、life 写主人、hydrate、settle、内部准入检查 |
| 产物 | registerType、create、harvest、promote、discard、update、preview、commit、revert | types、get、list | hydrate、产物底表、独立工厂与底层资源发布。预览时钟和存储版本由 SDK 与 Host 持有 |
| 记忆 | 维持限域写入、批量变更与生命周期；候选提炼、建议和一次性决定 | page、preview、get、history、getMany、list、recall 与有权限的范围预览 | hydrate、拼上下文、无范围枚举、原始候选与正式条目的内部写事务 |
| 会话 | startRun、fork、archive、restore、setObjective、closeObjective、appendEntry、updateMetadata、purge、deleteIfEmpty、queueInput、withdrawQueuedInput、setQueuedInputCarry | ref、state、ephemeral、replay、readRunProgress、terminalRuns、conversation、exportPackage、rewinds、objective、entries、metadata、previewPurge、inputQueue、locateInput、knownInputKeys | adoptRun、adoptEntries、acceptInjected、pendingInjections、noteRewound、内部目标判定、驱动器和排队输入结转。应用能设置下次是否自动带入，实际消费与写账留给 Session |
| 应用数据 | collections 限域注册、写入、删除与比较版本 | 分页、读取、历史与冲突 | 原始 Runtime 存储和密文入口。应用持有配置记录，凭据仍走凭据引用 |

消费方切换时，先按同一个干净包的声明编译、运行替代路径，再从应用对象移除原入口。保留明确的待答与对账读取，避免调用方自行重建等待账本或重放外部操作。单个 Runtime 内不能同时维护两套状态。按版本整体采用包和适配器，回退用匹配版本的隔离数据。

编排层不保留固定 Goal 树与心跳注册表。业务目标和验收交给 App。会话条件由 SessionObjective 根据回执检查，执行图归 TaskBoard，重复唤醒和单次唤醒共用 LocalQueue 以及 Host 时钟。周期配置本身不代表进程存活。

App → `runtime.collections` → AppData → ScopedStorage → HostStorage。AppData 统一把逻辑集合映射到 `app.` 前缀的存储类别，包含迁移及批量写入。ScopedStorage 拥有应用身份、关机封口与写前回调。Host 在当前版本和提交约束内写入。底层存储与通用注册表工厂不属于消费应用公开入口。

记忆点查按声明的范围与引用授权后定位，模块拥有加载和刷新。候选合并与拒绝使用候选身份、所见版本和一次性操作标识，沿原来的记忆写入与来源复核，不公开候选的内部存储实例。应用可以把召回结果转为经授权、不可信的上下文材料，不能以此改变 Run 注入裁决。

### 运行中目标的写入与判断

Agent 持有单次运行内的目标检查次序、进度摘要和等待判断。Session 持有目标、条件含义和带版本的最终提交。任务板和副作用链只向检查者提供读取和订阅能力，App 验证器只收到不可变证据和取消信号。装配根传入这些端口并在结束时释放观察。

子代理的 App 入口是 runtime.subagents。原独立 createSubagentRegistry、SubagentRegistry 与 SubagentControls 仅服务内部派发登记和恢复，退出包入口。观察使用 list、get 与 subscribe，操作使用 send、cancel、continue，恢复由 Runtime 打开时完成。登记、续跑占用、回滚和最终投递使用同一任务与尝试标识。

### 写后检查的装配

App 在启动 Agent 时交给 SDK 一份 `resolveCheck`。Agent 确认写入回执后，以当前身份和路径请求检查声明，再通过工作区及策略链执行，等待结果进入同次观察。普通模型工具、场景包注册表、异步钩子均不参与选择。见 [检查合同](../../packages/sdk/src/agent/README.md)。

代理建连可能跨越资源有效期。Node 在 HTTPS 隧道建立后刷新本次请求的派出检查，再核同一份 App 同步授权。Tauri 等待 IPC 连接后才取得本次派出检查。连接事实和目标是否收到正文分开核验。

Context 拥有窗口到外来正文长度的保守换算。装配根在 Run 开始时解析 Runtime 提供的固定上限或比例，材料及上下文槽拿同一个数字。Delivery 仍持有注入原文，Context 只关联信封引用。

### 工作区文本选区与原生端版本

本轮 B 候选按现有主版本规则使用 Host 4.0。SDK 与原生插件配对采用，升级和回退都要更换两端。Host 按请求从一个句柄校验和选择正文，返回全文摘要。Workspace 只在直接交付全文或工具确认交付可访问的整份内容后登记版本。版本查询只读，工具执行器与应用都不能直接写入登记表。

创建 Runtime 时同步复制各模块配置，先于 Host 握手。装配场景包时使用这份 App 选择覆盖场景声明。计价等执行函数仍由消费方注入，SDK 不复制实现或重新读取可变的传参对象。

会话检查点、压缩替换和同模型压缩器使用同一显式 maxSummaryBytes。无此声明时保留模型窗口和严格缩短条件。压缩准备阶段不得把未信任内容改为指令。自定义实现用 ContextCompactor 请求中的预算，无需引用历史固定常量。

工作快照由 Context 校验并构造非指令投影。Agent 确定真正覆盖的记录和实际缩短后，经内部窄口交 Session 写入。自定义循环不持有检查点写口。重启必须以同一次复原的投影核算字节和装入，超预算不得启用覆盖范围。

冷压缩从 Agent 获得窗口计量及每次派发前的来源与预算复核。Context 只切分材料、标注来源与合并模型返回，不接管费用账和权限。不会因为 SDK 内置字符数裁掉中段。业务预算只接受 App 声明。

单次模型的临时会话允许通过 sessions.create({ ephemeral: true, beforeSingleDispatch }) 附上来源复核，Host 仍是唯一派发者。检查仅能收紧权限，异步准备后可返回最终同步检查。冷摘要用同一 Port，旧快照、记忆、工具资源均不得在撤权后派出。热摘要通过同一 Host 复核。

### 工作区检索与 Host 协议 4

应用和模型都经 `WorkspaceReader.search` 或 `find`。工作区选择可见范围和结果预算，Host 只通过 `listDir`、`readFile` 按授权根强制真实路径与文件权限，匹配和结果组装不再有原生递归分支。直接调用旧 `Host.searchFiles` 的替代见 [Host 模块合同](../../packages/sdk/src/host/README.md)。本次候选需与配套原生 Host 一起替换。

### 命令隔离的执行主人

Node 与桌面 Host 通过握手报告可实际使用的 OS 命令隔离。消费 App 负责缺失风险提示与用户选择。Host 在进程启动边界执行冻结请求，在普通命令与后台、交互、检查、Hook 和 MCP 之间复用同一入口。未授权的无隔离启动在进程创建之前失败，隔离启动后不会以裸进程重试。进程组、输出窗口与效果回执仍由现有主人负责。

命令准备读取 Host 实际返回的隔离和升级能力，执行时由同一 Host 分别落实工作区、点名路径和逐条升级。启用升级与缺少隔离时的知情选择独立，见[工作区命令](requirements/modules/workspace/command.md)。

资源发布与回收由 resource 记录来源，装配层只注入作用域存储。独立血缘按资源逐行写，关闭前排空待提交批次。已发布的持久内容与其直接来源仍共同提交。全量读取仅用于重建图，单项修改不会重新保存无关资源。

Session 的输入队列写者按输入逐行加密，队列头的修订号串行化同一会话的修改。开始、重启恢复和交接把头及变化的行合入原子提交，清除沿用 Session 终态屏障后清理分区。按号查询不扫描运行历史。

会话输入批量写入时，Host 在同一事务通过 batchAction=compare 核对会话版本，保持目录和清除预览的版本。交接同时提交原输入头，未读返回与 Run 终态不可分割。App 继续用会话入口，自定义 Host 的批量口见 [Host 合同](../../packages/sdk/src/host/README.md)。

会话观察与任务格等待共用观察、存储、事件、取消与恢复入口。只有 board-step 分支进入任务板和接续，session 只允许 App 持有并观察，Session 结束时由等待主人收场。

C 候选统一使用 Host 5.0，升级与回退成对进行。凭据枚举与 Skill 准备共用 Host 元数据，只有 Host 能读取密钥并核实标签。

Node OAuth 在 Host 的应用专属私有存储中用一份 AEAD 正文和同一个版本保存访问与刷新材料。刷新前先按版本取走刷新权，普通网络许可只取访问值，使用已有通道检查。销毁一次撤销整份，不开放单独覆盖一半。普通手动凭据和环境装配仍只活在本 Host 实例。应用控制回调、网络配置和授权，用户控制登录登出。

### 原生问答协议

Runtime 以 typeSafeAdapters 注入原生问答实现，内置与第三方按同一协议名规则装配。入口 typesafe.evaluate 经 model-protocol 槽状态检查和 ModelResponses，Host 完成凭据和请求。与语音、图像共享适配器选择逻辑，问答正文不进入语言模型流解析器。

### 串行工具执行

脚本与静态配方在各自模块完成声明预检，调用 `tool` 的 `runToolSequence` 逐步取得下一项。每次实际调用仍进入原工具调用器及副作用链。内部步骤回执由序列持有，超时、取消与结果未知沿同一条链保留已完成步骤，两个入口仅投影各自公开返回形状。

持久检查点由 Host 持有。授权目录和会话筛选、递增序号及预览指纹不变。索引只持有目录归属、路径等元数据，冷启动不预载快照，确认回退时从该条重新读取并验原件。
