# WO-ITEM-20-001-HEAD SkillManifest head 信封 Domain（无 timeout 数值界 / 无 secrets 数组 / 无 persist）

> 本页是 ACT-ITEM-20-001 的 **001-HEAD** 唯一开工入口。实现者只读本页、CTR-ITEM-20-037、公共类型 `SkillManifest` 的 `schemaVersion`/`id`/`version`/`description`/`execution`/`idempotency`/`trigger`、已验收 [`001-ID`](./WO-ITEM-20-001-ID.md)、[`001-BODY`](./WO-ITEM-20-001-BODY.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, id, version, description, execution, idempotency, trigger }` → **必须抽出** ID 四键与 BODY 三键。**不是** ID 再包一层。**不是** BODY 再包一层。**不是** 把同一对象整包喂给 ID/BODY。**不是** timeout 数值界。**不是** requiredSecrets 数组。**不是** persist-intent。**不是** classify 微 WO。**不得把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY 产品函数体。不得占用 `FX-ITEM-20-001`～`034`。字母名是 **`HEAD`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-HEAD` / `CTR-ITEM-20-037` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + ID 11/11 + BODY 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateSkillManifestHeadV1`。**不覆盖** timeoutMs 数值界 / requiredSecrets 数组 / persist / 独立 ID wrap / 独立 BODY wrap / 001 整页 |
| 已完成前置 | `WO-ITEM-20-001-ID` / `WO-ITEM-20-001-BODY` `done/accepted`。本刀必须调用 ID / BODY。不调用 CORE / TRIGGER / REQ / EXEC / INLINE / plugin Domain |
| 直接后继 | leftover SkillSourceEntry 信封已由 [`WO-ITEM-20-001-ENTRY`](./WO-ITEM-20-001-ENTRY.md) 关闭。leftover Skill snapshot 信封已由 [`WO-ITEM-20-001-SNAP`](./WO-ITEM-20-001-SNAP.md) 领取。leftover persist-intent / timeout 数值界 / secrets 数组冲突 / SkillResourceDeclaration.maxBytes / allowedToolRefs 数组长度仍开。001 整页仍 blocked。不得把 22-001-A / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-ID + 001-BODY；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 `{ schemaVersion, id, version, description, execution, idempotency, trigger }` + ID + BODY | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 | **out of scope** |
| `03` requiredSecrets 数组 / persist-intent / `prologue.skill.input.v1` | **out of scope** |
| `04` 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **SkillManifest head 信封 Domain** 半边。不把 001 标 ready。timeout 数值界 / secrets 数组 / persist 仍开。禁止发明 `prologue.skill.input.v1`。禁止独立 `{ schemaVersion, id, version, description }`（已是 001-ID）。禁止独立 BODY 三键 wrap（已是 001-BODY）。

## 1. 功能与目标

给 SkillManifest 一条同步 Domain：closed `{ schemaVersion, id, version, description, execution, idempotency, trigger }` → 冻结七键信封或稳定错误。不读 timeout 数值界，不读 secrets 数组，不 persist。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`id`、`version`、`description`、`execution`、`idempotency`、`trigger`。

优先级：根信封 → 抽出 ID 四键 → `validateSkillManifestIdentityV1({ schemaVersion, id, version, description })` → 抽出 BODY 三键 → `validateSkillManifestBodyV1({ execution, idempotency, trigger })`。

- **必须**调用 `validateSkillManifestIdentityV1({ schemaVersion, id, version, description })`。只传这四键。ID 错误原样返回（`SKILL_INVALID_MANIFEST`）。**禁止**把 `execution` / `idempotency` / `trigger` 喂给 ID（ID extra-key 会拒；合法七键整包喂 ID 也会失败）
- **必须**调用 `validateSkillManifestBodyV1({ execution, idempotency, trigger })`。只传这三键。BODY 错误原样返回（`SKILL_INVALID_MANIFEST`，以及 BODY/CORE 可能返回的 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`）。**禁止**把 `schemaVersion` / `id` / `version` / `description` 喂给 BODY（BODY extra-key 会拒；合法七键整包喂 BODY 也会失败）
- **禁止**把同一根对象整包喂给 ID 或 BODY。这不是薄 concat
- **禁止**独立闭集 `{ schemaVersion, id, version, description }`（已是 001-ID，薄 wrap 过薄）。**禁止**独立 BODY 三键 wrap（已是 001-BODY）
- extra-key including `timeoutMs` / `requiredSecrets` / `permissions` / `fingerprint` / `persist` / `inputSchema` / `outputSchema` / `allowedToolRefs` / `resources` → `SKILL_INVALID_MANIFEST`
- BODY 合法 `{ execution, idempotency, trigger }` 缺身份四键 → 本刀 `SKILL_INVALID_MANIFEST`（BODY 会接受该三键；本刀独立可观察）
- ID 合法 `{ schemaVersion, id, version, description }` 缺 body 三键 → 本刀 `SKILL_INVALID_MANIFEST`（ID 会接受该四键；本刀独立可观察）
- BODY 合法 dummy `execution`（EXEC 接受 `steps=[{}]`，FINITE 拒绝）+ 合法 identity → BODY `SKILL_INVALID_MANIFEST` 原样（本刀独立可观察：必须走 BODY，不是自写 execution 浅检查）
- Do NOT leftover-pin timeoutMs numeric bounds or requiredSecrets array
- Do NOT invent persist tag `prologue.skill.input.v1`
- 不发明 `SKILL_HEAD_INVALID` / `SKILL_BODY_INVALID` / `SKILL_ID_INVALID` / `SKILL_MANIFEST_INVALID`
- **禁止**调用 `validateSkillManifestCoreV1` / `validateSkillTriggerV1` / `validateSkillSecretRequirementV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `validateFiniteSkillExecutionV1` / `sha256Digest` / `new Date`
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `plugin/domain`

缺必填 → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ schemaVersion, id, version, description, execution, idempotency, trigger } }`，递归 freeze。`schemaVersion`/`id`/`version`/`description` 用 ID frozen value；`execution`/`idempotency`/`trigger` 用 BODY frozen value。

