# WO-ITEM-24-001-A 核心投影 schema

> 这是本 Work Order 的唯一开工入口。实现者只读本页、下列 current source 与本任务将创建的三文件；不得从相邻 WO、聊天或尚未冻结的 ITEM-24 后继猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-001` 第一刀 |
| Design anchor / revision | `core-projection-schema-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 7/7；review Blocker/P1=`0/0`。无 I/O、无 event.ts import、无 sourceEventRef。
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-24 Observability Domain |
| Contract / Behavior | `CTR-ITEM-24-001/003/005`；消费 `CTR-ITEM-04-003`、`CTR-ITEM-02-001`；`BEH-ITEM-24-002/004/007` |
| 已完成前置 | `WO-ITEM-04-005`、`WO-ITEM-02-001`、`WO-ITEM-02-002-D` 均 `done/accepted` |
| 解锁消费者 | `WO-ITEM-24-002-A`、`WO-ITEM-24-003`、`WO-ITEM-24-004-A`、`WO-ITEM-24-005` |
| 迁移分类 | `全新实现`；identity/error grammar `借鉴` ITEM-04 `event.ts` 与 ITEM-02 `RuntimeHostError` shape，禁止 vendor-in Adeptify/Nexus |

## 1. 功能与目标

给当前 M2 纵切一份可共享的纯 Domain 投影合同：把已提交的 ITEM-04 canonical event **原样抄身份** 成有界 SafeEvent / Audit 值，并冻结 redaction class 与 ITEM-24 自有错误 catalog 行。diagnostics/audit 不能另造 eventId、sequence、cursor，也不能把 secret/path/prompt/reasoning 写进投影。

**本次唯一交付（无 I/O）：**

- `packages/sdk/src/observability/domain/schemas.ts`
- `packages/sdk/test/item-24/fixtures/core-schema-v1.json`（`FX-ITEM-24-011`）
- `packages/sdk/test/item-24/core-schema.test.ts`

### 1.1 明确非目标

- 不实现 Port、sink、subscribe、export、redactor 扫描、secret-scan、release checker、Eval/Card/CompletionEvidence、TestKit、`runtime.diagnostics`、composition 或 `scripts/quality/**`。
- 不创建第二 journal / trace / acceptance archive，不计算 source checksum，不维护独立完成状态。
- 不声明 `ExactRef<"event">`，不声明/接受/输出 `sourceEventRef`，不重算 ITEM-04 event digest，不聚合外域错误码。
- 不把 O-05 隐私 API、S-10 Session privacy 或正文 canary 扫描当成本切片；`privacy` 只是投影字段。独立切片 [`WO-ITEM-24-001-C`](./WO-ITEM-24-001-C.md) 已验收 `PrivacyProfile` 二字面。独立切片 [`WO-ITEM-24-001-D`](./WO-ITEM-24-001-D.md) 已验收 `AuditGate` 二字面。独立切片 [`WO-ITEM-24-001-E`](./WO-ITEM-24-001-E.md) 已验收 `CriticalAuditKind` 15 字面。本页状态不变。
- 不改 package export / API Report，不写其他 Item。

## 2. 必要背景与系统边界

OBS-M2 要验证「canonical refs 不变、error owner 唯一、Host/Effect/Policy audit 可追」。当前缺的是 **值类型**。secret-scan schema 归 `WO-ITEM-24-009`；direct-check schema 归 `WO-ITEM-24-011`；Eval/Card 归 `WO-ITEM-24-001-B`。

`observability/domain` 只能依赖同域 domain 或 kernel。本任务 **禁止** import `session/domain/event.ts`；只 type-import `kernel/identity.ts` 的 `ExactRef`，并把 ITEM-04 accepted grammar 写成 isomorphic copy。ITEM-04 仍是 event identity 唯一语义 owner；本文件漂移必须停工 `contract_review_required`。

| Current source | 本任务只消费 |
|---|---|
| `packages/sdk/src/session/domain/event.ts` | accepted identity grammar：eventId / streamRef / sequence / cursor / kind / SafeEventValue 边界；禁止 production import |
| `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` 唯一 declaration |
| `packages/sdk/src/kernel/runtime-error.ts` | public error **shape** 参考：`code/retry/recovery/safeRef?/causeRef?`，`message===code`；不得声明第二 `PrologueError` |

执行前确认上述路径为 regular file、owner 未变、无其他 writer 占用 `packages/sdk/src/observability/**`。不使用 raw SHA pin。

## 3. 架构位置与调用链

