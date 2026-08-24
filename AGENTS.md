# Prologue 开发指引

Prologue 是一个可独立嵌入 App 的无 UI AI Client / Agent Runtime SDK，目标是替换并优化 Adeptify SDK。本文只规定开发方式和不可破坏的工程边界，不绑定任何模型、Agent 产品或 Runtime。

根目录 [`GOAL.md`](./GOAL.md) 是完整交付 Prologue 的长期目标、阶段优先级、并行调度和收口门唯一来源。本文件只保存跨 Goal 稳定成立的仓库事实、工程边界和单个 Work Order 执行纪律。执行长期交付任务时必须同时遵守两者；`GOAL.md` 不得弱化本文件的安全和架构边界，本文件也不复制实时里程碑状态。

## 0. 总体目标与推进优先级

- 持续推进并完整交付可安装、可发布、功能完整、安全且可恢复的 `@prologue/sdk`。现有 requirements、architecture、Item 设计和已确认决策不得被无依据删除、弱化或静默替换。
- 可以参考 Pi v2、Apache Maka、OpenCode、Claude Code、Codex、Hermes Agent 等先进 Agent Runtime 补充有用能力，也可以为功能完整性新增必要 WO；但新增能力必须先进入 requirements、architecture 与对应 Item owner，不在实现过程中机会式扩张当前 WO。
- 优先形成整体主链路、核心功能和核心辅助功能的可运行闭环，再按真实依赖完成其余范围。进度同时区分“全部 roadmap”“当前基础 Item”和“可运行主链路”，不以大量未来 WO 的总数掩盖主链路进展。
- Prologue 可以由多人或多个 Agent 协作开发。质量依赖清楚的 Contract、真实行为测试、生产调用链集成和独立复核，不依赖参与者数量、并发槽位、流程数量、固定 case 数、checksum、mutable source hash 或重复状态检查。

## 1. 从哪里开始

执行开发任务时只走这一条路径：

1. 从 `docs/items/README.md` 选择 Item。
2. 打开该 Item 的 `README.md`，确认任务顺序和前置关系。
3. 需要理解整个 Item 时，读取同目录的 `plan.md`、`contract.md`、`behavior.md`。
4. 实现时只领取 `work-orders/` 下的一份 `WO-*.md`。该文件是这个任务的唯一技术需求书，并替代全局开发协议中的 `specs/<task-slug>/spec.md`；Prologue 不为同一任务补写第二份 spec。

产品范围或架构发生变化时，才需要先读：

- `docs/product/requirements.md`：产品需求和需求 ID 的唯一来源。
- `docs/product/architecture.md`：全局架构边界和依赖方向。
- `docs/items/ITEM-01-repository-governance/roadmap.md`：Item、里程碑、依赖和状态。

不要从聊天记录、历史实现、相邻 Item 或文件名猜需求。WO 缺少必要信息时，先补设计，不直接编码。

Item 与 WO 采用 just-in-time 设计：持续补齐全部范围，但只把依赖稳定、接近执行的下一到两份 WO 冻结到 implementation-ready。更远的 blocked WO 保留目标、owner、依赖和退出条件，不提前冻结容易漂移的 exact fixture、mutable hash、argv 和实现细节。

新建 WO 必须同时满足：能独立交付可观察行为、拥有稳定 Contract、包含组合测试、并通过架构门。同一 Action 内的函数拆分留在同一份 WO 里实现和验收，不再为单个纯函数另开微 WO。已存在的历史微切片保持 accepted，不再继续拆。

入队按 **WO 前置 DAG 拓扑排序**，不按 Item 编号、也不按「全世界同时只准一份 WO」。一份 WO 可以进入对应流程，当且仅当：

1. 直接前置 WO 均为 `done/accepted`；
2. 没有未关闭的外国 producer / owner / Host topology blocker；
3. 设计要开工：依赖已稳定到可以冻本切片，且不与正在实现的同一份 Contract/测试路径打架；
4. 实现要开工：页首同时为 `ready / ready`。

