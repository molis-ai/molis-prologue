# WO-ITEM-17-001-SUMMARY Subagent result envelope summary 信封 Domain（抽出 RESOURCES / identity 0..8192 / 无 usage）

> 本页是 ACT-ITEM-17-001 的 **001-SUMMARY** 唯一开工入口。实现者只读本页、CTR-ITEM-17-054、公共类型 `SubagentResultEnvelope` 的 RESOURCES 六键 + `summary`、已验收 [`001-RESOURCES`](./WO-ITEM-17-001-RESOURCES.md)、10-005-TIME / 16-001-TIME / 18-001-STAMP / 19-001-STAMP identity leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }` → **必须抽出** RESOURCES 六键。**不是** RESOURCES 再包一层 resourceRefs。**不是** leftover 钉 `usage`。**不是** leftover 钉 `structuredResultRef`。**不是** redaction。**不是** Date 解析器。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / EVIDENCE / RESOURCES / A～G / WAIT 产品函数体。不得占用 `FX-ITEM-17-001`～`047`。字母名是 **`SUMMARY`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-SUMMARY` / `CTR-ITEM-17-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + RESOURCES 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentResultEnvelopeSummaryV1`。**不覆盖** usage / redaction / persist / structuredResultRef / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-RESOURCES` `done/accepted`。本刀必须调用 RESOURCES。不得把 `summary` 喂给 RESOURCES。**禁止**调用 EVIDENCE / RESULT / COMMIT / 001-F / WAIT / SPAWN / CHAR / kernel `validateExactRef` |
| 直接后继 | leftover structuredResultRef 已由 [`WO-ITEM-17-001-STRUCT`](./WO-ITEM-17-001-STRUCT.md) `done/accepted` 领取。leftover usage / persist 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 标 ready |
| 迁移分类 | `适配复用` RESOURCES + identity leftover（10-TIME / 16-TIME 时间串纪律，界改为合同 8 KiB）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 七键 RESOURCES 六键 + `summary` leftover | **closed**（本刀 leftover 钉 identity `0..8192`） |
| `02` usage / UsageSummary / redaction / persist | **out of scope** |
| `03` 独立 `{ summary }` wrap / leftover 钉 structuredResultRef / EVIDENCE wrap | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **result envelope summary 信封 Domain** 半边。不把 001 标 ready。usage / redaction / persist 仍开。禁止独立 `{ summary }` wrap。禁止发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID`。禁止 leftover 钉 `usage`。禁止 leftover 钉 digest。禁止缺 `summary` 退回 RESOURCES。禁止把 RESOURCES 整包喂（RESOURCES FORBIDDEN 含 `summary`）。禁止调用 kernel `validateExactRef`。禁止抽出 EVIDENCE / RESULT。禁止 `new Date`。禁止实现 redaction。

RESOURCES 已收口六键，把 `summary` 当 extra。公共类型写可选 `summary?: string`。合同「summary UTF-8 ≤8 KiB」。本刀 leftover 钉该字段为新信封必填键（optional-as-required），identity UTF-8 `0..8192` 无 NUL / unpaired surrogate（空串合法）。不解 Date / ISO。不做 redaction。usage 属 ITEM-03，**不得 leftover 钉**。本刀独立可观察：RESOURCES 合法六键对本刀非法。本刀合法七键对 RESOURCES 非法。缺 `summary` 不得退回 RESOURCES。EVIDENCE 合法五键对本刀非法。

## 1. 功能与目标

给 Subagent result envelope 一条同步 Domain：closed 七键 → 抽出 RESOURCES 六键，leftover 钉 `summary` identity UTF-8 `0..8192`，冻结 RESOURCES 成功值 + `summary` 或稳定错误。不 persist，不算 digest，不解 Date，不做 redaction，不钉 usage。

### 1.1 leftover 钉

根闭集恰好七键：`schemaVersion`、`childRef`、`assignmentRef`、`outcome`、`evidenceRefs`、`resourceRefs`、`summary`。

优先级：根信封 → 抽出 RESOURCES 六键 → leftover 钉 `summary` identity。

