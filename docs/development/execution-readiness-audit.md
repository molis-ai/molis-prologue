# Prologue Item 执行就绪审计

> **历史快照，不是实时就绪结论。** 本报告冻结在 ITEM-01～26 第一版、X-01～X-08 尚未裁决、ITEM-27～30 尚未进入正文设计时；此后 30 个 Item 已按本文标准重写且 Nexus/消费者范围继续扩展。当前 Item/里程碑状态只看 [`ssot.md`](./ssot.md)；所有 Item 稳定并生成原子 Work Order 后必须重跑本审计，不能继续引用下文的 `0/26` 作为当前数字。

| 字段 | 内容 |
|---|---|
| 审计日期 | 2026-08-04 |
| 审计范围 | `docs/items/ITEM-01-*` ～ `ITEM-26-*` 的 `plan.md`、`contract.md`、`behavior.md` |
| 判定问题 | 另一 Runtime 能否在不猜测接口、文件边界、验证与失败处置的前提下直接执行 |
| 状态来源 | Item 与里程碑实时状态仍只以 [`ssot.md`](./ssot.md) 为准；本文只是审计快照 |
| 配套规范 | [`work-order-schema.md`](./work-order-schema.md) |

本轮逐项事实审计只覆盖当时已经存在的 ITEM-01～26。后续新增的 ITEM-27 AppData、ITEM-28 DataSource、ITEM-29 Session Delivery、ITEM-30 Adeptify migration/compat **未在本文被判定为已审计或已就绪**；它们必须使用同一严格标准和 Work Order schema，通过独立审计后才能 dispatch。

## 1. 结论

**当前 0/26 个 Item 达到“可直接交给另一 Runtime 无猜测执行”的严格门槛。**

这不表示 26 组设计没有价值。现有文档已经普遍具备：目标/边界、带 ID 的 Actions、public/port Contract、正常与失败行为，以及大致文件落点。主要问题是这些内容仍是 **Item 级设计说明**，不是 **一次只做一个原子 Action 的 Work Order**：

- 26 个 Item 都没有为每个 Action 声明结构化 input、output、前置 Contract ID/version/digest、前置 Action/evidence。
- 26 个 Item 都没有 action 级文件写入 owner、精确 write allowlist、共享文件协调方式和禁止触碰路径。
- ITEM-10～18 给了建议命令，但没有绑定工作目录、超时、预期退出码、fixture ID、证据落点和其证明的 CTR/BEH；ITEM-01～09、19～26 连建议命令也没有。
- fixture 普遍停留在“某类 fixture”或未来目录描述，没有稳定 fixture ID、输入来源、expected oracle、敏感性与许可信息。
- `behavior.md` 描述了系统失败语义，但没有转换成每个 Action 的未提交失败、部分提交、崩溃恢复、回滚/补偿、不可回滚项和交接规则。
- 26 个 Item 均未定义 executor → reviewer 的证据清单；也没有规定何时必须停止并进入 `contract_review`。
- 多个开放决策与跨 Item Contract 冲突仍会让两个执行者产生不同实现。它们必须先由 Sol XHigh 裁决，不能由执行 Runtime 选默认值。

因此，现有 Item 可以作为生成 Work Order 的输入，**不能原样作为 implementation dispatch payload**。SSOT 中 ITEM-01～25 为 `design`、ITEM-26 为 `deferred`，与本结论一致。

## 2. 严格判定标准

符号：`✓` 为明确且可机器核对，`△` 为只在 Item 级描述或存在歧义，`✗` 为缺失或冲突。

