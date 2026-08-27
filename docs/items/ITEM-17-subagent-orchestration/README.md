# ITEM-17-subagent-orchestration

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-17-001](./work-orders/WO-ITEM-17-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-17-001-A](./work-orders/WO-ITEM-17-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-17-001-B](./work-orders/WO-ITEM-17-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-17-001-C](./work-orders/WO-ITEM-17-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-17-001-D](./work-orders/WO-ITEM-17-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-17-001-E](./work-orders/WO-ITEM-17-001-E.md) | `ready` | `done` |
| 1F | [WO-ITEM-17-001-F](./work-orders/WO-ITEM-17-001-F.md) | `ready` | `done` |
| 1G | [WO-ITEM-17-001-G](./work-orders/WO-ITEM-17-001-G.md) | `ready` | `done` |
| 1LINK | [WO-ITEM-17-001-LINK](./work-orders/WO-ITEM-17-001-LINK.md) | `ready` | `done` |
| 1FANOUT | [WO-ITEM-17-001-FANOUT](./work-orders/WO-ITEM-17-001-FANOUT.md) | `ready` | `done` |
| 1BUDGET | [WO-ITEM-17-001-BUDGET](./work-orders/WO-ITEM-17-001-BUDGET.md) | `ready` | `done` |
| 1SPAWN | [WO-ITEM-17-001-SPAWN](./work-orders/WO-ITEM-17-001-SPAWN.md) | `ready` | `done` |
| 1CHAR | [WO-ITEM-17-001-CHAR](./work-orders/WO-ITEM-17-001-CHAR.md) | `ready` | `done` |
| 1RESULT | [WO-ITEM-17-001-RESULT](./work-orders/WO-ITEM-17-001-RESULT.md) | `ready` | `done` |
| 1COMMIT | [WO-ITEM-17-001-COMMIT](./work-orders/WO-ITEM-17-001-COMMIT.md) | `ready` | `done` |
| 1HANDLE | [WO-ITEM-17-001-HANDLE](./work-orders/WO-ITEM-17-001-HANDLE.md) | `ready` | `done` |
| 1TONE | [WO-ITEM-17-001-TONE](./work-orders/WO-ITEM-17-001-TONE.md) | `ready` | `done` |
| 1JOIN | [WO-ITEM-17-001-JOIN](./work-orders/WO-ITEM-17-001-JOIN.md) | `ready` | `done` |
| 1SNAP | [WO-ITEM-17-001-SNAP](./work-orders/WO-ITEM-17-001-SNAP.md) | `ready` | `done` |
| 1TIE | [WO-ITEM-17-001-TIE](./work-orders/WO-ITEM-17-001-TIE.md) | `ready` | `done` |
| 1QUOTA | [WO-ITEM-17-001-QUOTA](./work-orders/WO-ITEM-17-001-QUOTA.md) | `ready` | `done` |
| 1HOLD | [WO-ITEM-17-001-HOLD](./work-orders/WO-ITEM-17-001-HOLD.md) | `ready` | `done` |
| 1CURSOR | [WO-ITEM-17-001-CURSOR](./work-orders/WO-ITEM-17-001-CURSOR.md) | `ready` | `done` |
| 1LEASE | [WO-ITEM-17-001-LEASE](./work-orders/WO-ITEM-17-001-LEASE.md) | `ready` | `done` |
| 1RENEW | [WO-ITEM-17-001-RENEW](./work-orders/WO-ITEM-17-001-RENEW.md) | `ready` | `done` |
| 1RELEASE | [WO-ITEM-17-001-RELEASE](./work-orders/WO-ITEM-17-001-RELEASE.md) | `ready` | `done` |
| 1CHILD | [WO-ITEM-17-001-CHILD](./work-orders/WO-ITEM-17-001-CHILD.md) | `ready` | `done` |
| 1CLAIM | [WO-ITEM-17-001-CLAIM](./work-orders/WO-ITEM-17-001-CLAIM.md) | `ready` | `done` |
| 1SHIFT | [WO-ITEM-17-001-SHIFT](./work-orders/WO-ITEM-17-001-SHIFT.md) | `ready` | `done` |
| 1CONTROL | [WO-ITEM-17-001-CONTROL](./work-orders/WO-ITEM-17-001-CONTROL.md) | `ready` | `done` |
| 1INTERVENE | [WO-ITEM-17-001-INTERVENE](./work-orders/WO-ITEM-17-001-INTERVENE.md) | `ready` | `done` |
| 1RECEIPT | [WO-ITEM-17-001-RECEIPT](./work-orders/WO-ITEM-17-001-RECEIPT.md) | `ready` | `done` |
| 1INTENT | [WO-ITEM-17-001-INTENT](./work-orders/WO-ITEM-17-001-INTENT.md) | `ready` | `done` |
| 1FORK | [WO-ITEM-17-001-FORK](./work-orders/WO-ITEM-17-001-FORK.md) | `ready` | `done` |
| 1WAIT | [WO-ITEM-17-001-WAIT](./work-orders/WO-ITEM-17-001-WAIT.md) | `ready` | `done` |
| 1EVIDENCE | [WO-ITEM-17-001-EVIDENCE](./work-orders/WO-ITEM-17-001-EVIDENCE.md) | `ready` | `done` |
| 1RESOURCES | [WO-ITEM-17-001-RESOURCES](./work-orders/WO-ITEM-17-001-RESOURCES.md) | `ready` | `done` |
| 1SUMMARY | [WO-ITEM-17-001-SUMMARY](./work-orders/WO-ITEM-17-001-SUMMARY.md) | `ready` | `done` |
| 1STRUCT | [WO-ITEM-17-001-STRUCT](./work-orders/WO-ITEM-17-001-STRUCT.md) | `ready` | `done` |
| 1ANCHOR | [WO-ITEM-17-001-ANCHOR](./work-orders/WO-ITEM-17-001-ANCHOR.md) | `ready` | `done` |
| 2 | [WO-ITEM-17-002](./work-orders/WO-ITEM-17-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-17-003](./work-orders/WO-ITEM-17-003.md) | `incomplete` | `blocked` |
| 4 | [WO-ITEM-17-004](./work-orders/WO-ITEM-17-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-17-005](./work-orders/WO-ITEM-17-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-17-006](./work-orders/WO-ITEM-17-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-17-007](./work-orders/WO-ITEM-17-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-17-008](./work-orders/WO-ITEM-17-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-17-009](./work-orders/WO-ITEM-17-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-17-010](./work-orders/WO-ITEM-17-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-17-011](./work-orders/WO-ITEM-17-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-17-012-A](./work-orders/WO-ITEM-17-012-A.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-17-012-B](./work-orders/WO-ITEM-17-012-B.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-17-013](./work-orders/WO-ITEM-17-013.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-17-014](./work-orders/WO-ITEM-17-014.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-17-015](./work-orders/WO-ITEM-17-015.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-17-016-A](./work-orders/WO-ITEM-17-016-A.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-17-016-B](./work-orders/WO-ITEM-17-016-B.md) | `incomplete` | `blocked` |
| 19 | [WO-ITEM-17-017](./work-orders/WO-ITEM-17-017.md) | `incomplete` | `blocked` |
| 20 | [WO-ITEM-17-018](./work-orders/WO-ITEM-17-018.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`CTR-ITEM-17-059` 只冻结future P1 `collaboration-orchestration` strategy；尚无implementation WO、registry slot或production profile。当前九槽registry与ITEM-17成熟度不变，不能把serial/parallel/review-repair协议写成已装配能力。

`WO-ITEM-17-001-A` 已 `ready / done / accepted`：纯 Domain `classifyWorkerLeaseStateV1`（`active|released|lost`）。focused 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-013`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-B` 已 `ready / done / accepted`：纯 Domain `classifyWaitTargetStateV1`（`running|waiting|terminal|unavailable`）。focused 9/9，001-A 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-014`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-C` 已 `ready / done / accepted`：纯 Domain `classifySynthesisPolicyV1`（`require_all|allow_partial|fail_fast`）。focused 8/8，001-B 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-015`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-D` 已 `ready / done / accepted`：纯 Domain `classifyInterventionPermissionImpactV1`（`none|narrowing`）。focused 7/7，001-C 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-016`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-E` 已 `ready / done / accepted`：纯 Domain `classifyBranchStateV1`（`active|promoted|archived`）。focused 8/8，001-D 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-017`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-F` 已 `ready / done / accepted`：纯 Domain `classifySubagentResultOutcomeV1`（`completed|failed|cancelled|reconciliation_required`）。focused 9/9，001-E 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-018`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-G` 已 `ready / done / accepted`：纯 Domain `classifySynthesisResultStateV1`（`completed|failed|reconciliation_required`）。focused 8/8，001-F 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-17-019`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-17-001-LINK` 已 `ready / done / accepted`：Domain `validateParentLinkV1`。ParentLink 三键闭集，不 persist，不发明 fingerprint tag。focused 7/7，001-G 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-020` / `CTR-ITEM-17-026`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-17-001-FANOUT` 已 `ready / done / accepted`：Domain `validateSpawnFanoutV1`。P0 depth=1、concurrent=8。不 persist。不解 budget。focused 8/8，001-LINK 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-021` / `CTR-ITEM-17-027`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-17-001-BUDGET` 已 `ready / done / accepted`：Domain `validateSubagentBudgetV1`。闭集四键正安全整数 `1..9007199254740991`。不 persist。不发明 duration 墙。focused 8/8，001-FANOUT 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-022` / `CTR-ITEM-17-028`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-17-001-SPAWN` 已 `ready / done / accepted`：Domain `prepareSubagentSpawnV1`。CTR-001 必填五键信封，必须调用 LINK / BUDGET。不 persist。不发明 kind/codec/tag。focused 8/8，001-BUDGET 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-023` / `CTR-ITEM-17-029`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页标 ready。

`WO-ITEM-17-001-CHAR` 已 `ready / done / accepted`：Domain `validateSubagentSpawnCharacterV1`。闭集 SPAWN 五键 + `characterRef`。必须抽出 SPAWN 五键。`characterRef` leftover 钉 ExactRef `"character"`。`modelResolution` extra。`refinement` extra 仍为本刀 extra。JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。不解 persist / tag。不调用 LINK / BUDGET。不发明 `SUBAGENT_CHARACTER_INVALID`。缺 `characterRef` 不得退回 SPAWN。focused 12/12，001-SPAWN 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-024` / `CTR-ITEM-17-030`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-RESULT` 已 `ready / done / accepted`：Domain `validateSubagentResultEnvelopeCoreV1`。闭集 `{ schemaVersion, childRef, assignmentRef, outcome }`。必须抽出 `{ outcome }` 调用 001-F。`schemaVersion` leftover 钉数字 `1`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`assignmentRef` leftover 钉 ExactRef `"task-assignment"`。`evidenceRefs` / `resourceRefs` / `usage` extra。不解 persist / tag / 数组界。不调用 SPAWN / CHAR / LINK / BUDGET。不发明 `SUBAGENT_RESULT_INVALID`。001-F 合法 `{ outcome }` 对本刀非法。focused 12/12，001-F 回归 9/9，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-025` / `CTR-ITEM-17-031`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-COMMIT` 已 `ready / done / accepted`：Domain `validateSubagentResultCommitCoreV1`。闭集 `{ childRef, expectedRevision, envelope }`。必须抽出 nested `envelope` 调用 RESULT。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉正整数非 `-0`。`envelopeFingerprint` extra。不解 persist / tag / digest。不调用 001-F / SPAWN / CHAR。不发明 `SUBAGENT_COMMIT_INVALID`。RESULT 合法四键作为根对本刀非法。focused 12/12，001-RESULT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-026` / `CTR-ITEM-17-032`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-HANDLE` 已 `ready / done / accepted`：Domain `validateSubagentHandleCoreV1`。闭集 `{ childRef, childSessionRef, assignmentRef, state, replayed }`。三枚 ExactRef leftover。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。不解 persist / tag / 转移表。不调用 COMMIT / RESULT / SPAWN / CHAR。不发明 `SUBAGENT_HANDLE_INVALID`。COMMIT 合法三键对本刀非法。focused 12/12，001-COMMIT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-027` / `CTR-ITEM-17-033`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-TONE` 已 `ready / done / accepted`：Domain `validateSubagentSpawnToneV1`。闭集 SPAWN 五键 + `refinement`。必须抽出 SPAWN 五键。`refinement` leftover 钉字面 `off|on`。`characterRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。`modelResolution` extra。不解 persist / tag / 016 编排。不调用 CHAR / LINK / BUDGET。不发明 `SUBAGENT_TONE_INVALID`。SPAWN 合法五键对本刀非法。CHAR 合法六键对本刀非法。缺 `refinement` 不得退回 SPAWN。focused 12/12，001-SPAWN 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-028` / `CTR-ITEM-17-034`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-JOIN` 已 `ready / done / accepted`：Domain `validateSubagentSpawnJoinV1`。闭集 TONE 六键 + `characterRef`。必须抽出 TONE 六键。`characterRef` leftover 钉 ExactRef `"character"`。CHAR 已 leftover 钉 SPAWN+characterRef 兄弟信封；JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。`modelResolution` / `toolAllowlist` extra。不解 persist / leftover 钉 modelResolution / leftover 钉 toolAllowlist。不调用 CHAR / SPAWN / LINK / BUDGET / kernel `validateExactRef`。不发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。缺 `characterRef` 不得退回 TONE。TONE 合法六键对本刀非法。本刀合法七键对 TONE 非法。CHAR 合法六键对本刀非法。SPAWN 合法五键对本刀非法。禁止 wrapping CHAR leftover-pin refinement。禁止 dual-required。spawn 信封族 SPAWN / CHAR / TONE / JOIN 一起 wrap。focused 12/12，001-TONE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-051` / `CTR-ITEM-17-057`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 15-001 / 29-001 / 20-001 / 31-001 / 22-001-A / 21-001-A / 23-001-A / 28-001 / 16-001 / 18-001 / 19-001 / 09-003 / 10-005 标 ready。

`WO-ITEM-17-001-SNAP` 已 `ready / done / accepted`：Domain `validateSubagentSnapshotCoreV1`。闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` leftover 钉九字面。`parentLink` leftover 已由 001-TIE 领取。`budget` extra。不解 persist / tag / 转移表。不调用 HANDLE / LINK / BUDGET / SPAWN。不发明 `SUBAGENT_SNAPSHOT_INVALID`。HANDLE 合法五键对本刀非法。focused 13/13，001-HANDLE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-029` / `CTR-ITEM-17-035`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-TIE` 已 `ready / done / accepted`：Domain `validateSubagentSnapshotTieV1`。闭集 SNAP 六键 + `parentLink`。必须抽出 SNAP 六键。必须抽出 nested `parentLink` 调用 LINK。`budget` leftover 已由 001-QUOTA 领取。不解 persist / tag / digest。不调用 HANDLE / BUDGET / SPAWN。不发明 `SUBAGENT_TIE_INVALID`。SNAP 合法六键对本刀非法。缺 `parentLink` 不得退回 SNAP。focused 12/12，001-SNAP 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-030` / `CTR-ITEM-17-036`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-QUOTA` 已 `ready / done / accepted`：Domain `validateSubagentSnapshotQuotaV1`。闭集 TIE 七键 + `budget`。必须抽出 TIE 七键。必须抽出 nested `budget` 调用 BUDGET。`reservedUsage` extra。不解 persist / tag / digest。不调用 SNAP / LINK / HANDLE / SPAWN。不发明 `SUBAGENT_QUOTA_INVALID`。TIE 合法七键对本刀非法。缺 `budget` 不得退回 TIE。focused 12/12，001-TIE 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-031` / `CTR-ITEM-17-037`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-HOLD` 已 `ready / done / accepted`：Domain `validateSubagentSnapshotHoldV1`。闭集 QUOTA 八键 + `pendingRef`。必须抽出 QUOTA 八键。`pendingRef` leftover 钉 ExactRef `"pending"`。`eventCursor` leftover 已由 001-CURSOR 领取。不解 persist / tag / digest。不调用 TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_HOLD_INVALID`。QUOTA 合法八键对本刀非法。缺 `pendingRef` 不得退回 QUOTA。focused 13/13，001-QUOTA 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-032` / `CTR-ITEM-17-038`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-CURSOR` 已 `ready / done / accepted`：Domain `validateSubagentSnapshotCursorV1`。闭集 HOLD 九键 + `eventCursor`。必须抽出 HOLD 九键。`eventCursor` leftover 钉 identity UTF-8 `1..256`。`reservedUsage` extra。不解 persist / tag / digest。不调用 QUOTA / TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_CURSOR_INVALID`。HOLD 合法九键对本刀非法。缺 `eventCursor` 不得退回 HOLD。focused 12/12，001-HOLD 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-033` / `CTR-ITEM-17-039`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-LEASE` 已 `ready / done / accepted`：Domain `validateWorkerLeaseReceiptCoreV1`。闭集 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`。必须抽出 `{ state }` 调用 001-A。三枚 ExactRef leftover。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`expiresAt` leftover 钉 identity。`replayed` leftover 钉 boolean。`leaseMs` leftover 已由 001-RENEW 领取。不解 persist / tag / digest / Date。不调用 HANDLE / CURSOR / SPAWN。不发明 `SUBAGENT_LEASE_INVALID`。001-A 合法 `{ state }` 对本刀非法。缺 `fence` 不得退回 001-A。focused 14/14，001-A 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-034` / `CTR-ITEM-17-040`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-RENEW` 已 `ready / done / accepted`：Domain `validateWorkerRenewCommandV1`。闭集 `{ leaseRef, fence, leaseMs, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。不解 persist / tag / digest / Date。不调用 LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RENEW_INVALID`。LEASE 合法七键对本刀非法。focused 13/13，001-LEASE 回归 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-035` / `CTR-ITEM-17-041`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-RELEASE` 已 `ready / done / accepted`：Domain `validateWorkerReleaseCommandV1`。闭集 `{ leaseRef, fence, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`idempotencyKey` leftover 钉 identity。`terminalChildRevision` leftover 已由 001-CHILD 领取。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RELEASE_INVALID`。RENEW 合法四键对本刀非法。focused 13/13，001-RENEW 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-036` / `CTR-ITEM-17-042`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-CHILD` 已 `ready / done / accepted`：Domain `validateWorkerReleaseChildV1`。闭集 RELEASE 三键 + `terminalChildRevision`。必须抽出 RELEASE 三键。`terminalChildRevision` leftover 钉整数 `1..2147483647` 非 `-0`。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CHILD_INVALID`。RELEASE 合法三键对本刀非法。缺 `terminalChildRevision` 不得退回 RELEASE。focused 13/13，001-RELEASE 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-037` / `CTR-ITEM-17-043`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-CLAIM` 已 `ready / done / accepted`：Domain `validateWorkerClaimV1`。闭集 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`workerRef` leftover 钉 ExactRef `"worker"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。不解 persist / tag / digest / Date。不调用 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CLAIM_INVALID`。CHILD 合法四键对本刀非法。focused 14/14，001-CHILD 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-038` / `CTR-ITEM-17-044`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-SHIFT` 已 `ready / done / accepted`：Domain `validateSubagentMutationV1`。闭集 `{ childRef, expectedRevision, from, to, reasonCode }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`from`/`to` leftover 钉九字面。`reasonCode` leftover 钉 identity。不解 persist / tag / digest / Date / 转移表。不调用 CLAIM / HANDLE / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_SHIFT_INVALID`。CLAIM 合法五键对本刀非法。focused 14/14，001-CLAIM 回归 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-039` / `CTR-ITEM-17-045`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-CONTROL` 已 `ready / done / accepted`：Domain `validateSubagentControlReceiptCoreV1`。闭集 `{ childRef, previousState, state, revision, replayed }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`previousState`/`state` leftover 钉九字面。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`replayed` leftover 钉 boolean。数组 extra。不解 persist / tag / digest / Date / 数组界。不调用 SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_CONTROL_INVALID`。SHIFT 合法五键对本刀非法。focused 14/14，001-SHIFT 回归 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-040` / `CTR-ITEM-17-046`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-INTERVENE` 已 `ready / done / accepted`：Domain `validateInterventionPrepareCoreV1`。闭集 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`idempotencyKey` leftover 钉 identity。`action` extra。不解 persist / tag / digest / Date / action 联合。不调用 CONTROL / SHIFT / HANDLE / CLAIM。不发明 `SUBAGENT_INTERVENE_INVALID`。CONTROL 合法五键对本刀非法。focused 13/13，001-CONTROL 回归 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-041` / `CTR-ITEM-17-047`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-RECEIPT` 已 `ready / done / accepted`：Domain `validateInterventionReceiptCoreV1`。闭集 `{ ref, intentRef, childRef, revision, state, replayed }`。`ref` leftover 钉 ExactRef `"intervention-receipt"`。`intentRef` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / CONTROL / SHIFT / HANDLE。不发明 `SUBAGENT_RECEIPT_INVALID`。INTERVENE 合法四键对本刀非法。focused 13/13，001-INTERVENE 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-042` / `CTR-ITEM-17-048`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-INTENT` 已 `ready / done / accepted`：Domain `validateInterventionIntentCoreV1`。闭集 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`。必须抽出 `{ permissionImpact }` 调用 001-D。`ref` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`expiresAt` leftover 钉 identity。`actionFingerprint` extra。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / RECEIPT / CONTROL。不发明 `SUBAGENT_INTENT_INVALID`。001-D 合法 `{ permissionImpact }` 对本刀非法。focused 13/13，001-D 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-043` / `CTR-ITEM-17-049`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-FORK` 已 `ready / done / accepted`：Domain `validateSessionForkCommandCoreV1`。闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey }`。`sourceSessionRef` leftover 钉 ExactRef `"session"`。`contextInheritance` leftover 钉字面 `"none"`。`idempotencyKey` leftover 钉 identity。`anchorEventRef` leftover 已由 001-ANCHOR 验收。`all` / `anchored` 非法。不解 persist / tag / digest / Date / P1 继承。不调用 INTENT / 001-D / INTERVENE。不发明 `SUBAGENT_FORK_INVALID`。INTENT 合法六键对本刀非法。focused 13/13，001-INTENT 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-044` / `CTR-ITEM-17-050`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-WAIT` 已 `ready / done / accepted`：Domain `validateWaitInputTargetsV1`。闭集 `{ targets }`。`targets` leftover 钉 dense `1..8` unique ExactRef `"session"`。`timeoutMs` / `afterCursors` extra。不解 persist / tag / digest / Date / wait I/O。不调用 FORK / 001-B。不发明 `SUBAGENT_WAIT_INVALID`。FORK 合法三键对本刀非法。focused 13/13，001-FORK 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-045` / `CTR-ITEM-17-051`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001-EVIDENCE` 已 `ready / done / accepted`：Domain `validateSubagentResultEnvelopeEvidenceV1`。闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`。必须抽出 RESULT 四键。`evidenceRefs` leftover 钉 dense `0..64` ExactRef `"evidence"`。空数组合法。不发明 unique。`resourceRefs` / `usage` extra。不解 persist / digest。不发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID`。RESULT 合法四键对本刀非法。缺 `evidenceRefs` 不得退回 RESULT。focused 13/13，RESULT 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-046` / `CTR-ITEM-17-052`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-RESOURCES` 已 `ready / done / accepted`：Domain `validateSubagentResultEnvelopeResourcesV1`。闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs }`。必须抽出 EVIDENCE 五键。`resourceRefs` leftover 钉 dense `0..64` ExactRef `"result-resource"`。空数组合法。不发明 unique。`summary` / `usage` extra。不解 persist / digest。不发明 `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID`。EVIDENCE 合法五键对本刀非法。缺 `resourceRefs` 不得退回 EVIDENCE。focused 13/13，EVIDENCE 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-047` / `CTR-ITEM-17-053`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 标 ready。

`WO-ITEM-17-001-SUMMARY` 已 `ready / done / accepted`：Domain `validateSubagentResultEnvelopeSummaryV1`。闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`。必须抽出 RESOURCES 六键。`summary` leftover 钉 identity UTF-8 `0..8192`。空串合法。不解 Date。不做 redaction。`usage` extra。不解 persist / digest。不发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID`。RESOURCES 合法六键对本刀非法。缺 `summary` 不得退回 RESOURCES。focused 13/13，RESOURCES 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-048` / `CTR-ITEM-17-054`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 19-001 标 ready。

`WO-ITEM-17-001-STRUCT` 已 `ready / done / accepted`：Domain `validateSubagentResultEnvelopeStructuredV1`。闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }`。必须抽出 SUMMARY 七键。`structuredResultRef` leftover 钉 ExactRef `"result-resource"`。`usage` extra。不解 persist / digest。不发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID`。SUMMARY 合法七键对本刀非法。缺 `structuredResultRef` 不得退回 SUMMARY。focused 12/12，SUMMARY 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-049` / `CTR-ITEM-17-055`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 19-001 / 18-001 标 ready。

`WO-ITEM-17-001-ANCHOR` 已 `ready / done / accepted`：Domain `validateSessionForkCommandAnchorV1`。闭集 FORK 三键 + `anchorEventRef`。必须抽出 FORK 三键。`anchorEventRef` leftover 钉 ExactRef `"event"`。`all` / `anchored` extra。不解 persist / digest / P1 继承。不发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`。FORK 合法三键对本刀非法。缺 `anchorEventRef` 不得退回 FORK。focused 12/12，001-FORK 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-17-050` / `CTR-ITEM-17-056`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 09-001 / 20-001 / 16-001 / 29-001 标 ready。

`WO-ITEM-17-001` leftover remaining unique **KEEP_BLOCKED**（2026-08-24）：A～ANCHOR Domain 信封已关。wrapping leftover-pin `timeoutMs` / `afterCursors` / `action` 联合 / ControlReceipt 数组 / `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / CHAR leftover-pin refinement / `usage` / fingerprint digest / `all|anchored` **过薄或不能冻**（合同无 leftover 可钉闭集，或外国 ITEM-03/04/12/14/20 owner）。orchestration persist/CAS 仍缺，001 整页保持 `incomplete/blocked`。禁止再拆单函数微 WO。禁止 `001-TIMEOUT` 等新字母。不得占用 `FX-ITEM-17-001`～`051`。不得把 17-001 / 17-002 / 09-001 / 20-001 / 16-001 整页标 ready。详表见 [`WO-ITEM-17-001.md`](./work-orders/WO-ITEM-17-001.md) leftover remaining unique。

`WO-ITEM-17-018` 已 `ready / done`：R-F Subagent module-core 收口。生产文件收入 `core/{domain,index.ts}`；无 application/ports/adapter 空壳。topology `3/3`，item-17/p0 两次 `40/448`，`ARCHITECTURE_VALID`。不解冻 001 整页与 002～017，不进入 M2。
