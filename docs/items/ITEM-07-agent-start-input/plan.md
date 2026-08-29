# ITEM-07 Agent Start Input Plan

## 1. Outcome 与边界

冻结 `agent.start` / `agent.continue` 的唯一执行指定合同，并在任何 Provider transport、Tool prepare 或 Agent Run dispatch 前生成不可变 `AgentResolutionReceipt`。解析顺序固定为 Runtime defaults → 可选 Character defaults → public override → Host/Policy/parent ceiling 求交。public command 不接受 owner principal；Runtime 从自身与 `sessionRef` 派生 `OwnerScope`。

`AgentResolutionReceipt.ref` 同时是 ITEM-07 唯一 authoritative permission composition exact locator。receipt 的 owner-scoped durable record保存 closed slot selection，但 receipt/public projection不携带 `permission-snapshot` candidate/current ref：ITEM-12只按该exact locator发布一个immutable candidate，ITEM-08再在root `agent-run` create/state-lineage同一owner CAS中把candidate挂成唯一current。ITEM-07不写current、不发布permission content，也不让caller提交composition digest。

覆盖 §5.6.1、`GAP-02`、`AC-14`、`SEC-15`。本 Item 不拥有 Agent loop、registry CRUD、Policy evaluator、Exit Plan gate 或任何外部 I/O。

Nexus capability disposition：`NXC-003 exact-agent-start-and-control = reshape`；只吸收 exact resolution/TaskCommand 输入语义，composer UI、control button、Shell composition 与产品 DTO 均不进入 SDK。

## 2. 冻结前置

| 前置 | Version | 必须提供的事实 | 本 Item 的使用方式 |
|---|---:|---|---|
| CTR-ITEM-03-001～006 | 1 | exact model resolution 与 capability truth | 冻结 model receipt/ref，不重新解析 Provider |
| CTR-ITEM-04-001/004/005 | 1 | Session/Operation identity、journal commit | 派生 owner/session，原子提交 resolution ref |
| CTR-ITEM-06-001/005/006 | 1 | exact registry snapshot、delete/freeze 语义 | 冻结 Character/Skill/Tool/MCP refs |
| CTR-ITEM-12-001～005 | 1 | Policy input/decision、profile projection、Host ceiling | override 只能收紧；ITEM-07只冻结source selection，不生成aggregate hash |
| CTR-ITEM-12-011 | candidate / blocked | publication candidate ≠ context current ≠ verified handoff | ITEM-12只以`AgentResolutionReceipt.ref`解析composition并发布candidate；不把candidate写回receipt |
| CTR-ITEM-08-009 | responsibility frozen / surface blocked | root `agent-run` 是current binding唯一owner | ACT-010 不实现 attach；08 exact attach/read surface 仍 blocked |
| CTR-ITEM-18-012、CTR-ITEM-20-004/010/011 | incomplete | Character与各Skill mode的canonical permission contribution | 07-010 已冻同槽 consume 为 canonical `null`；18/20 以后填同一字段，不改 locator kind |
| Architecture §5.1 / X-06 | 1 | lower-kebab `ExactRef.kind`；Runtime-derived owner | 禁止 underscore alias 与 public owner override |

