# ITEM-19 Memory 合同

## 合同版本

Contract version: 1.0.0。公开 surface 位于 @prologue/sdk/memory；breaking change 递增 major，新增可选字段递增 minor，错误码语义不得在 patch 中改变。

## 公共类型

~~~ts
type MemoryScope =
  | { kind: "owner" }
  | { kind: "app" }
  | { kind: "character"; characterRef: ExactRef<"character"> }
  | { kind: "session"; sessionRef: ExactRef<"session"> };

type MemoryContent =
  | { kind: "inline"; text: string }
  | { kind: "resource"; ref: ExactRef<"result-resource"> };

type MemorySnapshot = {
  ref: ExactRef<"memory">;
  owner: OwnerScope;
  scope: MemoryScope;
  state: "active" | "tombstoned" | "purge_pending" | "purged";
  revision: number;
  schemaVersion: 1;
  kind: string;
  content: MemoryContent;
  tags: readonly string[];
  artifactRefs: readonly ExactRef<"artifact">[];
  retention: RetentionPolicy; // leftover 钉 nested RetentionPolicy 三变体；snapshot retention 信封 P0 Domain validateMemorySnapshotKeepV1：闭集恰好 BODY 十键 + retention。必须抽出 BODY 十键调用 validateMemorySnapshotContentV1，不得把 retention 喂给 BODY。禁止独立 { retention }。禁止缺 retention 退回 BODY。kind / owner / inputFingerprint extra
  createdAt: string;
  updatedAt: string;
};
~~~

## 条款

### CTR-ITEM-19-001 — input

runtime.memory 提供 create、update、delete、get、list、query、prepareInjection。create 必须含 scope、kind、content、retention 与 idempotencyKey；OwnerScope 由 Runtime 派生，public command 不接受 owner/appId/subjectId 覆盖。update/delete 必须含 exact ref 与 expectedRevision。list/query 同样使用 Runtime owner，limit 有硬上限。list cursor 为 Host AtomicStore opaque token，ITEM-19 原样往返；query cursor 归 ACT-004，001 不编解码。调用方不可提交 Host 路径、明文密钥或未版本化 Character/Artifact 名称。

### CTR-ITEM-19-002 — output

- create/update/get 返回 immutable MemorySnapshot；delete 返回含 tombstoneRef、purgeState、revision 的 receipt。
- list 返回 items、nextCursor；query 另返 queryReceipt。query 排序键固定为 score desc、updatedAt desc、id asc，score 相同时仍可复现；该 ranking 与 query cursor 归 ACT-004，不是 AtomicStore raw `(id, revision)`。
- prepareInjection 返回有界 ContextFragment 列表、被省略数量、预算使用量与 exact source refs；大正文只返回 `ExactRef<"result-resource">`。
- 所有写操作均返回 `operationRef: ExactRef<"operation">`、`attemptRef: ExactRef<"attempt">` 与 committed revision。

### CTR-ITEM-19-003 — error

稳定错误冻结为：

| code | category | retryable | recovery |
|---|---|---:|---|
| `MEMORY_INVALID_INPUT` | validation | false | none |
| `MEMORY_NOT_FOUND` | validation | false | none |
| `MEMORY_SCOPE_DENIED` | policy | false | none |
| `MEMORY_REVISION_CONFLICT` | conflict | true | resume |
| `MEMORY_CAPABILITY_UNAVAILABLE` | unavailable | false | none |
| `MEMORY_QUERY_TIMEOUT` | unavailable | true | retry |
| `MEMORY_CURSOR_INVALID` | validation | false | none |
| `MEMORY_CONTENT_TOO_LARGE` | validation | false | none |
| `MEMORY_RETENTION_DENIED` | policy | false | none |
| `MEMORY_RECONCILIATION_REQUIRED` | reconciliation | false | reconcile |

错误只携带安全 details/causeRef，不带原文、路径或 secret。

### CTR-ITEM-19-004 — query 与 injection

MemorySearchPort 可以声明 keyword、full_text、vector 能力；未声明能力不得伪装或静默降级。调用方要求 vector 时，能力缺失返回 MEMORY_CAPABILITY_UNAVAILABLE；auto 模式才允许按 receipt 明示的策略回落。注入先做 owner/scope 策略求交，再做去重与预算裁剪；Memory 内容始终按不可信上下文处理，不能变成系统指令。

### CTR-ITEM-19-005 — mock

createMemoryTestKit 注入 deterministic clock/id/search capability，和生产 facade 使用相同 validator、错误码与 CAS 语义。list cursor 只原样往返 Host AtomicStore token，ITEM-19 / TestKit 不编解码。query cursor 编码不在 001 leftover 或 TestKit 发明。Mock 不得声称 encryption、vector 或 secure purge 可用，除非测试显式注入对应 capability；crash point 可放在 journal append、content commit、index commit 之间。

### CTR-ITEM-19-006 — consumer

直接消费者是 Agent ContextPack、Character memory policy、Artifact intake relation 和第三方 App Admin。消费者只持有 MemorySnapshot/ExactRef，不持有 repository handle；Agent 的 memory.writePolicy 只收紧 Runtime 策略。

### CTR-ITEM-19-007 — version

MemorySnapshot 的 schemaVersion 与 Contract version 分离；持久化记录迁移必须可重启且幂等。运行中的 Agent 冻结 exact Memory refs，条目被更新或删除时不得 silent latest；旧 snapshot 可继续读到冻结资源，或显式返回 MEMORY_NOT_FOUND。

### CTR-ITEM-19-008 — effect 与恢复

普通本地 CAS 写入在 journal commit 后才发 completed。单条 delete、按 Runtime-derived owner/scope 删除与 retention expiry 共用唯一 delete/purge pipeline：prepare 冻结 scope、exact entry refs/revisions、影响数量/bytes、preview digest 与 retention policy revision；commit 必须复验 preview/Policy/expected scope revision，再逐条 `active → tombstoned → purge_pending → purged`。`tombstoned` 后 get/query/injection 不再把条目当 active；这是真删除流程而不是 hidden flag。owner scope 只能是当前 Runtime owner，character/session scope 必须 exact 且同 owner；public input 不能指定其他 owner。

Purge key-first，并以 bounded batch/lease/fence 记录最后安全 cursor；部分完成如实返回已 tombstone/purged 与 pending 集合，恢复只对账或继续尚未 dispatch 的 frozen entries，不能重新扩展 scope。涉及外部 index 或不可证明原子的 purge，遵循 prepare → policy → execute → receipt；崩溃窗口无法确认结果时进入 reconciliation_required，恢复器只对账，不自动重做。Retention worker 只能 claim exact policy/revision/entry lease，并调用同一 pipeline；不得建立第二 delete owner。

### CTR-ITEM-19-009 — opt-in extraction candidate