```text
ITEM-04 CanonicalEvent（已提交；本任务不写）
→ 后继 application projector（WO-003；本任务不写）
→ projectSafeEvent / projectAudit / projectUnknownEnvelope   # 本任务，pure
→ 后继 Audit/Telemetry/Redactor Port（WO-002/004/008）
→ 后继 diagnostics facade（WO-010）

unknown catalog rows
→ validateErrorCatalogEntry / indexErrorCatalog               # 本任务，pure
→ 后继聚合 catalog（WO-005）
```

| 函数 | 输入 → 输出 | 副作用 |
|---|---|---|
| `projectSafeEvent` | closed `{privacy,event}` → frozen `SafeEventProjectionV1` 或 error verdict | 0 |
| `projectAudit` | closed `{privacy,event,auditKind,auditGate}` → frozen `AuditProjectionV1` 或 error | 0 |
| `projectUnknownEnvelope` | closed `{privacy,event}` → identity-only envelope | 0 |
| `validateBoundedSafePayload` | closed `{privacy,payload}` → copied payload 或 `OBS_PAYLOAD_REDACTED` | 0 |
| `validateErrorCatalogEntry` | unknown row → frozen `ErrorCatalogEntryV1` 或 error | 0 |
| `indexErrorCatalog` | unknown dense array → frozen `ErrorCatalogIndexV1` 或 error | 0 |
| `listOwnedErrorCatalogEntries` | 无参数 → `{status:"ok",value: OWNED_CATALOG_V1}` | 0 |

## 4. 技术逻辑

### 4.1 唯一 source export

`schemas.ts` 只允许下列 type/function；禁止 class/default/barrel、禁止 runtime import 除 `ExactRef` 以外的任何模块（`ExactRef` 必须 `import type`）。不得 import `/session/`、`/host/`、`/ports/`、`/application/`、`fs`、`crypto`、`Date`。源码标识符不得出现 `sourceEventRef`。CTR-012 现写的 projector 幂等键 `sourceEventRef + projectionKind + schemaVersion` 留待后继 projector WO 纠偏为 `source.eventId + source.streamRef + source.sequence + projectionKind + schemaVersion`；本切片不得为对齐 CTR-012 增加该字段，也不得改其他 Item。

```ts
export type PrivacyProfile = "standard" | "private";
export type ObservabilityProjectionKind =
  | "safe_event" | "audit" | "telemetry" | "unknown_envelope";
export type CriticalAuditKind =
  | "host_handshake" | "credential_lifecycle"
  | "policy_deny" | "policy_grant" | "approval_decision"
  | "effect_prepare" | "effect_dispatch" | "effect_terminal" | "effect_reconcile"
  | "secret_scan_decision" | "secret_scan_override"
  | "secure_delete" | "key_destroy" | "migration_cutover" | "release_verdict";
export type AuditGate = "auditBeforeCommit" | "auditAfterCommitRecoverable";
export type RedactionDenyClass =
  | "secret" | "credential" | "raw_prompt" | "reasoning"
  | "memory_body" | "artifact_body" | "mcp_body"
  | "local_path" | "http_auth" | "query_token";
export type RedactedMarkerV1 = Readonly<{
  readonly redacted: true;
  readonly class: RedactionDenyClass | "unknown_payload";
}>;
export type CanonicalEventIdentityV1 = Readonly<{
  readonly eventId: string;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
}>;
export type BoundedSafePayloadV1 =
  | null | boolean | number | string
  | readonly BoundedSafePayloadV1[]
  | Readonly<{ readonly [key: string]: BoundedSafePayloadV1 }>;
export type SafeEventProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "safe_event";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly payload: BoundedSafePayloadV1;
  readonly payloadSchemaVersion: number;
  readonly digest: `sha256:${string}`;
  readonly prevDigest: `sha256:${string}` | null;
}>;
export type AuditProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "audit";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly auditKind: CriticalAuditKind;
  readonly auditGate: AuditGate;
  readonly payload: BoundedSafePayloadV1;
}>;
export type UnknownEnvelopeV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "unknown_envelope";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly cursor: string;
  readonly occurredAtMs: number;
  readonly payload: RedactedMarkerV1;
}>;
export type TelemetryProjectionV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "telemetry";
  readonly privacy: PrivacyProfile;
  readonly source: CanonicalEventIdentityV1;
  readonly kind: string;
  readonly health: "ok" | "degraded" | "gap";
}>;
export type ObservabilityErrorCode =
  | "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED" | "OBS_SINK_BACKPRESSURE"
  | "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT" | "OBS_EXPORT_DENIED"
  | "OBS_FIXTURE_INCOMPATIBLE" | "OBS_REPLAY_EXTERNAL_EFFECT_DENIED"
  | "OBS_CARD_ACTION_INVALID" | "OBS_EVIDENCE_INCOMPLETE";
export type ErrorCatalogEntryV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly code: string;
  readonly ownerItem: string;
  readonly retry: string;
  readonly recovery: string;
  readonly reconcile: "none" | "fail_closed" | "reconciliation_required" | "unresolved";
  readonly safeMessageKind: "code-equals-message";
}>;
export type ErrorCatalogIndexV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly byCode: { readonly [code: string]: ErrorCatalogEntryV1 };
}>;
export type ObservabilityDomainVerdict<T> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED" }>;

export function projectSafeEvent(input: unknown): ObservabilityDomainVerdict<SafeEventProjectionV1>;
export function projectAudit(input: unknown): ObservabilityDomainVerdict<AuditProjectionV1>;
export function projectUnknownEnvelope(input: unknown): ObservabilityDomainVerdict<UnknownEnvelopeV1>;
export function validateBoundedSafePayload(input: unknown): ObservabilityDomainVerdict<BoundedSafePayloadV1>;
export function validateErrorCatalogEntry(input: unknown): ObservabilityDomainVerdict<ErrorCatalogEntryV1>;
export function indexErrorCatalog(input: unknown): ObservabilityDomainVerdict<ErrorCatalogIndexV1>;
export function listOwnedErrorCatalogEntries(): ObservabilityDomainVerdict<readonly ErrorCatalogEntryV1[]>;
```

