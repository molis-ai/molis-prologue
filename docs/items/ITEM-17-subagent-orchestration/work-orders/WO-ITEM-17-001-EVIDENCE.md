# WO-ITEM-17-001-EVIDENCE Subagent result envelope evidenceRefs 信封 Domain（抽出 RESULT / 无 unique / 无 resourceRefs）

> 本页是 ACT-ITEM-17-001 的 **001-EVIDENCE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-052、公共类型 `SubagentResultEnvelope` 的 RESULT 四键 + `evidenceRefs`、已验收 [`001-RESULT`](./WO-ITEM-17-001-RESULT.md)、19-001-REFS dense ExactRef 数组 leftover 纪律。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }` → **必须抽出** RESULT 四键。**不是** RESULT 再包一层 outcome。**不是** leftover 钉 `resourceRefs`。**不是** leftover 钉 unique。**不是** leftover 钉 `summary`。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / A～G / WAIT 产品函数体。不得占用 `FX-ITEM-17-001`～`045`。字母名是 **`EVIDENCE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-EVIDENCE` / `CTR-ITEM-17-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + RESULT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentResultEnvelopeEvidenceV1`。**不覆盖** resourceRefs / summary / usage / persist / unique / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-RESULT` `done/accepted`。本刀必须调用 RESULT。不得把 `evidenceRefs` 喂给 RESULT。**禁止**调用 COMMIT / 001-F / WAIT / SPAWN / CHAR / kernel `validateExactRef` |
| 直接后继 | leftover resourceRefs 已由 [`WO-ITEM-17-001-RESOURCES`](./WO-ITEM-17-001-RESOURCES.md) `done/accepted` 领取。leftover summary 字节界 / usage / persist 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` RESULT + dense ExactRef 数组 leftover（19-REFS 纪律）；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 RESULT 四键 + `evidenceRefs` leftover | **closed**（本刀 leftover 钉） |
| `02` resourceRefs 数组 / summary 字节界 / usage / persist | **out of scope** |
| `03` unique / 独立 `{ evidenceRefs }` wrap / COMMIT wrap | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **result envelope evidenceRefs 信封 Domain** 半边。不把 001 标 ready。resourceRefs / summary / usage / persist 仍开。禁止独立 `{ evidenceRefs }` wrap。禁止发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID`。禁止 leftover 钉 unique。禁止 leftover 钉 `resourceRefs` 与 `evidenceRefs` 双必填。禁止缺 `evidenceRefs` 退回 RESULT。禁止把 RESULT 整包喂（RESULT FORBIDDEN 含 `evidenceRefs`）。禁止调用 kernel `validateExactRef`。

RESULT 已收口四键，把 `evidenceRefs` 当 extra。公共类型写必填 `evidenceRefs: readonly ExactRef<"evidence">[]`。合同「resource/evidence refs 各≤64」。本刀 leftover 钉该数组为新信封必填键，dense `0..64` ExactRef `"evidence"`（空数组合法）。合同未写 unique，**不得发明 unique**。本刀独立可观察：RESULT 合法四键对本刀非法。本刀合法五键对 RESULT 非法。缺 `evidenceRefs` 不得退回 RESULT。001-F 合法 `{ outcome }` 对本刀非法。COMMIT 合法三键对本刀非法。

## 1. 功能与目标

给 Subagent result envelope 一条同步 Domain：closed 五键 → 抽出 RESULT 四键，leftover 钉 `evidenceRefs` dense `0..64` ExactRef `"evidence"`，冻结 RESULT 成功值 + 数组或稳定错误。不 persist，不算 digest，不解 Date，不 uniqueness，不钉 resourceRefs。

### 1.1 leftover 钉

根闭集恰好五键：`schemaVersion`、`childRef`、`assignmentRef`、`outcome`、`evidenceRefs`。

优先级：根信封 → 抽出 RESULT 四键 → leftover 钉 `evidenceRefs`。