ITEM-18～21 未装配时 resolver 必须返回 `CAPABILITY_UNAVAILABLE`，不能构造假 Character/Skill/MCP/Memory。任何前置 Contract 改签名、owner 或 exact-ref 语义时，本 Item 停止并进入 `contract_review`。

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | 覆盖 BEH |
|---|---|---|---|---|
| ACT-ITEM-07-001 | requirements §5.6.1；kernel ExactRef/SHA/canonical-json | closed Start/Continue decode + fingerprint；唯一 result / factory / context 与嵌套 first-error 全序 / 联合 kind 算法 / budget ceiling / fixture expecteds（含 `context_invalid`、`ref*`、`-0` limit）已冻结。不创建 Run。WO-001 已 `done/accepted` | kernel CTR-ITEM-02-001/005；CTR-ITEM-06-001；CTR-ITEM-05-002-A | BEH-ITEM-07-003 schema 切片、BEH-ITEM-07-011 |
| ACT-ITEM-07-002 | canonical Start command、Runtime owner、injected resolver ports | 三个窄 resolver ports + default-executor resolution；关闭 Character 时无 synthetic ref。WO-002 已 `done/accepted`。不交付 receipt/current | CTR-ITEM-07-001；CTR-ITEM-06-001 | BEH-ITEM-07-002、BEH-ITEM-07-006 port 切片、BEH-ITEM-07-001 仅 source-selection |
| ACT-ITEM-07-003 | validated input、Runtime/Character/parent/Host ceilings | 纯 `mergeResolution` reducer；replace/narrow 字段矩阵无权限扩张。WO-003 已 `done/accepted`。不交付 receipt/current | CTR-ITEM-07-001/002；CTR-ITEM-12-001～004 只提供 posture 词表 | BEH-ITEM-07-001 merge 切片、BEH-ITEM-07-004、BEH-ITEM-07-012 仅 pure reducer |
| ACT-ITEM-07-004 | merge result、exact registry revisions、Session get、06-005 same-kind freeze | `resolveStartInputV1` + committed `AgentResolutionReceipt`；`receipt.ref` 是 composition locator 且不含 permission candidate/current / `operationRef`。WO-004 已 `done/accepted` | CTR-ITEM-07-008；CTR-ITEM-06-005；CTR-ITEM-04-001 Session get | BEH-ITEM-07-007～BEH-ITEM-07-009 |
| ACT-ITEM-07-005 | prepared intent、canonical args、004 frozen refs、owner、optional run、Clock | `verifyPreparedIntentV1`；hash/expiry/ref/owner/run fail closed。WO-005 已 `done/accepted` | CTR-ITEM-07-004；CTR-ITEM-07-008 frozen refs；Clock | BEH-ITEM-07-005、BEH-ITEM-07-011 |
| ACT-ITEM-07-006 | frozen Start ceiling、canonical Continue command、remaining budget | 纯 `mergeContinueResolutionV1`；只 narrow。`plan→build` 只要求 `modeTransitionReceiptRef` own-key + kind，不读 ITEM-09 Store，不 persist | CTR-ITEM-07-009；CTR-ITEM-07-001 Continue；CTR-ITEM-07-008 lists/mode | BEH-ITEM-07-010；BEH-ITEM-07-003/004/011 continue 切片 |
| ACT-ITEM-07-007 | committed receipt、requesting Runtime identity、redaction policy | bounded explanation projector；AC-14 capability removal reason 可机器断言 | CTR-ITEM-04-005 | BEH-ITEM-07-004、BEH-ITEM-07-011 |
| ACT-ITEM-07-008 | FX-ITEM-07-001～FX-ITEM-07-004、生产纯 reducers | 写 `packages/sdk/src/testing/agent-input-builder.ts`、`packages/sdk/src/testing/resolution-fixtures.ts`、`packages/sdk/test/item-07/resolution-conformance.test.ts`、`packages/sdk/test/item-07/mock-parity.test.ts`；Mock/production fingerprint 与 reason 相同；禁止目录 glob | CTR-ITEM-07-001～CTR-ITEM-07-005 | BEH-ITEM-07-001～BEH-ITEM-07-012 |
| ACT-ITEM-07-009 | A-42/C-09/R-10；CTR-ITEM-18-012、CTR-ITEM-01-010；FX-ITEM-07-005 | 新增 `refinement?: off|on`、Character execution profile 与 Runtime strategy defaults 解析；冻结 `AgentExecutionResolutionReceipt` fragment | CTR-ITEM-01-010、CTR-ITEM-18-012、CTR-ITEM-12-002 | BEH-ITEM-07-013、BEH-ITEM-07-014 |
| ACT-ITEM-07-010 | BLOCK-12-009-01 的 ITEM-07 半边；CTR-007 slot record | 七键 slot DTO + durable `permissionComposition` + get-by-`compositionRef`。Character/Start/Skill 本切片 `null`。不实现 12 `issue` / 08 attach | CTR-ITEM-07-007；CTR-ITEM-07-019；CTR-ITEM-07-008 `receipt.ref` | BEH-ITEM-07-015～BEH-ITEM-07-017 |
| ACT-ITEM-07-011 | 004 committed receipt + captured 004 envelope minus startInput | `createM3StartSourceV1` / `prepare` → 闭集 `M3StartBootstrapRequestV1`。不创建 Run、不 attach、不写 composition | CTR-ITEM-07-020；CTR-ITEM-07-008 | BEH-ITEM-07-018 |

