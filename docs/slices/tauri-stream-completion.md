# Tauri network stream completion

Status: implemented, integrated and accepted, 2026-09-13. Native transport completion, complete consumer response and restart acceptance passed. The factual consumer report required explicit human review and correction; first-pass model accuracy is not claimed. This is a regression in the already-completed Host network transport, required by consumer app's current readonly subagent acceptance. It does not advance Prologue's remaining scenario queue. Target: the real Tauri consumer receives the complete model response before a completed Run is persisted.

## Evidence and ownership

Consumer app's real Tauri + MiniMax-M3 parent Run `4-8kdf4` persisted only 1076 characters, ending at `mayEdit(session, now`, but marked completed. Both children had committed reports (3917/6157 characters). A QA-only wrapper of the actual public Host network call then observed 333 chunks / 66378 characters / 2170 text characters when executeModelNetwork resolved completed; another 15 chunks arrived afterward, making 348 / 68255 / 2234, including `message_delta: end_turn` and `message_stop`. The wrapper stores counts and allowlisted frame kinds only, no raw protocol payloads or credentials.

Current call chain: Rust reqwest bytes → Tauri onFrame Channel → createTauriHost.executeModelNetwork → Model parser → Agent/Session committed result. Rust sends frames then returns an invoke result. Different IPC routes can arrive out of order. JS returns on invoke resolution and closes the parser before queued Channel frames arrive. This is a Host transport defect. Do not work around it in consumer app, prompts, Model parser EOF semantics, or Agent loop.

## Contract

Public ModelNetworkPort API remains unchanged. Before executeModelNetwork resolves successfully, every response callback and body chunk for that execution must have been delivered exactly once, in order; no callbacks may arrive after settlement. onResponse, when requested, remains at most once and precedes any onFrame. Non-2xx status is still delivered when onResponse exists and remains MODEL_HTTP_ERROR otherwise. Existing auth, permissions, timeout, redirect, HTTP methods, cancellation and Host inspect states stay intact.

Use one internal typed Tauri Channel for response metadata, body chunks, and a final transport marker. Exact internal wire shapes:

```ts
{ type: "response", info: ModelNetworkResponseInfo }
{ type: "chunk", text: string }
{ type: "finished", outcome: "completed" | "cancelled" }
```

Native model_network_execute receives `onFrame` for that typed Channel and `withResponse` boolean (default false at native boundary) instead of the separate optional `onResponse` Channel. Its successful invoke result remains `"completed" | "cancelled"`. Emit exactly one finished marker for each successful/cancelled return, including pre-cancelled and mid-stream cancellation; error returns still reject. Metadata, body and final marker travel through the same ordered channel. Keep existing native metadata filtering and channel-specific response behavior.

JS returns only after BOTH the invoke result and ordered finished marker have arrived and agree. A marker before invoke resolution must not report success early. Invoke rejection must settle promptly without waiting forever for a marker. Native errors or invalid transport messages produce a stable safe failure and suppress any later callback; callback/decoder errors must not turn into an unhandled async exception or a never-settling call. Do not add sleep/grace-delay heuristics, replay, retries, raw-frame persistence, arbitrary count limits or a second stream implementation. SDK and native crate are rebuilt together; no legacy-wire fallback or mixed-version promise is added.

The mandatory delivery ordering is a hard Host boundary. Tauri remains a replaceable Host implementation. No new App or user-facing setting is needed. No model selection, permissions, credentials, budgets or plugin tool scopes change.

## Scope and dependencies

Main owns this contract, requirement links, independent acceptance, real desktop QA and drift-checked integration. Sole production writer is Grok CLI, grok-4.6/xhigh, in an isolated copy of the current formal tree (including existing dirty changes). No commit/push/merge/publish. Preserve unrelated changes, dependencies and SDK prerequisites.

Writer allowed code/test paths only:
- packages/sdk/src/host/plugin/tauri.ts
- packages/sdk/src/host/core/contract.ts (clarifying completion contract comments only)
- packages/sdk/test/tauri-network-stream.test.ts (new behavioral tests)
- packages/sdk/test/tauri-contract.test.ts (only relevant command-shape alignment if necessary)
- crates/prologue-host-tauri/src/lib.rs (network command/transport shape only)
- crates/prologue-host-tauri/tests/mcp_network.rs (keep existing HTTP assertions; adapt transport and test marker ordering/cancellation)

No Model/Agent/parser/Session code, consumer app product code, dependency upgrades, Host permission changes, or unrelated refactoring. If a required boundary exceeds these paths, report evidence before proceeding.

## Acceptance and verification

