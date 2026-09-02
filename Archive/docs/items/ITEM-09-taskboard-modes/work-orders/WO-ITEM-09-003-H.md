# WO-ITEM-09-003-H Plan ingest planHash 信封 Domain（抽出 003-G / identity 1..256 / 无 digest / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-H** 唯一开工入口。实现者只读本页、CTR-ITEM-09-046、公共类型 `IngestPlanCommand` 的 003-G 七键 + `planHash`、已验收 [`003-G`](./WO-ITEM-09-003-G.md)、已验收 [`002-A`](./WO-ITEM-09-002-A.md) 的 identity 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash }` → **必须抽出** 003-G 七键。**不是** 003-G 再包一层 idempotencyKey。**不是** 独立 `{ planHash }` wrap。**不是** 抽出 003-F。**不是** wrapping 003-G leftover-pin planHash。**不是** leftover 钉 `planHash` digest tag/FRAME。**不是** leftover 钉 `budget`。**不是** persist。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～M / 003-A～G 产品函数体。不得占用 `FX-ITEM-09-001`～`040`。字母是 **`H`**。路径 `WO-ITEM-09-003-H`。不得用 JOIN。不得用 I。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-H` / `CTR-ITEM-09-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 r1 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestHashV1`。**不覆盖** planHash digest tag / budget / persist / wrapping 003-G leftover-pin planHash / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-G` `done/accepted`。本刀必须调用 003-G。不得把 `planHash` 喂给 003-G。**禁止**调用 003-F / 003-E / 003-D / 003-C / 003-B / 002-A / 003-A / 001-A / kernel `validateExactRef` |
| 直接后继 | leftover budget / persist / digest tag 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-G 抽出纪律 + identity leftover（UTF-8 `1..256`，无 NUL / unpaired surrogate）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 003-G 七键 + `planHash` identity leftover | **closed**（本刀 leftover 钉 UTF-8 `1..256`，无 NUL / unpaired surrogate；不算 digest） |
| `02` planHash digest tag / budget / persist | **out of scope** |
| `03` wrapping 003-G leftover-pin planHash / 独立 `{ planHash }` / 缺 planHash 退回 003-G | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-G+planHash 信封 Domain** 半边。不把 003 标 ready。budget / persist / digest tag 仍开。禁止独立 `{ planHash }` wrap。禁止可选缺省退回 003-G（缺 `planHash` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`。禁止 leftover 钉 `planHash` digest tag/FRAME。禁止 leftover 钉 `budget`。禁止 leftover 钉 persist。禁止 leftover 钉 `boardRef`。禁止 wrapping 003-G leftover-pin planHash。禁止 wrapping 002-A leftover-pin planHash。禁止 dual-required。禁止调用 003-F / 003-E / 003-D / 003-C / 003-B / 002-A / 001-A / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

003-G 已收口七键，把 `planHash` 当 extra（FORBIDDEN 含 `planHash`）。公共类型 `IngestPlanCommand.planHash` 已写 `string`；digest tag/FRAME 未钉，本刀 leftover 钉 identity，不算 digest。本刀 leftover 钉该 identity 为 ingest 信封必填键（sequential **一枚 NEW 键**）。`budget` 仍 extra。本刀独立可观察：003-G 合法七键对本刀非法。本刀合法八键对 003-G 非法。缺 `planHash` 不得退回 003-G。缺 `idempotencyKey` 必须 `PLAN_INVALID`，不得 wrapping 003-G leftover-pin planHash。003-F 合法六键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 八键 → 抽出 003-G 七键，leftover 钉 `planHash` identity，冻结 003-G 成功值 + `planHash` 或稳定错误。不算 digest，不 persist，不读 budget。

### 1.1 leftover 钉

根闭集恰好八键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash }`。

LEGAL_H = LEGAL_G + `planHash:"hash.1"`。LEGAL_G 取自 `FX-ITEM-09-037` `legal-min`。

