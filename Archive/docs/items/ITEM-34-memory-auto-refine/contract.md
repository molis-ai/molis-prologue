# ITEM-34 Memory 自动长期提炼 Contract

## 1. Contract status、public boundary 与版本

| 项 | 冻结值 |
|---|---|
| Requirement | <code>MEM-04</code>、<code>MEM-04b</code> |
| Feature priority | P1；default-off / no-silent-write / hard-deny 是安全不变量 |
| Contract version | <code>0.2.0-draft</code>；source gaps 闭合、owner WO done 且 direct commands 通过后才可签 <code>1.0.0</code> |
| Public target | **仅**既有 <code>@prologue/sdk/memory</code> 的 additive extension：<code>runtime.memory.refinement</code> |
| 禁止 public target | <code>@prologue/sdk/memory-refine</code>、<code>runtime.memoryRefine</code>、consumer deep import |
| Durable owner | ITEM-34 policy / immutable PlanSpec / SelectionSpec / staged-disposition documents，以及 progress / execution 的领域 schema、codec、reducer 与 projection 语义；ITEM-04 单一 Operation physical aggregate / Attempt / Event 及其中 opaque extension bytes；ITEM-19 candidate / Memory / acceptance receipt |
| Runtime / model | Contract 对 Runtime 与模型实现无感；模型名称、provider frame、credential 不进入 schema/fingerprint |

当前 source owner WOs 尚未全部完成，因此本文冻结 **目标 closed contract 与 amendment 条件**，不授权实现。九份 WO 保持 <code>incomplete / blocked</code>。

## 2. Shared types 与 closed validation

以下类型引用其唯一 owner 冻结的 Contract，不在 ITEM-34 重定义：

- <code>ExactRef</code>、<code>OwnerScope</code>：ITEM-01 / ITEM-02 kernel identity；
- <code>OperationHandle</code>、<code>OperationRef</code>、<code>AttemptRef</code>、<code>EventCursor</code>、Session / ResultResource authorized snapshot / read receipts：ITEM-04；
- <code>MemoryScope</code>、<code>RetentionPolicy</code>、<code>MemoryCandidate</code>、<code>MemoryCandidateAcceptanceReceipt</code>：ITEM-19；
- ProductFunction exact ref / input-output Contract / OperationHandle terminal result facts：ITEM-05；
- <code>EffectRef</code> / effect inspection proof 与 Pending confirmation receipt：ITEM-10 / ITEM-04 既有 effect-reconcile owner；
- <code>PolicyReceipt</code>：ITEM-12；<code>SecretScanDecisionReceipt</code> 与 secret / private-path / instruction-injection classifier findings：ITEM-24。

所有 public / Port object：

1. prototype 必须 exact <code>Object.prototype</code>；array 必须真正 Array；
2. own keys 必须与对应 schema 完全一致；拒绝 extra、symbol、accessor、inherited、Proxy trap error；
3. required field 不得为 <code>undefined</code>；optional field absent 与 present-undefined 不等价；
4. 整数必须 safe integer、非 <code>-0</code>；digest 类型 <code>Sha256Digest</code> 必须 exact lowercase <code>sha256:&lt;64 hex&gt;</code>；
5. ID / idempotency key 为 1～128 UTF-8 bytes，regex <code>^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$</code>；
6. kind 为 1～64 UTF-8 bytes，regex <code>^[a-z0-9]+(?:[._:-][a-z0-9]+)*$</code>；
7. 所有会 UTF-8 encode 的 string 必须是 well-formed Unicode scalar sequence，显式拒绝 lone high/low surrogate；不得依赖 <code>TextEncoder</code> 以 U+FFFD 替换后产生 digest collision；不 trim / normalize；
8. arrays 有 exact upper bound，拒绝 holes 与 alias；输入先完整验证再读 repository；
9. 输出 detached、递归复制并 deep-frozen；正文 ref 指向 ITEM-04/19 owner，不复制 raw body。

~~~ts
type Sha256Digest = string; // runtime validator enforces exact sha256:<64 lowercase hex>
~~~

## 3. Policy、source 与 extractor Contract

~~~ts
type MemoryRefinementTrigger =
  | "explicit"
  | "turn_terminal"
  | "session_archive"
  | "scheduled_background_job";

type MemoryRefinementAutomaticTrigger = Exclude<
  MemoryRefinementTrigger,
  "explicit"
>;

type MemoryRefinementMode =
  | "off"
  | "manual_batch"
  | "auto_promote";

type MemoryRefinementFailureMode =
  | "stop"
  | "continue_safe_rows";

type MemoryRefinementSemanticQueryMode =
  | "exact_only"
  | "semantic_if_available"
  | "semantic_required";

interface MemoryRefinementRuleV1 {
  ruleId: string;                                      // unique safe ID, 1..128 UTF-8 bytes
  match: Readonly<{
    kind: "utf8_line_prefix";
    prefix: string;                                    // 1..256 UTF-8 bytes, byte-exact
  }>;
  proposedKind: string;
  autoEligible: boolean;
  confidencePermille: number;                          // display/ranking only, never authority
}

interface MemoryRefinementRulesetDefinitionV1 {
  schemaVersion: 1;
  rulesetId: string;                                   // policy-local ID, not a resource ref
  rules: readonly MemoryRefinementRuleV1[];            // 1..64, unique ruleId/order frozen
  fingerprint: Sha256Digest;
}

type MemoryRefinementExtractor =
  | {
      kind: "rules";
      ruleset: MemoryRefinementRulesetDefinitionV1;
    }
  | {
      kind: "product_function";
      functionRef: ExactRef<"product-function">;
      functionFingerprint: Sha256Digest;
      inputContractRef: ExactRef<"contract">;
      inputContractFingerprint: Sha256Digest;
      outputContractRef: ExactRef<"contract">;
      outputContractFingerprint: Sha256Digest;
    };

interface MemoryRefinementPolicy {
  /** ITEM-34 is this ref kind's sole definition/write owner; ITEM-19 only stores the foreign ref on candidates. */
  ref: ExactRef<"memory-extraction-policy">;
  owner: OwnerScope;
  schemaVersion: 1;
  mode: MemoryRefinementMode;
  triggers: readonly MemoryRefinementTrigger[];       // unique; 0..4
  targetScopes: readonly MemoryScope[];                // unique; 1..8
  allowedKinds: readonly string[];                     // unique; 1..32
  extractor: MemoryRefinementExtractor;
  maxSources: number;                                  // 1..16
  maxCandidates: number;                               // 1..64
  maxPromotions: number;                               // 0..32, <= maxCandidates
  semanticMatchThresholdPermille: number;              // 0..1000
  semanticQueryMode: MemoryRefinementSemanticQueryMode;
  maxSourceBytes: number;                              // 1..4_194_304
  maxCandidateBytes: number;                           // 1..65_536
  candidateTtlMs: number;                              // 60_000..2_592_000_000
  maxDeadlineMs: number;                               // 1_000..86_400_000
  defaultRetention: RetentionPolicy;
  failureMode: MemoryRefinementFailureMode;
  fingerprint: Sha256Digest;
}

/**
 * ITEM-34 policy service owns one revisioned row for each
 * owner + automatic trigger + target scope key. This is routing configuration,
 * not a policy decision or a second approval authority.
 */
type MemoryRefinementTriggerPolicyBinding = Readonly<{
  owner: OwnerScope;
  schemaVersion: 1;
  trigger: MemoryRefinementAutomaticTrigger;
  targetScope: MemoryScope;
  bindingRevision: number;                            // safe integer >= 1
  updatedAt: string;
  bindingFingerprint: Sha256Digest;
} & (
  | {
      state: "bound";
      policyRef: ExactRef<"memory-extraction-policy">;
      policyFingerprint: Sha256Digest;
    }
  | {
      state: "unbound";
    }
)>;

/** Public request carries identity/range only; caller never supplies authority digests. */
type MemoryRefinementSourceRequest =
  | {
      kind: "session_range";
      sessionRef: ExactRef<"session">;
      fromCursor: EventCursor;
      throughCursor: EventCursor;
    }
  | {
      kind: "result_resource";
      resourceRef: ExactRef<"result-resource">;
    };

/** Closed admission timing copied into the ITEM-04 Operation descriptor. */
type MemoryRefinementStartTimingBinding =
  | Readonly<{
      trigger: "explicit";
      requestedDeadlineMs: number;
      effectiveDeadlineAt: string;
      clockReceiptRef: ExactRef<"clock-receipt">;
    }>
  | Readonly<{
      trigger: MemoryRefinementAutomaticTrigger;
      requestedDeadlineMs: number;
      effectiveDeadlineAt: string;
      triggerAuthorityExpiresAt: string;
      clockReceiptRef: ExactRef<"clock-receipt">;
    }>;

/** Produced only by the ITEM-04 authorization/snapshot owner. */
type MemoryRefinementTextMediaType =
  | "text/plain"
  | "application/json"
  | "application/vnd.prologue.session-events+json";

type MemoryRefinementAuthorizedSourceSnapshot =
  | {
      kind: "session_range";
      sessionRef: ExactRef<"session">;
      fromCursor: EventCursor;
      throughCursor: EventCursor;
      reliablePrefixDigest: Sha256Digest;
      mediaType: "application/vnd.prologue.session-events+json";
      contentEncoding: "utf-8";
      byteLength: bigint;
      authorityExpiresAt: string;
      snapshotReceiptRef: ExactRef<"session-read-snapshot-receipt">;
    }
  | {
      kind: "result_resource";
      resourceRef: ExactRef<"result-resource">;
      contentDigest: Sha256Digest;
      byteLength: bigint;                              // 0n..BigInt(policy.maxSourceBytes)
      mediaType: MemoryRefinementTextMediaType;
      contentEncoding: "utf-8";
      authorityExpiresAt: string;
      snapshotReceiptRef: ExactRef<"resource-access-receipt">;
    };

type MemoryRefinementSourceAnchor =
  | Readonly<{
      kind: "session_range";
      sessionRef: ExactRef<"session">;
      fromCursor: EventCursor;
      throughCursor: EventCursor;
      reliablePrefixDigest: Sha256Digest;
      snapshotReceiptRef: ExactRef<"session-read-snapshot-receipt">;
    }>
  | Readonly<{
      kind: "result_resource";
      resourceRef: ExactRef<"result-resource">;
      contentDigest: Sha256Digest;
      snapshotReceiptRef: ExactRef<"resource-access-receipt">;
    }>;

/** ITEM-34 deterministic projection over ITEM-04-issued snapshots; not authorization truth. */
interface MemoryRefinementSourceSet {
  owner: OwnerScope;
  sources: readonly MemoryRefinementAuthorizedSourceSnapshot[]; // 1..policy.maxSources
  sourceSetDigest: Sha256Digest;
}

/** Target ITEM-04 owner value; authorizes repeatable reads of one immutable bounded UTF-8 view. */
interface MemoryRefinementAuthorizedUtf8ReadCapability {
  schemaVersion: 1;
  capabilityId: string;                              // ITEM-04 safe ID, 1..128 UTF-8 bytes
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  sourceSnapshotReceiptRef:
    | ExactRef<"session-read-snapshot-receipt">
    | ExactRef<"resource-access-receipt">;
  materialRef: ExactRef<"result-resource">;
  accessReceiptRef: ExactRef<"resource-access-receipt">;
  mediaType: MemoryRefinementTextMediaType;
  contentEncoding: "utf-8";
  declaredByteLength: bigint;                       // 1..maxReadableBytes; zero-byte source is rejected
  maxReadableBytes: bigint;                         // 1..policy/source ceiling
  deadlineAt: string;
  expiresAt: string;
  capabilityFingerprint: Sha256Digest;
}

interface MemoryRefinementUtf8Chunk {
  ordinal: number;                                   // 0..1023, contiguous
  text: string;                                      // well-formed string, 1..65_536 UTF-8 bytes
  utf8ByteLength: bigint;
  chunkDigest: Sha256Digest;
  final: boolean;                                    // true exactly once, on the last chunk
}

interface MemoryRefinementSourceMaterial {
  source: MemoryRefinementAuthorizedSourceSnapshot;
  readCapability: MemoryRefinementAuthorizedUtf8ReadCapability;
  chunks: readonly MemoryRefinementUtf8Chunk[];       // 1..1024; detached and deep frozen
  contentDigest: Sha256Digest;
  byteLength: bigint;
}

type MemoryRefinementAuthorizedUtf8ReadInspection =
  | Readonly<{
      outcome: "usable";
      capabilityId: string;
      capabilityFingerprint: Sha256Digest;
      declaredByteLength: bigint;
      inspectionReceiptRef: ExactRef<"source-read-inspection-receipt">;
      inspectionDigest: Sha256Digest;
    }>
  | Readonly<{
      outcome: "expired" | "revoked";
      capabilityId: string;
      capabilityFingerprint: Sha256Digest;
      inspectionReceiptRef: ExactRef<"source-read-inspection-receipt">;
      inspectionDigest: Sha256Digest;
    }>;