`TelemetryProjectionV1` 只声明，不提供 validate/project。ok verdict 恰好 `{status:"ok",value}`；error verdict 恰好 `{status:"error",code}`，无 message/cause/原值。

### 4.2 Identity copy（禁止第二 identity）

`event` 必须是 `Object.prototype` 闭集，required keys 恰好：

`schemaVersion,eventId,streamRef,sequence,occurredAtMs,kind,safePayload,payloadSchemaVersion,prevDigest,digest,cursor`

optional keys 仅 `operationRef,attemptRef`。拒绝 extra/symbol/inherited/accessor/array/Proxy/`undefined` 显式值。

Grammar 必须与 accepted `event.ts` isomorphic：

- `schemaVersion === 1`
- `eventId`：UTF-8 1..128 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`
- `streamRef/operationRef/attemptRef`：plain `{kind,id,revision}`；kind 分别恰好 `event-stream` / `operation` / `attempt`；`id` UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`；`revision` 整数 `1..2147483647` 且 `!Object.is(-0)`
- `sequence` 见 §4.2.1
- `occurredAtMs`：safe integer `>=0`，拒绝 `-0`
- `kind`：UTF-8 1..128 且 `^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$`
- `payloadSchemaVersion`：整数 `1..2147483647`，拒绝 `-0`
- `digest` / 非 null `prevDigest`：`^sha256:[a-f0-9]{64}$`；本切片不重算 ITEM-04 digest
- `cursor`：非空且 `^[A-Za-z0-9_-]+$`
- payload 边界与 `event.ts` 相同：depth≤8、nodes≤512、array≤256、object keys≤128、string UTF-8 ≤4096、key UTF-8 1..128、JSON 编码 ≤16384；number 仅 safe integer，`-0` 规范为 `0`

禁止输出 `sourceEventRef`、ISO `occurredAt`、`type`、`sequence:number`。输出 `source` 必须逐字段等于输入 identity（sequence 按 §4.2.1 相等）；任何改写都是 `OBS_EVENT_INVALID`。`projectAudit` 的 `auditKind`/`auditGate` 必须原样抄输入闭集枚举，不得从 `kind` 推断。

控制顺序：

1. `readClosed` 请求对象。`projectSafeEvent`/`projectUnknownEnvelope` 恰好 `{privacy,event}`；`projectAudit` 恰好 `{privacy,event,auditKind,auditGate}`；`validateBoundedSafePayload` 恰好 `{privacy,payload}`。失败 → `OBS_EVENT_INVALID`。
2. `privacy ∈ {standard,private}`；`projectAudit` 再校验 `auditKind`/`auditGate` 闭集。失败 → `OBS_EVENT_INVALID`。
3. 校验/抄 event identity 与 required shape。失败 → `OBS_EVENT_INVALID`。
4. `projectSafeEvent`/`projectAudit`/`validateBoundedSafePayload` 走 §4.3。`projectUnknownEnvelope` **不**扫描 deny-key、**不**抄 `safePayload`；只要 identity/shape 合法（`safePayload` 键必须存在）就输出 marker `{redacted:true,class:"unknown_payload"}`。
5. 组装冻结投影；返回 ok。

