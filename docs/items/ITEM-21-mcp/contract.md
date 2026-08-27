# ITEM-21 MCP 合同

## 合同版本

Contract version: 1.0.0-draft。公开 surface 位于 @prologue/sdk/mcp。MCP protocol revision 是连接协商结果，与本合同版本分离；连接 receipt 必须记录 requested/supported/effective revision。

## 公共类型草案

~~~ts
type McpServerConfig = {
  name: string; // leftover 钉 identity UTF-8 1..256；P0 Domain validateMcpServerConfigCoreV1。process-local config 信封 P0 Domain validateMcpProcessLocalConfigV1：闭集恰好 { name, enabled, limits, toolPolicy, transport }。必须抽出 CORE 四键调用 validateMcpServerConfigCoreV1，抽出 { transport } 调用 validateMcpProcessLocalTransportV1，不得把 transport 喂给 CORE，不得把 CORE 四键喂给 LOCAL
  transport:
    | { kind: "stdio"; executableRef: OpaqueExecutableRef; argv: readonly string[] }
    | { kind: "http"; endpointRef: OpaqueEndpointRef }
    | {
        kind: "process-local";
        attachmentRef: ExactRef<"mcp-transport-attachment">; // leftover 钉闭集 { kind, id, revision }；kind==="mcp-transport-attachment"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；process-local transport 信封 P0 Domain validateMcpProcessLocalTransportV1。必须从 { transport } 抽出 { kind } 调用 classifyMcpTransportKindV1，不得把 attachmentRef 喂给 001-E
        expectedFingerprint: string; // 001-LOCAL extra；001-CONFIG extra；不解 fingerprint leftover
      }; // P1 Domain classifyMcpTransportKindV1({ kind })；未知字面 MCP_INVALID_CONFIG。001-LOCAL 只收 process-local 两键；001-CONFIG 必须抽出 { transport } 调 LOCAL；stdio argv / http endpointRef / expectedFingerprint extra
  authRef?: OpaqueCredentialRef; // 001-CONFIG extra
  enabled: boolean; // leftover 钉 typeof boolean；P0 Domain validateMcpServerConfigCoreV1
  protocolRevisions: readonly string[]; // 001-CONFIG extra；数组长度未钉
  toolPolicy: { autoAllow: readonly string[]; default: "ask" | "deny" }; // P0 Domain classifyMcpToolPolicyDefaultV1({ default })；001-CORE 只读 default，autoAllow extra
  limits: { messageBytes: number; schemaBytes: number; timeoutMs: number }; // P0 Domain validateMcpServerLimitsV1；001-CORE 必须调用
};

type McpToolSnapshot = {
  ref: ExactRef<"tool">; // leftover 钉闭集 { kind, id, revision }；kind==="tool"；tool snapshot 核心信封 P0 Domain validateMcpToolSnapshotCoreV1：闭集恰好 { ref, serverRef, remoteName }。不得调用 CONFIG。不解 schemaFingerprint
  serverRef: ExactRef<"mcp-server">; // leftover 钉三键 kind==="mcp-server"
  remoteName: string; // leftover 钉 identity UTF-8 1..256
  inputSchema: JsonSchema; // 001-TOOL extra
  schemaFingerprint: string; // 001-TOOL extra；公式未钉，禁止发明 digest
  capabilityReceiptRef: ExactRef<"mcp-capability-receipt">; // leftover 钉三键 kind==="mcp-capability-receipt"；capability 信封 P0 Domain validateMcpToolSnapshotCapabilityV1。必须抽出 TOOL 三键调用 validateMcpToolSnapshotCoreV1，不得把 capabilityReceiptRef 喂给 TOOL
};
~~~

## 条款

### CTR-ITEM-21-001 — input

runtime.mcp.servers 提供 create、update、delete、get、list、enable、disable、refreshTools、health；create 需要 idempotencyKey，update/delete/enable/disable 需要 expectedRevision。connect/refresh/invoke 使用 exact server ref。HTTP URL、stdio executable 与 auth 均先转 Host opaque ref，公共输入不携带 secret 或任意 shell string。

### CTR-ITEM-21-002 — output

