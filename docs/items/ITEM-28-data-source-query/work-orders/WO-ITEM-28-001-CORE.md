# WO-ITEM-28-001-CORE DataSource definition 核心信封 Domain（无 QueryLimits 数值界 / 无 persist / 无 001-A/B classify）

> 本页是 ACT-ITEM-28-001 的 **001-CORE** 唯一开工入口。实现者只读本页、CTR-ITEM-28-015、公共类型 `DataSourceDefinition` 的 `id`/`enabled`/`driverRef`、15-001-ID identity leftover、20-001-CAP ExactRef leftover、21-001-CORE boolean leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ id, enabled, driverRef }`。**不是** classify 微 WO。**不是** 包装 001-A/B classify。**不是** QueryLimits 数值界。**不是** persist。**不得把 28-001 / 20-001 / 31-001 / 23-001-A / 23-001-B 整页标 ready。** 不得改 001-A / 001-B 产品函数体。不得占用 `FX-ITEM-28-001`～`008`。字母名是 **`CORE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-28` / `ACT-ITEM-28-001` 切片 `28-001-CORE` / `CTR-ITEM-28-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 11/11 + 001-A 10/10 + 001-B 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P1` / `M6` |
| 覆盖 | Domain `validateDataSourceDefinitionCoreV1`。**不覆盖** QueryLimits 数值界 / persist / 001-A/B classify / 001 整页 |
| 已完成前置 | `WO-ITEM-28-001-A` / `001-B` `done/accepted`。本刀 **禁止** 调用它们。无产品函数前置 |
| 直接后继 | leftover definition policy 由 [`WO-ITEM-28-001-POLICY`](./WO-ITEM-28-001-POLICY.md) 领取。leftover `connectionRef` / `credentialRef` / `limits` / persist 仍开。001 整页仍 blocked |
| 迁移分类 | `适配复用` identity leftover + ExactRef leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `id`/`enabled`/`driverRef` 三键信封 | **closed**（本刀 leftover 钉） |
| `02` QueryLimits 数值界 / timeout / limits | **out of scope** |
| `03` connectionRef / credentialRef / persist / 转移表 | **out of scope** |
| `04` 28-001 / 20-001 / 31-001 / 23-001-A / 23-001-B 整页 | **out of scope** |

本页关闭 001 leftover 的 **definition 核心信封 Domain** 半边。不把 001 标 ready。QueryLimits 数值界 / persist 仍开。

## 1. 功能与目标

给 DataSource definition 一条同步 Domain：closed `{ id, enabled, driverRef }` → 冻结核心或稳定错误。不读 limits，不写 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好三键：`{ id, enabled, driverRef }`。

优先级：根信封 → driverRef ExactRef → id identity → enabled boolean。

- `id` leftover identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则给 `id`（它是 definition id，不是 ExactRef）
- `enabled` leftover：`typeof === "boolean"`。`0` / `1` / `"true"` 非法
- `driverRef` leftover ExactRef<"data-source-driver"> 三键 `{ kind, id, revision }`：
  - `kind === "data-source-driver"`
  - `id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`
  - `revision` `1..2147483647` 非 `-0`
- extra-key 含 `connectionRef` / `credentialRef` / `limits` / `policyProfileRef` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `DATA_SOURCE_INVALID`
- 不发明 `DATA_SOURCE_NAME_INVALID` / `DATA_SOURCE_DRIVER_INVALID`
- **禁止**调用 `classifyDataSourceStateV1` 或 `classifyQueryStatementKindV1`（它们分类 runtime state / statement kind，不是 definition 字段）
- **不** leftover 钉 QueryLimits 数值界（timeout/limits leftover 仍 extra）
- 无 persist，无 `Date`，无 `sha256Digest`，不 import `host/` / `session/**` / `agent/**`

缺必填 → `DATA_SOURCE_INVALID`。

成功 `{ status:"ok", value:{ id, enabled, driverRef } }`，递归 freeze。

### 1.2 非目标

QueryLimits 数值界；connectionRef / credentialRef；persist；001-A/B classify；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `id` / `enabled` / `driverRef`，另含 `connectionRef` / `credentialRef` / `limits` / `policyProfileRef`。后四键本刀当 extra，不 leftover 钉 QueryLimits 数值界。`id` 不是 ExactRef。架构 `classifyPath` 只认 `data-source/domain/`。

## 3. 架构位置与调用链

```text
validateDataSourceDefinitionCoreV1({ id, enabled, driverRef })
→ 根三键
→ ExactRef data-source-driver
→ id identity
→ enabled boolean
→ freeze 或 DATA_SOURCE_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DataSourceDefinition.id` / `enabled` / `driverRef`；15-001-ID identity leftover；20-001-CAP ExactRef leftover；21-001-CORE boolean leftover；CTR-ITEM-28-009 `DATA_SOURCE_INVALID`。禁止发明 `DATA_SOURCE_NAME_INVALID` / `DATA_SOURCE_DRIVER_INVALID`。禁止占用 `FX-ITEM-28-001`～`008`。禁止调用 `classifyDataSourceStateV1` / `classifyQueryStatementKindV1`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-28-data-source-query/contract.md
docs/items/ITEM-28-data-source-query/behavior.md
docs/items/ITEM-28-data-source-query/README.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-B.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/data-source/domain/definition-core.ts
packages/sdk/test/item-28/fixtures/definition-core.v1.json
packages/sdk/test/item-28/p0/definition-core.test.ts
```

禁止改 001-A / 001-B 产品函数体。禁止占用 `FX-ITEM-28-001`～`008`。禁止把 28-001 / 20-001 / 31-001 / 23-001-A / 23-001-B 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`connectionRef` / `credentialRef` / `limits` / `policyProfileRef` / `fingerprint` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-28-015

**Surface：** `packages/sdk/src/data-source/domain/definition-core.ts#validateDataSourceDefinitionCoreV1`。无 public export。

**输入 / 输出：** closed `{ id, enabled, driverRef }` → frozen core。

**稳定错误：** `DATA_SOURCE_INVALID`。本切片不发 `DATA_SOURCE_NAME_INVALID` / `DATA_SOURCE_DRIVER_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-28-009`。001-A / 001-B 回归。不要冻 001 整页。

**版本：** `1`。QueryLimits 数值界 / persist / 调用 001-A/B classify / 标 001 整页 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`definition-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-28-009",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-enabled` | id + enabled true + legal driverRef → `ok` |
| `legal-disabled` | enabled false → `ok` |
| `extra-limits` | 根含 `limits` → `DATA_SOURCE_INVALID` |
| `extra-connection` | 根含 `connectionRef` → `DATA_SOURCE_INVALID` |
| `empty-id` | `id=""` → `DATA_SOURCE_INVALID` |
| `enabled-one` | `enabled=1` → `DATA_SOURCE_INVALID` |
| `wrong-kind` | `driverRef.kind="driver"` → `DATA_SOURCE_INVALID` |
| `extra-root` | fingerprint extra → `DATA_SOURCE_INVALID` |

NUL id 与 `-0` revision 在 focused TS 另证，不进 JSON。另证：源码不得含 `classifyDataSourceStateV1` / `classifyQueryStatementKindV1` / `DATA_SOURCE_NAME_INVALID` / `DATA_SOURCE_DRIVER_INVALID` / `sha256Digest` / `new Date` / `from "../../host`。001-A / 001-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0/definition-core.test.ts packages/sdk/test/item-28/p0/source-state.test.ts packages/sdk/test/item-28/p0/statement-kind.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/data-source/domain/definition-core.ts packages/sdk/test/item-28/p0/definition-core.test.ts
git diff --check -- packages/sdk/src/data-source/domain/definition-core.ts packages/sdk/test/item-28/fixtures/definition-core.v1.json packages/sdk/test/item-28/p0/definition-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调用 001-A / 001-B classify；不调 digest / persist
- [x] legal-enabled / legal-disabled 合法；limits / connectionRef extra、空 id、enabled=1、错 kind、fingerprint extra 为 `DATA_SOURCE_INVALID`
- [x] 不改 001-A / 001-B 产品；28-001 / 20-001 / 31-001 / 23-001-A / 23-001-B 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 QueryLimits 数值界 / persist / 调用 001-A/B classify / 把 28-001 或 20-001 或 31-001 或 23-001-A 或 23-001-B 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 28-001 / 20-001 / 31-001 / 23-001-A / 23-001-B 页首为 ready。
