# WO-ITEM-15-001-D Hook failure-policy domain（timeout|throw 表，无 bus / outcome）

> 本页是 ACT-ITEM-15-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-15-018、以及 CTR-ITEM-15-004 / BEH-ITEM-15-014 的 failure 表。不得从 001 整页 bus、001-A outcome、001-B order 或 001-C 重入补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-D` / `CTR-ITEM-15-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | 纯 Domain `classifyHookFailurePolicyV1`：闭集 `{ eventType, failureKind }`。**不覆盖** bus、outcome、block/rewrite、fingerprint |
| 已完成前置 | `WO-ITEM-15-001-A` / `001-B` / `001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` failure 表投影；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-15-004 / BEH-014 timeout\|throw 表 | **closed**（本页收窄到已有码） |
| `02` 001 整页 HookBus / registry | **out of scope** |
| `03` 001-A outcome / block / rewrite | **out of scope** |
| `04` 10-002 / 08-004 / 15-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-C 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bus / outcome / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未登记 event/policy 一律 `HOOK_EVENT_UNSUPPORTED`，不发明 `HOOK_FAILURE_POLICY_INVALID`。

## 1. 功能与目标

给 Hook handler 失败一条同步 Domain 分类：closed `{ eventType, failureKind }` → 冻结表投影或稳定错误。不跑 bus，不写 receipt，不读 Date。

合同 / BEH 已写死：

- P0 `eventType ∈ PreToolUse | PostToolUse | PostToolUseFailure | SessionStart | SessionEnd | Stop | StopFailure`
- `failureKind ∈ timeout | throw`（CTR-ITEM-15-004 已写 `timeout/throw`）
- PreToolUse / SessionStart：fail closed，目标新工作=0，chain 停止
- PostToolUse / PostToolUseFailure / SessionEnd / Stop / StopFailure：独立 failed receipt，原事实保留，chain 继续
- 未登记 event / policy → `HOOK_EVENT_UNSUPPORTED`（BEH-ITEM-15-014）
- 本切片不发明 `HOOK_FAILURE_POLICY_INVALID`，不发明输入/输出 policy 枚举名

`timeout` 与 `throw` 对同一 P0 event 投影相同；二者都要能 decode，不是第三套 outcome。

extra-key / 缺字段 / 禁止键 `path` / `fingerprint` / `callback` / `execute` / `grant` / `deliveryKey` → `HOOK_OUTPUT_INVALID`。

P1 或未知 `eventType`、未知 `failureKind` → `HOOK_EVENT_UNSUPPORTED`。

成功 `{ status:"ok", value:{ failClosed, independentFailedReceipt, stopChain } }`，递归 freeze。这三个布尔只投影表列，不是新 type literal。

- PreToolUse / SessionStart → `{ failClosed:true, independentFailedReceipt:false, stopChain:true }`
- 其余五类 P0 → `{ failClosed:false, independentFailedReceipt:true, stopChain:false }`

### 1.1 非目标

bus；001-A continue/block/rewrite；001-B order；001-C reentrancy；P1 event 行；fingerprint；改 08/10/14 产品文件；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-15-004：pre timeout/throw 默认 fail-closed；post/failure 只记独立 receipt。BEH-ITEM-15-014：未登记 event/policy 一律 `HOOK_EVENT_UNSUPPORTED`。001-A 只拥有 outcome kind。本刀只投影 handler failure 列。

## 3. 架构位置与调用链

```text
classifyHookFailurePolicyV1({ eventType, failureKind })
→ decode 闭集
→ P0 × timeout|throw
→ frozen 表投影 或 HOOK_EVENT_UNSUPPORTED / HOOK_OUTPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import hook-outcome / hook-order / hook-reentrancy。

### 3.1 只读 accepted source

CTR-ITEM-15-004；BEH-ITEM-15-014；001-A 的 P0 七类。禁止发明 `HOOK_FAILURE_POLICY_INVALID`。禁止占用 `FX-ITEM-15-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-D.md
packages/sdk/src/hooks/domain/hook-failure-policy.ts
packages/sdk/test/fixtures/item-15/hook-failure-policy.v1.json
packages/sdk/test/item-15/p0/hook-failure-policy.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A/B/C 产品文件。

root 闭集：`eventType`、`failureKind`。

## 5. Contract

### CTR-ITEM-15-018

**Surface：** `packages/sdk/src/hooks/domain/hook-failure-policy.ts#classifyHookFailurePolicyV1`。无 public export。

**输入 / 输出：** closed `{ eventType, failureKind }` → frozen `{ failClosed, independentFailedReceipt, stopChain }` 或 `{ status:"error", code }`。

**稳定错误：** `HOOK_EVENT_UNSUPPORTED`、`HOOK_OUTPUT_INVALID`。本切片不发 `HOOK_FAILURE_POLICY_INVALID` / `HOOK_BLOCKED`。

**Mock / 消费方：** focused `FX-ITEM-15-014`。后继 001 bus。Memory ≠ Host。

**版本：** `1`。把 bus / outcome / 001 整页放进本切片，或把 15-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、bus。无 `Date`。不写 receipt。

## 7. 验收

`hook-failure-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-014",contractVersion:1,cases:[...]}`。至少：PreToolUse timeout fail-closed、PostToolUse throw 独立 receipt、未知 event、未知 failureKind、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-failure-policy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-reentrancy.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-failure-policy.ts packages/sdk/test/fixtures/item-15/hook-failure-policy.v1.json packages/sdk/test/item-15/p0/hook-failure-policy.test.ts
```

DoD：仅本切片；bus/outcome=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bus / fingerprint / P1 表行，或把 15-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
