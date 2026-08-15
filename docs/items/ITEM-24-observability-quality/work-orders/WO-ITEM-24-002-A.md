# WO-ITEM-24-002-A M2 Audit / Telemetry / Redactor ports

> 这是本 Work Order 的唯一开工入口。实现者只读本页、`WO-ITEM-24-001-A` 已验收类型与下列 current source；不得从 001-B、002-B、009、聊天或 CTR-012 草图里的 Eval/Scanner 名字补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-002` 第一刀（M2 子集） |
| Design anchor / revision | `obs-m2-ports-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-24 Observability Ports |
| Contract / Behavior | `CTR-ITEM-24-004/005/012/014`；只读 `CTR-ITEM-24-001/003`、`CTR-ITEM-04-003`、`CTR-ITEM-02-001`；`BEH-ITEM-24-002/004/007` 的 Port 子集 |
| 已完成前置 | `WO-ITEM-24-001-A` `done/accepted`（event/audit/redaction/error 类型 owner） |
| 解锁消费者 | `WO-ITEM-24-003`、`WO-ITEM-24-004-A`、`WO-ITEM-24-008` |
| 明确不解锁 | `WO-ITEM-24-001-B`、`WO-ITEM-24-002-B`、`WO-ITEM-24-006`、`WO-ITEM-24-009` |
| 迁移分类 | `全新实现`；closed-object / identity grammar `借鉴` 001-A §4.2 与 ITEM-04 journal「同 identity 重放」；vendor copy=`0` |

**可开始开发。** 本切片只冻结三个消费 001-A 已验收类型的 Port，以及它们的 receipt / 入参校验。它不关闭整个 `ACT-ITEM-24-002`，也不关闭 `OBS-M2`。

## 1. 功能与目标

给后继 projector / redactor service / sink adapter 一份可编译的边界：只能送进已经投影好的 `AuditProjectionV1` / `TelemetryProjectionV1`，或 `{privacy,payload}`；只能拿到有界 receipt。Port 不接受 raw canonical event、绝对路径、Host sink、owner/app/principal。

用户结果：M2 纵切之后可以按类型接入 durable audit 与 best-effort telemetry，而不会把 ITEM-04 journal、secret 或路径漏进 sink 合同。

### 1.1 明确非目标

- 不实现 adapter、Host journal/lease 调用、subscribe、export、TestKit、`runtime.diagnostics`、composition、`scripts/quality/**`。
- 不实现 Eval / Card / CompletionEvidence / SecretScanner Port；001-B 仍是 P1/V1.x，scan schema 仍归 `WO-ITEM-24-009`。
- 不实现正文 canary、privacy API、第二 journal，不声明 `sourceEventRef`，不把 sink offset 写成 cursor。
- 不改 `schemas.ts`、package export、API Report、其他 Item、roadmap。
- 不声称 `OBS-M2` 已关闭，不把本页标成 ACT-002 全量完成。

## 2. 必要背景与系统边界

001-A 已交付纯 Domain 投影。现在缺的是 **Port 形状**。plan 的 ACT-002 还写了 Eval/SecretScanner；那两份输入类型没有 accepted owner，本页保持未冻。

`observability/ports` 只能 type-import kernel `ExactRef` 与 001-A 类型；Redactor 校验可 value-import `validateBoundedSafePayload`。禁止 import `/session/`、`/host/`、`/application/`、`/public/`、`fs`、`crypto`、`Date`。

| Current source | 本任务只消费 |
|---|---|
| `packages/sdk/src/observability/domain/schemas.ts` | 已验收类型 + `validateBoundedSafePayload`；禁止改文件 |
| `packages/sdk/src/kernel/identity.ts` | `ExactRef<K>` 唯一 declaration |
| `WO-ITEM-24-001-A` §4.2 / §4.5 | identity / JSON-normalize grammar；禁止复制 ITEM-04 `event.ts` |

执行前确认上述路径为 regular file、owner 未变、无其他 writer 占用 `packages/sdk/src/observability/**`。

## 3. 架构位置与调用链

```text
ITEM-04 CanonicalEvent（只读；本任务不 import）
→ 001-A projectAudit / 后继 project telemetry
→ AuditSinkPort.append / TelemetrySinkPort.emit     # 本任务：类型 + 校验
→ 后继 008 adapter → Host storage（本任务不写）

unknown payload
→ RedactorPort.redact / applySchemaRedaction         # 本任务：类型 + schema 层函数
→ 后继 004-A canary adapter（可替换算法，不得改本页方法/字段）
```

