# ITEM-14 Tool Runtime Behavior

`WO-ITEM-14-008-A` 已验收 Domain web-search `freshness`：`day|week|month|year`。未知字面为 `TOOL_INPUT_INVALID`。hostname / HTTP / Provider 仍归 008 后继，不在 leftover unique tool-search。

`WO-ITEM-14-008` leftover unique 证明：`createToolSearchBuiltin` duck-type `catalog.list` 恰好一次并投影 `{ref,title,effectClass}`；items 无 `attachmentState` / schema / execute handle；extra `execute`/`callback`/`origin` 使 list=0；缺 `catalog.list` factory 失败。web-search HTTP / multimodal / parent-summary 仍 out of scope。

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
| BEH-ITEM-14-001 | exact manifest+attachment、valid input、allow policy | single `prepare Effect→Policy/approval→fence→execute→receipt` broker path；schema-valid observation/receipt；large output resource；source不改变security chain |
| BEH-ITEM-14-002 | unknown/stale/schema invalid/missing-mismatch attachment/Policy deny | implementation/Host executor=0；stable error；no grant/fence；Run snapshot unchanged |
| BEH-ITEM-14-003 | queued cancel、running timeout/cancel | queued不dispatch；running propagatesAbort；known-no-effect→failed/cancelled，unknown→reconcile；auto retry=0 |
| BEH-ITEM-14-004 | same key/tool/input terminal replay；same key changed call | former original receipt/executor count unchanged；latter`IDEMPOTENCY_CONFLICT`；Tool own idempotency不替代Effect |
| BEH-ITEM-14-005 | crash before fence/after dispatch/before event | before fence re-evaluate/reapprove；after dispatch no receipt→reconcile；terminal只补ITEM-04 event，executor=0 |
| BEH-ITEM-14-006 | two reads、same resource mutation、sibling failure | reads may parallel；same lock FIFO+fingerprint recheck；observations logical order；sibling按frozen policy不隐式cancel |
| BEH-ITEM-14-007 | input/output/catalog/error含secret/path/large body | only schema-safe summary/hash/size/refs；catalog无attachment/callback；raw正文泄漏0 |
| BEH-ITEM-14-008 | proposal后target/tool/attachment/Hook input/policy变化 | old confirm rejected；new prepare required；executor/write count=0；oldgrant失效 |
| BEH-ITEM-14-009 | web redirect private/DNS rebind/credential/non-HTTPS/MIME/bomb | Host每hop abort；no successful content resource；valid page inert/untrusted且active content执行=0 |
| BEH-ITEM-14-010 | AskUser builtin valid/respond/cancel | exactly one ITEM-10 `Pending`；broker 不建 waiting state；response 成为 structured observation；Session cancel 使 Pending 不可响应 |
| BEH-ITEM-14-011 | P1 web-search exact Provider/config、network deny/unavailable、bounded result、credential/cookie canary、oversize body、cancel/crash | enabled exact match 时只调用 requested Provider 一次，返回≤20个稳定排序且逐项带 provenance 的 inert result；正文/raw response只进 untrusted ResultResource。missing/disabled/stale/mismatch/Host network unavailable 或任一 DNS/redirect/policy deny 时 dispatch=0，且改用其他 Provider、web-fetch、browser、cookie/no-auth 的次数均为0。credential/cookie/Authorization canary 在 event/error/receipt/resource metadata 中为0；fence前cancel dispatch=0，dispatch后unknown进入reconciliation-required，自动retry/fallback=0；terminal replay executor count不增加 |
| BEH-ITEM-14-012 | 每个 P0 system Tool 经模型调用 | adapter 只做 schema/exact-ref/projector 并调用表中 primary service 一次；ITEM-14 新增业务 repository/state transition count=0 |
| BEH-ITEM-14-013 | module disabled/unavailable、大输出、二进制/正文、运行中 Tool registry 变更 | frozen snapshot 不追 latest；unavailable 稳定失败且 delegate/effect=0；超限只返 bounded summary + ResultResourceRef，各 adapter 私有截断分支=0 |

ACT-002 只证明：BEH-ITEM-14-002 的 unknown / schema-invalid / missing-mismatch（本切片无 executor，Host/execute count 恒 0）；BEH-ITEM-14-004 的 registry same-key replay 与 `IDEMPOTENCY_CONFLICT`（不是 Effect idempotency）；BEH-ITEM-14-007 的 catalog/error 无 attachment/callback/title 泄漏。Policy deny、broker cancel、Effect replay、restart-after-dispatch 仍归 003+。

`WO-ITEM-14-006-A` 额外证明：只读 builtin 的 schema-invalid / 未知 mode / fingerprint mismatch 使 `FileReadPort` 调用次数 = 0；`mode` 与 `list|find|grep|readText` 一一对应；scripted `FILE_POLICY_DENIED` 原样抛出；error/output 无绝对路径。write/command/execute 仍归 006 leftover。

`WO-ITEM-14-006` leftover write-file 已证明：`write-file` 先 `preparePatch` 再 `commitPatch`；缺 Port 方法 / extra `origin`/`path`/`fetch`/`hunk` 使 Port=0；`CHECKPOINT_REQUIRED` / `FILE_POLICY_DENIED` / `SECRET_SCAN_REQUIRED` / `SANDBOX_LEASE_*` 原样上抛；`edit-file` / `run-command` / `script` / `web-fetch` → `TOOL_DISPATCH_UNAVAILABLE` 且 Port=0。

