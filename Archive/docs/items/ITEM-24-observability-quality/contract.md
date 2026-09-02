# ITEM-24 Observability / Quality 合同

## 合同版本

Contract version: 1.1.0-draft。core projection schema `core-projection-schema-v1` 由 `WO-ITEM-24-001-A` 冻结；Card 与 Completion Evidence 仍为后继草案。公共 diagnostics facade 遵循 @prologue/sdk semver。1.1 将发布治理收敛为 current docs/code/tests/Git/CI 的直接检查，不新增独立完成状态。

## 冻结核心投影类型（WO-ITEM-24-001-A）

未来 public `SafeEvent` 必须是 `SafeEventProjectionV1` 的 facade 别名，不得另造 `ExactRef<"event">`、数字 sequence、ISO `occurredAt`、`type` 或 `sourceEventRef` 字段。`CompletionEvidence` 仍属 001-B 草案，本切片不实现。`schemas.ts` 禁止声明/接受/输出 `sourceEventRef`。CTR-012 现写的 projector 幂等键 `sourceEventRef + projectionKind + schemaVersion` 留待后继 projector WO 纠偏为 `source.eventId + source.streamRef + source.sequence + projectionKind + schemaVersion`；本页不改 CTR-012 正文，也不改其他 Item。

运行时 `CanonicalEventIdentityV1.sequence` 是 `bigint` ∈ `1n..9223372036854775807n`。输入可另接受十进制字符串 `^[1-9][0-9]*$`，比较前 coerce 到该区间再 `===`；拒绝 JSON number、前导零与越界。fixture / JSON-normalize 只写十进制字符串。

`listOwnedErrorCatalogEntries()` 返回 `{status:"ok",value}`，`value` 恰好 WO `OWNED_CATALOG_V1` 表序 10 行。`indexErrorCatalog` 返回 `{status:"ok",value:{schemaVersion:1,byCode}}` 或 `OBS_EVENT_INVALID`。

deny-key 扫描是 recursive own-enumerable objects，不是 root-only。`{wrap:{secret:1}}` → `OBS_PAYLOAD_REDACTED`。

```ts
type PrivacyProfile = "standard" | "private"; // P0 Domain classifyPrivacyProfileV1({ privacy })；未知字面 OBS_EVENT_INVALID
type ObservabilityProjectionKind = "safe_event" | "audit" | "telemetry" | "unknown_envelope";
type CriticalAuditKind =
  | "host_handshake" | "credential_lifecycle"
  | "policy_deny" | "policy_grant" | "approval_decision"
  | "effect_prepare" | "effect_dispatch" | "effect_terminal" | "effect_reconcile"
  | "secret_scan_decision" | "secret_scan_override"
  | "secure_delete" | "key_destroy" | "migration_cutover" | "release_verdict"; // P0 Domain classifyCriticalAuditKindV1({ auditKind })；未知字面 OBS_EVENT_INVALID
type AuditGate = "auditBeforeCommit" | "auditAfterCommitRecoverable"; // P0 Domain classifyAuditGateV1({ auditGate })；未知字面 OBS_EVENT_INVALID
type BoundedSafePayloadV1 =
  | null | boolean | number | string
  | readonly BoundedSafePayloadV1[]
  | { readonly [key: string]: BoundedSafePayloadV1 };

type CanonicalEventIdentityV1 = {
  eventId: string;
  streamRef: ExactRef<"event-stream">;
  sequence: bigint;
};

type SafeEventProjectionV1 = {
  schemaVersion: 1;
  projectionKind: "safe_event";
  privacy: PrivacyProfile;
  source: CanonicalEventIdentityV1;
  kind: string;
  cursor: string;
  occurredAtMs: number;
  operationRef?: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
  payload: BoundedSafePayloadV1;
  payloadSchemaVersion: number;
  digest: `sha256:${string}`;
  prevDigest: `sha256:${string}` | null;
};

type AuditProjectionV1 = {
  schemaVersion: 1;
  projectionKind: "audit";
  privacy: PrivacyProfile;
  source: CanonicalEventIdentityV1;
  kind: string;
  cursor: string;
  occurredAtMs: number;
  auditKind: CriticalAuditKind;
  auditGate: AuditGate;
  payload: BoundedSafePayloadV1;
};

type UnknownEnvelopeV1 = {
  schemaVersion: 1;
  projectionKind: "unknown_envelope";
  privacy: PrivacyProfile;
  source: CanonicalEventIdentityV1;
  kind: string;
  cursor: string;
  occurredAtMs: number;
  payload: { redacted: true; class: "unknown_payload" };
};

type ErrorCatalogEntryV1 = {
  schemaVersion: 1;
  code: string;
  ownerItem: string;
  retry: string;
  recovery: string;
  reconcile: "none" | "fail_closed" | "reconciliation_required" | "unresolved";
  safeMessageKind: "code-equals-message";
};

type ErrorCatalogIndexV1 = {
  schemaVersion: 1;
  byCode: { readonly [code: string]: ErrorCatalogEntryV1 };
};

type CompletionEvidence = {
  operationRef: ExactRef<"operation">;
  claims: readonly EvidenceClaim[];
  testReceiptRefs: readonly string[];
  changeRefs: readonly ExactRef[];
  unresolved: readonly EvidenceGap[];
};
```

