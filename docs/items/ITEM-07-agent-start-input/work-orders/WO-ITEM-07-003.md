# WO-ITEM-07-003 Pure mergeResolution reducer

> 本文件是 ACT-ITEM-07-003 的唯一开工入口。实现者只读本页、`contract.md` §1.3 和第 3.1 节 listed source；不得从 WO-004～010、ITEM-08 attach、ITEM-12 aggregate 或 Adeptify TaskCommand 补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-003` / `CTR-ITEM-07-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 11/11；review Blocker/P1=`0/0`。纯 `mergeResolutionV1`；field 指针按输入文档下标，不按排序后下标。
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | §5.6.1 规则 1–2；C-09 收紧；BEH-ITEM-07-001 merge 切片；BEH-ITEM-07-004；BEH-ITEM-07-012 仅 pure reducer，不含 Mock/receipt |
| 已完成前置 | `WO-ITEM-07-001` `done/accepted`。`WO-ITEM-07-002` `done/accepted`（`AgentExecutorSelectionV1` / `AgentPolicySourceV1`）。kernel：`WO-ITEM-06-001` ExactRef `done/accepted`。ITEM-12-001～004 只提供 posture 词表，不调用其 resolver |
| 直接后继 | `WO-ITEM-07-004`（receipt/freeze）。continue override 仍是 `WO-ITEM-07-006`。current-ref / composition locator 仍只由 `WO-ITEM-07-010` 拥有且保持 blocked |
| 迁移分类 | `借鉴`；只借鉴 §5.6.1「显式替换或收紧、不得扩权」。禁止迁入 Adeptify TaskContext/argsHash 或 ITEM-12 snapshot hash。vendor copy=`0` |

**可开始开发。** 本切片只交付纯 `mergeResolutionV1`：replace/narrow 字段矩阵，无权限扩张。不创建 Run/Turn/receipt，不 freeze，不读 Admin/Character/Skill/MCP/Policy store，不写 permission current。

## 1. 功能与目标

把已 canonicalize 的 Start command、002 executor/policySource 和注入的 Runtime/Character/parent/Host layer 收敛成一份 effective set。显式 Start 只能替换业务选择或收紧；allowlist 不得恢复 denylist / Host unavailable / ceiling 已排除项；permission profile 只能在 002 已 selected 时做收紧检查，不得生成 snapshot/hash。

用户结果：后继 freeze 拿到的 refs/mode/budget/profile 已是逐层交集，越权在 merge 就被 `POLICY_ESCALATION_DENIED` 挡住。

### 1.1 明确非目标

- 不实现 `resolveStart` / `resolveContinue`、receipt、freeze、Agent loop、ITEM-08 attach、ITEM-09 mode transition。
- 不调用 `resolvePermissionProfile`，不投影 sandbox/approval，不绑定 refinement strategy（仍归 009）。
- 不实现 intent hash/expiry/owner 复验（仍归 005）。
- 不激活 `@prologue/sdk/agent`、API Report、Mock facade 或 `public/`。
- 不冻结 composition persisted DTO 或 current-ref。那些仍是 WO-010，且继续 blocked。

## 2. 必要背景与系统边界

Architecture §8：start 先 freeze exact snapshots，再求交。本切片是求交的纯函数，freeze 仍归 004。C-09 / §5.6.1：Character 绑定是默认包；Start 只收紧或显式替换；安全有效值取 parent ∩ Host ∩ Policy。Contract §4：Runtime 建最大候选；denylist/unavailable 单调排除；同 id 多 revision → `RESOLUTION_AMBIGUOUS`；permission aggregate/hash 由 ITEM-12 生成，不进本 reducer。

002 已给出 executor / policySource。本切片不再调用 port，也不重算 fingerprint。Character/Runtime 具体绑定 DTO 未 accepted：layer 由调用方注入，本 WO 不 import `character/**` 或 `policy/**`。

`CTR-ITEM-07-003` 在本 WO 收敛为 **pure merge**。表中旧的 `resolveContinue` 改由 ACT-006 拥有。ITEM-08 不能把本切片输出当成 committed receipt 或 current snapshot。

## 3. 架构位置与调用链