/** Required ITEM-04 consumer Port; ITEM-34 never deep-imports source storage. */
interface MemoryRefinementAuthorizedUtf8SourcePort {
  issueReadCapability(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    source: MemoryRefinementAuthorizedSourceSnapshot;
    expectedSourceSetDigest: Sha256Digest;
    maxReadableBytes: bigint;
    deadlineAt: string;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementAuthorizedUtf8ReadCapability>;
  readUtf8(input: Readonly<{
    capability: MemoryRefinementAuthorizedUtf8ReadCapability;
    expectedCapabilityFingerprint: Sha256Digest;
    abortSignal?: AbortSignal;
  }>): AsyncIterable<MemoryRefinementUtf8Chunk>;
  inspectUtf8Read(input: Readonly<{
    capability: MemoryRefinementAuthorizedUtf8ReadCapability;
    expectedCapabilityFingerprint: Sha256Digest;
  }>): Promise<MemoryRefinementAuthorizedUtf8ReadInspection>;
}

/**
 * Target ITEM-04 amendment. This is an owner-issued resource lifecycle fact,
 * not a receipt currently available to ITEM-34 and not an ITEM-34 entity.
 */
interface MemoryRefinementPendingDraftResourceBinding {
  schemaVersion: 1;
  resourceRef: ExactRef<"result-resource">;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  stageEffectRef: ExactRef<"effect">;
  proposalDigest: Sha256Digest;
  contentDigest: Sha256Digest;
  contentBytes: bigint;
  visibility: "operation_private";
  storageProtection: "host_managed_encrypted";
  retentionMode: "item04_owner_purge";
  expiresAt: string;
  ownerReceiptRef: ExactRef<"memory-refinement-pending-resource-receipt">;
  bindingDigest: Sha256Digest;
}

type MemoryRefinementPendingDraftCleanupOutcome =
  | Readonly<{
      outcome: "purged" | "scheduled" | "transferred";
      resourceRef: ExactRef<"result-resource">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      cleanupEffectRef: ExactRef<"effect">;
      bindingDigest: Sha256Digest;
      releaseRequestFingerprint: Sha256Digest;
      releaseReason: MemoryRefinementPendingDraftReleaseReason;
      subject: MemoryRefinementCleanupSubject;
      ownerReceiptRef: ExactRef<"memory-refinement-pending-resource-receipt">;
      cleanupDigest: Sha256Digest;
    }>
  | Readonly<{
      outcome: "unknown";
      resourceRef: ExactRef<"result-resource">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      cleanupEffectRef: ExactRef<"effect">;
      bindingDigest: Sha256Digest;
      releaseRequestFingerprint: Sha256Digest;
      releaseReason: MemoryRefinementPendingDraftReleaseReason;
      subject: MemoryRefinementCleanupSubject;
      ownerReceiptRef: ExactRef<"memory-refinement-pending-resource-receipt">;
      inspectionReceiptRef: ExactRef<"effect-inspection-receipt">;
      inspectionDigest: Sha256Digest;
    }>;

type MemoryRefinementPendingDraftReleaseReason =
  | "draft_denied"
  | "draft_failed"
  | "operation_cancelled"
  | "operation_timed_out"
  | "candidate_expired"
  | "pre_dispatch_gate_failed"
  | "promotion_limit_reached"
  | "pipeline_stopped"
  | "skipped_duplicate"
  | "not_selected"
  | "confirmation_rejected"
  | "confirmation_expired"
  | "conflict_not_promoted"
  | "supersession_not_promoted"
  | "accepted";

interface MemoryRefinementExtractInput {
  operationRef: ExactRef<"operation">;
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  extractor: MemoryRefinementExtractor;               // exact frozen descriptor from policy
  sourceSet: MemoryRefinementSourceSet;
  materials: readonly MemoryRefinementSourceMaterial[]; // exact 1:1 canonical order
  targetScope: MemoryScope;
  maxCandidates: number;
  maxCandidateBytes: number;
  deadlineAt: string;
}

/** Untrusted ProductFunction/rules output. It carries no authority or refs. */
interface ExtractedMemoryProposalDraft {
  proposedKind: string;
  content: string;                                    // 1..maxCandidateBytes UTF-8 bytes
  confidencePermille: number;                         // 0..1000
  sourceOrdinals: readonly number[];                  // 1..16; unique; ascending
}

interface MemoryRefinementRuleMatchFact {
  proposalOrdinal: number;                             // exact 0-based index in proposals
  ruleId: string;                                      // 1..128-byte safe ID from frozen ruleset
  autoEligible: boolean;                               // App-owned deterministic rule fact, never model supplied
  factDigest: Sha256Digest;
}

interface MemoryRefinementProductFunctionTerminalBinding {
  schemaVersion: 1;
  functionRef: ExactRef<"product-function">;
  functionFingerprint: Sha256Digest;
  inputContractRef: ExactRef<"contract">;
  inputContractFingerprint: Sha256Digest;
  outputContractRef: ExactRef<"contract">;
  outputContractFingerprint: Sha256Digest;
  parentRefinementOperationRef: ExactRef<"operation">;
  productFunctionOperationRef: ExactRef<"operation">;
  productFunctionAttemptRef: ExactRef<"attempt">;
  parentLinkageDigest: Sha256Digest;
  preparedFingerprint: Sha256Digest;
  validationReceiptDigest: Sha256Digest;
  resultDigest: Sha256Digest;
  bindingDigest: Sha256Digest;
}

type MemoryRefinementExtractResult =
  | Readonly<{
      kind: "rules";
      rulesetId: string;
      rulesetFingerprint: Sha256Digest;
      proposals: readonly ExtractedMemoryProposalDraft[]; // 0..maxCandidates
      ruleMatches: readonly MemoryRefinementRuleMatchFact[]; // exact 1:1 proposal order
      outputDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "product_function";
      functionRef: ExactRef<"product-function">;
      functionFingerprint: Sha256Digest;
      inputContractRef: ExactRef<"contract">;
      inputContractFingerprint: Sha256Digest;
      outputContractRef: ExactRef<"contract">;
      outputContractFingerprint: Sha256Digest;
      terminalBinding: MemoryRefinementProductFunctionTerminalBinding;
      proposals: readonly ExtractedMemoryProposalDraft[]; // 0..maxCandidates
      outputDigest: Sha256Digest;
    }>;

interface MemoryRefinementExtractorPort {
  extract(input: MemoryRefinementExtractInput):
    Promise<MemoryRefinementExtractResult>;
}
~~~

<code>rules</code> 与 <code>product_function</code> 是 ITEM-34 narrow extractor adapter，不是新的 Composable Core strategy slot。Ruleset definition 是 policy 内嵌的 bounded closed value，由 ITEM-34 policy owner 一并校验、fingerprint 与持久化；它不是第二 resource/entity，不需要 repository / registry / resolve Port。Rule extractor 以 canonical material/source ordinal、UTF-8 line ordinal、policy rule order 遍历；按 LF 分行、不 normalize / trim，byte-exact prefix 命中后 suffix 必须非空且成为 content。每行只采用第一个 matching rule；同一 <code>proposedKind + content</code> 的后续命中按首次出现抑制；每个保留 proposal 仍进入后续 dedupe planner；达到 <code>maxCandidates</code> 后立即停止遍历，不能先让 Port 返回超限数组再报错。Proposal kind/confidence 与 autoEligible fact 来自 frozen rule。Input 必须携带 policy 中 frozen exact extractor descriptor；rules result 的 rulesetId/fingerprint 必须 byte-equal，closed keys 不允许 ProductFunction terminal binding，并须给出与 proposals 1:1 的 <code>ruleMatches</code>；<code>ruleId/autoEligible/factDigest</code> 只能由该 frozen deterministic ruleset 产生。ProductFunction 适配 current ITEM-05 <code>ProductFunctionResultV1</code>，不伪造不存在的 invocation-receipt entity；ready 前 ITEM-05 owner 必须接受 additive terminal projection，精确区分 parent refinement Operation 与 ProductFunction 自身 Operation/Attempt，并绑定 function/fingerprint、input/output Contract refs、preparedFingerprint、validationReceiptDigest、resultDigest 与 parentLinkageDigest；ITEM-34 仅校验并计算 bindingDigest。缺失 linkage、把父子 Operation 混用、foreign child Operation/Attempt、extra terminal fact 都是 contract mismatch，且 ProductFunction result 不允许 <code>ruleMatches</code> 或任何 auto-eligibility 字段。两类 proposals 始终只有四个 untrusted fields；ProductFunction proposal 无论自报 confidence 多高都 manual-only。Proposal ID、content resource/ref/hash、source refs/fingerprint、scope、retention、provenance、policy / scan receipts 与 validation status 全部由 frozen policy、ITEM-04 snapshots 和 owner services 派生；extractor 不得自报。

V1 保留 model-assisted 提炼体验，但不允许模型以 confidence 自我授权：ProductFunction proposal 永远进入 manual path。未来若要启用 model-assisted auto，必须先由独立、可验证且非模型拥有的 source-grounding / eligibility Contract 签发 exact receipt（至少绑定 source span/quote proof、App policy 与 proposal digest），再经本 Contract review 加入 owner-receipt intersection；不得恢复“模型 confidence 达阈值即 auto”的语义。

source reader 必须把 public <code>MemoryRefinementSourceRequest</code> 交给 ITEM-04，并只消费其 owner-issued authorized snapshot；caller supplied digest、byte length 或 reliable prefix 永不构成 authority。ITEM-34 只把这些 immutable snapshots 编译为 deterministic bounded <code>MemoryRefinementSourceSet</code> 并计算 digest，不签发 authorization/snapshot receipt，也不持有第二 source truth。随后只能通过 ITEM-04 owner-frozen <code>MemoryRefinementAuthorizedUtf8SourcePort</code> 取得 bounded read capability；capability 必须绑定 exact Operation/Attempt、snapshot/access receipt、material ref、media/encoding、strict-positive declared/max bytes、deadline/expiry 与 fingerprint。<code>declaredByteLength=0</code> 在 capability issuance 阶段返回 stable <code>MEMORY_REFINEMENT_SOURCE_EMPTY</code>，stream/extractor/stage/candidate calls 全为 0；它不是一条空 candidate。相同 usable capability 与 fingerprint 的每次 <code>readUtf8</code> 都必须从 ordinal 0 返回 byte-identical chunk sequence、digest、final bit 与总 bytes；中途取消、response loss 或 crash 后丢弃未完成 buffer，先 <code>inspectUtf8Read</code>，usable 才从 0 完整重放，expired/revoked 则 fail closed。V1 没有 partial-resume cursor，禁止把partial stream冒充可恢复checkpoint，也禁止跨 capability 拼接 prefix。ITEM-34 不得 deep import Session/ResultResource store、绕过 capability 读正文或把 capability 当 durable content owner。

V1 read 只允许上面三种 closed textual media type 与 strict UTF-8。Chunk ordinal 必须从 0 连续递增，最多 1024 个；每 chunk 1..65,536 UTF-8 bytes，只有最后一项 <code>final=true</code>。拼接后的 byteLength 必须同时等于 chunk bytes 求和、capability declaredByteLength、snapshot byteLength，且不超过 capability/policy ceiling；contentDigest 必须等于拼接 canonical UTF-8 bytes。Operation/Attempt/access receipt/media/deadline 任一漂移、unsupported/binary、invalid UTF-8、lone surrogate、missing/duplicate final、chunk gap 或 exact/+1 overflow 都在 extractor 前返回 source/contract error，candidate calls=0。Session range 使用 ITEM-04 owner 冻结的 <code>EventCursor</code>，长度使用 <code>bigint</code>，canonical preimage 写入其无前导零十进制值。Rules extractor 只接受 <code>text/plain</code>；session-event JSON/canonical JSON 只能交给 policy 中 exact ProductFunction input Contract 明确接受的 typed material projection，不能把任意 binary/body 偷渡给 function。compaction summary、branch summary、assistant text 都是 untrusted source data，不获得 instruction authority。source set 至少一项；按 canonical snapshot bytes 升序，重复 snapshot 拒绝而非去重。

Extractor draft 在 ITEM-12/24 scan 前若必须落到 ResultResource，只能通过 ITEM-04 owner 的 pending-draft resource seam：resource 必须 operation-scoped、non-public、Host-managed encrypted，并在创建时就绑定 durable owner purge。Stage 与 release 都绑定 exact Operation/Attempt/Effect、resource binding digest、request fingerprint 与 idempotency key。<code>expiresAt</code> 不得晚于 Operation terminal cleanup window、policy <code>candidateTtlMs</code> 与所有 source authority expiry 的最小值。Deny、cancel、failed 或 candidate expired 后，ITEM-34 只调用 owner <code>requestRelease</code>；不直接 delete。Candidate accepted 后不能立即 purge：ITEM-19 acceptance receipt 必须先给出 exact <code>MemoryCandidateContentHandoffBinding</code>，证明相同 contentHash/bytes 已复制到 Memory-owned storage，或原 resource 已完成 owner-issued durable ownership/retention transfer。只有 <code>releaseDisposition="release_staging"</code> 才请求清理 staging；transfer 结果必须保留 resource。Handoff/transfer response unknown 必须 inspect/reconcile，不能 purge 或假装 Memory 正文安全。Acceptance receipt 与 handoff 已知时，execution row 可持久化为 <code>promoted</code>；后续 cleanup 是独立 ITEM-04 Effect，cleanup unknown 使 Operation 保持 <code>reconciliation_required</code>，不得抹掉已知 Memory commit 或谎称资源已清理。<code>purged/scheduled/transferred</code> 是 known owner truth；cleanup <code>unknown</code> 也必须 inspect/reconcile，不能把 candidate=0 误报为 resource cleanup 成功。Crash/response loss 用 exact binding + owner receipt replay/inspect；preview/event/error 永不暴露 draft body 或 lifecycle receipt。当前 ITEM-04/19 无这些 narrow receipt/Port，本文类型是 target amendment，不是 existing fact。

每个已 stage proposal 的 resource 最终必须落入且只落入一条 release reason：pre-persist deny/failure 使用 <code>draft_denied/draft_failed</code>；Operation cancel 与 deadline 分别使用 <code>operation_cancelled/operation_timed_out</code>；candidate expiry 使用 <code>candidate_expired</code>；plan terminal disposition分别使用closed reasons；promotion使用<code>accepted</code>且必须携content handoff。<strong>Rejected draft永远使用proposal subject</strong>：WO-004在pre-persist拒绝的 aggregate business transition 中先写 cleanup seed；WO-005/006只能按bindingDigest加载并replay/reconcile同一record，禁止为rejected row新建plan-row disposition。Cleanup unknown形成<code>draft_cleanup</code> target；acceptance target与cleanup target禁止互相cast。Non-promoted cleanup known后才允许Operation声明该subject lifecycle settled；promoted commit不因cleanup unknown回退。

<code>MemoryRefinementStagedDispositionRecord</code> 是 ITEM-34 internal durable lifecycle truth，identity只由staging <code>bindingDigest</code>派生，但它只能从已经 committed 的 aggregate <code>cleanupRequiredSeed</code>创建。业务结果先在线性化的 aggregate CAS 中写 row/candidate-checkpoint/core truth与完整seed；CAS loser coordinator/Effect调用数为0。CAS winner或restart再让WO-004以seed exact fields create-or-replay <code>prepared</code> record；record除ref/revision外只冻结bindingDigest、唯一subject/reason，以及恢复accepted handoff所需的owner receipt binding/full safe handoff，严禁cleanupEffectRef或其他Effect binding。Coordinator从这些closed fields按Contract派生cleanup command fingerprint/idempotency key，consumer不能传free-form cleanup key。只有prepared CAS winner才调用ITEM-04 <code>reserveOrReplayCleanupEffect</code>，且input必须携完整recovered <code>stagingResourceBinding</code>；ITEM-04返回不含release fingerprint的纯owner reservation proof。ITEM-34逐项验证bindingDigest/Operation/Attempt/resource/owner receipt、包装proof并自行派生release fingerprint后，才CAS为<code>effect_bound</code>并requestRelease。Crash在aggregate commit后、record前从seed恢复；crash停在prepared时按bindingDigest恢复resource/full handoff。CAS loser不得预取Effect。Known outcome写settled，再以generic aggregate transition移除seed；unknown写record/seed/progress/core同一target。WO-004是唯一release coordinator；同binding第二subject/reason/handoff稳定conflict，同exact disposition replay原record/Effect。

Candidate preparation 的 durable partial truth只在同一Operation aggregate的 <code>prologue.memory-refinement.candidate-preparation.v1</code> opaque extension 中保存，不建外部repository/ledger。每个proposal按 <code>draft_intent→staged→checking_policy→policy_checked→checking_scan→authorized→preparing→prepared|rejected_staged|rejected_not_staged</code> 单向推进。Stage、ITEM-12、ITEM-24、ITEM-19每个external call前都先CAS冻结full request identity，只有winner调用；stage/prepare response loss只消费owner closed inspect，unknown形成各自target。最多64个full tuples，logical revision等于opaque extension revision；全部terminal后只允许一次finalize candidateSetDigest，PlanSpec禁止重读source重建。

## 4. Progress、plan 与 decision Contract

~~~ts
type MemoryRefinementPhase =
  | "source_validation"
  | "extracting"
  | "candidates_prepared"
  | "planning"
  | "confirmation_preparing"
  | "awaiting_confirmation"
  | "promoting"
  | "settled";

type MemoryRefinementDecision =
  | "promote_manual"
  | "promote_auto"
  | "skip_duplicate"
  | "reject_policy"
  | "conflict_manual"
  | "supersession_proposed"
  | "promotion_limit_reached";

type MemoryPromotionExecutionRowState =
  | "planned"
  | "dispatching"
  | "promoted"
  | "skipped_duplicate"
  | "rejected_policy"
  | "not_selected"
  | "cancelled"
  | "deadline_exhausted"
  | "candidate_expired"
  | "pre_dispatch_gate_failed"
  | "promotion_limit_reached"
  | "pipeline_stopped"
  | "conflict_manual"
  | "supersession_proposed"
  | "reconciliation_required";

interface MemoryPromotionCommitBinding {
  memoryRef: ExactRef<"memory">;
  committedRevision: number;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  acceptanceReceiptRef: ExactRef<"memory-candidate-acceptance-receipt">;
  contentHandoffDigest: Sha256Digest;
  receiptDigest: Sha256Digest;
}

type MemoryRefinementCleanupSubject =
  | Readonly<{
      kind: "proposal";
      proposalId: string;
      proposalDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "plan_row";
      planRef: ExactRef<"memory-promotion-plan">;
      rowId: string;
      rowDigest: Sha256Digest;
    }>;

/** ITEM-04 owner truth for a stage request whose caller may have lost the response. */
type MemoryRefinementPendingDraftStageInspection = Readonly<{
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  proposalDigest: Sha256Digest;
  stageRequestFingerprint: Sha256Digest;
  idempotencyKey: string;
  inspectionReceiptRef: ExactRef<"pending-draft-stage-inspection-receipt">;
  inspectionDigest: Sha256Digest;
} & (
  | {
      outcome: "found";
      binding: MemoryRefinementPendingDraftResourceBinding;
    }
  | {
      outcome: "not_staged";
      notStagedProofDigest: Sha256Digest;
    }
  | {
      outcome: "unknown";
    }
)>;

/** ITEM-19 owner truth for a candidate-preparation request after response loss. */
type MemoryRefinementCandidatePreparationInspection = Readonly<{
  route: MemoryRefinementCandidateRouteV1;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  proposalId: string;
  proposalDigest: Sha256Digest;
  preparationFingerprint: Sha256Digest;
  idempotencyKey: string;
  inspectionReceiptRef: ExactRef<"memory-candidate-preparation-inspection-receipt">;
  inspectionDigest: Sha256Digest;
} & (
  | {
      outcome: "found";
      receipt: MemoryRefinementCandidatePreparationReceiptV1;
    }
  | {
      outcome: "not_dispatched";
      notDispatchedProofDigest: Sha256Digest;
    }
  | {
      outcome: "unknown";
    }
)>;

type MemoryRefinementReconciliationTarget =
  | Readonly<{
      kind: "acceptance_dispatch";
      outcome: "unknown";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      planRef: ExactRef<"memory-promotion-plan">;
      rowId: string;
      rowDigest: Sha256Digest;
      dispatchFingerprint: Sha256Digest;
      inspection: Extract<MemoryCandidateAcceptanceInspection, { outcome: "unknown" }>;
      targetDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "draft_cleanup";
      outcome: "unknown";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      cleanupEffectRef: ExactRef<"effect">;
      subject: MemoryRefinementCleanupSubject;
      releaseReason: MemoryRefinementPendingDraftReleaseReason;
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      releaseRequestFingerprint: Sha256Digest;
      inspectionReceiptRef: ExactRef<"effect-inspection-receipt">;
      inspectionDigest: Sha256Digest;
      targetDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "draft_stage";
      outcome: "unknown";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      proposalId: string;
      proposalDigest: Sha256Digest;
      stageRequestFingerprint: Sha256Digest;
      stageIdempotencyKey: string;
      inspection: Extract<MemoryRefinementPendingDraftStageInspection, { outcome: "unknown" }>;
      targetDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "candidate_preparation";
      outcome: "unknown";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      proposalId: string;
      proposalDigest: Sha256Digest;
      preparationFingerprint: Sha256Digest;
      idempotencyKey: string;
      inspection: Extract<MemoryRefinementCandidatePreparationInspection, { outcome: "unknown" }>;
      targetDigest: Sha256Digest;
    }>;

type MemoryPromotionReconciliationBinding = Extract<
  MemoryRefinementReconciliationTarget,
  { kind: "acceptance_dispatch" }
>;

type MemoryRefinementKnownPendingDraftCleanupOutcome = Exclude<
  MemoryRefinementPendingDraftCleanupOutcome,
  { outcome: "unknown" }
>;

type MemoryRefinementDispositionHandoffRecovery =
  | Readonly<{ kind: "none" }>
  | Readonly<{
      kind: "accepted";
      acceptanceReceiptRef: ExactRef<"memory-candidate-acceptance-receipt">;
      acceptanceReceiptDigest: Sha256Digest;
      contentHandoff: MemoryCandidateContentHandoffBinding;
    }>;

/** Pure ITEM-04 owner proof that the sole prepared-CAS winner reserved one Effect. */
interface MemoryRefinementCleanupEffectReservationProof {
  dispositionIdentityDigest: Sha256Digest;
  cleanupCommandFingerprint: Sha256Digest;
  stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  cleanupEffectRef: ExactRef<"effect">;
  effectReservationReceiptRef: ExactRef<"effect-reservation-receipt">;
  reservationProofDigest: Sha256Digest;
}

/** ITEM-34 wrapper persisted only after the owner proof validates. */
interface MemoryRefinementCleanupEffectBinding {
  reservationProof: MemoryRefinementCleanupEffectReservationProof;
  releaseRequestFingerprint: Sha256Digest;
}

/**
 * reservationProofDigest is ITEM-04-owned and covers every preceding proof
 * field; it never covers or returns an ITEM-34 release fingerprint. ITEM-34
 * validates the full recovered staging binding, operation/attempt/resource and
 * owner receipt facts, then derives releaseRequestFingerprint from the command
 * fingerprint + reservationProofDigest and wraps the proof. Same-key reserve
 * must replay the pure proof byte-for-byte. Foreign/partial staging bindings or
 * any proof mismatch fail before effect_bound CAS.
 */

/** ITEM-34 durable lifecycle record; one identity per staged resource binding. */
type MemoryRefinementStagedDispositionRecord = Readonly<{
  ref: ExactRef<"memory-refinement-staged-disposition">;
  recordRevision: number;                            // === ref.revision, safe integer >= 1
  bindingDigest: Sha256Digest;
  subject: MemoryRefinementCleanupSubject;
  releaseReason: MemoryRefinementPendingDraftReleaseReason;
  handoffRecovery: MemoryRefinementDispositionHandoffRecovery;
} & (
  | { state: "prepared" }
  | {
      state: "effect_bound";
      effectBinding: MemoryRefinementCleanupEffectBinding;
    }
  | {
      state: "settled";
      effectBinding: MemoryRefinementCleanupEffectBinding;
      knownOutcome: MemoryRefinementKnownPendingDraftCleanupOutcome;
    }
  | {
      state: "reconciliation_required";
      effectBinding: MemoryRefinementCleanupEffectBinding;
      target: Extract<MemoryRefinementReconciliationTarget, { kind: "draft_cleanup" }>;
    }
)>;

/**
 * State presence is exact: prepared forbids effectBinding/knownOutcome/target;
 * effect_bound requires effectBinding and forbids knownOutcome/target; settled
 * requires effectBinding+knownOutcome; reconciliation_required requires
 * effectBinding+target. A proposal subject always carries handoffRecovery=none.
 * The accepted plan-row subject is the only branch allowed to carry
 * handoffRecovery=accepted, whose receipt and full contentHandoff are exact.
 */

interface MemoryPromotionSafeRetryBinding {
  targetDigest: Sha256Digest;
  proof: MemoryCandidateNotDispatchedProof;
  inspectionDigest: Sha256Digest;
}

type MemoryPromotionSelectionDispositionBinding =
  | {
      outcome: "not_selected";
      selectionRef: ExactRef<"memory-promotion-selection">;
      selectionDigest: Sha256Digest;
    }
  | {
      outcome: "confirmation_rejected" | "confirmation_expired";
      selectionRef: ExactRef<"memory-promotion-selection">;
      selectionDigest: Sha256Digest;
      confirmationReceiptRef: ExactRef<"pending-response-receipt">;
      confirmationDecision: "rejected" | "expired";
    };

interface MemoryPromotionCancellationBinding {
  outcome: "operation_cancelled";
  operationRef: ExactRef<"operation">;
  cancelCommandFingerprint: Sha256Digest;
  pendingRef?: ExactRef<"pending">;
  selectionRef?: ExactRef<"memory-promotion-selection">;
  selectionDigest?: Sha256Digest;
}

interface MemoryPromotionDeadlineExhaustionBinding {
  outcome: "operation_timed_out";
  operationRef: ExactRef<"operation">;
  effectiveDeadlineAt: string;
  observedAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  deadlineProofRef: ExactRef<"operation-deadline-proof">;
  deadlineProofDigest: Sha256Digest;
  commandFingerprint: Sha256Digest;
}

interface MemoryPromotionCandidateExpiryBinding {
  outcome: "candidate_expired";
  candidateRef: ExactRef<"memory-candidate">;
  candidateRevision: number;
  preparedAt: string;
  expiresAt: string;
  checkedAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  inspectionDigest: Sha256Digest;
}

type MemoryPromotionPreDispatchGateFailureBinding = Readonly<{
  operationRef: ExactRef<"operation">;
  checkedAt: string;
  commandFingerprint: Sha256Digest;
} & (
  | {
      outcome: "source_revoked" | "source_purged";
      sourceAvailabilityProofRef: ExactRef<"source-availability-proof">;
      sourceAvailabilityProofDigest: Sha256Digest;
    }
  | {
      outcome: "policy_stale" | "policy_off";
      expectedPolicyRef: ExactRef<"memory-extraction-policy">;
      expectedPolicyFingerprint: Sha256Digest;
      currentPolicyHeadRef: ExactRef<"memory-extraction-policy">;
      policyHeadReceiptRef: ExactRef<"memory-refinement-policy-head-receipt">;
      policyHeadReceiptDigest: Sha256Digest;
    }
)>;

interface MemoryPromotionLimitBinding {
  planRef: ExactRef<"memory-promotion-plan">;
  planDigest: Sha256Digest;
  maxPromotions: number;
  promotionOrdinal: number;
  promotedBefore: number;
  limitDispositionDigest: Sha256Digest;
}

interface MemoryPromotionPipelineStoppedBinding {
  planRef: ExactRef<"memory-promotion-plan">;
  causeRowId: string;
  causeRowDigest: Sha256Digest;
  causeErrorCode: string;
  safeCauseDigest: Sha256Digest;
  commandFingerprint: Sha256Digest;
}

interface MemoryPromotionLimitDisposition {
  maxPromotions: number;                              // 0..32; zero is valid
  promotionOrder: readonly Readonly<{
    rowId: string;
    rowDigest: Sha256Digest;
  }>[];                                               // all otherwise-promotable rows, plan order
  allowedRowIds: readonly string[];                   // first maxPromotions
  surplusRowIds: readonly string[];                   // remaining rows
  dispositionDigest: Sha256Digest;
}

interface MemoryPromotionSelectionBudgetBinding {
  maxPromotions: number;
  alreadyPromoted: number;
  remainingPromotions: number;
  selectedCount: number;
  operationAggregateRevision: number;
  budgetDigest: Sha256Digest;
}

type MemoryRefinementAutoEligibilityBasis =
  | {
      outcome: "eligible" | "manual_only";
      extractorKind: "rules";
      rulesetId: string;
      rulesetFingerprint: Sha256Digest;
      ruleId: string;
      ruleFactDigest: Sha256Digest;
    }
  | {
      outcome: "manual_only";
      extractorKind: "product_function";
      terminalBinding: MemoryRefinementProductFunctionTerminalBinding;
    };

type MemoryPromotionDecisionBasis =
  | {
      kind: "new_candidate";
      autoEligibility: MemoryRefinementAutoEligibilityBasis;
      policyReceiptRef: ExactRef<"policy-receipt">;
      secretScanDecisionRef: ExactRef<"secret-scan-decision">;
      authorityBindingDigest: Sha256Digest;
      queryReceiptRef: ExactRef<"memory-query-receipt">;
      queryCapability: "exact_only" | "semantic_supported";
      queryCapabilityVersion: string;
      queryCapabilityFingerprint: Sha256Digest;
    }
  | {
      kind: "existing_memory_relation";
      autoEligibility: MemoryRefinementAutoEligibilityBasis;
      authorityBindingDigest: Sha256Digest;
      queryCapability: "exact_only" | "semantic_supported";
      queryCapabilityVersion: string;
      queryCapabilityFingerprint: Sha256Digest;
      relation: "exact" | "overlap" | "conflict" | "supersession_candidate";
      existingMemoryRef: ExactRef<"memory">;
      existingRevision: number;
      similarityPermille: number;
      queryReceiptRef: ExactRef<"memory-query-receipt">;
      evidenceDigest: Sha256Digest;
    }
  | {
      kind: "pre_persist_rejection";
      proposalDigest: Sha256Digest;
      reasonCode:
        | "policy_denied"
        | "hard_floor_denied"
        | "content_blocked"
        | "content_scanner_unavailable";
      authorityBindingDigest: Sha256Digest;
    };

type MemoryPromotionPlanRow =
  | {
      kind: "candidate";
      rowId: string;
      rowIdentityDigest: Sha256Digest;
      candidateRef: ExactRef<"memory-candidate">;
      candidateFingerprint: Sha256Digest;
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      decision: Exclude<MemoryRefinementDecision, "reject_policy">;
      decisionBasis: MemoryPromotionDecisionBasis;
      confidencePermille: number;
      rowDigest: Sha256Digest;
    }
  | {
      kind: "rejected_draft";
      rowId: string;
      rowIdentityDigest: Sha256Digest;
      proposalDigest: Sha256Digest;
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      decision: "reject_policy";
      decisionBasis: Extract<
        MemoryPromotionDecisionBasis,
        { kind: "pre_persist_rejection" }
      >;
      confidencePermille: number;
      rowDigest: Sha256Digest;
    };

interface MemoryPromotionPlanSpec {
  ref: ExactRef<"memory-promotion-plan">;
  planRevision: 1;
  operationRef: ExactRef<"operation">;
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  sourceSetDigest: Sha256Digest;
  candidateSetDigest: Sha256Digest;
  targetScope: MemoryScope;
  mode: "manual_batch" | "auto_promote";
  failureMode: MemoryRefinementFailureMode;
  limitDisposition: MemoryPromotionLimitDisposition;
  rows: readonly MemoryPromotionPlanRow[];            // 1..64, canonical order
  planDigest: Sha256Digest;
  createdAt: string;
}

interface MemoryPromotionSelectionSpec {
  ref: ExactRef<"memory-promotion-selection">;
  selectionRevision: 1;
  operationRef: ExactRef<"operation">;
  planRef: ExactRef<"memory-promotion-plan">;
  planRevision: 1;
  planDigest: Sha256Digest;
  selectedRows: readonly Readonly<{
    rowId: string;
    rowDigest: Sha256Digest;
  }>[];                                               // 1..32; canonical plan order
  promotionBudget: MemoryPromotionSelectionBudgetBinding;
  selectionDigest: Sha256Digest;
  createdAt: string;
}

interface MemoryPromotionExecutionRow {
  rowId: string;
  expectedRowDigest: Sha256Digest;
  state: MemoryPromotionExecutionRowState;
  activeAttemptRef?: ExactRef<"attempt">;
  activeEffectRef?: ExactRef<"effect">;
  dispatchFingerprint?: Sha256Digest;
  commitBinding?: MemoryPromotionCommitBinding;
  reconciliationBinding?: MemoryPromotionReconciliationBinding;
  safeRetryBinding?: MemoryPromotionSafeRetryBinding;
  selectionDispositionBinding?: MemoryPromotionSelectionDispositionBinding;
  cancellationBinding?: MemoryPromotionCancellationBinding;
  deadlineExhaustionBinding?: MemoryPromotionDeadlineExhaustionBinding;
  candidateExpiryBinding?: MemoryPromotionCandidateExpiryBinding;
  preDispatchGateFailureBinding?: MemoryPromotionPreDispatchGateFailureBinding;
  promotionLimitBinding?: MemoryPromotionLimitBinding;
  pipelineStoppedBinding?: MemoryPromotionPipelineStoppedBinding;
}

interface MemoryPromotionExecutionProjection {
  ref: ExactRef<"memory-promotion-execution">;
  operationRef: ExactRef<"operation">;
  planRef: ExactRef<"memory-promotion-plan">;
  planRevision: 1;
  planDigest: Sha256Digest;
  rows: readonly MemoryPromotionExecutionRow[];
  executionRevision: number;
}

type MemoryPromotionExecutionCommand =
  | {
      kind: "settle_unselected";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "planned";
      dispositionBinding: Extract<
        MemoryPromotionSelectionDispositionBinding,
        { outcome: "not_selected" }
      >;
    }
  | {
      kind: "settle_confirmation_rejected";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "planned";
      dispositionBinding: Exclude<
        MemoryPromotionSelectionDispositionBinding,
        { outcome: "not_selected" }
      >;
    }
  | {
      kind: "settle_cancelled";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "planned";
      cancellationBinding: MemoryPromotionCancellationBinding;
    }
  | {
      kind: "settle_candidate_expired";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "planned";
      candidateExpiryBinding: MemoryPromotionCandidateExpiryBinding;
    }
  | {
      kind: "settle_deadline_exhausted";
      rows: readonly Readonly<{
        rowId: string;
        expectedRowDigest: Sha256Digest;
        expectedState: "planned";
      }>[];
      deadlineBinding: MemoryPromotionDeadlineExhaustionBinding;
    }
  | {
      kind: "settle_pre_dispatch_gate_failed";
      rows: readonly Readonly<{
        rowId: string;
        expectedRowDigest: Sha256Digest;
        expectedState: "planned";
      }>[];
      gateFailureBinding: MemoryPromotionPreDispatchGateFailureBinding;
    }
  | {
      kind: "settle_promotion_limit_reached";
      rows: readonly Readonly<{
        rowId: string;
        expectedRowDigest: Sha256Digest;
        expectedState: "planned";
        promotionOrdinal: number;
      }>[];
      limitBinding: Omit<MemoryPromotionLimitBinding, "promotionOrdinal">;
    }
  | {
      kind: "settle_pipeline_stopped";
      rows: readonly Readonly<{
        rowId: string;
        expectedRowDigest: Sha256Digest;
        expectedState: "planned";
      }>[];
      stoppedBinding: MemoryPromotionPipelineStoppedBinding;
    }
  | {
      kind: "begin_dispatch";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "planned";
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      dispatchFingerprint: Sha256Digest;
    }
  | {
      kind: "commit_acceptance";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "dispatching";
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      dispatchFingerprint: Sha256Digest;
      acceptanceReceiptRef: ExactRef<"memory-candidate-acceptance-receipt">;
      commitBinding: MemoryPromotionCommitBinding;
    }
  | {
      kind: "mark_reconciliation_required";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "dispatching";
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      dispatchFingerprint: Sha256Digest;
      reconciliationBinding: MemoryPromotionReconciliationBinding;
    }
  | {
      kind: "resolve_reconciliation_promoted";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "reconciliation_required";
      expectedTargetDigest: Sha256Digest;
      inspection: Extract<MemoryCandidateAcceptanceInspection, { outcome: "found" }>;
      commitBinding: MemoryPromotionCommitBinding;
    }
  | {
      kind: "resolve_reconciliation_safe_retry";
      rowId: string;
      expectedRowDigest: Sha256Digest;
      expectedState: "reconciliation_required";
      expectedTargetDigest: Sha256Digest;
      inspection: Extract<MemoryCandidateAcceptanceInspection, { outcome: "not_dispatched" }>;
      safeRetryBinding: MemoryPromotionSafeRetryBinding;
    };

interface MemoryRefinementCounts {
  extracted: number;
  prepared: number;
  planned: number;
  promoted: number;
  skippedDuplicate: number;
  rejectedPolicy: number;
  notSelected: number;
  cancelled: number;
  deadlineExhausted: number;
  candidateExpired: number;
  preDispatchGateFailed: number;
  promotionLimitReached: number;
  pipelineStopped: number;
  conflictManual: number;
  supersessionProposed: number;
  reconciliationRequired: number;
}

type MemoryRefinementProgressSourceBinding =
  | Readonly<{
      state: "requested";
      sourceRequestSetDigest: Sha256Digest;
    }>
  | Readonly<{
      state: "resolved";
      sourceRequestSetDigest: Sha256Digest;
      sourceSetDigest: Sha256Digest;
      resolvedStartFingerprint: Sha256Digest;
    }>;

interface MemoryRefinementProgress {
  ref: ExactRef<"memory-refinement-progress">;
  operationRef: ExactRef<"operation">;
  activeAttemptRef?: ExactRef<"attempt">;
  policyRef: ExactRef<"memory-extraction-policy">;
  sourceBinding: MemoryRefinementProgressSourceBinding;
  phase: MemoryRefinementPhase;
  planRef?: ExactRef<"memory-promotion-plan">;
  selectionRef?: ExactRef<"memory-promotion-selection">;
  executionRef?: ExactRef<"memory-promotion-execution">;
  pendingRef?: ExactRef<"pending">;
  counts: MemoryRefinementCounts;
  reconciliationTargets: readonly MemoryRefinementReconciliationTarget[]; // 0..64
  progressRevision: number;
}

interface MemoryRefinementConfirmationIntent {
  operationRef: ExactRef<"operation">;
  planRef: ExactRef<"memory-promotion-plan">;
  planDigest: Sha256Digest;
  selectedRows: readonly Readonly<{
    rowId: string;
    rowDigest: Sha256Digest;
  }>[];
  selectionRef: ExactRef<"memory-promotion-selection">;
  selectionDigest: Sha256Digest;
  selectionCreatedAt: string;
  promotionBudget: MemoryPromotionSelectionBudgetBinding;
  publicIdempotencyKey: string;
  commandFingerprint: Sha256Digest;
  expectedPendingRef: ExactRef<"pending">;
  pendingRequestDescriptorDigest: Sha256Digest;
  pendingExpiresAt: string;
  clockObservedAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  item10RequestFingerprint: Sha256Digest;
  item10IdempotencyKey: string;
  intentDigest: Sha256Digest;
}

type MemoryRefinementConfirmationState =
  | Readonly<{
      state: "preparing";
      intent: MemoryRefinementConfirmationIntent;
    }>
  | Readonly<{
      state: "awaiting";
      intent: MemoryRefinementConfirmationIntent;
      pending: MemoryRefinementPendingConfirmationBinding;
    }>;

type MemoryRefinementBusinessOutcomeKind =
  | "candidate_rejected"
  | "planning_failed"
  | "skipped_duplicate"
  | "rejected_policy"
  | "not_selected"
  | "confirmation_rejected"
  | "confirmation_expired"
  | "operation_cancelled"
  | "operation_timed_out"
  | "candidate_expired"
  | "pre_dispatch_gate_failed"
  | "promotion_limit_reached"
  | "pipeline_stopped"
  | "conflict_not_promoted"
  | "supersession_not_promoted"
  | "accepted";

type MemoryRefinementCleanupRequiredSeed = Readonly<{
  seedDigest: Sha256Digest;
  bindingDigest: Sha256Digest;
  subject: MemoryRefinementCleanupSubject;
  releaseReason: MemoryRefinementPendingDraftReleaseReason;
  handoffRecovery: MemoryRefinementDispositionHandoffRecovery;
  businessOutcomeDigest: Sha256Digest;
} & (
  | { state: "required" }
  | {
      state: "reconciliation_required";
      targetDigest: Sha256Digest;
    }
)>;

/** Internal bytes stored in the ITEM-04 progress extension; public projection strips internal state. */
interface MemoryRefinementProgressExtensionState {
  schemaVersion: 1;
  progress: MemoryRefinementProgress;
  confirmation?: MemoryRefinementConfirmationState;
  cleanupRequiredSeeds: readonly MemoryRefinementCleanupRequiredSeed[]; // 0..64, seedDigest order
}

/** Body-free stage intent persisted before any pending-resource side effect. */
interface MemoryRefinementCandidateDraftIntent {
  proposalOrdinal: number;                            // 0..63
  proposalId: string;
  proposalDigest: Sha256Digest;
  contentHash: Sha256Digest;
  contentBytes: bigint;                               // 1..policy.maxCandidateBytes
  stageTarget: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    stageEffectRef: ExactRef<"effect">;
    latestAllowedExpiry: string;
  }>;
  stageRequestFingerprint: Sha256Digest;
  stageIdempotencyKey: string;
  intentDigest: Sha256Digest;
}