#### 4.2.1 Decimal sequence equality

运行时类型 `CanonicalEventIdentityV1.sequence` 与全部 ok 投影的 `source.sequence` 必须是 `bigint`，禁止 number、禁止输出 string。

输入 `event.sequence` 只接受：

- runtime `bigint`，值 ∈ `1n..9223372036854775807n`；或
- 十进制字符串，恰好匹配 `^[1-9][0-9]*$`，且 `BigInt(s)` 后落入同一闭区间。

一律拒绝：JSON number（含 `1`）、`0`/`0n`/`"0"`、前导零 `"01"`、符号/小数/科学计数/hex、空串、超过 `9223372036854775807n`。`sequence===1n` 当且仅当 `prevDigest===null`。

相等：先按上款 coerce 到 bigint，再 `===`。fixture / JSON-normalize 只写十进制字符串，比较前必须 coerce；不得经 `Number`。

### 4.3 Redaction

deny-key 扫描深度选定 **recursive own-enumerable objects**（禁止 root-only）。

`STANDARD_DENY_KEYS` 恰好：

`secret,credential,password,authorization,apiKey,api_key,accessToken,refreshToken,rawPrompt,reasoning,absolutePath,filePath,cookie`

`PRIVATE_EXTRA_DENY_KEYS` 恰好：`toolArguments,toolArgumentPreview,providerDiagnostics`（不再重复 `reasoning`）。`private` deny 集 = standard ∪ extra；因此 private 允许集是 standard 的真子集。

扫描规则：按 SafeEventValue 同一 depth/node 上限走访。每个 `Object.prototype` 对象的 own enumerable 字符串 key 若命中当前 profile 的 deny 集 → `OBS_PAYLOAD_REDACTED`，不得把原值拷进任何 ok payload。数组只走访 index 元素（元素为对象则继续）。不走 inherited / symbol / accessor。超界或非闭集 prototype → `OBS_EVENT_INVALID`（先于 deny）。本切片不做字符串 canary。

冻结例子：`{wrap:{secret:1}}` 在 standard 与 private 均为 `{status:"error",code:"OBS_PAYLOAD_REDACTED"}`，不是 ok。`{redacted:true,class}` 仅允许 4.1 的 marker class。

### 4.4 Catalog

`listOwnedErrorCatalogEntries()` 无参数；永远 `{status:"ok",value}`，`value` 恰好下面 `OWNED_CATALOG_V1` **表序** 10 行（不是 code 字典序）、code 唯一、全部 `ownerItem==="ITEM-24"`、`safeMessageKind==="code-equals-message"`。

```json
[
  {"schemaVersion":1,"code":"OBS_EVENT_INVALID","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_PAYLOAD_REDACTED","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_SINK_BACKPRESSURE","ownerItem":"ITEM-24","retry":"same_input","recovery":"retry_with_current_state","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_AUDIT_UNAVAILABLE","ownerItem":"ITEM-24","retry":"after_restart","recovery":"reopen_runtime","reconcile":"fail_closed","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_AUDIT_CORRUPT","ownerItem":"ITEM-24","retry":"never","recovery":"manual_storage_repair","reconcile":"fail_closed","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_EXPORT_DENIED","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_FIXTURE_INCOMPATIBLE","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_REPLAY_EXTERNAL_EFFECT_DENIED","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_CARD_ACTION_INVALID","ownerItem":"ITEM-24","retry":"never","recovery":"fix_input","reconcile":"none","safeMessageKind":"code-equals-message"},
  {"schemaVersion":1,"code":"OBS_EVIDENCE_INCOMPLETE","ownerItem":"ITEM-24","retry":"never","recovery":"retry_with_current_state","reconcile":"unresolved","safeMessageKind":"code-equals-message"}
]
```

`validateErrorCatalogEntry`：闭集 keys 恰好 `schemaVersion,code,ownerItem,retry,recovery,reconcile,safeMessageKind`；`schemaVersion===1`；`safeMessageKind==="code-equals-message"`；`reconcile` 属 4.1 闭集；`code` `^[A-Z][A-Z0-9_]{1,63}$`；`ownerItem` `^ITEM-(?:0[1-9]|[12][0-9]|3[0-6])$`；`retry`/`recovery` `^[a-z][a-z0-9_]{0,31}$`。本切片不解释外域 token。