自动提取默认关闭。App/Runtime 只有显式启用 exact `MemoryExtractionPolicyRef` 后，才能把已授权 Session/ResultResource refs 交给 `extraction.prepare`；输出只是有界 `MemoryCandidate`（proposed content ref/hash、scope、kind、source refs、retention、confidence/validator receipt），不写长期 Memory。`accept/reject` 需要 exact candidate、expectedRevision、idempotencyKey 与 owner consent；accept 才委托唯一 Memory service create。模型输出/Tool/Skill/Hook 不能自行 accept；跨 owner、secret/private-path candidate、policy drift 或缺 consent 均拒绝。

**自动长期提炼 pipeline**（触发调度、批 refine、dedupe、session→character/app/owner 升格、manual_batch / 硬门闩 auto_promote）归属 **ITEM-34 / MEM-04b**。ITEM-34 必须经本条款的 prepare/accept 委托写入；不得建立第二 Memory repository，也不得在本 Item 未启用 extraction 时绕过 candidate 直接 create。

### CTR-ITEM-19-010 — export

`memory.export` 输入为 scope/filter、exact export schema version、redaction profile、includeContent policy、deadline/idempotencyKey；OwnerScope 由 Runtime 派生，不接受 public owner/app/principal。输出 content-addressed `MemoryExportManifest` + `ExactRef<"result-resource">`，列出条目 exact refs/revisions、source/provenance、tombstone/omission、hash 与 redaction，不包含 credential、root grant、search index internal state 或 opaque cursor。导入属于 ITEM-27/30 migration contract，必须显式 remap owner/scope 并逐条验证，不可通过 export 获得跨 owner access。取消/失败不发布半 manifest；重放返回同一 digest。

### CTR-ITEM-19-011 — Memory → Artifact exact relation（P1）

Memory 只拥有自身 outgoing relation fact；Artifact entity、revision、tombstone/publication 与授权 truth 始终由 ITEM-23 `ArtifactApplicationService` 拥有。Admin、Agent、extraction 与 migration 不得各建第二 relation repository 或直接调用 Artifact repository：

```ts
type MemoryArtifactRelationState =
  | "active" | "stale" | "deleted" | "revoked" | "removed";

interface MemoryArtifactRelationSnapshot {
  ref: ExactRef<"memory-artifact-relation">;
  memoryRef: ExactRef<"memory">;
  artifactRef: ExactRef<"artifact">;
  relationKind: "evidence" | "source" | "derived-from" | "related"; // P1 Domain classifyMemoryArtifactRelationKindV1({ relationKind })；未知字面 MEMORY_INVALID_INPUT
  state: MemoryArtifactRelationState;
  relationRevision: number;
  memoryRevision: number;
  artifactStatusReceiptRef?: ExactRef<"artifact-status-receipt">;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  createdAt: string;
  updatedAt: string;
}

interface MemoryArtifactRelationFacade {
  associate(input: {
    memoryRef: ExactRef<"memory">;
    expectedMemoryRevision: number;
    artifactRef: ExactRef<"artifact">;
    relationKind: MemoryArtifactRelationSnapshot["relationKind"];
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    idempotencyKey: string;
  }): Promise<MemoryArtifactRelationReceipt>;
  rebind(input: {
    relationRef: ExactRef<"memory-artifact-relation">;
    expectedRelationRevision: number;
    expectedMemoryRevision: number;
    replacementArtifactRef: ExactRef<"artifact">;
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    idempotencyKey: string;
  }): Promise<MemoryArtifactRelationReceipt>;
  remove(input: {
    relationRef: ExactRef<"memory-artifact-relation">;
    expectedRelationRevision: number;
    expectedMemoryRevision: number;
    idempotencyKey: string;
  }): Promise<MemoryArtifactRelationReceipt>;
  get(input: {
    relationRef: ExactRef<"memory-artifact-relation">;
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
  }): Promise<MemoryArtifactRelationSnapshot>;
  list(input: {
    memoryRef: ExactRef<"memory">;
    states?: readonly MemoryArtifactRelationState[];
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    cursor?: string;
    limit: number; // 1..200
  }): Promise<MemoryArtifactRelationPage>;
}

interface ArtifactRelationStatusPort {
  inspect(input: {
    artifactRef: ExactRef<"artifact">;
    permissionSnapshotRef: ExactRef<"permission-snapshot">;
    ownerFingerprint: string;
  }): Promise<ArtifactRelationStatusReceipt>;
}
```

`associate/rebind/remove` 全部由 Memory application service 对同一 Memory revision 做 CAS，返回新的 Memory/relation revision 与 operation receipt；`artifactRefs` create/update convenience 字段（若 P1 facade 暴露）也只能路由到同一 service。Status port 是 ITEM-23 的只读 application projection，不返回 repository/content handle、不写 Artifact、不调用 `ArtifactFacade.associate`。创建/重绑前必须验证两端同 Runtime owner、exact Artifact revision、当前 permission snapshot 与 relation kind；失败时 Memory/Artifact write count 都为 0。

Durable relation fact 只保存 exact Memory/Artifact refs、kind、revision、创建/移除 receipt；`active | stale | deleted | revoked` 是每次 get/list/query/injection/export 前结合 ITEM-23 status receipt 与当前 permission snapshot 得到的安全 projection：

- `active`：exact Artifact revision 存在、未 tombstone 且当前 actor 可读。
- `stale`：同 id Artifact 已有不同 revision，旧 exact ref 不再满足；禁止 silent latest，只有显式 `rebind` + 双 CAS 可恢复。
- `deleted`：ITEM-23 返回 canonical tombstone/deleted truth；relation 保留审计 ref，但正文读取与 Context injection 为 0。
- `revoked`：Artifact 可能存在，但当前 permission snapshot 无权读；公共输出不泄漏 title/type/content/是否存在的额外细节。
- `removed`：Memory service 已 tombstone relation；terminal，不因 Artifact 恢复而复活。

Memory delete 会在同一 Memory tombstone/retention pipeline 中 tombstone outgoing relation facts，purge 清理其 metadata；它绝不删除/修改 Artifact。Artifact 删除/revision/permission 变化只改变下一次安全 projection，不反向写 Memory relation truth。只有 `active` relation 可参与 prepareInjection 或 authorized export；其余状态只输出 exact relation/artifact ref、closed state、safe reason/status receipt ref，并 omit Artifact正文。并发 associate/rebind/remove 由 Memory CAS 决胜；同 key/fingerprint replay，异 fingerprint冲突。

稳定错误包括 `MEMORY_ARTIFACT_RELATION_NOT_FOUND`、`MEMORY_ARTIFACT_RELATION_STALE`、`MEMORY_ARTIFACT_RELATION_DENIED`、`MEMORY_ARTIFACT_STATUS_UNAVAILABLE` 与既有 revision/idempotency 错误；error/event/audit 无 Artifact/Memory 正文。Mock 使用同一 reducer/status projection 与 permission matrix，但不能声称证明真实 Artifact durability/ACL。改变 relation owner、state vocabulary、permission revalidation、stale rebind、delete coupling 或 injection/export omission 属 P1 Contract/security review。

