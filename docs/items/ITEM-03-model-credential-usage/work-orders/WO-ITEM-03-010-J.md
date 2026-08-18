# WO-ITEM-03-010-J existing-attempt official execute-intent compile

> 本页是 ACT-ITEM-03-010 的 **010-J** 唯一开工入口。实现者只读本页、CTR-ITEM-03-034、已验收 010-I / 010-D / 012-A / 008-ATTEST。这是一份可独立观察的 Domain 切片：existing-attempt 上只编译 execute-intent 闭集，输入必须是 ATTEST 已冻的 digest + `profile` 七键，**Provider effect 恒 0**，不得调用 `execute()`。不得调 Host / 发网，不得 persist，不得发明 digest，不得把 origin / path 放进 JS，不得把 010 / 012 / 05-008 / 04-011 整页标 ready。字母故意跳过 `010-H`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-010` 切片 `03-010-J` / `CTR-ITEM-03-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compilePreparedAttemptExecuteIntentV1`。**不覆盖** Host execute、三态、010 整页 |
| 已完成前置 | `WO-ITEM-03-010-I` / `010-D` / `012-A` / `WO-ITEM-05-008-ATTEST` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-ADMIT`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ADMIT.md) 与 [`WO-ITEM-05-008-APPLY`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-APPLY.md) 已 `done`。下一主链路 [`WO-ITEM-03-010-K`](./WO-ITEM-03-010-K.md) 已冻 `ready/ready`。010 / 012 / 008 / 04-011 整页仍 blocked。不得把它们标 ready。不要冻 Host execute / 012-G / 004-AO / 004-AP / 010-H |
| 迁移分类 | `适配复用` 010-D existing-attempt + 012-A phase + ATTEST 官方写入形；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-I / 010-D / 012-A / 008-ATTEST | **closed** |
| `02` Host execute / 三态 / origin | **out of scope** |
| `03` 010 / 012 / 008 整页 | **out of scope** |

本页关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 **execute-intent 编译半边**。transport / sink / 三态仍开。

## 1. 功能与目标

ATTEST 已经冻死官方写入形。010 第一次在 existing-attempt 缝上承认 `phase=execute`，且只吃这套字面：

- extra-key / `origin` / `path` / `url` / `authorization` / `profileRef` / `execute` / `dispatch` / `fetch` / `Date` / `prepareOrReplay`：`MODEL_INPUT_INVALID`
- 缺 digest 或 profile、digest 非 `sha256:`、`profile.phase≠prepare`、routeKey/auth 不在 P0 闭集：`MODEL_INPUT_INVALID`
- 合法：`disposition=existing_attempt`，新 Operation/Attempt=0，`phase=execute`，`providerEffect=0`，digest 与七键原样回到输出
- 输出无 `profileRef`、无 origin/path、无新 digest
- 010-I=0，Host=0，不 persist，不返回三态
- 不 import `function/**` / `session/application` / `adapters/` / `host/`

`profile.phase=prepare` 是 durable 官方写入；`intent.phase=execute` 是两阶段 Port 的下一阶段。两套 phase 不许混写。

### 1.1 非目标

Host execute / 三态；004-AO；改 010-D / 012-A / 010-I / ATTEST 产品文件；010 整页；008 注入本页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。纯 Domain，无 factory，无 `Date`。测试喂 ATTEST project 同形字面量，不调 ATTEST 产品。

## 3. 架构位置与调用链

```text
compilePreparedAttemptExecuteIntentV1({
  schemaVersion: 1,
  requestBodyDigest,
  profile: {
    phase: "prepare",
    routeKey,
    method: "POST",
    authScheme,
    headerName: "content-type",
    headerValue: "application/json",
    providerEffect: 0
  }
})
→ {
    schemaVersion: 1,
    disposition: "existing_attempt",
    newOperationCount: 0,
    newAttemptCount: 0,
    phase: "execute",
    providerEffect: 0,
    requestBodyDigest,
    profile
  }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/prepared-attempt-execute-intent.ts
packages/sdk/test/item-03/prepared-attempt-execute-intent.test.ts
```

禁止改 010-D / 012-A / 010-I / ATTEST / BELAY / PEEK 产品文件。数字字面不得下划线。

输入两键 `{schemaVersion,requestBodyDigest,profile}` 加上 profile 七键。禁止再收 `profileRef`。

## 5. Contract

### CTR-ITEM-03-034

**Surface：** `packages/sdk/src/model/domain/prepared-attempt-execute-intent.ts#compilePreparedAttemptExecuteIntentV1`。无 public export。

**输入 / 输出：** digest + profile 七键 → existing-attempt execute-intent；digest 与七键原样透传。

**稳定错误：** `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused 测试。后继 [`WO-ITEM-05-008-ADMIT`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ADMIT.md) 已 `done`。不要冻 Host execute / 004-AO。

**版本：** `1`。execute 三态 / origin 进入 JS / persist `profileRef` / 010 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `execute()`。

## 7. 验收

合法闭集交出 `phase=execute` 且 digest/七键原样。extra-key 失败。010-I / 010-D / 012-A / ATTEST 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/prepared-attempt-execute-intent.test.ts packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts packages/sdk/test/item-03/prepared-attempt-model-call.test.ts packages/sdk/test/item-03/dispatch-prepare-intent.test.ts packages/sdk/test/item-05/run-product-function-prepared-attempt-attest.test.ts
node scripts/check-architecture.mjs --verify-only
```

禁止改 010-I / ATTEST 产品文件。

## 8. 失败与恢复

非法输入不编造 intent。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。010 / 012 / 008 整页保持 blocked。
