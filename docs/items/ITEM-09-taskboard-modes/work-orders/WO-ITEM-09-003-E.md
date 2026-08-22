# WO-ITEM-09-003-E Plan ingest planResourceRef 信封 Domain（抽出 003-D / ExactRef result-resource / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-E** 唯一开工入口。实现者只读本页、CTR-ITEM-09-036、公共类型 `IngestPlanCommand` 的 003-D 四键 + `planResourceRef`、已验收 [`003-D`](./WO-ITEM-09-003-D.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef, planResourceRef }` → **必须抽出** 003-D 四键。**不是** 003-D 再包一层 turnRef。**不是** 独立 `{ planResourceRef }` wrap。**不是** 抽出 003-C。**不是** wrapping 003-C leftover-pin planResourceRef（一次跳过 `turnRef`）。**不是** leftover 钉 `planHash` digest。**不是** leftover 钉 `budget`。**不是** leftover 钉 `failurePolicy`。**不是** leftover 钉 `idempotencyKey`。**不是** leftover 钉 `boardRef`。**不是** persist。**不是** Policy。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D 产品函数体。不得占用 `FX-ITEM-09-001`～`034`。字母是 **`E`**。路径 `WO-ITEM-09-003-E`。不得用 JOIN。不得用 D。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-E` / `CTR-ITEM-09-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 003-D 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestResourceV1`。**不覆盖** planHash digest / budget / Policy / persist / wrapping 003-C leftover-pin planResourceRef / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-D` `done/accepted`。本刀必须调用 003-D。不得把 `planResourceRef` 喂给 003-D。**禁止**调用 003-C / 003-B / 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef` |
| 直接后继 | leftover ingest 003-E+failurePolicy 信封已由 [`WO-ITEM-09-003-F`](./WO-ITEM-09-003-F.md) 领取。extra `failurePolicy` 仍为本刀 extra。leftover planHash digest / budget / persist / idempotencyKey 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-D + ExactRef leftover（003-D `turnRef` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 003-D 四键 + `planResourceRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` planHash digest / budget / Policy / persist | **out of scope** |
| `03` wrapping 003-C leftover-pin planResourceRef / 独立 `{ planResourceRef }` / 缺 planResourceRef 退回 003-D | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-D+planResourceRef 信封 Domain** 半边。不把 003 标 ready。planHash / budget / Policy / persist 仍开。禁止独立 `{ planResourceRef }` wrap。禁止可选缺省退回 003-D（缺 `planResourceRef` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID`。禁止 leftover 钉 `planHash` digest。禁止 leftover 钉 `budget`。禁止 leftover 钉 `failurePolicy`。禁止 leftover 钉 persist。禁止 leftover 钉 `boardRef`。禁止 wrapping 003-C leftover-pin planResourceRef（一次跳过 `turnRef`）。禁止 dual-required。禁止调用 003-C / 003-B / 002-A / 003-A / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

003-D 已收口四键，把 `planResourceRef` 当 extra（FORBIDDEN 含 `planResourceRef`）。公共类型 `IngestPlanCommand.planResourceRef` 写 `ExactRef<"result-resource">`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential **一枚 NEW 键**）。`planHash` 仍 extra。本刀独立可观察：003-D 合法四键对本刀非法。本刀合法五键对 003-D 非法。缺 `planResourceRef` 不得退回 003-D。缺 `turnRef` 必须 `PLAN_INVALID`，不得 wrapping 003-C leftover-pin planResourceRef。003-C 合法三键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 五键 → 抽出 003-D 四键，leftover 钉 `planResourceRef` ExactRef `"result-resource"`，冻结 003-D 成功值 + `planResourceRef` 或稳定错误。不算 digest，不 persist，不读 Policy。

### 1.1 leftover 钉

根闭集恰好五键：`{ nodes, dependencies, runRef, turnRef, planResourceRef }`。

LEGAL_E = LEGAL_D + `planResourceRef:{kind:"result-resource",id:"rr.1",revision:1}`。LEGAL_D 取自 `FX-ITEM-09-034` `legal-min`。

- **必须**调用 `validatePlanIngestTurnV1`。只传 003-D 四键。003-D 错误原样返回。**禁止**把 `planResourceRef` 放进喂给 003-D 的对象
- **禁止**整包喂 003-D。**禁止**独立 `{ planResourceRef }`。**禁止**调用 `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `planResourceRef` leftover 钉 ExactRef `"result-resource"` 三键 `{kind,id,revision}`：`kind==="result-resource"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`
- extra including `planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-D 合法四键缺 `planResourceRef` → 本刀 `PLAN_INVALID`
- 本刀合法五键对 003-D 非法
- 缺 `turnRef` 不得 wrapping 003-C leftover-pin planResourceRef
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID`
- **禁止** leftover 钉 persist / Date / digest / planHash / budget / failurePolicy / boardRef
- **禁止** wrapping 003-C leftover-pin planResourceRef
- **禁止** dual-required。本刀只 NEW `planResourceRef`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef, planResourceRef } }`，前四键为 003-D frozen 成功值。成功值不得含 `planHash` / `budget` / `persist`。

### 1.2 非目标

planHash digest；budget；Policy；persist；抽出 003-C；独立 `{ planResourceRef }` wrap；缺 planResourceRef 退回 003-D；wrapping 003-C leftover-pin planResourceRef；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.planResourceRef: ExactRef<"result-resource">`。003-D FORBIDDEN 含 `planResourceRef`。架构 `classifyPath` 只认 `taskboard/domain/`。003-D 四键信封保持关闭。本刀不解 persist / digest / Date / Policy。