## 完整 public / port signatures

```ts
type MemoryEntryState = "active" | "tombstoned" | "purge_pending" | "purged"; // P0 Domain classifyMemoryEntryStateV1({ state })；未知字面 MEMORY_INVALID_INPUT
type MemoryCandidateState = "prepared" | "accepted" | "rejected" | "expired"; // P0 Domain classifyMemoryCandidateStateV1({ state })；未知字面 MEMORY_INVALID_INPUT
type MemoryQueryStrategy = "keyword" | "full_text" | "vector" | "auto"; // P0 Domain classifyMemoryQueryStrategyV1({ strategy })；未知字面 MEMORY_INVALID_INPUT

interface MemoryCommandMeta {
  expectedRevision?: number;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}

interface MemoryFacade {
  create(input: MemoryCreateInput & { meta: MemoryCommandMeta }): Promise<MemoryMutationReceipt>;
  update(input: MemoryUpdateInput & { meta: MemoryCommandMeta }): Promise<MemoryMutationReceipt>;
  delete(input: { memoryRef: ExactRef<"memory">; meta: MemoryCommandMeta }):
    Promise<MemoryDeleteReceipt>;
  get(ref: ExactRef<"memory">): Promise<MemorySnapshot>;
  list(input: MemoryListQuery): Promise<MemoryPage>;
  query(input: MemoryQuery): Promise<MemoryQueryResult>;
  prepareInjection(input: MemoryInjectionInput): Promise<MemoryInjectionReceipt>;
  prepareExtraction(input: {
    policyRef: ExactRef<"memory-extraction-policy">;
    sourceRefs: readonly (
      | ExactRef<"session">
      | ExactRef<"agent-run">
      | ExactRef<"turn">
      | ExactRef<"agent-iteration">
      | ExactRef<"model-call">
      | ExactRef<"result-resource">
      | ExactRef<"artifact">
    )[];
    targetScope: MemoryScope;
    deadlineAt: string;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<MemoryCandidate>;
  acceptCandidate(input: {
    candidateRef: ExactRef<"memory-candidate">;
    expectedRevision: number;
    consentReceiptRef: ExactRef<"consent-receipt">;
    idempotencyKey: string;
  }): Promise<MemoryMutationReceipt>;
  rejectCandidate(input: {
    candidateRef: ExactRef<"memory-candidate">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<MemoryCandidateReceipt>;
  export(input: MemoryExportInput): Promise<MemoryExportReceipt>;
  prepareDeleteByScope(input: MemoryScopeDeletePrepareInput):
    Promise<MemoryScopeDeletePreview>;
  commitDeleteByScope(input: MemoryScopeDeleteCommitInput):
    Promise<MemoryScopeDeleteReceipt>;
  artifactRelations: MemoryArtifactRelationFacade;
}

interface MemoryRepositoryPort {
  create(input: MemoryCreateRecord): Promise<MemoryMutationReceipt>;
  compareAndSet(input: MemoryMutationRecord): Promise<MemoryMutationReceipt>;
  tombstone(input: MemoryDeleteRecord): Promise<MemoryDeleteReceipt>;
  get(ref: ExactRef<"memory">): Promise<MemorySnapshot | undefined>;
  list(input: MemoryRepositoryQuery): Promise<MemoryPage>;
  claimRetention(input: MemoryRetentionClaim): Promise<MemoryRetentionLease>;
}

interface MemorySearchPort {
  capabilities(): Promise<readonly ("keyword" | "full_text" | "vector")[]>;
  query(input: MemorySearchInput): AsyncIterable<MemorySearchHit>;
  index(input: MemoryIndexMutation): Promise<MemoryIndexReceipt | "unknown">;
  remove(input: MemoryIndexMutation): Promise<MemoryIndexReceipt | "unknown">;
}

interface MemoryContentPort {
  stage(input: MemoryContentStage): Promise<MemoryContentStageReceipt>;
  commit(input: MemoryContentCommit): Promise<MemoryContentRef>;
  destroy(input: MemoryContentDestroy): Promise<MemoryPurgeReceipt | "unknown">;
}

interface MemoryCandidateRepositoryPort {
  create(input: PreparedMemoryCandidate): Promise<MemoryCandidate>;
  compareAndSet(input: MemoryCandidateMutation): Promise<MemoryCandidate>;
}
```

### Item-owned DTO 闭包

