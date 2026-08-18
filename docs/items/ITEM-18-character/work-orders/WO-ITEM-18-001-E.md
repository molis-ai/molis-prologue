# WO-ITEM-18-001-E Execution-profile preset domain（default|worker|explorer，无 fingerprint）

> 本页是 ACT-ITEM-18-001 的 **001-E** 唯一开工入口。实现者只读本页、CTR-ITEM-18-018、以及 CTR-ITEM-18-013 的三字面。不得从 001 整页 draft/binding、001-D executor kind、fingerprint 或 effort/sandbox 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-001` 切片 `18-001-E` / `CTR-ITEM-18-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | 纯 Domain `classifyExecutionProfilePresetV1`：闭集 `{ preset }`。**不覆盖** fingerprint、effort/sandbox、001 整页 |
| 已完成前置 | `WO-ITEM-18-001-A`～`001-D` `done/accepted`。本刀不调用它们 |
| 直接后继 | [`WO-ITEM-18-001-OWNER`](./WO-ITEM-18-001-OWNER.md)。001 整页仍 blocked。不得把 18-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` execution-profile preset 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `preset = default \| worker \| explorer` | **closed**（本页收窄到 `CHARACTER_INPUT_INVALID`） |
| `02` fingerprint / effort / sandbox / 第三权限 evaluator | **out of scope** |
| `03` 001-A～D / executor `kind` | **out of scope** |
| `04` 10-002 / 08-004 / 18-001 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-D 回归 7/7；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 fingerprint / effort / sandbox / 第三权限 evaluator。不得把 001 整页或 10-002 / 08-004 标 ready。未知字面（含 `character`）与 extra-key 只发 `CHARACTER_INPUT_INVALID`。

## 1. 功能与目标

给 built-in execution-profile preset 一条同步 Domain 分类：closed `{ preset }` → 冻结字面或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `preset ∈ default | worker | explorer`
- 本切片把未知字面钉到已有码 `CHARACTER_INPUT_INVALID`，不发明 `CHARACTER_PRESET_INVALID`
- 本切片不发 `DEFAULT_EXECUTOR_DISABLED` / `CHARACTER_SNAPSHOT_UNAVAILABLE`
- 本切片不验 `kind=character|default`（那是 001-D executor kind）
- `character` 不是 preset

extra-key / 缺字段 / 未知字面 / 禁止键 `kind` / `characterRef` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `bindings` / `latest` / `effort` / `sandbox` → `CHARACTER_INPUT_INVALID`。

成功 `{ status:"ok", value:{ preset } }`，递归 freeze。

### 1.1 非目标

fingerprint；effort/sandbox；001-A～D；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-18-013 已写死三字面。CTR-ITEM-18-007 已命名 `CHARACTER_INPUT_INVALID`。preset 不是 durable Character。fingerprint / effort / sandbox 仍归 001 / 07 / 12。

ITEM-18 独占 `packages/sdk/src/character/**` 与 `packages/sdk/test/item-18/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyExecutionProfilePresetV1({ preset })
→ decode 闭集
→ default|worker|explorer
→ frozen { preset } 或 CHARACTER_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import executor-kind / list-limit / character-state / binding-availability。

### 3.1 只读 accepted source

CTR-ITEM-18-013 / 007。禁止发明 `CHARACTER_PRESET_INVALID`。禁止占用 `FX-ITEM-18-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-001-E.md
packages/sdk/src/character/domain/execution-profile-preset.ts
packages/sdk/test/fixtures/item-18/execution-profile-preset.v1.json
packages/sdk/test/item-18/p0/execution-profile-preset.test.ts
```

禁止改 001 整页页首为 ready；禁止改 07/08/10/12 产品文件；禁止改 001-A～D 产品文件。

root 闭集：`preset`。

## 5. Contract

### CTR-ITEM-18-018

**Surface：** `packages/sdk/src/character/domain/execution-profile-preset.ts#classifyExecutionProfilePresetV1`。无 public export。

**输入 / 输出：** closed `{ preset }` → frozen `{ preset }` 或 `{ status:"error", code }`。

**稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `DEFAULT_EXECUTOR_DISABLED` / `CHARACTER_SNAPSHOT_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-18-013`。后继 001 / 07 profile resolve。Memory ≠ Host。

**版本：** `1`。把 fingerprint / effort / sandbox / 001 整页放进本切片，或把 18-001 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不建第三权限 evaluator。

## 7. 验收

`execution-profile-preset.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-013",contractVersion:1,cases:[...]}`。至少：`default` 合法、`worker` 合法、`explorer` 合法、未知字面非法（含 `character`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/execution-profile-preset.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/executor-kind.test.ts
git diff --check -- packages/sdk/src/character/domain/execution-profile-preset.ts packages/sdk/test/fixtures/item-18/execution-profile-preset.v1.json packages/sdk/test/item-18/p0/execution-profile-preset.test.ts
```

DoD：仅本切片；fingerprint/effort/sandbox=0；001 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 fingerprint / effort / sandbox，或把 18-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 页首。
