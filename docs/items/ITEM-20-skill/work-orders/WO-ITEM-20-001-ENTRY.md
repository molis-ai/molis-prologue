# WO-ITEM-20-001-ENTRY SkillSourceEntry 信封 Domain（无 byteLength 数值界 / 无 contentHash / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-ENTRY** 唯一开工入口。实现者只读本页、CTR-ITEM-20-038、公共类型 `SkillSourceEntry` 的 `entryRef`/`kind`/`ignored`、已验收 [`001-I`](./WO-ITEM-20-001-I.md)、20-001-CAP ExactRef leftover、21-001-CORE boolean leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ entryRef, kind, ignored }` → **必须抽出** `{ kind }` 调用 001-I，再钉 `entryRef` 与 `ignored`。**不是** classify 微 WO。**不是** 001-I 再包一层 kind。**不是** 独立 `{ entryRef }` ExactRef wrap。**不是** byteLength 数值界。**不是** SkillResourceDeclaration（`maxBytes` 未钉）。**不是** `allowedToolRefs` 数组。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist-intent。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD 产品函数体。不得占用 `FX-ITEM-20-001`～`035`。字母名是 **`ENTRY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-ENTRY` / `CTR-ITEM-20-038` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-I 9/9；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillSourceEntryV1`。**不覆盖** byteLength 数值界 / contentHash / rejectionCode / SkillResourceDeclaration / allowedToolRefs 数组 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-I` `done/accepted`。本刀必须调用 001-I。不得把 `entryRef` / `ignored` 喂给 001-I。不调用 HEAD / BODY / CORE / ID / REQ / EXEC / INLINE / 001-F / plugin Domain |
| 直接后继 | leftover Skill register meta 已由 [`WO-ITEM-20-001-META`](./WO-ITEM-20-001-META.md) 关闭。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-I kind + ExactRef leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ entryRef, kind, ignored }` + 001-I + ExactRef `skill-source-entry` + boolean | **closed**（本刀 leftover 钉） |
| `02` byteLength 数值界 / discovery `maxBytes` 挪用 | **out of scope** |
| `03` contentHash / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` SkillResourceDeclaration / allowedToolRefs 数组 / 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillSourceEntry 信封 Domain** 半边。不把 001 标 ready。byteLength 数值界 / contentHash / persist / SkillResourceDeclaration / allowedToolRefs 数组仍开。禁止发明 `prologue.skill.input.v1`。禁止独立 `{ entryRef }`。禁止独立 `{ ignored }`。禁止 001-I 再包一层 kind。

HEAD 之后 SkillManifest 剩余键不诚实：`timeoutMs` 数值界未钉；`requiredSecrets` 数组长度/冲突未钉；`SkillResourceDeclaration.maxBytes` 数值界未钉（不得挪用 discovery `1..67108864`）；`allowedToolRefs` 数组长度未钉；`permissions` / `JsonSchema` 键界未钉。本刀改钉公共类型已写死、且 leftover 已落地的 `SkillSourceEntry` 必填三键。

## 1. 功能与目标

给 Skill source entry 一条同步 Domain：closed `{ entryRef, kind, ignored }` → 冻结三键信封或稳定错误。不读 byteLength 数值界，不算 digest，不 persist。

### 1.1 leftover 钉

根闭集恰好三键：`entryRef`、`kind`、`ignored`。

优先级：根信封 → 抽出 `{ kind }` → `classifySkillSourceEntryKindV1({ kind })` → leftover 钉 `entryRef` ExactRef `"skill-source-entry"` → leftover 钉 `ignored` boolean。

- **必须**调用 `classifySkillSourceEntryKindV1({ kind })`。只传 `{ kind }`。001-I 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `entryRef` / `ignored` 喂给 001-I（001-I extra-key 会拒；合法三键整包喂 001-I 也会失败）
- **禁止**把同一根对象整包喂给 001-I。这不是薄 concat
- **禁止**独立闭集 `{ entryRef }`（ExactRef wrap 过薄）。**禁止**独立 `{ ignored }`（boolean wrap 过薄）。**禁止**独立 `{ kind }`（已是 001-I）
- `entryRef` leftover 钉 `ExactRef<"skill-source-entry">` 三键 `{ kind, id, revision }`：`kind==="skill-source-entry"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `ignored` leftover 钉：`typeof === "boolean"`。`0` / `1` / `"true"` 非法
- extra-key including `byteLength` / `contentHash` / `rejectionCode` / `sourceRef` / `fingerprint` / `persist` / `maxBytes` / `relativePath` / `timeoutMs` / `requiredSecrets` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- 001-I 合法 `{ kind:"regular-file" }` 出现在根（无 `entryRef` / `ignored`）→ 本刀 `SKILL_INVALID_MANIFEST`（001-I 会接受该一键；本刀独立可观察）
- 合法 `entryRef` + 合法 `kind` 缺 `ignored` → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_SOURCE_ENTRY_INVALID` / `SKILL_SOURCE_KIND_INVALID`。不发 `SKILL_SOURCE_DENIED`
- **禁止** leftover 钉 `byteLength` 数值界（不得挪用 001-F discovery `maxBytes 1..67108864`）。**禁止** leftover 钉 `contentHash` tag/FRAME。**禁止** leftover 钉 `rejectionCode`。**禁止** leftover 钉 SkillResourceDeclaration / `allowedToolRefs` 数组长度 / timeoutMs 数值界 / requiredSecrets 数组
- **禁止**调用 `validateSkillManifestHeadV1` / `validateSkillManifestBodyV1` / `validateSkillManifestCoreV1` / `validateSkillDiscoveryBudgetV1` / `validateSkillSecretRequirementV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ entryRef, kind, ignored } }`，递归 freeze。`kind` 用 001-I frozen value。