前置 WO 做完 ≠ 能编码。外国 Contract、Host topology 或持久化权威仍开着时，只许写精确 blocker，不许把不稳定 WO 标 ready。

主链路保持 **至少 1 份** `ready/ready` 缓冲，避免 design starvation；这是下限，不是全仓库 ready 总数上限。正交 Item 在依赖稳定时可以同时各有一份 ready WO。缓冲为 0 时，主 Session 应立即把设计能力转向最近可解除的依赖或最小 Contract 纠偏。只有目标、草案或 blocker 未解除的 WO 不计入缓冲。缓冲状态直接从 WO、Item README 和 roadmap 派生，不另建 taskboard 或第二事实源。远端、依赖不稳的 WO 仍只保留目标/owner/退出条件，不提前冻 exact fixture、mutable hash、argv 或实现细节。

## 2. 一个可执行 WO 必须包含什么

每份 WO 必须在一个 Markdown 文件中完整写清：

- 功能与用户结果；
- 完成本任务所需的背景，以及明确非目标；
- 所处架构层、上下游 owner 和完整调用链；
- 模块职责、关键算法、控制顺序和状态转换；
- 本切片属于 module core、extension、adapter、composition、public 或 testing 的哪一层，以及允许的依赖方向；
- 输入、输出、错误、版本、Mock 和真实消费者；
- 风险等级 A / B / C，以及该等级要求的 review、Harness 和验证深度；
- 按真实风险写清适用的安全、并发、幂等、失败、崩溃、恢复和回滚边界；不适用项允许写 `N/A` 与一句理由；
- 允许修改的文件、禁止修改的范围和前置任务；
- 正向、负向、边界、恢复、并发验收案例；
- 可直接运行的测试命令和 Definition of Done。

正常 WO 应保持紧凑、自包含且不重复 Item Contract。稳定公共事实写入 `contract.md` / `behavior.md`，WO 只引用并冻结本切片的输入输出、控制顺序、文件范围和验收。普通 WO 默认控制在约 800～1500 词；超过约 2000 词时应先检查是否重复 Contract、混入多个独立切片或提前设计了不稳定后继。

只有页首同时满足以下条件才可开工：

- `设计状态 = ready`
- `执行状态 = ready`
- 前置 Work Order 已完成

`incomplete` 或 `blocked` 表示不能实现。执行者应指出缺失项，不应自行改变 Contract、状态机、安全语义或文件 owner。

实现 handoff 必须先用人话讲清：现在的问题、完成后用户或调用方能做什么、保留什么、改变什么、不做什么、如何证明完成。反讲用于同步理解，不是每份低风险 WO 的人工审批门；只有 Goal/requirement、public Contract、状态机、安全边界、发布范围、外部写入或不可逆动作变化时，才需要一骏再次确认。

## 3. 正常开发流程

```text
需求或缺陷
→ 更新 Item 设计（需要时）
→ 写清并评审单个 WO
→ 实现代码和测试
→ 运行 WO 中的验收命令
→ 代码审查
→ 更新 WO 与 roadmap 状态
```

这是普通仓库流程：不维护 dispatch、envelope、独立测试结果归档、签名链或独立 artifact 仓库。验收事实来自代码、自动化测试、Git diff、真实消费者和 CI 结果。

治理门直接读取当前需求、Item/WO 文档、代码与测试命令；需要真实 Host 或消费者迁移时，直接运行对应验收命令。旧 `trace manifest`、Work Order JSON schema、evidence manifest、accepted-evidence-set 与模型/Runtime 绑定不是当前流程的一部分，不得恢复为开工或发布前置。

执行线可以使用 SubAgent 或由不同开发者承担；执行环境、模型和工具不构成质量证据，实现质量只由 Contract、生产调用链、测试、真实消费者和代码审查决定。

### 3.1 多人 / 多 Agent 调度协议

长期目标、当前里程碑、主链路和队列优先级只按 [`GOAL.md`](./GOAL.md) 判断。`ready/ready` 只是开工必要条件，不是自动入队权；不属于当前里程碑主链路或其直接前置的任务，即使 ready 也保持等待。并发用于缩短关键路径，不以占满人员、Agent 或机器为目标。

