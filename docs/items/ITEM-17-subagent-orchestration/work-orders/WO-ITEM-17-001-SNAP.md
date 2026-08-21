# WO-ITEM-17-001-SNAP Subagent snapshot 核心信封 Domain（无 persist / 无 tag / 无转移表）

> 本页是 ACT-ITEM-17-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-17-035、公共类型 `SubagentSnapshot` 的六 leftover 键、已验收 ExactRef leftover 与 HANDLE 九字面 leftover。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }` → leftover 钉数字 `1` + 三枚 ExactRef + 正整数 + 九字面。**不是** HANDLE 再包一层 replayed。**不是** 独立 `{ ref }` wrap。**不是** 抽出 HANDLE / LINK / BUDGET / SPAWN。**不是** classify 微 WO。**不是** persist。**不是** leftover 钉 fingerprint digest。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`028`。字母名是 **`SNAP`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-SNAP` / `CTR-ITEM-17-035` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + HANDLE 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentSnapshotCoreV1`。**不覆盖** persist / tag / parentLink / budget / 转移表 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-HANDLE` `done/accepted`。本刀 **禁止** 调用 HANDLE / LINK / BUDGET / SPAWN / CHAR / RESULT / COMMIT / TONE |
| 直接后继 | leftover snapshot parentLink 信封已由 [`WO-ITEM-17-001-TIE`](./WO-ITEM-17-001-TIE.md) 领取。leftover budget 抽出 / fingerprint digest / persist 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + schemaVersion leftover + 正整数 leftover + HANDLE 九字面 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` parentLink / budget / reservedUsage / 转移表 | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent snapshot 核心信封 Domain** 半边。不把 001 标 ready。persist / parentLink / budget 仍开。禁止独立 `{ ref }` wrap。禁止抽出 HANDLE。禁止发明 `SUBAGENT_SNAPSHOT_INVALID`。禁止另建 classify 微 WO。禁止 leftover 钉转移表。禁止 leftover 钉 `ref.revision === revision`。

HANDLE 已收口五键 `{ childRef, childSessionRef, assignmentRef, state, replayed }`。公共类型 `SubagentSnapshot` 六 leftover 必填键已写死。`parentLink` / `budget` / fingerprint extra。本刀独立可观察：HANDLE 合法五键对本刀非法。本刀合法六键对 HANDLE 非法。SPAWN 合法五键对本刀非法。

## 1. 功能与目标

给 Subagent snapshot 一条同步 Domain：closed 六键 → leftover 钉数字 `1`、三枚 ExactRef、正整数与九字面，冻结六键或稳定错误。不 persist，不算 digest，不跑转移表。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`revision`、`state`、`childSessionRef`、`childOperationRef`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉三枚 ExactRef → leftover 钉 `revision` 正整数 → leftover 钉 `state` 九字面。

- **禁止**调用 `validateSubagentHandleCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `prepareSubagentSpawnV1` / `validateSubagentSpawnCharacterV1` / `validateSubagentSpawnToneV1` / `validateSubagentResultCommitCoreV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `childSessionRef` leftover 钉 `ExactRef<"session">` 同形
- `childOperationRef` leftover 钉 `ExactRef<"operation">` 同形
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`
- `state` leftover 钉九字面 `queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required`。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。**不**另建 classify。**不**跑转移表
- extra-key including `parentLink` / `budget` / `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- HANDLE 合法五键作为根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 本刀合法六键对 HANDLE 非法
- 不发明 `SUBAGENT_SNAPSHOT_INVALID` / `SUBAGENT_STATE_INVALID` / `SUBAGENT_HANDLE_INVALID`
- **禁止** leftover 钉转移表、persist tag、digest、parentLink 抽出、budget 抽出
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef } }`。成功值不得含 `parentLink` / `budget` / `replayed`。

### 1.2 非目标

persist；tag；转移表；抽出 HANDLE；抽出 LINK / BUDGET；独立 `{ ref }`；classify 微 WO；001 整页。

## 2. 必要背景与系统边界

公共类型已写死 `SubagentSnapshot` 六 leftover 键。架构 `classifyPath` 只认 `subagent/domain/`。不 import HANDLE / LINK / BUDGET 产品。

## 3. 架构位置与调用链

```text
validateSubagentSnapshotCoreV1({ schemaVersion, ref, revision, state, childSessionRef, childOperationRef })
→ 根六键
→ schemaVersion === 1
→ ExactRef subagent-run / session / operation
→ integer revision
→ state 九字面
→ freeze 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentSnapshot` 六 leftover 键；ExactRef leftover；HANDLE 九字面 leftover；CTR-ITEM-17-007 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-17-001`～`028`。禁止调用 HANDLE / LINK / BUDGET / SPAWN 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-HANDLE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/snapshot-core.ts
packages/sdk/test/fixtures/item-17/snapshot-core.v1.json
packages/sdk/test/item-17/p0/snapshot-core.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`028`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-16 文档或 `checkpoint/domain` 产品。

禁止键：`parentLink` / `budget` / `assignmentRef` / `replayed` / `frozenResolutionFingerprint` / `effectiveCapabilityFingerprint` / `reservedUsage` / `eventCursor` / `pendingRef` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-035

**Surface：** `packages/sdk/src/subagent/domain/snapshot-core.ts#validateSubagentSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }`。`schemaVersion` 为 `1`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_SNAPSHOT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-029`。001-HANDLE 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / 独立 `{ ref }` / 抽出 HANDLE / leftover 钉转移表 / leftover 钉 digest / 抽出 LINK/BUDGET / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`snapshot-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-029",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `schemaVersion=1` + `ref.kind="subagent-run"` + `state="running"` → `ok` |
| `extra-budget` | 根含 `budget` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-ref` | 无 `ref` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-state` | 无 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-state` | `state="ready"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateSubagentHandleCoreV1` / `validateParentLinkV1` / `validateSubagentBudgetV1` / `prepareSubagentSpawnV1` / `SUBAGENT_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-HANDLE 回归仍绿。HANDLE 合法五键对本刀非法。本刀合法六键对 HANDLE 非法。`revision=-0` 在 focused TS 另证，不进 JSON。`schemaVersion="1"` 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/snapshot-core.test.ts packages/sdk/test/item-17/p0/handle-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/snapshot-core.ts packages/sdk/test/item-17/p0/snapshot-core.test.ts
git diff --check -- packages/sdk/src/subagent/domain/snapshot-core.ts packages/sdk/test/fixtures/item-17/snapshot-core.v1.json packages/sdk/test/item-17/p0/snapshot-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 HANDLE / LINK / BUDGET / SPAWN / persist / digest / Date；不发明 `SUBAGENT_SNAPSHOT_INVALID`；不解转移表
- [x] legal-min 合法；extra budget/hash/root；missing-ref / missing-state / wrong-kind / unknown-state 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 HANDLE / LINK / BUDGET / SPAWN / CHAR 产品；17-001 / 09-001 / 09-002 / 20-001 / 16-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / tag / 独立 `{ ref }` / 抽出 HANDLE / leftover 钉转移表 / 抽出 LINK 或 BUDGET / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 页首为 ready。
