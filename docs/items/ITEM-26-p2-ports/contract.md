# ITEM-26 P2 Ports 合同

## 合同版本

Contract version: 0.1.0-design。此合同用于未来 adapter conformance，不是 V1 public API 承诺。任何 production export 都需要新 Item 和 major readiness review。

## 条款

### CTR-ITEM-26-001 — input

各 port 只接受 OwnerScope、ExactRefs、CapabilityRequirement、deadline、idempotencyKey 和 opaque credential/root/session refs。RemoteSandbox 接受 frozen execution bundle；Worktree 接受 authorized root ref/base revision；remote UI-control adapter 接受已审批 ITEM-31 action intent；Collaboration 接受明确 subject/scope/grant；Feed 接受 source ref/cursor。Catalog P2 仅保留 execution/transport/attestation ADR；可执行 adapter 归 App/独立包并实现 ITEM-22 `CatalogSourcePort`，本 Item 不定义 market、package registry 或第二 source port。

### CTR-ITEM-26-002 — output

所有 port 返回 requested/effective capability receipt、Operation/Attempt refs 和 adapter attestation。大屏幕帧、feed body、共享 context 或 plugin archive 通过 ResultResourceRef。远程 sandbox/worktree/UI-control action 返回 effect receipt；collaboration 返回 exact grant/scope revision；Feed 返回 opaque cursor。

### CTR-ITEM-26-003 — error

稳定错误族包括 P2_CAPABILITY_UNAVAILABLE、P2_ATTESTATION_INVALID、P2_SCOPE_DENIED、P2_REVISION_CONFLICT、P2_CREDENTIAL_REQUIRED、P2_TIMEOUT、P2_SESSION_LOST、P2_RESULT_TOO_LARGE、P2_DATA_RESIDENCY_DENIED、P2_RECONCILIATION_REQUIRED；各 port 可增加前缀子码但不得重解释公共语义。

### CTR-ITEM-26-004 — security/effect

effective remote permission 必须是本地 Host/policy 与远端 capability 的交集；远端声明不能取消 hard deny。所有 effect class 只能取 `safe_read | mutating_local | mutating_external | user_visible_effect | unknown`；缺失或冲突为 `unknown`。remote UI-control、worktree mutation、remote sandbox command、grant、feed acknowledgement 均按此词表走 prepare → policy/approval → execute → receipt。未知结果不自动重放。

D-18 已冻结：`CTR-ITEM-22-009` 只定义 exact Catalog source → inert PackageDraft，不含 search/rank/account/publish/unpublish。ITEM-26 不复制该 port、不新增 catalog registry，也不声称 SDK 运营 remote catalog；P2 ecosystem adapter 必须由 App/独立包单独完成 threat/release review。

### CTR-ITEM-26-005 — mock

P2 testing 仅提供 compile/conformance fake，可脚本化超时、attestation 失败、session loss、CAS 冲突与 crash。fake 的 capability status 固定标为 test_only/unavailable_for_production，不能被 createRuntime 当 production adapter。

### CTR-ITEM-26-006 — consumer

未来消费者是 Agent delegation、Tool broker、Workspace/collaboration、Background worker、Plugin installer 与 connector composition。V1 consumer 只能读取 unavailable receipt 或 internal type，禁止 deep import 和 feature detection 后偷偷启用。

### CTR-ITEM-26-007 — version

每个 port 有独立 protocolVersion/capabilitySchemaVersion；握手必须选择共同版本，失败即 P2_CAPABILITY_UNAVAILABLE。安全/owner/effect/receipt 变化为 breaking；新增 optional capability 为 minor。远程资源固定 exact version/digest，不解析 silent latest。

### CTR-ITEM-26-008 — domain-specific invariants

Worktree 不扩大 authorized root；remote UI-control 每个 act intent 绑定最新 observation fingerprint；grant 明确 grantor/grantee/scope/expiry 且 deny-first；shared context 区分 authored/overheard；Feed cursor 可恢复且去重。Catalog adapter 仍逐 effect 过 Policy/Approval/Host，输出只能是有界 inert PackageDraft，不能执行或写 registry。

### CTR-ITEM-26-009 — V1 unavailability

V1 composition 对全部 P2 ports 返回结构化 unavailable capability receipt，不创建网络/process/storage side effect。不存在自动下载 adapter、远程 marketplace fallback 或以 Mock 代替真实能力的路径。

### CTR-ITEM-26-010 — RemoteSandboxPort