1. **产品实现线**：同一当前里程碑内，所有已 `ready/ready`、且 allowlist、owner、Contract、状态机、fixture、测试路径、数据库与 Host 资源均互不重叠的 WO 可以由多个 writer 并行实现。每个 writer 一次只领取一份 WO；任一共享写 owner 或隐含控制顺序重叠时必须串行。
2. **设计线**：只提前设计当前关键路径上紧邻执行前沿的下一至两份 WO。前置已 accepted、外部 blocker 已关闭或诚实窄化、依赖稳定且不修改实现线共享文件时，可以与实现并行。不得为了维持并发提前冻结远期 Item、未来里程碑或尚无生产消费者的 WO。
3. **独立验收线**：默认只读，只读取本 WO、直接 Contract、scoped diff 和相关测试结果。A 级任务必须使用 fresh scoped reviewer；B 级任务做 scoped behavior review，可批量复核同一垂直切片的紧密修正；C 级文档、type-only 和机械变更可由协调者做 diff/static review。所有等级都必须集中报告并清零 Blocker/P1，但不重复运行无关 full gates，也不通过 Runtime、模型或工具名称代替独立性。

协调者只负责关键路径排序、self-contained handoff、共享状态更新、冲突裁决、集成和最终验收。`roadmap.md`、`requirements.md`、`architecture.md`、公共 composition、公共 facade 与跨 Item 状态由协调者或其指定的唯一 integration writer 串行修改。没有安全、正交、主链路相关的任务时允许并发槽位空闲，不得以 starvation 为由执行后续里程碑或把不稳定 WO 标 ready。

执行任务不设人为回合上限，以完成 DoD、提交精确 blocker 或命中停止规则为退出条件。每个执行者使用完成任务所需的最小上下文，不继承无关实现对话；handoff 必须写清 WO、代码基线、依赖、允许路径、验证命令、已知 blocker 和预期输出。后台任务只在状态实质变化时汇报，不忙轮询。

执行中发现 WO 无法实现、Contract 缺口或 owner 冲突时，立即提交精确 blocker 并停止猜测。协调者安排独立设计轮次完成最小纠偏，再以 fresh handoff 恢复原实现；等待期间只继续真正正交、处于当前里程碑且已满足入队条件的工作，不得绕过 blocker 写兼容层或第二事实源。

### 3.2 Accepted WO 本地 Git checkpoint

每份产品实现、集成或 Contract WO 一旦 accepted，应立即形成一个可恢复、可审计的本地 Git checkpoint，再领取下一份产品实现。同一 Item 内、没有产品行为变化的纯文档或机械 C 级修正可以合并成一个聚焦 checkpoint。checkpoint 的前置条件是：WO 的 DoD 与风险匹配的验证已通过；对应风险等级的 scoped review 已完成且 Blocker/P1 为 0；WO、Item README 与 roadmap 状态已由协调者串行同步；实际 diff 与 WO allowlist、Contract 和验收范围一致。

checkpoint 必须按以下顺序执行：

1. 先核对整个工作树，把 accepted WO、其他进行中工作和用户既有改动分开；
2. 只精确暂存该 WO 的文件，禁止使用 `git add -A` 或 `git add .`；
3. 检查 staged diff，确认没有未验收、跨 WO 或来源不明的改动；
4. 创建聚焦单一 WO 的本地 commit，并复核 commit stat 与剩余工作树；
5. checkpoint 默认不自动 push、merge、reset、clean、改写历史或回滚用户改动。

对于本规则启用前已经堆积的共享脏工作树，先做一次 backlog consolidation：能可靠归属到单个 accepted WO 的改动仍分别 checkpoint；确实跨 Item、已共同验收且无法安全拆分的历史改动，允许创建一个明确列出范围的 integration checkpoint。未 accepted、来源不明或仍在 review 的改动保持未暂存。这个例外只用于清理既有 backlog，不适用于后续 WO。

## 4. Item 与文档归属

每个 Item 的全部资料放在自己的目录：

