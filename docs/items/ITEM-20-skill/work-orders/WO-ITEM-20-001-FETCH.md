# WO-ITEM-20-001-FETCH Skill pack fetch 信封 Domain（无 digest / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-FETCH** 唯一开工入口。实现者只读本页、CTR-ITEM-20-050、公共类型 `SkillPackFetchInput` 的 `exactCommit`/`deadlineAt`/`idempotencyKey`、已验收 [`001-EXACT`](./WO-ITEM-20-001-EXACT.md)、001-DEADLINE 时间串 leftover、001-META 身份串 leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ exactCommit, deadlineAt, idempotencyKey }` → **必须抽出** nested `exactCommit` 调用 EXACT。**不是** EXACT 再包一层 packSourceRef。**不是** 独立 `{ exactCommit }` wrap。**不是** `{ exactCommit, deadlineAt }` 过薄两键。**不是** expectedDigest leftover 钉 identity。**不是** Date 解析器。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT 产品函数体。不得占用 `FX-ITEM-20-001`～`047`。字母名是 **`FETCH`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-FETCH` / `CTR-ITEM-20-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + EXACT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillPackFetchInputV1`。**不覆盖** digest / persist / Date / 读 pack / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-EXACT` `done/accepted`。本刀必须调用 EXACT。不得把 `deadlineAt`/`idempotencyKey` 喂给 EXACT。**禁止**调用 RESOLVE / PACK / META / DISCOVER / DEADLINE |
| 直接后继 | leftover finite resume 信封已由 [`WO-ITEM-20-001-RESUME`](./WO-ITEM-20-001-RESUME.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / commitHash digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-EXACT + identity leftover（DEADLINE 时间串 + META 身份串）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ exactCommit, deadlineAt, idempotencyKey }` + EXACT nested + identity leftover | **closed**（本刀 leftover 钉） |
| `02` expectedDigest / commitHash digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / 读 pack | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill pack fetch 信封 Domain** 半边。不把 001 标 ready。digest / persist 仍开。禁止独立 `{ exactCommit }` wrap。禁止两键 `{ exactCommit, deadlineAt }`（过薄）。禁止 leftover 钉 `expectedDigest` / `commitHash` 为 identity。禁止发明 `SKILL_PACK_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 `new Date`。禁止调用 RESOLVE / PACK / META / DEADLINE。

`SkillPackFetchInput` 三 leftover 键已写死；`expectedDigest` 仍 extra。nested `exactCommit` 走已验收 EXACT 三键。本刀独立可观察：EXACT 合法三键作为根对本刀非法。本刀合法三键对 EXACT 非法。

## 1. 功能与目标

给 Skill pack fetch 一条同步 Domain：closed `{ exactCommit, deadlineAt, idempotencyKey }` → 冻结三键信封或稳定错误。不算 digest，不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`exactCommit`、`deadlineAt`、`idempotencyKey`。

优先级：根信封 → `validateSkillPackExactCommitCoreV1(exactCommit)` → leftover 钉 `deadlineAt` identity → leftover 钉 `idempotencyKey` identity。

- **必须**调用 `validateSkillPackExactCommitCoreV1`。只传根 `exactCommit`。EXACT 错误原样返回。**禁止**把 `deadlineAt`/`idempotencyKey` 喂给 EXACT
- **禁止**把同一根对象整包喂给 EXACT。这不是薄 concat
- **禁止**独立闭集 `{ exactCommit }`（EXACT wrap 过薄）。**禁止**独立闭集 `{ exactCommit, deadlineAt }`（过薄）
- `deadlineAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"due.1"`
- `idempotencyKey` leftover 钉同一 identity。测试可用 `"idem.1"`
- extra-key including `expectedDigest` / `commitHash` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `requestedRef` / `abortSignal` / `packSourceRef` → `SKILL_INVALID_MANIFEST`
- EXACT 合法三键作为根 → 本刀 `SKILL_INVALID_MANIFEST`（EXACT 会接受；本刀独立可观察）
- 本刀合法三键对 EXACT 非法（EXACT extra `deadlineAt`/`idempotencyKey`；且根不是 EXACT 三键）
- 不发明 `SKILL_PACK_INVALID` / `SKILL_FETCH_INVALID` / `prologue.skill.input.v1`
- **禁止** leftover 钉 digest 公式、Date 文法、persist-intent tag
- **禁止**调用 `validateSkillPackResolveInputV1` / `validateSkillRegisterPackV1` / `validateSkillRegisterMetaV1` / `validateSkillDiscoveryDeadlineV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `delivery/domain` / `mcp/domain`
- nested ExactRef 读取走 EXACT，本刀不另读 ExactRef

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ exactCommit, deadlineAt, idempotencyKey } }`，递归 freeze。`exactCommit` 用 EXACT frozen value。成功值不得含 `expectedDigest` / `commitHash`。

