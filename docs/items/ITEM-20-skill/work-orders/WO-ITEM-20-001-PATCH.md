# WO-ITEM-20-001-PATCH Skill update pack blob 信封 Domain（抽出 REWRITE / ExactRef result-resource / 无 content identity）

> 本页是 ACT-ITEM-20-001 的 **001-PATCH** 唯一开工入口。实现者只读本页、CTR-ITEM-20-056、公共类型 `SkillUpdateInput` 的 REWRITE 六键 + `contentRef`、已验收 [`001-REWRITE`](./WO-ITEM-20-001-REWRITE.md)、001-BLOB ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest, contentRef }` → **必须抽出** REWRITE 六键。**不是** REWRITE 再包一层 manifest。**不是** leftover 钉 `content`（SafeInlineText identity 本 Item 未钉）。**不是** leftover 钉 `timeoutMs` 数值界。**不是** leftover 钉 secrets 数组。**不是** leftover 钉 hashes。**不是** dual-required `content` + `contentRef`。**不是** persist。**不是** 可选缺省退回 REWRITE。**不是** classify 微 WO。**不得把 20-001 / 18-001 / 15-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 28-001 / 16-001 / 17-001 / 19-001 / 10-005 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB 产品函数体。不得占用 `FX-ITEM-20-001`～`053`。字母名是 **`PATCH`**。路径 `WO-ITEM-20-001-PATCH`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-PATCH` / `CTR-ITEM-20-056` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + REWRITE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillUpdatePackBlobV1`。**不覆盖** persist / content identity / timeout 数值界 / secrets 数组 / hashes / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-REWRITE` `done/accepted`。本刀必须调用 REWRITE。不得把 `contentRef` 喂给 REWRITE。**禁止**调用 PACK / BLOB / META / HEAD / INLINE / UPDATE |
| 直接后继 | leftover SkillInvocationHandle 核心信封已由 [`WO-ITEM-20-001-INVOKE`](./WO-ITEM-20-001-INVOKE.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / hashes digest / `content` identity / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` REWRITE + ExactRef leftover（BLOB / INLINE 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 REWRITE 六键 + `contentRef` ExactRef leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` persist-intent / timeout 数值界 / secrets 数组 / hashes | **out of scope** |
| `03` 独立 `{ contentRef }` wrap / leftover 钉 `content` identity / dual-required `content`+`contentRef` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill update pack blob 信封 Domain** 半边。不把 001 标 ready。persist / timeout / secrets / hashes / `content` identity 仍开。禁止独立 `{ contentRef }` wrap。禁止发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。禁止 leftover 钉 `content` identity。禁止 leftover 钉 `timeoutMs`。禁止 leftover 钉 secrets 数组。禁止 leftover 钉 hashes。禁止 dual-required `content` + `contentRef`。禁止缺 `contentRef` 退回 REWRITE。禁止把 REWRITE 整包喂（REWRITE FORBIDDEN 含 `contentRef`）。禁止调用 PACK / BLOB 产品。禁止调用 META / HEAD / INLINE / UPDATE。禁止调用 kernel `validateExactRef`。禁止 `new Date`。

REWRITE 已收口六键，把 `contentRef` 当 extra。公共类型写可选 `contentRef?: ResultResourceRef`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required sequential widen）。本刀是已验收 BLOB（register pack + `contentRef`）的 update-pack 兄弟刀。本刀独立可观察：REWRITE 合法六键对本刀非法。本刀合法七键对 REWRITE 非法。缺 `contentRef` 不得退回 REWRITE。HEAD 合法七键作为根对本刀非法。PACK 合法五键对本刀非法。BLOB 合法六键对本刀非法。UPDATE 合法五键对本刀非法。

## 1. 功能与目标

给 Skill update 一条同步 Domain：closed 七键 → 抽出 REWRITE 六键，leftover 钉 `contentRef` ExactRef `"result-resource"`，冻结 REWRITE 成功值 + `contentRef` 或稳定错误。不 persist，不算 digest，不读 `content` 正文，不钉 timeout / secrets / hashes。

### 1.1 leftover 钉

根闭集恰好七键：`skillRef`、`expectedRevision`、`provenance`、`licenseId`、`idempotencyKey`、`manifest`、`contentRef`。

LEGAL closed set = REWRITE 六键 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }` + `contentRef`。

优先级：根信封 → 抽出 REWRITE 六键 → leftover 钉 `contentRef`。

- **必须**调用 `validateSkillUpdatePackV1`。只传 REWRITE 六键。REWRITE / UPDATE / HEAD 错误原样返回（`SKILL_INVALID_MANIFEST`，以及 HEAD 可能返回的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。**禁止**把 `contentRef` 放进喂给 REWRITE 的对象
- **禁止**把同一根对象整包喂给 REWRITE
- **禁止**独立闭集 `{ contentRef }`。**禁止**独立 REWRITE 六键 wrap（REWRITE 已验收）
- **禁止**调用 `validateSkillRegisterPackV1` / `validateSkillRegisterPackBlobV1` / `validateSkillRegisterMetaV1` / `validateSkillManifestHeadV1` / `validateSkillUpdateMetaV1` / `validateSkillInlineForkContentV1` / `validateExactRef` / `sha256Digest` / `new Date`
- `contentRef` leftover 钉 ExactRef `"result-resource"` 三键 `{ kind, id, revision }`：`kind==="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 BLOB / INLINE 同一套 in-domain ExactRef leftover，**不**调用 kernel `validateExactRef`，**不**调用 INLINE / BLOB 产品。仓库无独立 `ResultResourceRef` 类型；与 BLOB leftover 同形，不发明外国 type，不发明 unique
- extra-key including `content` / `origin` / `timeoutMs` / `requiredSecrets` / `resources` / `hashes` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`，子 Domain=0
- REWRITE 合法六键缺 `contentRef` → 本刀 `SKILL_INVALID_MANIFEST`（REWRITE 会接受；本刀独立可观察）
- 本刀合法七键对 REWRITE 非法（REWRITE extra `contentRef`）
- PACK 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- BLOB 合法六键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- HEAD 合法七键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。REWRITE 错误原样
- **禁止** leftover 钉 `content`（SafeInlineText identity 本 Item 未钉）
- **禁止** leftover 钉 `timeoutMs` 数值界、`requiredSecrets` 数组、hashes、persist-intent、`prologue.skill.input.v1`
- **禁止** dual-required `content` + `contentRef`。`content` 对本刀 extra
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `character/domain` / `memory/domain` / `policy/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest, contentRef } }`，其中前六键为 REWRITE frozen 成功值，`contentRef` leftover frozen。成功值不得含 `content` / `origin` / `timeoutMs` / `requiredSecrets` / hashes。

### 1.2 非目标

persist-intent；`content` identity；timeout 数值界；secrets 数组；hashes；dual-required `content`+`contentRef`；独立 `{ contentRef }` wrap；抽出 UPDATE / HEAD / PACK / BLOB / INLINE；缺 `contentRef` 退回 REWRITE；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `contentRef?: ResultResourceRef`。REWRITE FORBIDDEN 含 `contentRef`。架构 `classifyPath` 只认 `skill/domain/`。路径 `WO-ITEM-20-001-PATCH`。不 import PACK / BLOB / META / HEAD / INLINE / UPDATE 产品。

## 3. 架构位置与调用链

```text
validateSkillUpdatePackBlobV1({ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest, contentRef })
→ 根七键
→ extract REWRITE 六键
→ validateSkillUpdatePackV1
→ contentRef ExactRef "result-resource"
→ freeze REWRITE value + contentRef
   或 SKILL_INVALID_MANIFEST / REWRITE 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillUpdateInput.contentRef`；001-REWRITE；001-BLOB ExactRef leftover 纪律；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID`。禁止占用 `FX-ITEM-20-001`～`053`。禁止调用 PACK / BLOB / META / HEAD / INLINE / UPDATE / kernel `validateExactRef`。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-REWRITE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-PATCH.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/update-pack-blob.ts
