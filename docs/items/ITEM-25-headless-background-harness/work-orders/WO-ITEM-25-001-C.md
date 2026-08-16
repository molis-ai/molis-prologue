# WO-ITEM-25-001-C DST nonexistent-local-time policy domain（skip|next_valid，无 tzdb / TickId）

> 本页是 ACT-ITEM-25-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-25-019、以及 CTR-ITEM-25-010 的 DST nonexistent 两字面。不得从 001 整页 reducer、001-A/B、005 cron/tzdb/TickId 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-25` / `ACT-ITEM-25-001` 切片 `25-001-C` / `CTR-ITEM-25-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 覆盖 | 纯 Domain `classifyDstNonexistentLocalTimePolicyV1`：闭集 `{ dstNonexistentLocalTimePolicy }`。**不覆盖** repeated policy、cron、tzdb、TickId |
| 已完成前置 | `WO-ITEM-25-001-A` / `001-B` `done/accepted`。本刀不调用它们 |
| 直接后继 | 001 整页仍 blocked。不得把 25-001 / 25-005 / 10-002 / 08-004 / 12-005 标 ready |
| 迁移分类 | `全新实现` DST nonexistent policy 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` DST nonexistent local time policy = `skip \| next_valid` | **closed**（本页收窄到 `SCHEDULE_INVALID`） |
| `02` 001-A missed-run / 001-B repeated | **out of scope** |
| `03` 5-field cron / tzdb / TickId hash | **out of scope** |
| `04` 25-001 / 25-005 / 10-002 / 08-004 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；001-B 回归 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001 / 005 整页仍 `incomplete/blocked`。

**已完成。** 不得实现 cron / tzdb / TickId。不得把 001 / 005 / 10-002 / 08-004 整页标 ready。未知字面一律 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`。

## 1. 功能与目标

给 DST nonexistent local time 一条同步 Domain 分类：closed `{ dstNonexistentLocalTimePolicy }` → 冻结字面量或稳定错误。不读 timezone，不算 TickId，不读 Date。

合同已写死：

- `dstNonexistentLocalTimePolicy ∈ skip | next_valid`
- 本切片把未知字面钉到已有码 `SCHEDULE_INVALID`，不发明 `SCHEDULE_POLICY_INVALID`

extra-key / 缺字段 / 未知字面 / 禁止键 `missedRunPolicy` / `dstRepeatedLocalTimePolicy` / `maxRuns` / `cron` / `timezone` / `tickId` / `fingerprint` / `callback` / `execute` / `grant` / `tzdb` → `SCHEDULE_INVALID`。

成功 `{ status:"ok", value:{ dstNonexistentLocalTimePolicy } }`，递归 freeze。

### 1.1 非目标

001-A missed-run；001-B repeated；cron 5-field；tzdb；TickId hash；Job 状态机；public facade。

## 2. 必要背景与系统边界

CTR-ITEM-25-010 已写死 DST nonexistent 两字面。tzdb 与 TickId 仍归 001/005 整页。本刀只分类字面量。

## 3. 架构位置与调用链

```text
classifyDstNonexistentLocalTimePolicyV1({ dstNonexistentLocalTimePolicy })
→ decode 闭集
→ skip | next_valid
→ frozen { dstNonexistentLocalTimePolicy } 或 SCHEDULE_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import missed-run-policy / dst-repeated-policy。

### 3.1 只读 accepted source

CTR-ITEM-25-003 / 010。禁止发明 `SCHEDULE_POLICY_INVALID`。禁止占用 `FX-ITEM-25-001`～`012`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-25-headless-background-harness/contract.md
docs/items/ITEM-25-headless-background-harness/behavior.md
docs/items/ITEM-25-headless-background-harness/README.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001.md
docs/items/ITEM-25-headless-background-harness/work-orders/WO-ITEM-25-001-C.md
packages/sdk/src/headless/domain/dst-nonexistent-policy.ts
packages/sdk/test/item-25/fixtures/dst-nonexistent-policy.v1.json
packages/sdk/test/item-25/p0/dst-nonexistent-policy.test.ts
```

禁止改 001 / 005 整页页首为 ready；禁止改 08/10/12/13 产品文件；禁止改 001-A / 001-B 产品文件。

root 闭集：`dstNonexistentLocalTimePolicy`。

## 5. Contract

### CTR-ITEM-25-019

**Surface：** `packages/sdk/src/headless/domain/dst-nonexistent-policy.ts#classifyDstNonexistentLocalTimePolicyV1`。无 public export。

**输入 / 输出：** closed `{ dstNonexistentLocalTimePolicy }` → frozen `{ dstNonexistentLocalTimePolicy }` 或 `{ status:"error", code }`。

**稳定错误：** `SCHEDULE_INVALID`。本切片不发 `SCHEDULE_DUPLICATE_TICK`。

**Mock / 消费方：** focused `FX-ITEM-25-013`。后继 001 reducer / 005 scheduler。Memory ≠ Host。

**版本：** `1`。把 cron / tzdb / TickId / 001 整页放进本切片，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock、tzdb。无 `Date`。

## 7. 验收

`dst-nonexistent-policy.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-25-013",contractVersion:1,cases:[...]}`。至少：`skip` 合法、`next_valid` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-25/p0/dst-nonexistent-policy.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-25/p0/dst-repeated-policy.test.ts
git diff --check -- packages/sdk/src/headless/domain/dst-nonexistent-policy.ts packages/sdk/test/item-25/fixtures/dst-nonexistent-policy.v1.json packages/sdk/test/item-25/p0/dst-nonexistent-policy.test.ts
```

DoD：仅本切片；cron/tzdb/TickId=0；001 / 005 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 cron tokenizer / tzdb / TickId hash，或把 25-001 / 25-005 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001 / 005 页首。
