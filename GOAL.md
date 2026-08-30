# Goal：完整交付 Prologue

> 状态：active
> 类型：长期交付 Goal
> 当前执行主线：先完成全仓 module-local core 架构整理并通过统一收口 Gate；Gate 通过后才进入 M2，再沿 M2/M3 纵向主链推进功能闭环
> 适用对象：任何参与 Prologue 设计、实现、复核、集成和发布的人或 Agent
> 本文不绑定具体 Runtime、模型、CLI、厂商或并发槽位。

## 1. 最终目标

持续推进并完整交付 Prologue，最终产出可构建、可安装、可发布、功能完整、安全且可恢复的 `@prologue/sdk`，并让真实 App 只通过公开 API 使用它，不依赖 Adeptify、仓库源码、deep import 或测试专用实现。

本 Goal 的最终终点是 **M9 Full Capability Matrix**，**M8 Runtime 1.0 Core RC** 是继续推进 M9 前必须通过的强制中间 Gate。M8 只闭合 `core-release-profile.yaml` 的 exact Core Profile；M9 闭合当前全部 208 个 P0 requirement、四个真实消费者和 Nexus 248 项能力处置。产品优先级 P1/P2 只有在 requirements 中被正式提升、或成为上述 Gate 的必要前置时才进入本 Goal 的正向实现范围；这与代码审查中的 P1 缺陷严重级别不是同一概念。

完整交付包括：

- M8 exact Core Profile 和 M9 当前全部 P0 范围内的 Item 与必要 Work Order 均完成设计、实现、集成和验收；
- Model、Function、Session、Agent、Tool、Policy、Host、Storage、Recovery 等必要能力形成真实生产调用链，而不只是可被测试单独调用的零件；
- 每个 canonical module 都有明确 owner/core boundary；只有当前 Gate 纳入、已装配或公开声称可用的模块必须实现 production core，其他能力通过显式 extension / adapter / strategy seam 挂接；
- 公共 Contract、状态机、安全边界、持久化、崩溃恢复、并发、兼容迁移和发布行为有与风险匹配的验证；
- FlyLeaf、Elsewhere、Collision、Pocket Museum 四个真实消费者完成安装、调用、迁移和兼容性验证；
- Nexus 248/248 项能力均有实现、App-owned、兼容、替代或明确删除的 accepted disposition；
- 文档、代码、测试、API Report、Item README 与 roadmap 状态一致；
- 没有已知 Blocker 或未处理的 Blocker/P1 级缺陷。

现有 requirements、architecture、Item、Contract、Behavior、Work Order 和已确认决策不得被无依据删除、弱化、替换或静默绕过。可以参考 Adeptify、Pi v2、Apache Maka、qm、OpenCode、Claude Code、Codex、Hermes Agent 等实现补充有价值的能力；任何新增功能必须先明确 requirement、架构位置、Item owner、主链路价值和必要 WO，不得在实现过程中机会式扩张当前任务。

## 2. 唯一事实源与文档职责

本 Goal 只拥有最终终点、阶段顺序、主链路优先级、并行策略、收口规则和完成标准，不复制实时进度。

| 事实 | 唯一来源 |
|---|---|
| 产品需求与 requirement ID | `docs/product/requirements.md` |
| 全局架构、依赖方向与安全边界 | `docs/product/architecture.md` |
| Item、里程碑、依赖与当前状态 | `docs/items/ITEM-01-repository-governance/roadmap.md` |
| 单个 Item 的范围与顺序 | 对应 Item 的 `README.md` / `plan.md` |
| 稳定公共接口与行为 | 对应 Item 的 `contract.md` / `behavior.md` |
| 单次实现授权与验收 | 对应 `work-orders/WO-*.md` |
| 稳定仓库执行纪律 | `AGENTS.md` |
| 实际交付事实 | 当前代码、测试、Git diff、CI、安装包和真实消费者结果 |

未开工、设计状态不是 `ready`，或尚未完成方案闭合的 WO，只表示经确认的目标、owner、依赖和初始方向；其中尚未稳定的实现细节仍是 draft，不得因为文件存在就当作已冻结 Contract 或可执行任务。

不创建第二份 roadmap、taskboard、progress 台账、独立 evidence 目录或会话状态文件。长期执行的恢复点来自本 Goal、上述事实源、accepted WO 的本地 Git checkpoint 和当前工作树。

## 3. 总体推进原则

1. **可运行主链路高于功能数量。** 首要目标是让最小但真实的端到端链路可安装、可调用、可恢复；不能以大量未来 WO 或局部测试通过掩盖主链路未闭合。
2. **纵向闭环高于横向铺开。** 优先完成同一用户结果所需的 facade、application、port、Host、receipt、持久化、恢复和消费者验证，再扩展新的领域能力。
3. **生产可达高于 test-only 完成。** 新能力必须有明确生产消费者和 composition 路径；测试直接调用内部函数不能单独证明功能交付。
4. **`ready/ready` 只是必要条件。** WO 还必须属于当前里程碑主链路、直接前置或紧邻设计缓冲，才可入队。
5. **并发用于缩短关键路径。** 可以有多个 designer、writer 和 reviewer，但不得为了占满并发启动未来里程碑、共享 owner 或无生产消费者的工作。
6. **设计与实现同步前进。** 实现当前主链路 WO 时，只提前补齐下一至两份依赖稳定的主链路 WO，避免 design starvation，也避免远期设计漂移。
7. **完成后及时收口。** accepted 产品实现、集成和 Contract WO 必须集成、复核、同步状态并形成聚焦 checkpoint；同一 Item 的纯文档或机械 C 级修正可以合并为一个聚焦 checkpoint。持续增加文件而不合并、删除或接入生产路径不算推进。
8. **严格性集中在边界和结果。** 同一原始值在同一信任边界由唯一 owner 完成 closed decode、canonical validation 与错误映射；进入 typed Domain/Application 后不逐层重复解析。跨越新的信任边界、ownership/snapshot 边界、持久化恢复，或 authority/capability/version 漂移时，仍按 Contract 重新校验、复制、冻结或绑定 fingerprint。普通行为主要以黑盒结果验证，不用源码形态代替功能正确。
9. **Core 先于 Extension。** 每个模块先闭合可独立运行、可恢复、可测试的 core 主链，再增加横向能力；extension 不得反向成为 core 的隐式前置，也不得创建第二状态机或第二写 owner。

