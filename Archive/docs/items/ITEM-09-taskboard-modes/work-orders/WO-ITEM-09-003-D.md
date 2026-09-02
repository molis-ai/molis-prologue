# WO-ITEM-09-003-D Plan ingest turnRef 信封 Domain（抽出 003-C / ExactRef agent-turn / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-D** 唯一开工入口。实现者只读本页、CTR-ITEM-09-035、公共类型 `IngestPlanCommand` 的 003-C 三键 + `turnRef`、已验收 [`003-C`](./WO-ITEM-09-003-C.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef, turnRef }` → **必须抽出** 003-C 三键。**不是** 003-C 再包一层 runRef。**不是** 独立 `{ turnRef }` wrap。**不是** 抽出 003-B。**不是** leftover 钉 `planResourceRef`。**不是** leftover 钉 `planHash` digest。**不是** leftover 钉 `budget`。**不是** leftover 钉 `failurePolicy`。**不是** leftover 钉 `idempotencyKey`。**不是** leftover 钉 `boardRef`。**不是** persist。**不是** Policy。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A / 003-B / 003-C 产品函数体。不得占用 `FX-ITEM-09-001`～`033`。字母是 **`D`**。路径 `WO-ITEM-09-003-D`。不得用 JOIN。不得用 C。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-D` / `CTR-ITEM-09-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 003-C 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestTurnV1`。**不覆盖** planResourceRef / planHash digest / budget / Policy / persist / wrapping 003-B leftover-pin turnRef / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-C` `done/accepted`。本刀必须调用 003-C。不得把 `turnRef` 喂给 003-C。**禁止**调用 003-B / 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef` |
| 直接后继 | leftover ingest 003-D+planResourceRef 信封已由 [`WO-ITEM-09-003-E`](./WO-ITEM-09-003-E.md) 领取。extra `planResourceRef` 仍为本刀 extra。leftover planHash digest / budget / Policy / persist 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-C + ExactRef leftover（003-C `runRef` 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 003-C 三键 + `turnRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"agent-turn"`） |
| `02` planResourceRef / planHash digest / budget / Policy / persist | **out of scope** |
| `03` wrapping 003-B leftover-pin turnRef / 独立 `{ turnRef }` / 缺 turnRef 退回 003-C | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-C+turnRef 信封 Domain** 半边。不把 003 标 ready。planResourceRef / planHash / budget / Policy / persist 仍开。禁止独立 `{ turnRef }` wrap。禁止可选缺省退回 003-C（缺 `turnRef` 必须 `PLAN_INVALID`）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID`。禁止 leftover 钉 `planResourceRef`。禁止 leftover 钉 `planHash` digest。禁止 leftover 钉 `budget`。禁止 wrapping 003-B leftover-pin turnRef（一次跳过 `runRef`）。禁止 dual-required。禁止调用 003-B / 002-A / 003-A / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

003-C 已收口三键，把 `turnRef` 当 extra（FORBIDDEN 含 `turnRef`）。公共类型 `IngestPlanCommand.turnRef` 写 `ExactRef<"agent-turn">`。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential **一枚 NEW 键**）。`planResourceRef` 仍 extra。本刀独立可观察：003-C 合法三键对本刀非法。本刀合法四键对 003-C 非法。缺 `turnRef` 不得退回 003-C。003-B 合法两键对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 四键 → 抽出 003-C 三键，leftover 钉 `turnRef` ExactRef `"agent-turn"`，冻结 003-C 成功值 + `turnRef` 或稳定错误。不算 digest，不 persist，不读 Policy。

### 1.1 leftover 钉

根闭集恰好四键：`{ nodes, dependencies, runRef, turnRef }`。

LEGAL_D = LEGAL_C + `turnRef:{kind:"agent-turn",id:"turn.1",revision:1}`。LEGAL_C 取自 `FX-ITEM-09-033` `legal-min`。

- **必须**调用 `validatePlanIngestRunV1`。只传 003-C 三键。003-C 错误原样返回。**禁止**把 `turnRef` 放进喂给 003-C 的对象
- **禁止**整包喂 003-C。**禁止**独立 `{ turnRef }`。**禁止**调用 `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `turnRef` leftover 钉 ExactRef `"agent-turn"` 三键 `{kind,id,revision}`：`kind==="agent-turn"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`
- extra including `planResourceRef` / `planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`
- 003-C 合法三键缺 `turnRef` → 本刀 `PLAN_INVALID`
- 本刀合法四键对 003-C 非法
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID`
- **禁止** leftover 钉 persist / Date / digest / planResourceRef / planHash / budget
- **禁止** wrapping 003-B leftover-pin turnRef
- **禁止** dual-required。本刀只 NEW `turnRef`

成功 `{ status:"ok", value:{ nodes, dependencies, runRef, turnRef } }`，前三键为 003-C frozen 成功值。成功值不得含 `planResourceRef` / `planHash` / `budget` / `persist`。

### 1.2 非目标

planResourceRef；planHash digest；budget；Policy；persist；抽出 003-B；独立 `{ turnRef }` wrap；缺 turnRef 退回 003-C；wrapping 003-B leftover-pin turnRef；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.turnRef: ExactRef<"agent-turn">`。003-C FORBIDDEN 含 `turnRef`。架构 `classifyPath` 只认 `taskboard/domain/`。003-C 三键信封保持关闭。本刀不解 persist / digest / Date / Policy。

