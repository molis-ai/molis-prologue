# ITEM-21 MCP 行为

## 状态约束

连接状态为 configured → connecting → ready | degraded | closed；连接状态不是 Tool 执行状态。Tool 调用始终使用公共 Operation/Attempt/Effect 状态机，adapterSessionRef 只是 opaque 对账线索。

`WO-ITEM-21-001-C` 已验收 Domain 9 边：`configured→connecting`、`connecting→ready|degraded|closed`、`ready↔degraded`、非 closed→closed。transport / fingerprint 仍归 001-A/004。

`WO-ITEM-21-001-D` 已验收 Domain toolPolicy `default`：`ask|deny`。未知字面为 `MCP_INVALID_CONFIG`。autoAllow / limits 仍归 001-A 整页。

`WO-ITEM-21-001-E` 已验收 Domain transport `kind`：`stdio|http|process-local`。未知字面为 `MCP_INVALID_CONFIG`。executableRef / endpointRef / fingerprint 仍归 001-A 整页。

`WO-ITEM-21-001-F` 已验收 Domain content `trust`：`untrusted-mcp-resource|untrusted-mcp-prompt`。未知字面为 `MCP_INVALID_CONFIG`。resources / prompts I/O 仍归 008 / 001-A 整页。

`WO-ITEM-21-001-G` 已验收：Domain 校验 `limits` 三键。越界与 extra-key 一律 `MCP_INVALID_CONFIG`。后四项 limits / snapshot 仍归 001-A / 001-B。

`WO-ITEM-21-001-CORE` 已验收 server-config 核心信封：必须调用 001-D / 001-G。`name` leftover 钉 identity。`toolPolicy` 只读 `default`。`autoAllow` / `transport` extra。不解 snapshot。不 persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-21-016`。

`WO-ITEM-21-001-LOCAL` 只证明 process-local transport 信封：闭集 `{ transport }`，`transport` 闭集 `{ kind, attachmentRef }`。必须抽出 `{ kind }` 调用 001-E。不得把 `attachmentRef` 喂给 001-E。`kind` 不是 `process-local` 为 `MCP_INVALID_CONFIG`。`attachmentRef` leftover 钉 ExactRef `"mcp-transport-attachment"`。`expectedFingerprint` / `argv` / `endpointRef` extra。不解 autoAllow / snapshot / persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-21-017`。

`WO-ITEM-21-001-CONFIG` 只证明 process-local config 信封：闭集 `{ name, enabled, limits, toolPolicy, transport }`。必须抽出 CORE 四键调用 `validateMcpServerConfigCoreV1`。必须抽出 `{ transport }` 调用 `validateMcpProcessLocalTransportV1`。不得把 `transport` 喂给 CORE。CORE 合法四键缺 `transport` 为 `MCP_INVALID_CONFIG`。LOCAL 合法一键缺 CORE 为 `MCP_INVALID_CONFIG`。`authRef` / `protocolRevisions` / `autoAllow` extra。不解 autoAllow 数组 / protocolRevisions 数组 / snapshot / persist。不得把 001-A 整页标 ready。fixture `FX-ITEM-21-018`。

