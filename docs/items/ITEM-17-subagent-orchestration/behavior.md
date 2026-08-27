# ITEM-17 Subagent 与编排行为

`WO-ITEM-17-001-A` 已验收 Domain worker lease `state`：`active|released|lost`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。lease persist / fence 仍归 001 整页 / 006。

`WO-ITEM-17-001-B` 已验收 Domain wait target `state`：`running|waiting|terminal|unavailable`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。wait I/O / cursor 仍归 015 / 001 整页。

`WO-ITEM-17-001-C` 已验收 Domain synthesis `policy`：`require_all|allow_partial|fail_fast`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。synthesis I/O / board 仍归 013 / 001 整页。

`WO-ITEM-17-001-D` 已验收 Domain intervention `permissionImpact`：`none|narrowing`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。intervention persist / fingerprint 仍归 011 / 001 整页。

`WO-ITEM-17-001-E` 已验收 Domain branch `state`：`active|promoted|archived`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。promote / persist 仍归 012 / 001 整页。

`WO-ITEM-17-001-F` 已验收 Domain result `outcome`：`completed|failed|cancelled|reconciliation_required`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。envelope persist / redaction 仍归 005 / 001 整页。

`WO-ITEM-17-001-G` 已验收 Domain synthesis result `state`：`completed|failed|reconciliation_required`。未知字面为 `SUBAGENT_ASSIGNMENT_INVALID`。synthesis I/O / board 仍归 013 / 001 整页。

`WO-ITEM-17-001-LINK` 只证明 ParentLink 三键闭集 Domain。不写 Store。不发明 fingerprint tag。不得把 001 整页标 ready。fixture `FX-ITEM-17-020`。

`WO-ITEM-17-001-FANOUT` 只证明 spawn depth=1 且同 Session 并发 8。不写 Store。不解 budget。不得把 001 整页标 ready。fixture `FX-ITEM-17-021`。

`WO-ITEM-17-001-BUDGET` 只证明 SubagentBudget 四键正安全整数。不写 Store。不解 spawn persist。不得把 001 整页标 ready。fixture `FX-ITEM-17-022`。

`WO-ITEM-17-001-SPAWN` 只证明 spawn 必填五键信封。必须调用 LINK / BUDGET。不 persist。不发明 kind/codec/tag。不得把 001 整页标 ready。fixture `FX-ITEM-17-023`。

`WO-ITEM-17-001-CHAR` 已验收 spawn characterRef 信封：闭集 SPAWN 五键 + `characterRef`。必须抽出 SPAWN 五键。不得把 `characterRef` 喂给 SPAWN。SPAWN 合法五键缺 `characterRef` 为 `SUBAGENT_ASSIGNMENT_INVALID`。本刀合法六键对 SPAWN 非法。`characterRef` leftover 钉 ExactRef `"character"`。`modelResolution` extra。`refinement` extra 仍为本刀 extra。JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。不解 persist / tag。不调用 LINK / BUDGET。不发明 `SUBAGENT_CHARACTER_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-024`。

`WO-ITEM-17-001-RESULT` 已验收 result envelope 核心信封：闭集 `{ schemaVersion, childRef, assignmentRef, outcome }`。必须抽出 `{ outcome }` 调用 001-F。不得把 refs / schemaVersion 喂给 001-F。001-F 合法 `{ outcome }` 对本刀非法。本刀合法四键对 001-F 非法。`schemaVersion` leftover 钉数字 `1`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`assignmentRef` leftover 钉 ExactRef `"task-assignment"`。`evidenceRefs` / `resourceRefs` / `usage` extra。不解 persist / tag / 数组界。不调用 SPAWN / CHAR / LINK / BUDGET。不发明 `SUBAGENT_RESULT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-025`。

`WO-ITEM-17-001-COMMIT` 已验收 result commit 信封：闭集 `{ childRef, expectedRevision, envelope }`。必须抽出 nested `envelope` 调用 RESULT。不得把 `childRef` / `expectedRevision` 喂给 RESULT。RESULT 合法四键作为根对本刀非法。本刀合法三键对 RESULT 非法。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉正整数非 `-0`。`envelopeFingerprint` extra。不解 persist / tag / digest。不调用 001-F / SPAWN / CHAR。不发明 `SUBAGENT_COMMIT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-026`。