CRUD 返回 immutable McpServerSnapshot/receipt；connect 返回 negotiated protocol、declared/effective capabilities、opaque adapterSessionRef 与 health。refreshTools 返回新的 snapshot set、added/changed/removed diff 和 fingerprint。Tool invoke 返回标准 Tool OperationHandle/receipt；Resource 大正文返回 ResultResourceRef，Prompt 返回标记为 untrusted 的模板片段。

### CTR-ITEM-21-003 — error

稳定错误码至少包括 MCP_INVALID_CONFIG、MCP_NOT_FOUND、MCP_REVISION_CONFLICT、MCP_AUTH_REQUIRED、MCP_PROTOCOL_UNSUPPORTED、MCP_CAPABILITY_UNAVAILABLE、MCP_SCHEMA_INVALID、MCP_SCHEMA_DRIFT、MCP_PERMISSION_DENIED、MCP_TRANSPORT_TIMEOUT、MCP_TRANSPORT_CLOSED、MCP_RESPONSE_TOO_LARGE、MCP_RECONCILIATION_REQUIRED、MCP_ATTACHMENT_MISSING、MCP_ATTACHMENT_FINGERPRINT_MISMATCH、MCP_ATTACHMENT_THREW。server data 只能进入 bounded/redacted details。

### CTR-ITEM-21-004 — transport 与 auth

McpTransportPort 提供 initialize、request、notify、cancel、close；所有 request 有 deadline、requestId 与 byte limit。stdio 通过 Host process port，禁止 shell；HTTP 通过 Host network port，执行 DNS/redirect/private-network policy。McpAuthPort 只接受 OpaqueCredentialRef 并由 Host 注入，SDK 不提供 readSecret。

### CTR-ITEM-21-005 — schema snapshot 与 policy

tools/list 结果经 JSON Schema 子集校验、canonicalize 与 hash 后注册为 exact Tool snapshot。已开始的 Run 冻结 snapshot；refresh 只创建新 revision。autoAllow 只能在 policy 也允许且 tool 名匹配精确规则时免问，其余 ask/deny；server 的 annotations 和描述没有授权效力。

### CTR-ITEM-21-006 — mock

createMcpTestKit 提供 scriptable fake server、virtual transport、deterministic request ids/clock 和 disconnect/crash points。Mock 复用生产 schema validator、protocol negotiation、size limits 和 Tool adapter；未注入 process/network/auth capability 时对应 transport 必须 unavailable。

### CTR-ITEM-21-007 — consumer

消费者为 Tool catalog/broker、AgentStart 的 mcpServerIds、Character binding、Plugin manifest 与第三方 App Admin。消费者只持有 server/tool ExactRef、capability receipt 或 ResultResourceRef，不取得 raw transport/session/credential。

### CTR-ITEM-21-008 — version

Server config revision、Tool snapshot revision、MCP protocol revision 三者独立。协议 negotiation 失败必须关闭连接；不得静默换到未声明 revision。公开合同新增 protocol 支持为 minor，改变默认 policy、错误语义或 snapshot canonicalization 为 major。

### CTR-ITEM-21-009 — side effect 与恢复

MCP Tool 调用通过统一 Effect Ledger。可证明 pure/read-only 的请求可按 Tool 合同重试；其他调用在 dispatch 后断线即 reconciliation_required，除非 remote 提供可验证 idempotency/receipt。MCP client 不因 reconnect 自动重放未知 Tool request。

### CTR-ITEM-21-010 — Resources / Prompts lifecycle

`resources.list/read/subscribe?` 与 `prompts.list/get` 都使用 exact server snapshot、deadline、cursor/limit 与 byte/part budget。Resource locator/URI 先按 server namespace 归一化，read 输出有界 inline safe value 或 `ResultResourceRef`，并记录 MIME/hash/server revision/lineage；subscription 只有协商 capability 后可用，重连从 server cursor 恢复，不能假装 exactly-once。Prompt 输出是标记 `untrusted_mcp_prompt` 的模板片段和 argument schema，只能进入 App/ContextPack 的不可信层，不能成为 system/managed instruction，也不能携带可执行 callback。

server 未声明 resources/prompts/subscribe、cursor 漂移、locator 越 namespace、内容/schema 超限、Prompt 注入要求提权时分别返回 `MCP_CAPABILITY_UNAVAILABLE | MCP_CURSOR_INVALID | MCP_RESOURCE_DENIED | MCP_RESPONSE_TOO_LARGE | MCP_PROMPT_UNTRUSTED`。取消/断线不返回部分内容为完整成功；已提交 ResultResource 可按 ref replay，未发布 chunks 成 orphan 由 ITEM-04 GC。