```ts
type RetentionPolicy =
  | { kind: "keep" } // leftover 钉闭集恰好 { kind }；kind==="keep"；snapshot retention 信封 P0 Domain validateMemorySnapshotKeepV1：闭集恰好 BODY 十键 + retention。必须抽出 BODY 十键。禁止独立 { retention }。禁止缺 retention 退回 BODY。禁止 leftover 钉 kind 上界 / days max
  | { kind: "expires-at"; expiresAt: string } // leftover 钉闭集恰好两键；expiresAt leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 Date / ISO
  | { kind: "max-age-days"; days: number }; // leftover 钉闭集恰好两键；days leftover 钉安全整数 Number.isInteger && Number.isSafeInteger && 非 -0；0 合法；负数合法；不发明 min；不发明 2147483647 上界

interface MemoryCreateInput {
  scope: MemoryScope;
  kind: string;
  content: MemoryContent;
  tags?: readonly string[];
  artifactRefs?: readonly ExactRef<"artifact">[];
  retention: RetentionPolicy;
}
interface MemoryUpdateInput {
  memoryRef: ExactRef<"memory">;
  kind?: string;
  content?: MemoryContent;
  tags?: readonly string[];
  artifactRefs?: readonly ExactRef<"artifact">[];
  retention?: RetentionPolicy;
}
interface MemoryMutationReceipt {
  snapshot: MemorySnapshot;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  committedRevision: number;
  replayed: boolean;
}
interface MemoryDeleteReceipt {
  memoryRef: ExactRef<"memory">;
  tombstoneRef: ExactRef<"memory-tombstone">;
  revision: number;
  purgeState: "pending" | "purged" | "reconciliation_required";
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  replayed: boolean;
}

interface MemoryScopeDeletePrepareInput {
  scope: MemoryScope;
  expectedScopeRevision: number;
  reason: "owner-request" | "scope-retention" | "policy-expiry"; // P0 Domain classifyMemoryScopeDeleteReasonV1({ reason })；未知字面 MEMORY_INVALID_INPUT
  deadlineAt: string;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}
interface MemoryScopeDeletePreview {
  ref: ExactRef<"memory-delete-preview">;
  revision: number;
  scope: MemoryScope;
  scopeRevision: number;
  entryRefs: readonly ExactRef<"memory">[]; // bounded page, max 500 per preview
  itemCount: number;
  contentBytes: number;
  previewDigest: string;
  policyRevision: number;
  expiresAt: string;
}
interface MemoryScopeDeleteCommitInput {
  previewRef: ExactRef<"memory-delete-preview">;
  expectedRevision: number;
  expectedPreviewDigest: string;
  expectedPolicyRevision: number;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}
interface MemoryScopeDeleteReceipt {
  ref: ExactRef<"memory-scope-delete-receipt">;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  previewRef: ExactRef<"memory-delete-preview">;
  tombstonedCount: number;
  purgedCount: number;
  pendingCount: number;
  lastSafeCursor?: string;
  state: "completed" | "partial" | "reconciliation_required";
  replayed: boolean;
}
interface MemoryArtifactRelationReceipt {
  relation: MemoryArtifactRelationSnapshot;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  committedMemoryRevision: number;
  replayed: boolean;
}
interface MemoryArtifactRelationPage {
  items: readonly MemoryArtifactRelationSnapshot[];
  nextCursor?: string;
}
interface ArtifactRelationStatusReceipt {
  ref: ExactRef<"artifact-status-receipt">;
  requestedArtifactRef: ExactRef<"artifact">;
  currentArtifactRef?: ExactRef<"artifact">;
  status: "active" | "stale" | "deleted" | "revoked";
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  checkedAt: string;
}

interface MemoryListQuery {
  scope?: MemoryScope;
  states?: readonly MemoryEntryState[];
  cursor?: string;
  limit: number;
}
interface MemoryQuery {
  scope?: MemoryScope;
  text: string; // UTF-8 0..16384 含端点；NUL 非法；空查询语义归 ACT-004
  strategy: MemoryQueryStrategy;
  tagAny?: readonly string[];
  cursor?: string;
  limit: number;
  deadlineAt: string;
  abortSignal?: AbortSignal;
}
interface MemoryQueryReceipt {
  ref: ExactRef<"memory-query-receipt">;
  requestedStrategy: MemoryQueryStrategy;
  effectiveStrategy: "keyword" | "full_text" | "vector";
  queryFingerprint: string;
  capabilityGap?: string;
  lastSafeCursor?: string;
}
interface MemoryPage {
  items: readonly MemorySnapshot[];
  nextCursor?: string;
}
interface MemoryQueryHit { snapshot: MemorySnapshot; score: number; }
interface MemoryQueryResult {
  items: readonly MemoryQueryHit[];
  nextCursor?: string;
  queryReceipt: MemoryQueryReceipt;
}
interface MemoryInjectionInput {
  memoryRefs: readonly ExactRef<"memory">[];
  tokenBudget: number;
  targetContextPackRef: ExactRef<"context-pack">;
  abortSignal?: AbortSignal;
}
interface MemoryInjectionReceipt {
  ref: ExactRef<"memory-injection-receipt">;
  fragmentRefs: readonly ExactRef<"context-fragment">[];
  sourceRefs: readonly ExactRef<"memory">[];
  omittedCount: number;
  tokensUsed: number;
}

type MemorySourceRef =
  | ExactRef<"session"> | ExactRef<"agent-run"> | ExactRef<"turn">
  | ExactRef<"agent-iteration"> | ExactRef<"model-call">
  | ExactRef<"result-resource"> | ExactRef<"artifact">;
interface MemoryCandidate {
  ref: ExactRef<"memory-candidate">;
  revision: number;
  state: MemoryCandidateState;
  policyRef: ExactRef<"memory-extraction-policy">;
  targetScope: MemoryScope;
  proposedKind: string;
  proposedContentRef: ExactRef<"result-resource">;
  contentHash: string;
  sourceRefs: readonly MemorySourceRef[];
  sourceFingerprint: string;
  retention: RetentionPolicy;
  confidencePermille: number;
  validatorReceiptRef: ExactRef<"validation-receipt">;
  expiresAt: string;
}
interface MemoryCandidateReceipt {
  candidate: MemoryCandidate;
  replayed: boolean;
}

interface MemoryExportInput {
  scope?: MemoryScope;
  states?: readonly MemoryEntryState[];
  schemaVersion: 1;
  redactionProfile: "standard" | "private"; // P0 Domain classifyMemoryExportRedactionProfileV1({ redactionProfile })；未知字面 MEMORY_INVALID_INPUT
  includeContent: "none" | "authorized"; // P0 Domain classifyMemoryExportIncludeContentV1({ includeContent })；未知字面 MEMORY_INVALID_INPUT
  deadlineAt: string;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}
interface MemoryExportReceipt {
  exportRef: ExactRef<"memory-export">;
  manifestRef: ExactRef<"memory-export-manifest">;
  resourceRef: ExactRef<"result-resource">;
  digest: string;
  itemCount: number;
  omittedCount: number;
  replayed: boolean;
}

interface MemoryCreateRecord {
  ownerFingerprint: string;
  input: MemoryCreateInput;
  inputFingerprint: `sha256:${string}`;
  idempotencyKey: string;
}
interface MemoryMutationRecord {
  ownerFingerprint: string;
  input: MemoryUpdateInput;
  expectedRevision: number;
  inputFingerprint: `sha256:${string}`;
  idempotencyKey: string;
}
interface MemoryDeleteRecord {
  ownerFingerprint: string;
  memoryRef: ExactRef<"memory">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface MemoryRepositoryQuery {
  ownerFingerprint: string;
  scope?: MemoryScope;
  states?: readonly MemoryEntryState[];
  cursor?: string;
  limit: number;
}
interface MemoryRetentionClaim {
  memoryRef: ExactRef<"memory">;
  expectedRevision: number;
  workerRef: ExactRef<"worker">;
  leaseMs: number;
}
interface MemoryRetentionLease {
  leaseRef: ExactRef<"memory-retention-lease">;
  memoryRef: ExactRef<"memory">;
  fence: number;
  expiresAt: string;
}

interface MemorySearchInput {
  ownerFingerprint: string;
  queryFingerprint: string; // 公式归 ACT-004，不是 inputFingerprint
  text: string; // UTF-8 0..16384 含端点；NUL 非法；空查询语义归 ACT-004
  strategy: "keyword" | "full_text" | "vector";
  scope?: MemoryScope;
  limit: number;
  cursor?: string;
}
interface MemorySearchHit { memoryRef: ExactRef<"memory">; score: number; }
interface MemoryIndexMutation {
  memoryRef: ExactRef<"memory">;
  revision: number;
  contentRef?: MemoryContentRef;
  idempotencyKey: string;
}
interface MemoryIndexReceipt {
  ref: ExactRef<"memory-index-receipt">;
  memoryRef: ExactRef<"memory">;
  revision: number;
  state: "indexed" | "removed";
}
type MemoryContentRef = ExactRef<"memory-content">;
interface MemoryContentStage { content: MemoryContent; maxBytes: number; }
interface MemoryContentStageReceipt {
  stageRef: ExactRef<"memory-content-stage">;
  contentHash: string;
  byteLength: number;
}
interface MemoryContentCommit {
  stageRef: ExactRef<"memory-content-stage">;
  expectedContentHash: string;
}
interface MemoryContentDestroy { contentRef: MemoryContentRef; idempotencyKey: string; }
interface MemoryPurgeReceipt {
  ref: ExactRef<"memory-purge-receipt">;
  contentRef: MemoryContentRef;
  state: "purged";
}
interface PreparedMemoryCandidate {
  ownerFingerprint: string;
  policyRef: ExactRef<"memory-extraction-policy">;
  targetScope: MemoryScope;
  proposedKind: string;
  proposedContentRef: ExactRef<"result-resource">;
  contentHash: string;
  sourceRefs: readonly MemorySourceRef[];
  sourceFingerprint: string;
  retention: RetentionPolicy;
  confidencePermille: number;
  validatorReceiptRef: ExactRef<"validation-receipt">;
  expiresAt: string;
  idempotencyKey: string;
}
interface MemoryCandidateMutation {
  candidateRef: ExactRef<"memory-candidate">;
  expectedRevision: number;
  from: "prepared";
  to: "accepted" | "rejected" | "expired";
  consentReceiptRef?: ExactRef<"consent-receipt">;
  idempotencyKey: string;
}
```

