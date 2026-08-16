# WO-ITEM-04-007-E Result-resource-purpose domain（五字面，无 bind）

> 本页是 ACT-ITEM-04-007 的 **007-E** 唯一开工入口。实现者只读本页、CTR-ITEM-04-020、以及 `ResultResourceUsePurpose` 五字面。不得从 007-B bind、digest 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-E` / `CTR-ITEM-04-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 纯 Domain `classifyResultResourceUsePurposeV1`：闭集 `{ purpose }`。**不覆盖** bind、digest、011 整页 |
| 已完成前置 | `WO-ITEM-04-007` / `007-B` / `007-C` / `007-D` `done/accepted`。本刀不调用它们，也不改 `result-resource.ts` |
| 直接后继 | 011 整页仍 blocked。不得把它标 ready |
| 迁移分类 | `全新实现` result resource purpose 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `ResultResourceUsePurpose` 五字面 | **closed**（本页收窄到 `RESOURCE_INVALID`） |
| `02` bind / digest | **out of scope**（007-B） |
| `03` Host / 011 整页 | **out of scope** |
| `04` 12-005 / 07-009 / 10-002 / 08-004 | **out of scope** |

**最终验收：`ACCEPT`。** focused 10/10；007-D 回归 10/10；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。011 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 bind / digest / Host。不得把 011 整页标 ready。未知字面（含 `model_input` / `read` / `download`）与 extra-key 只发 `RESOURCE_INVALID`。

## 1. 功能与目标

给 ResultResourceUsePurpose 一条同步 Domain 分类：closed `{ purpose }` → 冻结字面或稳定错误。不读 Host，不算 digest，不读 Date。

合同已写死：

- `purpose ∈ model-input | function-input | tool-input | artifact-read | export`
- 本切片把未知字面钉到已有码 `RESOURCE_INVALID`，不发明 `RESOURCE_PURPOSE_INVALID`
- 本切片不实现 bind
- `model_input` / `read` / `download` 非法

extra-key / 缺字段 / 未知字面 / 禁止键 `kind` / `digest` / `fingerprint` / `callback` / `execute` / `body` / `path` / `bytes` → `RESOURCE_INVALID`。

成功 `{ status:"ok", value:{ purpose } }`，递归 freeze。

输入键钉 `{ purpose }`，避免撞 007-D `{ kind }`。

### 1.1 非目标

007-D kind；007-B bind；011 native storage。

## 2. 必要背景与系统边界

`ResultResourceUsePurpose` 已写死五字面（连字符）。007-B bind 只把它当字段。本刀抽出独立 classify，不改 `result-resource.ts`。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyResultResourceUsePurposeV1({ purpose })
→ decode 闭集
→ model-input|function-input|tool-input|artifact-read|export
→ frozen { purpose } 或 RESOURCE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import `result-resource.ts` / `result-resource-kind.ts` / application / Host。

### 3.1 只读 accepted source

`ResultResourceUsePurpose`；CTR-ITEM-04-005 已命名 `RESOURCE_INVALID`。禁止发明 `RESOURCE_PURPOSE_INVALID`。禁止占用 `FX-ITEM-04-001`～`029`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-E.md
packages/sdk/src/session/domain/result-resource-purpose.ts
packages/sdk/test/fixtures/item-04/result-resource-purpose.v1.json
packages/sdk/test/item-04/result-resource-purpose.test.ts
```

禁止改 011 整页页首为 ready；禁止改 `result-resource.ts` / 007-D 产品文件。

root 闭集：`purpose`。

## 5. Contract

### CTR-ITEM-04-020

**Surface：** `packages/sdk/src/session/domain/result-resource-purpose.ts#classifyResultResourceUsePurposeV1`。无 public export。

**输入 / 输出：** closed `{ purpose }` → frozen `{ purpose }` 或 `{ status:"error", code }`。

**稳定错误：** `RESOURCE_INVALID`。本切片不发 Host 码。

**Mock / 消费方：** focused `FX-ITEM-04-030`。后继 007-B bind。Memory ≠ Host。

**版本：** `1`。把 bind / 011 整页放进本切片，或把 011 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。不实现 bind。

## 7. 验收

`result-resource-purpose.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-030",contractVersion:1,cases:[...]}`。至少：五字面各合法、未知字面非法（含 `model_input`）、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource-purpose.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource-kind.test.ts
git diff --check -- packages/sdk/src/session/domain/result-resource-purpose.ts packages/sdk/test/fixtures/item-04/result-resource-purpose.v1.json packages/sdk/test/item-04/result-resource-purpose.test.ts
```

DoD：仅本切片；bind / Host=0；011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 bind / Host，或把 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 011 整页页首。