```text
canonicalizeAgentStartInput（WO-001）
→ resolveDefaultExecutorV1（WO-002）
→ mergeResolutionV1(envelope)   # 本WO，pure sync
→ future resolveStart / receipt（WO-004）
→ ITEM-12 candidate / ITEM-08 current attach（非本WO）
```

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| WO-001 | `packages/sdk/src/agent/domain/start-input.ts` | type-only `CanonicalAgentStartCommandV1`、`AgentPermissionProfileRequest`、`MemoryRunPolicy`、`ModelResolutionRequest`、`PreparedSkillIntent`；不调用 canonicalize / fingerprint / `createAgentStartInputError` |
| WO-001 | `packages/sdk/src/agent/domain/budget.ts` | type-only `AgentBudget`；可调用 `agentBudgetHostExceeded` / `agentBudgetBounds` |
| WO-001 | `packages/sdk/src/agent/domain/execution-mode.ts` | type-only `AgentExecutionMode` / `RefinementMode` |
| WO-002 | `packages/sdk/src/agent/application/default-executor-resolver.ts` | type-only `AgentExecutorSelectionV1`、`AgentPolicySourceV1`；不调用 `resolveDefaultExecutorV1` |
| ITEM-02 | `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef` |
| ITEM-06 | `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`；dependency throw 映射本切片 error，不泄漏 Admin/raw cause |

