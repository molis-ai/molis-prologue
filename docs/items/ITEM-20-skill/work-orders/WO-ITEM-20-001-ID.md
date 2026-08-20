# WO-ITEM-20-001-ID SkillManifest 身份信封 Domain（无 timeout / 无 secrets / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-ID** 唯一开工入口。实现者只读本页、CTR-ITEM-20-033、公共类型 `SkillManifest` 的 `schemaVersion`/`id`/`version`/`description`、已验收 [`001-CORE`](./WO-ITEM-20-001-CORE.md)、15-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, id, version, description }` → leftover 钉 schemaVersion 字面与三身份串。**不是** classify 微 WO。**不是** CORE 再包一层 execution。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist。**不得把 20-001 / 31-001 / 23-001-A / 23-001-B 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE 产品函数体。不得占用 `FX-ITEM-20-001`～`030`。字母名是 **`ID`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-ID` / `CTR-ITEM-20-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + CORE 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillManifestIdentityV1`。**不覆盖** timeoutMs / requiredSecrets / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-CORE` `done/accepted`。本刀不调用 CORE / EXEC / 001-C |
| 直接后继 | [`WO-ITEM-20-001-TRIGGER`](./WO-ITEM-20-001-TRIGGER.md) 领取 leftover trigger envelope。leftover persist-intent / timeout 数值界 / secrets 数组仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` 15-001-ID identity leftover + schemaVersion 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `schemaVersion`/`id`/`version`/`description` identity | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 | **out of scope** |
| `03` requiredSecrets 数组 / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillManifest 身份信封 Domain** 半边。不把 001 标 ready。timeout / secrets / persist 仍开。禁止发明 `prologue.skill.input.v1`。

## 1. 功能与目标

给 SkillManifest 一条同步 Domain：closed `{ schemaVersion, id, version, description }` → 冻结身份或稳定错误。不读 execution，不 persist。

### 1.1 leftover 钉

根闭集恰好四键：`schemaVersion`、`id`、`version`、`description`。

优先级：根信封 → schemaVersion → 三身份串。

- `schemaVersion` leftover 钉恰好 `"1"`。其他 string / `1` / `"v1"` 非法
- `id` / `version` / `description` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 ExactRef 正则（description 可含空格）
- extra-key（含 `execution` / `idempotency` / `timeoutMs` / `requiredSecrets` / `trigger` / `permissions` / `fingerprint`）/ 缺必填 → `SKILL_INVALID_MANIFEST`
- 不发明 `SKILL_ID_INVALID` / `SKILL_VERSION_INVALID` / `SKILL_NAME_INVALID`
- **禁止**调用 `validateSkillManifestCoreV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ schemaVersion:"1", id, version, description } }`，递归 freeze。

### 1.2 非目标

timeoutMs 数值界；requiredSecrets 数组；persist-intent；execution 信封；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `schemaVersion:"1"` 与三字符串。CORE 已把 execution/idempotency 当核心，本刀只收身份。timeout / secrets 数组界未钉，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillManifestIdentityV1({ schemaVersion, id, version, description })
→ 根四键
→ schemaVersion === "1"
→ 三身份串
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
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-CORE.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-ID.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/manifest-identity.ts
packages/sdk/test/fixtures/item-20/manifest-identity.v1.json
packages/sdk/test/item-20/p0/manifest-identity.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE 产品函数体。禁止占用 `FX-ITEM-20-001`～`030`。禁止把 20-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execution` / `idempotency` / `timeoutMs` / `requiredSecrets` / `trigger` / `permissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `persist`。

## 5. Contract

### CTR-ITEM-20-033

**Surface：** `packages/sdk/src/skill/domain/manifest-identity.ts#validateSkillManifestIdentityV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, id, version, description }` → frozen identity。

**稳定错误：** `SKILL_INVALID_MANIFEST`。

**Mock / 消费方：** focused `FX-ITEM-20-031`。CORE 回归。不要冻 001 整页。

**版本：** `1`。timeout / secrets / persist / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`manifest-identity.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-031",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | schemaVersion `"1"` + 三非空身份串 → `ok` |
| `space-description` | description 含空格 → `ok` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-secrets` | 根含 `requiredSecrets` → `SKILL_INVALID_MANIFEST` |
| `extra-execution` | 根含 `execution` → `SKILL_INVALID_MANIFEST` |
| `bad-schema` | `schemaVersion="v1"` → `SKILL_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `SKILL_INVALID_MANIFEST` |
| `schema-one` | `schemaVersion=1`（number）→ `SKILL_INVALID_MANIFEST` |

另证：源码不得含 `validateSkillManifestCoreV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `sha256Digest` / `new Date` / `from "../../host` / `prologue.skill.input.v1`。CORE 回归仍绿。NUL id 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/manifest-identity.test.ts packages/sdk/test/item-20/p0/manifest-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/manifest-identity.ts packages/sdk/test/item-20/p0/manifest-identity.test.ts
git diff --check -- packages/sdk/src/skill/domain/manifest-identity.ts packages/sdk/test/fixtures/item-20/manifest-identity.v1.json packages/sdk/test/item-20/p0/manifest-identity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 CORE / EXEC / 001-C / digest
- [x] legal-min 合法；timeout / secrets / execution extra；空 id / 错 schemaVersion 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 CORE 产品；20-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 把 20-001 或 31-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 31-001 / 23-001-A 页首为 ready。
