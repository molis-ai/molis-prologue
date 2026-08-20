# WO-ITEM-20-001-TRIGGER SkillManifest trigger 信封 Domain（无 timeout 数值界 / 无 secrets 数组 / 无 CORE/ID/EXEC）

> 本页是 ACT-ITEM-20-001 的 **001-TRIGGER** 唯一开工入口。实现者只读本页、CTR-ITEM-20-034、公共类型 `SkillManifest.trigger`、已验收 [`001-ID`](./WO-ITEM-20-001-ID.md)、21-001-CORE boolean leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ trigger }` → leftover 钉 `userInvocable`/`autoInvocable` boolean。**不是** classify 微 WO。**不是** 包装 001-CORE / 001-ID / EXEC。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist-intent。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID 产品函数体。不得占用 `FX-ITEM-20-001`～`031`。字母名是 **`TRIGGER`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-TRIGGER` / `CTR-ITEM-20-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-ID 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillTriggerV1`。**不覆盖** timeoutMs 数值界 / requiredSecrets 数组 / persist / CORE/ID/EXEC wrapping / 001 整页 |
| 已完成前置 | 无产品函数前置。001-CORE / 001-ID / EXEC / 001-C `done/accepted` 但本刀 **禁止** 调用 |
| 直接后继 | [`WO-ITEM-20-001-REQ`](./WO-ITEM-20-001-REQ.md) 领取 leftover SkillSecretRequirement 信封。leftover persist-intent / timeout 数值界 / secrets 数组冲突仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 21-001-CORE boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `trigger.{userInvocable,autoInvocable}` boolean | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 | **out of scope** |
| `03` requiredSecrets 数组 / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillManifest trigger 信封 Domain** 半边。不把 001 标 ready。timeout 数值界 / secrets 数组 / persist 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 SkillManifest 一条同步 Domain：closed `{ trigger }` → 冻结 trigger 信封或稳定错误。不读 timeout，不读 secrets，不 persist。

### 1.1 leftover 钉

Root closed set exactly one key: `{ trigger }`.
`trigger` closed set exactly two keys: `{ userInvocable, autoInvocable }`.

优先级：根信封 → trigger 信封 → 两 boolean。

- `userInvocable` leftover: `typeof === "boolean"`. `0` / `1` / `"true"` illegal.
- `autoInvocable` leftover: `typeof === "boolean"`. `0` / `1` / `"true"` illegal.
- extra-key on root including `execution` / `idempotency` / `timeoutMs` / `requiredSecrets` / `schemaVersion` / `id` / `permissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `persist` → `SKILL_INVALID_MANIFEST`
- extra-key on trigger including `schedule` / `fingerprint` / `callback` → `SKILL_INVALID_MANIFEST`
- Do NOT invent `SKILL_TRIGGER_INVALID`
- Do NOT call `validateSkillManifestCoreV1` / `validateSkillManifestIdentityV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1`
- Do NOT leftover-pin timeoutMs numeric bounds or requiredSecrets array
- No persist, no Date, no sha256Digest, no host/session/agent import

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ trigger:{ userInvocable, autoInvocable } } }`，递归 freeze。

### 1.2 非目标

timeoutMs 数值界；requiredSecrets 数组；persist-intent；包装 CORE / ID / EXEC；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `trigger:{ userInvocable: boolean; autoInvocable: boolean }`。timeout / secrets 数组界未钉，本刀当 extra。boolean leftover 复用 21-001-CORE `enabled`：只认 `typeof === "boolean"`。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillTriggerV1({ trigger })
→ 根一键
→ trigger 两键
→ userInvocable / autoInvocable typeof boolean
→ freeze 或 SKILL_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-ID.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-TRIGGER.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/trigger.ts
packages/sdk/test/fixtures/item-20/trigger.v1.json
packages/sdk/test/item-20/p0/trigger.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID 产品函数体。禁止占用 `FX-ITEM-20-001`～`031`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：根 `execution` / `idempotency` / `timeoutMs` / `requiredSecrets` / `schemaVersion` / `id` / `permissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `persist`；trigger `schedule` / `fingerprint` / `callback`。

## 5. Contract

### CTR-ITEM-20-034

**Surface：** `packages/sdk/src/skill/domain/trigger.ts#validateSkillTriggerV1`。无 public export。

**输入 / 输出：** closed `{ trigger }` → frozen `{ trigger:{ userInvocable, autoInvocable } }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。

**Mock / 消费方：** focused `FX-ITEM-20-032`。001-ID 回归。不要冻 001 整页。

**版本：** `1`。timeout 数值界 / secrets 数组 / persist / 调用 CORE/ID/EXEC / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 timeout / secrets 数组。

## 7. 验收

`trigger.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-032",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-both-true` | userInvocable true + autoInvocable true → `ok` |
| `legal-user-only` | userInvocable true + autoInvocable false → `ok` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-execution` | 根含 `execution` → `SKILL_INVALID_MANIFEST` |
| `extra-secrets` | 根含 `requiredSecrets` → `SKILL_INVALID_MANIFEST` |
| `enabled-one` | userInvocable=1 → `SKILL_INVALID_MANIFEST` |
| `extra-trigger` | trigger 含 `schedule` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | fingerprint extra → `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillManifestCoreV1` / `validateSkillManifestIdentityV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `SKILL_TRIGGER_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `prologue.skill.input.v1`。`autoInvocable="true"` 与缺 `autoInvocable` 在 focused TS 另证。001-ID 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/trigger.test.ts packages/sdk/test/item-20/p0/manifest-identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/trigger.ts packages/sdk/test/item-20/p0/trigger.test.ts
git diff --check -- packages/sdk/src/skill/domain/trigger.ts packages/sdk/test/fixtures/item-20/trigger.v1.json packages/sdk/test/item-20/p0/trigger.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CORE / ID / EXEC / 001-C / digest
- [x] legal-both-true / legal-user-only 合法；timeout / execution / secrets extra；userInvocable=1 / trigger.schedule / fingerprint extra 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 CORE / ID / EXEC 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 调用 CORE/ID/EXEC / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
