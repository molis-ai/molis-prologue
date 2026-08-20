# WO-ITEM-28-001-POLICY DataSource definition policy 信封 Domain（无 QueryLimits / 无 connectionRef / 无 persist）

> 本页是 ACT-ITEM-28-001 的 **001-POLICY** 唯一开工入口。实现者只读本页、CTR-ITEM-28-016、公共类型 `DataSourceDefinition` 的 `id`/`enabled`/`driverRef`/`policyProfileRef`、已验收 [`001-CORE`](./WO-ITEM-28-001-CORE.md)、20-001-CAP ExactRef leftover。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ id, enabled, driverRef, policyProfileRef }` → **必须抽出** CORE 三键，再钉 `policyProfileRef`。**不是** CORE 再包一层。**不是** 独立 `{ policyProfileRef }` ExactRef wrap。**不是** QueryLimits 数值界。**不是** `connectionRef` / `credentialRef`。**不是** persist。**不是** classify 微 WO。**不得把 28-001 / 20-001 / 21-001-A / 31-001 / 23-001-A 整页标 ready。** 不得改 001-A / 001-B / CORE 产品函数体。不得占用 `FX-ITEM-28-001`～`009`。字母名是 **`POLICY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-28` / `ACT-ITEM-28-001` 切片 `28-001-POLICY` / `CTR-ITEM-28-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + CORE 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P1` / `M6` |
| 覆盖 | Domain `validateDataSourceDefinitionPolicyV1`。**不覆盖** QueryLimits 数值界 / connectionRef / credentialRef / persist / 独立 `{ policyProfileRef }` / 001 整页 |
| 已完成前置 | `WO-ITEM-28-001-CORE` `done/accepted`。本刀必须调用 CORE。不得把 `policyProfileRef` 喂给 CORE。不调用 001-A / 001-B classify |
| 直接后继 | leftover connectionRef / credentialRef / QueryLimits 数值界 / persist 仍开。001 整页仍 blocked。不得把 20-001 / 21-001-A / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` 001-CORE + ExactRef leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ id, enabled, driverRef, policyProfileRef }` + CORE + ExactRef `permission-snapshot` | **closed**（本刀 leftover 钉） |
| `02` QueryLimits 数值界 / timeout / limits | **out of scope** |
| `03` connectionRef / credentialRef / persist / 转移表 | **out of scope** |
| `04` 28-001 / 20-001 / 21-001-A / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **definition policy 信封 Domain** 半边。不把 001 标 ready。QueryLimits 数值界 / connectionRef / persist 仍开。禁止独立 `{ policyProfileRef }`。禁止发明 `DATA_SOURCE_POLICY_INVALID`。

CORE 已把 `{ id, enabled, driverRef }` 收口，并把 `policyProfileRef` 当禁止键。公共类型已写死 `policyProfileRef: ExactRef<"permission-snapshot">`。Opaque `connectionRef` 键界未钉，QueryLimits 数值界未钉，本刀当 extra。

## 1. 功能与目标

给 DataSource definition 一条同步 Domain：closed `{ id, enabled, driverRef, policyProfileRef }` → 冻结四键信封或稳定错误。不读 limits，不写 persist，不算 digest。

### 1.1 leftover 钉

根闭集恰好四键：`id`、`enabled`、`driverRef`、`policyProfileRef`。

优先级：根信封 → 抽出 CORE 三键 → `validateDataSourceDefinitionCoreV1({ id, enabled, driverRef })` → leftover 钉 `policyProfileRef` ExactRef `"permission-snapshot"`。

- **必须**调用 `validateDataSourceDefinitionCoreV1({ id, enabled, driverRef })`。只传这三键。CORE 错误原样返回（`DATA_SOURCE_INVALID`）。**禁止**把 `policyProfileRef` 喂给 CORE（CORE 把 `policyProfileRef` 当禁止键；合法四键整包喂 CORE 也会失败）
- **禁止**把同一根对象整包喂给 CORE。这不是薄 concat
- **禁止**独立闭集 `{ policyProfileRef }`（ExactRef wrap 过薄）。**禁止**独立 CORE 三键（已是 CORE）
- `policyProfileRef` leftover 钉 `ExactRef<"permission-snapshot">` 三键 `{ kind, id, revision }`：`kind==="permission-snapshot"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- extra-key including `connectionRef` / `credentialRef` / `limits` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `DATA_SOURCE_INVALID`
- CORE 合法三键缺 `policyProfileRef` → 本刀 `DATA_SOURCE_INVALID`（CORE 会接受该三键；本刀独立可观察）
- 合法 `policyProfileRef` 缺 CORE 三键 → 本刀 `DATA_SOURCE_INVALID`
- 不发明 `DATA_SOURCE_POLICY_INVALID` / `DATA_SOURCE_NAME_INVALID` / `DATA_SOURCE_DRIVER_INVALID`
- **禁止** leftover 钉 QueryLimits 数值界、`OpaqueConnectionRef` 键、`credentialRef`
- **禁止**调用 `classifyDataSourceStateV1` / `classifyQueryStatementKindV1` / `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `mcp/domain`

缺必填 → `DATA_SOURCE_INVALID`。

成功 `{ status:"ok", value:{ id, enabled, driverRef, policyProfileRef } }`，递归 freeze。`id`/`enabled`/`driverRef` 用 CORE frozen value。

### 1.2 非目标

QueryLimits 数值界；connectionRef；credentialRef；persist；独立 `{ policyProfileRef }`；001-A/B classify；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `id` + `enabled` + `driverRef` + `policyProfileRef`。001-CORE 闭集 `{ id, enabled, driverRef }`，`policyProfileRef` 对 CORE 是禁止键。QueryLimits / Opaque connection leftover 未钉，本刀当 extra。架构 `classifyPath` 只认 `data-source/domain/`。不 import 001-A / 001-B / skill Domain / mcp Domain。

## 3. 架构位置与调用链

```text
validateDataSourceDefinitionPolicyV1({ id, enabled, driverRef, policyProfileRef })
→ 根四键
→ validateDataSourceDefinitionCoreV1({ id, enabled, driverRef })
→ ExactRef permission-snapshot
→ freeze 或 DATA_SOURCE_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`DataSourceDefinition.id` / `enabled` / `driverRef` / `policyProfileRef`；001-CORE；20-001-CAP ExactRef leftover；CTR-ITEM-28-009 `DATA_SOURCE_INVALID`。禁止发明 `DATA_SOURCE_POLICY_INVALID`。禁止占用 `FX-ITEM-28-001`～`009`。禁止调用 001-A / 001-B 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-28-data-source-query/contract.md
docs/items/ITEM-28-data-source-query/behavior.md
docs/items/ITEM-28-data-source-query/README.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-CORE.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-POLICY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/data-source/domain/definition-policy.ts
packages/sdk/test/item-28/fixtures/definition-policy.v1.json
packages/sdk/test/item-28/p0/definition-policy.test.ts
```

禁止改 001-A / 001-B / CORE 产品函数体。禁止占用 `FX-ITEM-28-001`～`009`。禁止把 28-001 / 20-001 / 21-001-A / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `mcp/domain`。禁止改 ITEM-21 文档或 `mcp/domain` 产品。

禁止键：`connectionRef` / `credentialRef` / `limits` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-28-016

**Surface：** `packages/sdk/src/data-source/domain/definition-policy.ts#validateDataSourceDefinitionPolicyV1`。无 public export。