方法冻结为 `negotiate(requirements)`, `prepare(bundleRef, policySnapshotRef, region, ttl, resources, egress)`, `start(intentRef, approvalGrantRef)`, `status(executionRef)`, `cancel(executionRef)`, `collect(executionRef, cursor, limits)`, `destroy(executionRef, expectedRevision)`。`ExecutionBundleRef` 必须 content-addressed，列 exact code/input/resource/tool refs 与 build provenance，不含 credential/root grant/裸路径；credential 只能由独立 delegation ref 在远端注入。prepare 输出 effective region/runtime/network/filesystem/resource limits、attestation/digest/cost estimate/expiry；start 返回 remote execution/effect receipt。TTL 到期只触发 destroy intent，不把未知进程误报已销毁；egress 默认 none，任何开放仍受本地 ITEM-12 上限。

### CTR-ITEM-26-011 — WorktreePort

方法冻结为 `prepareCreate(rootRef, baseRevision, purpose, ttl)`, `create(intentRef, grantRef)`, `status`, `checkpoint`, `diff`, `prepareMerge`, `merge`, `destroy`。输出 opaque worktree ref、same-owner root/base fingerprint、storage/cleanup attestation、checkpoint/diff ResultResource refs 与 Effect receipts；不返回物理路径。Worktree effective root 永远是父 authorized root 的子能力，不能新增磁盘/network/credential。merge 必须绑定 base/current/worktree fingerprints、before checkpoint 与 approval；未知 merge/destroy 不自动重做，TTL cleanup receipt 与不可恢复数据明确。

### CTR-ITEM-26-012 — Remote UI-control adapter conformance

本 Contract 不再定义第二套 ComputerUse 语义。未来远程 adapter 必须逐方法 conform ITEM-31 `UiControlPort.observe/prepareAction/execute/status/cancel/close`，并只增加 remote negotiation、attestation、region/data-residency 与 opaque session receipt。observation/action/policy/effect/redaction/stale/reconcile 语义以 `CTR-ITEM-31-001～006` 为唯一真相；P2 adapter 不能改变 typed action union、绕过 local Policy/Approval 或在 remote unknown 时自动重放。旧 `ComputerUsePort` 名称仅作设计期 alias，不进 public API。

### CTR-ITEM-26-013 — CollaborativeScope / Grant / SharedContext

`scopes.create/get/list/update/close`、`members.invite/accept/remove`、`grants.prepare/commit/revoke/list`、`context.append/read/subscribe` 均要求 exact authenticated subject/scope/member refs、expectedRevision、deadline/idempotencyKey。身份由 future IdentityPort 的 signed assertion 派生，public input 不可自报 grantor/grantee。Grant 固定 resource/capability exact refs、actions、expiry、delegable=false by default、source attribution 与 deny intersection；不可授予 credential plaintext、root physical path、pending approval 或超出 grantor effective permission。SharedContext envelope 标 `authored | quoted | overheard`、author/scope/source refs、consent/visibility/retention，正文走 ResultResource；删除成员阻止新读写但不伪造历史删除或撤销已发生 side effect。

### CTR-ITEM-26-014 — FeedPort

方法冻结为 `capabilities`, `poll(sourceRef, cursor, limit, byteBudget, deadline)`, `ack(batchRef, itemRefs, idempotencyKey)`, `subscribe(sourceRef, cursor, bufferLimit, abortSignal)`。输出 batch ref、ordered typed item envelopes、source cursor/next cursor、per-item immutable id/digest/provenance/occurredAt/content ref 与 partial/gap marker。语义固定 at-least-once：相同 source+item id+digest 去重，same id different digest 为 revision；poll 不自动 ack，ack 是 user-visible/local mutation Effect。cursor invalid/expired 返回显式 recovery hint，不能静默从头并把旧 item 当新；subscription buffer 有界，overflow 返回 gap/last durable cursor。

### CTR-ITEM-26-015 — ExternalAgentConnectorPort（NX-LA-001..008）

`ExternalAgentConnectorPort` 是本地/外部 Agent connector 的唯一 P2 owner，target kind=`local-agent | remote-agent`。方法冻结为 `negotiate`, `prepareConnect`, `connect`, `status`, `prepareGrant`, `commitGrant`, `invoke`, `cancel`, `collect`, `disconnect`。prepare/connect 输入 exact connector/agent descriptor refs、signed endpoint attestation、deadline/TTL、required capability 与 opaque transport credential ref；输出 exact `external-agent-session`、adapter/capability/attestation fingerprint 与 connection receipt。