### CTR-ITEM-21-011 — public facade 与 ports

```ts
type McpConnectionState = "configured" | "connecting" | "ready" | "degraded" | "closed";
type McpContentTrust = "untrusted-mcp-resource" | "untrusted-mcp-prompt"; // P0 Domain classifyMcpContentTrustV1({ trust })；未知字面 MCP_INVALID_CONFIG

interface McpFacade {
  servers: {
    create(input: McpServerCreateInput): Promise<McpServerMutationReceipt>;
    update(input: McpServerUpdateInput): Promise<McpServerMutationReceipt>;
    delete(input: McpServerDeleteInput): Promise<McpServerMutationReceipt>;
    get(ref: ExactRef<"mcp-server">): Promise<McpServerSnapshot>;
    list(input: McpServerListQuery): Promise<McpServerPage>;
    enable(input: McpServerStateInput): Promise<McpServerMutationReceipt>;
    disable(input: McpServerStateInput): Promise<McpServerMutationReceipt>;
    connect(input: McpConnectInput): Promise<McpConnectionReceipt>;
    refreshTools(input: McpRefreshInput): Promise<McpToolRefreshReceipt>;
    health(ref: ExactRef<"mcp-server">): Promise<McpHealthSnapshot>;
  };
  resources: McpResourceFacade;
  prompts: McpPromptFacade;
}

interface McpTransportPort {
  initialize(input: McpInitializeRequest): Promise<McpInitializeReceipt>;
  request(input: McpRequestEnvelope): Promise<McpResponseEnvelope>;
  notify(input: McpNotificationEnvelope): Promise<void>;
  cancel(input: McpCancelEnvelope): Promise<McpCancelReceipt>;
  close(input: McpCloseInput): Promise<McpCloseReceipt>;
}

interface McpAuthInjectionPort {
  inject(input: {
    serverRef: ExactRef<"mcp-server">;
    credentialRef: OpaqueCredentialRef;
    transportSessionRef: ExactRef<"mcp-transport-session">;
  }): Promise<McpAuthInjectionReceipt>;
}

interface McpProcessLocalAttachmentDescriptor {
  readonly attachmentId: string;
  readonly semanticVersion: string;
  readonly implementationFingerprint: string;
  readonly protocolRevisions: readonly string[];
  readonly maxMessageBytes: number;
  readonly trust: "trusted-app-code";
}

interface McpTransportAttachmentRegistry {
  attach(input: Readonly<{
    descriptor: McpProcessLocalAttachmentDescriptor;
    createTransport: () => McpTransportPort;
  }>): Promise<Readonly<{
    attachmentRef: ExactRef<"mcp-transport-attachment">;
    runtimeInstanceId: string;
    implementationFingerprint: string;
    receiptDigest: string;
  }>>;
  detach(input: Readonly<{
    attachmentRef: ExactRef<"mcp-transport-attachment">;
    expectedFingerprint: string;
  }>): Promise<void>;
}

interface McpRepositoryPort {
  create(input: McpServerRecord): Promise<McpServerMutationReceipt>;
  compareAndSet(input: McpServerMutationRecord): Promise<McpServerMutationReceipt>;
  tombstone(input: McpServerDeleteRecord): Promise<McpServerMutationReceipt>;
  get(ref: ExactRef<"mcp-server">): Promise<McpServerSnapshot | undefined>;
  list(input: McpRepositoryQuery): Promise<McpServerPage>;
}
```

Public input 不接受 owner/app/principal、raw credential、raw executable path、shell command、header 或任意 transport object；OwnerScope 与 Host opaque refs 由当前 Runtime 派生。stdio executable 只能使用 Host 签发的 `OpaqueExecutableRef + argv`，HTTP endpoint 只能使用经过 ITEM-12/13 URL policy 的 `OpaqueEndpointRef`。process-local config 只能引用 composition 已签发的 exact attachment ref + expected fingerprint；callback/factory 本身不能出现在 `runtime.mcp.servers.create/update`、snapshot、store、event或evidence。

### CTR-ITEM-21-012 — canonical effect、limits 与 ownership

