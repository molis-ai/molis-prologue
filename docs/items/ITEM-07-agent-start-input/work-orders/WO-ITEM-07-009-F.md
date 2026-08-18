# WO-ITEM-07-009-F Execution-profile receipt fragment

> 本页是 ACT-ITEM-07-009 的 **009-F** 唯一开工入口。实现者只读本页、CTR-ITEM-07-016、已验收 009-B / 009-E。这是一份可独立观察的组合切片：先 009-B merge，再 009-E clip，再把已冻四键收成 `AgentExecutionResolutionReceipt` 片段；`strategy` 只允许已写死的 `"standard"`。**不得把 07-009 整页标 ready。** 不得 persist，不得调 Host / live strategy registry，不得发明 `strategyResolutionRef` / digest / origin / path，不得占用 `FX-ITEM-07-005`。不得把 007 / 008 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-F` / `CTR-ITEM-07-016` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Application `resolveExecutionProfileReceiptV1`：009-B → 009-E → receipt 名投影。**不覆盖** live registry、`strategyResolutionRef`、009 整页 |
| 已完成前置 | `WO-ITEM-07-009-B` / `009-E` `done/accepted` |
| 直接后继 | [`WO-ITEM-07-009-G`](./WO-ITEM-07-009-G.md) 已冻 `ready/ready`。007 / 009 整页 / 010 / 08-004 / 10-002 / 12-005 仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 009-B + 009-E + BEH-013 `standard` 名；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 009-B / 009-E | **closed** |
| `02` ITEM-01 live registry / 01-015 / `strategyResolutionRef` | **out of scope** |
| `03` Host execute / 007-009 整页 | **out of scope** |
| `04` `FX-ITEM-07-005` | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **receipt 名投影半边**：只冻已写死 `strategy:"standard"` 与 fragment 字段。非 live ref 绑定见 [`009-G`](./WO-ITEM-07-009-G.md)。live registry 仍开。007-009 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；009-E 回归 6/6；009-D 回归 6/6；`ARCHITECTURE_VALID`。009 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 merge 层、`chosenLayer` 与可选 `strategy`。必须得到同一条可观察结论：四键合法则交出 frozen receipt 片段；非法则片段计数为 0。

根闭集：`runtime`、`chosenLayer` 必有；`character` / `start` / `parent` / `host` / `policy` / `strategy` 可选。

- `chosenLayer` 闭集 `start|character|runtime|default`
- merge 层与天花板四键规则同 009-B / 009-E；缺 `runtime` / 缺 `chosenLayer` / 未知层 / extra-key / 禁止键：`EXECUTION_PROFILE_INVALID`，009-B=0，009-E=0
- `strategy` own-key 存在时：必须是字符串 `"standard"`；其他字符串发 `REFINEMENT_STRATEGY_UNAVAILABLE`；非字符串发 `EXECUTION_PROFILE_INVALID`。不查 registry，不读 latest
- 先 009-B（只传 `runtime` / 可选 `character` / `start`），再把四键（**剥掉** merge 输出里的 `strategy`）交给 009-E
- 009-E 的 deny / clip / effort 码原样冒泡；不改 009-A～E 公式
- `refinement=on`：receipt 写 `strategy:"standard"`（输入缺省也写；BEH-013）
- `refinement=off`：**省略** `strategy` 键，即使输入写了 `"standard"`
- 禁止键：`permissionSnapshot` / `ownerFingerprint` / `digest` / `execute` / `path` / `owner` / `callback` / `grant` / `profile` / `latest` / `current` / `origin`
- 不 import `character/**` / `model/domain` / `policy/**` / `host/` / `storage/`
- 不 persist；无 `Date`；无 `FRAME`；不发明 `strategyResolutionRef` / permission / 第二套 digest
- 本切片不发 `REF_STALE`

成功：

```ts
{
  status: "ok",
  value: {
    schemaVersion: 1,
    preset,
    modelReasoningEffort, // = profile.effort
    sandboxMode,
    refinement,
    profileFingerprint,   // 009-A
    strategy?: "standard" // 仅 refinement=on
  }
}
```

### 1.1 非目标

live registry；`strategyResolutionRef`；改 009-A～E 产品；009 整页；Host execute；占用 `FX-ITEM-07-005`；改 07-004 `AgentResolutionReceipt`。

## 2. 必要背景与系统边界

Plan ACT-009 输出是 `AgentExecutionResolutionReceipt` fragment，不是 07-004 那张 Start receipt。BEH-013：缺省 `on` 且绑定 ITEM-01 已冻名 `standard`。01-015 仍 blocked，故本刀只冻名字，不冻 nine-row registry receipt。ITEM-07 独占 `agent/**`。

## 3. 架构位置与调用链

```text
resolveExecutionProfileReceiptV1({
  runtime, character?, start?, parent?, host?, policy?, chosenLayer, strategy?
})
→ 009-B merge
→ 009-E clip
→ { schemaVersion:1, preset, modelReasoningEffort, sandboxMode, refinement, profileFingerprint, strategy? }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/behavior.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-E.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-F.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/application/resolve-execution-profile.ts
packages/sdk/test/fixtures/item-07/execution-profile-receipt.v1.json
packages/sdk/test/item-07/p0/execution-profile-receipt.test.ts
```

禁止改 009 整页页首为 ready；禁止改 009-A～E 产品。fixture `FX-ITEM-07-011`。禁止占用 `FX-ITEM-07-005`。数字字面不得下划线。merge / clip / 投影留在本 WO。

## 5. Contract

### CTR-ITEM-07-016

**Surface：** `packages/sdk/src/agent/application/resolve-execution-profile.ts#resolveExecutionProfileReceiptV1`。无 public export。

**输入 / 输出：** `{runtime, chosenLayer, character?, start?, parent?, host?, policy?, strategy?}` → receipt 片段。

**稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-07-011`。不要冻 009 整页。

**版本：** `1`。live registry / `strategyResolutionRef` / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

`execution-profile-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-011",contractVersion:1,cases:[...]}`。至少：runtime + `chosenLayer=default` 且缺省 strategy → `on` + `strategy:"standard"`；`chosenLayer=start` + host refinement off = deny；extra-key。组合测试再覆盖：`runtime` + host refinement off = clip 成 off 且省略 `strategy`；`strategy:"custom"` = `REFINEMENT_STRATEGY_UNAVAILABLE`；009-E / 009-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-receipt.test.ts packages/sdk/test/item-07/p0/execution-profile-clip.test.ts packages/sdk/test/item-07/p0/execution-profile-resolve.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 live registry / `strategyResolutionRef` / 009 整页，或把 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。007 / 009 整页保持 blocked。
