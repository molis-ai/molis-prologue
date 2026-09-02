# WO-ITEM-09-003-G Plan ingest idempotencyKey 信封 Domain（抽出 003-F / identity 1..256 / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-G** 唯一开工入口。实现者只读本页、CTR-ITEM-09-038、公共类型 `IngestPlanCommand` 的 003-F 六键 + `idempotencyKey`、已验收 [`003-F`](./WO-ITEM-09-003-F.md)、已验收 [`002-A`](./WO-ITEM-09-002-A.md) 的 identity 界。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey }` → **必须抽出** 003-F 六键。**不是** 003-F 再包一层 failurePolicy。**不是** 独立 `{ idempotencyKey }` wrap。**不是** 抽出 003-E。**不是** wrapping 003-E leftover-pin idempotencyKey（一次跳过 `failurePolicy`）。**不是** wrapping 002-A leftover-pin idempotencyKey。**不是** leftover 钉 `planHash` digest。**不是** leftover 钉 `budget`。**不是** persist。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D / 003-E / 003-F 产品函数体。不得占用 `FX-ITEM-09-001`～`036`。字母是 **`G`**。路径 `WO-ITEM-09-003-G`。不得用 JOIN。不得用 H。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-G` / `CTR-ITEM-09-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 15/15 + 003-F 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestIdempotencyV1`。**不覆盖** planHash digest / budget / persist / wrapping 003-E leftover-pin idempotencyKey / wrapping 002-A leftover-pin idempotencyKey / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-F` `done/accepted`。本刀必须调用 003-F。不得把 `idempotencyKey` 喂给 003-F。**禁止**调用 003-E / 003-D / 003-C / 003-B / 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef` |
| 直接后继 | leftover planHash digest / budget / persist 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-F 抽出纪律 + 002-A identity leftover（UTF-8 `1..256`，无 NUL / unpaired surrogate）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 003-F 六键 + `idempotencyKey` identity leftover | **closed**（本刀 leftover 钉 UTF-8 `1..256`，无 NUL / unpaired surrogate） |
| `02` planHash digest / budget / persist | **out of scope** |
| `03` wrapping 003-E leftover-pin idempotencyKey / wrapping 002-A leftover-pin idempotencyKey / 独立 `{ idempotencyKey }` / 缺 idempotencyKey 退回 003-F | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-F+idempotencyKey 信封 Domain** 半边。不把 003 标 ready。planHash / budget / persist 仍开。禁止独立 `{ idempotencyKey }` wrap。禁止可选缺省退回 003-F（缺 `idempotencyKey` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`。禁止 leftover 钉 `planHash` digest。禁止 leftover 钉 `budget`。禁止 leftover 钉 persist。禁止 leftover 钉 `boardRef`。禁止 wrapping 003-E leftover-pin idempotencyKey（一次跳过 `failurePolicy`）。禁止 wrapping 002-A leftover-pin idempotencyKey。禁止 dual-required。禁止调用 003-E / 003-D / 003-C / 003-B / 002-A / 001-A / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

003-F 已收口六键，把 `idempotencyKey` 当 extra（FORBIDDEN 含 `idempotencyKey`）。公共类型 `IngestPlanCommand.idempotencyKey` 已写 `string`；同 Item 002-A 已 leftover 钉 CreateBoard identity UTF-8 `1..256`、无 NUL / unpaired surrogate。本刀 leftover 钉该 identity 为 ingest 信封必填键（sequential **一枚 NEW 键**）。`planHash` / `budget` 仍 extra。002-A 已 leftover 钉 CreateBoard `idempotencyKey` 兄弟信封；本刀抽出 003-F，不是 wrapping 002-A leftover-pin idempotencyKey。本刀独立可观察：003-F 合法六键对本刀非法。本刀合法七键对 003-F 非法。缺 `idempotencyKey` 不得退回 003-F。缺 `failurePolicy` 必须 `PLAN_INVALID`，不得 wrapping 003-E leftover-pin idempotencyKey。003-E 合法五键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 七键 → 抽出 003-F 六键，leftover 钉 `idempotencyKey` identity，冻结 003-F 成功值 + `idempotencyKey` 或稳定错误。不算 digest，不 persist，不读 budget。

### 1.1 leftover 钉

根闭集恰好七键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey }`。

LEGAL_G = LEGAL_F + `idempotencyKey:"key.1"`。LEGAL_F 取自 `FX-ITEM-09-036` `legal-min`。