`indexErrorCatalog(input)`：`input` 必须是 `Array.prototype` 稠密数组（拒绝 sparse / 非数组 / 非 index+`length` own keys）。逐元 `validateErrorCatalogEntry`；任一元失败或重复 `code` → `OBS_EVENT_INVALID`，不返回部分 index。成功返回 `{status:"ok",value:{schemaVersion:1,byCode}}`，`byCode` 为冻结 plain object，每个 code 映射到该行的冻结拷贝。比较时 JSON-normalize 会按 UTF-16 排序 key，产品插入序不构成合同。空数组 → `byCode:{}`。`indexErrorCatalog(OWNED_CATALOG_V1)` 必须 ok，且 `byCode` 恰好含这 10 个 code。本切片不 throw、不创建 Error 子类。

所有 ok/error 值必须 fresh 递归冻结，不得 alias 输入。函数不得读 clock/random/env/path。

### 4.5 JSON-normalize（含 bigint sequence）

测试与 `REC-REPEAT-IDENTICAL` 用下面规则得到 compare bytes；禁止 `JSON.stringify` 直接打 runtime 值（bigint 会抛）。

1. `null` / `boolean` / `string` 原样。
2. `number` 必须是 safe integer 且不是 `-0`，否则 compare fail。
3. `bigint` 只允许出现在 identity 节点（own keys 同时含 `eventId`、`streamRef`、`sequence`）的 `sequence`。先要求 ∈ `1n..9223372036854775807n`，再写成十进制字符串。其它位置出现 bigint → compare fail。
4. identity 节点的 `sequence` 若是 fixture 字符串，先按 §4.2.1 coerce 成 bigint，再写成同一十进制字符串。
5. 稠密 `Array.prototype` 按原序递归。
6. `Object.prototype` 只收 own enumerable 字符串 key，按 UTF-16 升序写出后递归。
7. 最终 `JSON.stringify` 该规范化树。两值 byte-identical 当且仅当这两串相等。

## 5. Contract

### CTR-ITEM-24-001

- **Surface：** internal `observability/domain/schemas.ts` 仅上表 exports。无 package/API/Port。无 `sourceEventRef`。
- **输入 / 输出：** 闭集 `{privacy,event}` / `{privacy,event,auditKind,auditGate}` → 冻结投影；identity 字段必须 copy；sequence 按 §4.2.1 相等。`TelemetryProjectionV1` 只占位。
- **稳定错误：** malformed identity/shape / 非法 privacy / 非法 audit 枚举 → `OBS_EVENT_INVALID`；deny-class key / private 超集 → `OBS_PAYLOAD_REDACTED`。不 throw。
- **Mock / 消费方：** `FX-ITEM-24-011` + focused test；后继 002-A/003/004-A/005。Mock 不得声称 durable audit。
- **版本：** projection/catalog schema `1`；design `core-projection-schema-v1`。删除 identity 字段或改 sequence/cursor 语义为 major。

### CTR-ITEM-24-003

- **Surface：** 10 个 `OBS_*` 为 ITEM-24 唯一错误码 owner。catalog 只索引，不重写外域 code。
- **输入 / 输出：** unknown row → `ErrorCatalogEntryV1`；`indexErrorCatalog` → `ErrorCatalogIndexV1`；`listOwnedErrorCatalogEntries` → 恰好 `OWNED_CATALOG_V1` 表序 10 行。
- **稳定错误：** 非法 row / 非稠密数组 / 重复 code → `OBS_EVENT_INVALID`。
- **Mock / 消费方：** 同 fixture；WO-005 将复用 `indexErrorCatalog`。不得伪造 `PrologueError`。
- **版本：** catalog row schema `1`；新增 OBS code 为 minor，重解释 retry/reconcile 或改表序为 major。

### CTR-ITEM-24-005

- **Surface：** `RedactionDenyClass`、`RedactedMarkerV1`、`validateBoundedSafePayload`、`privacy`。
- **输入 / 输出：** payload+profile → 拷贝或 redacted 失败；recursive deny；`{wrap:{secret:1}}` → `OBS_PAYLOAD_REDACTED`；private ⊂ standard。
- **稳定错误：** deny key / 非法 marker → `OBS_PAYLOAD_REDACTED`；非闭集 shape → `OBS_EVENT_INVALID`。
- **Mock / 消费方：** fixture deny keys；正文 canary 归 WO-004-A / `FX-ITEM-24-002`。
- **版本：** deny-class 缩减、改为 root-only、或允许 Plugin 放宽为 major。

