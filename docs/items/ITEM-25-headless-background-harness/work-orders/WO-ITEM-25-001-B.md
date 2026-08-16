# WO-ITEM-25-001-B DST repeated-local-time policy domain（first|second|both，无 tzdb / TickId）

> 本页是 ACT-ITEM-25-001 的 **001-B** 唯一开工入口。实现者只读本页、CTR-ITEM-25-018、以及 CTR-ITEM-25-010 的 DST repeated 三字面。不得从 001 整页 reducer、001-A maxRuns、005 cron/tzdb/TickId 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-25` / `ACT-ITEM-25-001` 切片 `25-001-B` / `CTR-ITEM-25-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 覆盖 | 纯 Domain `classifyDstRepeatedLocalTimePolicyV1`：闭集 `{ dstRepeatedLocalTimePolicy }`。**不覆盖** nonexistent policy、cron、tzdb、TickId |
| 已完成前置 | `WO-ITEM-25-001-A` `done/accepted`。本刀不调用它 |
| 直接后继 | 001 整页仍 blocked。不得把 25-001 / 25-005 / 10-002 / 08-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` DST repeated policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` DST repeated local time policy = `first \| second \| both` | **closed**（本页收窄到 `SCHEDULE_INVALID`） |
| `02` DST nonexistent `skip \| next_valid` | **out of scope** |
| `03` 5-field cron / tzdb / TickId hash | **out of scope** |
| `04` 25-001 / 25-005 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；001-A 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 / 005 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 nonexistent / cron / tzdb / TickId。不得把 001 / 005 / 10-002 / 08-004 整页标 ready。未知字面一律 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`。

## 1. 功能与目标

给 DST repeated local time 一条同步 Domain 分类：closed `{ dstRepeatedLocalTimePolicy }` → 冻结字面量或稳定错误。不读 timezone，不算 TickId，不读 Date。

合同已写死：

- `dstRepeatedLocalTimePolicy ∈ first | second | both`
- 本切片把未知字面钉到已有码 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `missedRunPolicy` / `maxRuns` / `cron` / `timezone` / `tickId` / `fingerprint` / `callback` / `execute` / `grant` / `tzdb` / `dstNonexistentLocalTimePolicy` → `SCHEDULE_INVALID`。

成功 `{ status:"ok", value:{ dstRepeatedLocalTimePolicy } }`，递归 freeze。

### 1.1 非目标

DST nonexistent；001-A missed-run / maxRuns；cron 5-field；tzdb；TickId hash；Job 状态机；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-25-010 已写死 DST repeated 三字面。tzdb 与 TickId 仍归 001/005 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyDstRepeatedLocalTimePolicyV1({ dstRepeatedLocalTimePolicy })
→ decode 闭集
→ first | second | both
→ frozen { dstRepeatedLocalTimePolicy } 或 SCHEDULE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import missed-run-policy / ITEM-14 schedule。

### 3.1 只读 accepted source

CTR-ITEM-25-003 / 010。禁止发明 `SCHEDULE_POLICY_INVALID`。禁止占用 `FX-ITEM-25-001`～`011`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-25-headless-background-harness/contract.md
docs/items/ITEM-25-headless-background-harness/behavior.md
docs/items/ITEM-25-headless-background-harness/README.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001-B.md
packages/sdk/src/headless/domain/dst-repeated-policy.ts
packages/sdk/test/item-25/fixtures/dst-repeated-policy.v1.json
packages/sdk/test/item-25/p0/dst-repeated-policy.test.ts
```

禁止改 001 / 005 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A 产品文件。

root 闭集：`dstRepeatedLocalTimePolicy`。

## 5. Contract

### CTR-ITEM-25-018

**Surface：** `packages/sdk/src/headless/domain/dst-repeated-policy.ts#classifyDstRepeatedLocalTimePolicyV1`。无 public export。

**输入 / 输出：** closed `{ dstRepeatedLocalTimePolicy }` → frozen `{ dstRepeatedLocalTimePolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `SCHEDULE_INVALID`。本切片不发 `SCHEDULE_DUPLICATE_TICK`。

**Mock / 消费方：** focused `FX-ITEM-25-012`。后继 001 reducer / 005 scheduler。Memory ≠ Host。

**版本：** `1`。把 nonexistent / cron / tzdb / TickId / 001 整页放进本切片，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、tzdb。无 `Date`。

## 7. 验收

`dst-repeated-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-25-012",contractVersion:1,cases:[...]}`。至少：`first` 合法、`second` 合法、`both` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-25/p0/dst-repeated-policy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-25/p0/missed-run-policy.test.ts
git diff --check -- packages/sdk/src/headless/domain/dst-repeated-policy.ts packages/sdk/test/item-25/fixtures/dst-repeated-policy.v1.json packages/sdk/test/item-25/p0/dst-repeated-policy.test.ts
```

DoD：仅本切片；nonexistent/cron/tzdb/TickId=0；001 / 005 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 nonexistent policy / cron tokenizer / tzdb / TickId hash，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 005 页首。
