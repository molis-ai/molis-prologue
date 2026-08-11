# ITEM-07 Agent Start Input Plan

## 1. Outcome 与边界

冻结 `agent.start` / `agent.continue` 的唯一执行指定合同，并在任何 Provider transport、Tool prepare 或 Agent Run dispatch 前生成不可变 `AgentResolutionReceipt`。解析顺序固定为 Runtime defaults → 可选 Character defaults → public override → Host/Policy/parent ceiling 求交。public command 不接受 owner principal；Runtime 从自身与 `sessionRef` 派生 `OwnerScope`。

覆盖 §5.6.1、`GAP-02`、`AC-14`、`SEC-15`。本 Item 不拥有 Agent loop、registry CRUD、Policy evaluator、Exit Plan gate 或任何外部 I/O。

Nexus capability disposition：`NXC-003 exact-agent-start-and-control = reshape`；只吸收 exact resolution/TaskCommand 输入语义，composer UI、control button、Shell composition 与产品 DTO 均不进入 SDK。

## 2. 冻结前置

| 前置 | Version | 必须提供的事实 | 本 Item 的使用方式 |
|---|---:|---|---|
| CTR-ITEM-03-001～006 | 1 | exact model resolution 与 capability truth | 冻结 model receipt/ref，不重新解析 Provider |
| CTR-ITEM-04-001/004/005 | 1 | Session/Operation identity、journal commit | 派生 owner/session，原子提交 resolution ref |
| CTR-ITEM-06-001/005/006 | 1 | exact registry snapshot、delete/freeze 语义 | 冻结 Character/Skill/Tool/MCP refs |
| CTR-ITEM-12-001～005 | 1 | Policy input/decision、permission snapshot、Host ceiling | override 只能收紧；receipt 记录 effective hash |
| Architecture §5.1 / X-06 | 1 | lower-kebab `ExactRef.kind`；Runtime-derived owner | 禁止 underscore alias 与 public owner override |

ITEM-18～21 未装配时 resolver 必须返回 `CAPABILITY_UNAVAILABLE`，不能构造假 Character/Skill/MCP/Memory。任何前置 Contract 改签名、owner 或 exact-ref 语义时，本 Item 停止并进入 `contract_review`。

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | 覆盖 BEH |
|---|---|---|---|---|
| ACT-ITEM-07-001 | requirements §5.6.1；ExactRef/Model/Policy types v1 | start/continue schema、mode、budget、mount value objects；schema vectors 全通过 | CTR-ITEM-03-001；CTR-ITEM-04-001；CTR-ITEM-12-001 | BEH-ITEM-07-003、BEH-ITEM-07-011 |
| ACT-ITEM-07-002 | Runtime defaults、optional Character snapshot、resolver capability manifest | 三个窄 resolver ports + default-executor resolution；关闭 Character 时无 synthetic ref | CTR-ITEM-06-001、CTR-ITEM-06-006 | BEH-ITEM-07-001、BEH-ITEM-07-002、BEH-ITEM-07-006 |
| ACT-ITEM-07-003 | validated input、Runtime/Character/parent/Host ceilings | 纯 `mergeResolution` reducer；replace/narrow 字段矩阵无权限扩张 | CTR-ITEM-12-001～CTR-ITEM-12-004 | BEH-ITEM-07-001、BEH-ITEM-07-004、BEH-ITEM-07-012 |
| ACT-ITEM-07-004 | merge result、exact registry revisions、policy snapshot | content-addressed `AgentResolutionReceipt` 与 atomic freeze service；不混合 revision | CTR-ITEM-04-004；CTR-ITEM-06-005 | BEH-ITEM-07-007～BEH-ITEM-07-009 |
| ACT-ITEM-07-005 | prepared intent、canonical args、owner/run binding、expiry | intent verifier；tamper/stale/other-run 全部 fail closed | CTR-ITEM-06-005；CTR-ITEM-12-002 | BEH-ITEM-07-005、BEH-ITEM-07-011 |
| ACT-ITEM-07-006 | frozen Run ceiling、continue command、current mode/remaining budget | continue reducer；只接受合同枚举的 override，plan→build 要求 ITEM-09 receipt | CTR-ITEM-04-005；CTR-ITEM-12-002 | BEH-ITEM-07-003、BEH-ITEM-07-004、BEH-ITEM-07-010 |
| ACT-ITEM-07-007 | committed receipt、requesting Runtime identity、redaction policy | bounded explanation projector；AC-14 capability removal reason 可机器断言 | CTR-ITEM-04-005 | BEH-ITEM-07-004、BEH-ITEM-07-011 |
| ACT-ITEM-07-008 | FX-ITEM-07-001～FX-ITEM-07-004、生产纯 reducers | 写 `packages/sdk/src/testing/agent-input-builder.ts`、`packages/sdk/src/testing/resolution-fixtures.ts`、`packages/sdk/test/item-07/resolution-conformance.test.ts`、`packages/sdk/test/item-07/mock-parity.test.ts`；Mock/production fingerprint 与 reason 相同；禁止目录 glob | CTR-ITEM-07-001～CTR-ITEM-07-005 | BEH-ITEM-07-001～BEH-ITEM-07-012 |
| ACT-ITEM-07-009 | A-42/C-09/R-10；CTR-ITEM-18-012、CTR-ITEM-01-010；FX-ITEM-07-005 | 新增 `refinement?: off|on`、Character execution profile 与 Runtime strategy defaults 解析；冻结 `AgentExecutionResolutionReceipt` fragment | CTR-ITEM-01-010、CTR-ITEM-18-012、CTR-ITEM-12-002 | BEH-ITEM-07-013、BEH-ITEM-07-014 |

