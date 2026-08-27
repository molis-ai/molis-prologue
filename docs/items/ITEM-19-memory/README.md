# ITEM-19-memory

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## 相关但不属于本 Item

- **自动长期提炼**（调度、批抽取、去重、scope 升格、auto_promote）：**[ITEM-34](../ITEM-34-memory-auto-refine/README.md)**（MEM-04b）。本 Item 仍是 Memory 唯一写入 owner；默认未启用提炼时长期写为 0。

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-19-001](./work-orders/WO-ITEM-19-001.md) | `incomplete` | `blocked` |
| 1A | [WO-ITEM-19-001-A](./work-orders/WO-ITEM-19-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-19-001-B](./work-orders/WO-ITEM-19-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-19-001-C](./work-orders/WO-ITEM-19-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-19-001-D](./work-orders/WO-ITEM-19-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-19-001-E](./work-orders/WO-ITEM-19-001-E.md) | `ready` | `done` |
| 1F | [WO-ITEM-19-001-F](./work-orders/WO-ITEM-19-001-F.md) | `ready` | `done` |
| 1G | [WO-ITEM-19-001-G](./work-orders/WO-ITEM-19-001-G.md) | `ready` | `done` |
| 1H | [WO-ITEM-19-001-H](./work-orders/WO-ITEM-19-001-H.md) | `ready` | `done` |
| 1I | [WO-ITEM-19-001-I](./work-orders/WO-ITEM-19-001-I.md) | `ready` | `done` |
| 1J | [WO-ITEM-19-001-J](./work-orders/WO-ITEM-19-001-J.md) | `ready` | `done` |
| 1INPUT | [WO-ITEM-19-001-INPUT](./work-orders/WO-ITEM-19-001-INPUT.md) | `ready` | `done` |
| 1OWNER | [WO-ITEM-19-001-OWNER](./work-orders/WO-ITEM-19-001-OWNER.md) | `ready` | `done` |
| 1DELETE | [WO-ITEM-19-001-DELETE](./work-orders/WO-ITEM-19-001-DELETE.md) | `ready` | `done` |
| 1SNAP | [WO-ITEM-19-001-SNAP](./work-orders/WO-ITEM-19-001-SNAP.md) | `ready` | `done` |
| 1REFS | [WO-ITEM-19-001-REFS](./work-orders/WO-ITEM-19-001-REFS.md) | `ready` | `done` |
| 1TIME | [WO-ITEM-19-001-TIME](./work-orders/WO-ITEM-19-001-TIME.md) | `ready` | `done` |
| 1STAMP | [WO-ITEM-19-001-STAMP](./work-orders/WO-ITEM-19-001-STAMP.md) | `ready` | `done` |
| 1TAGS | [WO-ITEM-19-001-TAGS](./work-orders/WO-ITEM-19-001-TAGS.md) | `ready` | `done` |
| 1BODY | [WO-ITEM-19-001-BODY](./work-orders/WO-ITEM-19-001-BODY.md) | `ready` | `done` |
| 1KEEP | [WO-ITEM-19-001-KEEP](./work-orders/WO-ITEM-19-001-KEEP.md) | `ready` | `done` |
| 2 | [WO-ITEM-19-002](./work-orders/WO-ITEM-19-002.md) | `incomplete` | `blocked` |
| 3 | [WO-ITEM-19-003](./work-orders/WO-ITEM-19-003.md) | `incomplete` | `blocked` |
| 3A | [WO-ITEM-19-003-A](./work-orders/WO-ITEM-19-003-A.md) | `ready` | `done` |
| 3B | [WO-ITEM-19-003-B](./work-orders/WO-ITEM-19-003-B.md) | `ready` | `done` |
| 3C | [WO-ITEM-19-003-C](./work-orders/WO-ITEM-19-003-C.md) | `ready` | `done` |
| 3D | [WO-ITEM-19-003-D](./work-orders/WO-ITEM-19-003-D.md) | `ready` | `done` |
| 4 | [WO-ITEM-19-004](./work-orders/WO-ITEM-19-004.md) | `incomplete` | `blocked` |
| 5 | [WO-ITEM-19-005](./work-orders/WO-ITEM-19-005.md) | `incomplete` | `blocked` |
| 6 | [WO-ITEM-19-006](./work-orders/WO-ITEM-19-006.md) | `incomplete` | `blocked` |
| 7 | [WO-ITEM-19-007](./work-orders/WO-ITEM-19-007.md) | `incomplete` | `blocked` |
| 8 | [WO-ITEM-19-008](./work-orders/WO-ITEM-19-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-19-009-A](./work-orders/WO-ITEM-19-009-A.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-19-009-B](./work-orders/WO-ITEM-19-009-B.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-19-010-A](./work-orders/WO-ITEM-19-010-A.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-19-010-B](./work-orders/WO-ITEM-19-010-B.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-19-011-A](./work-orders/WO-ITEM-19-011-A.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-19-011-B](./work-orders/WO-ITEM-19-011-B.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-19-012](./work-orders/WO-ITEM-19-012.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-19-013](./work-orders/WO-ITEM-19-013.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-19-001-A` 已 `ready / done / accepted`：纯 Domain `validateMemoryTagsV1`（最多 64 项、各 UTF-8 ≤128）。focused 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-009`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-B` 已 `ready / done / accepted`：纯 Domain `validateMemoryQueryLimitV1`（`limit 1..200`）。focused 7/7，001-A 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-010`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-C` 已 `ready / done / accepted`：纯 Domain `classifyMemoryQueryStrategyV1`（`keyword|full_text|vector|auto`）。focused 9/9，001-B 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-011`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-D` 已 `ready / done / accepted`：纯 Domain `classifyMemoryCandidateStateV1`（`prepared|accepted|rejected|expired`）。focused 9/9，001-C 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-012`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-E` 已 `ready / done / accepted`：纯 Domain `classifyMemoryEntryStateV1`（`active|tombstoned|purge_pending|purged`）。focused 9/9，001-D 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-013`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-F` 已 `ready / done / accepted`：纯 Domain `classifyMemoryScopeDeleteReasonV1`（`owner-request|scope-retention|policy-expiry`）。focused 8/8，001-E 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-014`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-G` 已 `ready / done / accepted`：纯 Domain `classifyMemoryArtifactRelationKindV1`（`evidence|source|derived-from|related`）。focused 9/9，001-F 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-015`。不得把 001 整页或 23-001-A / 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-H` 已 `ready / done / accepted`：纯 Domain `classifyMemoryExportRedactionProfileV1`（`standard|private`）。focused 7/7，001-G 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-016`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-I` 已 `ready / done / accepted`：纯 Domain `classifyMemoryExportIncludeContentV1`（`none|authorized`）。focused 7/7，001-H 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-017`。不得把 001 整页或 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-J` 已 `ready / done / accepted`：纯 Domain `validateMemoryScopeV1`（四变体 + ExactRef）。focused 13/13，001-I 回归 7/7，`ARCHITECTURE_VALID`。review Blocker/P1=`0/0`。fixture `FX-ITEM-19-018`。不得把 001 整页或 10-002 / 08-004 标 ready。

001-J 后合同纠偏已写入 CTR-ITEM-19-022（content 自有闭集、Memory 自有 `inputFingerprint`、list/query cursor 分叉）。`WO-ITEM-19-001-INPUT` 已 `ready / done / accepted`：同一 WO 内实现 content 闭集 + create/update `inputFingerprint`。focused 14/14，001-J 13/13，001-A 8/8。不 persist。不实现 cursor codec。001 整页仍 `incomplete/blocked`。下一步不是 001-K。不得把 001 / 10-002 / 08-004 标 ready。

`WO-ITEM-19-001-OWNER` 已 `ready / done / accepted`：owner 求交 + CAS + persist-intent 装配。focused 9/9，001-INPUT 14/14，001-J 13/13。不写 Host。不得冻 001-K。不得把 001 整页标 ready。

`WO-ITEM-19-001-DELETE` 已 `ready / done / accepted`：单条 delete fingerprint + CAS + `tombstoned` persist-intent。focused 7/7，001-OWNER 回归 9/9。不写 Host。不 purge。不得冻 001-K。不得把 001 / 003 整页标 ready。

`WO-ITEM-19-001-SNAP` 已 `ready / done / accepted`：Domain `validateMemorySnapshotCoreV1`。闭集 `{ schemaVersion, ref, state, revision, scope }`。必须抽出 `{ state }` 调用 001-E。必须抽出 nested `scope` 调用 001-J。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"memory"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`kind` / `artifactRefs` / `inputFingerprint` / `createdAt` extra。不解 persist / digest / Date。不发明 `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。001-E 合法 `{ state }` 对本刀非法。focused 13/13，001-J 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-026` / `CTR-ITEM-19-030`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 标 ready。不得冻 001-K。

`WO-ITEM-19-001-REFS` 已 `ready / done / accepted`：Domain `validateMemorySnapshotRefsV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs }`。必须抽出 SNAP 五键。`artifactRefs` leftover 钉 dense `0..128` ExactRef `"artifact"`。空数组合法。不发明 unique。`kind` / `inputFingerprint` / `createdAt` extra。不解 persist / digest / Date。不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`。不得冻 001-K。SNAP 合法五键对本刀非法。缺 `artifactRefs` 不得退回 SNAP。focused 13/13，SNAP 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-027` / `CTR-ITEM-19-031`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 标 ready。不得冻 001-K。

`WO-ITEM-19-001-TIME` 已 `ready / done / accepted`：Domain `validateMemorySnapshotTimeV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`。必须抽出 REFS 六键。`createdAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` / `updatedAt` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。REFS 合法六键对本刀非法。缺 `createdAt` 不得退回 REFS。focused 12/12，REFS 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-028` / `CTR-ITEM-19-032`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 标 ready。不得冻 001-K。

