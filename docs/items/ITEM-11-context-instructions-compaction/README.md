# ITEM-11-context-instructions-compaction

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-11-001](./work-orders/WO-ITEM-11-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-11-001-A](./work-orders/WO-ITEM-11-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-11-001-B](./work-orders/WO-ITEM-11-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-11-001-C](./work-orders/WO-ITEM-11-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-11-001-D](./work-orders/WO-ITEM-11-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-11-001-E](./work-orders/WO-ITEM-11-001-E.md) | `ready` | `done` |
| 2 | [WO-ITEM-11-002](./work-orders/WO-ITEM-11-002.md) | `incomplete` | `blocked` |
| 2A | [WO-ITEM-11-002-A](./work-orders/WO-ITEM-11-002-A.md) | `ready` | `done` |
| 2B | [WO-ITEM-11-002-B](./work-orders/WO-ITEM-11-002-B.md) | `ready` | `done` |
| 3 | [WO-ITEM-11-003](./work-orders/WO-ITEM-11-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-11-004](./work-orders/WO-ITEM-11-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-11-005](./work-orders/WO-ITEM-11-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-11-006](./work-orders/WO-ITEM-11-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-11-007-A](./work-orders/WO-ITEM-11-007-A.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-11-007-B](./work-orders/WO-ITEM-11-007-B.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-11-008](./work-orders/WO-ITEM-11-008.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-11-009](./work-orders/WO-ITEM-11-009.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-11-001-A` 已 `ready / done / accepted`：纯 Domain `reduceContextPackV1`（tiers/order/required overflow）。focused 12/12，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-11-008`。不得把 001 整页或 08-004 / 13-004 标 ready。

`WO-ITEM-11-001-B` 已 `ready / done / accepted`：纯 Domain `classifyContextClassificationV1`（`system|private|untrusted|public`）。focused 9/9，001-A 回归 12/12，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-11-010`。不得把 001 整页或 08-004 / 13-004 标 ready。

`WO-ITEM-11-001-C` 已 `ready / done / accepted`：纯 Domain `classifyContextProvenanceKindV1`（`explicit-resource|authorized-root|memory|transcript|rule`）。focused 10/10，001-B 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-11-011`。不得把 001 整页标 ready。

`WO-ITEM-11-001-D` 已 `ready / done / accepted`：Domain `validateTokenCountResultV1`。闭集三键。负数 / 溢出发 `TOKEN_COUNT_OVERFLOW`。未知 quality / extra-key 发 `CONTEXT_PACK_INPUT_INVALID`。不调 Port。不 persist。focused 9/9，001-C 回归 10/10，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-11-012` / `CTR-ITEM-11-017`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 / 009 整页标 ready。

`WO-ITEM-11-001-E` 已 `ready / done / accepted`：内部 `buildPreparedContextPackV1` 只消费已经授权、已经计数的 metadata candidates，复用 accepted 001-A/B/C/D，交付确定性 entry refs、ordered prepared entries、omissions 与 fingerprints。focused 5 files / 60 tests、isolated strict TypeScript、architecture 与 scoped diff 均通过；fresh review Blocker/P1/P2=`0/0/0`。无 source/path/body read、无 TokenizerPort、无 Session/Operation CAS、无 persist/public/composition。它不关闭父 001；最终 `ContextPackSnapshot` 仍等待 Tokenizer 类型、system-tooling/rule/ignore receipts 与 single-writer Session Contract。

2026-08-24 leftover 核对（001-E 之后）：父 001 **KEEP_BLOCKED**。wrapping leftover-pin 001-E 当最终 snapshot / TokenizerPort / `TokenCountReceipt` / `context-budget.ts` **过薄**。禁止 `001-F`。不得把 001 / 009 整页标 ready。

`WO-ITEM-11-002-A` 已 `ready / done / accepted`：纯 Domain `classifyContextRuleModeV1`（`always|auto|glob|manual`）。focused 9/9，001-A 回归 12/12，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-11-009`。不得把 002 整页或 08-004 / 13-004 标 ready。

`WO-ITEM-11-002-B` 已 `ready / done / accepted`：内部 `resolveContextRulesV1` 只消费已经授权、已经分类的 rule snapshots，复用 accepted 002-A，交付 nested precedence（scope / four-mode 注入 / 同目录冲突 / 更深覆盖）与两枚确定性 fingerprint。focused 28/28，002-A 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`，fresh review Blocker/P1=`0/0`。无 path/body read、无 glob dialect、无 TokenizerPort、无 Session CAS、无 persist/public/composition。它不关闭父 002；instruction-loader / glob dialect / auto matcher / `FX-ITEM-11-002` 仍后继。禁止 `002-C` 本轮。不得把 002 / 001 整页标 ready。