MCP Tool snapshot 的 effect 只能取 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；server annotation 不能降低 effect，冲突或缺失时为 `unknown`。只有 ITEM-14 Tool broker 可 dispatch MCP Tool；ITEM-21 拥有 MCP registry、negotiation、discovery、transport adapter 与 Resources/Prompts facade，不拥有 Tool/Effect journal、Host network/process、ResultResource store 或 ContextPack writer。

limits 在 snapshot 创建时冻结：`messageBytes 1KiB..8MiB`、`schemaBytes 1KiB..1MiB`、`resourceBytes 1KiB..64MiB`、`promptBytes 1KiB..1MiB`、`timeoutMs 100..300000`、`pageLimit 1..500`、subscription buffer `1..1024`。超限在 materialize/Tool dispatch 前失败；stream 只把完整校验后的 parts 发布到 ResultResource，partial bytes 不可读。Server/tool/resource/prompt/transport/capability receipt 都用 lower-kebab `ExactRef` kind。

### CTR-ITEM-21-013 — state、idempotency 与 terminal truth

连接只允许 `configured→connecting→ready|degraded|closed`、`ready↔degraded`、任意非 closed→closed；closed terminal。config lifecycle 与 connection lifecycle 分离，disable 只阻止新 connect/invoke/subscription，不篡改已冻结 Run。create/update/delete/enable/disable/refresh 的 idempotency identity 为 owner+action+key+canonical input fingerprint；相同 key 不同 fingerprint 返回 `IDEMPOTENCY_CONFLICT`。

Tool dispatch、Resource subscription/fetch 或 Prompt get 在 remote dispatch 后失去 terminal proof 时返回 `MCP_RECONCILIATION_REQUIRED`；只有协议返回、远端 status 或可验证 idempotency receipt 可关闭 unknown。重连本身不是重放授权。改变 canonicalization、effect 解释、auth/namespace/security、recovery 或 state transition 属 major/security review；新增 optional negotiated capability 属 minor。

### CTR-ITEM-21-014 — trusted process-local transport attachment（P0 / Collision）

process-local transport 只可由 App 的 trusted composition root 通过 `McpTransportAttachmentRegistry.attach` 注册，返回 process-local exact ref/fingerprint receipt；definition 只持 descriptor，不持 callback。Runtime restart/new instance 必须用同 attachment ID/version/fingerprint 显式重挂；missing/mismatch 返回 `MCP_ATTACHMENT_MISSING | MCP_ATTACHMENT_FINGERPRINT_MISMATCH`，不能 fallback stdio/HTTP 或同名 latest。Plugin/Skill/remote manifest、MCP server输入与模型输出均不能注册/替换 attachment。

attachment factory 只能返回 CTR-ITEM-21-004 的 `McpTransportPort`，不得取得 Runtime、repository、credential、Host/network/process handle 或 Tool execute token。initialize/list/resources/prompts 的响应仍是不可信 MCP content并走相同 schema/size/namespace validator；Tool invoke 必须先由 ITEM-14 broker完成 exact snapshot、Policy/approval/Effect/fence，再把授权后的 canonical request交 transport，server annotation无授权效力。callback throw/timeout/cancel/crash分别映射 `MCP_ATTACHMENT_THREW | MCP_TRANSPORT_TIMEOUT | MCP_TRANSPORT_CLOSED | MCP_RECONCILIATION_REQUIRED`；dispatch后unknown仍不自动重放。

process-local server不允许 `authRef`、raw header/env/path；需要外部 network/credential/process的实现必须选择HTTP/stdio Host transport或普通App Tool，不能借attachment绕过Host。TestKit可以注入scripted attachment但truth receipt必须标`test-only`。改变trust、reattach、callback capability或broker-before-invoke顺序是breaking/security review。

## CTR-ITEM-21-015 Connection transition domain（001-C）

`WO-ITEM-21-001-C` 已验收 `classifyMcpConnectionTransitionV1` 的 9 边分类。不实现 transport 或 fingerprint。

