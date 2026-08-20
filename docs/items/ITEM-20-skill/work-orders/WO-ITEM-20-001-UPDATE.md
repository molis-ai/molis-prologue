# WO-ITEM-20-001-UPDATE Skill update meta 信封 Domain（无 manifest / 无 content / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-UPDATE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-040、公共类型 `SkillUpdateInput` 的 `skillRef`/`expectedRevision`/`provenance`/`licenseId`/`idempotencyKey`、已验收 [`001-META`](./WO-ITEM-20-001-META.md) 三串 leftover、20-001-CAP ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }` → leftover 钉 ExactRef + revision + 三身份串。**不是** META 再包一层 origin。**不是** 独立 `{ skillRef }` ExactRef wrap。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist-intent。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META 产品函数体。不得占用 `FX-ITEM-20-001`～`037`。字母名是 **`UPDATE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-UPDATE` / `CTR-ITEM-20-040` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-META 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillUpdateMetaV1`。**不覆盖** manifest / content / contentRef / timeout 数值界 / secrets 数组 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-META` `done/accepted`。本刀 **禁止** 调用 META / HEAD / ID（update 无 `origin`，不得发明 origin）。不调用 ENTRY / REQ |
| 直接后继 | leftover Skill unregister meta 已由 [`WO-ITEM-20-001-UNREGISTER`](./WO-ITEM-20-001-UNREGISTER.md) 关闭。leftover Skill update pack 信封已由 [`WO-ITEM-20-001-REWRITE`](./WO-ITEM-20-001-REWRITE.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + META 三串 identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }` + ExactRef `skill` + identity leftover | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 / requiredSecrets 数组 | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` / contentRef | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill update meta 信封 Domain** 半边。不把 001 标 ready。timeout 数值界 / secrets 数组 / persist / manifest 仍开。禁止独立 `{ skillRef }`。禁止发明 `prologue.skill.input.v1`。禁止发明 `SKILL_UPDATE_INVALID`。禁止调用 META（不得补 `origin`）。

META 已收口 register 的 origin+三串。`SkillUpdateInput` 另有必填 `skillRef` + `expectedRevision`，无 origin。完整 `manifest` 仍缺 timeout / secrets leftover，本刀当 extra。

## 1. 功能与目标

给 Skill update 一条同步 Domain：closed `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }` → 冻结五键信封或稳定错误。不读 manifest，不读正文，不 persist。

### 1.1 leftover 钉

根闭集恰好五键：`skillRef`、`expectedRevision`、`provenance`、`licenseId`、`idempotencyKey`。

优先级：根信封 → leftover 钉 `skillRef` ExactRef `"skill"` → leftover 钉 `expectedRevision` → leftover 钉三身份串。

- **禁止**调用 `validateSkillRegisterMetaV1`（update 无 `origin`，不得发明 origin 再喂 META）
- **禁止**调用 `validateSkillManifestHeadV1` / `validateSkillManifestIdentityV1`（`manifest` extra）
- **禁止**独立闭集 `{ skillRef }`（ExactRef wrap 过薄）
- `skillRef` leftover 钉 `ExactRef<"skill">` 三键 `{ kind, id, revision }`：`kind==="skill"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`（与 ExactRef revision 同界；不是 identity 串）
- `provenance` / `licenseId` / `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则给这三串
- extra-key including `manifest` / `content` / `contentRef` / `origin` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- META 合法四键 `{ origin, provenance, licenseId, idempotencyKey }` 出现在根（无 `skillRef`）→ 本刀 `SKILL_INVALID_MANIFEST`（META 会接受该四键；本刀独立可观察）
- 合法 `skillRef` + revision 缺三串 → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_UPDATE_INVALID` / `SKILL_REF_INVALID`。不发 `SKILL_REVISION_CONFLICT`（那是 CAS/service）
- **禁止** leftover 钉 timeoutMs 数值界、requiredSecrets 数组、SkillResourceDeclaration.maxBytes、content / contentRef
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `delivery/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey } }`，递归 freeze。

### 1.2 非目标

manifest；content；contentRef；timeout 数值界；requiredSecrets 数组；persist-intent；独立 `{ skillRef }`；调用 META；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillUpdateInput.skillRef` / `expectedRevision` / 三身份串。META 闭集含 `origin`，update 没有 origin。`manifest` 仍缺 timeout / secrets leftover，本刀当 extra。可选 `content` / `contentRef` leftover 未钉，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。不 import META / HEAD / plugin Domain。

## 3. 架构位置与调用链

```text
validateSkillUpdateMetaV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey })
→ 根五键
→ ExactRef skill
→ expectedRevision 正整数
→ identity 三串
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillUpdateInput.skillRef` / `expectedRevision` / `provenance` / `licenseId` / `idempotencyKey`；20-001-CAP ExactRef leftover；001-META 三串 identity leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_UPDATE_INVALID`。禁止占用 `FX-ITEM-20-001`～`037`。禁止调用 META / HEAD / ID / REQ 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-META.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-UPDATE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/update-meta.ts
packages/sdk/test/fixtures/item-20/update-meta.v1.json
packages/sdk/test/item-20/p0/update-meta.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META 产品函数体。禁止占用 `FX-ITEM-20-001`～`037`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`manifest` / `content` / `contentRef` / `origin` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-040

**Surface：** `packages/sdk/src/skill/domain/update-meta.ts#validateSkillUpdateMetaV1`。无 public export。

**输入 / 输出：** closed `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }` → frozen 同五键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_UPDATE_INVALID` / `SKILL_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-20-038`。001-META 回归。不要冻 001 整页。

**版本：** `1`。timeout 数值界 / secrets 数组 / persist / 独立 `{ skillRef }` / 调用 META / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 manifest / content。不注入。不做 CAS。

## 7. 验收

`update-meta.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-038",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `skillRef.kind="skill"` + revision 1 + `expectedRevision=1` + 三串非空 → `ok` |
| `extra-manifest` | 根含 `manifest` → `SKILL_INVALID_MANIFEST` |
| `extra-origin` | 根含 `origin` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `skillRef` → `SKILL_INVALID_MANIFEST` |
| `missing-key` | 无 `idempotencyKey` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `skillRef.kind="tool"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `licenseId=""` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillRegisterMetaV1` / `validateSkillManifestHeadV1` / `validateSkillManifestIdentityV1` / `SKILL_UPDATE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain` / `prologue.skill.input.v1`。001-META 回归仍绿。META 合法四键在本刀为 `SKILL_INVALID_MANIFEST`。`expectedRevision=-0`、`skillRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/update-meta.test.ts packages/sdk/test/item-20/p0/register-meta.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/update-meta.ts packages/sdk/test/item-20/p0/update-meta.test.ts
git diff --check -- packages/sdk/src/skill/domain/update-meta.ts packages/sdk/test/fixtures/item-20/update-meta.v1.json packages/sdk/test/item-20/p0/update-meta.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 META / HEAD / ID / REQ / digest；不发明 `SKILL_UPDATE_INVALID`
- [x] legal-min 合法；extra manifest/origin/root；missing-ref / missing-key / wrong-kind / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 META / HEAD / ENTRY 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 独立 `{ skillRef }` / 调用 META / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
