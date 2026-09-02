# ITEM-09 TaskBoard Modes Behavior

## 1. Board readiness

Readiness 与 failure propagation 只由 committed Plan snapshot中的 `DependencyFailurePolicy` 决定。Runtime 不能根据 prompt、worker数或错误文案选策略。Board business fact 由 ACT-002 以一个 authoritative AtomicStore CAS 提交，并在同一 Board envelope 保留有界 event intent；journal append/sequence/cursor/filter/digest/subscription完整性只经 ITEM-04 foreign adapter。TaskBoard只消费 verified opaque receipt/event，不复制或解码 foreign cursor/digest。两者不是同一个物理 transaction；commit 后 append 前崩溃必须从 retained intent 幂等补发，不能重做 Board mutation，也不能建立第二 outbox/journal。

`WO-ITEM-09-001-A` 已验收 Domain 三字面：`fail-dependents` / `cancel-dependents` / `block-dependents`。persist / event 组合只归 002。

`WO-ITEM-09-001-B` 已验收 Domain `limit 1..500`。afterCursor / subscribe 仍归 002。

`WO-ITEM-09-001-C` 已验收 Domain `plan|build`。`ask/debug` 为 `MODE_UNAVAILABLE`。Host/Policy 求交 / Exit Plan 仍归 004/005。

`WO-ITEM-09-001-D` 已验收 Domain `reduceBoardDagV1`（cycle / readiness / 三政策传播）。调用 001-A，不重写字面分类。running-node cancel 仍归 ITEM-08。它已关闭 pure ACT-001；persist / Board service / query / event 只归 002，不再是 001 leftover。

ACT-002 的三项 owner blocker 已关闭：Run root只经注入的 ITEM-08-012 exact read seam；Board source只经 ITEM-04-005-A accepted generic seam；codec/snapshot/CAS/migration只归 002，011-F/G降为 Goal consumer。`WO-ITEM-09-002` 已 `ready/ready`，但 public export和真实 ITEM-04 composition adapter不在本刀，不能把 scripted Port测试报告成 production binding。

authoritative row每次只保留当前 revision的 `lastMutation` full intent。CAS成功后必须同步幂等 append；foreign adapter验证 stream/event/digest/sequence/cursor后只返回 opaque cursor，TaskBoard只校验 closed visible shape和Board business relation。same retry及任意后继 mutation先重放该 intent。append失败时 Board不回滚，稳定 `RECONCILIATION_REQUIRED`；没有 projected marker、第二 outbox或第二 journal。Application只在aggregate/canonical/payload/wire cap通过、真正尝试新CAS前采 exact `ClockReading` 一次，caller不能传 acceptedAt或随机 identity；VirtualClock fingerprint是 `virtual-clock:...` 字符串，不是 Digest。

legacy Goal wire 与 `recordType="board-snapshot"` wire由同一 strict codec互斥识别，decode不升级。create先 validation→derive boardId→Store get；authoritative replay/drain不读 Run source，只有 absent/adoption才经 accepted Run read取得 seed。deterministic board id与物理/legacy row id exact相等时才原行 lazy CAS adoption；物理 revision只供 Store CAS，新 snapshot/ref独立从1开始且不保存 migration metadata。Goal-only/mutate/普通 Board query无 runRef不得猜，`BOARD_MIGRATION_REQUIRED`、write=0；但合法 legacy Goal exact-read继续返回 accepted原 persistIntent。旧 writer见新 envelope因 extra `recordType` fail closed。

node ref使用 `node_`+64hex且不会直接传给 accepted reducer；application以唯一 `clientNodeKey↔node ref id` 双向 map编译 dependency，再把 reducer输出反向写回。图编辑先将无 incoming的 not-started node规范为ready；direct与reducer同轮修改revision只+1。terminal Board拒绝所有新 mutation；Goal存在且 reducer raw result为succeeded时精确保持waiting，由ACT-012后续验证，ACT-002不写Goal verification投影。

canonical Board event kind/payload kind固定 `taskboard.board_mutation`。cancel reasonCode是bounded任意文本，只留在snapshot/fingerprint，不进入safe payload。parent canonical limits为 `8192 nodes/1MiB`，完整容纳 accepted worst-case `596864 bytes / 4618 nodes`进入 combined cap评估；这不保证所有 Domain maxima组合落盘，all-max `1112400`-byte envelope必须拒绝。Board总量 `32 nodes/64 dependencies`、new envelope combined wire `1MiB`、payload `16KiB`，超限统一 `BOARD_LIMIT_EXCEEDED` 且新 Clock/CAS/append为0。Store wire retained fact只含 TaskBoard-owned `BoardEventIntentV1`，不含 foreign canonical intent。Store commit固定 `idempotencyKey=mutationId`，commit fingerprint只由`computeAtomicCommitFingerprint(core)`产生。