## 条款

`SafeEventProjectionV1.source/cursor/digest` 原样投影 ITEM-04 canonical event identity；本 Item 不分配 eventId、sequence 或 cursor，也不持久化第二 journal。

### CTR-ITEM-24-001 — input

`WO-ITEM-24-001-A` 的 Domain 输入是闭集 `{privacy,event}` 或 `{privacy,event,auditKind,auditGate}`；`event` 必须在结构上同构于已提交的 ITEM-04 `CanonicalEvent`（`occurredAtMs` + `kind` + branded cursor grammar），不得改写 identity。后继 projector 才接受 journal reader/TraceContext/sink durability；runtime.diagnostics、Eval fixture 与 Card action 仍属后继 WO，本切片不实现。

### CTR-ITEM-24-002 — output

`WO-ITEM-24-001-A` 只返回冻结 `SafeEventProjectionV1` / `AuditProjectionV1` / `UnknownEnvelopeV1` 或 `{status:"error",code}`；source identity 必须与输入逐字段相等（sequence 按 decimal-string/bigint coerce 后 `===`）。后继 subscribe 仍返回有界 SafeEvent stream 和 ITEM-04 resume cursor；diagnostic export / Eval / Card / Completion Evidence 仍属后继 WO。不得输出 `sourceEventRef` 或第二 sequence。`projectAudit` 必须原样抄输入 `auditKind` 与 `auditGate`，不得从 `kind` 推断。

### CTR-ITEM-24-003 — error

ITEM-24 自有稳定错误码恰好为 OBS_EVENT_INVALID、OBS_PAYLOAD_REDACTED、OBS_SINK_BACKPRESSURE、OBS_AUDIT_UNAVAILABLE、OBS_AUDIT_CORRUPT、OBS_EXPORT_DENIED、OBS_FIXTURE_INCOMPATIBLE、OBS_REPLAY_EXTERNAL_EFFECT_DENIED、OBS_CARD_ACTION_INVALID、OBS_EVIDENCE_INCOMPLETE。`WO-ITEM-24-001-A` 只产生前两个；其余仅进入 owned catalog 行。`listOwnedErrorCatalogEntries()` 的 10 行顺序与 retry/recovery/reconcile 恰好为 WO `OWNED_CATALOG_V1` 表序；`indexErrorCatalog` 对重复 code / 非稠密数组返回 `OBS_EVENT_INVALID`，成功值为 `ErrorCatalogIndexV1`。错误本身也必须经过 redactor。每个领域 Item 拥有其错误 code/语义；ITEM-02 只拥有公共 `PrologueError` shape；本 Item 只拥有可查询的聚合 catalog、safe projection 与 release coverage，不得重定义领域错误，也不得在 001-A 聚合外域 code。`WO-ITEM-24-005` 第一刀的「可查询」是内部 `createErrorCatalogService()`，只索引 `listOwnedErrorCatalogEntries()` 已冻结的 10 个 `OBS_*`；重复 code 仍为 `OBS_EVENT_INVALID`。它不是 `CTR-012` 的 `DiagnosticsFacade.listErrors`，不进入 package/API，也不刮外域 Item code。

### CTR-ITEM-24-004 — durability 与 backpressure

AuditSinkPort append 是关键安全事实的 durable gate；写入失败时相应 approval/effect commit 按 policy fail closed。TelemetrySinkPort 为 best effort，失败记录 health 但不改业务终态。ITEM-04 保证每个 Operation sequence 与 cursor；本 Item 的 sink queue 可丢弃 best-effort telemetry 并报告 sink gap，但不得制造 canonical event gap、改变 cursor 或阻塞 journal producer 为无界队列。

