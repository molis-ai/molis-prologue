# Prologue 开发指引

Prologue 是一个可独立嵌入 App 的无 UI AI Client / Agent Runtime SDK，目标是替换并优化 Adeptify SDK。本文只规定开发方式和不可破坏的工程边界，不绑定任何模型、Agent 产品或 Runtime。

## 0. 总体目标与推进优先级

- 持续推进并完整交付可安装、可发布、功能完整、安全且可恢复的 `@prologue/sdk`。现有 requirements、architecture、Item 设计和已确认决策不得被无依据删除、弱化或静默替换。
- 可以参考 Pi、OpenCode、Claude Code、Codex、Hermes Agent 等先进 Agent Runtime 补充有用能力，也可以为功能完整性新增必要 WO；但新增能力必须先进入 requirements、architecture 与对应 Item owner，不在实现过程中机会式扩张当前 WO。
- 优先形成整体主链路、核心功能和核心辅助功能的可运行闭环，再按真实依赖完成其余范围。进度同时区分“全部 roadmap”“当前基础 Item”和“可运行主链路”，不以大量未来 WO 的总数掩盖主链路进展。
- Prologue 当前是单人开发仓库。质量依赖清楚的 Contract、真实行为测试和独立复核，不依赖流程数量、固定 case 数、checksum、mutable source hash 或重复状态检查。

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
- 输入、输出、错误、版本、Mock 和真实消费者；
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

这是普通单人仓库流程：不维护 dispatch、envelope、独立测试结果归档、签名链或独立 artifact 仓库。验收事实来自代码、自动化测试、Git diff 和 CI 结果。

治理门直接读取当前需求、Item/WO 文档、代码与测试命令；需要真实 Host 或消费者迁移时，直接运行对应验收命令。旧 `trace manifest`、Work Order JSON schema、evidence manifest、accepted-evidence-set 与模型/Runtime 绑定不是当前流程的一部分，不得恢复为开工或发布前置。

执行线统一使用 Grok CLI 的持续任务模式（Goal 模式），固定使用 Grok 4.6 与 `xhigh`。实现质量由 Contract、测试和代码审查决定，同时必须遵守本文件规定的模型与运行模式。

### 3.1 主 Session 调度协议

长期采用并行正交流水线。所有 Grok CLI 任务（实现、设计、复核、纠偏和调研）统一使用持续任务模式（Goal 模式）、Grok 4.6、`xhigh`，不设置 `--max-turns` 上限；以任务完成、精确 blocker 或停止规则为退出条件。角色队列应尽量持续有真实工作、避免主动断档。

1. **产品实现线**：所有已 `ready/ready`、且 allowlist 互不重叠的 WO 都可以同时进入实现。每个 writer 只领取一份 WO。产品 allowlist、owner、fixture、测试、Contract、状态机、数据库/Host 资源任一重叠则必须串行。不设 writer 数量上限；上限只来自正交性和机器/评审吞吐。每条线均使用 Grok CLI 的持续 Goal 模式、Grok 4.6、`xhigh`，不设置 `--max-turns` 上限。
2. **设计线**：所有「前置已 accepted、外国 blocker 已关闭或已诚实窄化、依赖稳定」的下一份 WO 都可以进入设计。多条设计线可并行，但不得改同一 Item 的 `contract.md` / `plan.md` / 正在实现的 WO，也不得改实现线正在使用的测试路径。不提前把远期 blocked WO 冻成 ready。设计线与实现线并行。
3. **独立验收线**：fresh context 消费已稳定切片。多份互不重叠的 scoped review 可并行。reviewer 只消费明确 scope，集中报告 Blocker/P1，并对相关安全边界、异常路径和扩展性做有范围的对抗性检查；不得为了占满并发重复跑 full gates、审查移动目标或制造理论性工作。不设置 `--max-turns` 上限。

主 Session 只负责排序、self-contained handoff、共享状态更新、冲突裁决和最终验收，不承担持续微调实现。`roadmap.md`、`requirements.md`、`architecture.md` 与跨 Item 状态只由主 Session 串行更新。有真实、正交、可入队的工作时不得主动断档；不正交时立即串行；确无安全任务时明确报告 starvation，而不是伪造并发或把不稳定 WO 标 ready。

这里持续的是角色队列，不是同一个 Agent 长驻。每个执行 Agent 仍使用 fresh context，只读取本 WO、直接 Contract、允许文件和验证命令；不继承主 Session 全历史，完成一个边界明确的任务后退出，由下一 fresh Agent 接续该角色。Agent 仅在 preflight/blocker、首个垂直切片、ready for review 和 final handoff 时汇报。共享 roadmap、Item 状态、acceptance 投影和跨线冲突裁决只由主 Session 在验收后串行更新。

独立性来自 fresh context、scoped input 和只读边界；所有并行线统一使用 Grok CLI 的 Grok 4.6 `xhigh` Goal 模式，不要求不同 Runtime 交叉。复核优先一次性汇总问题；修复后做一次定点回归和最终相关门，不进行无边界的多 Runtime 往返审查。