```text
docs/items/ITEM-xx-name/
├── README.md       # 入口、任务顺序和状态
├── plan.md         # Item 范围、依赖、模块拆分和退出门
├── contract.md     # API / Port Contract
├── behavior.md     # 正常、失败、恢复、并发和安全行为
└── work-orders/
    ├── WO-ITEM-xx-001.md
    └── ...
```

不要在其他目录复制同一事实。Item 状态只在 `roadmap.md` 和 Item README 表达；公共行为先更新 `contract.md` / `behavior.md`，再改实现。

## 5. 架构与 API 边界

- 对外只从 `@prologue/sdk` 及明确公开的子路径导入；禁止 consumer deep import。
- 调用链固定为 `App adapter → public facade → application/state machine → Port → Host/Provider/connector → receipt/event`。
- Domain 不做 I/O；Application 编排用例；Port 定义边界；Adapter 实现外部交互。
- Public facade 不承载存储、网络或状态机实现。
- Host 是密钥、网络、文件、命令、加密存储和 OS sandbox 的最终执行边界；JS 不得读取 secret 或绕过 Host。
- 外部副作用遵循 `prepare → policy/approval → execute → receipt`。结果不确定时进入 `reconciliation_required`，不得自动重放。
- Sandbox 与 Approval 独立求交；硬拒绝规则始终生效。
- 大正文、二进制和多模态内容走 `ResultResource`；事件和错误只携带有界安全摘要与 ref。
- Runtime 与 Mock 共享 Contract 和状态机；Mock 不得伪造真实 Host 才能保证的安全能力。
- 同一资源只有一个写 owner；并发修改使用 CAS、lease 或 mutation queue，禁止最后写入者获胜。
- 公共错误使用稳定机器码和安全上下文；日志不得泄漏 secret、正文、绝对路径或未授权资源。
- 公共类型变更必须更新 API Report，并明确兼容性影响。

### 5.1 Module Core 与分包规则

每个由 requirements 与 architecture 声明的 canonical module，都必须在 `packages/sdk` 内拥有一个明确的 module core package boundary；Runtime module registry 只能登记和投影这些已声明模块，不能反向定义产品范围。`core` 表示该模块最小生产主链、状态机、不变量、核心 Application use case 和所需窄 Port；它是内部 package boundary，不要求把每个模块拆成独立 npm 包。进入当前正向实现范围、已装配或公开声称可用的模块必须实现 production core；未来 P1/P2 模块只定义 owner/core boundary 并稳定 unavailable，不提前生成空实现。

具体目录、平台包、依赖方向、Module Kit 与物理拆包条件只以 `docs/product/architecture.md` §3.1 为准。只创建当前真实需要的目录，不为了对称生成空包、空 barrel 或单层转发 wrapper。

- module core 可以依赖 Kernel core；跨领域调用只能通过 owner module 冻结的 internal use-case interface，或交换 Kernel 稳定 ref/event/receipt，禁止 deep import 另一个模块的 Application 实现。Port 只表示 owner core 所需的外部能力，不是任意跨领域通道。
- extension、adapter、public facade、testing 和 composition attachment 可以依赖本模块 core；core 禁止反向 import 可选 extension、plugin、外部 adapter、testing 或 composition。
- Adapter 实现 owner Port；extension 只能通过 owner 已冻结的 Contract、use-case、Port、Strategy 或 attachment seam，由 `src/composition/` 唯一装配根按显式依赖接线。extension 默认不得互相 deep import，也不得复制 core 状态、另建写 owner、绕过 Effect/Policy/Receipt 或改变 canonical 状态机。
- 纯 Host、Provider、协议或外部执行 adapter 必须实现已有 owner 的 Port，不为适配器本身伪造一套 Domain core。
- 跨模块平台包必须遵守 architecture §3.1 的窄 core；不能混入领域业务或演化为万能 shared 层。
- `packages/sdk` 继续是唯一正式 SDK 发布包；新物理 workspace package 必须先满足 architecture §3.1 并通过相应 review。