- **Surface：** `packages/sdk/src/mcp/core/domain/connection-transition.ts#classifyMcpConnectionTransitionV1`。无 public export。
- **输入 / 输出：** closed `{ from, to }` → frozen `{ from, to }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。
- **Mock / 消费方：** focused `FX-ITEM-21-011`。后继 004 connect。
- **版本：** `1`。fingerprint/transport/001-A 整页进入本切片为 breaking。

## CTR-ITEM-21-016 MCP tool-policy default domain（001-D）

`WO-ITEM-21-001-D` 已验收 `classifyMcpToolPolicyDefaultV1` 的两字面。不实现 autoAllow 或 limits。

- **Surface：** `packages/sdk/src/mcp/core/domain/tool-policy-default.ts#classifyMcpToolPolicyDefaultV1`。无 public export。
- **输入 / 输出：** closed `{ default }` → frozen `{ default }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。
- **Mock / 消费方：** focused `FX-ITEM-21-012`。后继 001-A snapshot。
- **版本：** `1`。autoAllow/limits/001-A 整页进入本切片为 breaking。

## CTR-ITEM-21-017 MCP transport-kind domain（001-E）

`WO-ITEM-21-001-E` 已验收 `classifyMcpTransportKindV1` 的三字面。不实现 executableRef、endpointRef 或 fingerprint。

- **Surface：** `packages/sdk/src/mcp/core/domain/transport-kind.ts#classifyMcpTransportKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。
- **Mock / 消费方：** focused `FX-ITEM-21-013`。后继 001-A transport。
- **版本：** `1`。executableRef/endpointRef/fingerprint/001-A 整页进入本切片为 breaking。

## CTR-ITEM-21-018 MCP content-trust domain（001-F）

`WO-ITEM-21-001-F` 已验收 `classifyMcpContentTrustV1` 的两字面。不实现 resources/prompts I/O。

- **Surface：** `packages/sdk/src/mcp/core/domain/content-trust.ts#classifyMcpContentTrustV1`。无 public export。
- **输入 / 输出：** closed `{ trust }` → frozen `{ trust }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。
- **Mock / 消费方：** focused `FX-ITEM-21-014`。后继 008 resources/prompts。
- **版本：** `1`。resources/prompts I/O/001-A 整页进入本切片为 breaking。

## CTR-ITEM-21-019 MCP server-config limits domain（001-G）

`WO-ITEM-21-001-G` 已验收 Domain `validateMcpServerLimitsV1`：只收 `McpServerConfig.limits` 三键。不查 Host。不实现后四项 limits。已关闭 001 leftover 的 server-config limits 三键半边。

- **Surface：** `packages/sdk/src/mcp/core/domain/server-limits.ts#validateMcpServerLimitsV1`。无 public export。
- **输入 / 输出：** `{messageBytes, schemaBytes, timeoutMs}` → 冻结同三元组。`messageBytes`=`1024..8388608`；`schemaBytes`=`1024..1048576`；`timeoutMs`=`100..300000`。
- **稳定错误：** `MCP_INVALID_CONFIG`。不发 `MCP_RESPONSE_TOO_LARGE`。
- **Mock / 消费方：** focused `FX-ITEM-21-015`。不要冻 001-A / 001-B 整页。
- **版本：** `1`。后四项 limits / snapshot / 001-A 整页进入本切片为 breaking。

## CTR-ITEM-21-020 MCP server-config core domain（001-CORE）

`WO-ITEM-21-001-CORE` 冻结 `validateMcpServerConfigCoreV1`：闭集 `{ name, enabled, limits, toolPolicy }`。必须调用 001-D / 001-G。`toolPolicy` 只读 `default`。不解 autoAllow / transport / snapshot。

- **Surface：** `packages/sdk/src/mcp/core/domain/server-config-core.ts#validateMcpServerConfigCoreV1`。无 public export。
- **输入 / 输出：** closed `{ name, enabled, limits, toolPolicy }` → frozen core。
- **稳定错误：** `MCP_INVALID_CONFIG`。
- **Mock / 消费方：** focused `FX-ITEM-21-016`。001-G / 001-D 回归。不要冻 001-A / 001-B 整页。
- **版本：** `1`。autoAllow / transport / snapshot / 标 001-A ready 为 breaking。

## CTR-ITEM-21-021 MCP process-local transport domain（001-LOCAL）

`WO-ITEM-21-001-LOCAL` 冻结 `validateMcpProcessLocalTransportV1`：闭集 `{ transport }`，`transport` 闭集 `{ kind, attachmentRef }`。必须调用 001-E。`attachmentRef` leftover 钉 ExactRef `"mcp-transport-attachment"`。不解 argv / fingerprint / http endpointRef / autoAllow / snapshot。不发明 `MCP_ATTACHMENT_MISSING`。

