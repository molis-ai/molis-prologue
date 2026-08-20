# WO-ITEM-20-001-INTENT Skill intent 核心信封 Domain（无 hash / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-INTENT** 唯一开工入口。实现者只读本页、CTR-ITEM-20-052、公共类型 `SkillIntent` 的 `ref`/`skillRef`/`expiresAt`、已验收 [`001-RESUME`](./WO-ITEM-20-001-RESUME.md) ExactRef+identity leftover、[`001-H`](./WO-ITEM-20-001-H.md) 四字面 classify（本刀 **禁止** 调用：SkillIntent 无 `state`；001-H FORBIDDEN 含 `expiresAt`）、22-001-TICKET 三键 leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, skillRef, expiresAt }` → leftover 钉两枚 ExactRef + 时间串 identity。**不是** RESUME 再包一层 runRef。**不是** 独立 `{ ref }` wrap。**不是** 两键 `{ ref, skillRef }`。**不是** leftover 钉 hashes identity。**不是** Date。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / 001-H 产品函数体。不得占用 `FX-ITEM-20-001`～`049`。字母名是 **`INTENT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-INTENT` / `CTR-ITEM-20-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + RESUME 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillIntentCoreV1`。**不覆盖** hash digest / runRef / persist / Date / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-RESUME` `done/accepted`。本刀 **禁止** 调用 RESUME / FETCH / EXACT / PACK / 001-H / 001-G（intent 无 runRef / state） |
| 直接后继 | leftover Skill intent runRef 信封已由 [`WO-ITEM-20-001-RUN`](./WO-ITEM-20-001-RUN.md) 领取。leftover turnRef ExactRef / persist-intent / timeout 数值界 / hashes digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` TICKET 三键 leftover + ExactRef leftover + 时间串 identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ ref, skillRef, expiresAt }` + ExactRef leftover + identity leftover | **closed**（本刀 leftover 钉） |
| `02` ownerFingerprint / argsHash / contentHash / effectivePermissionHash digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill intent 核心信封 Domain** 半边。不把 001 标 ready。hash / persist 仍开。禁止独立 `{ ref }`。禁止两键 `{ ref, skillRef }`（已否决过薄）。禁止 leftover 钉 hashes identity。禁止发明 `SKILL_INTENT_INVALID`。禁止 `new Date`。禁止调用 RESUME / 001-H。禁止缺 `expiresAt` 退回两键。

RESUME 已收口 `{ runRef, expectedRevision, idempotencyKey }`，把 `expiresAt` 当 extra。001-H 已收口 `{ state }`，FORBIDDEN 含 `expiresAt`。公共类型 `SkillIntent` 可钉的 leftover 是两枚 ExactRef + `expiresAt`；四枚 hash 公式未钉，必须 extra。本刀独立可观察：RESUME 合法三键对本刀非法。本刀合法三键对 RESUME 非法。001-H 合法 `{ state }` 对本刀非法。本刀合法三键对 001-H 非法。缺 `expiresAt` 不得当两键成功。

## 1. 功能与目标

给 Skill prepareIntent 一条同步 Domain：closed `{ ref, skillRef, expiresAt }` → 冻结三键信封或稳定错误。不算 digest，不读 runRef，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`ref`、`skillRef`、`expiresAt`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"skill-intent"` → leftover 钉 `skillRef` ExactRef `"skill"` → leftover 钉 `expiresAt` identity。

- **禁止**调用 `validateFiniteSkillResumeInputV1` / `validateSkillPackFetchInputV1` / `classifySkillIntentStateV1` / `classifySkillStateV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）。**禁止**独立闭集 `{ ref, skillRef }`（已否决过薄两键）
- `ref` leftover 钉 `ExactRef<"skill-intent">` 三键 `{ kind, id, revision }`：`kind==="skill-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `skillRef` leftover 钉 `ExactRef<"skill">` 同形，`kind==="skill"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expiresAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"exp.1"`
- extra-key including `runRef` / `turnRef` / `ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- RESUME 合法三键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 001-H 合法 `{ state }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法三键对 RESUME / 001-H 非法
- 缺 `expiresAt` → `SKILL_INVALID_MANIFEST`，不得退回 `{ ref, skillRef }`
- 不发明 `SKILL_INTENT_INVALID` / `SKILL_RESUME_INVALID`。不发 `SKILL_INTENT_EXPIRED`
- **禁止** leftover 钉 hash digest 公式、Date 文法、persist-intent、`prologue.skill.input.v1`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `delivery/domain` / `artifact/domain` / `ui-control/domain` / `checkpoint/domain` / `plugin/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ ref, skillRef, expiresAt } }`，递归 freeze。成功值不得含 `argsHash` / `state` / `runRef`。

### 1.2 非目标

hash digest；runRef/turnRef；Date；persist；独立 `{ ref }`；两键 `{ ref, skillRef }`；调用 RESUME / 001-H；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillIntent.ref`/`skillRef`/`expiresAt`。四枚 hash 公式未钉，保持 extra。架构 `classifyPath` 只认 `skill/domain/`。不 import RESUME / 001-H 产品。

