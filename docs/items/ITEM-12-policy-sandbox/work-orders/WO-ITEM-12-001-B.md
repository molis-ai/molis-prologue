# WO-ITEM-12-001-B Approval-policy domain（untrusted|on_request|never，无 ledger）

> 本页是 ACT-ITEM-12-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-12-014、以及 `ApprovalPolicy` 三字面。不得从 12-005 Host、12-008 ledger 或 001-A sandbox 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-001` 切片 `12-001-B` / `CTR-ITEM-12-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyApprovalPolicyV1`：闭集 `{ approvalPolicy }`。**不覆盖** ledger、Host、12-005 / 12-009 |
| 已完成前置 | `WO-ITEM-12-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 12-005 / 12-009 / 07-009 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` approval policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `ApprovalPolicy` 三字面 | **closed**（本页收窄到 `POLICY_INPUT_INVALID`） |
| `02` approval ledger / grant | **out of scope**（008） |
| `03` Host lease / 12-005 | **out of scope** |
| `04` 12-009 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。12-005 / 12-009 / 07-009 仍 `incomplete/blocked`。

**已完成。** 不得实现 ledger / grant / Host。不得把 12-005 / 12-009 / 07-009 标 ready。未知字面（含 `ask`）与 extra-key 只发 `POLICY_INPUT_INVALID`。

## 1. 功能与目标

给 ApprovalPolicy 一条同步 Domain 分类：closed `{ approvalPolicy }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `approvalPolicy ∈ untrusted | on_request | never`
- 本切片把未知字面钉到已有码 `POLICY_INPUT_INVALID`，不发明 `APPROVAL_POLICY_INVALID`
- 本切片不发 Host / grant 码
- `ask` 不是 ApprovalPolicy（那是 RuleAction）

extra-key / 缺字段 / 未知字面 / 禁止键 `sandboxMode` / `posture` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `lease` / `root` → `POLICY_INPUT_INVALID`。

成功 `{ status:"ok", value:{ approvalPolicy } }`，递归 freeze。

### 1.1 非目标

001-A sandbox；12-003 posture；12-008 ledger；12-005 Host。

## 2. 必要背景与系统边界

`ApprovalPolicy` 已写死三字面。CTR-ITEM-12-007 已命名 `POLICY_INPUT_INVALID`。008 ledger 仍归 receipt WO。

ITEM-12 独占 `packages/sdk/src/policy/**` 与 `packages/sdk/test/item-12/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyApprovalPolicyV1({ approvalPolicy })
→ decode 闭集
→ untrusted|on_request|never
→ frozen { approvalPolicy } 或 POLICY_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import sandbox-mode / profile / receipt。

### 3.1 只读 accepted source

`ApprovalPolicy`；CTR-ITEM-12-007。禁止发明 `APPROVAL_POLICY_INVALID`。禁止占用 `FX-ITEM-12-001`～`009`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-001.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-001-B.md
packages/sdk/src/policy/domain/approval-policy.ts
packages/sdk/test/fixtures/item-12/approval-policy.v1.json
packages/sdk/test/item-12/p0/approval-policy.test.ts
```

禁止改 12-005 / 12-009 页首为 ready；禁止改 001-A / 003 / 008 产品文件。

root 闭集：`approvalPolicy`。

## 5. Contract

### CTR-ITEM-12-014

**Surface：** `packages/sdk/src/policy/domain/approval-policy.ts#classifyApprovalPolicyV1`。无 public export。

**输入 / 输出：** closed `{ approvalPolicy }` → frozen `{ approvalPolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `POLICY_INPUT_INVALID`。本切片不发 Host / grant 码。

**Mock / 消费方：** focused `FX-ITEM-12-010`。后继 003 / 008。Memory ≠ Host。

**版本：** `1`。把 ledger / 12-005 整页放进本切片，或把 12-005 / 07-009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不签发 grant。

## 7. 验收

`approval-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-010",contractVersion:1,cases:[...]}`。至少：三字面各合法、未知字面非法（含 `ask`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/approval-policy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/sandbox-mode.test.ts
git diff --check -- packages/sdk/src/policy/domain/approval-policy.ts packages/sdk/test/fixtures/item-12/approval-policy.v1.json packages/sdk/test/item-12/p0/approval-policy.test.ts
```

DoD：仅本切片；ledger / Host=0；12-005 / 12-009 仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 ledger / Host，或把 12-005 / 07-009 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 12-005 / 12-009 页首。