capability closed union 至少含 `context-read | result-write | files-read | files-write | command | network | credential-use`，每项携带 scope/limits/provenance。effective grant=ITEM-12/Host/parent Agent permission与connector capability交集；files/command/network/credential-use 必须分别生成 typed one-shot/leased grant，禁止把authorized-root physical path、credential plaintext、shell或Host handle发给external agent。invoke只接受frozen Task/ContextPack/ResultResource/exact Tool refs与grant receipts，输出bounded summary、ResultResource/Operation/Effect refs；raw transcript不回父。command/network/write side effect使用canonical Effect和audit，dispatch unknown不重放。

ITEM-17是delegation consumer，ITEM-26只拥有connector port/conformance；不能创建第二Agent/TaskBoard/Session owner。V1无adapter，所有方法structured unavailable且connection/process/network=0。

### CTR-ITEM-26-016 — Destination / OutboundEffectPort（NX-DST-*）

`DestinationPort` 注册 exact `destination-adapter` descriptor/capabilities；`OutboundEffectPort` 是typed outbound delivery唯一P2 dispatch contract，方法为 `prepare(destinationRef, payloadRef, typedTemplateRef, deliveryPolicy, deadline)`, `dispatch(intentRef, grantRef)`, `status(effectRef)`, `cancel(effectRef)`, `reconcile(effectRef)`。destination kind为版本化closed union（初始 `webhook | email | message | app-callback | custom`），每个adapter只能声明其typed address opaque ref与schema，不接受raw URL/token/arbitrary protocol body。

payload必须为safe bounded envelope或授权ResultResourceRef，先经ITEM-24 redaction/privacy classifier；intent绑定destination/adapter/address/payload/template/policy/approval fingerprints、TTL/idempotencyKey。dispatch=`user_visible_effect | mutating_external`，必须审计prepare/grant/dispatch/terminal；unknown result=`P2_RECONCILIATION_REQUIRED`且不自动重发。status提供provider receipt/dedup key时才可关闭；cancel不伪称撤回已送达内容。ITEM-25 NotificationPort只服务本地App callback；未来remote notification可显式适配本port，不能暗中升级。

### CTR-ITEM-26-017 — SyncPort（NX-SYN-* remote portion）

ITEM-04拥有local offline-readable canonical history/journal；`SyncPort`只同步其content-addressed、redacted/encrypted projection与ResultResource refs，不成为第二local truth。方法冻结为 `negotiate`, `registerDevice`, `pull(remoteCursor, limits)`, `preparePush(localRangeRef, remoteBaseRevision, policyRef)`, `push(intentRef, grantRef)`, `status(syncEffectRef)`, `resolveConflicts(conflictSetRef, decisions, expectedRevision)`, `revokeDevice`, `close`。

device使用signed exact `sync-device` assertion与owner scope，credential opaque；capability/attestation记录region、encryption、schema、retention与max bytes。cursor绑定owner/dataset/device/schema/remote revision；expired/drift返回显式gap/rebootstrap intent，不静默从头。conflict是typed set，至少 `same-record-diverged | delete-update | schema-incompatible | missing-resource`，禁止silent last-write-wins；resolution逐项记录winner/merge ResultResource/ref、actor、policy与audit receipt。

push/revoke为`mutating_external`，dispatch unknown不重发；pull staging只有全部digest/schema/owner验证后才交domain owner import use-case，不能直接写ITEM-04 repository。未装配SyncPort时local history/replay/export完整可用且network=0。cloud device/UI/settings/account与产品sync DTO排除。

### CTR-ITEM-26-018 — exact port signatures、owner 与 conformance boundary

