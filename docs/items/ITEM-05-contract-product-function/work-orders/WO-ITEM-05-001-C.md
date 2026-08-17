# WO-ITEM-05-001-C semantic validator descriptor compiler 导出

> 本页是 ACT-ITEM-05-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-05-063、已验收 001 `parseSemanticValidator` 规则。不得改 keyword engine、definition fingerprint、007 整页，不得复制一份第二 parser。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-05` / `ACT-ITEM-05-001` 切片 `05-001-C` / `CTR-ITEM-05-063` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 从已有 `parseSemanticValidator` 导出纯 Domain `compileContractSemanticValidatorDescriptorV1(unknown)`：四键 `kind,key,version,fingerprint`；kind=`product_function_v1\|output_only_v1`。**不覆盖** Contract definition compiler、007 BindingV1、007 整页 |
| 已完成前置 | `WO-ITEM-05-001` / `001-A` / `001-B` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-05-007-AF`](./WO-ITEM-05-007-AF.md) 消费本导出。05-001 / 05-007 整页仍不得改页首 |
| 迁移分类 | `适配复用` 001 已有 parser；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001 `parseSemanticValidator` 四键 / kind 二字面 | **closed**（本页只导出，不改规则） |
| `02` keyword engine / definition fingerprint | **out of scope** |
| `03` 007 BindingV1 消费 / 完整 compiler | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；001 schema 回归 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 / 007 整页页首不变。`FX-ITEM-05-015` 未占用。

**已完成。** 不得把 001 / 007 整页标 ready。不改 `parseSemanticValidator` 规则。不复制第二 parser。

本页不是 BindingV1 compiler。不得返回 `bindingKind` / `bindingDigest`。

## 1. 功能与目标

001 已在 `compileContractDefinitionV1` 内用 `parseSemanticValidator` 收四键 descriptor。007 BindingV1 的 `outputSemanticValidator` 需要同一套独立入口，不能复制 parser。本刀只导出：

- `compileContractSemanticValidatorDescriptorV1(input: unknown): ContractSemanticValidatorDescriptor`
- 内部一次 `parseSemanticValidator(input, "")`，再走已有 `mapCompileError`
- 成功：fresh frozen `{ kind, key, version, fingerprint }`
- 失败：已有 `CONTRACT_INVALID`，issue `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`
- `compileContractDefinitionV1` 仍用 `"/semanticValidator"` path 调原 parser，行为不变

### 1.1 非目标

改 token/kind/fingerprint 规则；改 definition compiler 输出；007 BindingV1 消费；007 整页。

## 2. 必要背景与系统边界

ITEM-05 独占 `packages/sdk/src/function/**` 与 `packages/sdk/test/item-05/**`。只在 `contract.ts` 增加导出包装。无 I/O、无 Promise、无 `Date`。

## 3. 架构位置与调用链

```text
compileContractSemanticValidatorDescriptorV1(unknown)
→ parseSemanticValidator(input, "")
→ mapCompileError
→ frozen ContractSemanticValidatorDescriptor
```

`compileContractDefinitionV1` 调用链不变。

### 3.1 只读 accepted source

001 `parseSemanticValidator` / `mapCompileError` / `ContractSemanticValidatorDescriptor`。禁止占用 `FX-ITEM-05-001`～`065`（含 `015`）。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007-AE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-001-C.md
packages/sdk/src/function/domain/contract.ts
packages/sdk/test/fixtures/item-05/semantic-validator-descriptor.v1.json
packages/sdk/test/item-05/semantic-validator-descriptor.test.ts
```

禁止改 001 / 007 整页页首；禁止改 keyword engine / definition fingerprint 公式；禁止改 `parseSemanticValidator` 的 kind/token/digest 规则。数字字面不得使用下划线。

包装只允许加 `export function` 与 `try/mapCompileError`。不得把 parser 抄到新文件。

## 5. Contract

### CTR-ITEM-05-063

**Surface：** `packages/sdk/src/function/domain/contract.ts#compileContractSemanticValidatorDescriptorV1`。无新 public package export。

**输入 / 输出：** unknown 四键 → frozen `ContractSemanticValidatorDescriptor`，或抛已有 `CONTRACT_INVALID`。

**稳定错误：** `CONTRACT_INVALID` + issue `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-05-066`。后继 BindingV1 optional `outputSemanticValidator`。

**版本：** `1`。改 001 parser 规则 / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。parser 最多一次。无 `Date`。N/A：Host secret。

## 7. 验收

`semantic-validator-descriptor.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-05-066",contractVersion:1,cases:[...]}`。至少：extra-key。live：四键 frozen，`kind` 为二字面之一；extra-key / 非法 kind 为 `CONTRACT_INVALID`。001 `contract-schema` 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/semantic-validator-descriptor.test.ts packages/sdk/test/item-05/contract-schema.test.ts
git diff --check -- packages/sdk/src/function/domain/contract.ts packages/sdk/test/fixtures/item-05/semantic-validator-descriptor.v1.json packages/sdk/test/item-05/semantic-validator-descriptor.test.ts
```

DoD：仅本切片；001 / 007 整页页首不变；review Blocker/P1=0。

## 8. 失败与恢复

需要改 parser 规则、definition fingerprint、或把 001/007 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 导出包装 + focused。
3. 跑 §7。