每个进入当前 Gate、已装配或公开声称可用的 canonical module，都按 architecture、对应 Item Contract 和当前 Gate 闭合 Module Kit。它是交付检查清单，不是新 manifest、状态文件或第二事实源；具体字段和适用门只由这些事实源冻结。成熟度 `designed → internal_implemented → composed → public → consumer_proven` 只从现有文档、代码、composition、API Report、安装包和消费者结果派生，不另建模块台账；只有达到当前 Gate 要求的 `consumer_proven` 才能在该范围内称为交付。

分包整理必须一次只处理一个可验证的 module core 或一组紧密内聚的平台 core。先冻结依赖图、public surface 和行为基线，再移动文件和收紧 imports；纯重分包不得同时静默改变状态机或 Contract。每个整理切片必须运行受影响行为测试、依赖方向检查、typecheck、public export/API Report 检查和至少一个 production composition 或 clean-package smoke。

## 6. 参考源码与许可

参考优先级：

1. `/Users/yijunwang/code/adeptify`：主要替换目标和行为基线。
2. `Pi v2`、`Apache Maka`、`qm`、`OpenCode`、`Claude Code`、`Codex`、`Hermes Agent`、`CodePilot`：补充实现参考；复制 MIT / Apache-2.0 代码前仍需登记来源、许可证与 NOTICE 要求。
3. Adeptify Nexus：通用 runtime/domain capability 来源；产品 UI/Shell 不直接迁入。
4. 官方产品文档与协议规范。

每份 WO 在设计或实现前先标记迁移分类：`直接迁移 | 部分直接迁移 | 借鉴 | 适配复用 | 全新实现`。优先查找 Adeptify 已有 source、测试和行为，避免重复设计与开发；只有确认没有可复用基础或现有行为不满足 Prologue Contract 时才全新实现。

对 Adeptify 的窄域调研使用独立、边界明确的研究任务：第一轮定位相关 source、测试和行为，第二轮比较 Prologue Contract 与迁移差异；只有发现冲突、安全风险或证据不足时才进行第三轮自检。研究结果只回传结论、关键路径和差异，不复制完整研究对话，也不绑定具体 Runtime、模型或 CLI。

一骏作为 Adeptify 作者，已授权 Prologue 在替换 SDK 的范围内复制、修改和再发布相关源码。仍应按 Item 做最小 vendor-in，并在 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 登记源路径、commit、许可证、复制文件、改造点和归属。

禁止把 Adeptify、CodePilot、Pi v2、Apache Maka 或 qm 作为 Prologue 的运行时 path/git 依赖。在 Adeptify 仓库工作时，不读取或调用其中的 `adeptify-*` Skill。

## 7. 实现与验证纪律