`ExactRef`、`OwnerScope`、`AbortSignal` 属公共/前置 Contract；ITEM-19 不重定义。仓库无 `type SafeInlineText`、无 `type ResultResourceRef`；ITEM-19 收回 Memory content 自有闭集，见 CTR-ITEM-19-022。tags 各≤128 bytes/最多64，artifact/source refs 最多128，list/query limit `1..200`，inline content UTF-8 `0..16384` 含端点，所有时间 RFC 3339 UTC。

`MemorySnapshot` 必须包含 `state`、`revision`、`schemaVersion`；public output 的 owner 仅是 Runtime-derived opaque OwnerScope projection，不可作为下一命令的 authority。

## explicit harvest、状态与恢复不变量

- extraction/harvest 是同一显式两阶段能力：`prepareExtraction` 只创建 `ExactRef<"memory-candidate">`；只有带 exact consent receipt 的 `acceptCandidate` 委托唯一 Memory create。默认 policy unavailable，Session/Agent/Hook/Skill/Tool terminal event 不触发长期写。
- harvest source 可绑定 exact Session/Run/Turn/Iteration/Model Call/ResultResource/Artifact；availability/partial/unavailable 与执行状态只消费 ITEM-03/04/08 canonical receipts。stop/retry/restore 不把旧 source ref 重绑到新 Turn，新的来源必须重新 prepare candidate。
- Candidate 状态 `prepared→accepted|rejected|expired`；accepted/rejected/expired terminal。policy/source/content hash/owner/scope/consent/current revision 任一漂移必须重新 prepare。
- Entry `active→tombstoned→purge_pending→purged`；purge key-first，unknown 保持 purge_pending + canonical Effect state `reconciliation-required`。普通 CAS 是 `mutating_local`，外部 index 是 `mutating_external`；不发明第二 Effect 词表。
- Memory→Artifact relation 的 durable owner 只有 Memory application service；ITEM-23 status/permission 只读 projection 决定 `active|stale|deleted|revoked`，`removed` 只由 Memory CAS 写入。非 active relation 不读取/注入/导出 Artifact 正文，stale 不解析 latest。
- 同 idempotency key + 同 canonical fingerprint replay；异 fingerprint 一律 `IDEMPOTENCY_CONFLICT`，不得映射为 `MEMORY_INVALID_INPUT`。
- query limit `1..200`，inline content UTF-8 `0..16384` 含端点；更大 inline 发 `MEMORY_CONTENT_TOO_LARGE`，更大正文必须 `{ kind: "resource", ref: ExactRef<"result-resource"> }`。list cursor 复述 ITEM-06，Host AtomicStore token 原样往返。query cursor / `queryFingerprint` / ranking 归 ACT-004；001 剩余半边不实现 cursor codec。

扩展稳定错误：

| code | category | retryable | recovery |
|---|---|---:|---|
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |
| `MEMORY_CANDIDATE_NOT_FOUND` | validation | false | none |
| `MEMORY_CANDIDATE_STALE` | conflict | true | resume |
| `MEMORY_EXTRACTION_DISABLED` | policy | false | none |
| `MEMORY_EXTRACTION_CONSENT_REQUIRED` | policy | false | resume |
| `MEMORY_EXPORT_SCHEMA_UNSUPPORTED` | validation | false | none |
| `MEMORY_EXPORT_INCOMPLETE` | persistence | true | retry |
| `MEMORY_PURGE_UNCERTAIN` | reconciliation | false | reconcile |
| `MEMORY_INDEX_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `MEMORY_ARTIFACT_RELATION_NOT_FOUND` | validation | false | none |
| `MEMORY_ARTIFACT_RELATION_STALE` | conflict | true | resume |
| `MEMORY_ARTIFACT_RELATION_DENIED` | policy | false | none |
| `MEMORY_ARTIFACT_STATUS_UNAVAILABLE` | unavailable | false | resume |

## CTR-ITEM-19-012 Memory tags domain（001-A）

`WO-ITEM-19-001-A` 已验收 `validateMemoryTagsV1` 的 64 × 128 界。不实现 content、scope 或 fingerprint。

- **Surface：** `packages/sdk/src/memory/core/domain/tags.ts#validateMemoryTagsV1`。无 public export。
- **输入 / 输出：** closed `{ tags }` → frozen `{ tags }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-009`。后继 001 create/update。
- **版本：** `1`。content/scope/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-19-013 Memory query limit domain（001-B）

`WO-ITEM-19-001-B` 已验收 `validateMemoryQueryLimitV1` 的 `1..200`。不实现 cursor、ranking 或 fingerprint。

- **Surface：** `packages/sdk/src/memory/core/domain/query-limit.ts#validateMemoryQueryLimitV1`。无 public export。
- **输入 / 输出：** closed `{ limit }` → frozen `{ limit }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-010`。后继 001 list/query。
- **版本：** `1`。cursor/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-19-014 Memory query-strategy domain（001-C）

`WO-ITEM-19-001-C` 已验收 `classifyMemoryQueryStrategyV1` 的四字面。不实现 auto fallback、ranking 或 cursor。

- **Surface：** `packages/sdk/src/memory/core/domain/query-strategy.ts#classifyMemoryQueryStrategyV1`。无 public export。
- **输入 / 输出：** closed `{ strategy }` → frozen `{ strategy }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-011`。后继 001 query / ranking。
- **版本：** `1`。fallback/ranking/cursor/001 整页进入本切片为 breaking。

## CTR-ITEM-19-015 Memory candidate state domain（001-D）

`WO-ITEM-19-001-D` 已验收 `classifyMemoryCandidateStateV1` 的四字面。不实现转移或 persist。

- **Surface：** `packages/sdk/src/memory/core/domain/candidate-state.ts#classifyMemoryCandidateStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-012`。后继 001 candidate persist。
- **版本：** `1`。转移表/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-19-016 Memory entry state domain（001-E）

`WO-ITEM-19-001-E` 已验收 `classifyMemoryEntryStateV1` 的四字面。不实现 purge 或转移。