| 维度 | 达标条件 | 当前总体情况 |
|---|---|---|
| A 原子 Action | 一个 Work Order 只有一个提交边界、一个主要行为变化，可独立失败/重试 | `△`：都有 Action ID，但多数一行包含“定义 + 实现 + 接入 + 测试”等多个提交边界 |
| I 明确 input/output | 每个 Action 列出输入来源、类型/版本、输出文件/符号/receipt 与完成条件 | `✗`：只有自然语言工作与 Item 级产出 |
| C 前置 Contract | 使用精确 `CTR-*`、version、source digest，并列出必须覆盖的 `BEH-*` | `✗`：只有 Item 号依赖；Action 不绑定 CTR/BEH |
| O 文件 ownership | 每个写入路径有唯一 owner；共享写入有协调者和合并顺序 | `△/✗`：有未来落点，但多为目录/glob，且存在 owner 重叠 |
| N 禁止触碰范围 | 显式 read/write allowlist 与 denylist，禁止顺带改 Contract/SSOT/无关域 | `✗`：范围段落不是可执行的文件 denylist |
| V 验证命令 | argv、cwd、timeout、期望 exit、所证 CTR/BEH、证据输出均明确 | `✗`：9 个 Item 仅有三条建议 shell 命令，其余无命令 |
| X fixture | 稳定 ID/path、来源/seed、oracle、敏感性、许可和更新规则 | `✗`：只有 fixture 类别或未来目录 |
| F 失败/回滚 | action 级 abort、partial commit、crash、rollback/compensation、reconcile | `△/✗`：系统 Behavior 较完整，实施动作处置缺失 |
| H 交接 | executor/reviewer、必须提交的 diff/test/evidence、未决项、下一依赖 | `✗`：无结构化 handoff |
| K 一致性 | Plan/Contract/Behavior/Architecture 使用同一 owner、词表、状态与边界 | `△`：大体一致，但存在下节所列 blocking conflict |

## 3. 必须先裁决的跨 Item 冲突

这些问题不是执行者可自行补全的“细节”。在裁决并更新相应真相源前，受影响 Work Order 必须保持 `draft`，并保留对应 blocker。

| ID | 冲突 | 影响 |
|---|---|---|
| X-01 | `architecture.md` 的 Effect class 是 `safe_read / mutating_local / mutating_external / user_visible_effect / unknown`；ITEM-14 使用 `none / local_read / local_mutation / external / unknown`。ITEM-10/12/15 又依赖同一 Effect identity。 | ITEM-10、12、14、15、16、21～23 无法共享同一 policy/effect fixture 与 API 类型 |
| X-02 | ITEM-04 拥有 canonical event journal、sequence/cursor/backpressure；ITEM-24 又计划实现 canonical emitter、sequencer、cursor/backpressure。ITEM-02 的 kernel error 与 ITEM-24 error catalog 也未划清唯一写入 owner。 | 会形成第二 Event/Error owner，破坏架构“单一写入 owner”不变量 |
| X-03 | ITEM-13 将 `/packages/sdk/src/tool/adapters/builtin/**` 列为落点；ITEM-14 将整个 builtin Tool adapter 目录列为自己的落点。 | 文件写入冲突，无法安全并行或确定最终 reviewer |
| X-04 | ITEM-22 的 `RemotePluginCatalogPort` 与 ITEM-26 的 remote plugin market port 职责重复，且落点不同。 | P2 边界、V1 unavailable stub 与未来 adapter conformance 会出现两个合同 |
| X-05 | SSOT critical path 写成 `13 → 14 → 10`，但 ITEM-14 明确依赖 ITEM-10 Effect Ledger；Item Registry 也写 ITEM-14 依赖 10。 | 无法从 SSOT 推导可执行拓扑；应以裁决后的唯一依赖图生成 Work Order |
| X-06 | exact-ref/identity 命名不统一：`mcp_server` 与 `mcp-server` 并存；ITEM-07 public input 要求 `ownerSubjectId`，而架构规定 public principal 由 Runtime 推导；ITEM-19 scope 使用裸 `sessionId`。 | 序列化、owner 校验、API Report 与跨域 fixture 无法共享 |
| X-07 | ITEM-09 的 plan mode 禁止 `network effect`，但 Agent 的模型轮次通常需要 Provider 网络；未区分“模型 transport”与“Tool/外部网络副作用”。 | 两种实现都符合现有文字：Plan 完全离线，或允许模型网络；AC-18 证据会不一致 |
| X-08 | ITEM-13 的 CheckpointRef 在 file commit 输入中是可选项，但退出门要求每个文件 mutation 都有关联 Checkpoint；ITEM-16 也把 before-mutation checkpoint 作为 P0。 | 文件 mutation 是否能在无 checkpoint 时提交没有唯一答案 |

## 4. 逐 Item 缺口

下表中的判定均为 **不可直接 dispatch**；“需要补齐”是进入 `ready` 前的设计工作，不代表已经完成。

