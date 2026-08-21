# WO-ITEM-17-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-17` / `ACT-ITEM-17-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001 含 spawn / ParentLink / budget。

独立切片 [`WO-ITEM-17-001-A`](./WO-ITEM-17-001-A.md) 已验收 worker lease `state` 的 `active|released|lost`。独立切片 [`WO-ITEM-17-001-B`](./WO-ITEM-17-001-B.md) 已验收 wait target `state` 的 `running|waiting|terminal|unavailable`。独立切片 [`WO-ITEM-17-001-C`](./WO-ITEM-17-001-C.md) 已验收 synthesis `policy` 的 `require_all|allow_partial|fail_fast`。独立切片 [`WO-ITEM-17-001-D`](./WO-ITEM-17-001-D.md) 已验收 intervention `permissionImpact` 的 `none|narrowing`。独立切片 [`WO-ITEM-17-001-E`](./WO-ITEM-17-001-E.md) 已验收 branch `state` 的 `active|promoted|archived`。独立切片 [`WO-ITEM-17-001-F`](./WO-ITEM-17-001-F.md) 已验收 result `outcome` 的 `completed|failed|cancelled|reconciliation_required`。独立切片 [`WO-ITEM-17-001-G`](./WO-ITEM-17-001-G.md) 已验收 synthesis result `state` 的 `completed|failed|reconciliation_required`。独立切片 [`WO-ITEM-17-001-LINK`](./WO-ITEM-17-001-LINK.md) 已验收 leftover **ParentLink 闭集 Domain** 半边。独立切片 [`WO-ITEM-17-001-FANOUT`](./WO-ITEM-17-001-FANOUT.md) 已验收 leftover **spawn depth/concurrency Domain** 半边。独立切片 [`WO-ITEM-17-001-BUDGET`](./WO-ITEM-17-001-BUDGET.md) 已验收 leftover **budget 四键 Domain** 半边。独立切片 [`WO-ITEM-17-001-SPAWN`](./WO-ITEM-17-001-SPAWN.md) 已验收 leftover **spawn 必填信封 Domain** 半边。独立切片 [`WO-ITEM-17-001-CHAR`](./WO-ITEM-17-001-CHAR.md) 已验收 leftover **spawn characterRef 信封 Domain** 半边（闭集恰好 SPAWN 五键 + `characterRef`；必须抽出 SPAWN 五键；`characterRef` leftover 钉 ExactRef `"character"`；不解 persist / tag / 缺 characterRef 退回 SPAWN / 调用 LINK/BUDGET / 001 整页）。独立切片 [`WO-ITEM-17-001-RESULT`](./WO-ITEM-17-001-RESULT.md) 已验收 leftover **result envelope 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, childRef, assignmentRef, outcome }`；必须抽出 `{ outcome }` 调用 001-F；`schemaVersion` leftover 钉数字 `1`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`assignmentRef` leftover 钉 ExactRef `"task-assignment"`；不解 persist / tag / 数组界 / 001-F 合法 `{ outcome }` 退回成功 / 调用 SPAWN/CHAR / 001 整页）。独立切片 [`WO-ITEM-17-001-COMMIT`](./WO-ITEM-17-001-COMMIT.md) 已验收 leftover **result commit 信封 Domain** 半边（闭集恰好 `{ childRef, expectedRevision, envelope }`；必须抽出 nested `envelope` 调用 RESULT；`childRef` leftover 钉 ExactRef `"subagent-run"`；`expectedRevision` leftover 钉正整数非 `-0`；`envelopeFingerprint` extra；不解 persist / tag / digest / 001-F / 独立 `{ envelope }` / 调用 SPAWN/CHAR / 001 整页）。独立切片 [`WO-ITEM-17-001-HANDLE`](./WO-ITEM-17-001-HANDLE.md) 已验收 leftover **Subagent handle 核心信封 Domain** 半边（闭集恰好 `{ childRef, childSessionRef, assignmentRef, state, replayed }`；三枚 ExactRef leftover；`state` leftover 钉九字面；`replayed` leftover 钉 boolean；不解 persist / tag / 转移表 / 抽出 COMMIT / 001 整页）。独立切片 [`WO-ITEM-17-001-TONE`](./WO-ITEM-17-001-TONE.md) 已验收 leftover **spawn refinement 信封 Domain** 半边（闭集恰好 SPAWN 五键 + `refinement`；必须抽出 SPAWN 五键；`refinement` leftover 钉字面 `off|on`；不解 persist / tag / 016 编排 / 抽出 CHAR / 缺 refinement 退回 SPAWN / 调用 LINK/BUDGET / 001 整页）。独立切片 [`WO-ITEM-17-001-SNAP`](./WO-ITEM-17-001-SNAP.md) 已验收 leftover **Subagent snapshot 核心信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }`；三枚 ExactRef leftover；`state` leftover 钉九字面；不解 persist / tag / 转移表 / 抽出 HANDLE / 001 整页）。独立切片 [`WO-ITEM-17-001-TIE`](./WO-ITEM-17-001-TIE.md) 已验收 leftover **Subagent snapshot parentLink 信封 Domain** 半边（闭集恰好 SNAP 六键 + `parentLink`；必须抽出 SNAP 六键；必须抽出 nested `parentLink` 调用 LINK；不解 persist / tag / digest / 缺 parentLink 退回 SNAP / 抽出 HANDLE/BUDGET/SPAWN / 001 整页）。独立切片 [`WO-ITEM-17-001-QUOTA`](./WO-ITEM-17-001-QUOTA.md) 已验收 leftover **Subagent snapshot budget 信封 Domain** 半边（闭集恰好 TIE 七键 + `budget`；必须抽出 TIE 七键；必须抽出 nested `budget` 调用 BUDGET；不解 persist / tag / digest / 缺 budget 退回 TIE / 抽出 SNAP/LINK/HANDLE/SPAWN / 001 整页）。独立切片 [`WO-ITEM-17-001-HOLD`](./WO-ITEM-17-001-HOLD.md) 已验收 leftover **Subagent snapshot pendingRef 信封 Domain** 半边（闭集恰好 QUOTA 八键 + `pendingRef`；必须抽出 QUOTA 八键；`pendingRef` leftover 钉 ExactRef `"pending"`；不解 persist / tag / digest / 缺 pendingRef 退回 QUOTA / 抽出 TIE/SNAP/BUDGET / leftover 钉 eventCursor / 001 整页）。独立切片 [`WO-ITEM-17-001-CURSOR`](./WO-ITEM-17-001-CURSOR.md) 已验收 leftover **Subagent snapshot eventCursor 信封 Domain** 半边（闭集恰好 HOLD 九键 + `eventCursor`；必须抽出 HOLD 九键；`eventCursor` leftover 钉 identity UTF-8 `1..256`；不解 persist / tag / digest / 缺 eventCursor 退回 HOLD / 抽出 QUOTA/TIE/SNAP/BUDGET / leftover 钉 reservedUsage / 001 整页）。独立切片 [`WO-ITEM-17-001-LEASE`](./WO-ITEM-17-001-LEASE.md) 已验收 leftover **Worker lease receipt 核心信封 Domain** 半边（闭集恰好 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`；必须抽出 `{ state }` 调用 001-A；三枚 ExactRef leftover；`fence` leftover 钉整数 `0..2147483647` 非 `-0`；`expiresAt` leftover 钉 identity；`replayed` leftover 钉 boolean；不解 persist / tag / digest / Date / 缺 fence 退回 001-A / 抽出 HANDLE/CURSOR / leftover 钉 `leaseMs` / 001 整页）。独立切片 [`WO-ITEM-17-001-RENEW`](./WO-ITEM-17-001-RENEW.md) 已验收 leftover **Worker renew command 信封 Domain** 半边（闭集恰好 `{ leaseRef, fence, leaseMs, idempotencyKey }`；`leaseRef` leftover 钉 ExactRef `"worker-lease"`；`fence` leftover 钉整数 `0..2147483647` 非 `-0`；`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`；`idempotencyKey` leftover 钉 identity；不解 persist / tag / digest / Date / 抽出 LEASE/001-A / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-RELEASE`](./WO-ITEM-17-001-RELEASE.md) 已验收 leftover **Worker release command 信封 Domain** 半边（闭集恰好 `{ leaseRef, fence, idempotencyKey }`；`leaseRef` leftover 钉 ExactRef `"worker-lease"`；`fence` leftover 钉整数 `0..2147483647` 非 `-0`；`idempotencyKey` leftover 钉 identity；`terminalChildRevision` leftover 已由 001-CHILD 领取；不解 persist / tag / digest / Date / 抽出 RENEW/LEASE/001-A / 001 整页）。独立切片 [`WO-ITEM-17-001-CHILD`](./WO-ITEM-17-001-CHILD.md) 已验收 leftover **Worker release terminalChildRevision 信封 Domain** 半边（闭集恰好 RELEASE 三键 + `terminalChildRevision`；必须抽出 RELEASE 三键；`terminalChildRevision` leftover 钉整数 `1..2147483647` 非 `-0`；不解 persist / tag / digest / Date / 缺 terminalChildRevision 退回 RELEASE / 抽出 RENEW/LEASE/001-A / 001 整页）。独立切片 [`WO-ITEM-17-001-CLAIM`](./WO-ITEM-17-001-CLAIM.md) 已验收 leftover **Worker claim 信封 Domain** 半边（闭集恰好 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`workerRef` leftover 钉 ExactRef `"worker"`；`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`；`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`；`idempotencyKey` leftover 钉 identity；不解 persist / tag / digest / Date / 抽出 CHILD/RELEASE/RENEW/LEASE / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-SHIFT`](./WO-ITEM-17-001-SHIFT.md) 已验收 leftover **Subagent mutation 信封 Domain** 半边（闭集恰好 `{ childRef, expectedRevision, from, to, reasonCode }`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`；`from`/`to` leftover 钉九字面；`reasonCode` leftover 钉 identity；不解 persist / tag / digest / Date / 转移表 / 抽出 CLAIM/HANDLE / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-CONTROL`](./WO-ITEM-17-001-CONTROL.md) 已验收 leftover **Subagent control receipt 核心信封 Domain** 半边（闭集恰好 `{ childRef, previousState, state, revision, replayed }`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`previousState`/`state` leftover 钉九字面；`revision` leftover 钉整数 `1..2147483647` 非 `-0`；`replayed` leftover 钉 boolean；数组 extra；不解 persist / tag / digest / Date / 数组界 / 抽出 SHIFT/HANDLE / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-INTERVENE`](./WO-ITEM-17-001-INTERVENE.md) 已验收 leftover **Intervention prepare 核心信封 Domain** 半边（闭集恰好 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`anchorEventRef` leftover 钉 ExactRef `"event"`；`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`；`idempotencyKey` leftover 钉 identity；`action` extra；不解 persist / tag / digest / Date / action 联合 / 抽出 CONTROL/SHIFT / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-RECEIPT`](./WO-ITEM-17-001-RECEIPT.md) 已验收 leftover **Intervention receipt 核心信封 Domain** 半边（闭集恰好 `{ ref, intentRef, childRef, revision, state, replayed }`；`ref` leftover 钉 ExactRef `"intervention-receipt"`；`intentRef` leftover 钉 ExactRef `"intervention-intent"`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`revision` leftover 钉整数 `1..2147483647` 非 `-0`；`state` leftover 钉九字面；`replayed` leftover 钉 boolean；不解 persist / tag / digest / Date / action 联合 / 抽出 INTERVENE/CONTROL / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-INTENT`](./WO-ITEM-17-001-INTENT.md) 已验收 leftover **Intervention intent 核心信封 Domain** 半边（闭集恰好 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`；必须抽出 `{ permissionImpact }` 调用 001-D；`ref` leftover 钉 ExactRef `"intervention-intent"`；`childRef` leftover 钉 ExactRef `"subagent-run"`；`anchorEventRef` leftover 钉 ExactRef `"event"`；`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`；`expiresAt` leftover 钉 identity；`actionFingerprint` extra；不解 persist / tag / digest / Date / action 联合 / 抽出 INTERVENE/RECEIPT / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-FORK`](./WO-ITEM-17-001-FORK.md) 已验收 leftover **Session fork 核心信封 Domain** 半边（闭集恰好 `{ sourceSessionRef, contextInheritance, idempotencyKey }`；`sourceSessionRef` leftover 钉 ExactRef `"session"`；`contextInheritance` leftover 钉字面 `"none"`；`idempotencyKey` leftover 钉 identity；`anchorEventRef` extra；不解 persist / tag / digest / Date / leftover 钉 `all|anchored` / 抽出 INTENT / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-WAIT`](./WO-ITEM-17-001-WAIT.md) 已验收 leftover **WaitInput targets 数组 Domain** 半边（闭集恰好 `{ targets }`；`targets` leftover 钉 dense `1..8` unique ExactRef `"session"`；`timeoutMs` / `afterCursors` extra；不解 persist / tag / digest / Date / wait I/O / leftover 钉 timeoutMs / 抽出 001-B / leftover 钉 digest / 001 整页）。独立切片 [`WO-ITEM-17-001-EVIDENCE`](./WO-ITEM-17-001-EVIDENCE.md) 已验收 leftover **result envelope evidenceRefs 信封 Domain** 半边（闭集恰好 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`；必须抽出 RESULT 四键；`evidenceRefs` leftover 钉 dense `0..64` ExactRef `"evidence"`；空数组合法；不发明 unique；`resourceRefs` extra；不解 persist / digest / Date / 缺 evidenceRefs 退回 RESULT / 整包喂 RESULT / 抽出 COMMIT / 001 整页）。独立切片 [`WO-ITEM-17-001-RESOURCES`](./WO-ITEM-17-001-RESOURCES.md) 已验收 leftover **result envelope resourceRefs 信封 Domain** 半边（闭集恰好 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs }`；必须抽出 EVIDENCE 五键；`resourceRefs` leftover 钉 dense `0..64` ExactRef `"result-resource"`；空数组合法；不发明 unique；`summary` extra；不解 persist / digest / Date / 缺 resourceRefs 退回 EVIDENCE / 整包喂 EVIDENCE / 抽出 RESULT / 001 整页）。独立切片 [`WO-ITEM-17-001-SUMMARY`](./WO-ITEM-17-001-SUMMARY.md) 已验收 leftover **result envelope summary 信封 Domain** 半边（闭集恰好 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`；必须抽出 RESOURCES 六键；`summary` leftover 钉 identity UTF-8 `0..8192`；空串合法；不解 Date；不做 redaction；`usage` extra；不解 persist / digest / Date / 缺 summary 退回 RESOURCES / 整包喂 RESOURCES / 抽出 EVIDENCE / leftover 钉 usage / 001 整页）。**本页仍 `incomplete/blocked`，不得标 ready。** leftover：timeoutMs 无合同 max / afterCursors Record / action 联合 / persist / fingerprint digest / ControlReceipt 数组；spawn persist；result usage；envelopeFingerprint digest。10-002 / 08-004 不得借本页标 ready。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Subagent, assignment, parent-link and budget domain with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-17-001 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。