`WO-ITEM-19-001-STAMP` 已 `ready / done / accepted`：Domain `validateMemorySnapshotStampV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`。必须抽出 TIME 七键。`updatedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。TIME 合法七键对本刀非法。缺 `updatedAt` 不得退回 TIME。focused 12/12，TIME 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-029` / `CTR-ITEM-19-033`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 标 ready。不得冻 001-K。

`WO-ITEM-19-001-TAGS` 已 `ready / done / accepted`：Domain `validateMemorySnapshotTagsV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`。必须抽出 STAMP 八键。必须抽出 nested `{ tags }` 调用 001-A。不解 unique。`kind` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。STAMP 合法八键对本刀非法。缺 `tags` 不得退回 STAMP。focused 12/12，STAMP 回归 12/12，001-A 回归 8/8，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-030` / `CTR-ITEM-19-034`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 标 ready。不得冻 001-K。

`WO-ITEM-19-001-BODY` 已 `ready / done / accepted`：Domain `validateMemorySnapshotContentV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`。必须抽出 TAGS 九键。必须抽出 nested `content` 调用 INPUT `validateMemoryContentV1`。`kind` / `owner` / `retention` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。TAGS 合法九键对本刀非法。缺 `content` 不得退回 TAGS。focused 13/13，TAGS 回归 12/12，INPUT 回归 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-031` / `CTR-ITEM-19-035`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 / 20-001 标 ready。不得冻 001-K。

