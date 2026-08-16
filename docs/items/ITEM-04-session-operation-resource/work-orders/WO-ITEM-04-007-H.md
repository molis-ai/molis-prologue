# WO-ITEM-04-007-H Prepared-input Store write（preparation fence，无 dispatch）

> 本页是 ACT-ITEM-04-007 的 **007-H** 唯一开工入口。实现者只读本页、CTR-ITEM-04-029、已验收 007-F/007-G 与 `createResultResourceApplicationService`。不得走 `bindDispatchedAttempt`，不得改 `result-resource.ts` Domain 配对，不得从 callContext、05-007 整页或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-H` / `CTR-ITEM-04-029` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `writePreparedInput`：007-G persist 记录经已有 Store begin/append/publish 写成 `preparation_input`。**不覆盖** callContext、recover/read Port、007 整页 |
| 已完成前置 | `WO-ITEM-04-007-F` / `007-G` / `004-F` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 标 ready |
| 迁移分类 | `适配复用` 已有 Store publish + 007-G 记录；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-G persist 记录 | **closed** |
| `02` `create()` 的 `bindDispatchedAttempt` 拒 prepared | **closed as design**（本刀新 write，不复用 dispatch bind） |
| `03` Domain `producedByAttemptRef` 必须配对 `attemptFenceDigest` | **closed as design**（preparation fence digest 写入已有 `attemptFenceDigest` 字段；不是 dispatch fingerprint） |
| `04` 05-007 / 04-011 / 12-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-G 回归 6/6；007 ResultResource 142/142；007-B bind 28/28；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `result-resource.ts`。不 import `function/**`。不把 write 塞进 `ResultResourceApi` 五方法。

## 1. 功能与目标

给 `preparation_input` 一条 Application write：closed 八键 → 一次已有 Store publish，返回 frozen receipt。prepared Attempt 是 input lineage，不是 dispatch proof。

05-007 §3.4 已写死：

- 只接受 canonical JSON bytes，size `1..16777216`
- published：`kind=json`、`mediaType=application/json`、`lineage=[]`、`producedByAttemptRef=prepared attempt`、`retention={kind:"session"}`
- 专用 write 用 preparation context 代替 dispatch fence
- same key / same bytes replay；different bytes 冲突
- Operation 不存正文

用户结果：

- 合法 write 发布 revision-1 resource，receipt 含 resource/session/operation/attempt refs 与 contentDigest
- same idempotency + same command replay 原 receipt，Clock 可 0
- extra-key / 007-G 非法 → `RESOURCE_INVALID`，Store=0
- 缺 `preparedAttemptBindings` 或 bind 失败 → `RESOURCE_UNAVAILABLE` / `RESOURCE_NOT_FOUND`，publish=0
- bind 不得调用 `bindDispatchedAttempt`

### 1.1 非目标

callContext / `signal`；`recoverReceipt` / `read`；05-007-E receiptDigest（ITEM-05 owner）；改 `result-resource.ts`；改 Memory kit 既有 `bindDispatchedAttempt`；011 整页。

## 2. 必要背景与系统边界

现有 `create()` 在有 `producedByAttemptRef` 时调用 `bindDispatchedAttempt`，Memory kit 只接受 `dispatched|receiving`。007-G 要求 produced-by 为 **prepared** Attempt。Domain 又要求 `producedByAttemptRef` 与 `attemptFenceDigest` 同在或同缺。本刀用 **preparation fence digest**（由 bind Port 返回、已是 `sha256:` digest，不发明新算法）填已有 `attemptFenceDigest` 字段。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。写 owner 仍是 `resource-service.ts`。

## 3. 架构位置与调用链

```text
writePreparedInput(closed 八键)
→ compilePreparedInputResourceWriteIntentV1
→ compilePreparedInputResourcePersistRecordV1
→ bindSession(direct-create)
→ preparedAttemptBindings.bindPreparedAttempt  （禁止 bindDispatchedAttempt）
→ 已有 inspectWrite / beginStage / appendChunk / finalizeIndex / publish
→ frozen receipt（无 ITEM-05 receiptDigest）
```

Application 不 import `adapters` / `function/**`。

### 3.1 只读 accepted source

007-F / 007-G；`consumeAndPublish`；`computeResultResourceCommandFingerprint` commandKind=`create`。禁止占用 `FX-ITEM-04-001`～`038`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-H.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/ports/resource-prerequisites.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/fixtures/item-04/prepared-input-write.v1.json
packages/sdk/test/item-04/prepared-input-write.test.ts
```

禁止改 007 / 011 / 12-009 整页页首；禁止改 `result-resource.ts`；禁止改 Memory kit（factory 新 Port **optional**，既有 `createResultResourceApplicationService` 调用点零改动）。

### 4.1 输入

闭集：`sessionRef`、`operationRef`、`attemptRef`、`resourceId`、`sourceHex`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`idempotencyKey`。

禁止键：`callContext`、`dispatchFence`、`body`、`source`、`chunks`、`callback`、`execute`、`ciphertext`、`role`、`mediaType`、`kind`。

### 4.2 新 optional Port

```ts
bindPreparedAttempt({ attemptRef, sessionRef, operationRef })
→ { attemptRef, operationRef, sessionRef, preparationFenceDigest }
```

digest 必须已是 `sha256:`+64 hex（Port 返回已有 durable digest，例如 begin 的 `prepare-attempt` commandFingerprint）。本刀不新写 hash 预像。

factory optional `preparedAttemptBindings`。缺省时既有 create/regenerate 不变；`writePreparedInput` 见缺省 → `RESOURCE_UNAVAILABLE`，`bindDispatchedAttempt`=0。

### 4.3 控制顺序

1. 007-F + 007-G 编译；任一失败 → `RESOURCE_INVALID`，I/O=0。
2. `bindSession({ mode:"direct-create" })`。
3. `bindPreparedAttempt`；返回 refs 必须与输入 exact 相等。
4. 一次 Clock（若 inspect 已是 published 则 Clock 遵循既有 create replay）。
5. 已有 `consumeAndPublish`：`kind=json`、`mediaType=application/json`、`lineage=[]`、`retention={kind:"session"}`、`producedByAttemptRef=prepared`、`attemptFenceDigest=preparationFenceDigest`。`maxBytes=canonicalJsonUtf8Bytes`。
6. 禁止调用 `bindDispatchedAttempt`。

Receipt 闭集：`resourceRef`、`sessionRef`、`operationRef`、`attemptRef`、`role`、`mediaType`、`canonicalJsonUtf8Bytes`、`valueFingerprint`、`contentDigest`。无 `receiptDigest`。

## 5. Contract

### CTR-ITEM-04-029

**Surface：** `packages/sdk/src/session/application/resource-service.ts#createPreparedInputResourceWriter`。不加入 `ResultResourceApi` 五方法。无 public facade export。

**输入 / 输出：** closed 八键 → frozen receipt 或既有 Resource 错误。

**稳定错误：** `RESOURCE_INVALID`、`RESOURCE_UNAVAILABLE`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`；Host/Clock 保持 007。

**Mock / 消费方：** focused `FX-ITEM-04-039`。后继 05-007 write Port。

**版本：** `1`。callContext / 007 整页 / 改 Domain 配对进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host encryption。无 `Date`。same-key replay 不新建 revision。正文不进 Operation。

## 7. 验收

`prepared-input-write.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-039",contractVersion:1,cases:[...]}`。至少：extra-key 非法。live：`7b7d` publish、`producedByAttemptRef` 配对 fence、`bindDispatchedAttempt`=0、same-key replay。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-write.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-persist-record.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource.test.ts
git diff --check -- packages/sdk/src/session/application/resource-service.ts packages/sdk/src/session/ports/resource-prerequisites.ts packages/sdk/test/fixtures/item-04/prepared-input-write.v1.json packages/sdk/test/item-04/prepared-input-write.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；既有 ResultResource 回归；review Blocker/P1=0。

## 8. 失败与恢复

需要改 Domain 配对、走 dispatch bind、import `function/**`、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 optional Port + `writePreparedInput`。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
