# WO-ITEM-25-001-A Missed-run policy domain（skip|run_latest|catch_up_bounded，无 cron / maxRuns）

> 本页是 ACT-ITEM-25-001 的 **001-A** 唯一开工入口。实现者只读本页、CTR-ITEM-25-017、以及 CTR-ITEM-25-010 的 missed-run 三字面。不得从 001 整页 reducer、005 cron/tzdb/TickId 或 oldest-first 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-25` / `ACT-ITEM-25-001` 切片 `25-001-A` / `CTR-ITEM-25-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 覆盖 | 纯 Domain `classifyMissedRunPolicyV1`：闭集 `{ missedRunPolicy }`。**不覆盖** maxRuns、oldest-first、cron、tzdb、TickId、DST |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-25-003 / 010 |
| 直接后继 | 001 整页仍 blocked。不得把 25-001 / 25-005 / 10-002 / 08-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` missed-run policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` missed-run policy = `skip \| run_latest \| catch_up_bounded` | **closed**（本页收窄到 `SCHEDULE_INVALID`） |
| `02` `maxRuns<=24` / oldest-first 选 tick | **out of scope** |
| `03` 5-field cron / tzdb / TickId hash | **out of scope** |
| `04` 25-001 / 25-005 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 / 005 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 maxRuns / oldest-first / cron / tzdb / TickId。不得把 001 / 005 / 10-002 / 08-004 整页标 ready。未知字面一律 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`。`catch_up_bounded` 只是字面，不读 `maxRuns`。

## 1. 功能与目标

给 schedule missed-run 一条同步 Domain 分类：closed `{ missedRunPolicy }` → 冻结字面量或稳定错误。不读 maxRuns，不选 tick，不读 Date。

合同已写死：

- `missedRunPolicy ∈ skip | run_latest | catch_up_bounded`
- 本切片把未知字面钉到已有码 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`
- `catch_up_bounded` 在本刀只是合法字面，不要求 `maxRuns`，也不实现 oldest-first

extra-key / 缺字段 / 未知字面 / 禁止键 `maxRuns` / `cron` / `timezone` / `tickId` / `fingerprint` / `callback` / `execute` / `grant` / `oldestFirst` / `tzdb` → `SCHEDULE_INVALID`。

成功 `{ status:"ok", value:{ missedRunPolicy } }`，递归 freeze。

### 1.1 非目标

maxRuns 上下界；oldest-first；DST `first|second|both` / `skip|next_valid`；cron 5-field；tzdb；TickId hash；Job 状态机；lease/fence；Heartbeat；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-25-010 已写死 missed-run 三字面。`maxRuns<=24` 与 oldest-first 仍归 001/005 整页。本刀只分类字面量，姿势同已验收 `compensate` 不读 `compensationStepId`。

ITEM-25 独占 `packages/sdk/src/headless/**` 与 `packages/sdk/test/item-25/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyMissedRunPolicyV1({ missedRunPolicy })
→ decode 闭集
→ skip | run_latest | catch_up_bounded
→ frozen { missedRunPolicy } 或 SCHEDULE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-14 `tool/domain/schedule`。

### 3.1 只读 accepted source

CTR-ITEM-25-003 / 010。禁止发明 `SCHEDULE_POLICY_INVALID`。禁止占用 `FX-ITEM-25-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-25-headless-background-harness/contract.md
docs/items/ITEM-25-headless-background-harness/behavior.md
docs/items/ITEM-25-headless-background-harness/README.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001-A.md
packages/sdk/src/headless/domain/missed-run-policy.ts
packages/sdk/test/item-25/fixtures/missed-run-policy.v1.json
packages/sdk/test/item-25/p0/missed-run-policy.test.ts
```

禁止改 001 / 005 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 ITEM-14 `tool/domain/schedule.ts`。

root 闭集：`missedRunPolicy`。

## 5. Contract

### CTR-ITEM-25-017

**Surface：** `packages/sdk/src/headless/domain/missed-run-policy.ts#classifyMissedRunPolicyV1`。无 public export。

**输入 / 输出：** closed `{ missedRunPolicy }` → frozen `{ missedRunPolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `SCHEDULE_INVALID`。本切片不发 `SCHEDULE_DUPLICATE_TICK` / `BACKGROUND_DEADLINE_EXCEEDED`。

**Mock / 消费方：** focused `FX-ITEM-25-011`。后继 001 reducer / 005 scheduler。Memory ≠ Host。

**版本：** `1`。把 maxRuns / cron / tzdb / TickId / 001 整页放进本切片，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、cron。无 `Date`。

## 7. 验收

`missed-run-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-25-011",contractVersion:1,cases:[...]}`。至少：`skip` 合法、`run_latest` 合法、`catch_up_bounded` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-25/p0/missed-run-policy.test.ts
git diff --check -- packages/sdk/src/headless/domain/missed-run-policy.ts packages/sdk/test/item-25/fixtures/missed-run-policy.v1.json packages/sdk/test/item-25/p0/missed-run-policy.test.ts
```

DoD：仅本切片；maxRuns/cron/tzdb/TickId=0；001 / 005 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 maxRuns 区间 / oldest-first / cron tokenizer / tzdb / TickId hash，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 005 页首。
