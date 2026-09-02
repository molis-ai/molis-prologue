# WO-ITEM-08-004-A next-turn observation 信封 Domain 编译

> 本页是 ACT-ITEM-08-004 的 **004-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-022、已验收 001 / 003，以及 14-003-B 状态词表与 14-004-C「按 logicalIndex 提交」规则（只抄词，不 import 14 产品）。这是一份可独立观察的组合切片：闭集 calls + observations → 冻结 next-turn 信封。**不得把 08-004 / 03-012 / 14-004 / 10-002 / 12-005 整页标 ready。** 不得调 Host，不得发网，不得开放写/命令 Tool dispatch，不得写 `agent-loop.ts` / model-caller / tool-broker / pending-owner，不得领取 02-016/018 §4.3，不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-004` 切片 `08-004-A` / `CTR-ITEM-08-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compileNextTurnObservationEnvelopeV1`：observation→next-turn 信封。**不覆盖** model→broker、loop Application、wait-input/terminal、Host/broker execute |
| 已完成前置 | `WO-ITEM-08-001` / `003` `done/accepted`。`WO-ITEM-14-003-B` / `004-C` `done/accepted`（词表 / 提交序规则；本刀不改、不 import 其产品文件） |
| 直接后继 | 08-004 / 03-012 / 14-004 / 10-002 / 12-005 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` 信封编译；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001 observation 缺口 + 003 `observationRefs` + 14-003-B 词表 + 14-004-C 提交序 | **closed**（本页收窄） |
| `02` 03-012 Host execute / 发网 | **out of scope** |
| `03` 14-004 真实 dispatch / 14 observation persist | **out of scope** |
| `04` 10-002 verified hash / 12-005 lease 产品 | **out of scope** |
| `05` 08-004 整页 loop / CTR-006 四向 port | **out of scope** |

本页关闭 08-004 leftover 的 **observation→next-turn 信封 Domain 半边**。001 只收脚本布尔 `observationsCommitted`，并把「Tool calls / observations」明确交给 WO-004。本刀把已结算 call 与 observation ref 收成可观察信封；shape-only ref 不是 persist / execute 权。model→broker、`agent-loop.ts`、CTR-006 整表仍开。

**最终验收：`ACCEPT`。** focused 17/17；001 回归 50/50；allowlist tsc 0；`git diff --check` 0。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。08-004 / 03-012 / 14-004 / 10-002 / 12-005 整页仍 blocked。

## 1. 功能与目标

给「工具已经作为事实结算完毕」一条同步 Domain 编译：闭集 `{ schemaVersion, runRef, turnRef, calls, observations }` → 冻结信封或稳定错误。不调 Host，不调 broker，不写 store，不读 Clock。

白话：下一 Turn 只准读按调用序号排好的 observation ref。对得上就 `continue`；有 unknown call 就 `reconcile`；对不上就拒绝。本刀不跑模型，不发工具。

规则：

- `schemaVersion=1`
- `runRef`：`copyExactRefForAgent(..., "agent-run")`；失败 `LOOP_PROTOCOL_VIOLATION`
- `turnRef`：`copyExactRefForAgent(..., "agent-turn")`；失败同上。两枚 ref **不得**互比 revision
- `calls`：非空数组。每条闭集 `{ ref, logicalIndex, state }`
  - `ref`：`ExactRef<"tool-call">`
  - `logicalIndex`：整数、finite、safe、非 `-0`、`≥1`
  - `state` 只抄 14-003-B 执行段：`authorized|dispatching|observing|succeeded|failed|cancelled|reconciliation-required`
- `observations`：数组（可空）。每条闭集 `{ observationRef, callRef, logicalIndex }`
  - `observationRef`：`ExactRef<"tool-observation">`
  - `callRef`：`ExactRef<"tool-call">`
  - `logicalIndex`：同 calls 规则