## 6. 行为与边界

唯一 write allowlist：

```text
packages/sdk/src/observability/domain/schemas.ts
packages/sdk/test/item-24/fixtures/core-schema-v1.json
packages/sdk/test/item-24/core-schema.test.ts
```

- **Happy：** 合法 event → SafeEvent；三条 Audit 行冻结 `auditKind`+`auditGate`；unknown envelope 保留 cursor，payload 仅 marker。
- **Negative：** extra key、sequence/prevDigest 失配、nested deny key、custom privacy、重复 catalog code、private `toolArguments` 均失败且无原值泄漏。
- **Boundary：** 十进制 max sequence、payload 4096-byte 字符串。
- **Idempotency：** `REC-REPEAT-IDENTICAL` 两次调用 JSON-normalize 后 byte-identical。
- **Concurrency：** `CON-DETACH-FROM-MUTABLE-INPUT` 各自 detached；事后改 input 不影响已返回值。
- **Cancel/crash/sink：** N/A，无 I/O。失败只表现为 verdict。
- **Security：** 日志/verdict/error 不得含 secret、绝对路径、raw prompt、reasoning 正文。

永久禁止修改 ITEM-02/03/04/05/07/12/27、roadmap、其他 ITEM-24 WO、public/composition/scripts。

## 7. 验收

cwd 固定 `/Users/yijunwang/code/prologue`，expected exit `0`。

### 7.0 `FX-ITEM-24-011` 闭集 oracle

路径：`packages/sdk/test/item-24/fixtures/core-schema-v1.json`。

根对象 `Object.prototype`，own enumerable 字符串 key 恰好且按此序写出：`schemaVersion,fixtureId,rows`。

- `schemaVersion === 1`
- `fixtureId === "FX-ITEM-24-011"`
- `rows` 是恰好 16 元的稠密数组，`id` 恰好下面顺序与集合（已删除不可派生的 `NEG-SEQUENCE-REWRITE`、`BND-PRIVATE-DROPS-REASONING`、`HAPPY-PRIVATE-SUBSET`）。

每行 own key 恰好且按此序：`id,operation,input,expected`。

- `operation` 闭集：`projectSafeEvent | projectAudit | projectUnknownEnvelope | validateBoundedSafePayload | validateErrorCatalogEntry | indexErrorCatalog | listOwnedErrorCatalogEntries`
- `input` 就是该函数实参。`listOwnedErrorCatalogEntries` 若出现则 `input` 必须是 `null`，调用不加参。本 fixture 16 行不含 listOwned。
- `expected` 是完整 verdict。sequence 只写十进制字符串。
- 无函数、无真实 secret、无 `sourceEventRef` 作为合同字段（`NEG-EXTRA-KEY` 仅把它当作非法 extra key）。

记号：`SHA_A`=`sha256:`+64×`a`；`SHA_B`=`sha256:`+64×`b`；`A4096`=恰好 4096 个 U+0061。本页 JSON 用 `A4096` 占位以免把 4096 字贴进 Markdown；**fixture 文件必须展开为字面 4096 字符，禁止保留 `A4096` token 或 generator**。focused test 比较该行前独立断言 `TextEncoder.encode(note).byteLength===4096`。

测试 runner：读 fixture → 校验根/行闭集与 16 个 id 顺序 → 对每行调用同名 export（不得按 `id` 分派、不得用 candidate 生成 expected）→ `jsonNormalize(actual)===jsonNormalize(expected)`。另做 §7.0.2。

#### 7.0.1 十六行字面 given/expected

