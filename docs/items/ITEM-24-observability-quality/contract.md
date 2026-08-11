# ITEM-24 Observability / Quality 合同

## 合同版本

Contract version: 1.1.0-draft。canonical event、audit event、Card 与 Completion Evidence 各有 schemaVersion；公共 diagnostics facade 遵循 @prologue/sdk semver。1.1 将发布治理收敛为 current docs/code/tests/Git/CI 的直接检查，不新增独立完成状态。

## 公共类型草案

~~~ts
type SafeEvent = {
  schemaVersion: "1";
  sourceEventRef: ExactRef<"event">;
  operationRef?: ExactRef<"operation">;
  attemptRef?: ExactRef<"attempt">;
  sequence: number;
  cursor: string;
  occurredAt: string;
  type: string;
  privacy: "standard" | "private";
  payload: BoundedSafePayload;
};

type CompletionEvidence = {
  operationRef: ExactRef<"operation">;
  claims: readonly EvidenceClaim[];
  testReceiptRefs: readonly string[];
  changeRefs: readonly ExactRef[];
  unresolved: readonly EvidenceGap[];
};
~~~

## 条款

`SafeEvent.sequence/cursor` 原样投影 ITEM-04 canonical event identity；本 Item 不分配 eventId、sequence 或 cursor，也不持久化第二 journal。

### CTR-ITEM-24-001 — input

projector 接受 ITEM-04 已提交的 canonical event ref/envelope、TraceContext、redaction class 与 sink durability requirement；runtime.diagnostics 提供 subscribe、listErrors、getOperationTrace、exportSafeBundle。Eval 接受 exact fixture ref 与 replay policy；Card action 输入必须含 cardRef、actionId、expectedRevision 和 idempotencyKey。

### CTR-ITEM-24-002 — output

projection 返回 sourceEventRef、原 sequence/cursor 与 sink receipt；subscribe 返回有界 SafeEvent stream 和 ITEM-04 resume cursor。diagnostic export 返回 ResultResourceRef，不内联大日志。Eval 返回 replay Operation/compare receipt；Card 返回声明式 schema，无渲染；Completion Evidence 返回 claims、具体 receipt refs 和 unresolved gaps，不能只返回布尔 completed。

### CTR-ITEM-24-003 — error

稳定错误码至少包括 OBS_EVENT_INVALID、OBS_PAYLOAD_REDACTED、OBS_SINK_BACKPRESSURE、OBS_AUDIT_UNAVAILABLE、OBS_AUDIT_CORRUPT、OBS_EXPORT_DENIED、OBS_FIXTURE_INCOMPATIBLE、OBS_REPLAY_EXTERNAL_EFFECT_DENIED、OBS_CARD_ACTION_INVALID、OBS_EVIDENCE_INCOMPLETE。错误本身也必须经过 redactor。每个领域 Item 拥有其错误 code/语义；ITEM-02 只拥有公共 `PrologueError` shape；本 Item 只拥有可查询的聚合 catalog、safe projection 与 release coverage，不得重定义领域错误。

### CTR-ITEM-24-004 — durability 与 backpressure

AuditSinkPort append 是关键安全事实的 durable gate；写入失败时相应 approval/effect commit 按 policy fail closed。TelemetrySinkPort 为 best effort，失败记录 health 但不改业务终态。ITEM-04 保证每个 Operation sequence 与 cursor；本 Item 的 sink queue 可丢弃 best-effort telemetry 并报告 sink gap，但不得制造 canonical event gap、改变 cursor 或阻塞 journal producer 为无界队列。

### CTR-ITEM-24-005 — redaction / privacy

RedactorPort 的默认 deny classes 包括 secret、credential、raw prompt、reasoning、Memory/Artifact/MCP 正文、本机路径、HTTP auth/query token。允许 payload 仅为 stable ref、枚举、大小、hash、计数与安全摘要。private 模式进一步移除 reasoning category、tool argument previews 与 provider diagnostics；redaction 不可由 Plugin/Hook 放宽。

### CTR-ITEM-24-006 — mock

