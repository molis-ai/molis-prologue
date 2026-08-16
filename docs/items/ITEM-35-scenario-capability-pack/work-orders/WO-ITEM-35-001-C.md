# WO-ITEM-35-001-C Scenario pack memory scope domain（session|character|app|owner，无 digest）

> 本页是 ACT-ITEM-35-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-35-011、以及 `PackMemorySection.scopes` 四字面。不得从 001 整页 codec、digest、store 或 001-A/B 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-35` / `ACT-ITEM-35-001` 切片 `35-001-C` / `CTR-ITEM-35-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M8` |
| 覆盖 | 纯 Domain `classifyScenarioPackMemoryScopeV1`：闭集 `{ scope }`。**不覆盖** scopes 数组、digest、codec、store |
| 已完成前置 | `WO-ITEM-35-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 35-001 / 10-002 / 12-005 / 13-004 / 08-004 标 ready |
| 迁移分类 | `全新实现` memory scope 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `scopes` 成员 `session \| character \| app \| owner` | **closed**（本页收窄到 `SCENARIO_PACK_INVALID_MANIFEST`） |
| `02` scopes 数组 / digest / codec / store | **out of scope** |
| `03` 001-A/B / fingerprint | **out of scope** |
| `04` 35-001 / 10-002 / 12-005 / 13-004 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-B 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 scopes 数组 / digest / codec / store。不得把 001 / 10-002 / 12-005 / 13-004 / 08-004 整页标 ready。未知字面一律 `SCENARIO_PACK_INVALID_MANIFEST`，不发明 `SCENARIO_PACK_SCOPE_INVALID`，不发 `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`。

## 1. 功能与目标

给 Scenario pack memory 一条同步 Domain 分类：closed `{ scope }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死数组成员：`session|character|app|owner`。本页把单元素键钉成 `scope`。

- `scope` 必须是这四字面之一
- extra-key / 缺字段 / 非 string / 空串 / 未知字面 / 禁止键 `scopes` / `writePolicy` / `fingerprint` / `callback` / `execute` / `grant` / `autoRefinePolicyRef` → `SCENARIO_PACK_INVALID_MANIFEST`

本切片不发 `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`。不发明 `SCENARIO_PACK_SCOPE_INVALID`。不做 `mode` / `refinement`。

成功 `{ status:"ok", value:{ scope } }`，递归 freeze。

### 1.1 非目标

scopes 数组去重/排序；001-A/B；digest / codec / store；mode / refinement；public facade。

## 2. 必要背景与系统边界

`PackMemorySection.scopes` 已写死四字面。本刀只分类单成员。数组组装仍归 001 整页。

ITEM-35 独占 `packages/sdk/src/scenario-pack/**` 与 `packages/sdk/test/item-35/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyScenarioPackMemoryScopeV1({ scope })
→ decode 闭集
→ session|character|app|owner
→ frozen { scope } 或 SCENARIO_PACK_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import source-kind / memory-write-policy / ITEM-19。

### 3.1 只读 accepted source

`PackMemorySection.scopes`；错误表。禁止发明 `SCENARIO_PACK_SCOPE_INVALID`。禁止占用 `FX-ITEM-35-001`～`002`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-35-scenario-capability-pack/contract.md
docs/items/ITEM-35-scenario-capability-pack/behavior.md
docs/items/ITEM-35-scenario-capability-pack/README.md
docs/items/ITEM-35-scenario-capability-pack/work-orders/WO-ITEM-35-001.md
docs/items/ITEM-35-scenario-capability-pack/work-orders/WO-ITEM-35-001-C.md
packages/sdk/src/scenario-pack/domain/memory-scope.ts
packages/sdk/test/item-35/fixtures/memory-scope.v1.json
packages/sdk/test/item-35/p0/memory-scope.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13/19 产品文件；禁止改 001-A/B 产品文件。

root 闭集：`scope`。

## 5. Contract

### CTR-ITEM-35-011

**Surface：** `packages/sdk/src/scenario-pack/domain/memory-scope.ts#classifyScenarioPackMemoryScopeV1`。无 public export。

**输入 / 输出：** closed `{ scope }` → frozen `{ scope }` 或 `{ status:"error", code }`。

**稳定错误：** `SCENARIO_PACK_INVALID_MANIFEST`。本切片不发 `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`。

**Mock / 消费方：** focused `FX-ITEM-35-003`。后继 001 schema。Memory ≠ Host。

**版本：** `1`。把 digest / codec / 001 整页放进本切片，或把 35-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不算 sha256。

## 7. 验收

`memory-scope.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-35-003",contractVersion:1,cases:[...]}`。至少：`session` 合法、`character` 合法、`app` 合法、`owner` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/p0/memory-scope.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/p0/memory-write-policy.test.ts
git diff --check -- packages/sdk/src/scenario-pack/domain/memory-scope.ts packages/sdk/test/item-35/fixtures/memory-scope.v1.json packages/sdk/test/item-35/p0/memory-scope.test.ts
```

DoD：仅本切片；digest/codec=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 scopes 数组 / digest / codec，或把 35-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
