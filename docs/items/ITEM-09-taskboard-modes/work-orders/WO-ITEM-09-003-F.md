# WO-ITEM-09-003-F Plan ingest failurePolicy 信封 Domain（抽出 003-E / 调用 001-A / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-F** 唯一开工入口。实现者只读本页、CTR-ITEM-09-037、公共类型 `IngestPlanCommand` 的 003-E 五键 + `failurePolicy`、已验收 [`003-E`](./WO-ITEM-09-003-E.md)、已验收 [`001-A`](./WO-ITEM-09-001-A.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy }` → **必须抽出** 003-E 五键，且 **只**把 `{ failurePolicy }` 交给 `classifyBoardFailurePolicyV1`。**不是** 003-E 再包一层 planResourceRef。**不是** 独立 `{ failurePolicy }` wrap。**不是** 抽出 003-D。**不是** wrapping 003-D leftover-pin failurePolicy（一次跳过 `planResourceRef`）。**不是** wrapping 002-A leftover-pin failurePolicy。**不是** leftover 钉 `planHash` digest。**不是** leftover 钉 `budget`。**不是** leftover 钉 `idempotencyKey`。**不是** leftover 钉 `boardRef`。**不是** persist。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D / 003-E 产品函数体。不得占用 `FX-ITEM-09-001`～`035`。字母是 **`F`**。路径 `WO-ITEM-09-003-F`。不得用 JOIN。不得用 G。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-F` / `CTR-ITEM-09-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 003-E 12/12 + 001-A 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestPolicyV1`。**不覆盖** planHash digest / budget / idempotencyKey / persist / wrapping 003-D leftover-pin failurePolicy / wrapping 002-A leftover-pin failurePolicy / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-E` `done/accepted`。`WO-ITEM-09-001-A` `done/accepted`。本刀必须调用 003-E 与 001-A。不得把 `failurePolicy` 喂给 003-E。不得把整包喂给 001-A。**禁止**调用 003-D / 003-C / 003-B / 002-A / 003-A / 001-D / kernel `validateExactRef` |
| 直接后继 | leftover ingest 003-F+idempotencyKey 信封已由 [`WO-ITEM-09-003-G`](./WO-ITEM-09-003-G.md) 领取。extra `idempotencyKey` 仍为本刀 extra。leftover planHash digest / budget / persist 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-E 抽出纪律 + 001-A 三字面 leftover（002-A 抽出 `{ failurePolicy }` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 003-E 五键 + `failurePolicy` closed-literal leftover | **closed**（本刀 leftover 钉 `DependencyFailurePolicy` 三字面，必须调用 001-A） |
| `02` planHash digest / budget / persist / idempotencyKey | **out of scope** |
| `03` wrapping 003-D leftover-pin failurePolicy / wrapping 002-A leftover-pin failurePolicy / 独立 `{ failurePolicy }` / 缺 failurePolicy 退回 003-E | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-E+failurePolicy 信封 Domain** 半边。不把 003 标 ready。planHash / budget / persist / idempotencyKey 仍开。禁止独立 `{ failurePolicy }` wrap。禁止可选缺省退回 003-E（缺 `failurePolicy` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`。禁止 leftover 钉 `planHash` digest。禁止 leftover 钉 `budget`。禁止 leftover 钉 persist。禁止 leftover 钉 `idempotencyKey`。禁止 leftover 钉 `boardRef`。禁止 wrapping 003-D leftover-pin failurePolicy（一次跳过 `planResourceRef`）。禁止 wrapping 002-A leftover-pin failurePolicy。禁止 dual-required。禁止调用 003-D / 003-C / 003-B / 002-A / 003-A / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。禁止把整包或根对象交给 001-A。

003-E 已收口五键，把 `failurePolicy` 当 extra（FORBIDDEN 含 `failurePolicy`）。公共类型 `IngestPlanCommand.failurePolicy` 写 `DependencyFailurePolicy`（三字面，001-A 已验收）。本刀 leftover 钉该 closed-literal 为新信封必填键（sequential **一枚 NEW 键**）。`planHash` / `budget` / `idempotencyKey` 仍 extra。002-A 已 leftover 钉 CreateBoard `failurePolicy` 兄弟信封；本刀抽出 003-E，不是 wrapping 002-A leftover-pin failurePolicy。本刀独立可观察：003-E 合法五键对本刀非法。本刀合法六键对 003-E 非法。缺 `failurePolicy` 不得退回 003-E。缺 `planResourceRef` 必须 `PLAN_INVALID`，不得 wrapping 003-D leftover-pin failurePolicy。003-D 合法四键对本刀非法。非法字面必须原样返回 001-A 的 `FAILURE_POLICY_INVALID`。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 六键 → 抽出 003-E 五键，leftover 钉 `failurePolicy` 三字面，冻结 003-E 成功值 + `failurePolicy` 或稳定错误。不算 digest，不 persist，不读 budget。

### 1.1 leftover 钉

根闭集恰好六键：`{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy }`。

LEGAL_F = LEGAL_E + `failurePolicy:"fail-dependents"`。LEGAL_E 取自 `FX-ITEM-09-035` `legal-min`。

- **必须**调用 `validatePlanIngestResourceV1`。只传 003-E 五键。003-E 错误原样返回。**禁止**把 `failurePolicy` 放进喂给 003-E 的对象
- **必须**调用 `classifyBoardFailurePolicyV1`。**只**传 `{ failurePolicy }`。001-A 错误原样返回（`FAILURE_POLICY_INVALID`）。**禁止**把整包、根对象或 003-E 五键喂给 001-A（001-A 闭集不含 ingest 键）
- **禁止**整包喂 003-E。**禁止**独立 `{ failurePolicy }`。**禁止**调用 `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `failurePolicy` leftover 钉 closed-literal：`fail-dependents | cancel-dependents | block-dependents`。分类只走 001-A，本刀不重写三字面表
- extra including `planHash` / `budget` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-E 合法五键缺 `failurePolicy` → 本刀 `PLAN_INVALID`（不得退回 003-E，也不得改成 `FAILURE_POLICY_INVALID`）
- 本刀合法六键对 003-E 非法
- 缺 `planResourceRef` 不得 wrapping 003-D leftover-pin failurePolicy
- 非法字面 / 空串 → 001-A `FAILURE_POLICY_INVALID`
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`
- **禁止** leftover 钉 persist / Date / digest / planHash / budget / idempotencyKey / boardRef
- **禁止** wrapping 003-D leftover-pin failurePolicy
- **禁止** wrapping 002-A leftover-pin failurePolicy
- **禁止** dual-required。本刀只 NEW `failurePolicy`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy } }`，前五键为 003-E frozen 成功值，`failurePolicy` 为 001-A frozen 成功值。成功值不得含 `planHash` / `budget` / `idempotencyKey` / `persist`。

