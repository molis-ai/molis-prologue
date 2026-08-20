# WO-ITEM-20-001-DISCOVER Skill discovery 信封 Domain（无 deadlineAt / 无 persist / 无 source I/O）

> 本页是 ACT-ITEM-20-001 的 **001-DISCOVER** 唯一开工入口。实现者只读本页、CTR-ITEM-20-041、公共类型 `SkillDiscoveryInput` 的 `sourceRef`/`ignoreSnapshotRef`/`maxEntries`/`maxBytes`、已验收 [`001-F`](./WO-ITEM-20-001-F.md)、20-001-CAP ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }` → **必须抽出** `{ maxEntries, maxBytes }` 调用 001-F。**不是** 001-F 再包一层。**不是** 独立 `{ sourceRef }` wrap。**不是** deadlineAt。**不是** abortSignal。**不是** persist-intent。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE 产品函数体。不得占用 `FX-ITEM-20-001`～`038`。字母名是 **`DISCOVER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-DISCOVER` / `CTR-ITEM-20-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 001-F 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillDiscoveryInputV1`。**不覆盖** deadlineAt / abortSignal / source I/O / ignore 树 / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-F` `done/accepted`。本刀必须调用 001-F。不得把 `sourceRef` / `ignoreSnapshotRef` 喂给 001-F。不调用 UPDATE / META / HEAD |
| 直接后继 | leftover discovery deadlineAt 信封已由 [`WO-ITEM-20-001-DEADLINE`](./WO-ITEM-20-001-DEADLINE.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-F budget + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }` + 001-F + ExactRef leftover | **closed**（本刀 leftover 钉） |
| `02` deadlineAt 时间格式 / abortSignal | **out of scope** |
| `03` persist-intent / `prologue.skill.input.v1` / source I/O | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill discovery 信封 Domain** 半边。不把 001 标 ready。deadlineAt / persist / source I/O 仍开。禁止独立 `{ sourceRef }`。禁止发明 `prologue.skill.input.v1`。禁止发明 `SKILL_DISCOVERY_INVALID`。

001-F 已收口 budget 两界，并把 `sourceRef` / `ignoreSnapshotRef` / `deadlineAt` 当禁止键。公共类型另有必填 `deadlineAt`，时间格式未钉，本刀当 extra。可选 `abortSignal` 本刀当 extra。

## 1. 功能与目标

给 Skill discovery 一条同步 Domain：closed `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }` → 冻结四键信封或稳定错误。不读 deadline，不 persist，不做目录遍历。

### 1.1 leftover 钉

根闭集恰好四键：`sourceRef`、`ignoreSnapshotRef`、`maxEntries`、`maxBytes`。

优先级：根信封 → 抽出 `{ maxEntries, maxBytes }` → `validateSkillDiscoveryBudgetV1(...)` → leftover 钉两枚 ExactRef。

- **必须**调用 `validateSkillDiscoveryBudgetV1({ maxEntries, maxBytes })`。只传这两键。001-F 错误原样返回（`SKILL_INVALID_MANIFEST` / `SKILL_LIMIT_EXCEEDED`）。**禁止**把 `sourceRef` / `ignoreSnapshotRef` 喂给 001-F（001-F 把它们当禁止键）
- **禁止**把同一根对象整包喂给 001-F。这不是薄 concat
- **禁止**独立闭集 `{ sourceRef }` 或 `{ ignoreSnapshotRef }`（ExactRef wrap 过薄）。**禁止**独立 `{ maxEntries, maxBytes }`（已是 001-F）
- `sourceRef` leftover 钉 `ExactRef<"skill-source">` 三键 `{ kind, id, revision }`：`kind==="skill-source"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `ignoreSnapshotRef` leftover 钉 `ExactRef<"ignore-snapshot">`，同一 id/revision leftover
- extra-key including `deadlineAt` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` → `SKILL_INVALID_MANIFEST`
- 001-F 合法两键出现在根（无两枚 ExactRef）→ 本刀 `SKILL_INVALID_MANIFEST`（001-F 会接受该两键；本刀独立可观察）
- 合法两枚 ExactRef 缺 budget → 本刀 `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_DISCOVERY_INVALID` / `SKILL_SOURCE_INVALID`。不发 `SKILL_SOURCE_DENIED`
- **禁止** leftover 钉 deadlineAt 时间格式、abortSignal、ignore 树、source I/O
- **禁止**调用 `sha256Digest` / `new Date` / persist / UPDATE / META / HEAD
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `mcp/domain` / `delivery/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集，不得把根 FORBIDDEN 套到 `sourceRef.kind`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes } }`，递归 freeze。budget 两键用 001-F frozen value。

### 1.2 非目标

deadlineAt；abortSignal；source I/O；ignore 树；persist-intent；独立 `{ sourceRef }`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillDiscoveryInput` 四键加 `deadlineAt`/`abortSignal`。001-F 闭集 `{ maxEntries, maxBytes }`，`sourceRef` 对 001-F 是禁止键。`deadlineAt` 时间格式未钉。架构 `classifyPath` 只认 `skill/domain/`。不 import 001-F 以外的 discovery 产品。