| Item | Work Order 缺口 | Contract / Behavior 一致性与阻塞 |
|---|---|---|
| ITEM-01 | 8 个 Action 都跨多个产物；未给精确 toolchain 值、每个脚本/CI 文件 owner、命令、污染 fixture ID、发布 staging 回滚和 release handoff。 | D-03/D-04/D-06 未确认；“最小占位公开类型”未定义；exports 与未来 Headless surface 的关系未冻结。 |
| ITEM-02 | 未把 identity、handshake、store、secure content、migration、Tauri、Mock 拆成有输入/输出的独立 Work Order；无协议 golden path、迁移 fixture ID、命令和 Host/Rust 共享文件 owner。 | D-02/D-09 阻塞真实 Host；protocol range、capability manifest version、schema migration matrix 与 corruption repair 边界仍需冻结。 |
| ITEM-03 | Provider、Credential、Model、stream、structured output、usage、failover 混在 8 个大 Action；无具体 fixture 文件、adapter owner、验证命令和 live-smoke 隔离规则。 | D-07 未确认；P1 failover 与 P0 混单；Model Call 与 ITEM-04 谁创建 Operation/Attempt 未到 method-level；public secret write 到 Host 的 transport 边界需明确。 |
| ITEM-04 | Session、两级状态机、event、resource、GC、recovery 是多个独立写入 owner，当前未拆；无 transition fixture、容量阈值、验证命令和迁移/GC handoff。 | “Operation 只允许 `prepared → running → terminal`”与 prepared 阶段可直接 cancel 的 Behavior 表述不严密；Event owner 与 ITEM-24 重叠（X-02）。 |
| ITEM-05 | Contract registry、validator attachment、Function registry、run/replay 被合并；未列 action 级 CTR、prompt/provider fixture、命令、输出符号和失败交接。 | App `prompt builder` 被 Plan 要求但没有独立 input/output/error/attachment Contract；validator 有合同而 prompt builder 没有，执行者仍需设计 public/port 形态。 |
| ITEM-06 | 一个 conformance kit 要覆盖十个领域，但没有每域 adapter registration Work Order、类型参数、fixture、owner 证明和通过矩阵；无命令。 | 删除后的 frozen Run 是“继续使用或按领域策略失败”，但各领域 delete policy 未作为前置 Contract 固定；不能由 generic suite 猜测。 |
| ITEM-07 | merge、freeze、intent、continue、explain 和 Mock 未拆；没有字段级 merge oracle、contract digest、命令或 receipt fixture。 | public `ownerSubjectId` 与 Runtime 派生 principal 冲突；`mcpServerRefs`/requirements 的 IDs 与 exact-ref kind 不统一；Continue 可变更字段集合未穷举。 |
| ITEM-08 | Run/Turn reducer、start、continue、loop、control、budget、event、recovery 都是独立提交边界；无状态表 fixture、默认 budget、命令和 handoff。 | stop/pause/resume/retry 的逐状态 transition 与 `waiting_input` 的响应 owner 未完整列出；预算 reserve/refund 在 unknown usage 下只有原则，没有确定规则版本。 |
| ITEM-09 | Board、plan ingestion、mode、Exit Plan、recovery、P1 Ask/Debug/Todo 混单；无命令、graph fixture、mode matrix 文件和 P0/P1 分单。 | failure propagation policy 被要求“冻结”但没有枚举/类型；Plan 网络语义存在 X-07；P1 surface 不应成为 P0 Work Order 的完成条件。 |
| ITEM-10 | 虽有建议命令，但 Action 仍未绑定 CTR/BEH、fixture 路径、argv/cwd/timeout/evidence；没有 executor/reviewer handoff 与部分提交回滚步骤。 | approval expiry 写为“denied 或重新 prepare”，不是确定行为；PendingInput 取消状态未进 Contract 状态集；还受 X-01/X-05 影响。 |
| ITEM-11 | Context、rules、ignore、compaction、branch、switch、portability 混单；命令未绑定 oracle/证据；无 source fixture ID 与文件 owner。 | `BuildContextPackInput` 没有 `idempotencyKey`，Behavior 却以它定义幂等；rule/ignore 的完整 precedence、同级冲突和必保留项超预算行为未冻结；P1 功能未分单。 |
| ITEM-12 | evaluator、preset、Admin、Host port、hard-deny corpus、Mock 是不同 owner；建议命令没有决策矩阵/安全 corpus 的精确路径与 evidence。 | D-02/D-08/D-09 阻塞；source/specificity 的规则只写原则，未形成完整比较算法；SandboxLease 期限、revocation 与 Effect dispatch 的绑定未明确。 |
| ITEM-13 | root、guard、read/search、patch、queue、process、Effect integration、Git/LSP 混单；Rust/TS/Tool 目录 owner、fixture 和命令输出未逐 Action 固定。 | D-02/D-08/D-09 阻塞；与 ITEM-14 文件 owner 冲突（X-03）；Checkpoint 可选性冲突（X-08）；root reauth/revoke public/port method 合同不完整。 |
| ITEM-14 | manifest、registry、executor、scheduler、web、builtins、Mock 混单；无 per-source Tool fixture 和 dependency evidence；命令没有证明矩阵。 | Effect class 冲突（X-01）；`ToolDefinition` 同时持有持久声明与 executable implementation，和 attachment 分离原则不完全一致；依赖图受 X-05、文件 owner 受 X-03 影响。 |
| ITEM-15 | event schema、registry、bus、Tool rewrite、command handler、P1 integrations、Mock 混单；命令未绑定具体 Hook trace/oracle。 | event catalog 与每种 event 的 failure policy 未穷举；callback 是否可安全重试未出现在 manifest，却由 recovery 依赖；P0/P1 handler 与 event 应拆单。 |
| ITEM-16 | manifest、capture、query、preview、apply、recovery、Host test 混单；无 supported-file capability fixture、逐文件 crash oracle 和 evidence 路径。 | D-02 阻塞；多文件 partial failure 后“继续未开始项/停止/补偿”的决策未唯一化；受 X-08 影响；Artifact receipt 只是关联还是必填仍不清楚。 |
| ITEM-17 | P0 spawn/context 与 P1 worker/branch/synthesis/并行混单；命令、summary size fixture、lease oracle 和父子 handoff 缺失。 | D-10 阻塞；“真子集”与“可相等受限集”用词不一致；child `waiting_input` 由父还是 App 响应、父取消传播范围未形成合同。 |
| ITEM-18 | CRUD、binding、resolver、default executor、orchestration、P1 catalog 混单；无依赖域 fixture、命令证据或绑定失败 handoff。 | D-10 阻塞；`prompt_template` 的定义与唯一 owner 没有对应 Item/Contract；删除后“冻结 snapshot 继续或失败”的选择仍不唯一。 |
| ITEM-19 | 9 个 Action 未绑定 CTR/BEH、命令或 fixture ID；query/injection/retention/adapter/example 应拆成独立 Work Order。 | public input 再次接受 `owner`，与 Runtime 派生身份不一致；session scope 使用裸 `sessionId`；同 key 异输入错误码与全局 `IDEMPOTENCY_CONFLICT` 不一致；query schema、inline 阈值未固定。 |
| ITEM-20 | registry、discovery、intent、INLINE、FORK、P1 git、exports、Mock 混单；无命令、hostile-tree fixture ID、许可 evidence 与失败交接。 | `SkillIntent` 草案缺 ITEM-07 所要求的 owner/run binding；Skill semantic version 与 registry revision 的关系不明确；content/source 输入、`$ARGUMENTS` 转义和 unused-arg 规则未冻结。 |
| ITEM-21 | registry、connection、discovery、Tool adapter、两种 transport、P1 content、Mock 混单；无协议 transcript fixture ID、命令和 process/network handoff。 | exact kind `mcp-server` 与其他 Item 的 `mcp_server` 不一致（X-06）；connect/health/refresh 本身的 process/network side-effect 与 Effect Ledger 边界未说明；P1 Resources/Prompts 应分单。 |
| ITEM-22 | inspect、install、lifecycle、dynamic Tool、local source、Mock、P2 port 混单；无命令、archive corpus ID、activation rollback清单。 | 与 ITEM-26 争用 RemotePluginCatalogPort（X-04）；Plugin 是只引用已存在能力还是可携带/安装能力内容不明确；prepare public input 再接受 owner；跨 registry 激活的原子/补偿顺序未冻结。 |
| ITEM-23 | type、CRUD、mutation、intake、harvest、Tool、Mock、example 混单；无命令、类型 fixture、connector fixture 和 promotion handoff。 | D-05 阻塞；`expectedRevision` 草案为 string，与公共 number revision 不一致；happy path 混用 preview/promote/confirm，Contract 没有唯一顺序；非文件 Artifact confirm 是否应返回 CheckpointRef 不明确。 |
| ITEM-24 | trace、redactor、error、eval、Card、evidence、adapters、全项目门禁横跨所有目录；未按里程碑/消费 Item 切成可验收 Work Order，无命令与注册矩阵。 | Event/Error owner 冲突（X-02）；durable audit 与业务 commit 的 outbox/事务顺序没有唯一合同；Card action 的 command owner 与 Completion Evidence 的真实 receipt registry 未定义。 |
| ITEM-25 | Headless、queue、cron、notification、Harness、Workspace、Mock 混单；无命令、DST/missed-run fixture、Host conformance evidence 与 P0/P1 发布 handoff。 | D-06 阻塞；`@prologue/sdk/headless` 未与 ITEM-01/architecture exports 对齐；public input 接受 owner；missed-run、DST fold/gap、auto Harness tie-break 没有确定算法。 |
| ITEM-26 | 六组未来 Port 仍各自需要独立 Contract/ADR Work Order；目前只有通用输入/输出/错误族，无每个 method 签名、命令、ADR ID、threat model 或 fake oracle。 | Item 本身为 `deferred`，不能 dispatch；Remote Plugin ownership 冲突（X-04）；若目标只是冻结设计，应禁止写 production `src`/composition，而当前 Actions 同时计划 port/stub 代码。 |

