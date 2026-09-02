# WO-ITEM-20-001-SNAP Skill snapshot 信封 Domain（无 hash / 无 persist / 无 timeout 数值界）

> 本页是 ACT-ITEM-20-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-20-046、公共类型 `SkillSnapshot` 的 `schemaVersion`/`ref`/`state`/`registryRevision`/`semanticVersion`/`manifest`、已验收 [`001-STATUS`](./WO-ITEM-20-001-STATUS.md)、[`001-HEAD`](./WO-ITEM-20-001-HEAD.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }` → **必须抽出** STATUS 五键与 HEAD 七键。**不是** STATUS 再包一层 state。**不是** 独立 `{ manifest }` wrap。**不是** persist-intent。**不是** fingerprint digest。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS 产品函数体。不得占用 `FX-ITEM-20-001`～`043`。字母名是 **`SNAP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-SNAP` / `CTR-ITEM-20-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + STATUS 12/12 + HEAD 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillSnapshotEnvelopeV1`。**不覆盖** persist / fingerprint digest / timeout 数值界 / secrets 数组 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-STATUS` / `WO-ITEM-20-001-HEAD` `done/accepted`。本刀必须调用 STATUS / HEAD。不得把 `manifest` 喂给 STATUS。不得把 STATUS 五键喂给 HEAD。**禁止**调用 META / PACK / UPDATE / REWRITE / 001-G |
| 直接后继 | leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / fingerprint digest 仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-STATUS + 001-HEAD；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }` + STATUS + HEAD | **closed**（本刀 leftover 钉） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` fingerprint digest / timeout 数值界 / secrets 数组 | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill snapshot 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ manifest }` wrap。禁止发明 `SKILL_SNAPSHOT_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止调用 PACK / 001-G。

STATUS 已收口五键，把 `manifest` 当 extra。HEAD 已收口七键。`SkillSnapshot.schemaVersion` 是数字 `1`，嵌套 `manifest.schemaVersion` 是字符串 `"1"`，两套 leftover 不得混读。三枚 hash extra。本刀独立可观察：STATUS 合法五键对本刀非法；HEAD 合法七键作为根对本刀非法。

## 1. 功能与目标

给 Skill snapshot 一条同步 Domain：closed `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }` → 冻结六键信封或稳定错误。不 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`state`、`registryRevision`、`semanticVersion`、`manifest`。

优先级：根信封 → 抽出 STATUS 五键 → `validateSkillSnapshotStatusV1` → 抽出嵌套 HEAD 七键 → `validateSkillManifestHeadV1`。

