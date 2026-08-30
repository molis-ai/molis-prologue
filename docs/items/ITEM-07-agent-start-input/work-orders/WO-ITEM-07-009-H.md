# WO-ITEM-07-009-H Execution-profile live-registry Port

> 2026-08-30 current Contract erratum：本页验收时使用的 `runRef.kind="run"` 仅保留为历史事实；`CTR-ITEM-01-123` / `WO-ITEM-01-015-F` revision 3 将 current Port/Application输入唯一纠正为ITEM-08 canonical `ExactRef<"agent-run">`。旧kind在Port调用前fail closed；本页其余accepted行为不变。

> 本页是 ACT-ITEM-07-009 的 **009-H** 唯一开工入口。实现者只读本页、CTR-ITEM-07-018、已验收 009-G、已验收 015-B。这是一份可独立观察的组合切片：07 Port + Application 编排 + composition 用 `resolveStrategiesV1` 实现 Port。**不得把 07-009 整页标 ready。** `agent/application` 不得 import `composition/`。不得发明 digest / origin / path / Host execute。不得把 007 / 008 / 04-011 / 03-010 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-009` 切片 `07-009-H` / `CTR-ITEM-07-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Port + `resolveExecutionProfileRegistryV1` + `createStrategyResolutionPortV1`。**不覆盖** 009 整页 / createRuntime 接线 / fingerprint 复算 |
| 已完成前置 | `WO-ITEM-07-009-G` / `WO-ITEM-01-015-B` `done/accepted` |
| 直接后继 | 007 / 009 整页 / 010 / createRuntime 接线仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 015-B resolve + 009-G bind + 07 Port 姿势；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 015-B `resolveStrategiesV1` + 009-G bind | **closed** |
| `02` createRuntime 产品接线 / 009 整页 | **out of scope** |
| `03` 007 / 008 / 03-012 整页 | **out of scope** |

本页关闭 `BLOCK-07-009-03` 的 **live-registry Port 消费缝**。007-009 整页仍 blocked。

## 1. 功能与目标

`refinement=on` 时，Application 只通过 07-owned Port 取 015-B locator，再交给 009-G。composition 实现 Port，调用已验收 `resolveStrategiesV1`。Application 源码不含 `composition/`。

### 1.1 Port（07-owned）

`packages/sdk/src/agent/ports/strategy-resolution.ts`

```ts
resolve(input: { runtimeInstanceId, runRef, request?: { preset: "standard" } })
→ { status: "ok", value: { ref: ExactRef<"strategy-resolution">, refinementAvailable: boolean } }
 | { status: "error", code: "STRATEGY_REGISTRY_INVALID" | "STRATEGY_UNAVAILABLE" }
```

`ref` 形同 015-B：`kind="strategy-resolution"`，`id="sr_"+64hex`，`revision=1`。

### 1.2 Application

`resolveExecutionProfileRegistryV1` 根闭集：009-F 键 + `resolveStrategies` + `runtimeInstanceId` + `runRef`。

- 先 009-F（只转发 009-F 键）。009-F 错误原样冒泡
- `refinement=off`：不调 Port，省略 `strategyResolutionRef`
- `refinement=on`：`resolveStrategies` 必须是函数；`runtimeInstanceId` / `runRef` 必有
- `runRef` 必须 `{kind:"run",id,revision}`，`revision` 整数 `1..2147483647` 且非 `-0`
- 调 `resolveStrategies({runtimeInstanceId, runRef, request:{preset:"standard"}})`
- Port 失败 / `refinementAvailable!==true` / ref 形不过 009-G → `REFINEMENT_STRATEGY_UNAVAILABLE`
- 成功：把 Port `ref` 交给 009-G
- extra-key / 缺字段 / Port 非函数：`EXECUTION_PROFILE_INVALID`
- 禁止键同 009-G
- 不 import `composition/` / `model/domain` / `policy/**` / `character/**` / `host/`
- 不 persist；无 `Date`；不发明 digest

### 1.3 composition adapter

`createStrategyResolutionPortV1({registry, capabilityTruth})` → Port。

- `resolve` 闭包这两项，调用 `resolveStrategiesV1`
- 015-B 失败 → `STRATEGY_REGISTRY_INVALID`（冲突/非法）或 `STRATEGY_UNAVAILABLE`
- 成功：`ref=receipt.ref`，`refinementAvailable=effective` 含 `slot==="refinement"`
- 不改 015-B 公式；不接线 `createRuntime`

### 1.4 非目标

009 整页；createRuntime；fingerprint 复算；Host execute；改 009-G / 015-B 产品。

## 2. 必要背景与系统边界

Architecture：application 只许 same-domain ports。composition 是装配根，可实现 07 Port。测试可 import composition；Application 源码不能。

## 3. 架构位置与调用链

```text
resolveExecutionProfileRegistryV1({ ...009-F, resolveStrategies, runtimeInstanceId, runRef })
→ 009-F
→ Port.resolve  （composition: resolveStrategiesV1）
→ 009-G bind
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-07-agent-start-input/contract.md
docs/items/ITEM-07-agent-start-input/README.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-G.md
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-009-H.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/agent/ports/strategy-resolution.ts
packages/sdk/src/agent/application/resolve-execution-profile-registry.ts
packages/sdk/src/composition/strategy-resolution-port.ts
packages/sdk/test/fixtures/item-07/execution-profile-registry.v1.json
packages/sdk/test/item-07/p0/execution-profile-registry.test.ts
packages/sdk/test/governance/strategy-resolution-port.test.ts
```

fixture `FX-ITEM-07-013`。禁止占用 `FX-ITEM-07-005`。不得改 015-B / 009-G 产品。

## 5. Contract

### CTR-ITEM-07-018

**Surface：** `resolveExecutionProfileRegistryV1` + `StrategyResolutionPortV1` + `createStrategyResolutionPortV1`。无 public export。

**输入 / 输出：** 009-F + Port + run identity → 009-G fragment。

**稳定错误：** `EXECUTION_PROFILE_INVALID`、`POLICY_ESCALATION_DENIED`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-07-013`；scripted Port；adapter 用 015-B。不要冻 009 整页。

**版本：** `1`。createRuntime 接线 / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

`execution-profile-registry.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-013",contractVersion:1,cases:[...]}`。至少：Port 给出合法 refinement locator → 写出 ref；extra-key；Port `refinementAvailable=false`。组合：`refinement=off` 不调 Port；composition adapter + 015-B 真 receipt；Application 源码不含 `composition/`；009-G 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/execution-profile-registry.test.ts packages/sdk/test/item-07/p0/execution-profile-receipt-bind.test.ts packages/sdk/test/governance/strategy-resolution-port.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 createRuntime 接线 / 把 07-009 / 03-012 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。07-009 整页保持 blocked。