`WO-ITEM-24-008` 第一刀实现进程内 append-only Memory `AuditSinkPort` 与 best-effort Memory `TelemetrySinkPort`。`ref.id` 由 adapter 按该 WO §4 公式分配；幂等键为 `eventId + streamRef + sequence + projectionKind + schemaVersion`。未注入 Host durable sink 时不得把 Memory 成功称为 Host 安全证据。Host journal adapter 仍后置。

### CTR-ITEM-24-005 — redaction / privacy

`WO-ITEM-24-001-A` 冻结 `RedactionDenyClass` 闭集：`secret | credential | raw_prompt | reasoning | memory_body | artifact_body | mcp_body | local_path | http_auth | query_token`。schema 层对 payload 做 recursive own-enumerable object 扫描（含数组元素里的对象），拒绝 key：`secret,credential,password,authorization,apiKey,api_key,accessToken,refreshToken,rawPrompt,reasoning,absolutePath,filePath,cookie`；`private` 额外拒绝 `toolArguments,toolArgumentPreview,providerDiagnostics`。`{wrap:{secret:1}}` 的 expected 是 `OBS_PAYLOAD_REDACTED`，不是 ok。允许 payload 仅为 ITEM-04 `SafeEventValue` 边界内的 stable ref、枚举、大小、hash、计数、安全摘要与 `{redacted:true,class}` marker。private 输出必须是 standard 的真子集；redaction 不可由 Plugin/Hook 放宽，也不得改成只扫 payload root。正文 canary 扫描与生产 `RedactorPort` 归 `WO-ITEM-24-004-A`：`createRedactionService` / `redactSync` 先调用 `applySchemaRedaction`，再对 string leaf 做闭集字面子串扫描（PEM/`AKIA`+16/`sk-`+≥20/`SYSTEM PROMPT:`/`<thinking>`/绝对路径与 `file://`/`Bearer `/`Basic `/`access_token=`/`id_token=`/`refresh_token=`）。命中与 deny-key 均为 `OBS_PAYLOAD_REDACTED`，不得以 `{redacted:true,class}` 冒充 ok。`memory_body`/`artifact_body`/`mcp_body` 只走 deny-key + 合法 marker。`private` canary 表不得宽于 `standard`。

### CTR-ITEM-24-006 — mock

createObservabilityTestKit 提供 deterministic clock/id、bounded in-memory sinks、slow/failing/corrupt sink、redaction probes 与 replay stubs。Mock 与生产共享 event/error schemas、redactor 和 sink projection 策略；canonical sequence/cursor/backpressure fixture 必须来自 ITEM-04 test kit。未注入 durable sink 时不能把 audit 标为 durable。

### CTR-ITEM-24-007 — consumer

消费者为所有 application services、App UI/CLI、test harness、release gate 与 Artifact/Memory 的 ref-only integration。消费者不得依赖未知 payload 正文；未知 event type 必须可安全跳过并保留 cursor。Card renderer 归 App，card.action 由对应 application command 处理。`WO-ITEM-24-005` 的直接消费者是后继 ITEM-24 application（010 facade / 011 checker）与 focused test；App UI/CLI 不得 deep import `error-catalog-service.ts`，也不得把本页方法实现或命名为 public `listErrors`。

### CTR-ITEM-24-008 — version

事件新增 type 或 optional field 为 minor；删除/重解释字段、改变 redaction 或 sequence/cursor 语义为 major。消费者按 schemaVersion 解析；未知新版产生 safe unknown envelope。Eval fixture 固定 contract/model/tool refs，版本不兼容显式失败，不自动 latest。

### CTR-ITEM-24-009 — quality evidence

CompletionEvidence 只能引用实际生成的 test/change/operation receipts；缺证据必须列入 unresolved。Eval replay 默认禁止外部 side effect，并用 Mock/recorded terminal result；若请求 live side effect，必须另走 policy/approval，不可冒充 deterministic replay。

### CTR-ITEM-24-010 — pre-write secret scan decision

`SecretScannerPort.scan` 输入为 pending content/patch `ResultResourceRef`、target opaque ref、scanner ruleset exact ref、deadline 与 byte budget；输出 `allow | warn | block | unavailable`、finding classes/locations 的有界摘要、content/ruleset fingerprint 与 immutable decision receipt。默认发现 high-confidence credential/private-key/token 为 `block`；`warn` 的 override 必须经单独 one-shot approval，绑定同 content/target/ruleset hash。scanner unavailable、超预算或崩溃对 P0 file mutation fail closed；不得把完整 secret 写入 finding、event 或 error。ITEM-13 commit 只消费 receipt，不实现第二 scanner。