调用顺序：根六键 → 抽出 003-E 五键 → `validatePlanIngestResourceV1` → 抽出 `{ failurePolicy }` → `classifyBoardFailurePolicyV1`。003-E 失败不得再调 001-A。

### 1.2 非目标

planHash digest；budget；idempotencyKey；persist；抽出 003-D；独立 `{ failurePolicy }` wrap；缺 failurePolicy 退回 003-E；wrapping 003-D leftover-pin failurePolicy；wrapping 002-A leftover-pin failurePolicy；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.failurePolicy: DependencyFailurePolicy`。001-A 已验收三字面分类。003-E FORBIDDEN 含 `failurePolicy`。002-A 已 leftover 钉 CreateBoard 兄弟信封的 `failurePolicy`；ingest 信封尚未钉。架构 `classifyPath` 只认 `taskboard/domain/`。003-E 五键信封保持关闭。本刀不解 persist / digest / Date / budget。缺字段不是默认策略。

## 3. 架构位置与调用链

```text
validatePlanIngestPolicyV1(LEGAL_F)
→ 根六键
→ extract 003-E 五键
→ validatePlanIngestResourceV1
→ classifyBoardFailurePolicyV1({ failurePolicy })
→ freeze 003-E value + failurePolicy
   或 PLAN_INVALID / FAILURE_POLICY_INVALID / 003-E 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-E、001-A。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-E.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-F.md
