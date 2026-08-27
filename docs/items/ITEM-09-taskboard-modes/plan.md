# ITEM-09 TaskBoard Modes Plan

## 1. Outcome 与边界

交付公开、可恢复的 TaskBoard DAG、双层 Planner 边界与 P0 `plan/build` mode gate。`GoalPlanner` 生成 GoalBoard proposal，`TaskPlanner` 只为 confirmed executable Goal leaf 生成 TaskBoard proposal；两者都不直接写 owner。Mode 是 effective capability profile，不是 prompt 标签。X-07 冻结：Plan 可使用 ITEM-03 Provider model transport；Exit Plan 前 file mutation、command、Tool/Host network effect dispatch 均为零，且与 Provider transport 分开计数。P1 `ask/debug/todo` 有独立 Action，不是 P0 完成门。

P0 覆盖 `A-04/A-05/A-07/A-08/A-08b/A-09/A-40`、`AC-18`；P1 独立覆盖 `A-09b/A-09c/A-29`。accepted `GoalSpec`/011 行为保留为单 Board 的 `board-local-goal-v1` compatibility；它不是长期 Goal。future `goal` module 与 TaskBoard 分开 owner，只经 exact `GoalExecutionBinding` 连接，外部 GoalBoard authority 已绑定时不得建立第二 Goal repository。本 Item 不拥有 model transport、Effect/approval、Policy evaluator、Tool executor、worker/Subagent。

Nexus capability disposition：`NXC-004 plan-mode-taskboard-progress = reshape`；保留 Plan/TaskBoard DAG、progress 与 Exit Plan gate，排除 Board page/Card、Shell composition、产品文案和 DTO owner。

## 2. 冻结前置

