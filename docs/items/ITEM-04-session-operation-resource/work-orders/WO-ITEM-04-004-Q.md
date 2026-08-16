# WO-ITEM-04-004-Q ProductFunction inspect binding digest 投影

> 本页是 ACT-ITEM-04-004 的 **004-Q** 唯一开工入口。实现者只读本页、CTR-ITEM-04-042、已验收 004-O / 004-P。不得改 `transitions.ts` / `operation.ts`，不得从 callContext、完整 binding 对象或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-Q` / `CTR-ITEM-04-042` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `inspectProductFunctionPreparation`：004-P finalize 后投影可选 `{ bindingDigest, preparedFingerprint }`。004-N finalize 仍无该键。**不覆盖** 完整 binding 对象、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-O` / `004-P` `done/accepted` |
| 直接后继 | 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `全新实现` 复用 004-O 前缀闸 + 004-P fact payload；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-P fact payload | **closed** |
| `02` 004-O inspect ready | **closed** |
| `03` 完整 binding 对象 / callContext | **out of scope** |
| `04` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused inspect 17/17（含 004-H/L/O 回归）；004-P 6/6；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不写 Store。不写完整 binding 对象。

## 1. 功能与目标

004-O 在 finalize 后投影 `stage=ready`，facts 仍空。004-P 把两 digest 写进第七条 fact payload。本刀补：

- 最后 fact 是 `finalize-preparation` 且 payload 含两 digest：inspect 另带 `binding: { bindingDigest, preparedFingerprint }`
- 004-N finalize（无 payload）仍只返回 004-O 形状，不得出现 `binding` 键
- facts 仍空；`outcome` 仍是 `resume`；stage 仍是 `ready`

### 1.1 非目标

完整 binding 对象；callContext；改 004-N；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
inspectProductFunctionPreparation({ operationRef })
→ 004-O ready 闸
→ 若 last fact payload 有两 digest：附加 binding
→ 否则保持 004-O
```

Clock/commit=0。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-Q.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-inspect-binding.v1.json
packages/sdk/test/item-04/preparation-inspect.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 007 整页页首。禁止改 004-P / 004-N 方法闭集。

闭集仍是 `{ operationRef }`。数字字面不得使用下划线。

## 5. Contract

### CTR-ITEM-04-042

**Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。

**输入 / 输出：** closed `{ operationRef }` → 004-O 形状；004-P 后另带 `binding: { bindingDigest, preparedFingerprint }`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-052`。后继 05-007 inspect binding。

**版本：** `1`。完整 binding 对象 / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 get，零 Clock，零 CAS。N/A：Host secret。

## 7. 验收

`preparation-inspect-binding.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-052",contractVersion:1,cases:[...]}`。至少：extra-key。live：004-P finalize 后 inspect 得 ready + 两 digest；004-N finalize 后无 `binding` 键；Clock/commit=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-inspect.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/fixtures/item-04/preparation-inspect-binding.v1.json packages/sdk/test/item-04/preparation-inspect.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要完整 binding 对象、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 inspect binding 投影 + focused test。
3. 跑 §7。
