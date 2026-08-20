# WO-ITEM-17-001-COMMIT Subagent result commit 信封 Domain（无 persist / 无 tag / 无 fingerprint 公式）

> 本页是 ACT-ITEM-17-001 的 **001-COMMIT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-032、公共类型 `SubagentResultCommit` 的三 leftover 键、已验收 [`001-RESULT`](./WO-ITEM-17-001-RESULT.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ childRef, expectedRevision, envelope }` → **必须抽出** nested `envelope` 调用 RESULT。**不是** RESULT 再包一层 outcome。**不是** 独立 `{ envelope }` wrap。**不是** 两键 `{ childRef, envelope }`。**不是** leftover 钉 envelopeFingerprint identity。**不是** persist。**不是** 发明 kind/codec/tag。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`025`。字母名是 **`COMMIT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-COMMIT` / `CTR-ITEM-17-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + RESULT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentResultCommitCoreV1`。**不覆盖** persist / tag / envelopeFingerprint digest / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-RESULT` `done/accepted`。本刀必须调用 RESULT。不得把 `childRef` / `expectedRevision` 喂给 RESULT。**禁止**调用 001-F / SPAWN / CHAR / LINK / BUDGET |
| 直接后继 | leftover Subagent handle 核心信封已由 [`WO-ITEM-17-001-HANDLE`](./WO-ITEM-17-001-HANDLE.md) 领取。leftover envelopeFingerprint digest 公式 / persist / evidenceRefs 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` 001-RESULT + ExactRef leftover + 正整数 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ childRef, expectedRevision, envelope }` + nested RESULT leftover | **closed**（本刀 leftover 钉） |
| `02` envelopeFingerprint digest 公式 | **out of scope** |
| `03` persist / kind / codec / fingerprint tag / journal | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **result commit 信封 Domain** 半边。不把 001 标 ready。fingerprint / persist 仍开。禁止独立 `{ envelope }` wrap。禁止两键 `{ childRef, envelope }`。禁止整包喂 RESULT。禁止发明 `SUBAGENT_COMMIT_INVALID`。禁止调用 001-F / SPAWN / CHAR。禁止 leftover 钉 envelopeFingerprint identity。禁止钉 `childRef.id === envelope.childRef.id`。

RESULT 已收口四键，FORBIDDEN 含 `evidenceRefs` / `usage`。公共类型另有 `envelopeFingerprint` 因公式未钉保持 extra。本刀独立可观察：RESULT 合法四键作为根对本刀非法。本刀合法三键对 RESULT 非法。001-F 合法 `{ outcome }` 对本刀非法。

## 1. 功能与目标

给 parent result commit 一条同步 Domain：closed `{ childRef, expectedRevision, envelope }` → 抽出 nested envelope 调 RESULT，leftover 钉 ExactRef 与正整数，冻结三键或稳定错误。不 persist，不算 digest，不读 Date。

### 1.1 leftover 钉

根闭集恰好三键：`childRef`、`expectedRevision`、`envelope`。

优先级：根信封 → 抽出 nested `envelope` → leftover 钉 `childRef` ExactRef → leftover 钉 `expectedRevision` 正整数。

- **必须**调用 `validateSubagentResultEnvelopeCoreV1`。只传根 `envelope`。RESULT 错误原样返回。**禁止**把 `childRef` / `expectedRevision` 喂给 RESULT
- **禁止**把同一根对象整包喂给 RESULT
- **禁止**独立闭集 `{ envelope }`（RESULT wrap 过薄）。**禁止**独立闭集 `{ childRef, envelope }`（过薄两键）
- **禁止**调用 `classifySubagentResultOutcomeV1`（走 RESULT，不内联 001-F）
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `childRef.revision` 或 `envelope.childRef.revision`
- extra-key including `envelopeFingerprint` / `summary` / `evidenceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal` → `SUBAGENT_ASSIGNMENT_INVALID`
- RESULT 合法四键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法三键对 RESULT 非法（RESULT extra `expectedRevision`；且根不是 RESULT 四键）
- 不发明 `SUBAGENT_COMMIT_INVALID` / `SUBAGENT_RESULT_INVALID` / `SUBAGENT_CHARACTER_INVALID`
- **禁止** leftover 钉 envelopeFingerprint identity、evidenceRefs 数组长度、UsageSummary 键、persist tag
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ childRef, expectedRevision, envelope } }`，其中 `envelope` 为 RESULT frozen 四键。成功值不得含 `envelopeFingerprint` / `usage`。

### 1.2 非目标

persist；tag；envelopeFingerprint digest；独立 `{ envelope }`；整包喂 RESULT；抽出 001-F；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SubagentResultCommit` 三 leftover 键。`envelopeFingerprint` extra。RESULT FORBIDDEN 含 `evidenceRefs`。架构 `classifyPath` 只认 `subagent/domain/`。不 import 001-F / SPAWN / CHAR 产品。

