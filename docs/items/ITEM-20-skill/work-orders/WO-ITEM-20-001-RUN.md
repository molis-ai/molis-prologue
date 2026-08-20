# WO-ITEM-20-001-RUN Skill intent runRef 信封 Domain（无 hash / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-RUN** 唯一开工入口。实现者只读本页、CTR-ITEM-20-053、公共类型 `SkillIntent` 的 INTENT 三键 + `runRef`、已验收 [`001-INTENT`](./WO-ITEM-20-001-INTENT.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, skillRef, expiresAt, runRef }` → **必须抽出** INTENT 三键。**不是** INTENT 再包一层 expiresAt。**不是** 独立 `{ runRef }` wrap。**不是** leftover 钉 hashes identity。**不是** Date。**不是** persist-intent。**不是** 可选缺省退回 INTENT。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / 001-H / INTENT 产品函数体。不得占用 `FX-ITEM-20-001`～`050`。字母名是 **`RUN`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-RUN` / `CTR-ITEM-20-053` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + INTENT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillIntentRunV1`。**不覆盖** hash digest / turnRef / persist / Date / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-INTENT` `done/accepted`。本刀必须调用 INTENT。不得把 `runRef` 喂给 INTENT。**禁止**调用 RESUME / 001-H / FETCH |
| 直接后继 | leftover Skill intent turnRef 信封已由 [`WO-ITEM-20-001-TURN`](./WO-ITEM-20-001-TURN.md) 领取。leftover persist-intent / timeout 数值界 / hashes digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 / 17-001 标 ready |
| 迁移分类 | `适配复用` 001-INTENT + ExactRef leftover 纪律；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 INTENT 三键 + `runRef` ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` ownerFingerprint / argsHash / contentHash / effectivePermissionHash digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill intent runRef 信封 Domain** 半边。不把 001 标 ready。hash / persist 仍开。禁止独立 `{ runRef }` wrap。禁止可选缺省退回 INTENT（缺 `runRef` 必须 `SKILL_INVALID_MANIFEST`，不得当 INTENT 成功）。禁止发明 `SKILL_INTENT_INVALID`。禁止抽出 RESUME。禁止 `new Date`。

INTENT 已收口三键，把 `runRef` 当 extra（FORBIDDEN 含 `runRef`）。公共类型写 `runRef?: ExactRef<"agent-run">`。本刀 leftover 钉该 ExactRef 为新信封必填键。本刀独立可观察：INTENT 合法三键对本刀非法。本刀合法四键对 INTENT 非法。RESUME 合法三键对本刀非法。

## 1. 功能与目标

给 SkillIntent 一条同步 Domain：closed 四键 → 抽出 INTENT 三键，leftover 钉 `runRef`，冻结 INTENT 成功值 + `runRef` 或稳定错误。不算 digest，不读 turnRef，不解析 Date。

### 1.1 leftover 钉

根闭集恰好四键：`ref`、`skillRef`、`expiresAt`、`runRef`。

优先级：根信封 → 抽出 INTENT 三键 → leftover 钉 `runRef` ExactRef `"agent-run"`。

- **必须**调用 `validateSkillIntentCoreV1`
- **禁止**把 `runRef` 放进喂给 INTENT 的对象
- **禁止**调用 `validateFiniteSkillResumeInputV1` / `classifySkillIntentStateV1` / `validateSkillPackFetchInputV1`
- **禁止**独立闭集 `{ runRef }`
- 抽出对象恰好 `{ ref, skillRef, expiresAt }`，新建 frozen 对象，不整包喂
- `runRef` leftover 钉 `ExactRef<"agent-run">` 三键 `{ kind, id, revision }`：`kind==="agent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- extra-key including `turnRef` / `ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- INTENT 合法三键缺 `runRef` → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法四键对 INTENT 非法（INTENT extra `runRef`）
- 不发明 `SKILL_INTENT_INVALID` / `SKILL_RESUME_INVALID`。不发 `SKILL_INTENT_EXPIRED`
- **禁止** leftover 钉 hash digest 公式、Date 文法、persist-intent、`prologue.skill.input.v1`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `checkpoint/domain` / `plugin/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ ref, skillRef, expiresAt, runRef } }`，其中前三键为 INTENT frozen 成功值，`runRef` leftover frozen。成功值不得含 `argsHash` / `turnRef` / `state`。

### 1.2 非目标

hash digest；turnRef；Date；persist；独立 `{ runRef }`；整包喂 INTENT；缺 runRef 退回 INTENT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillIntent.runRef?: ExactRef<"agent-run">`。INTENT FORBIDDEN 含 `runRef`。架构 `classifyPath` 只认 `skill/domain/`。不 import RESUME / 001-H 产品。

## 3. 架构位置与调用链

```text
validateSkillIntentRunV1({ ref, skillRef, expiresAt, runRef })
→ 根四键
→ extract INTENT 三键
→ validateSkillIntentCoreV1
→ ExactRef agent-run
→ freeze INTENT value + runRef 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillIntent.runRef`；001-INTENT；ExactRef leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_INTENT_INVALID`。禁止占用 `FX-ITEM-20-001`～`050`。禁止调用 RESUME / 001-H / FETCH 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INTENT.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RUN.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/intent-run.ts
packages/sdk/test/fixtures/item-20/intent-run.v1.json
packages/sdk/test/item-20/p0/intent-run.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / 001-H / INTENT 产品函数体。禁止占用 `FX-ITEM-20-001`～`050`。禁止把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`turnRef` / `ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-053

**Surface：** `packages/sdk/src/skill/domain/intent-run.ts#validateSkillIntentRunV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{ ref, skillRef, expiresAt, runRef }`。前三键为 INTENT frozen 成功值。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 INTENT 原样码。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED`。

**Mock / 消费方：** focused `FX-ITEM-20-051`。001-INTENT 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ runRef }` / 整包喂 INTENT / 缺 runRef 退回 INTENT / 调用 RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`intent-run.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-051",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | INTENT 三键 + `runRef.kind="agent-run"` `id="run.1"` → `ok` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `extra-turn` | 根含 `turnRef` → `SKILL_INVALID_MANIFEST` |
| `missing-run` | 无 `runRef` → `SKILL_INVALID_MANIFEST` |
| `missing-expiry` | 无 `expiresAt` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `runRef.kind="session"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-state` | 根含 `state` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillIntentCoreV1`。源码不得含 `validateFiniteSkillResumeInputV1` / `classifySkillIntentStateV1` / `validateSkillPackFetchInputV1` / `SKILL_INTENT_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `delivery/domain` / `checkpoint/domain`。001-INTENT 回归仍绿。INTENT 合法三键对本刀非法。本刀合法四键对 INTENT 非法。`runRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/intent-run.test.ts packages/sdk/test/item-20/p0/intent-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/intent-run.ts packages/sdk/test/item-20/p0/intent-run.test.ts
git diff --check -- packages/sdk/src/skill/domain/intent-run.ts packages/sdk/test/fixtures/item-20/intent-run.v1.json packages/sdk/test/item-20/p0/intent-run.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 INTENT；抽出三键，不整包喂；不 persist / digest / Date；不发明 `SKILL_INTENT_INVALID`；缺 runRef 不得退回 INTENT；不调用 RESUME / 001-H
- [x] legal-min 合法；extra hash/turn/root/state；missing-run / missing-expiry / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 INTENT / RESUME / 001-H 产品；20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / persist-intent / 独立 `{ runRef }` / 整包喂 INTENT / 缺 runRef 退回 INTENT / 调用 RESUME 或 001-H / 把 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 页首为 ready。
