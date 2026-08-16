# WO-ITEM-03-014-A Availability Domain 五态映射

> 本页是 ACT-ITEM-03-014 的 **014-A** 唯一开工入口。实现者只读本页、CTR-ITEM-03-018、以及 014 第 4.1 / 4.4 节。不得从 014 整页、008 probe、006 inspect 或 Clock 补猜 I/O。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-014` 切片 `03-014-A` / `CTR-ITEM-03-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 014 §4.4 十五行 total mapping。**不覆盖** probe source、Admin inspect、Clock、public list |
| 已完成前置 | `WO-ITEM-03-001`～`009`、`010-A`、`013-A` `done/accepted` |
| 直接后继 | 014 整页仍 blocked（008 read-only probe、006 inspect、Clock）。不得把 014 / 008 / 禁标页标 ready |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 014 §4.4 映射表 | **closed**（本页收口） |
| `02` 008 `ModelReadinessProbeSourceV1` | **out of scope** |
| `03` 006 attachment inspect | **out of scope** |
| `04` Clock / public facade | **out of scope** |

**最终验收：`ACCEPT`。** focused 19/19；010-A/013-A 回归 24/24；allowlist tsc 0；scoped architecture 0 finding。主 Session scoped self-review Blocker/P1=`0/0`。014 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 probe / Clock / public list。不得把 014 整页标 ready。`ready` 只表示 configuration。

## 1. 功能与目标

交付纯 Domain `classifyModelAvailabilityV1`：把一条 closed `ModelReadinessOutcomeV1` 映射成 `{ state, reasonCode }`。`ready` 只表示本地 configuration，不声称网络/Policy/secret。

### 1.1 非目标

`createModelAvailabilityService`；008 probe；006 inspect；Clock；public `runtime.models`；持久化 cache。

## 2. 必要背景与系统边界

014 整页仍被无副作用 probe / attachment inspect 挡住。映射表已是 total function，不必等那些 producer。

## 3. 架构位置与调用链

```text
classifyModelAvailabilityV1({ outcome })
→ { state, reasonCode }
```

无 I/O。

### 3.1 只读 accepted source

kernel identity 仅 type。outcome 闭集见 014 §4.2。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-014.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-014-A.md
packages/sdk/src/model/domain/availability.ts
packages/sdk/test/fixtures/item-03/availability-classify-v1.json
packages/sdk/test/item-03/availability-classify.test.ts
```

禁止改 008/007 产品文件、014 整页页首。

映射逐字 014 §4.4。未知 outcome / extra key / 非闭集 → `MODEL_INPUT_INVALID`。不发明第十六个 outcome。

## 5. Contract

### CTR-ITEM-03-018

**Surface：** `classifyModelAvailabilityV1`。无 public export。无 Port。

**输入 / 输出：** closed `{ outcome }` → frozen `{ state, reasonCode }`。

**稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused test。后继 014 service。无 Host 声称。

**版本：** schema `1` / `FX-ITEM-03-010` Domain 行。把 probe / 014 整页标 ready，均须 review。

## 6. 行为与边界

`ready` ≠ 网络可达。N/A：Clock、Store、secret。无 `Date`。

## 7. 验收

`availability-classify-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-010",contractVersion:1,cases:[...]}`。十五个 outcome 各一行 + `unknown-outcome` / `extra-key` 负向。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/availability-classify.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/availability.ts packages/sdk/test/item-03/availability-classify.test.ts
git diff --check -- packages/sdk/src/model/domain/availability.ts packages/sdk/test/fixtures/item-03/availability-classify-v1.json packages/sdk/test/item-03/availability-classify.test.ts
```

DoD：仅 Domain；probe/Clock/Admin=0；014 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

无 durable 状态。需要 probe 或把 014 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 014 整页页首。