### 1.2 非目标

timeoutMs 数值界；requiredSecrets 数组长度/冲突；persist-intent；独立 ID wrap；独立 BODY wrap；发明 `prologue.skill.input.v1`；001 整页。

## 2. 必要背景与系统边界

公共类型已写死身份四键 + `execution` + `idempotency` + `trigger:{ userInvocable, autoInvocable }`。001-ID 闭集 `{ schemaVersion, id, version, description }`，body 三键对 ID 是 extra。001-BODY 闭集 `{ execution, idempotency, trigger }`，identity 四键对 BODY 是 extra。timeout / secrets 数组界未钉，本刀当 extra。`permissions` / `inputSchema` / `fingerprint` 属其它 leftover，本刀当 extra。架构 `classifyPath` 只认 `skill/domain/`。

## 3. 架构位置与调用链

```text
validateSkillManifestHeadV1({ schemaVersion, id, version, description, execution, idempotency, trigger })
→ 根七键
→ validateSkillManifestIdentityV1({ schemaVersion, id, version, description })
→ validateSkillManifestBodyV1({ execution, idempotency, trigger })
→ freeze 或 ID/BODY 错误原样
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-BODY.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-HEAD.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/skill/domain/manifest-head.ts
packages/sdk/test/fixtures/item-20/manifest-head.v1.json
packages/sdk/test/item-20/p0/manifest-head.test.ts
```

禁止改 001-A～K / INLINE / EXEC / CAP / BIND / STEP / DAG / FINITE / CORE / ID / TRIGGER / REQ / BODY 产品函数体。禁止占用 `FX-ITEM-20-001`～`034`。禁止把 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `plugin/domain`。

禁止键：`timeoutMs` / `requiredSecrets` / `permissions` / `fingerprint` / `persist` / `inputSchema` / `outputSchema` / `allowedToolRefs` / `resources` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-20-037

**Surface：** `packages/sdk/src/skill/domain/manifest-head.ts#validateSkillManifestHeadV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, id, version, description, execution, idempotency, trigger }` → frozen `{ schemaVersion, id, version, description, execution, idempotency, trigger }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。本切片不发 `SKILL_HEAD_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-035`。001-ID / 001-BODY 回归。不要冻 001 整页。

**版本：** `1`。timeout 数值界 / secrets 数组 / persist / 整包喂 ID/BODY / 独立 ID wrap / 独立 BODY wrap / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 timeout 数值界 / secrets 数组。不注入。

## 7. 验收

`manifest-head.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-035",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ID 合法四键 + BODY 合法 1 step finite + `caller_key` + `userInvocable` true + `autoInvocable` false → `ok`，含 `steps` 不含 `stepCount` |
| `extra-timeout` | 根含 `timeoutMs` → `SKILL_INVALID_MANIFEST` |
| `extra-secrets` | 根含 `requiredSecrets` → `SKILL_INVALID_MANIFEST` |
| `missing-id` | BODY 合法三键、无身份四键 → `SKILL_INVALID_MANIFEST` |
| `extra-root` | 根含 `fingerprint` → `SKILL_INVALID_MANIFEST` |
| `bad-schema` | `schemaVersion="v1"` → `SKILL_INVALID_MANIFEST` |
| `missing-trigger` | ID 合法四键、无 body 三键 → `SKILL_INVALID_MANIFEST` |
| `extra-description` | `description` 含 extra（对象 `{ text }`）→ `SKILL_INVALID_MANIFEST` |

另证：源码含 `validateSkillManifestIdentityV1` 与 `validateSkillManifestBodyV1` 调用；不得含 `validateSkillManifestCoreV1` / `validateSkillTriggerV1` / `validateSkillSecretRequirementV1` / `validateSkillExecutionV1` / `classifySkillIdempotencyV1` / `SKILL_HEAD_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `plugin/domain` / `prologue.skill.input.v1`。001-ID / 001-BODY 回归仍绿。dummy `steps=[{}]` + 合法 identity、以及 BODY `cycle`/`too-many` 在 focused TS 另证错误原样；不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/manifest-head.test.ts packages/sdk/test/item-20/p0/manifest-identity.test.ts packages/sdk/test/item-20/p0/manifest-body.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/skill/domain/manifest-head.ts packages/sdk/test/item-20/p0/manifest-head.test.ts
git diff --check -- packages/sdk/src/skill/domain/manifest-head.ts packages/sdk/test/fixtures/item-20/manifest-head.v1.json packages/sdk/test/item-20/p0/manifest-head.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 ID / BODY；抽出子集，不整包喂；不调 CORE / TRIGGER / REQ / EXEC / digest；不发明 `SKILL_HEAD_INVALID`
- [x] legal-min 合法；extra timeout/secrets/root/description；missing-id / bad-schema / missing-trigger 为 `SKILL_INVALID_MANIFEST`
- [x] 不改 ID / BODY / CORE / TRIGGER / REQ 产品；20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / secrets 数组 / persist / 独立 ID wrap / 独立 BODY wrap / 整包喂 ID 或 BODY / 把 20-001 或 22-001-A 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 20-001 / 22-001-A / 28-001 / 31-001 / 23-001-A 页首为 ready。