路径或 export 漂移则零产品写入并 `contract_review_required`。禁止 import `character/**`、`policy/**`、Admin freeze/attachment、ITEM-08/10/12/18/20 source。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/agent/application/resolution-merge.ts
packages/sdk/test/fixtures/item-07/resolution-merge.v1.json
packages/sdk/test/item-07/p0/resolution-merge.test.ts
```

`resolution-merge.ts` 唯一 runtime export：`mergeResolutionV1`、`createAgentMergeError`。禁止第二生产文件、barrel、package export、receipt、port、ITEM-08/12/18/20 source、Host/Provider I/O、current-ref。

### 4.1 唯一函数与 result

```ts
mergeResolutionV1(input: unknown): AgentMergedResolutionV1
```

同步；返回 fresh recursively frozen result，**不 throw**。类型、error factory、字段矩阵以 `contract.md` §1.3 为唯一源。rejected 物理上没有 effective 字段。

### 4.2 控制顺序（单一 first-error）

全程单一 first-error；getter 读取 0 次；只用 `Reflect.ownKeys` / `getOwnPropertyDescriptor`。节点 shape 与 WO-001 相同。abort/timeout 不适用（无 port/signal）。

1. 闭包解码 envelope（§1.3.3 A）。未知键 / 缺字段 / 禁止 snapshot·owner 键在读 layers 之前失败。
2. 校验 `executor` / `policySource`（§1.3.3 B）：selected 则 profile 逐项同 tuple；absent 则 command 不得有该键。`kind:"default"` / `kind:"absent"` 禁止携带 `ref` / `permissionProfile`。
3. 校验 layers（§1.3.3 C）：`default` 时 `character` 键必须 absent；`character` 时 layer 必有且 `ref` 与 executor.ref 同 triple。
4. 按 **§1.3.3 D 唯一 merge 声明序** first-error：`modelResolution, skillRefs, skillIntents, toolRefs, mcpServerRefs, artifactRefs, contextSourceRefs, collaboratorCharacterRefs, memory, mode, refinement, permissionProfile, budget`。§1.3.2 表只解释类/选值/ceiling，不是第二份顺序。replace 字段：`start` 键存在（含空数组）即选 Start，否则 Character，否则 Runtime。
5. 同 id 不同 revision 出现在同一 chosen/union list → `RESOLUTION_AMBIGUOUS`，不 silent latest。
6. 显式 Start/Character 超出 Runtime-max 或 parent/Host ceiling → `POLICY_ESCALATION_DENIED`，`layer` 指向试图扩张的那一层。Runtime 默认超出 ceiling 则 clip，不 deny。
7. 成功：effective list 按 `(kind,id,revision)` 排序；`mode` 在各层都 omit 时填 `build`；`refinement` 不填默认；`permissionProfile` 仅当 policySource selected 且通过收紧检查时原样保留。

禁止：`min()` 以外的权限扩张；用 allowlist 恢复 denylist/unavailable；无 Character layer 时捏造 Character；输出 snapshot/current/composition/hash；调用 001/002 production 函数。

### 4.3 字段矩阵（摘要；算法以 §1.3.2 为准）

行序与 §1.3.3 D 相同。

| 字段 | 类 | 选值 | 扩张失败 |
|---|---|---|---|
| `modelResolution` | replace | S→C→R，否则 absent | 不在 `allowedModelRefs`/`allowedPurposes` |
| `skillRefs` | replace⊆ | S 键存在? S : C : R : `[]`；Runtime 列表缺省=空 max | S/C 超出 Runtime-max 或 P/H |
| `skillIntents` | narrow | 仅 Start | `implementationRef` ∉ effective `skillRefs` |
| `toolRefs` | narrow | S.`toolAllowlist` 键存在? 该列表 : C.`toolRefs` : R.`toolRefs` : `[]`，再 − 全部 denylist/unavailable | S allow 不是 base 的子集 |
| `mcpServerRefs` | replace⊆ | 同 `skillRefs` | 同 skill |
| `artifactRefs` / `contextSourceRefs` / `collaboratorCharacterRefs` | replace⊆ | S→C→R : `[]`；Runtime 缺省不构成空 max | S/C 超出 present P/H |
| `memory` | replace+narrow | S 键存在? S : C : R : absent | S inject/write/scopes 宽于 ceiling |
| `mode` | replace+default `build` | S→C→R→`build` | S/C 与 present P/H.mode 不等 |
| `refinement` | replace，不填默认 | S→C→R : absent | S/C=`on` 且任一 ceiling=`off` |
| `permissionProfile` | 仅检查，不发明 | 仅 002 selected | posture 更宽，或 ruleSetRefs 不是每层 present 列表的子集 |
| `budget` | replace+min | 各 present 维求 min | S 某维 `>` 任一 ceiling 同维 |

`sessionRef` / `prompt` / `idempotencyKey` / `requestedModules` 不进本切片 I/O。

## 5. Contract

### CTR-ITEM-07-003

**Surface：** internal `agent-resolution-merge-v1` 单生产文件；exact value exports 为 `mergeResolutionV1`、`createAgentMergeError`。不进入 `@prologue/sdk` / `@prologue/sdk/agent` / testing。

**输入 / 输出：** `{schemaVersion:1, command, executor, policySource, layers:{runtime, host, character?, parent?}}` → `{status:"merged", executor, policySource, skillRefs, toolRefs, mcpServerRefs, artifactRefs, contextSourceRefs, collaboratorCharacterRefs, mode, ...optional}` 或 `{status:"rejected", error}`。不创建 Operation/Run/receipt；Store/Host/Clock/network/port call=0。

**稳定错误：** 发射码只允许 `AGENT_INPUT_INVALID`、`RESOLUTION_AMBIGUOUS`、`POLICY_ESCALATION_DENIED`。唯一 factory `createAgentMergeError` 返回 frozen POJO（不是 Error）。本切片 **不发射** `BUDGET_INVALID`、`OWNER_MISMATCH`、`CAPABILITY_UNAVAILABLE`、`REF_STALE`、`RESOLUTION_TIMEOUT`、`SESSION_REF_STALE`、`RUN_REF_STALE`。全部 `retryable=false`、`recovery=none`。`safeContext` 以 `contract.md` §1.3.1 为准。prompt 正文、Character prompt、args、secret、path、owner 明文、dependency cause/stack 禁止。

**Mock / 消费方：** §7 literal fixture 直接驱动 production 函数。直接消费者为 WO-004。未来 Mock 必须调用同一 reducer；不得在 Character 关闭时返回 synthetic ref，也不得把 snapshot/current 写入 result。

**版本：** schema `1` / fixture `item-07-resolution-merge/1`。改字段类（replace/narrow）、Runtime-max 空集语义、posture/write 序、默认 `mode=build`、把 snapshot/current 放回 envelope 或让本函数写 receipt 均须 Contract review。

类型、矩阵、error 配对以 Item `contract.md` §1.3 为准，本页不复制第二份接口。

## 6. 行为与边界

- 本切片无 durable state、clock、idempotency ledger、CAS、cancel、timeout。失败无 partial merge。
- 同 envelope 重跑 byte-equivalent；并发两次不共享 alias。
- Character layer 缺省且 executor=default：无 synthetic Character，`executor` 原样透传。
- root `parent` 键 absent 合法；出现 parent 只作 ceiling，不读 ITEM-08 current relation。
- policySource.absent：输出无 `permissionProfile`，不从 Character/Runtime 发明 profile。
- error/event 不得回显 prompt 正文。测试对 rejected 输出做敏感正文扫描，匹配数=0。
- envelope/command/layer 出现 snapshot/current/composition/hash 键一律拒绝。这只关闭本切片输入面；current relation 仍由 WO-010 拥有。

## 7. 验收

`resolution-merge.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-001-merge",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,expected}`；`operation` 只允许 `merge-resolution`。merged 行必须冻结 `status,executor,policySource,skillRefs,toolRefs,mcpServerRefs,artifactRefs,contextSourceRefs,collaboratorCharacterRefs,mode` 以及适用的 optional。rejected 行必须冻结 `status,code,reasonCode,field` 以及适用的 `layer` / `capability` / `ref*`。标 `test-local` 的 id **不进 JSON**。