Port 文件声明协议与纯校验；零 I/O。测试注入 scripted fake。未来 adapter 必须满足同一 interface。

| 符号 | 输入 → 输出 | 副作用 |
|---|---|---|
| `validateAuditProjectionV1` | unknown → `AuditProjectionV1` 或 error | 0 |
| `validateAuditAppendReceiptV1` | unknown → receipt 或 `OBS_EVENT_INVALID` | 0 |
| `validateAuditAppendStatusV1` | unknown → status 或 `OBS_EVENT_INVALID` | 0 |
| `validateTelemetryProjectionV1` | unknown → `TelemetryProjectionV1` 或 error | 0 |
| `validateTelemetryEmitReceiptV1` | unknown → emit receipt 或 error | 0 |
| `validateTelemetryHealthV1` | unknown → health 或 error | 0 |
| `validateRedactionInputV1` | unknown → `{privacy,payload}` 或 error | 0 |
| `applySchemaRedaction` | unknown → `RedactionReceiptV1` 或 redacted/invalid | 0 |
| `validateRedactionReceiptV1` | unknown → receipt 或 error | 0 |

`AuditSinkPort` / `TelemetrySinkPort` / `RedactorPort` 只导出 interface，本 WO 不提供生产实现。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/observability/ports/audit-sink.ts
packages/sdk/src/observability/ports/telemetry-sink.ts
packages/sdk/src/observability/ports/redactor.ts
packages/sdk/test/item-24/fixtures/obs-m2-ports-v1.json
packages/sdk/test/item-24/obs-m2-ports.test.ts
```

禁止第四生产文件、barrel、class、default export。源码标识符不得出现 `sourceEventRef`、`SecretScanner`、`EvalReplay`、`CompletionEvidence`。

### 4.1 共享 verdict 与禁止项

每个 port 文件本地声明同一形状（禁止抽公共 barrel）：

```ts
type ObservabilityPortVerdict<T, C extends ObservabilityErrorCode> =
  | Readonly<{ readonly status: "ok"; readonly value: T }>
  | Readonly<{ readonly status: "error"; readonly code: C }>;
```

ok/error 值必须 fresh 递归冻结，不得 alias 输入。error 恰好 `{status:"error",code}`，无 message/cause/原值。不 throw、不创建 Error 子类。

任何 Port 入参/receipt 拒绝：extra/symbol/inherited/accessor、`sourceEventRef`、Host `streamKey` / `physicalOffset` / `leaseFence`、owner/app/principal、filesystem path、raw sink object。JSON-normalize 复用 001-A §4.5（bigint sequence 只出现在 identity 节点）。

### 4.2 AuditSinkPort

```ts
export type AuditSinkErrorCode =
  | "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED"
  | "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT";
export type AuditAppendReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "audit";
  readonly ref: ExactRef<"audit-append">;
  readonly source: CanonicalEventIdentityV1;
  readonly auditKind: CriticalAuditKind;
  readonly auditGate: AuditGate;
  readonly durable: true;
  readonly replayed: boolean;
}>;
export type AuditAppendStatusV1 =
  | Readonly<{
      readonly schemaVersion: 1;
      readonly state: "durable";
      readonly ref: ExactRef<"audit-append">;
      readonly source: CanonicalEventIdentityV1;
      readonly auditKind: CriticalAuditKind;
      readonly auditGate: AuditGate;
    }>
  | Readonly<{
      readonly schemaVersion: 1;
      readonly state: "absent";
      readonly ref: ExactRef<"audit-append">;
    }>;
