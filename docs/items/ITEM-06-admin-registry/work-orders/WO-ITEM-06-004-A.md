# WO-ITEM-06-004-A Delete-policy domain（三字面，无 evaluator）

> 本页是 ACT-ITEM-06-004 的 **004-A** 唯一开工入口。实现者只读本页、CTR-ITEM-06-010、以及 `DeletePolicy` 三字面。不得从 004 `evaluateDeletePolicy`、reference count、008 整页或 010 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-004` 切片 `06-004-A` / `CTR-ITEM-06-010` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyDeletePolicyV1`：闭集 `{ policy }`。**不覆盖** `evaluateDeletePolicy`、reference count、Host、008 / 010 整页 |
| 已完成前置 | `WO-ITEM-06-004` `done/accepted`。本刀不调用它，也不改 `delete-policy.ts` |
| 直接后继 | 008 / 010 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` delete policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `DeletePolicy` 三字面 | **closed**（本页收窄到 `ADMIN_INPUT_INVALID`） |
| `02` `evaluateDeletePolicy` / reference count | **out of scope**（004） |
| `03` Host / 008 整页 | **out of scope** |
| `04` 010 整页 / 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；004 回归 22/22；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。008 / 010 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 evaluateDeletePolicy / reference count / Host。不得把 008 / 010 整页标 ready。未知字面（含 `delete` 与 `preserve-frozen-snapshot`）与 extra-key 只发 `ADMIN_INPUT_INVALID`。

## 1. 功能与目标

给 DeletePolicy 一条同步 Domain 分类：closed `{ policy }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `policy ∈ preserve_frozen_snapshot | revoke_on_next_use | deny_while_referenced`
- 本切片把未知字面钉到已有码 `ADMIN_INPUT_INVALID`，不发明 `ADMIN_DELETE_POLICY_INVALID`
- 本切片不实现 reference count 或 `evaluateDeletePolicy`
- `delete` / `preserve` / `preserve-frozen-snapshot` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `guard` / `fingerprint` / `callback` / `execute` / `digest` / `referenceCount` / `tombstone` / `capability` → `ADMIN_INPUT_INVALID`。

成功 `{ status:"ok", value:{ policy } }`，递归 freeze。

### 1.1 非目标

004 evaluator；tombstone codec；008 matrix；010 kit。

## 2. 必要背景与系统边界

`DeletePolicy` 已写死三字面。004 `evaluateDeletePolicy` 把 policy 当字段再读 guard。本刀抽出独立 classify，不改 `delete-policy.ts`。

ITEM-06 独占 `packages/sdk/src/kernel/admin/**` 与 `packages/sdk/test/item-06/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyDeletePolicyV1({ policy })
→ decode 闭集
→ preserve_frozen_snapshot|revoke_on_next_use|deny_while_referenced
→ frozen { policy } 或 ADMIN_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `delete-policy.ts` / `delete-service.ts` / Host。

### 3.1 只读 accepted source

`DeletePolicy`；CTR-ITEM-06-003 已命名 `ADMIN_INPUT_INVALID`。禁止发明 `ADMIN_DELETE_POLICY_INVALID`。禁止占用 `FX-ITEM-06-001`～`007`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-06-admin-registry/contract.md
docs/items/ITEM-06-admin-registry/behavior.md
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-004.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-004-A.md
packages/sdk/src/kernel/admin/delete-policy-kind.ts
packages/sdk/test/fixtures/item-06/delete-policy-kind.v1.json
packages/sdk/test/item-06/delete-policy-kind.test.ts
```

禁止改 008 / 010 整页页首为 ready；禁止改 `delete-policy.ts` / 004 产品文件。

root 闭集：`policy`。

## 5. Contract

### CTR-ITEM-06-010

**Surface：** `packages/sdk/src/kernel/admin/delete-policy-kind.ts#classifyDeletePolicyV1`。无 public export。

**输入 / 输出：** closed `{ policy }` → frozen `{ policy }` 或 `{ status:"error", code }`。

**稳定错误：** `ADMIN_INPUT_INVALID`。本切片不发 Host 码，不发 `DELETE_NOT_ALLOWED`。

**Mock / 消费方：** focused `FX-ITEM-06-008`。后继 004 evaluator。Memory ≠ Host。

**版本：** `1`。把 evaluateDeletePolicy / 008 / 010 整页放进本切片，或把 008 / 010 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 evaluator。

## 7. 验收

`delete-policy-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-06-008",contractVersion:1,cases:[...]}`。至少：三字面各合法、未知字面非法（含 `delete` 与 `preserve-frozen-snapshot`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/delete-policy-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/delete-policy.test.ts
git diff --check -- packages/sdk/src/kernel/admin/delete-policy-kind.ts packages/sdk/test/fixtures/item-06/delete-policy-kind.v1.json packages/sdk/test/item-06/delete-policy-kind.test.ts
```

DoD：仅本切片；evaluator / Host=0；008 / 010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 evaluateDeletePolicy / Host，或把 008 / 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 008 / 010 整页页首。
