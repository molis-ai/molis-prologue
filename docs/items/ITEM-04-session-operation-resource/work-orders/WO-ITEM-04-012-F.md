# WO-ITEM-04-012-F Session directory lastActivity 公式半边

> 本页是 ACT-ITEM-04-012-A 的 **012-F** 唯一开工入口。实现者只读本页、CTR-ITEM-04-073、已验收 [`012-E`](./WO-ITEM-04-012-E.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.5 lastActivity 字面。这是 directory 的 **lastActivity 公式半边**：对调用方已证明相关的时间戳取 max。**不**读 repository、**不**证明 backlink、**不** list、**不** purge、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`～`082`。字母是 **`F`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-F` / `CTR-ITEM-04-073` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionDirectoryLastActivityV1`。**不覆盖** backlink producer、list、purge、012-A 整页 |
| 已完成前置 | 012-A §4.5 字面；012-E 计数公式 |
| 直接后继 | 012-A directory 产品。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.5 max 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.5 lastActivity 字面 | **closed** |
| `02` Session backlink / Event committed 证明 / read window | **out of scope** |
| `03` list / purge / Host / 12-005 / execute | **out of scope** |

本页关闭 `BLOCK-04-012-A-02` 的 **max 公式**半边。同一 window producer 仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.5 已写死：

```text
lastActivityAtMs = max(
  Session.updatedAtMs,
  every related Operation.updatedAtMs,
  every committed canonical Event.occurredAtMs
)
```

无 Operation/Event 时等于 `Session.updatedAtMs`。uncommitted / staged / foreign 不参与——本刀不鉴别，只吃调用方已过滤的数组。

`compileSessionDirectoryLastActivityV1` 闭集四键：

`schemaVersion, sessionUpdatedAtMs, operationUpdatedAtMs, eventOccurredAtMs`

- `schemaVersion` 恰好 `1`
- `sessionUpdatedAtMs` 整数 `0..9007199254740991`，拒绝 `-0`
- 两个数组：`Array.prototype`，元素为 data-descriptor 整数，同一范围，拒绝 `-0`
- 结果 = 三者全体的数值 max（session 标量必参与）
- 两数组皆空 → 结果等于 `sessionUpdatedAtMs`
- extra-key / 缺字段 / 非数组 / 非整数 / `schemaVersion≠1` / `title` / `cursor` / `purge` / `Date` → `SESSION_INVALID`

禁止 `Date.now`。不读 Event payload。不改 012-E。

### 1.1 非目标

backlink、committed 证明、list、cursor、purge、Clock、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**` 与 `test/item-04/**`。本刀只算 max。

## 3. 架构位置

```text
future directory window（本页不读）
→ 过滤 related Operation / committed Event
→ compileSessionDirectoryLastActivityV1
→ lastActivityAtMs
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-directory-last-activity.ts
packages/sdk/test/item-04/session-directory-last-activity.test.ts
packages/sdk/test/fixtures/item-04/session-directory-last-activity.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-F.md
```

禁止改 012-C/D/E 产品、`event.ts`、application、ports、roadmap。禁止占用 `FX-009` / `080`～`082`。

### 4.2 API

```ts
export function compileSessionDirectoryLastActivityV1(input: unknown): Result;
```

成功 `{ status:"ok", value:{ schemaVersion:1, lastActivityAtMs } }`。失败 `{ status:"error", code:"SESSION_INVALID" }`。递归 freeze。

## 5. Contract

### CTR-ITEM-04-073

**Surface：** Domain `compileSessionDirectoryLastActivityV1`。无 public export。

**输入 / 输出：** 四键 → `lastActivityAtMs`。非法 → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-083`。后继 012-A directory。不得当 backlink/list 已通。

**版本：** `1`。改 max 语义 / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。无 CAS。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-083",contractVersion:1,cases:[...]}`。

至少：

- `session-only`：两数组空 → 等于 `sessionUpdatedAtMs`
- `ops-max`：operation 更大
- `event-max`：event 更大
- `equal`：三者相等
- `bad-time` / `extra-key` → `SESSION_INVALID`

测试驱动 shipped 函数。合法期望写在 fixture；测试可用 `Math.max` 对 fixture 输入做独立核对，不得 import 被测模块生成 oracle。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-directory-last-activity.test.ts packages/sdk/test/item-04/session-directory-operation-counts.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-directory-last-activity.ts packages/sdk/test/item-04/session-directory-last-activity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] max 公式成立；空数组回退 session；非法 = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0`。补 `session-max` 行后 focused 8/8；012-E 回归 11/11；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要读 Event 正文、list、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