| 前置 | Version | 使用 |
|---|---:|---|
| CTR-ITEM-02-003 | 1 | Board authoritative snapshot 的 owner-bound AtomicStore CAS/list primitive |
| CTR-ITEM-04-003/004 | 1 | canonical event writer/page-reader 与 subscription/cursor；不拥有 Board snapshot |
| CTR-ITEM-07-002/003 | 1 | frozen mode/ceiling 与 continue transition receipt |
| CTR-ITEM-08-001～004、CTR-ITEM-08-033 | 1 | Run/Turn/control/event projection；002 只消费 injected、owner-bound ITEM-08-012 exact Run-root read source，不消费或 deep import activate-turn/application codec |
| CTR-ITEM-10-001～005 | 2 | Exit Plan `Pending(kind=confirmation)`/one-shot consume/expiry |
| CTR-ITEM-12-001～004 | 1 | ModeProfile 与 policy ceiling |
| X-07 | resolved | Provider transport 与 Agent network effect 计数/权限分离 |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-09-001 | frozen Board/Node/state/failure policy schema | pure DAG reducer；cycle/readiness/terminal propagation exhaustive；已由 001-D `done/accepted` | CTR-ITEM-09-010 | BEH-ITEM-09-001、BEH-ITEM-09-002、BEH-ITEM-09-009、BEH-ITEM-09-010 |
| ACT-ITEM-09-002 | accepted reducer/command/Goal validators、injected exact Run-root read、AtomicStore、injected local verified-event structural seam | `CTR-ITEM-09-041`：唯一 strict-union codec + frozen status-union Board application；client-key reducer mapping、完整state/revision writeback、596864B/4618-node parent canonical admission、32/64 aggregate + 1MiB combined wire + 16KiB publish cap、local retained intent、CAS后append/opaque cursor、lazy subscription/真实 live AbortSignal、exact legacy adoption及legacy Goal exact read；foreign adapter独占ITEM-04 cursor/filter/digest验证且仍未交付 | CTR-ITEM-02-003；CTR-ITEM-04-003/004；CTR-ITEM-08-033；CTR-ITEM-09-013～023/025/028～030/039/040 | BEH-ITEM-09-001、BEH-ITEM-09-007、BEH-ITEM-09-008、BEH-ITEM-09-009、BEH-ITEM-09-012、BEH-ITEM-09-016/017 |
| ACT-ITEM-09-003 | typed PlanProposal、plan resource/hash/budget | atomic Plan ingestion；invalid graph leaves zero nodes | CTR-ITEM-08-001；CTR-ITEM-09-002；仅在消费 Plan ResultResource 时依赖 CTR-ITEM-04-005 | BEH-ITEM-09-001、BEH-ITEM-09-002、BEH-ITEM-09-006 |
| ACT-ITEM-09-004 | P0 `plan/build`、Host/Policy/Run ceilings、Effect class vocabulary | deterministic P0 ModeProfile resolver + dispatch-counter categories；ask/debug unknown pre-write deny | CTR-ITEM-07-002；CTR-ITEM-12-001、CTR-ITEM-12-002、CTR-ITEM-12-003、CTR-ITEM-12-004；CTR-ITEM-09-004 | BEH-ITEM-09-003、BEH-ITEM-09-011、BEH-ITEM-09-013、BEH-ITEM-09-015 |
| ACT-ITEM-09-005 | current Plan hash/policy hash、ITEM-10 response receipt | prepare/commit Exit Plan service；one-shot atomic transition | CTR-ITEM-10-001～CTR-ITEM-10-005；CTR-ITEM-08-003 | BEH-ITEM-09-004、BEH-ITEM-09-005、BEH-ITEM-09-006、BEH-ITEM-09-008 |
| ACT-ITEM-09-006 | Board snapshot/event tail/pending transition facts | recovery projector；无 duplicate transition/node/event | CTR-ITEM-09-002；CTR-ITEM-04-003/004 | BEH-ITEM-09-008、BEH-ITEM-09-009 |
| ACT-ITEM-09-007 | P1 Todo projection schema/query/Board command mapping | experimental Todo facade 只读/写 TaskBoard node；不建 Todo repository；P0 codepath无依赖；关闭 A-29 | CTR-ITEM-08-003；CTR-ITEM-09-001/002/006 | BEH-ITEM-09-007、BEH-ITEM-09-009、BEH-ITEM-09-012 |
| ACT-ITEM-09-008 | P0 FX-ITEM-09-001～FX-ITEM-09-004、production reducers | P0 Mock parity + planning consumer；AC-18 counters exact；不含ask/debug/todo | CTR-ITEM-09-001、CTR-ITEM-09-002、CTR-ITEM-09-003、CTR-ITEM-09-004、CTR-ITEM-09-005 | BEH-ITEM-09-001～BEH-ITEM-09-013；BEH-ITEM-09-015 |
| ACT-ITEM-09-009 | P1 Ask/Debug schema、safe-read/diagnostic allowlists、ceilings | experimental ModeProfile resolver/facade；关闭 A-09b/A-09c | CTR-ITEM-08-003；CTR-ITEM-12-001、CTR-ITEM-12-002、CTR-ITEM-12-003、CTR-ITEM-12-004；CTR-ITEM-09-007 | BEH-ITEM-09-011、BEH-ITEM-09-012、BEH-ITEM-09-014 |
| ACT-ITEM-09-010 | P1 FX-ITEM-09-005、FX-ITEM-09-006 + ACT-ITEM-09-007/009 | Todo + Ask/Debug Runtime/Mock parity、experimental API report；P0 public/API baseline不变 | CTR-ITEM-09-006、CTR-ITEM-09-007 | BEH-ITEM-09-007、BEH-ITEM-09-009、BEH-ITEM-09-012、BEH-ITEM-09-014 |
| ACT-ITEM-09-011 | board-local Goal compatibility、GoalSpec schema、CTR-ITEM-09-002 Board mutation surface、FX-ITEM-09-007 | `setGoal/getGoal/updateGoal/clearGoal` 并入唯一 Board command/query surface；只冻结单 Board 约束、预算与 verification spec，不拥有长期 Goal identity/tree/Claim/Evidence | CTR-ITEM-09-002 | BEH-ITEM-09-016、BEH-ITEM-09-017 |
| ACT-ITEM-09-012 | committed Goal、required-node terminal facts、ITEM-08 verifier result、FX-ITEM-09-008 | Goal verification/continuation reducer；只通过 Board mutation 追加 repair Task 或进入 Pending/blocked | CTR-ITEM-08-008；CTR-ITEM-10-001；CTR-ITEM-09-008 | BEH-ITEM-09-018、BEH-ITEM-09-019 |
| ACT-ITEM-09-014 | confirmed executable `GoalExecutionBinding`、Run/Context/Capability/Budget、frozen `taskboard-plan-ingestion` strategy | `TaskPlanner` 只产 bounded `TaskBoardProposal`；TaskBoard 后置 closed validation + CAS；Goal/Goal relation write=0 | CTR-ITEM-09-043、CTR-ITEM-01-010；CTR-ITEM-07-006、CTR-ITEM-11-001 | BEH-ITEM-09-020～022 |
| ACT-ITEM-09-015 | Goal authority exact snapshot/frontier/claim/run/evidence/completion receipts | future `goal` module的 `GoalAuthorityPort` + TaskBoard `GoalExecutionBinding`；GoalBoard首个adapter，未装配稳定 unavailable；无第二 ledger | CTR-ITEM-09-044；ITEM-04 ref/resource primitives | BEH-ITEM-09-023～026 |
| ACT-ITEM-09-016 | accepted/abstract Goal、exact Contract、context/coverage/method refs、frozen `goal-planner` strategy | `GoalPlanner` 只产 GoalBoard tree/relation/dependency/coverage/decision proposal；authority/用户决定后才提交；Task/Run/Agent write=0 | CTR-ITEM-09-045、CTR-ITEM-09-044 | BEH-ITEM-09-027～029 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | accepted `packages/sdk/src/taskboard/domain/failure-policy.ts`、`dag-reduce.ts`；不得拥有 application/Store/journal/public |
| 002 | WO-002 exact allowlist内 `taskboard/application/{board-codec,board-service}.ts`、`taskboard/ports/{run-root-read,board-events}.ts`、011-F/G consumer改造与三份 focused tests/一份 FX-040；唯一 `task-board-entry-v1` codec/snapshot/CAS/event-fact/migration owner。无 public/barrel/API report、真实 ITEM-04 composition adapter、第二 codec/journal |
| 003 | `packages/sdk/src/agent/taskboard/application/plan-service.ts` |
| 004 | `packages/sdk/src/agent/mode/profile.ts`、`dispatch-counters.ts` |
| 005 | `packages/sdk/src/agent/mode/exit-plan.ts`、`transition.ts`、`packages/sdk/src/public/agent/mode.ts` |
| 006 | `packages/sdk/src/agent/taskboard/application/recovery.ts` |
| 007 | `packages/sdk/src/agent/taskboard/application/todo-projection.ts`、`packages/sdk/src/public/agent/todo.ts`、`packages/sdk/test/item-09/todo-projection.test.ts` |
| 008 | `packages/sdk/src/testing/taskboard-builder.ts`、`mode-fixtures.ts`、`packages/sdk/test/item-09/{board,plan-build,exit-plan,p0-parity}.test.ts`、`examples/minimal-agent/plan-build.ts` |
| 009 | `packages/sdk/src/agent/mode/experimental-profile.ts`、`packages/sdk/src/public/agent/experimental-modes.ts` |
| 010 | `packages/sdk/src/testing/experimental-mode-fixtures.ts`、`packages/sdk/test/item-09/experimental-modes.test.ts`、`packages/sdk/test/item-09/experimental-api.test.ts` |
| 011 | `packages/sdk/src/agent/taskboard/domain/goal.ts`、`packages/sdk/src/agent/taskboard/application/goal-service.ts`、`packages/sdk/src/public/agent/goal.ts` |
| 012 | `packages/sdk/src/agent/taskboard/application/verify-goal.ts`、`packages/sdk/test/item-09/goal.test.ts` |
| 014 | future `packages/sdk/src/taskboard/core/ports/task-planner.ts`、`packages/sdk/src/taskboard/core/application/plan-from-goal.ts`；不得写 `goal/**`、Board repository或composition |
| 015 | future `packages/sdk/src/goal/core/{domain,ports,application,index.ts}` 与 `packages/sdk/src/taskboard/adapters/goal-binding.ts`；GoalBoard adapter另立 integration allowlist，不读取其 DB |
| 016 | future `packages/sdk/src/goal/core/ports/goal-planner.ts`、`packages/sdk/src/goal/core/application/plan-goal-tree.ts`；不得写 TaskBoard/Agent/Session |