#### CTR-ITEM-24-010.1 ACT-ITEM-24-009-A classify only

本小节把写前扫描收成纯 Domain `classifySecretScanV1`。不实现 Port / ResultResource / ITEM-13 / override。

| 选择 | 裁决 |
|---|---|
| Port / ResultResource / ITEM-13 | **out of scope** |
| `warn` / override | **本刀不产出** |
| 原文进 finding | **禁止** |
| 009 整页 | **禁止标 ready** |

输入闭集恰好 `content`（string）。规则 `secret-scan-ruleset.v1`：PEM private-key 标记 → `private_key`；`AKIA[A-Z0-9]{16}` → `credential`；`sk-[A-Za-z0-9]{20,}` / `Bearer ` / `Basic ` → `token`。有 finding → `block`，否则 `allow`。UTF-8 长度 `>65536` → `unavailable`。finding 只有 `class,pathClass="body",start,end`（UTF-16 偏移）。

##### `FX-ITEM-24-007`

路径：`packages/sdk/test/item-24/fixtures/secret-scan-v1.json`。`fixtureId==="FX-ITEM-24-007"`。root 恰好 `schemaVersion,fixtureId,cases`。

| id | given | expected |
|---|---|---|
| `CAS-01-allow-plain` | 普通句子 | `allow`；`findings=[]` |
| `CAS-02-block-pem` | PEM private key 标记 | `block`；`class=private_key`；输出无 PEM 原文 |
| `CAS-03-block-akia` | `AKIA` + 16 | `block`；`class=credential`；输出无 AKIA 串 |
| `CAS-04-block-sk` | `sk-` + ≥20 | `block`；`class=token`；输出无 sk 串 |
| `NEG-01-extra-key` | extra | `OBS_EVENT_INVALID` |
| `NEG-02-oversize` | 65537 UTF-8 字节 | ok `unavailable`；`findings=[]` |

#### CTR-ITEM-24-010.2 / CTR-ITEM-24-013 ACT-ITEM-24-009-B Memory receipt

本小节在 classify 之后签发不可变 receipt。不实现 Port、ITEM-13 写闸、Grant 查找、Host journal。

| 选择 | 裁决 |
|---|---|
| ITEM-13 / Port / Host | **out of scope** |
| ResultResource / `/session/` | **禁止** |
| `overrideApprovalRef` | 只验 `ExactRef<"approval-grant">` 形状；缺省不产出 |
| `expiresAt` | 十进制 `expiresAtMs` 字符串，禁止 `Date` |
| 009 整页 | **禁止标 ready** |

`issueSecretScanDecisionV1` 输入闭集 `content,targetId,nowMs`。先 `classifySecretScanV1({content})`。fingerprint = `sha256Digest` of UTF-8 bytes：content / targetId / `secret-scan-ruleset.v1`。`ref.id` = `sha256Digest` of `contentFp\0targetFp\0rulesetFp`。`expiresAt` = `String(nowMs + 60_000)`。同三元组 → 同 `ref`。content 变 → fingerprint 与 ref 变。finding 仍无原文。

##### `FX-ITEM-24-008`

路径：`packages/sdk/test/item-24/fixtures/secret-scan-drift-v1.json`。`fixtureId==="FX-ITEM-24-008"`。

| id | given | expected |
|---|---|---|
| `CAS-01-allow-receipt` | plain | `allow`；有三 fingerprint 与 `ref` |
| `CAS-02-same-inputs-same-ref` | 同 CAS-01 再签发 | `ref` 相等 |
| `NEG-01-content-drift` | 改 content | `contentFingerprint` 与 `ref` 都变 |
| `NEG-02-extra-key` | extra | `OBS_EVENT_INVALID` |
| `NEG-03-block-no-plaintext` | PEM | `block`；JSON 无 PEM 原文 |

#### CTR-ITEM-24-010.3 ACT-ITEM-24-009 leftover Host-known 表

`WO-ITEM-24-009` leftover 领取 crate-internal Host-known decision 表（`CTR-ITEM-24-017`）。13-004 consume stub 仍 fail-closed 直到后继 leftover 接线 `lookup_secret_scan_allow`。生产 plant command / ResultResource pending / `warn` override **诚实 out of scope**。ITEM-02 无 secret-scan command。禁止把 009 整页标为已完成写闸。禁止 `009-C`。

### CTR-ITEM-24-017 leftover Host-known secret-scan decision 表（24-009 leftover）