- **Surface：** `packages/sdk/src/memory/core/domain/entry-state.ts#classifyMemoryEntryStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-013`。后继 001 purge。
- **版本：** `1`。转移表/purge/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-19-017 Memory scope-delete reason domain（001-F）

`WO-ITEM-19-001-F` 已验收 `classifyMemoryScopeDeleteReasonV1` 的三字面。不实现 scope 或 purge。

- **Surface：** `packages/sdk/src/memory/core/domain/scope-delete-reason.ts#classifyMemoryScopeDeleteReasonV1`。无 public export。
- **输入 / 输出：** closed `{ reason }` → frozen `{ reason }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-014`。后继 001 scope-delete。
- **版本：** `1`。scope/purge/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-19-018 Memory artifact-relation kind domain（001-G）

`WO-ITEM-19-001-G` 已验收 `classifyMemoryArtifactRelationKindV1` 的四字面。不实现 relation state 或 Artifact status。

- **Surface：** `packages/sdk/src/memory/core/domain/relation-kind.ts#classifyMemoryArtifactRelationKindV1`。无 public export。
- **输入 / 输出：** closed `{ relationKind }` → frozen `{ relationKind }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-015`。后继 001 relation。
- **版本：** `1`。relation state/Artifact status/001 整页进入本切片为 breaking。

## CTR-ITEM-19-019 Memory export redaction-profile domain（001-H）

`WO-ITEM-19-001-H` 已验收 `classifyMemoryExportRedactionProfileV1` 的二字面。不实现 export Host 或 digest。

- **Surface：** `packages/sdk/src/memory/core/domain/export-redaction-profile.ts#classifyMemoryExportRedactionProfileV1`。无 public export。
- **输入 / 输出：** closed `{ redactionProfile }` → frozen `{ redactionProfile }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-016`。后继 001 export。
- **版本：** `1`。export Host/digest/001 整页进入本切片为 breaking。

## CTR-ITEM-19-020 Memory export include-content domain（001-I）

`WO-ITEM-19-001-I` 已验收 `classifyMemoryExportIncludeContentV1` 的二字面。不实现 export Host 或 digest。

- **Surface：** `packages/sdk/src/memory/core/domain/export-include-content.ts#classifyMemoryExportIncludeContentV1`。无 public export。
- **输入 / 输出：** closed `{ includeContent }` → frozen `{ includeContent }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-017`。后继 001 export。
- **版本：** `1`。export Host/digest/001 整页进入本切片为 breaking。

## CTR-ITEM-19-021 Memory scope domain（001-J）

`WO-ITEM-19-001-J` 已验收 `validateMemoryScopeV1` 的四变体 + ExactRef。不实现 owner 求交、CAS 或 content。

- **Surface：** `packages/sdk/src/memory/core/domain/scope.ts#validateMemoryScopeV1`。无 public export。
- **输入 / 输出：** closed `MemoryScope` → frozen `MemoryScope`。
- **稳定错误：** `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-018`。后继 001 CAS。
- **版本：** `1`。owner 求交 / CAS / content / 001 整页进入本切片为 breaking。

## CTR-ITEM-19-022 Memory content / inputFingerprint / cursor 纠偏（合同事实，非实现刀）

001-J 后写入。本条只闭三处合同缺口；不交付 Domain/Application 代码；不得冻 `WO-ITEM-19-001-K`；不得把 19-001 / 10-002 / 08-004 标 ready。

**裁决 1 — content 判别器归 Memory 自有闭集。** 仓库无 `type SafeInlineText`、无 `type ResultResourceRef`。ITEM-19 收回「二者是公共前置、本 Item 不重定义」。Memory content 闭集为 `{ kind: "inline", text: string } | { kind: "resource", ref: ExactRef<"result-resource"> }`。`inline.text` 必须 well-formed Unicode；UTF-8 字节数 `0..16384` 含端点；空串合法；NUL 非法。超 16384 发 `MEMORY_CONTENT_TOO_LARGE`。NUL / 未知 kind / 变体×字段错配 / extra-key 发 `MEMORY_INVALID_INPUT`。`resource.ref` 只接受已落地 `ExactRef<"result-resource">`（001-J 已写死的 kind/id/revision）。export `resourceRef`、candidate `proposedContentRef`、injection 大正文一律写该 ExactRef，不发明外国 `ResultResourceRef`。query/search 的 `text` 不是 content 判别器：只允许字符串，同一 `0..16384` 含端点、NUL 非法；空查询语义归 ACT-004；越界或 NUL 发 `MEMORY_INVALID_INPUT`。数字字面不得下划线。

**裁决 2 — `inputFingerprint` 由 Memory 自有公式计算，不等 10-002。** owner 是 ITEM-19，不是 ITEM-10 Effect identity。显式排除 permission snapshot hash、`ownerFingerprint`、`idempotencyKey`、`expectedRevision`、cursor、Clock、`state`、`revision`。`queryFingerprint` 不是本公式，归 ACT-004。字段集在 content 形状闭了之后即可算：

```text
MEMORY_INPUT_ENCODING_LIMITS_V1 = {
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536
}

create value 键集（缺席 tags/artifactRefs 编码为 []）：
  command = "create", scope, kind, content, tags, artifactRefs, retention

update value 键集：
  command = "update", memoryRef，以及调用方出现的 kind / content / tags / artifactRefs / retention
  缺席键不写 null，不与空串互换

inputCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: <上列闭集对象>,
  limits: MEMORY_INPUT_ENCODING_LIMITS_V1
}).bytes

inputFingerprint = sha256Digest(
  UTF8("prologue.memory.input.v1\0") || FRAME(inputCanonicalBytes)
)
```

已验收 owner：`packages/sdk/src/kernel/canonical-json.ts#encodeCanonicalJsonValueV1`（ITEM-05）产出 bytes；对象键序由该 JCS encoder 决定，ITEM-19 不手写第二套 sort。`FRAME` 复用 ITEM-05/06 已验收定义：4-byte unsigned big-endian 长度 + exact bytes。SHA 只调用 ITEM-02 `packages/sdk/src/kernel/sha256.ts#sha256Digest`；输出必须带 `sha256:` 前缀 + 64 lowercase hex。encoder `invalid` 则命令 `MEMORY_INVALID_INPUT`，不算 fingerprint。不等 `WO-ITEM-10-002`，不把 Architecture §9 Effect identity 七字段套到 Memory 命令。

**裁决 3 — cursor owner 分叉。** list（`MemoryListQuery` / `MemoryRepositoryQuery` / relation list）复述 ITEM-06 / CTR-ITEM-06-004：Host AtomicStore 是 raw window 与 opaque single-use token 的唯一 owner；ITEM-19 原样往返 Host token，不签发、解析、重签、缓存、持久化或包装第二 token；tamper / replay / binding drift 映射 `MEMORY_CURSOR_INVALID`；001 剩余半边不编解码 list cursor。query（`MemoryQuery` / `MemorySearchInput` / `MemoryQueryReceipt.queryFingerprint`）归 `ACT-ITEM-19-004`：ranking 键是 score desc、updatedAt desc、id asc，不是 AtomicStore `(id, revision)` raw order；query cursor 与 `queryFingerprint` 等 ranking 公式后再写；001 剩余半边不再假装有 query cursor codec。

