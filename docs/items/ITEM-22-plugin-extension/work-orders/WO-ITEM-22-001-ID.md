# WO-ITEM-22-001-ID PluginManifest 身份信封 Domain（无 secrets 数组 / 无 persist / 无 001-D/E/F/REQ）

> 本页是 ACT-ITEM-22-001 的 **001-ID** 唯一开工入口。实现者只读本页、CTR-ITEM-22-017、公共类型 `PluginManifest` 的 `schemaVersion`/`id`/`version`、20-001-ID identity leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, id, version }` → leftover 钉 schemaVersion 字面与两身份串。**不是** classify 微 WO。**不是** 包装 001-D/E/F/REQ。**不是** requiredSecrets 数组（length leftover 仍 extra）。**不是** persist。**不得把 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-D / 001-E / 001-F / 001-REQ 产品函数体。不得占用 `FX-ITEM-22-001`～`012`。字母名是 **`ID`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-ID` / `CTR-ITEM-22-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-REQ 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validatePluginManifestIdentityV1`。**不覆盖** requiredSecrets 数组长度/冲突、001-D/E/F/REQ、persist、001-A 整页 |
| 已完成前置 | 无产品函数前置。001-D / 001-E / 001-F / 001-REQ `done/accepted` 但本刀 **禁止** 调用 |
| 直接后继 | leftover Plugin install intent 核心信封已由 [`WO-ITEM-22-001-TICKET`](./WO-ITEM-22-001-TICKET.md) 领取。leftover requiredSecrets 数组冲突 / Host 注入 / fingerprint / 001-A 整页仍开。001-A / 001-B / 001-C 整页仍 blocked。不得把 20-001 / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 20-001-ID identity leftover + schemaVersion 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `schemaVersion`/`id`/`version` identity | **closed**（本刀 leftover 钉） |
| `02` requiredSecrets 数组长度 / 冲突 | **out of scope** |
| `03` 001-D/E/F/REQ wrapping / Host 注入 / persist | **out of scope** |
| `04` 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **PluginManifest 身份信封 Domain** 半边。不把 001-A 标 ready。requiredSecrets 数组 / persist / Host 注入仍开。

## 1. 功能与目标

给 PluginManifest 一条同步 Domain：closed `{ schemaVersion, id, version }` → 冻结身份或稳定错误。不读 skills / secrets 数组，不 persist。

### 1.1 leftover 钉

Root closed set exactly three keys: `{ schemaVersion, id, version }`.

优先级：根信封 → schemaVersion → 两身份串。

- `schemaVersion` leftover exact `"1"`. Number `1` / `"v1"` illegal.
- `id` leftover identity: non-empty string, UTF-8 1..256, no NUL, no unpaired surrogate. Do NOT invent ExactRef regex (manifest id, not ExactRef).
- `version` leftover identity: same identity leftover as id.
- extra-key including `skills` / `mcpServers` / `hooks` / `dynamicTools` / `requiredSecrets` / `requestedPermissions` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `PLUGIN_INVALID_MANIFEST`
- Do NOT invent `PLUGIN_ID_INVALID` / `PLUGIN_NAME_INVALID`
- Do NOT call `classifyPluginSecretKindV1` / `classifyPluginSecretSetupStatusV1` / `classifyPluginLifecycleStateV1` / `validatePluginSecretRequirementV1`
- Do NOT leftover-pin requiredSecrets array length/conflict
- No persist, no Date, no sha256Digest, no host/session/agent import

缺必填 → `PLUGIN_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ schemaVersion:"1", id, version } }`，递归 freeze。

### 1.2 非目标

requiredSecrets 数组长度/冲突；包装 001-D/E/F/REQ；Host 注入；persist；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `schemaVersion:"1"` 与 `id`/`version` 字符串，另含 `skills` / `mcpServers` / `hooks` / `dynamicTools` / `requiredSecrets` / `requestedPermissions`。后列键本刀当 extra，不 leftover 钉 requiredSecrets 数组长度/冲突。`id` 不是 ExactRef。架构 `classifyPath` 只认 `plugin/domain/`。不 import `skill/domain`。

