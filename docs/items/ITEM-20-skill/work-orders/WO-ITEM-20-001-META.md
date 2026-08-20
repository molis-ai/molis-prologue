# WO-ITEM-20-001-META Skill register meta 信封 Domain（无 manifest / 无 content / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-META** 唯一开工入口。实现者只读本页、CTR-ITEM-20-039、公共类型 `SkillRegisterInput` 的 `origin`/`provenance`/`licenseId`/`idempotencyKey`、已验收 [`001-K`](./WO-ITEM-20-001-K.md)、15-001-ID / 20-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ origin, provenance, licenseId, idempotencyKey }` → **必须抽出** `{ origin }` 调用 001-K，再钉三身份串。**不是** classify 微 WO。**不是** 001-K 再包一层 origin。**不是** 独立三串 wrap。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** SkillResourceDeclaration。**不是** persist-intent。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY 产品函数体。不得占用 `FX-ITEM-20-001`～`036`。字母名是 **`META`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-META` / `CTR-ITEM-20-039` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-K 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillRegisterMetaV1`。**不覆盖** manifest / content / contentRef / timeout 数值界 / secrets 数组 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-K` `done/accepted`。本刀必须调用 001-K。不得把 `provenance` / `licenseId` / `idempotencyKey` 喂给 001-K。不调用 HEAD / BODY / ENTRY / ID / REQ |
| 直接后继 | leftover Skill update meta 已由 [`WO-ITEM-20-001-UPDATE`](./WO-ITEM-20-001-UPDATE.md) 关闭。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-K origin + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ origin, provenance, licenseId, idempotencyKey }` + 001-K + identity leftover | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 / requiredSecrets 数组 | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` / contentRef | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill register meta 信封 Domain** 半边。不把 001 标 ready。timeout 数值界 / secrets 数组 / persist / manifest 仍开。禁止独立 `{ origin }`。禁止发明 `prologue.skill.input.v1`。禁止发明 `SKILL_REGISTER_INVALID`。

HEAD 已收口 manifest 身份+body 半边，但完整 `SkillManifest` 仍缺 timeout / secrets / resources。本刀不拼 HEAD。公共类型已写死 register 必填 `origin` 与三身份串；`manifest` / 可选 `content` / `contentRef` leftover 未钉完整信封，本刀当 extra。

## 1. 功能与目标

给 Skill register 一条同步 Domain：closed `{ origin, provenance, licenseId, idempotencyKey }` → 冻结四键信封或稳定错误。不读 manifest，不读正文，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`origin`、`provenance`、`licenseId`、`idempotencyKey`。

优先级：根信封 → 抽出 `{ origin }` → `classifySkillOriginV1({ origin })` → leftover 钉三身份串。

- **必须**调用 `classifySkillOriginV1({ origin })`。只传 `{ origin }`。001-K 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `provenance` / `licenseId` / `idempotencyKey` 喂给 001-K（001-K extra-key 会拒；合法四键整包喂 001-K 也会失败）
- **禁止**把同一根对象整包喂给 001-K。这不是薄 concat
- **禁止**独立闭集 `{ origin }`（已是 001-K）。**禁止**独立三串（identity wrap 过薄）
- `provenance` / `licenseId` / `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则给这三串
- extra-key including `manifest` / `content` / `contentRef` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `latest` / `sourceRef` → `SKILL_INVALID_MANIFEST`
- 001-K 合法 `{ origin:"app" }` 出现在根（无三串）→ 本刀 `SKILL_INVALID_MANIFEST`（001-K 会接受该一键；本刀独立可观察）
- 合法三串缺 `origin` → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_REGISTER_INVALID` / `SKILL_ORIGIN_INVALID`。不发 `SKILL_MODE_UNAVAILABLE`
- **禁止** leftover 钉 timeoutMs 数值界、requiredSecrets 数组、SkillResourceDeclaration.maxBytes、allowedToolRefs 数组、content / contentRef
- **禁止**调用 `validateSkillManifestHeadV1` / `validateSkillManifestBodyV1` / `validateSkillManifestIdentityV1` / `validateSkillSourceEntryV1` / `validateSkillSecretRequirementV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ origin, provenance, licenseId, idempotencyKey } }`，递归 freeze。`origin` 用 001-K frozen value。

