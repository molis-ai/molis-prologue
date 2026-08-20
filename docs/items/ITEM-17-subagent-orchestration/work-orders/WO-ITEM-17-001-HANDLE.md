# WO-ITEM-17-001-HANDLE Subagent handle 核心信封 Domain（无 persist / 无 tag / 无转移表）

> 本页是 ACT-ITEM-17-001 的 **001-HANDLE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-033、公共类型 `SubagentHandle` 五必填键、已验收 ExactRef leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ childRef, childSessionRef, assignmentRef, state, replayed }` → leftover 钉三枚 ExactRef + 九字面 + boolean。**不是** COMMIT 再包一层 envelope。**不是** 独立 `{ childRef }` wrap。**不是** 抽出 COMMIT / RESULT / SPAWN。**不是** classify 微 WO。**不是** persist。**不是** 发明 kind/codec/tag。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`026`。字母名是 **`HANDLE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-HANDLE` / `CTR-ITEM-17-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + COMMIT 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentHandleCoreV1`。**不覆盖** persist / tag / 转移表 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-COMMIT` `done/accepted`。本刀 **禁止** 调用 COMMIT / RESULT / 001-F / SPAWN / CHAR / LINK / BUDGET |
| 直接后继 | leftover Subagent snapshot 核心信封已由 [`WO-ITEM-17-001-SNAP`](./WO-ITEM-17-001-SNAP.md) 领取。leftover spawn persist / envelopeFingerprint digest / evidenceRefs 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 字面 leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ childRef, childSessionRef, assignmentRef, state, replayed }` leftover | **closed**（本刀 leftover 钉） |
| `02` SubagentRunState 转移表 | **out of scope** |
| `03` persist / kind / codec / fingerprint tag | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent handle 核心信封 Domain** 半边。不把 001 标 ready。persist / 转移表仍开。禁止独立 `{ childRef }` wrap。禁止抽出 COMMIT。禁止发明 `SUBAGENT_HANDLE_INVALID`。禁止另建 classify 微 WO。禁止 leftover 钉转移表。

COMMIT 已收口三键。公共类型 `SubagentHandle` 五必填键已写死。本刀独立可观察：COMMIT 合法三键对本刀非法。本刀合法五键对 COMMIT 非法。SPAWN 合法五键对本刀非法。

## 1. 功能与目标

给 Subagent handle 一条同步 Domain：closed 五键 → leftover 钉三枚 ExactRef、九字面与 boolean，冻结五键或稳定错误。不 persist，不算 digest，不跑转移表。

### 1.1 leftover 钉

根闭集恰好五键：`childRef`、`childSessionRef`、`assignmentRef`、`state`、`replayed`。

优先级：根信封 → leftover 钉三枚 ExactRef → leftover 钉 `state` 九字面 → leftover 钉 `replayed` boolean。

- **禁止**调用 `validateSubagentResultCommitCoreV1` / `validateSubagentResultEnvelopeCoreV1` / `classifySubagentResultOutcomeV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateParentLinkV1` / `validateSubagentBudgetV1`
- **禁止**独立闭集 `{ childRef }`（ExactRef wrap 过薄）
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `childSessionRef` leftover 钉 `ExactRef<"session">` 同形
- `assignmentRef` leftover 钉 `ExactRef<"task-assignment">` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `state` leftover 钉九字面 `queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required`。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。**不**另建 classify。**不**跑转移表
- `replayed` leftover 钉 `typeof === "boolean"`（`true` 与 `false` 均合法；拒绝 `1` / `"true"`）
- extra-key including `envelope` / `expectedRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `budget` / `parentLink` → `SUBAGENT_ASSIGNMENT_INVALID`
- COMMIT 合法三键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法五键对 COMMIT 非法
- 不发明 `SUBAGENT_HANDLE_INVALID` / `SUBAGENT_STATE_INVALID` / `SUBAGENT_COMMIT_INVALID`
- **禁止** leftover 钉转移表、persist tag、digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ childRef, childSessionRef, assignmentRef, state, replayed } }`。成功值不得含 `envelope` / `budget`。

### 1.2 非目标

persist；tag；转移表；抽出 COMMIT；独立 `{ childRef }`；classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SubagentHandle` 五必填键。架构 `classifyPath` 只认 `subagent/domain/`。不 import COMMIT / SPAWN 产品。

## 3. 架构位置与调用链

```text
validateSubagentHandleCoreV1({ childRef, childSessionRef, assignmentRef, state, replayed })
→ 根五键
→ ExactRef subagent-run / session / task-assignment
→ state 九字面
→ replayed boolean
→ freeze 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentHandle` 五键；ExactRef leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_HANDLE_INVALID`。禁止占用 `FX-ITEM-17-001`～`026`。禁止调用 COMMIT / RESULT / SPAWN / CHAR / LINK / BUDGET 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-COMMIT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-HANDLE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/handle-core.ts
packages/sdk/test/fixtures/item-17/handle-core.v1.json
packages/sdk/test/item-17/p0/handle-core.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`026`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`envelope` / `expectedRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` / `budget` / `parentLink`。

## 5. Contract

### CTR-ITEM-17-033

**Surface：** `packages/sdk/src/subagent/domain/handle-core.ts#validateSubagentHandleCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ childRef, childSessionRef, assignmentRef, state, replayed }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_HANDLE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-027`。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ childRef }` / 抽出 COMMIT / leftover 钉转移表 / 另建 classify / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`handle-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-027",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `childRef.kind="subagent-run"` + `state="running"` + `replayed=false` → `ok` |
| `extra-envelope` | 根含 `envelope` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-child` | 无 `childRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-state` | 无 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-state` | `state="ready"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateSubagentResultCommitCoreV1` / `validateSubagentResultEnvelopeCoreV1` / `classifySubagentResultOutcomeV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `SUBAGENT_HANDLE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。COMMIT 合法三键对本刀非法。本刀合法五键对 COMMIT 非法。`childRef.revision=-0` 在 focused TS 另证，不进 JSON。`replayed=1` 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/handle-core.test.ts packages/sdk/test/item-17/p0/result-commit.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/handle-core.ts packages/sdk/test/item-17/p0/handle-core.test.ts
git diff --check -- packages/sdk/src/subagent/domain/handle-core.ts packages/sdk/test/fixtures/item-17/handle-core.v1.json packages/sdk/test/item-17/p0/handle-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 COMMIT / RESULT / SPAWN / persist / digest / Date；不发明 `SUBAGENT_HANDLE_INVALID`；不解转移表
- [x] legal-min 合法；extra envelope/hash/root；missing-child / missing-state / wrong-kind / unknown-state 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 COMMIT / RESULT / SPAWN / CHAR 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ childRef }` / 抽出 COMMIT / leftover 钉转移表 / 另建 classify / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