## 3. 架构位置与调用链

```text
validatePluginManifestIdentityV1({ schemaVersion, id, version })
→ 根三键
→ schemaVersion === "1"
→ 两身份串
→ freeze 或 PLUGIN_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`PluginManifest.schemaVersion` / `id` / `version`；20-001-ID identity leftover + schemaVersion 字面；CTR-ITEM-22-003 `PLUGIN_INVALID_MANIFEST`。禁止发明 `PLUGIN_ID_INVALID` / `PLUGIN_NAME_INVALID`。禁止占用 `FX-ITEM-22-001`～`012`。禁止调用 `classifyPluginSecretKindV1` / `classifyPluginSecretSetupStatusV1` / `classifyPluginLifecycleStateV1` / `validatePluginSecretRequirementV1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-REQ.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-ID.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/plugin/domain/manifest-identity.ts
packages/sdk/test/item-22/fixtures/manifest-identity.v1.json
packages/sdk/test/item-22/p0/manifest-identity.test.ts
```

禁止改 001-D / 001-E / 001-F / 001-REQ 产品函数体。禁止占用 `FX-ITEM-22-001`～`012`。禁止把 001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`skills` / `mcpServers` / `hooks` / `dynamicTools` / `requiredSecrets` / `requestedPermissions` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-22-017

**Surface：** `packages/sdk/src/plugin/domain/manifest-identity.ts#validatePluginManifestIdentityV1`。无 public export。

**输入 / 输出：** closed `{ schemaVersion, id, version }` → frozen identity。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_ID_INVALID` / `PLUGIN_NAME_INVALID` / `PLUGIN_SECRET_REQUIREMENT_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-22-013`。001-REQ 回归。不要冻 001-A 整页。

**版本：** `1`。requiredSecrets 数组冲突 / persist / 调用 001-D/E/F/REQ / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不比较 requiredSecrets 数组。

## 7. 验收

`manifest-identity.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-013",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-min` | schemaVersion `"1"` + 非空 id/version → `ok` |
| `extra-secrets` | 根含 `requiredSecrets` → `PLUGIN_INVALID_MANIFEST` |
| `extra-skills` | 根含 `skills` → `PLUGIN_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `PLUGIN_INVALID_MANIFEST` |
| `bad-schema` | `schemaVersion="v1"` → `PLUGIN_INVALID_MANIFEST` |
| `schema-one` | `schemaVersion=1`（number）→ `PLUGIN_INVALID_MANIFEST` |
| `extra-root` | fingerprint extra → `PLUGIN_INVALID_MANIFEST` |
| `empty-version` | `version=""` → `PLUGIN_INVALID_MANIFEST` |

NUL id 在 focused TS 另证，不进 JSON。另证：源码不得含 `classifyPluginSecretKindV1` / `classifyPluginSecretSetupStatusV1` / `classifyPluginLifecycleStateV1` / `validatePluginSecretRequirementV1` / `PLUGIN_ID_INVALID` / `PLUGIN_NAME_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain`。001-REQ 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/manifest-identity.test.ts packages/sdk/test/item-22/p0/secret-requirement.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/plugin/domain/manifest-identity.ts packages/sdk/test/item-22/p0/manifest-identity.test.ts
git diff --check -- packages/sdk/src/plugin/domain/manifest-identity.ts packages/sdk/test/item-22/fixtures/manifest-identity.v1.json packages/sdk/test/item-22/p0/manifest-identity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调用 001-D / 001-E / 001-F / 001-REQ；不调 digest / persist
- [x] legal-min 合法；requiredSecrets / skills / fingerprint extra；空 id / 空 version / `"v1"` / number `1` 为 `PLUGIN_INVALID_MANIFEST`
- [x] 不改 001-D/E/F/REQ 产品；001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 requiredSecrets 数组冲突 / persist / 调用 001-D/E/F/REQ / 把 001-A 或 20-001 或 28-001 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 页首为 ready。
