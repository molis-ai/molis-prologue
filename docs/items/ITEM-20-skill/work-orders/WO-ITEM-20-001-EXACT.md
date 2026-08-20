# WO-ITEM-20-001-EXACT Skill pack exact-commit 信封 Domain（无 digest / 无 persist / 无 Date）

> 本页是 ACT-ITEM-20-001 的 **001-EXACT** 唯一开工入口。实现者只读本页、CTR-ITEM-20-049、公共类型 `SkillPackExactCommit` 的 `packSourceRef`/`provenance`/`licenseId`、20-001-RESOLVE ExactRef leftover、001-META 身份串 leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ packSourceRef, provenance, licenseId }` → leftover 钉 ExactRef + 两身份串。**不是** 独立 `{ packSourceRef }` wrap。**不是** `{ packSourceRef, provenance }` 过薄两键。**不是** RESOLVE 再包一层。**不是** PACK / META 再包一层。**不是** commitHash leftover 钉 identity。**不是** Date 解析器。**不是** persist-intent。**不是** `prologue.skill.input.v1`。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE 产品函数体。不得占用 `FX-ITEM-20-001`～`046`。字母名是 **`EXACT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-EXACT` / `CTR-ITEM-20-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RESOLVE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillPackExactCommitCoreV1`。**不覆盖** digest / persist / Date / fetch / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-RESOLVE` `done/accepted`。本刀 **禁止** 调用 RESOLVE / PACK / META / DISCOVER / DEADLINE |
| 直接后继 | leftover Skill pack fetch 信封已由 [`WO-ITEM-20-001-FETCH`](./WO-ITEM-20-001-FETCH.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度 / commitHash digest 公式仍开。001 整页仍 blocked。不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + META 身份串 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ packSourceRef, provenance, licenseId }` + ExactRef leftover + identity leftover | **closed**（本刀 leftover 钉） |
| `02` commitHash / expectedDigest digest 公式 | **out of scope** |
| `03` persist-intent / Date 文法 / fetch | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Skill pack exact-commit 信封 Domain** 半边。不把 001 标 ready。digest / persist 仍开。禁止独立 `{ packSourceRef }`。禁止两键 `{ packSourceRef, provenance }`（过薄）。禁止 leftover 钉 `commitHash` 为 identity。禁止发明 `SKILL_PACK_INVALID`。禁止发明 `prologue.skill.input.v1`。禁止 `new Date`。禁止调用 RESOLVE / PACK / META。

`SkillPackExactCommit` 三 leftover 键已写死；`commitHash` 仍 extra。本刀独立可观察：RESOLVE 合法三键对本刀非法。本刀合法三键对 RESOLVE 非法。

## 1. 功能与目标

给 Skill pack exact-commit 一条同步 Domain：closed `{ packSourceRef, provenance, licenseId }` → 冻结三键信封或稳定错误。不算 digest，不 persist，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`packSourceRef`、`provenance`、`licenseId`。

优先级：根信封 → leftover 钉 `packSourceRef` ExactRef `"skill-pack-source"` → leftover 钉 `provenance` identity → leftover 钉 `licenseId` identity。

- **禁止**调用 `validateSkillPackResolveInputV1` / `validateSkillRegisterPackV1` / `validateSkillRegisterMetaV1` / `validateSkillDiscoveryDeadlineV1` / `validateSkillDiscoveryInputV1`
- **禁止**独立闭集 `{ packSourceRef }`。**禁止**独立闭集 `{ packSourceRef, provenance }`（过薄）
- `packSourceRef` leftover 钉 `ExactRef<"skill-pack-source">` 三键 `{ kind, id, revision }`：`kind==="skill-pack-source"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `provenance` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**当 number
- `licenseId` leftover 钉同一 identity。测试可用 `"lic.1"`
- extra-key including `commitHash` / `expectedDigest` / `contentDigest` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `requestedRef` / `deadlineAt` / `abortSignal` → `SKILL_INVALID_MANIFEST`
- RESOLVE 合法三键出现在根 → 本刀 `SKILL_INVALID_MANIFEST`
- 本刀合法三键对 RESOLVE 非法
- 不发明 `SKILL_PACK_INVALID` / `SKILL_EXACT_INVALID` / `prologue.skill.input.v1`
- **禁止** leftover 钉 digest 公式、Date 文法、persist-intent tag
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain` / `delivery/domain` / `mcp/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ packSourceRef, provenance, licenseId } }`，递归 freeze。成功值不得含 `commitHash`。

### 1.2 非目标

digest；persist；Date；独立 `{ packSourceRef }`；RESOLVE 三键 wrap；PACK 信封；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SkillPackExactCommit` 四键，其中 `commitHash` 公式未钉故 extra。架构 `classifyPath` 只认 `skill/domain/`。不 import RESOLVE / PACK 产品。