`WO-ITEM-17-001-HANDLE` 已验收 Subagent handle 核心信封：闭集 `{ childRef, childSessionRef, assignmentRef, state, replayed }`。三枚 ExactRef leftover。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。COMMIT 合法三键对本刀非法。本刀合法五键对 COMMIT 非法。不解 persist / tag / 转移表。不调用 COMMIT / RESULT / SPAWN / CHAR。不发明 `SUBAGENT_HANDLE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-027`。

`WO-ITEM-17-001-TONE` 已验收 spawn refinement 信封：闭集 SPAWN 五键 + `refinement`。必须抽出 SPAWN 五键。`refinement` leftover 钉字面 `off|on`。`characterRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。`modelResolution` extra。SPAWN 合法五键对本刀非法。本刀合法六键对 SPAWN 非法。CHAR 合法六键对本刀非法。本刀合法六键对 CHAR 非法。缺 `refinement` 不得退回 SPAWN。不解 persist / tag / 016 编排。不调用 CHAR / LINK / BUDGET。不发明 `SUBAGENT_TONE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-028`。

`WO-ITEM-17-001-JOIN` 冻结 spawn TONE+characterRef 信封：闭集 TONE 六键 + `characterRef`。必须抽出 TONE 六键调用 `validateSubagentSpawnToneV1`。不得把 `characterRef` 喂给 TONE。TONE 合法六键缺 `characterRef` 为 `SUBAGENT_ASSIGNMENT_INVALID`。本刀合法七键对 TONE 非法。CHAR 合法六键对本刀非法。SPAWN 合法五键对本刀非法。`characterRef` leftover 钉 ExactRef `"character"`。CHAR 已 leftover 钉 SPAWN+characterRef 兄弟信封；JOIN 是 TONE 六键 + characterRef。`modelResolution` / `toolAllowlist` extra。缺 `characterRef` 不得退回 TONE。不解 persist / leftover 钉 modelResolution / leftover 钉 toolAllowlist。不调用 CHAR / SPAWN / LINK / BUDGET / kernel `validateExactRef`。不发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。禁止 wrapping CHAR leftover-pin refinement。禁止 dual-required。不得 leftover 钉 hopCount / digest / Date / persist。不得把 001 整页标 ready。fixture `FX-ITEM-17-051`。

`WO-ITEM-17-001-SNAP` 已验收 Subagent snapshot 核心信封：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` leftover 钉九字面。`parentLink` leftover 已由 001-TIE 领取。`budget` extra。HANDLE 合法五键对本刀非法。本刀合法六键对 HANDLE 非法。不解 persist / tag / 转移表。不调用 HANDLE / LINK / BUDGET / SPAWN。不发明 `SUBAGENT_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-029`。

`WO-ITEM-17-001-TIE` 已验收 Subagent snapshot parentLink 信封：闭集 SNAP 六键 + `parentLink`。必须抽出 SNAP 六键。必须抽出 nested `parentLink` 调用 LINK。`budget` leftover 已由 001-QUOTA 领取。SNAP 合法六键对本刀非法。本刀合法七键对 SNAP 非法。缺 `parentLink` 不得退回 SNAP。不解 persist / tag / digest。不调用 HANDLE / BUDGET / SPAWN。不发明 `SUBAGENT_TIE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-030`。

`WO-ITEM-17-001-QUOTA` 已验收 Subagent snapshot budget 信封：闭集 TIE 七键 + `budget`。必须抽出 TIE 七键。必须抽出 nested `budget` 调用 BUDGET。`reservedUsage` extra。TIE 合法七键对本刀非法。本刀合法八键对 TIE 非法。缺 `budget` 不得退回 TIE。不解 persist / tag / digest。不调用 SNAP / LINK / HANDLE / SPAWN。不发明 `SUBAGENT_QUOTA_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-031`。

`WO-ITEM-17-001-HOLD` 已验收 Subagent snapshot pendingRef 信封：闭集 QUOTA 八键 + `pendingRef`。必须抽出 QUOTA 八键。`pendingRef` leftover 钉 ExactRef `"pending"`。`eventCursor` leftover 已由 001-CURSOR 领取。QUOTA 合法八键对本刀非法。本刀合法九键对 QUOTA 非法。缺 `pendingRef` 不得退回 QUOTA。不解 persist / tag / digest。不调用 TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_HOLD_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-032`。

`WO-ITEM-17-001-CURSOR` 已验收 Subagent snapshot eventCursor 信封：闭集 HOLD 九键 + `eventCursor`。必须抽出 HOLD 九键。`eventCursor` leftover 钉 identity UTF-8 `1..256`。`reservedUsage` extra。HOLD 合法九键对本刀非法。本刀合法十键对 HOLD 非法。缺 `eventCursor` 不得退回 HOLD。不解 persist / tag / digest。不调用 QUOTA / TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_CURSOR_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-033`。

