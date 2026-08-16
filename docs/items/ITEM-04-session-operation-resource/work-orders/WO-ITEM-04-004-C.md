# WO-ITEM-04-004-C ProductFunction begin-intent domain（§3.3 begin 闭集，无 CAS）

> 本页是 ACT-ITEM-04-004 的 **004-C** 唯一开工入口。实现者只读本页、CTR-ITEM-04-024、以及 05-007 §3.3 已写死的 `begin` 输入。不得从 Port、CAS、Clock 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-C` / `CTR-ITEM-04-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `compileProductFunctionPreparationBeginIntentV1`：闭集 `{ sessionRef, operationId, attemptId, commandFingerprint, inputValueFingerprint, operationTotalMs, idempotencyKey }`。**不覆盖** CAS、Clock、Port、007 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `004-B` / `003-D` / `02-017` `done/accepted`。本刀不改 `operation-service.ts` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 02-011 / 12-009 标 ready |
| 迁移分类 | `全新实现` 已写死 begin 闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 05-007 §3.3 `begin` 闭集 | **closed**（本页按已写死字段/字面收口） |
| `02` CAS / Clock / Port | **out of scope** |
| `03` 05-007 / 04-011 / 02-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；003-D 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得实现 CAS / Clock / Port。不得把 007 / 011 整页标 ready。非法只发 `OPERATION_INVALID`。源码不得出现 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 ProductFunction `begin` 一条同步 Domain 意图编译：closed 七键 → 冻结意图或稳定错误。

05-007 §3.3 已写死：

- `schemaVersion` 字面 `1`、`kind` 字面 `product_function`（不是输入键）
- `sessionRef` 只经 `canonicalExactRefBytes(...,"session")`；throw 映射为本页码，源码不得出现 `ADMIN_INPUT_INVALID`
- `operationId` / `attemptId` / `idempotencyKey` 服从 007 derived-key：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`
- `commandFingerprint` / `inputValueFingerprint` 已是 `sha256:` + 64 lowercase hex
- `operationTotalMs` 为整数 `1..900000`，拒绝 `-0`；先调 `canonicalSafeIntegerDecimalBytes`，`undefined` 或越界 → `OPERATION_INVALID`

extra-key / 缺字段 / 非法 ref / 非法 digest / 禁止键 `functionRef` / `callback` / `execute` / `fingerprint` / `binding` / `kind` → `OPERATION_INVALID`。

成功输出冻结 `{ schemaVersion:1, kind:"product_function", sessionRef, operationId, attemptId, commandFingerprint, inputValueFingerprint, operationTotalMs, idempotencyKey }`。

### 1.1 非目标

CAS / Clock sample / Port；003 转移表；007 整页。

## 2. 必要背景与系统边界

05-007 整页仍 blocked。`begin` 闭集只依赖已验收 ExactRef/integer 与已写死 bounds，是 004 最近可解切片。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
compileProductFunctionPreparationBeginIntentV1(...)
→ closed decode
→ ExactRef + 整数闸
→ 字面 schema/kind
→ frozen intent 或 OPERATION_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `operation-service.ts` / application / Host。

### 3.1 只读 accepted source

05-007 §3.3；`canonicalExactRefBytes`；`canonicalSafeIntegerDecimalBytes`；`OPERATION_INVALID`。禁止占用 `FX-ITEM-04-001`～`033`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-C.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/domain/preparation-begin-intent.ts
packages/sdk/test/fixtures/item-04/preparation-begin-intent.v1.json
packages/sdk/test/item-04/preparation-begin-intent.test.ts
```

禁止改 007 / 011 整页页首；禁止改 `operation-service.ts`。

## 5. Contract

### CTR-ITEM-04-024

**Surface：** `packages/sdk/src/session/domain/preparation-begin-intent.ts#compileProductFunctionPreparationBeginIntentV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen begin intent 或 `{ status:"error", code }`。

**稳定错误：** `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-034`。后继 Preparation Port。

**版本：** `1`。CAS / Port / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host。无 `Date`。不读 Clock。

## 7. 验收

`preparation-begin-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-034",contractVersion:1,cases:[...]}`。至少：一组合法、非法 `operationTotalMs`、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-intent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-stage-edge.test.ts
git diff --check -- packages/sdk/src/session/domain/preparation-begin-intent.ts packages/sdk/test/fixtures/item-04/preparation-begin-intent.v1.json packages/sdk/test/item-04/preparation-begin-intent.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 CAS / Clock，或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
