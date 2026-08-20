# WO-ITEM-20-001-REQ SkillSecretRequirement 信封 Domain（无 secrets 数组 / 无 Host 注入 / 无 classify 微 WO）

> 本页是 ACT-ITEM-20-001 的 **001-REQ** 唯一开工入口。实现者只读本页、CTR-ITEM-20-035、公共类型 `SkillSecretRequirement`、已验收 [`001-TRIGGER`](./WO-ITEM-20-001-TRIGGER.md)、22-001-REQ 信封形状、15-001-ID identity leftover、21-001-CORE boolean leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ id, kind, injectionName, required, setupHintCode }` → leftover 钉三身份串 + kind 两字面 + boolean。**不是** classify 微 WO。**不是** 包装 22-001-D / 22-001-REQ。**不是** requiredSecrets 数组长度/冲突。**不是** Host 注入。**不是** persist-intent。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER 产品函数体。不得占用 `FX-ITEM-20-001`～`032`。字母名是 **`REQ`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-REQ` / `CTR-ITEM-20-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-TRIGGER 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillSecretRequirementV1`。**不覆盖** requiredSecrets 数组长度/冲突 / Host 注入 / timeout 数值界 / persist / 001 整页 |
| 已完成前置 | 无产品函数前置。001-TRIGGER / 001-ID / 001-CORE `done/accepted` 但本刀 **禁止** 调用。禁止 import `plugin/domain` |
| 直接后继 | [`WO-ITEM-20-001-BODY`](./WO-ITEM-20-001-BODY.md) 领取 leftover SkillManifest body 信封。leftover persist-intent / timeout 数值界 / secrets 数组冲突仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 22-001-REQ 单条信封 + identity leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `SkillSecretRequirement` 五键 + identity/boolean/kind 字面 | **closed**（本刀 leftover 钉） |
| `02` requiredSecrets 数组长度 / 冲突 | **out of scope** |
| `03` ITEM-13 Host 注入 / value / path | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **单条 SkillSecretRequirement 信封 Domain** 半边。不把 001 标 ready。数组冲突 / Host 注入 / persist 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 Skill secret requirement 一条同步 Domain：closed 五键 → 冻结信封或稳定错误。不读数组冲突，不注入，不 persist。

### 1.1 leftover 钉

根闭集恰好五键：`{ id, kind, injectionName, required, setupHintCode }`。

优先级：根信封 → kind 两字面 → 三身份串 → boolean。

- `kind` leftover 钉公共字面恰好 `environment|credential-file`。未知字面 / 非 string → `SKILL_INVALID_MANIFEST`。**禁止**导出 `classifySkillSecretKindV1`。**禁止**调用 `classifyPluginSecretKindV1` / `validatePluginSecretRequirementV1`。不发明 `SKILL_SECRET_KIND_INVALID`
- `id` / `injectionName` / `setupHintCode` leftover identity：非空 string，UTF-8 1..256，无 NUL，无 unpaired surrogate。**不**发明 env-var / path / ExactRef 正则
- `required` leftover：`typeof === "boolean"`。`0` / `1` / `"true"` illegal
- extra-key including `value` / `path` / `source` / `status` / `secret` / `binding` / `credentialRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist` → `SKILL_INVALID_MANIFEST`
- Do NOT leftover-pin requiredSecrets array length/uniqueness/conflict
- No persist, no Date, no sha256Digest, no host/session/agent/plugin import

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ id, kind, injectionName, required, setupHintCode } }`，递归 freeze。

### 1.2 非目标

requiredSecrets 数组长度/冲突；Host 注入；timeout 数值界；persist-intent；包装 22-001-D/REQ；发明 classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死五键：`id`/`kind`/`injectionName`/`required`/`setupHintCode`。Plugin 同名类型多 `source`，本刀当 extra，且 **禁止** import `plugin/domain`。数组 uniqueness / Host allowlist / injection 仍归 CTR-ITEM-20-013 整页。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillSecretRequirementV1({ id, kind, injectionName, required, setupHintCode })
→ 根五键
→ kind === "environment"|"credential-file"
→ 三身份串
→ required typeof boolean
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-TRIGGER.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-REQ.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/secret-requirement.ts
packages/sdk/test/fixtures/item-20/secret-requirement.v1.json
packages/sdk/test/item-20/p0/secret-requirement.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER 产品函数体。禁止占用 `FX-ITEM-20-001`～`032`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain`。

禁止键：`value` / `path` / `source` / `status` / `secret` / `binding` / `credentialRef` / `fingerprint` / `callback` / `execute` / `grant` / `persist`。

## 5. Contract

### CTR-ITEM-20-035

**Surface：** `packages/sdk/src/skill/domain/secret-requirement.ts#validateSkillSecretRequirementV1`。无 public export。

**输入 / 输出：** closed `{ id, kind, injectionName, required, setupHintCode }` → frozen 信封。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_SECRET_KIND_INVALID` / `SKILL_SETUP_REQUIRED` / `SKILL_SECRET_BINDING_MISMATCH`。

**Mock / 消费方：** focused `FX-ITEM-20-033`。001-TRIGGER 回归。不要冻 001 整页。

**版本：** `1`。数组冲突 / Host 注入 / persist / 调用 plugin Domain / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不比较 requiredSecrets 数组。不注入。

## 7. 验收

`secret-requirement.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-033",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-env` | kind environment + 非空三串 + required true → `ok` |
| `legal-file` | kind credential-file + required false → `ok` |
| `extra-value` | 根含 `value` → `SKILL_INVALID_MANIFEST` |
| `extra-path` | 根含 `path` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `SKILL_INVALID_MANIFEST` |
| `required-one` | `required=1` → `SKILL_INVALID_MANIFEST` |
| `unknown-kind` | `kind="file"` → `SKILL_INVALID_MANIFEST` |
| `extra-root` | fingerprint extra → `SKILL_INVALID_MANIFEST` |

NUL id 在 focused TS 另证，不进 JSON。另证：源码不得含 `classifySkillSecretKindV1` / `classifyPluginSecretKindV1` / `validatePluginSecretRequirementV1` / `SKILL_SECRET_KIND_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `prologue.skill.input.v1`。001-TRIGGER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/secret-requirement.test.ts packages/sdk/test/item-20/p0/trigger.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/secret-requirement.ts packages/sdk/test/item-20/p0/secret-requirement.test.ts
git diff --check -- packages/sdk/src/skill/domain/secret-requirement.ts packages/sdk/test/fixtures/item-20/secret-requirement.v1.json packages/sdk/test/item-20/p0/secret-requirement.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CORE / ID / TRIGGER / EXEC / plugin Domain / digest
- [x] legal-env / legal-file 合法；value / path / fingerprint extra；空 id / required=1 / kind=`file` 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 CORE / ID / TRIGGER 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 secrets 数组冲突 / Host 注入 / persist / 调用 plugin Domain / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