Deny：ITEM-03 Provider adapter、ITEM-04 journal/sequence、ITEM-10 Effect/Pending state owner、ITEM-12 evaluator、ITEM-14 Tool broker、ITEM-17 worker、shared composition/barrels、共享文档和未登记 vendor。Action 007 不得改 P0 files。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-09-001 | `packages/sdk/test/fixtures/item-09/dag-matrix.v1.json` | valid readiness 与 cycle/self/dangling/duplicate rejection；每种 failure policy 的 exact terminal states |
| FX-ITEM-09-002 | `packages/sdk/test/fixtures/item-09/mode-matrix.v1.json` | Plan：provider-model count允许、file/command/tool-network count=0；build仍求 policy |
| FX-ITEM-09-003 | `packages/sdk/test/fixtures/item-09/exit-plan.v1.json` | valid/stale/expired/consumed/other-run/policy-changed receipt transitions |
| FX-ITEM-09-004 | `packages/sdk/test/fixtures/item-09/board-crash.v1.json` | snapshot/event/approval/mode commit kill windows 恢复唯一 graph/mode |
| FX-ITEM-09-005 | `packages/sdk/test/fixtures/item-09/todo-matrix.v1.json` | P1 projection/query/Board-command mapping/idempotency/cross-run deny；Todo 自有 durable write count=0；P0 unavailable |
| FX-ITEM-09-006 | `packages/sdk/test/fixtures/item-09/ask-debug-mode-matrix.v1.json` | P0 unknown deny；P1 ask safe-read only、debug exact diagnostics only、all mutation/network/root counters 0 |
| FX-ITEM-09-007 | `packages/sdk/test/fixtures/item-09/goal-matrix.v1.json` | Goal CAS、required Task terminal、verification pass/fail、repair budget、Pending/blocked 结果 |
| FX-ITEM-09-008 | `packages/sdk/test/item-09/fixtures/goal-verification.v1.json` | committed Goal + required-node facts + verifier receipt；失败只追加有界 repair Task 或进入 Pending/blocked，terminal 永不等价于 correct |
| FX-ITEM-09-040 | `packages/sdk/test/fixtures/item-09/board-service.v1.json` | strict codec两wire、client-key reducer mapping与state/revision writeback、deterministic create/adoption/legacy Goal exact-read、Store/local event visible relation、accepted worst-case 596864B/4618-node canonical admission、32/64及combined wire exact 1048575/1048576/1048577边界、all-max 1112400B稳定拒绝、16KiB payload、七mutation+Goal/query/lazy subscribe frozen status surface、真实 Signal/Clock/CAS/replay/race/kill/response-loss/migration-required/old-writer fail-closed |

