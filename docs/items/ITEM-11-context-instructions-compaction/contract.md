# ITEM-11 Context、Instructions 与 Compaction Contract

Contract version `1`. Public P0能力位于 `@prologue/sdk/agent`；P1 portability使用独立experimental facade。所有path为opaque ref，owner由Runtime派生。

## CTR-ITEM-11-001 Build input

```ts
interface BuildContextPackInput {
  sessionRef: ExactRef<"session">;
  expectedSessionRevision: number;
  operationRef: ExactRef<"operation">;
  modelResolutionRef: ExactRef<"model-resolution-receipt">;
  idempotencyKey: string;
  rootRef?: ExactRef<"authorized-root">;
  targetPathRefs?: readonly OpaquePathRef[];
  sourceRefs?: readonly ExactRef<"context-source">[];
  explicitlyRequestedRuleRefs?: readonly ExactRef<"context-rule">[];
  budget: { maxTokens: number; reservedOutputTokens: number };
  mode: "plan" | "build" | "ask" | "debug";
}
interface ContextFacade {
  build(input: BuildContextPackInput, options?: { signal?: AbortSignal }): Promise<ContextPackSnapshot>;
  getPack(ref: ExactRef<"context-pack">): Promise<ContextPackSnapshot>;
  compact(input: CompactSessionInput): Promise<CompactionReceipt>;
  getCompaction(ref: ExactRef<"compaction-receipt">): Promise<CompactionReceipt>;
}
interface ContextSourceSnapshot {
  ref: ExactRef<"context-source">;
  kind: "explicit-resource" | "authorized-root" | "memory" | "transcript" | "rule";
  rootRef?: ExactRef<"authorized-root">;
  scopePathRef?: OpaquePathRef;
  resourceRefs: readonly ExactRef<"result-resource">[];
  classification: "system" | "private" | "untrusted" | "public"; // P1 Domain classifyContextClassificationV1({ classification })；未知字面 CONTEXT_PACK_INPUT_INVALID
  fingerprint: string;
}
interface ContextPackEntry {
  ref: ExactRef<"context-entry">;
  sourceRef: ExactRef<"context-source">;
  resourceRef: ExactRef<"result-resource">;
  tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  required: boolean;
  tokenCount: TokenCountResult;
  provenanceCode: string;
  classification: ContextSourceSnapshot["classification"];
}
interface ContextPackSnapshot {
  ref: ExactRef<"context-pack">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  entries: readonly ContextPackEntry[];
  omitted: readonly { tier: ContextPackEntry["tier"]; reasonCode: string; count: number; tokens: number }[];
  ruleReceiptRefs: readonly ExactRef<"context-rule-receipt">[];
  ignoreReceiptRef: ExactRef<"ignore-receipt">;
  modelReceiptRef: ExactRef<"model-resolution-receipt">;
  tokenCountReceipt: TokenCountReceipt;
  systemToolingAtomRef: ExactRef<"prompt-atom">;
  systemToolSnapshotRef: ExactRef<"tool-snapshot">;
  inputFingerprint: string;
  packFingerprint: string;
  totalTokens: number;
  schemaVersion: 1;
}
```

Limits：target/source/rule各≤256；`maxTokens-reservedOutputTokens > 0`。`modelResolutionRef` 必填并绑定 tokenizer fingerprint；任意source/path先校验owner、root scope、exact revision与Policy，未授权不读取正文。

## CTR-ITEM-11-002 Output and packing algorithm

`ContextPackSnapshot`包含ordered entry refs、provenance/classification、token estimate、omission counts/reasons、rule/ignore/model receipts、input/pack fingerprint、schemaVersion。大正文只放ResultResource。

Packing tiers固定，tier内按`priority desc → provenance kind rank → exact ref tuple`：

1. Host/policy/system safety constraints；
2. unresolved Pending/Effect/Task/Resource refs；
3. current user turn/direct mounts；
4. always与matching glob rules（root→leaf resolution后）；
5. deterministic auto rules；
6. explicitly authorized Memory/Source fragments；
7. transcript recency与已有compaction summary。

