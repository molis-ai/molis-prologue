# WO-ITEM-20-001-J Finite step binding-from domain（args|step，无 pointer / DAG）

> 本页是 ACT-ITEM-20-001 的 **001-J** 唯一开工入口。实现者只读本页、CTR-ITEM-20-023、以及 `FiniteSkillBinding.from`。不得从 001 整页 DAG、`sourcePointer` 语法或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-J` / `CTR-ITEM-20-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyFiniteStepBindingFromV1`：闭集 `from` 标签联合。**不覆盖** sourcePointer、targetPointer、dependsOn、DAG |
| 已完成前置 | `WO-ITEM-20-001-A`～`001-I` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-20-001-BIND`](./WO-ITEM-20-001-BIND.md) 领取 binding 信封。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` binding-from 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `from = {kind:args} \| {kind:step; stepId}` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` sourcePointer / targetPointer 语法 | **out of scope** |
| `03` DAG / dependsOn / 001-D onError | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-I 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 pointer / DAG / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知 kind / extra-key / 空或 NUL `stepId` 一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_BINDING_FROM_INVALID`。

## 1. 功能与目标

给 finite step binding 一条同步 Domain 分类：closed `from` → 冻结标签联合或稳定错误。不解析 pointer，不跑 DAG，不读 Date。

合同已写死：

- `from ∈ { kind:"args" } | { kind:"step", stepId:string }`
- `stepId`：非空字符串，不含 NUL（与已验收 Domain `ref` 同姿势，不 mint ExactRef）
- 本切片把未知 `kind` / 缺字段 / extra-key 钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_BINDING_FROM_INVALID`

规则：

- `kind=args` 只允许键 `kind`；出现 `stepId` 视为 extra-key
- `kind=step` 必须有 `stepId`
- extra-key / 缺字段 / 未知 `kind` / 空或含 NUL 的 `stepId` / 禁止键 `sourcePointer` / `targetPointer` / `dependsOn` / `fingerprint` / `callback` / `execute` / `grant` → `SKILL_INVALID_MANIFEST`

成功 `{ status:"ok", value:{ from } }`，递归 freeze。`from` 只含合同键。

### 1.1 非目标

sourcePointer / targetPointer 语法；DAG；dependsOn；001-D onError；fingerprint；改 001-A～I 产品文件；public facade。

## 2. 必要背景与系统边界

`FiniteSkillBinding.from` 已写死两分支。pointer 与 DAG 仍归 001 整页。本刀只分类 `from`。

## 3. 架构位置与调用链

```text
classifyFiniteStepBindingFromV1({ from } 或直接 from 对象)
```

输入闭集是 **from 对象本身**（不是再包一层 `{ from }`），与合同字段形状一致：

```text
classifyFiniteStepBindingFromV1({ kind, stepId? })
→ decode 标签联合
→ frozen { kind:"args" } | { kind:"step", stepId }
  或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import on-error / source-entry-kind。

### 3.1 只读 accepted source

`FiniteSkillBinding.from`；CTR-ITEM-20-003。禁止发明 `SKILL_BINDING_FROM_INVALID`。禁止占用 `FX-ITEM-20-001`～`020`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-J.md
packages/sdk/src/skill/domain/binding-from.ts
packages/sdk/test/fixtures/item-20/binding-from.v1.json
packages/sdk/test/item-20/p0/binding-from.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A～I 产品文件。

`args` 闭集：`kind`。`step` 闭集：`kind`、`stepId`。

## 5. Contract

### CTR-ITEM-20-023

**Surface：** `packages/sdk/src/skill/domain/binding-from.ts#classifyFiniteStepBindingFromV1`。无 public export。

**输入 / 输出：** closed `{ kind:"args" }` 或 `{ kind:"step", stepId }` → frozen 同形状 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-021`。后继 001 DAG。Memory ≠ Host。

**版本：** `1`。把 pointer / DAG / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、DAG。无 `Date`。

## 7. 验收

`binding-from.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-021",contractVersion:1,cases:[...]}`。至少：`args` 合法、`step` 合法、未知 kind 非法、`args` 带 `stepId` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/binding-from.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/source-entry-kind.test.ts
git diff --check -- packages/sdk/src/skill/domain/binding-from.ts packages/sdk/test/fixtures/item-20/binding-from.v1.json packages/sdk/test/item-20/p0/binding-from.test.ts
```

DoD：仅本切片；pointer/DAG=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 pointer 语法 / DAG / fingerprint，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