## 3. 架构位置与调用链

```text
validatePlanIngestTurnV1(LEGAL_D)
→ 根四键
→ extract 003-C 三键
→ validatePlanIngestRunV1
→ turnRef ExactRef "agent-turn"
→ freeze 003-C value + turnRef
   或 PLAN_INVALID / 003-C 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-C。下游：focused 测试。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-C.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/plan-ingest-turn.ts
packages/sdk/test/fixtures/item-09/plan-ingest-turn.v1.json
packages/sdk/test/item-09/p0/plan-ingest-turn.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A / 003-B / 003-C 产品函数体。禁止占用 `FX-ITEM-09-001`～`033`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`planResourceRef` / `planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-09-035

**Surface：** `packages/sdk/src/taskboard/domain/plan-ingest-turn.ts#validatePlanIngestTurnV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen 003-C 成功值 + `turnRef`。`turnRef` leftover ExactRef `"agent-turn"`。

**稳定错误：** `PLAN_INVALID` 及 003-C 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID` / `PLAN_POLICY_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-09-034`。003-C 回归。不要冻 003 整页。

**版本：** `1`。planResourceRef / planHash digest / budget / Policy / persist / wrapping 003-B leftover-pin turnRef / 独立 `{ turnRef }` / 整包喂 003-C / 缺 turnRef 退回 003-C / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`plan-ingest-turn.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-034",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-C 三键 + `turnRef={kind:"agent-turn",id:"turn.1",revision:1}` → `ok` |
| `extra-resource` | 根含 `planResourceRef` → `PLAN_INVALID` |
| `extra-hash` | 根含 `planHash` → `PLAN_INVALID` |
| `missing-turn` | 无 `turnRef`（003-C 三键）→ `PLAN_INVALID` |
| `missing-run` | 有 `turnRef`、无 `runRef` → `PLAN_INVALID` |
| `wrong-kind` | `turnRef.kind="agent-run"` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanIngestRunV1`。源码不得含 `validatePlanGraphDraftsV1` / `prepareBoardCreateV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID` / `sha256Digest` / `new Date`。003-C 回归仍绿。003-C 合法三键对本刀非法。本刀合法四键对 003-C 非法。`turnRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-turn.test.ts packages/sdk/test/item-09/p0/plan-ingest-run.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-ingest-turn.ts packages/sdk/test/item-09/p0/plan-ingest-turn.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-ingest-turn.ts packages/sdk/test/fixtures/item-09/plan-ingest-turn.v1.json packages/sdk/test/item-09/p0/plan-ingest-turn.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-C；抽出三键，不整包喂；不 persist / digest / Date；不发明 `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID`；缺 turnRef 不得退回 003-C；不调用 003-B / 002-A / kernel `validateExactRef`；不钉 digest / planResourceRef / budget / persist；不 wrapping 003-B leftover-pin turnRef
- [x] legal-min 合法；extra resource/hash/root/persist；missing-turn / missing-run / wrong-kind 为 `PLAN_INVALID`
- [x] 不改 003-C / 003-B 产品；003 / 002 / 001 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 planResourceRef / leftover 钉 budget / wrapping 003-B leftover-pin turnRef / 调用 003-B 产品 / 独立 `{ turnRef }` wrap / 缺 turnRef 退回 003-C / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 003 / 002 / 001 / 20-001 / 31-001 页首为 ready。