`subscribe`同步只验closed input、真实 live `AbortSignal` brand和already-aborted，并返回 frozen lazy AsyncIterable；首次`next()`才执行authoritative read→retained drain→Port open。read/drain/open的稳定或unknown失败只产一个frozen error item后永久done；concurrent `next`、`return`、abort只允许首个terminal cause生效，Store/drain迟到结果不发event，Port open调用栈内或after-open终止只cleanup inner一次。Signal保留exact identity，不freeze/copy/read reason。`listNodes.states`缺省规范为frozen `[]`并用accepted validator的exact `{states,boardRef,limit}`三键调用；`get/getGoal/listNodes`的malformed、Store known/unknown、legacy和Goal absent均走WO-002 §4.6 closed mapping，不throw/reject raw cause。

以下 002-A～M 的“不得把002整页标ready”逐句保留各子切片验收时语境；当前由上述父 WO `ready/ready` 结论取代，不再是状态 blocker。

`WO-ITEM-09-002-A` 只证明 CreateBoard 命令闭集 Domain：必须调用 001-A；成功 `boardState=created` 且 `revision=1`。不写 Store。不调用 001-D。不发明 fingerprint tag。不得把 002 整页标 ready。fixture `FX-ITEM-09-013`。

`WO-ITEM-09-002-B` 只证明 TaskNodeDraft 闭集 Domain。不写 Store。不发明 fingerprint tag。不调用 001-D。不得把 002 整页标 ready。fixture `FX-ITEM-09-014`。

`WO-ITEM-09-002-C` 只证明 DependencyDraft 两键闭集 Domain。不写 Store。不发明 fingerprint tag。不调用 001-D / 002-B。不得把 002 整页标 ready。fixture `FX-ITEM-09-015`。

`WO-ITEM-09-002-D` 只证明 add-nodes 命令闭集 Domain。必须调用 002-B/C。不写 Store。不发明 fingerprint tag。不调用 001-D。不得把 002 整页标 ready。fixture `FX-ITEM-09-016`。

`WO-ITEM-09-002-E` 只证明 replace-dependencies 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不调用 001-D。不发 `BOARD_CYCLE`。不得把 002 整页标 ready。fixture `FX-ITEM-09-017`。

`WO-ITEM-09-002-F` 只证明 start-node 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不读当前 NodeState。不发 `NODE_TRANSITION_INVALID`。不得把 002 整页标 ready。fixture `FX-ITEM-09-018`。

`WO-ITEM-09-002-G` 只证明 complete-node 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不读当前 NodeState。不发 `NODE_TRANSITION_INVALID`。不得把 002 整页标 ready。fixture `FX-ITEM-09-019`。

`WO-ITEM-09-002-H` 只证明 fail-node 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不读当前 NodeState。不发 `NODE_TRANSITION_INVALID`。不得把 002 整页标 ready。fixture `FX-ITEM-09-020`。

`WO-ITEM-09-002-I` 只证明 cancel-node 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不解 cancel-board。不读当前 NodeState。不发 `NODE_TRANSITION_INVALID`。不得把 002 整页标 ready。fixture `FX-ITEM-09-021`。

`WO-ITEM-09-002-J` 只证明 cancel-board 命令闭集 Domain。不写 Store。不发明 fingerprint tag。不读当前 BoardState。不发 `NODE_TRANSITION_INVALID`。不得把 002 整页标 ready。fixture `FX-ITEM-09-022`。

`WO-ITEM-09-003-A` 只证明 Plan 图个数量纲：`nodes 0..32`、`dependencies 0..64`。超长是 `PLAN_TOO_LARGE`。不验成员 draft。不写 Store。不得把 003 整页标 ready。fixture `FX-ITEM-09-023`。

`WO-ITEM-09-003-B` 已验收 Plan 图成员解码：必须调用 003-A / 002-B / 002-C。超长仍 `PLAN_TOO_LARGE`。环为 `BOARD_CYCLE`。不解 ingest 整命令。不 persist。不得把 003 整页标 ready。fixture `FX-ITEM-09-032`。