- **必须**调用 `validateSkillSnapshotStatusV1`。只传 STATUS 五键。STATUS / 001-G 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `manifest` 喂给 STATUS
- **必须**调用 `validateSkillManifestHeadV1`。只传嵌套 HEAD 七键。HEAD 错误原样返回。**禁止**把 STATUS 五键喂给 HEAD
- **禁止**把同一根对象整包喂给 STATUS/HEAD。这不是薄 concat
- **禁止**独立闭集 `{ manifest }`。**禁止**独立 `{ state }` wrap（001-G 已验收）。**禁止**调用 `classifySkillStateV1`（走 STATUS）
- extra-key including `contentHash` / `sourceFingerprint` / `snapshotFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- 嵌套 `manifest` extra `timeoutMs` / `requiredSecrets` / `permissions` → `SKILL_INVALID_MANIFEST`（闭集读拦截，不喂 HEAD）
- STATUS 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- HEAD 合法七键作为根 → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法六键对 STATUS 非法（STATUS extra `manifest`）
- 不发明 `SKILL_SNAPSHOT_INVALID` / `SKILL_SNAP_INVALID`。不发明 `prologue.skill.input.v1`
- **禁止** leftover 钉 digest 公式、timeout 数值界、secrets 数组
- **禁止**调用 `validateSkillRegisterMetaV1` / `validateSkillRegisterPackV1` / `validateSkillUpdateMetaV1` / `validateSkillUpdatePackV1` / `classifySkillStateV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集；嵌套 HEAD 读取必须用 HEAD 专用 forbidden，不得把根 FORBIDDEN 套到 `manifest.*`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest } }`，递归 freeze。`schemaVersion`/`ref`/`state`/`registryRevision`/`semanticVersion` 用 STATUS frozen value。`manifest` 用 HEAD frozen value。

### 1.2 非目标

persist-intent；fingerprint digest；timeout 数值界；secrets 数组；独立 `{ manifest }`；独立 `{ state }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillSnapshot` 六键（三枚 hash extra）。架构 `classifyPath` 只认 `skill/domain/`。不 import PACK 产品。snapshot `schemaVersion` 数字 `1` 与 HEAD 字符串 `"1"` 不得混用。

## 3. 架构位置与调用链

```text
validateSkillSnapshotEnvelopeV1({ schemaVersion, ref, state, registryRevision, semanticVersion, manifest })
→ 根六键
→ validateSkillSnapshotStatusV1({ schemaVersion, ref, state, registryRevision, semanticVersion })
→ 嵌套 HEAD 七键
→ validateSkillManifestHeadV1(manifest 七键)
→ freeze 或 STATUS/HEAD 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillSnapshot` 六键；001-STATUS；001-HEAD；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-20-001`～`043`。禁止调用 PACK / REWRITE / META / UPDATE / 001-G / persist。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-STATUS.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-HEAD.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/snapshot-envelope.ts
packages/sdk/test/fixtures/item-20/snapshot-envelope.v1.json
packages/sdk/test/item-20/p0/snapshot-envelope.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS 产品函数体。禁止占用 `FX-ITEM-20-001`～`043`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`contentHash` / `sourceFingerprint` / `snapshotFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-046

**Surface：** `packages/sdk/src/skill/domain/snapshot-envelope.ts#validateSkillSnapshotEnvelopeV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }` → frozen 同六键。`manifest` 为 HEAD 七键。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 STATUS / HEAD 原样码。本切片不发 `SKILL_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-044`。001-STATUS / 001-HEAD 回归。不要冻 001 整页。

**版本：** `1`。persist / fingerprint digest / 独立 `{ manifest }` / 整包喂 STATUS/HEAD / 调用 PACK/001-G / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-envelope.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-044",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | STATUS 合法五键 + INLINE HEAD 七键 → `ok` |
| `extra-hash` | 根含 `contentHash` → `SKILL_INVALID_MANIFEST` |
| `extra-source` | 根含 `sourceFingerprint` → `SKILL_INVALID_MANIFEST` |
| `missing-manifest` | 无 `manifest` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `ref` → `SKILL_INVALID_MANIFEST` |
| `extra-nested` | 嵌套 `manifest` 含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `empty-version` | `semanticVersion=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillSnapshotStatusV1` / `validateSkillManifestHeadV1` 调用；不得含 `classifySkillStateV1` / `validateSkillRegisterPackV1` / `validateSkillUpdatePackV1` / `prologue.skill.input.v1` / `SKILL_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain`。001-STATUS / 001-HEAD 回归仍绿。STATUS 合法五键对本刀非法。HEAD 合法七键作为根对本刀非法。本刀合法六键对 STATUS 非法。`registryRevision=-0`、`schemaVersion="1"` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/snapshot-envelope.test.ts packages/sdk/test/item-20/p0/snapshot-status.test.ts packages/sdk/test/item-20/p0/manifest-head.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/snapshot-envelope.ts packages/sdk/test/item-20/p0/snapshot-envelope.test.ts
git diff --check -- packages/sdk/src/skill/domain/snapshot-envelope.ts packages/sdk/test/fixtures/item-20/snapshot-envelope.v1.json packages/sdk/test/item-20/p0/snapshot-envelope.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 STATUS / HEAD；抽出子集，不整包喂；不 persist / digest；不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`；不调 PACK / 001-G
- [x] legal-min 合法；extra hash/source/nested/root；missing-manifest / missing-ref / empty-version 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 STATUS / HEAD / PACK 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / digest 公式 / 独立 `{ manifest }` / 整包喂 STATUS / 调用 PACK 或 001-G / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
