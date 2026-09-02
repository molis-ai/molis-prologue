# WO-ITEM-17-001-CHAR spawn characterRef 信封 Domain（无 persist / 无 tag / 无 Date）

> 本页是 ACT-ITEM-17-001 的 **001-CHAR** 唯一开工入口。实现者只读本页、CTR-ITEM-17-030、公共类型 `SpawnSubagentInput` 的 SPAWN 五键 + `characterRef`、已验收 [`001-SPAWN`](./WO-ITEM-17-001-SPAWN.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey, characterRef }` → **必须抽出** SPAWN 五键。**不是** SPAWN 再包一层 budget。**不是** 独立 `{ characterRef }` wrap。**不是** persist。**不是** 发明 kind/codec/fingerprint tag。**不是** 可选缺省退回 SPAWN。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`023`。字母名是 **`CHAR`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-CHAR` / `CTR-ITEM-17-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SPAWN 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSpawnCharacterV1`。**不覆盖** persist / tag / modelResolution / toolAllowlist / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-SPAWN` `done/accepted`。本刀必须调用 SPAWN。不得把 `characterRef` 喂给 SPAWN。**禁止**调用 LINK / BUDGET / FANOUT |
| 直接后继 | leftover `refinement` 仍为本刀 extra。spawn TONE+characterRef 信封已由 [`WO-ITEM-17-001-JOIN`](./WO-ITEM-17-001-JOIN.md) 领取（JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin `refinement`）。leftover spawn persist / modelResolution / toolAllowlist / skillRefs 数组长度 / permissionProfile 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-SPAWN + ExactRef leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 SPAWN 五键 + `characterRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `03` modelResolution / toolAllowlist / skillRefs 数组 / permissionProfile / refinement | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **spawn characterRef 信封 Domain** 半边。不把 001 标 ready。persist 仍开。禁止独立 `{ characterRef }` wrap。禁止可选缺省退回 SPAWN（缺 `characterRef` 必须 `SUBAGENT_ASSIGNMENT_INVALID`，不得当 SPAWN 成功）。禁止发明 `SUBAGENT_CHARACTER_INVALID`。禁止抽出 LINK/BUDGET（走 SPAWN）。禁止 `new Date`。

SPAWN 已收口五键，把 `characterRef` 当 extra（FORBIDDEN 含 `characterRef`）。公共类型写 `characterRef?: ExactRef<"character">`。本刀 leftover 钉该 ExactRef 为新信封必填键。`refinement` extra 仍为本刀 extra。JOIN 抽出 TONE leftover 钉 `characterRef`，不是 wrapping CHAR leftover-pin `refinement`。本刀独立可观察：SPAWN 合法五键对本刀非法。本刀合法六键对 SPAWN 非法。

## 1. 功能与目标

给 spawn 一条同步 Domain：closed 六键 → 抽出 SPAWN 五键，leftover 钉 `characterRef`，冻结 SPAWN 成功值 + `characterRef` 或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好六键：`parentSessionRef`、`parentOperationRef`、`assignmentRef`、`budget`、`idempotencyKey`、`characterRef`。

优先级：根信封 → 抽出 SPAWN 五键 → leftover 钉 `characterRef` ExactRef `"character"`。

- **必须**调用 `prepareSubagentSpawnV1`
- **禁止**把 `characterRef` 放进喂给 SPAWN 的对象
- **禁止**调用 `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSpawnFanoutV1`
- **禁止**独立闭集 `{ characterRef }`
- 抽出对象恰好 `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey }`，新建 frozen 对象，不整包喂
- `characterRef` leftover 钉 `ExactRef<"character">` 三键 `{ kind, id, revision }`：`kind==="character"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `refinement` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`
- SPAWN 合法五键缺 `characterRef` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法六键对 SPAWN 非法（SPAWN extra `characterRef`）
- 不发明 `SUBAGENT_CHARACTER_INVALID`。SPAWN 错误原样（含 `SUBAGENT_BUDGET_INVALID`）
- **禁止** leftover 钉 persist tag / Date / toolAllowlist 数组长度
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ parentLink, budget, idempotencyKey, characterRef } }`，其中前三键为 SPAWN frozen 成功值，`characterRef` leftover frozen。成功值不得含 `modelResolution`。

### 1.2 非目标

persist；tag；modelResolution；toolAllowlist；独立 `{ characterRef }`；整包喂 SPAWN；缺 characterRef 退回 SPAWN；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `characterRef?: ExactRef<"character">`。SPAWN FORBIDDEN 含 `characterRef`。架构 `classifyPath` 只认 `subagent/domain/`。不 import LINK / BUDGET 产品。

## 3. 架构位置与调用链

```text
validateSubagentSpawnCharacterV1({ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey, characterRef })
→ 根六键
→ extract SPAWN 五键
→ prepareSubagentSpawnV1
→ ExactRef character
→ freeze SPAWN value + characterRef 或 SUBAGENT_ASSIGNMENT_INVALID / SPAWN 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SpawnSubagentInput.characterRef`；001-SPAWN；ExactRef leftover；CTR-ITEM-17-001 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_CHARACTER_INVALID`。禁止占用 `FX-ITEM-17-001`～`023`。禁止调用 LINK / BUDGET 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SPAWN.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CHAR.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-JOIN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/spawn-character.ts
packages/sdk/test/fixtures/item-17/spawn-character.v1.json
packages/sdk/test/item-17/p0/spawn-character.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`023`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `refinement` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-030

**Surface：** `packages/sdk/src/subagent/domain/spawn-character.ts#validateSubagentSpawnCharacterV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ parentLink, budget, idempotencyKey, characterRef }`。`parentLink`/`budget`/`idempotencyKey` 为 SPAWN frozen 成功值。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SPAWN 原样码。本切片不发 `SUBAGENT_CHARACTER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-024`。001-SPAWN 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ characterRef }` / 整包喂 SPAWN / 缺 characterRef 退回 SPAWN / leftover 钉 refinement / 调用 LINK/BUDGET / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`spawn-character.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-024",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SPAWN 五键 + `characterRef.kind="character"` `id="ch.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-model` | 根含 `modelResolution` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-character` | 无 `characterRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-budget` | 无 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `characterRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-skills` | 根含 `skillRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `prepareSubagentSpawnV1`。源码不得含 `validateParentLinkV1` / `validateSubagentBudgetV1` / `validateSpawnFanoutV1` / `SUBAGENT_CHARACTER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-SPAWN 回归仍绿。SPAWN 合法五键对本刀非法。本刀合法六键对 SPAWN 非法。`characterRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/spawn-character.test.ts packages/sdk/test/item-17/p0/spawn.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/spawn-character.ts packages/sdk/test/item-17/p0/spawn-character.test.ts
git diff --check -- packages/sdk/src/subagent/domain/spawn-character.ts packages/sdk/test/fixtures/item-17/spawn-character.v1.json packages/sdk/test/item-17/p0/spawn-character.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SPAWN；抽出五键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_CHARACTER_INVALID`；缺 characterRef 不得退回 SPAWN；不调用 LINK / BUDGET
- [x] legal-min 合法；extra hash/model/skills/root；missing-character / missing-budget / wrong-kind 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 SPAWN / LINK / BUDGET 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ characterRef }` / 整包喂 SPAWN / 缺 characterRef 退回 SPAWN / 调用 LINK 或 BUDGET / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