`WO-ITEM-09-003-D` 冻结 Plan ingest 003-C+turnRef 信封：闭集 003-C 三键 + `turnRef`。必须抽出 003-C 三键调用 `validatePlanIngestRunV1`。不得把 `turnRef` 喂给 003-C。003-C 合法三键缺 `turnRef` 为 `PLAN_INVALID`。本刀合法四键对 003-C 非法。`turnRef` leftover 钉 ExactRef `"agent-turn"`。`planResourceRef` extra。缺 `turnRef` 不得退回 003-C。不解 persist / digest / Policy。不调用 003-B / 002-A / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_TURN_INVALID`。禁止 wrapping 003-B leftover-pin turnRef。不得把 003 整页标 ready。fixture `FX-ITEM-09-034`。

`WO-ITEM-09-003-E` 冻结 Plan ingest 003-D+planResourceRef 信封：闭集 003-D 四键 + `planResourceRef`。必须抽出 003-D 四键调用 `validatePlanIngestTurnV1`。不得把 `planResourceRef` 喂给 003-D。003-D 合法四键缺 `planResourceRef` 为 `PLAN_INVALID`。本刀合法五键对 003-D 非法。`planResourceRef` leftover 钉 ExactRef `"result-resource"`。`planHash` extra。缺 `planResourceRef` 不得退回 003-D。缺 `turnRef` 不得 wrapping 003-C leftover-pin planResourceRef。不解 persist / digest / Policy。不调用 003-C / 003-B / 002-A / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_RESOURCE_INVALID`。禁止 wrapping 003-C leftover-pin planResourceRef。不得把 003 整页标 ready。fixture `FX-ITEM-09-035`。

`WO-ITEM-09-003-F` 冻结 Plan ingest 003-E+failurePolicy 信封：闭集 003-E 五键 + `failurePolicy`。必须抽出 003-E 五键调用 `validatePlanIngestResourceV1`。不得把 `failurePolicy` 喂给 003-E。只把 `{ failurePolicy }` 交给 `classifyBoardFailurePolicyV1`。003-E 合法五键缺 `failurePolicy` 为 `PLAN_INVALID`（不得退回 003-E，也不得改成 `FAILURE_POLICY_INVALID`）。本刀合法六键对 003-E 非法。`failurePolicy` leftover 钉 closed-literal 三字面。`planHash` extra。缺 `planResourceRef` 不得 wrapping 003-D leftover-pin failurePolicy。LEGAL_D + `failurePolicy` 缺 `planResourceRef` 为本刀 `PLAN_INVALID`。非法字面 / 空串为 `FAILURE_POLICY_INVALID`。002-A 已 leftover 钉 CreateBoard `failurePolicy` 兄弟信封；本刀抽出 003-E，不是 wrapping 002-A leftover-pin failurePolicy。不解 persist / digest / budget / idempotencyKey。不调用 003-D / 003-C / 003-B / 002-A / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`。禁止 wrapping 003-D leftover-pin failurePolicy。禁止 wrapping 002-A leftover-pin failurePolicy。不得 leftover 钉 planHash / budget / persist / idempotencyKey。不得把 003 整页标 ready。fixture `FX-ITEM-09-036`。

`WO-ITEM-09-003-G` 冻结 Plan ingest 003-F+idempotencyKey 信封：闭集 003-F 六键 + `idempotencyKey`。必须抽出 003-F 六键调用 `validatePlanIngestPolicyV1`。不得把 `idempotencyKey` 喂给 003-F。003-F 合法六键缺 `idempotencyKey` 为 `PLAN_INVALID`（不得退回 003-F）。本刀合法七键对 003-F 非法。`idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查，不调用 002-A 产品。`planHash` extra。缺 `failurePolicy` 不得 wrapping 003-E leftover-pin idempotencyKey。LEGAL_E + `idempotencyKey` 缺 `failurePolicy` 为本刀 `PLAN_INVALID`。空串 / 超长 / NUL / unpaired surrogate 为 `PLAN_INVALID`。002-A 已 leftover 钉 CreateBoard `idempotencyKey` 兄弟信封；本刀抽出 003-F，不是 wrapping 002-A leftover-pin idempotencyKey。不解 persist / digest / budget。不调用 003-E / 003-D / 003-C / 003-B / 002-A / 001-A / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`。禁止 wrapping 003-E leftover-pin idempotencyKey。禁止 wrapping 002-A leftover-pin idempotencyKey。不得 leftover 钉 planHash / budget / persist。不得把 003 整页标 ready。fixture `FX-ITEM-09-037`。

`WO-ITEM-09-003-H` 冻结 Plan ingest 003-G+planHash 信封：闭集 003-G 七键 + `planHash`。必须抽出 003-G 七键调用 `validatePlanIngestIdempotencyV1`。不得把 `planHash` 喂给 003-G。003-G 合法七键缺 `planHash` 为 `PLAN_INVALID`（不得退回 003-G）。本刀合法八键对 003-G 非法。`planHash` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查，不算 digest。`budget` extra。缺 `idempotencyKey` 不得 wrapping 003-G leftover-pin planHash。LEGAL_F + `planHash` 缺 `idempotencyKey` 为本刀 `PLAN_INVALID`。空串 / 超长 / NUL / unpaired surrogate 为 `PLAN_INVALID`。不解 persist / digest tag / budget。不调用 003-F / 003-E / 002-A / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`。禁止 wrapping 003-G leftover-pin planHash。禁止 wrapping 002-A leftover-pin planHash。不得 leftover 钉 budget / persist / digest tag。不得把 003 整页标 ready。fixture `FX-ITEM-09-041`。

