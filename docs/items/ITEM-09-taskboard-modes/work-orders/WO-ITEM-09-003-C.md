# WO-ITEM-09-003-C Plan ingest runRef 信封 Domain（抽出 003-B / ExactRef agent-run / 无 ingest 整命令）

> 本页是 ACT-ITEM-09-003 的 **003-C** 唯一开工入口。实现者只读本页、CTR-ITEM-09-034、公共类型 `IngestPlanCommand` 的 003-B 两键 + `runRef`、已验收 [`003-B`](./WO-ITEM-09-003-B.md)、[`002-A`](./WO-ITEM-09-002-A.md) `runRef` leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ nodes, dependencies, runRef }` → **必须抽出** 003-B 两键。**不是** 003-B 再包一层 nodes。**不是** 独立 `{ runRef }` wrap。**不是** 抽出 002-A。**不是** wrapping 002-A leftover-pin nodes（create 命令是另一闭集）。**不是** leftover 钉 `turnRef`。**不是** leftover 钉 `planResourceRef`。**不是** leftover 钉 `planHash` digest。**不是** leftover 钉 `budget`。**不是** leftover 钉 `failurePolicy`。**不是** leftover 钉 `idempotencyKey`。**不是** leftover 钉 `boardRef`。**不是** persist。**不是** Policy。**不是** ingest 整命令。**不是** classify 微 WO。**不得把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。** 不得改 001-A～D / 002-A～K / 003-A / 003-B 产品函数体。不得占用 `FX-ITEM-09-001`～`032`。字母是 **`C`**。路径 `WO-ITEM-09-003-C`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-003` 切片 `09-003-C` / `CTR-ITEM-09-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 003-B 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validatePlanIngestRunV1`。**不覆盖** turnRef / planHash digest / budget / Policy / persist / wrapping 002-A leftover-pin nodes / leftover 钉 failurePolicy / leftover 钉 idempotencyKey / 003 整页 |
| 已完成前置 | `WO-ITEM-09-003-B` `done/accepted`。本刀必须调用 003-B。不得把 `runRef` 喂给 003-B。**禁止**调用 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef` |
| 直接后继 | leftover ingest 003-C+turnRef 信封已由 [`WO-ITEM-09-003-D`](./WO-ITEM-09-003-D.md) 领取。extra `turnRef` 仍为本刀 extra。leftover planResourceRef / planHash digest / budget / Policy / persist 仍开。003 整页仍 blocked。不得把 003 / 002 / 001 / 20-001 / 31-001 标 ready |
| 迁移分类 | `适配复用` 003-B + ExactRef leftover（002-A `runRef` 纪律 / 16-JOIN wrapping COVER leftover-pin parentCheckpointRef）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 003-B 两键 + `runRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"agent-run"`） |
| `02` turnRef / planResourceRef / planHash digest / budget / Policy / persist | **out of scope** |
| `03` wrapping 002-A leftover-pin nodes / leftover 钉 failurePolicy / leftover 钉 idempotencyKey / 独立 `{ runRef }` / 缺 runRef 退回 003-B | **out of scope** |
| `04` 003 / 002 / 001 / 20-001 / 31-001 整页 | **out of scope** |

本页关闭 003 leftover 的 **Plan ingest 003-B+runRef 信封 Domain** 半边。不把 003 标 ready。turnRef / planHash / budget / Policy / persist 仍开。禁止独立 `{ runRef }` wrap。禁止可选缺省退回 003-B（缺 `runRef` 必须 `PLAN_INVALID`，不得当 003-B 成功）。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID`。禁止 leftover 钉 `turnRef`。禁止 leftover 钉 `planHash` digest。禁止 leftover 钉 `budget`。禁止 leftover 钉 `failurePolicy`。禁止 leftover 钉 `idempotencyKey`。禁止 leftover 钉 persist。禁止 wrapping 002-A leftover-pin nodes。禁止 dual-required 两枚 NEW 键。禁止调用 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef`。禁止 `new Date`。禁止 `sha256Digest`。

003-B 已收口两键，把 `runRef` 当 extra（FORBIDDEN 含 `runRef`）。003-B extra-run 仍为 003-B extra。公共类型 `IngestPlanCommand.runRef` 写 `ExactRef<"agent-run">`。002-A 已 leftover 钉 CreateBoard `runRef` 兄弟信封（另一闭集）。本刀 leftover 钉该 ExactRef 为新信封必填键（sequential optional-as-required **一枚 NEW 键**）。`turnRef` / `planResourceRef` 仍 extra。这与 16-JOIN 抽出 COVER leftover 钉 `parentCheckpointRef` 同形。wrapping 002-A leftover-pin nodes 会把 create 命令与 ingest 图绑成一刀，禁止。本刀独立可观察：003-B 合法两键对本刀非法。本刀合法三键对 003-B 非法。缺 `runRef` 不得退回 003-B。002-A 合法 create 对本刀非法。

## 1. 功能与目标

给 Plan ingest 一条同步 Domain：closed 三键 → 抽出 003-B 两键，leftover 钉 `runRef` ExactRef `"agent-run"`，冻结 003-B 成功值 + `runRef` 或稳定错误。不算 digest，不 persist，不读 Policy。

用户结果：合法三键得到 frozen 信封；缺 `runRef`、extra-key、错误 kind、或 003-B 失败则稳定 `PLAN_INVALID`（003-B 原样码）。

### 1.1 leftover 钉

根闭集恰好三键：003-B 两键 + `runRef`。

Root closed set = `{ nodes, dependencies, runRef }`。

LEGAL_C = LEGAL_DRAFT + `runRef:{kind:"agent-run",id:"run.1",revision:1}`。LEGAL_DRAFT 取自 `FX-ITEM-09-032` `legal-min`（两键，无 `runRef`）。LEGAL_C 即 003-B extra-run 输入。

优先级：根信封 → 抽出 003-B 两键 → leftover 钉 `runRef` ExactRef `"agent-run"`。

- **必须**调用 `validatePlanGraphDraftsV1`。只传 003-B 两键。003-B 错误原样返回（含 `PLAN_TOO_LARGE` / `PLAN_INVALID` / `DEPENDENCY_INVALID` / `BOARD_CYCLE`）。**禁止**把 `runRef` 放进喂给 003-B 的对象
- **禁止**把同一根对象整包喂给 003-B。这不是薄 concat
- **禁止**独立闭集 `{ runRef }`（ExactRef wrap 过薄）。**禁止**独立 003-B 两键 wrap（003-B 已验收）
- **禁止**调用 `prepareBoardCreateV1`。002-A 与本刀是兄弟，不是前置抽出
- **禁止**调用 `validatePlanGraphSizeV1` / `classifyBoardFailurePolicyV1` / `reduceBoardDagV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `runRef` leftover 钉 ExactRef `"agent-run"` 三键 `{kind,id,revision}`：`kind==="agent-run"`；id UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision 整数 1..2147483647 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 002-A / 16-JOIN 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`
- extra including `turnRef` / `planResourceRef` / `planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLAN_INVALID`，子 Domain=0
- 003-B 合法两键缺 `runRef` → 本刀 `PLAN_INVALID`（003-B 会接受；本刀独立可观察）。**禁止**缺省退回 003-B
- 本刀合法三键对 003-B 非法（003-B extra `runRef`）
- 002-A 合法 create 出现在根 → 本刀 `PLAN_INVALID`（含 `failurePolicy` / `idempotencyKey`、缺 `nodes`；不得抽出 002-A）
- 不发明 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID` / `BOARD_INPUT_INVALID`。003-B 错误原样
- **禁止** leftover 钉 persist / Date / digest / turnRef / planHash / budget / failurePolicy / idempotencyKey / boardRef
- **禁止** wrapping 002-A leftover-pin nodes
- **禁止** wrapping 003-B leftover-pin 两枚 NEW 键
- **禁止** dual-required。本刀只 NEW `runRef`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `subagent/domain` / `character/domain`