共享字面量（未写的 layer 用对应 MIN；`START_MIN` 与 WO-001/002 相同语义）：

```text
START_MIN = {schemaVersion:1, sessionRef:{kind:"session",id:"session.example",revision:1}, idempotencyKey:"start-min-key", prompt:{kind:"text",text:"ok"}}
CHAR_REF = {kind:"character",id:"character.example",revision:1}
SKILL_A = {kind:"skill",id:"skill.a",revision:1}
SKILL_B = {kind:"skill",id:"skill.b",revision:1}
SKILL_A2 = {kind:"skill",id:"skill.a",revision:2}
TOOL_A = {kind:"tool",id:"tool.a",revision:1}
TOOL_B = {kind:"tool",id:"tool.b",revision:1}
ART_A = {kind:"artifact",id:"artifact.a",revision:1}
MODEL_A = {kind:"model",id:"model.a",revision:1}
MODEL_B = {kind:"model",id:"model.b",revision:1}
RULE_A = {kind:"permission-rule-set",id:"rule.a",revision:1}
EXEC_DEFAULT = {kind:"default"}
EXEC_CHAR = {kind:"character", ref:CHAR_REF}
POLICY_ABSENT = {kind:"absent"}
PROFILE_STRICT = {schemaVersion:1, posture:"strict", ruleSetRefs:[]}
PROFILE_AUTO = {schemaVersion:1, posture:"auto", ruleSetRefs:[]}
PROFILE_DANGER = {schemaVersion:1, posture:"dangerous", ruleSetRefs:[RULE_A]}
LAYER_EMPTY = {schemaVersion:1}
LAYER_CHAR_MIN = {schemaVersion:1, ref:CHAR_REF}
BUDGET_1 = {maxIterations:1, maxInputTokens:1, maxOutputTokens:1, wallTimeMs:1000}
BUDGET_8 = {maxIterations:8, maxInputTokens:1, maxOutputTokens:1, wallTimeMs:1000}
INTENT_A = {schemaVersion:1, kind:"skill", intentRef:{kind:"skill-intent",id:"intent.a",revision:1}, implementationRef:SKILL_A, canonicalArgsHash:"sha256:0000000000000000000000000000000000000000000000000000000000000000", expiresAt:"2020-01-01T00:00:00.000Z"}
ENV(command, executor=EXEC_DEFAULT, policySource=POLICY_ABSENT, layers={runtime:LAYER_EMPTY, host:LAYER_EMPTY})
```

`executor.kind==="default"` 时 expected **不得**出现 `ref`。`policySource.kind==="absent"` 与 merged 无 profile 时 expected **不得**出现 `permissionProfile`。空 list 必须写 `[]`，不得省略五个能力 list 与 `collaboratorCharacterRefs`。