## 5. 统一修订模板

每个现有 `ACT-ITEM-xx-nnn` 应被拆成一个或多个 Work Order；**一个 Work Order 只允许一个主要提交边界**。不要把下列模板直接填成“已完成”，而应先解决相应 decision/contract conflict，再由机器校验其可 dispatch 性。

```yaml
workOrderId: WO-ITEM-10-002-A
itemId: ITEM-10
actionId: ACT-ITEM-10-002
outcome: 一句可观察、可验收的结果

scope:
  included: [本次唯一行为变化]
  excluded: [明确不做的相邻能力]

prerequisites:
  decisions:
    - id: D-xx
      state: confirmed
      source: docs/development/ssot.md
  contracts:
    - id: CTR-ITEM-xx-nnn
      version: "1"
      source: docs/items/ITEM-xx-name/contract.md
      digest: sha256:...
  predecessorEvidence:
    - workOrderId: WO-...
      manifestRef: artifacts/evidence/...

inputs:
  - id: input-name
    type: exact type / fixture / receipt
    source: contract or evidence ref
    validation: deterministic precondition

outputs:
  - id: output-name
    path: exact/file/or/generated artifact
    owner: ITEM-xx
    completion: machine-checkable condition

fileAccess:
  readAllow: [exact paths or narrow globs]
  writeAllow: [exact paths]
  deny: [requirements/architecture/ssot、其他 Item owner、未授权 vendor]
  sharedWrites: []

fixtures:
  - id: FX-ITEM-xx-nnn
    path: exact fixture path
    source: generated/recorded/hand-authored
    oracle: exact expected assertions

validation:
  - id: VAL-ITEM-xx-nnn
    argv: [pnpm, --filter, "@prologue/sdk", test, --, item-xx]
    cwd: /Users/yijunwang/code/prologue
    timeoutSeconds: 120
    expectedExitCodes: [0]
    proves: [CTR-ITEM-xx-nnn, BEH-ITEM-xx-nnn]
    evidencePath: artifacts/evidence/WO-.../VAL-....json

failureHandling:
  beforeCommit: abort without published output
  partialCommit: exact cleanup/compensation/reconcile rule
  crashRecovery: exact durable evidence and restart behavior
  rollback: revert_patch | compensating_change | manual_reconcile | not_applicable
  nonRollbackable: []
  contractEscalation: stop, emit evidence, request SSOT contract_review

handoff:
  executor: gpt-5.6-luna/max
  reviewer: gpt-5.6-sol/xhigh
  requiredEvidence: [diff, command receipts, fixture receipts, API report if public]
  unresolvedMustBeEmpty: true
```

完整字段、状态转换和证据规则见 [`work-order-schema.md`](./work-order-schema.md)。

## 6. 建议修订顺序

1. 先裁决 D-01～D-11，并关闭 X-01～X-08；这一步只改对应真相源，不生成 implementation Work Order。
2. 为 kernel/event/error/effect/builtin-tool/remote-plugin 明确唯一文件与写入 owner，修正依赖拓扑。
3. 将每个 Item 的 P0 与 P1/P2 分开；P0 Work Order 不得以 P1 功能作为完成条件。
4. 将大 Action 拆成“domain/type → port → application → adapter → public facade → contract test → consumer evidence”等单提交边界；允许并行的 Action 必须写出不相交的 write allowlist。
5. 用配套 schema 生成 Work Order，并在 dispatch 前校验 contract digest、SSOT 状态、decision、前置 evidence 与文件范围。
6. 只有 Work Order 全部证据被 Sol XHigh 接受后，主 Session 才能把 Item 的关闭证据写回 SSOT；单个命令成功或 Mock 成功不得等价为 Item `done`。