Action 按编号串行；仅 002 的三个 port 文件可在同一 Action 内并行生成，因为它们只形成一个 resolver boundary，且不得写其他 Action owner 文件。ACT-001～005 已 `done/accepted`。ACT-006 是主链路下一份 continue merge 切片（纯 reducer，不 persist）。public `resolveContinue` / turn receipt 仍归 ITEM-08。ACT-010 现为 composition slot record 实现切片（`ready / ready`）；不阻断 ACT-001～006，也不授权 12 `issue` 或 08 attach。

## 4. 唯一 future file owner

| Action | write allowlist（仓库相对路径） |
|---|---|
| 001 | `packages/sdk/src/agent/domain/execution-mode.ts`、`budget.ts`、`start-input.ts`；`packages/sdk/test/fixtures/item-07/start-input.v1.json`；`packages/sdk/test/item-07/p0/start-input.test.ts`。不创建 `public/`、不激活 `@prologue/sdk/agent` |
| 002 | `packages/sdk/src/agent/ports/character-resolver.ts`、`capability-resolver.ts`、`policy-resolver.ts`、`packages/sdk/src/agent/application/default-executor-resolver.ts`；`packages/sdk/test/fixtures/item-07/default-executor.v1.json`；`packages/sdk/test/item-07/p0/default-executor.test.ts` |
| 003 | `packages/sdk/src/agent/application/resolution-merge.ts`；`packages/sdk/test/fixtures/item-07/resolution-merge.v1.json`；`packages/sdk/test/item-07/p0/resolution-merge.test.ts` |
| 004 | `packages/sdk/src/agent/domain/resolution-receipt.ts`、`packages/sdk/src/agent/application/resolve-start-input.ts`、`packages/sdk/src/agent/application/freeze-capabilities.ts`、`packages/sdk/test/fixtures/item-07/start-resolution.v1.json`、`packages/sdk/test/item-07/p0/resolve-start.test.ts` |
| 005 | `packages/sdk/src/agent/application/verify-prepared-intent.ts`、`packages/sdk/test/fixtures/item-07/intent-integrity.v1.json`、`packages/sdk/test/item-07/p0/verify-intent.test.ts` |
| 006 | `packages/sdk/src/agent/application/resolution-continue.ts`、`packages/sdk/test/fixtures/item-07/continue-overrides.v1.json`、`packages/sdk/test/item-07/p0/resolution-continue.test.ts` |
| 007 | `packages/sdk/src/agent/application/project-resolution-explanation.ts`、`packages/sdk/src/public/agent/resolution.ts` |
| 008 | `packages/sdk/src/testing/agent-input-builder.ts`、`resolution-fixtures.ts`、`packages/sdk/test/item-07/resolution-conformance.test.ts`、`packages/sdk/test/item-07/mock-parity.test.ts`。不拥有 011 `m3-start-*` |
| 011 | `packages/sdk/src/agent/adapters/m3-start-source.ts`、`packages/sdk/src/agent/core/domain/m3-start.ts`、`packages/sdk/src/agent/core/ports/m3-start.ts`、`packages/sdk/src/agent/core/index.ts`（只 named types/digest）、`packages/sdk/test/item-07/p0/m3-start-source.test.ts`、`packages/sdk/test/fixtures/item-07/m3-start-bootstrap.v1.json`、ITEM-07 四文档、`WO-ITEM-07-011.md`、`roadmap.md`、`GOAL.md`。不改 `architecture.md` / `resolve-start-input.ts` / `start-agent.ts` |
| 009 | `packages/sdk/src/agent/domain/execution-profile-resolution.ts`、`packages/sdk/src/agent/application/resolve-execution-profile.ts`、`packages/sdk/test/item-07/execution-profile.test.ts` |
| 010-COMP | `packages/sdk/src/agent/domain/permission-composition-locator.ts`、`packages/sdk/test/fixtures/item-07/permission-composition-locator.v1.json`、`packages/sdk/test/item-07/p0/permission-composition-locator.test.ts`。不实现 issue / slot DTO / attach |
| 010 | `packages/sdk/src/agent/domain/permission-composition-slots.ts`、`packages/sdk/src/agent/application/get-permission-composition-slots.ts`、`packages/sdk/src/agent/domain/resolution-receipt.ts`（只加 `permissionComposition`）、`packages/sdk/src/agent/application/resolve-start-input.ts`（commit 写入 slots）、`packages/sdk/test/fixtures/item-07/permission-composition-slots.v1.json`、`packages/sdk/test/item-07/p0/permission-composition-slots.test.ts`。不实现 issue / attach |