`WO-ITEM-24-009` leftover 剩余唯一产品：process-private `SecretScanDecisionState` + `lookup_allow`。无 Tauri command。无 JS Port。Memory `issueSecretScanDecisionV1` 不是 Host 行。13-004 `file_write.rs` 不在本页。禁止 `009-C`。

- **Surface：** `crates/prologue-host-tauri/src/secret_scan.rs` 的 `SecretScanDecisionState`（`apply` / `lookup_allow` / `bind_transport` / `authority_for`）；`lib.rs` `mod secret_scan;` + `HostState.secret_scans` + handshake bind。无 public JS export。无 Tauri command。
- **输入 / 输出：** apply 闭集六键 `{schemaVersion:1, decisionId, revision, decision, expiresAtMs, idempotencyKey}` → 六键 snapshot `{schemaVersion, ref, decision, expiresAtMs, status}`（`status` 仅 `ready`）。`lookup_allow(authority, decisionId, revision, nowMs)`：恰好一行 `decision="allow"` 且 `nowMs < expiresAtMs` → Ok；否则 `SECRET_SCAN_REQUIRED`。illegal apply → `SECRET_SCAN_INPUT_INVALID` 且 persist=0。error/snapshot 无 content / PEM / token 原文。
- **稳定错误：** `SECRET_SCAN_REQUIRED` / `SECRET_SCAN_INPUT_INVALID` / `SECRET_SCAN_AUTHORITY_INVALID` / `SECRET_SCAN_UNAVAILABLE` / `SECRET_SCAN_IDEMPOTENCY_CONFLICT`。本缝不发 `SECRET_SCAN_BLOCKED` / `OBS_*`。
- **Mock / 消费方：** focused `FX-ITEM-24-015` + Rust `item_24_secret_scan`。真实消费者为后继 13-004 leftover；本页不改 `file_write.rs`。三 fingerprint 绑定见 `CTR-ITEM-24-020`。
- **版本：** `1`。新 command / 把 Memory receipt 当 Host 行 / `009-C` / 改 49/16 / 标 13-004 整页 ready 为 breaking。fingerprint bind 归 `CTR-ITEM-24-020`。

### CTR-ITEM-24-020 leftover Host-known fingerprint bind（24-009 leftover）

`WO-ITEM-24-009` leftover 剩余唯一产品：crate-internal 九键 apply 存储三 fingerprint + `lookup_allow_bound`。不改 `lookup_allow` 函数体。六键 apply 仍合法。无 Tauri command。13-004 `file_write.rs` 不在本页。禁止 `009-C`。不得占用 `CTR-ITEM-24-017` / `018` / `019`。

- **Surface：** `crates/prologue-host-tauri/src/secret_scan.rs#lookup_allow_bound` 与 `apply` 九键路径。无 public JS export。无 Tauri command。不改 `lib.rs`。
- **输入 / 输出：** apply 闭集九键 `{schemaVersion:1, decisionId, revision, decision, expiresAtMs, idempotencyKey, contentFingerprint, targetFingerprint, rulesetFingerprint}` → 既有六键 snapshot（不含 fingerprint / content）。`lookup_allow_bound(authority, decisionId, revision, nowMs, contentFingerprint, targetFingerprint, rulesetFingerprint)`：allow + 未过期 + 三 fingerprint 全等 → Ok；六键无指纹行 / 任一不等 / 缺行 / block / expired → `SECRET_SCAN_REQUIRED`。fingerprint 非 `sha256:` + 64 小写 hex（总长 71）或 extra-key → `SECRET_SCAN_INPUT_INVALID` 且 persist=0。error/snapshot 无 content / PEM / token 原文。
- **稳定错误：** 同 CTR-ITEM-24-017 五码。本缝不发 `SECRET_SCAN_BLOCKED` / `OBS_*`。
- **Mock / 消费方：** focused `FX-ITEM-24-017` + Rust `item_24_secret_scan`。FX-015 必须仍绿。真实消费者为后继 13-004 leftover（HOLD hash）；本页不改 `file_write.rs`。
- **版本：** `1`。改 `lookup_allow` 函数体 / 新 command / Host 算 HOLD 预像 / `009-C` / 改 49/16 / 标 13-004 整页 ready 为 breaking。

### CTR-ITEM-24-011 — direct requirement release check