- **必须**调用 `validatePlanIngestIdempotencyV1`。只传 003-G 七键。003-G 错误原样返回。**禁止**把 `planHash` 放进喂给 003-G 的对象
- **禁止**整包喂 003-G。**禁止**独立 `{ planHash }`。**禁止**调用 `validatePlanIngestPolicyV1` / `validatePlanIngestResourceV1` / `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `classifyBoardFailurePolicyV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `planHash` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。本刀本地检查，不调用 002-A 产品
- extra including `budget` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-G 合法七键缺 `planHash` → 本刀 `PLAN_INVALID`
- 本刀合法八键对 003-G 非法
- 缺 `idempotencyKey` 不得 wrapping 003-G leftover-pin planHash
- 空串 / 超长 / NUL / unpaired surrogate → `PLAN_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`
- **禁止** leftover 钉 persist / Date / digest tag / budget / boardRef
- **禁止** wrapping 003-G leftover-pin planHash
- **禁止** wrapping 002-A leftover-pin planHash
- **禁止** dual-required。本刀只 NEW `planHash`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash } }`，前七键为 003-G frozen 成功值。成功值不得含 `budget` / `persist`。

调用顺序：根八键 → 抽出 003-G 七键 → `validatePlanIngestIdempotencyV1` → identity 检查 `planHash`。003-G 失败不得再验 hash。

### 1.2 非目标

planHash digest tag；budget；persist；抽出 003-F；独立 `{ planHash }` wrap；缺 planHash 退回 003-G；wrapping 003-G leftover-pin planHash；wrapping 002-A leftover-pin planHash；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.planHash: string`。digest tag/FRAME 未钉，本刀不算 digest。002-A 已 leftover 钉同 Item identity 界。003-G FORBIDDEN 含 `planHash`。架构 `classifyPath` 只认 `taskboard/core/domain/`。003-G 七键信封保持关闭。本刀不解 persist / digest / Date / budget。不发 `PLAN_DIGEST_INVALID`。

## 3. 架构位置与调用链

```text
validatePlanIngestHashV1(LEGAL_H)
→ 根八键
→ extract 003-G 七键
→ validatePlanIngestIdempotencyV1
→ planHash identity UTF-8 1..256
→ freeze 003-G value + planHash
   或 PLAN_INVALID / 003-G 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-G。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-G.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-H.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
packages/sdk/src/taskboard/core/domain/plan-ingest-hash.ts
packages/sdk/src/taskboard/core/index.ts
packages/sdk/test/fixtures/item-09/plan-ingest-hash.v1.json
packages/sdk/test/item-09/p0/plan-ingest-hash.test.ts
```

禁止改 001-A～D / 002-A～M / 003-A～G 产品函数体。禁止占用 `FX-ITEM-09-001`～`040`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`budget` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-046

**Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-hash.ts#validatePlanIngestHashV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen 003-G 成功值 + `planHash`。`planHash` leftover identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。

**稳定错误：** `PLAN_INVALID` 及 003-G 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-041`。003-G 回归。不要冻 003 整页。

**版本：** `1`。planHash digest tag / budget / persist / wrapping 003-G leftover-pin planHash / wrapping 002-A leftover-pin planHash / 独立 `{ planHash }` / 整包喂 003-G / 缺 planHash 退回 003-G / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。空 hash 不是默认生成。

### BEH-ITEM-09-030

Given 003-G 合法七键 + `planHash` identity，When `validatePlanIngestHashV1`，Then frozen 八键。Given 缺 `planHash` 或 extra `budget`/`persist`，Then `PLAN_INVALID`。Host command 增量=0。

## 7. 验收

`plan-ingest-hash.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-041",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-G 七键 + `planHash="hash.1"` → `ok` |
| `extra-budget` | 根含 `budget` → `PLAN_INVALID` |
| `missing-hash` | 无 `planHash`（003-G 七键）→ `PLAN_INVALID` |
| `missing-key` | 有 `planHash`、无 `idempotencyKey` → `PLAN_INVALID` |
| `empty-hash` | `planHash=""` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestIdempotencyV1`。源码不得含 `validatePlanIngestPolicyV1` / `validatePlanIngestResourceV1` / `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `classifyBoardFailurePolicyV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID` / `sha256Digest` / `new Date`。003-G 回归仍绿。003-G 合法七键对本刀非法。本刀合法八键对 003-G 非法。LEGAL_F + `planHash` 缺 `idempotencyKey` 为本刀 `PLAN_INVALID`（不得 wrapping 003-G leftover-pin planHash）。UTF-8 257 / NUL / unpaired surrogate 在 focused TS 另证 `PLAN_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-hash.test.ts packages/sdk/test/item-09/p0/plan-ingest-idempotency.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

## 8. 失败与恢复

需要 leftover 钉 digest tag / leftover 钉 budget / leftover 钉 persist / wrapping 003-G leftover-pin planHash / wrapping 002-A leftover-pin planHash / 调用 003-F 产品 / 独立 `{ planHash }` wrap / 缺 planHash 退回 003-G / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

01-105 + 003-G accepted → 冻结 CTR-ITEM-09-046 → 实现 Domain leftover-pin → 回归 focused 两遍 → implementation Blocker/P1=0 → `ready/done/accepted`。
