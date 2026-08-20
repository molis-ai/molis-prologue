# WO-ITEM-22-001-REQ PluginSecretRequirement 信封 Domain（无 Host 注入 / 无冲突表）

> 本页是 ACT-ITEM-22-001 的 **001-REQ** 唯一开工入口。实现者只读本页、CTR-ITEM-22-016、公共类型 `PluginSecretRequirement`、已验收 [`001-D`](./WO-ITEM-22-001-D.md)、CTR-ITEM-22-004。这是一份可独立观察的 **组合 Domain** 切片：闭集六键信封 → **必须调用** 001-D。**不是** classify 微 WO。**不是** 001-D 再包一层 kind。**不是** setup status。**不是** 数组冲突表。**不是** Host 注入。**不得把 22-001-A / 001-B / 001-C / 10-002 / 08-004 / 13-004 整页标 ready。** 不得改 001-D / 001-E / 001-F 产品函数体。不得占用 `FX-ITEM-22-001`～`011`。字母名是 **`REQ`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-REQ` / `CTR-ITEM-22-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-D 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validatePluginSecretRequirementV1`。**不覆盖** requiredSecrets 数组去重/冲突、Host 注入、001-A 整页 |
| 已完成前置 | `WO-ITEM-22-001-D` `done/accepted`。本刀必须调用 001-D。不调用 001-E / 001-F |
| 直接后继 | [`WO-ITEM-22-001-ID`](./WO-ITEM-22-001-ID.md) 领取 leftover identity envelope。requiredSecrets 数组冲突 / Host 注入 / 001-A 整页仍开。001-A / 001-B / 001-C 整页仍 blocked |
| 迁移分类 | `适配复用` 001-D kind + 公共类型六键 + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `PluginSecretRequirement` 六键 + 001-D `kind` | **closed**（本刀 leftover 钉） |
| `02` requiredSecrets 数组去重 / `PLUGIN_SECRET_REQUIREMENT_CONFLICT` | **out of scope** |
| `03` ITEM-13 Host 注入 / value / path | **out of scope** |
| `04` 22-001-A / 001-B / 001-C / 10-002 / 08-004 / 13-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **单条 PluginSecretRequirement 信封 Domain** 半边。不把 001-A 标 ready。数组冲突 / Host 注入仍开。

## 1. 功能与目标

给 Plugin secret requirement 一条同步 Domain 校验：closed 六键 → 冻结信封或稳定错误。不读数组冲突，不注入，不 persist。

### 1.1 leftover 钉

根闭集恰好六键：`id` / `source` / `kind` / `injectionName` / `required` / `setupHintCode`。

优先级：根信封 → `kind`（001-D）→ 其余键。

- **必须**调用 `classifyPluginSecretKindV1({ kind })`。只传 `{ kind }`。001-D 错误原样返回
- `id` / `injectionName` / `setupHintCode` leftover 钉自 15-001-ID identity leftover：非空 string，UTF-8 `1..256`，无 NUL / unpaired surrogate。**不**发明 env-var / path / ExactRef 正则
- `required` leftover 钉：`typeof === "boolean"`。`0` / `1` / `"true"` 非法
- `source` leftover 钉标签联合（两闭集，互斥）：
  - `{ kind: "plugin" }`：恰好一键，`kind` 字面只能是 `plugin`
  - `{ skillRef, requirementId }`：恰好两键。`requirementId` 同 identity leftover。`skillRef` leftover 钉公共 `ExactRef<"skill">` 三键 `{ kind, id, revision }`：`kind==="skill"`；`id` leftover 钉自 20-001-CAP ExactRef：UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` leftover 钉 `1..2147483647` 非 `-0`