Fixtures 为 hand-authored/generative、无正文/路径/secret，schema `item-09-fixture/1`。

## 6. Exact validation

`cwd=/Users/oreal/adeptify-home/repos/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-09-001 | `pnpm --filter @prologue/sdk test -- item-09-p0` | 240s | P0 CTR-ITEM-09-001～CTR-ITEM-09-005/008/009；BEH-ITEM-09-001～013/016～019；P0 ask/debug unknown deny | Git/CI test result |
| VAL-ITEM-09-002 | `pnpm --filter @prologue/sdk test:contract -- taskboard-modes-p0` | 180s | P0 recovery/Mock/plan-build counters；无 experimental import | Git/CI test result |
| VAL-ITEM-09-003 | `pnpm --filter @prologue/sdk api-report` | 120s | P0 stable export与experimental export分离 | Git/CI test result |
| VAL-ITEM-09-004 | `pnpm --filter @prologue/sdk test -- item-09-p1` | 240s | P1 CTR-ITEM-09-006/007；BEH-ITEM-09-014；A-09b/A-09c/A-29；P0 API unchanged | Git/CI test result |

## 7. 失败、回滚与 Handoff

- Domain/action 验证失败：不发布 schema/receipt，Action diff `revert_patch`；golden 不可用“更新 snapshot”掩盖错误。
- Plan ingestion 为单 atomic Board mutation；partial node write 必须回滚 transaction。snapshot committed/event 未发只从同一 Board envelope retained intent 经 ITEM-04 journal 补发，不重新 ingest、不建第二 outbox entity。
- Exit Plan approval expiry确定为 request `expired`，Run 保持 plan；不自动重新 prepare。approval consume + mode CAS 必须在同一 authoritative transaction 保留可恢复 transition fact，canonical append 后置补齐；无法证明时 transition 不成功且进入可人工 reconcile 的 conflict，不得变 build。
- Mode/Board 没有外部副作用；Provider transport 和已发生 external effects 不由本 Item rollback。
- 需改变 failure policy enum、Plan network semantics、Exit approval owner、P0/P1边界或 canonical Event owner时 `contract_review`。
- Handoff：P0 Action diff、VAL-ITEM-09-001～003、FX-001～004 digests、DAG property coverage、四类 dispatch counter evidence、P0 API Report、ITEM-11/17 consumer symbols、未决项为空。P1 Todo/Ask/Debug另交 VAL-ITEM-09-004 与 FX-005/006，不成为P0前置。

## 8. 退出门

DAG/failure propagation完全枚举；legacy `board-local-goal-v1`只作为Board字段/command；长期Goal只经exact GoalExecutionBinding连接独立Goal authority；TaskPlanner与GoalPlanner不互写。Goal验证失败只经owner批准的proposal/Board mutation追加Task；Todo无独立持久化owner；Plan provider transport与Agent network effect分离；Exit Plan前file/command/tool-network dispatch均0；transition receipt绑定owner/session/run/plan/policy且单次消费；build不扩权；P1未实现不阻塞P0且明确unavailable。
