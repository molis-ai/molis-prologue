# WO-ITEM-17-001-FORK Session fork 核心信封 Domain（P0 none / 无 persist / 无 INTENT）

> 本页是 ACT-ITEM-17-001 的 **001-FORK** 唯一开工入口。实现者只读本页、CTR-ITEM-17-050、公共类型 `SessionForkCommand` 三 leftover 必填键、已验收 [`001-INTENT`](./WO-ITEM-17-001-INTENT.md) 兄弟信封。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey }`。**不是** INTENT 再包一层 intervention。**不是** 独立 `{ sourceSessionRef }` wrap。**不是** leftover 钉 `all|anchored`（P1）。**不是** leftover 钉 `anchorEventRef`。**不是** leftover 钉 fingerprint digest。**不是** persist。**不是** classify 微 WO。**不是** wait I/O。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`043`。字母名是 **`FORK`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-FORK` / `CTR-ITEM-17-050` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + INTENT 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateSessionForkCommandCoreV1`。**不覆盖** persist / tag / all|anchored / wait I/O / INTENT 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-INTENT` `done/accepted`。本刀 **禁止** 调用 INTENT / 001-D / INTERVENE / RECEIPT / CONTROL / SHIFT / HANDLE / CLAIM |
| 直接后继 | leftover WaitInput targets 已由 [`WO-ITEM-17-001-WAIT`](./WO-ITEM-17-001-WAIT.md) `done/accepted` 领取。leftover Session fork `anchorEventRef` 信封已由 [`WO-ITEM-17-001-ANCHOR`](./WO-ITEM-17-001-ANCHOR.md) 领取。leftover timeoutMs / afterCursors / action 联合 / persist / fingerprint digest / ControlReceipt 数组 / `all\|anchored` 仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 字面 leftover + identity leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ sourceSessionRef, contextInheritance, idempotencyKey }` leftover | **closed**（本刀 leftover 钉） |
| `02` persist / kind / codec / fingerprint tag | **out of scope** |
| `03` `all\|anchored` / `anchorEventRef` / digest | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **Session fork 核心信封 Domain** 半边。CTR-ITEM-17-017 已写死 P0 `contextInheritance="none"`。这是 leftover 钉该字面，不是 classify 微 WO。`all` / `anchored` extra/非法。`anchorEventRef` extra。不把 001 标 ready。禁止独立 `{ sourceSessionRef }` wrap。禁止抽出 INTENT。禁止发明 `SUBAGENT_FORK_INVALID`。禁止 `new Date`。抽出 INTENT 会把 `permissionImpact`/`expiresAt` 绑成必填。对公共类型不诚实。

INTENT 已收口六键 intent。公共类型 `SessionForkCommand` 三 leftover 必填键已写死。本刀独立可观察：INTENT 合法六键对本刀非法。本刀合法三键对 INTENT 非法。INTERVENE 合法四键对本刀非法。缺 `contextInheritance` 不得退回其它 Domain。

## 1. 功能与目标

给 Session fork 一条同步 Domain：closed 三键 → leftover 钉 ExactRef、P0 字面 `none` 与 identity，冻结三键或稳定错误。不 persist，不算 digest，不解 P1 继承。

### 1.1 leftover 钉

根闭集恰好三键：`sourceSessionRef`、`contextInheritance`、`idempotencyKey`。

优先级：根信封 → leftover 钉 ExactRef → leftover 钉字面 `none` → leftover 钉 `idempotencyKey` identity。

- **禁止**调用 `validateInterventionIntentCoreV1` / `classifyInterventionPermissionImpactV1` / `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `validateWorkerReleaseChildV1` / `validateWorkerReleaseCommandV1` / `validateWorkerRenewCommandV1` / `validateWorkerLeaseReceiptCoreV1` / `classifyWorkerLeaseStateV1` / `validateSubagentSnapshotCursorV1` / `prepareSubagentSpawnV1`
- `sourceSessionRef` leftover 钉 `ExactRef<"session">` 三键 `{ kind, id, revision }`：`kind==="session"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- `contextInheritance` leftover 钉字面 `"none"`。`"all"` / `"anchored"` / 未知字面 → `SUBAGENT_ASSIGNMENT_INVALID`。不另建 classify。不解 P1 继承语义
- `idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate
- extra-key including `anchorEventRef` / `actionFingerprint` / `permissionImpact` / `expiresAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- INTENT 合法六键出现在根 → 本刀 `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_FORK_INVALID` / `SUBAGENT_INTENT_INVALID`
- **禁止** leftover 钉 persist / Date / fingerprint digest / `all|anchored` / `anchorEventRef`
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ sourceSessionRef, contextInheritance, idempotencyKey } }`。成功值不得含 `anchorEventRef`。`contextInheritance` 成功值恰好 `"none"`。

