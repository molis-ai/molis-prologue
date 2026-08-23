# WO-ITEM-09-011-E Goal persist-intent Domain（kind/codec/fingerprint，无 Store）

> 本页是 ACT-ITEM-09-011 的 **011-E** 唯一开工入口。实现者只读本页、CTR-ITEM-09-030、CTR-008、BEH-016、A-40、已验收 [`011-C`](./WO-ITEM-09-011-C.md) / [`011-D`](./WO-ITEM-09-011-D.md)、18-001-OWNER fingerprint 姿势。这是一份可独立观察的 **Domain** 切片：leftover 钉 AtomicStore kind/codec/fingerprint → 冻结 persist-intent。**必须调用** 011-C（set/update）或 011-D（clear）。**不是** AtomicStore CAS。**不是** 第二 Goal repository。**不是** 发明 `goal-entry`。**不得把 011 / 002 / 001 整页标 ready。** 不得改 011-A～D 产品函数体。不得占用 `FX-ITEM-09-001`～`028`。字母是 **`E`**。

> 后继 owner 裁决（不改写本页 accepted 历史）：本页的 kind/codec/tag 只描述 legacy Goal wire与 **唯一** closed Goal validator evidence。`CTR-ITEM-09-041` 的 authoritative mutation id/fingerprint、sole codec/CAS/migration归 ACT-002；011-F consumer每次恰调用本 validator一次，再把 frozen `persistIntent` 交给 Board application，Board service不得重复调用 011-C/D/E，也不能把 legacy tag当第二幂等 owner。下方旧 allowlist/“不得标002 ready”均是本切片实施时护栏，现由 WO-002 的 `ready/ready` 与 exact allowlist取代。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-011` 切片 `09-011-E` / `CTR-ITEM-09-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9/9 + 011-D 7/7；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `prepareBoardGoalPersistIntentV1`。**不覆盖** Store 写入、replay CAS、011 整页 |
| 已完成前置 | `WO-ITEM-09-011-D` `done/accepted`。必须调用 011-C 或 011-D |
| 直接后继 | `WO-ITEM-09-002` 复用本 validator并拥有 sole Store CAS；011-F改为 consumer。011 整页仍 blocked |
| 迁移分类 | `适配复用` 001-OWNER fingerprint + A-40 Board 单仓 + 011-C/D 信封；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` AtomicStore kind / codec / Goal fingerprint tag | **closed**（本刀 leftover 钉） |
| `02` AtomicStore CAS / journal / Host | **out of scope** |
| `03` 第二 Goal repository / `goal-entry` | **out of scope**（A-40 禁止） |
| `04` 011 / 002 / 001 整页 | **out of scope** |

本页关闭 011 leftover 的 **persist-intent Domain 半边**。不写 Store。不把 011 标 ready。

## 1. 功能与目标

给 set/update/clear 一条同步 Domain persist-intent：先走 011-C/D 信封，再钉 kind/codec/fingerprint。不 `commit`，不算第二套 SHA 公式，不读 `Date`。

### 1.1 leftover 钉

```ts
kind = "task-board-entry"
codecId = "task-board-entry-v1"
fingerprintTag = "prologue.taskboard.goal.v1\0"
```

- kind 跟 Character `*-entry` leftover，实体是 Board（ExactRef `"task-board"`），**不是** `goal-entry`
- codec 同构 `character-entry-v1`
- tag 是 legacy BEH-016 Goal fingerprint；authoritative Board mutation tags由 CTR-ITEM-09-041 单独冻结，不复用本 tag作为第二幂等身份
- 公式同 19-001-INPUT / 18-001-OWNER：`encodeCanonicalJsonValueV1({schemaVersion:1,value,limits})`；`sha256Digest(UTF8(tag)||FRAME(bytes))`；输出 `sha256:` + 64 lowercase hex
- `FRAME` = 4-byte unsigned big-endian length + exact bytes
- limits leftover：`maxDepth=16` `maxNodes=4096` `maxObjectProperties=32` `maxArrayItems=128` `maxStringUtf8Bytes=16384` `maxCanonicalBytes=65536`。这是已验收 legacy Goal intent fingerprint的历史公式，不是 CTR-041 parent Board canonical limits；002只消费本函数 frozen persistIntent/digest，parent另固定 `8192/1048576`，不得借实现002静默改写本 accepted source。
- value **不含** `idempotencyKey` / `expectedRevision`
- set/update value=`{command,boardRef:{kind,id,revision},goal}`（goal 取 011-C 冻结值；budgetCeiling 仅在出现时写入）
- clear value=`{command:"clear",boardRef:{kind,id,revision}}`
- 成功只算一次 fingerprint。encoder invalid → `GOAL_INVALID`，fingerprint 计数=0

根闭集 `{ command, envelope }`：

- `command`：`set` | `update` | `clear`
- `set` / `update`：**必须** `prepareBoardSetGoalV1(envelope)`
- `clear`：**必须** `prepareBoardClearGoalV1(envelope)`
- extra / 未知 command / 缺键 → `GOAL_INVALID`
- 011-C/D 错误原样返回
- 不发 `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT` / `DEPENDENCY_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**`
- **禁止** `AtomicStore` / `store.commit` / `computeAtomicCommitFingerprint`

成功：

```text
{
  status: "ok",
  value: {
    kind: "task-board-entry",
    codecId: "task-board-entry-v1",
    command, boardRef, inputFingerprint,
    persistIntent: {
      schemaVersion: 1,
      kind, codecId, command, boardRef, inputFingerprint,
      set/update 含 goal
    }
  }
}
```

递归 freeze。

### 1.2 非目标

Store CAS；journal；replay；`goal-entry`；011 整页。

## 2. 必要背景与系统边界

A-40：Goal 是 Board 字段，不建第二 repository。BEH-016：同 key+同 fingerprint replay（replay 归后继 Store）。本刀只装配 persist-intent。架构 `classifyPath`：domain 可 import kernel 或同域。

## 3. 架构位置与调用链

```text
prepareBoardGoalPersistIntentV1({ command, envelope })
→ 根两键
→ set|update → 011-C；clear → 011-D
→ canonical + FRAME + sha256
→ freeze persist-intent
```

无 public facade。无 Promise。无 Port。无 Store。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-011-E.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/goal-persist-intent.ts
packages/sdk/test/fixtures/item-09/goal-persist-intent.v1.json
packages/sdk/test/item-09/p0/goal-persist-intent.test.ts
```

