# WO-ITEM-07-009-G Execution-profile resolution-ref bind

> 本页是 ACT-ITEM-07-009 的 **009-G** 唯一开工入口。实现者只读本页、CTR-ITEM-07-017、已验收 009-F、CTR-ITEM-01-010 规则 8 的 `strategy-resolution` ref 形。这是一份可独立观察的组合切片：009-F fragment + 调用方提供的非 live ExactRef。**不得把 07-009 整页标 ready。** 不得查 live registry，不得 import `composition/` / `model/domain` / `policy/**` / `character/**`，不得发明 digest / origin / path。不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-G` / `CTR-ITEM-07-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | `resolveExecutionProfileReceiptBindV1`：009-F + 非 live `strategy-resolution` ref。**不覆盖** live registry / fingerprint 复算 / 009 整页 |
| 已完成前置 | `WO-ITEM-07-009-F` `done/accepted`；015-B ref 形已写死 |
| 直接后继 | [`WO-ITEM-07-009-H`](./WO-ITEM-07-009-H.md) 已冻 `ready/ready`。007 / 009 整页 / 010 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-F + 015-B `sr_`+hex ref 形；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-F fragment + 015-B ref 形 | **closed** |
| `02` live registry / fingerprint 复算 | **out of scope** |
| `03` 007 / 009 / 008 / 03-012 整页 | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **非 live `strategyResolutionRef` 绑定半边**。kind 对齐 `strategy-resolution`。live registry 仍开。007-009 整页仍 blocked。

## 1. 功能与目标

先 009-F。`refinement=on` 且调用方给出合法 015-B 形 ref，则 fragment 带上该 ref；否则不查 registry、不发明第二 kind。

根闭集：009-F 根键 + 可选 `strategyResolutionRef`。

- 先把去掉 `strategyResolutionRef` 的根交给 `resolveExecutionProfileReceiptV1`；009-F 错误原样冒泡
- `strategyResolutionRef` own-key 存在时必须是闭集 `{kind,id,revision}`
- `kind==="strategy-resolution"`；`id` 为 `sr_` + 64 小写 hex；`revision===1` 且非 `-0`
- 形非法 / extra-key on ref：`EXECUTION_PROFILE_INVALID`
- `kind` 或 `id` 对不上 015-B 形：`REFINEMENT_STRATEGY_UNAVAILABLE`
- `refinement=on` 且 ref 合法：写出 `strategyResolutionRef`
- `refinement=off`：**省略**该键，即使输入写了合法 ref（与 009-F 对 `strategy` 的处理同构）
- `refinement=on` 且未传 ref：保持 009-F 行为，不写该键
- 禁止键同 009-F，另禁 `latest` / `current` / `origin` / `composition`
- 不 import `composition/`；不复算 015-B fingerprint
- 不 persist；无 `Date`；无 `FRAME`；数字字面不得下划线
- 不改 009-F 产品

成功（`refinement=on` 且传入合法 ref）：

```ts
{
  status: "ok",
  value: {
    schemaVersion: 1,
    preset,
    modelReasoningEffort,
    sandboxMode,
    refinement: "on",
    profileFingerprint,
    strategy: "standard",
    strategyResolutionRef: { kind: "strategy-resolution", id, revision: 1 }
  }
}
```

### 1.1 非目标

live registry；fingerprint 复算；改 009-F；009 整页；Host execute；改 07-004 Start receipt 产品。

## 2. 必要背景与系统边界

CTR-ITEM-01-010 规则 8：`ref={kind:"strategy-resolution",id:"sr_"+hex,revision:1}`。07 旧草稿 `strategy-resolution-receipt` 未写公式，本刀对齐 01，不发明第二 kind。agent/application 不得 import composition。

## 3. 架构位置与调用链

```text
resolveExecutionProfileReceiptBindV1({ ...009-F, strategyResolutionRef? })
→ resolveExecutionProfileReceiptV1
→ 可选写出 strategyResolutionRef
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-F.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-G.md
packages/sdk/src/agent/application/resolve-execution-profile-bind.ts
packages/sdk/test/fixtures/item-07/execution-profile-receipt-bind.v1.json
packages/sdk/test/item-07/p0/execution-profile-receipt-bind.test.ts
```

可 import 009-F，不得改 009-F 产品。fixture `FX-ITEM-07-012`。禁止占用 `FX-ITEM-07-005`。

## 5. Contract

### CTR-ITEM-07-017

**Surface：** `packages/sdk/src/agent/application/resolve-execution-profile-bind.ts#resolveExecutionProfileReceiptBindV1`。无 public export。

**输入 / 输出：** 009-F 根 + 可选 `strategyResolutionRef` → 009-F fragment + 可选同形 ref。

**稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-07-012`。009-F 回归。不要冻 009 整页。

**版本：** `1`。live registry / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

`execution-profile-receipt-bind.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-012",contractVersion:1,cases:[...]}`。至少：`refinement=on` + 合法 `sr_` ref → 写出该 ref；extra-key；非法 kind。组合测试再覆盖：`refinement=off` 省略 ref；009-F 回归仍绿；源码不含 `composition/`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-receipt-bind.test.ts packages/sdk/test/item-07/p0/execution-profile-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 live registry / 把 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。07-009 整页保持 blocked。
