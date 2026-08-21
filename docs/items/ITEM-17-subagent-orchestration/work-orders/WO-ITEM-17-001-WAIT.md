# WO-ITEM-17-001-WAIT WaitInput targets 数组 Domain（1..8 unique / 无 timeout / 无 I/O）

> 本页是 ACT-ITEM-17-001 的 **001-WAIT** 唯一开工入口。实现者只读本页、CTR-ITEM-17-051、公共类型 `WaitInput.targets` 已写 `1..8, unique`、已验收 [`001-FORK`](./WO-ITEM-17-001-FORK.md) 与 [`001-B`](./WO-ITEM-17-001-B.md) 兄弟。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ targets }`。**不是** classify 微 WO。**不是** 001-B 再包一层 state。**不是** leftover 钉 `timeoutMs`（合同无 max）。**不是** leftover 钉 `afterCursors` Record。**不是** wait I/O。**不是** persist。**不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。** 不得改 LINK / FANOUT / BUDGET / SPAWN / CHAR / RESULT / COMMIT / HANDLE / TONE / SNAP / TIE / QUOTA / HOLD / CURSOR / LEASE / RENEW / RELEASE / CHILD / CLAIM / SHIFT / CONTROL / INTERVENE / RECEIPT / INTENT / FORK / A～G 产品函数体。不得占用 `FX-ITEM-17-001`～`044`。字母名是 **`WAIT`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-001` 切片 `17-001-WAIT` / `CTR-ITEM-17-051` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + FORK 13/13；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateWaitInputTargetsV1`。**不覆盖** timeoutMs / afterCursors / wait I/O / 001-B 抽出 / 001 整页 |
| 已完成前置 | `WO-ITEM-17-001-FORK` `done/accepted`。本刀 **禁止** 调用 FORK / 001-B / INTENT / INTERVENE |
| 直接后继 | leftover timeoutMs 无合同 max / afterCursors Record / action 联合 / persist / digest / ControlReceipt 数组仍开。001 整页仍 blocked。不得把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + 合同已写 `1..8 unique` 数组 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `{ targets }` 1..8 unique ExactRef leftover | **closed**（本刀 leftover 钉 CTR-015 已写 `1..8, unique`） |
| `02` timeoutMs max / afterCursors Record / persist | **out of scope** |
| `03` wait I/O / 001-B wrap | **out of scope** |
| `04` 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页 | **out of scope** |

本页关闭 001 leftover 的 **WaitInput targets 数组 Domain** 半边。CTR-ITEM-17-015 已写死 `targets: readonly ExactRef<"session">[]; // 1..8, unique`。这是 leftover 钉该界，不是 classify 微 WO，不是 1 键过薄 wrap：dense + 长度门 + 每员 ExactRef + 跨员 unique id。不把 001 标 ready。禁止抽出 001-B。禁止 leftover 钉 `timeoutMs`。禁止发明 `SUBAGENT_WAIT_INVALID`。禁止 `new Date`。

001-B 已收口 `{ state }`。本刀独立可观察：001-B 合法 `{ state }` 对本刀非法。本刀合法 `{ targets }` 对 001-B 非法。FORK 合法三键对本刀非法。缺 `targets` 不得退回 001-B。

## 1. 功能与目标

给 wait targets 一条同步 Domain：closed `{ targets }` → leftover 钉 dense `1..8` unique ExactRef `"session"`，冻结数组或稳定错误。不 persist，不解 timeout，不做 I/O。

### 1.1 leftover 钉

根闭集恰好一键：`targets`。

优先级：根信封 → dense 数组 → 长度 `1..8` → 每员 ExactRef session → unique `id`。