### 1.2 非目标

persist；抽出 INTENT；独立 `{ sourceSessionRef }`；leftover 钉 digest；leftover 钉 `all|anchored`；leftover 钉 `anchorEventRef`；wait I/O；001 整页。

## 2. 必要背景与系统边界

CTR-ITEM-17-017 已写死 P0 `session-fork` 只支持 `contextInheritance="none"`。架构 `classifyPath` 只认 `subagent/domain/`。本刀不解 ITEM-04 Session service。

## 3. 架构位置与调用链

```text
validateSessionForkCommandCoreV1({ sourceSessionRef, contextInheritance, idempotencyKey })
→ 根三键
→ ExactRef session
→ 字面 none
→ identity idempotencyKey
→ freeze 三键 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`SessionForkCommand`；CTR-ITEM-17-017 P0 `none`；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_FORK_INVALID`。禁止占用 `FX-ITEM-17-001`～`043`。禁止调用 INTENT / INTERVENE 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-INTENT.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-FORK.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/fork-core.ts
packages/sdk/test/fixtures/item-17/fork-core.v1.json
packages/sdk/test/item-17/p0/fork-core.test.ts
```

禁止改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / A～G 产品函数体。禁止占用 `FX-ITEM-17-001`～`043`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `skill/domain` / `delivery/domain` / `checkpoint/domain`。禁止改 ITEM-04 文档或 `session/**` 产品。

禁止键：`anchorEventRef` / `actionFingerprint` / `permissionImpact` / `expiresAt` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-050

**Surface：** `packages/sdk/src/subagent/domain/fork-core.ts#validateSessionForkCommandCoreV1`。无 public export。

**输入 / 输出：** closed 三键 → frozen `{ sourceSessionRef, contextInheritance:"none", idempotencyKey }`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_FORK_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-044`。001-INTENT 回归。不要冻 001 整页。

**版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `all|anchored` / leftover 钉 `anchorEventRef` / 独立 `{ sourceSessionRef }` / 抽出 INTENT / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 P1 继承。

## 7. 验收

`fork-core.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-044",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 三键 + `sourceSessionRef.kind="session"` `id="sess.1"` `contextInheritance="none"` `idempotencyKey="key.1"` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-anchor` | 根含 `anchorEventRef` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-inherit` | 无 `contextInheritance` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-key` | 无 `idempotencyKey` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | `sourceSessionRef.kind="subagent-run"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `unknown-inherit` | `contextInheritance="all"` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `validateInterventionIntentCoreV1` / `classifyInterventionPermissionImpactV1` / `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `SUBAGENT_FORK_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain` / `checkpoint/domain` / `from "../../session`。001-INTENT 回归仍绿。INTENT 合法六键对本刀非法。本刀合法三键对 INTENT 非法。`contextInheritance="anchored"` 另证非法。`sourceSessionRef.revision=-0` 在 focused TS 另证，不进 JSON。`sourceSessionRef.revision=2` 另证合法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/fork-core.test.ts packages/sdk/test/item-17/p0/intervene-intent.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/fork-core.ts packages/sdk/test/item-17/p0/fork-core.test.ts
git diff --check -- packages/sdk/src/subagent/domain/fork-core.ts packages/sdk/test/fixtures/item-17/fork-core.v1.json packages/sdk/test/item-17/p0/fork-core.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date / all|anchored；不发明 `SUBAGENT_FORK_INVALID`；不调用 INTENT / 001-D / INTERVENE / RECEIPT / CONTROL；`contextInheritance="none"` 合法
- [x] legal-min 合法；extra hash/anchor/root；missing-inherit / missing-key / wrong-kind / unknown-inherit 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 INTENT / INTERVENE / RECEIPT 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 digest / leftover 钉 `all|anchored` / leftover 钉 `anchorEventRef` / 独立 `{ sourceSessionRef }` / 抽出 INTENT / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 页首为 ready。