`WO-ITEM-09-003-I` 冻结 Plan ingest 003-H+budget 信封：闭集 003-H 八键 + `budget`。必须抽出 003-H 八键调用 `validatePlanIngestHashV1`。不得把 `budget` 喂给 003-H。003-H 合法八键缺 `budget` 为 `PLAN_INVALID`（不得退回 003-H）。本刀合法九键对 003-H 非法。`budget` leftover 钉 AgentBudget 四必填维 + 可选 `maxCostMicrounits`。维界同 011-B。`persist` extra。缺 `planHash` 不得 wrapping 003-H leftover-pin budget。LEGAL_G + `budget` 缺 `planHash` 为本刀 `PLAN_INVALID`。越界 / `-0` / 缺必填维为 `PLAN_INVALID`。不解 persist / digest tag。不调用 003-G / 011-B / `agent/**`。不发明 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`。禁止 wrapping 003-H leftover-pin budget。禁止 wrapping 011-B leftover-pin budgetCeiling。不得 leftover 钉 persist / digest tag。不得把 003 整页标 ready。fixture `FX-ITEM-09-042`。

`WO-ITEM-09-003-J` 冻结 Plan ingest 003-I+boardRef 信封：闭集 003-I 九键 + `boardRef`。必须抽出 003-I 九键调用 `validatePlanIngestBudgetV1`。不得把 `boardRef` 喂给 003-I。003-I 合法九键缺 `boardRef` 为 `PLAN_INVALID`（不得退回 003-I）。本刀合法十键对 003-I 非法。`boardRef` leftover 钉 ExactRef `"task-board"`。002-L 已 leftover 钉 listNodes `boardRef` 兄弟信封；本刀抽出 003-I，不是 wrapping 002-L leftover-pin boardRef。`expectedBoardRevision` extra。缺 `budget` 不得 wrapping 003-I leftover-pin budget。LEGAL_H + `boardRef` 缺 `budget` 为本刀 `PLAN_INVALID`。002-L 合法两键对本刀非法。错误 kind / revision `0` / `-0` / 空 id 为 `PLAN_INVALID`。不解 persist / digest tag。不调用 003-H / 002-L / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`。禁止 wrapping 003-I leftover-pin budget。禁止 wrapping 002-L leftover-pin boardRef。不得 leftover 钉 expectedBoardRevision / persist / digest tag。不得把 003 整页标 ready。fixture `FX-ITEM-09-044`。

