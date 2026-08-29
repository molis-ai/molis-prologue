# ITEM-14-tool-runtime

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-14-001](./work-orders/WO-ITEM-14-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-14-002](./work-orders/WO-ITEM-14-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-14-003](./work-orders/WO-ITEM-14-003.md) | `ready` | `done` |
| 3B | [WO-ITEM-14-003-B](./work-orders/WO-ITEM-14-003-B.md) | `ready` | `done` |
| 4 | [WO-ITEM-14-004](./work-orders/WO-ITEM-14-004.md) | `ready` | `done` |
| 4A | [WO-ITEM-14-004-A](./work-orders/WO-ITEM-14-004-A.md) | `ready` | `done` |
| 4B | [WO-ITEM-14-004-B](./work-orders/WO-ITEM-14-004-B.md) | `ready` | `done` |
| 4C | [WO-ITEM-14-004-C](./work-orders/WO-ITEM-14-004-C.md) | `ready` | `done` |
| 5 | [WO-ITEM-14-005](./work-orders/WO-ITEM-14-005.md) | `ready` | `done` |
| 6 | [WO-ITEM-14-006](./work-orders/WO-ITEM-14-006.md) | `ready` | `done` |
| 6A | [WO-ITEM-14-006-A](./work-orders/WO-ITEM-14-006-A.md) | `ready` | `done` |
| 7 | [WO-ITEM-14-007](./work-orders/WO-ITEM-14-007.md) | `ready` | `done` |
| 7A | [WO-ITEM-14-007-A](./work-orders/WO-ITEM-14-007-A.md) | `ready` | `done` |
| 8 | [WO-ITEM-14-008](./work-orders/WO-ITEM-14-008.md) | `ready` | `blocked` |
| 8A | [WO-ITEM-14-008-A](./work-orders/WO-ITEM-14-008-A.md) | `ready` | `done` |
| 9 | [WO-ITEM-14-009-A](./work-orders/WO-ITEM-14-009-A.md) | `ready` | `done` |
| 10 | [WO-ITEM-14-009-B](./work-orders/WO-ITEM-14-009-B.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-14-010](./work-orders/WO-ITEM-14-010.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-14-011](./work-orders/WO-ITEM-14-011.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-14-012](./work-orders/WO-ITEM-14-012.md) | `ready` | `done` |
| 14 | [WO-ITEM-14-013](./work-orders/WO-ITEM-14-013.md) | `ready` | `done` |

`WO-ITEM-14-013` 已`ready / done / accepted`，Contract `ACCEPT 0/0/6`，implementation `ACCEPT 0/0/1`。`createM3ToolBrokerSourceV1` leftover-pin 10-010 authorized handle 与 13-012 command handle。不 execute、不写 composition。不得复用 CTR-ITEM-14-032。

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-14-001 已 `done / accepted`：纯 Domain manifest / attachment identity decode。focused 10/10，ITEM-05 回归绿，allowlist tsc 0。review Blocker/P1=`0/0`。不实现 registry、broker、execute 或 Host command。

WO-ITEM-14-002 leftover 现为 `ready / done`：registry 半边已 `done/accepted`；剩余唯一产品是 Runtime-scoped `FrozenModelToolBundleV1`。focused 12/12，registry 6/6，isolated tsc 0，`ARCHITECTURE_VALID`。`createToolFreezeService` 与 registration 同 codec；`freezeModelToolBundleV1` 必须调用 shipped `freeze` + `resolveForUse`。metadata-only，无 attachment。fixture `FX-ITEM-14-021` / `CTR-ITEM-14-027`。禁止 `002-A`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。不得把 03-010 / 12-005 / 14-003 整页标 ready。这不是 Host execute。

WO-ITEM-14-003（003-A）已 `ready / done / accepted`：prepare → Policy → scripted Effect → confirm/cancel。focused 见页内。不开放 execute/Host Tool。

`WO-ITEM-14-003-B` 已 `ready / done / accepted`：纯 Domain `transitionToolCallExecuteV1`（authorized 之后 dispatch/observe/settle/unknown）。focused 10/10，007-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-14-012`。不改 003-A 产品文件，不把 Host execute / 10-002 / 13-004 标 ready。

`WO-ITEM-14-006-A` 已 `done/accepted`：只读 `read-file` / `search-files` 消费已验收 `FileReadPort`。focused 16/16，001/002/003-A 回归 23/23。review Blocker/P1=`0/0`。

WO-ITEM-14-006 leftover write-file 已 `ready / done`：`createWriteFileBuiltin` duck-type 13-004 `FileWritePort` prepare→commit。focused 16/16，006-A 回归 16/16，`ARCHITECTURE_VALID`。fixture `FX-ITEM-14-017` / `CTR-ITEM-14-023`。

WO-ITEM-14-006 leftover remaining unique 现为 `ready / done`：`createRunCommandBuiltin` duck-type 13-006 `CommandPort.execute`。focused 17/17，write 16/16，read 16/16，isolated tsc 0，`ARCHITECTURE_VALID`。edit hunk / script Host / 14-004 第一波 / 14-009 五 factory bind 仍 out of scope。禁止 `006-B`。fixture `FX-ITEM-14-022` / `CTR-ITEM-14-028`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。不得把 12-005 / 03-010 / 13-007 整页标 ready。这不是 Host spawn / tree-kill / 第一波 dispatch。

`WO-ITEM-14-004-A` 已 `ready / done / accepted`：纯 Domain `classifyToolScheduleV1`（parallel / 同 lock FIFO 波次）。focused 11/11，001 回归 10/10，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-14-010`。不得把 004 整页或 13-004 / 10-002 / 12-005 标 ready。