### 1.2 非目标

digest；persist；Date；独立 `{ exactCommit }`；RESOLVE 三键 wrap；PACK 信封；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillPackFetchInput` 四键，其中 `expectedDigest` 公式未钉故 extra。架构 `classifyPath` 只认 `skill/domain/`。不 import RESOLVE / PACK 产品。

## 3. 架构位置与调用链

```text
validateSkillPackFetchInputV1({ exactCommit, deadlineAt, idempotencyKey })
→ 根三键
→ validateSkillPackExactCommitCoreV1(exactCommit)
→ identity deadlineAt
→ identity idempotencyKey
→ freeze 或 EXACT 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillPackFetchInput` 三 leftover 键；001-EXACT；001-DEADLINE 时间串 leftover；001-META 身份串 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_PACK_INVALID`。禁止占用 `FX-ITEM-20-001`～`047`。禁止调用 RESOLVE / PACK / META / DISCOVER / DEADLINE 产品。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-EXACT.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-FETCH.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/pack-fetch.ts
packages/sdk/test/fixtures/item-20/pack-fetch.v1.json
packages/sdk/test/item-20/p0/pack-fetch.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT 产品函数体。禁止占用 `FX-ITEM-20-001`～`047`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-23 文档或 `artifact/domain` 产品。禁止发明 `prologue.skill.input.v1`。

禁止键：`expectedDigest` / `commitHash` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `requestedRef` / `abortSignal` / `packSourceRef`。

## 5. Contract

### CTR-ITEM-20-050

**Surface：** `packages/sdk/src/skill/domain/pack-fetch.ts#validateSkillPackFetchInputV1`。无 public export。

**输入 / 输出：** closed `{ exactCommit, deadlineAt, idempotencyKey }` → frozen 同三键。`exactCommit` 为 EXACT frozen value。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 EXACT 原样码。本切片不发 `SKILL_PACK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-048`。001-EXACT 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / 独立 `{ exactCommit }` / 两键过薄 / leftover 钉 expectedDigest identity / 调用 RESOLVE/PACK/META / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 pack。不比较先后。

## 7. 验收

`pack-fetch.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-048",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | EXACT 合法 nested + `deadlineAt="due.1"` + `idempotencyKey="idem.1"` → `ok` |
| `extra-digest` | 根含 `expectedDigest` → `SKILL_INVALID_MANIFEST` |
| `extra-persist` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `missing-deadline` | 无 `deadlineAt` → `SKILL_INVALID_MANIFEST` |
| `missing-commit` | 无 `exactCommit` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `exactCommit.packSourceRef.kind="skill-pack"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-deadline` | `deadlineAt=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillPackExactCommitCoreV1` 调用；不得含 `validateSkillPackResolveInputV1` / `validateSkillRegisterPackV1` / `validateSkillRegisterMetaV1` / `validateSkillDiscoveryDeadlineV1` / `new Date` / `SKILL_PACK_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain`。001-EXACT 回归仍绿。EXACT 合法三键作为根对本刀非法。本刀合法三键对 EXACT 非法。`deadlineAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/pack-fetch.test.ts packages/sdk/test/item-20/p0/pack-exact.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/pack-fetch.ts packages/sdk/test/item-20/p0/pack-fetch.test.ts
git diff --check -- packages/sdk/src/skill/domain/pack-fetch.ts packages/sdk/test/fixtures/item-20/pack-fetch.v1.json packages/sdk/test/item-20/p0/pack-fetch.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 EXACT；抽出 nested exactCommit，不整包喂；不 persist / digest / Date；不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`；不 leftover 钉 expectedDigest identity
- [x] legal-min 合法；extra digest/persist/root；missing-deadline / missing-commit / wrong-kind / empty-deadline 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 EXACT / RESOLVE / PACK 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / persist-intent / leftover 钉 expectedDigest identity / 独立 `{ exactCommit }` / 两键过薄 / 调用 RESOLVE/PACK/META / 发明 `prologue.skill.input.v1` / 把 20-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 页首为 ready。
