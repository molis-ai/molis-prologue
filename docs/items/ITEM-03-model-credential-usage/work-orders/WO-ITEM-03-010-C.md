# WO-ITEM-03-010-C Model-call-timeouts domain（三整数界，无 Clock）

> 本页是 ACT-ITEM-03-010 的 **010-C** 唯一开工入口。实现者只读本页、CTR-ITEM-03-020、以及合同 timeout 三界。不得从 010 整页 dispatch、012 Host 计时或 010-A fingerprints 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-C` / `CTR-ITEM-03-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyModelCallTimeoutsV1`：闭集 `{ connectMs, idleMs, totalMs }`。**不覆盖** Clock、012 Host、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-A` / `010-B` `done/accepted`。本刀不调用它们，也不改 `model-call.ts` |
| 直接后继 | 010 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` timeout 三整数分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` timeout 三界 | **closed**（本页收窄到 `MODEL_INPUT_INVALID`） |
| `02` Host / Clock / JS timer | **out of scope**（012） |
| `03` 010-A fingerprints / 010-B effort | **out of scope** |
| `04` 03-010 / 07-009 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；010-B 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。010 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 Clock / Host / dispatch。不得把 010 整页标 ready。形状 / 越界 / 交叉失败（含 `-0`、`connectMs>totalMs`、`idleMs>totalMs`）只发 `MODEL_INPUT_INVALID`。

## 1. 功能与目标

给 ModelCall `timeouts` 一条同步 Domain 分类：closed `{ connectMs, idleMs, totalMs }` → 冻结三整数或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `connectMs ∈ [100, 120000]`
- `idleMs ∈ [100, 300000]`
- `totalMs ∈ [100, 1800000]`
- `connectMs ≤ totalMs` 且 `idleMs ≤ totalMs`
- 整数规则：`Number.isInteger`、`Number.isSafeInteger`、禁止 `-0`
- 本切片把形状 / 越界 / 交叉失败钉到已有码 `MODEL_INPUT_INVALID`，不发明 `MODEL_TIMEOUT` / `MODEL_LIMIT_EXCEEDED`

extra-key / 缺字段 / 非整数 / 越界 / 交叉失败 / 禁止键 `fingerprint` / `callback` / `execute` / `signal` / `abort` / `Date` / `clock` → `MODEL_INPUT_INVALID`。

成功 `{ status:"ok", value:{ connectMs, idleMs, totalMs } }`，递归 freeze。

数字字面写成 `100` / `120000` / `300000` / `1800000`，不用下划线。

### 1.1 非目标

010 整页 dispatch；012 Host 计时；010-A fingerprints；010-B effort。

## 2. 必要背景与系统边界

CTR Limits 与 010 §4.7 已写死同一套三界。010-A 只收 options；010-B 只收 effort。本刀抽出独立 timeout classify，不改 `model-call.ts`。

ITEM-03 独占 `packages/sdk/src/model/**` 与 `packages/sdk/test/item-03/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyModelCallTimeoutsV1({ connectMs, idleMs, totalMs })
→ decode 闭集三整数
→ 四条合同边界
→ frozen { connectMs, idleMs, totalMs } 或 MODEL_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`、无 `AbortSignal`、无 JS timer。不 import `model-call.ts` / `reasoning-effort.ts` / application / Host。

### 3.1 只读 accepted source

合同 Limits timeout 段；`MODEL_INPUT_INVALID`。禁止发明新码。禁止占用 `FX-ITEM-03-001`～`025`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-C.md
packages/sdk/src/model/domain/timeouts.ts
packages/sdk/test/fixtures/item-03/model-call-timeouts.v1.json
packages/sdk/test/item-03/model-call-timeouts.test.ts
```

禁止改 010 整页页首为 ready；禁止改 `model-call.ts` / 010-B 产品文件。

root 闭集：`connectMs`、`idleMs`、`totalMs`。

## 5. Contract

### CTR-ITEM-03-020

**Surface：** `packages/sdk/src/model/domain/timeouts.ts#classifyModelCallTimeoutsV1`。无 public export。

**输入 / 输出：** closed `{ connectMs, idleMs, totalMs }` → frozen 同形或 `{ status:"error", code }`。

**稳定错误：** `MODEL_INPUT_INVALID`。本切片不发 Host 码，不发 `MODEL_TIMEOUT`。

**Mock / 消费方：** focused `FX-ITEM-03-026`。后继 010 / 012。Memory ≠ Host。

**版本：** `1`。把 Clock / 010 整页放进本切片，或把 010 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 dispatch。

## 7. 验收

`model-call-timeouts.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-026",contractVersion:1,cases:[...]}`。至少：`100/100/100` 合法、`connectMs=120001` 非法、`idleMs>totalMs` 非法、extra-key。`-0` 放 focused test。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-timeouts.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/reasoning-effort.test.ts
git diff --check -- packages/sdk/src/model/domain/timeouts.ts packages/sdk/test/fixtures/item-03/model-call-timeouts.v1.json packages/sdk/test/item-03/model-call-timeouts.test.ts
```

DoD：仅本切片；Clock / Host=0；010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 Clock / Host / dispatch，或把 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 010 整页页首。