- **禁止**调用 `classifyWaitTargetStateV1` / `validateSessionForkCommandCoreV1` / `validateInterventionIntentCoreV1` / `validateInterventionPrepareCoreV1` / `validateInterventionReceiptCoreV1` / `validateSubagentControlReceiptCoreV1` / `validateSubagentMutationV1` / `validateSubagentHandleCoreV1` / `validateWorkerClaimV1` / `prepareSubagentSpawnV1`
- `targets` leftover 钉：`Array.prototype`、dense、own keys 仅下标 + `length`
- 长度 leftover 钉 `1..8`。空数组 / `length>8` / 非数组 / 非 dense → `SUBAGENT_ASSIGNMENT_INVALID`
- 每员 leftover 钉 `ExactRef<"session">` 三键；嵌套 ExactRef 走空 forbidden 集 `Object.freeze([])`
- 跨员 unique by `id`；重复 id → `SUBAGENT_ASSIGNMENT_INVALID`
- extra-key including `afterCursors` / `timeoutMs` / `signal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `SUBAGENT_ASSIGNMENT_INVALID`
- 不发明 `SUBAGENT_WAIT_INVALID`
- **禁止** leftover 钉 timeoutMs / afterCursors / persist / Date / digest
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺 `targets` → `SUBAGENT_ASSIGNMENT_INVALID`。

成功 `{ status:"ok", value:{ targets } }`。成功值不得含 `timeoutMs`。

### 1.2 非目标

persist；wait I/O；抽出 001-B；leftover 钉 timeoutMs；leftover 钉 afterCursors；001 整页。

## 2. 必要背景与系统边界

CTR-ITEM-17-015 已写 `1..8, unique`。架构 `classifyPath` 只认 `subagent/domain/`。本刀不解 ITEM-04 cursor。

## 3. 架构位置与调用链

```text
validateWaitInputTargetsV1({ targets })
→ 根一键
→ dense 数组 1..8
→ 每员 ExactRef session
→ unique id
→ freeze { targets } 或 SUBAGENT_ASSIGNMENT_INVALID
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`WaitInput.targets`；CTR-ITEM-17 `SUBAGENT_ASSIGNMENT_INVALID`。禁止发明 `SUBAGENT_WAIT_INVALID`。禁止占用 `FX-ITEM-17-001`～`044`。禁止调用 FORK / 001-B 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-17-subagent-orchestration/contract.md
docs/items/ITEM-17-subagent-orchestration/behavior.md
docs/items/ITEM-17-subagent-orchestration/README.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-FORK.md
docs/items/ITEM-17-subagent-orchestration/work-orders/WO-ITEM-17-001-WAIT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/subagent/domain/wait-targets.ts
packages/sdk/test/fixtures/item-17/wait-targets.v1.json
packages/sdk/test/item-17/p0/wait-targets.test.ts
```

禁止改 FORK / INTENT / 001-B 产品函数体。禁止占用 `FX-ITEM-17-001`～`044`。禁止把 17-001 / 09-001 / 09-002 / 20-001 / 16-001 / 29-001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止 import `session/**`。

禁止键：`afterCursors` / `timeoutMs` / `signal` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-17-051

**Surface：** `packages/sdk/src/subagent/domain/wait-targets.ts#validateWaitInputTargetsV1`。无 public export。

**输入 / 输出：** closed `{ targets }` → frozen `{ targets }` dense `1..8` unique ExactRef `"session"`。

**稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_WAIT_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-17-045`。001-FORK 回归。不要冻 001 整页。

**版本：** `1`。persist / leftover 钉 timeoutMs / leftover 钉 afterCursors / wait I/O / 抽出 001-B / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不做 wait I/O。

## 7. 验收

`wait-targets.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-17-045",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | `{ targets:[{kind:"session",id:"sess.1",revision:1}] }` → `ok` |
| `extra-hash` | 根含 `fingerprint` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-timeout` | 根含 `timeoutMs` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `missing-targets` | 无 `targets` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `empty-targets` | `targets=[]` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `wrong-kind` | 员 `kind="subagent-run"` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `extra-root` | 根含 `persist` → `SUBAGENT_ASSIGNMENT_INVALID` |
| `duplicate-id` | 两员同一 `id` → `SUBAGENT_ASSIGNMENT_INVALID` |

另证：源码不得含 `classifyWaitTargetStateV1` / `validateSessionForkCommandCoreV1` / `validateInterventionIntentCoreV1` / `SUBAGENT_WAIT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `from "../../session` / `skill/domain` / `delivery/domain` / `checkpoint/domain`。001-FORK 回归仍绿。001-B 合法 `{ state }` 对本刀非法。FORK 合法三键对本刀非法。`length=8` 另证合法。`length=9` 另证非法。员 `revision=-0` 在 focused TS 另证。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-17/p0/wait-targets.test.ts packages/sdk/test/item-17/p0/fork-core.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/subagent/domain/wait-targets.ts packages/sdk/test/item-17/p0/wait-targets.test.ts
git diff --check -- packages/sdk/src/subagent/domain/wait-targets.ts packages/sdk/test/fixtures/item-17/wait-targets.v1.json packages/sdk/test/item-17/p0/wait-targets.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 persist / digest / Date / timeout / I/O；不发明 `SUBAGENT_WAIT_INVALID`；不调用 FORK / 001-B；`targets` 长度 1 合法
- [x] legal-min 合法；extra hash/timeout/root；missing/empty/wrong-kind/duplicate-id 为 `SUBAGENT_ASSIGNMENT_INVALID`
- [x] 不改 FORK / 001-B 产品；17-001 / 09-001 / 20-001 / 16-001 / 29-001 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 persist / leftover 钉 timeoutMs / leftover 钉 afterCursors / wait I/O / 抽出 001-B / 把 17-001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。
