# WO-ITEM-03-010-I existing-attempt official profile projection

> 本页是 ACT-ITEM-03-010 的 **010-I** 唯一开工入口。实现者只读本页、CTR-ITEM-03-033、已验收 010-G / 012-H / 008-FUSE。这是一份可独立观察的切片：existing-attempt 上先走整把 010-G，再走外层 012-H，交出 `intent + request + requestBodyDigest + profileRef + profile` 七键，**Provider effect 恒 0**，`execute` 仍不可达。不得调 Host / 发网，不得返回三态，不得发明 digest，不得把 origin / path 放进 JS，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。字母故意跳过 `010-H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-I` / `CTR-ITEM-03-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createPreparedAttemptIntentProfilePrepare`：010-G → 012-H。**不覆盖** Host execute、三态、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-G` / `WO-ITEM-03-012-H` / `WO-ITEM-05-008-FUSE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-WELD`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md)、[`WO-ITEM-05-008-SEIZE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEIZE.md) 与 [`WO-ITEM-05-008-BELAY`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BELAY.md) 已 `done`。[`WO-ITEM-05-008-ATTEST`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md) 已 `done`。下一主链路 [`WO-ITEM-03-010-J`](./WO-ITEM-03-010-J.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 010-H |
| 迁移分类 | `适配复用` 010-G + 012-H；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-G / 012-H | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 010 / 012 / 008 整页 | **out of scope** |

本页关闭官方 010 Port 的 **012-E 闭集投影半边**：一次 prepare 交出 004-AN 已验收的 `run.profile` 七键。`execute` 三态仍开。

## 1. 功能与目标

010-G 吞掉了 012-H 已编好的七键。008 不得在产品里再拆 010-G+012-H。本页先把七键放到官方 Port 上：

- extra-key / `origin` / `path` / `url` / `authorization` / 新 `operationId`：`MODEL_INPUT_INVALID`，010-G=0，外层 012-H=0
- 合法 openai / anthropic：010-G 五键 + `profile` 七键，`providerEffect=0`，010-G prepare=1，外层 012-H compile=1
- `profile` 必须等于 `{phase:"prepare",routeKey,method:"POST",authScheme,headerName:"content-type",headerValue:"application/json",providerEffect:0}`
- `profile.routeKey` 必须等于输入 `routeKey`
- `profileRef.id` 必须等于 `mnrp:` + 本次 `routeKey`，且与外层 012-H 的 `profileRef.id` 相同
- 010-G 失败（含 compatible）：`MODEL_INPUT_INVALID`，外层 012-H=0
- `execute` 任意输入：`MODEL_INPUT_INVALID`，Host=0
- 不 import `adapters/` / `session/application` / `function/**` / `host/`
- 不发明 digest；`requestBodyDigest` 只来自 010-G

### 1.1 非目标

Host execute / 三态；改 010-G / 012-H / FUSE 产品文件；010 / 012 整页；004-AO；010-H；立刻 persist。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。factory `{intentNetworkPrepare,networkHost}`。`intentNetworkPrepare` 就是整把 010-G；`networkHost` 就是整把 012-H。禁止再拼 010-E。无 `Date`。

## 3. 架构位置与调用链

```text
createPreparedAttemptIntentProfilePrepare({ intentNetworkPrepare, networkHost })
prepare({ 010-G 十键 })
→ intentNetworkPrepare.prepare(同一十键)
→ networkHost.prepare({
     schemaVersion: 1,
     requestBodyDigest,   // 只来自 010-G
     routeKey,
     providerEffect: 0
   })
→ 两把 profileRef.id 必须相等，且等于 "mnrp:" + routeKey
→ { intent, request, requestBodyDigest, profileRef, profile, providerEffect: 0 }

execute(任意)
→ { status: "error", code: "MODEL_INPUT_INVALID" }
```

内层 010-G 自己的 012-H compile 仍计 1；本页外层 012-H compile 另计 1。禁止为省 compile 改 010-G。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-G.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FUSE.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/application/prepared-attempt-intent-profile-prepare.ts
packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts
```

禁止改 010-D～G / 012-A～H / FUSE / SPLICE 产品文件。数字字面不得下划线。不得占用 `010-H`。

factory `{intentNetworkPrepare,networkHost}`。十键输入 = 010-G 十键。

## 5. Contract

### CTR-ITEM-03-033

**Surface：** `packages/sdk/src/model/application/prepared-attempt-intent-profile-prepare.ts#createPreparedAttemptIntentProfilePrepare`。无 public export。

**输入 / 输出：** 十键 → `{intent,request,requestBodyDigest,profileRef,profile,providerEffect:0}`；execute 任意 → `MODEL_INPUT_INVALID`。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / origin 进入 JS / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。`execute` 不可达，不返回三态。

## 7. 验收

合法闭集交出 `profile` 七键 + `profileRef.id` 等于 `mnrp:` + routeKey。extra-key 零 prepare。010-G 失败零外层 compile。010-G / 012-H / FUSE 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts packages/sdk/test/item-03/prepared-attempt-intent-network-prepare.test.ts packages/sdk/test/item-03/model-network-host-prepare.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-fuse.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

010-G 失败不进入外层 012-H。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