缺必填 → `PLAN_INVALID`。

成功 `{ status:"ok", value:{ nodes, dependencies, runRef } }`，其中前两键为 003-B frozen 成功值，`runRef` leftover frozen。成功值不得含 `turnRef` / `planHash` / `budget` / `failurePolicy` / `persist`。

### 1.2 非目标

turnRef；planResourceRef；planHash digest；budget；Policy；persist；抽出 002-A；独立 `{ runRef }` wrap；缺 runRef 退回 003-B；wrapping 002-A leftover-pin nodes；leftover 钉 failurePolicy；leftover 钉 idempotencyKey；003 整页。

## 2. 必要背景与系统边界

公共类型已写死 `IngestPlanCommand.runRef: ExactRef<"agent-run">`。003-B FORBIDDEN 含 `runRef`。extra-run 仍为 003-B extra。002-A 已 leftover 钉 CreateBoard `runRef` 兄弟信封；JOIN 是 003-B 两键 + runRef。`turnRef` / `planHash` / `budget` 不得 leftover 钉。架构 `classifyPath` 只认 `taskboard/domain/`。路径 `WO-ITEM-09-003-C`。不 import 002-A / 003-A / ITEM-17 产品。003-B 两键信封保持关闭；本刀是新的三键包装信封，不改 003-B 产品。本刀不解 persist / digest / Date / Policy。

## 3. 架构位置与调用链

```text
validatePlanIngestRunV1(LEGAL_C)
→ 根三键
→ extract 003-B 两键
→ validatePlanGraphDraftsV1
→ runRef ExactRef "agent-run"
→ freeze 003-B value + runRef
   或 PLAN_INVALID / 003-B 原样码
```

无 public facade。无 Promise。无 Port。Owner：ITEM-09 Domain。上游：003-B。下游：focused 测试。不跨 ITEM-17。

### 3.1 只读 accepted source