```json
[
  {
    "id": "HAPPY-SAFE-EVENT-STANDARD",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-std",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "safePayload": {"count": 1, "ok": true, "toolArguments": {"name": "echo"}},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "standard",
        "source": {
          "eventId": "evt-std",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "payload": {"count": 1, "ok": true, "toolArguments": {"name": "echo"}},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": null
      }
    }
  },
  {
    "id": "HAPPY-AUDIT-KEY-DESTROY",
    "operation": "projectAudit",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-kd",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "host.key.destroy",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "safePayload": {"phase": "destroyed"},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      },
      "auditKind": "key_destroy",
      "auditGate": "auditBeforeCommit"
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "audit",
        "privacy": "standard",
        "source": {
          "eventId": "evt-kd",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "host.key.destroy",
        "cursor": "c1",
        "occurredAtMs": 0,
        "auditKind": "key_destroy",
        "auditGate": "auditBeforeCommit",
        "payload": {"phase": "destroyed"}
      }
    }
  },
  {
    "id": "HAPPY-AUDIT-HOST-HANDSHAKE",
    "operation": "projectAudit",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-hh",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "host.handshake",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "safePayload": {"phase": "accepted"},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      },
      "auditKind": "host_handshake",
      "auditGate": "auditAfterCommitRecoverable"
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "audit",
        "privacy": "standard",
        "source": {
          "eventId": "evt-hh",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "host.handshake",
        "cursor": "c1",
        "occurredAtMs": 0,
        "auditKind": "host_handshake",
        "auditGate": "auditAfterCommitRecoverable",
        "payload": {"phase": "accepted"}
      }
    }
  },
  {
    "id": "HAPPY-AUDIT-CREDENTIAL-LIFECYCLE",
    "operation": "projectAudit",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-cl",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "credential.lifecycle",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "safePayload": {"phase": "rotated"},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      },
      "auditKind": "credential_lifecycle",
      "auditGate": "auditBeforeCommit"
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "audit",
        "privacy": "standard",
        "source": {
          "eventId": "evt-cl",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "credential.lifecycle",
        "cursor": "c1",
        "occurredAtMs": 0,
        "auditKind": "credential_lifecycle",
        "auditGate": "auditBeforeCommit",
        "payload": {"phase": "rotated"}
      }
    }
  },
  {
    "id": "HAPPY-UNKNOWN-ENVELOPE",
    "operation": "projectUnknownEnvelope",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-unk",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "safePayload": {"secret": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "unknown_envelope",
        "privacy": "standard",
        "source": {
          "eventId": "evt-unk",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "payload": {"redacted": true, "class": "unknown_payload"}
      }
    }
  },
  {
    "id": "HAPPY-SAFE-EVENT-PRIVATE",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "private",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-prv",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "safePayload": {"count": 1, "ok": true},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "private",
        "source": {
          "eventId": "evt-prv",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "payload": {"count": 1, "ok": true},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": null
      }
    }
  },
  {
    "id": "NEG-EXTRA-KEY",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-xtra",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"count": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1",
        "sourceEventRef": "evt-xtra"
      }
    },
    "expected": {"status": "error", "code": "OBS_EVENT_INVALID"}
  },
  {
    "id": "NEG-SEQUENCE-PREV-MISMATCH",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-seq",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "2",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"count": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {"status": "error", "code": "OBS_EVENT_INVALID"}
  },
  {
    "id": "NEG-DENY-KEY-SECRET",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-deny",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"wrap": {"secret": 1}},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {"status": "error", "code": "OBS_PAYLOAD_REDACTED"}
  },
  {
    "id": "NEG-CUSTOM-PRIVACY",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "debug",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-dbg",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"count": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {"status": "error", "code": "OBS_EVENT_INVALID"}
  },
  {
    "id": "NEG-DUPLICATE-CATALOG-CODE",
    "operation": "indexErrorCatalog",
    "input": [
      {
        "schemaVersion": 1,
        "code": "OBS_EVENT_INVALID",
        "ownerItem": "ITEM-24",
        "retry": "never",
        "recovery": "fix_input",
        "reconcile": "none",
        "safeMessageKind": "code-equals-message"
      },
      {
        "schemaVersion": 1,
        "code": "OBS_EVENT_INVALID",
        "ownerItem": "ITEM-24",
        "retry": "never",
        "recovery": "fix_input",
        "reconcile": "none",
        "safeMessageKind": "code-equals-message"
      }
    ],
    "expected": {"status": "error", "code": "OBS_EVENT_INVALID"}
  },
  {
    "id": "BND-SEQUENCE-DECIMAL-STRING",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-max",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "9223372036854775807",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"count": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "standard",
        "source": {
          "eventId": "evt-max",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "9223372036854775807"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "payload": {"count": 1},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
      }
    }
  },
  {
    "id": "BND-PAYLOAD-MAX-STRING",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-maxs",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"note": "A4096"},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "standard",
        "source": {
          "eventId": "evt-maxs",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "payload": {"note": "A4096"},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": null
      }
    }
  },
  {
    "id": "NEG-PRIVATE-TOOL-ARGUMENTS",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "private",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-ta",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"toolArguments": {"name": "echo"}},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {"status": "error", "code": "OBS_PAYLOAD_REDACTED"}
  },
  {
    "id": "REC-REPEAT-IDENTICAL",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-rec",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "safePayload": {"count": 1, "ok": true},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "standard",
        "source": {
          "eventId": "evt-rec",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "operationRef": {"kind": "operation", "id": "op1", "revision": 1},
        "attemptRef": {"kind": "attempt", "id": "at1", "revision": 1},
        "payload": {"count": 1, "ok": true},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": null
      }
    }
  },
  {
    "id": "CON-DETACH-FROM-MUTABLE-INPUT",
    "operation": "projectSafeEvent",
    "input": {
      "privacy": "standard",
      "event": {
        "schemaVersion": 1,
        "eventId": "evt-con",
        "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
        "sequence": "1",
        "occurredAtMs": 0,
        "kind": "session.note",
        "safePayload": {"count": 1},
        "payloadSchemaVersion": 1,
        "prevDigest": null,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "cursor": "c1"
      }
    },
    "expected": {
      "status": "ok",
      "value": {
        "schemaVersion": 1,
        "projectionKind": "safe_event",
        "privacy": "standard",
        "source": {
          "eventId": "evt-con",
          "streamRef": {"kind": "event-stream", "id": "es1", "revision": 1},
          "sequence": "1"
        },
        "kind": "session.note",
        "cursor": "c1",
        "occurredAtMs": 0,
        "payload": {"count": 1},
        "payloadSchemaVersion": 1,
        "digest": "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "prevDigest": null
      }
    }
  }
]
```

