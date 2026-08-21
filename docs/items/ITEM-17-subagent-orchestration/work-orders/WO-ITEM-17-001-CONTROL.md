# WO-ITEM-17-001-CONTROL Subagent control receipt 核心信封 Domain（无 persist / 无数组 / 无 HANDLE）

> 本页是 ACT-ITEM-17-001 的 **001-CONTROL** 唯一开工入口。实现者只读本页、CTR-ITEM-17-046、公共类型 `SubagentControlReceipt` 五 leftover 必填键、已验收 [`001-SHIFT`](./WO-ITEM-17-001-SHIFT.md) 与 [`001-HANDLE`](./WO-ITEM-17-001-HANDLE.md) 兄弟信封。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ childRef, previousState, state, revision, replayed }`。**不是** HANDLE 再包一层 state。**不是** SHIFT 再包一层 from/to。**不是** 独立 `{ childRef }` wrap。**不是** leftover 钉数组界。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`039`。字母名是 **`CONTROL`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-CONTROL` / `CTR-ITEM-17-046` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + SHIFT 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSubagentControlReceiptCoreV1`。**不覆盖** persist / tag / 数组界 / HANDLE 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-SHIFT` `done/accepted`。本刀 **禁止** 调用 SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A / CURSOR / SPAWN |
| 直接后继 | leftover Intervention prepare 核心信封已由 [`WO-ITEM-17-001-INTERVENE`](./WO-ITEM-17-001-INTERVENE.md) 领取。leftover action 联合 / InterventionIntent / persist / fingerprint digest / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 九字面 leftover + 整数 leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 五键 `{ childRef, previousState, state, revision, replayed }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` 数组界 / InterventionPrepare / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Subagent control receipt 核心信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ childRef }` wrap。禁止抽出 HANDLE。禁止抽出 SHIFT。禁止发明 `SUBAGENT_CONTROL_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止 leftover 钉数组界。抽出 HANDLE 会把 `childSessionRef`/`assignmentRef` 绑成必填。抽出 SHIFT 会把 `expectedRevision`/`from`/`to`/`reasonCode` 绑成必填。对公共类型不诚实。

SHIFT 已收口五键 mutation。HANDLE 已收口五键含 `state` 九字面与 `replayed` boolean。公共类型 `SubagentControlReceipt` 五 leftover 必填键已写死；`propagatedChildRefs` / `gapChildRefs` extra（数组界未钉）。本刀独立可观察：SHIFT 合法五键对本刀非法。本刀合法五键对 SHIFT 非法。HANDLE 合法五键对本刀非法。CLAIM 合法五键对本刀非法。

## 1. 功能与目标

给 Subagent control receipt 一条同步 Domain：closed 五键 → leftover 钉 ExactRef、两枚九字面、`revision` 与 boolean，冻结五键或稳定错误。不 persist，不算 digest，不钉数组。

### 1.1 leftover 钉

根闭集恰好五键：`childRef`、`previousState`、`state`、`revision`、`replayed`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉 `previousState`/`state` 九字面 → leftover 钉 `revision` → leftover 钉 `replayed` boolean。

- **禁止**调用 `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `previousState` leftover 钉九字面 `queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required`。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。不另建 classify。不跑转移表
- `state` leftover 钉同一九字面。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。不要求 `previousState !== state`
- `revision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法。不要求等于 `childRef.revision`
- `replayed` leftover 钉 typeof boolean。`true` 与 `false` 均合法。`0`/`1`/`"true"` 非法
- extra-key including `propagatedChildRefs` / `gapChildRefs` / `leaseMs` / `from` / `to` / `reasonCode` / `expectedRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- SHIFT 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- HANDLE 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_CONTROL_INVALID` / `SUBAGENT_SHIFT_INVALID` / `SUBAGENT_HANDLE_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / 数组界 / 转移表
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ childRef, previousState, state, revision, replayed } }`。成功值不得含 `propagatedChildRefs` / `gapChildRefs`。

### 1.2 非目标

persist；抽出 HANDLE；抽出 SHIFT；独立 `{ childRef }`；leftover 钉 digest；leftover 钉数组；001 整页。

## 2. 必要背景与系统边界

公共类型已写死五 leftover 必填键。数组长度合同未钉，本刀当 extra。`previousState`/`state` 是 HANDLE 已钉的同一九字面，本刀内联 leftover 钉，不抽出 HANDLE。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateSubagentControlReceiptCoreV1({ childRef, previousState, state, revision, replayed })
→ 根五键
→ ExactRef child
→ previousState 九字面
→ state 九字面
→ integer revision 1..2147483647 非 -0
→ boolean replayed
→ freeze 五键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SubagentControlReceipt`；`SubagentRunState` 九字面；001-HANDLE 兄弟纪律；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_CONTROL_INVALID`。禁止占用 `FX-ITEM-17-001`～`039`。禁止调用 SHIFT / HANDLE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-SHIFT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CONTROL.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/control-receipt.ts
packages/sdk/test/fixtures/item-17/control-receipt.v1.json
packages/sdk/test/item-17/p0/control-receipt.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`039`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`propagatedChildRefs` / `gapChildRefs` / `leaseMs` / `from` / `to` / `reasonCode` / `expectedRevision` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-046

**Surface：** `packages/sdk/src/subagent/domain/control-receipt.ts#validateSubagentControlReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 五键 → frozen `{ childRef, previousState, state, revision, replayed }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_CONTROL_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-040`。001-SHIFT 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉数组 / 独立 `{ childRef }` / 抽出 SHIFT/HANDLE / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不钉数组。

## 7. 验收

`control-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-040",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 五键 + `childRef.kind="subagent-run"` `id="child.1"` `previousState="running"` `state="paused"` `revision=1` `replayed=false` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-gap` | 根含 `gapChildRefs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-prev` | 无 `previousState` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-state` | 无 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-prev` | `previousState="active"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_CONTROL_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-SHIFT 回归仍绿。SHIFT 合法五键对本刀非法。本刀合法五键对 SHIFT 非法。HANDLE 合法五键对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。`revision=2` 另证合法。`replayed=true` 另证合法。`previousState="queued"` `state="queued"` 另证合法。`state="active"` 非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/control-receipt.test.ts packages/sdk/test/item-17/p0/mutation-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/control-receipt.ts packages/sdk/test/item-17/p0/control-receipt.test.ts
git diff --check -- packages/sdk/src/subagent/domain/control-receipt.ts packages/sdk/test/fixtures/item-17/control-receipt.v1.json packages/sdk/test/item-17/p0/control-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date / 数组；不发明 `SUBAGENT_CONTROL_INVALID`；不调用 SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A；`replayed=false` 合法
- [x] legal-min 合法；extra hash/gap/root；missing-prev / missing-state / wrong-kind / unknown-prev 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 SHIFT / HANDLE / CLAIM / CHILD 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉数组 / 独立 `{ childRef }` / 抽出 SHIFT 或 HANDLE / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
