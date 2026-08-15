# WO-ITEM-07-006 continue override merge

> 本页是 ACT-ITEM-07-006 的唯一开工入口。实现者只读本页、`contract.md` §1.4 / CTR-ITEM-07-009，以及第 3.1 节 listed source。不得从 WO-007～010、ITEM-08 Run persist 或 ITEM-09 TaskBoard 补猜 turn receipt、未消费 Exit Plan 或 `operationRef`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-006` / `CTR-ITEM-07-009` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | BEH-ITEM-07-010；BEH-ITEM-07-003/004/011 的 continue 切片 |
| 已完成前置 | `WO-ITEM-07-001` Continue decode；`WO-ITEM-07-003` replace/narrow 矩阵；`WO-ITEM-07-004` frozen start lists/mode/optional budget |
| 直接后继 | persist turn receipt / Run revision 仍归 ITEM-08；ITEM-09 只提供 `mode-transition-receipt` **ref 存在性**，本页不读其 Store |
| 迁移分类 | `借鉴`；只借鉴「continue 只能收紧」。禁止发明 ITEM-09 内容。vendor copy=`0` |

## 0. 裁决

**无外国 producer blocker。** ITEM-09 全表 `incomplete`：`plan → build` 只要求 Continue `overrides.modeTransitionReceiptRef` **own-key 存在**且为 `ExactRef<"mode-transition-receipt">`。不校验未消费、不匹配 plan/policy、不读 ITEM-09 内部事实；缺 key → `MODE_TRANSITION_REQUIRED`。ITEM-08 Run 未 accepted：本页 **不写** turn receipt row，不创建 `operationRef`，不算 fingerprint。

`AgentTurnResolutionReceipt` 本切片 **不交付**。成功结果只有 in-memory merge projection。`operationRef` / `effectiveModelReceiptRef` / `runBaselineHash` **不得写出**。

**最终验收：`ACCEPT`。** focused 23/23；001/003 回归 20/20；allowlist tsc 0。impl review P1（memory 先于 context 的 first-error）已修。Blocker/P1=`0/0`。

## 1. 功能与目标

把一次 Continue 的 override 收到 **不超过 Start 冻结 ceiling** 的 effective set。

用户结果：

- 无 override / 空 `overrides:{}`：effective lists/mode = ceiling；`remainingBudgetCeiling = remainingBudget`。
- skill/tool/mcp/context override 必须是 ceiling 子集；否则 `OVERRIDE_NOT_ALLOWED`。
- `modelResolution` 必须被 ceiling 的 `allowedModelRefs` / `allowedPurposes` 证明；缺对应 allow 键或越集 → `OVERRIDE_NOT_ALLOWED`。
- `memory` 不得宽于 `ceiling.memory`；ceiling 无 `memory` 键则任何 memory override → `OVERRIDE_NOT_ALLOWED`。
- `budgetCeiling` 任一 **同时出现** 维 `>` remaining → `OVERRIDE_NOT_ALLOWED`。
- `plan → build` 无 `modeTransitionReceiptRef` own-key → `MODE_TRANSITION_REQUIRED`。
- 其他 mode 变化、或 ceiling 外 capability → `OVERRIDE_NOT_ALLOWED`。Character / permission profile / collaborators 不在 Continue override allowlist；本页只再拒未知键，不发明 `OVERRIDE_NOT_ALLOWED` 给 001 已拒的键。

### 1.1 非目标

- 不 persist turn receipt，不读/写 Run，不调 004 factory，不 verify intent（005），不 explain（007）。
- 不实现 ITEM-09 Exit Plan 消费、不检查 receipt 是否未消费、不匹配 planHash/policy。
- 不实现 public `AgentResolutionService.resolveContinue`。
- 不激活 `@prologue/sdk/agent`。

## 2. 背景

001 已 decode Continue。004 已给出冻结 `skillRefs/toolRefs/mcpServerRefs/contextMountRefs/mode/budget?`。004 **没有** persist memory 或 model receipt：caller 把 `receipt.contextMountRefs` 映射为 ceiling `contextSourceRefs`；memory / model allow 由 caller 注入，缺键则本页对对应 override fail closed。本页是 003 的 continue 对偶：只 **narrow**，永不 replace 扩大。

```text
canonicalizeAgentContinueInput（001，调用方已做）
→ mergeContinueResolutionV1（本页，pure）
→ 未来 ITEM-08 persist turn receipt
```

## 3. 文件

唯一 write allowlist：

```text
packages/sdk/src/agent/application/resolution-continue.ts
packages/sdk/test/fixtures/item-07/continue-overrides.v1.json
packages/sdk/test/item-07/p0/resolution-continue.test.ts
```

唯一 runtime export：`mergeContinueResolutionV1`、`createAgentContinueError`。禁止第二生产文件、barrel、package export、Store/Clock/port、ITEM-08/09 source。

### 3.1 只读 source

| Owner | 消费 |
|---|---|
| 001 | type-only `CanonicalAgentContinueCommandV1`、`AgentContinueOverrides`、`AgentBudget`、`AgentExecutionMode`、`MemoryRunPolicy`、`ModelResolutionRequest`；不调用 canonicalize / fingerprint / `createAgentStartInputError` |
| 003 | narrow ⊆ 语义；budget `min`；memory inject/write/scopes 序。**不**复用 `createAgentMergeError` / `mergeResolutionV1` |
| 004 | ceiling 形状对照：lists/mode；`contextMountRefs` **名字映射**为本页 `contextSourceRefs`。不读 Store |
| 02 / 06 | `ExactRef`、`validateExactRef`；throw 映射本页 `invalid_ref`，不泄漏 Admin cause |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

```ts
mergeContinueResolutionV1(input: unknown): AgentContinueMergeResultV1
```

同步；不 throw。fresh recursively frozen result。`{status:"merged", ...}` 物理上无 `error`；`{status:"rejected", error}` 物理上无 effective 字段。

### 4.1 控制顺序（单一 first-error）

全程 getter 读取 0 次；只用 `Reflect.ownKeys` / `getOwnPropertyDescriptor`。节点 shape 与 001 相同。无 Clock/Store/signal。

1. 闭包解码 envelope（§4.2 / `contract.md` §1.4.2–1.4.3）。未知键 / snapshot·owner 禁止键 / 缺 required → `AGENT_INPUT_INVALID`。
2. `ceiling` 声明/allowlist = `skillRefs,toolRefs,mcpServerRefs,contextSourceRefs,mode,memory,allowedModelRefs,allowedPurposes`。required 前五键。lists 为对应 kind 的 ExactRef（`allowedModelRefs` kind=`model`），typeMax 64，无 duplicate triple。缺维、越界、超 typeMax 对齐 003：一律 `AGENT_INPUT_INVALID` / `invalid_value` + `limit`，**不发射** `BUDGET_INVALID` / `LIST_LIMIT_EXCEEDED` / `OWNER_MISMATCH`。`memory?`、`allowedModelRefs?`、`allowedPurposes?` 缺省 absent。
3. `remainingBudget` 必有 001 四维；optional `maxCostMicrounits`。缺维 / `-0` / 越界同样 remap 为 `AGENT_INPUT_INVALID` / `invalid_value` + `limit`。
4. `command` 视为已过 001：不重跑全序、不读 `continuation.prompt` 正文。own keys ⊆ Continue allowlist；required 名必须 present（只查 own-key，不深解 prompt）。`overrides` 缺省或 `{}`：effective lists = ceiling 拷贝排序；`effectiveMode = ceiling.mode`；`remainingBudgetCeiling = remainingBudget` 拷贝；`effectiveMemory` 仅当 ceiling 有 `memory` 时原样透传；无 `effectiveModelResolution`。
5. 若有非空 overrides，先按 001 声明序闭包解码 present 字段（含未知 override 键），再按 **同一声明序** 做 policy first-error：

```text
modelResolution, mode, modeTransitionReceiptRef, skillRefs,
toolAllowlist, toolDenylist, mcpServerRefs, memory,
contextSourceRefs, budgetCeiling
```

`modeTransitionReceiptRef` 的 **policy** 只在 mode 步需要时看；unused 键忽略，不 fail、不输出。

6. `modelResolution`：键存在则必须可证明。`kind:"exact"` 要求 ceiling **own-key** `allowedModelRefs` 且 modelRef triple ∈ 该集；`kind:"purpose"` 要求 own-key `allowedPurposes` 且 purpose ∈ 该集。缺对应 allow 键或越集 → `OVERRIDE_NOT_ALLOWED` / `override_not_allowed` / `/input/command/overrides/modelResolution` / `capability:"model"`。成功则 `effectiveModelResolution` = override 拷贝。
7. `mode`：
   - 缺省或等于 `ceiling.mode`：保持。
   - `ceiling.mode==="plan"` 且 override `build`：必须 **own-key** `modeTransitionReceiptRef`（decode 阶段已是 `ExactRef<"mode-transition-receipt">`）；否则 `MODE_TRANSITION_REQUIRED` / `mode_transition_required` / `/input/command/overrides/modeTransitionReceiptRef` / `capability:"mode"`。本页 **不**读 ITEM-09。成功 `effectiveMode="build"`，并输出该 `modeTransitionReceiptRef`。
   - 其他 mode 变化 → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/mode` / `capability:"mode"`。