Tier 1～3与未解决refs是`required`。任一required entry单独或总和超budget返回`CONTEXT_REQUIRED_ENTRY_TOO_LARGE`，不发布pack；不得裁剪安全事实。Optional entries按顺序装入，omission summary记录count/type/token，禁止正文。

## CTR-ITEM-11-003 Instructions/rules

Rules modes=`always | auto | glob | manual`。P0 Domain `classifyContextRuleModeV1({ mode })` 只接受这四个字面；缺字段、extra-key、未知字面一律 `RULE_SYNTAX_INVALID`。不发明 `RULE_MODE_INVALID`。Source从authorized root到target目录root→leaf加载：

- 同identity更深目录替换浅层；不同identity合并。
- 同目录同identity多份定义为`RULE_IDENTITY_CONFLICT`，不按文件名猜winner。
- `manual`仅在`explicitlyRequestedRuleRefs`出现且scope匹配时注入。
- `glob`按normalized root-relative display path匹配；不得接触真实absolute path。
- `auto`只由versioned matcher输入（mode、safe file metadata、explicit intents）决定；不调用模型猜测。
- Rule只能影响context或收紧capability，不能覆盖Policy/hard deny。

## CTR-ITEM-11-004 Ignore

Ignore source order固定：built-in sensitive deny（不可negate）→ Runtime configured patterns → 从root到target每层的`.gitignore`→`.ignore`→`.fdignore`。在每个source中last matching pattern wins；更深目录source可覆盖浅层非hard规则；同深度后列source覆盖前列。Negation只能恢复仍在authorized root且未被built-in sensitive deny的path。

Search/default discovery必须ignore。显式path request仍独立走Policy/Host；ignore=false不等于授权，ignore=true也不能阻止Host对显式请求做deny判断。

## CTR-ITEM-11-005 Compaction

```ts
interface CompactSessionInput {
  sessionRef: ExactRef<"session">;
  expectedRevision: number;
  operationRef: ExactRef<"operation">;
  strategy: "extractive-v1" | "model-summary-v1";
  cutPointCursor?: string;
  budget: { maxSummaryTokens: number };
  idempotencyKey: string;
  signal?: AbortSignal;
}
interface CompactionReceipt {
  ref: ExactRef<"compaction-receipt">;
  sessionRef: ExactRef<"session">;
  previousSessionRevision: number;
  sessionRevision: number;
  strategy: CompactSessionInput["strategy"];
  sourceCursorRange: { fromExclusive?: string; toInclusive: string };
  summaryResourceRef: ExactRef<"result-resource">;
  preservedRefs: readonly ExactRef<"pending" | "effect" | "task-node" | "result-resource" | "context-source">[];
  operationRef: ExactRef<"operation">;
  usageReceiptRef?: ExactRef<"usage-receipt">;
  packFingerprint: string;
  hooks: readonly ExactRef<"hook-receipt">[];
  schemaVersion: 1;
}
```

返回`CompactionReceipt` + new Session revision。必须保留tier 1～3 facts、未解决HITL/Effect/Task/Resource exact refs、budget、provenance和summary source range。Pre/PostCompact只调用ITEM-15 port；port未装配时记录`hooks: []`，不得伪造Hook。Model strategy使用ITEM-03 Operation/Attempt/usage；summary validation失败保持旧Session。

## CTR-ITEM-11-006 Switching and portability (P1)

`switchCwd/switchRoot`返回audited resolution receipt；root必须已有grant。`switchModel`调用ITEM-03 exact resolution并创建后续turn baseline，不修改既有Attempt。Export返回versioned redacted transcript/resource manifest；Import验证schema、integrity、owner remap、resource availability与unsupported capability，并单transaction创建Session。

