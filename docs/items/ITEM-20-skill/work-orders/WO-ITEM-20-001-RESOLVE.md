# WO-ITEM-20-001-RESOLVE Skill pack resolve 信封 Domain（无 digest / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-RESOLVE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-048、公共类型 `SkillPackResolveInput` 的 `packSourceRef`/`requestedRef`/`deadlineAt`、20-001-UPDATE ExactRef leftover、15-001-ID identity leftover、001-DEADLINE 时间串 leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ packSourceRef, requestedRef, deadlineAt }` → leftover 钉 ExactRef + 两身份串。**不是** 独立 `{ packSourceRef }` wrap。**不是** `{ packSourceRef, requestedRef }` 过薄两键。**不是** DISCOVER 再包一层。**不是** PACK 再包一层。**不是** fingerprint digest。**不是** Date 解析器。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE 产品函数体。不得占用 `FX-ITEM-20-001`～`045`。字母名是 **`RESOLVE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-RESOLVE` / `CTR-ITEM-20-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + DEADLINE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillPackResolveInputV1`。**不覆盖** digest / persist / Date 比较 / exactCommit / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-DEADLINE` `done/accepted`。本刀 **禁止** 调用 DEADLINE / DISCOVER / PACK / 001-F（pack resolve 无 sourceRef/maxEntries/manifest） |
| 直接后继 | leftover Skill pack exact-commit 信封已由 [`WO-ITEM-20-001-EXACT`](./WO-ITEM-20-001-EXACT.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / commitHash digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover + DEADLINE 时间串 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ packSourceRef, requestedRef, deadlineAt }` + ExactRef leftover + identity leftover | **closed**（本刀 leftover 钉） |
| `02` expectedDigest / commitHash digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / exactCommit | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill pack resolve 信封 Domain** 半边。不把 001 标 ready。digest / persist 仍开。禁止独立 `{ packSourceRef }`。禁止两键 `{ packSourceRef, requestedRef }`（过薄）。禁止发明 `SKILL_PACK_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 `new Date`。禁止调用 PACK / DISCOVER / DEADLINE。

`SkillPackResolveInput` 三 leftover 键已写死。本刀独立可观察：DEADLINE 合法五键对本刀非法。本刀合法三键对 DEADLINE 非法。

## 1. 功能与目标

给 Skill pack resolve 一条同步 Domain：closed `{ packSourceRef, requestedRef, deadlineAt }` → 冻结三键信封或稳定错误。不算 digest，不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`packSourceRef`、`requestedRef`、`deadlineAt`。

优先级：根信封 → leftover 钉 `packSourceRef` ExactRef `"skill-pack-source"` → leftover 钉 `requestedRef` identity → leftover 钉 `deadlineAt` identity。

- **禁止**调用 `validateSkillDiscoveryDeadlineV1` / `validateSkillDiscoveryInputV1` / `validateSkillRegisterPackV1` / `validateSkillDiscoveryBudgetV1`
- **禁止**独立闭集 `{ packSourceRef }`（ExactRef wrap 过薄）。**禁止**独立闭集 `{ packSourceRef, requestedRef }`（过薄）
- `packSourceRef` leftover 钉 `ExactRef<"skill-pack-source">` 三键 `{ kind, id, revision }`：`kind==="skill-pack-source"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `requestedRef` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**当 number
- `deadlineAt` leftover 钉同一 identity。**不**解析 Date / ISO。测试可用 `"due.1"`
- extra-key including `expectedDigest` / `exactCommit` / `commitHash` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `abortSignal` / `sourceRef` / `maxEntries` → `SKILL_INVALID_MANIFEST`
- DEADLINE 合法五键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法三键对 DEADLINE 非法
- 不发明 `SKILL_PACK_INVALID` / `SKILL_RESOLVE_INVALID` / `prologue.skill.input.v1`
- **禁止** leftover 钉 digest 公式、Date 文法、persist-intent tag
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `delivery/domain` / `mcp/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ packSourceRef, requestedRef, deadlineAt } }`，递归 freeze。

### 1.2 非目标

digest；persist；Date 比较；独立 `{ packSourceRef }`；DISCOVER 五键 wrap；PACK 信封；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillPackResolveInput` 三键。架构 `classifyPath` 只认 `skill/domain/`。不 import PACK / DISCOVER 产品。

## 3. 架构位置与调用链

```text
validateSkillPackResolveInputV1({ packSourceRef, requestedRef, deadlineAt })
→ 根三键
→ ExactRef skill-pack-source
→ identity requestedRef
→ identity deadlineAt
→ freeze
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillPackResolveInput` 三键；20-001-UPDATE ExactRef leftover；001-DEADLINE 时间串 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_PACK_INVALID`。禁止占用 `FX-ITEM-20-001`～`045`。禁止调用 PACK / DISCOVER / DEADLINE 产品。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-DEADLINE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RESOLVE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/pack-resolve.ts
packages/sdk/test/fixtures/item-20/pack-resolve.v1.json
packages/sdk/test/item-20/p0/pack-resolve.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE 产品函数体。禁止占用 `FX-ITEM-20-001`～`045`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。禁止发明 `prologue.skill.input.v1`。

禁止键：`expectedDigest` / `exactCommit` / `commitHash` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `abortSignal` / `sourceRef` / `maxEntries`。

## 5. Contract

### CTR-ITEM-20-048

**Surface：** `packages/sdk/src/skill/domain/pack-resolve.ts#validateSkillPackResolveInputV1`。无 public export。

**输入 / 输出：** closed `{ packSourceRef, requestedRef, deadlineAt }` → frozen 同三键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_PACK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-046`。001-DEADLINE 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / 独立 `{ packSourceRef }` / 两键过薄 / 调用 PACK/DISCOVER/DEADLINE / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 pack。不比较先后。

## 7. 验收

`pack-resolve.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-046",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `packSourceRef.kind="skill-pack-source"` + `requestedRef="skill.1"` + `deadlineAt="due.1"` → `ok` |
| `extra-digest` | 根含 `expectedDigest` → `SKILL_INVALID_MANIFEST` |
| `extra-persist` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `missing-deadline` | 无 `deadlineAt` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `packSourceRef` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `packSourceRef.kind="skill-source"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-deadline` | `deadlineAt=""` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillDiscoveryDeadlineV1` / `validateSkillDiscoveryInputV1` / `validateSkillRegisterPackV1` / `new Date` / `SKILL_PACK_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain`。001-DEADLINE 回归仍绿。DEADLINE 合法五键对本刀非法。本刀合法三键对 DEADLINE 非法。`packSourceRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/pack-resolve.test.ts packages/sdk/test/item-20/p0/discovery-deadline.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/pack-resolve.ts packages/sdk/test/item-20/p0/pack-resolve.test.ts
git diff --check -- packages/sdk/src/skill/domain/pack-resolve.ts packages/sdk/test/fixtures/item-20/pack-resolve.v1.json packages/sdk/test/item-20/p0/pack-resolve.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 DEADLINE / DISCOVER / PACK / digest / Date；不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`
- [x] legal-min 合法；extra digest/persist/root；missing-deadline / missing-ref / wrong-kind / empty-deadline 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 DEADLINE / PACK 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / persist-intent / Date 比较 / 独立 `{ packSourceRef }` / 两键过薄 / 调用 PACK/DISCOVER/DEADLINE / 发明 `prologue.skill.input.v1` / 把 20-001 或 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 页首为 ready。
