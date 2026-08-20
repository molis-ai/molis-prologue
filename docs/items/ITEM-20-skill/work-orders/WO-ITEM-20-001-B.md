# WO-ITEM-20-001-B Skill execution kind domain（finite|INLINE|FORK，无 DAG / content）

> 本页是 ACT-ITEM-20-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-20-015、以及公共类型 `execution.kind` 与 CTR-ITEM-20-010。不得从 001 整页 manifest、001-A limits、DAG、INLINE 正文或 fingerprint 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-B` / `CTR-ITEM-20-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifySkillExecutionKindV1`：闭集 `{ kind }`。**不覆盖** steps/DAG、limits、contentRef、fingerprint |
| 已完成前置 | `WO-ITEM-20-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | [`WO-ITEM-20-001-INLINE`](./WO-ITEM-20-001-INLINE.md) 领取 INLINE/FORK content。001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` kind 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 公共类型 `finite \| INLINE \| FORK` | **closed**（本页收窄到 `SKILL_INVALID_MANIFEST`） |
| `02` 001 整页 manifest / JsonSchema / JCS | **out of scope** |
| `03` INLINE 正文 / FORK child / DAG | **out of scope** |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 DAG / INLINE 正文 / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。未知字面一律 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_EXECUTION_KIND_INVALID`。

## 1. 功能与目标

给 Skill execution 一条同步 Domain 分类：closed `{ kind }` → 冻结字面量或稳定错误。不读 steps，不读 content，不算 digest，不读 Date。

合同已写死：

- `kind ∈ finite | INLINE | FORK`
- 本切片把未知字面钉到已有码 `SKILL_INVALID_MANIFEST`，不发明 `SKILL_EXECUTION_KIND_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `steps` / `limits` / `contentRef` / `fingerprint` / `callback` / `execute` / `grant` → `SKILL_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ kind } }`，递归 freeze。

### 1.1 非目标

001-A limits；DAG cycle；INLINE 组装；FORK child；JsonSchema；fingerprint；改 001-A 产品文件；public facade。

## 2. 必要背景与系统边界

公共类型已写死三分支。CTR-ITEM-20-010 区分 finite recipe 与 INLINE/FORK package。本刀只分类字面量，不加载 content，不跑 DAG。

## 3. 架构位置与调用链

```text
classifySkillExecutionKindV1({ kind })
→ decode 闭集
→ finite | INLINE | FORK
→ frozen { kind } 或 SKILL_INVALID_MANIFEST
```

无 I/O、无 Promise、无 `Date`。不 import finite-limits。

### 3.1 只读 accepted source

公共类型 `execution.kind`；CTR-ITEM-20-003 / 010。禁止发明 `SKILL_EXECUTION_KIND_INVALID`。禁止占用 `FX-ITEM-20-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-B.md
packages/sdk/src/skill/domain/execution-kind.ts
packages/sdk/test/fixtures/item-20/execution-kind.v1.json
packages/sdk/test/item-20/p0/execution-kind.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A 产品文件。

root 闭集：`kind`。

## 5. Contract

### CTR-ITEM-20-015

**Surface：** `packages/sdk/src/skill/domain/execution-kind.ts#classifySkillExecutionKindV1`。无 public export。

**输入 / 输出：** closed `{ kind }` → frozen `{ kind }` 或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_LIMIT_EXCEEDED` / `SKILL_DAG_CYCLE`。

**Mock / 消费方：** focused `FX-ITEM-20-013`。后继 001 manifest。Memory ≠ Host。

**版本：** `1`。把 DAG / content / 001 整页放进本切片，或把 20-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、content。无 `Date`。

## 7. 验收

`execution-kind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-013",contractVersion:1,cases:[...]}`。至少：`finite` 合法、`INLINE` 合法、`FORK` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/execution-kind.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/finite-limits.test.ts
git diff --check -- packages/sdk/src/skill/domain/execution-kind.ts packages/sdk/test/fixtures/item-20/execution-kind.v1.json packages/sdk/test/item-20/p0/execution-kind.test.ts
```

DoD：仅本切片；DAG/content=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 DAG / INLINE 正文 / fingerprint，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