```ts
interface ContextPortabilityFacade {
  switchCwd(input: { sessionRef: ExactRef<"session">; expectedRevision: number; cwdRef: OpaquePathRef; idempotencyKey: string }): Promise<ContextSwitchReceipt>;
  switchRoot(input: { sessionRef: ExactRef<"session">; expectedRevision: number; rootRef: ExactRef<"authorized-root">; cwdRef: OpaquePathRef; idempotencyKey: string }): Promise<ContextSwitchReceipt>;
  switchModel(input: { sessionRef: ExactRef<"session">; expectedRevision: number; modelResolution: ModelResolutionRequest; idempotencyKey: string }): Promise<ContextSwitchReceipt>;
  exportSession(input: { sessionRef: ExactRef<"session">; expectedRevision: number; idempotencyKey: string }): Promise<ExactRef<"session-export">>;
  importSession(input: { exportRef: ExactRef<"session-export">; expectedManifestHash: string; ownerRemapPolicyRef: ExactRef<"owner-remap-policy">; idempotencyKey: string }): Promise<ExactRef<"session">>;
}
interface ContextSwitchReceipt {
  ref: ExactRef<"context-switch-receipt">;
  sessionRef: ExactRef<"session">;
  previousRevision: number;
  sessionRevision: number;
  kind: "cwd" | "root" | "model";
  effectiveRef: OpaquePathRef | ExactRef<"authorized-root"> | ExactRef<"model-resolution-receipt">;
}
```

## CTR-ITEM-11-007 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `CONTEXT_PACK_INPUT_INVALID` | validation | false | none |
| `CONTEXT_SOURCE_DENIED` | policy | false | none |
| `CONTEXT_SOURCE_STALE` | conflict | true | resume |
| `CONTEXT_BUDGET_INVALID` | validation | false | none |
| `CONTEXT_REQUIRED_ENTRY_TOO_LARGE` | validation | false | none |
| `RULE_SYNTAX_INVALID` | validation | false | none |
| `RULE_SCOPE_OUTSIDE_ROOT` | policy | false | none |
| `RULE_IDENTITY_CONFLICT` | conflict | false | none |
| `IGNORE_SYNTAX_INVALID` | validation | false | none |
| `COMPACTION_CONFLICT` | conflict | true | resume |
| `COMPACTION_FAILED` | provider | true | retry |
| `SESSION_EXPORT_DENIED` | policy | false | none |
| `SESSION_IMPORT_INCOMPATIBLE` | validation | false | none |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |
| `TOKENIZER_UNAVAILABLE` | unavailable | false | none |
| `TOKEN_COUNT_OVERFLOW` | validation | false | none |
| `TOKENIZER_FINGERPRINT_MISMATCH` | conflict | true | resume |

## CTR-ITEM-11-008 Mock

MockContextSource模拟scope/revision/ignore/read failure/race；Mock compaction只用注入virtual clock/tokenizer/summarizer，运行production pack/rule/ignore reducers。未注入Host/model capability明确unavailable。

## CTR-ITEM-11-009 Consumer

Consumer配置refs、budget、strategy并渲染safe omission/receipt；不得读取内部assembled prompt、Provider message、absolute path或source正文。Consumer不能用project rule扩大permissions。

## CTR-ITEM-11-010 Versioning

Pack schema、packing tiers/order、rule/ignore precedence、required facts、compaction strategy semantics、export manifest均versioned。改变默认注入、precedence、required set、redaction、idempotency fingerprint是breaking；新增optional source需capability negotiation。

## CTR-ITEM-11-011 `system-tooling` PromptAtom

```ts
interface SystemToolingAtomInput {
  recipeRef: ExactRef<"prompt-recipe">;
  mode: "plan" | "build" | "ask" | "debug";
  toolSnapshotRef: ExactRef<"tool-snapshot">;
  pendingRefs: readonly ExactRef<"pending">[];
  effectRefs: readonly ExactRef<"effect">[];
  strategyResolutionRef: ExactRef<"strategy-resolution-receipt">;
}
interface SystemToolingAtomReceipt {
  atomRef: ExactRef<"prompt-atom">; // canonical id = system-tooling
  visibleToolRefs: readonly ExactRef<"tool">[];
  unavailableToolIds: readonly string[];
  fingerprint: string;
  schemaVersion: 1;
}
```

所有 Agent 类 recipe 必须在 tier 1 注入一个 versioned `system-tooling` atom，精确说明已冻结系统 Tool、mode 约束、Pending/Effect 规则与 unavailable 能力。App material、Plugin overlay、rule、compaction 均不得删除、替换或降级该 atom；Tool capability unavailable 时可从模型可见集隐藏，但必须保留可解释 unavailable fact。

