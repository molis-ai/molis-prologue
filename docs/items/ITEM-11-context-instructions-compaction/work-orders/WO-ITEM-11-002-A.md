# WO-ITEM-11-002-A Context rule mode domain（四字面，无 resolver / path）

> 本页是 ACT-ITEM-11-002 的 **002-A** 唯一开工入口。实现者只读本页、CTR-ITEM-11-014、以及 CTR-ITEM-11-003 的 Rules modes。不得从 002 整页 nested resolver、001 builder、ignore 树或 path I/O 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-002` 切片 `11-002-A` / `CTR-ITEM-11-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | 纯 Domain `classifyContextRuleModeV1`：闭集 `{ mode }`。**不覆盖** nested override、glob match、path I/O |
| 已完成前置 | `WO-ITEM-11-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | [`WO-ITEM-11-002-B`](./WO-ITEM-11-002-B.md) 领取 nested precedence。002 整页仍 blocked。不得把 11-001 / 11-002 / 08-004 / 13-004 标 ready |
| 迁移分类 | `全新实现` mode 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-11-003 `always\|auto\|glob\|manual` | **closed**（本页收窄到 `RULE_SYNTAX_INVALID`） |
| `02` nested root→leaf resolver / virtual bundle | **out of scope** |
| `03` ITEM-13 path / tokenizer | **out of scope** |
| `04` 08-004 / 13-004 / 11-001 / 11-002 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 9/9；001-A 回归 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。002 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 nested resolver / path I/O / fingerprint。不得把 002 / 11-001 / 08-004 / 13-004 整页标 ready。未知字面一律 `RULE_SYNTAX_INVALID`，不发明 `RULE_MODE_INVALID`。

## 1. 功能与目标

给 Context rules 一条同步 Domain 分类：closed `{ mode }` → 冻结字面量或稳定错误。不读文件，不算 digest，不读 Date。

合同已写死：

- `mode ∈ always | auto | glob | manual`
- 本切片把未知字面钉到已有码 `RULE_SYNTAX_INVALID`，不发明 `RULE_MODE_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `path` / `fingerprint` / `callback` / `execute` / `grant` / `rootRef` → `RULE_SYNTAX_INVALID`。

成功 `{ status:"ok", value:{ mode } }`，递归 freeze。

### 1.1 非目标

nested override；glob match；ignore；pack reduce；path I/O；002 整页 resolver。

## 2. 必要背景与系统边界

CTR-ITEM-11-007 已命名 `RULE_SYNTAX_INVALID`。CTR-ITEM-11-003 已写死四字面。本刀只分类字面量，不加载规则文件。

## 3. 架构位置与调用链

```text
classifyContextRuleModeV1({ mode })
→ decode 闭集
→ 四字面
→ frozen { mode } 或 RULE_SYNTAX_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import context-pack。

### 3.1 只读 accepted source

CTR-ITEM-11-003 / 007。禁止发明 `RULE_MODE_INVALID`。禁止占用 `FX-ITEM-11-001`～`008`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-11-context-instructions-compaction/contract.md
docs/items/ITEM-11-context-instructions-compaction/behavior.md
docs/items/ITEM-11-context-instructions-compaction/README.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-002.md
docs/items/ITEM-11-context-instructions-compaction/work-orders/WO-ITEM-11-002-A.md
packages/sdk/src/agent/domain/rule-mode.ts
packages/sdk/test/fixtures/item-11/rule-mode.v1.json
packages/sdk/test/item-11/p0/rule-mode.test.ts
```

禁止改 001 / 002 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`mode`。

## 5. Contract

### CTR-ITEM-11-014

**Surface：** `packages/sdk/src/agent/domain/rule-mode.ts#classifyContextRuleModeV1`。无 public export。

**输入 / 输出：** closed `{ mode }` → frozen `{ mode }` 或 `{ status:"error", code }`。

**稳定错误：** `RULE_SYNTAX_INVALID`。本切片不发 `RULE_IDENTITY_CONFLICT` / `RULE_SCOPE_OUTSIDE_ROOT`。

**Mock / 消费方：** focused `FX-ITEM-11-009`。后继 002 resolver。Memory ≠ Host。

**版本：** `1`。把 nested resolver / path / 002 整页放进本切片，或把 08-004 / 13-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、path。无 `Date`。

## 7. 验收

`rule-mode.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-11-009",contractVersion:1,cases:[...]}`。至少：四字面各合法一案、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/rule-mode.test.ts
git diff --check -- packages/sdk/src/agent/domain/rule-mode.ts packages/sdk/test/fixtures/item-11/rule-mode.v1.json packages/sdk/test/item-11/p0/rule-mode.test.ts
```

DoD：仅本切片；path/resolver=0；002 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 nested resolver / path I/O / fingerprint，或把 11-002 / 08-004 / 13-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 002 页首。
