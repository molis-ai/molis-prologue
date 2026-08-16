# WO-ITEM-17-001-D Intervention permission-impact domain（none|narrowing，无 persist）

> 本页是 ACT-ITEM-17-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-17-022、以及 `InterventionIntent.permissionImpact` 二字面。不得从 001 整页 spawn、001-A～C、fingerprint 或 persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-D` / `CTR-ITEM-17-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `M5` |
| 覆盖 | 纯 Domain `classifyInterventionPermissionImpactV1`：闭集 `{ permissionImpact }`。**不覆盖** persist、fingerprint、001 整页 |
| 已完成前置 | `WO-ITEM-17-001-A`～`001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 17-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` permissionImpact 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `permissionImpact = none \| narrowing` | **closed**（本页收窄到 `SUBAGENT_ASSIGNMENT_INVALID`） |
| `02` intervention persist / actionFingerprint | **out of scope** |
| `03` 001-A～C / 001 整页 spawn | **out of scope** |
| `04` 10-002 / 08-004 / 17-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-C 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 persist / fingerprint / action 解析。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `SUBAGENT_ASSIGNMENT_INVALID`。

## 1. 功能与目标

给 Intervention 一条同步 Domain 分类：closed `{ permissionImpact }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `permissionImpact ∈ none | narrowing`
- 本切片把未知字面钉到已有码 `SUBAGENT_ASSIGNMENT_INVALID`，不发明 `SUBAGENT_PERMISSION_IMPACT_INVALID`
- 本切片不发 `SUBAGENT_CAPABILITY_ESCALATION`（那是 spawn 扩权码）

extra-key / 缺字段 / 未知字面 / 禁止键 `actionFingerprint` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `childRef` / `expiresAt` → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ permissionImpact } }`，递归 freeze。

### 1.1 非目标

persist；fingerprint；001-A～C；public facade。

## 2. 必要背景与系统边界

`InterventionIntent.permissionImpact` 已写死二字面。CTR-ITEM-17-007 已命名 `SUBAGENT_ASSIGNMENT_INVALID`。persist / fingerprint 仍归 011 / 001 整页。

ITEM-17 独占 `packages/sdk/src/subagent/**` 与 `packages/sdk/test/item-17/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyInterventionPermissionImpactV1({ permissionImpact })
→ decode 闭集
→ none | narrowing
→ frozen { permissionImpact } 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import lease-state / wait-target-state / synthesis-policy。

### 3.1 只读 accepted source

`InterventionIntent.permissionImpact`；CTR-ITEM-17-007 / 011。禁止发明 `SUBAGENT_PERMISSION_IMPACT_INVALID`。禁止占用 `FX-ITEM-17-001`～`015`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-D.md
packages/sdk/src/subagent/domain/permission-impact.ts
packages/sdk/test/fixtures/item-17/permission-impact.v1.json
packages/sdk/test/item-17/p0/permission-impact.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/09/10/12 产品文件；禁止改 001-A～C 产品文件。

root 闭集：`permissionImpact`。

## 5. Contract

### CTR-ITEM-17-022

**Surface：** `packages/sdk/src/subagent/domain/permission-impact.ts#classifyInterventionPermissionImpactV1`。无 public export。

**输入 / 输出：** closed `{ permissionImpact }` → frozen `{ permissionImpact }` 或 `{ status:"error", code }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_CAPABILITY_ESCALATION` / `SUBAGENT_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-17-016`。后继 011 intervention。Memory ≠ Host。

**版本：** `1`。把 persist / fingerprint / 001 整页放进本切片，或把 17-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`permission-impact.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-016",contractVersion:1,cases:[...]}`。至少：`none` 合法、`narrowing` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/permission-impact.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/synthesis-policy.test.ts
git diff --check -- packages/sdk/src/subagent/domain/permission-impact.ts packages/sdk/test/fixtures/item-17/permission-impact.v1.json packages/sdk/test/item-17/p0/permission-impact.test.ts
```

DoD：仅本切片；persist/fingerprint=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 persist / fingerprint / action 解析，或把 17-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