## CTR-ITEM-11-012 Tokenizer / count Port

```ts
interface TokenCountInput {
  modelResolutionRef: ExactRef<"model-resolution-receipt">;
  messages: readonly CanonicalModelMessage[];
  toolDefinitions: readonly ModelToolDefinition[];
  inputFingerprint: string;
}
interface TokenCountResult {
  tokens: number;
  quality: "exact" | "estimated";
  tokenizerFingerprint: string;
}
interface TokenCountReceipt extends TokenCountResult {
  modelResolutionRef: ExactRef<"model-resolution-receipt">;
  inputFingerprint: string;
}
interface TokenizerPort {
  count(input: TokenCountInput): Promise<TokenCountResult>;
}
```

ITEM-11 拥有 Port 与预算语义，ITEM-03 的 adapter/composition 提供 model-specific implementation。count 输入必须包含最终 canonical messages 与 frozen Tool definitions，不能只按字符串长度或 Provider 名称猜测。`quality=estimated` 可用于 dispatch 前保守预算，但必须进入 receipt；Provider 回报 usage 仍归 ITEM-03，不能覆盖或伪装成该估算。counter unavailable、非有限/负数/溢出、fingerprint 漂移时 pack commit 与 Provider dispatch 均为零。

Mock 使用同一 production Port contract 和 frozen tokenizer fixture；消费者为 ContextPack、Compaction、Agent/Function preflight 与 ITEM-03 wire-size gate。新增 tokenizer adapter 是 additive；改变 token normalization、Tool schema计数、quality 解释或 fingerprint 算法需要新 tokenizer version/contract review。

## CTR-ITEM-11-013 ContextPack domain reduce（001-A）

`WO-ITEM-11-001-A` 已验收 `reduceContextPackV1` 的已分类 entry 装入。不实现 builder、tokenizer、path I/O 或 snapshot persist。

- **Surface：** `packages/sdk/src/agent/domain/context-pack.ts#reduceContextPackV1`。无 public export。
- **输入 / 输出：** closed `{ entries, budget }` → frozen `{ packed, omitted, totalTokens }`。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`CONTEXT_BUDGET_INVALID`、`CONTEXT_REQUIRED_ENTRY_TOO_LARGE`、`TOKEN_COUNT_OVERFLOW`。
- **Mock / 消费方：** focused `FX-ITEM-11-008`。后继 001 builder。
- **版本：** `1`。builder/tokenizer/path/001 整页进入本切片为 breaking。

## CTR-ITEM-11-014 Context rule mode domain（002-A）

`WO-ITEM-11-002-A` 已验收 `classifyContextRuleModeV1` 的四字面。不实现 nested resolver 或 path I/O。

- **Surface：** `packages/sdk/src/agent/domain/rule-mode.ts#classifyContextRuleModeV1`。无 public export。
- **输入 / 输出：** closed `{ mode }` → frozen `{ mode }`。
- **稳定错误：** `RULE_SYNTAX_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-11-009`。后继 002-B resolver。
- **版本：** `1`。nested resolver/path/002 整页进入本切片为 breaking。

## CTR-ITEM-11-015 Context classification domain（001-B）

`WO-ITEM-11-001-B` 已验收 `classifyContextClassificationV1` 的四字面。不实现 reduce、builder 或 fingerprint。