## 4. 模块 Core、分包与可插拔边界

### 4.1 每个模块必须先有 Core 包

每个由 requirements 与 architecture 声明的 canonical module，都必须定义一个明确的 **module core package boundary**。Runtime module registry 只能登记和投影这些已声明模块，不能反向定义产品范围。这里的 `core` 是模块最小、稳定、可独立验证的生产主链与不可替换不变量，不等于“把所有代码都放进 core”，也不自动等于某个需求优先级。进入当前正向实现范围、已装配或公开声称可用的模块必须实现 production core；未来 P1/P2 模块只需先定义 owner/core boundary 并稳定 unavailable，不要求提前生成实现文件。

目标结构如下；只创建真实需要的目录和文件，不创建空壳：

```text
src/<module>/
├── core/
│   ├── domain/
│   ├── application/
│   ├── ports/
│   └── index.ts
├── adapters/
├── extensions/
├── public/
└── testing/
```

这不是一个全局父级 `core`，而是每个 canonical module 自己的内部 core boundary。具体平台包、依赖方向和物理拆包条件仍以 `docs/product/architecture.md` §3.1 为准。本 Goal 要求沿主链逐个完成内部 core boundary，不要求立即拆成独立 npm 包，也不得为了目录对称创建空包、空 barrel 或只有一次转发的 wrapper。

### 4.2 依赖方向

- module core 可以依赖 Kernel core；跨领域调用只能经过 owner module 冻结的 internal use-case interface，或交换 Kernel 稳定 ref/event/receipt。Port 只表示 owner core 所需的外部能力，不是任意跨领域 deep import 通道。
- extension、adapter、public facade、testing 和 composition attachment 可以依赖本模块 core；core 禁止反向依赖它们。
- Adapter 实现 owner Port；extension 只能通过 owner 已冻结的 Contract、use-case、Port、Strategy 或 attachment seam，由唯一 composition root 注册。两个 extension 默认不得互相 deep import。
- extension 不得复制 core 状态、另建写 owner、绕过 Policy/Effect/Receipt 或改变 canonical 状态机。
- public facade 只投影已组装能力；模块未启用、extension 未安装或 Host capability 不足时稳定返回 unavailable，外部副作用为零。

### 4.3 Module Kit 与成熟度

每个 module core 在称为实现完成前必须按对应 architecture、Item Contract 和当前 Gate 闭合一份与风险匹配的 Module Kit。它复用现有 Contract/Behavior、composition、public API、Harness 和消费者证据，不创建新的 manifest、状态文件或第二事实源；具体字段和适用门只由相应事实源冻结。

模块成熟度统一按以下阶梯报告：

```text
designed
→ internal_implemented
→ composed
→ public
→ consumer_proven
```

只有达到 `consumer_proven` 才能称为产品交付。目录存在、内部单测通过、type-only export、Mock 可调用或 `facadeBound:false` 都不能越级。每个新增实现必须在同一 WO 进入生产 composition，或只有一份唯一且紧邻的 integration WO；不允许形成多层 orphan chain。

### 4.4 可插拔的正确粒度

canonical module core 可以显式 enable/disable，并通过已登记 seam 增量挂接。Provider/Host/Storage/Tool/MCP/Skill/DataSource/UI-control Adapter，以及 architecture 已登记的 Strategy Slot 可以替换；module core 本身不作为任意可替换黑盒。Domain 不变量、canonical 状态机、Effect 单链、security hard-deny、exact-ref、single-write owner、frozen resolution 和 reconciliation 规则不可替换。

不为每个函数创建接口，不引入全局 DI Container、Service Locator、任意动态代码加载或第二套模块生命周期。新的 extension point 必须有至少两个真实实现需求，或一个当前真实消费者与一个明确替换场景；否则先保留普通内聚实现。

### 4.5 世界一流 Harness

“Harness”分成两个不同能力，不得混写：

1. **Module Testing Harness** 是跨模块核心工程能力，具体边界只以 `docs/product/architecture.md` §16.1 和对应 Item Contract 为准；它必须能确定性复现主链行为、失败、恢复和并发，并让同一 conformance 在 TestKit、真实 Adapter/Host 与 clean installed-package consumer 上按适用范围运行。
2. **External Execution Harness** 是 ITEM-25 的可选执行 Adapter，其 Port 方法、状态和恢复语义只以 ITEM-25 Contract 为准；它遵守 opaque session ref、frozen resolution、no silent fallback 和 unknown-outcome reconciliation，不等于测试 Harness，也不绑定任何开发 Runtime、模型或 CLI。