createObservabilityTestKit 提供 deterministic clock/id、bounded in-memory sinks、slow/failing/corrupt sink、redaction probes 与 replay stubs。Mock 与生产共享 event/error schemas、redactor 和 sink projection 策略；canonical sequence/cursor/backpressure fixture 必须来自 ITEM-04 test kit。未注入 durable sink 时不能把 audit 标为 durable。

### CTR-ITEM-24-007 — consumer

消费者为所有 application services、App UI/CLI、test harness、release gate 与 Artifact/Memory 的 ref-only integration。消费者不得依赖未知 payload 正文；未知 event type 必须可安全跳过并保留 cursor。Card renderer 归 App，card.action 由对应 application command 处理。

### CTR-ITEM-24-008 — version

事件新增 type 或 optional field 为 minor；删除/重解释字段、改变 redaction 或 sequence/cursor 语义为 major。消费者按 schemaVersion 解析；未知新版产生 safe unknown envelope。Eval fixture 固定 contract/model/tool refs，版本不兼容显式失败，不自动 latest。

### CTR-ITEM-24-009 — quality evidence

CompletionEvidence 只能引用实际生成的 test/change/operation receipts；缺证据必须列入 unresolved。Eval replay 默认禁止外部 side effect，并用 Mock/recorded terminal result；若请求 live side effect，必须另走 policy/approval，不可冒充 deterministic replay。

### CTR-ITEM-24-010 — pre-write secret scan decision

`SecretScannerPort.scan` 输入为 pending content/patch `ResultResourceRef`、target opaque ref、scanner ruleset exact ref、deadline 与 byte budget；输出 `allow | warn | block | unavailable`、finding classes/locations 的有界摘要、content/ruleset fingerprint 与 immutable decision receipt。默认发现 high-confidence credential/private-key/token 为 `block`；`warn` 的 override 必须经单独 one-shot approval，绑定同 content/target/ruleset hash。scanner unavailable、超预算或崩溃对 P0 file mutation fail closed；不得把完整 secret 写入 finding、event 或 error。ITEM-13 commit 只消费 receipt，不实现第二 scanner。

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

### CTR-ITEM-24-014 — audit gate、privacy 与 failure ownership

critical audit kinds 固定包含 policy deny/grant、approval decision、Effect prepare/dispatch/terminal/reconcile、secret-scan decision/override、secure delete/key destroy、migration/cutover、release verdict。每个 application owner 在自己 commit contract 中声明 `auditBeforeCommit | auditAfterCommitRecoverable`；ITEM-24 不擅自改变业务事务顺序。`auditBeforeCommit` 无 durable receipt 时业务写/dispatch=0；`auditAfterCommitRecoverable` 可由 ITEM-04 source event幂等补投影，不能把 telemetry 成功当 audit durable。

private profile 只比 standard 更少，不允许 custom profile 扩大默认 allowlist。unknown domain event/error 投影成 bounded unknown envelope并保留 source ref/cursor；错误 code语义仍由 domain owner，catalog 只能索引/验证 uniqueness/shape/retry/reconcile metadata。

### CTR-ITEM-24-015 — direct-check determinism、freshness 与 release states

direct-check 输入固定 current requirements、Item docs、Work Order、implementation refs、validation argv/result 和 Git revision；row key=`requirementId + ownerItem + ctrId + behId + workOrderId`，按 UTF-8 lexical canonical sort。Validation state closed union=`passed | failed | not_run | not_required`；required row 只有在 source 与 test result 属于同一 Git revision 且 state=`passed` 时闭合。输入 bytes、command 或 revision 变化必须重新运行，旧结果不自动沿用。

release verdict closed union=`pass | fail | blocked-decision | blocked-capability`：P0 只能在 current direct checks 与 required real consumer/Host gate 全部通过后 pass；决策/环境阻塞必须具名，不可归为 pass；P1/P2 `gated|deferred|not_required` 只说明 scope，不冒充 implemented。相同 current inputs 产生 byte-stable rows/digest。改变 redaction、critical audit、scan fail-closed、validation freshness 或 release verdict 需 major/security/governance review。