release checker 每行固定 requirement ID/priority、owner Item、exact CTR/BEH、current Work Order id+revision/status、implementation refs、同一 Git revision 的 validation command/state，以及 required consumer/Host gate 与 disposition。P0 缺任一 CTR、BEH、非 `incomplete` WO、实现路径、`passed` 必跑命令或 required real consumer/Host gate 时 verdict=`fail`；P1/P2 只能是具名 gate、`not_required` 或 deferred，不能空缺。checker 直接读取当前 truth 并输出 stdout/CI summary，不生成第二份完成清单，也不修改 roadmap/Item 状态。

### CTR-ITEM-24-012 — public facade、projection 与 sink ports

```ts
interface DiagnosticsFacade {
  subscribe(input: DiagnosticSubscribeInput): AsyncIterable<SafeEvent>;
  listErrors(input: ErrorCatalogQuery): Promise<ErrorCatalogPage>;
  getOperationTrace(ref: ExactRef<"operation">): Promise<OperationTrace>;
  exportSafeBundle(input: DiagnosticExportInput): Promise<ResultResourceRef>;
  buildCompletionEvidence(input: CompletionEvidenceInput): Promise<CompletionEvidence>;
}

interface AuditSinkPort {
  append(input: AuditProjection): Promise<AuditAppendReceipt>;
  status(ref: ExactRef<"audit-append">): Promise<AuditAppendStatus>;
}

interface TelemetrySinkPort {
  emit(input: TelemetryProjection): Promise<TelemetryEmitReceipt>;
  health(): Promise<TelemetryHealth>;
}

interface RedactorPort {
  redact(input: RedactionInput): Promise<RedactionReceipt>;
}

interface SecretScannerPort {
  scan(input: SecretScanInput): Promise<SecretScanDecisionReceipt>;
}
```

Public input 不接受 owner/app/principal、raw event payload、sink object、secret pattern、filesystem path 或 arbitrary export path；Runtime 派生 owner，导出只返回 ResultResourceRef。ITEM-04 canonical journal 是 source truth；projector 以 `sourceEventRef + projectionKind + schemaVersion` 幂等，sink offset 不是公共/canonical cursor。

### CTR-ITEM-24-013 — SecretScanDecisionReceipt 的精确验证

```ts
type SecretScanDecisionReceipt = {
  ref: ExactRef<"secret-scan-decision">;
  targetRef: OpaqueWriteTargetRef;
  pendingContentRef: ResultResourceRef;
  contentFingerprint: string;
  targetFingerprint: string;
  rulesetRef: ExactRef<"secret-scan-ruleset">;
  rulesetFingerprint: string;
  decision: "allow" | "warn" | "block" | "unavailable";
  findingSummary: readonly SecretFindingSummary[];
  overrideApprovalRef?: ExactRef<"approval-grant">;
  expiresAt: string;
};
```

ITEM-24 是 scanner、ruleset 与 decision receipt 唯一 owner；ITEM-13 是唯一 P0 file commit consumer。commit 必须在 mutation queue 内、写入前验证 owner/target/pending bytes/ruleset/expiresAt fingerprints；receipt missing、expired、`block|unavailable`、target/content/ruleset drift 或 warn 缺 same-hash one-shot override 时文件 write count=0。scanner 不获得 arbitrary filesystem read：只读取已授权 pending ResultResource；locations 为 field/path-class + bounded range，永不含匹配原文。

当前落地：009-B Memory 半边无 `pendingContentRef` / `warn` / `overrideApprovalRef`。Host-known 表 + unbound `lookup_allow` 已交付。三 fingerprint 绑定见 `CTR-ITEM-24-020`。13-004 leftover 已消费 HOLD `stored_text` hash（`CTR-ITEM-13-063`）。生产 plant / warn override 仍开。不得把 Memory 行写成 Host journal。

### CTR-ITEM-24-014 — audit gate、privacy 与 failure ownership

critical audit kinds 固定包含 `host_handshake`、`credential_lifecycle`、policy deny/grant、approval decision、Effect prepare/dispatch/terminal/reconcile、secret-scan decision/override、secure delete/key destroy、migration/cutover、release verdict。每个 application owner 在自己 commit contract 中声明 `auditBeforeCommit | auditAfterCommitRecoverable`；ITEM-24 不擅自改变业务事务顺序。`auditBeforeCommit` 无 durable receipt 时业务写/dispatch=0；`auditAfterCommitRecoverable` 可由 ITEM-04 source event幂等补投影，不能把 telemetry 成功当 audit durable。

private profile 只比 standard 更少，不允许 custom profile 扩大默认 allowlist。unknown domain event/error 投影成 bounded unknown envelope并保留 source ref/cursor；错误 code语义仍由 domain owner，catalog 只能索引/验证 uniqueness/shape/retry/reconcile metadata。

