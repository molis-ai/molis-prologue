# WO-ITEM-17-001-INTENT Intervention intent 核心信封 Domain（抽出 001-D / 无 persist / 无 INTERVENE）

> 本页是 ACT-ITEM-17-001 的 **001-INTENT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-049、公共类型 `InterventionIntent` 六 leftover 必填键、已验收 [`001-D`](./WO-ITEM-17-001-D.md) 与 [`001-RECEIPT`](./WO-ITEM-17-001-RECEIPT.md) 兄弟信封。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }` → **必须抽出** `{ permissionImpact }` 调用 001-D。**不是** INTERVENE 再包一层 prepare。**不是** RECEIPT 再包一层 receipt。**不是** 独立 `{ permissionImpact }` wrap。**不是** leftover 钉 `actionFingerprint` digest。**不是** leftover 钉 `action` 联合。**不是** persist。**不是** classify 微 WO。**不是** ACT-ITEM-17-008 intervention service。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / A～C / E～G 产品函数体。不得占用 `FX-ITEM-17-001`～`042`。字母名是 **`INTENT`**。路径 `WO-ITEM-17-001-INTENT` 与 ITEM-20/23/31 INTENT 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-INTENT` / `CTR-ITEM-17-049` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 001-D 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateInterventionIntentCoreV1`。**不覆盖** persist / tag / action 联合 / digest / INTERVENE 抽出 / RECEIPT 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-D` `done/accepted`。`WO-ITEM-17-001-RECEIPT` `done/accepted`。本刀必须调用 001-D。不得把 refs / expectedRevision / expiresAt 喂给 001-D。**禁止**调用 INTERVENE / RECEIPT / CONTROL / SHIFT / HANDLE / CLAIM |
| 直接后继 | leftover Session fork 核心信封已由 [`WO-ITEM-17-001-FORK`](./WO-ITEM-17-001-FORK.md) 领取。leftover WaitInput targets / action 联合 / persist / fingerprint digest / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` 001-D + ExactRef leftover + 整数 leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` action 联合 / actionFingerprint digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Intervention intent 核心信封 Domain** 半边。这是最小 leftover 钉：公共类型六 leftover 必填键已写死；`actionFingerprint` extra（digest 公式未钉）。抽出 `{ permissionImpact }` 调已验收 001-D。不把 001 标 ready。禁止独立 `{ permissionImpact }` wrap。禁止抽出 INTERVENE。禁止抽出 RECEIPT。禁止发明 `SUBAGENT_INTENT_INVALID`。禁止 `new Date`。禁止 leftover 钉 `actionFingerprint`。抽出 INTERVENE 会把 `idempotencyKey` 绑成必填。抽出 RECEIPT 会把 `intentRef`/`revision`/`state`/`replayed` 绑成必填。对公共类型不诚实。

001-D 已收口 `{ permissionImpact }`，FORBIDDEN 含 `childRef` / `expiresAt` / `actionFingerprint`。本刀独立可观察：001-D 合法 `{ permissionImpact }` 对本刀非法。本刀合法六键对 001-D 非法。INTERVENE 合法四键对本刀非法。本刀合法六键对 INTERVENE 非法。RECEIPT 合法六键对本刀非法。缺 `permissionImpact` 不得退回 001-D。

## 1. 功能与目标

给 Intervention intent 一条同步 Domain：closed 六键 → 抽出 `{ permissionImpact }`，leftover 钉三枚 ExactRef、`expectedRevision` 与 identity，冻结六键或稳定错误。不 persist，不算 digest，不解 action 联合。

### 1.1 leftover 钉

根闭集恰好六键：`ref`、`childRef`、`expectedRevision`、`anchorEventRef`、`permissionImpact`、`expiresAt`。

优先级：根信封 → 抽出 `{ permissionImpact }` → leftover 钉 ExactRef → leftover 钉 `expectedRevision` → leftover 钉 `expiresAt` identity。