Research Harness 是 App/Integration Profile 对 Prologue 既有 Agent、Scenario、Tool、Resource 和 Recovery 能力的组合，不属于上述测试基础设施或执行后端，也不拥有 App 业务状态机。

每个模块 Harness 根据适用性覆盖正常、canonical invalid、幂等、fault、durable restart/recovery、stateful concurrency、I/O parity 和 installed-package smoke；不适用项写 `N/A + 原因`。Harness 不能通过 `caseId` 分派、expected 反向配置 fake、candidate 自证或源码字符串匹配制造通过结果。

### 4.6 当前 module-core 架构整理执行线

当前先建立每个 active canonical module 的 module-local core，再逐模块重组现有代码，收敛之前过度横向扩展造成的碎片、重复边界和组装困难。主链路优先；纯重分包不得静默改变产品行为、public/Port Contract、状态机、安全语义、wire、持久化或恢复行为。

每个模块以一份可验证 WO 推进；只有紧密内聚、共享同一平台边界的 Kernel/Admin/Composition/Host/Storage core 允许按明确依赖组成一组串行 WO。每份 WO 在移动前冻结依赖图、public surface、生产消费者和行为基线，完成后独立验收并创建聚焦 checkpoint。不做全仓一次性搬迁，也不保留旧内部 deep-import 路径兼容壳；同一模块切片必须同步更新全部真实消费者。历史 accepted WO 可以保留历史路径，current architecture、Item 与本 Goal 必须使用现行路径。

整理时同时执行以下收敛规则：

- 同一状态机、聚合或总是共同变化的微文件可以合并；同一信任边界只保留一个 canonical decoder/validator；同一资源只保留一个写 owner。
- 移除重复 abstraction，以及没有 production consumer、没有 requirement owner 的实现。requirements 仍要求但不属于当前主链的能力不能静默删除，应进入合法 extension seam，并保持显式未装配或 unavailable。
- Host、Provider、Storage、Tauri 归入相应 adapter/platform boundary；Mock、TestKit 与 conformance double 归 testing；public 只保留薄 facade。core 不得反向依赖 adapter、extension、public、testing 或 composition。
- 跨模块不得 deep import 对方 Application 实现，只能消费 owner 冻结的 internal use-case interface、Port 或 Kernel 稳定 ref/event/receipt。
- 不建立额外迁移 manifest、第二 taskboard、空 barrel、空目录或只为目录对称存在的 wrapper。

当前架构整理按以下 `R-A → R-F` 顺序执行。六步全部属于 **M2 之前的阶段 0**；不得把任何一步解释为已经进入 M2：

1. **R-A Architecture gate：** 收口 `WO-ITEM-01-024`，让 scanner 正确识别并约束 module-core path，验收后 checkpoint。
2. **R-B 已有主模块归位：** 以 Policy 为首个压力样板，随后整理已有 Model、Function、Session 生产代码，验证 `core + adapters/extensions/testing`、真实 consumer 换向和零兼容壳。
3. **R-C 跨域 consumer 脱钩：** 先做 Policy core 的 Admin consumer / ExactRef owner / SCC 纠偏，再做 AppData module-core closure，随后依次处理 Tool、Agent 与其他仍直接依赖 `kernel/admin`、Host/Storage DTO 或 foreign implementation 的模块。每个领域先把调用收回自己的窄 Port/adapter；不得借整理提前实现新产品能力。
4. **R-D 平台底座收窄：** 只有跨域 consumer 已脱钩后，才串行整理 Admin、Kernel、Host、Storage 与 Composition，消除 `kernel/admin` 混杂、Kernel→Host/Storage 反向边、重复平台 owner 和平台 SCC。当前平台仍处于多模块 SCC，禁止一次性大爆炸迁移、scanner exemption 或兼容壳。
5. **R-E 其余 active canonical modules：** Context、TaskBoard、Hook、Checkpoint、Memory、Skill、Plugin、DataSource 等按真实依赖逐个建立生产 core 并归位 adapters/extensions/public/testing；没有生产实现的未来 P1/P2 模块只冻结 owner/boundary 并保持 unavailable，不创建空壳。
6. **R-F 全仓 consolidation Gate：** 对 `packages/sdk/src` 做一次统一收口，确认所有现有 production code 都能解释 owner、模块和层；未声明例外的 flat `domain/application/ports/other` 为0，core反向依赖、跨模块 Application deep import、重复 decoder/validator、重复写 owner、生产多节点 SCC、旧路径 shim 和无 requirement/consumer abstraction 为0，并通过全量 typecheck、architecture/write-owner、API Report、相关行为测试、RC build 与 clean-installed-package smoke。

