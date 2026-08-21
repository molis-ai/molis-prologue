# WO-ITEM-17-001-RECEIPT Intervention receipt 核心信封 Domain（无 persist / 无 INTERVENE / 无 CONTROL）

> 本页是 ACT-ITEM-17-001 的 **001-RECEIPT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-048、公共类型 `InterventionReceipt` 六 leftover 必填键、已验收 [`001-INTERVENE`](./WO-ITEM-17-001-INTERVENE.md) 与 [`001-CONTROL`](./WO-ITEM-17-001-CONTROL.md) 兄弟信封。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, intentRef, childRef, revision, state, replayed }`。**不是** INTERVENE 再包一层 prepare。**不是** CONTROL 再包一层 previousState。**不是** 独立 `{ ref }` wrap。**不是** leftover 钉 `action` 联合。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`041`。字母名是 **`RECEIPT`**。路径 `WO-ITEM-17-001-RECEIPT` 与 ITEM-31 `WO-ITEM-31-001-RECEIPT` 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-RECEIPT` / `CTR-ITEM-17-048` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + INTERVENE 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateInterventionReceiptCoreV1`。**不覆盖** persist / tag / action 联合 / INTERVENE 抽出 / CONTROL 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-INTERVENE` `done/accepted`。本刀 **禁止** 调用 INTERVENE / CONTROL / SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A / CURSOR / SPAWN |
| 直接后继 | leftover Intervention intent 核心信封已由 [`WO-ITEM-17-001-INTENT`](./WO-ITEM-17-001-INTENT.md) 领取。leftover action 联合 / persist / fingerprint digest / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 九字面 leftover + 整数 leftover + boolean leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ ref, intentRef, childRef, revision, state, replayed }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` action 联合 / InterventionIntent / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Intervention receipt 核心信封 Domain** 半边。不把 001 标 ready。persist / digest / action 联合仍开。禁止独立 `{ ref }` wrap。禁止抽出 INTERVENE。禁止抽出 CONTROL。禁止发明 `SUBAGENT_RECEIPT_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。抽出 INTERVENE 会把 `anchorEventRef`/`expectedRevision`/`idempotencyKey` 绑成必填。抽出 CONTROL 会把 `previousState` 绑成必填。对公共类型不诚实。

INTERVENE 已收口四键 prepare。CONTROL 已收口五键 receipt。公共类型 `InterventionReceipt` 六 leftover 必填键已写死。本刀独立可观察：INTERVENE 合法四键对本刀非法。本刀合法六键对 INTERVENE 非法。CONTROL 合法五键对本刀非法。本刀合法六键对 CONTROL 非法。HANDLE 合法五键对本刀非法。SHIFT 合法五键对本刀非法。缺 `intentRef` 不得退回其它 Domain。

## 1. 功能与目标

给 Intervention receipt 一条同步 Domain：closed 六键 → leftover 钉三枚 ExactRef、`revision`、九字面与 boolean，冻结六键或稳定错误。不 persist，不算 digest，不解 action 联合。

### 1.1 leftover 钉

根闭集恰好六键：`ref`、`intentRef`、`childRef`、`revision`、`state`、`replayed`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉 `revision` → leftover 钉九字面 → leftover 钉 boolean。

- **禁止**调用 `validateInterventionPrepareCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `ref` leftover 钉 `ExactRef<"intervention-receipt">` 三键 `{ kind, id, revision }`：`kind==="intervention-receipt"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `intentRef` leftover 钉 `ExactRef<"intervention-intent">` 同形；`kind==="intervention-intent"`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 同形；`kind==="subagent-run"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `revision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法。不要求等于 `ref.revision` 或 `childRef.revision`
- `state` leftover 钉九字面 `queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required`。未知字面 `SUBAGENT_ASSIGNMENT_INVALID`。不另建 classify。不跑转移表
- `replayed` leftover 钉 `typeof === "boolean"`。`true` 与 `false` 均合法。`0` / `1` / `"true"` 非法
- extra-key including `action` / `previousState` / `anchorEventRef` / `expectedRevision` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- INTERVENE 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- CONTROL 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_RECEIPT_INVALID` / `SUBAGENT_INTERVENE_INVALID` / `SUBAGENT_CONTROL_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / action 联合
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ ref, intentRef, childRef, revision, state, replayed } }`。成功值不得含 `action` / `previousState`。

### 1.2 非目标

persist；抽出 INTERVENE；抽出 CONTROL；独立 `{ ref }`；leftover 钉 digest；leftover 钉 action；001 整页。

## 2. 必要背景与系统边界

公共类型已写死六 leftover 必填键。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateInterventionReceiptCoreV1({ ref, intentRef, childRef, revision, state, replayed })
→ 根六键
→ ExactRef intervention-receipt
→ ExactRef intervention-intent
→ ExactRef subagent-run
→ integer revision 1..2147483647 非 -0
→ 九字面 state
→ boolean replayed
→ freeze 六键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`InterventionReceipt`；`SubagentRunState` 九字面；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_RECEIPT_INVALID`。禁止占用 `FX-ITEM-17-001`～`041`。禁止调用 INTERVENE / CONTROL 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-INTERVENE.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RECEIPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/intervene-receipt.ts
packages/sdk/test/fixtures/item-17/intervene-receipt.v1.json
packages/sdk/test/item-17/p0/intervene-receipt.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`041`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-31 文档或 `ui-control/domain` 产品。

禁止键：`action` / `previousState` / `anchorEventRef` / `expectedRevision` / `idempotencyKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-048

**Surface：** `packages/sdk/src/subagent/domain/intervene-receipt.ts#validateInterventionReceiptCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ ref, intentRef, childRef, revision, state, replayed }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RECEIPT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-042`。001-INTERVENE 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action / 独立 `{ ref }` / 抽出 INTERVENE/CONTROL / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 action。

## 7. 验收

`intervene-receipt.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-042",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 六键 + `ref.kind="intervention-receipt"` `id="ir.1"` `intentRef.kind="intervention-intent"` `id="ii.1"` `childRef.kind="subagent-run"` `id="child.1"` `revision=1` `state="paused"` `replayed=false` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-prev` | 根含 `previousState` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-intent` | 无 `intentRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-state` | 无 `state` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-state` | `state="active"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateInterventionPrepareCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_RECEIPT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-INTERVENE 回归仍绿。INTERVENE 合法四键对本刀非法。本刀合法六键对 INTERVENE 非法。CONTROL 合法五键对本刀非法。本刀合法六键对 CONTROL 非法。HANDLE 合法五键对本刀非法。`revision=-0` 在 focused TS 另证，不进 JSON。`revision=2` 另证合法。`replayed=true` 另证合法。`state="queued"` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/intervene-receipt.test.ts packages/sdk/test/item-17/p0/intervene-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/intervene-receipt.ts packages/sdk/test/item-17/p0/intervene-receipt.test.ts
git diff --check -- packages/sdk/src/subagent/domain/intervene-receipt.ts packages/sdk/test/fixtures/item-17/intervene-receipt.v1.json packages/sdk/test/item-17/p0/intervene-receipt.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date / action；不发明 `SUBAGENT_RECEIPT_INVALID`；不调用 INTERVENE / CONTROL / SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A；`revision=1` 合法
- [x] legal-min 合法；extra hash/prev/root；missing-intent / missing-state / wrong-kind / unknown-state 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 INTERVENE / CONTROL / SHIFT / HANDLE 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 action / 独立 `{ ref }` / 抽出 INTERVENE 或 CONTROL / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
