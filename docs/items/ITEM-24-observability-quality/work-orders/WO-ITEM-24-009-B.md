# WO-ITEM-24-009-B Memory secret-scan receipt

> 唯一开工入口。公共事实以 Contract CTR-ITEM-24-010.2 / CTR-ITEM-24-013 与 BEH-009 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-009` 第二刀（drift-safe receipt） |
| Design anchor / revision | `secret-scan-receipt-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | CTR-010.2 / CTR-013 子集；BEH-009 |
| 前置 | 009-A `done/accepted` |
| 迁移分类 | `借鉴` 009-A classify + kernel `sha256Digest`；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；009-A 回归 8/8；主 Session scoped self-review Blocker/P1=`0/0`。无 ITEM-13 / Port / Date。009 整页仍 `incomplete/blocked`。

**已完成。** 不得把 009 整页标 ready。不得实现 ITEM-13 写闸。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 009-A | **closed** |
| `02` ITEM-13 / 10 Grant / Host journal | **out of scope** |
| `03` SecretScannerPort | **out of scope**（002-C） |
| `04` Contract 本刀修订 | **closed**（本轮写入） |

## 1. 功能与目标

在 classify 之后签发不可变 Memory receipt：三 fingerprint、`ref`、`expiresAt`、有界 finding。同 pending/target/ruleset 得到同一 `ref`；content 漂移必须重扫。

### 1.1 非目标

ITEM-13 mutation / Host write=0 证明；Grant 查找；Port；`Date`；改 FX-007；009 整页 ready。

## 2. 必要背景与系统边界

009-A 只有 decision。CTR-013 receipt 还没有 owner。pending 用 `content` 字符串 + `targetId`，禁止 ResultResource / `/session/`。N/A：12-005、27-008。

## 3. 架构位置与调用链

```text
issueSecretScanDecisionV1({content,targetId,nowMs})
→ classifySecretScanV1
→ sha256Digest 三元组
→ frozen receipt
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-009-B.md
packages/sdk/src/observability/domain/secret-scan.ts
packages/sdk/test/item-24/secret-scan-drift.test.ts
packages/sdk/test/item-24/fixtures/secret-scan-drift-v1.json
```

禁止改 001-A～008 产品文件、ITEM-13、`host/**`、`public/**`、009 整页页首。

控制顺序逐字 CTR-ITEM-24-010.2。`issueSecretScanDecisionV1` 与 classify 同文件。

## 5. Contract

### CTR-ITEM-24-013

**Surface：** `issueSecretScanDecisionV1`。无 public export。无 Port。

**输入 / 输出：** 闭集 `content,targetId,nowMs`。成功 receipt：`ref`（kind `secret-scan-decision`）、`targetRef`、`contentFingerprint`、`targetFingerprint`、`rulesetRef`、`rulesetFingerprint`、`decision`、`findingSummary`、`expiresAt`。无 `overrideApprovalRef`。

**稳定错误：** extra / 非 string / `nowMs` 非整数 → `OBS_EVENT_INVALID`。classify invalid 原样返回。超预算 → receipt `unavailable`。

**Mock / 消费方：** 本 Item focused test。后继 002-C / 13-004。Memory ≠ Host 证据。

**版本：** `1`。改 fingerprint 公式、复用漂移旧 receipt、把 warn 当 allow 为 breaking。

## 6. 行为与边界

适用 BEH-009 无原文。N/A：ITEM-13 write count、OS sandbox。禁止 `Date`。TTL 固定 60000ms。

## 7. 验收

`FX-ITEM-24-008` 五行全过。009-A 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/secret-scan-drift.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/secret-scan.test.ts
git diff --check -- packages/sdk/src/observability/domain/secret-scan.ts packages/sdk/test/item-24/secret-scan-drift.test.ts packages/sdk/test/item-24/fixtures/secret-scan-drift-v1.json
```

DoD：五行绿；同输入同 ref；content 漂移 ref 变；PEM 输出无原文；009 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 ITEM-13、Grant 查找、或把 009 整页标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，无其他 writer 占 `secret-scan.ts`。
2. 加 `issueSecretScanDecisionV1` + FX-008。
3. 跑 §7。
