# WO-ITEM-20-001-TURN Skill intent turnRef 信封 Domain（无 hash / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-TURN** 唯一开工入口。实现者只读本页、CTR-ITEM-20-054、公共类型 `SkillIntent` 的 RUN 四键 + `turnRef`、已验收 [`001-RUN`](./WO-ITEM-20-001-RUN.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, skillRef, expiresAt, runRef, turnRef }` → **必须抽出** RUN 四键。**不是** RUN 再包一层 runRef。**不是** 独立 `{ turnRef }` wrap。**不是** leftover 钉 hashes identity。**不是** Date。**不是** persist-intent。**不是** 可选缺省退回 RUN。**不是** 抽出 INTENT。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 / 17-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / 001-H / INTENT / RUN 产品函数体。不得占用 `FX-ITEM-20-001`～`051`。字母名是 **`TURN`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-TURN` / `CTR-ITEM-20-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RUN 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillIntentTurnV1`。**不覆盖** hash digest / persist / Date / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-RUN` `done/accepted`。本刀必须调用 RUN。不得把 `turnRef` 喂给 RUN。**禁止**调用 INTENT / RESUME / 001-H / FETCH |
| 直接后继 | leftover persist-intent / timeout 数值界 / hashes digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-RUN + ExactRef leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 RUN 四键 + `turnRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` ownerFingerprint / argsHash / contentHash / effectivePermissionHash digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 / 17-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill intent turnRef 信封 Domain** 半边。不把 001 标 ready。hash / persist 仍开。禁止独立 `{ turnRef }` wrap。禁止可选缺省退回 RUN（缺 `turnRef` 必须 `SKILL_INVALID_MANIFEST`，不得当 RUN 成功）。禁止发明 `SKILL_INTENT_INVALID`。禁止抽出 INTENT。禁止 `new Date`。

RUN 已收口四键，把 `turnRef` 当 extra（FORBIDDEN 含 `turnRef`）。公共类型写 `turnRef?: ExactRef<"turn">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：RUN 合法四键对本刀非法。本刀合法五键对 RUN 非法。INTENT 合法三键对本刀非法。

## 1. 功能与目标

给 SkillIntent 一条同步 Domain：closed 五键 → 抽出 RUN 四键，leftover 钉 `turnRef`，冻结 RUN 成功值 + `turnRef` 或稳定错误。不算 digest，不解析 Date。

### 1.1 leftover 钉

根闭集恰好五键：`ref`、`skillRef`、`expiresAt`、`runRef`、`turnRef`。

优先级：根信封 → 抽出 RUN 四键 → leftover 钉 `turnRef` ExactRef `"turn"`。

- **必须**调用 `validateSkillIntentRunV1`
- **禁止**把 `turnRef` 放进喂给 RUN 的对象
- **禁止**调用 `validateSkillIntentCoreV1` / `validateFiniteSkillResumeInputV1` / `classifySkillIntentStateV1` / `validateSkillPackFetchInputV1`
- **禁止**独立闭集 `{ turnRef }`
- 抽出对象恰好 `{ ref, skillRef, expiresAt, runRef }`，新建 frozen 对象，不整包喂
- `turnRef` leftover 钉 `ExactRef<"turn">` 三键 `{ kind, id, revision }`：`kind==="turn"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- RUN 合法四键缺 `turnRef` → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法五键对 RUN 非法（RUN extra `turnRef`）
- 不发明 `SKILL_INTENT_INVALID` / `SKILL_RESUME_INVALID` / `SKILL_TURN_INVALID`。不发 `SKILL_INTENT_EXPIRED`
- **禁止** leftover 钉 hash digest 公式、Date 文法、persist-intent、`prologue.skill.input.v1`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `checkpoint/domain` / `plugin/domain` / `subagent/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ ref, skillRef, expiresAt, runRef, turnRef } }`，其中前四键为 RUN frozen 成功值，`turnRef` leftover frozen。成功值不得含 `argsHash` / `state`。