8. skill / mcp / context：override 键存在（含 `[]`）则每个 ref 必须 ∈ 对应 ceiling 集（kind+id+revision）；否则 `OVERRIDE_NOT_ALLOWED` + 第一处越集 item 指针 + 该 ref* + 对应 `capability`。effective = override 按 `(kind,id,revision)` 排序。键缺省则 effective = ceiling 拷贝排序。
9. tools：base = ceiling.toolRefs。`toolAllowlist` 键存在则先 ⊆ base（失败 field=`/input/command/overrides/toolAllowlist`，第一处 extra ref*，`capability:"tool"`）；再减去 `toolDenylist`（deny 可不在 base，忽略多余 deny）。仅 deny、无 allow：从 base 减。两者都缺：effective = base。
10. `memory`：键存在且 ceiling **无** `memory` → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/memory` / `capability:"memory"`。两者都有：`inject` true 宽于 false；`writePolicy` 序 `none<session<character<app`；override.scopes 必须 ⊆ **present** ceiling.scopes（ceiling 无 scopes 键则不约束 scopes）。任一更宽 → 该子字段指针。成功 `effectiveMemory` = override 拷贝。override 缺省且 ceiling 有 memory → 透传 ceiling。
11. `budgetCeiling`：001 已保证若对象存在则四维齐。每一 **同时出现** 维 `<= remainingBudget` 同维；`>` → `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/budgetCeiling/<dim>` / `capability:"budget"`。`maxCostMicrounits` 只比较两边都 present 的情况；单边保留。effective remaining = remaining 各维再与 override present 维取 `min`。无 override → remaining 原样。
12. 成功：fresh frozen `{status:"merged", effectiveSkillRefs, effectiveToolRefs, effectiveMcpServerRefs, effectiveContextSourceRefs, effectiveMode, remainingBudgetCeiling, ...optional}`。optional 仅 `effectiveMemory` / `effectiveModelResolution` / `modeTransitionReceiptRef`。无 `operationRef` / `effectiveModelReceiptRef` / `runBaselineHash` / permission-snapshot / fingerprint。

禁止：clip 后静默扩权；silent latest；用 allowlist 恢复 denylist；输出 snapshot/current/hash；调用 001/003/004 production 函数。

### 4.2 Envelope

```ts
{
  schemaVersion: 1,
  command: CanonicalAgentContinueCommandV1,
  ceiling: {
    skillRefs, toolRefs, mcpServerRefs, contextSourceRefs, mode,
    memory?: MemoryRunPolicy,
    allowedModelRefs?: readonly ExactRef<"model">[],
    allowedPurposes?: readonly string[],   // 001 purpose grammar
  },
  remainingBudget: AgentBudget,
}
```

own keys ⊆ `{schemaVersion,command,ceiling,remainingBudget}`。required 声明序 = 该四键。`ceiling` 无 `budget` 键（剩余额度只走 `remainingBudget`）。对象规则同 001。`allowedPurposes` 项走 001 purpose grammar。虚拟根 `{input}`。

### 4.3 Factory

`createAgentContinueError(input: unknown)` → frozen POJO，`name:"AgentContinueError"`，不是 `Error`，不 throw。own enumerable data keys 只允许 `code,field,reasonCode` 以及可选 `capability,limit,refKind,refId,refRevision`。`field` UTF-8 1..256 且 `^/input(/[A-Za-z0-9._:~-]+)*$`。非法 factory → `AGENT_INPUT_INVALID` / `invalid_shape` / `/input`。

`INTENT_*` / `BUDGET_INVALID` / `POLICY_ESCALATION_DENIED` / `RESOLUTION_AMBIGUOUS` / `SESSION_REF_STALE` / `RUN_REF_STALE` **不发射**。

| code | category | reasonCode |
|---|---|---|
| `AGENT_INPUT_INVALID` | `validation` | `unknown_key` `missing_field` `invalid_shape` `invalid_value` `duplicate_ref` `invalid_ref` |
| `OVERRIDE_NOT_ALLOWED` | `policy` | `override_not_allowed` |
| `MODE_TRANSITION_REQUIRED` | `policy` | `mode_transition_required` |

全部 `retryable=false`、`recovery="none"`。`capability` 仅 policy 两码必填，闭集 `model\|mode\|skill\|tool\|mcp\|context-source\|memory\|budget`。`ref*` 仅 `duplicate_ref` 与列表越集的 `override_not_allowed`。`invalid_ref` 不带 ref*。`limit` 仅 `invalid_value` 触犯数字/长度/数组界。

## 5. Contract

以 `contract.md` §1.4 / CTR-ITEM-07-009 为唯一类型源。本页不复制第二份接口。

**Surface：** internal `agent-continue-merge-v1`；不进 package public。

**版本：** schema `1` / fixture `item-07-continue-overrides/1`。把 persist / ITEM-09 未消费检查 / `operationRef` 放进本函数均须 Contract review。

## 6. 行为与边界

- 无 Clock/Store/CAS/lease。失败无 partial。同 envelope 重跑 byte-equivalent；并发两次不共享 alias。
- error / JSON 无 prompt 正文、path、secret、Admin cause。
- N/A：崩溃恢复、幂等 ledger、回滚（无 durable 写）。安全边界 = fail closed + 正文不进 error。

## 7. 验收

`continue-overrides.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-003",contractVersion:1,cases:[...]}`。每行 `{id,operation:"merge-continue",input,expected}`。merged 行冻结四 list + `effectiveMode` + `remainingBudgetCeiling` 及适用 optional。rejected 行冻结 `status,code,reasonCode,field` 及适用 `capability` / `ref*`。标 `test-local` 的 id **不进 JSON**。