Read allowlist 为本 Item 三文件、上述前置 Contract/architecture、以及前置导出的 public types。所有 Action deny：`docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/ITEM-01-repository-governance/roadmap.md`、其他 Item 文档、`packages/sdk/src/agent/application/agent-loop.ts`、registry repository、Host/Provider adapters、任何 Adeptify path 或未登记 vendor 文件。Composition/public export 汇总留在共享集成边界，本 Item Action 不顺带修改共享 barrel。

## 5. Fixtures

| ID | Path | 来源 / 敏感性 | 验收测试 |
|---|---|---|---|
| FX-ITEM-07-001-schema | `packages/sdk/test/fixtures/item-07/start-input.v1.json` | hand-authored；无正文/secret | WO-001 §7 JSON case id；invalid 行冻结 code/reasonCode/field/limit/ref*；`-0` 为 test-local；不证明 receipt 或 current-ref |
| FX-ITEM-07-001-executor | `packages/sdk/test/fixtures/item-07/default-executor.v1.json` | hand-authored；无正文/secret | WO-002 §7 JSON case id；resolved 行冻结 executor/requestedModules/policySource/calls；rejected 行冻结 code/reasonCode/field/capability/ref*；不证明 receipt 或 current-ref |
| FX-ITEM-07-001-merge | `packages/sdk/test/fixtures/item-07/resolution-merge.v1.json` | hand-authored；无正文/secret | WO-003 §7 JSON case id；merged 行冻结 effective lists/mode/optional；rejected 行冻结 code/reasonCode/field/layer/capability/ref*；不证明 receipt 或 current-ref |
| FX-ITEM-07-001 | `packages/sdk/test/fixtures/item-07/start-resolution.v1.json` | hand-authored；无正文/secret | 后继 resolver：default/Character/override 生成固定 receipt fingerprint 与 effective refs |
| FX-ITEM-07-002 | `packages/sdk/test/fixtures/item-07/intent-integrity.v1.json` | generated canonical values；public | stale、tampered、expired、other-run 各返回精确 error code；executor count=0 |
| FX-ITEM-07-003 | `packages/sdk/test/fixtures/item-07/continue-overrides.v1.json` | hand-authored；public | allow/deny 字段矩阵、budget 不增、plan→build 无 receipt 必拒绝 |
| FX-ITEM-07-004 | `packages/sdk/test/fixtures/item-07/freeze-races.v1.json` | deterministic revision schedule；public | receipt 要么使用一个完整 revision set，要么整体 conflict；不混版 |
| FX-ITEM-07-005 | `packages/sdk/test/fixtures/item-07/execution-profile-refinement.v1.json` | Character/StartInput/Runtime/parent/Host/Policy 组合向量；public | Character → explicit StartInput/spawn → Runtime standard → parent 优先级与 parent∩Host∩Policy 上限精确；默认 refinement=on |
| FX-ITEM-07-014 | `packages/sdk/test/fixtures/item-07/permission-composition-locator.v1.json` | hand-authored；无正文/secret | 010-COMP：两键 locator kind=`agent-resolution-receipt`；extra snapshot/current/receipt 键拒绝；不证明 issue / slot DTO |
| FX-ITEM-07-015 | `packages/sdk/test/fixtures/item-07/permission-composition-slots.v1.json` | hand-authored；无正文/secret | 010：七键 slot DTO；absent=`null`；Runtime mint 独立复算；extra snapshot/current/`absent`/`[]` 拒绝；不证明 issue / attach |
| FX-ITEM-07-016 | `packages/sdk/test/fixtures/item-07/m3-start-bootstrap.v1.json` | hand-authored；无正文/secret | 011：source `prepare` bootstrap 八键；replay/conflict；无 `startAgentRunV1`；不证明 08 Run |

Fixture schema 为 `item-07-fixture/1`；修改 input 或 oracle 必须同提交更新 fixture version/reason，禁止录制 secret、prompt 正文或真实路径。

