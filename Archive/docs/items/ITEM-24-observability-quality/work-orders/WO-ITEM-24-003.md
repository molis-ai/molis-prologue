# WO-ITEM-24-003 M2 canonical event → projection application

> 唯一开工入口。只读本页、已验收 `WO-ITEM-24-001-A` / `WO-ITEM-24-002-A` 与将创建的三文件。禁止从 001-B、002-B、004-A、008、010、聊天或 CTR-012 旧句 `sourceEventRef` 补猜。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-003` 第一刀（M2 应用编排） |
| Design anchor / revision | `canonical-event-projection-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-24 Observability Application |
| Contract / Behavior | `CTR-ITEM-24-001/002/003/004/012/014`；只读 `CTR-ITEM-04-003`、`CTR-ITEM-24-005`；`BEH-ITEM-24-001/003～006/008/012` 的 application 子集 |
| 已完成前置 | `WO-ITEM-24-001-A`、`WO-ITEM-24-002-A` 均 `done/accepted` |
| 解锁消费者 | `WO-ITEM-24-008`、`WO-ITEM-24-010`、`WO-ITEM-24-006` |
| 明确不解锁 | `001-B`、`002-B`、`004-A`、`009` |
| 迁移分类 | `全新实现`；closed-object / identity `借鉴` 001-A §4.2 与 002-A Port；vendor copy=`0` |

**可开始开发。** 本切片冻结纯 application：消费 001-A 函数 + 002-A Port，测试用 scripted sink。不关闭 journal 订阅、Host adapter、`OBS-M2` 或 `VAL-ITEM-24-001` 聚合。

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `BLOCK-24-003-01` 001-A 类型 | **closed** | 只 value-import 三个 `project*`；不改三文件 |
| `BLOCK-24-003-02` 002-A Port | **closed** | 注入 `AuditSinkPort` / `TelemetrySinkPort`；不改五文件 |
| `BLOCK-24-003-03` ITEM-04 journal | **out of scope** | 入参是已提交 event 闭集；禁止 `/session/` |
| `BLOCK-24-003-04` Host adapter | **out of scope** | 008。测试 fake 的 create/write/Host 计数=0 |
| `BLOCK-24-003-05` `FX-001/003` 全量 | **out of scope** | 本页自有 `FX-ITEM-24-003-A` |
| `BLOCK-24-003-06` canary/Eval/Scanner/public | **out of scope** | 不注入 `RedactorPort` |

## 1. 功能与目标

把一条已提交 ITEM-04 形 event **原样抄身份** 成 SafeEvent / Audit / unknown / telemetry，再按调用方显式 route 送进 002-A Port。`auditBeforeCommit` 无合法 durable receipt 时，本页返回 audit 错误，调用方业务写必须为 0。telemetry 满员只报 gap，**不改 cursor、不分配第二 sequence**。

非目标：Host journal/sink adapter、subscribe、export、TestKit、facade、canary、Eval/Card/Scanner、第二 journal、`sourceEventRef`、从 `kind` 推断 `auditKind`/`auditGate`、改 001-A/002-A/package/API/roadmap。不把 sink offset 或 `audit-append` ref 当 cursor。

## 2. 必要背景

缺的是编排，不是类型。CTR-012 正文仍写旧幂等键；**本页是纠偏 owner**，实现键必须是 `eventId + streamRef.kind + streamRef.id + streamRef.revision + sequence + projectionKind + schemaVersion`。不改 `contract.md`。

只可 import 同域 domain/ports，以及必要时 `import type { ExactRef }`。禁止 `/session/`、`/host/`、`/public/`、`fs`、`crypto`、`Date`。

| Current source | 只消费 |
|---|---|
| `observability/domain/schemas.ts` | 三 `project*` + 类型 |
| `observability/ports/audit-sink.ts` | Port + `validateAuditAppendReceiptV1` |
| `observability/ports/telemetry-sink.ts` | Port + `validateTelemetryProjectionV1` / `validateTelemetryEmitReceiptV1` |
| 001-A §4.2 / §4.5 | identity / JSON-normalize |

开工前确认这些路径是 regular file、owner 未变、无其他 writer 占 `observability/**`。

## 3. 调用链

```text
后继 010 / 业务 commit
→ createCanonicalEventProjectionService({auditSink, telemetrySink})
→ project({privacy, event, routes})
   → 001-A project* ；telemetry 组装 health:"ok" 再 validate
   → AuditSinkPort.append（先）
   → TelemetrySinkPort.emit 或本地 gap
→ 冻结 ProjectionDispatchV1 或 {status:"error",code}
```