`WO-ITEM-09-003-K` 冻结 Plan ingest 003-J+expectedBoardRevision 信封：闭集 003-J 十键 + `expectedBoardRevision`。必须抽出 003-J 十键调用 `validatePlanIngestBoardRefV1`。不得把 `expectedBoardRevision` 喂给 003-J。003-J 合法十键缺 `expectedBoardRevision` 为 `PLAN_INVALID`（不得退回 003-J）。本刀合法十一键对 003-J 非法。`expectedBoardRevision` leftover 钉整数 `1..2147483647` 非 `-0`，维界同 SetGoal `expectedRevision`。`persist` extra。缺 `boardRef` 不得 wrapping 003-J leftover-pin boardRef。LEGAL_I + `expectedBoardRevision` 缺 `boardRef` 为本刀 `PLAN_INVALID`。`0` / `-0` / 超上界为 `PLAN_INVALID`。不解 persist / digest tag。不调用 003-I / 002-D / 011-C / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`。禁止 wrapping 003-J leftover-pin boardRef。禁止 wrapping 002 leftover-pin expectedRevision。不得 leftover 钉 persist / digest tag。不得把 003 整页标 ready。fixture `FX-ITEM-09-045`。

`WO-ITEM-09-003-C` 冻结 Plan ingest 003-B+runRef 信封：闭集 003-B 两键 + `runRef`。必须抽出 003-B 两键调用 `validatePlanGraphDraftsV1`。不得把 `runRef` 喂给 003-B。003-B 合法两键缺 `runRef` 为 `PLAN_INVALID`。本刀合法三键对 003-B 非法。002-A 合法 create 对本刀非法。`runRef` leftover 钉 ExactRef `"agent-run"`。002-A 已 leftover 钉 CreateBoard `runRef` 兄弟信封；本刀抽出 003-B，不是 wrapping 002-A leftover-pin nodes。`turnRef` extra。缺 `runRef` 不得退回 003-B。不解 persist / digest / Policy。不调用 002-A / 003-A / 001-A / 001-D / kernel `validateExactRef`。不发明 `PLAN_INGEST_INVALID` / `PLAN_RUN_INVALID`。禁止 wrapping 002-A leftover-pin nodes。禁止 dual-required。不得 leftover 钉 turnRef / planHash / budget / failurePolicy / persist。不得把 003 整页标 ready。fixture `FX-ITEM-09-033`。

`WO-ITEM-09-002-K` 只证明 listNodes `states` 是 unique `NodeState` 十一字面。未知 / 重复 / extra → `LIMIT_INVALID`。不发明 `STATES_INVALID`。不解 afterCursor。不写 Store。不得把 002 整页标 ready。fixture `FX-ITEM-09-024`。

`WO-ITEM-09-002-L` 冻结 listNodes 002-K+boardRef 信封：闭集 002-K 一键 + `boardRef`。必须抽出 `{ states }` 调用 `validateBoardNodeStatesFilterV1`。不得把 `boardRef` 喂给 002-K。002-K 合法一键缺 `boardRef` 为 `LIMIT_INVALID`。本刀合法两键对 002-K 非法。`boardRef` leftover 钉 ExactRef `"task-board"`。`limit` / `afterCursor` extra。缺 `boardRef` 不得退回 002-K。不解 persist / limit / afterCursor。不调用 001-B / kernel `validateExactRef`。不发明 `BOARD_REF_INVALID` / `STATES_INVALID`。不发 `BOARD_NOT_FOUND`。禁止 wrapping 001-B leftover-pin boardRef。禁止 wrapping 002-K leftover-pin boardRef。禁止 dual-required。不得 leftover 钉 limit / afterCursor / persist。不得把 002 整页标 ready。fixture `FX-ITEM-09-038`。

`WO-ITEM-09-002-M` 冻结 listNodes 002-L+limit 信封：闭集 002-L 两键 + `limit`。必须抽出 `{ states, boardRef }` 调用 `validateBoardListBoardRefV1`。不得把 `limit` 喂给 002-L。只把 `{ limit }` 交给 `validateBoardQueryLimitV1`。002-L 合法两键缺 `limit` 为 `LIMIT_INVALID`。本刀合法三键对 002-L 非法。`limit` leftover 钉 `1..500`，走 001-B。`afterCursor` extra。缺 `limit` 不得退回 002-L。不解 persist / afterCursor。不调用 `validateBoardNodeStatesFilterV1` / kernel `validateExactRef`。不发明 `LIST_LIMIT_INVALID`。`limit=0` / `501` / 非整数 / `-0` 原样 `LIMIT_INVALID`。禁止 wrapping 001-B leftover-pin limit。禁止 wrapping 002-L leftover-pin limit。禁止 dual-required。不得 leftover 钉 afterCursor / persist。不得把 002 整页标 ready。fixture `FX-ITEM-09-039`。

`WO-ITEM-09-002-N` 冻结 listNodes 002-M+afterCursor 信封：闭集 002-M 三键 + `afterCursor`。必须抽出 002-M 三键调用 `validateBoardListLimitV1`。不得把 `afterCursor` 喂给 002-M。002-M 合法三键缺 `afterCursor` 为 `LIMIT_INVALID`（不得退回 002-M）。本刀合法四键对 002-M 非法。`afterCursor` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查，不算 digest。`persist` extra。缺 `limit` 不得 wrapping 002-M leftover-pin afterCursor。LEGAL_L + `afterCursor` 缺 `limit` 为本刀 `LIMIT_INVALID`。空串 / 超长 / NUL / unpaired surrogate 为 `LIMIT_INVALID`。不解 persist / digest tag。不调用 002-L / 002-K / 001-B / kernel `validateExactRef`。不发明 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`。禁止 wrapping 002-M leftover-pin afterCursor。不得 leftover 钉 persist / digest tag。不得把 002 整页标 ready。fixture `FX-ITEM-09-043`。

