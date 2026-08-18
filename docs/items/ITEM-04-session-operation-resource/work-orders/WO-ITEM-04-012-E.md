# WO-ITEM-04-012-E Session directory operation 分桶 / 计数半边

> 本页是 ACT-ITEM-04-012-A 的 **012-E** 唯一开工入口。实现者只读本页、CTR-ITEM-04-072、已验收 [`012-C`](./WO-ITEM-04-012-C.md)/[`012-D`](./WO-ITEM-04-012-D.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.5 分桶字面、已验收 OperationState 六字面。这是 directory 的 **计数分组半边**：一个 Operation `state` 恰好进一个 bucket；一组 state 累加三计数。**不** list repository、**不** lastActivity producer、**不** purge、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080` / `081`。字母是 **`E`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-E` / `CTR-ITEM-04-072` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `classifySessionDirectoryOperationBucketV1` + `compileSessionDirectoryOperationCountsV1`。**不覆盖** list/cursor/lastActivity/purge/012-A 整页 |
| 已完成前置 | 012-A §4.5 字面；003 OperationState 六字面已验收 |
| 直接后继 | lastActivity 公式；012-A directory 产品。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.5 + OperationState；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.5 三桶字面 + OperationState | **closed** |
| `02` directory list / read window / lastActivity producer | **out of scope** |
| `03` purge / Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-03` 的 **分组 / 计数公式**半边。owner-bound aggregate source 仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.5 已写死：

| bucket | OperationState |
|---|---|
| `active` | `prepared` \| `running` |
| `terminal` | `completed` \| `failed` \| `cancelled` |
| `reconciliationRequired` | `reconciliation_required` |

每个 Operation 恰好一桶。Attempt 不计数。计数 `0..9007199254740991`，overflow / corrupt 不 clamp，fail closed。

`classifySessionDirectoryOperationBucketV1({ schemaVersion:1, state })`：

- `state` 必须是上表六字面之一
- 合法 → `{ schemaVersion:1, bucket }`
- 未知字面 / extra-key / 缺字段 / `schemaVersion≠1` → `SESSION_INVALID`

`compileSessionDirectoryOperationCountsV1({ schemaVersion:1, states })`：

- `states` 是数组，元素为 data-descriptor 字符串
- 逐项分桶并累加 `active` / `terminal` / `reconciliationRequired`
- 空数组 → 三计数均为 `0`
- 任一元素非法 / 任一计数将超过 `9007199254740991` → `SESSION_INVALID`，不返回部分计数
- extra-key / 非数组 / `schemaVersion≠1` → `SESSION_INVALID`

禁止 `Date.now`。不 import `operation.ts` / `transitions.ts`。可复写六字面，不得改 003 产品。

### 1.1 非目标

list、cursor、lastActivity max、purge、Clock、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**` 与 `test/item-04/**`。本刀只提供公式，不读 repository。

## 3. 架构位置

```text
future directory window（本页不读）
→ compileSessionDirectoryOperationCountsV1({ states })
→ classifySessionDirectoryOperationBucketV1
→ { active, terminal, reconciliationRequired }
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-operation-counts.ts
packages/sdk/test/item-04/session-directory-operation-counts.test.ts
packages/sdk/test/fixtures/item-04/session-directory-operation-counts.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-E.md
```

禁止改 012-C/D 产品、`operation.ts`、`transitions.ts`、application、ports、roadmap。禁止占用 `FX-009` / `080` / `081`。

### 4.2 API

```ts
export type SessionDirectoryOperationBucketV1 =
  | "active"
  | "terminal"
  | "reconciliationRequired";

export function classifySessionDirectoryOperationBucketV1(input: unknown): ClassifyResult;
export function compileSessionDirectoryOperationCountsV1(input: unknown): CompileResult;
```

成功值递归 freeze。稳定错误仅 `SESSION_INVALID`。

## 5. Contract

### CTR-ITEM-04-072

**Surface：** Domain 上两函数。无 public export。

**输入 / 输出：** 六字面 → 三桶。`states` 数组 → 三计数。非法 / overflow → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-082`。后继 012-A directory。不得当 list 已通。

**版本：** `1`。改分桶字面 / clamp overflow / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。无 CAS。并发：纯函数。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-082",contractVersion:1,cases:[...]}`。

至少：

- 六字面各一条 classify
- `counts-mix`：`[prepared,running,completed,failed,cancelled,reconciliation_required]` → `2/3/1`
- `counts-empty`：`[]` → `0/0/0`
- `unknown-state` / `extra-key` → `SESSION_INVALID`

测试驱动 shipped 函数。`counts-mix` 期望写在 fixture，测试不得另写一套分桶表当 oracle。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-operation-counts.test.ts packages/sdk/test/item-04/session-purge-preview-digest.test.ts packages/sdk/test/item-04/session-purge-preview-expiry.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-operation-counts.ts packages/sdk/test/item-04/session-directory-operation-counts.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 六字面分桶正确；混合数组计数正确；非法 / extra-key = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。P2：overflow 在 JS 数组长度下不可 focused 构造，后继不得把本函数当 store 级 overflow oracle。主 Session 复跑 focused 11/11；012-C 7/7；012-D 8/8；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、改 003 转移表、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