## 3. 架构位置与调用链

```text
validateSkillPackExactCommitCoreV1({ packSourceRef, provenance, licenseId })
→ 根三键
→ ExactRef skill-pack-source
→ identity provenance
→ identity licenseId
→ freeze
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SkillPackExactCommit` 三 leftover 键；20-001-RESOLVE ExactRef leftover；001-META 身份串 leftover；CTR-ITEM-20-003 `SKILL_INVALID_MANIFEST`。禁止发明 `SKILL_PACK_INVALID`。禁止占用 `FX-ITEM-20-001`～`046`。禁止调用 RESOLVE / PACK / META / DISCOVER / DEADLINE 产品。禁止发明 `prologue.skill.input.v1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-RESOLVE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-EXACT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/pack-exact.ts
packages/sdk/test/fixtures/item-20/pack-exact.v1.json
packages/sdk/test/item-20/p0/pack-exact.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY / HEAD / ENTRY / META / UPDATE / DISCOVER / UNREGISTER / PACK / REWRITE / STATUS / SNAP / DEADLINE / RESOLVE 产品函数体。禁止占用 `FX-ITEM-20-001`～`046`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain` / `mcp/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。禁止发明 `prologue.skill.input.v1`。

禁止键：`commitHash` / `expectedDigest` / `contentDigest` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `manifest` / `origin` / `requestedRef` / `deadlineAt` / `abortSignal`。

## 5. Contract

### CTR-ITEM-20-049

**Surface：** `packages/sdk/src/skill/domain/pack-exact.ts#validateSkillPackExactCommitCoreV1`。无 public export。

**输入 / 输出：** closed `{ packSourceRef, provenance, licenseId }` → frozen 同三键。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_PACK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-047`。001-RESOLVE 回归。不要冻 001 整页。

**版本：** `1`。digest / persist / Date / 独立 `{ packSourceRef }` / 两键过薄 / leftover 钉 commitHash identity / 调用 RESOLVE/PACK/META / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不读 pack。不比较先后。

## 7. 验收

`pack-exact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-047",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `packSourceRef.kind="skill-pack-source"` + `provenance="prov.1"` + `licenseId="lic.1"` → `ok` |
| `extra-hash` | 根含 `commitHash` → `SKILL_INVALID_MANIFEST` |
| `extra-persist` | 根含 `persist` → `SKILL_INVALID_MANIFEST` |
| `missing-license` | 无 `licenseId` → `SKILL_INVALID_MANIFEST` |
| `missing-ref` | 无 `packSourceRef` → `SKILL_INVALID_MANIFEST` |
| `wrong-kind` | `packSourceRef.kind="skill-pack"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `empty-provenance` | `provenance=""` → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillPackResolveInputV1` / `validateSkillRegisterPackV1` / `validateSkillRegisterMetaV1` / `new Date` / `SKILL_PACK_INVALID` / `prologue.skill.input.v1` / `sha256Digest` / `from "../../host` / `plugin/domain` / `mcp/domain` / `delivery/domain`。001-RESOLVE 回归仍绿。RESOLVE 合法三键对本刀非法。本刀合法三键对 RESOLVE 非法。`packSourceRef.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/pack-exact.test.ts packages/sdk/test/item-20/p0/pack-resolve.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/pack-exact.ts packages/sdk/test/item-20/p0/pack-exact.test.ts
git diff --check -- packages/sdk/src/skill/domain/pack-exact.ts packages/sdk/test/fixtures/item-20/pack-exact.v1.json packages/sdk/test/item-20/p0/pack-exact.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 RESOLVE / PACK / META / digest / Date；不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`；不 leftover 钉 commitHash identity
- [x] legal-min 合法；extra hash/persist/root；missing-license / missing-ref / wrong-kind / empty-provenance 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 RESOLVE / PACK 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / persist-intent / leftover 钉 commitHash identity / 独立 `{ packSourceRef }` / 两键过薄 / 调用 RESOLVE/PACK/META / 发明 `prologue.skill.input.v1` / 把 20-001 或 29-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A / 29-001 页首为 ready。