`WO-ITEM-09-002-P` 冻结 Board subscribe bufferSize 信封：闭集 `{ bufferSize }`。`bufferSize` leftover 钉整数 `1..256` 非 `-0`，维界取自 WO-002。错误 `SUBSCRIPTION_INVALID`。`boardRef` / `afterCursor` / `signal` extra。001-B 合法 `{ limit }` 对本刀非法。agent `{ limit, bufferSize }` 对本刀非法。`0` / `257` / `-0` 为 `SUBSCRIPTION_INVALID`。不解 persist / digest / AbortSignal。不调用 001-B / agent `validateAgentSubscribeWindowV1` / kernel `validateExactRef`。不发明 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID`。禁止 wrapping 001-B leftover-pin limit。禁止 wrapping agent leftover-pin bufferSize。不得 leftover 钉 boardRef / afterCursor / signal / persist。不得把 002 整页标 ready。fixture `FX-ITEM-09-046`。

`WO-ITEM-09-002-Q` 冻结 Board subscribe 002-P+boardRef 信封：闭集 002-P 一键 + `boardRef`。必须抽出 `{ bufferSize }` 调用 `validateBoardSubscribeBufferV1`。不得把 `boardRef` 喂给 002-P。002-P 合法一键缺 `boardRef` 为 `SUBSCRIPTION_INVALID`（不得退回 002-P）。本刀合法两键对 002-P 非法。`boardRef` leftover 钉 ExactRef `"task-board"`。002-L 已 leftover 钉 listNodes `boardRef` 兄弟信封；本刀抽出 002-P，不是 wrapping 002-L leftover-pin boardRef。`afterCursor` / `signal` extra。缺 `bufferSize` 不得 wrapping 002-P leftover-pin bufferSize。002-L 合法两键对本刀非法。错误 kind / revision `0` / `-0` / 空 id 为 `SUBSCRIPTION_INVALID`。不解 persist / digest / AbortSignal。不调用 002-L / 001-B / kernel `validateExactRef`。不发明 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`。禁止 wrapping 002-P leftover-pin bufferSize。禁止 wrapping 002-L leftover-pin boardRef。不得 leftover 钉 afterCursor / signal / persist。不得把 002 整页标 ready。fixture `FX-ITEM-09-047`。

