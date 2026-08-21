# WO-ITEM-17-001-STRUCT Subagent result envelope structuredResultRef 信封 Domain（抽出 SUMMARY / ExactRef result-resource / 无 usage）

> 本页是 ACT-ITEM-17-001 的 **001-STRUCT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-055、公共类型 `SubagentResultEnvelope` 的 SUMMARY 七键 + `structuredResultRef`、已验收 [`001-SUMMARY`](./WO-ITEM-17-001-SUMMARY.md)、17-001-CHAR / 18-001-PROMPT ExactRef leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }` → **必须抽出** SUMMARY 七键。**不是** SUMMARY 再包一层 summary。**不是** leftover 钉 `usage`。**不是** leftover 钉 redaction。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 / 18-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / EVIDENCE / RESOURCES / SUMMARY / A～G / WAIT 产品函数体。不得占用 `FX-ITEM-17-001`～`048`。字母名是 **`STRUCT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-STRUCT` / `CTR-ITEM-17-055` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + SUMMARY 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentResultEnvelopeStructuredV1`。**不覆盖** usage / redaction / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-SUMMARY` `done/accepted`。本刀必须调用 SUMMARY。不得把 `structuredResultRef` 喂给 SUMMARY。**禁止**调用 RESOURCES / EVIDENCE / RESULT / COMMIT / 001-F / WAIT / SPAWN / CHAR / kernel `validateExactRef` |
| 直接后继 | leftover usage / persist 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 / 18-001 标 ready |
| 迁移分类 | `适配复用` SUMMARY + ExactRef leftover（17-CHAR / 18-PROMPT 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 八键 SUMMARY 七键 + `structuredResultRef` leftover | **closed**（本刀 leftover 钉 ExactRef `"result-resource"`） |
| `02` usage / UsageSummary / redaction / persist | **out of scope** |
| `03` 独立 `{ structuredResultRef }` wrap / leftover 钉 usage / RESOURCES wrap | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 / 18-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **result envelope structuredResultRef 信封 Domain** 半边。不把 001 标 ready。usage / persist 仍开。禁止独立 `{ structuredResultRef }` wrap。禁止发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID`。禁止 leftover 钉 `usage`。禁止 leftover 钉 digest。禁止缺 `structuredResultRef` 退回 SUMMARY。禁止把 SUMMARY 整包喂（SUMMARY FORBIDDEN 含 `structuredResultRef`）。禁止调用 kernel `validateExactRef`。禁止抽出 RESOURCES / EVIDENCE / RESULT。禁止 `new Date`。禁止实现 redaction。

SUMMARY 已收口七键，把 `structuredResultRef` 当 extra。公共类型写可选 `structuredResultRef?: ExactRef<"result-resource">`。本刀 leftover 钉该 ExactRef 为新信封必填键（optional-as-required）。usage 属 ITEM-03，**不得 leftover 钉**。本刀独立可观察：SUMMARY 合法七键对本刀非法。本刀合法八键对 SUMMARY 非法。缺 `structuredResultRef` 不得退回 SUMMARY。RESOURCES 合法六键对本刀非法。

## 1. 功能与目标

给 Subagent result envelope 一条同步 Domain：closed 八键 → 抽出 SUMMARY 七键，leftover 钉 `structuredResultRef` ExactRef `"result-resource"`，冻结 SUMMARY 成功值 + `structuredResultRef` 或稳定错误。不 persist，不算 digest，不解 Date，不钉 usage。

### 1.1 leftover 钉

根闭集恰好八键：`schemaVersion`、`childRef`、`assignmentRef`、`outcome`、`evidenceRefs`、`resourceRefs`、`summary`、`structuredResultRef`。

优先级：根信封 → 抽出 SUMMARY 七键 → leftover 钉 `structuredResultRef`。

- **必须**调用 `validateSubagentResultEnvelopeSummaryV1`。只传 SUMMARY 七键。SUMMARY / RESOURCES 错误原样返回。**禁止**把 `structuredResultRef` 放进喂给 SUMMARY 的对象
- **禁止**把同一根对象整包喂给 SUMMARY
- **禁止**独立闭集 `{ structuredResultRef }`。**禁止**独立 SUMMARY 七键 wrap（SUMMARY 已验收）
- **禁止**调用 `validateSubagentResultEnvelopeResourcesV1` / `validateSubagentResultEnvelopeEvidenceV1` / `validateSubagentResultEnvelopeCoreV1` / `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateExactRef` / `sha256Digest`
- `structuredResultRef` leftover 钉 ExactRef `"result-resource"` 三键 `{ kind, id, revision }`：`kind==="result-resource"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RESOURCES 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`，子 Domain=0
- SUMMARY 合法七键缺 `structuredResultRef` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（SUMMARY 会接受）
- 本刀合法八键对 SUMMARY 非法（SUMMARY extra `structuredResultRef`）
- RESOURCES 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。SUMMARY 错误原样
- **禁止** leftover 钉 persist / Date / digest / usage / redaction
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `character/domain` / `hooks/domain` / `skill/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef } }`，其中前七键为 SUMMARY frozen 成功值，`structuredResultRef` leftover frozen。成功值不得含 `usage`。

