# WO-ITEM-20-001-REWRITE Skill update pack 信封 Domain（无 persist / 无 content / 无 origin）

> 本页是 ACT-ITEM-20-001 的 **001-REWRITE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-044、公共类型 `SkillUpdateInput` 的 `skillRef`/`expectedRevision`/`provenance`/`licenseId`/`idempotencyKey`/`manifest`、已验收 [`001-UPDATE`](./WO-ITEM-20-001-UPDATE.md)、[`001-HEAD`](./WO-ITEM-20-001-HEAD.md)、已验收 [`001-PACK`](./WO-ITEM-20-001-PACK.md) 抽出纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }` → **必须抽出** UPDATE 五键与 HEAD 七键。**不是** UPDATE 再包一层 manifest。**不是** PACK 再包一层 origin。**不是** 把同一对象整包喂给 UPDATE/HEAD。**不是** persist-intent。**不是** `content`/`contentRef` 可选 fallback。**不是** timeout 数值界。**不是** secrets 数组。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK 产品函数体。不得占用 `FX-ITEM-20-001`～`041`。字母名是 **`REWRITE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-REWRITE` / `CTR-ITEM-20-044` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + UPDATE 12/12 + HEAD 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillUpdatePackV1`。**不覆盖** persist / content / contentRef / origin / timeout 数值界 / secrets 数组 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-UPDATE` / `WO-ITEM-20-001-HEAD` / `WO-ITEM-20-001-PACK` `done/accepted`。本刀必须调用 UPDATE / HEAD。不得把 `manifest` 喂给 UPDATE。不得把 UPDATE 五键喂给 HEAD。**禁止**调用 META / PACK（update 无 `origin`，不得发明 origin） |
| 直接后继 | leftover Skill snapshot status 信封已由 [`WO-ITEM-20-001-STATUS`](./WO-ITEM-20-001-STATUS.md) 领取。leftover contentRef 已由 [`WO-ITEM-20-001-PATCH`](./WO-ITEM-20-001-PATCH.md) 验收。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / fingerprint digest / content identity 仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-UPDATE + 001-HEAD；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }` + UPDATE + HEAD | **closed**（本刀 leftover 钉） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` content / contentRef 可选 fallback / timeout 数值界 / secrets 数组 | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill update pack 信封 Domain** 半边。不把 001 标 ready。persist 仍开。禁止独立 `{ manifest }` wrap。禁止发明 `SKILL_UPDATE_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止调用 META / PACK。

UPDATE 已收口五键，把 `manifest` 当 extra。HEAD 已收口七键。PACK 已收口 register 五键含 `origin`。`SkillUpdateInput` 六键（五 meta + `manifest`）已写死。`content`/`contentRef` 可选，本刀 extra，禁止缺省退回 REWRITE。本刀独立可观察：UPDATE 合法五键对本刀非法；PACK 合法五键对本刀非法。

## 1. 功能与目标

给 Skill update 一条同步 Domain：closed `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }` → 冻结六键信封或稳定错误。不 persist，不读 content，不发明 origin。

### 1.1 leftover 钉

根闭集恰好六键：`skillRef`、`expectedRevision`、`provenance`、`licenseId`、`idempotencyKey`、`manifest`。

优先级：根信封 → 抽出 UPDATE 五键 → `validateSkillUpdateMetaV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey })` → 抽出嵌套 HEAD 七键 → `validateSkillManifestHeadV1({ schemaVersion, id, version, description, execution, idempotency, trigger })`。