```text
SKILL_A/B、TOOL_A/B、BUDGET_8/BUDGET_1、MODEL_A 同 003
TRANSITION = {kind:"mode-transition-receipt",id:"mode.transition.example",revision:1}
CEILING_AB = {skillRefs:[SKILL_A,SKILL_B], toolRefs:[TOOL_A,TOOL_B], mcpServerRefs:[], contextSourceRefs:[], mode:"plan"}
CEILING_A  = {…CEILING_AB, skillRefs:[SKILL_A]}
REMAINING  = BUDGET_8
CMD = 001 最小 Continue（session/run/revision/key + continuation.kind="user-input"；无 overrides）
ENV(command=CMD, ceiling=CEILING_AB, remainingBudget=REMAINING)
```

| id | 区分 | expected |
|---|---|---|
| `continue-min` | 无 overrides | merged；lists=ceiling；mode `plan`；budget=REMAINING；无 model/memory/transition |
| `skill-narrow` | overrides.skillRefs `[SKILL_A]` | `effectiveSkillRefs=[A]` |
| `skill-expand` | ceiling=`CEILING_A`；skillRefs `[SKILL_B]` | `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/skillRefs/0` / `capability:"skill"` / SKILL_B ref* |
| `tool-allow` | toolAllowlist `[TOOL_A]` | `effectiveToolRefs=[A]` |
| `model-unprovable` | overrides.modelResolution exact MODEL_A；ceiling 无 allowed 键 | `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/modelResolution` / `capability:"model"` |
| `memory-unprovable` | overrides.memory `{schemaVersion:1,inject:true}`；ceiling 无 memory | `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/memory` / `capability:"memory"` |
| `budget-ok` | budgetCeiling=`BUDGET_1` | remaining=`BUDGET_1` |
| `budget-up` | budgetCeiling.maxIterations `16`（其余同 REMAINING） | `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/budgetCeiling/maxIterations` / `capability:"budget"` |
| `plan-to-build-deny` | mode `build`，无 transition ref | `MODE_TRANSITION_REQUIRED` / `/input/command/overrides/modeTransitionReceiptRef` / `capability:"mode"` |
| `plan-to-build-ok` | mode `build` + `modeTransitionReceiptRef:TRANSITION` | merged；`effectiveMode:"build"`；输出同一 TRANSITION |
| `mode-illegal` | mode `ask` | `OVERRIDE_NOT_ALLOWED` / `/input/command/overrides/mode` / `capability:"mode"` |
| `prompt-not-in-error` | skill-expand + continuation.prompt.text `SECRET` | JSON(error) 无 token |

test-local：replay 两次 byte-equivalent 无 alias；concurrent 两次；hostile getter=0；revoked Proxy rejected；空 `overrides:{}` ≡ 无键；多余 toolDenylist 忽略；`wall` 不读 prompt 决定成功。

`cwd` 仓库根，`CI=1` `NO_COLOR=1`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolution-continue.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolution-merge.test.ts","packages/sdk/test/item-07/p0/start-input.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/agent/application/resolution-continue.ts","packages/sdk/test/item-07/p0/resolution-continue.test.ts"]
```

## 8. DoD

设计：ITEM-09 只作 ref 存在性；无 persist / `operationRef` / fingerprint；review Blocker/P1=0。  
执行：三文件；focused 全绿；001/003 回归；无 skip/todo。