`WO-ITEM-19-001-KEEP` 已 `ready / done / accepted`：Domain `validateMemorySnapshotKeepV1`。闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`。必须抽出 BODY 十键。必须抽出 nested `retention` 走 `RetentionPolicy` 三变体。`kind` / `owner` / `inputFingerprint` extra。不解 persist / digest / Date。不发明 `MEMORY_KEEP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得 leftover 钉 `retention.days` max。不得冻 001-K。BODY 合法十键对本刀非法。缺 `retention` 不得退回 BODY。focused 13/13，BODY 回归 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-19-032` / `CTR-ITEM-19-036`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 001 整页或 10-002 / 08-004 / 20-001 标 ready。不得冻 001-K。

`WO-ITEM-19-003-A` 已 `ready / done / accepted`：OWNER persist-intent 写入 AtomicStore。focused 7/7，001-OWNER 回归 9/9。不 purge。不得把 003 整页标 ready。

`WO-ITEM-19-003-B` 已 `ready / done / accepted`：按 exact ref 读回 persist-intent。focused 8/8，003-A 回归 7/7。无 silent latest。不 purge、不 list。不得把 003 整页标 ready。

`WO-ITEM-19-003-C` 已 `ready / done / accepted`：raw list 窗口 + Host cursor 往返。focused 6/6，003-B 回归 8/8。不编解码 cursor。不 scope/states 过滤。不得把 003 整页标 ready。

`WO-ITEM-19-003-D` 已 `ready / done / accepted`：单条 tombstone persist-intent 写入 AtomicStore。focused 5/5，003-A 回归 7/7，001-DELETE 回归 7/7。不 purge。不得把 003 整页标 ready。

`WO-ITEM-19-013` 已 `ready / done`：R-E Memory module-core 收口。生产文件收入 `core/{domain,application,index.ts}`；无 ports/adapter 空壳。topology `3/3`，item-19/p0 两次 `25/233`，`ARCHITECTURE_VALID`。不解冻 001/002/004～012 父页，不进入 M2。