- **Surface：** `packages/sdk/src/mcp/core/domain/process-local-transport.ts#validateMcpProcessLocalTransportV1`。无 public export。
- **输入 / 输出：** closed `{ transport }` → frozen `{ kind:"process-local", attachmentRef }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_ATTACHMENT_MISSING`。
- **Mock / 消费方：** focused `FX-ITEM-21-017`。001-E 回归。不要冻 001-A / 001-B 整页。
- **版本：** `1`。argv / fingerprint / http endpointRef / autoAllow / snapshot / 独立 `{ attachmentRef }` / 标 001-A ready 为 breaking。

## CTR-ITEM-21-022 MCP process-local config domain（001-CONFIG）

`WO-ITEM-21-001-CONFIG` 冻结 `validateMcpProcessLocalConfigV1`：闭集 `{ name, enabled, limits, toolPolicy, transport }`。必须抽出 CORE 四键与 LOCAL `{ transport }`。不解 autoAllow / protocolRevisions / authRef / argv / fingerprint / snapshot。不发明 `MCP_CONFIG_INVALID`。

- **Surface：** `packages/sdk/src/mcp/core/domain/process-local-config.ts#validateMcpProcessLocalConfigV1`。无 public export。
- **输入 / 输出：** closed `{ name, enabled, limits, toolPolicy, transport }` → frozen 同五键。`transport` 为 `{ kind:"process-local", attachmentRef }`。
- **稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_CONFIG_INVALID` / `MCP_ATTACHMENT_MISSING`。
- **Mock / 消费方：** focused `FX-ITEM-21-018`。001-CORE / 001-LOCAL 回归。不要冻 001-A / 001-B 整页。
- **版本：** `1`。autoAllow / protocolRevisions / authRef / argv / fingerprint / snapshot / 独立 CORE wrap / 整包喂 CORE/LOCAL / 标 001-A ready 为 breaking。

## CTR-ITEM-21-023 MCP Tool snapshot 核心信封 domain（001-TOOL）

`WO-ITEM-21-001-TOOL` 冻结 `validateMcpToolSnapshotCoreV1`：闭集 `{ ref, serverRef, remoteName }`。`ref` leftover 钉 ExactRef `"tool"`。`serverRef` leftover 钉 ExactRef `"mcp-server"`。`remoteName` leftover 钉 identity。`inputSchema` / `schemaFingerprint` extra。不解 persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。

- **Surface：** `packages/sdk/src/mcp/core/domain/tool-snapshot-core.ts#validateMcpToolSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_SNAPSHOT_INVALID` / `MCP_SCHEMA_DRIFT`。
- **Mock / 消费方：** focused `FX-ITEM-21-019`。001-CONFIG 回归。不要冻 001-A 整页。
- **版本：** `1`。schemaFingerprint / autoAllow / persist / 独立 `{ ref }` / 调用 CONFIG / 标 001-A ready 为 breaking。

## CTR-ITEM-21-024 MCP Tool snapshot capabilityReceiptRef 信封 domain（001-CAP）

`WO-ITEM-21-001-CAP` 冻结 `validateMcpToolSnapshotCapabilityV1`：闭集 `{ ref, serverRef, remoteName, capabilityReceiptRef }`。必须抽出 TOOL 三键。`capabilityReceiptRef` leftover 钉 ExactRef `"mcp-capability-receipt"`。`inputSchema` / `schemaFingerprint` extra。不解 persist。不调用 CONFIG。不发明 `MCP_SNAPSHOT_INVALID`。

- **Surface：** `packages/sdk/src/mcp/core/domain/tool-snapshot-capability.ts#validateMcpToolSnapshotCapabilityV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `MCP_INVALID_CONFIG`。本切片不发 `MCP_SNAPSHOT_INVALID` / `MCP_CAPABILITY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-21-020`。001-TOOL 回归。不要冻 001-A 整页。
- **版本：** `1`。schemaFingerprint / autoAllow / persist / 独立 `{ capabilityReceiptRef }` / 整包喂 TOOL / 调用 CONFIG / 标 001-A ready 为 breaking。

## CTR-ITEM-21-025 MCP module-local core（012）

`WO-ITEM-21-012` 把已验收 Domain 收入 `mcp/core/{domain,index.ts}`。不改变 connection/policy/transport/config/snapshot 信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/mcp/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误/常量保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-21/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