- extra-key（含 `value` / `path` / `callback` / `execute` / `grant` / `fingerprint` / `status` / `secret` / `binding` / `credentialRef`）/ 缺键 / 未知 source 形 / 坏 ExactRef → `PLUGIN_INVALID_MANIFEST`
- 不发明 `PLUGIN_SECRET_REQUIREMENT_INVALID` / `PLUGIN_SECRET_SOURCE_INVALID`
- **禁止**调用 `classifyPluginSecretSetupStatusV1` / `classifyPluginLifecycleStateV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `skill/domain` / `session/**` / `agent/**`

成功 `{ status:"ok", value:{ id, source, kind, injectionName, required, setupHintCode } }`，递归 freeze。

### 1.2 非目标

requiredSecrets 数组去重/冲突；Host 注入；001-E status；001-F lifecycle；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死六键与 source 标签联合。001-D 已钉 `kind` 两字面。CTR-004 禁止 value/path/credential/callback；本刀用禁止键 + 闭集落实，不解析 injectionName 为路径。字符串上界 leftover 钉既有 identity leftover，不发明新界。架构 `classifyPath` 只认 `plugin/domain/`。

## 3. 架构位置与调用链

```text
validatePluginSecretRequirementV1({ id, source, kind, injectionName, required, setupHintCode })
→ 根六键
→ classifyPluginSecretKindV1({ kind })
→ identity 字符串 + boolean + source 标签联合
→ freeze 或 PLUGIN_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-D.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-REQ.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/plugin/domain/secret-requirement.ts
packages/sdk/test/item-22/fixtures/secret-requirement.v1.json
packages/sdk/test/item-22/p0/secret-requirement.test.ts
```

禁止改 001-D / 001-E / 001-F 产品函数体。禁止占用 `FX-ITEM-22-001`～`011`。禁止把 001-A / 001-B / 001-C 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`value` / `path` / `callback` / `execute` / `grant` / `fingerprint` / `status` / `secret` / `binding` / `credentialRef`。

## 5. Contract

### CTR-ITEM-22-016

**Surface：** `packages/sdk/src/plugin/domain/secret-requirement.ts#validatePluginSecretRequirementV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `PluginSecretRequirement`。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_SETUP_REQUIRED` / `PLUGIN_SECRET_REQUIREMENT_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-22-012`。001-D 回归。后继 requiredSecrets 数组。不要冻 001-A 整页。

**版本：** `1`。数组冲突 / Host 注入 / persist / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret 明文。无 `Date`。无 Promise。并发：纯函数。不 persist。不注入。不比较第二条 requirement。

## 7. 验收

`secret-requirement.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-012",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-plugin-env` | plugin source + `environment` → `ok` |
| `legal-skill-file` | skill ExactRef + `credential-file` → `ok` |
| `unknown-kind` | `kind="token"` → `PLUGIN_INVALID_MANIFEST` |
| `extra-value` | 根含 `value` → `PLUGIN_INVALID_MANIFEST` |
| `empty-id` | `id=""` → `PLUGIN_INVALID_MANIFEST` |
| `required-one` | `required=1` → `PLUGIN_INVALID_MANIFEST` |
| `source-path` | plugin source 含 `path` → `PLUGIN_INVALID_MANIFEST` |
| `skill-kind-tool` | `skillRef.kind="tool"` → `PLUGIN_INVALID_MANIFEST` |
| `neg-zero-rev` | focused 另证 `revision=-0` → `PLUGIN_INVALID_MANIFEST` |

fixture 至少含前八案；`-0` 因 JSON 无法表达，放 focused 另证。另证：源码含 `classifyPluginSecretKindV1` 调用；不得含 `classifyPluginSecretSetupStatusV1` / `classifyPluginLifecycleStateV1` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain`。001-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/secret-requirement.test.ts packages/sdk/test/item-22/p0/secret-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/plugin/domain/secret-requirement.ts packages/sdk/test/item-22/p0/secret-requirement.test.ts
git diff --check -- packages/sdk/src/plugin/domain/secret-requirement.ts packages/sdk/test/item-22/fixtures/secret-requirement.v1.json packages/sdk/test/item-22/p0/secret-requirement.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-D；不调 001-E / 001-F
- [x] plugin/skill 两源合法；未知 kind / extra / 空 id / `required=1` 为 `PLUGIN_INVALID_MANIFEST`
- [x] 不改 001-D/E/F 产品；001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要数组冲突 / Host 注入 / persist / 把 001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001-A 整页保持 blocked。
