# WO-ITEM-09-002-B Board TaskNodeDraft Domain（闭集，无 persist / fingerprint）

> 本页是 ACT-ITEM-09-002 的 **002-B** 唯一开工入口。实现者只读本页、CTR-ITEM-09-015、合同 `TaskNodeDraft`、已验收 [`002-A`](./WO-ITEM-09-002-A.md) 摘要界。这是一份可独立观察的 **Domain** 切片：闭集 node draft → 冻结 draft 或稳定错误。**不是** persist / journal。**不是** fingerprint tag。**不是** 001-D。**不是** classify 微 WO。**不得把 001 / 002 整页标 ready。** 不得改 002-A / 001-D 产品。不得占用 `FX-ITEM-09-001`～`013`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` 切片 `09-002-B` / `CTR-ITEM-09-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`（定点修 array 闭集读取后）；Blocker/P1/P2=`0/0/0`；focused 9/9 + 002-A 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M4` |
| 覆盖 | Domain `validateTaskNodeDraftV1`。**不覆盖** add-nodes 整命令、依赖边、Store、002 整页 |
| 已完成前置 | `WO-ITEM-09-002-A` `done/accepted`。本刀不调用 002-A / 001-D |
| 直接后继 | [`WO-ITEM-09-002-C`](./WO-ITEM-09-002-C.md) 领取 DependencyDraft 两键。leftover persist / journal / listNodes 仍开。001 / 002 整页仍 blocked |
| 迁移分类 | `适配复用` 合同 `TaskNodeDraft` + 002-A 摘要界 + 001-D `id` 长度；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 合同 `TaskNodeDraft` 六键 / 五 kind | **closed** |
| `02` persist / journal / fingerprint tag | **out of scope** |
| `03` add-nodes 数组 / `DependencyDraft` / 001-D | **out of scope** |
| `04` 001 / 002 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 002 leftover 的 **单条 node draft 闭集 Domain 半边**。persist / journal / listNodes 仍开。不把 001 / 002 标 ready。不发明 `prologue.taskboard.*` tag。

## 1. 功能与目标

给 add-nodes 一条同步 Domain 校验：closed `TaskNodeDraft` → 冻结 draft 或稳定错误。不写 Store，不算 digest，不读 `Date`。

- 根闭集：`clientNodeKey`、`kind`、`titleSummary`、`optional`、`inputResourceRefs`；可选 `assigneeRef`
- `clientNodeKey`：非空 string，长度 `1..64`（与 001-D node `id` 同一 leftover 界），无 NUL / unpaired surrogate
- `kind` ∈ `agent | tool | approval | checkpoint | synthesis`。未知字面 → `DEPENDENCY_INVALID`。不发明 `NODE_KIND_INVALID`
- `titleSummary`：非空 string，UTF-8 `1..1024`，无 NUL（002-A leftover 钉）
- `optional`：boolean（不是 `0`/`1`）
- `inputResourceRefs`：`Array.prototype`、dense、数据描述符；长度 `0..32`（001-D node 上限）；成员闭集 `{kind,id,revision}`，`kind="result-resource"`
- `assigneeRef` 若出现：闭集三键，`kind="character"`
- extra-key / accessor / 非 `Object.prototype` / 坏 ref / 空 key → `DEPENDENCY_INVALID`
- 不发明 `BOARD_INPUT_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID` / `NODE_TRANSITION_INVALID`
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `character/**`
- **禁止**调用 `reduceBoardDagV1` / `prepareBoardCreateV1` / `sha256Digest`

成功 `{ status:"ok", value:{ clientNodeKey, kind, titleSummary, optional, inputResourceRefs, assigneeRef? } }`，递归 freeze。

### 1.1 非目标

persist / CAS / journal / fingerprint；add-nodes 整命令；`DependencyDraft`；001-D；Goal；Exit Plan；002 整页。

## 2. 必要背景与系统边界

002 leftover 在 002-A 之后仍开 persist / journal / listNodes。add-nodes 要先有单条 draft 闭集，才能组数组+边。001-D 吃的是已编号 `id`+`state`，不是 `clientNodeKey`+`kind`。本刀不假装 001-D 能校验 draft。架构 `classifyPath` 只认 `taskboard/domain/`。

## 3. 架构位置与调用链

```text
validateTaskNodeDraftV1({ clientNodeKey, kind, titleSummary, optional, inputResourceRefs, assigneeRef? })
→ 根闭集
→ kind / key / 摘要 / optional / refs
→ freeze 或 DEPENDENCY_INVALID
```

无 public facade。无 Promise。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-09-taskboard-modes/contract.md
docs/items/ITEM-09-taskboard-modes/behavior.md
docs/items/ITEM-09-taskboard-modes/README.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-A.md
docs/items/ITEM-09-taskboard-modes/work-orders/WO-ITEM-09-002-B.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/taskboard/domain/node-draft.ts
packages/sdk/test/fixtures/item-09/node-draft.v1.json
packages/sdk/test/item-09/p0/node-draft.test.ts
```

禁止改 002-A / 001-D 产品。禁止占用 `FX-ITEM-09-001`～`013`。禁止把 001 / 002 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键：`execute` / `path` / `cursor` / `fingerprint` / `callback` / `grant` / `id` / `state` / `latest` / `owner` / `boardRef`。

## 5. Contract

### CTR-ITEM-09-015

**Surface：** `packages/sdk/src/taskboard/domain/node-draft.ts#validateTaskNodeDraftV1`。无 public export。

**输入 / 输出：** closed `TaskNodeDraft` → frozen draft。

**稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-09-014`。002-A 回归。后继 002 add-nodes。不要冻 002 整页。

**版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。

## 7. 验收

`node-draft.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-09-014",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-agent` | 五必填键合法 → `ok`，`kind=agent` |
| `extra-key` | 根 extra → `DEPENDENCY_INVALID` |
| `unknown-kind` | `kind=worker` → `DEPENDENCY_INVALID` |
| `empty-key` | `clientNodeKey=""` → `DEPENDENCY_INVALID` |
| `optional-number` | `optional=1` → `DEPENDENCY_INVALID` |

另证：合法 `assigneeRef` 原样回写；源码不含 `reduceBoardDagV1` / `prepareBoardCreateV1` / `sha256Digest` / `new Date` / `AtomicStore` / `from "../../session` / `from "../../host`。002-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/node-draft.test.ts packages/sdk/test/item-09/p0/board-create.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/domain/node-draft.ts packages/sdk/test/item-09/p0/node-draft.test.ts
git diff --check -- packages/sdk/src/taskboard/domain/node-draft.ts packages/sdk/test/fixtures/item-09/node-draft.v1.json packages/sdk/test/item-09/p0/node-draft.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；I/O=0；不 persist；不算 SHA；不发明 fingerprint
- [x] 合法 draft → freeze；extra-key / 未知 kind / 空 key / `optional=1` 为 `DEPENDENCY_INVALID`
- [x] 不改 002-A / 001-D 产品；001 / 002 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 Store / journal / fingerprint / add-nodes 整命令，或把 001 / 002 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。002 整页保持 blocked。