## 3. 架构位置与调用链

```text
validateSkillDiscoveryInputV1({ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes })
→ 根四键
→ validateSkillDiscoveryBudgetV1({ maxEntries, maxBytes })
→ ExactRef skill-source + ignore-snapshot
→ freeze 或 001-F 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillDiscoveryInput.sourceRef` / `ignoreSnapshotRef` / `maxEntries` / `maxBytes`；001-F；20-001-CAP ExactRef leftover；CTR-ITEM-20-003。禁止发明 `SKILL_DISCOVERY_INVALID`。禁止占用 `FX-ITEM-20-001`～`038`。禁止调用 UPDATE / META / HEAD 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-F.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DISCOVER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/discovery-input.ts
packages/sdk/test/fixtures/item-20/discovery-input.v1.json
packages/sdk/test/item-20/p0/discovery-input.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE 产品函数体。禁止占用 `FX-ITEM-20-001`～`038`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`deadlineAt` / `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin`。

## 5. Contract

### CTR-ITEM-20-041

**Surface：** `packages/sdk/src/skill/domain/discovery-input.ts#validateSkillDiscoveryInputV1`。无 public export。

**输入 / 输出：** closed `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }` → frozen 同四键。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。本切片不发 `SKILL_DISCOVERY_INVALID` / `SKILL_SOURCE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-20-039`。001-F 回归。不要冻 001 整页。

**版本：** `1`。deadlineAt / persist / source I/O / 独立 `{ sourceRef }` / 整包喂 001-F / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读目录。不注入。

## 7. 验收

`discovery-input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-039",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `sourceRef.kind="skill-source"` + `ignoreSnapshotRef.kind="ignore-snapshot"` + budget 下界 → `ok` |
| `extra-deadline` | 根含 `deadlineAt` → `SKILL_INVALID_MANIFEST` |
| `extra-abort` | 根含 `abortSignal` → `SKILL_INVALID_MANIFEST` |
| `missing-source` | 无 `sourceRef` → `SKILL_INVALID_MANIFEST` |
| `missing-budget` | 无 `maxEntries` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `sourceRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `ignoreSnapshotRef.id=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillDiscoveryBudgetV1` 调用；不得含 `validateSkillUpdateMetaV1` / `validateSkillRegisterMetaV1` / `SKILL_DISCOVERY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain` / `prologue.skill.input.v1`。001-F 回归仍绿。合法四键整包喂 001-F 在 focused TS 另证 001-F 拒绝、本刀接受。001-F 合法两键对本刀非法。`maxEntries=10001` 走 `SKILL_LIMIT_EXCEEDED` 原样。`sourceRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/discovery-input.test.ts packages/sdk/test/item-20/p0/discovery-budget.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/discovery-input.ts packages/sdk/test/item-20/p0/discovery-input.test.ts
git diff --check -- packages/sdk/src/skill/domain/discovery-input.ts packages/sdk/test/fixtures/item-20/discovery-input.v1.json packages/sdk/test/item-20/p0/discovery-input.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-F；抽出 `{ maxEntries, maxBytes }`，不整包喂；不调 UPDATE / META / HEAD / digest；不发明 `SKILL_DISCOVERY_INVALID`
- [x] legal-min 合法；extra deadline/abort/root；missing-source / missing-budget / wrong-kind / empty-id 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 001-F / UPDATE 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 deadlineAt / persist / source I/O / 独立 `{ sourceRef }` / 整包喂 001-F / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
