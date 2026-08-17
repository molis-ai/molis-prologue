# WO-ITEM-04-004-AC ProductFunction finalize/inspect BindingV1 对象

> 本页是 ACT-ITEM-04-004 的 **004-AC** 唯一开工入口。实现者只读本页、CTR-ITEM-04-056、已验收 004-P / 004-Q。不得改 004-P 六键，不得 import `function/**`，不得把 04-011 / 05-007 / 05-008 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AC` / `CTR-ITEM-04-056` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `finalizeProductFunctionPreparationBindingObject`：004-P 前缀闸 + payload 多 `bindingObject`；inspect 投影 `binding.object`。**不覆盖** 004-P 六键、AA–AK 编译、04-011 / 007 / 008 整页 |
| 已完成前置 | `WO-ITEM-04-004-P` / `004-Q` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-004-AD`](./WO-ITEM-04-004-AD.md)。05-007 / 05-008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-P CAS + 004-Q 投影；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-P finalize 两 digest | **closed** |
| `02` 004-Q inspect binding | **closed** |
| `03` 004-P 六键 / function domain import | **out of scope** |
| `04` 04-011 / 05-007 / 05-008 整页 | **out of scope** |

## 1. 功能与目标

004-P/Q 只存两 digest。本刀另开一条 finalize：同样一次 CAS，payload 多一份冻结 `bindingObject`。inspect 在原两 digest 外投影 `object`。

- 新方法七键 = 004-P 六键 + `bindingObject`
- `bindingObject` 必须是 plain object；own 数据键含 `schemaVersion===1`、`bindingKind==="product_function_v1"`，且 `bindingDigest`/`preparedFingerprint` 与外层两 digest exact 相等
- ITEM-04 不跑 AA–AK，不 import `function/**`
- 004-P 路径 payload 仍只有三键；inspect 无 `object`
- 重启后 inspect.binding.object 与提交值相等

### 1.1 非目标

改 004-P 六键；AA–AK；04-011 native；007/008 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。不 import `function/**` / `adapters`。

## 3. 架构位置与调用链

```text
finalizeProductFunctionPreparationBindingObject({ ...004-P 六键, bindingObject })
→ 004-P 前缀闸
→ payload { expectedStage, bindingDigest, preparedFingerprint, bindingObject }
→ 一次 CAS
inspect → binding: { 两 digest, object }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AB.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AC.md
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/fixtures/item-04/preparation-finalize-binding-object.v1.json
packages/sdk/test/item-04/preparation-finalize-binding-object.test.ts
```

禁止改 004-P 方法闭集；禁止改 `transitions.ts`；禁止占用 05-015。数字字面不得下划线。源码不得出现 `function/domain`、`callContext`、`ADMIN_INPUT_INVALID`。

## 5. Contract

### CTR-ITEM-04-056

**Surface：** `operation-service.ts#finalizeProductFunctionPreparationBindingObject`；inspect 投影 `binding.object`。

**输入 / 输出：** 004-P 六键 + `bindingObject` → finalize receipt；inspect ready + `binding.object`。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。

**Mock / 消费方：** focused `FX-ITEM-04-066`。后继 05 persist consumer。

**版本：** `1`。改 004-P 六键 / import function domain / 04-011 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。004-P 路径不变。N/A：Host secret。

## 7. 验收

`preparation-finalize-binding-object.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-066",contractVersion:1,cases:[...]}`。至少 extra-key。live：四 stage 后 finalize object，inspect `binding.object` 相等；004-P 回归无 `object` 键；digest 与 object 内字段不等为 `OPERATION_INVALID`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-binding-object.test.ts packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts packages/sdk/test/item-04/preparation-inspect.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

object 缺身份键 / digest 对不上 → `OPERATION_INVALID`。不写。

## 9. 开工顺序

页首已 `ready / ready`。04-011 / 007 / 008 整页保持 blocked。