export interface AuditSinkPort {
  append(input: AuditProjectionV1): Promise<ObservabilityPortVerdict<AuditAppendReceiptV1, AuditSinkErrorCode>>;
  status(ref: ExactRef<"audit-append">): Promise<ObservabilityPortVerdict<AuditAppendStatusV1, AuditSinkErrorCode>>;
}
```

`append` 输入闭集恰好 001-A `AuditProjectionV1` 字段。identity / `kind` / `cursor` / `occurredAtMs` grammar 与 001-A §4.2 isomorphic；`payload` 走 `validateBoundedSafePayload`；`auditKind`/`auditGate` 原样校验闭集，不得从 `kind` 推断。

`ref` 只是 `status()` handle，**不是** cursor / sequence。`ref.kind` 恰好 `audit-append`；`id`/`revision` grammar 与 001-A ExactRef copy 相同。谁分配 `ref.id` 归 008，本页只验形状。

幂等键（给 008，本页不实现存储）：`source.eventId + source.streamRef + source.sequence + projectionKind + schemaVersion`。同一投影再 append → 同一 `ref` 且 `replayed:true`。同一 source 但 `auditKind`/`auditGate`/payload 不同 → `OBS_EVENT_INVALID`，不得写第二行。ok receipt 的 `durable` 必须是字面 `true`；不能用 telemetry 成功冒充。`OBS_AUDIT_UNAVAILABLE` / `OBS_AUDIT_CORRUPT` 仅 adapter 可返回；本页校验器只产生 `OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED`。

`status`：sink 不可达 → `OBS_AUDIT_UNAVAILABLE`；已写但不可读 → `OBS_AUDIT_CORRUPT`；从未写 → ok `absent`（无 `source` 键）；已写 → ok `durable`。没有 `pending`。

### 4.3 TelemetrySinkPort

001-A 只声明了 `TelemetryProjectionV1`、没有 validate。本页成为该类型的 **校验 owner**，但仍不改 `schemas.ts`。

```ts
export type TelemetrySinkErrorCode = "OBS_EVENT_INVALID" | "OBS_SINK_BACKPRESSURE";
export type TelemetryEmitReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly projectionKind: "telemetry";
  readonly source: CanonicalEventIdentityV1;
  readonly health: "ok" | "degraded" | "gap";
  readonly accepted: boolean;
}>;
export type TelemetryHealthV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly health: "ok" | "degraded" | "gap";
}>;
export interface TelemetrySinkPort {
  emit(input: TelemetryProjectionV1): Promise<ObservabilityPortVerdict<TelemetryEmitReceiptV1, TelemetrySinkErrorCode>>;
  health(): Promise<ObservabilityPortVerdict<TelemetryHealthV1, TelemetrySinkErrorCode>>;
}
```

投影闭集恰好：`schemaVersion,projectionKind,privacy,source,kind,health`。无 `payload` / `cursor` / `digest`。`projectionKind==="telemetry"`；`health` 属闭集；`source`/`kind` 同 001-A grammar。

emit 命运只看 receipt，不看业务终态：

- 已记录：`accepted:true` 且 `health ∈ {ok,degraded}`
- 丢弃/gap：`accepted:false` 且 `health==="gap"`
- 其它组合 → 校验 `OBS_EVENT_INVALID`

`OBS_SINK_BACKPRESSURE` 留在 union 供 008；本页校验器与 focused fake **不产生** 它。`health()` 无入参；sink down 仍返回 ok + `health:"gap"`，不得改 cursor。receipt 不得带 `ref`。

### 4.4 RedactorPort

```ts
export type RedactorErrorCode = "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED";
export type RedactionInputV1 = Readonly<{
  readonly privacy: PrivacyProfile;
  readonly payload: unknown;
}>;
export type RedactionReceiptV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly privacy: PrivacyProfile;
  readonly payload: BoundedSafePayloadV1;
}>;
export interface RedactorPort {
  redact(input: RedactionInputV1): Promise<ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode>>;
}
```

`validateRedactionInputV1` 只验闭集 `{privacy,payload}` 与 `privacy` 枚举，不扫 payload。`applySchemaRedaction` 再调用 `validateBoundedSafePayload`；`{wrap:{secret:1}}` → `OBS_PAYLOAD_REDACTED`。这是 schema 层参考函数，**不是** 生产 Port adapter。004-A 可在同一 interface 后接 canary，不得改方法名或字段闭集，也不得改成 root-only。

### 4.5 Fake（仅测试）

测试可写 scripted fake：`redact` 调 `applySchemaRedaction`；`append`/`emit` 只接受已 validate 的投影并返回字面 receipt。create/write/Host 计数必须恒为 0。禁止按 `id` 分派 expected，禁止 candidate 回填。

## 5. Contract

### CTR-ITEM-24-012（本切片）

- **Surface：** 三份 internal port 文件；无 package/API/facade。CTR-012 草图名 `AuditProjection`/`TelemetryProjection` 分别指 001-A 的 V1 类型。方法返回 verdict，不 throw。
- **输入 / 输出：** 上表。`status(ref)` 保持 CTR-012 单参。sink offset 不是公共 cursor。
- **稳定错误：** 见各 Port union。本页校验只产生 `OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED`。
- **Mock / 消费方：** `FX-ITEM-24-002-A` + focused fake。直接消费者 003/004-A/008。Mock 不得声称 durable Host audit。
- **版本：** `obs-m2-ports-v1` / schema `1`。增删方法、改 receipt 闭集、把 offset 当 cursor、加入 Eval/Scanner 为 major。

### CTR-ITEM-24-004 / 014

本页只冻结语义：audit ok receipt ⇒ `durable:true`；`auditBeforeCommit` 无该 receipt 时后继业务写=0（本页不编排事务）。telemetry 失败只反映在 `accepted/health`。`auditKind`/`auditGate` 只抄不推断。

### CTR-ITEM-24-005

Redactor 入参只有 `{privacy,payload}`。recursive deny 仍由 001-A 函数执行；private ⊂ standard。正文 canary 仍归 004-A。

### CTR-ITEM-24-001 / 003

只消费，不改 catalog 表序，不聚合外域 code，不新增 OBS_*。

## 6. 行为与边界

- **Happy：** 合法 audit 投影可校验；receipt 抄 source/`auditKind`/`auditGate`；telemetry gap receipt 合法；schema redaction 返回拷贝后的 payload。
- **Negative：** extra `sourceEventRef`、`durable:false`、telemetry 带 `cursor`、root 上传 path、nested `secret` 均失败且无原值泄漏。
- **Boundary：** 十进制 max sequence identity。
- **Idempotency：** 同一 receipt 输入连续校验 byte-identical。
- **Concurrency：** 事后改 input 不影响已返回值。
- **Cancel / crash / 真 sink：** N/A，无 I/O。
- **Security：** verdict/receipt/error 的 JSON 不得出现 secret 原文、绝对路径、raw prompt、reasoning 正文。

永久禁止修改 001-A 三文件、ITEM-02/03/04/05/07/12/13/27、roadmap、其他 ITEM-24 WO、public/composition/scripts。

## 7. 验收

cwd 固定 `/Users/yijunwang/code/prologue`，expected exit `0`。

### 7.0 `FX-ITEM-24-002-A`

路径：`packages/sdk/test/item-24/fixtures/obs-m2-ports-v1.json`。

根对象 own key 恰好且按序：`schemaVersion,fixtureId,rows`。`schemaVersion===1`，`fixtureId==="FX-ITEM-24-002-A"`。`rows` 恰好 12 元稠密数组；每行 own key 恰好且按序 `id,operation,input,expected`。`operation` 闭集为第 3 节九个函数名。`expected` 是完整 verdict。sequence 只写十进制字符串。无 `sourceEventRef` 合同字段（NEG 行仅把它当非法 extra key）。无真实 secret。

| id | operation | 区分点 | expected |
|---|---|---|---|
| `HAPPY-AUDIT-PROJECTION` | `validateAuditProjectionV1` | 001-A key_destroy 投影形（`auditGate=auditBeforeCommit`） | ok；抄 source/`auditKind`/`auditGate` |
| `HAPPY-AUDIT-RECEIPT` | `validateAuditAppendReceiptV1` | 同 source；`durable:true`；`replayed:false` | ok |
| `HAPPY-AUDIT-STATUS-DURABLE` | `validateAuditAppendStatusV1` | `state:durable` + 同 source | ok |
| `HAPPY-TELEMETRY-PROJECTION` | `validateTelemetryProjectionV1` | 无 payload/cursor；`health:ok` | ok |
| `HAPPY-TELEMETRY-RECEIPT-GAP` | `validateTelemetryEmitReceiptV1` | `accepted:false`,`health:gap` | ok |
| `HAPPY-TELEMETRY-HEALTH` | `validateTelemetryHealthV1` | `{schemaVersion:1,health:degraded}` | ok |
| `HAPPY-REDACT-STANDARD` | `applySchemaRedaction` | `{privacy:standard,payload:{count:1}}` | ok receipt，payload `{count:1}` |
| `NEG-SOURCE-EVENT-REF` | `validateAuditProjectionV1` | 合法投影 + extra `sourceEventRef` | `OBS_EVENT_INVALID` |
| `NEG-AUDIT-NOT-DURABLE` | `validateAuditAppendReceiptV1` | `durable:false` | `OBS_EVENT_INVALID` |
| `NEG-TELEMETRY-CURSOR` | `validateTelemetryProjectionV1` | extra `cursor` | `OBS_EVENT_INVALID` |
| `NEG-REDACT-WRAP-SECRET` | `applySchemaRedaction` | `{privacy:standard,payload:{wrap:{secret:1}}}` | `OBS_PAYLOAD_REDACTED` |
| `REC-REPEAT-RECEIPT` | `validateAuditAppendReceiptV1` | 与 HAPPY-AUDIT-RECEIPT 同 input | 同 ok；测试另跑两次 normalize |

共享字面量：`SRC={eventId:"evt-kd",streamRef:{kind:"event-stream",id:"es1",revision:1},sequence:"1"}`；`REF={kind:"audit-append",id:"aud-1",revision:1}`。`HAPPY-AUDIT-PROJECTION.input` 恰好 001-A `HAPPY-AUDIT-KEY-DESTROY.expected.value`（JSON 里 sequence 仍是 `"1"`）。`HAPPY-TELEMETRY-PROJECTION.input` 恰好 `{schemaVersion:1,projectionKind:"telemetry",privacy:"standard",source:SRC,kind:"host.key.destroy",health:"ok"}`。`HAPPY-AUDIT-RECEIPT.input` 恰好 `{schemaVersion:1,projectionKind:"audit",ref:REF,source:SRC,auditKind:"key_destroy",auditGate:"auditBeforeCommit",durable:true,replayed:false}`。

### 7.0.2 独立断言

1. 每个 ok identity `typeof sequence==="bigint"`。
2. ok 值递归 frozen，且不 `===` 输入。
3. `REC-REPEAT-RECEIPT` 两次 actual + expected 三份 normalize 相等。
4. `CON-DETACH`（test-local）：clone HAPPY-REDACT input，调用后改 `payload.count`；返回值仍等于 expected。
5. 三份 port 源码零 `/session/`、`/host/` import，零标识符 `sourceEventRef` / `SecretScanner` / `CompletionEvidence`。
6. error verdict 的 `JSON.stringify` 不得出现 `secret`、绝对路径、`reasoning` 正文。
7. test-local fake 可赋给三个 Port 类型；带 `safePayload` 而无 `projectionKind` 的对象不能作为 `append`/`emit` 参数类型（`@ts-expect-error`）。
8. `accepted:true` 配 `health:"gap"` 的 emit receipt → `OBS_EVENT_INVALID`（test-local）。
9. `validateRedactionInputV1` 对 `{privacy,payload,filePath}` → `OBS_EVENT_INVALID`。
10. `applySchemaRedaction` 的 ok 值必须再通过 `validateRedactionReceiptV1`。
11. test-local `BND-SEQUENCE-MAX`：把 HAPPY-AUDIT-PROJECTION 的 `source.sequence` 换成 `"9223372036854775807"` 后仍 ok，且 runtime 为 bigint。

### 7.1 Focused

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-24/obs-m2-ports.test.ts"]
```