| id | 区分输入 | expected |
|---|---|---|
| `merge-min-default` | `ENV(START_MIN)` | merged；default；absent policy；五 list+collaborators=`[]`；`mode:"build"`；无 model/memory/refinement/profile/budget/intents |
| `runtime-skill-inherit` | runtime.`skillRefs:[SKILL_B,SKILL_A]` | merged；`skillRefs:[SKILL_A,SKILL_B]` |
| `start-skill-replace` | command.`skillRefs:[SKILL_B]`；runtime.`skillRefs:[SKILL_A,SKILL_B]` | merged；`skillRefs:[SKILL_B]` |
| `character-then-start-skill` | executor=CHAR；character=`{...LAYER_CHAR_MIN,skillRefs:[SKILL_A]}`；command.`skillRefs:[SKILL_B]`；runtime.`skillRefs:[SKILL_A,SKILL_B]` | merged；`executor=EXEC_CHAR`；`skillRefs:[SKILL_B]` |
| `tool-allow-narrow` | command.`toolAllowlist:[TOOL_A]`；runtime.`toolRefs:[TOOL_A,TOOL_B]` | merged；`toolRefs:[TOOL_A]` |
| `tool-deny-and-unavailable` | runtime.`toolRefs:[TOOL_A,TOOL_B],toolDenylist:[TOOL_B]`；host.`unavailableToolRefs:[TOOL_A]` | merged；`toolRefs:[]` |
| `artifact-start-introduce` | command.`artifactRefs:[ART_A]`；runtime 无 artifact 键 | merged；`artifactRefs:[ART_A]` |
| `budget-inherit-clip` | runtime.`budget:BUDGET_8`；host.`budget:BUDGET_1` | merged；`budget=BUDGET_1` |
| `budget-start-within` | command.`budget:BUDGET_1`；host.`budget:BUDGET_8` | merged；`budget=BUDGET_1` |
| `profile-selected-ok` | command.`permissionProfile:PROFILE_STRICT`；`policySource={kind:"selected",permissionProfile:PROFILE_STRICT}`；host.`permissionProfile:PROFILE_AUTO` | merged；`permissionProfile=PROFILE_STRICT`；policy selected |
| `mode-start-plan` | command.`mode:"plan"` | merged；`mode:"plan"` |
| `skill-intents-ok` | command.`skillRefs:[SKILL_A],skillIntents:[INTENT_A]`；runtime.`skillRefs:[SKILL_A]` | merged；`skillRefs:[SKILL_A]`；`skillIntents:[INTENT_A]` |
| `start-skill-outside-runtime` | command.`skillRefs:[SKILL_B]`；runtime.`skillRefs:[SKILL_A]` | `POLICY_ESCALATION_DENIED` / `escalation_denied` / `/input/command/skillRefs` / `layer:"start"` / `capability:"skill"` |
| `start-skill-no-runtime-max` | command.`skillRefs:[SKILL_A]`；runtime 无 skill 键 | 同上 field/layer/capability |
| `start-tool-expand` | command.`toolAllowlist:[TOOL_B]`；runtime.`toolRefs:[TOOL_A]` | `POLICY_ESCALATION_DENIED` / `/input/command/toolAllowlist` / `layer:"start"` / `capability:"tool"` |
| `start-posture-escalate` | command profile=`PROFILE_DANGER`；policy selected 同 profile；host profile=`PROFILE_STRICT` | `POLICY_ESCALATION_DENIED` / `/input/command/permissionProfile/posture` / `layer:"start"` / `capability:"permissions"` |
| `start-ruleset-escalate` | command+selected `{...PROFILE_STRICT,ruleSetRefs:[RULE_A]}`；host profile=`PROFILE_STRICT`（空 refs） | `POLICY_ESCALATION_DENIED` / `/input/command/permissionProfile/ruleSetRefs` / `layer:"start"` / `capability:"permissions"` |
| `start-budget-escalate` | command.`budget:BUDGET_8`；host.`budget:BUDGET_1` | `POLICY_ESCALATION_DENIED` / `/input/command/budget/maxIterations` / `layer:"start"` / `capability:"budget"` / 无 ref* |
| `memory-inject-escalate` | command.`memory:{schemaVersion:1,inject:true}`；host.`memory:{schemaVersion:1,inject:false}` | `POLICY_ESCALATION_DENIED` / `/input/command/memory/inject` / `layer:"start"` / `capability:"memory"` |
| `skill-ambiguous-rev` | runtime.`skillRefs:[SKILL_A,SKILL_A2]` | `RESOLUTION_AMBIGUOUS` / `ambiguous_revision` / `/input/layers/runtime/skillRefs/1` / `refKind:"skill"` / `refId:"skill.a"` / `refRevision:2` |
| `intent-not-in-set` | command.`skillRefs:[SKILL_A],skillIntents:[{...INTENT_A,implementationRef:SKILL_B}]`；runtime.`skillRefs:[SKILL_A]` | `POLICY_ESCALATION_DENIED` / `intent_not_in_skill_set` / `/input/command/skillIntents/0/implementationRef` / `layer:"start"` / `capability:"skill"` / `refKind:"skill"` / `refId:"skill.b"` / `refRevision:1` |
| `default-with-character-layer` | executor=default；`layers.character=LAYER_CHAR_MIN` | `AGENT_INPUT_INVALID` / `unknown_key` / `/input/layers/character` |
| `character-layer-missing` | executor=CHAR；layers 无 character | `AGENT_INPUT_INVALID` / `missing_field` / `/input/layers/character` |
| `envelope-snapshot-key` | envelope 多 `permissionSnapshotRef` | `AGENT_INPUT_INVALID` / `unknown_key` / `/input/permissionSnapshotRef` |
| `command-prompt-not-in-error` | `prompt.text="SECRET_PROMPT_BODY_TOKEN"` 且 `executor` 非 object | `AGENT_INPUT_INVALID` / `invalid_shape` / `/input/executor`；`JSON.stringify(error)` 不含该 token |