1. Through actual createTauriHost, control an IPC invoke result that resolves before queued body and finished messages. execute remains pending; caller receives the entire independently specified body once, then terminal result; no late callback afterward. Repeat opposite ordering (marker first, invoke last).
2. Actual public SDK model/Agent path using this Host transport must commit the complete tail and real stop reason, proving parser closure follows delivery. Main owns an independent check; no source-text assertion can replace it.
3. Native real loopback HTTP → production Tauri command emits ordered metadata/body/finished; the existing MCP methods, filtering, non-2xx handling, credentials-not-read and network restrictions remain verified. Cancellation before network and during response produce cancelled (not completed); rejection and invalid messages settle without hanging or leaking raw payload.
4. SDK production build and targeted Host/Model/Agent/MCP regressions pass. Avoid changing unrelated existing typecheck diagnostics.
5. Real consumer app Tauri + configured Provider reads fixtures through two named children, collects both full reports, and persists a complete factual final answer. QA counters show zero body/terminal frames after execute resolves; restart preserves the same committed result. Functional/visual/cancel/recovery checks already passed are not repeated unless this change affects them.

Commands (candidate root):
- ./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json
- ./node_modules/.bin/vitest run packages/sdk/test/tauri-network-stream.test.ts packages/sdk/test/tauri-contract.test.ts
- cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test mcp_network

Main runs wider relevant regressions and a real Tauri consumer build after the bounded implementation. A green mocked transport test is not native acceptance. No production change is accepted without comparing candidate diff with this contract and preserving current formal-tree drift.


## Acceptance result, 2026-09-13 18:20

Five scoped production/test files were integrated after checking that the formal source still matched the worker baseline. The unchanged tauri-contract.test.ts, temporary QA observer/configuration and generated test records were not copied. SDK production build and five independent tests against the integrated formal SDK passed; the consuming consumer app formal tree passed typecheck, 439 tests across 61 files, and its frontend build. No commit, push or publication.

| Gate | Result |
| --- | --- |
| 1. Both IPC completion orders and terminal behavior | Passed: actual createTauriHost, early invoke/late body, marker before invoke, full tail exactly once, metadata before body, prompt invoke rejection and no late callbacks. The old implementation fails the independent early-completion and late-callback cases. |
| 2. Public Model/Agent commit and reopen | Passed in the five independent checks: real public Model/Agent code consumes this Host transport, preserves the literal full response and stop reason, commits and reopens the same result. Only Tauri IPC is controlled; no alternate parser/Agent loop. |
| 3. Native HTTP and cancellation | Passed: 11 production-command tests with real loopback HTTP cover metadata/body/finished ordering, pre/mid cancellation, methods, UTF-8, non-2xx behavior, filtering, permission denial and no credential read. |
| 4. Builds and regressions | Production SDK build and 20 scoped SDK Host tests passed. Wider eight-file SDK regressions: 68/72 passed; all four failures also fail on the unchanged baseline (three model-stream-shape assertions and one agent-continuation history-budget assertion). They are not introduced by this patch and were not changed. The existing 14 full-SDK typecheck test diagnostics were not claimed fixed. |
| 5. Real Tauri consumer | Passed, with human review/correction for content. The original same-task parent 4-83qyl and its two independent children commit complete bodies and stop before Host settlement; restart preserves all references and bodies. The original semantic errors remain in Needs work reports. Follow-up parent 3-7o6fp collected a fresh actual Reviewer sub-8-3y441 (4197 characters), correcting the boundary evaluation and arithmetic but retaining contradictory labels; its 6818-character parent report also invented earlier references. A second parent-only correction produced b-86dpc: a complete 1606-character factual final assessment, with both real defects, correct numeric counterexample, current role behavior, the source identifier, and no fabricated task IDs. This final Run executed no tools or new children. Its real network call delivered 218 chunks / 51974 characters, including 1606 text characters and end_turn/message_stop, before returning; lateFrames=0. After a genuine application restart, the entire final assessment and Needs work notes were visible unchanged, with model/write/command counts 0/0/0. The fixture remained byte-for-byte unchanged. |

The old 15 late chunks and false-completed partial body are reproduced transport failures fixed by this change. The newly observed wrong reading of a negated comparison and incorrect time arithmetic are model report errors; they are not attributed to missing transport data. Do not weaken the Host completion contract, change the provider/model, or add a consumer app timing workaround to obtain a green report. Follow the existing consumer acceptance flow and retain the original failed report.


Final consumer acceptance on 2026-09-13: the effective flow is inspect → mark an inadequate child result Needs work → continue the existing parent task → inspect the corrected result. Model narrative errors were corrected through that already-supported product flow, not by changing transport semantics or secretly accepting child results. The optional request for a reply shorter than 1000 characters was not strictly followed (actual 1606); it stayed inside the existing bounded response/UI limits. The two original transport orders, cancellation, all earlier native checks and formal regression results above remain the applicable evidence; no product code changed during this final content check. The consumer app readonly subagent work item is complete; multi-writer work and whole-version continuous-use acceptance remain separate.