Action 按编号串行；仅 002 的三个 port 文件可在同一 Action 内并行生成，因为它们只形成一个 resolver boundary，且不得写其他 Action owner 文件。

## 4. 唯一 future file owner

| Action | write allowlist（仓库相对路径） |
|---|---|
| 001 | `packages/sdk/src/agent/domain/start-input.ts`、`execution-mode.ts`、`budget.ts`；`packages/sdk/src/public/agent/input.ts` |
| 002 | `packages/sdk/src/agent/ports/character-resolver.ts`、`capability-resolver.ts`、`policy-resolver.ts`、`packages/sdk/src/agent/application/default-executor-resolver.ts` |
| 003 | `packages/sdk/src/agent/application/resolution-merge.ts` |
| 004 | `packages/sdk/src/agent/domain/resolution-receipt.ts`、`packages/sdk/src/agent/application/resolve-start-input.ts`、`freeze-capabilities.ts` |
| 005 | `packages/sdk/src/agent/application/verify-prepared-intent.ts` |
| 006 | `packages/sdk/src/agent/application/resolve-continue-input.ts` |
| 007 | `packages/sdk/src/agent/application/project-resolution-explanation.ts`、`packages/sdk/src/public/agent/resolution.ts` |
| 008 | `packages/sdk/src/testing/agent-input-builder.ts`、`resolution-fixtures.ts`、`packages/sdk/test/item-07/**` |
| 009 | `packages/sdk/src/agent/domain/execution-profile-resolution.ts`、`packages/sdk/src/agent/application/resolve-execution-profile.ts`、`packages/sdk/test/item-07/execution-profile.test.ts` |

Read allowlist 为本 Item 三文件、上述前置 Contract/architecture、以及前置导出的 public types。所有 Action deny：`docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/ITEM-01-repository-governance/roadmap.md`、其他 Item 文档、`packages/sdk/src/agent/application/agent-loop.ts`、registry repository、Host/Provider adapters、任何 Adeptify path 或未登记 vendor 文件。Composition/public export 汇总留在共享集成边界，本 Item Action 不顺带修改共享 barrel。