**输入 / 输出：** closed `{ id, enabled, driverRef, policyProfileRef }` → frozen `{ id, enabled, driverRef, policyProfileRef }`。

**稳定错误：** `DATA_SOURCE_INVALID`。本切片不发 `DATA_SOURCE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-28-010`。001-CORE 回归。不要冻 001 整页。

**版本：** `1`。QueryLimits 数值界 / connectionRef / persist / 独立 `{ policyProfileRef }` / 整包喂 CORE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不读 QueryLimits。不注入。

## 7. 验收

`definition-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-28-010",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | CORE 合法 `id="ds.local"` + enabled true + `driverRef.id="driver.sqlite"` + `policyProfileRef.kind="permission-snapshot"` + 非空 id + revision 1 → `ok` |
| `extra-limits` | 根含 `limits` → `DATA_SOURCE_INVALID` |
| `extra-connection` | 根含 `connectionRef` → `DATA_SOURCE_INVALID` |
| `missing-policy` | CORE 合法三键、无 `policyProfileRef` → `DATA_SOURCE_INVALID` |
| `missing-core` | 合法 `policyProfileRef`、无 CORE 三键 → `DATA_SOURCE_INVALID` |
| `extra-credential` | 根含 `credentialRef` → `DATA_SOURCE_INVALID` |
| `extra-root` | 根含 `fingerprint` → `DATA_SOURCE_INVALID` |
| `empty-id` | `policyProfileRef.id=""` → `DATA_SOURCE_INVALID` |

另证：源码含 `validateDataSourceDefinitionCoreV1` 调用；不得含 `classifyDataSourceStateV1` / `classifyQueryStatementKindV1` / `DATA_SOURCE_POLICY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `mcp/domain`。001-CORE 回归仍绿。合法四键整包喂 CORE 在 focused TS 另证 CORE 拒绝、本刀接受。`policyProfileRef.kind="permission"`、`-0` revision 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0/definition-policy.test.ts packages/sdk/test/item-28/p0/definition-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/data-source/domain/definition-policy.ts packages/sdk/test/item-28/p0/definition-policy.test.ts
git diff --check -- packages/sdk/src/data-source/domain/definition-policy.ts packages/sdk/test/item-28/fixtures/definition-policy.v1.json packages/sdk/test/item-28/p0/definition-policy.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 CORE；抽出子集，不整包喂；不调 001-A / 001-B / digest；不发明 `DATA_SOURCE_POLICY_INVALID`
- [x] legal-min 合法；extra limits/connection/credential/root；missing-policy / missing-core / empty-id 为 `DATA_SOURCE_INVALID`
- [x] 不改 CORE / 001-A / 001-B 产品；28-001 / 20-001 / 21-001-A / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 QueryLimits 数值界 / connectionRef / persist / 独立 `{ policyProfileRef }` / 整包喂 CORE / 把 28-001 或 20-001 或 21-001-A 或 31-001 或 23-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 28-001 / 20-001 / 21-001-A / 31-001 / 23-001-A 页首为 ready。