阶段3 Runtime Core 当前frontier：`WO-ITEM-29-001-CTX` 已 `ready/done/accepted`（Delivery envelope JOIN+context nested labels leftover-pin）。`WO-ITEM-23-001-HASH` 已 `ready/done/accepted`（Artifact mutation intent JOIN+mutationHash identity leftover-pin）。`WO-ITEM-09-002-R` 已 `ready/done/accepted`（Board subscribe 002-Q+afterCursor identity leftover-pin）。`WO-ITEM-09-002-Q` 已 `ready/done/accepted`（Board subscribe 002-P+boardRef ExactRef leftover-pin）。`WO-ITEM-09-002-P` 已 `ready/done/accepted`（Board subscribe `{bufferSize}` leftover-pin）。`WO-ITEM-09-003-K` 已 `ready/done/accepted`（Plan ingest 003-J+expectedBoardRevision leftover-pin）。`WO-ITEM-09-003-J` 已 `ready/done/accepted`（Plan ingest 003-I+boardRef ExactRef leftover-pin）。`WO-ITEM-09-002-N` 已 `ready/done/accepted`（listNodes 002-M+afterCursor identity leftover-pin）。`WO-ITEM-09-003-I` 已 `ready/done/accepted`（Plan ingest 003-H+budget AgentBudget leftover-pin）。`WO-ITEM-09-003-H` 已 `ready/done/accepted`（Plan ingest 003-G+planHash identity leftover-pin）。`WO-ITEM-01-105` 已 `ready/done/accepted`（CASE-007 / ADD-04 leftover-pin remaining unavailable `@prologue/sdk/artifact`）。`WO-ITEM-01-104` 已 `ready/done/accepted`（current 4-binding architecture / 10-binding API governance oracle leftover-pin）。`WO-ITEM-01-009` 已 `ready/done/accepted`（CI/release control plane leftover-pin current passing gates）。OBS-M2 与 OBS-M3 在 Node `24.14.0` 下 mandatory 全 pass、overall `state=pass`（optional Host/Provider `not_run`）。不声称 execute / 真实 Host。不制造 11-cut。不解锁 01-012 / 01-008。M8 仍 blocked（不把 01-014/01-015 leftover 标 ready）。

`WO-ITEM-01-026`已`ready/done/accepted`。public `createRuntime` 绑定 Session/Model/Function/AppData facade。Function source 只消费 Model `prepare/resume/abandon`，不调用 `start`。03 terminal proof只绑定legacy DTO可见facts，删除retryEligible/final且不注入hidden flags。

每个模块的重组验收至少包括：受影响行为测试、strict typecheck、architecture gate、public export/API Report 检查，以及一个 production composition 或 clean-installed-package smoke；不适用项必须说明原因。风险 A/B/C 按本 Goal §8/§9 做 scoped review，Blocker/P1 必须清零。当前执行只使用本 Codex Session 与项目允许的 Codex fresh scoped reviewer，不使用 ForkLight 或 Grok；这条限制不改变 Prologue 产品或 SDK 的 Runtime 中立性。

## 5. 阶段顺序与主链路 Gate

阶段顺序是硬依赖：`阶段 0 架构整理 → 阶段 1 M2 → 阶段 2 M3 → 阶段 3 Runtime Core → 阶段 4 M8 → 阶段 5 M9`。后一个阶段不得与前一个阶段的实现交错；只允许提前设计前一阶段完成后紧邻的一至两份、依赖已经稳定的 WO。

### 阶段 0：全仓 module-local core 架构整理（accepted）

只执行 §4.6 的 `R-A → R-F`。阶段 0 的用户结果不是新增 SDK 功能，而是让现有生产代码具备清楚、可组装、可验证的模块边界，为 M2 留下一条不依赖旧 flat path、隐式 Admin 通道或重复 owner 的稳定底座。

阶段 0 完成必须同时满足：

- `R-A → R-F` 全部完成并各自形成 accepted checkpoint；
- 所有现有 production source 已归入 architecture 声明的平台边界，或 canonical module 的 `core/adapters/extensions/public/testing` 合法位置；未声明例外的 flat production path 为0；
- 当前生产图中的 core反向依赖、foreign Application deep import、Admin/Host/Storage DTO穿透、重复 decoder/validator、重复写 owner、旧路径 shim 和多节点 SCC 为0；
- 每个被整理模块的 current Contract、行为测试、public/API truth、composition/unavailable truth与文档一致；
- strict typecheck、architecture、write-owner、API Report、相关全量行为测试、RC build 和 clean-installed-package smoke全部通过，Blocker/P1为0；
- 阶段0收口时`WO-ITEM-03-029`及其他M2新增功能均未进入accepted diff；其后产生的M2 candidate implementation必须独立验收，不能追溯当作阶段0证据。

只有上述 Gate 全部通过，协调者才把当前阶段切换为阶段 1，并重新审计 M2 的真实前置、public/composition 缺口与可执行队列。

### 阶段 1：M2 安全模型 / Function 纵切（当前阶段）

先形成一个独立 App 能真实使用的最小模型调用闭环：

```text
安装 @prologue/sdk
→ 只通过 public API 创建 Runtime
→ Host handshake 与安全凭证边界成立
→ 创建或恢复 Session / Operation / Attempt
→ 执行 typed Product Function / Model call
→ 产生有界事件、Usage、Receipt 与 ResultResource
→ 持久化结果
→ 进程重启后按 exact ref 恢复或对账
```

M2 完成必须同时满足：

- clean consumer 从真实 tarball 离线安装和运行，不使用 workspace link、deep import 或仓库源码；
- Runtime 暴露真实 Model、Function、Session 及本切片必要 facade，不再只是 type-only 或 `facadeBound:false`；
- Mock/TestKit 与真实 Host 共享 Contract 和状态机，但不冒充真实安全边界；
- 正常、拒绝、超时、取消、Provider 失败、崩溃和重启恢复路径均有行为验证；
- 有真实 Provider / Tauri 条件时运行明确 smoke；没有条件时只能声明对应验证未完成；
- Elsewhere 或 FlyLeaf 至少一个真实消费者完成本纵切验证。

### 阶段 2：M3 安全 Agent 纵切

在 M2 已经可运行的同一 Runtime 上增加最小安全 Agent 闭环：