packages/sdk/test/fixtures/item-20/update-pack-blob.v1.json
packages/sdk/test/item-20/p0/update-pack-blob.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE / EXACT / FETCH / RESUME / INTENT / RUN / TURN / BLOB 产品函数体。禁止占用 `FX-ITEM-20-001`～`053`。禁止把 20-001 / 18-001 / 15-001 / 31-001 / 22-001-A / 21-001-A / 29-001 / 28-001 / 16-001 / 17-001 / 19-001 / 10-005 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-18 / ITEM-15 / ITEM-17 文档或产品。

禁止键：`content` / `origin` / `timeoutMs` / `requiredSecrets` / `resources` / `hashes` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-056

**Surface：** `packages/sdk/src/skill/domain/update-pack-blob.ts#validateSkillUpdatePackBlobV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest, contentRef }`。前六键为 REWRITE frozen 成功值。`contentRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 REWRITE 原样码。本切片不发 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-054`。001-REWRITE 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 `content` identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 hashes / dual-required `content`+`contentRef` / 独立 `{ contentRef }` / 整包喂 REWRITE / 缺 contentRef 退回 REWRITE / 调用 PACK/BLOB/META/HEAD/INLINE / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 `content` 正文。

## 7. 验收

`update-pack-blob.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-054",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | REWRITE 六键 + `contentRef={kind:"result-resource",id:"res.1",revision:1}` → `ok` |
| `extra-content` | 根含 `content` → `SKILL_INVALID_MANIFEST` |
| `extra-origin` | 根含 `origin` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `contentRef` → `SKILL_INVALID_MANIFEST` |
| `missing-manifest` | 无 `manifest` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `contentRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `extra-hash` | 根含 `contentHash` → `SKILL_INVALID_MANIFEST` |