### 7.2 Strict TypeScript

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/observability/ports/audit-sink.ts","packages/sdk/src/observability/ports/telemetry-sink.ts","packages/sdk/src/observability/ports/redactor.ts","packages/sdk/test/item-24/obs-m2-ports.test.ts"]
```

### 7.3 Scoped architecture

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/observability/ports/audit-sink.ts','packages/sdk/src/observability/ports/telemetry-sink.ts','packages/sdk/src/observability/ports/redactor.ts']);const bad=r.findings.filter(x=>x.relativeRef&&q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

### 7.4 Scoped whitespace

```json
["git","diff","--check","--","packages/sdk/src/observability/ports/audit-sink.ts","packages/sdk/src/observability/ports/telemetry-sink.ts","packages/sdk/src/observability/ports/redactor.ts","packages/sdk/test/item-24/obs-m2-ports.test.ts","packages/sdk/test/item-24/fixtures/obs-m2-ports-v1.json"]
```

DoD：actual diff 恰好五文件；无 package/API 变化；四门全绿；12 行 oracle 命中；无 Eval/Scanner 符号；不改 001-A；不声明 OBS-M2 关闭。

## 8. 失败与恢复

identity grammar 与 001-A 漂移、需要 import `event.ts`/`host/contract.ts`、或要把 Eval/Scanner/canary/Host offset 塞进本页时停止，报 `contract_review_required`，零继续补丁。测试失败只改 allowlist 五文件后重跑四门。不得用 `any`、第二 digest、fixture 自证过关。

## 9. 开工顺序

1. 确认 001-A `done/accepted`，且 `observability/ports/` 尚不存在。
2. 按 §4 写三个 type + validator 文件。
3. 写 12 行 `FX-ITEM-24-002-A` 与 focused test（含 §7.0.2）。
4. 依次跑 7.1–7.4。
5. 独立 scoped review 后由主 Session 标 `done/accepted` 并同步 README/roadmap；本执行者不改那些共享页。
