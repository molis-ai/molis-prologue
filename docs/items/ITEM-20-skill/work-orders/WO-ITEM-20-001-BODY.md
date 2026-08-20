# WO-ITEM-20-001-BODY SkillManifest body 信封 Domain（无 timeout 数值界 / 无 secrets 数组 / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-BODY** 唯一开工入口。实现者只读本页、CTR-ITEM-20-036、公共类型 `SkillManifest` 的 `execution`/`idempotency`/`trigger`、已验收 [`001-CORE`](./WO-ITEM-20-001-CORE.md)、[`001-TRIGGER`](./WO-ITEM-20-001-TRIGGER.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ execution, idempotency, trigger }` → **必须抽出** CORE 两键与 TRIGGER 一键。**不是** CORE 再包一层 trigger。**不是** 把同一对象整包喂给 CORE/TRIGGER。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist-intent。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ 产品函数体。不得占用 `FX-ITEM-20-001`～`033`。字母名是 **`BODY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-BODY` / `CTR-ITEM-20-036` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + CORE 10/10 + TRIGGER 11/11 + REQ 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillManifestBodyV1`。**不覆盖** timeoutMs 数值界 / requiredSecrets 数组 / persist / ID wrapping / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-CORE` / `WO-ITEM-20-001-TRIGGER` `done/accepted`。本刀必须调用 CORE / TRIGGER。不调用 ID / REQ / EXEC / INLINE / plugin Domain |
| 直接后继 | [`WO-ITEM-20-001-HEAD`](./WO-ITEM-20-001-HEAD.md) 领取 leftover SkillManifest head 信封。leftover persist-intent / timeout 数值界 / secrets 数组冲突仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-CORE + 001-TRIGGER；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ execution, idempotency, trigger }` + CORE + TRIGGER | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 | **out of scope** |
| `03` requiredSecrets 数组 / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillManifest body 信封 Domain** 半边。不把 001 标 ready。timeout 数值界 / secrets 数组 / persist 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 SkillManifest 一条同步 Domain：closed `{ execution, idempotency, trigger }` → 冻结三键信封或稳定错误。不读 timeout 数值界，不读 secrets 数组，不 persist。

### 1.1 leftover 钉

根闭集恰好三键：`execution`、`idempotency`、`trigger`。

优先级：根信封 → 抽出 CORE 两键 → `validateSkillManifestCoreV1({ execution, idempotency })` → 抽出 `{ trigger }` → `validateSkillTriggerV1({ trigger })`。

- **必须**调用 `validateSkillManifestCoreV1({ execution, idempotency })`。只传这两键。CORE 错误原样返回（`SKILL_INVALID_MANIFEST`，以及 CORE 可能返回的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。**禁止**把 `trigger` 喂给 CORE（CORE extra-key 会拒；合法三键整包喂 CORE 也会失败）
- **必须**调用 `validateSkillTriggerV1({ trigger })`。只传 `{ trigger }`。TRIGGER 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `execution` / `idempotency` 喂给 TRIGGER（TRIGGER extra-key 会拒）
- **禁止**把同一根对象整包喂给 CORE 或 TRIGGER。这不是薄 concat
- extra-key including `timeoutMs` / `requiredSecrets` / `schemaVersion` / `id` / `permissions` / `fingerprint` / `persist` → `SKILL_INVALID_MANIFEST`
- CORE 合法 `{ execution, idempotency }` 缺 `trigger` → 本刀 `SKILL_INVALID_MANIFEST`（CORE 会接受该两键；本刀独立可观察）
- TRIGGER 合法 `{ trigger }` 缺 `execution`/`idempotency` → 本刀 `SKILL_INVALID_MANIFEST`（TRIGGER 会接受该一键；本刀独立可观察）
- CORE 合法 dummy `execution`（EXEC 接受 `steps=[{}]`，FINITE 拒绝）+ 合法 trigger → CORE `SKILL_INVALID_MANIFEST` 原样（本刀独立可观察：必须走 CORE，不是自写 execution 浅检查）
- Do NOT leftover-pin timeoutMs numeric bounds or requiredSecrets array
- Do NOT invent persist tag `prologue.skill.input.v1`
- 不发明 `SKILL_BODY_INVALID` / `SKILL_TRIGGER_INVALID` / `SKILL_MANIFEST_INVALID`
- **禁止**调用 `validateSkillManifestIdentityV1` / `validateSkillSecretRequirementV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `validateFiniteSkillExecutionV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ execution, idempotency, trigger } }`，递归 freeze。`execution`/`idempotency` 用 CORE frozen value；`trigger` 用 TRIGGER frozen value。

