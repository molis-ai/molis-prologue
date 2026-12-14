# Prologue 代码质量与防腐开发规范

> 状态：现行（对齐 [`AGENTS.md`](../../AGENTS.md) 与 [`docs/product/architecture.md` §16](../product/architecture.md#16-限制前移细则sdk-插件槽三级装配与配置链)）。
> 本文规定自动化门禁之外的长期架构品味、限制前移（D-59）裁决标准、Prologue 物理护栏（`L5`）唯一登记表、零死代码纪律、多轮防退化规则与真行为测试治理。工具链与命令见 [`DEVELOPMENT.md`](./DEVELOPMENT.md)，五条硬安全底线代码与测试映射见 [`SECURITY-INVARIANTS.md`](./SECURITY-INVARIANTS.md)。

---

## 1. 单一写主人、窄口 Port 与反机械体量锁

- **一事实一写主人、单一执行笼**：`消费 App ↔ @prologue/sdk ↔ Host` 之间只传校验后输入、稳定引用、事件或回执，绝不在场景或适配器中再长一套 Session、Run、审批、凭据或执行循环。
- **窄口隔离原则**：跨模块只走对方 `core/index.ts`；域模块只声明自己真正需要的窄口 Port（如 `ModelNetworkPort`、`WorkspaceReadPort`），绝不在 `agent/core/loop-*`、`session/core/run.ts`、`workspace/core/root.ts` 中将依赖标成整个 `PrologueHost`（由 [`host-call-sites.test.ts`](../../packages/sdk/test/host-call-sites.test.ts) 守卫）。
- **反对两种极端**：不把领域状态机堆进 `composition/core/` 装配根（装配根只负责接线与生命周期协调，见既有分解先例：`createRuntime`、`startAgentRun`、`NodeHost` 均按具名相与窄职责拆分）；也不为对称或单消费者创建空壳透传包装层与无第二实现的抽象。
- **废除机械行数 / 文件数硬锁（`D-59`）**：
  - 永久退役对文件行数、函数行数、类行数及目录文件数的机械棘轮，以及扫注释语言或文档字数的形式主义检查。
  - 评审时仍关注「单一变化原因」：当单个文件或状态机混杂多个独立写主人、难以独立验证或一处改动连带无关路径时，按真实职责拆分；天然内聚的协议表、错误码表或清晰顺序编排不硬拆。
- **现役自动化静态守卫（只留真正防退化的硬约束）**：
  1. [`packages/sdk/test/live-tree.test.ts`](../../packages/sdk/test/live-tree.test.ts)：29 模块封闭集合、`core`/`api`/`plugin` 非空落点、5 公开入口规则、`tauri.ts` 传递零 `node:*`、`composition` 不直连 `data-source`/`plugin`、跨模块 barrel 边界、层方向（基于 `> 层：` 声明）、Tarjan SCC 全图无环、领域层禁直取 `Math.random`/`Date.now`/`randomUUID`、零字面 NUL 字节（写 `\0` 转义）、AST 禁裸 `setTimeout` / `AbortSignal.timeout`（统一走 `kernel/core/timer.ts#armBoundedTimeout`）。
  2. [`packages/sdk/test/host-call-sites.test.ts`](../../packages/sdk/test/host-call-sites.test.ts)：Host 外部副作用方法调用点登记表 + 窄口 Port 守卫。
  3. [`packages/sdk/test/tauri-contract.test.ts`](../../packages/sdk/test/tauri-contract.test.ts)：TS↔Rust IPC 命令/参数/响应字段、ACL 最小默认档与双端安全/IO 常量一致性。
  4. [`scripts/public-api.mjs`](../../scripts/public-api.mjs)：全部 5 个公开子路径导出名与完整 `.d.ts` 类型快照。
  5. [`scripts/quality-ratchet.mjs`](../../scripts/quality-ratchet.mjs)：仅增量检查改动文件集合相对 `merge-base` 的三项类型安全债只降不升——`explicit-any`、`as unknown as`（`double-assertion`）、`@ts-ignore`/`@ts-nocheck`（`type-suppression`）。

---

## 2. 运行期限制三问准入（`D-59`）与限制前移（Shift-Left）

SDK 执行笼**只用于硬守不可退让的五条硬安全底线**（详参 [`SECURITY-INVARIANTS.md`](./SECURITY-INVARIANTS.md)）。任何改动想在运行期新增拦截报错、超时强杀、确认弹窗、只读锁、冷却死区或拒存/拒装规则，作者与评审**必须书面通过以下三问**，任一不成立即驳回：

1. **是否直接守住五条硬安全底线之一，或防范真实不可逆外部损毁？**
2. **能否前移至开发规范、TypeScript 严格类型、构建期检查 CLI 或开发期非阻断诊断？**
3. **能否改为「默认宽松放开 + 安全夹紧 / 求交降级 / 撤销提示」，或交由消费 App 统一权限服务处理？**

### 限制前移与 Postel 宽容原则

- **仅安全越界 `fail-closed`**：五条硬安全底线必须硬拒；非安全格式偏差、未知扩展键、模型多传参数、可选插件缺失、单条损坏历史记录，优先宽容解析、白名单剥离、求交降级、安全夹紧并记开发期诊断。
- **持久记录逐行容错与核销出口**：
  - 存储记录 `metadata` 经 `host/core/storage-contract.ts` 的 `decodeMetadata` 校验：只核真正解引用的已知字段，忽略缺省可选字段与未知扩展键；字段类型损坏报 `STORAGE_RECONCILE_REQUIRED`（不泄露 id/路径）。
  - 列表/扫描支持 `onUnreadable` 逐行容错；启动恢复遇单条损坏效果/等待账、Run 记录、会话树或任务板格时按单条隔离跳过并记 `stored-row-skipped`，同时保守收紧（如停该树写）并向 App 暴露核销出口（`effects.resolveUnreadable`、`recoverRun` 墓碑），绝不因单条坏行导致整个 Runtime 无法启动。
- **单机同进程信任假设**：不把同进程可信消费 App 当作敌对攻击者——禁止在热路径堆砌原型链/getter 警察、对明文游标做多余加密认证、单次读内多轮重复鉴权与重复盘读，或用宽泛正则误杀正常开发文本与 SQL。
- **永久非恢复裁决（`D-31` / `D-32` / `D-46` / `K1`）**：
  - 保留真实凭据扫描（`HARD_SECRET_PATTERNS`，如写入记忆前防误入真密钥），**永久禁止恢复假测试密钥正则硬拦**（`sk_test_`/`sk-` 误杀正常代码）、写前强迫先全读整文件（`WORKSPACE_NOT_OBSERVED`）或 `.gitignore` 单行瑕疵崩全仓。
  - **永久禁止恢复机械熔断器（`D-32`）**：不对正常 `edit → test → fix` 调试循环设基于重试/报错次数的自动中止熔断器；重复工具调用或连续失败如实写入上下文交由模型判断并通知消费 App，由用户决定是否手动停止。
  - 保留已删未读配置字段的永久清理（`K1`：不向公开配置类型加无真实消费者的死字段）。
  - 官方可选标准默认件（`D-46`：`createSameModelCompactor`、`createBasicTextDocumentParser`、`createLocalMemoryAuthority`、`createTermGuardrail`）由消费 App 按需装配或覆盖；窗口可容纳时 `continueWhenCompactionFails` 默认 `true`；护栏出错策略 `guardrailOnError` 默认 `"trip"`（保守绊停，显式设 `"allow"` 时放行跳过），显式 `disabled` 的槽永不静默回落。

---

## 3. 授权长期有效、同域默认有权与 UUID 无版本

- **授权默认长期有效 + 薄三口收口**：
  - 除显式 `once` 或手动撤销（即时触发同步 `onRevoked` 并零后续写盘）外，已授予权限与自然意图行为默认长期有效：跨 Run、跨会话、跨重启、跨升级、同 UUID 卸载重装均不清理，不设人工 TTL，不因无关环境/inode/分支/可选参数增加而作废。
  - `PluginInstaller.disable()` 与 `uninstall()` 严禁向权限层发出撤销长期授权的指令。
  - 跨时间执行（队列、停泊等待、后台任务、跨回合编排与记住规则）统一经极薄 `check / recordGrant / onRevoked` 接口对接消费 App 的统一权限服务（如 `UnifiedPermissionService`），严禁在 SDK 内部再造第二套平行权限账本。
  - 记住的授权仅按稳定主体与能力锚定（工作区授权靠 `durableKey` 跨重启保持稳定，句柄 `ref.id` 每次新发防姿态篡改）；`RememberedRules` 在逃出沙箱时只认对逃出沙箱显式批过的记录，沙箱内批准永不覆盖逃出沙箱。
- **同域默认有权（`scope_default`）与单调继承**：
  - 同作用域内已启用能力互调默认放行（`via: "scope_default"`），仅触碰五条硬安全底线或被手动撤销时设门；不保留通配放行禁令或 `inputGlob` 锁。
  - 子代理、分叉、技能与 `code-mode` 默认继承父级及同作用域已授权能力——只可收窄、永不越权扩权、绝不静默清零父权或叠设二次白名单。
- **UUID 无版本与去运行期 Schema 硬锁**：
  - 插件、场景包、技能、角色与工具统一用唯一 UUID `id` 识别并允许同名，彻底取消 SemVer、整数 `version`、`id@version` 键、草稿/发布双态锁及运行期签名/信任分级/摘要/扫描硬拒门（仅保留只读展示标签 `official`，零行为差异）。
  - 技能与角色只留最新版、保存即生效，修改权归消费 App 权限层；插件升级视作新 UUID（可选 `supersedes` 迁移）。
  - 废除系统工具 `additionalProperties: false`、16 关键字窄白名单、`MCP_SHAPE_DRIFTED`、`strictFields` 及刚性业务格式版本拒读（**仅保留** Tauri Rust↔TS IPC 握手主版本号协议校验，当前为 `5.0`）。
  - Host 统一单一 SQLite WAL 存储、单表 `MemoryRecord(status: "candidate" | "active" | "disabled")`、以可选 `rootRef` 取代三态 `workspace` 模式。

---

## 4. 只提供原语、零业务上限与 `L5` 物理护栏登记表

SDK 只提供执行、`AbortSignal`、流式/分块、游标分页与事件原语，**严禁硬编码业务大小/条数/长度/速率上限、静默截断、固定轮询间隔或针对特定消费 App 的特例分支**。

- **零业务墙钟强杀**：`config.tool.maxTimeoutMs`、`quickTimeoutMs` 与 `workspace.commandTimeoutMs` 默认均为 `Number.MAX_SAFE_INTEGER`（不设业务墙钟强杀）；`waits.arm` 默认无截止时间；流中途 0 字节断连自动重试默认上限 `2` 次（可配）；模型单请求网络超时默认 `180_000` ms（仅指单次连接/空闲窗口，非整条流总时长）。
- **无业务上限静默截断**：`ask-user` 默认不限正文长度（由 `config.tool.questionnaire.maxTextChars` 按需配置）；`context.maxUntrustedChars` 默认不设 SDK 截断数（支持数字、`{ windowRatio }` 或 `Infinity`）；工作区整读默认交付全文（调用方可显式传 `wholeReadBytes` 或行窗 `lines`）；记忆形成草稿条数/字数/引文长度不设 SDK 业务默认值；所有发生截断处必须显式标记并保留可读回机制，绝不装作完整结果。
- **存盘产物不占内存池**：`resource/core/publish.ts` 的 `maxTotalBytes`（默认 64 MiB，可由消费 App 配置）仅计运行时内存资源池（内存发布、Host 吸入、打开中的暂存块）；已持久化落盘的资源单列 `storedBytes`，`maxStoredBytes` 默认不设，绝不抢占运行时内存池；池满报专用码 `RESOURCE_CAPACITY_FULL`。

### Prologue 现役 `L5` 物理与 DoS 护栏唯一登记表

除五条硬安全底线外，SDK 与双 Rust Crate 中允许保留的不可退让物理/DoS 护栏仅限下表（新增必须满足真实 OOM / 栈溢出 / 整型溢出 / ReDoS / 解压炸弹依据，并同步登记本表）：

| 编号 | 精确代码位置 | 护栏值 / 行为 | 物理 / DoS 依据 |
| --- | --- | --- | --- |
| **`L5-01`** | [`packages/sdk/src/kernel/core/timer.ts`](../../packages/sdk/src/kernel/core/timer.ts) | `MAX_TIMER_DELAY_MS = 2_147_483_647`（`2^31 - 1` ms），经 `armBoundedTimeout` 自动分片挂接 | JS 32 位有符号 `setTimeout` 溢出防提前 1ms 误触发（AST 禁裸 `setTimeout` / `AbortSignal.timeout`） |
| **`L5-02`** | [`packages/sdk/src/host/core/process-io.ts`](../../packages/sdk/src/host/core/process-io.ts) · [`crates/prologue-host-contract/src/process_io.rs`](../../crates/prologue-host-contract/src/process_io.rs) | 进程输出滑动窗口默认 `DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES = 4 MiB`（范围 `4 B .. MAX_SAFE_INTEGER`）；已结束后台命令默认保留 `8 窗 / 256 条`（最新一笔永保留） | 后台/交互进程输出防 OOM 且绝不反压子进程；丢弃字节如实记入 `droppedBytes` / `stderrDroppedBytes`，双端由 `tauri-contract.test.ts` 对账 |
| **`L5-03`** | [`packages/sdk/src/host/core/contract.ts`](../../packages/sdk/src/host/core/contract.ts) · [`crates/prologue-host-contract/src/lib.rs`](../../crates/prologue-host-contract/src/lib.rs) | `MAX_RESPONSE_CONTENT_TYPE_CHARS = 256`、`MAX_RESPONSE_SESSION_ID_CHARS = 4096` | HTTP 响应头长度防恶意超大头导致 IPC / 内存放大（双端由 `tauri-contract.test.ts` 对账） |
| **`L5-04`** | [`packages/sdk/src/resource/core/publish.ts`](../../packages/sdk/src/resource/core/publish.ts) · [`intake.ts`](../../packages/sdk/src/resource/core/intake.ts) | 运行时内存池默认 `maxBytes = 8 MiB` / `maxChunkBytes = 64 KiB` / `maxOpenStages = 64` / `maxTotalBytes = 64 MiB`（可配，存盘产物不占内存池）；吸入默认 `30 项 / 单项 32 MiB / 整批 256 MiB`，分配与搬字节前预检 | 大对象内存分配防 OOM；超限结构化报错（`RESOURCE_CAPACITY_FULL` 等），不静默截断 |
| **`L5-05`** | [`packages/sdk/src/ui-control/core/screenshot-fit.ts`](../../packages/sdk/src/ui-control/core/screenshot-fit.ts) | `MAX_DECODED_BYTES = 256 MiB`（按 PNG 头声明宽高与通道预检，超限连解压流都不开） | 恶意 PNG 解压炸弹防 OOM（不可配） |
| **`L5-06`** | [`packages/sdk/src/mcp/plugin/oauth-node.ts`](../../packages/sdk/src/mcp/plugin/oauth-node.ts) · [`packages/sdk/src/source/core/search-surface.ts`](../../packages/sdk/src/source/core/search-surface.ts) | OAuth 令牌响应 `MAX_TOKEN_RESPONSE_BYTES = 256 KiB`；网页搜索单次响应默认 `DEFAULT_MAX_SEARCH_RESPONSE_BYTES = 10 MiB` | 第三方 HTTP 响应整块缓冲防 OOM |
| **`L5-07`** | [`packages/sdk/src/observability/core/event-log.ts`](../../packages/sdk/src/observability/core/event-log.ts) · [`evidence.ts`](../../packages/sdk/src/observability/core/evidence.ts) | `MAX_SUBSCRIBER_BUFFER = 4_096`、`MAX_SKIPS = 4_096`、`MAX_GAPS = 256`；Run 证据明细 `MAX_EVIDENCE_CHANGES = 10_000`、`MAX_EVIDENCE_CHECKS = 1_000` | 长会话事件与证据账防内存无界增长，同时保留缺口区间与布尔标确保 `settle()` 真值不丢 |
| **`L5-08`** | [`packages/sdk/src/memory/core/content.ts`](../../packages/sdk/src/memory/core/content.ts) | `DEFAULT_MEMORY_CONTENT_LIMITS`（`maxContentChars: 32768`, `maxContentDepth: 16`, `maxContentNodes: 4096`，可配） | 正则扫描与嵌套 JSON 遍历前防栈溢出与 CPU 放大 |
| **`L5-09`** | [`packages/sdk/src/kernel/core/glob.ts`](../../packages/sdk/src/kernel/core/glob.ts) · [`packages/sdk/src/context/core/ignore.ts`](../../packages/sdk/src/context/core/ignore.ts) | 线性时间多 `**` 与 `?` 通配匹配 | `.gitignore` / 规则路径匹配防灾难性回溯 ReDoS |
| **`L5-10`** | [`crates/prologue-host-tauri/src/storage.rs`](../../crates/prologue-host-tauri/src/storage.rs) · [`packages/sdk/src/host/plugin/node-storage.ts`](../../packages/sdk/src/host/plugin/node-storage.ts) | SQLite WAL 模式 + 锁等待上限（Rust `BUSY_TIMEOUT = 5s`） | 多进程并发 SQLite 锁等待有界，避免死等或瞬时 `SQLITE_BUSY` |

---

## 5. 四层配置链、协议保真与结构化语义

- **配置优先级链（无例外）**：`硬边界 › 组织与项目地板 › App 显式 config › 场景包 config › 模块默认`。
  - 默认值归各模块自有 `DEFAULT_*` 常量，[`packages/sdk/src/composition/core/config.ts`](../../packages/sdk/src/composition/core/config.ts) 只做组合引用不抄数字；`createRuntime` 必须在 Host 握手前同步深拷贝配置对象，防止外部可变对象后续篡改。
  - `ModuleConfig` 仅包含 16 个模块键（`agent` / `context` / `tool` / `skill` / `session` / `orchestration` / `resource` / `ui-control` / `delivery` / `background` / `waits` / `source` / `character` / `memory` / `workspace` / `model`）；Host 机器选项属于 `createNodeHost(...)` 或 `tauri.conf.json`，不混入 `ModuleConfig`。
- **协议明确、输入原文保真、用量诚实**：
  - 模型协议（`openai-compatible` / `anthropic-compatible` / 原生问答 `typeSafeAdapters` 等）由调用方显式指定，**绝不猜测协议、绝不静默 fallback 切换协议**；附件顺序严格保序、附件占位符必须前缀无关（`PROLOGUE-ATTACHMENT-<nonce>-<index>-END`）。
  - 数据档与用户输入原文进线、不改写（如 `edit` 替换串里的 `$&`/`$1`/`$$` 原样落盘，源码里的 `<system>` 标签靠不可信来源包装隔离而非删改正文）。
  - 用量与费用缺报记 `unknown` / `undefined`，**绝不把未知写成 `0`**；KV-Cache 静态前缀保持字节级稳定（易变状态不污染静态系统前缀与工具声明面）。
- **结构化状态而非正则猜语义**：
  - 除硬安全名单（`HARD_SENSITIVE`、`HARD_SECRET_PATTERNS`、环境注入阻断族）、第三方无码 HTTP 文本兜底（`PROVIDER_REASON_PHRASES` 仅在 400/413/422 等有限状态码读 ≤4 KiB 本地归类，原文永不进 `safeMessage`）与纯协议格式解析外，严禁用自然语言正则猜测业务意图或把自家写出的说明文字再正则读回当状态。

---

## 6. 零死代码（Zero Dead Code）与多轮防退化铁律

### 6.1 裁撤限制或替换合同时的六项清零

每当裁撤旧限制、退役旧机制或收窄公开面时，必须在**同一个 PR** 清空以下六项：
1. 死实现代码（**必须剥离「只剩它自己的旧单测还在调」的自测孤岛**——无生产消费者的路径即为死代码）；
2. 废弃适配胶水与空壳转发层；
3. 废弃开关与僵尸分支（零 `if (false)` / 零未读配置键）；
4. 废弃错误码与未引用内部导出；
5. 过时的模块 `README` / `architecture.md` 段落与悬空文档链接；
6. 只锁死旧限制的负面脆测。

### 6.2 多轮迭代防退化五条工程纪律

多轮 PR 叠加与瘦身重构最容易在「单层看似合规、跨层接缝却断裂」处引入隐性退化。所有改动必须自查：
1. **跨层载荷接缝端到端对齐**：改 Schema、钩子改参（如 `tool-before` 改参后必须重算 `replayKey` 与指纹）、Host IPC 或包装管线时，沿完整运行期载荷（App → SDK → Effect 链 → Host → 存储/回执）端到端核验。
2. **冷启动 / 恢复零旁路预建**：只读查询、日志打开或懒初始化不得提前创建目录、空库或哨兵状态破坏干净初始化或恢复前置条件。
3. **跨边界错误身份全程保真**：严禁跨模块、异步或 TS↔Rust IPC 边界抛无码裸 `Error` 或在 `catch` 中吞掉 `PrologueErrorCode` / `HostError` 退化成笼统错误或把失败误报为空结果。
4. **删行必追活路（防重构顺手丢功能与半迁移双轨）**：任何非平凡删除块、条件收紧或字段重命名，必须追清全部消费方与兄弟路径（Node Host / Tauri Host / MemoryHost、foreground / background / interactive）。
5. **JS↔Rust 同构真相单一对账**：凡双端共享的安全名单、错误分类、协议版本与缓冲常量，必须在 [`tauri-contract.test.ts`](../../packages/sdk/test/tauri-contract.test.ts) 机械对账，严禁只改一端。

---

## 7. 真行为测试治理规范

把测试与生产代码同等对待，**测真实公开行为，不刷假覆盖率**：

1. **断言公开行为，禁止源码正则冒充行为测试**：行为测试只断言公开输入、输出、状态、事件、副作用与回执；源码 / AST 扫描仅限 `live-tree`、`host-call-sites`、`tauri-contract`、`quality-ratchet` 这类结构与契约边界，绝不用正则搜源码替代运行期验证。
2. **严守真实 Host 证据下限**：`MemoryHost` 只能证明状态机与拒绝分支，**绝不能用来宣称凭据隔离、路径笼、OS 沙箱、SSRF、多进程存储 CAS 或恢复已经成立**——必须配套真实 `NodeHost`（`packages/sdk/test/*.live.test.ts`）与真实 `TauriHost`（`crates/prologue-host-tauri/tests/*.rs`）证据。
3. **拒绝测试必须强断言**：每条安全/权限拒绝用例必须同时断言 ① 精确错误码或拒绝状态、② 磁盘/网络/进程/存储副作用为零；严禁放宽为「仅不抛错」「任意错误即可」或静默删除/跳过回归断言。
4. **真交错与确定性**：并发、取消、撤权（含撤权后立即重授权）与恢复测试必须产生真实异步交错并验证终态与副作用次数；领域层走确定性时钟/随机 Port，避免依赖慢 CI runner 时序的硬编码长 `sleep`。
5. **反断言侵蚀红线**：重构碰红既有测试时，先排查产品是否真的退化；若属已批准的公开合同或裁定变化，须在 PR 说明出处并替换为同样强的行为断言，**绝不允许为了过 CI 而削弱断言或改测试迁就坏行为**。
