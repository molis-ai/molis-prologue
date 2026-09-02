# WO-ITEM-14-003-B ToolCall execute domain（状态转移，无 Host / fence persist）

> 本页是 ACT-ITEM-14-003 的 **003-B** 唯一开工入口。实现者只读本页、CTR-ITEM-14-018、以及 CTR-ITEM-14-003 / BEH-003/005 的 execute 段。不得从 003-A broker、10-002 fence persist 或 13 Host 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-003` 切片 `14-003-B` / `CTR-ITEM-14-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `transitionToolCallExecuteV1`：`authorized` 之后的 dispatch/observe/settle/unknown。**不覆盖** Host execute、fence persist、observation 正文 |
| 已完成前置 | `WO-ITEM-14-003`（003-A）`done/accepted`。`proposeToolCallTransition` 只到 authorized/cancel/fail |
| 直接后继 | 003 剩余 Host execute / public 仍 blocked。不得把 14-003 余页 / 10-002 / 13-004 / 08-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` 状态 reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A authorized handle | **closed** |
| `02` Host attachment.execute / 13 command | **out of scope** |
| `03` 10-002 Effect identity / fence persist | **out of scope** |
| `04` observation / ResultResource persist | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；007-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。003-A 产品文件未改。

**已完成。** 不得实现 Host execute / fence persist。不得把 10-002 / 13-004 / 08-004 标 ready。`dispatching` 上 `settle succeeded` 非法。

## 1. 功能与目标

给已 authorized 的 ToolCall 一条同步 Domain 转移：closed `{ record, command, facts }` → 下一 record 或稳定错误。不调 Host，不写 Effect。

- `begin-dispatch`：`authorized` + `externalOutcome=none` → `dispatching`
- `begin-observe`：`dispatching` + `known-in-flight` → `observing`
- `settle` + `succeeded|failed`：仅 `observing` + `none` → 对应终态
- `settle` + `cancelled|failed`：仅 `dispatching` + `not-dispatched` → 对应终态（dispatch=0）
- `mark-unknown`：`dispatching|observing` + `unknown` → `reconciliation-required`
- 终态（`succeeded|failed|cancelled|reconciliation-required`）再转 → `TOOL_CALL_INVALID_TRANSITION`
- `dispatching` 上 `settle succeeded` 非法（必须先 observe，或 unknown）

### 1.1 非目标

改 `tool-call.ts` / `tool-broker.ts`；Host execute；fence persist；observation 正文；007-A placement；004 scheduler；public facade。

## 2. 必要背景与系统边界

003-A 已把 handle 停在 `authorized`。CTR-ITEM-14-003 的后半段是 fence 后 dispatch → observe → outcome。BEH-003/005：未 dispatch 可 failed/cancelled；dispatch 后无 receipt → reconcile，自动 replay=0。

## 3. 架构位置与调用链

```text
transitionToolCallExecuteV1({ record, command, facts })
→ decode closed record / command / facts
→ begin-dispatch | begin-observe | settle | mark-unknown
→ frozen { record }
```

无 I/O、无 Promise、无 `Date`。不 import `tool-call.ts`。

### 3.1 只读 accepted source

CTR-ITEM-14-003 状态词表；BEH-ITEM-14-003/005。禁止改 003-A 产品文件。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-003.md
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-003-B.md
packages/sdk/src/tool/domain/tool-call-execute.ts
packages/sdk/test/fixtures/item-14/tool-call-execute.v1.json
packages/sdk/test/item-14/p0/tool-call-execute.test.ts
```

禁止改 001/002/003-A/004-A/006-A/007-A 产品文件。003.md 页首保持 `ready/done`（那是 003-A）。

record 闭集：`schemaVersion=1`、`state`（`authorized|dispatching|observing|succeeded|failed|cancelled|reconciliation-required`）、`revision`（≥1 整数，禁 `-0`）。不含 callRef / path / body。

command：

- `{ kind:"begin-dispatch" }`
- `{ kind:"begin-observe" }`
- `{ kind:"settle", outcome:"succeeded"|"failed"|"cancelled" }`
- `{ kind:"mark-unknown" }`

facts 闭集：`{ externalOutcome }`，`externalOutcome ∈ none|not-dispatched|known-in-flight|unknown`。

root 闭集：`record`、`command`、`facts`。`record` 不得为 null。

extra-key / 缺字段 / 禁止键 `path` / `callback` / `execute` / `fence` / `grant` → `TOOL_CALL_INPUT_INVALID`。非法边 / facts 与命令不匹配 → `TOOL_CALL_INVALID_TRANSITION`。revision 溢出 → `TOOL_CALL_INPUT_INVALID`。

本切片不发 `TOOL_OUTCOME_UNKNOWN` / `TOOL_CONFIRMATION_REQUIRED`。

输出 record 递归 freeze。成功 `{ status:"ok", value:{ record } }`。

## 5. Contract

### CTR-ITEM-14-018

**Surface：** `packages/sdk/src/tool/domain/tool-call-execute.ts#transitionToolCallExecuteV1`。无 public export。

**输入 / 输出：** closed `{ record, command, facts }` → frozen next record 或 `{ status:"error", code }`。

**稳定错误：** `TOOL_CALL_INPUT_INVALID`、`TOOL_CALL_INVALID_TRANSITION`。

**Mock / 消费方：** focused `FX-ITEM-14-012`。后继 003 Host execute。Memory ≠ Host。

**版本：** `1`。把 Host / fence persist / 003 余页放进本切片，或把 10-002 / 13-004 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、Host、Clock、Pending。无 `Date`。不 dispatch。

## 7. 验收

`tool-call-execute.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-14-012",contractVersion:1,cases:[...]}`。至少：authorized→dispatching、dispatching→observing、observing→succeeded、dispatching+not-dispatched→cancelled、mark-unknown、终态再转非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-call-execute.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/output-placement.test.ts
git diff --check -- packages/sdk/src/tool/domain/tool-call-execute.ts packages/sdk/test/fixtures/item-14/tool-call-execute.v1.json packages/sdk/test/item-14/p0/tool-call-execute.test.ts
```

DoD：仅本切片；Host/fence=0；不改 `tool-call.ts`；review Blocker/P1=0。

## 8. 失败与恢复

需要 Host execute、fence persist 或把 10-002 / 13-004 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 003-A 产品文件，不得把 10-002 / 13-004 标 ready。