```text
StartInput
→ Agent turn
→ Model
→ Tool broker
→ policy / approval / sandbox 求交
→ 授权根内 read / write / command 的必要子集
→ checkpoint / effect / receipt
→ terminal result、wait 或 reconciliation
→ 崩溃后恢复
```

M3 完成必须同时满足：

- Agent facade、Tool broker、Policy、Approval、Authorized Root、Checkpoint 和 Operation 真正通过 composition 组装；
- 写文件、命令和网络副作用遵循 `prepare → policy/approval → execute → receipt`；
- 结果不确定时进入 `reconciliation_required`，不自动重放；
- 至少一个外部安装的 minimal-agent 消费者完成正常、拒绝、审批、部分失败、崩溃和恢复验证；
- 真实 Host 安全证据与 Mock 行为证据明确区分。

#### M2 / M3 模块 Contract 与分发 DAG

为支持并行，current frontier明确为 OBS-M2/M3 overall `pass`（Node `24.14.0`，optional Host/Provider `not_run`）。历史06-018与04-034 revision 4两个`ready/ready` implementation及两份Contract fresh review均0/0/0已落地。DAG 03-038→03-037→05-021→01-026→24-015→07-011/04-032/10-009/16-013/20-011/12-013/10-010/13-012/14-013/08-016→01-027→24-016→01-029→08-017→08-018→01-030→08-019→08-020→01-031→08-021→01-032→01-033→01-034→01-035→01-036→01-037→01-038→01-039→01-040→24-017→01-041→01-042→01-043→01-044→01-045→01-046→01-047→01-048→01-049→01-050→01-051→01-052→01-053→01-054→01-055→01-056→01-057→01-058→01-059→01-060→01-061→01-062→01-063→01-064→01-065→01-066→01-067→01-068→01-069→01-070→01-071→01-072→01-073→01-074→01-075→01-076→01-077→01-078→01-079→01-080→01-081→01-082→01-083→01-084→01-085→01-086→01-087→01-088→01-089→01-090→01-091→01-092→01-093→01-094→01-095→01-096→01-097→01-098→01-099→01-100→01-101→01-102→01-103→01-009→01-104→01-105均accepted。正交 `09-003-G→09-003-H→09-003-I→09-003-J→09-003-K均accepted`。正交 `09-002-M→09-002-N均accepted`。正交 `09-002-P→09-002-Q→09-002-R均accepted`。正交 `23-001-JOIN→23-001-HASH均accepted`。其余M3正交DAG不变。不声称 execute / 真实 Host。不把 01-014/01-015 leftover 标 ready。

上述历史“03-029 accepted后05-021即可执行”已失效并被prepared-call DAG取代。Model→Function import=0与01-026唯一composition owner不变。

M2：

```text
R-F accepted
├─ 10-011 Effect + 02-015-B Host + 04-033 terminal replay → 03-029 Model ─┐
├─ 04-031 Session source ────────────────────────────────────────────────┤
├─ 05-022/05-023 Function owner corrections ────────────────────────────┤
├─ 06-018 Admin bundle read（ready/done/accepted）→ 03-038 Model bundle-first（ready/done/accepted）┐
├─ 04-034 Operation fail/retry rev4（ready/done/accepted）────────────────────────────────────────┤
│  04-034 + 03-038 → 03-037 prepared-call（ready/done/accepted）→ 05-021 Function（ready/done/accepted）─┤
└─ 02-015-B Host + 05-022 Function strict correction ───────────────────→ 27-013 AppData
03-029 + 04-031 + 05-021 + 27-013 ─→ WO-ITEM-01-026 M2 integration ─→ WO-ITEM-24-015 OBS-M2
```

M3：

```text
WO-ITEM-24-015 OBS-M2 accepted
→ parallel: WO-ITEM-07-011 Start（accepted）
            WO-ITEM-04-032 Operation binding/Event adapters（accepted）
            WO-ITEM-10-009 prepared Effect（accepted）
            WO-ITEM-16-013 Checkpoint（accepted）
            WO-ITEM-20-011 invoke-skill target（accepted）
10-009 → 12-013 Policy/Sandbox（accepted）
10-009 + 12-013 + 16-013 → 10-010 Approval/dispatch（accepted）
12-013 + 10-010 + 16-013 → 13-012 Root（accepted）
10-010 + 13-012 + 16-013 + 20-011 → 14-013 Tool broker（accepted）
07-011 + 04-032 + 14-013 + M2 Model → 08-016 Agent loop（accepted）
all M3 sources → 01-027 M3 integration/public composition（accepted） → 24-016 OBS-M3
```

分发规则：

- 每个模块 writer 只领取自己的一份 WO，不改全局 composition、package/API Report或其他模块 core；跨模块只交付/消费 owner Contract 中的窄 source/use-case interface。
- `WO-ITEM-01-026/027` 是各阶段唯一 integration writers。M2 的 `02-015-B` 独占本切片 SecureContent stage 的 Tauri `lib.rs/build.rs/ACL/JS bridge` 注册，并先写shared `sqlite.rs/lib.rs/plugin_contract.rs`；它 accepted且writer退出后，`03-029`才可在该baseline上实现Model durable dispatch inspection与21-key execute relation check，且复用existing command、零Host registry/ACL/bridge写。`WO-ITEM-10-011`已`ready/done/accepted`并向03-029交付Effect owner current-lineage只读use case；03只能消费该Port，不能由composition/Model直读Effect row。`01-027`再以这些baseline为输入，独占 M3 跨模块共享 Host 注册。各 M3 安全模块只可先实现彼此正交的 Host primitive。
- 模块设计不冻结远端 mutable hash、固定 case 数或尚不存在的外部环境。每份 WO 在实际开工前只复核 current source path和exact test argv；若 Contract/owner已漂移则回 Plan，不让执行者猜。
- 不因 Contract 已 ready 提前越过阶段 Gate。只有直接前置 accepted、页首执行状态改为 ready、allowlist无冲突时才能派发实现。