/** Full non-model authority facts frozen before ITEM-19 candidate preparation. */
interface MemoryRefinementCandidateAuthorizedFacts {
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  preparedAt: string;
  expiresAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  kind: string;
  scope: MemoryScope;
  retention: RetentionPolicy;
  sourceAnchors: readonly MemoryRefinementSourceAnchor[];
  sourceAnchorSetDigest: Sha256Digest;
  sourceFingerprint: Sha256Digest;
  confidencePermille: number;
  autoEligibility: MemoryRefinementAutoEligibilityBasis;
  policyRequestFingerprint: Sha256Digest;
  policyIdempotencyKey: string;
  policyReceiptRef: ExactRef<"policy-receipt">;
  policyReceiptDigest: Sha256Digest;
  scanRequestFingerprint: Sha256Digest;
  scanIdempotencyKey: string;
  secretScanDecisionRef: ExactRef<"secret-scan-decision">;
  secretScanDecisionDigest: Sha256Digest;
  authorityBindingDigest: Sha256Digest;
  factsDigest: Sha256Digest;
}

interface MemoryRefinementPolicyCheckIntent {
  requestFingerprint: Sha256Digest;
  idempotencyKey: string;
  intentDigest: Sha256Digest;
}

interface MemoryRefinementPolicyCheckBinding {
  intent: MemoryRefinementPolicyCheckIntent;
  policyReceiptRef: ExactRef<"policy-receipt">;
  policyReceiptDigest: Sha256Digest;
  bindingDigest: Sha256Digest;
}

interface MemoryRefinementScanCheckIntent {
  requestFingerprint: Sha256Digest;
  idempotencyKey: string;
  intentDigest: Sha256Digest;
}

type MemoryRefinementCandidateRejectionOwnerProof = Readonly<{
  kind:
    | "pending_stage_receipt"
    | "pending_stage_inspection"
    | "policy_receipt"
    | "secret_scan_receipt"
    | "candidate_preparation_inspection"
    | "operation_cancel_proof"
    | "operation_deadline_proof";
  digest: Sha256Digest;
}>;

type MemoryRefinementCandidatePreparationCheckpoint = Readonly<{
  intent: MemoryRefinementCandidateDraftIntent;
} & (
  | { state: "draft_intent" }
  | {
      state: "staged";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
    }
  | {
      state: "checking_policy";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      policyCheckIntent: MemoryRefinementPolicyCheckIntent;
    }
  | {
      state: "policy_checked";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      policyCheck: MemoryRefinementPolicyCheckBinding;
    }
  | {
      state: "checking_scan";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      policyCheck: MemoryRefinementPolicyCheckBinding;
      scanCheckIntent: MemoryRefinementScanCheckIntent;
    }
  | {
      state: "authorized";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      authorizedFacts: MemoryRefinementCandidateAuthorizedFacts;
    }
  | {
      state: "preparing";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      authorizedFacts: MemoryRefinementCandidateAuthorizedFacts;
      preparationInput: MemoryRefinementCandidatePreparationInputV1;
    }
  | {
      state: "prepared";
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      authorizedFacts: MemoryRefinementCandidateAuthorizedFacts;
      preparationInput: MemoryRefinementCandidatePreparationInputV1;
      receipt: MemoryRefinementCandidatePreparationReceiptV1;
    }
  | {
      state: "rejected_staged";
      rejection: Readonly<{
        reasonCode:
          | "policy_denied"
          | "hard_floor_denied"
          | "content_blocked"
          | "content_scanner_unavailable"
          | "stage_failed"
          | "candidate_prepare_failed"
          | "operation_cancelled"
          | "operation_timed_out";
        rejectionDigest: Sha256Digest;
        ownerProof: MemoryRefinementCandidateRejectionOwnerProof;
      }>;
      stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
      authorizedFacts?: MemoryRefinementCandidateAuthorizedFacts;
      cleanupSeedDigest: Sha256Digest;
    }
  | {
      state: "rejected_not_staged";
      rejection: Readonly<{
        reasonCode:
          | "stage_failed"
          | "operation_cancelled"
          | "operation_timed_out";
        rejectionDigest: Sha256Digest;
        ownerProof: MemoryRefinementCandidateRejectionOwnerProof;
      }>;
      stageInspection: Extract<
        MemoryRefinementPendingDraftStageInspection,
        { outcome: "not_staged" }
      >;
    }
)>;

/** Durable partial-progress truth; one tuple per proposal, at most 64. */
type MemoryRefinementCandidatePreparationExtensionState = Readonly<{
  schemaVersion: 1;
  operationRef: ExactRef<"operation">;
  extensionRevision: number;
  checkpoints: readonly MemoryRefinementCandidatePreparationCheckpoint[];
  finalization:
    | Readonly<{ state: "open" }>
    | Readonly<{
        state: "finalized";
        candidateSetDigest: Sha256Digest;
        finalizedAt: string;
      }>;
}>;

interface MemoryRefinementResult {
  operationRef: ExactRef<"operation">;
  outcome: "completed" | "cancelled" | "failed" | "reconciliation_required";
  /** Present exactly when outcome=failed because the owner deadline proof fired. */
  terminalReason?: "operation_timed_out";
  planRef?: ExactRef<"memory-promotion-plan">;
  selectionRef?: ExactRef<"memory-promotion-selection">;
  counts: MemoryRefinementCounts;
  reconciliationTargets: readonly MemoryRefinementReconciliationTarget[]; // non-empty iff outcome requires reconciliation
  resultDigest: Sha256Digest;
}

type MemoryPromotionReasonV1 =
  | { code: "new_candidate" }
  | {
      code: "exact_duplicate";
      existingMemoryRef: ExactRef<"memory">;
    }
  | {
      code: "semantic_conflict";
      relation: "overlap" | "conflict";
      existingMemoryRef: ExactRef<"memory">;
    }
  | {
      code: "supersession_proposed";
      existingMemoryRef: ExactRef<"memory">;
    }
  | {
      code: "policy_rejected";
      reason: "policy_denied" | "hard_floor_denied"
        | "content_blocked" | "content_scanner_unavailable";
    };

interface MemoryPromotionPlanPreview {
  planRef: ExactRef<"memory-promotion-plan">;
  planRevision: 1;
  planDigest: Sha256Digest;
  rows: readonly Readonly<{
    rowId: string;
    rowDigest: Sha256Digest;
    candidateRef?: ExactRef<"memory-candidate">;
    safeSummary?: string;                              // 0..512 UTF-8 bytes; owner-redacted
    previewResourceRef?: ExactRef<"result-resource">; // owner-issued caller-readable projection only
    decision: MemoryRefinementDecision;
    reason: MemoryPromotionReasonV1;
    confidencePermille: number;
    selectable: boolean;
  }>[];                                               // 1..64; no body inline
}

type MemoryRefinementEventV1 =
  | {
      schemaVersion: 1;
      eventType: "phase_changed";
      operationRef: ExactRef<"operation">;
      activeAttemptRef?: ExactRef<"attempt">;
      progressRevision: number;
      phase: MemoryRefinementPhase;
      counts: MemoryRefinementCounts;
      eventDigest: Sha256Digest;
    }
  | {
      schemaVersion: 1;
      eventType: "row_settled";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      planRef: ExactRef<"memory-promotion-plan">;
      rowId: string;
      rowDigest: Sha256Digest;
      state: MemoryPromotionExecutionRowState;
      eventDigest: Sha256Digest;
    }
  | {
      schemaVersion: 1;
      eventType: "reconciliation_required";
      operationRef: ExactRef<"operation">;
      target: MemoryRefinementReconciliationTarget;
      eventDigest: Sha256Digest;
    };
~~~

Progress / execution / event 是 ITEM-04 Operation 的领域 projection，不拥有 independent terminal。ITEM-34唯一拥有其schema、codec、reducer与safe projector；physical progress/execution bytes是同一ITEM-04 Operation aggregate内的opaque extensions，不是外部records。Operation terminal / reconciliation truth 优先；extension drift 时先从同一aggregate core、Attempt、PlanSpec、decoded execution与receipts rebuild next extension proposal，再由ITEM-04 single aggregate CAS修复。ITEM-34 logical progress/execution不含updatedAt；public timestamp仅投影ITEM-04 owner transition receipt中same-key稳定重放的timestamp。Plan/Selection createdAt来自冻结Clock truth；event envelope/cursor仍由ITEM-04 owner提供。

PlanSpec freeze 后 rows、顺序、decision、DecisionBasis、candidate/existing exact refs 与 policy/source fingerprints 不可变；SelectionSpec 只冻结 App 选择的 exact rowId + rowDigest 子集。只有 decoded execution projection 可通过上面的 closed command 推进为ITEM-34-owned next opaque extension proposal；ITEM-04 repository只原样single-CAS，不接受 arbitrary <code>nextRow</code>。Approved selection 外的 planned manual rows 只能经 <code>settle_unselected</code> 进入 <code>not_selected</code>；rejected/expired receipt 绑定的 selected rows 只能经 <code>settle_confirmation_rejected</code> 进入同一状态。两条命令都不得作用于 auto、non-selectable 或已 terminal row。<code>supersession_proposed</code> 仅表示给 App 的 proposal，不调用 ITEM-19 update/delete。Internal <code>MemoryPromotionDecisionBasis</code> 永不直接进入 public preview；<code>MemoryPromotionReasonV1</code> 只投影 closed reason code 与 optional safe existing Memory exact ref，不包含 policy/scan/query receipts、authority/evidence/capability digests 或 raw summary。<code>safeSummary</code> 必须由 ITEM-19 owner 的 bounded redacted projection 提供；<code>previewResourceRef</code> 必须是 ITEM-04/19 owner 明确授权给 caller 的只读 projection，资源 owner 在 dereference 时复验 access。二者都不得引用 operation-private pending-draft staging resource。

所有重复 revision 字段都只是显式 CAS / receipt preimage，不是第二 truth：<code>planRevision===planRef.revision===1</code>、<code>selectionRevision===selectionRef.revision===1</code>、<code>executionRevision===execution.ref.revision</code>、<code>progressRevision===progress.ref.revision</code>、<code>existingRevision===existingMemoryRef.revision</code>、<code>memoryRevision/committedRevision/committedMemoryRevision===memoryRef.revision</code>、<code>acceptedCandidateRevision===candidateRef.revision</code>。任一 mismatch 在低层 Port / Effect 前返回 <code>MEMORY_REFINEMENT_CONTRACT_MISMATCH</code>，且 mismatch pair 全部进入对应 canonical preimage / mutation matrix。

Execution row field presence 由 state 唯一决定：<code>planned/skipped_duplicate/rejected_policy/conflict_manual/supersession_proposed</code> 不得有 Attempt/Effect/dispatch/commit/reconciliation/terminal bindings；<code>not_selected</code>只允许selectionDispositionBinding；<code>cancelled</code>只允许cancellationBinding；<code>deadline_exhausted</code>只允许deadlineExhaustionBinding；<code>candidate_expired</code>只允许candidateExpiryBinding；<code>pre_dispatch_gate_failed</code>只允许preDispatchGateFailureBinding；<code>promotion_limit_reached</code>只允许promotionLimitBinding；<code>pipeline_stopped</code>只允许pipelineStoppedBinding。Ordinary <code>dispatching</code> 必须有 activeAttemptRef + activeEffectRef + dispatchFingerprint且无safeRetryBinding，reconciled-safe-retry还必须有与旧target exact绑定的safeRetryBinding；<code>promoted</code>只允许commitBinding；row-level reconciliation只允许acceptance_dispatch。Draft stage、candidate preparation和cleanup unknown都不伪造成row acceptance target，分别保存在closed reconciliation target。所有owner receipt/digest与terminal binding在projection commit后不得丢弃；generic effect proof、caller boolean或cast无权改变row。

## 5. Public API

~~~ts
interface MemoryRefinementPolicyApi {
  put(input: {
    policyId: string;
    definition: Omit<
      MemoryRefinementPolicy,
      "ref" | "owner" | "fingerprint"
    >;
    expectedRef?: ExactRef<"memory-extraction-policy">;
    idempotencyKey: string;
  }): Promise<MemoryRefinementPolicy>;

  get(
    ref: ExactRef<"memory-extraction-policy">
  ): Promise<MemoryRefinementPolicy>;

  bindAutomaticTrigger(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
    policyRef: ExactRef<"memory-extraction-policy">;
    expectedBindingRevision: number;                  // 0=create, >=1=CAS update
    idempotencyKey: string;
  }): Promise<MemoryRefinementTriggerPolicyBinding>;

  unbindAutomaticTrigger(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
    expectedBindingRevision: number;                  // >=1
    idempotencyKey: string;
  }): Promise<MemoryRefinementTriggerPolicyBinding>;

  getAutomaticTriggerBinding(input: {
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
  }): Promise<MemoryRefinementTriggerPolicyBinding | undefined>;
}

interface MemoryRefinementApi {
  readonly policies: MemoryRefinementPolicyApi;

  start(input: {
    policyRef: ExactRef<"memory-extraction-policy">;
    trigger: "explicit";
    sources: readonly MemoryRefinementSourceRequest[]; // 1..16; no caller digests
    targetScope: MemoryScope;
    idempotencyKey: string;
    deadlineMs: number;
    abortSignal?: AbortSignal;
  }): Promise<OperationHandle<MemoryRefinementResult>>;

  getProgress(
    operationRef: ExactRef<"operation">
  ): Promise<MemoryRefinementProgress>;

  getPlanPreview(input: {
    operationRef: ExactRef<"operation">;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
  }): Promise<MemoryPromotionPlanPreview>;

  requestManualConfirmation(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
    selectedRows: readonly Readonly<{
      rowId: string;
      rowDigest: Sha256Digest;
    }>[];
    idempotencyKey: string;
  }): Promise<Readonly<{
    selection: MemoryPromotionSelectionSpec;
    pendingRef: ExactRef<"pending">;
    progress: MemoryRefinementProgress;
  }>>;

  cancel(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    idempotencyKey: string;
  }): Promise<OperationHandle<MemoryRefinementResult>>;

  applyManualDecision(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    planRef: ExactRef<"memory-promotion-plan">;
    expectedPlanRevision: 1;
    expectedPlanDigest: Sha256Digest;
    selectionRef: ExactRef<"memory-promotion-selection">;
    expectedSelectionRevision: 1;
    expectedSelectionDigest: Sha256Digest;
    confirmationReceiptRef: ExactRef<"pending-response-receipt">;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<MemoryRefinementProgress>;

  reconcile(input: {
    operationRef: ExactRef<"operation">;
    expectedOperationRevision: number;
    target: MemoryRefinementReconciliationTarget;
    idempotencyKey: string;
  }): Promise<MemoryRefinementProgress>;
}

interface MemoryFacade {
  // existing ITEM-19 members...
  readonly refinement?: MemoryRefinementApi;
}
~~~

Public <code>reconcile</code> 必须先按canonical bytes重算并比对<code>target.targetDigest</code>，再以原exact inspect key调用ITEM-19 <code>inspectRefinementAcceptance</code>。若仍为<code>unknown</code>，ITEM-19必须byte-exact replay原unknown proof，target完全不变且所有proposal/commit calls=0；V1没有unknown→unknown command。<code>found</code>只能形成<code>resolve_reconciliation_promoted</code>，<code>not_dispatched</code>只能形成<code>resolve_reconciliation_safe_retry</code>。Candidate-preparation/execution/progress不是外部records，而是同一ITEM-04 Operation aggregate内最多三个opaque extensions：ITEM-34读取并decode current bytes，独立产出、验证按key排序的三条exact extension proposals；ITEM-04 reducer产出owner-signed Operation core proposal并只绑定ordered proposal-set digest。ITEM-04 repository只对一个expected aggregate revision执行single CAS，把next core+三个closed extension outcomes原样写入或全部不写；它不得decode、重写或重算ITEM-34语义，也不得外部dereference。Response loss以operationRef+transitionKey+proposalSetDigest inspect。不存在ITEM-02 multi-record transaction、composition transaction adapter或第二ledger。Safe-retry仍使用原candidate/Attempt/Effect/dispatch/idempotency binding与ITEM-19 proof；public projection由ITEM-34 decoder/projector读取owner aggregate extensions；<code>draft_cleanup</code>只委托WO-004 coordinator。

<code>policyId</code> obeys the shared 1～128-byte safe ID rule. Runtime derives <code>OwnerScope</code>; public input cannot supply or override owner. <code>expectedRef</code> absent means create revision 1; present means update exactly that ref to revision+1, and its id must equal <code>policyId</code>. Any other combination is input invalid before repository access. ITEM-19 当前 Contract 只把该 exact ref 保存于 candidate，并未声明 policy row/service/repository；因此 ITEM-34 填补这一个未归属 definition owner，不创建第二 Memory policy。ITEM-19 必须在 source amendment 中显式确认 foreign-ref 消费与 ITEM-34 writer mapping。

已产生的 PlanSpec/receipt/event 历史事实始终按其 frozen policy revision 解释，不 retroactively rewrite；但每个新的 source materialize、pending-resource stage、ProductFunction、candidate prepare、Pending request、candidate eligibility inspection、source availability revalidation 或 Memory accept Effect fence，都必须由 ITEM-34 repository <code>getHead</code> 验证 current head 仍与 frozen policy exact ref/fingerprint 相同且 mode 非 off。Policy 更新或 <code>mode="off"</code> 后停止所有新业务 Effect；已 dispatch Effect 只 reconcile，不继续下一行。Cleanup、Pending cancel 与已 dispatch reconcile 不能被 policy drift 阻止；head unavailable 不等价于 unchanged。

Automatic trigger policy discovery 只有一条 durable truth：ITEM-34 policy service 以 Runtime-derived owner + <code>MemoryRefinementAutomaticTrigger</code> + targetScope 为 composite key 持有单条 revision chain。<code>bindingRevision=0</code> 只可作为 create preimage，不是持久状态；<code>unbound</code> 是保留 revision/history 的 tombstone，且不得携 policyRef/fingerprint。<code>bound</code> 必须携同 owner exact policyRef/fingerprint。Trigger signal、模型与 source payload 都不能选择或覆盖 policy；adapter 只能解析该 binding。每次自动启动都要求 binding 仍为 current、policy exact ref/fingerprint 未漂移、mode 非 off 且 policy allowlist 包含 trigger/target。不存在或 unbound 时零 Operation/source/provider/candidate/Memory；policy 更新不会让 binding 自动跟随，App 必须 CAS rebind。Public explicit start 仍直接携 policyRef，完全不读取 automatic binding。

未装配时唯一语义是 <code>refinement</code> property absent；consumer 必须 feature-detect。不得同时提供 always-present throwing stub。ITEM-12 policy 与 ITEM-24 pre-persist scan 是 manual / auto 共用的 baseline safety dependencies；任一未装配时 property absent，或在 composition owner 明确允许 late capability negotiation 时于 Operation 创建前返回全局 <code>RUNTIME_CAPABILITY_UNAVAILABLE</code>，且 provider / candidate / Memory call count 为 0。ProductFunction extractor 与 scheduled trigger 可独立 unavailable，rules / explicit baseline 仍可用。Policy deny、scanner block / unavailable 也永不降级为 manual。

<code>start</code> 只允许 <code>trigger="explicit"</code> 来自 App，并立即返回 ITEM-04 <code>OperationHandle&lt;MemoryRefinementResult&gt;</code>，不得等待长流程完成后返回 progress snapshot。terminal / archive / scheduled-background-job adapter 走 internal typed signal / claim，不允许 public caller 伪造 auto trigger。adapter 必须携带 owner-issued signal receipt，public API 不复用其 authority 字段。<code>getPlanPreview</code> 只返回有界 ref / digest / reason projection；App 先提交 exact row subset 形成 immutable SelectionSpec，ITEM-10 只确认 selectionDigest，boolean receipt 从不生产 candidate refs。

ITEM-04 Operation descriptor 的 target amendment 必须原子保存：<code>kind="memory_refinement"</code>、Runtime-derived owner、<code>startRequestFingerprint</code>、<code>sourceRequestSetDigest</code>、policy exact ref/fingerprint、targetScope、closed <code>MemoryRefinementStartTimingBinding</code>、trigger kind 与 closed authority-presence bit，以及 <code>coalescingIdentity</code>。首次 public explicit request miss 且 policy 已验证后，WO-003只采一次 owner Clock，并计算 <code>effectiveDeadlineAt = clockReading + deadlineMs</code>。Automatic path 的 Clock、admission、<code>effectiveDeadlineAt = min(clockReading + deadlineMs, triggerAuthorityExpiresAt)</code> 与 coalescing facts 已由 WO-007 在 durable <code>start_intent_bound</code> claim 中冻结；WO-003只消费并重算校验该 intent，不得再次读取 Clock、routing/current binding、current authority expiry或产生新 timing。<code>deadlineMs</code> 必须先满足 policy ceiling；RFC3339 UTC、Clock receipt 与 arithmetic 任一不安全都 fail closed。不同 effective deadline 不兼容、不得 coalesce。ITEM-04 原子创建 Operation/initial Attempt 后立刻返回 handle；source snapshot/read 在 Operation stage 内进行。其后 <code>resolvedStartFingerprint</code> 只附加 owner snapshots/sourceSet，不回写 admission facts。

## 6. Port Contract 与 owner

~~~ts
/**
 * Target ITEM-04 Operation-command/idempotency seam for automatic delivery.
 * The durable claim is owned by ITEM-04; ITEM-34 owns no delivery ledger.
 */
type MemoryRefinementAutomaticStartIntent = Readonly<{
  schemaVersion: 1;
  claimId: string;
  boundClaimRevision: number;
  claimRequestFingerprint: Sha256Digest;
  claimKey: string;
  owner: OwnerScope;
  trigger: MemoryRefinementAutomaticTrigger;
  triggerAuthorityIdentityDigest: Sha256Digest;
  triggerAuthorityExpiresAt: string;
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  routingFingerprint: Sha256Digest;
  sources: readonly MemoryRefinementSourceRequest[];
  sourceRequestSetDigest: Sha256Digest;
  targetScope: MemoryScope;
  requestedDeadlineMs: number;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  observedAt: string;
  authorityAdmissionProofRef: ExactRef<"automatic-trigger-admission-proof">;
  authorityAdmissionProofDigest: Sha256Digest;
  startRequestFingerprint: Sha256Digest;
  resolvedInputDigest: Sha256Digest;
  effectiveDeadlineAt: string;
  coalescingIdentity: Sha256Digest;
  intentDigest: Sha256Digest;
}>;

type MemoryRefinementAutomaticStartCommand = Readonly<{
  kind: "automatic_start_intent";
  claimIdentity: Readonly<{
    claimId: string;
    claimRevision: number;
    claimRequestFingerprint: Sha256Digest;
    claimKey: string;
  }>;
  startIntentDigest: Sha256Digest;
  startIntent: MemoryRefinementAutomaticStartIntent;
}>;

/** Internal ITEM-34 application boundary; never exported by MemoryRefinementApi. */
type MemoryRefinementAutomaticStartDispatchResult =
  | Readonly<{
      outcome: "operation_handle";
      handle: OperationHandle<MemoryRefinementResult>;
    }>
  | Readonly<{
      outcome: "claim_state_advanced";
    }>;

interface MemoryRefinementAutomaticStartDispatcher {
  dispatchAutomaticStart(
    command: MemoryRefinementAutomaticStartCommand,
  ): Promise<MemoryRefinementAutomaticStartDispatchResult>;
}