- **必须**调用 `validateSubagentResultEnvelopeCoreV1`。只传 RESULT 四键 `{ schemaVersion, childRef, assignmentRef, outcome }`。RESULT / 001-F 错误原样返回。**禁止**把 `evidenceRefs` 放进喂给 RESULT 的对象
- **禁止**把同一根对象整包喂给 RESULT
- **禁止**独立闭集 `{ evidenceRefs }`。**禁止**独立 RESULT 四键 wrap（RESULT 已验收）
- **禁止**调用 `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateWaitInputTargetsV1` / `prepareSubagentSpawnV1` / `validateExactRef` / `sha256Digest`
- `evidenceRefs` leftover 钉 dense 数组 `0..64`，每项 ExactRef `"evidence"` 三键 `{ kind, id, revision }`：`kind==="evidence"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 数组必须 `Array.isArray` 且 `Object.getPrototypeOf === Array.prototype`。own keys 恰好下标 `0..length-1` + `length`。下标必须是 dense 数据描述符且 `enumerable===true`。超长 `65` 非法
- 空数组合法。`64` 合法。重复 `id` **合法**（不发明 unique）
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`。跟 RESULT 同一套 in-domain ExactRef，**不**调用 kernel `validateExactRef`
- extra-key including `summary` / `structuredResultRef` / `resourceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`，子 Domain=0
- RESULT 合法四键缺 `evidenceRefs` → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`（RESULT 会接受）
- 本刀合法五键对 RESULT 非法（RESULT extra `evidenceRefs`）
- 001-F 合法 `{ outcome }` 出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- COMMIT 合法三键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESULT 错误原样
- **禁止** leftover 钉 persist / Date / digest / unique / resourceRefs / summary / usage
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `memory/domain` / `character/domain` / `hooks/domain` / `skill/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs } }`，其中前四键为 RESULT frozen 成功值，`evidenceRefs` leftover frozen。成功值不得含 `resourceRefs` / `usage` / `summary`。

### 1.2 非目标

resourceRefs 数组；summary 8 KiB；usage / UsageSummary；persist；unique；独立 `{ evidenceRefs }` wrap；抽出 COMMIT / 001-F；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `evidenceRefs: readonly ExactRef<"evidence">[]`。RESULT FORBIDDEN 含 `evidenceRefs`。合同「resource/evidence refs 各≤64」。架构 `classifyPath` 只认 `subagent/domain/`。路径 `WO-ITEM-17-001-EVIDENCE`。

## 3. 架构位置与调用链

```text
validateSubagentResultEnvelopeEvidenceV1({ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs })
→ 根五键
→ extract RESULT 四键
→ validateSubagentResultEnvelopeCoreV1
→ evidenceRefs dense 0..64 ExactRef "evidence"
→ freeze RESULT value + evidenceRefs
   或 SUBAGENT_ASSIGNMENT_INVALID / RESULT 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentResultEnvelope.evidenceRefs`；RESULT；19-REFS dense ExactRef 数组纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_EVIDENCE_INVALID`。禁止占用 `FX-ITEM-17-001`～`045`。禁止调用 COMMIT / 001-F / WAIT / SPAWN / kernel `validateExactRef`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RESULT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-EVIDENCE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/result-envelope-evidence.ts
packages/sdk/test/fixtures/item-17/result-envelope-evidence.v1.json
packages/sdk/test/item-17/p0/result-envelope-evidence.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / WAIT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`045`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-19 TAGS 产品或文档。

禁止键：`summary` / `structuredResultRef` / `resourceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-052

**Surface：** `packages/sdk/src/subagent/domain/result-envelope-evidence.ts#validateSubagentResultEnvelopeEvidenceV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`。前四键为 RESULT frozen 成功值。`evidenceRefs` leftover dense `0..64` ExactRef `"evidence"`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESULT 错误原样。

**Mock / 消费方：** focused `FX-ITEM-17-046`。RESULT 回归。不要冻 001 整页。

**版本：** `1`。unique / persist / leftover 钉 digest / leftover 钉 resourceRefs / 独立 `{ evidenceRefs }` / 整包喂 RESULT / 缺 evidenceRefs 退回 RESULT / 抽出 COMMIT/001-F / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 Date。

## 7. 验收

`result-envelope-evidence.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-046",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | RESULT 四键 + `evidenceRefs=[]` → `ok` |
| `extra-usage` | 根含 `usage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-resource` | 根含 `resourceRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-evidence` | 无 `evidenceRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-outcome` | 无 `outcome` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `too-many` | `evidenceRefs` 长度 65 → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-outcome` | `outcome="later"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentResultEnvelopeCoreV1`。源码不得含 `validateSubagentResultCommitCoreV1` / `classifySubagentResultOutcomeV1` / `validateWaitInputTargetsV1` / `validateExactRef` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `memory/domain` / `agent/domain`。RESULT 回归仍绿。RESULT 合法四键对本刀非法。本刀合法五键对 RESULT 非法。001-F 合法 `{ outcome }` 对本刀非法。`schemaVersion="1"` 另证非法。`64` 另证合法。重复 `id` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/result-envelope-evidence.test.ts packages/sdk/test/item-17/p0/result-envelope.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/result-envelope-evidence.ts packages/sdk/test/item-17/p0/result-envelope-evidence.test.ts
git diff --check -- packages/sdk/src/subagent/domain/result-envelope-evidence.ts packages/sdk/test/fixtures/item-17/result-envelope-evidence.v1.json packages/sdk/test/item-17/p0/result-envelope-evidence.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RESULT；抽出四键，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID`；缺 evidenceRefs 不得退回 RESULT；不调用 COMMIT / 001-F / WAIT / SPAWN / kernel `validateExactRef`；不发明 unique；不钉 resourceRefs
- [x] legal-min 合法；extra usage/resource/root；missing-evidence / missing-outcome / too-many / unknown-outcome 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 RESULT / COMMIT / WAIT / 001-F 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 leftover 钉 unique / leftover 钉 resourceRefs / leftover 钉 digest / 缺 evidenceRefs 退回 RESULT / 抽出 COMMIT 或 001-F / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