packages/sdk/src/taskboard/domain/plan-ingest-policy.ts
packages/sdk/test/fixtures/item-09/plan-ingest-policy.v1.json
packages/sdk/test/item-09/p0/plan-ingest-policy.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D / 003-E 产品函数体。禁止占用 `FX-ITEM-09-001`～`035`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`planHash` / `budget` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-037

**Surface：** `packages/sdk/src/taskboard/domain/plan-ingest-policy.ts#validatePlanIngestPolicyV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen 003-E 成功值 + `failurePolicy`。`failurePolicy` leftover 钉 `DependencyFailurePolicy` 三字面，分类走 001-A。

**稳定错误：** `PLAN_INVALID`、`FAILURE_POLICY_INVALID` 及 003-E 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-09-036`。003-E 回归。001-A 回归。不要冻 003 整页。

**版本：** `1`。planHash digest / budget / persist / leftover 钉 idempotencyKey / wrapping 003-D leftover-pin failurePolicy / wrapping 002-A leftover-pin failurePolicy / 独立 `{ failurePolicy }` / 整包喂 003-E 或 001-A / 缺 failurePolicy 退回 003-E / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。缺 `failurePolicy` 不是默认策略。

## 7. 验收

`plan-ingest-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-E 五键 + `failurePolicy="fail-dependents"` → `ok` |
| `extra-hash` | 根含 `planHash` → `PLAN_INVALID` |
| `extra-budget` | 根含 `budget` → `PLAN_INVALID` |
| `missing-policy` | 无 `failurePolicy`（003-E 五键）→ `PLAN_INVALID` |
| `missing-resource` | 有 `failurePolicy`、无 `planResourceRef` → `PLAN_INVALID` |
| `unknown-policy` | `failurePolicy="always-succeed"` → `FAILURE_POLICY_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestResourceV1` 与 `classifyBoardFailurePolicyV1`。源码不得含 `validatePlanIngestTurnV1` / `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED` / `sha256Digest` / `new Date`。源码不得含 `classifyBoardFailurePolicyV1(input)`。003-E 回归仍绿。001-A 回归仍绿。003-E 合法五键对本刀非法。本刀合法六键对 003-E 非法。LEGAL_D + `failurePolicy` 缺 `planResourceRef` 为本刀 `PLAN_INVALID`（不得 wrapping 003-D leftover-pin failurePolicy）。`failurePolicy=""` 在 focused TS 另证 `FAILURE_POLICY_INVALID`，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-policy.test.ts packages/sdk/test/item-09/p0/plan-ingest-resource.test.ts packages/sdk/test/item-09/p0/failure-policy.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-ingest-policy.ts packages/sdk/test/item-09/p0/plan-ingest-policy.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-ingest-policy.ts packages/sdk/test/fixtures/item-09/plan-ingest-policy.v1.json packages/sdk/test/item-09/p0/plan-ingest-policy.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-E 与 001-A；抽出五键，不整包喂 003-E；只传 `{ failurePolicy }` 给 001-A；不 persist / digest / Date；不发明 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`；缺 failurePolicy 不得退回 003-E；不调用 003-D / 003-C / 003-B / 002-A / kernel `validateExactRef`；不钉 digest / planHash / budget / persist / idempotencyKey；不 wrapping 003-D leftover-pin failurePolicy；不 wrapping 002-A leftover-pin failurePolicy
- [x] legal-min 合法；extra hash/budget/root/persist；missing-policy / missing-resource 为 `PLAN_INVALID`；unknown-policy / 空串为 `FAILURE_POLICY_INVALID`
- [x] 不改 003-E / 003-D / 001-A 产品；003 / 002 / 001 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 planHash / leftover 钉 budget / leftover 钉 persist / leftover 钉 idempotencyKey / wrapping 003-D leftover-pin failurePolicy / wrapping 002-A leftover-pin failurePolicy / 调用 003-D 产品 / 独立 `{ failurePolicy }` wrap / 缺 failurePolicy 退回 003-E / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 003 / 002 / 001 / 20-001 / 31-001 页首为 ready。
