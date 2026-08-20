# WO-ITEM-20-001-STATUS Skill snapshot status 信封 Domain（无 fingerprint / 无 persist / 无 manifest）

> 本页是 ACT-ITEM-20-001 的 **001-STATUS** 唯一开工入口。实现者只读本页、CTR-ITEM-20-045、公共类型 `SkillSnapshot` 的 `schemaVersion`/`ref`/`state`/`registryRevision`/`semanticVersion`、已验收 [`001-G`](./WO-ITEM-20-001-G.md)、20-001-UPDATE ExactRef leftover、15-001-ID identity leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion }` → **必须抽出** `{ state }` 调用 001-G。**不是** 001-G 再包一层 state。**不是** 独立 `{ ref }` wrap。**不是** persist-intent。**不是** fingerprint digest。**不是** `manifest` HEAD。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE 产品函数体。不得占用 `FX-ITEM-20-001`～`042`。字母名是 **`STATUS`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-STATUS` / `CTR-ITEM-20-045` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + 001-G 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillSnapshotStatusV1`。**不覆盖** persist / fingerprint digest / manifest / timeout 数值界 / secrets 数组 / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-G` / `WO-ITEM-20-001-REWRITE` `done/accepted`。本刀必须调用 001-G。不得把 `ref`/`schemaVersion` 喂给 001-G。**禁止**调用 META / PACK / HEAD / UPDATE |
| 直接后继 | leftover Skill snapshot 信封已由 [`WO-ITEM-20-001-SNAP`](./WO-ITEM-20-001-SNAP.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / fingerprint digest 仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-G + ExactRef leftover + identity leftover + revision leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ schemaVersion, ref, state, registryRevision, semanticVersion }` + 001-G + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `03` fingerprint digest / manifest HEAD / timeout 数值界 / secrets 数组 | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill snapshot status 信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ state }` wrap（001-G 已验收）。禁止发明 `SKILL_SNAPSHOT_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止调用 HEAD。

001-G 已收口 `{ state }`。`SkillSnapshot` 另有 `manifest` 与三枚 hash，digest/HEAD leftover 未钉，本刀 extra。`schemaVersion` leftover 钉数字 `1`。本刀独立可观察：001-G 合法 `{ state }` 对本刀非法。

## 1. 功能与目标

给 Skill snapshot 一条同步 Domain：closed `{ schemaVersion, ref, state, registryRevision, semanticVersion }` → 冻结五键信封或稳定错误。不 persist，不算 digest，不读 manifest。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`ref`、`state`、`registryRevision`、`semanticVersion`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉 `ref` ExactRef `"skill"` → 抽出 `{ state }` → `classifySkillStateV1({ state })` → leftover 钉 `registryRevision` 正整数 → leftover 钉 `semanticVersion` identity。

- **必须**调用 `classifySkillStateV1({ state })`。只传这一键。001-G 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `ref`/`schemaVersion`/`registryRevision` 喂给 001-G
- **禁止**把同一根对象整包喂给 001-G。这不是薄 concat
- **禁止**独立闭集 `{ state }`（001-G 已验收）。**禁止**独立 `{ ref }` wrap
- `schemaVersion` leftover 钉恰好数字 `1`。字符串 `"1"` 非法。`-0` 非法
- `ref` leftover 钉 `ExactRef<"skill">` 三键 `{ kind, id, revision }`：`kind==="skill"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `registryRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法
- `semanticVersion` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 semver 解析器
- extra-key including `manifest` / `contentHash` / `sourceFingerprint` / `snapshotFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SKILL_INVALID_MANIFEST`
- 001-G 合法 `{ state }` 出现在根 → 本刀 `SKILL_INVALID_MANIFEST`（001-G 会接受；本刀独立可观察）
- 本刀合法五键对 001-G 非法（001-G extra `schemaVersion`）
- 不发明 `SKILL_SNAPSHOT_INVALID` / `SKILL_STATUS_INVALID`。不发明 `prologue.skill.input.v1`
- **禁止** leftover 钉 digest 公式、timeout 数值界、secrets 数组
- **禁止**调用 `validateSkillRegisterMetaV1` / `validateSkillRegisterPackV1` / `validateSkillUpdateMetaV1` / `validateSkillManifestHeadV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, registryRevision, semanticVersion } }`，递归 freeze。`state` 用 001-G frozen value。

### 1.2 非目标

persist-intent；fingerprint digest；manifest；timeout 数值界；secrets 数组；独立 `{ state }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillSnapshot.schemaVersion`/`ref`/`state`/`registryRevision`/`semanticVersion`。三枚 hash 与 `manifest` extra。架构 `classifyPath` 只认 `skill/domain/`。不 import HEAD 产品。

## 3. 架构位置与调用链

```text
validateSkillSnapshotStatusV1({ schemaVersion, ref, state, registryRevision, semanticVersion })
→ 根五键
→ schemaVersion === 1
→ ExactRef skill
→ classifySkillStateV1({ state })
→ registryRevision 正整数
→ semanticVersion identity
→ freeze 或 001-G 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillSnapshot` 五键；001-G；20-001-UPDATE ExactRef leftover；15-001-ID identity leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-20-001`～`042`。禁止调用 HEAD / PACK / persist。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-REWRITE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-G.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-STATUS.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/snapshot-status.ts
packages/sdk/test/fixtures/item-20/snapshot-status.v1.json
packages/sdk/test/item-20/p0/snapshot-status.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE 产品函数体。禁止占用 `FX-ITEM-20-001`～`042`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`manifest` / `contentHash` / `sourceFingerprint` / `snapshotFingerprint` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-045

**Surface：** `packages/sdk/src/skill/domain/snapshot-status.ts#validateSkillSnapshotStatusV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, ref, state, registryRevision, semanticVersion }` → frozen 同五键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-043`。001-G 回归。不要冻 001 整页。

**版本：** `1`。persist / digest / manifest / 独立 `{ state }` / 整包喂 001-G / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-status.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-043",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + ExactRef skill + `state="active"` + `registryRevision=1` + 非空 version → `ok` |
| `extra-manifest` | 根含 `manifest` → `SKILL_INVALID_MANIFEST` |
| `extra-hash` | 根含 `contentHash` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `ref` → `SKILL_INVALID_MANIFEST` |
| `missing-state` | 无 `state` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `ref.kind="tool"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `empty-version` | `semanticVersion=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `classifySkillStateV1` 调用；不得含 `validateSkillManifestHeadV1` / `validateSkillRegisterPackV1` / `prologue.skill.input.v1` / `SKILL_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain`。001-G 回归仍绿。001-G 合法 `{ state }` 对本刀非法。本刀合法五键对 001-G 非法。`registryRevision=-0`、`schemaVersion="1"` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/snapshot-status.test.ts packages/sdk/test/item-20/p0/skill-state.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/snapshot-status.ts packages/sdk/test/item-20/p0/snapshot-status.test.ts
git diff --check -- packages/sdk/src/skill/domain/snapshot-status.ts packages/sdk/test/fixtures/item-20/snapshot-status.v1.json packages/sdk/test/item-20/p0/snapshot-status.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-G；抽出 `{ state }`，不整包喂；不 persist / digest；不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`；不调 HEAD / PACK
- [x] legal-min 合法；extra manifest/hash/root；missing-ref / missing-state / wrong-kind / empty-version 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-G / REWRITE / HEAD 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / digest 公式 / manifest HEAD / 独立 `{ state }` / 整包喂 001-G / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