### 1.2 非目标

usage / UsageSummary；redaction；persist；独立 `{ structuredResultRef }` wrap；抽出 RESOURCES / EVIDENCE / RESULT / COMMIT；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `structuredResultRef?: ExactRef<"result-resource">`。SUMMARY FORBIDDEN 含 `structuredResultRef`。架构 `classifyPath` 只认 `subagent/domain/`。路径 `WO-ITEM-17-001-STRUCT`。

## 3. 架构位置与调用链

```text
validateSubagentResultEnvelopeStructuredV1({ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef })
→ 根八键
→ extract SUMMARY 七键
→ validateSubagentResultEnvelopeSummaryV1
→ structuredResultRef ExactRef "result-resource"
→ freeze SUMMARY value + structuredResultRef
   或 SUBAGENT_ASSIGNMENT_INVALID / SUMMARY 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentResultEnvelope.structuredResultRef`；SUMMARY；17-CHAR / 18-PROMPT ExactRef leftover 纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_STRUCT_INVALID`。禁止占用 `FX-ITEM-17-001`～`048`。禁止调用 RESOURCES / EVIDENCE / RESULT / COMMIT / 001-F / WAIT / SPAWN / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SUMMARY.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-STRUCT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/result-envelope-structured.ts
packages/sdk/test/fixtures/item-17/result-envelope-structured.v1.json
packages/sdk/test/item-17/p0/result-envelope-structured.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / EVIDENCE / RESOURCES / SUMMARY / WAIT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`048`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 / 18-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-18 PROMPT 产品或文档。

禁止键：`usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-055

**Surface：** `packages/sdk/src/subagent/domain/result-envelope-structured.ts#validateSubagentResultEnvelopeStructuredV1`。无 public export。

**输入 / 输出：** closed 八键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }`。前七键为 SUMMARY frozen 成功值。`structuredResultRef` leftover ExactRef `"result-resource"`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。SUMMARY 错误原样。

**Mock / 消费方：** focused `FX-ITEM-17-049`。SUMMARY 回归。不要冻 001 整页。

**版本：** `1`。usage / persist / leftover 钉 digest / leftover 钉 redaction / 独立 `{ structuredResultRef }` / 整包喂 SUMMARY / 缺 structuredResultRef 退回 SUMMARY / 抽出 RESOURCES / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。不做 redaction。

## 7. 验收

`result-envelope-structured.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-049",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | SUMMARY 七键 + `structuredResultRef={kind:"result-resource",id:"rr.1",revision:1}` → `ok` |
| `extra-usage` | 根含 `usage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-structured` | 无 `structuredResultRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-summary` | 无 `summary` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `structuredResultRef.kind="evidence"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-outcome` | `outcome="later"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentResultEnvelopeSummaryV1`。源码不得含 `validateSubagentResultEnvelopeResourcesV1` / `validateSubagentResultEnvelopeEvidenceV1` / `validateSubagentResultEnvelopeCoreV1` / `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateExactRef` / `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。SUMMARY 回归仍绿。SUMMARY 合法七键对本刀非法。本刀合法八键对 SUMMARY 非法。RESOURCES 合法六键对本刀非法。`schemaVersion="1"` 另证非法。不得冻 001 整页。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/result-envelope-structured.test.ts packages/sdk/test/item-17/p0/result-envelope-summary.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/result-envelope-structured.ts packages/sdk/test/item-17/p0/result-envelope-structured.test.ts
git diff --check -- packages/sdk/src/subagent/domain/result-envelope-structured.ts packages/sdk/test/fixtures/item-17/result-envelope-structured.v1.json packages/sdk/test/item-17/p0/result-envelope-structured.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 SUMMARY；抽出七键，不整包喂；不 persist / digest / Date / redaction；不发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID`；缺 structuredResultRef 不得退回 SUMMARY；不调用 RESOURCES / EVIDENCE / RESULT / COMMIT / 001-F / WAIT / kernel `validateExactRef`；不钉 usage
- [x] legal-min 合法；extra usage/hash/root；missing-structured / missing-summary / wrong-kind / unknown-outcome 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 SUMMARY / RESOURCES / EVIDENCE / RESULT / COMMIT 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 19-001 / 18-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 usage / leftover 钉 redaction / leftover 钉 digest / 缺 structuredResultRef 退回 SUMMARY / 抽出 RESOURCES / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