- **Surface：** `packages/sdk/src/agent/domain/classification.ts#classifyContextClassificationV1`。无 public export。
- **输入 / 输出：** closed `{ classification }` → frozen `{ classification }`。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-11-010`。后继 001 builder。
- **版本：** `1`。reduce/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-11-016 Context provenance-kind domain（001-C）

`WO-ITEM-11-001-C` 已验收 `classifyContextProvenanceKindV1` 的五字面。不实现 reduce、builder 或 fingerprint。

- **Surface：** `packages/sdk/src/agent/domain/provenance-kind.ts#classifyContextProvenanceKindV1`。无 public export。
- **输入 / 输出：** closed `{ provenanceKind }` → frozen `{ provenanceKind }`。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-11-011`。后继 001-A reduce。
- **版本：** `1`。reduce/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-11-017 TokenCountResult domain（001-D）

`WO-ITEM-11-001-D` 冻结 `validateTokenCountResultV1`：闭集 `{ tokens, quality, tokenizerFingerprint }`。不调 Port。不 persist。

- **Surface：** `packages/sdk/src/agent/domain/token-count-result.ts#validateTokenCountResultV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 三元组。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`TOKEN_COUNT_OVERFLOW`。不发 `TOKENIZER_UNAVAILABLE`、`TOKENIZER_FINGERPRINT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-11-012`。001-C 回归。后继 Port。不要冻 001 / 009 整页。
- **版本：** `1`。Port / persist / 标 001 ready 为 breaking。

## CTR-ITEM-11-018 Prepared ContextPack builder core（001-E）

本 Contract 只拥有 pre-authorized / pre-counted metadata 的确定性组装，不产生最终 `ContextPackSnapshot`，不证明 owner/Policy/revision freshness，不读正文、不调 Port、不 persist。

```ts
interface PreparedContextPackCandidateV1 {
  sourceRef: ExactRef<"context-source">;
  resourceRef: ExactRef<"result-resource">;
  tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  required: boolean;
  priority: number;
  provenanceKind: "explicit-resource" | "authorized-root" | "memory" | "transcript" | "rule";
  provenanceCode: string;
  classification: "system" | "private" | "untrusted" | "public";
  tokenCount: TokenCountResult;
}
interface PreparedContextPackEntryV1 extends PreparedContextPackCandidateV1 {
  ref: ExactRef<"context-entry">;
}
interface PreparedContextPackV1 {
  schemaVersion: 1;
  entries: readonly PreparedContextPackEntryV1[];
  omitted: readonly { tier: 1 | 2 | 3 | 4 | 5 | 6 | 7; reasonCode: "budget"; count: number; tokens: number }[];
  totalTokens: number;
  inputFingerprint: `sha256:${string}`;
  preparedPackFingerprint: `sha256:${string}`;
}
```

`buildPreparedContextPackV1` 输入闭集为 `{schemaVersion:1,candidates,budget}`。Candidates 是 dense `Array.prototype` 数组、长度 `0..512`；每项、budget、nested refs/tokenCount 均为 exact own enumerable data-property closed graph。`provenanceCode` 为 UTF-8 `1..256` bytes，无 NUL/unpaired surrogate。ExactRef 复用 accepted validator；classification/provenance/tokenCount 必须真实调用 CTR-015/016/017，packing 必须调用一次 CTR-013。重复 candidate / derived entry ref fail closed。

确定性 encoding 使用 `frame(x)=uint32-be(byteLength(x))||x`；整数为无前导零十进制 UTF-8，boolean 为 `true|false`，ref 为 accepted `canonicalExactRefBytes`。每条 candidate 的固定字段序列为 `sourceRef,resourceRef,tier,required,priority,provenanceKind,provenanceCode,classification,tokens,quality,tokenizerFingerprint`，preimage tag=`prologue-context-pack-prepared-entry-v1\0`；其 sha256 hex 派生 `{kind:"context-entry",id:"entry:"+hex,revision:1}`。

`inputFingerprint` tag=`prologue-context-pack-prepared-input-v1\0`，依次绑定 budget 与按 derived entry id 升序的 candidate bytes；因此仅输入排列变化不改变结果。`preparedPackFingerprint` tag=`prologue-context-pack-prepared-output-v1\0`，依次绑定 input fingerprint、按 accepted reducer 顺序的 entry exact refs、按 reducer 顺序的 omission 四元组和 totalTokens。完整 byte formula 与控制顺序由 `WO-ITEM-11-001-E` 冻结。此处不派生 final `context-pack` ref 或最终 `packFingerprint`。