## 3. 架构位置与调用链

```text
validateSkillIntentCoreV1({ ref, skillRef, expiresAt })
→ 根三键
→ ExactRef skill-intent
→ ExactRef skill
→ identity expiresAt
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillIntent` 三 leftover 键；22-001-TICKET 三键 leftover；RESUME ExactRef leftover；31-001-EXPIRE / 29-001-TIME 时间串 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_INTENT_INVALID`。禁止占用 `FX-ITEM-20-001`～`049`。禁止调用 RESUME / FETCH / 001-H 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RESUME.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-H.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-INTENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/intent-core.ts
packages/sdk/test/fixtures/item-20/intent-core.v1.json
packages/sdk/test/item-20/p0/intent-core.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME 产品函数体。禁止占用 `FX-ITEM-20-001`～`049`。禁止把 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`runRef` / `turnRef` / `ownerFingerprint` / `argsHash` / `contentHash` / `effectivePermissionHash` / `state` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-052

**Surface：** `packages/sdk/src/skill/domain/intent-core.ts#validateSkillIntentCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, skillRef, expiresAt }` → frozen 同三键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED` / `SKILL_RESUME_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-050`。001-RESUME 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ ref }` / 两键 `{ ref, skillRef }` / 缺 expiresAt 退回两键 / 调用 RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`intent-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-050",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `ref.kind="skill-intent"` + `skillRef.kind="skill"` + `expiresAt="exp.1"` → `ok` |
| `extra-hash` | 根含 `argsHash` → `SKILL_INVALID_MANIFEST` |
| `extra-run` | 根含 `runRef` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `ref` → `SKILL_INVALID_MANIFEST` |
| `missing-expiry` | 无 `expiresAt` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `ref.kind="session"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `empty-expiry` | `expiresAt=""` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateFiniteSkillResumeInputV1` / `classifySkillIntentStateV1` / `validateSkillPackFetchInputV1` / `SKILL_INTENT_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `delivery/domain` / `checkpoint/domain`。001-RESUME 回归仍绿。RESUME 合法三键对本刀非法。本刀合法三键对 RESUME 非法。001-H 合法 `{ state }` 对本刀非法。`ref.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/intent-core.test.ts packages/sdk/test/item-20/p0/resume-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/intent-core.ts packages/sdk/test/item-20/p0/intent-core.test.ts
git diff --check -- packages/sdk/src/skill/domain/intent-core.ts packages/sdk/test/fixtures/item-20/intent-core.v1.json packages/sdk/test/item-20/p0/intent-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 RESUME / 001-H / digest / Date；不发明 `SKILL_INTENT_INVALID`；不解 hash / persist
- [x] legal-min 合法；extra hash/run/root；missing-ref / missing-expiry / wrong-kind / empty-expiry 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 RESUME / 001-H / FETCH 产品；20-001 / 22-001-A / 31-001 / 29-001 / 23-001-A / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / Date 解析 / persist-intent / 独立 `{ ref }` / 两键 `{ ref, skillRef }` / 缺 expiresAt 退回两键 / 调用 RESUME 或 001-H / 把 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 21-001-A / 31-001 / 29-001 / 23-001-A / 28-001 / 16-001 页首为 ready。
