# WO-ITEM-24-009-A 只读 secret-scan 分类

> 唯一开工入口。公共事实以 Contract CTR-ITEM-24-010 本刀修订与 BEH-ITEM-24-009 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-009` 第一刀（classify only） |
| Design anchor / revision | `secret-scan-classify-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | CTR-ITEM-24-010 本刀；BEH-009 的「无原文」子集 |
| 前置 | 001-A / 004-A `done/accepted` |
| 迁移分类 | `借鉴` 004-A 闭集 canary；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；001-A/004-A 回归 12/12；主 Session scoped self-review Blocker/P1=`0/0`。无 Port / ITEM-13。009 整页仍 `incomplete/blocked`。

**已完成。** 不得把 `WO-ITEM-24-009` 整页标 ready。不得把 08-004 / 10-002 / 12-005 / 13-004 / 27-008 / 27-009 标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 001-A / 004-A | **closed** |
| `02` ITEM-13 commit / ResultResource / Port | **out of scope** |
| `03` warn override / Approval Grant | **out of scope** |
| `04` Contract 本刀修订 | **closed**（本轮写入） |

## 1. 功能与目标

给 pending 正文一份纯 Domain 分类：`allow | block | unavailable`，finding 只有 class / pathClass / 偏移，**永不含匹配原文**。

用户结果：普通句子 `allow`；PEM / `AKIA…` / `sk-…` `block`；超 65536 UTF-8 字节 `unavailable`。JSON 序列化结果里找不到 canary 原文。

### 1.1 非目标

`SecretScannerPort`；ResultResource；ITEM-13 写闸；warn / override；fingerprint / expiry；Host journal；改 `schemas.ts` / 004-A；把 009 整页标 ready。

## 2. 必要背景与系统边界

004-A 已在投影 payload 上 redact canary。009 是**写前扫描**：同一闭集高置信 canary，但输出是决策，不是 redact。002-A 明确没冻 SecretScanner Port。13-004 仍 blocked。本刀只冻 classify。

N/A：12-005、27-008。禁止 import `/session/`、`/host/`、`/item-13/`、`fs`、`Date`。

## 3. 架构位置与调用链

```text
classifySecretScanV1({ content })
→ closed-read
→ 超预算 → unavailable
→ 闭集 canary → findings（无原文）
→ 有 finding → block，否则 allow
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-009.md
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-009-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/observability/domain/secret-scan.ts
packages/sdk/test/item-24/secret-scan.test.ts
packages/sdk/test/item-24/fixtures/secret-scan-v1.json
```

禁止改 `schemas.ts`、004-A、ports、ITEM-13、`host/**`、`public/**`、009 整页页首状态。

`classifySecretScanV1` 纯函数，I/O=0。控制顺序见 CTR-ITEM-24-010 本刀。

## 5. Contract

### CTR-ITEM-24-010

**Surface：** `classifySecretScanV1`。无 Port、无 public export。

**输入 / 输出：** 闭集恰好 `content:string`。成功 `{schemaVersion:1,rulesetId:"secret-scan-ruleset.v1",decision,findings}`。finding 闭集 `class,pathClass,start,end`。`class` ∈ `credential|private_key|token`。`pathClass` 字面 `"body"`。`start/end` 为 UTF-16 偏移。`warn` 本刀不产出。

**稳定错误：** extra/非 string → `{status:"error",code:"OBS_EVENT_INVALID"}`。超 65536 UTF-8 字节 → ok `decision="unavailable"`，`findings=[]`。

**Mock / 消费方：** 本 Item focused test。后继 009-B / ITEM-13 只读本分类，不在本刀接入。

**版本：** `1`。把原文写进 finding、或本刀产出 `warn` 为 breaking。

## 6. 行为与边界

适用 BEH-009「无 secret 原文」。N/A：ITEM-13 write count、OS sandbox、崩溃恢复（无 I/O）。安全：fixture 只用合成 canary；测试断言输出 JSON 不含 canary 原文。

## 7. 验收

`FX-ITEM-24-007` 六行全过。001-A/004-A 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/secret-scan.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/core-schema.test.ts packages/sdk/test/item-24/redaction.test.ts
git diff --check -- packages/sdk/src/observability/domain/secret-scan.ts packages/sdk/test/item-24/secret-scan.test.ts packages/sdk/test/item-24/fixtures/secret-scan-v1.json
```

DoD：六行绿；block 行输出无原文；009 整页仍 `incomplete/blocked`；review Blocker/P1=0。

## 8. 失败与恢复

若必须写 Port、ITEM-13、override，或把 009 整页标 ready，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，009 整页仍 blocked。
2. 写 `secret-scan.ts` + fixture/test。
3. 跑 §7。
