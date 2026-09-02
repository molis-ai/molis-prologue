# WO-ITEM-20-001-A finite Skill limits domain（三键，无 DAG / fingerprint）

> 本页是 ACT-ITEM-20-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-20-014、以及 CTR-ITEM-20-010 / 公共类型里的 `limits` 三键与数值界。不得从 001 整页 manifest、INLINE/FORK、DAG、JsonSchema 或 JCS hash 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-20` / `ACT-ITEM-20-001` 切片 `20-001-A` / `CTR-ITEM-20-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `validateFiniteSkillLimitsV1`：闭集 `{ totalSteps, modelCalls, capabilityCalls }`。**不覆盖** steps/DAG、deadline、discovery、INLINE/FORK、fingerprint |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-20-010 三键硬上限 |
| 直接后继 | 001 整页仍 blocked。不得把 20-001 / 10-002 / 08-004 / 21-001-A / 29-001 标 ready |
| 迁移分类 | `全新实现` limits 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-20-010 三键硬上限 | **closed** |
| `02` 001 整页 manifest / JsonSchema / JCS | **out of scope** |
| `03` 单步 deadline / discovery maxEntries/maxBytes | **out of scope**（不是 `limits` 对象的键） |
| `04` 10-002 / 08-004 / 20-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 DAG / INLINE / FORK / fingerprint。不得把 001 / 10-002 / 08-004 整页标 ready。`-0` 为 `SKILL_INVALID_MANIFEST`（JSON 无法表达，focused test 构造）。

## 1. 功能与目标

给 finite Skill 一条同步 Domain 校验：closed `{ totalSteps, modelCalls, capabilityCalls }` → 冻结三元组或稳定错误。不读 steps，不算 digest，不读 Date。

公共类型已写死 `limits: { modelCalls, capabilityCalls, totalSteps }`。合同已写死：

- `totalSteps` 整数 `1..64`
- `modelCalls` 整数 `0..16`
- `capabilityCalls` 整数 `0..64`

整数规则沿用已验收 Domain：`Number.isInteger`、finite、禁止 `-0`。

decode 失败（extra-key / 缺字段 / 非 number / 非整数 / `-0` / 禁止键 `steps` / `deadline` / `timeoutMs` / `fingerprint` / `callback` / `execute` / `grant`）→ `SKILL_INVALID_MANIFEST`（unknown field / 非法值 fail closed）。

decode 成功但任一维越界 → `SKILL_LIMIT_EXCEEDED`。

成功 `{ status:"ok", value:{ totalSteps, modelCalls, capabilityCalls } }`，递归 freeze。

### 1.1 非目标

`execution.kind` / INLINE / FORK；`steps` DAG / onError / 单步 deadline；`timeoutMs`；discovery `maxEntries`/`maxBytes`；JsonSchema；JCS / content hash；ExactRef；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-20-010：注册时 `totalSteps/modelCalls/capabilityCalls` 有硬上限。CTR-ITEM-20-003 已命名 `SKILL_INVALID_MANIFEST`；扩展表已命名 `SKILL_LIMIT_EXCEEDED`。本刀不把 runtime 已消耗步数或 discovery 字节算进来。

## 3. 架构位置与调用链

```text
validateFiniteSkillLimitsV1({ totalSteps, modelCalls, capabilityCalls })
→ decode 闭集
→ 三键整数界
→ frozen 三元组或稳定错误
```

无 I/O、无 Promise、无 `Date`。

### 3.1 只读 accepted source

公共类型 `limits` 三键；CTR-ITEM-20-010 数值界；CTR-ITEM-20-003 / 扩展表错误码。禁止发明 `SKILL_LIMITS_INVALID`。禁止占用 `FX-ITEM-20-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-20-skill/contract.md
docs/items/ITEM-20-skill/behavior.md
docs/items/ITEM-20-skill/README.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001.md
docs/items/ITEM-20-skill/work-orders/WO-ITEM-20-001-A.md
packages/sdk/src/skill/domain/finite-limits.ts
packages/sdk/test/fixtures/item-20/finite-limits.v1.json
packages/sdk/test/item-20/p0/finite-limits.test.ts
```

禁止改 001 整页页首为 ready；禁止改 08/10/12/13 产品文件。

root 闭集：`totalSteps`、`modelCalls`、`capabilityCalls`。

## 5. Contract

### CTR-ITEM-20-014

**Surface：** `packages/sdk/src/skill/domain/finite-limits.ts#validateFiniteSkillLimitsV1`。无 public export。

**输入 / 输出：** closed `{ totalSteps, modelCalls, capabilityCalls }` → frozen 同三元组或 `{ status:"error", code }`。

**稳定错误：** `SKILL_INVALID_MANIFEST`（decode）、`SKILL_LIMIT_EXCEEDED`（越界）。本切片不发 `SKILL_DAG_CYCLE` / `SKILL_ARGUMENT_TEMPLATE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-20-012`。后继 001 finite validator。Memory ≠ Host。

**版本：** `1`。把 steps/DAG/JsonSchema/fingerprint/001 整页放进本切片，或把 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、discovery。无 `Date`。

## 7. 验收

`finite-limits.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-20-012",contractVersion:1,cases:[...]}`。至少：三键合法下界、`totalSteps=64` 合法、`totalSteps=65` 越界、`-0` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/finite-limits.test.ts
git diff --check -- packages/sdk/src/skill/domain/finite-limits.ts packages/sdk/test/fixtures/item-20/finite-limits.v1.json packages/sdk/test/item-20/p0/finite-limits.test.ts
```

DoD：仅本切片；DAG/hash=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 DAG / JsonSchema / fingerprint / INLINE/FORK，或把 20-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