### 1.2 非目标

byteLength 数值界；contentHash；rejectionCode；SkillResourceDeclaration；allowedToolRefs 数组；timeout 数值界；requiredSecrets 数组；persist-intent；独立 `{ entryRef }`；独立 `{ ignored }`；001-I 再包一层；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillSourceEntry` 必填三键 `{ entryRef, kind, ignored }`，另含可选 `byteLength` / `contentHash` / `rejectionCode`。001-I 只收 `{ kind }`，并把其余键当 extra。可选三键 leftover 未钉，本刀当 extra，不挪用 discovery `maxBytes`。`SkillResourceDeclaration.maxBytes` 与 `allowedToolRefs` 数组长度未钉，本刀禁止钉。架构 `classifyPath` 只认 `skill/domain/`。不 import HEAD / 001-F / plugin Domain。

## 3. 架构位置与调用链

```text
validateSkillSourceEntryV1({ entryRef, kind, ignored })
→ 根三键
→ classifySkillSourceEntryKindV1({ kind })
→ ExactRef skill-source-entry
→ ignored boolean
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillSourceEntry.entryRef` / `kind` / `ignored`；001-I 四字面；20-001-CAP ExactRef leftover；21-001-CORE boolean leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_SOURCE_ENTRY_INVALID` / `SKILL_SOURCE_KIND_INVALID`。禁止占用 `FX-ITEM-20-001`～`035`。禁止调用 HEAD / BODY / CORE / 001-F / REQ 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-I.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-HEAD.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-ENTRY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/source-entry.ts
packages/sdk/test/fixtures/item-20/source-entry.v1.json
packages/sdk/test/item-20/p0/source-entry.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD 产品函数体。禁止占用 `FX-ITEM-20-001`～`035`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-21 文档或 `mcp/domain` 产品。

禁止键：`byteLength` / `contentHash` / `rejectionCode` / `sourceRef` / `fingerprint` / `persist` / `maxBytes` / `relativePath` / `mediaType` / `modelVisible` / `timeoutMs` / `requiredSecrets` / `allowedToolRefs` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-038

**Surface：** `packages/sdk/src/skill/domain/source-entry.ts#validateSkillSourceEntryV1`。无 public export。

**输入 / 输出：** closed `{ entryRef, kind, ignored }` → frozen `{ entryRef, kind, ignored }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_SOURCE_ENTRY_INVALID` / `SKILL_SOURCE_KIND_INVALID` / `SKILL_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-20-036`。001-I 回归。不要冻 001 整页。

**版本：** `1`。byteLength 数值界 / contentHash / SkillResourceDeclaration / allowedToolRefs 数组 / persist / 独立 `{ entryRef }` / 整包喂 001-I / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 byteLength 数值界 / contentHash。不走 source I/O。不注入。

## 7. 验收

`source-entry.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-036",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `entryRef.kind="skill-source-entry"` + 非空 id + revision 1 + `kind="regular-file"` + `ignored` false → `ok` |
| `extra-hash` | 根含 `contentHash` → `SKILL_INVALID_MANIFEST` |
| `extra-bytes` | 根含 `byteLength` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 根为 001-I 合法 `{ kind:"regular-file" }`、无 `entryRef` / `ignored` → `SKILL_INVALID_MANIFEST` |
| `missing-ignored` | 合法 `entryRef` + `kind="regular-file"`、无 `ignored` → `SKILL_INVALID_MANIFEST` |
| `unknown-kind` | `kind="file"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `entryRef.id=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifySkillSourceEntryKindV1` 调用；不得含 `validateSkillManifestHeadV1` / `validateSkillManifestBodyV1` / `validateSkillManifestCoreV1` / `validateSkillDiscoveryBudgetV1` / `validateSkillSecretRequirementV1` / `SKILL_SOURCE_ENTRY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain` / `prologue.skill.input.v1`。001-I 回归仍绿。`-0` revision、`entryRef.kind="tool"`、`ignored=0` 在 focused TS 另证，不进 JSON。合法三键整包喂 001-I 在 focused TS 另证 001-I 拒绝、本刀接受。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/source-entry.test.ts packages/sdk/test/item-20/p0/source-entry-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/source-entry.ts packages/sdk/test/item-20/p0/source-entry.test.ts
git diff --check -- packages/sdk/src/skill/domain/source-entry.ts packages/sdk/test/fixtures/item-20/source-entry.v1.json packages/sdk/test/item-20/p0/source-entry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-I；抽出 `{ kind }`，不整包喂；不调 HEAD / BODY / CORE / 001-F / REQ / digest；不发明 `SKILL_SOURCE_ENTRY_INVALID`
- [x] legal-min 合法；extra hash/bytes/root；missing-ref / missing-ignored / unknown-kind / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 byteLength 数值界 / contentHash / SkillResourceDeclaration / allowedToolRefs 数组 / persist / 独立 `{ entryRef }` / 整包喂 001-I / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