`WO-ITEM-14-006` leftover remaining unique 证明：`run-command` duck-type `CommandPort.execute` 恰好一次并交回六键 leftover receipt；缺 Port 方法 / extra `origin`/`path`/`fetch`/`shell`/`cancel` 使 execute=0；`COMMAND_DENIED` / `COMMAND_*` 原样上抛；`write-file` / `edit-file` / `script` / `web-fetch` / `ask-user` → `TOOL_DISPATCH_UNAVAILABLE` 且 execute=0。edit hunk / script Host / 14-004 第一波 / 14-009 bind 仍 out of scope。

`WO-ITEM-14-004-A` 已验收 Domain 波次分类：两读可并行、同 lock / serial FIFO、不回填更早波次。dispatch / fingerprint 复验仍归 004 整页。

`WO-ITEM-14-004-B` 已验收 Domain sibling cancel：`continue` 不取消；`cancel-siblings` 只收未 dispatch。未知字面为 `TOOL_SCHEDULE_INPUT_INVALID`。fingerprint 复验 / dispatch 仍归 004 整页。

`WO-ITEM-14-004-C` 已交付 Domain completion 提交序：`commitRefs` 只按 `logicalIndex`；`occurredAtMs` 是已复制墙钟事实，倒序不得改提交序。不调 ClockPort，不写 journal。dispatch / fingerprint 复验 / journal persist 仍归 004 整页。

### BEH-ITEM-14-014 leftover subsequent-wave dispatch

Given 同 lock 两读，When `dispatchToolWaveV1`，Then 第一波 succeeded 后第二波仍 invoke，`invokeCount=2`。

Given `waves[0]` 读 succeeded 且 `waves[1]` 为 `write-file`，When dispatch，Then 写 builtin 被 invoke。

Given 第一波 failed，When 存在后继写波，Then 写 invoke=0。

Given `waves[0]` 含 `write-file` 或单独 `run-command`，When dispatch，Then 仍 `TOOL_DISPATCH_UNAVAILABLE` 且 invoke=0。

Given 后继波含 `edit-file`/`script`，When dispatch，Then `TOOL_DISPATCH_UNAVAILABLE` 且 invoke=0。禁止 journal。禁止 `004-D`。

### BEH-ITEM-14-015 — M3 Tool broker prepare source

`prepare` leftover-pin authorized + command handles 后签发 `m3-tool-call` prepared handle。effectRef mismatch / extra-key → `TOOL_INPUT_INVALID`。same closed input digest 相等。不 execute、不 spawn、不写 composition。handleDigest 不是执行证明。

`WO-ITEM-14-007-A` 已验收 Domain 输出放置：32KiB inline、超限/binary 进 resource、schema/redaction 失败不 inline。AskUser leftover 见下。

`WO-ITEM-14-007` leftover 额外证明：`ask-user` 对普通 Pending 恰好一次 `persistOpenPending`；`effect_approval` / extra `origin` persist=0。observation persist / waiting-input 仍 out of scope。

`WO-ITEM-14-005` leftover 额外证明：`web-fetch` 恰好一次 duck-type `fetch`；`http://` / userinfo / extra `origin`/`cookies` fetch=0；write/command kind → `TOOL_DISPATCH_UNAVAILABLE`。Host DNS / redirect 仍 out of scope。

`WO-ITEM-14-009` leftover 已交付：testing `bindMockToolRuntimeV1` 必须调用 shipped 五个 create factory。

`WO-ITEM-14-009` leftover remaining unique 证明：一次 bind 必须再调 shipped `createRunCommandBuiltin`；缺 `commands` / extra `shell` bind 失败且 factory=0；edit-file / script / public TestKit / 14-004 第一波仍 out of scope。

`WO-ITEM-14-002` leftover 额外证明：已登记 Tool 经 `createToolFreezeService` + `freezeModelToolBundleV1` 交出 metadata-only `FrozenModelToolBundleV1`；extra `origin`/`callback`/`execute` freeze=0；fingerprint/tombstone drift 发 `MODEL_TOOL_DEFINITION_STALE` 且不得含 attachment。Host execute / 03-010 整页仍 out of scope。

`WO-ITEM-14-003-B` 已验收 Domain execute 状态：authorized→dispatching→observing→终态；未 dispatch 可 cancel/fail；unknown 进 reconciliation-required。Host execute / fence persist 仍归 003 余页。

## Builtin-specific safety

- Read/search仍走Policy/root/ignore/limits；`safe_read`不是unrestricted。
- Write/edit必须proposal + current target fingerprint + one-shot grant + Policy/lease/fence + ready matching checkpoint；任一缺失Host write=0。
- Command只传 exact `CommandIntent { kind: "execute-program", spec: CommandSpec }`；Script只传ITEM-13 `ScriptExecutionSpec`，不得用Tool adapter拼shell、`-e/-c`、stdin code或dynamic interpreter。
- Web fetch在Plan mode即使Effect class=`safe_read`也被ModeProfile的Tool-network gate拒绝；ITEM-03 Provider model transport不走本adapter。Web search同样必须经过Tool-network gate，但使用独立 exact Provider/config 和 `CTR-ITEM-14-013`，不能拿web-fetch URL合同或Provider model transport代替。
- ToolSearch P1只返回catalog metadata；调用search本身不执行returned Tool。

## Partial and non-rollbackable effects

Output validation失败时，如果Effect已known succeeded，EffectReceipt必须如实保留，ToolReceipt为failed并引用Effect，不得回滚/改写事实。External network/process/file Effect由ITEM-10/13 truth决定；unknown不自动retry。Attachment是ephemeral，restart缺失explicit unavailable，不回退到latest或另一implementation。

任何实现持久化callback、建立source-specificbroker/approval、让catalog可execute、绕过checkpoint、在ITEM-13创建builtin、把web raw active content交App、让web-search读取cookie/credential或静默fallback、或把P1 feature设为P0 prerequisite，必须停止`contract_review`。