ACT-010 登记 `FX-ITEM-07-015`。010-COMP 只登记 `FX-ITEM-07-014`。candidate mix-up、publication-before-attach crash 仍归 12/08；不得用 ITEM-12 content fixture 或 ITEM-04 Operation fixture 替代 slot DTO。

## 6. Exact validation

所有命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；证据由执行器保存 command argv、起止时间、exit 与 stdout digest。

| ID | argv | Timeout | Proves | Evidence path |
|---|---|---:|---|---|
| VAL-ITEM-07-001-schema | 见 WO-ITEM-07-001 §7 五条 JSON argv | 120s | 仅 CTR-ITEM-07-001 closed decode；不证明 receipt/current | Git/CI test result |
| VAL-ITEM-07-002-executor | 见 WO-ITEM-07-002 §7 五条 JSON argv | 120s | 仅 CTR-ITEM-07-002 ports + default-executor；不证明 receipt/current/merge | Git/CI test result |
| VAL-ITEM-07-003-merge | 见 WO-ITEM-07-003 §7 五条 JSON argv | 120s | 仅 CTR-ITEM-07-003 pure merge；不证明 receipt/current | Git/CI test result |
| VAL-ITEM-07-001 | `pnpm --filter @prologue/sdk test -- item-07` | 120s | CTR-ITEM-07-001～CTR-ITEM-07-006；BEH-ITEM-07-001～BEH-ITEM-07-014 | Git/CI test result |
| VAL-ITEM-07-002 | `pnpm --filter @prologue/sdk test:contract -- agent-resolution` | 120s | Runtime/Mock parity、exact refs、owner derivation | Git/CI test result |
| VAL-ITEM-07-003 | `pnpm --filter @prologue/sdk api-report` | 120s | public input/receipt surface v1 | Git/CI test result |
| VAL-ITEM-07-010 | 见 WO-ITEM-07-010 §7 三条 argv | 120s | 仅 CTR-ITEM-07-007 slot DTO + get；004/COMP 回归；不证明 12 `issue` / 08 attach | Git/CI test result |

## 7. Action 失败、回滚与交接

- 校验前失败：不发布输出；仅可保留未提交 diff。fixture/oracle 不确定时 Action 失败，不得更新 golden 接受未知行为。
- 部分写入：同一 Action 的实现、测试与 fixture 是一个提交边界；任一验证失败均 `revert_patch` 到 Action 输入 revision，不用后续 Action 补洞。
- crash：只有 CTR-ITEM-07-008 的 committed receipt 可恢复；ITEM-12 candidate publication与ITEM-08 current attachment是后继owner事实。已提交 receipt 后崩溃必须复用同一composition locator；已发布未attach candidate只保留historical/unattached，不能由ITEM-07补写current或重新解析latest。
- 不可回滚项：无外部副作用。若实现需要新增 public 字段、可变 continue 字段、错误码或 resolver method，立即停止，提交差异说明并请求 `contract_review`。
- handoff 给 维护者 必须包含：按 Action 分组 diff、三条 validation receipt、四个 fixture oracle digest、API Report diff、CTR/BEH 覆盖表、下游 ITEM-08 可消费的 exported symbol list；`unresolved` 必须为空。

## 8. 退出门

`agent.start/continue` 只有一个输入族和一个最终 `AgentResolutionReceipt`；该receipt ref是authoritative composition locator且不含permission candidate/current。所有运行 ref 使用 lower-kebab exact kind；public command 无 owner principal/digest；default executor 不伪造 Character；continue 不扩大 frozen ceiling；refinement 默认 on 仅解析为同 Run standard verification；Character/StartInput 不能扩大 parent/Host/Policy。ITEM-12只按receipt exact-get composition并发布single candidate；ITEM-08只从内部owner链消费receipt+candidate并写root current，禁止重新解析registry或让receipt成为shadow current。

## ACT-ITEM-07-011 — M3 Start bootstrap source

ITEM-07 拥有 composition-facing `createM3StartSourceV1` / `prepare`。输出闭集 `M3StartBootstrapRequestV1`。CTR-ITEM-07-020 / BEH-ITEM-07-018 / `FX-ITEM-07-016`。不写 composition、不调用 `startAgentRunV1`。
