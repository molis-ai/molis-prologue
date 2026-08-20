# WO-ITEM-20-001-DEADLINE Skill discovery deadlineAt 信封 Domain（无 Date / 无 persist / 无 abortSignal）

> 本页是 ACT-ITEM-20-001 的 **001-DEADLINE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-047、公共类型 `SkillDiscoveryInput` 的 DISCOVER 四键 + `deadlineAt`、已验收 [`001-DISCOVER`](./WO-ITEM-20-001-DISCOVER.md)、31-001-EXPIRE / 29-001-TTL 时间串 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }` → **必须抽出** DISCOVER 四键。**不是** DISCOVER 再包一层 sourceRef。**不是** 独立 `{ deadlineAt }` wrap。**不是** Date 解析器。**不是** abortSignal。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP 产品函数体。不得占用 `FX-ITEM-20-001`～`044`。字母名是 **`DEADLINE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-DEADLINE` / `CTR-ITEM-20-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + DISCOVER 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillDiscoveryDeadlineV1`。**不覆盖** Date 比较 / abortSignal / persist / source I/O / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-DISCOVER` `done/accepted`。本刀必须调用 DISCOVER。不得把 `deadlineAt` 喂给 DISCOVER。**禁止**调用 001-F / UPDATE / META / HEAD / PACK |
| 直接后继 | leftover Skill pack resolve 信封已由 [`WO-ITEM-20-001-RESOLVE`](./WO-ITEM-20-001-RESOLVE.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-DISCOVER + identity leftover（EXPIRE / TTL 时间串纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 DISCOVER 四键 + `deadlineAt` + DISCOVER + identity leftover | **closed**（本刀 leftover 钉） |
| `02` Date 先后比较 / abortSignal / persist-intent | **out of scope** |
| `03` `prologue.skill.input.v1` / source I/O | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **discovery deadlineAt 信封 Domain** 半边。不把 001 标 ready。abortSignal 仍 extra。禁止独立 `{ deadlineAt }` wrap。禁止发明 `SKILL_DISCOVERY_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 `new Date`。禁止调用 001-F。

DISCOVER 已收口四键，把 `deadlineAt` 当 extra。公共类型已写死 `deadlineAt: string`。本刀 leftover 钉 identity，不解 ISO/Date、不比较先后。`abortSignal` extra。本刀独立可观察：DISCOVER 合法四键对本刀非法。

## 1. 功能与目标

给 Skill discovery 一条同步 Domain：closed `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }` → 冻结五键信封或稳定错误。不算 digest，不解析 Date，不 persist。

### 1.1 leftover 钉

根闭集恰好五键：`sourceRef`、`ignoreSnapshotRef`、`maxEntries`、`maxBytes`、`deadlineAt`。

优先级：根信封 → 抽出 DISCOVER 四键 → `validateSkillDiscoveryInputV1` → leftover 钉 `deadlineAt` identity。

- **必须**调用 `validateSkillDiscoveryInputV1`。只传 DISCOVER 四键。DISCOVER / 001-F 错误原样返回。**禁止**把 `deadlineAt` 喂给 DISCOVER
- **禁止**把同一根对象整包喂给 DISCOVER。这不是薄 concat
- **禁止**独立闭集 `{ deadlineAt }`（identity wrap 过薄）。**禁止**独立 DISCOVER 四键 wrap（DISCOVER 已验收）
- `deadlineAt` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**解析 Date / ISO。测试可用 `"due.1"`
- extra-key including `abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` → `SKILL_INVALID_MANIFEST`
- DISCOVER 合法四键缺 `deadlineAt` → 本刀 `SKILL_INVALID_MANIFEST`（DISCOVER 会接受；本刀独立可观察）
- 本刀合法五键对 DISCOVER 非法（DISCOVER extra `deadlineAt`）
- 不发明 `SKILL_DISCOVERY_INVALID` / `SKILL_DEADLINE_INVALID` / `prologue.skill.input.v1`
- **禁止** leftover 钉 Date 文法、persist-intent tag、abortSignal
- **禁止**调用 `validateSkillDiscoveryBudgetV1` / `validateSkillUpdateMetaV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `delivery/domain` / `mcp/domain`
- 嵌套 ExactRef 读取走 DISCOVER，本刀不另读 ExactRef

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt } }`，递归 freeze。DISCOVER 四键用 DISCOVER frozen value。

### 1.2 非目标

Date 比较；abortSignal；persist；独立 `{ deadlineAt }`；`prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillDiscoveryInput.deadlineAt` 为 string。架构 `classifyPath` 只认 `skill/domain/`。不 import 001-F 产品。

## 3. 架构位置与调用链

```text
validateSkillDiscoveryDeadlineV1({ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt })
→ 根五键
→ validateSkillDiscoveryInputV1(DISCOVER 四键)
→ identity deadlineAt
→ freeze 或 DISCOVER 错误原样
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillDiscoveryInput` DISCOVER 四键 + `deadlineAt`；001-DISCOVER；31-001-EXPIRE / 29-001-TTL 时间串 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_DISCOVERY_INVALID`。禁止占用 `FX-ITEM-20-001`～`044`。禁止调用 001-F / UPDATE / persist。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DISCOVER.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DEADLINE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/discovery-deadline.ts
packages/sdk/test/fixtures/item-20/discovery-deadline.v1.json
packages/sdk/test/item-20/p0/discovery-deadline.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP 产品函数体。禁止占用 `FX-ITEM-20-001`～`044`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。禁止发明 `prologue.skill.input.v1`。

