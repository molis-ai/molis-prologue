# WO-ITEM-08-010 技术任务书

> 本页是 ACT-ITEM-08-010 **父页**剩余 scripted verifier compose 的唯一开工入口。**不得**新建 `010-D`。实现者只读本页 §0.7、CTR-ITEM-08-029、已验收 010-A/B/C、002 codec、001 Turn 身份。不得把 12-005 / 04-011 / 03-010 / 13-005 / 16-001 整页标 ready。不得 Host verifier。不得 evidence persist。不得 14 真实 dispatch。不得占用 `FX-ITEM-08-002`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-08` / `ACT-ITEM-08-010` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

010-A/B/C 已交付 Domain on/off、persist、get。010-B **不读 Run state**，资格只确认 Run 行存在，`budgetReservable` 靠 caller facts。本页 leftover 剩余唯一产品已交付 **Application `verifyAgentAtBoundaryV1`**：读 002 同行确认 active Turn → duck-type `verifier.verify` → 必须调用 shipped `persistAgentVerificationV1` begin 再 settle。Host verifier / evidence / public facade / detached Run **out of scope**。

独立切片 [`WO-ITEM-08-010-A`](./WO-ITEM-08-010-A.md) / [`WO-ITEM-08-010-B`](./WO-ITEM-08-010-B.md) / [`WO-ITEM-08-010-C`](./WO-ITEM-08-010-C.md) 保持 `done/accepted`。禁止 `010-D`。08-004 不得借本页标完整 loop ready。

## leftover（010 剩余唯一产品，已交付）

**已关闭：** 010-A reducer；010-B persist；010-C get。

**本轮明确不另冻：**

- **Host verifier / OS / crate command**：out of scope。duck-type 只证明 JS `verify` 闭集。
- **evidence persist / candidate ResultResource**：out of scope。
- **public `runtime.agent.verify` / detached reviewer Run**：out of scope。
- **FX-ITEM-08-006 整表**：refinement crash/repair 全表仍绑 Host / 09 Goal。不得占用该 ID。
- **010-D 字母页**：禁止。

### 0.7 剩余产品（本页 `ready/ready` 唯一 allowlist）

```text
verifyAgentAtBoundaryV1({ store, owner, runRef, verifier, idempotencyKey })
→ get AGENT_RUN_STORE_CODEC
→ 缺 Run / 无 activeTurn → TURN_NOT_ACTIVE persist=0
→ verifier.verify({ runRef, turnRef }) duck-type
→ kind=skip    → persist begin-verify mode=off
→ kind=pass    → persist begin-verify mode=on → mark-pass
→ kind=fail    → persist begin-verify mode=on → mark-fail facts.budgetReservable
→ kind=exhaust → persist begin-verify mode=on → exhaust-budget
```

`verifier.verify` 结果闭集：

- `{ kind:"pass"|"skip"|"exhaust" }`
- `{ kind:"fail", budgetReservable:boolean }`

`verify` 入参闭集 `{ runRef, turnRef }`。`turnRef` kind=`agent-turn`。先调 `verify` 再 persist；`verify` 抛错或非法 shape → `VERIFICATION_INPUT_INVALID` 且 persist=0。begin key=`${idempotencyKey}:begin-verify`；settle key=`${idempotencyKey}:mark`。必须调用 shipped persist，不得复制 CAS。extra `origin`/`path`/`fetch`/`hunk`/`message`/`text`/`prompt`/`execute` 非法。architecture：application 只 import 同域 domain/application/ports/kernel。

**CTR-ITEM-08-029。** fixture `FX-ITEM-08-027`。不得占用 `FX-ITEM-08-002` / `FX-ITEM-08-006`。

允许修改：

```text
packages/sdk/src/agent/application/verify-agent-boundary.ts
packages/sdk/test/fixtures/item-08/verify-agent-boundary.v1.json
packages/sdk/test/item-08/p0/verify-agent-boundary.test.ts
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-010.md
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
```

禁止改 010-A/B/C 产品文件、001 lifecycle、public facade、006 ledger。不得新建 `010-D`。

## 1. 功能与目标

Implement the default same-Run verification phase and its bounded repair continuation without a detached reviewer.

> 候选描述。本 leftover 只冻 duck-type verifier 再 persist 半边。Host verifier 仍 out of scope。

## 2. 必要背景与系统边界

010-B persist 故意不读 Run state。本页补那条边界：active Turn 来自 durable Run；scripted `verify` 结果再交给 shipped persist。不是 Host execute，不是 evidence，不是 public facade。

## 3. 架构位置与调用链

见 §0.7。

## 4. 技术逻辑

见 §0.7。测试必须调用 shipped `persistAgentVerificationV1`。010-A/B/C 回归绿。`off` 精确 `skipped`，不伪造 `passed`。fail 且 `budgetReservable===true` → `repair-available`；否则 `failed`。

## 5. Contract

本 leftover 冻结 CTR-ITEM-08-029。Host verifier / evidence / public 不得由执行者补猜。

## 6. 行为与边界

覆盖：skip persist `skipped`；pass persist `passed`；fail+budget 真 → `repair-available`；prepared persist=0；extra origin persist=0。N/A：secret。无 `Date`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/verify-agent-boundary.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/verification.test.ts packages/sdk/test/item-08/p0/verification-ledger.test.ts packages/sdk/test/item-08/p0/get-verification.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/application/verify-agent-boundary.ts packages/sdk/test/item-08/p0/verify-agent-boundary.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：duck-type `verify` 再 persist；prepared persist=0；无 `010-D`；无 `FX-ITEM-08-002`。

## 8. 失败与恢复

- 越出 §0.7 的 Host verifier / evidence / `010-D` 属于越界。
- 不得借本页把 12-005 / 04-011 / 03-010 / 13-005 标 ready。

## 9. 开工顺序

1. 只实现 §0.7 allowlist。
2. focused `FX-ITEM-08-027` + 010-A/B/C 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `010-D`。