禁止改 011-A～D 产品函数体。禁止占用 `FX-ITEM-09-001`～`028`。禁止把 011 / 002 / 001 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `callback` / `grant` / `latest` / `owner` / `store` / `current`。

## 5. Contract

### CTR-ITEM-09-030

**Surface：** `packages/sdk/src/taskboard/domain/goal-persist-intent.ts#prepareBoardGoalPersistIntentV1`。无 public export。

**输入 / 输出：** closed `{ command, envelope }` → frozen persist-intent（kind/codec/fingerprint）。

**稳定错误：** `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID`。不发 `BOARD_REVISION_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-09-029`。011-D 回归。后继 Store CAS。不要冻 011 整页。

**版本：** `1`。Store commit / `goal-entry` / 标 011 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store commit、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。fingerprint 确定性：同一信封同一 digest。

## 7. 验收

`goal-persist-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-029",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-set` | command=set 合法信封 → `ok`，`kind=task-board-entry`，`codecId=task-board-entry-v1`，fingerprint `sha256:`+64 hex |
| `legal-clear` | command=clear 合法信封 → `ok`，persistIntent 无 `goal` |
| `extra-key` | 根 extra → `GOAL_INVALID` |
| `unknown-command` | command=`patch` → `GOAL_INVALID` |
| `empty-outcome` | set 且 outcome="" → `GOAL_INVALID` |
| `clear-with-goal` | clear 信封带 `goal` → `GOAL_INVALID` |

另证：同一 legal-set 两次 fingerprint 相等；源码必须调用 `prepareBoardSetGoalV1` 与 `prepareBoardClearGoalV1`；含 `sha256Digest` / `encodeCanonicalJsonValueV1`；不含 `AtomicStore` / `new Date` / `from "../../session` / `goal-entry` / `BOARD_REVISION_CONFLICT`。011-D 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/goal-persist-intent.test.ts packages/sdk/test/item-09/p0/clear-goal.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/goal-persist-intent.ts packages/sdk/test/item-09/p0/goal-persist-intent.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/goal-persist-intent.ts packages/sdk/test/fixtures/item-09/goal-persist-intent.v1.json packages/sdk/test/item-09/p0/goal-persist-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不 commit Store；必须调用 011-C/D；kind/codec/tag leftover 钉死
- [x] 合法 set/clear freeze；extra / 未知 command / 空 outcome / clear 带 goal 映射上表
- [x] 不改 011-C/D 产品；011 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store CAS / 发明 `goal-entry` / 把 011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。011 整页保持 blocked。