## 3. 架构位置与调用链

```text
validateSubagentResultCommitCoreV1({ childRef, expectedRevision, envelope })
→ 根三键
→ extract envelope
→ validateSubagentResultEnvelopeCoreV1
→ ExactRef subagent-run
→ expectedRevision 1..2147483647 非 -0
→ freeze 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentResultCommit` 三 leftover 键；001-RESULT；ExactRef leftover；正整数 leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_COMMIT_INVALID`。禁止占用 `FX-ITEM-17-001`～`025`。禁止调用 001-F / SPAWN / CHAR / LINK / BUDGET 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RESULT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-COMMIT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/result-commit.ts
packages/sdk/test/fixtures/item-17/result-commit.v1.json
packages/sdk/test/item-17/p0/result-commit.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`025`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-20 文档或 `skill/domain` 产品。

禁止键：`envelopeFingerprint` / `summary` / `evidenceRefs` / `usage` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `store` / `journal`。

## 5. Contract

### CTR-ITEM-17-032

**Surface：** `packages/sdk/src/subagent/domain/result-commit.ts#validateSubagentResultCommitCoreV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ childRef, expectedRevision, envelope }`。`envelope` 为 RESULT frozen 四键。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 RESULT 原样码。本切片不发 `SUBAGENT_COMMIT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-026`。001-RESULT 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 envelopeFingerprint identity / 独立 `{ envelope }` / 两键 `{ childRef, envelope }` / 整包喂 RESULT / 抽出 001-F / 调用 SPAWN/CHAR / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`result-commit.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-026",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `childRef.kind="subagent-run"` + `expectedRevision=1` + RESULT 四键 envelope `outcome="completed"` → `ok` |
| `extra-fingerprint` | 根含 `envelopeFingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-usage` | nested envelope 含 `usage` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-child` | 无 `childRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-envelope` | 无 `envelope` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `zero-revision` | `expectedRevision=0` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `validateSubagentResultEnvelopeCoreV1`。源码不得含 `classifySubagentResultOutcomeV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateParentLinkV1` / `SUBAGENT_COMMIT_INVALID` / `SUBAGENT_RESULT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-RESULT 回归仍绿。RESULT 合法四键作为根对本刀非法。本刀合法三键对 RESULT 非法。`expectedRevision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/result-commit.test.ts packages/sdk/test/item-17/p0/result-envelope.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/result-commit.ts packages/sdk/test/item-17/p0/result-commit.test.ts
git diff --check -- packages/sdk/src/subagent/domain/result-commit.ts packages/sdk/test/fixtures/item-17/result-commit.v1.json packages/sdk/test/item-17/p0/result-commit.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 RESULT；抽出 nested envelope，不整包喂；不 persist / digest / Date；不发明 `SUBAGENT_COMMIT_INVALID`；不解 fingerprint 公式；不调用 001-F / SPAWN / CHAR
- [x] legal-min 合法；extra fingerprint/usage/root；missing-child / missing-envelope / wrong-kind / zero-revision 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 RESULT / 001-F / SPAWN / CHAR 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / leftover 钉 envelopeFingerprint identity / 独立 `{ envelope }` / 整包喂 RESULT / 抽出 001-F / 调用 SPAWN 或 CHAR / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