## 5. Fixtures

| ID | Path | 来源 / 敏感性 | 验收测试 |
|---|---|---|---|
| FX-ITEM-07-001 | `packages/sdk/test/fixtures/item-07/start-resolution.v1.json` | hand-authored；无正文/secret | 24 组 default/Character/override 生成固定 receipt fingerprint 与 effective refs |
| FX-ITEM-07-002 | `packages/sdk/test/fixtures/item-07/intent-integrity.v1.json` | generated canonical values；public | stale、tampered、expired、other-run 各返回精确 error code；executor count=0 |
| FX-ITEM-07-003 | `packages/sdk/test/fixtures/item-07/continue-overrides.v1.json` | hand-authored；public | allow/deny 字段矩阵、budget 不增、plan→build 无 receipt 必拒绝 |
| FX-ITEM-07-004 | `packages/sdk/test/fixtures/item-07/freeze-races.v1.json` | deterministic revision schedule；public | receipt 要么使用一个完整 revision set，要么整体 conflict；不混版 |
| FX-ITEM-07-005 | `packages/sdk/test/fixtures/item-07/execution-profile-refinement.v1.json` | Character/StartInput/Runtime/parent/Host/Policy 组合向量；public | Character → explicit StartInput/spawn → Runtime standard → parent 优先级与 parent∩Host∩Policy 上限精确；默认 refinement=on |

Fixture schema 为 `item-07-fixture/1`；修改 input 或 oracle 必须同提交更新 fixture version/reason，禁止录制 secret、prompt 正文或真实路径。

## 6. Exact validation

所有命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；证据由执行器保存 command argv、起止时间、exit 与 stdout digest。

| ID | argv | Timeout | Proves | Evidence path |
|---|---|---:|---|---|
| VAL-ITEM-07-001 | `pnpm --filter @prologue/sdk test -- item-07` | 120s | CTR-ITEM-07-001～CTR-ITEM-07-006；BEH-ITEM-07-001～BEH-ITEM-07-014 | Git/CI test result |
| VAL-ITEM-07-002 | `pnpm --filter @prologue/sdk test:contract -- agent-resolution` | 120s | Runtime/Mock parity、exact refs、owner derivation | Git/CI test result |
| VAL-ITEM-07-003 | `pnpm --filter @prologue/sdk api-report` | 120s | public input/receipt surface v1 | Git/CI test result |

## 7. Action 失败、回滚与交接

- 校验前失败：不发布输出；仅可保留未提交 diff。fixture/oracle 不确定时 Action 失败，不得更新 golden 接受未知行为。
- 部分写入：同一 Action 的实现、测试与 fixture 是一个提交边界；任一验证失败均 `revert_patch` 到 Action 输入 revision，不用后续 Action 补洞。
- crash：只有 CTR-ITEM-07-004 的 committed receipt 可恢复；临时 snapshot/attachment 全部丢弃。已提交 receipt、未创建 Run 时由 BEH-ITEM-07-008 本地续接，不重新解析 latest。
- 不可回滚项：无外部副作用。若实现需要新增 public 字段、可变 continue 字段、错误码或 resolver method，立即停止，提交差异说明并请求 `contract_review`。
- handoff 给 维护者 必须包含：按 Action 分组 diff、三条 validation receipt、四个 fixture oracle digest、API Report diff、CTR/BEH 覆盖表、下游 ITEM-08 可消费的 exported symbol list；`unresolved` 必须为空。

## 8. 退出门

`agent.start/continue` 只有一个输入族和一个冻结 receipt；所有运行 ref 使用 lower-kebab exact kind；public command 无 owner principal；default executor 不伪造 Character；continue 不扩大 frozen ceiling；refinement 默认 on 仅解析为同 Run standard verification；Character/StartInput 不能扩大 parent/Host/Policy；ITEM-08 只消费 receipt，禁止重新解析 registry。
