# WO-ITEM-17-001-TONE spawn refinement 信封 Domain（无 persist / 无 tag / 无 P1 编排）

> 本页是 ACT-ITEM-17-001 的 **001-TONE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-034、公共类型 `SpawnSubagentInput` 的 SPAWN 五键 + `refinement`、已验收 [`001-SPAWN`](./WO-ITEM-17-001-SPAWN.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey, refinement }` → **必须抽出** SPAWN 五键。**不是** SPAWN 再包一层 budget。**不是** 独立 `{ refinement }` wrap。**不是** 抽出 CHAR。**不是** CHAR+refinement 双必填。**不是** persist。**不是** 发明 kind/codec/fingerprint tag。**不是** CTR-ITEM-17-016 P1 detached/full refinement 编排。**不是** 可选缺省退回 SPAWN。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`027`。字母名是 **`TONE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-TONE` / `CTR-ITEM-17-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SPAWN 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSpawnToneV1`。**不覆盖** persist / tag / modelResolution / CHAR / P1 016 编排 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-SPAWN` `done/accepted`。本刀必须调用 SPAWN。不得把 `refinement` 喂给 SPAWN。**禁止**调用 CHAR / LINK / BUDGET / FANOUT / HANDLE |
| 直接后继 | leftover spawn TONE+characterRef 信封已由 [`WO-ITEM-17-001-JOIN`](./WO-ITEM-17-001-JOIN.md) 领取。extra `characterRef` 仍为本刀 extra。CHAR leftover `refinement` 仍为 CHAR extra（JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement）。leftover spawn persist / modelResolution / toolAllowlist / skillRefs 数组长度 / permissionProfile 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-SPAWN + 字面 leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 SPAWN 五键 + `refinement` 字面 leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `03` modelResolution / toolAllowlist / skillRefs 数组 / permissionProfile / CHAR | **out of scope** |
| `04` CTR-ITEM-17-016 P1 detached/full refinement 编排 | **out of scope** |
| `05` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **spawn refinement 信封 Domain** 半边。不把 001 标 ready。persist / modelResolution 仍开。禁止独立 `{ refinement }` wrap。禁止可选缺省退回 SPAWN（缺 `refinement` 必须 `SUBAGENT_ASSIGNMENT_INVALID`，不得当 SPAWN 成功）。禁止发明 `SUBAGENT_TONE_INVALID`。禁止抽出 CHAR（会把 `characterRef` 与 `refinement` 绑成双必填，对公共类型不诚实：两枚彼此可选）。禁止抽出 LINK/BUDGET（走 SPAWN）。禁止 `new Date`。禁止实现 016 P1 编排。

SPAWN 已收口五键，把 `refinement` 当 extra（FORBIDDEN 含 `refinement`）。公共类型写 `refinement?: "off" | "on"`。本刀 leftover 钉该字面为新信封必填键。CHAR 已收口 SPAWN 五键 + `characterRef`，把 `refinement` 当 extra。`characterRef` extra 仍为本刀 extra；wrapping leftover 已由 JOIN 领取。本刀独立可观察：SPAWN 合法五键对本刀非法。本刀合法六键对 SPAWN 非法。CHAR 合法六键对本刀非法。本刀合法六键对 CHAR 非法。

## 1. 功能与目标

给 spawn 一条同步 Domain：closed 六键 → 抽出 SPAWN 五键，leftover 钉 `refinement`，冻结 SPAWN 成功值 + `refinement` 或稳定错误。不 persist，不算 digest，不跑 P1 编排。

### 1.1 leftover 钉

根闭集恰好六键：`parentSessionRef`、`parentOperationRef`、`assignmentRef`、`budget`、`idempotencyKey`、`refinement`。

优先级：根信封 → 抽出 SPAWN 五键 → leftover 钉 `refinement` 二字面。