type MemoryRefinementAutomaticOperationDeliveryClaim = Readonly<{
  schemaVersion: 1;
  claimId: string;                                   // ITEM-04 opaque safe ID
  claimRevision: number;                             // safe integer >= 1
  requestFingerprint: Sha256Digest;
  claimKey: string;                                  // durable delivery + Operation request key
} & (
  | {
      state: "reserved";
    }
  | {
      state: "routing_bound";
      routing:
        | Readonly<{
            outcome: "resolved";
            triggerBindingRevision: number;
            triggerBindingFingerprint: Sha256Digest;
            policyRef: ExactRef<"memory-extraction-policy">;
            policyFingerprint: Sha256Digest;
          }>
        | Readonly<{
            outcome: "none";
            reason: "binding_absent" | "binding_unbound";
          }>;
      routingFingerprint: Sha256Digest;
    }
  | {
      state: "start_intent_bound";
      routing: Readonly<{
        outcome: "resolved";
        triggerBindingRevision: number;
        triggerBindingFingerprint: Sha256Digest;
        policyRef: ExactRef<"memory-extraction-policy">;
        policyFingerprint: Sha256Digest;
      }>;
      routingFingerprint: Sha256Digest;
      startIntent: MemoryRefinementAutomaticStartIntent;
    }
  | {
      state: "started";
      routing: Readonly<{
        outcome: "resolved";
        triggerBindingRevision: number;
        triggerBindingFingerprint: Sha256Digest;
        policyRef: ExactRef<"memory-extraction-policy">;
        policyFingerprint: Sha256Digest;
      }>;
      routingFingerprint: Sha256Digest;
      startIntentDigest: Sha256Digest;
      operationRef: ExactRef<"operation">;
      startRequestFingerprint: Sha256Digest;
      startBindingDigest: Sha256Digest;
    }
  | {
      state: "completed";
      result:
        | Readonly<{
            outcome: "started" | "coalesced";
            operationRef: ExactRef<"operation">;
            startRequestFingerprint: Sha256Digest;
          }>
        | Readonly<{
            outcome: "skipped";
            reason:
              | "binding_absent"
              | "binding_unbound"
              | "policy_missing"
              | "policy_off"
              | "authority_expired"
              | "deadline_invalid"
              | "admission_denied";
          }>;
      resultFingerprint: Sha256Digest;
    }
)>;