`IngestPlanCommand.runRef`；003-B；002-A `runRef` 兄弟纪律；16-JOIN wrapping COVER leftover-pin parentCheckpointRef；CTR-ITEM-09 `PLAN_INVALID`。禁止发明 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID`。禁止占用 `FX-ITEM-09-001`～`032`。禁止调用 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef`。禁止重冻 003-B。禁止另建 classify。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-B.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-003-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/plan-ingest-run.ts
packages/sdk/test/fixtures/item-09/plan-ingest-run.v1.json
packages/sdk/test/item-09/p0/plan-ingest-run.test.ts
```

禁止改 001-A～D / 002-A～K / 003-A / 003-B 产品函数体。禁止占用 `FX-ITEM-09-001`～`032`。禁止把 003 / 002 / 001 / 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句；主 Session 串行。禁止改 `docs/wyj-verify/`。禁止改 `docs/ox-check/`。禁止 import `session/domain` / `subagent/domain` / `agent/**`。

禁止键：`turnRef` / `planResourceRef` / `planHash` / `budget` / `failurePolicy` / `idempotencyKey` / `boardRef` / `expectedBoardRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

模块职责：根闭集校验；抽出 003-B 两键；in-domain ExactRef leftover；冻结成功值。不复制 003-B 两键校验。不调用 002-A。不调用 003-A。

## 5. Contract

### CTR-ITEM-09-034

**Surface：** `packages/sdk/src/taskboard/domain/plan-ingest-run.ts#validatePlanIngestRunV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen 003-B 成功值 + `runRef`。前两键为 003-B frozen 成功值。`runRef` leftover ExactRef `"agent-run"`。

**稳定错误：** `PLAN_INVALID` 及 003-B 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID` / `PLAN_POLICY_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-09-033`。003-B 回归。不要冻 003 整页。

**版本：** `1`。turnRef / planHash digest / budget / Policy / persist / leftover 钉 failurePolicy / leftover 钉 idempotencyKey / wrapping 002-A leftover-pin nodes / 独立 `{ runRef }` / 整包喂 003-B / 缺 runRef 退回 003-B / 抽出 002-A / dual-required / 标 003 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数，无共享可变状态。幂等：无副作用。失败：稳定码，不抛。崩溃 / 恢复 / 回滚：N/A，无 I/O。不 persist。不算 digest。不解 Date。不钉 turnRef / planHash / budget / failurePolicy / persist。

## 7. 验收

`plan-ingest-run.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-033",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 003-B 两键 + `runRef={kind:"agent-run",id:"run.1",revision:1}` → `ok` |
| `extra-turn` | 根含 `turnRef` → `PLAN_INVALID` |
| `extra-hash` | 根含 `planHash` → `PLAN_INVALID` |
| `missing-run` | 无 `runRef`（003-B 两键）→ `PLAN_INVALID` |
| `missing-nodes` | 有 `runRef`、无 `nodes` → `PLAN_INVALID` |
| `wrong-kind` | `runRef.kind="task-board"` → `PLAN_INVALID` |
| `extra-root` | 根含 `fingerprint` → `PLAN_INVALID` |
| `extra-persist` | 根含 `persist` → `PLAN_INVALID` |

另证：源码必须含 `validatePlanGraphDraftsV1`。源码不得含 `prepareBoardCreateV1` / `validatePlanGraphSizeV1` / `classifyBoardFailurePolicyV1` / `reduceBoardDagV1` / `validateExactRef` / `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `subagent/domain`。003-B 回归仍绿。003-B 合法两键对本刀非法。本刀合法三键对 003-B 非法。002-A 合法 create 作为根对本刀非法。`runRef.revision=-0` 在 focused TS 另证，不进 JSON。不得 leftover 钉 digest / turnRef / budget / failurePolicy / persist。不得 wrapping 002-A leftover-pin nodes。不得 dual-required。不得重冻 003-B。不得冻 003 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/plan-ingest-run.test.ts packages/sdk/test/item-09/p0/plan-graph-drafts.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/plan-ingest-run.ts packages/sdk/test/item-09/p0/plan-ingest-run.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/plan-ingest-run.ts packages/sdk/test/fixtures/item-09/plan-ingest-run.v1.json packages/sdk/test/item-09/p0/plan-ingest-run.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 003-B；抽出两键，不整包喂；不 persist / digest / Date；不发明 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID`；缺 runRef 不得退回 003-B；不调用 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef`；不钉 digest / turnRef / budget / failurePolicy / persist；不 wrapping 002-A leftover-pin nodes；不 dual-required；不重冻 003-B
- [x] legal-min 合法；extra turn/hash/root/persist；missing-run / missing-nodes / wrong-kind 为 `PLAN_INVALID`
- [x] 不改 003-B / 002-A / 003-A 产品；003 / 002 / 001 / 20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 digest / leftover 钉 turnRef / leftover 钉 budget / leftover 钉 failurePolicy / leftover 钉 persist / wrapping 002-A leftover-pin nodes / 调用 002-A 产品 / 独立 `{ runRef }` wrap / 缺 runRef 退回 003-B / dual-required / 重冻 003-B / 另建 classify / 把 003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003 整页保持 blocked。

1. 确认页首 `ready/ready`。
2. 本刀设计关闭不写产品（除本页与文档同步）、不 commit。roadmap 只追加本刀 ready 一句。
3. 实现阶段写 Domain + fixture + focused test，跑 §7。
4. 不得改 003 / 002 / 001 / 20-001 / 31-001 页首为 ready。