`create` / `project` 之外零副作用。满员时 `emit` 次数不增加。`TELEMETRY_INFLIGHT_BOUND_V1` 字面 `1`。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/observability/application/canonical-event-projection.ts
packages/sdk/test/item-24/fixtures/projection-service-v1.json
packages/sdk/test/item-24/projection.test.ts
```

禁止第四生产文件、barrel、class、default export。标识符不得出现 `sourceEventRef`、`SecretScanner`、`EvalReplay`、`CompletionEvidence`。全部导出 type 与 001-A 一样只读并递归冻结。

```ts
export const TELEMETRY_INFLIGHT_BOUND_V1 = 1 as const;
export type ProjectionServiceErrorCode =
  | "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED"
  | "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT";
export type ObservabilityApplicationVerdict<T, C extends ProjectionServiceErrorCode> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "error"; readonly code: C };
export type ProjectRouteV1 =
  | { readonly projectionKind: "safe_event" }
  | { readonly projectionKind: "unknown_envelope" }
  | { readonly projectionKind: "telemetry" }
  | { readonly projectionKind: "audit"; readonly auditKind: CriticalAuditKind; readonly auditGate: AuditGate };
export type AuditDispatchV1 =
  | { readonly auditKind: CriticalAuditKind; readonly auditGate: AuditGate; readonly outcome: "durable"; readonly receipt: AuditAppendReceiptV1 }
  | { readonly auditKind: CriticalAuditKind; readonly auditGate: AuditGate; readonly outcome: "retryable"; readonly code: "OBS_AUDIT_UNAVAILABLE" | "OBS_AUDIT_CORRUPT" };
