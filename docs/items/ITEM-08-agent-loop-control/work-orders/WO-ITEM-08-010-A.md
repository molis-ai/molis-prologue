# WO-ITEM-08-010-A Verification domain（on/off，无 loop / detached Run）

> 本页是 ACT-ITEM-08-010 的 **010-A** 唯一开工入口。实现者只读本页、CTR-ITEM-08-015、以及 CTR-ITEM-08-008 / BEH-015/016 的 on/off 结果表。不得从 004 loop、010 整页 verifier Host 或 detached reviewer 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-010` 切片 `08-010-A` / `CTR-ITEM-08-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `transitionVerificationV1`：mode on/off 与 pass/fail/skip/repair/budget。**不覆盖** loop、Host verifier、detached Run |
| 已完成前置 | `WO-ITEM-08-001` / `006-A` `done/accepted`（Run 身份不变；budgetReservable 已是 001 fact） |
| 直接后继 | [`WO-ITEM-08-010-B`](./WO-ITEM-08-010-B.md) 已 `done`。010 整页 / 004 仍 blocked。不得把 08-004 / 08-010 整页 / 10-002 标 ready |
| 迁移分类 | `全新实现` 状态 reducer；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-08-008 / BEH-015/016 | **closed**（本页收窄） |
| `02` 004 loop / Model dispatch | **out of scope** |
| `03` Host verifier / evidence persist | **out of scope** |
| `04` detached reviewer Run | **out of scope** |

**最终验收：`ACCEPT`。** focused 11/11；001 回归 50/50；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。004 / 010 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 loop / Host verifier / detached Run。不得把 010 / 004 整页标 ready。`off` 精确 `skipped`，不伪造 `passed`。

## 1. 功能与目标

给脚本 verification 一条同步 Domain 转移：closed `{ record, command, facts }` → 下一 record 或稳定错误。Run identity 不在本页出现。

- `begin-verify` + `mode=off` + `record=null` → `{ mode:"off", state:"skipped", revision:1 }`
- `begin-verify` + `mode=on` + `record=null` → `{ mode:"on", state:"verifying", revision:1 }`
- `mark-pass`：`verifying` → `passed`
- `mark-fail`：`verifying` + `facts.budgetReservable===true` → `repair-available`；否则 `failed`
- `exhaust-budget`：`verifying` → `budget-exhausted`
- 终态（`passed|skipped|failed|repair-available|budget-exhausted`）再转移 → `VERIFICATION_INVALID_TRANSITION`
- 非 null 上 `begin-verify`，或 null 上非 begin → `VERIFICATION_INVALID_TRANSITION`

`off` 精确跳过，不伪造 `passed`。

### 1.1 非目标

004 loop；Host verifier；evidence persist；改 001/006-A 产品文件；public facade；detached Run。

## 2. 必要背景与系统边界

CTR-ITEM-08-008：terminal success 前可跑冻结 verifier；off 跳过；fail 且预算足才给同 Run repair continuation。本刀只收状态，不跑 verifier。

## 3. 架构位置与调用链

```text
transitionVerificationV1({ record, command, facts })
→ decode closed record / command / facts
→ begin | pass | fail | exhaust
→ frozen { record } 或稳定错误
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

CTR-ITEM-08-008；BEH-015/016。001 `budgetReservable` 只作脚本 fact。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010-A.md
packages/sdk/src/agent/domain/verification.ts
packages/sdk/test/fixtures/item-08/verification.v1.json
packages/sdk/test/item-08/p0/verification.test.ts
```

禁止改 001/006-A 产品文件、004/010 整页页首。

record 闭集（非 null）：`schemaVersion=1`、`mode`（`on|off`）、`state`（`verifying|passed|skipped|failed|repair-available|budget-exhausted`）、`revision`（≥1 整数，禁 `-0`）。

command：

- `{ kind:"begin-verify", mode:"on"|"off" }`
- `{ kind:"mark-pass"|"mark-fail"|"exhaust-budget" }`

facts 闭集：仅 `mark-fail` 必带 `{ budgetReservable:boolean }`；其它命令 facts 必须是 `{}`。

root 闭集：`record`、`command`、`facts`。`record` 可为 `null`（仅 begin-verify）。

extra-key / 缺字段 / 非法 kind/mode → `VERIFICATION_INPUT_INVALID`。非法边 → `VERIFICATION_INVALID_TRANSITION`。revision 溢出 → `VERIFICATION_INPUT_INVALID`。

输出 record 递归 freeze。成功 `{ status:"ok", value:{ record } }`。

## 5. Contract

### CTR-ITEM-08-015

**Surface：** `packages/sdk/src/agent/domain/verification.ts#transitionVerificationV1`。无 public export。

**输入 / 输出：** closed `{ record, command, facts }` → frozen next record 或 `{ status:"error", code }`。

**稳定错误：** `VERIFICATION_INPUT_INVALID`、`VERIFICATION_INVALID_TRANSITION`。本切片不发 `REFINEMENT_STRATEGY_UNAVAILABLE`（strategy 归 010 整页）。

**Mock / 消费方：** focused `FX-ITEM-08-013`。后继 010 verifier。Memory ≠ Host。

**版本：** `1`。把 loop/Host/010 整页放进本切片，或把 010/004 整页标 ready，均须 review。

## 6. 行为与边界

每命令结果唯一。N/A：Store、Host、loop、detached Run。无 `Date`。

## 7. 验收

`verification.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-013",contractVersion:1,cases:[...]}`。至少：off→skipped、on→verifying、verifying→passed、fail+reservable→repair-available、fail 无预算→failed、exhaust-budget、终态再 pass 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/verification.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-transitions.test.ts
git diff --check -- packages/sdk/src/agent/domain/verification.ts packages/sdk/test/fixtures/item-08/verification.v1.json packages/sdk/test/item-08/p0/verification.test.ts
```

DoD：仅本切片；loop/Host/detached=0；004/010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 loop、Host verifier 或把 010/004 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 004/010 整页页首。