- 实现 WO 在开工前声明风险等级：**A** = public/Port Contract、composition root、identity/secret、Host/Effect/Policy、持久化、并发、恢复、迁移或发布；**B** = 普通 Domain/Application 行为及局部 Adapter；**C** = 不改变 public/Port Contract、API Report、wire/schema、兼容性或运行时行为的内部文档、内部 type-only、格式化和机械迁移。多个等级同时适用时取最高等级；有争议只能升档，不能降档。风险等级只决定复核与验证深度，不创建新审批角色、签名链或独立状态系统。
- 每个执行 Agent 一次只实现一份 WO，改动只落在它列出的文件范围内。多份 `ready/ready` 且 allowlist 正交的 WO 可以由不同 writer 并行；同一共享文件不得两个 writer 同时改。
- 文件保持单一职责，接口窄且有语义；避免裸路径、裸 SQL、Provider raw frame 和无约束 `Record<string, unknown>`。
- 同一份原始输入在同一信任边界由唯一 owner 完成 closed decode、canonical validation 和错误映射，下游只消费 validated type，不重复解析原始值。跨越新的 public/IPC/network/persistence/plugin/Host 边界、ownership/snapshot 边界，或 version、revision、authorization、capability、安全策略发生变化时，必须按 Contract 重新校验、复制、冻结或绑定 fingerprint。
- 实现中若必须改变 public/port Contract、状态机、安全、恢复或文件 owner，停止编码并先修订设计。
- 测试按风险分层，不为每份 WO 机械复制全部场景：Host、权限、secret、持久化与 crash recovery 切片覆盖安全、并发、重启和对抗边界；普通 Application/Domain 切片覆盖主路径、canonical invalid、幂等及相关 fault；type-only、文档和机械迁移只跑针对性的 typecheck、focused regression 与 diff。
- 复杂 fixture 或矩阵必须先用最小可执行证明验证 runner：至少一个正常、一个失败、一个恢复或并发代表场景，确认不依赖 `caseId` 分派、expected 反向配置 fake 或 candidate 自证后才扩展。固定 case 数不是质量指标；只有 wire compatibility、canonical encoding 或明确 Contract 需要时才维护大规模 literal fixture。
- source/AST oracle 只用于依赖方向、禁止 deep import、安全硬禁令、public exports、构建产物和确需字节兼容的协议；普通产品行为必须以输入、输出、状态转换、event、effect、receipt、resource 和恢复结果做黑盒验证。
- 开发内循环只跑最小相关测试；切片稳定后跑相关 typecheck、行为测试和一次可操作 smoke；里程碑才跑全量、真桌面与恢复。未受影响的包和门不重复运行。
- 使用 Elsewhere、FlyLeaf 等已指定真实消费者验证迁移与兼容性；当前不扩展到其他 SDK 消费者，除非 requirements 或对应 WO 明确加入。
- 没有真实 Provider key 时使用脱敏录制 fixture；真实 smoke 必须显式运行，不能作为普通单测前置。
- 不用 mock 结果替代 Tauri Host、Keychain、网络、安全或 crash recovery 的真实证据。
- Module Testing Harness 的具体边界只以 `docs/product/architecture.md` §16.1 和对应 Item Contract 为准。实现与测试必须复用其 deterministic authority、fault/restart/concurrency、safe capture、TestKit/真实 Adapter parity 与 clean installed-package runner；不另建 Harness Contract 或状态源。
- External Execution Harness 是 ITEM-25 的可选执行 Adapter，不等于 Testing Harness；Research Harness 是 App/Integration Profile，也不属于测试基础设施。三者不得共享业务状态机或用 Mock/外部 Runtime 冒充 Host 安全证据。
- 每个 module core 根据适用性覆盖正常、canonical invalid、幂等、fault、durable restart/recovery、stateful concurrency、I/O parity 和 installed-package smoke；不适用项写 `N/A + 原因`，不机械复制固定矩阵。
- 完成后只需报告改动文件、测试结果和未决问题；不生成额外证据目录。
- 不创建 artifacts、evidence manifest、模型绑定、独立验收档案、source checksum、fixture checksum、mutable source hash pin、mtime/inode证明或其他与产品交付无关的协调机制。产品 Contract 本身需要的内容 digest、发布 artifact 完整性和安全加密校验不受此限制。
- full gates 在候选稳定后运行一次；review correction 后只先跑受影响的定点门，最终再跑一次相关完整门。状态没有变化时不轮询、不重复报告、不重复验收。

## 8. 变更维护

- 新需求先写入 `docs/product/requirements.md` 并分配需求 ID，再映射到 Item。
- 新 Item、里程碑、依赖或状态更新写入 `docs/items/ITEM-01-repository-governance/roadmap.md`。
- 架构级决策更新 `docs/product/architecture.md`。
- 市场或参考事实更新 `docs/product/market-reference.md`。
- 文档结构运行 `node scripts/check-docs.mjs` 检查。
- `check-docs` 同时核对 36 个 Item、303 个需求 ID（P0 208 / P1 84 / P2 11）和已登记的 Work Order 迁移映射；它不生成或消费独立 trace/evidence 文件。
- 按 §3.2 为 accepted 产品实现、集成和 Contract WO 创建聚焦的本地 checkpoint；同一 Item 的纯文档/机械 C 级修正可以合并为一个聚焦 checkpoint。均不得夹带无关重构或回滚用户已有改动；只有清理本规则启用前的既有 backlog 时，才允许使用其中定义的单次 integration checkpoint 例外。