- 同批 `calls[].ref` 或 `calls[].logicalIndex` 重复 → `TOOL_OBSERVATION_INVALID`
- 同批 `observationRef` / `observations[].callRef` / `observations[].logicalIndex` 重复 → `TOOL_OBSERVATION_INVALID`
- `calls=[]`、非数组、未知 `state` 字面、in-flight（`authorized|dispatching|observing`）→ `LOOP_PROTOCOL_VIOLATION`
- 形状合法且存在 `state=reconciliation-required` → `{ decision:"reconcile", runRef, turnRef }`，**不再**验 bijection
- `succeeded|failed` 必须恰好一条 observation，且 `callRef` 与 `logicalIndex` 都等于该 call
- `cancelled` **不得**带 observation（14-003-B：只从 `dispatching` + `not-dispatched` 取消，未 observe）
- observation 指向不存在的 call，或 index 与 call 不一致 → `TOOL_OBSERVATION_INVALID`
- 全部结算且匹配 → `{ decision:"continue", runRef, turnRef, observationRefs }`；`observationRefs` 只含 succeeded/failed 的 observation，按 `logicalIndex` 升序。全 cancelled 则 `observationRefs=[]`
- extra-key / 禁止键 / 缺字段 → `LOOP_PROTOCOL_VIOLATION`
- 合法输出递归 freeze，与 caller 别名分离
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`new Date`
- **禁止** import `tool/**`、`agent/application/**`、`agent/ports/**`、`host/**`。**禁止**调用 `classifyToolCompletionOrderV1` / `transitionToolCallExecuteV1` / `transitionAgentV1`

### 1.1 非目标

`agent-loop.ts`；`model-caller.ts` / `tool-broker.ts` / `pending-owner.ts`；Host / 发网 / 写或命令 Tool dispatch；14-004 scheduler 产品；14 observation 正文 / persist；001 lifecycle 孪生 classify；CTR-006 `wait-input|terminal`、`MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED`；`FX-ITEM-08-002`；08-004 整页 ready。

## 2. 必要背景与系统边界

001 表把 Tool calls / observations 交给 WO-004；003 的 `committed-observations` 只认布尔 `observationsCommitted` 加裸 `observationRefs`。BEH-002：observations 按 call index 提交，下一 Turn 只读 refs。BEH-003：call/observation mismatch 外部 dispatch=0。14-003-B 已冻单 call 执行态；14-004-C 已冻同 turn `commitRefs` 按 `logicalIndex` 升序。本刀做 **集合级** 信封，不夺取 14 persist，不重跑 001 状态表。

Domain 只许 kernel 或同域 `agent/domain/**`。必须用 001 已导出的 `copyExactRefForAgent` / `readClosedDataObject` / `freezeDeep`。Admin 错误收成 `LOOP_PROTOCOL_VIOLATION`。

## 3. 架构位置与调用链

```text
compileNextTurnObservationEnvelopeV1(闭集 5 键)
→ decode + ExactRef
→ in-flight / 空 calls → LOOP_PROTOCOL_VIOLATION
→ 任一 reconciliation-required → { decision:"reconcile", runRef, turnRef }
→ bijection + cancelled/succeeded 规则
→ { decision:"continue", runRef, turnRef, observationRefs }
```

无 I/O、无 Promise、无 `Date`。未来 loop / continue-pending 才能把信封当 `observationsCommitted=true` 的输入；本页 invoke=0。