#### 7.0.2 独立断言（fixture 行之外）

1. `listOwnedErrorCatalogEntries()` 的 `jsonNormalize(value)` 等于 `OWNED_CATALOG_V1`；10 code 唯一；全部 `ownerItem==="ITEM-24"`。
2. `indexErrorCatalog(OWNED_CATALOG_V1)` ok，`byCode` 恰好这 10 个 code。
3. 每个 `PRIVATE_EXTRA_DENY_KEYS`：`validateBoundedSafePayload({privacy:"standard",payload:{[k]:1}})` 为 ok；`privacy:"private"` 为 `OBS_PAYLOAD_REDACTED`。每个 `STANDARD_DENY_KEYS`：两 profile 均为 `OBS_PAYLOAD_REDACTED`。
4. 每个 ok 投影 `typeof value.source.sequence === "bigint"`。
5. ok 值递归 frozen，且不 `===` 输入对象/payload。
6. `REC-REPEAT-IDENTICAL` 连续调用两次，三次 normalize（两次 actual + expected）相等。
7. `CON-DETACH-FROM-MUTABLE-INPUT`：把 fixture input `structuredClone` 成可变对象再调用；随后改 `event.safePayload.count=2` 与 `event.eventId`；已返回值仍等于 expected，且不 alias 输入。
8. `schemas.ts` 源码零 `/session/` import，零标识符 `sourceEventRef`。
9. 任一 error verdict 经 `JSON.stringify` 后不得出现 `secret`、`echo`、绝对路径、`reasoning` 正文。

### 7.1 Focused

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-24/core-schema.test.ts"]
```

### 7.2 Strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/observability/domain/schemas.ts","packages/sdk/test/item-24/core-schema.test.ts"]
```

### 7.3 Scoped architecture

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/observability/domain/schemas.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

### 7.4 Scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/observability/domain/schemas.ts","packages/sdk/test/item-24/core-schema.test.ts","packages/sdk/test/item-24/fixtures/core-schema-v1.json"]
```

DoD：actual diff 恰好三文件；无 package/API 变化；四门全绿；identity 不被改写；owned catalog 恰好表序 10 行；16 行 oracle 全部命中。

## 8. 失败与恢复

identity grammar 与 `event.ts` 不一致、需要 import ITEM-04 Domain、或要新增 `ExactRef<"event">` / `sourceEventRef` 时停止，报 `contract_review_required`，零继续补丁。测试失败只改 allowlist 三文件后重跑四门。不得用 `any`、第二 digest、fixture 自证或 scanner ignore 过关。

## 9. 开工顺序

1. 确认三份前置 `done/accepted`，且 `observability/` 尚不存在。
2. 按 §4 写 pure `schemas.ts`。
3. 把 §7.0.1 十六行写入 `FX-ITEM-24-011`（`A4096` 必须展开）。
4. 写 focused test：逐行 oracle + §7.0.2。
5. 依次跑 7.1–7.4。
6. 独立 scoped review 后由主 Session 标 `done/accepted`。