- **必须**调用 `validateSkillUpdateMetaV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey })`。只传这五键。UPDATE 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `manifest` 喂给 UPDATE
- **必须**调用 `validateSkillManifestHeadV1` 且只传 HEAD 七键。HEAD 错误原样返回（`SKILL_INVALID_MANIFEST`，以及 HEAD/BODY 可能返回的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。**禁止**把 UPDATE 五键喂给 HEAD
- **禁止**把同一根对象整包喂给 UPDATE 或 HEAD。这不是薄 concat
- 嵌套 `manifest` 闭集恰好 HEAD 七键：`schemaVersion`、`id`、`version`、`description`、`execution`、`idempotency`、`trigger`。extra 含 `timeoutMs` / `requiredSecrets` / `permissions` → `SKILL_INVALID_MANIFEST`。抽出这七键再喂 HEAD
- **禁止**独立闭集 `{ manifest }`（HEAD 已验收）。**禁止**独立 UPDATE 五键 wrap（UPDATE 已验收）
- **禁止**调用 `validateSkillRegisterMetaV1` / `validateSkillRegisterPackV1` / `validateSkillUnregisterMetaV1`（无 origin；不是 register pack）
- extra-key including `content` / `contentRef` / `origin` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- UPDATE 合法五键缺 `manifest` → 本刀 `SKILL_INVALID_MANIFEST`（UPDATE 会接受；本刀独立可观察）
- PACK 合法五键（含 `origin` + `manifest`）→ 本刀 `SKILL_INVALID_MANIFEST`（PACK 会接受；本刀独立可观察）
- HEAD 合法七键作为根 → 本刀 `SKILL_INVALID_MANIFEST`（HEAD 会接受；本刀独立可观察）
- 本刀合法六键对 UPDATE 非法（UPDATE extra `manifest`）；对 PACK 非法（PACK extra `skillRef`，缺 `origin`）
- **禁止**可选 `{ contentRef }` 缺省退回 REWRITE。`content` / `contentRef` extra
- 不发明 `SKILL_UPDATE_INVALID` / `SKILL_REWRITE_INVALID`。不发明 `prologue.skill.input.v1`
- **禁止** leftover 钉 timeoutMs 数值界、requiredSecrets 数组、SkillResourceDeclaration.maxBytes
- **禁止**调用 `validateSkillManifestIdentityV1` / `validateSkillManifestBodyV1` / `sha256Digest` / `new Date` / persist（ID/BODY 只经 HEAD）
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest } }`，递归 freeze。五键用 UPDATE frozen value。`manifest` 用 HEAD frozen 七键。

### 1.2 非目标

persist-intent；`prologue.skill.input.v1`；content；contentRef；origin；timeout 数值界；secrets 数组；独立 `{ manifest }`；调用 PACK/META；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillUpdateInput` 的 UPDATE 五键 + `manifest: SkillManifest`。UPDATE 把 `manifest` 当 extra。HEAD 闭集七键；timeout/secrets 对 HEAD extra。PACK 是 register（有 origin 无 skillRef）。本刀只组合 UPDATE 与 HEAD，不 persist，不发明 origin。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillUpdatePackV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest })
→ 根六键
→ validateSkillUpdateMetaV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey })
→ validateSkillManifestHeadV1(HEAD 七键)
→ freeze 或 UPDATE/HEAD 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillUpdateInput` 六键；001-UPDATE；001-HEAD；001-PACK 抽出纪律；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_REWRITE_INVALID`。禁止占用 `FX-ITEM-20-001`～`041`。禁止调用 META / PACK / persist。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-PACK.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-UPDATE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-REWRITE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/update-pack.ts
packages/sdk/test/fixtures/item-20/update-pack.v1.json
packages/sdk/test/item-20/p0/update-pack.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK 产品函数体。禁止占用 `FX-ITEM-20-001`～`041`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`content` / `contentRef` / `origin` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-044

**Surface：** `packages/sdk/src/skill/domain/update-pack.ts#validateSkillUpdatePackV1`。无 public export。

**输入 / 输出：** closed `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }` → frozen 同六键。`manifest` 为 HEAD 七键。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 HEAD 原样码。本切片不发 `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-042`。001-UPDATE / 001-HEAD 回归。不要冻 001 整页。

**版本：** `1`。persist / `prologue.skill.input.v1` / content fallback / 独立 `{ manifest }` / 整包喂 UPDATE/HEAD / 调用 PACK/META / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`update-pack.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-042",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | UPDATE 合法五键 + HEAD 合法 INLINE 七键 `manifest` → `ok` |
| `extra-content` | 根含 `content` → `SKILL_INVALID_MANIFEST` |
| `extra-origin` | 根含 `origin` → `SKILL_INVALID_MANIFEST` |
| `missing-manifest` | UPDATE 合法五键、无 `manifest` → `SKILL_INVALID_MANIFEST` |
| `missing-key` | 无 `idempotencyKey` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `skillRef.kind="tool"` → `SKILL_INVALID_MANIFEST`（UPDATE 错误原样） |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `manifest.id=""` → `SKILL_INVALID_MANIFEST`（HEAD 错误原样） |

另证：源码含 `validateSkillUpdateMetaV1` / `validateSkillManifestHeadV1` 调用；不得含 `validateSkillRegisterMetaV1` / `validateSkillRegisterPackV1` / `prologue.skill.input.v1` / `SKILL_REWRITE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain`。001-UPDATE / 001-HEAD 回归仍绿。UPDATE 合法五键对本刀非法。PACK 合法五键对本刀非法。HEAD 合法七键作为根对本刀非法。本刀合法六键对 UPDATE 非法。`expectedRevision=-0`、`skillRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/update-pack.test.ts packages/sdk/test/item-20/p0/update-meta.test.ts packages/sdk/test/item-20/p0/manifest-head.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/update-pack.ts packages/sdk/test/item-20/p0/update-pack.test.ts
git diff --check -- packages/sdk/src/skill/domain/update-pack.ts packages/sdk/test/fixtures/item-20/update-pack.v1.json packages/sdk/test/item-20/p0/update-pack.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 UPDATE / HEAD；抽出子集，不整包喂；不 persist / digest；不发明 `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1`；不调 PACK / META
- [x] legal-min 合法；extra content/origin/root；missing-manifest / missing-key / wrong-kind / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 UPDATE / HEAD / PACK 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / `prologue.skill.input.v1` / content fallback / 独立 `{ manifest }` / 整包喂 UPDATE/HEAD / 调用 PACK/META / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
