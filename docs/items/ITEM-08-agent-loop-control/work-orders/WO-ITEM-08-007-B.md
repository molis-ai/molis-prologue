# WO-ITEM-08-007-B Agent subscribe-window domain（limit/bufferSize 1..1000，无 subscribe / cursor）

> 本页是 ACT-ITEM-08-007 的 **007-B** 唯一开工入口。实现者只读本页、CTR-ITEM-08-014、以及 `AgentEventSubscriptionInput` 的 `limit` / `bufferSize` `1..1000`。不得从 007 整页 subscribe、ITEM-04 cursor、007-A projector 或 004 loop 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-007` 切片 `08-007-B` / `CTR-ITEM-08-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | 纯 Domain `validateAgentSubscribeWindowV1`：闭集 `{ limit, bufferSize }`。**不覆盖** subscribe、cursor、sequence、runRef |
| 已完成前置 | `WO-ITEM-08-007-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 007 整页仍 blocked。不得把 08-007 / 08-004 / 10-002 / 12-005 / 13-004 标 ready |
| 迁移分类 | `全新实现` subscribe window 校验；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `limit` / `bufferSize` `1..1000` | **closed**（本页收窄到 `EVENT_INPUT_INVALID`） |
| `02` subscribe / cursor / sequence / journal | **out of scope** |
| `03` 007-A projector / 004 loop | **out of scope** |
| `04` 08-007 / 08-004 / 10-002 / 12-005 / 13-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；007-A 回归 9/9；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 004 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 subscribe / cursor / sequence。不得把 007 / 004 / 10-002 整页标 ready。decode / 越界 / `-0` / `0` 一律 `EVENT_INPUT_INVALID`，不发明 `SUBSCRIBE_INPUT_INVALID`，不发 `SUBSCRIPTION_OVERFLOW`。字面 `1000`，不用下划线。

## 1. 功能与目标

给 Agent event subscribe 一条同步 Domain 校验：closed `{ limit, bufferSize }` → 冻结整数或稳定错误。不读 Host，不写 journal，不读 Date。

合同已写死：`limit` / `bufferSize` 均为整数 `1..1000`。本页把越界/decode 钉到已有码 `EVENT_INPUT_INVALID`，不发明 `SUBSCRIBE_INPUT_INVALID`，不发 `SUBSCRIPTION_OVERFLOW`。

- 两字段都必须是整数、finite、非 `-0`
- 合法区间各为 `1..1000`
- extra-key / 缺字段 / 非 number / 非整数 / `-0` / 越界 / 禁止键 `runRef` / `afterCursor` / `signal` / `cursor` / `sequence` / `pending` / `fingerprint` / `callback` / `execute` / `grant` → `EVENT_INPUT_INVALID`

成功 `{ status:"ok", value:{ limit, bufferSize } }`，递归 freeze。

### 1.1 非目标

subscribe I/O；cursor / sequence；007-A projector；004 loop；public facade。

## 2. 必要背景与系统边界

`AgentEventSubscriptionInput` 已写死 `limit` / `bufferSize` `1..1000`。`EVENT_INPUT_INVALID` 已由 007-A 使用。`SUBSCRIPTION_OVERFLOW` 是运行时队列码，本刀不得占用。subscribe / cursor 仍归 007 整页。

ITEM-08 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-08/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
validateAgentSubscribeWindowV1({ limit, bufferSize })
→ decode 闭集
→ 1..1000 / 1..1000
→ frozen { limit, bufferSize } 或 EVENT_INPUT_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import event.ts / ITEM-04。

### 3.1 只读 accepted source

CTR-ITEM-08-012 / `AgentEventSubscriptionInput`。禁止发明 `SUBSCRIBE_INPUT_INVALID`。禁止占用 `FX-ITEM-08-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/contract.md
docs/items/ITEM-08-agent-loop-control/behavior.md
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-007-B.md
packages/sdk/src/agent/domain/subscribe-window.ts
packages/sdk/test/fixtures/item-08/subscribe-window.v1.json
packages/sdk/test/item-08/p0/subscribe-window.test.ts
```

禁止改 007 / 004 整页页首为 ready；禁止改 10/12/13 产品文件；禁止改 007-A 产品文件。

root 闭集：`limit`、`bufferSize`。

## 5. Contract

### CTR-ITEM-08-014

**Surface：** `packages/sdk/src/agent/domain/subscribe-window.ts#validateAgentSubscribeWindowV1`。无 public export。

**输入 / 输出：** closed `{ limit, bufferSize }` → frozen `{ limit, bufferSize }` 或 `{ status:"error", code }`。

**稳定错误：** `EVENT_INPUT_INVALID`。本切片不发 `SUBSCRIPTION_OVERFLOW`。

**Mock / 消费方：** focused `FX-ITEM-08-014`。后继 007 subscribe。Memory ≠ Host。

**版本：** `1`。把 subscribe / cursor / 007 整页放进本切片，或把 08-007 / 08-004 / 10-002 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。`-0` 因 JSON 无法表达，放 focused test。

## 7. 验收

`subscribe-window.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-014",contractVersion:1,cases:[...]}`。至少：`limit=1,bufferSize=1` 合法、`limit=1000,bufferSize=1000` 合法、`limit=1001` 非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/subscribe-window.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-event.test.ts
git diff --check -- packages/sdk/src/agent/domain/subscribe-window.ts packages/sdk/test/fixtures/item-08/subscribe-window.v1.json packages/sdk/test/item-08/p0/subscribe-window.test.ts
```

DoD：仅本切片；subscribe/cursor=0；007 / 004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 subscribe I/O / cursor / sequence，或把 08-007 / 08-004 / 10-002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 007 页首。
