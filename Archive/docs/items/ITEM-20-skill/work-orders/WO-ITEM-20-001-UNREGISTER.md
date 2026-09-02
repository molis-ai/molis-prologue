# WO-ITEM-20-001-UNREGISTER Skill unregister meta 信封 Domain（无 persist / 无 origin / 无 provenance）

> 本页是 ACT-ITEM-20-001 的 **001-UNREGISTER** 唯一开工入口。实现者只读本页、CTR-ITEM-20-042、公共类型 `SkillUnregisterInput` 的 `skillRef`/`expectedRevision`/`idempotencyKey`、已验收 [`001-UPDATE`](./WO-ITEM-20-001-UPDATE.md) ExactRef + revision leftover、001-META identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ skillRef, expectedRevision, idempotencyKey }` → leftover 钉 ExactRef + revision + 身份串。**不是** UPDATE 再包一层 provenance。**不是** 独立 `{ skillRef }` ExactRef wrap。**不是** persist-intent。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER 产品函数体。不得占用 `FX-ITEM-20-001`～`039`。字母名是 **`UNREGISTER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-UNREGISTER` / `CTR-ITEM-20-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-UPDATE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillUnregisterMetaV1`。**不覆盖** persist / origin / provenance / licenseId / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-UPDATE` `done/accepted`。本刀 **禁止** 调用 UPDATE / META / HEAD（unregister 无 `provenance`/`licenseId`/`origin`）。不调用 DISCOVER |
| 直接后继 | leftover register pack 信封已由 [`WO-ITEM-20-001-PACK`](./WO-ITEM-20-001-PACK.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` UPDATE ExactRef leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ skillRef, expectedRevision, idempotencyKey }` + ExactRef `skill` + identity leftover | **closed**（本刀 leftover 钉） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` timeout 数值界 / requiredSecrets 数组 | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill unregister meta 信封 Domain** 半边。不把 001 标 ready。persist 仍开。禁止独立 `{ skillRef }`。禁止发明 `prologue.skill.input.v1`。禁止发明 `SKILL_UNREGISTER_INVALID`。禁止调用 UPDATE（不得补 `provenance`）。

UPDATE 已收口五键含 provenance/licenseId。`SkillUnregisterInput` 只有 `skillRef` + `expectedRevision` + `idempotencyKey`。本刀独立可观察。

## 1. 功能与目标

给 Skill unregister 一条同步 Domain：closed `{ skillRef, expectedRevision, idempotencyKey }` → 冻结三键信封或稳定错误。不 persist。

### 1.1 leftover 钉

根闭集恰好三键：`skillRef`、`expectedRevision`、`idempotencyKey`。

优先级：根信封 → leftover 钉 `skillRef` ExactRef `"skill"` → leftover 钉 `expectedRevision` → leftover 钉身份串。

- **禁止**调用 `validateSkillUpdateMetaV1`（unregister 无 `provenance`/`licenseId`，不得发明后再喂 UPDATE）
- **禁止**调用 `validateSkillRegisterMetaV1` / `validateSkillManifestHeadV1`
- **禁止**独立闭集 `{ skillRef }`（ExactRef wrap 过薄）
- `skillRef` leftover 钉 `ExactRef<"skill">` 三键 `{ kind, id, revision }`：`kind==="skill"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`
- `idempotencyKey` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则给这串
- extra-key including `provenance` / `licenseId` / `origin` / `manifest` / `content` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- UPDATE 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（UPDATE 会接受该五键；本刀独立可观察）
- 合法 `skillRef` + revision 缺 `idempotencyKey` → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_UNREGISTER_INVALID` / `SKILL_REF_INVALID`。不发 `SKILL_REVISION_CONFLICT`
- **禁止** leftover 钉 persist-intent / timeout 数值界 / secrets 数组
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `delivery/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ skillRef, expectedRevision, idempotencyKey } }`，递归 freeze。

### 1.2 非目标

persist；origin；provenance；licenseId；独立 `{ skillRef }`；调用 UPDATE；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillUnregisterInput` 三键。UPDATE 闭集含 provenance/licenseId，unregister 没有。架构 `classifyPath` 只认 `skill/domain/`。不 import UPDATE / META 产品。

## 3. 架构位置与调用链

```text
validateSkillUnregisterMetaV1({ skillRef, expectedRevision, idempotencyKey })
→ 根三键
→ ExactRef skill
→ expectedRevision 正整数
→ identity 串
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillUnregisterInput.skillRef` / `expectedRevision` / `idempotencyKey`；20-001-CAP ExactRef leftover；001-UPDATE / 001-META identity leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_UNREGISTER_INVALID`。禁止占用 `FX-ITEM-20-001`～`039`。禁止调用 UPDATE / META / HEAD 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-UPDATE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-UNREGISTER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/unregister-meta.ts
packages/sdk/test/fixtures/item-20/unregister-meta.v1.json
packages/sdk/test/item-20/p0/unregister-meta.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER 产品函数体。禁止占用 `FX-ITEM-20-001`～`039`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`provenance` / `licenseId` / `origin` / `manifest` / `content` / `timeoutMs` / `requiredSecrets` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-042

**Surface：** `packages/sdk/src/skill/domain/unregister-meta.ts#validateSkillUnregisterMetaV1`。无 public export。

**输入 / 输出：** closed `{ skillRef, expectedRevision, idempotencyKey }` → frozen 同三键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_UNREGISTER_INVALID` / `SKILL_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-20-040`。001-UPDATE 回归。不要冻 001 整页。

**版本：** `1`。persist / 独立 `{ skillRef }` / 调用 UPDATE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不做 CAS。

## 7. 验收

`unregister-meta.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-040",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `skillRef.kind="skill"` + revision 1 + `expectedRevision=1` + 非空 key → `ok` |
| `extra-provenance` | 根含 `provenance` → `SKILL_INVALID_MANIFEST` |
| `extra-origin` | 根含 `origin` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `skillRef` → `SKILL_INVALID_MANIFEST` |
| `missing-key` | 无 `idempotencyKey` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `skillRef.kind="tool"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `idempotencyKey=""` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillUpdateMetaV1` / `validateSkillRegisterMetaV1` / `SKILL_UNREGISTER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain` / `prologue.skill.input.v1`。001-UPDATE 回归仍绿。UPDATE 合法五键在本刀为 `SKILL_INVALID_MANIFEST`。本刀合法三键对 UPDATE 非法。`expectedRevision=-0`、`skillRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/unregister-meta.test.ts packages/sdk/test/item-20/p0/update-meta.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/unregister-meta.ts packages/sdk/test/item-20/p0/unregister-meta.test.ts
git diff --check -- packages/sdk/src/skill/domain/unregister-meta.ts packages/sdk/test/fixtures/item-20/unregister-meta.v1.json packages/sdk/test/item-20/p0/unregister-meta.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 UPDATE / META / HEAD / digest；不发明 `SKILL_UNREGISTER_INVALID`
- [x] legal-min 合法；extra provenance/origin/root；missing-ref / missing-key / wrong-kind / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 UPDATE / META / DISCOVER 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / 独立 `{ skillRef }` / 调用 UPDATE / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