export type ProjectionDispatchV1 = {
  readonly schemaVersion: 1;
  readonly source: CanonicalEventIdentityV1;
  readonly cursor: string;
  readonly privacy: PrivacyProfile;
  readonly auditCommitGate: "passed" | "not_required";
  readonly safeEvent?: SafeEventProjectionV1;
  readonly unknown?: UnknownEnvelopeV1;
  readonly audit?: AuditDispatchV1;
  readonly telemetry?: TelemetryEmitReceiptV1;
};
export interface CanonicalEventProjectionServiceV1 {
  project(input: unknown): Promise<ObservabilityApplicationVerdict<ProjectionDispatchV1, ProjectionServiceErrorCode>>;
}
export function createCanonicalEventProjectionService(
  input: unknown,
): ObservabilityApplicationVerdict<CanonicalEventProjectionServiceV1, "OBS_EVENT_INVALID">;
```

error 恰好 `{status:"error",code}`。不 throw、不产生 `OBS_SINK_BACKPRESSURE`。`create` 闭集 `{auditSink,telemetrySink}`，只要 `append`/`status`/`emit`/`health` 是函数。`project` 闭集 `{privacy,event,routes}`。`routes` 为稠密 `Array.prototype`，长度 1..4，`projectionKind` 唯一；`safe_event` 与 `unknown_envelope` 互斥。audit route 缺 `auditKind`/`auditGate` → `OBS_EVENT_INVALID`。拒绝 extra/symbol/inherited/accessor/`sourceEventRef`。

控制顺序：

1. 闭集失败 → `OBS_EVENT_INVALID`，sink=0。
2. 先 `projectUnknownEnvelope({privacy,event})` 抄 `source`/`kind`/`cursor`。失败则返回该码，sink=0。未请求 unknown 则丢弃 envelope。
3. 再跑其余 domain：`safe_event`/`audit` 调 001-A；`telemetry` 组装 `{schemaVersion:1,projectionKind:"telemetry",privacy,source,kind,health:"ok"}` 并 `validateTelemetryProjectionV1`。任一路 invalid/redacted → 该码，sink=0。
4. 有 audit：`await append`。receipt 须过 `validateAuditAppendReceiptV1`，且 `source`/`auditKind`/`auditGate` 与投影相等（sequence 按 001-A §4.2.1），`durable===true`。非法 receipt 或 throw → `CORRUPT` / `UNAVAILABLE`。`auditBeforeCommit` 未得到合法 durable → 返回该码并 **跳过** telemetry。`auditAfterCommitRecoverable` 失败 → `outcome:"retryable"`，继续 telemetry。
5. 有 telemetry：inflight `>= 1` 则不 `emit`，本地合成 `{schemaVersion:1,projectionKind:"telemetry",source,health:"gap",accepted:false}`（须过 `validateTelemetryEmitReceiptV1`）。否则 inflight+1，`await emit`，`finally` -1。非法 receipt / throw → 同一 gap。不得改 cursor。
6. dispatch 的 `source`/`cursor` 必须等于步骤 2。`auditCommitGate` 仅当 `audit.outcome==="durable"` 为 `passed`，否则 `not_required`。未请求的 optional 键缺席。`durable` 不得有 `code`；`retryable` 不得有 `receipt`。

本页不存第二 journal。同一投影再 append，把 sink 的 `replayed:true` 与同一 `ref` 抄进 dispatch。同一 source 但 `auditKind`/`auditGate`/payload 不同：before-commit 把 sink 的 `OBS_EVENT_INVALID` 原样返回。`ref.id` 仍归 008；fake 可用 `aud-1`。

测试 fake 可赋给两 Port。按 §2 键记忆：首写 `replayed:false`，重放同一 `ref`。`unavailable`/`corrupt` 不写记忆。`accept` → `accepted:true,health:ok`；`gap` → `accepted:false,health:gap`。Host 计数恒 0。禁止按 `id` 分派 expected。

## 5. Contract

内部一文件，无 package/API。identity/cursor 只 copy。本页只产生 `OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED` / `OBS_AUDIT_UNAVAILABLE` / `OBS_AUDIT_CORRUPT`。`auditBeforeCommit` 无 durable ⇒ 返回该错误；本页不写业务事务。telemetry 命运只在 `accepted/health`。满员是 gap，不是 backpressure，不能阻塞 journal producer。幂等键以 §2 为准。版本 `canonical-event-projection-v1` / schema `1`。增删字段、改 gate、offset 当 cursor、加入 journal reader 为 major。

## 6. 行为与边界

Happy：SafeEvent+telemetry accept；before/after audit durable 且 gate=`passed`；unknown 仅 marker。Negative：extra `sourceEventRef`、缺 `auditKind`、nested `secret` 均 error 且 sink=0；before-commit unavailable → `OBS_AUDIT_UNAVAILABLE`。Boundary：十进制 max sequence。Idempotency：第二次 audit `replayed:true`；重复 `project` byte-identical。Concurrency：重叠 telemetry 第二次本地 gap，`emit===1`，cursor 仍抄写。Cancel / 扫描 ITEM-04 journal：N/A。after-commit unavailable 走 ok+`retryable`。error JSON 无 secret / 绝对路径 / reasoning 正文。

永久禁止改 001-A 三文件、002-A 五文件、ITEM-02/03/04/05/07/12/13/27、roadmap、其他 ITEM-24 WO、public/composition/scripts。

## 7. 验收

cwd `/Users/yijunwang/code/prologue`，exit `0`。

`FX-ITEM-24-003-A`：`packages/sdk/test/item-24/fixtures/projection-service-v1.json`。根 key 恰好且按序 `schemaVersion,fixtureId,rows`；`schemaVersion===1`，`fixtureId==="FX-ITEM-24-003-A"`。`rows` 恰好 12 元；行 key 恰好且按序 `id,operation,input,expected`。`operation==="project"`。`input` 恰好且按序 `harness,call`。`harness` 恰好 `{audit,telemetry}`，`audit∈{ok,unavailable,corrupt}`，`telemetry∈{accept,gap}`。`call` 交给 `project`。sequence 只写十进制字符串。无真实 secret。无 `sourceEventRef` 合同字段。

从 `FX-ITEM-24-011` **抄进本文件**（禁止 runner 回填 expected）：`EVT-STD`/`EVT-KD`/`EVT-HH`/`EVT-UNK`/`EVT-DENY`/`EVT-MAX` 分别等于该 fixture 的 `HAPPY-SAFE-EVENT-STANDARD`、`HAPPY-AUDIT-KEY-DESTROY`、`HAPPY-AUDIT-HOST-HANDSHAKE`、`HAPPY-UNKNOWN-ENVELOPE`、`NEG-DENY-KEY-SECRET`、`BND-SEQUENCE-DECIMAL-STRING` 的 `event`。`REF={kind:"audit-append",id:"aud-1",revision:1}`。`SRC` 取对应 event 的 identity。

| id | harness | call | expected |
|---|---|---|---|
| `HAPPY-SAFE-TELEMETRY` | ok/accept | `standard` + `EVT-STD` + `[safe_event,telemetry]` | ok；`safeEvent` 同 001-A 该行 value；`auditCommitGate:not_required`；无 `audit`/`unknown`；`telemetry={schemaVersion:1,projectionKind:telemetry,source,health:ok,accepted:true}` |
| `HAPPY-AUDIT-BEFORE-COMMIT` | ok/accept | `EVT-KD` + audit `key_destroy`/`auditBeforeCommit` | ok；gate=`passed`；`audit={auditKind:key_destroy,auditGate:auditBeforeCommit,outcome:durable,receipt:{schemaVersion:1,projectionKind:audit,ref:REF,source,auditKind:key_destroy,auditGate:auditBeforeCommit,durable:true,replayed:false}}`；无 `safeEvent`/`telemetry`/`unknown` |
| `HAPPY-AUDIT-AFTER-COMMIT` | ok/accept | `EVT-HH` + `host_handshake`/`auditAfterCommitRecoverable` | 同上形，换 source/kind/gate |
| `HAPPY-UNKNOWN-ENVELOPE` | ok/accept | `EVT-UNK` + `[unknown_envelope]` | ok；payload 仅 `{redacted:true,class:unknown_payload}`；gate=`not_required` |
| `NEG-REDACTED-NO-SINK` | ok/accept | `EVT-DENY` + safe+before-audit+telemetry | `{status:error,code:OBS_PAYLOAD_REDACTED}` |
| `NEG-SOURCE-EVENT-REF` | ok/accept | `EVT-STD` extra `sourceEventRef` + safe | `{status:error,code:OBS_EVENT_INVALID}` |
| `NEG-AUDIT-BEFORE-UNAVAILABLE` | unavailable/accept | 同 before-commit call | `{status:error,code:OBS_AUDIT_UNAVAILABLE}` |
| `HAPPY-TELEMETRY-GAP-CURSOR` | ok/gap | 同 safe+telemetry call | ok；`cursor==="c1"`；`accepted:false` 且 `health:"gap"` |
| `REC-IDEMPOTENT-AUDIT` | ok/accept | 同 before-commit call | 同 before-commit（`replayed:false`） |
| `NEG-AUDIT-KIND-REQUIRED` | ok/accept | `EVT-KD` + `[{projectionKind:audit}]` | `{status:error,code:OBS_EVENT_INVALID}` |
| `BND-SEQUENCE-MAX` | ok/accept | `EVT-MAX` + `[safe_event]` | ok；sequence 十进制 max；runtime bigint |
| `REC-REPEAT-IDENTICAL` | ok/accept | 同 safe+telemetry call | 同该行 ok |

Runner：`fake(harness)` → `create` ok → `project(call)` → `jsonNormalize` 相等。不得按 `id` 分派。

独立断言：ok `sequence` 为 bigint；递归 frozen 且不 alias `call`/`event`；`REC-REPEAT-IDENTICAL` 两次 actual+expected 三份 normalize 相等；`REC-IDEMPOTENT-AUDIT` 再 project 一次 `replayed:true`、同一 `ref`，`append===2` 记忆条目 1；`CON-TELEMETRY-BOUND`：挂起第一次 `emit`，并发第二个仅 telemetry 的 `EVT-STD`，第二结果 gap 且 `emit===1`、两条 `cursor==="c1"`，再 resolve 第一次；`AFTER-COMMIT-RETRYABLE`：`EVT-HH`+after+unavailable → ok、`retryable`、`OBS_AUDIT_UNAVAILABLE`、gate=`not_required`、cursor 抄写；`NEG-AUDIT-KIND-CONFLICT`：先 `key_destroy` 成功，再同 event 改 `host_handshake` → `OBS_EVENT_INVALID`，记忆仍一行；三条 NEG 的 `append`/`emit` 均为 0；生产源码零 `/session/` `/host/`，零 `sourceEventRef`/`SecretScanner`/`CompletionEvidence`；error JSON 无 `secret`/绝对路径/`reasoning` 正文；`create` extra key 或缺方法 → `OBS_EVENT_INVALID`；`TELEMETRY_INFLIGHT_BOUND_V1===1`；生产文件不得 import `applySchemaRedaction` / `RedactorPort`。

Focused：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-24/projection.test.ts"]
```