执行中发现 WO 无法实现、Contract 缺口或 owner 冲突时，执行 Agent 立即提交精确 blocker 并停止猜测；主 Session 将该 blocker 交给新的 Grok CLI Goal 设计轮次做最小设计纠偏，再用 fresh handoff 恢复原实现。等待纠偏期间可以继续推进真正正交且已 ready 的工作，但不得绕过 blocker 写兼容层或第二事实源。

### 3.2 Accepted WO 本地 Git checkpoint

每份 WO 一旦 accepted，应立即形成一个可恢复、可审计的本地 Git checkpoint，再领取下一份产品实现。checkpoint 的前置条件是：WO 的 DoD 与风险匹配的验证已通过；fresh scoped review 的 Blocker/P1 为 0；WO、Item README 与 roadmap 状态已由主 Session 串行同步；实际 diff 与 WO allowlist、Contract 和验收范围一致。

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

## 6. 参考源码与许可

参考优先级：

1. `/Users/yijunwang/code/adeptify`：主要替换目标和行为基线。
2. Adeptify Nexus：通用 runtime/domain capability 来源；产品 UI/Shell 不直接迁入。
3. `/Users/yijunwang/reference/CodePilot`：产品与行为参考；BUSL-1.1，禁止复制代码。
4. `/Users/yijunwang/code/reference/pi`、`qm`：补充实现参考；复制 MIT 代码前仍需登记来源。
5. 官方产品文档与协议规范。

每份 WO 在设计或实现前先标记迁移分类：`直接迁移 | 部分直接迁移 | 借鉴 | 适配复用 | 全新实现`。优先查找 Adeptify 已有 source、测试和行为，避免重复设计与开发；只有确认没有可复用基础或现有行为不满足 Prologue Contract 时才全新实现。

对 Adeptify 的窄域调研统一使用 Grok CLI 的持续 Goal 模式，固定使用 Grok 4.6 与 `xhigh`：第一轮定位相关 source、测试和行为，第二轮比较 Prologue Contract 与迁移差异；只有发现冲突、安全风险或证据不足时才进行第三轮自检。Grok 只回传结论、关键路径和差异，不把完整调研对话复制进 Codex 主 Session。

一骏作为 Adeptify 作者，已授权 Prologue 在替换 SDK 的范围内复制、修改和再发布相关源码。仍应按 Item 做最小 vendor-in，并在 `docs/items/ITEM-30-adeptify-compat-migration/migration/VENDOR.md` 登记源路径、commit、许可证、复制文件、改造点和归属。

禁止把 Adeptify、CodePilot、Pi 或 qm 作为 Prologue 的运行时 path/git 依赖。在 Adeptify 仓库工作时，不读取或调用其中的 `adeptify-*` Skill。

## 7. 实现与验证纪律

- 每个执行 Agent 一次只实现一份 WO，改动只落在它列出的文件范围内。多份 `ready/ready` 且 allowlist 正交的 WO 可以由不同 writer 并行；同一共享文件不得两个 writer 同时改。
- 文件保持单一职责，接口窄且有语义；避免裸路径、裸 SQL、Provider raw frame 和无约束 `Record<string, unknown>`。
- 实现中若必须改变 public/port Contract、状态机、安全、恢复或文件 owner，停止编码并先修订设计。
- 测试按风险分层，不为每份 WO 机械复制全部场景：Host、权限、secret、持久化与 crash recovery 切片覆盖安全、并发、重启和对抗边界；普通 Application/Domain 切片覆盖主路径、canonical invalid、幂等及相关 fault；type-only、文档和机械迁移只跑针对性的 typecheck、focused regression 与 diff。
- 复杂 fixture 或矩阵必须先用最小可执行证明验证 runner：至少一个正常、一个失败、一个恢复或并发代表场景，确认不依赖 `caseId` 分派、expected 反向配置 fake 或 candidate 自证后才扩展。固定 case 数不是质量指标；只有 wire compatibility、canonical encoding 或明确 Contract 需要时才维护大规模 literal fixture。
- 开发内循环只跑最小相关测试；切片稳定后跑相关 typecheck、行为测试和一次可操作 smoke；里程碑才跑全量、真桌面与恢复。未受影响的包和门不重复运行。
- 使用 Elsewhere、FlyLeaf 等已指定真实消费者验证迁移与兼容性；当前不扩展到其他 SDK 消费者，除非 requirements 或对应 WO 明确加入。
- 没有真实 Provider key 时使用脱敏录制 fixture；真实 smoke 必须显式运行，不能作为普通单测前置。
- 不用 mock 结果替代 Tauri Host、Keychain、网络、安全或 crash recovery 的真实证据。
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
- 按 §3.2 为 accepted WO 创建聚焦的本地 checkpoint，不夹带无关重构，也不回滚用户已有改动；只有清理本规则启用前的既有 backlog 时，才允许使用其中定义的单次 integration checkpoint 例外。