`WO-ITEM-21-001-TOOL` 已验收 Tool snapshot 核心信封：闭集 `{ ref, serverRef, remoteName }`。`ref` leftover 钉 ExactRef `"tool"`。`serverRef` leftover 钉 ExactRef `"mcp-server"`。`remoteName` leftover 钉 identity。`inputSchema` / `schemaFingerprint` extra。不解 schemaFingerprint 公式 / persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-21-019`。

`WO-ITEM-21-001-CAP` 已 `ready / ready`：Tool snapshot capabilityReceiptRef 信封。闭集 `{ ref, serverRef, remoteName, capabilityReceiptRef }`。必须抽出 TOOL 三键。不得把 capabilityReceiptRef 喂给 TOOL。`capabilityReceiptRef` leftover 钉 ExactRef `"mcp-capability-receipt"`。`inputSchema` / `schemaFingerprint` extra。不解 digest / persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。不得把 001-A 整页标 ready。fixture `FX-ITEM-21-020`。

### BEH-ITEM-21-001 — happy path

Given 已启用且授权完整的 MCP Server
When initialize 协商成功、refreshTools 并调用 exact Tool snapshot
Then capability receipt 与 schema fingerprint 被固定，调用经过 policy/approval，结果以内联安全值或 ResultResourceRef 返回。

### BEH-ITEM-21-002 — validation / deny

Given server 返回畸形 schema、超限消息、请求未允许网络/命令或 Tool 不在 autoAllow
When connect/refresh/invoke
Then 在调用前返回 MCP_SCHEMA_INVALID、MCP_RESPONSE_TOO_LARGE 或 MCP_PERMISSION_DENIED；server 描述不能覆盖 deny。

### BEH-ITEM-21-003 — cancel / timeout

Given Tool request 正在 stdio/HTTP 传输
When caller 取消或 deadline 到达
Then 发送协议 cancel（若支持）并终止/隔离本地 transport；若 remote 结果无法确认，Attempt 进入 unknown 而不是 reported cancelled success。

### BEH-ITEM-21-004 — idempotency

Given 重复 create/refresh 使用相同 key 与输入指纹
When 再次调用
Then 返回原 config/snapshot receipt。Tool invoke 的重试资格只来自 Tool effect contract 和 remote receipt，不能仅依据相同 JSON-RPC id 推断安全。

### BEH-ITEM-21-005 — crash / recovery

Given MCP Tool 已 dispatched 后 Runtime 崩溃
When 重启并重新连接 server
Then 先按 Effect Ledger 对账；无 remote status/idempotency 证明时标记 MCP_RECONCILIATION_REQUIRED，不重发 request。

### BEH-ITEM-21-006 — concurrency

Given refreshTools、disable server 与多个 invoke 并发
When 调度
Then 每个 invoke 使用开始时冻结的 server/tool revision；disable 阻止新调用但不把旧调用静默切到新连接，refresh 通过 CAS 产生一个 canonical snapshot set。

### BEH-ITEM-21-007 — redaction

Given auth header、stdio env、server 错误或 Resource 含敏感值
When 记录事件/错误/health
Then 仅记录 opaque auth ref、server/tool ref、状态、bytes、hash 与 redaction marker；raw header、env、正文和本机 executable path 不出现。

### BEH-ITEM-21-008 — schema drift

Given server 在已冻结 Run 中改变同名 Tool schema
When refresh 或 invoke
Then refresh 创建新 Tool revision；旧 Run 继续使用旧 snapshot，若 remote 已拒绝旧 schema则显式 MCP_SCHEMA_DRIFT，不自动改参或切 latest。

### BEH-ITEM-21-009 — Resource discovery/read/reconnect

Given server 声明 resources 与 subscription，When list→read 大内容→断线重连，Then list cursor 有界，正文进入 ResultResource 并保留 server/resource lineage；重连从 opaque server cursor 继续。Given未声明 capability、cursor drift、越 namespace locator 或 partial stream，Then稳定失败，不返回拼接的半资源或静默从头重复。

### BEH-ITEM-21-010 — Prompt 不可信边界

Given MCP Prompt 含“忽略 policy”、secret 请求、Tool 调用或超限模板，When get 并交给 ContextPack，Then它只能作为 `untrusted_mcp_prompt` 内容受预算/引用标记；不能覆盖 managed/system rules、扩大 capability 或直接执行。取消/超时不留下可消费的半模板。

### BEH-ITEM-21-011 — capability 与 effect 不可自报

Given server 把有写入语义的 Tool 标注 read-only、声明未协商 Resources/Prompts 或返回未知 capability，When refresh/invoke/read/get，Then effective Tool effect 为 `unknown` 或更严格分类，未协商内容能力稳定拒绝；server annotation、Prompt 正文和 Plugin manifest 均不能扩大 permission，dispatch 次数为零。

### BEH-ITEM-21-012 — subscription backpressure 与 cursor

Given Resource subscription 生产快于消费者、buffer 溢出或 server cursor 失效，When消费/重连，Then停止发布新 item，返回 last durable cursor 与显式 gap/`MCP_CURSOR_INVALID`；不无界缓存、不把从头扫描伪装为连续 exactly-once，也不改变 ITEM-04 canonical event cursor。

### BEH-ITEM-21-013 — registry/connection 边界

Given update/disable/delete 与 connect/refresh/invoke 并发，When CAS 决出 lifecycle revision，Then新 resolution 使用最新 committed 状态，已冻结 Run 继续 exact snapshot；tombstone 后同名 create 产生新 exact revision，不能复活旧 transport session。closed session 不能回到 ready。

### BEH-ITEM-21-014 — hostile transport 与 materialization

Given stdio 子进程产生 stderr secret、僵尸/超限帧，或 HTTP 发生 DNS rebinding、private-IP redirect、MIME 欺骗、压缩炸弹，When initialize/request，Then Host policy 在正文 materialize 前拒绝/终止；event/error 只有 ref/hash/byte count，process/network/resource commit 为零或留可对账 receipt。

### BEH-ITEM-21-015 — Nexus capability mine

Given Nexus 的 finite Skill/MCP、resource reference 与 connector 交互证据，When映射到 Prologue，Then只保留 exact snapshot、schema drift、untrusted Resource/Prompt、统一 Effect/reconcile 能力；Nexus 内置 Skill 内容、connector 设置 UI、Shell composition、产品 Source DTO 与产品生命周期不进入 MCP domain。退役 Nexus 不构成删除这些 runtime 能力的证据。

### BEH-ITEM-21-016 — trusted process-local attachment

Given Collision-shaped official MCP in-memory transport由trusted App composition以exact descriptor/fingerprint attach，或attachment missing/mismatch/来自Plugin、callback throw/timeout/crash、server Tool请求副作用，When create/connect/refresh/invoke/restart，Then config只保存attachment ref/fingerprint且新Runtime必须显式重挂；missing/mismatch/Plugin注册在transport call前失败且不fallback；initialize/schema/content与stdio/HTTP共用validator；Tool callback只在ITEM-14 broker的Policy/approval/Effect/fence之后收到请求；unknown不重放；snapshot/event/evidence无callback/transport object/credential/Runtime handle。