### CTR-ITEM-24-015 — direct-check determinism、freshness 与 release states

direct-check 输入固定 current requirements、Item docs、Work Order、implementation refs、validation argv/result 和 Git revision；row key=`requirementId + ownerItem + ctrId + behId + workOrderId`，按 UTF-8 lexical canonical sort。Validation state closed union=`passed | failed | not_run | not_required`；required row 只有在 source 与 test result 属于同一 Git revision 且 state=`passed` 时闭合。输入 bytes、command 或 revision 变化必须重新运行，旧结果不自动沿用。

release verdict closed union=`pass | fail | blocked-decision | blocked-capability`：P0 只能在 current direct checks 与 required real consumer/Host gate 全部通过后 pass；决策/环境阻塞必须具名，不可归为 pass；P1/P2 `gated|deferred|not_required` 只说明 scope，不冒充 implemented。相同 current inputs 产生 byte-stable rows/digest。改变 redaction、critical audit、scan fail-closed、validation freshness 或 release verdict 需 major/security/governance review。

### CTR-ITEM-24-016 Memory OBS module（010-A）

`WO-ITEM-24-010-A` 只拥有 source-internal `createMemoryObservabilityModule`。不激活 public，不实现 Eval/Card，不把 009 整页标 ready。

- **Surface：** `packages/sdk/src/observability/adapters/memory-observability-module.ts#createMemoryObservabilityModule`。无 public export。
- **输入 / 输出：** `()` → frozen `{ redactor, catalog, audit, telemetry, secretScanner }`，分别委托已验收 factory。
- **稳定错误：** 无新码。
- **Mock / 消费方：** focused `FX-ITEM-24-016`。后继 010-B。Memory ≠ Host。
- **版本：** `1`。加入 Eval/Card 或 public export 为 breaking。

## CTR-ITEM-24-017 Privacy-profile domain（001-C）

`WO-ITEM-24-001-C` 已验收 `classifyPrivacyProfileV1` 的二字面。不实现 private 子集 redaction、Eval/Card 或 Host。

- **Surface：** `packages/sdk/src/observability/core/domain/privacy-profile.ts#classifyPrivacyProfileV1`。无 public export。
- **输入 / 输出：** closed `{ privacy }` → frozen `{ privacy }`。
- **稳定错误：** `OBS_EVENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-24-012`。后继 001-A projector / 004-A redactor。
- **版本：** `1`。private 子集 redaction / 001-B / 009 整页进入本切片为 breaking。

## CTR-ITEM-24-018 Audit-gate domain（001-D）

`WO-ITEM-24-001-D` 已验收 `classifyAuditGateV1` 的二字面。不实现 before-commit 写闸、Eval/Card 或 Host。

- **Surface：** `packages/sdk/src/observability/core/domain/audit-gate.ts#classifyAuditGateV1`。无 public export。
- **输入 / 输出：** closed `{ auditGate }` → frozen `{ auditGate }`。
- **稳定错误：** `OBS_EVENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-24-013`。后继 001-A projector / 008 sink。
- **版本：** `1`。before-commit 写闸 / 001-B / 009 整页进入本切片为 breaking。

## CTR-ITEM-24-019 Critical-audit-kind domain（001-E）

`WO-ITEM-24-001-E` 已验收 `classifyCriticalAuditKindV1` 的 15 字面。不从 `kind` 推断，不实现 Host handshake。

- **Surface：** `packages/sdk/src/observability/core/domain/audit-kind.ts#classifyCriticalAuditKindV1`。无 public export。
- **输入 / 输出：** closed `{ auditKind }` → frozen `{ auditKind }`。
- **稳定错误：** `OBS_EVENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-24-014`。后继 001-A projector / 008 sink。
- **版本：** `1`。从 kind 推断 / 001-B / 009 整页进入本切片为 breaking。

## CTR-ITEM-24-021 Observability module-local core（014）

`WO-ITEM-24-014` 把已验收 Domain/Application/Port 收入 `observability/core/{domain,application,ports,index.ts}`。Memory sink 留在 adapters。不改变 projection/redaction/catalog/scan/sink 行为与错误码；无 public export、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/observability/core/index.ts`。既有文件改挂 `core/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-24 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters 为 breaking。

### CTR-ITEM-24-022 — OBS-M2 direct gate