**M2 与 M3 均通过，才定义为 Prologue 核心主链路 OK。** 在此之前，M4 及以后 Item 默认只允许处理 M2/M3 的直接硬前置、Contract blocker 或紧邻设计，不进入产品实现。

### 阶段 3：按真实依赖闭合 Runtime Core

核心主链路 OK 后，按 roadmap、`core-release-profile.yaml` 与 WO predecessor DAG，只闭合 exact IDs、它们的直接硬前置，以及实际启用模块已经声称的完整 P0 门；不得因为某模块命中一个 Core ID 就把整个模块提前到 M8。每个进入范围的领域先完成适用 module core，再挂接当前 Core Profile 明确需要的 extension；仍必须通过与该 requirement 风险匹配的 public、composition、消费者、失败和恢复垂直门，而不是只完成 Domain 或 test-only Application。

### 阶段 4：M8 Runtime 1.0 Core RC

M8 是强制中间 Gate，唯一范围输入是 `docs/items/ITEM-01-repository-governance/core-release-profile.yaml` 当前 exact requirement set（当前为 123 IDs）。只有 exact set 按当前 direct checks 和既有适用门逐项通过、required gap 为 0，且实际启用模块已声称的完整 P0 门没有缺口，才可宣布 M8 通过；package、consumer、Harness、Host 与恢复证据只在对应 requirement/Contract 适用时强制。M8 不等于全部 P0 完成，不得把 Runtime 1.0 命名或局部发布物伪称为 Full Capability Matrix。

### 阶段 5：M9 完整能力、迁移与发布

M8 通过后，闭合 Full Capability Matrix、兼容迁移和最终发布门：

- 当前 208/208 个 P0 requirement 全部实现并通过 accepted Gate；
- FlyLeaf、Elsewhere、Collision、Pocket Museum 4/4 完成 clean tarball cutover、单一调用链与旧依赖删除验证；
- Nexus 248/248 exact feature disposition 与所需正向、负向或 App-owned 证据闭合；
- Adeptify 兼容层满足可删除替换条件并按约定删除；
- API Report、构建、tarball、安装、发布、升级和回滚路径通过；
- 全量安全、恢复、并发、真实桌面和发布检查通过。

未被 requirements 正式提升的 P1/P2 正向能力留在后续 Goal；它们可以保留稳定 Contract、module core 边界或 structured unavailable，但不得为了“每个模块都有文件”提前实现。

## 6. Work Order 选择算法

每次领取工作前，从当前事实源重建一次最小关键路径。阶段 0 未通过时，队列只能从 §4.6 的当前整理前沿选择，不适用 M2/M3 的产品 integration 优先级；阶段 0 通过后，才按以下顺序入队：

1. 当前主链路中阻止下一个外部可观察结果的 integration / composition blocker；
2. 该 blocker 的直接前置 Contract、Port、Host、持久化或安全 owner；
3. 当前里程碑内可独立交付并能缩短关键路径的 `ready/ready` WO；
4. 当前执行前沿之后最多一至两份、依赖已经稳定的设计 WO；
5. 其他 ready WO 保持等待；未来里程碑工作不得仅因“可以做”而提前实现。

一份 WO 可以进入实现，当且仅当：

- 直接前置均已 `done/accepted`；
- 页首为 `设计状态 = ready`、`执行状态 = ready`；
- 外部 producer、owner、Host topology、持久化权威和 public Contract 已稳定；
- 它属于当前主链路或直接硬前置；
- 输出有明确生产消费者和接入位置；
- 已说明落在 module core、extension、adapter、composition、public 或 testing 的哪一层，并遵守依赖方向；
- 已声明风险等级 A / B / C 及对应 review、Harness 和验证深度；
- allowlist、验证命令、DoD 和 handoff 足够自包含。

## 7. 防止无限横向扩展

以下是强制收口规则：

1. 新建 WO 必须独立交付可观察行为；同一 Action 内的纯函数、单字段、单解码步骤和单 wrapper 留在同一 WO，不再拆微 WO。
2. 主链路实现必须在同一 WO 接入生产调用链，或明确唯一、已满足设计前置的紧邻 integration WO；不得连续堆积多个无人消费的“半边”。
3. 一个父 WO 连续出现三份纠偏或子切片仍不能关闭可观察调用链时，停止继续拆分，重新检查 Contract、owner 和切片边界。
4. 不用历史 WO 顺序、临时代号或无领域含义的后缀命名生产模块；模块名必须表达长期业务职责。
5. 安全 closed decoder、canonical codec、错误映射和公共校验应由少量明确 owner 复用；不得在每个阶段机械复制同一实现。
6. 新增源文件必须能说明当前或紧邻 production importer。无法说明时标记为设计草案，不进入产品代码。
7. source oracle 只用于架构、安全禁令、public surface 和确需字节兼容的边界；普通行为以输入、输出、状态和副作用测试为主。
8. 每个里程碑必须先通过外部 consumer Gate，再扩展下一里程碑；局部 case 数、文件数、WO 数和 accepted 数不是产品进度指标。
9. 每个进入当前正向实现范围的 canonical module 先闭合 core；extension 只能通过 owner 已冻结的合法 seam 接入，不得要求 core import extension、复制 core owner 或创建并行调用链。
10. 每个里程碑结束前运行 consolidation Gate：合并重复 decoder/guard/source oracle，删除被替代的 wrapper 和主链 orphan，确认 package boundary、依赖方向、public export 与 production importer 一致；未收口不得进入下一里程碑。