- **Surface：** `packages/sdk/src/agent/application/context-pack-builder.ts#buildPreparedContextPackV1`；internal only。
- **输入 / 输出：** closed candidates + budget → detached frozen ordered `PreparedContextPackV1`；输入数组重排 exact-equal。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`CONTEXT_BUDGET_INVALID`、`CONTEXT_REQUIRED_ENTRY_TOO_LARGE`、`TOKEN_COUNT_OVERFLOW`。
- **Mock / 消费方：** `FX-ITEM-11-013`；future source/tokenizer orchestration 与 final builder；Mock 不获得 Host/Policy 证明。
- **版本：** schema/cap/canonical preimage/entry identity/reducer mapping=`1`；改变需新版本或 contract review。

## CTR-ITEM-11-019 Nested rule precedence resolver（002-B）

本 Contract 只拥有 pre-authorized / pre-classified rule snapshot 的确定性 nested precedence，不读 path/body，不发明 glob dialect 或 auto matcher，不 persist `context-rule-receipt`。

```ts
interface ContextRuleSnapshotV1 {
  ref: ExactRef<"context-rule">;
  identity: string;
  scopeDisplayPath: string;
  mode: "always" | "auto" | "glob" | "manual";
  globMatches?: boolean;
  autoApplies?: boolean;
}
interface ResolvedContextRuleV1 {
  ref: ExactRef<"context-rule">;
  identity: string;
  scopeDisplayPath: string;
  mode: ContextRuleSnapshotV1["mode"];
}
interface ResolvedContextRulesV1 {
  schemaVersion: 1;
  rules: readonly ResolvedContextRuleV1[];
  inputFingerprint: `sha256:${string}`;
  resolvedFingerprint: `sha256:${string}`;
}
```

`resolveContextRulesV1` 输入闭集为 `{schemaVersion:1,rules,targetDisplayPath,explicitlyRequestedRuleRefs}`。Rules / explicit refs 是 dense `Array.prototype` 数组、长度 `0..256`；每项与 nested refs 均为 exact own enumerable data-property closed graph。`identity` 为 UTF-8 `1..256` bytes，无 NUL/unpaired surrogate。Display path 为 UTF-8 `0..4351` bytes 的 root-relative `/` segments，`""`=root；`.` / `..` / 空 segment / 绝对 / `\` / NUL → `RULE_SCOPE_OUTSIDE_ROOT`。ExactRef 复用 accepted validator；mode 必须真实调用 CTR-014。`glob` 必填 `globMatches` boolean；`auto` 必填 `autoApplies` boolean；其他 mode 出现这两键为 extra。重复 ref → `RULE_SYNTAX_INVALID`。同 identity 同 `scopeDisplayPath` → `RULE_IDENTITY_CONFLICT`。同 identity 更深 scope 替换浅层；不同 identity 合并。排序：scope depth 升序 → identity UTF-8 → exact ref bytes。

确定性 encoding 使用 `frame(x)=uint32-be(byteLength(x))||x`。snapshot preimage tag=`prologue-context-rule-snapshot-v1\0`；`inputFingerprint` tag=`prologue-context-rule-resolver-input-v1\0`，绑定 target、升序 explicit refs 与升序 snapshot bytes，因此仅输入排列变化不改变结果；`resolvedFingerprint` tag=`prologue-context-rule-resolver-output-v1\0`，绑定 input fingerprint 与最终顺序的 rule exact refs。完整 byte formula 与控制顺序由 `WO-ITEM-11-002-B` 冻结。此处不派生 `context-rule-receipt` ref 或最终 `packFingerprint`。

- **Surface：** `packages/sdk/src/agent/application/rule-resolver.ts#resolveContextRulesV1`；internal only。
- **输入 / 输出：** closed snapshots + target display path + explicit refs → detached frozen ordered `ResolvedContextRulesV1`；输入数组重排 exact-equal。
- **稳定错误：** `RULE_SYNTAX_INVALID`、`RULE_SCOPE_OUTSIDE_ROOT`、`RULE_IDENTITY_CONFLICT`。
- **Mock / 消费方：** `FX-ITEM-11-014`；future loader / glob-auto matcher 与 ContextPack builder；Mock 不获得 Host/Policy 证明。
- **版本：** schema/cap/canonical preimage/override mapping=`1`；改变需新版本或 contract review。