test-local（不必进 JSON，但 expected 已冻）：

| id | 构造 | expected |
|---|---|---|
| `character-ref-mismatch` | executor=CHAR；character.`ref` 另一 id | `invalid_shape` / `/input/layers/character/ref` |
| `model-not-allowed` | command.`modelResolution:{kind:"exact",modelRef:MODEL_A}`；host.`allowedModelRefs:[MODEL_B]` | `POLICY_ESCALATION_DENIED` / `/input/command/modelResolution` / `layer:"start"` / `capability:"model"` |
| `layer-budget-negative-zero` | host.budget.`maxCostMicrounits` data value `-0` | `invalid_value` / `/input/layers/host/budget/maxCostMicrounits` / `limit:0` |
| `replay-merge-min` | `merge-min-default` 连续两次 | 两次 merged byte-equivalent；无 alias |
| `concurrent-skill-replace` | `start-skill-replace` 同步两次 | 两次 merged；无 alias；`skillRefs` 均为 `[SKILL_B]` |

hostile：envelope/layers/command 上 getter=0、accessor/symbol/inherited/null-prototype、throwing/revoked Proxy。恢复代表：同 literal 重跑。并发代表：上表 `concurrent-skill-replace`。

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolution-merge.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/application/resolution-merge.ts","packages/sdk/test/item-07/p0/resolution-merge.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/start-input.test.ts","packages/sdk/test/item-07/p0/default-executor.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/agent/application/resolution-merge.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/agent/application/resolution-merge.ts","packages/sdk/test/fixtures/item-07/resolution-merge.v1.json","packages/sdk/test/item-07/p0/resolution-merge.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅三文件 allowlist；无 public/receipt/Mock/ITEM-08/current-ref。
- [ ] 函数/类型/error/字段矩阵与 CTR-ITEM-07-003 及 `contract.md` §1.3 一致：显式 Start 扩权必 deny；Runtime 默认超 ceiling 只 clip；policy absent 不发明 profile；factory 为 frozen POJO；hostile/throw 不泄漏 cause。
- [ ] fixture 真实驱动 candidate；§7 JSON 行全部在 `resolution-merge.v1.json`；test-local 五行只在测试构造；invalid 行 expected 与表一致。
- [ ] 五条 direct validation 通过；明确无 durability/current-ref/receipt 声明。
- [ ] 迁移=`借鉴`，vendor copy=`0`。

## 8. 失败与恢复

任一 rejected 都没有 effective set 半成品。健康进程可用同一 literal 重算。验证失败只在三文件内修。需要改字段类、引入 I/O、发射 snapshot/current、调用 ITEM-12 resolver、激活 public export 或实现 attach/receipt 时停止并 `contract_review_required`。回滚范围仅本 WO 三文件，不清理共享脏工作树。

## 9. 开工顺序

1. 核对第 3.1 节 accepted export；漂移即停。
2. 先 factory 与 envelope decode，再 §1.3.2 矩阵，最后 literal fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 时只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap 或 WO-010。