`WO-ITEM-09-002-R` 冻结 Board subscribe 002-Q+afterCursor 信封：闭集 002-Q 两键 + `afterCursor`。必须抽出 002-Q 两键调用 `validateBoardSubscribeBoardRefV1`。不得把 `afterCursor` 喂给 002-Q。002-Q 合法两键缺 `afterCursor` 为 `SUBSCRIPTION_INVALID`（不得退回 002-Q）。本刀合法三键对 002-Q 非法。`afterCursor` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，不算 digest。002-N 已 leftover 钉 listNodes `afterCursor` 兄弟信封；本刀抽出 002-Q，不是 wrapping 002-N leftover-pin afterCursor。`signal` extra。缺 `boardRef` 不得 wrapping 002-Q leftover-pin boardRef。002-N 合法四键对本刀非法。空串 / 超长 / NUL / unpaired surrogate 为 `SUBSCRIPTION_INVALID`。不解 persist / digest / AbortSignal。不调用 002-P / 002-N / kernel `validateExactRef`。不发明 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID`。禁止 wrapping 002-Q leftover-pin boardRef。禁止 wrapping 002-N leftover-pin afterCursor。不得 leftover 钉 signal / persist / digest tag。不得把 002 整页标 ready。fixture `FX-ITEM-09-048`。

`WO-ITEM-09-011-A` 只证明 Goal `outcome` 有界摘要 UTF-8 `1..1024`。非法为 `GOAL_INVALID`。不发明 constraint 结构。不写 Store。不得把 011 整页标 ready。fixture `FX-ITEM-09-025`。

`WO-ITEM-09-011-B` 只证明剩余 Goal 闭集：`constraints` `0..32` × `{ summary }`、`verification.algorithm="goal-v1"`、可选 `GoalBudgetCeiling` 维界。错误映射 `GOAL_CONSTRAINT_INVALID` / `GOAL_INVALID` / `GOAL_BUDGET_INVALID`。不 persist。不调用 011-A。不得把 011 整页标 ready。fixture `FX-ITEM-09-026`。

`WO-ITEM-09-011-C` 只证明 setGoal 信封四键。必须调用 011-A/B。不 persist。不发 `BOARD_REVISION_CONFLICT`。不得把 011 整页标 ready。fixture `FX-ITEM-09-027`。

`WO-ITEM-09-011-D` 只证明 clearGoal 信封三键。根带 `goal` 非法。不 persist。不调用 011-C。`UpdateGoalCommand` 与 set 同形，Domain 复用 011-C。不得把 011 整页标 ready。fixture `FX-ITEM-09-028`。

`WO-ITEM-09-011-E` 只证明 legacy Goal persist-intent：`kind=task-board-entry`、`codecId=task-board-entry-v1`、tag=`prologue.taskboard.goal.v1\0`。必须调用 011-C/D。不写 Store；该 fingerprint不拥有 authoritative mutation identity。fixture `FX-ITEM-09-029`。

`WO-ITEM-09-011-F` 的 accepted legacy CAS只作历史证据；实现 002 时改为调用同一 Board mutation application，仍必须走 011-E validation，但不再接收 Store/owner、拥有 codec或直接 CAS。fixture `FX-ITEM-09-030` + `FX-ITEM-09-040`。

`WO-ITEM-09-011-G` 的 accepted legacy exact-read继续作为兼容行为；实现 002 时改为调用同一 Board query application且不再导入 codec。authoritative Goal absent=`GOAL_NOT_SET`；合法 legacy exact row返回原 persistIntent、write=0；普通 Board read/mutate legacy仍 `BOARD_MIGRATION_REQUIRED`。继续禁止 silent latest。fixture `FX-ITEM-09-031` + `FX-ITEM-09-040`。

## 2. Behavior matrix

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-09-001 | 原子导入无环 Plan并依次完成 | readiness依 dependency推进；全部必需 nodes succeeded→Board succeeded；snapshot replay一致 |
| BEH-ITEM-09-002 | cycle/self/dangling/duplicate/超预算/缺 failure policy | 整体拒绝；node/dependency write=0；Board revision不变 |
| BEH-ITEM-09-003 | Plan 模型请求 file write/command/network Tool | file/command/toolNetwork/otherExternal dispatch=0；mode deny event；ITEM-03 modelTransport可>0且单独受policy |
| BEH-ITEM-09-004 | valid current confirmation commit Exit Plan | response consume、Run build mode与可恢复 transition fact在同一 authoritative commit 成功；canonical event 后置幂等补齐；之后每个Effect仍独立求值 |
| BEH-ITEM-09-005 | old plan/policy、other owner/run、expired/consumed/denied response | transition error；Run仍plan；mode receipt count=0；旧grant不可复用 |
| BEH-ITEM-09-006 | Plan生成/approval等待/transition cancel或timeout | 未提交Plan无partial Board；request expired/cancelled；不自动build |
| BEH-ITEM-09-007 | 重复 mutation/ingestion/transition；同key异input | 当前revision同输入先幂等append并恢复原receipt/cursor；异输入 conflict；后继revision后旧ref稳定revision conflict；node/transition不重复 |
| BEH-ITEM-09-008 | snapshot/retained event fact/response-consume/mode-commit任一kill window | restart得到唯一graph/mode；Board CAS后只补同一retained intent，补投成功才允许下一mutation；不能出现approval consumed但mode未知 |
| BEH-ITEM-09-009 | 两worker更新Node或两个transition | expectedRevision只允许一个；失败者稳定 conflict；terminal state不覆盖 |
| BEH-ITEM-09-010 | dependency failed/cancelled | 按 frozen fail/cancel/block policy产生精确传递 states；不调度不满足dependency节点 |
| BEH-ITEM-09-011 | mode切换时Host/parent ceiling更窄 | effective仍是交集；mode名称不增加root/network/tool；不允许silent profile fallback |
| BEH-ITEM-09-012 | Plan/node含源码、prompt、path、secret | Board/event/page仅bounded summary + ResultResourceRef；error无正文 |
| BEH-ITEM-09-013 | 同 fixture production domain 与Mock | snapshots/events/errors/receipts/counters一致；真实Host另证dispatch=0 |
| BEH-ITEM-09-014 | Ask/Debug extension（P1） | P1 ask请求write/network；P1 debug请求非allowlist诊断或任意mutation；Host/parent更窄 | ask仅safe_read；debug仅exact diagnostic allowlist；所有write/network/root counters=0；ceiling仍取交集；experimental Mock parity不进入P0 Gate |
| BEH-ITEM-09-015 | P0 experimental-mode deny | P0 resolver收到ask/debug/其他unknown discriminant | schema boundary零写/dispatch且无fallback；P0 API/types/report不出现experimental union member |
| BEH-ITEM-09-016 | set/update/clear board-local GoalSpec 或重复 command | 与 Board revision 同一 CAS；同 key+同 authoritative fingerprint replay；异输入 conflict；该compat字段无 Goal 专属 repository/ref/cursor，成功沿用普通 Board receipt/event cursor，不冒充CTR-044长期Goal |
| BEH-ITEM-09-017 | Goal 约束或预算非法，或试图绑定其他 owner/Run | Board/Node/Goal write=0；稳定 `GOAL_*`错误；安全摘要不包含原始 outcome/constraint 正文 |
| BEH-ITEM-09-018 | 所有 required Task terminal 且 Goal verification pass/fail | pass 才使 Board succeeded；fail 且预算允许时通过同一 Board command 追加有界 repair Task，不直改 Run 事实 |
| BEH-ITEM-09-019 | verification 失败且无预算/无可行 repair，或 verifier 结果不可证明 | Board 进入 `blocked`，需人选择时只创建 ITEM-10 Pending；不自动标 success，不创建 detached Run |
| BEH-ITEM-09-020 | TaskPlanner 接收 confirmed executable Goal leaf | 只产生 bounded TaskBoard proposal；TaskBoard validation/CAS、Agent/Effect/Goal write均为0 |
| BEH-ITEM-09-021 | TaskPlanner 接收 abstract/compound/stale/invalidated/satisfied Goal或Goal/Run owner不匹配 | proposal/Board/Task/Agent dispatch均为0；稳定 not-executable/stale；不得追 latest或改 Goal |
| BEH-ITEM-09-022 | TaskPlanner 发现 scope/acceptance/上游语义缺口 | 返回 `goalProposalRequired=true` 的有界结果并交 GoalPlanner；不得把缺口伪装成 Task、约束备注或自动 dependency |
| BEH-ITEM-09-023 | Goal authority 提供 exact executable frontier并成功 claim leaf | TaskBoard只保存 exact GoalExecutionBinding/receipt；Goal ledger write只发生在 authority，Prologue第二写次数为0 |
| BEH-ITEM-09-024 | Goal/Contract revision漂移、needs_revalidation/invalidated、authority unavailable或completion unknown | 停止新 Task/child/Effect；保留现有 receipts并返回 stable unavailable/reconcile，不降级到 board-local GoalSpec |
| BEH-ITEM-09-025 | Task/Board/Run terminal但 Goal acceptance evidence/review未通过 | Goal仍 unmet；只可报告 Run/Evidence并请求 completion check，不能本地标 satisfied |
| BEH-ITEM-09-026 | crash/response loss发生在claim/report/completion request | exact operation/authority receipt决定 replay；unknown 不自动重发可能重复的 authority mutation |
| BEH-ITEM-09-027 | GoalPlanner 为 abstract Goal生成 GoalBoard proposal | 输出 candidate Goal tree、relations/dependencies、coverage、risks与decision requests；Task/Run/Agent/authority write=0 |
| BEH-ITEM-09-028 | GoalPlanner proposal含 material change、rewire或新Goal | 未取得 Goal authority/用户决定前 committed GoalBoard不变；Runtime不能自填确认字段 |
| BEH-ITEM-09-029 | GoalPlanner确认 closed leaf 后交给 TaskPlanner，或执行期发现Goal缺口回投 | forward只传 exact Goal/Contract/decision receipts；backflow只生成 Candidate Goal/rewire proposal；两层 planner不互写状态 |
| BEH-ITEM-09-030 | Plan ingest 003-G+planHash identity leftover-pin | 003-G 七键 + `planHash` identity UTF-8 1..256 成功；缺 hash / extra budget/persist → `PLAN_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-031 | Plan ingest 003-H+budget AgentBudget leftover-pin | 003-H 八键 + `budget` 四必填维成功；缺 budget / extra persist → `PLAN_INVALID`；不 import agent；Host command 增量=0 |
| BEH-ITEM-09-032 | listNodes 002-M+afterCursor identity leftover-pin | 002-M 三键 + `afterCursor` identity UTF-8 1..256 成功；缺 cursor / extra persist → `LIMIT_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-033 | Plan ingest 003-I+boardRef ExactRef leftover-pin | 003-I 九键 + `boardRef` ExactRef task-board 成功；缺 boardRef / extra persist/expectedBoardRevision → `PLAN_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-034 | Plan ingest 003-J+expectedBoardRevision leftover-pin | 003-J 十键 + `expectedBoardRevision` 1..2147483647 成功；缺 revision / extra persist → `PLAN_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-035 | subscribe bufferSize leftover-pin | `{ bufferSize:1 }` 成功；0 / 257 / extra boardRef/persist → `SUBSCRIPTION_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-036 | subscribe 002-P+boardRef ExactRef leftover-pin | 002-P 一键 + `boardRef` ExactRef task-board 成功；缺 boardRef / extra persist/afterCursor/signal → `SUBSCRIPTION_INVALID`；不算 digest；Host command 增量=0 |
| BEH-ITEM-09-037 | subscribe 002-Q+afterCursor identity leftover-pin | 002-Q 两键 + `afterCursor` identity UTF-8 1..256 成功；缺 cursor / extra persist/signal → `SUBSCRIPTION_INVALID`；不算 digest；Host command 增量=0 |

## 3. Failure propagation examples

- `A failed → B depends A → C depends B`：`fail-dependents` 使 B/C=`failed(upstream-failed)`；`cancel-dependents` 使未开始B/C=`cancelled`；`block-dependents` 使B/C=`blocked`。
- Sibling D 不依赖 A 时保持原状态；禁止因为“同一个Plan”隐式取消。
- 正在执行 dependent遇到cancel policy时只收到 ITEM-08 stop request；其最终 failed/cancelled/reconcile事实决定Board terminal，不能伪称已撤销副作用。

## 4. Crash and non-rollbackable facts

Board/Plan/mode store可通过authoritative CAS内 retained fact + ITEM-04 journal drain恢复；已发生 Provider transport、Tool/Host effect不由Board rollback。Exit Plan commit如果无法证明 response consume与mode CAS原子一致，必须保持plan并暴露 conflict/reconcile evidence，绝不能默认build。任何实现把Provider transport计入Agent network effect来禁止Plan模型，或反向把 network Tool伪装为Provider transport，都触发 `contract_review`。