禁止键：`abortSignal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin`。

## 5. Contract

### CTR-ITEM-20-047

**Surface：** `packages/sdk/src/skill/domain/discovery-deadline.ts#validateSkillDiscoveryDeadlineV1`。无 public export。

**输入 / 输出：** closed `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }` → frozen 同五键。

**稳定错误：** `SKILL_INVALID_MANIFEST` 及 DISCOVER 原样码。本切片不发 `SKILL_DISCOVERY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-045`。001-DISCOVER 回归。不要冻 001 整页。

**版本：** `1`。Date 比较 / persist / abortSignal / 独立 `{ deadlineAt }` / 整包喂 DISCOVER / 调用 001-F / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读目录。不比较先后。

## 7. 验收

`discovery-deadline.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-045",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | DISCOVER 合法四键 + `deadlineAt="due.1"` → `ok` |
| `extra-abort` | 根含 `abortSignal` → `SKILL_INVALID_MANIFEST` |
| `extra-persist` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `missing-deadline` | 无 `deadlineAt` → `SKILL_INVALID_MANIFEST` |
| `missing-source` | 无 `sourceRef` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `sourceRef.kind="skill"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-deadline` | `deadlineAt=""` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillDiscoveryInputV1` 调用；不得含 `validateSkillDiscoveryBudgetV1` / `validateSkillUpdateMetaV1` / `new Date` / `SKILL_DISCOVERY_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain`。001-DISCOVER 回归仍绿。DISCOVER 合法四键对本刀非法。本刀合法五键对 DISCOVER 非法。`deadlineAt` 含 NUL 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/discovery-deadline.test.ts packages/sdk/test/item-20/p0/discovery-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/discovery-deadline.ts packages/sdk/test/item-20/p0/discovery-deadline.test.ts
git diff --check -- packages/sdk/src/skill/domain/discovery-deadline.ts packages/sdk/test/fixtures/item-20/discovery-deadline.v1.json packages/sdk/test/item-20/p0/discovery-deadline.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 DISCOVER；抽出四键，不整包喂；不 persist / digest / Date；不发明 `SKILL_DISCOVERY_INVALID` / `prologue.skill.input.v1`；不解 abortSignal
- [x] legal-min 合法；extra abort/persist/root；missing-deadline / missing-source / wrong-kind / empty-deadline 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 DISCOVER / 001-F 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Date 比较 / persist-intent / 独立 `{ deadlineAt }` / 整包喂 DISCOVER / 调用 001-F / 发明 `prologue.skill.input.v1` / 把 20-001 或 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 页首为 ready。