错误优先级：decode/形状/禁止键/空 calls/in-flight → `LOOP_PROTOCOL_VIOLATION`；其后若有 unknown call → `reconcile`；再后 mismatch → `TOOL_OBSERVATION_INVALID`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-004.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-004-A.md
packages/sdk/src/agent/domain/next-turn-observations.ts
packages/sdk/test/fixtures/item-08/next-turn-observations.v1.json
packages/sdk/test/item-08/p0/next-turn-observations.test.ts
```

禁止改 001/002/003/005～010 产品、`lifecycle.ts`、14 产品、`agent-loop.ts`、ports、public、ITEM-13、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。fixture `FX-ITEM-08-020`。禁止占用 `FX-ITEM-08-001`～`019` 与预留 `FX-ITEM-08-002` / `004`。

闭集读取与 007-A 同类：`Object.prototype`、exact own enumerable data、descriptor-safe。`calls` / `observations` 必须是真数组。

禁止键（任一层 own key）：`path`、`url`、`cwd`、`argv`、`callback`、`execute`、`dispatch`、`fence`、`grant`、`hash`、`fingerprint`、`text`、`body`、`message`、`prompt`、`pending`、`wait-input`、`terminal`、`model`、`host`、`fetch`。

幂等：纯函数，同一输入结果唯一。无 store key。N/A：CAS / lastCommand。

## 5. Contract

### CTR-ITEM-08-022

**Surface：** `packages/sdk/src/agent/domain/next-turn-observations.ts#compileNextTurnObservationEnvelopeV1`。无 public export。不实现 Loop driver port / `agent-loop.ts`。

**输入 / 输出：** 闭集 5 键 → `{ status:"ok", value }` 或 `{ status:"error", code }`。`value` 为

```ts
| { schemaVersion:1; decision:"continue"; runRef: ExactRef<"agent-run">; turnRef: ExactRef<"agent-turn">; observationRefs: readonly ExactRef<"tool-observation">[] }
| { schemaVersion:1; decision:"reconcile"; runRef: ExactRef<"agent-run">; turnRef: ExactRef<"agent-turn"> }
```

**稳定错误：** `LOOP_PROTOCOL_VIOLATION`、`TOOL_OBSERVATION_INVALID`。本切片不发 `MAX_ITERATIONS_REACHED`、`MODEL_CALL_FAILED`、`OBSERVATION_NOT_COMMITTED`、`CONTINUE_INPUT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-08-020`。001 回归。Memory ≠ Host。broker/Host 调用次数必须为 0。

**版本：** `1`。把 loop Application、model/broker execute、wait-input/terminal、004 整页放进本切片，或把 08-004 / 03-012 / 14-004 / 10-002 / 12-005 整页标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、Pending、budget。无 `Date`。不 dispatch。不 persist observation。shape-only ref 不能授权后续 I/O。并发 / 崩溃 / 回滚 N/A：纯函数。安全：禁止键挡住 path/execute/dispatch/host。

本切片覆盖 BEH-002/003 的 **observation 提交序 + mismatch** Domain 半边，不证明 Provider dispatch=1 或 broker 真实执行。

## 7. 验收

`next-turn-observations.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-020",contractVersion:1,cases:[...]}`。至少：单 succeeded + 匹配 observation → continue 一枚 ref；两 call 的 observation 倒序仍按 logicalIndex 出 ref；succeeded 缺 observation 非法；cancelled 带 observation 非法；多余 observation 非法；observation.logicalIndex 与 call 不一致非法；`reconciliation-required` → reconcile 且无 `observationRefs`；unknown 同时 mismatch 仍 reconcile（不发 `TOOL_OBSERVATION_INVALID`）；`dispatching` → `LOOP_PROTOCOL_VIOLATION`；空 calls 非法；`path` extra-key 非法；全 cancelled + 空 observations → continue 且 `observationRefs=[]`。组合：001 `run-transitions` 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/next-turn-observations.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/domain/next-turn-observations.ts packages/sdk/test/item-08/p0/next-turn-observations.test.ts
git diff --check -- packages/sdk/src/agent/domain/next-turn-observations.ts packages/sdk/test/fixtures/item-08/next-turn-observations.v1.json packages/sdk/test/item-08/p0/next-turn-observations.test.ts
```

DoD：仅本切片；Host/broker/dispatch/发网=0；不改 001 产品；08-004 / 03-012 / 14-004 / 10-002 / 12-005 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 Host/broker execute、发网、开放写/命令 Tool、领取 02-016/018、把 08-004 / 03-012 / 14-004 / 10-002 / 12-005 整页标 ready、或把 shape-only ref 当执行权时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004 整页页首。