`WO-ITEM-14-004-B` 已 `ready / done / accepted`：纯 Domain `classifyToolSiblingCancelV1`（`continue|cancel-siblings`）。focused 8/8，004-A 回归 11/11，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-14-013`。不得把 004 整页或 13-004 / 10-002 / 12-005 / 08-004 标 ready。

`WO-ITEM-14-004-C` 已 `ready / done`：纯 Domain `classifyToolCompletionOrderV1`（`commitRefs` 只按 `logicalIndex`；`occurredAtMs` 是已复制墙钟事实，不调 ClockPort）。focused 10/10，004-B 回归 8/8。fixture `FX-ITEM-14-015`。不得实现 journal persist / fingerprint。

WO-ITEM-14-004 leftover remaining unique 已 `ready / done`：前波全部 succeeded 后再 dispatch 下一波（CTR-ITEM-14-030 / FX-ITEM-14-024）。focused 14/14，schedule 11/11，`ARCHITECTURE_VALID`。`waves[0]` 仍只读。edit-file / script / journal 仍后继。禁止 `004-D`。不得把 12-005 / 13-007 / 03-010 整页标 ready。

`WO-ITEM-14-007-A` 已 `ready / done / accepted`：纯 Domain `classifyToolOutputPlacementV1`（32KiB inline / resource）。focused 9/9，004-A 回归 11/11，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-14-011`。

WO-ITEM-14-007 leftover 现为 `ready / done`：`createAskUserBuiltin` duck-type 10-004-C `persistOpenPendingV1`，只开普通 Pending。focused 11/11，007-A 回归 9/9，`ARCHITECTURE_VALID`。fixture `FX-ITEM-14-018` / `CTR-ITEM-14-024`。禁止 `007-B`。不得把 12-005 / 04-011 整页标 ready。这不是 observation persist。

WO-ITEM-14-005 leftover 现为 `ready / done`：`createWebFetchBuiltin` duck-type `web.fetch`，https 无 userinfo 才 fetch。focused 13/13，006-A 回归，`ARCHITECTURE_VALID`。fixture `FX-ITEM-14-019` / `CTR-ITEM-14-025`。禁止 `005-A`。不得占用 `FX-ITEM-14-003` / `004` / `005`。不得把 12-005 / 03-012 整页标 ready。这不是 Host 发网。

`WO-ITEM-14-008-A` 已 `ready / done / accepted`：纯 Domain `classifyWebSearchFreshnessV1`（`day|week|month|year`）。focused 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-14-014`。不得把 14-010 / 14-004 / 14-007 / 10-002 / 08-004 标 ready。

WO-ITEM-14-008 leftover unique 设计已冻、执行 `blocked`：`createToolSearchBuiltin` duck-type `catalog.list`，投影 metadata-only `{ref,title,effectClass}`（CTR-ITEM-14-031 / FX-ITEM-14-025）。父 Action 原为 P1/V1.x experimental；Core T-14 是并行 Tool 调度器，不是 catalog search。web-search HTTP / Provider / multimodal / parent-summary **诚实 out of scope**。禁止 `008-C`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005` / `006` / `014`。不得把 12-005 / 03-012 / 14-010 / 14-009-B 整页标 ready。这不是 Host 发网，也不是 execute handle。

WO-ITEM-14-009 leftover 五 factory bind 已 `ready / done`：testing `bindMockToolRuntimeV1` 调用 shipped 五个 create factory。fixture `FX-ITEM-14-020` / `CTR-ITEM-14-026`。

WO-ITEM-14-009 leftover remaining unique 现为 `ready / done`：bind 必须再调 shipped `createRunCommandBuiltin`。focused 14/14，run-command 17/17，isolated tsc 0，`ARCHITECTURE_VALID`。edit-file / script / 14-004 第一波 / public TestKit 仍 out of scope。禁止 `009-C`。fixture `FX-ITEM-14-023` / `CTR-ITEM-14-029`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。不得把 12-005 / 13-007 / 14-004 / 14-009-B 整页标 ready。这不是 public TestKit。

`WO-ITEM-14-012` 已 `ready / done`：Tool R-C module-core 收口。`core/{domain,application/tool-wave,ports/tool-snapshot,index.ts}` 成立；Admin/attachment/freeze/registry/catalog/broker 归 adapters；Domain/Broker/freeze ExactRef 走 Kernel decoder。topology `3/3`，item-14/p0 两次 `18/196`，ITEM-08 scripted-turn 换向通过，`ARCHITECTURE_VALID`。不解冻 008 leftover unique / 009-B / 010 / 011，不进入 M2。