- **必须**调用 `validatePlanIngestPolicyV1`。只传 003-F 六键。003-F 错误原样返回。**禁止**把 `idempotencyKey` 放进喂给 003-F 的对象
- **禁止**整包喂 003-F。**禁止**独立 `{ idempotencyKey }`。**禁止**调用 `validatePlanIngestResourceV1` / `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `classifyBoardFailurePolicyV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。本刀本地检查，不调用 002-A 产品
- extra including `planHash` / `budget` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-F 合法六键缺 `idempotencyKey` → 本刀 `PLAN_INVALID`
- 本刀合法七键对 003-F 非法
- 缺 `failurePolicy` 不得 wrapping 003-E leftover-pin idempotencyKey
- 空串 / 超长 / NUL / unpaired surrogate → `PLAN_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`
- **禁止** leftover 钉 persist / Date / digest / planHash / budget / boardRef
- **禁止** wrapping 003-E leftover-pin idempotencyKey
- **禁止** wrapping 002-A leftover-pin idempotencyKey
- **禁止** dual-required。本刀只 NEW `idempotencyKey`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey } }`，前六键为 003-F frozen 成功值。成功值不得含 `planHash` / `budget` / `persist`。

调用顺序：根七键 → 抽出 003-F 六键 → `validatePlanIngestPolicyV1` → identity 检查 `idempotencyKey`。003-F 失败不得再验 key。

### 1.2 非目标

planHash digest；budget；persist；抽出 003-E；独立 `{ idempotencyKey }` wrap；缺 idempotencyKey 退回 003-F；wrapping 003-E leftover-pin idempotencyKey；wrapping 002-A leftover-pin idempotencyKey；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.idempotencyKey: string`。002-A 已 leftover 钉同 Item identity 界。003-F FORBIDDEN 含 `idempotencyKey`。架构 `classifyPath` 只认 `taskboard/domain/`。003-F 六键信封保持关闭。本刀不解 persist / digest / Date / budget。不发 `IDEMPOTENCY_CONFLICT`（那是 persist replay）。

## 3. 架构位置与调用链

```text
validatePlanIngestIdempotencyV1(LEGAL_G)
→ 根七键
→ extract 003-F 六键
→ validatePlanIngestPolicyV1
→ idempotencyKey identity UTF-8 1..256
→ freeze 003-F value + idempotencyKey
   或 PLAN_INVALID / 003-F 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-F。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-F.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-G.md
packages/sdk/src/taskboard/domain/plan-ingest-idempotency.ts
packages/sdk/test/fixtures/item-09/plan-ingest-idempotency.v1.json
packages/sdk/test/item-09/p0/plan-ingest-idempotency.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D / 003-E / 003-F 产品函数体。禁止占用 `FX-ITEM-09-001`～`036`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`planHash` / `budget` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-038

**Surface：** `packages/sdk/src/taskboard/domain/plan-ingest-idempotency.ts#validatePlanIngestIdempotencyV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen 003-F 成功值 + `idempotencyKey`。`idempotencyKey` leftover identity UTF-8 `1..256`，无 NUL / unpaired surrogate。

**稳定错误：** `PLAN_INVALID` 及 003-F 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-09-037`。003-F 回归。不要冻 003 整页。

**版本：** `1`。planHash digest / budget / persist / wrapping 003-E leftover-pin idempotencyKey / wrapping 002-A leftover-pin idempotencyKey / 独立 `{ idempotencyKey }` / 整包喂 003-F / 缺 idempotencyKey 退回 003-F / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。空 key 不是默认生成。

## 7. 验收

`plan-ingest-idempotency.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-037",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-F 六键 + `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `planHash` → `PLAN_INVALID` |
| `extra-budget` | 根含 `budget` → `PLAN_INVALID` |
| `missing-key` | 无 `idempotencyKey`（003-F 六键）→ `PLAN_INVALID` |
| `missing-policy` | 有 `idempotencyKey`、无 `failurePolicy` → `PLAN_INVALID` |
| `empty-key` | `idempotencyKey=""` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestPolicyV1`。源码不得含 `validatePlanIngestResourceV1` / `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `classifyBoardFailurePolicyV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT` / `sha256Digest` / `new Date`。003-F 回归仍绿。003-F 合法六键对本刀非法。本刀合法七键对 003-F 非法。LEGAL_E + `idempotencyKey` 缺 `failurePolicy` 为本刀 `PLAN_INVALID`（不得 wrapping 003-E leftover-pin idempotencyKey）。UTF-8 257 / NUL / unpaired surrogate 在 focused TS 另证 `PLAN_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-idempotency.test.ts packages/sdk/test/item-09/p0/plan-ingest-policy.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-ingest-idempotency.ts packages/sdk/test/item-09/p0/plan-ingest-idempotency.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-ingest-idempotency.ts packages/sdk/test/fixtures/item-09/plan-ingest-idempotency.v1.json packages/sdk/test/item-09/p0/plan-ingest-idempotency.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-F；抽出六键，不整包喂；不 persist / digest / Date；不发明 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`；缺 idempotencyKey 不得退回 003-F；不调用 003-E / 003-D / 002-A / 001-A / kernel `validateExactRef`；不钉 digest / planHash / budget / persist；不 wrapping 003-E leftover-pin idempotencyKey；不 wrapping 002-A leftover-pin idempotencyKey
- [x] legal-min 合法；extra hash/budget/root/persist；missing-key / missing-policy / empty-key 为 `PLAN_INVALID`
- [x] 不改 003-F / 003-E / 002-A 产品；003 / 002 / 001 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 planHash / leftover 钉 budget / leftover 钉 persist / wrapping 003-E leftover-pin idempotencyKey / wrapping 002-A leftover-pin idempotencyKey / 调用 003-E 产品 / 独立 `{ idempotencyKey }` wrap / 缺 idempotencyKey 退回 003-F / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 003 / 002 / 001 / 20-001 / 31-001 页首为 ready。