## 8. 并行设计与开发

### 8.1 角色

- **协调者**：维护当前关键路径、选择 WO、生成 self-contained handoff、裁决冲突、串行修改共享事实源和完成最终验收。
- **Designer**：补齐当前执行前沿之后一至两份 WO，或修复精确 Contract blocker；不提前设计远期实现细节。
- **Writer**：一次只实现一份 WO；多个 writer 只在文件、owner、Contract、状态机、fixture、测试、数据库和 Host 资源全部正交时并行。
- **Reviewer**：默认只读，只消费 WO、直接 Contract、scoped diff 与相关测试结果，集中报告 Blocker/P1；A 级任务必须 fresh scoped reviewer，B 级允许对同一垂直切片批量 scoped review，C 级可由协调者做 diff/static review；必要 P2 进入 later。
- **Integration writer**：由协调者指定且同一时间只有一个，负责公共 facade、composition、共享 roadmap 和跨 Item 接线。

### 8.2 正交判定

只有同时满足以下条件才允许并行：

- 修改文件集合不重叠；
- 没有共同写 owner；
- 不修改同一 Contract、状态机、数据库表、Host command registry 或 fixture；
- 不依赖对方尚未 accepted 的输出；
- 各自有独立验证命令；
- 合并顺序不会改变语义。

任一条件不满足就串行。并发量由真实正交工作和 review / integration 吞吐决定，不设固定人数，也不为保持忙碌制造工作。

### 8.3 Handoff 与独立性

每次委派必须携带：

- Goal 当前阶段和本 WO 解锁的用户结果；
- WO 路径、直接 Contract、代码基线和前置状态；
- 允许和禁止修改的路径；
- 输入、输出、状态机、安全与恢复边界；
- 验证命令、Definition of Done、已知 blocker 和预期交付物。

handoff 必须先用人话说明“现在的问题、完成后用户或调用方能做什么、保留什么、改变什么、不做什么、如何证明完成”。它是理解同步，不是每份低风险 WO 的人工审批门；只有 Goal/requirement、public Contract、状态机、安全边界、发布范围、外部写入或不可逆动作变化时需要一骏再次确认。

“独立”指不继承实现对话，只读取完成任务必需的 WO、直接 Contract、scoped diff 和测试结果，并默认只读；不得用 Runtime、模型或工具名称代替独立性。

执行不设人为回合上限，以任务完成、提交精确 blocker 或命中停止规则为退出条件。长时间运行的任务等待真实状态变化，不忙轮询；只有 preflight/blocker、首个可验证纵切、ready for review 和 final handoff 才需要同步。

## 9. 单个 WO 的执行循环

1. **定位**：从 Item README 和当前关键路径确认本 WO 的主链路价值、前置和 owner。
2. **分层与风险**：声明属于 module core / extension / adapter / composition / public / testing，并标记 A / B / C 风险等级；纯移动重分包不得静默改变行为。
3. **迁移判断**：标记 `直接迁移 | 部分直接迁移 | 借鉴 | 适配复用 | 全新实现`；先查 Adeptify 已有 source、测试和行为，再决定新增实现。
4. **设计门与反讲**：确认 Contract、Behavior、控制顺序、文件范围和验收已闭合，并用人话说明变化、边界和证据；不完整时只做最小设计纠偏。
5. **实现**：优先最小完整垂直切片，不把行为拆成新的 test-only 半边，不进行无关重构。
6. **分层验证**：开发内循环运行最小相关测试；切片稳定后运行相关 typecheck、行为测试和 smoke；里程碑才运行全量、真实桌面、恢复和发布门。
7. **风险匹配复核**：A 级使用 fresh reviewer；B 级做 scoped behavior review，可批量处理同一纵切的紧密修正；C 级做 diff/static review。所有等级都必须 Blocker/P1 清零，但不重复无关 full gate。
8. **集成与状态**：确认代码已进入生产调用链，并从代码、API Report、composition、安装包和消费者结果派生模块成熟度；只串行更新现有 WO、Item README 和 roadmap，不另建模块台账。
9. **Checkpoint**：产品实现、集成和 Contract 改动精确暂存本 WO 已验收文件并创建聚焦本地 commit；同一 Item 的纯文档/机械 C 级修正可形成一个聚焦 checkpoint。默认不自动 push、merge、reset、clean 或改写历史。

## 10. 验证原则

