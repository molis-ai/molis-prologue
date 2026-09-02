# WO-ITEM-03-010-B Reasoning-effort domain（minimal|low|medium|high|xhigh，无 adapter 求交）

> 本页是 ACT-ITEM-03-010 的 **010-B** 唯一开工入口。实现者只读本页、CTR-ITEM-03-019、以及合同五字面。不得从 010 整页 dispatch、010-A preflight 或 adapter 求交补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-B` / `CTR-ITEM-03-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyModelReasoningEffortV1`：闭集 `{ effort }`。**不覆盖** adapter 求交、010-A fingerprints、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 010 整页仍 blocked。不得把 03-010 / 07-009 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` effort 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `reasoningEffort = minimal \| low \| medium \| high \| xhigh` | **closed**（本页收窄到 `MODEL_INPUT_INVALID`） |
| `02` adapter / Model capability 交集 | **out of scope**（010-A `MODEL_OPTION_UNSUPPORTED`） |
| `03` 010-A fingerprints / empty tools | **out of scope** |
| `04` 03-010 / 07-009 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；010-A 回归 12/12；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。010 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 adapter 求交 / dispatch。不得把 010 整页或 07-009 / 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `MODEL_INPUT_INVALID`。`minimal` 合法。

## 1. 功能与目标

给 Model reasoning effort 一条同步 Domain 分类：closed `{ effort }` → 冻结字面或稳定错误。不读 adapter，不算 digest，不读 Date。

合同已写死：

- `effort ∈ minimal | low | medium | high | xhigh`
- 本切片把未知字面钉到已有码 `MODEL_INPUT_INVALID`，不发明 `MODEL_EFFORT_INVALID`
- 本切片不发 `MODEL_OPTION_UNSUPPORTED`（那是 Model ∩ adapter 求交）
- `minimal` 合法；Anthropic adapter 不声明它仍归 010-A

extra-key / 缺字段 / 未知字面 / 禁止键 `temperature` / `topP` / `maxOutputTokens` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `tools` / `adapter` → `MODEL_INPUT_INVALID`。

成功 `{ status:"ok", value:{ effort } }`，递归 freeze。

### 1.1 非目标

010-A preflight；adapter 求交；dispatch；07-009 merge。

## 2. 必要背景与系统边界

合同 `reasoningEffort` 已写死五字面。CTR-ITEM-03 已命名 `MODEL_INPUT_INVALID`。07-009 只消费本函数，不得复制 union。

ITEM-03 独占 `packages/sdk/src/model/**` 与 `packages/sdk/test/item-03/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyModelReasoningEffortV1({ effort })
→ decode 闭集
→ minimal|low|medium|high|xhigh
→ frozen { effort } 或 MODEL_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import model-call / availability / usage。

### 3.1 只读 accepted source

合同 `reasoningEffort` 五字面。禁止发明 `MODEL_EFFORT_INVALID`。禁止占用 `FX-ITEM-03-001`～`024`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-B.md
packages/sdk/src/model/domain/reasoning-effort.ts
packages/sdk/test/fixtures/item-03/reasoning-effort.v1.json
packages/sdk/test/item-03/reasoning-effort.test.ts
```

禁止改 010 整页页首为 ready；禁止改 010-A / 014-A 产品文件；禁止改 07/08/10/12 产品文件。

root 闭集：`effort`。

## 5. Contract

### CTR-ITEM-03-019

**Surface：** `packages/sdk/src/model/domain/reasoning-effort.ts#classifyModelReasoningEffortV1`。无 public export。

**输入 / 输出：** closed `{ effort }` → frozen `{ effort }` 或 `{ status:"error", code }`。

**稳定错误：** `MODEL_INPUT_INVALID`。本切片不发 `MODEL_OPTION_UNSUPPORTED`。

**Mock / 消费方：** focused `FX-ITEM-03-025`。后继 07-009 / 010-A。Memory ≠ Host。

**版本：** `1`。把 adapter 求交 / 010 整页放进本切片，或把 03-010 / 07-009 / 10-002 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`reasoning-effort.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-025",contractVersion:1,cases:[...]}`。至少：五字面各合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/reasoning-effort.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-options.test.ts
git diff --check -- packages/sdk/src/model/domain/reasoning-effort.ts packages/sdk/test/fixtures/item-03/reasoning-effort.v1.json packages/sdk/test/item-03/reasoning-effort.test.ts
```

DoD：仅本切片；adapter 求交=0；010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 adapter 求交 / dispatch，或把 03-010 / 07-009 / 10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 010 页首。