Strict TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/observability/application/canonical-event-projection.ts","packages/sdk/test/item-24/projection.test.ts"]
```

Scoped architecture：

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/observability/application/canonical-event-projection.ts']);const bad=r.findings.filter(x=>x.relativeRef&&q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

Scoped whitespace：

```json
["git","diff","--check","--","packages/sdk/src/observability/application/canonical-event-projection.ts","packages/sdk/test/item-24/projection.test.ts","packages/sdk/test/item-24/fixtures/projection-service-v1.json"]
```

DoD：diff 恰好三文件；无 package/API；四门全绿；12 行命中；identity/cursor 不改写；无 Eval/Scanner/journal 符号；不改 001-A/002-A；不声明 OBS-M2 关闭。

## 8. 失败与恢复

identity 与 001-A 漂移、要 import `event.ts`/journal/Host、或塞入 Eval/Scanner/canary/offset-as-cursor → 停工 `contract_review_required`。失败只改三文件后重跑四门。禁止 `any`、第二 digest、fixture 自证。

## 9. 开工顺序

1. 确认 001-A/002-A `done/accepted`，且 `observability/application/` 不存在。
2. 写 `canonical-event-projection.ts`。
3. 写 12 行 fixture 与 focused test（含独立断言）。
4. 跑 7.1–7.4。
5. scoped review 后由主 Session 标 `done/accepted` 并同步 README/roadmap；本执行者不改那些页。