- **必须**调用 `prepareSubagentSpawnV1`
- **禁止**把 `refinement` 放进喂给 SPAWN 的对象
- **禁止**调用 `validateSubagentSpawnCharacterV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSpawnFanoutV1` / `validateSubagentHandleCoreV1`
- **禁止**独立闭集 `{ refinement }`
- **禁止**抽出 CHAR 六键（`characterRef` extra；与 `refinement` 绑成双必填已否决）
- 抽出对象恰好 `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey }`，新建 frozen 对象，不整包喂
- `refinement` leftover 钉二字面 `off|on`。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。**不**另建 classify。**不**跑 016 编排。测试可用 `"off"`；`"on"` 同样合法
- extra-key including `characterRef` / `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`
- SPAWN 合法五键缺 `refinement` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法六键对 SPAWN 非法（SPAWN extra `refinement`）
- CHAR 合法六键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法六键对 CHAR 非法（CHAR extra `refinement`）
- 不发明 `SUBAGENT_TONE_INVALID` / `SUBAGENT_REFINEMENT_INVALID`。SPAWN 错误原样（含 `SUBAGENT_BUDGET_INVALID`）
- **禁止** leftover 钉 persist tag / Date / modelResolution 键 / toolAllowlist 数组长度
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ parentLink, budget, idempotencyKey, refinement } }`，其中前三键为 SPAWN frozen 成功值，`refinement` leftover frozen。成功值不得含 `characterRef` / `modelResolution`。

### 1.2 非目标

persist；tag；modelResolution；抽出 CHAR；独立 `{ refinement }`；整包喂 SPAWN；缺 refinement 退回 SPAWN；016 P1 编排；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `refinement?: "off" | "on"`。SPAWN FORBIDDEN 含 `refinement`。CHAR FORBIDDEN 含 `refinement`。架构 `classifyPath` 只认 `subagent/domain/`。不 import CHAR / LINK / BUDGET 产品。CTR-ITEM-17-016 仍是 P1，本刀不实现。

## 3. 架构位置与调用链

```text
validateSubagentSpawnToneV1({ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey, refinement })
→ 根六键
→ extract SPAWN 五键
→ prepareSubagentSpawnV1
→ refinement off|on
→ freeze SPAWN value + refinement 或 SUBAGENT_ASSIGNMENT_INVALID / SPAWN 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SpawnSubagentInput.refinement`；001-SPAWN；字面 leftover；CTR-ITEM-17-001 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_TONE_INVALID`。禁止占用 `FX-ITEM-17-001`～`027`。禁止调用 CHAR / LINK / BUDGET 产品。禁止实现 016。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SPAWN.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CHAR.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-TONE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/spawn-tone.ts
packages/sdk/test/fixtures/item-17/spawn-tone.v1.json
packages/sdk/test/item-17/p0/spawn-tone.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`027`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`characterRef` / `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-034

**Surface：** `packages/sdk/src/subagent/domain/spawn-tone.ts#validateSubagentSpawnToneV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ parentLink, budget, idempotencyKey, refinement }`。`parentLink`/`budget`/`idempotencyKey` 为 SPAWN frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SPAWN 原样码。本切片不发 `SUBAGENT_TONE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-028`。001-SPAWN 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ refinement }` / 整包喂 SPAWN / 缺 refinement 退回 SPAWN / 抽出 CHAR / leftover 钉 characterRef / 调用 LINK/BUDGET / 实现 016 / leftover 钉 modelResolution / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不跑 016。

## 7. 验收

`spawn-tone.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-028",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SPAWN 五键 + `refinement="off"` → `ok` |
| `extra-character` | 根含 `characterRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-model` | 根含 `modelResolution` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-refinement` | 无 `refinement` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-budget` | 无 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-tone` | `refinement="full"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `prepareSubagentSpawnV1`。源码不得含 `validateSubagentSpawnCharacterV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSpawnFanoutV1` / `validateSubagentHandleCoreV1` / `SUBAGENT_TONE_INVALID` / `SUBAGENT_REFINEMENT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-SPAWN 回归仍绿。SPAWN 合法五键对本刀非法。本刀合法六键对 SPAWN 非法。CHAR 合法六键对本刀非法。本刀合法六键对 CHAR 非法。`refinement="on"` 在 focused TS 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/spawn-tone.test.ts packages/sdk/test/item-17/p0/spawn.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/spawn-tone.ts packages/sdk/test/item-17/p0/spawn-tone.test.ts
git diff --check -- packages/sdk/src/subagent/domain/spawn-tone.ts packages/sdk/test/fixtures/item-17/spawn-tone.v1.json packages/sdk/test/item-17/p0/spawn-tone.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SPAWN；抽出五键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_TONE_INVALID`；缺 refinement 不得退回 SPAWN；不调用 CHAR / LINK / BUDGET；不实现 016
- [x] legal-min 合法；extra character/model/hash/root；missing-refinement / missing-budget / unknown-tone 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 SPAWN / CHAR / LINK / BUDGET / HANDLE 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ refinement }` / 整包喂 SPAWN / 缺 refinement 退回 SPAWN / 抽出 CHAR / 调用 LINK 或 BUDGET / 实现 016 / leftover 钉 modelResolution / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