- 验证证据必须与风险和完成等级匹配；typecheck 或局部单测不能证明 SDK 可安装、Host 安全或主链路可用。
- 同一原始输入在同一信任边界由唯一 owner 完成一次 closed decode、canonical validation 和错误映射，下游只消费 validated type；跨越新的 IPC/网络/持久化/插件边界，或 version、revision、authorization、Host capability 发生变化时必须重新验证。
- Host、权限、secret、网络、文件、命令、持久化和 crash recovery 必须覆盖相关安全、并发、重启和对抗边界。
- Mock 不替代 Tauri Host、Keychain、真实网络、安全边界或 crash recovery 证据。
- 没有真实 Provider key 时使用脱敏录制 fixture；真实 smoke 必须作为独立明确门运行，未运行就诚实报告。
- full gates 在候选稳定后运行一次；review correction 先跑受影响定点门，最终再跑一次相关完整门。
- 按当前阶段使用 FlyLeaf、Elsewhere、Collision、Pocket Museum 中被指定的消费者验证真实安装、调用和兼容迁移；M9 必须 4/4，不在 requirements 之外机会式增加消费者。
- 每个 module core 的 conformance 应能在 Module Testing Harness 中确定性复现；涉及 I/O、持久化或安全边界时，再以同 Contract 运行真实 Adapter/Host 门。Harness 结果必须带可复现 seed、有限诊断和安全摘要，不能泄漏 secret、正文或裸路径。
- 验收事实只来自代码、自动化测试、Git diff、CI、构建产物和真实消费者结果，不创建独立 evidence manifest、模型绑定、source checksum 或流程证明系统。

## 11. Blocker、纠偏与停止规则

执行中发现 Contract 缺口、owner 冲突、共享资源重叠或 WO 无法实现时：

1. 停止猜测和继续编码；
2. 写清症状、事实、影响的调用链和已尝试路径；
3. 找到最小设计 owner，完成一次边界明确的纠偏；
4. 更新原事实源，再以 fresh handoff 恢复原任务；
5. 等待期间只推进当前里程碑内真正正交且已满足入队条件的工作。

以下情况必须暂停并报告，而不是继续扩展：

- 关键需求或完成标准无法判断；
- 相关代码、环境或验证命令无法运行；
- 同一路径两次有目的尝试仍无新增证据；
- 补丁开始互相补偿，根因与实际行为不一致；
- diff 超出 WO 或需要改变 public Contract、状态机、安全、恢复和 owner；
- 新问题不阻塞当前主链路，只是未来优化或理论风险。

阻塞报告必须包含：当前目标、已确认事实、影响、已排除原因、尝试和结果、推荐的最小下一步，以及需要的用户决定或外部条件。不得通过创建第二事实源、兼容层或远期任务绕开 blocker。

## 12. 禁止事项

- 不绑定或强制任何特定开发 Runtime、模型、CLI、厂商或模型组合；
- 不以并发量、Agent 数、WO 数、测试 case 数、提交数或文档体积作为进度；
- 不为填满并发执行未来里程碑或无主链路消费者的工作；
- 不把测试直接调用、Mock 结果、type-only API 或 `facadeBound:false` 声称为产品可用；
- 不把“可插拔”扩大成每个函数抽接口，不引入全局 DI Container、Service Locator、任意动态加载、空 package 骨架或无第二实现需求的 extension point；
- 不创建额外 spec、Goal、taskboard、progress、artifact、evidence manifest、模型绑定、流程 checksum、mutable source hash 或独立验收档案；
- 不恢复已退休的 trace / dispatch / evidence 治理体系；
- 不把 Adeptify、Pi v2、Apache Maka、qm、CodePilot 或其他参考仓库作为 Prologue 运行时 path/git 依赖；
- 不回滚、覆盖或夹带用户已有改动，不进行未经授权的 push、merge、发布或破坏性 Git 操作。

## 13. Goal 完成标准

只有同时满足以下全部条件，才能把本 Goal 标记为完成：

- M8 exact Core Profile required gap 为 0，且 M9 当前 P0 requirement 达到 208/208；若 requirements 经正式评审改变版本，以当前唯一事实源重新派生 exact count，不沿用旧数字猜测；
- M2、M3、M8 及 M9 的外部 consumer Gate 均通过；
- 每个 canonical module 都有明确 owner/core boundary；当前 Gate 纳入、已装配或公开声称可用的模块具有真实 production core、合法 extension seam、Module Kit 和派生成熟度，并达到该 Gate 要求的 `consumer_proven`。未纳入正向范围的 P1/P2 可以稳定 unavailable 或保持设计态；
- 原 flat `domain/application/ports` 与无法说明 owner、生产消费者和架构位置的 production `other` 路径清零；只保留 architecture 明确声明的平台边界；
- core 反向依赖 adapter/extension/public/testing/composition、跨模块 Application deep import、重复 decoder/validator、重复写 owner和无消费者 abstraction 清零；
- 横向能力通过明确 extension/adapter seam 可插拔，未装配时稳定 unavailable，不污染最小主链；
- M2 与 M3 均能从 public facade/composition 运行到真实 receipt、persistence 与 recovery；SDK clean install、API、architecture、Harness 和指定真实消费者证据达到当前里程碑要求；
- `@prologue/sdk` 可以稳定构建、打包、安装、发布、升级并由真实消费者只通过 public API 使用；
- 公共 Contract、核心行为、安全边界、权限、持久化、并发、失败、崩溃恢复和 reconciliation 均有与风险匹配的验证；
- FlyLeaf、Elsewhere、Collision、Pocket Museum 4/4 完成迁移，Nexus 248/248 disposition 闭合，Adeptify 兼容层满足删除门并删除，禁止的运行时依赖为零；
- API Report、文档、代码、测试、Item README 与 roadmap 状态一致；
- 全量相关测试、构建、真实 Host、消费者、恢复和发布检查通过；未运行项为零；
- 所有适用风险级别的 scoped review 均完成，Blocker/P1 缺陷为零；
- 没有已知主链 orphan、重复 owner、反向 extension 依赖、未声明范围缺口或把 future work 伪装成已交付的情况。

达到终点后停止继续开发；新的产品方向、重大范围变化或发布后优化进入新的、单独确认的 Goal。