`WO-ITEM-17-001-LEASE` 已验收 Worker lease receipt 核心信封：闭集 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`。必须抽出 `{ state }` 调用 001-A。三枚 ExactRef leftover。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`expiresAt` leftover 钉 identity。`replayed` leftover 钉 boolean。`leaseMs` leftover 已由 001-RENEW 领取。001-A 合法 `{ state }` 对本刀非法。本刀合法七键对 001-A 非法。HANDLE 合法五键对本刀非法。缺 `fence` 不得退回 001-A。不解 persist / tag / digest / Date。不调用 HANDLE / CURSOR / SPAWN。不发明 `SUBAGENT_LEASE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-034`。

`WO-ITEM-17-001-RENEW` 已验收 Worker renew command 信封：闭集 `{ leaseRef, fence, leaseMs, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。LEASE 合法七键对本刀非法。本刀合法四键对 LEASE 非法。001-A 合法 `{ state }` 对本刀非法。不解 persist / tag / digest / Date。不调用 LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RENEW_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-035`。

`WO-ITEM-17-001-RELEASE` 已验收 Worker release command 信封：闭集 `{ leaseRef, fence, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`idempotencyKey` leftover 钉 identity。`terminalChildRevision` leftover 已由 001-CHILD 领取。RENEW 合法四键对本刀非法。本刀合法三键对 RENEW 非法。LEASE 合法七键对本刀非法。001-A 合法 `{ state }` 对本刀非法。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RELEASE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-036`。

`WO-ITEM-17-001-CHILD` 已验收 Worker release terminalChildRevision 信封：闭集 RELEASE 三键 + `terminalChildRevision`。必须抽出 RELEASE 三键。`terminalChildRevision` leftover 钉整数 `1..2147483647` 非 `-0`。RELEASE 合法三键对本刀非法。本刀合法四键对 RELEASE 非法。RENEW 合法四键对本刀非法。缺 `terminalChildRevision` 不得退回 RELEASE。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CHILD_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-037`。

`WO-ITEM-17-001-CLAIM` 已验收 Worker claim 信封：闭集 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`workerRef` leftover 钉 ExactRef `"worker"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。CHILD 合法四键对本刀非法。本刀合法五键对 CHILD 非法。RELEASE 合法三键对本刀非法。RENEW 合法四键对本刀非法。不解 persist / tag / digest / Date。不调用 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CLAIM_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-038`。

`WO-ITEM-17-001-SHIFT` 已验收 Subagent mutation 信封：闭集 `{ childRef, expectedRevision, from, to, reasonCode }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`from`/`to` leftover 钉九字面。`reasonCode` leftover 钉 identity。CLAIM 合法五键对本刀非法。本刀合法五键对 CLAIM 非法。HANDLE 合法五键对本刀非法。不解 persist / tag / digest / Date / 转移表。不调用 CLAIM / HANDLE / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_SHIFT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-039`。

`WO-ITEM-17-001-CONTROL` 已验收 Subagent control receipt 核心信封：闭集 `{ childRef, previousState, state, revision, replayed }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`previousState`/`state` leftover 钉九字面。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`replayed` leftover 钉 boolean。数组 extra。SHIFT 合法五键对本刀非法。本刀合法五键对 SHIFT 非法。HANDLE 合法五键对本刀非法。不解 persist / tag / digest / Date / 数组界。不调用 SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_CONTROL_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-040`。

`WO-ITEM-17-001-INTERVENE` 已验收 Intervention prepare 核心信封：闭集 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`idempotencyKey` leftover 钉 identity。`action` extra。CONTROL 合法五键对本刀非法。本刀合法四键对 CONTROL 非法。SHIFT 合法五键对本刀非法。HANDLE 合法五键对本刀非法。CLAIM 合法五键对本刀非法。缺 `anchorEventRef` 不得退回其它 Domain。不解 persist / tag / digest / Date / action 联合。不调用 CONTROL / SHIFT / HANDLE / CLAIM。不发明 `SUBAGENT_INTERVENE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-041`。

`WO-ITEM-17-001-RECEIPT` 已验收 Intervention receipt 核心信封：闭集 `{ ref, intentRef, childRef, revision, state, replayed }`。`ref` leftover 钉 ExactRef `"intervention-receipt"`。`intentRef` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。INTERVENE 合法四键对本刀非法。本刀合法六键对 INTERVENE 非法。CONTROL 合法五键对本刀非法。本刀合法六键对 CONTROL 非法。HANDLE 合法五键对本刀非法。缺 `intentRef` 不得退回其它 Domain。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / CONTROL / SHIFT / HANDLE。不发明 `SUBAGENT_RECEIPT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-042`。

`WO-ITEM-17-001-INTENT` 已验收 Intervention intent 核心信封：闭集 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`。必须抽出 `{ permissionImpact }` 调用 001-D。`ref` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`expiresAt` leftover 钉 identity。`actionFingerprint` extra。001-D 合法 `{ permissionImpact }` 对本刀非法。本刀合法六键对 001-D 非法。INTERVENE 合法四键对本刀非法。RECEIPT 合法六键对本刀非法。缺 `permissionImpact` 不得退回 001-D。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / RECEIPT / CONTROL。不发明 `SUBAGENT_INTENT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-043`。

`WO-ITEM-17-001-FORK` 已验收 Session fork 核心信封：闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey }`。`sourceSessionRef` leftover 钉 ExactRef `"session"`。`contextInheritance` leftover 钉字面 `"none"`。`idempotencyKey` leftover 钉 identity。`anchorEventRef` leftover 已由 001-ANCHOR 验收。`all` / `anchored` 非法。INTENT 合法六键对本刀非法。本刀合法三键对 INTENT 非法。缺 `contextInheritance` 不得退回其它 Domain。不解 persist / tag / digest / Date / P1 继承。不调用 INTENT / 001-D / INTERVENE。不发明 `SUBAGENT_FORK_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-044`。

`WO-ITEM-17-001-WAIT` 已验收 WaitInput targets 数组：闭集 `{ targets }`。`targets` leftover 钉 dense `1..8` unique ExactRef `"session"`。`timeoutMs` / `afterCursors` extra。001-B 合法 `{ state }` 对本刀非法。FORK 合法三键对本刀非法。缺 `targets` 不得退回 001-B。不解 persist / tag / digest / Date / wait I/O。不调用 FORK / 001-B。不发明 `SUBAGENT_WAIT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-045`。

`WO-ITEM-17-001-EVIDENCE` 已验收 result envelope evidenceRefs 信封：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`。必须抽出 RESULT 四键。`evidenceRefs` leftover 钉 dense `0..64` ExactRef `"evidence"`。空数组合法。不发明 unique。`resourceRefs` extra。RESULT 合法四键对本刀非法。缺 `evidenceRefs` 不得退回 RESULT。不解 persist / digest / Date。不发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-046`。

`WO-ITEM-17-001-RESOURCES` 已验收 result envelope resourceRefs 信封：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs }`。必须抽出 EVIDENCE 五键。`resourceRefs` leftover 钉 dense `0..64` ExactRef `"result-resource"`。空数组合法。不发明 unique。`summary` extra。EVIDENCE 合法五键对本刀非法。缺 `resourceRefs` 不得退回 EVIDENCE。不解 persist / digest / Date。不发明 `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-047`。

`WO-ITEM-17-001-SUMMARY` 已验收 result envelope summary 信封：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`。必须抽出 RESOURCES 六键。`summary` leftover 钉 identity UTF-8 `0..8192`。空串合法。不解 Date。不做 redaction。`usage` extra。RESOURCES 合法六键对本刀非法。缺 `summary` 不得退回 RESOURCES。不解 persist / digest。不发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-048`。

`WO-ITEM-17-001-STRUCT` 已验收 result envelope structuredResultRef 信封：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }`。必须抽出 SUMMARY 七键。`structuredResultRef` leftover 钉 ExactRef `"result-resource"`。`usage` extra。SUMMARY 合法七键对本刀非法。缺 `structuredResultRef` 不得退回 SUMMARY。不解 persist / digest。不发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-049`。

`WO-ITEM-17-001-ANCHOR` 已验收 Session fork anchorEventRef 信封：闭集 FORK 三键 + `anchorEventRef`。必须抽出 FORK 三键。`anchorEventRef` leftover 钉 ExactRef `"event"`。`all` / `anchored` extra。FORK 合法三键对本刀非法。缺 `anchorEventRef` 不得退回 FORK。不解 persist / digest / Date / P1 继承。不调用 WAIT / INTENT / 001-D。不发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-17-050`。

`WO-ITEM-17-001` leftover remaining unique KEEP_BLOCKED（2026-08-24）：A～ANCHOR 已关。剩余 unique 无独立可观察 leftover 可钉闭集：`timeoutMs` 无 max、`afterCursors` Record 界未钉、`action` 联合未钉、ControlReceipt 数组界未钉、`ExactModelSelection` / `PermissionProfileRef` / `UsageSummary` 属前置 Contract、fingerprint 公式未钉、`all|anchored` 是 P1、CHAR wrapping leftover-pin refinement 禁止、persist/CAS 仍缺。不得把 001 整页标 ready。禁止再拆单函数微 WO。

## BEH-ITEM-17-001 Happy path：子任务摘要回传

Given 父 Run、Task assignment 和受限工具集，When spawn 并完成 child，Thenchild 使用独立 Session/Context/预算执行，父只收到有界 summary、structured/resource/evidence refs 和 usage。

## BEH-ITEM-17-002 Validation 与 deny

Given child 请求父没有的 root、network、Tool、Skill 或更宽 sandbox，When spawn，Then返回 SUBAGENT_CAPABILITY_ESCALATION且不创建 child。非法/非当前 assignment 同样原子拒绝。

## BEH-ITEM-17-003 Cancel 与 timeout

Given queued child 被取消，Then不会 claim。Given running child 被父取消或预算/timeout 触发，Then停止新 turn/tool，传播 AbortSignal；已 dispatch unknown Effect 仍进入 reconcile而不是 cancelled。

## BEH-ITEM-17-004 Idempotency

Given同一 assignment/idempotencyKey 已 spawn，When重复请求，Then返回原 child handle；同 key 不同 resolution 返回冲突。terminal child result 重放不重新执行。

## BEH-ITEM-17-005 Crash 与 recovery

Given Runtime crash 时 child queued/waiting/paused，Then可安全恢复。Given running child 无 unknown Effect，Then按 Agent continuation 恢复。Given任何 Effect dispatching 无 receipt，Thenchild 与父关联任务进入 reconciliation_required。

## BEH-ITEM-17-006 Concurrency

Given P1 两个 child 同工程并行，Then预算先预留、读可并行、同 path mutation 由 ITEM-13 串行并复验。TaskBoard 依赖未满足的 child 不可 claim；完成顺序不改变 Synthesis logical order。

## BEH-ITEM-17-007 Redaction

Given child transcript、reasoning、Tool output 含敏感内容，When返回父或发公共事件，Then仅输出安全 summary、分类、hash、usage 和 refs；父无权限的资源 ref 也不得返回。

## BEH-ITEM-17-008 Worker lease

Given worker lease 到期，When新 worker 尝试 reclaim，Then先检查 durable state、heartbeat、Effect ledger 和 resumability；未知副作用存在时拒绝自动 reclaim。

## BEH-ITEM-17-009 Parent/child cancel 竞态

Given child 正在提交 terminal receipt 时父取消，Then journal/CAS 决定唯一 terminal truth；已 completed 不回退为 cancelled，父仍收到终态 envelope。

## BEH-ITEM-17-010 无 Character 模式

Given未提供 characterRef 且 Runtime 允许 default executor，When spawn，Then冻结匿名 executor 的 model/tool/policy snapshot并正常执行；不得伪造 Character entity。

## BEH-ITEM-17-011 Intervention anchor 与权限

Given intervention 锚点已过期、目标已终态或 action 扩大权限，When commit，Then零 child state/context mutation并返回稳定 stale/deny。Given合法 pause/narrow/inject-source，Then只生成一个 revision/receipt，重启 replay 不重复注入。

## BEH-ITEM-17-012 Branch 隔离与 promote

Given从父 turn 创建 Branch，When child branch 运行并 promote，Then branch 拥有独立 Session/journal/budget，父只接收选定 refs 与 receipt；父 pending approval/unknown Effect 不被复制，迟到 branch event 不写入已切换的父 turn。

## BEH-ITEM-17-013 Synthesis 缺失与稳定顺序

Given children 以不同 wall-clock 顺序完成且含 failed/missing/reconciliation，When按三个 policy 分别 synthesis，Then consumed order 始终来自 TaskBoard logical order；`require_all` 稳定失败，`allow_partial` 明列 gaps，`fail_fast` 不启动新的 child/外部 effect；重复调用本地 replay。

## BEH-ITEM-17-014 Waiting input owner 与父取消传播

Given child 进入 waiting_input，When 未授权 worker/模型尝试代答，Then 响应为零且 Pending 保持。授权 App/parent 通过 ITEM-10 exact Pending/revision 响应后才继续。Given parent cancel 与 child response/terminal 并发，Then CAS 决定唯一事实；nonterminal direct child 停止新工作，unknown Effect child 保持 reconciliation_required 并在父 receipt 明列 gap。

## BEH-ITEM-17-015 Replay / Side Session 边界

Given spawn、Intervention、Branch create/promote 或 Synthesis 使用相同 key/fingerprint 重放，Then返回原 child/intent/branch/result receipt，不创建第二 Session、注入或 synthesis。Side Session 的 event/replay cursor 独立；父只消费 selected result/evidence/resource refs，UI navigation、Shell routing 与产品 DTO 不进入 runtime truth。

## BEH-ITEM-17-016 Runtime/Mock/consumer parity

Given 相同 assignment、capability intersection、budget、lease、intervention、branch 与 synthesis fixture 进入 Runtime 与 Mock，When正常、cancel、stale、unknown Effect、reclaim 和 partial synthesis 路径执行，Then状态、稳定错误、logical order、result envelope 与 receipt fingerprint 相同；Mock 只可声明脚本化 worker/model/tool，不得宣称 OS isolation。Given parent consumer 只经 public facade，Then不得取得 child raw transcript、worker queue handle、TaskBoard write handle 或扩大 permission island。

## BEH-ITEM-17-017 Long-task / retry / restart / replay identity

Given long-running child 在 Turn/Iteration/Model Call/Tool 边界 stop、lease expiry 或 crash，When restart/reclaim/retry，Then只消费 ITEM-04/08 recovery 与 retry receipts：已提交 Call/Turn 不重放，new retry 使用新 Operation/Turn，unknown Effect 禁止 reclaim。Given从中间 event 创建 Branch，Then Branch 记录 exact anchor/cursor 与独立 Session lineage；partial/event gap 使 create/promote fail closed，不能把历史 replay 当作新的父 Run truth。

## BEH-ITEM-17-018 External / Local Agent connector consumption（P2）

Given ITEM-26 connector 未装配、attestation invalid、逐能力 grant 被拒绝或 parent ceiling 在 dispatch 前收紧，When prepare/dispatch external child，Then invoke count=0 且返回稳定 unavailable/deny，不回退为本地 child 或更宽权限。Given dispatch receipt 不确定，Then external child 与 assignment 进入 `reconciliation-required`，重启只 status/reconcile 不自动 invoke；collect 只接受 exact attempt/result refs并投影 bounded `SubagentResultEnvelope`，不接收 raw transcript、secret、裸路径或 connector repository handle。

## BEH-ITEM-17-019 WaitAny / WaitAll

Given 1..8 个 Session refs 与各自 afterCursor，When waitAny 在任一目标有新 fact、terminal、timeout/cancel 或 `timeoutMs=0`，Then 返回当前 canonical snapshots 并不写新 cursor。When waitAll，Then 只重复有界 waitAny 直到所有目标 terminal/unavailable 或 deadline；terminal result 仍须由 Goal/consumer 验证，不被标为 correct。

## BEH-ITEM-17-020 Wait data trust and recovery

Given 跨 Session 标题、摘要、result/resource 或 delivery item，When wait/list 投影，Then 全部为 untrusted data，不进 instruction tier 且不改变 capability。Given process restart/cursor gap，Then 只使用 ITEM-04 recovery/page 规则返回 gap/unavailable，不建 waiter state 或猜测缺失事件。

## BEH-ITEM-17-021 Detached/full refinement

Given P1 已启用 refinement strategy 与 candidate/evidence，When detached reviewer/Branch 完成，Then 只返回 accept/repair/append-board-tasks/blocked receipt，不改写已 terminal Run。Given SubagentFinalize deny/timeout/crash，Then child 不伪造 completed，按冻结 hook failure policy 进入 failed/blocked/reconcile；post-terminal hook 不被偷换为 blocking。

## BEH-ITEM-17-022 Fork inheritance

Given `none | all | anchored`，When fork，Then 只复制对应 committed history/safe refs 并重算权限上限；running Turn、Pending/grant、secret/credential、root capability、unknown Effect 与 attachment 数量均为0。Given stale anchor/cursor gap，Then child Session write=0 且稳定 conflict。

## BEH-ITEM-17-023 Spawn and orchestration bounds

Given child 试图再 spawn、同 Session 超过 8 个 active agents、targets>8 或 duplicate refs，When spawn/wait，Then Session/Operation/lease write=0 且稳定 limit error。Given module unavailable，Then ITEM-14 相应 system Tool 不可见/返 unavailable，不伪造空成功。

## BEH-ITEM-17-024 Child current initial attach

Given authoritative parent current snapshot `ref + hash`、与同一ParentLink/assignment绑定的requested narrowing和ITEM-12 published candidate，When candidate stored parent lineage与composition/subset preflight全部匹配，Then ITEM-17用一个`subagent-run` owner CAS同时提交immutable ParentLink、唯一current snapshot ref与首次可执行state。Given candidate仅published、parent/ref/hash或requested narrowing不匹配，Then child不可claim/execute，current binding与Session/Operation/effect均为0；published row只可作为unattached historical content。

## BEH-ITEM-17-025 Narrowing replace / race / historical content

Given现有child current binding与owner允许的显式narrowing boundary，When两个replace携带同一observed child state与relation revision并发，Then只有一个CAS winner替换current ref并推进一次独立relation revision，loser零写且不silent rebase。Given无关claim/wait/control/result mutation，Then relation revision不变。old permission snapshot仍可由ITEM-12 exact get审计，但不得通过该child current revalidate。

## BEH-ITEM-17-026 Response loss / restart / ITEM-12 read

Given attach/replace已commit但响应丢失或Runtime重启，When same binding identity重试，Then只inspect/replay exact `subagent-run` owner state/mutation fact并恢复同一ParentLink、current ref与relation revision，不查询snapshot latest、content edge、resolution receipt、Operation/journal或live Skill/Character registry。Given ITEM-12 revalidate在before/after之间观察到missing、ref变化或relation revision变化，Then verified handoff为0且ITEM-17不回滚、不自动换ref。

## BEH-ITEM-17-027 Parent lineage 与第二 writer deny

Given P0 child，When读取permission parent lineage，Then仅允许`subagent-run → root agent-run`一条durable ParentLink edge；cycle、第二parent、child再spawn或更深ancestor fail closed。Given child Session/Operation、TaskBoard、future child `agent-run`、Skill invocation、ITEM-12 content或caller hash尝试声明current，Then写入为0；root current仍归ITEM-08，Skill mode仍归ITEM-20，composition selection仍归ITEM-07。

## BEH-ITEM-17-028 Collaboration strategy profiles

Given同一committed TaskBoard与Goal binding分别使用serial-manager-worker、parallel-map-reduce或review-repair profile，When strategy运行，Then只产生有界、可复验的intent batch；实际spawn/wait/cancel/synthesize/terminal write由ITEM-17既有service完成。profile切换不能改变Task DAG、Goal acceptance、权限岛或Effect链。

## BEH-ITEM-17-029 Collaboration isolation and deny

Given strategy返回未满足dependency的spawn、超过8个active agent、越权child、stale result、raw transcript或direct Effect/Store handle，WhenApplication复验，Then整项或整batch按Contract拒绝，相关child/Task/Goal/Effect write=0；不得自动修正成更宽权限或另一Task。

## BEH-ITEM-17-030 Collaboration restart and deterministic synthesis

Givenchild以不同wall-clock顺序完成、Runtime crash或strategy进程内状态丢失，When恢复，Then只从committed Board/child/result/budget facts与原exact strategy receipt重算，logical order保持；已spawn/terminal child不重做。无法证明原状态时blocked/reconcile，只有显式same-slot fallback可调用一次。