Entry/Candidate/Export manifest/Artifact relation、query ranking/cursor、injection budget、extraction policy/consent、content/index/status protocols 分别版本化。改变 Runtime owner、scope、ranking、default extraction、consent、export redaction、relation owner/state/permission 或 purge recovery 属 breaking/security review。content 闭集、`inputFingerprint` 公式或 list/query cursor owner 变化亦属 breaking/security review。

## CTR-ITEM-19-023 Memory content + inputFingerprint（001-INPUT）

`WO-ITEM-19-001-INPUT` 已验收 Domain `validateMemoryContentV1` 与 `computeMemoryInputFingerprintV1`：同一 WO 实现 CTR-ITEM-19-022 裁决 1+2。不 persist。不实现 cursor codec。不得冻 001-K。

- **Surface：** `packages/sdk/src/memory/core/domain/content.ts#validateMemoryContentV1`；`packages/sdk/src/memory/core/domain/input-fingerprint.ts#computeMemoryInputFingerprintV1`。无 public export。
- **输入 / 输出：** closed content → frozen content；closed create/update 键集 → `{ inputFingerprint }`。
- **稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_CONTENT_TOO_LARGE`。
- **Mock / 消费方：** focused `FX-ITEM-19-019`。后继 001 CAS。不要冻 001-K。
- **版本：** `1`。CAS / persist / cursor codec / 001 整页进入本切片为 breaking。

## CTR-ITEM-19-024 Memory owner ∩ CAS persist-intent（001-OWNER）

`WO-ITEM-19-001-OWNER` 已验收 Domain `intersectAndPrepareMemoryWriteV1`：owner 求交、CAS 决胜、装配 persist-intent。不写 Host。不实现 cursor。不得冻 001-K。

- **Surface：** `packages/sdk/src/memory/core/domain/owner-cas.ts#intersectAndPrepareMemoryWriteV1`。无 public export。
- **输入 / 输出：** Runtime owner + scope + create/update → accepted persist-intent。
- **稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_SCOPE_DENIED`、`MEMORY_REVISION_CONFLICT`、`MEMORY_CONTENT_TOO_LARGE`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-19-020`。后继 Host persist。不要冻 001-K。
- **版本：** `1`。Host 写入 / cursor / 001 整页进入本切片为 breaking。

## CTR-ITEM-19-025 Memory persist-intent store（003-A）

`WO-ITEM-19-003-A` 已验收 Application `persistMemoryWriteV1`：001-OWNER 后再 AtomicStore CAS。不 purge。不实现 query。

- **Surface：** `packages/sdk/src/memory/core/application/persist-memory.ts#persistMemoryWriteV1`。无 public export。
- **输入 / 输出：** store + OWNER 输入（无 current）→ persistIntent + memoryRef + storeRevision。
- **稳定错误：** OWNER 码 + `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-021`。不要冻 003 整页。
- **版本：** `1`。purge / query / 003 整页进入本切片为 breaking。

## CTR-ITEM-19-026 Memory get persist-intent（003-B）

`WO-ITEM-19-003-B` 已验收 Application `getMemoryWriteV1`：按 exact `memoryRef` 读回 003-A persist-intent。禁止 silent latest。不投影 MemorySnapshot。不 purge。不 list。

- **Surface：** `packages/sdk/src/memory/core/application/get-memory.ts#getMemoryWriteV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + exact memoryRef → persistIntent + memoryRef + storeRevision。
- **稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_NOT_FOUND`、`MEMORY_SCOPE_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-19-022`。不要冻 003 整页。
- **版本：** `1`。MemorySnapshot / purge / list / query / 003 整页进入本切片为 breaking。

## CTR-ITEM-19-027 Memory list persist-intent page（003-C）

`WO-ITEM-19-003-C` 已验收 Application `listMemoryWriteV1`：Runtime owner 的 AtomicStore `memory-entry` 窗口 + Host cursor 原样往返。不投影 MemorySnapshot。不实现 scope/states 过滤。不 purge。不 query ranking。

- **Surface：** `packages/sdk/src/memory/core/application/list-memory.ts#listMemoryWriteV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + limit + optional cursor → persist-intent 页 + optional nextCursor。
- **稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_CURSOR_INVALID`、`MEMORY_SCOPE_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-19-023`。不要冻 003 整页。
- **版本：** `1`。scope/states 过滤 / MemorySnapshot / purge / query / 003 整页进入本切片为 breaking。

## CTR-ITEM-19-028 Memory delete tombstone persist-intent（001-DELETE）

`WO-ITEM-19-001-DELETE` 已验收 Domain `intersectAndPrepareMemoryDeleteV1`：delete fingerprint + owner 求交 + CAS + `tombstoned` persist-intent。不写 Host。不 purge。不得冻 001-K。

- **Surface：** `packages/sdk/src/memory/core/domain/delete-cas.ts#intersectAndPrepareMemoryDeleteV1`。无 public export。
- **输入 / 输出：** Runtime owner + scope + delete + current → accepted tombstone persist-intent。
- **稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_SCOPE_DENIED`、`MEMORY_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-19-024`。不要冻 001-K。
- **版本：** `1`。Store 写入 / purge / 001 整页进入本切片为 breaking。

## CTR-ITEM-19-029 Memory delete persist-intent store（003-D）

`WO-ITEM-19-003-D` 已验收 Application `persistMemoryDeleteV1`：001-DELETE 后再 AtomicStore CAS。不 purge。

- **Surface：** `packages/sdk/src/memory/core/application/persist-delete.ts#persistMemoryDeleteV1`。无 public export。
- **输入 / 输出：** store + DELETE 输入（无 current）→ tombstone persistIntent + memoryRef + storeRevision。
- **稳定错误：** DELETE 码 + `MEMORY_INVALID_INPUT`。
- **Mock / 消费方：** focused `FX-ITEM-19-025`。不要冻 003 整页。
- **版本：** `1`。purge / 003 整页进入本切片为 breaking。

## CTR-ITEM-19-030 MemorySnapshot 核心信封 domain（001-SNAP）