- **必须**调用 `classifyInterventionPermissionImpactV1`。只传 `{ permissionImpact }`。001-D 错误原样返回。**禁止**把 refs / expectedRevision / expiresAt 喂给 001-D
- **禁止**把同一根对象整包喂给 001-D
- **禁止**独立闭集 `{ permissionImpact }`（001-D 已验收）
- **禁止**调用 `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `ref` leftover 钉 `ExactRef<"intervention-intent">` 三键 `{ kind, id, revision }`：`kind==="intervention-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `childRef` leftover 钉 `ExactRef<"subagent-run">` 同形；`kind==="subagent-run"`
- `anchorEventRef` leftover 钉 `ExactRef<"event">` 同形；`kind==="event"`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`0` 非法。字符串 `"1"` 非法。不要求等于 `ref.revision` 或 `childRef.revision`
- `expiresAt` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不解 Date / ISO
- extra-key including `actionFingerprint` / `action` / `idempotencyKey` / `state` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- INTERVENE 合法四键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- RECEIPT 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_INTENT_INVALID` / `SUBAGENT_INTERVENE_INVALID` / `SUBAGENT_RECEIPT_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / action 联合
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt } }`。成功值不得含 `actionFingerprint`。

### 1.2 非目标

persist；抽出 INTERVENE；抽出 RECEIPT；独立 `{ permissionImpact }`；leftover 钉 digest；leftover 钉 action；001 整页；ACT-ITEM-17-008 service。

## 2. 必要背景与系统边界

公共类型已写死六 leftover 必填键。`actionFingerprint` extra。001-D 已验收二字面。架构 `classifyPath` 只认 `subagent/domain/`。本刀是 leftover 钉，不是 P1 intervention service。

## 3. 架构位置与调用链

```text
validateInterventionIntentCoreV1({ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt })
→ 根六键
→ 抽出 { permissionImpact } → classifyInterventionPermissionImpactV1
→ ExactRef intervention-intent
→ ExactRef subagent-run
→ ExactRef event
→ integer expectedRevision 1..2147483647 非 -0
→ identity expiresAt
→ freeze 六键 或 SUBAGENT_ASSIGNMENT_INVALID（001-D 错误原样）
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`InterventionIntent`；001-D `classifyInterventionPermissionImpactV1`；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_INTENT_INVALID`。禁止占用 `FX-ITEM-17-001`～`042`。禁止调用 INTERVENE / RECEIPT 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-RECEIPT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-INTENT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/intervene-intent.ts
packages/sdk/test/fixtures/item-17/intervene-intent.v1.json
packages/sdk/test/item-17/p0/intervene-intent.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`042`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-20/23/31 文档。

禁止键：`actionFingerprint` / `action` / `idempotencyKey` / `state` / `replayed` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-049

**Surface：** `packages/sdk/src/subagent/domain/intervene-intent.ts#validateInterventionIntentCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。001-D 错误原样。本切片不发 `SUBAGENT_INTENT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-043`。001-D 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action 联合 / 独立 `{ permissionImpact }` / 抽出 INTERVENE/RECEIPT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 action。

## 7. 验收

`intervene-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-043",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 六键 + `ref.kind="intervention-intent"` `id="ii.1"` `childRef.kind="subagent-run"` `id="child.1"` `expectedRevision=1` `anchorEventRef.kind="event"` `id="ev.1"` `permissionImpact="none"` `expiresAt="exp.1"` → `ok` |
| `extra-hash` | 根含 `actionFingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-key` | 根含 `idempotencyKey` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-impact` | 无 `permissionImpact` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-expires` | 无 `expiresAt` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-impact` | `permissionImpact="escalation"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码必须含 `classifyInterventionPermissionImpactV1`。源码不得含 `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `SUBAGENT_INTENT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-D 回归仍绿。001-D 合法 `{ permissionImpact }` 对本刀非法。本刀合法六键对 001-D 非法。INTERVENE 合法四键对本刀非法。RECEIPT 合法六键对本刀非法。`expectedRevision=-0` 在 focused TS 另证，不进 JSON。`expectedRevision=2` 另证合法。`permissionImpact="narrowing"` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/intervene-intent.test.ts packages/sdk/test/item-17/p0/permission-impact.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/intervene-intent.ts packages/sdk/test/item-17/p0/intervene-intent.test.ts
git diff --check -- packages/sdk/src/subagent/domain/intervene-intent.ts packages/sdk/test/fixtures/item-17/intervene-intent.v1.json packages/sdk/test/item-17/p0/intervene-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须抽出 `{ permissionImpact }` 调 001-D；不 persist / digest / Date / action；不发明 `SUBAGENT_INTENT_INVALID`；不调用 INTERVENE / RECEIPT / CONTROL / SHIFT / HANDLE；`expectedRevision=1` 合法
- [x] legal-min 合法；extra hash/key/root；missing-impact / missing-expires / wrong-kind / unknown-impact 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 INTERVENE / RECEIPT / 001-D 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 action / 独立 `{ permissionImpact }` / 抽出 INTERVENE 或 RECEIPT / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