interface MemoryRefinementAutomaticOperationDeliveryPort {
  reserve(input: Readonly<{
    operationKind: "memory_refinement";
    owner: OwnerScope;
    trigger: MemoryRefinementAutomaticTrigger;
    triggerAuthorityIdentityDigest: Sha256Digest;
    triggerAuthorityExpiresAt: string;
    sourceRequestSetDigest: Sha256Digest;
    targetScope: MemoryScope;
    requestedDeadlineMs: number;
    idempotencyKey: string;                          // exact claimKey
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
  bindRouting(input: Readonly<{
    claimId: string;
    expectedClaimRevision: number;
    requestFingerprint: Sha256Digest;
    routing:
      | Readonly<{
          outcome: "resolved";
          triggerBindingRevision: number;
          triggerBindingFingerprint: Sha256Digest;
          policyRef: ExactRef<"memory-extraction-policy">;
          policyFingerprint: Sha256Digest;
        }>
      | Readonly<{
          outcome: "none";
          reason: "binding_absent" | "binding_unbound";
        }>;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
  bindStartIntent(input: Readonly<{
    claimId: string;
    expectedClaimRevision: number;
    requestFingerprint: Sha256Digest;
    startIntent: MemoryRefinementAutomaticStartIntent;
    idempotencyKey: string;                          // exact claimKey
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
  bindStarted(input: Readonly<{
    claimId: string;
    expectedClaimRevision: number;
    requestFingerprint: Sha256Digest;
    startIntentDigest: Sha256Digest;
    operationRef: ExactRef<"operation">;
    startRequestFingerprint: Sha256Digest;
    startBindingDigest: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
  complete(input: Readonly<{
    claimId: string;
    expectedClaimRevision: number;
    requestFingerprint: Sha256Digest;
    result:
      | Readonly<{
          outcome: "started" | "coalesced";
          operationRef: ExactRef<"operation">;
          startRequestFingerprint: Sha256Digest;
        }>
      | Readonly<{
          outcome: "skipped";
          reason:
            | "binding_absent"
            | "binding_unbound"
            | "policy_missing"
            | "policy_off"
            | "authority_expired"
            | "deadline_invalid"
            | "admission_denied";
        }>;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
  inspect(input: Readonly<{
    claimId: string;
    requestFingerprint: Sha256Digest;
  }>): Promise<MemoryRefinementAutomaticOperationDeliveryClaim>;
}

/**
 * Narrow read-only ITEM-04 owner seam consumed by WO-003. This Port reads the
 * durable delivery claim; caller-supplied fields are never authority.
 */
interface MemoryRefinementAutomaticStartVerificationPort {
  verifyStartIntentBound(input: Readonly<{
    claimId: string;
    expectedClaimRevision: number;
    requestFingerprint: Sha256Digest;
    claimKey: string;
    startIntentDigest: Sha256Digest;
    startIntent: MemoryRefinementAutomaticStartIntent;
  }>): Promise<
    | Readonly<{
        state: "verified_start_intent_bound";
        claimId: string;
        claimRevision: number;
        requestFingerprint: Sha256Digest;
        claimKey: string;
        startIntentDigest: Sha256Digest;
        startIntent: MemoryRefinementAutomaticStartIntent;
      }>
    | Readonly<{
        state: "not_verified";
        reason:
          | "claim_not_found"
          | "claim_preimage_mismatch"
          | "claim_state_advanced";
      }>
  >;
}

/**
 * The automatic adapter passes MemoryRefinementAutomaticStartCommand only to
 * WO-003 dispatchAutomaticStart. Before any Operation/policy/Clock/routing I/O,
 * the dispatcher calls
 * MemoryRefinementAutomaticStartVerificationPort and accepts only an exact
 * owner-returned verified_start_intent_bound value. It then validates
 * claimId/revision/request fingerprint/claimKey, startIntentDigest ===
 * startIntent.intentDigest, routing/policy/source request equality, and
 * independently recomputes resolvedInputDigest,
 * startRequestFingerprint and coalescingIdentity from the full frozen intent.
 * It MUST NOT read current Clock, current routing/binding, current authority
 * expiry or recompute a new effectiveDeadlineAt. A valid intent may therefore
 * resume across expiry exactly as the delivery state machine promises. Any
 * mismatch fails before Operation create/coalesce. Public explicit start never
 * accepts this command and still performs its single owner Clock read.
 */

/** ITEM-34 unique policy row owner; ITEM-19 is foreign-ref consumer only. */
interface MemoryRefinementPolicyRepositoryPort {
  get(ref: ExactRef<"memory-extraction-policy">):
    Promise<MemoryRefinementPolicy | undefined>;
  getHead(input: Readonly<{
    owner: OwnerScope;
    policyId: string;
  }>): Promise<MemoryRefinementPolicy | undefined>;
  create(input: Readonly<{
    definition: MemoryRefinementPolicy;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPolicy>;
  compareAndSet(input: Readonly<{
    expectedRef: ExactRef<"memory-extraction-policy">;
    next: MemoryRefinementPolicy;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPolicy>;
  getTriggerBinding(input: Readonly<{
    owner: OwnerScope;
    trigger: MemoryRefinementAutomaticTrigger;
    targetScope: MemoryScope;
  }>): Promise<MemoryRefinementTriggerPolicyBinding | undefined>;
  compareAndSetTriggerBinding(input: Readonly<{
    expectedBindingRevision: number;                  // 0=create, >=1=CAS
    next: MemoryRefinementTriggerPolicyBinding;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementTriggerPolicyBinding>;
}

/** ITEM-34 document owner for immutable specs/dispositions only. */
interface MemoryRefinementProjectionPort {
  createPlanSpec(input: MemoryPromotionPlanSpec): Promise<MemoryPromotionPlanSpec>;
  getPlanSpec(ref: ExactRef<"memory-promotion-plan">):
    Promise<MemoryPromotionPlanSpec | undefined>;
  createSelectionSpec(input: MemoryPromotionSelectionSpec):
    Promise<MemoryPromotionSelectionSpec>;
  getSelectionSpec(ref: ExactRef<"memory-promotion-selection">):
    Promise<MemoryPromotionSelectionSpec | undefined>;
  createStagedDisposition(input: MemoryRefinementStagedDispositionRecord):
    Promise<MemoryRefinementStagedDispositionRecord>;
  compareAndSetStagedDisposition(input: Readonly<{
    expectedRef: ExactRef<"memory-refinement-staged-disposition">;
    expectedRecordRevision: number;
    next: MemoryRefinementStagedDispositionRecord;
  }>): Promise<MemoryRefinementStagedDispositionRecord>;
  getStagedDispositionByBindingDigest(bindingDigest: Sha256Digest):
    Promise<MemoryRefinementStagedDispositionRecord | undefined>;
}

/** Required ITEM-04 additive owner seam for untrusted draft body lifecycle. */
interface MemoryRefinementPendingDraftResourcePort {
  stage(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectRef: ExactRef<"effect">;
    proposalDigest: Sha256Digest;
    content: string;
    contentDigest: Sha256Digest;
    contentBytes: bigint;
    latestAllowedExpiry: string;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingDraftResourceBinding>;
  inspectStageByRequest(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectRef: ExactRef<"effect">;
    proposalDigest: Sha256Digest;
    stageRequestFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingDraftStageInspection>;
  getBindingByDigest(input: Readonly<{
    bindingDigest: Sha256Digest;
  }>): Promise<MemoryRefinementPendingDraftResourceBinding | undefined>;
  reserveOrReplayCleanupEffect(input: Readonly<{
    dispositionIdentityDigest: Sha256Digest;
    cleanupCommandFingerprint: Sha256Digest;
    stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementCleanupEffectReservationProof>;
  requestRelease(input: Readonly<{
    binding: MemoryRefinementPendingDraftResourceBinding;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectBinding: MemoryRefinementCleanupEffectBinding;
    subject: MemoryRefinementCleanupSubject;
    reason: MemoryRefinementPendingDraftReleaseReason;
    /** Required iff reason=accepted; forbidden otherwise. */
    contentHandoff?: MemoryCandidateContentHandoffBinding;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingDraftCleanupOutcome>;
  inspectRelease(input: Readonly<{
    binding: MemoryRefinementPendingDraftResourceBinding;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectBinding: MemoryRefinementCleanupEffectBinding;
    subject: MemoryRefinementCleanupSubject;
    reason: MemoryRefinementPendingDraftReleaseReason;
    /** Required iff reason=accepted; forbidden otherwise. */
    contentHandoff?: MemoryCandidateContentHandoffBinding;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingDraftCleanupOutcome>;
}

/**
 * requestRelease accepts only an ITEM-34-validated effectBinding. The binding's
 * pure reservation proof must equal binding/operation/attempt and the exact
 * cleanup Effect; its cleanupCommandFingerprint must equal subject/reason/handoff
 * preimage, and its locally derived releaseRequestFingerprint must be exact.
 * ITEM-04 verifies its own proof and these shared relations before execute/replay,
 * then echoes the same release fingerprint. Missing/foreign/wrong proof or
 * fingerprint yields zero release effect. requestRelease and inspectRelease use
 * pendingDraftReleaseIdempotencyKey = "mrrelease_" + lowerHex(fingerprint).
 */

/**
 * ITEM-34 single release coordinator, implemented only by ACT-004.
 * ACT-006 and every other caller consume this API and never call the ITEM-04
 * pending-resource Port directly.
 */
interface MemoryRefinementStagedDispositionCoordinator {
  dispose(input: Readonly<{
    aggregate: MemoryRefinementOperationAggregateSnapshot;
    expectedSeedDigest: Sha256Digest;
  }>): Promise<MemoryRefinementStagedDispositionRecord>;
  reconcile(input: Readonly<{
    dispositionRef: ExactRef<"memory-refinement-staged-disposition">;
    expectedRecordRevision: number;
    expectedTargetDigest: Sha256Digest;
  }>): Promise<MemoryRefinementStagedDispositionRecord>;
}

type MemoryRefinementOperationExtensionKey =
  | "prologue.memory-refinement.candidate-preparation.v1"
  | "prologue.memory-refinement.execution.v1"
  | "prologue.memory-refinement.progress.v1";

/** Opaque to ITEM-04; ITEM-34 alone encodes, decodes and validates these bytes. */
interface MemoryRefinementOpaqueOperationExtensionPayload {
  extensionKey: MemoryRefinementOperationExtensionKey;
  extensionRevision: number;                         // safe integer >= 1
  canonicalBytesHex: string;                         // lowercase even hex, bounded by Contract
  payloadDigest: Sha256Digest;                       // SHA-256(raw decoded bytes)
}

type MemoryRefinementOperationLeaseView =
  | Readonly<{ state: "not_required" }>
  | Readonly<{
      state: "held";
      leaseRevision: number;
      leaseFence: bigint;
      leaseReceiptRef: ExactRef<"lease-receipt">;
      leaseBindingDigest: Sha256Digest;
    }>;

/** ITEM-04-owned safe facts captured by the same aggregate read receipt. */
interface MemoryRefinementOperationCoreView {
  operationRef: ExactRef<"operation">;
  state: "prepared" | "running" | "completed" | "failed" | "cancelled"
    | "reconciliation_required";
  activeAttemptRef?: ExactRef<"attempt">;
  activeEffectRef?: ExactRef<"effect">;
  deadlineAt: string;
  lease: MemoryRefinementOperationLeaseView;
  reconciliationTargetDigests: readonly Sha256Digest[]; // 0..64, raw digest order
  coreViewDigest: Sha256Digest;
}

/** One physical ITEM-04 Operation aggregate read; no external projection dereference. */
interface MemoryRefinementOperationAggregateSnapshot {
  schemaVersion: 1;
  operationRef: ExactRef<"operation">;
  operationAggregateRevision: number;                // safe integer >= 1
  operationCoreDigest: Sha256Digest;                  // owner core bytes digest
  coreView: MemoryRefinementOperationCoreView;
  extensions: readonly MemoryRefinementOpaqueOperationExtensionPayload[]; // 1..3, canonical key order
  ownerReadReceiptRef: ExactRef<"operation-aggregate-read-receipt">;
  snapshotDigest: Sha256Digest;
}

/**
 * Physical invariants are closed. The progress extension is present from the
 * initial Operation aggregate revision; execution is absent until one frozen
 * PlanSpec creates it, and candidate-preparation is absent until the first
 * draft_intent. The array has unique keys in exact UTF-8 key order:
 * candidate-preparation, execution, progress. Progress bytes are 1..65,536,
 * candidate-preparation/execution bytes are each 1..262,144; hex length is
 * exactly twice raw-byte length, lowercase and even. payloadDigest equals
 * SHA-256(raw bytes). A decoded operation/ref revision relation must satisfy the
 * closed codec below. ITEM-34 alone encodes/decodes/projects these bytes;
 * ITEM-04 verifies only key uniqueness/order, bounds, revision and digest envelopes.
 * ownerReadReceiptRef binds operationRef, operationAggregateRevision, core bytes,
 * coreView, every present extension envelope and snapshotDigest in one owner read; a
 * consumer must not fetch status/Attempt/Effect/deadline/lease/targets separately.
 * operationRef.revision === operationAggregateRevision === coreView.operationRef.revision.
 * Public expectedOperationRevision must equal that value. A committed transition
 * returns nextOperationRef with the same id and revision current+1, equal to the
 * next aggregate revision and next coreView.operationRef revision.
 */

type MemoryRefinementAggregateTransitionKind =
  | "bind_resolved_source"
  | "advance_phase"
  | "record_candidate_draft_intent"
  | "bind_candidate_staging"
  | "begin_candidate_policy_check"
  | "record_candidate_policy_checked"
  | "begin_candidate_scan_check"
  | "authorize_candidate_preparation"
  | "begin_candidate_preparation"
  | "record_candidate_prepared"
  | "record_candidate_rejected"
  | "finalize_candidate_set"
  | "create_execution"
  | "reserve_confirmation_intent"
  | "bind_confirmation_pending"
  | "apply_confirmation_approved"
  | "settle_unselected"
  | "settle_confirmation_rejected"
  | "settle_cancelled"
  | "settle_deadline_exhausted"
  | "settle_candidate_expired"
  | "settle_pre_dispatch_gate_failed"
  | "settle_promotion_limit_reached"
  | "settle_pipeline_stopped"
  | "begin_dispatch"
  | "commit_acceptance"
  | "mark_acceptance_reconciliation_required"
  | "add_cleanup_required"
  | "add_cleanup_reconciliation_required"
  | "resolve_acceptance_promoted"
  | "resolve_acceptance_safe_retry"
  | "settle_cleanup_required"
  | "cancel_operation"
  | "settle_operation";

type MemoryRefinementAggregateTransitionCommand =
  | Readonly<{
      kind: "bind_resolved_source";
      sourceRequestSetDigest: Sha256Digest;
      sourceSetDigest: Sha256Digest;
      resolvedStartFingerprint: Sha256Digest;
    }>
  | Readonly<{
      kind: "advance_phase";
      expectedPhase: MemoryRefinementPhase;
      nextPhase: MemoryRefinementPhase;
      ownerFactsDigest: Sha256Digest;
    }>
  | Readonly<{
      kind:
        | "record_candidate_draft_intent"
        | "bind_candidate_staging"
        | "begin_candidate_policy_check"
        | "record_candidate_policy_checked"
        | "begin_candidate_scan_check"
        | "authorize_candidate_preparation"
        | "begin_candidate_preparation"
        | "record_candidate_prepared"
        | "record_candidate_rejected";
      expectedProposalId: string;
      expectedCheckpointState?: MemoryRefinementCandidatePreparationCheckpoint["state"];
      nextCheckpoint: MemoryRefinementCandidatePreparationCheckpoint;
      /** Present only when resolving an exact draft_stage/candidate_preparation target. */
      expectedReconciliationTargetDigest?: Sha256Digest;
    }>
  | Readonly<{
      kind: "finalize_candidate_set";
      expectedFinalizationState: "open";
      candidateSetDigest: Sha256Digest;
      finalizedAt: string;
    }>
  | Readonly<{
      kind: "create_execution";
      planRef: ExactRef<"memory-promotion-plan">;
      planDigest: Sha256Digest;
      nextExecution: MemoryPromotionExecutionProjection;
      cleanupSeeds: readonly MemoryRefinementCleanupRequiredSeed[];
    }>
  | Readonly<{
      kind: "reserve_confirmation_intent";
      intent: MemoryRefinementConfirmationIntent;
    }>
  | Readonly<{
      kind: "bind_confirmation_pending";
      intentDigest: Sha256Digest;
      pendingBinding: MemoryRefinementPendingConfirmationBinding;
      settleOutsideSelection: readonly MemoryPromotionExecutionCommand[];
      cleanupSeeds: readonly MemoryRefinementCleanupRequiredSeed[];
    }>
  | Readonly<{
      kind:
        | "apply_confirmation_approved"
        | "settle_unselected"
        | "settle_confirmation_rejected"
        | "settle_cancelled"
        | "settle_deadline_exhausted"
        | "settle_candidate_expired"
        | "settle_pre_dispatch_gate_failed"
        | "settle_promotion_limit_reached"
        | "settle_pipeline_stopped"
        | "begin_dispatch"
        | "commit_acceptance"
        | "mark_acceptance_reconciliation_required"
        | "resolve_acceptance_promoted"
        | "resolve_acceptance_safe_retry";
      executionCommands: readonly MemoryPromotionExecutionCommand[];
      cleanupSeeds: readonly MemoryRefinementCleanupRequiredSeed[];
      expectedReconciliationTargetDigests: readonly Sha256Digest[];
    }>
  | Readonly<{
      kind: "add_cleanup_required" | "add_cleanup_reconciliation_required";
      seeds: readonly MemoryRefinementCleanupRequiredSeed[];
      targets: readonly MemoryRefinementReconciliationTarget[];
    }>
  | Readonly<{
      kind: "settle_cleanup_required";
      settledSeedDigest: Sha256Digest;
      dispositionRef: ExactRef<"memory-refinement-staged-disposition">;
      settledRecordRevision: number;
      cleanupOutcomeDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "cancel_operation" | "settle_operation";
      ownerFactsDigest: Sha256Digest;
      executionCommands: readonly MemoryPromotionExecutionCommand[];
      cleanupSeeds: readonly MemoryRefinementCleanupRequiredSeed[];
    }>;

/** Separate ITEM-04 create seam input; no current aggregate exists yet. */
interface MemoryRefinementInitialOperationExtensionSet {
  schemaVersion: 1;
  operationRef: ExactRef<"operation">;               // revision === 1
  extensions: readonly [
    MemoryRefinementOpaqueOperationExtensionPayload & Readonly<{
      extensionKey: "prologue.memory-refinement.progress.v1";
      extensionRevision: 1;
    }>
  ];
  absentExtensionKeys: readonly [
    "prologue.memory-refinement.candidate-preparation.v1",
    "prologue.memory-refinement.execution.v1"
  ];
  initialSetDigest: Sha256Digest;
}

type MemoryRefinementOperationExtensionMutation =
  | Readonly<{
      kind: "retain_absent";
      extensionKey: Exclude<
        MemoryRefinementOperationExtensionKey,
        "prologue.memory-refinement.progress.v1"
      >;
    }>
  | Readonly<{
      kind: "create";
      extensionKey: Exclude<
        MemoryRefinementOperationExtensionKey,
        "prologue.memory-refinement.progress.v1"
      >;
      nextExtension: MemoryRefinementOpaqueOperationExtensionPayload;
    }>
  | Readonly<{
      kind: "retain_present";
      extensionKey: MemoryRefinementOperationExtensionKey;
      currentExtensionRevision: number;
      currentPayloadDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "replace";
      extensionKey: MemoryRefinementOperationExtensionKey;
      currentExtensionRevision: number;
      currentPayloadDigest: Sha256Digest;
      nextExtension: MemoryRefinementOpaqueOperationExtensionPayload;
    }>;

/** Exactly three unique-key proposals, in canonical key order, accompany every CAS. */
interface MemoryRefinementOperationExtensionTransitionProposal {
  operationRef: ExactRef<"operation">;
  expectedOperationAggregateRevision: number;
  transitionKind: MemoryRefinementAggregateTransitionKind;
  commandDigest: Sha256Digest;
  extensionKey: MemoryRefinementOperationExtensionKey;
  mutation: MemoryRefinementOperationExtensionMutation;
  proposalDigest: Sha256Digest;
}

interface MemoryRefinementOperationCorePayload {
  schemaVersion: 1;
  operationRef: ExactRef<"operation">;
  canonicalBytesHex: string;                         // complete, owner-signed next core
  payloadDigest: Sha256Digest;
  coreView: MemoryRefinementOperationCoreView;
}

/** Target ITEM-04 reducer output; directly applicable to the same aggregate. */
interface MemoryRefinementOperationTransitionProposal {
  operationRef: ExactRef<"operation">;
  expectedOperationAggregateRevision: number;
  expectedSnapshotDigest: Sha256Digest;
  nextOperationRef: ExactRef<"operation">;
  nextOperationAggregateRevision: number;
  transitionKind: MemoryRefinementAggregateTransitionKind;
  commandDigest: Sha256Digest;
  currentOperationCoreDigest: Sha256Digest;
  nextOperationCore: MemoryRefinementOperationCorePayload;
  orderedExtensionProposalSetDigest: Sha256Digest;
  ownerProposalReceiptRef: ExactRef<"operation-transition-proposal-receipt">;
  proposalDigest: Sha256Digest;
}

interface MemoryRefinementOperationTransitionProposalPort {
  proposeTransition(input: Readonly<{
    operationRef: ExactRef<"operation">;
    expectedOperationAggregateRevision: number;
    expectedSnapshotDigest: Sha256Digest;
    expectedOperationCoreDigest: Sha256Digest;
    transitionKind: MemoryRefinementAggregateTransitionKind;
    commandDigest: Sha256Digest;
    ownerFactsDigest: Sha256Digest;
    orderedExtensionProposalSetDigest: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementOperationTransitionProposal>;
}

type MemoryRefinementCommittedOperationExtension =
  | Readonly<{
      extensionKey: MemoryRefinementOperationExtensionKey;
      presence: "absent";
    }>
  | Readonly<{
      extensionKey: MemoryRefinementOperationExtensionKey;
      presence: "present";
      extensionRevision: number;
      payloadDigest: Sha256Digest;
    }>;

type MemoryRefinementAggregateTransitionInspection =
  | Readonly<{
      outcome: "committed";
      transitionKey: string;
      proposalSetDigest: Sha256Digest;
      transitionKind: MemoryRefinementAggregateTransitionKind;
      commandDigest: Sha256Digest;
      operationRef: ExactRef<"operation">;
      operationAggregateRevision: number;
      operationCoreDigest: Sha256Digest;
      extensions: readonly [
        MemoryRefinementCommittedOperationExtension,
        MemoryRefinementCommittedOperationExtension,
        MemoryRefinementCommittedOperationExtension
      ];
      commitReceiptRef: ExactRef<"operation-aggregate-commit-receipt">;
      commitDigest: Sha256Digest;
    }>
  | Readonly<{
      outcome: "not_committed" | "unknown";
      transitionKey: string;
      proposalSetDigest: Sha256Digest;
      transitionKind: MemoryRefinementAggregateTransitionKind;
      commandDigest: Sha256Digest;
      inspectionReceiptRef: ExactRef<"operation-aggregate-inspection-receipt">;
      inspectionDigest: Sha256Digest;
    }>;

/** Target ITEM-04 repository seam: one physical Operation aggregate, one CAS authority. */
interface MemoryRefinementOperationAggregatePort {
  read(operationRef: ExactRef<"operation">):
    Promise<MemoryRefinementOperationAggregateSnapshot>;
  compareAndSetTransition(input: Readonly<{
    extensionProposals: readonly [
      MemoryRefinementOperationExtensionTransitionProposal,
      MemoryRefinementOperationExtensionTransitionProposal,
      MemoryRefinementOperationExtensionTransitionProposal
    ];
    operationProposal: MemoryRefinementOperationTransitionProposal;
    proposalSetDigest: Sha256Digest;
    transitionKey: string;
  }>): Promise<MemoryRefinementAggregateTransitionInspection>;
  inspectTransition(input: Readonly<{
    operationRef: ExactRef<"operation">;
    transitionKey: string;
    proposalSetDigest: Sha256Digest;
  }>): Promise<MemoryRefinementAggregateTransitionInspection>;
}

/**
 * All post-create ITEM-34 state changes consume this one seam, including source
 * binding, execution creation, confirmation reservation/binding, every closed
 * execution settle/cancel/dispatch/commit command, acceptance or cleanup target
 * mark/resolve, and Operation settle. Every CAS carries exactly three unique-key
 * proposals in canonical key order. Progress is always present and is either
 * replace or explicit retain_present. Execution/candidate-preparation may be
 * retain_absent, create at revision 1, replace current→next, or explicit
 * retain_present only where the transition matrix allows. ITEM-04 stores core and
 * all three extension outcomes in one Operation aggregate revision. It rejects
 * foreign refs, transition/command/proposal mismatches, stale current preimages,
 * illegal retain/create, next+2, missing inline payload and external dereference.
 * The repository never invokes ITEM-34 decoders/reducers. Response loss uses only
 * inspectTransition(operationRef, transitionKey, proposalSetDigest). There is no
 * reconciliation-only CAS authority, ITEM-02 multi-record transaction, second
 * ledger or composition transaction adapter. Candidate-preparation is a bounded
 * ITEM-34-owned opaque checkpoint, never an external repository or delivery ledger.
 */

type MemoryRefinementCandidateRouteV1 = "memory_refinement_v1";

/** Target ITEM-19 closed input; generic consent routes must reject this discriminator. */
interface MemoryRefinementCandidatePreparationInputV1 {
  route: MemoryRefinementCandidateRouteV1;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  proposalId: string;                                // ITEM-34 derived, never extractor supplied
  proposalDigest: Sha256Digest;
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  preparedAt: string;
  expiresAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
  kind: string;
  scope: MemoryScope;
  retention: RetentionPolicy;
  sourceAnchors: readonly MemoryRefinementSourceAnchor[];
  sourceAnchorSetDigest: Sha256Digest;
  sourceFingerprint: Sha256Digest;
  confidencePermille: number;
  autoEligibility: MemoryRefinementAutoEligibilityBasis;
  policyReceiptRef: ExactRef<"policy-receipt">;
  secretScanDecisionRef: ExactRef<"secret-scan-decision">;
  authorityBindingDigest: Sha256Digest;
  preparationFingerprint: Sha256Digest;
  idempotencyKey: string;
}

/** Target ITEM-19 owner receipt/projection returned only by the refinement route. */
interface MemoryRefinementCandidatePreparationReceiptV1 {
  schemaVersion: 1;
  route: MemoryRefinementCandidateRouteV1;
  candidateRef: ExactRef<"memory-candidate">;
  candidateRevision: number;
  candidateFingerprint: Sha256Digest;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  proposalId: string;
  proposalDigest: Sha256Digest;
  policyRef: ExactRef<"memory-extraction-policy">;
  policyFingerprint: Sha256Digest;
  preparedAt: string;
  expiresAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  stagingResourceBinding: MemoryRefinementPendingDraftResourceBinding;
  sourceAnchorSetDigest: Sha256Digest;
  authorityBindingDigest: Sha256Digest;
  preparationFingerprint: Sha256Digest;
  receiptDigest: Sha256Digest;
}

/** Required ITEM-19 additive application seam; ITEM-34 cannot implement it. */
interface MemoryCandidatePreparationPort {
  prepareRefinementCandidate(
    input: Readonly<MemoryRefinementCandidatePreparationInputV1>
  ): Promise<Readonly<MemoryRefinementCandidatePreparationReceiptV1>>;
  inspectRefinementCandidatePreparation(input: Readonly<{
    route: MemoryRefinementCandidateRouteV1;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectRef: ExactRef<"effect">;
    proposalId: string;
    proposalDigest: Sha256Digest;
    preparationFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementCandidatePreparationInspection>;
}

/**
 * route="memory_refinement_v1" is mandatory and is not consent/approval.
 * expiresAt = min(preparedAt + policy TTL, staging expiry, source authority expiry).
 * Generic consent/manual acceptance entrypoints must reject this route before effects.
 * Response loss is resolved only by inspectRefinementCandidatePreparation with
 * the same full identity. found returns the exact receipt; not_dispatched is
 * authoritative; unknown is byte-stable and becomes a candidate_preparation
 * reconciliation target rather than an automatic retry.
 */

/** Required ITEM-19 bounded projection; bodies never returned. */
interface MemoryRefinementMemoryQueryPort {
  query(input: Readonly<{
    owner: OwnerScope;
    scope: MemoryScope;
    proposedKind: string;
    contentHash: Sha256Digest;
    sourceFingerprint: Sha256Digest;
    semanticMode: MemoryRefinementSemanticQueryMode;
    limit: number;                                    // 1..20
  }>): Promise<MemoryRefinementMemoryQueryResult>;
}

/**
 * `hits` is a transport collection, not semantic order. ITEM-19 may return it
 * in any order and may repeat a byte-exact identical tuple for the same
 * memoryRef. ITEM-34 first copies the bounded array, rejects >20 rows, invalid
 * similarity or any same-ref tuple whose facts differ, then canonical-sorts by
 * ExactRef canonical bytes and removes only byte-identical duplicates. The
 * receipt hitSetDigest binds that canonical safe set plus capability facts;
 * wire order never enters Plan semantics.
 */

interface MemoryRefinementQueryReceipt {
  ref: ExactRef<"memory-query-receipt">;
  schemaVersion: 1;
  requestFingerprint: Sha256Digest;
  requestedSemanticMode: MemoryRefinementSemanticQueryMode;
  capability: "exact_only" | "semantic_supported" | "unavailable";
  capabilityVersion: string;                          // 1..64 safe ASCII; exact-v1 for exact_only
  capabilityFingerprint: Sha256Digest;
  hitSetDigest: Sha256Digest;
  receiptDigest: Sha256Digest;
}

type MemoryRefinementMemoryQueryResult =
  | Readonly<{
      outcome: "available";
      capability: "exact_only" | "semantic_supported";
      capabilityVersion: string;
      capabilityFingerprint: Sha256Digest;
      hits: readonly Readonly<{
        memoryRef: ExactRef<"memory">;
        memoryRevision: number;
        kind: string;
        scope: MemoryScope;
        contentHash: Sha256Digest;
        similarityPermille: number;                   // exact_only must be 1000
        relation: "exact" | "overlap" | "conflict" | "supersession_candidate";
      }>[];                                           // 0..20
      receipt: MemoryRefinementQueryReceipt;
    }>
  | Readonly<{
      outcome: "unavailable";
      capability: "unavailable";
      capabilityVersion: string;
      capabilityFingerprint: Sha256Digest;
      receipt: MemoryRefinementQueryReceipt;
    }>;

interface MemoryRefinementUsableSourceProof {
  outcome: "usable";
  operationRef: ExactRef<"operation">;
  sourceSetDigest: Sha256Digest;
  sourceAnchorSetDigest: Sha256Digest;
  availabilityReceiptRef: ExactRef<"source-availability-receipt">;
  proofDigest: Sha256Digest;
}

type MemoryRefinementSourceAvailabilityOutcome =
  | MemoryRefinementUsableSourceProof
  | Readonly<{
      outcome: "revoked" | "purged" | "unknown";
      operationRef: ExactRef<"operation">;
      sourceSetDigest: Sha256Digest;
      sourceAnchorSetDigest: Sha256Digest;
      availabilityReceiptRef: ExactRef<"source-availability-receipt">;
      proofDigest: Sha256Digest;
    }>;

/** Required ITEM-04 owner seam; old snapshot digest alone never authorizes delayed promotion. */
interface MemoryRefinementSourceAvailabilityPort {
  revalidate(input: Readonly<{
    operationRef: ExactRef<"operation">;
    sourceSet: MemoryRefinementSourceSet;
    expectedSourceSetDigest: Sha256Digest;
  }>): Promise<MemoryRefinementSourceAvailabilityOutcome>;
}

type MemoryCandidateAcceptanceAuthorization =
  | {
      kind: "manual";
      pendingResponseReceiptRef: ExactRef<"pending-response-receipt">;
      selectionRef: ExactRef<"memory-promotion-selection">;
      selectionDigest: Sha256Digest;
      sourceAvailabilityReceiptRef: ExactRef<"source-availability-receipt">;
      sourceAvailabilityProofDigest: Sha256Digest;
      planDigest: Sha256Digest;
    }
  | {
      kind: "auto";
      policyReceiptRef: ExactRef<"policy-receipt">;
      secretScanDecisionRef: ExactRef<"secret-scan-decision">;
      authorityBindingDigest: Sha256Digest;
      sourceAvailabilityReceiptRef: ExactRef<"source-availability-receipt">;
      sourceAvailabilityProofDigest: Sha256Digest;
      planDigest: Sha256Digest;
    };

/** Target ITEM-19 amendment; proves staging content can be released or retained safely. */
type MemoryCandidateContentHandoffBinding =
  | Readonly<{
      outcome: "copied_to_memory_storage";
      contentHash: Sha256Digest;
      contentBytes: bigint;
      memoryRef: ExactRef<"memory">;
      memoryContentReceiptRef: ExactRef<"memory-content-write-receipt">;
      releaseDisposition: "release_staging";
      handoffDigest: Sha256Digest;
    }>
  | Readonly<{
      outcome: "resource_ownership_transferred";
      contentHash: Sha256Digest;
      contentBytes: bigint;
      resourceRef: ExactRef<"result-resource">;
      memoryRef: ExactRef<"memory">;
      retentionReceiptRef: ExactRef<"result-resource-retention-receipt">;
      releaseDisposition: "retain_transferred_resource";
      handoffDigest: Sha256Digest;
    }>;

/** Required closed ITEM-19-owned receipt; this Item only consumes and validates it. */
interface MemoryCandidateAcceptanceReceipt {
  ref: ExactRef<"memory-candidate-acceptance-receipt">;
  schemaVersion: 1;
  route: MemoryRefinementCandidateRouteV1;
  candidateRef: ExactRef<"memory-candidate">;
  acceptedCandidateRevision: number;
  memoryRef: ExactRef<"memory">;
  committedMemoryRevision: number;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  planRef: ExactRef<"memory-promotion-plan">;
  planDigest: Sha256Digest;
  rowId: string;
  rowDigest: Sha256Digest;
  dispatchFingerprint: Sha256Digest;
  authorizationDigest: Sha256Digest;
  sourceAvailabilityProofDigest: Sha256Digest;
  sourceAnchorSetDigest: Sha256Digest;
  contentHandoff: MemoryCandidateContentHandoffBinding;
  idempotencyFingerprint: Sha256Digest;
  outcome: "committed" | "replayed";
  receiptDigest: Sha256Digest;
}

interface MemoryCandidateNotDispatchedProof {
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  candidateRef: ExactRef<"memory-candidate">;
  dispatchFingerprint: Sha256Digest;
  proofReceiptRef: ExactRef<"memory-candidate-acceptance-inspection-receipt">;
  inspectionDigest: Sha256Digest;
}

type MemoryCandidatePromotionEligibilityInspection =
  | Readonly<{
      outcome: "eligible";
      candidateRef: ExactRef<"memory-candidate">;
      candidateRevision: number;
      preparedAt: string;
      expiresAt: string;
      checkedAt: string;
      clockReceiptRef: ExactRef<"clock-receipt">;
      inspectionDigest: Sha256Digest;
    }>
  | Readonly<{
      outcome: "expired";
      binding: MemoryPromotionCandidateExpiryBinding;
    }>;

/** Required ITEM-19 mutation owner. The authorization union is a target upstream amendment. */
interface MemoryCandidatePromotionPort {
  inspectEligibility(input: Readonly<{
    candidateRef: ExactRef<"memory-candidate">;
    expectedRevision: number;
    operationRef: ExactRef<"operation">;
    clockReceiptRef: ExactRef<"clock-receipt">;
  }>): Promise<MemoryCandidatePromotionEligibilityInspection>;
  acceptRefinementCandidate(input: Readonly<{
    route: MemoryRefinementCandidateRouteV1;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectRef: ExactRef<"effect">;
    planRef: ExactRef<"memory-promotion-plan">;
    planDigest: Sha256Digest;
    rowId: string;
    rowDigest: Sha256Digest;
    candidateRef: ExactRef<"memory-candidate">;
    expectedRevision: number;
    dispatchFingerprint: Sha256Digest;
    authorization: MemoryCandidateAcceptanceAuthorization;
    safeRetryProof?: MemoryCandidateNotDispatchedProof;
    idempotencyKey: string;
  }>): Promise<MemoryCandidateAcceptanceReceipt>;
  inspectRefinementAcceptance(input: Readonly<{
    route: MemoryRefinementCandidateRouteV1;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    effectRef: ExactRef<"effect">;
    planRef: ExactRef<"memory-promotion-plan">;
    rowId: string;
    candidateRef: ExactRef<"memory-candidate">;
    dispatchFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryCandidateAcceptanceInspection>;
}

type MemoryCandidateAcceptanceInspection =
  | {
      outcome: "found";
      receipt: MemoryCandidateAcceptanceReceipt;
      inspectionDigest: Sha256Digest;
    }
  | {
      outcome: "not_dispatched";
      proof: MemoryCandidateNotDispatchedProof;
      inspectionDigest: Sha256Digest;
    }
  | {
      outcome: "unknown";
      attemptRef: ExactRef<"attempt">;
      effectRef: ExactRef<"effect">;
      dispatchFingerprint: Sha256Digest;
      inspectionReceiptRef: ExactRef<"memory-candidate-acceptance-inspection-receipt">;
      inspectionDigest: Sha256Digest;
    };

/**
 * ITEM-19 uses route + Operation/Attempt/Effect/plan/row/candidate/dispatch/key
 * as the exact inspect identity. After an unknown result, every same-key
 * inspect replays the byte-exact same receipt/digest. The original target and
 * targetDigest therefore remain unchanged; V1 has no unknown-to-unknown
 * reducer command.
 */

/** ITEM-10 owner-backed confirmation; no ITEM-34 consent store. */
interface MemoryRefinementPendingRequestDescriptor {
  expectedPendingRef: ExactRef<"pending">;
  owner: OwnerScope;
  operationRef: ExactRef<"operation">;
  planRef: ExactRef<"memory-promotion-plan">;
  planDigest: Sha256Digest;
  selectionRef: ExactRef<"memory-promotion-selection">;
  selectionDigest: Sha256Digest;
  selectionCreatedAt: string;
  expiresAt: string;
  clockObservedAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  requestFingerprint: Sha256Digest;
  idempotencyKey: string;
  descriptorDigest: Sha256Digest;
}

interface MemoryRefinementPendingConfirmationBinding {
  pendingRef: ExactRef<"pending">;
  bindingDigest: Sha256Digest;
  owner: OwnerScope;
  operationRef: ExactRef<"operation">;
  planRef: ExactRef<"memory-promotion-plan">;
  planDigest: Sha256Digest;
  selectionRef: ExactRef<"memory-promotion-selection">;
  selectionDigest: Sha256Digest;
  expiresAt: string;
  clockReceiptRef: ExactRef<"clock-receipt">;
  clockReadingDigest: Sha256Digest;
  requestFingerprint: Sha256Digest;
  idempotencyKey: string;
  ownerReceiptRef: ExactRef<"pending-binding-receipt">;
  ownerReceiptDigest: Sha256Digest;
}

type MemoryRefinementPendingConfirmationLookup =
  | Readonly<{
      outcome: "found";
      binding: MemoryRefinementPendingConfirmationBinding;
    }>
  | Readonly<{
      outcome: "not_created";
      expectedPendingRef: ExactRef<"pending">;
      requestFingerprint: Sha256Digest;
      idempotencyKey: string;
      lookupReceiptRef: ExactRef<"pending-binding-lookup-receipt">;
      lookupReceiptDigest: Sha256Digest;
    }>;

interface MemoryRefinementConfirmationPort {
  describeRequest(input: Omit<
    MemoryRefinementPendingRequestDescriptor,
    "expectedPendingRef" | "descriptorDigest"
  >): Promise<MemoryRefinementPendingRequestDescriptor>;
  request(input: Readonly<{
    expectedPendingRef: ExactRef<"pending">;
    requestDescriptorDigest: Sha256Digest;
    owner: OwnerScope;
    operationRef: ExactRef<"operation">;
    planRef: ExactRef<"memory-promotion-plan">;
    planDigest: Sha256Digest;
    selectionRef: ExactRef<"memory-promotion-selection">;
    selectionDigest: Sha256Digest;
    selectionCreatedAt: string;
    expiresAt: string;
    clockObservedAt: string;
    clockReceiptRef: ExactRef<"clock-receipt">;
    clockReadingDigest: Sha256Digest;
    requestFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingConfirmationBinding>;
  inspectRequest(input: Readonly<{
    expectedPendingRef: ExactRef<"pending">;
    requestDescriptorDigest: Sha256Digest;
    requestFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<MemoryRefinementPendingConfirmationLookup>;
  resolve(
    ref: ExactRef<"pending-response-receipt">
  ): Promise<Readonly<{
    owner: OwnerScope;
    operationRef: ExactRef<"operation">;
    planDigest: Sha256Digest;
    selectionRef: ExactRef<"memory-promotion-selection">;
    selectionDigest: Sha256Digest;
    decision: "approved" | "rejected" | "expired";
  }>>;
  /** Narrow adapter over ITEM-10 owner's open Pending -> cancelled transition. */
  cancelOpen(input: Readonly<{
    operationRef: ExactRef<"operation">;
    pendingRef: ExactRef<"pending">;
    selectionRef: ExactRef<"memory-promotion-selection">;
    selectionDigest: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    pendingRef: ExactRef<"pending">;
    state: "cancelled";
  }>>;
}

type MemoryRefinementAuthorityIntersection =
  | {
      outcome: "allow_auto";
      policyReceiptRef: ExactRef<"policy-receipt">;
      secretScanDecisionRef: ExactRef<"secret-scan-decision">;
      authorityBindingDigest: Sha256Digest;
    }
  | {
      outcome: "require_manual";
      advisory: "policy_ask" | "scanner_warn" | "both";
      policyReceiptRef: ExactRef<"policy-receipt">;
      secretScanDecisionRef: ExactRef<"secret-scan-decision">;
      authorityBindingDigest: Sha256Digest;
    }
  | {
      outcome: "deny";
      reason:
        | "policy_deny"
        | "hard_floor_deny"
        | "scanner_block"
        | "scanner_unavailable"
        | "receipt_drift";
      authorityBindingDigest: Sha256Digest;
    };

declare function intersectMemoryRefinementAuthority(input: Readonly<{
  policyReceipt: PolicyReceipt;
  secretScanDecision: SecretScanDecisionReceipt;
  expectedTargetFingerprint: Sha256Digest;
}>): MemoryRefinementAuthorityIntersection;
~~~

Generic aggregate transition matrix 是闭集且每次都携三条按extension key排序的proposal。Progress始终present；语义变化时replace current→next，确实不变时也必须显式retain_present，禁止省略。Candidate-preparation只允许：首个<code>record_candidate_draft_intent</code> absent→create rev1；后续intent、policy/scan checking与checked、staged、authorized、preparing、prepared/rejected_staged/rejected_not_staged、finalize均present→replace current+1，logical <code>extensionRevision</code>必须等于next opaque extension revision；其他transition显式retain_present或在尚未创建时retain_absent。Execution只允许：<code>create_execution</code> absent→create rev1；confirmation bind/decision、所有row settle（含pre-dispatch gate、promotion limit、pipeline stop与deadline batch）、dispatch/commit、acceptance reconcile present→replace；pipeline/source/candidate checkpoints在尚未create时retain_absent，create后若row不变则retain_present。Cleanup seed add/remove、confirmation intent reserve与Operation settle根据其实际progress/execution变化选择replace或retain，但不得借retain隐藏semantic change。<code>bind_resolved_source</code>只replace progress，candidate/execution retain其当前presence；无core-only commit、无缺key proposal。Retain_present byte-for-byte保留current envelope；create/replace必须inline next bytes且revision为1/current+1。任一kind/mutation/presence组合不在表内，或proposal key重复/乱序/少于三条，均是contract mismatch且CAS call=0。

ITEM-04 Operation初建仍走其唯一create/replay owner seam，不调用<code>compareAndSetTransition</code>；但create input必须显式携<code>MemoryRefinementInitialOperationExtensionSet</code>。其operation ref/aggregate revision固定1，数组只含progress rev1；candidate-preparation与execution均显式absent。Decoded progress固定<code>phase="source_validation"</code>、<code>sourceBinding.state="requested"</code>并携exact <code>sourceRequestSetDigest</code>，confirmation absent、cleanup seed空、counts全0、targets空。Owner create receipt与返回snapshot必须绑定<code>initialSetDigest</code>。禁止先读取source再返回handle、用request digest冒充sourceSetDigest或用空digest哨兵。

Authorized snapshot/source set完成后，唯一<code>bind_resolved_source</code> transition把progress source binding从requested切到resolved，并同时让ITEM-04 next core绑定<code>resolvedStartFingerprint</code>。Resolved分支必须携原sourceRequestSetDigest、exact sourceSetDigest与resolved fingerprint；只允许一次，随后三个字段immutable。Crash/response loss只inspect/replay该transition。

Snapshot的owner read receipt必须把safe core view与core/extensions一起绑定，故active Attempt/Effect、deadline、lease fence、Operation state与target digests不得另行读取。Current snapshot满足<code>public expectedOperationRevision === operationRef.revision === operationAggregateRevision === coreView.operationRef.revision</code>。所有proposal引用同一snapshotDigest；nextOperationRef id不变且revision=current+1，并等于next aggregate revision、next core operationRef与committed inspection operationRef/revision。Progress replace后的decoded operationRef必须等于nextOperationRef，且<code>progressRevision===progress.ref.revision===nextExtension.extensionRevision</code>。Execution/candidate create或replace同样绑定nextOperationRef且其logical revision等于next extension revision；retain_present完整保留旧bytes，因此decoded Operation id必须相同、revision不得大于current aggregate revision。ITEM-04 owner proposal只绑定orderedExtensionProposalSetDigest，不解析或重算三个ITEM-34 payload。

所有业务row outcome与cleanup lifecycle分两层但不split-brain：唯一aggregate transition先原子写row/core/progress business truth，并在同一next progress extension加入每个outcome的完整<code>cleanupRequiredSeed</code>。Seed绑定bindingDigest、exact proposal或plan-row subject、closed reason、handoffRecovery与独立<code>businessOutcomeDigest</code>；accepted必须含full safe handoff和receipt digest。<code>businessOutcomeDigest</code>只覆盖Operation、closed outcome kind、subject/reason、before/after row或checkpoint semantic digests，以及必要owner receipt/handoff facts；它明确排除cleanup seed/digest、opaque extension bytes/digests、aggregate/extension proposals、proposal-set digest与transition key，因而不存在自引用。CAS loser不得调用coordinator或Effect。CAS winner或restart只从committed aggregate seed调用WO-004 coordinator；known settled后再用<code>settle_cleanup_required</code> transition移除seed，response loss走generic inspect。Crash在record settled→seed remove之间只replay同binding settled record，第二Effect=0。Unknown时record、seed的targetDigest、progress draft_cleanup target与Operation core target四者相同，overall保持reconciliation_required。Promoted row可保持promoted，但seed未settled前Operation/result不得completed或声称lifecycle settled；create_execution形成的duplicate/rejected/conflict/supersession terminal rows也必须同批写seed。<code>rejected_policy</code> seed保留原proposal subject，只加载/replay WO-004既有record，不能改成plan-row subject。

Automatic delivery 只消费上面的 target ITEM-04 typed Operation-command/idempotency seam。顺序固定为immutable owner/shape/signal identity/唯一claimKey校验→<code>reserve</code>/replay；禁止在claim lookup前以current expiry/lease短路。Completed claim无条件byte-exact replay历史started/coalesced/skipped。只有verified <code>start_intent_bound</code>、started、completed 可跨expiry继续原start；单独 <code>routing_bound</code> 仍属于“尚无start truth”，必须采current owner Clock并复验lease/authority expiry。有效时以同一claimKey CAS <code>bindStartIntent</code>，冻结claim identity、Clock/timing、authority admission proof、start request fingerprint、resolved input digest、effective deadline与coalescing identity；CAS winner构造internal command后，WO-003还必须通过ITEM-04 read-only <code>verifyStartIntentBound</code>逐字段确认durable owner row，才可以同一claimKey创建或coalesce Operation。New/reserved/routing_bound在expiry后都只在同claim完成skipped(authority_expired)，Operation/source/provider/candidate=0。Routing读取结果仍以<code>bindRouting</code>固化owner-neutral binding revision/fingerprint + policy exact ref/fingerprint或absent/unbound；claim不得内嵌ITEM-34 row。<code>complete</code>保存closed result union。ITEM-34不拥有claim row、claim ID/fingerprint、delivery repository或第二replay truth。当前 ITEM-04没有这条typed seam；必须由ITEM-04 Operation command owner接受exact type、verify语义、CAS/idempotency/recovery fixture与composition version后，WO-007才可开工。

<code>route="memory_refinement_v1"</code> 是 ITEM-19 candidate prepare 与 acceptance 的强制 discriminator，不是 consent/approval。Preparation input 必须携 policy exact ref/fingerprint、owner-Clock <code>preparedAt/expiresAt/clockReceiptRef</code>、完整 staging binding、Operation/Attempt/Effect 与 pre-persist authority receipts；<code>expiresAt</code> 必须等于 <code>min(preparedAt + policy.candidateTtlMs, staging.expiresAt, sourceAuthorityExpiry)</code>。Receipt 必须 byte-equal 回显这些 frozen facts，且 <code>candidateRevision===candidateRef.revision</code>。ITEM-19 现有 generic consent/manual acceptance API 不得接收 ITEM-34 candidate 或该 route；调用错误入口必须在 mutation/effect 前返回 contract mismatch，Memory write=0。只有 target <code>prepareRefinementCandidate</code>、<code>acceptRefinementCandidate</code> 与 <code>inspectRefinementAcceptance</code> 可以消费该 discriminator，三者仍由 ITEM-19 唯一写 owner 实现，不形成第二 candidate/Memory owner。

<code>exact_only</code> 必须始终可执行 contentHash exact dedupe：hits 只能是 <code>relation="exact"</code>、<code>similarityPermille=1000</code>，capabilityVersion exact 为 <code>exact-v1</code>。<code>semantic_if_available</code> 可合法返回 exact_only 或 semantic_supported；<code>semantic_required</code> 只能返回 semantic_supported 或 explicit unavailable，不能把 unavailable 伪装成 0 hit / 0 score。Receipt 必须绑定 request fingerprint、requested mode、actual capability/version/fingerprint 与 hitSetDigest。Planner 的 new / relation DecisionBasis 都复制 capability 与 receipt binding，以便重放；无 query receipt 的“新 candidate”无效。

ITEM-34 不定义 composite refinement gate interface。ITEM-12 唯一拥有 policy allow / ask / deny 与 hard-floor truth；ITEM-24 唯一拥有 SecretScanner、ruleset、<code>SecretScanDecisionReceipt</code>，以及 memory-draft 所需的 secret / private-path / instruction-injection finding classes。上面的 pure intersection 不发 receipt、不覆盖 owner decision：policy deny / hard deny / scanner block / unavailable / drift 永远 deny，只有 owner ask 或 scanner warn 可进入 manual。两份 receipt 必须在 candidate persistence 前产生；ITEM-19 在最终 acceptance 时复验 exact binding。

每个 row dispatch fence 在创建 Effect 前还必须调用 ITEM-19 owner <code>inspectEligibility</code>，以 exact candidate revision、preparedAt/expiresAt 与 current Clock receipt 裁决。<code>eligible</code> 才能继续 source/policy/receipt revalidation；<code>expired</code> 以 closed <code>settle_candidate_expired</code> command 持久化 expiry binding，Memory calls=0，任何 Pending approval 都不能复活；<code>CLOCK_UNSAFE</code> fail closed。Expiry inspect response loss 按同 exact candidate/Clock replay，不能读取 latest candidate 或用本地 <code>Date.now()</code> 猜测。

ITEM-04 Operation/source ports 与 ITEM-08/25 trigger ports 必须直接引用各 owner 冻结的类型，不在本 Contract 造形似替代。各 owner WO done 后，各 ITEM-34 WO 冻结 exact import symbol、current source revision/hash 与 direct commands。

Source availability revalidation 的 <code>unknown</code> 发生在 <code>begin_dispatch</code> 前且尚无外部Effect时，不属于reconciliation target。Application返回稳定可重试 <code>MEMORY_REFINEMENT_SOURCE_AVAILABILITY_UNKNOWN</code>，row保持planned，aggregate extensions、cleanup seeds与Operation reconciliation targets不变，ITEM-19 accept/Effect=0；same owner/same input可重试。<code>revoked/purged</code>是known fail-closed，batch settle为pre_dispatch_gate_failed并写cleanup seeds。Public <code>reconcile</code>的闭集是四类真实unknown owner action：acceptance_dispatch→ITEM-19 acceptance inspect；draft_cleanup→ITEM-04 release inspect；draft_stage→ITEM-04 inspectStageByRequest；candidate_preparation→ITEM-19 inspectRefinementCandidatePreparation。四类target不得cast，unknown proof必须byte-exact replay且targetDigest不变。

Deadline到达使用唯一batch <code>settle_deadline_exhausted</code> transition，而不伪装user cancel。Command绑定effectiveDeadlineAt、observedAt、owner Clock receipt/digest、ITEM-04 deadline proof与command fingerprint；它只把所有尚未dispatch的planned rows原子写为<code>deadline_exhausted</code>并为每个staged binding写<code>operation_timed_out</code> cleanup seed。Dispatching/acceptance unknown rows只能inspect/reconcile，不能timeout-settle。Plan前candidate checkpoint中已有staging binding的tuple也在同aggregate transition写rejected(operation_timed_out)+seed；仅draft_intent且owner确证未stage的tuple无resource cleanup。Awaiting/preparing confirmation先由ITEM-04锁定timeout truth，再由ITEM-10 owner把open Pending→cancelled；late response promotion=0。Crash/replay只用同transition key/inspection，CAS loser cleanup/Pending/Memory calls=0。

## 7. Canonical bytes 与 digests

全部 SHA-256 使用 ITEM-02 唯一 digest primitive。<code>FRAME(x)=U32BE(byteLength(x)) || x</code>；string 为 UTF-8；number 为无前导零十进制；union 先 frame kind，再按本文字段顺序 frame 每个字段。arrays 先 U32BE count，再逐项 frame canonical bytes。不得使用 locale sort、<code>JSON.stringify</code> property enumeration、clock、random、path、object identity、provider/model 名称。

~~~text
policyFingerprint =
  SHA256(UTF8("prologue-memory-refinement-policy-v1\0")
    || canonicalPolicyWithoutRefAndFingerprint)

rulesetFingerprint =
  SHA256(UTF8("prologue-memory-refinement-ruleset-v1\0")
    || FRAME(decimal(schemaVersion))
    || FRAME(rulesetId)
    || ARRAY(canonicalRuleInPolicyOrder))

triggerPolicyBindingFingerprint =
  SHA256(UTF8("prologue-memory-refinement-trigger-policy-binding-v1\0")
    || FRAME(canonicalOwnerScope)
    || FRAME(trigger)
    || FRAME(canonicalTargetScope)
    || FRAME(decimal(bindingRevision))
    || FRAME(updatedAt)
    || FRAME(state)
    || OPTIONAL(canonicalPolicyExactRefAndFingerprint))

policyMutationCommandFingerprint =
  SHA256(UTF8("prologue-memory-refinement-policy-command-v1\0")
    || FRAME(commandKind)
    || FRAME(canonicalOwnerScope)
    || FRAME(policyId)
    || OPTIONAL(canonicalExpectedPolicyRef)
    || FRAME(canonicalNextPolicyWithoutRefAndFingerprint)
    || FRAME(idempotencyKey))

triggerBindingCommandFingerprint =
  SHA256(UTF8("prologue-memory-refinement-trigger-policy-binding-command-v1\0")
    || FRAME(commandKind)
    || FRAME(canonicalOwnerScope)
    || FRAME(trigger)
    || FRAME(canonicalTargetScope)
    || FRAME(decimal(expectedBindingRevision))
    || FRAME(nextState)
    || OPTIONAL(canonicalNextPolicyExactRefAndFingerprint)
    || FRAME(idempotencyKey))

sourceSetDigest =
  SHA256(UTF8("prologue-memory-refinement-source-set-v1\0")
    || FRAME(canonicalOwnerScope)
    || ARRAY(sortByCanonicalBytes(canonicalAuthorizedSourceSnapshot)))

sourceRequestSetDigest =
  SHA256(UTF8("prologue-memory-refinement-source-request-set-v1\0")
    || FRAME(canonicalOwnerScope)
    || ARRAY(sortByCanonicalBytes(canonicalPublicSourceRequest)))

automaticStartResolvedInputDigest =
  SHA256(UTF8("prologue-memory-refinement-automatic-start-resolved-input-v1\0")
    || FRAME(decimal(schemaVersion))
    || FRAME(canonicalOwnerScope)
    || FRAME(trigger)
    || FRAME(triggerAuthorityIdentityDigest)
    || FRAME(triggerAuthorityExpiresAt)
    || FRAME(canonicalPolicyExactRef)
    || FRAME(policyFingerprint)
    || FRAME(routingFingerprint)
    || ARRAY(sortByCanonicalBytes(canonicalPublicSourceRequest))
    || FRAME(sourceRequestSetDigest)
    || FRAME(canonicalTargetScope)
    || FRAME(decimal(requestedDeadlineMs))
    || FRAME(canonicalClockReceiptRef)
    || FRAME(clockReadingDigest)
    || FRAME(observedAt)
    || FRAME(canonicalAuthorityAdmissionProofRef)
    || FRAME(authorityAdmissionProofDigest)
    || FRAME(effectiveDeadlineAt))

automaticStartIntentDigest =
  SHA256(UTF8("prologue-memory-refinement-automatic-start-intent-v1\0")
    || FRAME(claimId)
    || FRAME(decimal(boundClaimRevision))
    || FRAME(claimRequestFingerprint)
    || FRAME(claimKey)
    || FRAME(automaticStartResolvedInputDigest)
    || FRAME(startRequestFingerprint)
    || FRAME(coalescingIdentity))

sourceAnchorSetDigest =
  SHA256(UTF8("prologue-memory-refinement-source-anchor-set-v1\0")
    || ARRAY(canonicalSourceAnchorInSourceOrdinalOrder))

sourceFingerprint =
  SHA256(UTF8("prologue-memory-refinement-source-fingerprint-v1\0")
    || FRAME(sourceSetDigest)
    || FRAME(sourceAnchorSetDigest))

authorizedUtf8ReadCapabilityFingerprint =
  SHA256(UTF8("prologue-memory-refinement-authorized-utf8-read-v1\0")
    || FRAME(capabilityId)
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalSourceSnapshotReceiptRef)
    || FRAME(canonicalMaterialRef)
    || FRAME(canonicalAccessReceiptRef)
    || FRAME(mediaType)
    || FRAME(contentEncoding)
    || FRAME(decimal(declaredByteLength))
    || FRAME(decimal(maxReadableBytes))
    || FRAME(deadlineAt)
    || FRAME(expiresAt))

ruleFactDigest =
  SHA256(UTF8("prologue-memory-refinement-rule-fact-v1\0")
    || FRAME(decimal(proposalOrdinal))
    || FRAME(ruleId)
    || FRAME(boolean(autoEligible)))

productFunctionTerminalBindingDigest =
  SHA256(UTF8("prologue-memory-refinement-function-terminal-v1\0")
    || FRAME(canonicalFunctionRefAndFingerprint)
    || FRAME(canonicalInputContractRefAndFingerprint)
    || FRAME(canonicalOutputContractRefAndFingerprint)
    || FRAME(canonicalParentRefinementOperationRef)
    || FRAME(canonicalProductFunctionOperationRef)
    || FRAME(canonicalProductFunctionAttemptRef)
    || FRAME(parentLinkageDigest)
    || FRAME(preparedFingerprint)
    || FRAME(validationReceiptDigest)
    || FRAME(resultDigest))

pendingDraftResourceBindingDigest =
  SHA256(UTF8("prologue-memory-refinement-pending-resource-v1\0")
    || FRAME(canonicalResourceRef)
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalStageEffectRef)
    || FRAME(proposalDigest)
    || FRAME(contentDigest)
    || FRAME(decimal(contentBytes))
    || FRAME(visibility)
    || FRAME(storageProtection)
    || FRAME(retentionMode)
    || FRAME(expiresAt)
    || FRAME(canonicalOwnerReceiptRef))

pendingDraftStageRequestFingerprint =
  SHA256(UTF8("prologue-memory-refinement-pending-stage-request-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalStageEffectRef)
    || FRAME(proposalDigest)
    || FRAME(contentDigest)
    || FRAME(decimal(contentBytes))
    || FRAME(latestAllowedExpiry))

pendingDraftStageIdempotencyKey =
  "mrstage_" || LOWER_HEX(pendingDraftStageRequestFingerprint)

stagedDispositionIdentityDigest =
  SHA256(UTF8("prologue-memory-refinement-staged-disposition-identity-v1\0")
    || FRAME(pendingDraftResourceBindingDigest))

stagedDispositionId =
  "mrdisposition_" || LOWER_HEX(stagedDispositionIdentityDigest)

pendingDraftCleanupCommandFingerprint =
  SHA256(UTF8("prologue-memory-refinement-cleanup-command-v1\0")
    || FRAME(stagedDispositionIdentityDigest)
    || FRAME(canonicalCleanupSubject)
    || FRAME(releaseReason)
    || FRAME(canonicalDispositionHandoffRecovery))

pendingDraftCleanupIdempotencyKey =
  "mrcleanup_" || LOWER_HEX(pendingDraftCleanupCommandFingerprint)

pendingDraftReleaseRequestFingerprint =
  SHA256(UTF8("prologue-memory-refinement-pending-release-v1\0")
    || FRAME(pendingDraftCleanupCommandFingerprint)
    || FRAME(reservationProofDigest))

pendingDraftReleaseIdempotencyKey =
  "mrrelease_" || LOWER_HEX(pendingDraftReleaseRequestFingerprint)

candidateDraftIntentDigest =
  SHA256(UTF8("prologue-memory-refinement-candidate-draft-intent-v1\0")
    || FRAME(decimal(proposalOrdinal))
    || FRAME(proposalId)
    || FRAME(proposalDigest)
    || FRAME(contentHash)
    || FRAME(decimal(contentBytes))
    || FRAME(canonicalStageTarget)
    || FRAME(stageRequestFingerprint)
    || FRAME(stageIdempotencyKey))

candidateAuthorizedFactsDigest =
  SHA256(UTF8("prologue-memory-refinement-candidate-authorized-facts-v1\0")
    || FRAME(canonicalPolicyRefAndFingerprint)
    || FRAME(preparedAt)
    || FRAME(expiresAt)
    || FRAME(canonicalClockReceiptRef)
    || FRAME(clockReadingDigest)
    || FRAME(kind)
    || FRAME(canonicalScope)
    || FRAME(canonicalRetention)
    || ARRAY(canonicalSourceAnchors)
    || FRAME(sourceAnchorSetDigest)
    || FRAME(sourceFingerprint)
    || FRAME(decimal(confidencePermille))
    || FRAME(canonicalAutoEligibility)
    || FRAME(canonicalPolicyReceiptRef)
    || FRAME(canonicalSecretScanDecisionRef)
    || FRAME(authorityBindingDigest))

businessOutcomeDigest =
  SHA256(UTF8("prologue-memory-refinement-business-outcome-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(businessOutcomeKind)
    || FRAME(canonicalCleanupSubject)
    || FRAME(releaseReason)
    || FRAME(beforeRowOrCheckpointSemanticDigest)
    || FRAME(afterRowOrCheckpointSemanticDigest)
    || OPTIONAL(ownerOutcomeReceiptDigest)
    || FRAME(canonicalDispositionHandoffRecovery))

cleanupRequiredSeedDigest =
  SHA256(UTF8("prologue-memory-refinement-cleanup-required-seed-v1\0")
    || FRAME(bindingDigest)
    || FRAME(canonicalCleanupSubject)
    || FRAME(releaseReason)
    || FRAME(canonicalDispositionHandoffRecovery)
    || FRAME(businessOutcomeDigest)
    || FRAME(seedState)
    || OPTIONAL(targetDigest))

manualConfirmationCommandFingerprint =
  SHA256(UTF8("prologue-memory-refinement-manual-confirmation-command-v1\0")
    || FRAME(canonicalStableOperationIdentityWithoutRevision)
    || FRAME(canonicalPlanRef)
    || FRAME(planDigest)
    || ARRAY(selectedRowIdAndRowDigestInPlanOrder)
    || FRAME(canonicalSelectionRef)
    || FRAME(selectionDigest)
    || FRAME(selectionCreatedAt)
    || FRAME(canonicalPromotionSelectionBudgetBinding)
    || FRAME(publicIdempotencyKey)
    || FRAME(pendingExpiresAt)
    || FRAME(clockObservedAt)
    || FRAME(canonicalClockReceiptRef)
    || FRAME(clockReadingDigest))

item10RequestFingerprint =
  SHA256(UTF8("prologue-memory-refinement-item10-confirmation-request-v1\0")
    || FRAME(manualConfirmationCommandFingerprint))

item10IdempotencyKey =
  "mrconfirm_" || LOWER_HEX(item10RequestFingerprint)

confirmationIntentDigest =
  SHA256(UTF8("prologue-memory-refinement-confirmation-intent-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalPlanRef)
    || FRAME(planDigest)
    || ARRAY(selectedRowIdAndRowDigestInPlanOrder)
    || FRAME(canonicalSelectionRef)
    || FRAME(selectionDigest)
    || FRAME(selectionCreatedAt)
    || FRAME(canonicalPromotionSelectionBudgetBinding)
    || FRAME(publicIdempotencyKey)
    || FRAME(manualConfirmationCommandFingerprint)
    || FRAME(canonicalExpectedPendingRef)
    || FRAME(pendingRequestDescriptorDigest)
    || FRAME(pendingExpiresAt)
    || FRAME(clockObservedAt)
    || FRAME(canonicalClockReceiptRef)
    || FRAME(clockReadingDigest)
    || FRAME(item10RequestFingerprint)
    || FRAME(item10IdempotencyKey))

extractorOutputDigest =
  SHA256(UTF8("prologue-memory-refinement-extractor-output-v1\0")
    || FRAME(extractorKind)
    || FRAME(canonicalEmbeddedRulesetIdOrFunctionRef)
    || FRAME(rulesetFingerprintOrFunctionFingerprint)
    || OPTIONAL(productFunctionInputAndOutputContractRefsAndFingerprints)
    || OPTIONAL(productFunctionTerminalBinding)
    || ARRAY(canonicalFourFieldProposalDraftInReturnedOrder)
    || OPTIONAL(rulesOnlyCanonicalRuleMatchFacts))

proposalDigest =
  SHA256(UTF8("prologue-memory-refinement-proposal-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalPolicyRefAndFingerprint)
    || FRAME(sourceSetDigest)
    || FRAME(extractorOutputDigest)
    || FRAME(decimal(proposalOrdinal))
    || FRAME(proposedKind)
    || FRAME(contentHash)
    || FRAME(decimal(contentBytes))
    || FRAME(decimal(confidencePermille))
    || ARRAY(decimalSourceOrdinals))

proposalId = "mrproposal_" || LOWER_HEX(proposalDigest)

authorityBindingDigest =
  SHA256(UTF8("prologue-memory-refinement-authority-binding-v1\0")
    || FRAME(canonicalPolicyReceiptRef)
    || FRAME(canonicalSecretScanDecisionRef)
    || FRAME(expectedTargetFingerprint)
    || FRAME(intersectionOutcome))

candidatePreparationFingerprint =
  SHA256(UTF8("prologue-memory-refinement-candidate-prepare-v1\0")
    || FRAME(route)
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalEffectRef)
    || FRAME(proposalId)
    || FRAME(proposalDigest)
    || FRAME(canonicalPolicyRefAndFingerprint)
    || FRAME(preparedAt)
    || FRAME(expiresAt)
    || FRAME(canonicalClockReceiptRef)
    || FRAME(pendingDraftResourceBindingDigest)
    || FRAME(kind)
    || FRAME(canonicalScope)
    || FRAME(canonicalRetention)
    || FRAME(sourceAnchorSetDigest)
    || FRAME(sourceFingerprint)
    || FRAME(decimal(confidencePermille))
    || FRAME(canonicalAutoEligibility)
    || FRAME(canonicalPolicyReceiptRef)
    || FRAME(canonicalSecretScanDecisionRef)
    || FRAME(authorityBindingDigest))

candidatePreparationIdempotencyKey =
  "mrprepare_" || LOWER_HEX(candidatePreparationFingerprint)

candidateRejectionSemanticBasisDigest =
  SHA256(UTF8("prologue-memory-refinement-candidate-rejection-semantic-basis-v1\0")
    || FRAME(proposalId)
    || FRAME(proposalDigest)
    || FRAME(closedTerminalReason)
    || FRAME(stageOutcomeKind)
    || OPTIONAL(canonicalFullPendingDraftResourceBinding)
    || OPTIONAL(canonicalFullAuthoritativeNotStagedInspection)
    || OPTIONAL(canonicalFullCandidateAuthorizedFacts)
    || FRAME(necessaryOwnerProofKind)
    || FRAME(necessaryOwnerProofDigest))

canonicalFullPendingDraftResourceBinding =
  FRAME(decimal(schemaVersion))
    || FRAME(canonicalResourceRef)
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalStageEffectRef)
    || FRAME(proposalDigest)
    || FRAME(contentDigest)
    || FRAME(decimal(contentBytes))
    || FRAME(visibility)
    || FRAME(storageProtection)
    || FRAME(retentionMode)
    || FRAME(expiresAt)
    || FRAME(canonicalOwnerReceiptRef)
    || FRAME(bindingDigest)

canonicalFullAuthoritativeNotStagedInspection =
  FRAME(canonicalOperationRef)
    || FRAME(canonicalAttemptRef)
    || FRAME(canonicalEffectRef)
    || FRAME(proposalDigest)
    || FRAME(stageRequestFingerprint)
    || FRAME(idempotencyKey)
    || FRAME(canonicalInspectionReceiptRef)
    || FRAME(inspectionDigest)
    || FRAME("not_staged")
    || FRAME(notStagedProofDigest)

canonicalFullCandidateAuthorizedFacts =
  FRAME(canonicalPolicyRef)
    || FRAME(policyFingerprint)
    || FRAME(preparedAt)
    || FRAME(expiresAt)
    || FRAME(canonicalClockReceiptRef)
    || FRAME(clockReadingDigest)
    || FRAME(kind)
    || FRAME(canonicalScope)
    || FRAME(canonicalRetention)
    || ARRAY(canonicalSourceAnchorsInOrdinalOrder)
    || FRAME(sourceAnchorSetDigest)
    || FRAME(sourceFingerprint)
    || FRAME(decimal(confidencePermille))
    || FRAME(canonicalAutoEligibility)
    || FRAME(policyRequestFingerprint)
    || FRAME(policyIdempotencyKey)
    || FRAME(canonicalPolicyReceiptRef)
    || FRAME(policyReceiptDigest)
    || FRAME(scanRequestFingerprint)
    || FRAME(scanIdempotencyKey)
    || FRAME(canonicalSecretScanDecisionRef)
    || FRAME(secretScanDecisionDigest)
    || FRAME(authorityBindingDigest)
    || FRAME(factsDigest)

candidateRejectionDigest =
  SHA256(UTF8("prologue-memory-refinement-candidate-rejection-v1\0")
    || FRAME(candidateRejectionSemanticBasisDigest)
    || OPTIONAL(cleanupSeedDigest))

# Presence/order for candidateRejectionSemanticBasisDigest is exact. The staged
# branch writes stageOutcomeKind="staged", full staging binding presence=1,
# authoritative not_staged inspection presence=0, authorized-facts presence 0/1
# according to facts actually obtained, then the mandatory reason-specific owner
# proof kind/digest. The not_staged branch writes stageOutcomeKind="not_staged",
# staging binding presence=0, full authoritative not_staged inspection presence=1,
# authorized-facts presence=0, then its mandatory owner proof kind/digest.
# policy/hard-floor, content scan, prepare failure, cancel and deadline respectively
# require policy_receipt, secret_scan_receipt, candidate_preparation_inspection,
# operation_cancel_proof and operation_deadline_proof. stage failure requires
# pending_stage_receipt when staged and pending_stage_inspection when not_staged.
# Any other presence/kind/reason combination is CONTRACT_MISMATCH before extension
# proposal/CAS. Full values use their Contract canonical field order, never only a
# digest alias or JSON encoding.
#
# candidateRejectionSemanticBasisDigest excludes rejectionDigest,
# cleanupSeedDigest, candidateSetDigest, opaque extension/aggregate digests and
# every proposal-set/transition key. candidateRejectionDigest excludes itself,
# candidateSetDigest, every opaque extension/aggregate digest and proposal/transition key. Likewise
# manualConfirmationCommandFingerprint uses only describe-before stable semantic
# inputs. It excludes itself, confirmationIntentDigest, expectedPendingRef,
# pendingRequestDescriptorDigest, every ITEM-10 owner descriptor/receipt,
# item10RequestFingerprint/key and every aggregate/extension proposal/set/key.
# item10RequestFingerprint and item10IdempotencyKey are derived one-way from the
# finished manual fingerprint before describeRequest. Only confirmationIntentDigest
# then binds expectedPendingRef, descriptor digest and the derived ITEM-10 pair.
# For a rejected checkpoint, businessOutcomeDigest must recompute and use this
# exact candidateRejectionSemanticBasisDigest as after-state semantic digest.
# candidateRejectionDigest must independently recompute the same basis from its
# full rejection inputs before adding optional cleanupSeedDigest. Caller-supplied
# basis aliases are forbidden. The seed can therefore be computed before
# rejectionDigest, and rejectionDigest may bind the finished optional seed without
# an indirect cycle. Any recomputed-basis, business-outcome or rejection-digest
# mismatch fails before extension proposal/CAS and lower calls remain zero.

candidateSetDigest =
  SHA256(UTF8("prologue-memory-refinement-candidate-set-v1\0")
    || ARRAY(canonicalCandidateTerminalTupleInProposalIdOrder))

startRequestFingerprint =
  SHA256(UTF8("prologue-memory-refinement-start-request-v1\0")
    || FRAME(canonicalPolicyExactRef)
    || FRAME(sourceRequestSetDigest)
    || FRAME(triggerKind)
    || OPTIONAL(ownerIssuedTriggerAuthorityIdentityDigest)
    || OPTIONAL(ownerIssuedTriggerAuthorityExpiresAt)
    || FRAME(canonicalTargetScope)
    || FRAME(decimal(deadlineMs)))

resolvedStartFingerprint =
  SHA256(UTF8("prologue-memory-refinement-resolved-start-v1\0")
    || FRAME(startRequestFingerprint)
    || FRAME(policyFingerprint)
    || FRAME(canonicalStartTimingBinding)
    || FRAME(sourceSetDigest))

coalescingIdentity =
  SHA256(UTF8("prologue-memory-refinement-coalescing-v1\0")
    || FRAME(canonicalOwnerScope)
    || FRAME(canonicalPolicyExactRef)
    || FRAME(policyFingerprint)
    || FRAME(sourceRequestSetDigest)
    || FRAME(canonicalTargetScope)
    || FRAME(effectiveDeadlineAt))

rowIdentityDigest =
  SHA256(UTF8("prologue-memory-promotion-row-identity-v1\0")
    || FRAME(rowKind)
    || FRAME(canonicalCandidateRefOrProposalDigest)
    || OPTIONAL(candidateFingerprint))

rowId = "mrrow_" || LOWER_HEX(rowIdentityDigest)

rowDigest =
  SHA256(UTF8("prologue-memory-promotion-row-v1\0")
    || FRAME(rowIdentityDigest)
    || FRAME(rowKind)
    || FRAME(canonicalCandidateRefOrProposalDigest)
    || OPTIONAL(candidateFingerprint)
    || FRAME(pendingDraftResourceBindingDigest)
    || FRAME(decision)
    || FRAME(canonicalDecisionBasis)
    || FRAME(decimal(confidencePermille)))

promotionLimitDispositionDigest =
  SHA256(UTF8("prologue-memory-promotion-limit-disposition-v1\0")
    || FRAME(decimal(maxPromotions))
    || ARRAY(promotionOrderedRowIdAndDigest)
    || ARRAY(allowedRowIdsInPromotionOrder)
    || ARRAY(surplusRowIdsInPromotionOrder))

planDigest =
  SHA256(UTF8("prologue-memory-promotion-plan-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(decimal(planRevision))
    || FRAME(canonicalPolicyRef)
    || FRAME(policyFingerprint)
    || FRAME(sourceSetDigest)
    || FRAME(candidateSetDigest)
    || FRAME(canonicalTargetScope)
    || FRAME(mode)
    || FRAME(failureMode)
    || FRAME(canonicalPromotionLimitDisposition)
    || ARRAY(rowIdentityDigestAndRowDigestInCanonicalOrder))

planId = "mrplan_" || LOWER_HEX(planDigest)

selectionDigest =
  SHA256(UTF8("prologue-memory-promotion-selection-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalPlanRef)
    || FRAME(decimal(planRevision))
    || FRAME(planDigest)
    || ARRAY(selectedRowIdAndRowDigestInPlanOrder)
    || FRAME(canonicalPromotionSelectionBudgetBinding))

promotionSelectionBudgetDigest =
  SHA256(UTF8("prologue-memory-promotion-selection-budget-v1\0")
    || FRAME(canonicalStableOperationIdentityWithoutRevision)
    || FRAME(canonicalPlanRef)
    || FRAME(planDigest)
    || FRAME(decimal(operationAggregateRevision))
    || FRAME(decimal(maxPromotions))
    || FRAME(decimal(alreadyPromoted))
    || FRAME(decimal(remainingPromotions))
    || FRAME(decimal(selectedCount)))

selectionId = "mrselection_" || LOWER_HEX(selectionDigest)

executionId =
  "mrexecution_" || LOWER_HEX(
    SHA256(UTF8("prologue-memory-promotion-execution-id-v1\0")
      || FRAME(canonicalStableOperationIdentityWithoutRevision)
      || FRAME(canonicalStablePlanIdentityWithoutRevision)
      || FRAME(planDigest)))

progressId =
  "mrprogress_" || LOWER_HEX(
    SHA256(UTF8("prologue-memory-refinement-progress-id-v1\0")
      || FRAME(canonicalStableOperationIdentityWithoutRevision)))

executionCommandFingerprint =
  SHA256(UTF8("prologue-memory-promotion-execution-command-v1\0")
    || FRAME(canonicalExecutionRef)
    || FRAME(decimal(expectedExecutionRevision))
    || FRAME(canonicalClosedExecutionCommand))

executionExtensionCanonicalBytes =
  UTF8("prologue-memory-refinement-operation-extension-execution-v1\0")
    || FRAME(decimal(1))
    || FRAME(canonicalExecutionRef)
    || FRAME(canonicalOperationRef)
    || FRAME(canonicalPlanRef)
    || FRAME(decimal(planRevision))
    || FRAME(planDigest)
    || ARRAY(canonicalExecutionRowInPlanOrder)
    || FRAME(decimal(executionRevision))

canonicalExecutionRow =
  FRAME(rowId)
    || FRAME(expectedRowDigest)
    || FRAME(state)
    || OPTIONAL(canonicalActiveAttemptRef)
    || OPTIONAL(canonicalActiveEffectRef)
    || OPTIONAL(dispatchFingerprint)
    || OPTIONAL(canonicalCommitBinding)
    || OPTIONAL(canonicalAcceptanceReconciliationBinding)
    || OPTIONAL(canonicalSafeRetryBinding)
    || OPTIONAL(canonicalSelectionDispositionBinding)
    || OPTIONAL(canonicalCancellationBinding)
    || OPTIONAL(canonicalDeadlineExhaustionBinding)
    || OPTIONAL(canonicalCandidateExpiryBinding)
    || OPTIONAL(canonicalPreDispatchGateFailureBinding)
    || OPTIONAL(canonicalPromotionLimitBinding)
    || OPTIONAL(canonicalPipelineStoppedBinding)

candidatePreparationExtensionCanonicalBytes =
  UTF8("prologue-memory-refinement-operation-extension-candidate-preparation-v1\0")
    || FRAME(decimal(1))
    || FRAME(canonicalOperationRef)
    || FRAME(decimal(extensionRevision))
    || ARRAY(canonicalCandidatePreparationCheckpointInProposalIdOrder)
    || FRAME(canonicalCandidateSetFinalization)

canonicalCandidatePreparationCheckpoint =
  FRAME(checkpointState)
    || FRAME(canonicalCandidateDraftIntent)
    || OPTIONAL(canonicalStagingResourceBinding)
    || OPTIONAL(canonicalPolicyCheckIntent)
    || OPTIONAL(canonicalPolicyCheckBinding)
    || OPTIONAL(canonicalScanCheckIntent)
    || OPTIONAL(canonicalAuthorizedFacts)
    || OPTIONAL(canonicalCandidatePreparationInput)
    || OPTIONAL(canonicalCandidatePreparationReceipt)
    || OPTIONAL(canonicalCandidateRejection)
    || OPTIONAL(canonicalAuthoritativeStageInspection)
    || OPTIONAL(canonicalCandidatePreparationInspection)
    || OPTIONAL(cleanupSeedDigest)

progressExtensionCanonicalBytes =
  UTF8("prologue-memory-refinement-operation-extension-progress-v1\0")
    || FRAME(decimal(1))
    || FRAME(canonicalProgressRef)
    || FRAME(canonicalOperationRef)
    || OPTIONAL(canonicalActiveAttemptRef)
    || FRAME(canonicalPolicyRef)
    || FRAME(canonicalProgressSourceBinding)
    || FRAME(phase)
    || OPTIONAL(canonicalPlanRef)
    || OPTIONAL(canonicalSelectionRef)
    || OPTIONAL(canonicalExecutionRef)
    || OPTIONAL(canonicalPendingRef)
    || FRAME(canonicalCounts)
    || ARRAY(canonicalReconciliationTargetInTargetDigestOrder)
    || FRAME(decimal(progressRevision))
    || OPTIONAL(canonicalConfirmationState)
    || ARRAY(canonicalCleanupRequiredSeedInSeedDigestOrder)

operationExtensionPayloadDigest = SHA256(rawCanonicalExtensionBytes)

initialOperationExtensionSetDigest =
  SHA256(UTF8("prologue-memory-refinement-initial-extension-set-v1\0")
    || FRAME(canonicalOperationRefRevision1)
    || ARRAY(singleProgressExtensionEnvelope)
    || ARRAY(canonicalAbsentCandidateAndExecutionKeys))

aggregateTransitionCommandDigest =
  SHA256(UTF8("prologue-memory-refinement-aggregate-transition-command-v1\0")
    || FRAME(transitionKind)
    || FRAME(canonicalClosedTransitionCommand))

operationExtensionTransitionProposalDigest =
  SHA256(UTF8("prologue-memory-refinement-operation-extension-transition-proposal-v1\0")
    || FRAME(canonicalCurrentOperationRef)
    || FRAME(decimal(expectedOperationAggregateRevision))
    || FRAME(transitionKind)
    || FRAME(commandDigest)
    || FRAME(extensionKey)
    || FRAME(canonicalOperationExtensionMutation))

orderedExtensionProposalSetDigest =
  SHA256(UTF8("prologue-memory-refinement-ordered-extension-proposal-set-v1\0")
    || ARRAY(operationExtensionTransitionProposalDigestInCanonicalKeyOrder))

aggregateTransitionProposalSetDigest =
  SHA256(UTF8("prologue-memory-refinement-aggregate-transition-proposal-set-v1\0")
    || FRAME(transitionKind)
    || FRAME(commandDigest)
    || FRAME(orderedExtensionProposalSetDigest)
    || FRAME(item04OperationTransitionProposalDigest))

aggregateTransitionKey =
  "mrtransition_" || LOWER_HEX(aggregateTransitionProposalSetDigest)

dispatchFingerprint =
  SHA256(UTF8("prologue-memory-promotion-dispatch-v1\0")
    || FRAME(planDigest)
    || FRAME(rowDigest)
    || FRAME(canonicalCandidateRef)
    || FRAME(decimal(candidateRef.revision)))

candidateAcceptanceIdempotencyKey =
  "mraccept_" || LOWER_HEX(
    SHA256(UTF8("prologue-memory-refinement-acceptance-key-v1\0")
      || FRAME(planDigest)
      || FRAME(rowDigest)
      || FRAME(dispatchFingerprint)))

reconciliationTargetDigest =
  SHA256(UTF8("prologue-memory-refinement-reconciliation-target-v1\0")
    || FRAME(targetKind)
    || FRAME(canonicalTargetFieldsWithoutTargetDigest))

eventDigest =
  SHA256(UTF8("prologue-memory-refinement-event-v1\0")
    || FRAME(eventType)
    || FRAME(canonicalEventFieldsWithoutEventDigest))

resultDigest =
  SHA256(UTF8("prologue-memory-refinement-result-v1\0")
    || FRAME(canonicalOperationRef)
    || FRAME(outcome)
    || OPTIONAL(terminalReason)
    || OPTIONAL(canonicalPlanRef)
    || OPTIONAL(canonicalSelectionRef)
    || FRAME(canonicalCounts)
    || ARRAY(reconciliationTargetDigestInCanonicalOrder))
~~~

<code>rawCanonicalExtensionBytes</code> 是 ITEM-34 closed codec 对完整 logical projection 的唯一 canonical bytes，不是 JSON stringify 或 repository row bytes。Execution、candidate-preparation、progress 使用上面三个不同 literal UTF-8 domain prefix；所有 ref、revision、union kind、state-specific presence 与 bounded arrays 都按本节 FRAME / OPTIONAL / ARRAY 编码。Encoder 必须返回 exact extension key与上式digest；decoder必须先验证lowercase-even hex、raw-byte bounds、digest、extension key，再closed-parse semantic value。Repository、ITEM-04 reducer、composition与consumer不得重编码、外部dereference或内联第二套preimage。

每次transition的三条<code>operationExtensionTransitionProposalDigest</code>必须覆盖同一current Operation/aggregate revision、transition kind、command digest、extension key与完整mutation。三条proposal按candidate-preparation→execution→progress key顺序计算<code>orderedExtensionProposalSetDigest</code>；ITEM-04 owner proposal只绑定该set digest，aggregate proposal set再绑定owner proposal digest。Create只允许revision 1；replace必须current preimage exact且next=current+1；retain_present必须byte-for-byte保留current envelope；retain_absent禁止next bytes。任何foreign operation/proposal、stale preimage、next+2、key重复/乱序、payload digest/bytes mismatch或owner proposal未绑定ordered set digest，在physical write前返回contract mismatch且aggregate revision不变。

上述 canonical tuple 进一步冻结如下，不能由实现自行补字段或改排序：

- <code>canonicalCandidateTerminalTuple</code>先编码proposalId/proposalDigest与terminal kind。<code>prepared</code>分支随后编码exact preparation receipt tuple。<code>rejected_staged</code>随后编码full pending-draft binding、authorized-facts presence+optional full facts、reason、mandatory owner-proof kind/digest、recomputed candidateRejectionSemanticBasisDigest、rejectionDigest与cleanupSeedDigest。<code>rejected_not_staged</code>随后编码完整authoritative not_staged inspection、reason、mandatory owner-proof kind/digest、recomputed semantic basis与rejectionDigest，并强制binding/authorized/preparation/cleanup seed presence均为0。两个rejection分支都必须从full tuple重算basis、businessOutcome与rejection digest相等后才可进入candidateSetDigest。统一数组按proposalId canonical UTF-8 bytes升序；duplicate proposalId或同ID不同digest是contract mismatch；
- <code>canonicalCandidateDraftIntent</code>依次编码ordinal、proposalId/digest、contentHash/bytes、stage target中的Operation/Attempt/stage Effect/latestAllowedExpiry、stage request fingerprint/key与intentDigest，足以作为<code>inspectStageByRequest</code>的完整request identity且不含body。Checkpoint固定11个optional位置：staging binding、policy intent、policy binding、scan intent、authorized facts、preparation input、preparation receipt、rejection、authoritative stage inspection、candidate-preparation inspection、cleanupSeedDigest；再加mandatory state与intent，共13个位置。缺失optional写presence=0。checking_policy/policy_checked/checking_scan逐一要求对应owner request truth；任何policy/scan call必须在其intent CAS winner后。preparing要求full input；prepared要求receipt；rejected_staged要求binding、reason与cleanupSeedDigest且authorization facts仅按真实已取得状态presence；rejected_not_staged要求owner authoritative not_staged proof且禁止binding/cleanup seed。最多64条、proposalId UTF-8升序；extensionRevision必须等于opaque envelope revision并在codec中编码；finalization按<code>open</code>或<code>finalized+candidateSetDigest+finalizedAt</code>编码，finalized后不可增删tuple；
- <code>canonicalProgressSourceBinding</code>先frame state：requested只跟sourceRequestSetDigest；resolved再按sourceRequestSetDigest、sourceSetDigest、resolvedStartFingerprint。Counts严格按extracted、prepared、planned、promoted、skippedDuplicate、rejectedPolicy、notSelected、cancelled、deadlineExhausted、candidateExpired、preDispatchGateFailed、promotionLimitReached、pipelineStopped、conflictManual、supersessionProposed、reconciliationRequired编码；
- confirmation固定编码preparing(intent)或awaiting(intent、完整owner-issued pending binding tuple)。Intent严格按公式字段顺序，pendingExpiresAt/Clock receipt/digest/ITEM-10 fingerprint/key均是冻结bytes，restart不得重采Clock；awaiting binding逐项编码pendingRef/bindingDigest、owner、Operation/Plan/Selection exact refs+digests、expiresAt/Clock、request fingerprint/key与owner receipt/digest。Cleanup seeds按raw seedDigest升序，tuple严格为bindingDigest、subject、reason、handoffRecovery、businessOutcomeDigest、state、optional targetDigest；
- <code>canonicalExecutionRow</code>中的十三个optional位置顺序固定为Attempt、Effect、dispatch fingerprint、commit、acceptance target、safe retry、selection disposition、cancellation、deadline exhaustion、candidate expiry、pre-dispatch gate failure、promotion limit、pipeline stopped；每个state只允许本文对应presence，其余为0。Rows沿Plan order。ITEM-34 logical execution/progress bytes没有updatedAt；public timestamp只能由ITEM-04 owner core/transition receipt投影，same-key proposal replay必须返回同一owner timestamp，ITEM-34 transition digest/key不得采Clock或Date；
- Plan row 按 <code>rowIdentityDigest</code> raw digest bytes 升序；同 identity 不同 rowDigest 拒绝，不以 <code>rowDigest</code> 反向生成 rowId；
- cleanup subject 的 proposal 分支依次 frame proposalId/proposalDigest，plan-row 分支依次 frame plan exact ref/rowId/rowDigest；release reason 与 subject 在 replay/inspect 中必须 byte-equal；
- staged-disposition identity只frame pending resource binding digest。Prepared record除ref/revision外仅保存bindingDigest、唯一subject/reason与handoffRecovery，绝不保存cleanup command fingerprint或Effect；command fingerprint由这些字段按identity、subject、reason、handoffRecovery确定性派生。只有prepared CAS winner可把identity+derived command fingerprint+完整recovered staging binding交给ITEM-04 reserve/replay Effect；owner只返回pure reservation proof。ITEM-34验证proof、以proof digest派生release fingerprint并包装effectBinding后，才CAS <code>prepared→effect_bound</code>；其后只允许effect_bound→settled/reconciliation_required与reconciliation_required→settled；
- reconciliation target 依次编码 union kind 与该分支除 <code>targetDigest</code> 外的全部 closed fields；event/result 中 targets 再按 target raw digest bytes 升序且拒绝 duplicate。

<code>ruleset.fingerprint===rulesetFingerprint</code>、<code>policy.fingerprint===policyFingerprint</code>、<code>binding.bindingFingerprint===triggerPolicyBindingFingerprint</code>、read capability / rule fact / ProductFunction terminal binding / pending resource binding / proposal / preparation / row / plan / selection / event / result 的同名字段也必须分别等于上面的唯一公式。<code>MemoryRefinementCandidatePreparationInputV1.preparationFingerprint===candidatePreparationFingerprint</code>，ITEM-19 receipt 必须回显相同值；不能以 owner receiptDigest 替换 ITEM-34 preimage。

所有 ITEM-34 派生 ID/key 都有唯一关系：<code>proposalId === "mrproposal_" + lowerHex(proposalDigest)</code>、<code>rowId === "mrrow_" + lowerHex(rowIdentityDigest)</code>、<code>stagedDisposition.ref.id === "mrdisposition_" + lowerHex(stagedDispositionIdentityDigest)</code>、<code>planRef.id === planId</code>、<code>selectionRef.id === selectionId</code>、<code>execution.ref.id === executionId</code>、<code>progress.ref.id === progressId</code>；pending stage/cleanup、candidate prepare/accept 的 internal idempotency key 也必须分别等于上面的前缀+完整 semantic digest。ID/key 必须使用完整 64 hex，不截断。<code>recordRevision===stagedDisposition.ref.revision</code>；prepared fields重算出的command fingerprint必须等于<code>effectBinding.reservationProof.cleanupCommandFingerprint</code>；release request fingerprint只在effect_bound后由command fingerprint+ITEM-04 <code>reservationProofDigest</code>派生。<code>policyId</code>、public idempotency key 与 TriggerPolicyBinding composite key 是 App/config identity，不是 digest-derived ID；它们只按各自 closed command/ref relation 校验。任一 derived-ID/key、ref revision 或 paired digest mismatch 在 repository/Effect 前返回 contract mismatch，lower calls=0。

在 <code>extractorOutputDigest</code> 中，rules 的 ProductFunction Contract / terminal-binding presence bytes 必须为 0，rules-facts presence 必须为 1 且与 proposal ordinal 1:1；product_function 的 input/output Contract 与 terminal-binding presence 必须为 1，而 rules-facts presence 必须为 0。Terminal bindingDigest 绑定 ITEM-05 current result facts，不是伪造的新 receipt ref。Proposal order 是 adapter 的 signed observable order，不重排。confidencePermille 进入 digest / preview 但绝不授予 auto authority。policy ref/revision、source exact revision、candidate ref/revision 与 plan digest 均是 preimage；response replay 不得用 latest 替代。

<code>startRequestFingerprint</code> 的 trigger union 是 closed encoding：public <code>explicit</code> 写入 triggerKind，authority identity/expiry 两个 presence byte 都为 0；三个 automatic trigger 写入各自 triggerKind，两个 presence byte 都为 1，内容只能是 owner-issued signal/claim identity digest 与其 expiry。Explicit 携 authority、automatic 缺/多/foreign authority 都在 ITEM-04 request/Operation 前拒绝。Signal identity/expiry进入 request fingerprint与 ITEM-04 automatic-delivery claim以保证 redelivery replay；它们不进入 <code>coalescingIdentity</code>。只有 owner、exact policy ref/fingerprint、source-request set、targetScope 与 <code>effectiveDeadlineAt</code> 全部相同的 active Operation 才可 coalesce；不同 deadline 不得合并。

<code>MemoryRefinementAutomaticStartIntent.sources</code> 必须是 <code>canonicalPublicSourceRequest</code> raw bytes 升序的detached frozen copy，且用其与owner重算出的<code>sourceRequestSetDigest</code>必须相等。<code>resolvedInputDigest</code>必须等于<code>automaticStartResolvedInputDigest</code>，<code>intentDigest</code>必须等于包含claimId、boundClaimRevision、claimRequestFingerprint与claimKey的<code>automaticStartIntentDigest</code>；<code>startRequestFingerprint</code>与<code>coalescingIdentity</code>也必须从同一full intent fields按上式独立重算。<code>boundClaimRevision</code>必须等于<code>bindStartIntent.expectedClaimRevision + 1</code>，且intent/command/owner claim中的claimId、revision、request fingerprint、claimKey与full intent必须逐字段相等。

<code>claimKey</code>只有一个字节串：它来自上游signal/claim owner冻结的stable delivery idempotency projection，不能由ITEM-34用Clock、random、latest state或raw payload临时生成；exact owner source field/mapping必须在WO-007 ready前替换conditional seam。它同时是<code>reserve.idempotencyKey</code>、<code>bindStartIntent.idempotencyKey</code>、durable claim的<code>claimKey</code>、intent/command claim identity中的<code>claimKey</code>，以及WO-003 ITEM-04 Operation request-ledger lookup/create的<code>idempotencyKey</code>。各Port可以在自己的command namespace中保存该key，但不得派生、加后缀或换成第二key。Reserve、bindStartIntent或Operation response loss都只以同一个key和对应exact fingerprint replay。

WO-003不得把<code>MemoryRefinementAutomaticStartCommand</code>视为authority。Public <code>start</code>只接受explicit command并始终返回<code>OperationHandle</code>；internal WO-007只能调用<code>dispatchAutomaticStart</code>。Closed shape验证后，该dispatcher必须首先调用ITEM-04 <code>verifyStartIntentBound</code>；该只读Port从durable delivery claim逐字段比较claim identity、claimKey、startIntentDigest与full startIntent。Verified且所有digest/preimage通过后，dispatcher访问Operation request ledger并返回exact <code>{ outcome:"operation_handle", handle }</code>。<code>claim_not_found</code>/<code>claim_preimage_mismatch</code>（包括foreign/stale/changed input）稳定失败，delivery inspect call count=0。只有verify的<code>claim_state_advanced</code>映射为exact <code>{ outcome:"claim_state_advanced" }</code>；该结果没有claim identity、authority、handle、error或任意extra field，也不调用delivery inspect。WO-007收到它后只能从原command读取claimId+requestFingerprint调用delivery <code>inspect</code>；结果必须是逐字段匹配startIntentDigest/startRequestFingerprint/Operation identity的started，或逐字段匹配Operation identity/startRequestFingerprint且outcome为started/coalesced的completed，才可原样replay。Reserved/routing_bound/start_intent_bound、completed skipped、foreign/changed inspect result全部稳定失败。Verify transport/response loss只以same exact input重试；重试得到advanced才返回advanced result，不能把unknown当success。所有failure分支Operation/policy/Clock/routing=0。

## 8. Control order 与 error precedence

Automatic adapter 在进入 Start 前的顺序固定：closed owner/signal shape/identity/claim key → canonical source-request projection → 以唯一claimKey调用ITEM-04 automatic Operation-delivery <code>reserve</code>/replay。Completed先原样replay；started继续同一Operation。New/reserved/routing_bound尚无start truth，必须读取current Clock并检查lease/expiry；过期就在同claim完成skipped(authority_expired)。有效的routing_bound先以同一claimKey做<code>bindStartIntent</code> CAS，冻结claim id/next revision/request fingerprint以及全部admission/start bytes。只有<code>start_intent_bound</code> winner或same-intent replay可构造<code>MemoryRefinementAutomaticStartCommand</code>并调用WO-003 <code>dispatchAutomaticStart</code>。Dispatcher返回operation_handle时才bindStarted/complete；返回claim_state_advanced时WO-007才从原command取identity做inspect。Not_found/preimage mismatch稳定失败且inspect=0；transport loss先same-input dispatcher/verify retry，重试advanced才inspect。不得读取Clock、routing/current binding或authority expiry，也不得创建ITEM-34 delivery row或猜结果。

Start 的 pre-handle fail-fast 顺序固定：

1. API边界先分流：public <code>start</code>只接受<code>trigger="explicit"</code>且authority presence=0并只返回handle；internal <code>dispatchAutomaticStart</code>只接受<code>kind="automatic_start_intent"</code>并返回closed dispatch result，public facade不得导出或转发后者；
2. 两条路径都验证closed shape / bounds / UTF-8 / duplicate / digest syntax、Runtime capability与owner identity。Explicit canonicalize source requests并计算<code>sourceRequestSetDigest/startRequestFingerprint</code>。Automatic先以command exact tuple调用ITEM-04 <code>verifyStartIntentBound</code>；在owner verified value返回前Operation/policy/Clock/routing calls=0；
3. Automatic逐字段比较owner verified value、command与full intent，并重算source-request、resolved-input、start-request、intent与coalescing digests，校验claim identity/next revision/request fingerprint及唯一claimKey。not_found/preimage mismatch/foreign/stale/changed稳定失败且inspect=0；advanced由dispatcher返回无payload marker，inspect仍只归WO-007；transport loss先verify retry。只有verified分支以automatic claimKey与startRequestFingerprint查ITEM-04 Operation request ledger并返回operation_handle；explicit仍用public key。Same fingerprint直接replay original OperationHandle / terminal，不读current policy/source/Clock/routing；different fingerprint conflict；
4. 首次 ledger miss：explicit做exact policy lookup、revision、<code>mode!="off"</code>、scope/deadline ceilings，采一次owner Clock并校验receipt，再计算timing与coalescing identity；automatic只读取intent指定的exact policy revision以校验definition fingerprint/ceiling，不做latest-policy选择、routing lookup或新admission decision，并直接使用intent中已验证的Clock receipt、timing、effective deadline与coalescing identity；
5. Automatic不读取current Clock、不以current authority expiry拒绝、不重算新deadline/coalescing；合法<code>start_intent_bound</code>即使在redelivery时已过expiry也继续同一个start。Explicit仍且只在首次ledger miss读取一次Clock；
6. ITEM-04 原子绑定request fingerprint/coalescing identity/timing、创建Operation + initial Attempt，并立即产生<code>OperationHandle</code>。Public <code>start</code>直接返回handle且不等待snapshot/materialize/extractor；internal dispatcher将同一handle包装为closed operation_handle result。Automatic adapter仅在该result后<code>bindStarted/complete</code>同一ITEM-04 delivery claim。

Handle 返回后的 Operation stage 顺序固定：

7. ITEM-04 authorized source snapshot、availability、EventCursor / bigint bounds、media/encoding、digest 与 reliable prefix；计算并持久化 <code>resolvedStartFingerprint</code>，不得改写 request fingerprint/coalescing identity/timing；
8. 读取同一ITEM-04 Operation aggregate snapshot；ITEM-34验证并decode canonical-key ordered progress/candidate-preparation/execution opaque extensions、PlanSpec / SelectionSpec与exact current aggregate/extension revisions+digests，禁止外部projection dereference；
9. ITEM-04 owner-issued bounded UTF-8 read capability与stream validation；zero-byte在issuance稳定拒绝；partial stream丢弃后先inspect、usable才按same capability从ordinal 0完整重放。Extractor形成proposal后，逐proposal先用generic aggregate CAS写body-free draft_intent；winner才stage pending resource，response loss只用 <code>inspectStageByRequest</code> 的found/not_staged/unknown owner proof推进 staged、stable fail或 <code>draft_stage</code> target。Staged后依次CAS <code>checking_policy</code>（冻结ITEM-12 request fp/key）→winner调用/replay policy→CAS policy_checked→CAS checking_scan（冻结ITEM-24 request fp/key）→winner调用/replay scan→CAS authorized/rejected；禁止owner call在intent CAS之前。只有preparing CAS winner才调用ITEM-19 prepare，response loss按checkpoint key <code>inspectRefinementCandidatePreparation</code>；unknown形成 <code>candidate_preparation</code> target；
10. 所有checkpoint到prepared/rejected terminal后，generic transition一次性冻结candidateSetDigest；PlanSpec只消费该finalized extension snapshot。Manual path在SelectionSpec/Pending任何write前先CAS reserve confirmation intent，再由winnercreate/replay SelectionSpec和ITEM-10 Pending，最后第二CAS bind pending；
11. ITEM-19 candidate expiry + current Clock proof、ITEM-04 source availability、current policy head 与 ITEM-19 final authorization revalidation；source revoked/purged或policy stale/off时，以batch <code>settle_pre_dispatch_gate_failed</code>在一次aggregate CAS终结所有受影响planned rows并写cleanup seeds；dispatching只inspect/reconcile；
12. 按PlanSpec canonical promotion order执行maxPromotions（0合法）；surplus以 <code>settle_promotion_limit_reached</code> terminal且Effect=0，manual selection不得超过remaining budget。failureMode=stop时首个known row failure之后，以batch <code>settle_pipeline_stopped</code>终结其余planned rows；continue才继续。随后才是lease / single-flight 与 closed execution command；
13. external effect dispatch；acceptance receipt / inspect proof validation；所有业务row/checkpoint outcome先由ITEM-34生成ordered三extension proposals、ITEM-04生成绑定set digest的完整next-core proposal，并以一个Operation aggregate revision single CAS锁定business truth+cleanup seed；CAS winner/restart才调用WO-004 cleanup coordinator。Unknown acceptance或resource cleanup写入对应closed reconciliation target。

一个输入同时触发多个问题时只返回优先级最高者，且低优先级 Port call count=0。Step 1～5 失败时 Operation=0；step 6 后的 source / pipeline 失败提交为该 Operation 的 terminal/reconciliation truth，通过 handle 观察，不能把长 I/O error 同步抛回已经返回的 <code>start</code>。

稳定 ITEM-34 error：

| Code | retry | recovery | 触发 |
|---|---|---|---|
| <code>MEMORY_REFINEMENT_INPUT_INVALID</code> | never | none | closed shape/bounds/preimage 非法 |
| <code>MEMORY_REFINEMENT_POLICY_NOT_FOUND</code> | never | none | same-owner exact policy 不存在 |
| <code>MEMORY_REFINEMENT_POLICY_DISABLED</code> | after_capability_change | none | <code>mode="off"</code> 或 trigger 不允许；policy 没有第二 enabled truth |
| <code>MEMORY_REFINEMENT_POLICY_STALE</code> | after_capability_change | resume | dispatch前current policy head不再等于Operation冻结的exact ref/fingerprint；planned rows走pre-dispatch gate terminal，已dispatch只inspect |
| <code>MEMORY_REFINEMENT_SOURCE_DENIED</code> | never | reauth | owner/scope/permission 拒绝；跨 owner 与 not-found 等价安全投影 |
| <code>MEMORY_REFINEMENT_SOURCE_EMPTY</code> | never | none | owner声明exact zero bytes；stream/extractor/candidate均不调用 |
| <code>MEMORY_REFINEMENT_SOURCE_UNAVAILABLE</code> | same_input | retry | source 未到 reliable prefix、capability expired/revoked或resource暂不可读 |
| <code>MEMORY_REFINEMENT_SOURCE_AVAILABILITY_UNKNOWN</code> | same_input | retry | dispatch前owner availability inspect未知；row/aggregate/target不变，Effect=0 |
| <code>MEMORY_REFINEMENT_SOURCE_DRIFT</code> | never | resume | exact revision/digest 漂移；创建新 Operation |
| <code>MEMORY_REFINEMENT_BUDGET_EXCEEDED</code> | never | none | source/candidate/deadline/plan ceiling 超限 |
| <code>MEMORY_REFINEMENT_DEADLINE_EXHAUSTED</code> | never | none | owner Clock/deadline proof确认超时；未dispatch rows批量terminal并清理，dispatching只reconcile |
| <code>MEMORY_REFINEMENT_EXTRACT_FAILED</code> | never | resume | typed extractor terminal 失败；新 Operation 才可重跑 |
| <code>MEMORY_REFINEMENT_CANDIDATE_FAILED</code> | same_input | retry | ITEM-19 prepare 的 known retry-safe 失败 |
| <code>MEMORY_REFINEMENT_QUERY_FAILED</code> | same_input | retry | ITEM-19 bounded query 失败 |
| <code>MEMORY_REFINEMENT_CONFIRMATION_REQUIRED</code> | never | resume | manual plan 尚无 approved receipt |
| <code>MEMORY_REFINEMENT_SELECTION_INVALID</code> | never | resume | rowId / rowDigest subset、plan revision / digest 或 SelectionSpec binding 错 |
| <code>MEMORY_REFINEMENT_CONFIRMATION_INVALID</code> | never | reauth | owner / operation / plan / selection binding 错；boolean receipt 不产生 refs |
| <code>MEMORY_REFINEMENT_AUTHORITY_DENIED</code> | never | none | policy deny / hard deny / scanner block / unavailable / receipt drift；永不降级 manual |
| <code>MEMORY_REFINEMENT_PROMOTION_FAILED</code> | same_input | retry | dispatch 前/known-not-applied 失败 |
| <code>MEMORY_REFINEMENT_RECONCILIATION_REQUIRED</code> | never | reconcile | dispatch 后 receipt unknown 或 binding 不完整 |
| <code>MEMORY_REFINEMENT_CONTRACT_MISMATCH</code> | never | none | owner Port 返回 closed Contract 外值 |

全局 <code>RUNTIME_CAPABILITY_UNAVAILABLE</code>、<code>REVISION_CONFLICT</code>、<code>IDEMPOTENCY_CONFLICT</code>、<code>LEASE_HELD</code>、<code>LEASE_LOST</code>、<code>STORAGE_UNAVAILABLE</code>、<code>STORAGE_CORRUPT</code>、<code>CLOCK_UNSAFE</code> 保持 owner code，不包成相似 ITEM-34 error。错误 message exact 等于 code；safe context 只含安全 ref/revision/causeRef，不含正文、owner raw ID、路径、prompt 或 stack。

## 9. Promotion、取消、并发与 crash recovery

### 9.1 Manual

PlanSpec freeze → App提交exact subset。Subset遵守canonical promotion order且不超过snapshot remaining budget。任何SelectionSpec/Pending side effect前，ITEM-34先冻结SelectionSpec identity/createdAt、budget、pending expiry与Clock truth，仅以这些describe前stable fields计算manualConfirmationCommandFingerprint，并从它单向派生ITEM-10 request fp/key；随后才用derived pair调用ITEM-10 pure describeRequest取得expectedPendingRef/descriptor。Generic reserve_confirmation_intent CAS再冻结manual fingerprint、derived pair与descriptor；winner才create/replay SelectionSpec并request/inspect Pending。第二bind transition逐项验证owner binding并同批settle selection外rows。Descriptor/owner receipt/ITEM-10 pair不得反向影响manual fingerprint；restart不重采Clock或延长expiry。Cancel/timeout只在aggregate terminal后inspectRequest，found才cancelOpen。

每个 Operation / PlanSpec 最多一个 confirmation intent、SelectionSpec 与 Pending。same key+same subset的loser reload intent并resume/replay；same key+different subset返回idempotency conflict；different key/subset返回selection conflict，SelectionSpec/Pending calls=0。Crash窗口reserve→SelectionSpec→Pending→bind均由同intent的deterministic refs/keys恢复。Cancel或deadline可在线性化的<code>confirmation_preparing</code>或<code>awaiting_confirmation</code>状态发生：先以generic aggregate transition锁定ITEM-04 cancel/timeout truth与planned-row terminal+cleanup seeds，再由ITEM-10 owner执行open Pending→cancelled（preparing尚无Pending则不调用）；late response promotion=0。PlanSpec/SelectionSpec/cancelled Pending truth保留，不伪造rejected/expired receipt或删除Pending；已dispatch rows只inspect/reconcile。该终止/恢复动作不受policy-head drift阻止。

Pending <code>expiresAt</code> 由 owner Clock 签发，且必须小于等于 selected rows 中最早 candidate expiresAt、所有 selected rows 对应 pending-draft resource expiresAt、Operation deadline 与所有 source authority expiry 的最小值；exact 边界有效，+1 无效且 ITEM-10 call=0。Pending request 携同一 owner Clock receipt 与 idempotency key；response loss 只按 exact selection/expiresAt/key replay。Pending expired receipt 只经 confirmation-expired disposition settle <code>not_selected</code>；不得复活 candidate、延长 resource retention 或创建第二 Pending。<code>CLOCK_UNSAFE</code> fail closed。

### 9.2 Auto

没有 composite gate Port。Extractor draft 完整解析后、任何 ITEM-19 candidate persistence 前，application 从 frozen policy 与 ITEM-04 snapshots 派生 memory-candidate-draft target，直接调用 ITEM-12 owner policy evaluator 与 ITEM-24 owner SecretScanner，再以纯函数求交两份 immutable receipt：all allow → 可进入 auto；policy ask 或 scanner warn → 只能进入 SelectionSpec / Pending manual；policy deny / hard deny / scanner block / unavailable / receipt drift → candidate write=0 且永不转 manual。ITEM-24 当前 receipt target 仅面向既有 write target；ready 前必须由 ITEM-12 / 24 owners 接受 memory-draft target 与 secret / private-path / instruction-injection class binding，否则本路径保持 blocked。ITEM-19 在最终 acceptance 前再次验证原 exact receipts。

### 9.3 FIFO row transaction

1. ITEM-19 以 exact candidate revision + current Clock receipt inspect eligibility；expired用 closed command settle <code>candidate_expired</code>且 Memory=0；
2. ITEM-04 revalidate source availability、ITEM-34 revalidate current policy head、ITEM-19 revalidate owner receipts；
3. ITEM-34对decoded execution projection应用closed <code>begin_dispatch</code> command并产next opaque extension；ITEM-04在同一Operation aggregate revision CAS中完成<code>planned → dispatching</code>与对应core/progress truth，绑定 exact Attempt / Effect 与 dispatchFingerprint；
4. 调 ITEM-19 <code>acceptRefinementCandidate(route="memory_refinement_v1")</code>，idempotency key 由 planDigest + rowDigest + dispatchFingerprint 确定；
5. 校验 closed <code>MemoryCandidateAcceptanceReceipt</code> 的 candidate / memory / operation / attempt / effect / plan / row / authorization / idempotency binding，以及 contentHash/bytes exact matching 的 copied-to-Memory 或 ownership-transfer handoff；
6. ITEM-34应用closed <code>commit_acceptance</code>，同时产出candidate/execution/progress三条ordered extension proposals；next execution写<code>dispatching→promoted</code>与commitBinding，next progress同批写accepted cleanup seed（binding、plan-row subject、reason、full handoff+receipt digest、businessOutcomeDigest）。ITEM-04 owner proposal只绑定ordered set digest，并以一个Operation aggregate revision single CAS提交core+三extension outcomes；CAS loser cleanup coordinator/Effect=0；
7. CAS winner或restart从committed seed调用唯一WO-004 coordinator。Coordinator create/replay无Effect的prepared record；只有prepared winner带完整staging binding reserve/replay唯一cleanup Effect，验证pure owner proof后派生release fingerprint并CAS effect_bound，再以完整effectBinding requestRelease。Known settled后用<code>settle_cleanup_required</code> generic transition移除seed；response lossinspect。Unknown时record/seed/progress/core共享target digest且Operation reconciliation_required。Handoff unknown时row不能commit；cleanup unknown时promoted/Memory truth保留，禁止purge或声称lifecycle settled；
8. public projection由ITEM-34 decoder/projector从aggregate extensions读取；counts从execution rows reduce，禁止 independently increment。ITEM-04 repository不decode/recompute，且不接受 arbitrary <code>nextRow</code>、external extension ref或mutable PlanSpec。

同一 Operation 最多一行 dispatching；不同 Operation 对同 candidate 竞争由 ITEM-19 candidate CAS 裁决。loser 记录稳定 terminal/replay truth，不能从 Memory current state 猜测自身成功。

每个 proposal/plan row 的 staging binding 都必须最终进入且只进入一条 staged-disposition revision chain，并由其CAS winner取得一个 ITEM-04 cleanup Effect。Reason 映射是闭集：pre-persist deny → <code>draft_denied</code>；pipeline fatal → <code>draft_failed</code>；cancel → <code>operation_cancelled</code>；deadline → <code>operation_timed_out</code>；candidate expiry → <code>candidate_expired</code>；duplicate → <code>skipped_duplicate</code>；manual subset未选 → <code>not_selected</code>；Pending rejected/expired → <code>confirmation_rejected/confirmation_expired</code>；conflict/supersession未提升 → <code>conflict_not_promoted/supersession_not_promoted</code>；promotion commit → <code>accepted</code>且必须携ITEM-19 content handoff。所有业务结果先在同一aggregate CAS写完整cleanup seed；只有winner/restart从seedcreate/replay record。Cleanup subject必须是原proposal或exact plan row；pre-persist rejected永远是proposal subject，WO-005/006只能按bindingDigest replay WO-004 record。Known <code>purged/scheduled/transferred</code>后record settled，再generic transition清seed；unknown只用<code>inspectRelease</code>恢复。Operation/result在任一seed未settled前不得completed/lifecycle-settled；promoted commit不因cleanup unknown/failed回滚。

### 9.4 Crash / response loss / restart

Plan前cancel/deadline同样只走generic aggregate transition：每个draft_intent先以同request identity调用/inspect ITEM-04 stage owner；found必须先bind staged再写operation_cancelled/operation_timed_out rejected_staged+cleanup seed，authoritative not_staged写rejected_not_staged且无seed，unknown写draft_stage target。Checking policy/scan与authorized按已有staging binding终结并seed。Preparing/in-flight必须以同preparation fingerprint/key调用ITEM-19 inspect：found先bind prepared truth再生成cancel/timeout business outcome与seed，not_dispatched可终结，unknown写candidate_preparation target；禁止猜candidate不存在。所有checkpoint terminal后candidateSetDigest仍按proposal order覆盖prepared、rejected_staged、rejected_not_staged三种可构造tuple。

Plan创建时按canonical row order冻结promotion limit disposition；<code>maxPromotions=0</code>合法。超过limit的row在create_execution同一aggregate CAS直接写promotion_limit_reached+seed，绝不进入Pending/Effect。Manual SelectionSpec冻结snapshot revision和remaining budget，超额在ITEM-10 call前拒绝。运行中首个known row failure若policy.failureMode=stop，下一aggregate transition以cause row/digest、safe error digest为proof，将全部仍planned rows写pipeline_stopped+seed；continue不执行该batch。Source revoked/purged和policy stale/off只走pre_dispatch_gate_failed，不伪装cancel、rejected_policy或pipeline stop。

| Window | Recovery |
|---|---|
| request-ledger hit 后 current policy/source unavailable | 直接返回 original OperationHandle / terminal truth；不得重新 resolve 或因 current source 不可读丢失 replay |
| request-ledger miss、Operation 原子创建前 crash | 无 Operation；同 key/request fingerprint 重试；source calls=0 |
| Operation/initial Attempt 已创建、source snapshot 前 crash | 同 handle/revision 恢复 <code>source_validation</code> stage；不得创建第二 Operation |
| source snapshot response loss、resolved fingerprint 未绑定 | ITEM-04 owner receipt lookup/replay；校验后 CAS 绑定 resolved fingerprint，不能从 current body猜测 |
| UTF-8 stream mid-chunk abort / response loss / crash | 丢弃partial buffer；inspect same capability；usable时从ordinal 0重放并要求全chunk sequence byte-identical，expired/revoked则stable fail且candidate=0 |
| extractor request unknown | ITEM-05/04 Operation truth 决定；无 terminal receipt 不得自动重发 |
| draft_intent CAS前/后、stage response loss | CAS前stage=0；CAS后只用intent冻结的stage key调用/inspect。binding found则CAS staged；known absent且source已失效则stable fail、resource cleanup=0；不得创建第二resource |
| stage inspect unknown | generic transition写draft_stage target；不得当not_staged或自动重stage，reconcile只用同request identity继续inspect |
| staged/checking_policy/policy_checked/checking_scan/authorized/preparing crash | 从candidate extension same tuple继续；只有各intent CAS winner调用下一owner Port；stage/prepare unknown保留各自target，不能猜未执行 |
| policy/scan intent CAS后、owner response loss | 只以checkpoint冻结的owner request fingerprint/key replay/inspect；CAS loser owner calls=0，不采新policy/scan输入 |
| preparing response unknown | ITEM-19 inspect found→先bind prepared；not_dispatched→可终结；unknown→candidate_preparation target，candidate write existence不得猜测 |
| candidate tuples全部terminal但finalize response loss | generic inspect/replay同finalize transition；candidateSetDigest只写一次；Plan不得重读source重建 |
| aggregate business outcome+cleanup seed已commit、record尚未create | restart只从seed调用WO-004 coordinator；CAS loser coordinator/Effect=0；accepted seed含full handoff recovery |
| prepared record后、Effect reserve前crash | durable record保留binding/subject/reason与handoff，不含Effect；按seed+record恢复full staging，prepared winner才reserve/replay唯一Effect |
| cleanup Effect reserve响应丢失或effect_bound CAS前crash | 以disposition identity + cleanupCommandFingerprint + recovered full staging binding向ITEM-04 replay同一pure reservation proof；验证proof、重新派生wrapper/release fingerprint后CAS effect_bound，绝不申请第二Effect |
| deny/cancel/fail 后的 resource release unknown | staged-disposition record保存draft_cleanup target；WO-004 coordinator调用ITEM-04 inspect；purged/scheduled才是known truth，candidate=0不等价于cleanup成功 |
| cleanup record settled、seed remove前crash | same binding replaysettled，第二Effect=0；generic settle_cleanup_required transition移除seed，response lossinspect |
| duplicate/not-selected/rejected/expired/conflict/supersession disposition 后 cleanup response loss | exact cleanup subject/reason/binding/effect/fingerprint inspect；禁止漏清、换reason、直接delete或把业务terminal当cleanup known |
| candidate prepare response loss | 同 candidate idempotency key 向 ITEM-19 replay |
| PlanSpec / SelectionSpec create response loss | exact ref / revision / digest get；不存在才可 create |
| confirmation intent reserve→SelectionSpec→Pending→bind 任一点crash | intent冻结selection/Pending refs、keys、expiry与Clock truth；same exact resume，不重采Clock；loser不同subset不调用Selection/Pending |
| aggregate cancel/timeout terminal+seeds commit、ITEM-10 cancelOpen前crash | restart先inspectRequest；found才cancelOpen，not_created calls=0；late response promotion=0，业务terminal不回滚 |
| max promotion/failureMode batch response loss | inspect generic transition；same plan/order/budget或cause proof byte-exact replay，CAS loser Pending/Effect/cleanup coordinator=0 |
| row planned | 可按 frozen plan 继续 |
| row planned + candidate expired | current Clock receipt + ITEM-19 expiry inspection 后 settle candidate_expired；Memory=0；Pending approval 不复活 |
| source availability inspect unknown、尚未dispatch | 返回MEMORY_REFINEMENT_SOURCE_AVAILABILITY_UNKNOWN；row/aggregate/target不变，ITEM-19 accept/Effect=0；same-key retry |
| deadline到达且rows仍planned | batch settle_deadline_exhausted在一个aggregate CAS写terminal rows+operation_timed_out seeds；dispatching只inspect/reconcile；awaiting Pending走ITEM-10 cancel |
| row reconciliation_required + ITEM-19 inspect found | exact target/proof经closed promoted-resolution command；execution/progress target/ITEM-04 Operation truth原子更新，才commit promoted |
| acceptance found + content handoff unknown/forged | 不 purge staging、不 commit row；ITEM-19 inspect copied/transfer truth，unknown → reconciliation |
| promoted 已commit、accepted staging cleanup unknown | 保留 promoted/Memory commit；仅追加 draft_cleanup reconciliation target，inspect后清target，绝不补偿删除Memory |
| row reconciliation_required + ITEM-19 inspect not_dispatched | exact target/proof经closed safe-retry command原子清target并回到dispatching；随后仅携该ITEM-19 proof执行same-key retry |
| row dispatching + ITEM-19 inspect unknown | closed command标reconciliation_required并保存exact targetDigest/proof；same inspect key只能byte-exact replay同一unknown，target不变；禁止自动accept或消费generic Effect proof |
| promoted 后 progress response loss | rows reduce 重建 counts，返回原 truth |
| cancel 与 dispatch 竞争 | cancel 先线性化则后续 row 不 dispatch；dispatch 先线性化则先 reconcile 该 row |

batch 没有虚构的 all-or-zero atomicity。已提交 Memory 不能回滚；progress / Operation result 精确报告 partial committed truth 与 remaining rows。

## 10. Contract catalog：public / Port / Mock / consumer / version 六要素

| ID | Surface / owner | Input → output | Errors | Mock 与真实 consumer | Version |
|---|---|---|---|---|---|
| <code>CTR-ITEM-34-001</code> | policy / authorized-source / staged-disposition / PlanSpec / SelectionSpec / execution-command closed codecs；ITEM-34 | unknown → frozen typed values / all helper digests / reduced projection | INPUT_INVALID / CONTRACT_MISMATCH | hand-authored fixture；all downstream WOs | schema 1；key / state / preimage change breaking |
| <code>CTR-ITEM-34-002</code> | policy + TriggerPolicyBinding repository/application；ITEM-34 | put/get exact policy；bind/unbind/get/resolve automatic trigger with CAS → frozen row/policy or none | global revision/idempotency/storage + policy errors | memory Atomic double；App composition/orchestrator/trigger adapter | policy/binding 1；trigger词表变更需review |
| <code>CTR-ITEM-34-003</code> | OperationHandle-backed orchestration / progress / events；ITEM-34 semantic codec/projector consumer of ITEM-04 physical aggregate | public explicit start→handle；internal automatic dispatcher→operation_handle&#124;advanced marker；getProgress/cancel；ITEM34 extension proposals + ITEM04 bound next-core single-CAS | source / policy / lease / reconcile errors | scripted proposal owners + opaque Operation aggregate Port；public facade / WO-007 trigger consumer | orchestration 1；public/internal boundary、phase/event/aggregate-extension breaking |
| <code>CTR-ITEM-34-004</code> | source / extractor / pre-persist policy+scan / candidate pipeline / single disposition coordinator；ITEM-34 + upstream owners | snapshots → repeatable UTF-8 → drafts → receipts/candidates；post-stage exit→prepared(no Effect)→winner reserve/effect_bound→cleanup | source / budget / extract / authority / candidate / cleanup errors | scripted source/function/policy/scan/candidate/resource ports；planner/promoter | pipeline 1；payload / replay / disposition breaking |
| <code>CTR-ITEM-34-005</code> | dedupe/conflict proposal planner；ITEM-34 | candidate + bounded hits → immutable rows | query/contract errors | hand-authored hit windows；promotion/App | planner 1；threshold/reason change behavior review |
| <code>CTR-ITEM-34-006</code> | preview / SelectionSpec / receipt intersection / promotion recovery；ITEM-34 orchestrates ITEM-10/12/24/19 and consumes WO-004 coordinator | Plan+receipts → execution；ITEM19 proof→ITEM34 opaque extension proposals + ITEM04 bound next-core proposal→single aggregate promoted/safe-retry commit | selection / confirmation / authority / promotion / reconcile | scripted exact proofs/proposal/Operation aggregate ports；App / trigger / recovery | promotion 1；dispatch / aggregate extension / security breaking |
| <code>CTR-ITEM-34-007</code> | trigger adapters；ITEM-34 | owner-issued signal / scheduled-job claim → unified coalesced start / no-op | mode-off / source / lease errors | fake signal + typed claim；ITEM-08 / 25 | trigger 1；new trigger additive minor |
| <code>CTR-ITEM-34-008</code> | TestKit/conformance；ITEM-34 | typed factory + fixture → frozen parity result | setup/contract/security mismatch | Memory doubles only；domain CI | suite 1；case removal breaking |
| <code>CTR-ITEM-34-009</code> | existing Memory public extension；ITEM-19/01 activation, ITEM-34 fragment | composition → runtime.memory.refinement | capability + all above | clean consumer；App SDK | public major follows @prologue/sdk/memory |

## 11. Mock capability claims

TestKit 可证明：closed validation、canonical digest、policy resolution、PlanSpec / SelectionSpec / execution reducer、call order、idempotency fingerprint、CAS conflict mapping、owner-receipt intersection、recovery decision 与 public type parity。

TestKit 不得声称证明：Host / 跨进程 durability、真实 keychain / network / sandbox、真实 provider output、ITEM-10 真实身份确认、ITEM-12 / 24 真实 policy / secret / private-path / instruction detection、ITEM-19 真实 external index mutation、process crash。Memory double 无 delegate acceptance receipt 时 <code>promoted</code> 必须为 0；scripted “success”只能验证 orchestrator，不可成为 production security evidence。

## 12. Source amendments 与 unlock

签署任何 WO 为 <code>ready</code> 前，设计 owner 必须确认：

1. 每个 direct source Contract、current path与owner WO均已完成；
2. 每个 import symbol 与 owner Item 唯一对应；
3. 本文 conditional Port 与 owner-frozen symbol 的类型和行为一致；
4. 若字段、错误或single-aggregate CAS不同，先最小修订本 Contract 与对应 WO，不在实现中用adapter掩盖漂移；
5. product target files 与该WO的唯一write allowlist无冲突；
6. direct Vitest、TS、architecture与真实consumer argv全部通过。

当前 exact blockers 与唯一 owner 见 [plan.md](./plan.md) 第 5 节；未全部闭合前所有执行状态保持 blocked。