## 3. 架构位置与调用链

```text
validatePlanIngestResourceV1(LEGAL_E)
→ 根五键
→ extract 003-D 四键
→ validatePlanIngestTurnV1
→ planResourceRef ExactRef "result-resource"
→ freeze 003-D value + planResourceRef
   或 PLAN_INVALID / 003-D 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-D。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-D.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-E.md
packages/sdk/src/taskboard/domain/plan-ingest-resource.ts
packages/sdk/test/fixtures/item-09/plan-ingest-resource.v1.json
packages/sdk/test/item-09/p0/plan-ingest-resource.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A / 003-B / 003-C / 003-D 产品函数体。禁止占用 `FX-ITEM-09-001`～`034`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。禁止改 `roadmap.md`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-036

**Surface：** `packages/sdk/src/taskboard/domain/plan-ingest-resource.ts#validatePlanIngestResourceV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen 003-D 成功值 + `planResourceRef`。`planResourceRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `PLAN_INVALID` 及 003-D 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID` / `PLAN_POLICY_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-09-035`。003-D 回归。不要冻 003 整页。

**版本：** `1`。planHash digest / budget / Policy / persist / wrapping 003-C leftover-pin planResourceRef / 独立 `{ planResourceRef }` / 整包喂 003-D / 缺 planResourceRef 退回 003-D / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`plan-ingest-resource.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-035",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-D 四键 + `planResourceRef={kind:"result-resource",id:"rr.1",revision:1}` → `ok` |
| `extra-hash` | 根含 `planHash` → `PLAN_INVALID` |
| `extra-budget` | 根含 `budget` → `PLAN_INVALID` |
| `missing-resource` | 无 `planResourceRef`（003-D 四键）→ `PLAN_INVALID` |
| `missing-turn` | 有 `planResourceRef`、无 `turnRef` → `PLAN_INVALID` |
| `wrong-kind` | `planResourceRef.kind="agent-run"` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestTurnV1`。源码不得含 `validatePlanIngestRunV1` / `validatePlanGraphDraftsV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID` / `sha256Digest` / `new Date`。003-D 回归仍绿。003-D 合法四键对本刀非法。本刀合法五键对 003-D 非法。`planResourceRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-resource.test.ts packages/sdk/test/item-09/p0/plan-ingest-turn.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-ingest-resource.ts packages/sdk/test/item-09/p0/plan-ingest-resource.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-ingest-resource.ts packages/sdk/test/fixtures/item-09/plan-ingest-resource.v1.json packages/sdk/test/item-09/p0/plan-ingest-resource.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-D；抽出四键，不整包喂；不 persist / digest / Date；不发明 `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID`；缺 planResourceRef 不得退回 003-D；不调用 003-C / 003-B / 002-A / kernel `validateExactRef`；不钉 digest / planHash / budget / persist；不 wrapping 003-C leftover-pin planResourceRef
- [x] legal-min 合法；extra hash/budget/root/persist；missing-resource / missing-turn / wrong-kind 为 `PLAN_INVALID`
- [x] 不改 003-D / 003-C 产品；003 / 002 / 001 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 planHash / leftover 钉 budget / leftover 钉 persist / wrapping 003-C leftover-pin planResourceRef / 调用 003-C 产品 / 独立 `{ planResourceRef }` wrap / 缺 planResourceRef 退回 003-D / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 003 / 002 / 001 / 20-001 / 31-001 页首为 ready。