`WO-ITEM-19-001-SNAP` 冻结 `validateMemorySnapshotCoreV1`：闭集 `{ schemaVersion, ref, state, revision, scope }`。必须抽出 `{ state }` 调用 001-E。必须抽出 nested `scope` 调用 001-J。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"memory"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`kind` / `artifactRefs` / `inputFingerprint` extra。不解 persist / digest / Date。不发明 `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。001-E 合法 `{ state }` 对本刀非法。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-core.ts#validateMemorySnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ schemaVersion, ref, state, revision, scope }`。`state` 为 001-E frozen 成功值。`scope` 为 001-J frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。001-E / 001-J 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-19-026`。001-J 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。kind 上界 / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 001-J / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-031 MemorySnapshot artifactRefs 信封 domain（001-REFS）

`WO-ITEM-19-001-REFS` 冻结 `validateMemorySnapshotRefsV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs }`。必须抽出 SNAP 五键。`artifactRefs` leftover 钉 dense `0..128` ExactRef `"artifact"`。空数组合法。不发明 unique。`kind` / `inputFingerprint` / `createdAt` extra。不解 persist / digest / Date。不发明 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID`。不得冻 001-K。SNAP 合法五键对本刀非法。缺 `artifactRefs` 不得退回 SNAP。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-refs.ts#validateMemorySnapshotRefsV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs }`。前五键为 SNAP frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_SNAPSHOT_INVALID` / `MEMORY_REFS_INVALID` / `ADMIN_INPUT_INVALID`。SNAP 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-19-027`。SNAP 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。kind 上界 / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 独立 `{ artifactRefs }` / 整包喂 SNAP / 缺 artifactRefs 退回 SNAP / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-032 MemorySnapshot createdAt 信封 domain（001-TIME）

`WO-ITEM-19-001-TIME` 冻结 `validateMemorySnapshotTimeV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`。必须抽出 REFS 六键。`createdAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` / `updatedAt` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。REFS 合法六键对本刀非法。缺 `createdAt` 不得退回 REFS。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-time.ts#validateMemorySnapshotTimeV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt }`。前六键为 REFS frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。REFS 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-19-028`。REFS 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。Date / kind 上界 / persist / leftover 钉 digest / leftover 钉 `updatedAt` 双必填 / 独立 `{ createdAt }` / 整包喂 REFS / 缺 createdAt 退回 REFS / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-033 MemorySnapshot updatedAt 信封 domain（001-STAMP）

`WO-ITEM-19-001-STAMP` 冻结 `validateMemorySnapshotStampV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`。必须抽出 TIME 七键。`updatedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`kind` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。TIME 合法七键对本刀非法。缺 `updatedAt` 不得退回 TIME。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-stamp.ts#validateMemorySnapshotStampV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt }`。前七键为 TIME frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_STAMP_INVALID` / `MEMORY_TIME_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TIME 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-19-029`。TIME 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。Date / kind 上界 / persist / leftover 钉 digest / 独立 `{ updatedAt }` / 整包喂 TIME / 缺 updatedAt 退回 TIME / 抽出 REFS/SNAP / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-034 MemorySnapshot tags 信封 domain（001-TAGS）

`WO-ITEM-19-001-TAGS` 冻结 `validateMemorySnapshotTagsV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`。必须抽出 STAMP 八键。必须抽出 nested `{ tags }` 调用 001-A。不解 unique。`kind` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_TAGS_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。STAMP 合法八键对本刀非法。缺 `tags` 不得退回 STAMP。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-tags.ts#validateMemorySnapshotTagsV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags }`。前八键为 STAMP frozen 成功值。`tags` 为 001-A frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP / 001-A 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-19-030`。STAMP 回归。001-A 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。kind 上界 / unique / persist / leftover 钉 digest / 独立 `{ tags }` / 整包喂 STAMP / 整包喂 001-A / 缺 tags 退回 STAMP / 抽出 TIME/REFS/SNAP / 内联 64×128 / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-035 MemorySnapshot content 信封 domain（001-BODY）

`WO-ITEM-19-001-BODY` 冻结 `validateMemorySnapshotContentV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`。必须抽出 TAGS 九键。必须抽出 nested `content` 调用 INPUT `validateMemoryContentV1`。`kind` / `owner` / `retention` / `inputFingerprint` extra。不解 persist / digest。不发明 `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得冻 001-K。TAGS 合法九键对本刀非法。缺 `content` 不得退回 TAGS。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-content.ts#validateMemorySnapshotContentV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content }`。前九键为 TAGS frozen 成功值。`content` 为 INPUT frozen 成功值。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_BODY_INVALID` / `MEMORY_TAGS_INVALID` / `MEMORY_STAMP_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。TAGS / INPUT 错误原样（含 `MEMORY_CONTENT_TOO_LARGE`）。
- **Mock / 消费方：** focused `FX-ITEM-19-031`。TAGS 回归。INPUT content 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。kind 上界 / persist / leftover 钉 digest / leftover 钉 retention.days max / 独立 `{ content }` / 整包喂 TAGS / 整包喂 INPUT / 把 nested content 再包成 `{ content }` / 缺 content 退回 TAGS / 抽出 STAMP/TIME/REFS/SNAP / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-036 MemorySnapshot retention 信封 domain（001-KEEP）

`WO-ITEM-19-001-KEEP` 冻结 `validateMemorySnapshotKeepV1`：闭集 `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`。必须抽出 BODY 十键。必须抽出 nested `retention` 走 `RetentionPolicy` 三变体。`kind` / `owner` / `inputFingerprint` extra。不解 persist / digest / Date。不发明 `MEMORY_KEEP_INVALID` / `MEMORY_SNAPSHOT_INVALID`。不得 leftover 钉 `retention.days` max。不得冻 001-K。BODY 合法十键对本刀非法。缺 `retention` 不得退回 BODY。

- **Surface：** `packages/sdk/src/memory/core/domain/snapshot-keep.ts#validateMemorySnapshotKeepV1`。无 public export。
- **输入 / 输出：** closed 十一键 → frozen `{ schemaVersion, ref, state, revision, scope, artifactRefs, createdAt, updatedAt, tags, content, retention }`。前十键为 BODY frozen 成功值。`retention` leftover RetentionPolicy 三变体。
- **稳定错误：** `MEMORY_INVALID_INPUT`。本切片不发 `MEMORY_KEEP_INVALID` / `MEMORY_RETENTION_INVALID` / `MEMORY_BODY_INVALID` / `MEMORY_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。BODY 错误原样（含 `MEMORY_CONTENT_TOO_LARGE`）。
- **Mock / 消费方：** focused `FX-ITEM-19-032`。BODY 回归。不要冻 001 整页。不得冻 001-K。
- **版本：** `1`。kind 上界 / persist / leftover 钉 digest / leftover 钉 retention.days max / 独立 `{ retention }` / 整包喂 BODY / 把 nested retention 再包成 `{ retention }` / 缺 retention 退回 BODY / 抽出 TAGS/STAMP/TIME/INPUT / 调用 `computeMemoryInputFingerprintV1` / 冻 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-19-037 Memory module-local core（013）

`WO-ITEM-19-013` 把已验收 Domain/Application 收入 `memory/core/{domain,application,index.ts}`。不改变 persist/get/list/delete/Domain 行为、错误码、CAS/fingerprint；无 public export、无 ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/memory/core/index.ts`。既有文件改挂 `core/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-19/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 ports 壳为 breaking。

