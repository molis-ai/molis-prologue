# Prologue 实现后质量收口与代码简化计划

状态：`draft`

## 1. 文档定位

本文是 Prologue 在具体功能实现完成后进行质量收口的总指导，覆盖代码整理、边界确认、调用链核对、测试补强、冗余去除、代码简化和扩展性确认。

本文不替代以下事实源：

- 产品需求与需求 ID：`docs/product/requirements.md`
- 全局架构与依赖方向：`docs/product/architecture.md`
- Item 目标、边界与行为：对应 Item 的 `README.md`、`plan.md`、`contract.md`、`behavior.md`
- 单项执行范围与验收：对应 Item 的 `work-orders/WO-*.md`
- Item 状态、依赖和里程碑：`docs/items/ITEM-01-repository-governance/roadmap.md`

本文只规定后续如何有序收口，不创建第二套 taskboard、evidence manifest、trace 目录或独立验收档案。交付事实仍来自代码、测试、Git、CI 和现有 Item/WO 状态。

代码简化方法参考了 [DeepSeek Harness 的 `dsh-find-simplifications` 方法](https://github.com/deepseek-ai/deepseek-harness/blob/master/.agents/skills/dsh-find-simplifications/SKILL.md)，但只吸收其中“广泛调查、基于消费者证据判断、检查生命周期 owner、比较手写基础设施与现有依赖、记录净删除收益”的部分。Prologue 不引入 Agent Notes 目录、第二套候选事实源或额外证据系统；候选统一进入当前 Hardening WO、对应 Item 文档或 later 分类。

## 2. 总目标

按 Work Order 的前置依赖和实现成熟度，逐步收口已经完成的能力，使每个 Item 都达到以下状态：

1. 能用人话说明它解决什么问题，以及明确不负责什么；
2. 能指出它拥有的状态、数据、Contract 和唯一事实源；
3. 能追通主调用链、关键失败链和适用的恢复/幂等/并发链；
4. Domain、Application、Port、Adapter/Host 的边界清楚，没有越权或第二事实源；
5. 代码中没有高置信的局部死代码、无效分支、重复实现或无意义包装；
6. 主路径、负向、边界和与风险匹配的恢复/并发行为有真实测试证据；
7. 至少一个真实扩展方向不会迫使调用方绕过现有边界；
8. 剩余问题已经分类为当前必须修复、later 或明确不处理。

目标不是让全仓库永远处于“没有任何可改进之处”的状态，而是让高风险问题收敛，并为剩余问题提供有限、明确的后续入口。

## 3. 总体指导方针

### 3.1 先 Contract 和边界，后清理代码

任何涉及公共 API、Port Contract、状态机、持久化事实、安全语义、恢复语义或文件 owner 的变化，都必须先回到对应设计和 WO 更新，不能在整理过程中静默改变。

### 3.2 依赖顺序优先于 Item 编号

推进顺序来自 roadmap 和 WO 前置 DAG，不按 `ITEM-01 → ITEM-02 → ...` 机械扫描。一个 Item 内部也可以拆成多个独立 slice；只有直接前置稳定、设计与执行状态满足开工条件的 slice 才进入收口。

### 3.3 一个收口任务只处理一个清晰边界

一个 Hardening WO 默认只覆盖一条稳定调用链或一组单一 owner。若一个 Item 有多条互不依赖的调用链，应拆成多个 WO；若它们共享 Contract、状态机、测试路径、数据库或 Host 资源，则串行处理。

### 3.4 正确性优先，简化其次，抽象最后

默认顺序为：

```text
Contract / 安全 / 状态 / 恢复正确
→ 纵向调用链简化
→ 横向重复归并
→ 扩展性确认
→ 发布级硬化
```

不为了减少行数、统一命名或追求抽象完整而改变已经稳定的行为。

### 3.5 以行为证据判断收益

一个整理动作至少应带来以下一种明确收益：减少事实源、减少调用层次、减少状态分支、减少重复校验、减少 owner 数量、提高关键行为可验证性或降低扩展成本。只有视觉上的“更整齐”而没有行为或维护收益的改动进入 later。

### 3.6 默认小步、单 writer、一次收敛

共享工作树中默认只有一个产品代码 writer。每份 WO 由一个 fresh context 完成，经过一次 scoped review 和一次定向修正；如果同一个问题经过两次有目的的尝试仍无法解释，应回到设计，而不是继续堆补丁。

## 4. 整体推进阶段

### 阶段 0：准备与排序

先从现有 roadmap、Item README 和 WO 建立收口候选顺序，确认：

- 哪些 WO 已 `done/accepted`；
- 哪些代码仍属于进行中的 dirty work；
- 哪些 Item 仍有外国 producer、Host topology 或持久化 owner blocker；
- 哪些调用链已经稳定到可以检查；
- 哪些共享 Contract 会造成串行依赖。
- WO 页首的设计/执行状态、直接前置、ready/ready 缓冲和 Item README/roadmap 是否互相一致；
- 当前切片的迁移分类、许可证/VENDOR 归属、公共包/API 门和 Core/Full release profile 是否已经明确。

当前正在实现、Contract 尚未稳定或 owner 仍有 blocker 的范围，不进入大规模横向整理；只允许做当前 WO 必需的局部修正。

### 阶段 1：逐 Item 建立事实视图

对一个具备收口条件的 Item，先确认职责、边界和调用链，不马上做重构。理解范围只覆盖当前已实现 slice 及其直接上下游，不扩展到整个仓库。

### 阶段 2：纵向收口

沿一条调用链检查并简化：

```text
Public facade
→ Application / State Machine
→ Port
→ Adapter / Host / Provider
→ Receipt / Event / Resource
```

先确认每一层确实承担不同职责，再删除无意义的中间对象、重复转换、无效分支和只转发不增加语义的包装层。

### 阶段 3：横向归并

只有参与归并的 Item 和 Contract 都稳定后，才跨模块检查重复的 codec、校验、错误映射、冻结/复制逻辑、类型、测试夹具和基础设施。归并必须明确唯一 owner、消费者和兼容影响，不允许形成第二个共享事实源。

### 阶段 4：跨 Item 集成验证

检查上下游 Contract、错误码、receipt/event、状态事实、Host boundary 和真实消费者是否贯通。跨 Item 的修复必须按依赖串行，不因为代码看起来相似就同时修改多个 owner。

### 阶段 5：发布前硬化

候选版本稳定后集中运行与风险匹配的完整类型检查、行为测试、构建、真实 Host/Provider smoke、恢复测试、包边界/API 检查和真实消费者迁移验证；同时检查资源容量、清理、迁移/兼容和许可证边界。必须区分 exact Core Profile 与 Full Capability Matrix，不得用 Core 的通过声称 Full 已完成。Full gate 在候选稳定后运行一次，修正后先跑定点门，再跑一次相关完整门。

## 5. 每个 Item 的固定步骤

### 5.1 Preflight

读取对应 Item 的 README、设计文件、已领取 WO、直接上下游 Contract 和相关测试；检查 Git 状态，分开当前 WO、其他进行中工作和用户既有改动。同步核对 WO 页首的 `设计状态/执行状态`、直接前置、外国 blocker、迁移分类，以及 `Item README → roadmap → 实际 diff/测试` 的事实链。未满足 `ready/ready` 或前置未 accepted 时，不把代码现状倒推成可执行或已完成。

若涉及 Adeptify/Nexus 或其他外部来源，先确认 `直接迁移 | 部分直接迁移 | 借鉴 | 适配复用 | 全新实现` 分类、来源路径、许可证和 `VENDOR.md` 归属；不能因为代码已经存在就跳过来源和兼容审计。

### 5.2 Scope freeze

冻结本轮：

- 当前要收口的功能 slice；
- 允许修改的文件和 owner；
- 直接上游、下游和真实消费者；
- 明确的非目标；
- 对应的验证命令。

不把整个 Item 的未来 blocked 范围混入当前收口。

### 5.3 Role map

用人话说明：

- 这个 Item 给用户或调用方带来什么结果；
- 它接收什么输入、产生什么输出；
- 它拥有哪部分状态和事实；
- 哪些能力属于其他 Item；
- 哪个模块是唯一写 owner；
- 哪些错误、receipt、event 或 resource 是它负责产生的。

### 5.4 Call-chain audit

至少追通一条主链，并按风险补充：

- 正常主路径；
- 输入无效、权限拒绝、依赖缺失等负向路径；
- 幂等和重复调用；
- 并发/CAS/lease/mutation queue；
- crash、未知外部结果和恢复路径；
- 大正文、secret、文件、网络或 Host 副作用边界。

调用链要能解释每层的输入、输出、错误映射和状态变化，而不是只列文件名。

### 5.5 Correctness and boundary audit

对照 Contract、Behavior、代码和测试逐项检查：

- 状态转换是否完整且无隐含旁路；
- 是否存在第二事实源或最后写入者获胜；
- Domain 是否做了 I/O；
- facade 是否承载了存储、网络或状态机实现；
- Host 是否仍是 secret、文件、命令、网络和 sandbox 的最终边界；
- prepare → policy/approval → execute → receipt 是否完整；
- 不确定外部结果是否进入 `reconciliation_required`；
- 错误和日志是否泄漏正文、secret、绝对路径或未授权资源。

### 5.6 Code and simplification audit

把发现的问题分为：

1. **高置信删除**：未使用的局部函数、常量、类型导入、无效分支、明显 no-op；
2. **语义保持重构**：重复 codec、重复校验、重复错误投影、重复复制/冻结逻辑；
3. **Contract 级重设计**：合并状态、改变 owner、修改公共 API、引入新抽象。

前两类可在当前 Hardening WO 中处理；第三类必须停止清理，更新设计并创建新的 WO。

候选发现和判定按第 6.3～6.8 节执行：先看真实生产消费者和大块生产代码，再深入单个符号或 helper；`knip`、未使用检查、测试搜索和代码相似度工具只能提供线索，不能替代调用链、Contract 和 owner 证据。

### 5.7 Test audit

测试层级按风险选择：

1. 语法、类型、格式、静态未使用检查；
2. 当前模块的主路径、负向和边界测试；
3. 幂等、并发、崩溃、恢复和安全测试；
4. 相关上下游集成测试；
5. 真实 Host、Provider、消费者或 package smoke；
6. 里程碑或发布候选的完整门禁。

测试不能只证明函数能运行，必须证明边界、状态和失败语义。

### 5.8 Verification evidence and fixture audit

对复杂 fixture、矩阵和测试 runner 额外检查证据独立性：

- 先用最小 runner 证明至少一个正常、失败、恢复或并发场景，再扩展大矩阵；
- 禁止通过 `caseId` 分派行为、用 expected 反向配置 fake、让 candidate 自己生成并验证自己的 expected，或用 Mock 结果冒充真实 Host/Keychain/网络/crash recovery 证据；
- WO 写了 exact argv/direct command 时，按原命令运行，不用更宽的 package script 或另一个 wrapper 替代；
- 测试、fixture、snapshot 和生成 expected 是证据，不是唯一 Contract 真相；要和 Item Contract、真实消费者、代码 diff、错误/状态行为交叉核对；
- 对每个删除或合并的实现，确认没有留下只验证旧行为的 fixture、snapshot、测试 helper 或负向保护；仍需要保护“不可用/拒绝/不支持”的测试必须保留。

如果测试只能证明“函数能运行”，却不能证明 owner、状态、边界、恢复或安全语义，收口不能标记完成。

### 5.9 Public surface, compatibility and migration audit

对已实现或声称可用的切片，检查：

- public facade、subpath、exports、declaration graph、API Report 和内部 source 是否一致；consumer 不需要 deep import；
- `implemented`、`unavailable`、明确不支持和 stable fallback 的语义是否一致；import/resolution 成功不能自动升级 capability truth；
- Core Profile、Full Matrix、启用模块和 clean consumer 的范围是否分开，未装配能力不能被空模块或 Mock 冒充；
- public、wire、durable schema、legacy alias、migration、replay 和 compatibility 行为是否有版本/升级/回滚结论；不能只删除当前实现而遗留旧格式或双 owner；
- 外部来源的复制、改造、许可证、VENDOR 登记和删除 Gate 是否闭合；迁移后的真实消费者是否仍走同一 public/Host/Port 调用链。

### 5.10 Resource, capacity and operability audit

除功能正确性外，按实际风险确认边界和资源能否收回：

- 正文/二进制大小、分页、并发数、队列深度、超时/deadline、backpressure、cursor、重试次数和 rate limit；
- ResultResource、临时目录、文件句柄、子进程、网络连接、lease、lock、worker、callback、timer 和 disposer 的释放路径；
- cancel、timeout、crash、restart、response loss、partial write 和 unknown external result 后不会泄漏资源、重复执行或留下半成品事实；
- storage retention、purge、GC、增长上界和迁移后的旧数据处理；性能基线只在 Contract 或 release gate 涉及时加入，不为所有 Item 机械制造 benchmark。

### 5.11 Post-change closure and checkpoint audit

删除、合并或迁移完成后做一次反向闭合检查：

- 用 `rg` 搜索被删除的 symbol、文件名、export、event、config key、wire string、package path、fixture、generated report、migration 和兼容入口；
- 检查没有 stale import/export、重复 registry、第二 owner、旧 README/WO 链接、已删除能力的正向测试或无意保留的 generated output；
- 对 `unavailable`、拒绝和 no-op 等负向 Contract 做一次回归，确认清理没有把“不可用”变成 silent fallback；
- 运行 `node scripts/check-docs.mjs`、相关 direct typecheck/test 和 `git diff --check`；若 docs 门已有基线失败，记录具体既有错误并确认本轮没有新增错误，不能通过过滤输出或只跑子集把失败门伪装成通过；
- 严格按 allowlist 检查 staged diff，accepted WO 只提交该 WO 的文件，不使用 `git add -A`/`git add .`；dirty worktree 不能作为 accepted checkpoint 的替代；
- 最后串行同步 WO、Item README、roadmap 和 checkpoint，确认文档状态、测试结果、实际 diff 和 Git 状态一致。

### 5.12 Extension audit

只选择一个真实、近期可能发生的扩展样例，例如新的 Provider、Adapter、Storage 后端、工具或消费者，检查：

- 是否可以通过现有 Port/Contract 接入；
- 是否必须修改核心状态机；
- 是否必须绕过 Host 或 facade；
- 是否产生第二份事实或重复注册；
- 是否需要抽象，还是当前接口已经足够。

不能为了理论上的所有未来扩展提前建立大型通用框架。

### 5.13 Review and accept

fresh reviewer 只消费当前 WO、scoped diff 和相关测试结果，集中报告 Blocker/P1 以及必要的扩展性风险。修正后跑受影响的定点门，最后同步 WO、Item README、roadmap 和 accepted checkpoint。

## 6. 代码简化的两个方向

### 6.1 纵向简化

纵向简化发生在单条调用链内部，重点是减少不必要的层次和转换：

- 删除只转发参数、没有增加语义的薄包装；
- 合并同一层内重复的 parse/copy/freeze/validate；
- 避免同一状态在多层反复编码和解码；
- 把错误映射放回真正拥有该边界的层；
- 移除永远不会进入的分支、无效 fallback 和 no-op；
- 保持 prepare、policy、execute、receipt 等安全步骤显式可见。

纵向简化应在单个 Item 内优先完成，便于定向验证和回滚。

### 6.2 横向简化

横向简化发生在多个稳定模块之间，重点是减少重复事实和重复基础设施：

- 合并确实具有相同语义的 canonical codec；
- 统一公共错误投影和稳定 machine code；
- 收敛重复的 ExactRef、owner、revision、digest 校验；
- 统一重复的冻结/复制/快照逻辑；
- 归并测试中重复且语义稳定的 memory/Host fixture；
- 明确一个 shared helper 的唯一 owner 和允许消费者。

横向归并必须先比较 Contract、边界和失败语义。仅仅因为两个函数名字相似或代码相似，不足以证明可以合并。

### 6.3 先做广度调查，再做候选深挖

代码简化不从第一个看起来多余的函数开始，而先建立当前仓库的简化地图：

1. 先读当前 Item 的 Contract、Behavior、architecture 约束、测试规则和已有 accepted 决策，标记明确受到保护的双实现、Mock/Runtime、Provider、Host adapter、回滚和兼容边界。
2. 优先检查生产代码变更量最大、生命周期最长、跨模块最多的区域；不要只从最容易删除的未使用符号开始。
3. 按领域做一次有范围的横向扫描：Agent loop/session/replay、Function/Model/Tool/registry、Storage/Host/Adapter/Provider、package/consumer/example/script/test/fixture。
4. 每个候选必须落到具体文件、符号、事件、配置键、包或调用链；不能只写“这里很复杂”“可以抽象一下”。
5. 需要广度时可以使用只读 reviewer 分域调查，但 reviewer 只返回候选、消费者证据、风险和建议动作；产品代码仍由单一 writer 串行修改。

一次扫描的目标是得到少量高质量候选，而不是尽量列出问题数量。没有生产调用方、净删除收益或可验证行为变化的候选，不进入当前收口。

### 6.4 候选的证据分级

优先考虑以下强候选：

- 公共方法、事件、配置项、registry 通知、helper、包或 durable event 没有生产消费者；只有测试/文档消费时，还要确认被测试行为不是当前 Contract 的必要部分；
- 两种表示反复保存同一个事实，尤其是 durable session/event 与 transient agent event、receipt 与 projection、source 与 public DTO 之间；
- Port 或 seam 要求每个实现提供一组方法，但没有真实消费者使用；
- 包只服务于 test/demo/support，额外增加发布边界、依赖和维护成本；
- 没有明确产品 owner 的 speculative generality，例如尚未进入需求的多 Session、后台 roster、实时 registry invalidation、mid-turn steering 或 tool-owned UI；
- 手写 parser、framer、retry/backoff、glob、diff 或相似基础设施，可能被 Node 当前 engine floor 的 builtin 或健康的成熟依赖替代；
- 某个 invariant、rollback 分支、专门 fixture 或测试只是在保护已经没有消费者的 API。

以下情况不能仅凭“看起来重复”就删除：双 Provider/Adapter、Runtime/Mock、Host/非 Host、持久化/内存两层、兼容入口和安全防御。只有新的消费者、Contract、生命周期或净删除证据足以推翻原有设计理由时，才提出合并或删除。

### 6.5 消费者、信任边界和生命周期 owner 审计

每个候选先把消费者分为三类：

- **生产消费者**：`packages/*/src`、真实 App/consumer、运行时脚本、loader/config 和实际发布路径；
- **非生产消费者**：测试、README、Contract/Behavior、fixtures、snapshot、注释和生成的 expected output；
- **不明确消费者**：examples、scripts 或迁移工具，必须先确认它们是不是产品 smoke 或发布路径。

搜索优先使用 `rg`，同时查精确符号、`.method(` 与 `method(` 两种调用形式、事件名、配置键、包名和 wire string。工具报告“未使用”只能作为候选，不足以证明可以删掉动态注册、public API 或 loader path。

对每个 defensive copy、freeze、validator 和 callback capture，必须写清：值从哪里来、当前谁拥有、下一步交给谁、哪一个边界需要重新验证。通常同进程 typed service/plugin 调用可以借用 readonly 值；parser、config loader、queue、model/tool JSON、durable file、worker/process 和 wire decoder 则拥有或验证自己的输入。为 hostile getter、fake typed object 或 handoff 后 mutation 写的测试，是审计信号，不自动等于必须保留或必须删除。

复杂异步代码要画出最小 ownership graph，把每个 sentinel、readiness promise、cancel path、disposer 和 state flag 对应到唯一 owner 或状态转换。如果多个机制表达同一个 liveness/settlement 事实，优先合并为一个 lifecycle controller；但要保留真正保护同步发布与回滚、callback containment、first-terminal-outcome arbitration、worker/process ownership 或 dispose-to-quiescence 的独立机制。

### 6.6 手写基础设施与依赖替换

引入依赖也可以是代码简化，但必须证明“总复杂度下降”，而不是把代码搬到 package：

1. 说明现有手写实现的完整职责，以及候选依赖覆盖和不覆盖的精确边界；残留语义、适配 glue 和错误差异必须写进候选；
2. 检查 Node engine floor 是否已经提供 builtin；否则检查依赖的维护状态、采用情况、transitive footprint、许可证、运行时边界和升级风险；
3. 回看当前 Contract、已有决策、vendor/license 记录和 Host/security 约束，不能仅用“依赖更流行”推翻既有 owner；
4. 计算净删除：被删除的实现 + 专用测试 + 专用文档 + 维护路径，减去新增依赖、wrapper、adapter、fixture 和迁移成本；如果只是换一层 wrapper，视为没有简化收益；
5. 先做最小正常、失败和边界证明，再决定是否进入 Hardening WO；失败或收益不明显则保留手写实现并记录拒绝理由。

### 6.7 候选的处置与历史文档收口

每个候选必须明确归入以下一种处置：

- `remove`：删除实现、测试、文档、注册和生成物；
- `fold`：合并到现有唯一 owner；
- `demote`：从 public/持久化/运行时能力降为内部或明确 unavailable；
- `rehome`：迁移到正确的 Item/层/包，由新 owner 接管；
- `retain`：保留，并写明它保护的边界或未来承诺；
- `later`：收益真实但不阻塞当前切片；
- `reject`：证据不足、风险过高或只是审美改动。

当前 Hardening WO 中的候选至少记录：问题与具体消费者、建议动作、为什么不能继续保留、放弃的能力、验收标准、兼容/安全风险和净删除收益。小而局部的清理可使用带稳定标签的短 TODO，例如 `TODO(double-default)`；需要 Contract 或产品裁决的候选不得用 TODO 伪装成实现任务。

如果一个旧实现被新实现取代，先从代码、配置、生成目录、公共 schema、持久化格式、迁移逻辑、兼容行为和 inbound link 确认是完全取代还是部分取代。完全取代时，把旧方案的动机、替代方案、放弃的能力、恢复条件和已完成的缺口转移到当前 owner，再修复链接并删除重复文档；只要旧格式、兼容逻辑、负向行为或当前决策仍存在，就保留为 partial supersession，不做简单删除。

### 6.8 简化的验收标准

简化完成不以“少了多少行”作为唯一指标，而要证明至少一项可观察收益：

- 事实源、owner、public symbol、event/config key、状态 flag 或调用层数减少；
- 重复 codec、校验、fixture、专用测试或 wrapper 被真正删除，而不是换目录；
- 生命周期、错误映射、权限边界或扩展接入路径更容易解释和验证；
- 新增依赖后总体实现、测试、文档和维护面仍减少；
- Contract、行为、兼容和安全语义没有静默变化，或变化已进入新的设计/WO。

验收时同时记录调查范围、候选总数、`remove/fold/demote/rehome/retain/later/reject` 数量，以及被明确保护而未简化的边界。候选数量本身不是质量指标，净删除和可验证行为才是。

## 7. WO 正交性与串行规则

两个 WO 只有在以下维度都不重叠时，才可以并行：

- allowlist 和生产代码 owner；
- Public/Port Contract；
- 状态机和持久化事实；
- fixture、测试路径和测试 helper；
- 数据库、Host、Provider 或其他共享资源；
- 验收命令中会互相改变结果的环境。

共享依赖只读不构成冲突；共享文件、Contract 或状态语义的修改构成冲突。

以下情况必须串行：

- 上游 Contract 未稳定，下游只能等待；
- 两个 WO 需要修改同一个 owner 或测试路径；
- 一个 WO 改变另一个 WO 的输入/输出或状态前置；
- 横向归并涉及多个 Item 的共享事实源；
- review 发现需要重新设计边界。

如果拆分后仍需要频繁互相修改同一组文件，说明拆分边界不真实，应合并为一个 WO 或先创建一个 Contract 设计 WO。

## 8. 优先级与停止规则

### 8.1 优先级

- **P0**：安全、数据损坏、状态机错误、恢复错误、公共 Contract 破坏；必须修复。
- **P1**：调用链断裂、重复事实源、关键边界缺失、影响行为的冗余；当前收口。
- **P2**：局部可读性、命名、目录、非关键重复；有明确收益再修。
- **P3**：纯审美、假想扩展、无行为收益；不进入当前工作。

### 8.2 停止条件

一份 Hardening WO 在满足以下条件后结束：

- P0/P1 为 0；
- Contract、代码和测试一致；
- 主链和关键失败/恢复链可解释；
- 高置信死代码和明显 no-op 已处理或明确保留原因；
- 相关测试、类型检查和必要 smoke 通过；
- diff 没有超出范围；
- 剩余 P2/P3 已分类，不阻塞交付；
- 已形成 accepted checkpoint。

出现以下情况时必须停止继续加代码：

- 需要改变公共 Contract、状态机、安全语义或 owner；
- 同一阻塞问题经过两次有目的的尝试仍无法解释；
- 清理动作开始依赖上一轮补丁才能成立；
- 实际 diff 超出 allowlist；
- 新问题不阻塞当前目标，只是理论风险或未来需求；
- 继续修改只有审美收益，没有可验证的行为或维护收益。

### 8.3 收口预算

每个 Item 默认只做一次有范围的调查、一次实现批次和一次 scoped review 修正。候选如果跨越第二个 owner、第二条调用链或第二套测试事实，拆成新的 WO；P2/P3 不得因为“顺手”无限扩张。收口结束以验收标准和风险关闭为准，不以全仓库零 diff、零重复或行数达到某个目标为准。

## 9. 收口后的交付记录

每个 Item/Hardening WO 只需在现有事实源中留下：

- 修改了什么，以及为什么；
- 哪些调用链和边界已确认；
- 运行了哪些测试和门禁，结果是什么；
- 哪些检查未运行以及原因；
- 哪些验收标准完成，哪些未完成；
- 本轮调查覆盖的代码区域、候选及其 `remove/fold/demote/rehome/retain/later/reject` 处置；
- 明确保留的安全、恢复、兼容、Mock/Runtime、Provider/Adapter 或 Host 边界，以及保留理由；
- fixture/oracle 独立性、public/API/compat/migration、资源容量和 post-change 反向搜索的结果；
- WO 页首状态、前置、Item README/roadmap 同步结果，以及精确 checkpoint 的 staged 文件和剩余 dirty worktree；
- 剩余风险、later 项和下一步；
- accepted checkpoint 与剩余工作树状态。

不因为收口工作新增独立 evidence 目录、签名链、source checksum、mutable hash、全树快照或复杂协调系统。

## 10. 一句话工作准则

> 先把 Item 的职责、边界和调用链讲清，再按风险修正确性；然后先做纵向简化，再做稳定的横向归并；每个 WO 有明确范围、证据和停止条件，达到高风险收敛后就结束，不追求无限完美。