- **必须**调用 `validateSubagentResultEnvelopeResourcesV1`。只传 RESOURCES 六键。RESOURCES / EVIDENCE / RESULT 错误原样返回。**禁止**把 `summary` 放进喂给 RESOURCES 的对象
- **禁止**把同一根对象整包喂给 RESOURCES
- **禁止**独立闭集 `{ summary }`。**禁止**独立 RESOURCES 六键 wrap（RESOURCES 已验收）
- **禁止**调用 `validateSubagentResultEnvelopeEvidenceV1` / `validateSubagentResultEnvelopeCoreV1` / `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateWaitInputTargetsV1` / `validateExactRef` / `sha256Digest`
- `summary` leftover 钉 identity：string，UTF-8 `0..8192`，无 NUL，无 unpaired surrogate。空串合法。`8192` 合法。`8193` 非法。**不**解析 Date / ISO。测试可用 `""` 与 `"summary.1"`
- extra-key including `structuredResultRef` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`，子 Domain=0
- RESOURCES 合法六键缺 `summary` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（RESOURCES 会接受）
- 本刀合法七键对 RESOURCES 非法（RESOURCES extra `summary`）
- EVIDENCE 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESOURCES 错误原样
- **禁止** leftover 钉 persist / Date / digest / usage / redaction / structuredResultRef
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `character/domain` / `hooks/domain` / `skill/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary } }`，其中前六键为 RESOURCES frozen 成功值，`summary` leftover identity。成功值不得含 `usage` / `structuredResultRef`。

### 1.2 非目标

usage / UsageSummary；redaction；persist；structuredResultRef；独立 `{ summary }` wrap；抽出 EVIDENCE / RESULT / COMMIT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `summary?: string`。RESOURCES FORBIDDEN 含 `summary`。合同「summary UTF-8 ≤8 KiB」。架构 `classifyPath` 只认 `subagent/domain/`。路径 `WO-ITEM-17-001-SUMMARY`。8 KiB 字面是 `8192`，不得下划线。

## 3. 架构位置与调用链

```text
validateSubagentResultEnvelopeSummaryV1({ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary })
→ 根七键
→ extract RESOURCES 六键
→ validateSubagentResultEnvelopeResourcesV1
→ summary identity UTF-8 0..8192
→ freeze RESOURCES value + summary
   或 SUBAGENT_ASSIGNMENT_INVALID / RESOURCES 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentResultEnvelope.summary`；RESOURCES；10-TIME identity leftover 纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_SUMMARY_INVALID`。禁止占用 `FX-ITEM-17-001`～`047`。禁止调用 EVIDENCE / RESULT / COMMIT / 001-F / WAIT / SPAWN / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RESOURCES.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SUMMARY.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/result-envelope-summary.ts
packages/sdk/test/fixtures/item-17/result-envelope-summary.v1.json
packages/sdk/test/item-17/p0/result-envelope-summary.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / EVIDENCE / RESOURCES / WAIT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`047`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 BODY 产品或文档。

禁止键：`structuredResultRef` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-054

**Surface：** `packages/sdk/src/subagent/domain/result-envelope-summary.ts#validateSubagentResultEnvelopeSummaryV1`。无 public export。

**输入 / 输出：** closed 七键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`。前六键为 RESOURCES frozen 成功值。`summary` leftover identity UTF-8 `0..8192`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESOURCES 错误原样。

**Mock / 消费方：** focused `FX-ITEM-17-048`。RESOURCES 回归。不要冻 001 整页。

**版本：** `1`。usage / persist / leftover 钉 digest / leftover 钉 redaction / 独立 `{ summary }` / 整包喂 RESOURCES / 缺 summary 退回 RESOURCES / 抽出 EVIDENCE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。不做 redaction。

## 7. 验收

`result-envelope-summary.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-048",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RESOURCES 六键 + `summary=""` → `ok` |
| `extra-usage` | 根含 `usage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-structured` | 根含 `structuredResultRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-summary` | 无 `summary` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-resource` | 无 `resourceRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `nul-summary` | `summary` 含 NUL → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-outcome` | `outcome="later"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentResultEnvelopeResourcesV1`。源码不得含 `validateSubagentResultEnvelopeEvidenceV1` / `validateSubagentResultEnvelopeCoreV1` / `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateExactRef` / `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。RESOURCES 回归仍绿。RESOURCES 合法六键对本刀非法。本刀合法七键对 RESOURCES 非法。EVIDENCE 合法五键对本刀非法。`schemaVersion="1"` 另证非法。`8192` 另证合法。`8193` 另证非法。不解 Date。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/result-envelope-summary.test.ts packages/sdk/test/item-17/p0/result-envelope-resources.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/result-envelope-summary.ts packages/sdk/test/item-17/p0/result-envelope-summary.test.ts
git diff --check -- packages/sdk/src/subagent/domain/result-envelope-summary.ts packages/sdk/test/fixtures/item-17/result-envelope-summary.v1.json packages/sdk/test/item-17/p0/result-envelope-summary.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RESOURCES；抽出六键，不整包喂；不 persist / digest / Date / redaction；不发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID`；缺 summary 不得退回 RESOURCES；不调用 EVIDENCE / RESULT / COMMIT / 001-F / WAIT / kernel `validateExactRef`；不钉 usage
- [x] legal-min 合法；extra usage/structured/root；missing-summary / missing-resource / nul-summary / unknown-outcome 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 RESOURCES / EVIDENCE / RESULT / COMMIT 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 usage / leftover 钉 redaction / leftover 钉 digest / 缺 summary 退回 RESOURCES / 抽出 EVIDENCE / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