```ts
interface ExternalAgentConnectorPort {
  negotiate(input: ExternalAgentNegotiation): Promise<ExternalAgentCapabilities>;
  prepareConnect(input: ExternalAgentConnectPrepare): Promise<ExternalAgentConnectIntent>;
  connect(input: ExternalAgentConnectCommit): Promise<ExternalAgentSessionReceipt>;
  prepareGrant(input: ExternalAgentGrantPrepare): Promise<ExternalAgentGrantIntent>;
  commitGrant(input: ExternalAgentGrantCommit): Promise<ExternalAgentGrantReceipt>;
  invoke(input: ExternalAgentInvoke): Promise<ExternalAgentAttemptReceipt>;
  status(ref: ExactRef<"external-agent-attempt">): Promise<ExternalAgentAttemptStatus>;
  cancel(input: ExternalAgentCancel): Promise<ExternalAgentCancelReceipt>;
  collect(input: ExternalAgentCollect): Promise<ExternalAgentResultPage>;
  disconnect(input: ExternalAgentDisconnect): Promise<ExternalAgentDisconnectReceipt>;
}

interface DestinationPort {
  capabilities(ref: ExactRef<"destination-adapter">): Promise<DestinationCapabilityReceipt>;
  validate(input: DestinationAddressValidation): Promise<DestinationAddressReceipt>;
}

interface OutboundEffectPort {
  prepare(input: OutboundPrepare): Promise<OutboundEffectIntent>;
  dispatch(input: OutboundDispatch): Promise<OutboundEffectReceipt>;
  status(ref: ExactRef<"outbound-effect">): Promise<OutboundEffectStatus>;
  cancel(input: OutboundCancel): Promise<OutboundCancelReceipt>;
  reconcile(input: OutboundReconcile): Promise<OutboundEffectStatus>;
}

interface SyncPort {
  negotiate(input: SyncNegotiation): Promise<SyncCapabilityReceipt>;
  registerDevice(input: SyncDeviceRegistration): Promise<SyncDeviceReceipt>;
  pull(input: SyncPullInput): Promise<SyncPullPage>;
  preparePush(input: SyncPushPrepare): Promise<SyncPushIntent>;
  push(input: SyncPushCommit): Promise<SyncEffectReceipt>;
  status(ref: ExactRef<"sync-effect">): Promise<SyncEffectStatus>;
  resolveConflicts(input: SyncConflictResolution): Promise<SyncConflictReceipt>;
  revokeDevice(input: SyncDeviceRevoke): Promise<SyncEffectReceipt>;
  close(input: SyncCloseInput): Promise<SyncCloseReceipt>;
}
```

所有新增 refs lower-kebab，public V1 facade/export 不存在；P2 fake 只能从 testing internal entry 构造并标 `test-only`。ITEM-26 拥有 RemoteSandbox/Worktree/remote-UI-control-conformance/Collaboration/Feed/ExternalAgentConnector/Destination/OutboundEffect/Sync 与 execution-location handoff ports/ADR；CatalogSource owner 已固定为 ITEM-22，生态 adapter 归 App/独立包。任何 production adapter、新 public export、真实 remote identity/credential/data residency/billing 实现必须新 Item 与独立 threat/release review。

### CTR-ITEM-26-019 — execution-location handoff（P2）

Execution-location handoff 在同一 Session/Run 身份下将后续执行从 local 迁到 remote/harness 或反向迁回，不是 ITEM-29 的 responsibility/message handoff，也不是 ITEM-17 Fork。`prepare` 输入 exact Session/Run/current execution-location receipt、committed checkpoint/context/resource refs、target adapter descriptor、frozen model/tool/permission/budget ceiling、deadline 与 idempotencyKey；输出有界 diff、required capability/attestation/data-residency 与 expiring intent。`commit` 必须先 pause 新 dispatch，验证 target ready 并用 CAS 生成唯一 execution-location receipt，再允许 target continuation。

只迁移 committed facts 与 opaque refs；active Turn、Pending/grant、secret/plain credential、physical root path、executable attachment、dispatching/unknown Effect 不迁移。原位置停止与目标位置开始无法证明唯一时，Run 进 `reconciliation-required`，两边自动 continue=0。P2 未装配时 prepare/commit 均 structured unavailable 且当前 local Run 不变。

External Agent session 状态固定 `prepared→connected↔degraded→closed | reconciliation-required`，closed terminal；Outbound intent/effect 复用 canonical Effect state；Sync effect 固定 `prepared→dispatched→completed | failed | cancelled | reconciliation-required`，conflict set另为 `open→resolved | superseded`。稳定子码至少包括 `P2_AGENT_CONNECT_DENIED`、`P2_AGENT_GRANT_DENIED`、`P2_AGENT_SESSION_LOST`、`P2_DESTINATION_INVALID`、`P2_OUTBOUND_REDACTION_BLOCKED`、`P2_OUTBOUND_STATUS_UNKNOWN`、`P2_SYNC_CURSOR_INVALID`、`P2_SYNC_CONFLICT`、`P2_SYNC_DEVICE_REVOKED`、`P2_SYNC_SCHEMA_INCOMPATIBLE`；它们不得重解释 `CTR-ITEM-26-003` 公共错误语义。