### 1.2 非目标

hash digest；Date；persist；独立 `{ turnRef }`；整包喂 RUN；抽出 INTENT；缺 turnRef 退回 RUN；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillIntent.turnRef?: ExactRef<"turn">`。RUN FORBIDDEN 含 `turnRef`。架构 `classifyPath` 只认 `skill/domain/`。不 import INTENT / RESUME / 001-H 产品。

## 3. 架构位置与调用链

```text
validateSkillIntentTurnV1({ ref, skillRef, expiresAt, runRef, turnRef })
→ 根五键
→ extract RUN 四键
→ validateSkillIntentRunV1
→ ExactRef turn
→ freeze RUN value + turnRef 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillIntent.turnRef`；001-RUN；ExactRef leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_INTENT_INVALID`。禁止占用 `FX-ITEM-20-001`～`051`。禁止调用 INTENT / RESUME / 001-H / FETCH 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RUN.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-TURN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/intent-turn.ts
packages/sdk/test/fixtures/item-20/intent-turn.v1.json
packages/sdk/test/item-20/p0/intent-turn.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / 001-H / INTENT / RUN 产品函数体。禁止占用 `FX-ITEM-20-001`～`051`。禁止把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 / 17-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `delivery/domain` / `checkpoint/domain` / `subagent/domain`。禁止改 ITEM-17 文档或 `subagent/domain` 产品。

禁止键：`ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-054

**Surface：** `packages/sdk/src/skill/domain/intent-turn.ts#validateSkillIntentTurnV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ ref, skillRef, expiresAt, runRef, turnRef }`。前四键为 RUN frozen 成功值。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 RUN 原样码。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED` / `SKILL_TURN_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-052`。001-RUN 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ turnRef }` / 整包喂 RUN / 抽出 INTENT / 缺 turnRef 退回 RUN / 调用 INTENT/RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`intent-turn.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-052",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RUN 四键 + `turnRef.kind="turn"` `id="turn.1"` → `ok` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `extra-owner` | 根含 `ownerFingerprint` → `SKILL_INVALID_MANIFEST` |
| `missing-turn` | 无 `turnRef` → `SKILL_INVALID_MANIFEST` |
| `missing-run` | 无 `runRef` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `turnRef.kind="session"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-state` | 根含 `state` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillIntentRunV1`。源码不得含 `validateSkillIntentCoreV1` / `validateFiniteSkillResumeInputV1` / `classifySkillIntentStateV1` / `validateSkillPackFetchInputV1` / `SKILL_INTENT_INVALID` / `SKILL_TURN_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `delivery/domain` / `checkpoint/domain` / `subagent/domain`。001-RUN 回归仍绿。RUN 合法四键对本刀非法。本刀合法五键对 RUN 非法。`turnRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/intent-turn.test.ts packages/sdk/test/item-20/p0/intent-run.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/intent-turn.ts packages/sdk/test/item-20/p0/intent-turn.test.ts
git diff --check -- packages/sdk/src/skill/domain/intent-turn.ts packages/sdk/test/fixtures/item-20/intent-turn.v1.json packages/sdk/test/item-20/p0/intent-turn.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RUN；抽出四键，不整包喂；不 persist / digest / Date；不发明 `SKILL_INTENT_INVALID` / `SKILL_TURN_INVALID`；缺 turnRef 不得退回 RUN；不调用 INTENT / RESUME / 001-H
- [x] legal-min 合法；extra hash/owner/root/state；missing-turn / missing-run / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 RUN / INTENT / RESUME / 001-H 产品；20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 / 17-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / persist-intent / 独立 `{ turnRef }` / 整包喂 RUN / 抽出 INTENT / 缺 turnRef 退回 RUN / 调用 INTENT 或 RESUME 或 001-H / 把 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 / 17-001 页首为 ready。