### 1.2 非目标

manifest；content；contentRef；timeout 数值界；requiredSecrets 数组；persist-intent；独立 `{ origin }`；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillRegisterInput.origin` 与 `provenance` / `licenseId` / `idempotencyKey`。001-K 只收 `{ origin }`，并把其余键当 extra。`manifest` 仍缺 timeout / secrets leftover，本刀当 extra。可选 `content` / `contentRef` leftover 未钉，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。不 import HEAD / ENTRY / plugin Domain。

## 3. 架构位置与调用链

```text
validateSkillRegisterMetaV1({ origin, provenance, licenseId, idempotencyKey })
→ 根四键
→ classifySkillOriginV1({ origin })
→ identity 三串
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillRegisterInput.origin` / `provenance` / `licenseId` / `idempotencyKey`；001-K 三字面；20-001-ID identity leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_REGISTER_INVALID` / `SKILL_ORIGIN_INVALID`。禁止占用 `FX-ITEM-20-001`～`036`。禁止调用 HEAD / ENTRY / ID / REQ 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-K.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-ENTRY.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-META.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/register-meta.ts
packages/sdk/test/fixtures/item-20/register-meta.v1.json
packages/sdk/test/item-20/p0/register-meta.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY 产品函数体。禁止占用 `FX-ITEM-20-001`～`036`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-28 文档或 `data-source/domain` 产品。

禁止键：`manifest` / `content` / `contentRef` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `latest` / `sourceRef`。

## 5. Contract

### CTR-ITEM-20-039

**Surface：** `packages/sdk/src/skill/domain/register-meta.ts#validateSkillRegisterMetaV1`。无 public export。

**输入 / 输出：** closed `{ origin, provenance, licenseId, idempotencyKey }` → frozen `{ origin, provenance, licenseId, idempotencyKey }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_REGISTER_INVALID` / `SKILL_ORIGIN_INVALID` / `SKILL_MODE_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-20-037`。001-K 回归。不要冻 001 整页。

**版本：** `1`。timeout 数值界 / secrets 数组 / persist / 独立 `{ origin }` / 整包喂 001-K / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 manifest / content。不注入。

## 7. 验收

`register-meta.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-037",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `origin="app"` + 三串非空 → `ok` |
| `extra-manifest` | 根含 `manifest` → `SKILL_INVALID_MANIFEST` |
| `extra-content` | 根含 `content` → `SKILL_INVALID_MANIFEST` |
| `missing-origin` | 合法三串、无 `origin` → `SKILL_INVALID_MANIFEST` |
| `missing-key` | 合法 origin + provenance + licenseId、无 `idempotencyKey` → `SKILL_INVALID_MANIFEST` |
| `unknown-origin` | `origin="latest"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `licenseId=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifySkillOriginV1` 调用；不得含 `validateSkillManifestHeadV1` / `validateSkillManifestBodyV1` / `validateSkillManifestIdentityV1` / `validateSkillSourceEntryV1` / `validateSkillSecretRequirementV1` / `SKILL_REGISTER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain` / `prologue.skill.input.v1`。001-K 回归仍绿。合法四键整包喂 001-K 在 focused TS 另证 001-K 拒绝、本刀接受。NUL `provenance`、`origin="git"` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/register-meta.test.ts packages/sdk/test/item-20/p0/origin.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/register-meta.ts packages/sdk/test/item-20/p0/register-meta.test.ts
git diff --check -- packages/sdk/src/skill/domain/register-meta.ts packages/sdk/test/fixtures/item-20/register-meta.v1.json packages/sdk/test/item-20/p0/register-meta.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-K；抽出 `{ origin }`，不整包喂；不调 HEAD / ENTRY / ID / REQ / digest；不发明 `SKILL_REGISTER_INVALID`
- [x] legal-min 合法；extra manifest/content/root；missing-origin / missing-key / unknown-origin / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 独立 `{ origin }` / 整包喂 001-K / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
