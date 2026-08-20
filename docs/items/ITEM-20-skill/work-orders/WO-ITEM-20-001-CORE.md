# WO-ITEM-20-001-CORE SkillManifest 核心信封 Domain（无 timeout / 无 secrets / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-CORE** 唯一开工入口。实现者只读本页、CTR-ITEM-20-032、公共类型 `SkillManifest` 的 `execution`/`idempotency`、已验收 [`001-C`](./WO-ITEM-20-001-C.md)、[`001-EXEC`](./WO-ITEM-20-001-EXEC.md)、[`001-FINITE`](./WO-ITEM-20-001-FINITE.md)。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ execution, idempotency }` → **必须调用** 001-C / EXEC；finite **必须**再调 FINITE。**不是** classify 微 WO。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist。**不得把 20-001 / 31-001 / 09-003 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE 产品函数体。不得占用 `FX-ITEM-20-001`～`029`。字母名是 **`CORE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-CORE` / `CTR-ITEM-20-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-C 8/8 + EXEC 8/8 + FINITE 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillManifestCoreV1`。**不覆盖** timeoutMs / requiredSecrets / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-FINITE` `done/accepted`。本刀必须调用 001-C / EXEC；finite 必须调用 FINITE。不调用 INLINE / STEP / Board 001-D |
| 直接后继 | [`WO-ITEM-20-001-ID`](./WO-ITEM-20-001-ID.md) 领取身份信封。leftover persist-intent / timeout 数值界 / secrets 数组仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 001-C + EXEC + FINITE；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` SkillManifest `execution`+`idempotency` + 001-C/EXEC/FINITE | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 | **out of scope** |
| `03` requiredSecrets 数组 / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 31-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillManifest 核心信封 Domain** 半边。不把 001 标 ready。timeout / secrets / persist 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 SkillManifest 一条同步 Domain：closed `{ execution, idempotency }` → 冻结核心或稳定错误。不读 timeout，不读 secrets，不 persist。

### 1.1 leftover 钉

根闭集恰好两键：`execution`、`idempotency`。

优先级：根信封 → 001-C → EXEC → finite 则 FINITE。

- **必须**调用 `classifySkillIdempotencyV1({ idempotency })`。只传 `{ idempotency }`。001-C 错误原样返回
- **必须**调用 `validateSkillExecutionV1({ execution })`。只传 `{ execution }`。EXEC 错误原样返回（含 `SKILL_LIMIT_EXCEEDED`）
- EXEC 成功且 `kind="finite"`：**必须**调用 `validateFiniteSkillExecutionV1({ execution })`。FINITE 错误原样返回（含 `SKILL_DAG_CYCLE`）。成功用 FINITE value（含 `steps`，不含 `stepCount`）
- EXEC 成功且 `kind="INLINE"|"FORK"`：用 EXEC value。**禁止**调用 FINITE
- extra-key（含 `timeoutMs` / `requiredSecrets` / `schemaVersion` / `trigger` / `permissions`）/ 缺必填 → `SKILL_INVALID_MANIFEST`
- EXEC 合法 `steps=[{}]` + 合法 idempotency → FINITE `SKILL_INVALID_MANIFEST`（本刀独立可观察点）
- 不发明 `SKILL_MANIFEST_INVALID` / `SKILL_IDEMPOTENCY_INVALID` / `SKILL_TIMEOUT_INVALID`
- **禁止**调用 `validateSkillInlineForkContentV1` / `validateFiniteSkillStepV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ execution, idempotency } }`，递归 freeze。

### 1.2 非目标

timeoutMs 数值界；requiredSecrets 数组；persist-intent；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 execution 三分支与 idempotency 三字面。timeout / secrets 数组界未钉，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillManifestCoreV1({ execution, idempotency })
→ 根两键
→ classifySkillIdempotencyV1
→ validateSkillExecutionV1
→ finite: validateFiniteSkillExecutionV1
   INLINE/FORK: EXEC value
→ freeze 或稳定错误
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-FINITE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/manifest-core.ts
packages/sdk/test/fixtures/item-20/manifest-core.v1.json
packages/sdk/test/item-20/p0/manifest-core.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE 产品函数体。禁止占用 `FX-ITEM-20-001`～`029`。禁止把 20-001 / 31-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`timeoutMs` / `requiredSecrets` / `schemaVersion` / `trigger` / `permissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `persist`。

## 5. Contract

### CTR-ITEM-20-032

**Surface：** `packages/sdk/src/skill/domain/manifest-core.ts#validateSkillManifestCoreV1`。无 public export。

**输入 / 输出：** closed `{ execution, idempotency }` → frozen `{ execution, idempotency }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-030`。001-C / EXEC / FINITE 回归。不要冻 001 整页。

**版本：** `1`。timeout / secrets / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`manifest-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-030",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-inline` | INLINE + `none` → `ok` |
| `legal-finite` | 1 合法 step + `caller_key` → `ok`，含 `steps` 不含 `stepCount` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-secrets` | 根含 `requiredSecrets` → `SKILL_INVALID_MANIFEST` |
| `dummy-member` | EXEC 合法 `steps=[{}]` + `none` → `SKILL_INVALID_MANIFEST` |
| `unknown-idempotency` | `idempotency=retry` → `SKILL_INVALID_MANIFEST` |
| `cycle` | finite 环 + `none` → `SKILL_DAG_CYCLE` |
| `too-many` | `totalSteps=65` → `SKILL_LIMIT_EXCEEDED` |

另证：源码含 `classifySkillIdempotencyV1` / `validateSkillExecutionV1` / `validateFiniteSkillExecutionV1` 调用；不得含 `validateSkillInlineForkContentV1` / `validateFiniteSkillStepV1` / `sha256Digest` / `new Date` / `from "../../host` / `prologue.skill.input.v1`。001-C / EXEC / FINITE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/manifest-core.test.ts packages/sdk/test/item-20/p0/idempotency.test.ts packages/sdk/test/item-20/p0/execution.test.ts packages/sdk/test/item-20/p0/finite-execution.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/manifest-core.ts packages/sdk/test/item-20/p0/manifest-core.test.ts
git diff --check -- packages/sdk/src/skill/domain/manifest-core.ts packages/sdk/test/fixtures/item-20/manifest-core.v1.json packages/sdk/test/item-20/p0/manifest-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-C / EXEC；finite 必须调 FINITE；不调 INLINE / STEP / digest
- [x] legal-inline / legal-finite 合法；timeout / secrets extra；dummy-member 非法；环为 `SKILL_DAG_CYCLE`
- [x] 不改 001-C / EXEC / FINITE 产品；20-001 / 31-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 31-001 页首为 ready。