`M2GateReceiptV1`绑定current Git revision、mandatory requirement/Contract rows、exact command result、evidence kind与receipt digest。`pass`当且仅当mandatory rows全pass、M2 review Blocker/P1为0、clean tarball consumer current；missing/failed/stale/wrong revision、Mock-only Host claim、workspace link/deep import或facade unbound均fail。optional real Provider/Tauri可`not_run`但必须说明且不能替代mandatory证据。RC/clean-consumer因toolchain不可用记`not_run`，不得记pass；overall在mandatory存在`not_run`且无`fail`时为`not_run`。

- **Surface：** `scripts/verify-m2-gate.mjs#buildM2GateReceiptV1` / `judgeM2GateReceiptV1` / `M2_GATE_ROW_CATALOG`。无 public SDK export。
- **输入 / 输出：** 冻结 18 行 catalog + current `git rev-parse HEAD` + review Blocker/P1。输出 closed `{schemaVersion,revision,state,rows,receiptDigest}`；row 闭集 `{id,contractId,requirementId,command,kind,evidenceKind,result,revision,reasonCode}`。`receiptDigest` 绑定 tag `prologue-m2-gate-receipt-v1`。
- **稳定错误：** `M2_GATE_RECEIPT_INVALID`。不新增 `OBS_*`。
- **Mock / 消费方：** focused `packages/sdk/test/governance/m2-release-gate.test.ts`。Memory/TestKit 不得替代 Host/Provider/consumer 行。
- **版本：** `1`。改 18 行 catalog、闭集键、digest tag 或把 optional Host 计为 pass 为 breaking。

### CTR-ITEM-24-023 — OBS-M3 direct gate

`M3GateReceiptV1`绑定current Git revision、mandatory M3 source/composition/consumer rows、exact command result、evidence kind与receipt digest。`pass`当且仅当mandatory rows全pass、M3 review Blocker/P1为0、clean tarball 三 specifier implemented；missing/failed/stale/wrong revision、Mock-only Host claim、workspace link/deep import或`local_agent` facade unbound均fail。optional real Provider/Tauri可`not_run`但必须说明且不能替代mandatory证据。RC/clean-consumer因toolchain不可用记`not_run`，不得记pass；overall在mandatory存在`not_run`且无`fail`时为`not_run`。不声称 execute / 全系统 Tool 集闭合。不得占用 CTR-ITEM-24-022。

- **Surface：** `scripts/verify-m3-gate.mjs#buildM3GateReceiptV1` / `judgeM3GateReceiptV1` / `M3_GATE_ROW_CATALOG`。无 public SDK export。
- **输入 / 输出：** 冻结 21 行 catalog + current `git rev-parse HEAD` + review Blocker/P1。输出 closed `{schemaVersion,revision,state,rows,receiptDigest}`；row 闭集 `{id,contractId,requirementId,command,kind,evidenceKind,result,revision,reasonCode}`。`receiptDigest` 绑定 tag `prologue-m3-gate-receipt-v1`。
- **稳定错误：** `M3_GATE_RECEIPT_INVALID`。不新增 `OBS_*`。
- **Mock / 消费方：** focused `packages/sdk/test/governance/m3-release-gate.test.ts` / `FX-ITEM-24-018`。Memory/TestKit 不得替代 Host/Provider/consumer 行。
- **版本：** `1`。改 21 行 catalog、闭集键、digest tag 或把 optional Host 计为 pass 为 breaking。后继 `CTR-ITEM-24-024` **不** supersede 本条 catalog。

### CTR-ITEM-24-024 — OBS-M3 inspect leftover-pin Runtime Core

`WO-ITEM-24-017` 唯一 leftover-pin `inspectM3Redlines`：要求 `createM3StartSourceV1`；`workspaceLink` leftover-pin `(?:^|[^A-Za-z])(?:file|workspace):`。不改 21 行 catalog。不声称 execute。不占用 CTR-ITEM-24-022。

- **Surface：** `scripts/verify-m3-gate.mjs#inspectM3Redlines`。
- **输入 / 输出：** 三源码字符串。`facadeBound` / `workspaceLink` / `deepImport` 布尔。
- **稳定错误：** inspect 失败仍 `FACADE_UNBOUND` / `WORKSPACE_LINK` / `DEEP_IMPORT`。
- **Mock / 消费方：** focused `FX-ITEM-24-019`。24-016 judge 回归。
- **版本：** `1`。去掉 startSource 要求、恢复裸 `includes("file:")` 为 breaking。本条 **不** supersede CTR-ITEM-24-023 catalog。
