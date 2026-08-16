# WO-ITEM-12-001-D Rule-action domain（allow|ask|deny，无 evaluator）

> 本页是 ACT-ITEM-12-001 的 **001-D** 唯一开工入口。实现者只读本页、CTR-ITEM-12-016、以及 `RuleAction` 三字面。不得从 12-002 evaluator、12-001 matcher 或 001-A～C 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-001` 切片 `12-001-D` / `CTR-ITEM-12-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyRuleActionV1`：闭集 `{ action }`。**不覆盖** evaluator precedence、matcher、12-005 / 12-009 |
| 已完成前置 | `WO-ITEM-12-001-A`～`001-C` `done/accepted`。本刀不调用它们 |
| 直接后继 | 12-005 / 12-009 / 07-009 仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` rule action 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `RuleAction` 三字面 | **closed**（本页收窄到 `POLICY_INPUT_INVALID`） |
| `02` evaluator precedence / hard deny | **out of scope**（12-002） |
| `03` Host lease / 12-005 | **out of scope** |
| `04` 12-009 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-C 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。12-005 / 12-009 / 07-009 仍 `incomplete/blocked`。

**已完成。** 不得实现 evaluator precedence / Host。不得把 12-005 / 12-009 / 07-009 标 ready。未知字面（含 `never`）与 extra-key 只发 `POLICY_INPUT_INVALID`。

## 1. 功能与目标

给 RuleAction 一条同步 Domain 分类：closed `{ action }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `action ∈ allow | ask | deny`
- 本切片把未知字面钉到已有码 `POLICY_INPUT_INVALID`，不发明 `RULE_ACTION_INVALID`
- 本切片不实现 hard deny → deny → ask → allow 表
- `never` / `on_request` 不是 RuleAction（那是 ApprovalPolicy）

extra-key / 缺字段 / 未知字面 / 禁止键 `hard` / `source` / `sandboxMode` / `approvalPolicy` / `posture` / `fingerprint` / `callback` / `execute` / `grant` / `path` → `POLICY_INPUT_INVALID`。

成功 `{ status:"ok", value:{ action } }`，递归 freeze。

### 1.1 非目标

001-A～C；12-002 evaluator；12-001 matcher；12-005 Host。

## 2. 必要背景与系统边界

`RuleAction` 已写死三字面。CTR-ITEM-12-007 已命名 `POLICY_INPUT_INVALID`。002 已验收 precedence，本刀不得复制。

ITEM-12 独占 `packages/sdk/src/policy/**` 与 `packages/sdk/test/item-12/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyRuleActionV1({ action })
→ decode 闭集
→ allow|ask|deny
→ frozen { action } 或 POLICY_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import rule / decision / profile / sandbox-mode。

### 3.1 只读 accepted source

`RuleAction`；CTR-ITEM-12-007。禁止发明 `RULE_ACTION_INVALID`。禁止占用 `FX-ITEM-12-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-001.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-001-D.md
packages/sdk/src/policy/domain/rule-action.ts
packages/sdk/test/fixtures/item-12/rule-action.v1.json
packages/sdk/test/item-12/p0/rule-action.test.ts
```

禁止改 12-005 / 12-009 页首为 ready；禁止改 001-A～C / 002 产品文件。

root 闭集：`action`。

## 5. Contract

### CTR-ITEM-12-016

**Surface：** `packages/sdk/src/policy/domain/rule-action.ts#classifyRuleActionV1`。无 public export。

**输入 / 输出：** closed `{ action }` → frozen `{ action }` 或 `{ status:"error", code }`。

**稳定错误：** `POLICY_INPUT_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-12-012`。后继 001 matcher / 002 evaluator。Memory ≠ Host。

**版本：** `1`。把 evaluator / 12-005 整页放进本切片，或把 12-005 / 07-009 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 precedence。

## 7. 验收

`rule-action.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-012",contractVersion:1,cases:[...]}`。至少：三字面各合法、未知字面非法（含 `never`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/rule-action.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/security-posture.test.ts
git diff --check -- packages/sdk/src/policy/domain/rule-action.ts packages/sdk/test/fixtures/item-12/rule-action.v1.json packages/sdk/test/item-12/p0/rule-action.test.ts
```

DoD：仅本切片；evaluator / Host=0；12-005 / 12-009 仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 evaluator / Host，或把 12-005 / 07-009 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 12-005 / 12-009 页首。
