# WO-ITEM-17-001-INTERVENE Intervention prepare 核心信封 Domain（无 persist / 无 action 联合 / 无 CONTROL）

> 本页是 ACT-ITEM-17-001 的 **001-INTERVENE** 唯一开工入口。实现者只读本页、CTR-ITEM-17-047、公共类型 `InterventionPrepareCommand` 四 leftover 必填键、已验收 [`001-CONTROL`](./WO-ITEM-17-001-CONTROL.md) 兄弟信封。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。**不是** CONTROL 再包一层 receipt。**不是** 独立 `{ childRef }` wrap。**不是** leftover 钉 `action` 联合。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`040`。字母名是 **`INTERVENE`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-INTERVENE` / `CTR-ITEM-17-047` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + CONTROL 14/14；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateInterventionPrepareCoreV1`。**不覆盖** persist / tag / action 联合 / CONTROL 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-CONTROL` `done/accepted`。本刀 **禁止** 调用 CONTROL / SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A / CURSOR / SPAWN |
| 直接后继 | leftover Intervention receipt 核心信封已由 [`WO-ITEM-17-001-RECEIPT`](./WO-ITEM-17-001-RECEIPT.md) 领取。leftover action 联合 / InterventionIntent / persist / fingerprint digest / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 整数 leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 四键 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` action 联合 / InterventionIntent / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Intervention prepare 核心信封 Domain** 半边。不把 001 标 ready。persist / digest 仍开。禁止独立 `{ childRef }` wrap。禁止抽出 CONTROL。禁止发明 `SUBAGENT_INTERVENE_INVALID`。禁止 `new Date`。禁止 leftover 钉 fingerprint digest。禁止 leftover 钉 `action` 联合。抽出 CONTROL 会把 `previousState`/`state`/`revision`/`replayed` 绑成必填。对公共类型不诚实。

CONTROL 已收口五键 receipt。公共类型 `InterventionPrepareCommand` 四 leftover 必填键已写死；`action` extra（联合变体尚未 leftover 钉）。本刀独立可观察：CONTROL 合法五键对本刀非法。本刀合法四键对 CONTROL 非法。SHIFT 合法五键对本刀非法。HANDLE 合法五键对本刀非法。CLAIM 合法五键对本刀非法。缺 `anchorEventRef` 不得退回其它 Domain。

## 1. 功能与目标

给 Intervention prepare 一条同步 Domain：closed 四键 → leftover 钉两枚 ExactRef、`expectedRevision` 与 identity，冻结四键或稳定错误。不 persist，不算 digest，不解 action 联合。

### 1.1 leftover 钉

根闭集恰好四键：`childRef`、`anchorEventRef`、`expectedRevision`、`idempotencyKey`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉 `expectedRevision` → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 三键 `{ kind, id, revision }`：`kind==="subagent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `anchorEventRef` leftover 钉 `ExactRef<"event">` 同形；`kind==="event"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法
- `idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra-key including `action` / `previousState` / `state` / `replayed` / `leaseMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- CONTROL 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- SHIFT 合法五键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_INTERVENE_INVALID` / `SUBAGENT_CONTROL_INVALID` / `SUBAGENT_SHIFT_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / action 联合
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ childRef, anchorEventRef, expectedRevision, idempotencyKey } }`。成功值不得含 `action`。

### 1.2 非目标

persist；抽出 CONTROL；独立 `{ childRef }`；leftover 钉 digest；leftover 钉 action；001 整页。

## 2. 必要背景与系统边界

公共类型已写死四 leftover 必填键。`action` 是 `InterventionAction` 联合，变体尚未 leftover 钉，本刀当 extra。架构 `classifyPath` 只认 `subagent/domain/`。

## 3. 架构位置与调用链

```text
validateInterventionPrepareCoreV1({ childRef, anchorEventRef, expectedRevision, idempotencyKey })
→ 根四键
→ ExactRef child
→ ExactRef event
→ integer expectedRevision 1..2147483647 非 -0
→ identity idempotencyKey
→ freeze 四键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`InterventionPrepareCommand`；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_INTERVENE_INVALID`。禁止占用 `FX-ITEM-17-001`～`040`。禁止调用 CONTROL / SHIFT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-CONTROL.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-INTERVENE.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/intervene-core.ts
packages/sdk/test/fixtures/item-17/intervene-core.v1.json
packages/sdk/test/item-17/p0/intervene-core.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`040`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`action` / `previousState` / `state` / `replayed` / `leaseMs` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-047

**Surface：** `packages/sdk/src/subagent/domain/intervene-core.ts#validateInterventionPrepareCoreV1`。无 public export。

**输入 / 输出：** closed 四键 → frozen `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_INTERVENE_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-041`。001-CONTROL 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action / 独立 `{ childRef }` / 抽出 CONTROL/SHIFT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 action。

## 7. 验收

`intervene-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-041",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 四键 + `childRef.kind="subagent-run"` `id="child.1"` `anchorEventRef.kind="event"` `id="ev.1"` `expectedRevision=1` `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-action` | 根含 `action` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-anchor` | 无 `anchorEventRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-key` | 无 `idempotencyKey` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `childRef.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-anchor` | `anchorEventRef.kind="turn"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `SUBAGENT_INTERVENE_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-CONTROL 回归仍绿。CONTROL 合法五键对本刀非法。本刀合法四键对 CONTROL 非法。SHIFT 合法五键对本刀非法。`expectedRevision=-0` 在 focused TS 另证，不进 JSON。`expectedRevision=2` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/intervene-core.test.ts packages/sdk/test/item-17/p0/control-receipt.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/intervene-core.ts packages/sdk/test/item-17/p0/intervene-core.test.ts
git diff --check -- packages/sdk/src/subagent/domain/intervene-core.ts packages/sdk/test/fixtures/item-17/intervene-core.v1.json packages/sdk/test/item-17/p0/intervene-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date / action；不发明 `SUBAGENT_INTERVENE_INVALID`；不调用 CONTROL / SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A；`expectedRevision=1` 合法
- [x] legal-min 合法；extra hash/action/root；missing-anchor / missing-key / wrong-kind / wrong-anchor 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 CONTROL / SHIFT / HANDLE / CLAIM 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 action / 独立 `{ childRef }` / 抽出 CONTROL 或 SHIFT / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