另证：源码必须含 `validateSkillUpdatePackV1`。源码不得含 `validateSkillRegisterPackV1` / `validateSkillRegisterPackBlobV1` / `validateSkillRegisterMetaV1` / `validateSkillManifestHeadV1` / `validateSkillUpdateMetaV1` / `validateSkillInlineForkContentV1` / `validateExactRef` / `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain`。001-REWRITE 回归仍绿。REWRITE 合法六键对本刀非法。本刀合法七键对 REWRITE 非法。PACK 合法五键作为根对本刀非法。BLOB 合法六键作为根对本刀非法。HEAD 合法七键作为根对本刀非法。`contentRef.revision=-0` 在 focused TS 另证，不进 JSON。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/update-pack-blob.test.ts packages/sdk/test/item-20/p0/update-pack.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/update-pack-blob.ts packages/sdk/test/item-20/p0/update-pack-blob.test.ts
git diff --check -- packages/sdk/src/skill/domain/update-pack-blob.ts packages/sdk/test/fixtures/item-20/update-pack-blob.v1.json packages/sdk/test/item-20/p0/update-pack-blob.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 REWRITE；抽出六键，不整包喂；不 persist / digest / Date；不发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID`；缺 contentRef 不得退回 REWRITE；不调用 PACK / BLOB / META / HEAD / INLINE / UPDATE / kernel `validateExactRef`；不钉 `content` / timeout / secrets / hashes；不 dual-required
- [x] legal-min 合法；extra content/origin/root/hash；missing-ref / missing-manifest / wrong-kind 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 REWRITE / PACK / BLOB / INLINE / META / HEAD 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 `content` identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 hashes / dual-required `content`+`contentRef` / 缺 contentRef 退回 REWRITE / 抽出 UPDATE/HEAD/PACK/BLOB/INLINE / 独立 `{ contentRef }` wrap / 把 20-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