### 1.2 非目标

timeoutMs 数值界；requiredSecrets 数组长度/冲突；persist-intent；包装 ID / REQ；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `execution` + `idempotency` + `trigger:{ userInvocable, autoInvocable }`。001-CORE 闭集 `{ execution, idempotency }`，`trigger` 对 CORE 是 extra。001-TRIGGER 闭集 `{ trigger }`，`execution`/`idempotency` 对 TRIGGER 是 extra。timeout / secrets 数组界未钉，本刀当 extra。`schemaVersion`/`id`/`permissions` 属 ID/其它 leftover，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillManifestBodyV1({ execution, idempotency, trigger })
→ 根三键
→ validateSkillManifestCoreV1({ execution, idempotency })
→ validateSkillTriggerV1({ trigger })
→ freeze 或 CORE/TRIGGER 错误原样
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-REQ.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-BODY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/manifest-body.ts
packages/sdk/test/fixtures/item-20/manifest-body.v1.json
packages/sdk/test/item-20/p0/manifest-body.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ 产品函数体。禁止占用 `FX-ITEM-20-001`～`033`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain`。

禁止键：`timeoutMs` / `requiredSecrets` / `schemaVersion` / `id` / `permissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `persist`。

## 5. Contract

### CTR-ITEM-20-036

**Surface：** `packages/sdk/src/skill/domain/manifest-body.ts#validateSkillManifestBodyV1`。无 public export。

**输入 / 输出：** closed `{ execution, idempotency, trigger }` → frozen `{ execution, idempotency, trigger }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。本切片不发 `SKILL_BODY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-034`。001-CORE / 001-TRIGGER / 001-REQ 回归。不要冻 001 整页。

**版本：** `1`。timeout 数值界 / secrets 数组 / persist / 整包喂 CORE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 timeout 数值界 / secrets 数组。不注入。

## 7. 验收

`manifest-body.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-034",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-finite-user` | CORE 合法 1 step finite + `caller_key` + `userInvocable` true + `autoInvocable` false → `ok`，含 `steps` 不含 `stepCount` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-secrets` | 根含 `requiredSecrets` → `SKILL_INVALID_MANIFEST` |
| `missing-trigger` | CORE 合法两键、无 `trigger` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `trigger-one` | `userInvocable=1` → `SKILL_INVALID_MANIFEST` |
| `missing-execution` | TRIGGER 合法 `{ trigger }`、无 `execution`/`idempotency` → `SKILL_INVALID_MANIFEST` |
| `extra-trigger` | `trigger` 含 `schedule` → `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillManifestCoreV1` 与 `validateSkillTriggerV1` 调用；不得含 `validateSkillManifestIdentityV1` / `validateSkillSecretRequirementV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `SKILL_BODY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `prologue.skill.input.v1`。001-CORE / 001-TRIGGER / 001-REQ 回归仍绿。dummy `steps=[{}]` + 合法 trigger、以及 CORE `cycle`/`too-many` 在 focused TS 另证错误原样；不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/manifest-body.test.ts packages/sdk/test/item-20/p0/manifest-core.test.ts packages/sdk/test/item-20/p0/trigger.test.ts packages/sdk/test/item-20/p0/secret-requirement.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/manifest-body.ts packages/sdk/test/item-20/p0/manifest-body.test.ts
git diff --check -- packages/sdk/src/skill/domain/manifest-body.ts packages/sdk/test/fixtures/item-20/manifest-body.v1.json packages/sdk/test/item-20/p0/manifest-body.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CORE / TRIGGER；抽出子集，不整包喂；不调 ID / REQ / EXEC / digest
- [x] legal-finite-user 合法；extra timeout/secrets/root/trigger；missing-trigger / trigger-one / missing-execution 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 CORE / TRIGGER / ID / REQ 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 整包喂 CORE / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
