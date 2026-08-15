# WO-ITEM-24-008 M2 append-only Memory audit + best-effort telemetry adapters

> 唯一开工入口。只读本页、已验收 `WO-ITEM-24-001-A` / `002-A` / `003` / `004-A` / `005` 与将创建的四文件。禁止从 001-B、002-B、006、007、009、010、聊天或 CTR-012 `sourceEventRef` 补猜 Host journal。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-008` 第一刀（Memory adapters） |
| Design anchor / revision | `obs-memory-sinks-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M8`（横切第一刀，不关 `OBS-M2`） |
| 唯一 owner | ITEM-24 Observability Adapters |
| Contract / Behavior | `CTR-ITEM-24-004/006/012/014`；只读 `CTR-001/002/003`；`BEH-003/004/005/006/008/012` 的 adapter 子集 |
| 已完成前置 | `002-A` Port、`003` projector 均 `done/accepted` |
| 解锁消费者 | 后继 Host adapter / 010 facade / TestKit；不关 `OBS-M2` |
| 明确不解锁 | Host journal、Eval/Card/Scanner、public `subscribe`、`sourceEventRef` |
| 迁移分类 | `全新实现`；Port 形状 `借鉴` 002-A；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 8/8；003/002-A 回归 19/19；review Blocker/P1=`0/0`。内部 Memory sinks only。不关 `OBS-M2`。

**可开始开发。** 进程内 append-only `AuditSinkPort` 与 best-effort `TelemetrySinkPort`。`auditBeforeCommit` 无 durable receipt 时，经 003 projector 的业务 commit 计数必须为 0。

## 0. Blockers

| Blocker | 状态 | 事实 |
|---|---|---|
| `01` 002-A Port | **closed** | 只实现已冻 interface；不改五 Port 文件 |
| `02` 003 projector | **closed** | 集成测试注入本页 adapter；不改 projector |
| `03` FX-003 全量 Host faults | **out of scope** | 本页自有 `FX-ITEM-24-003` 第一刀 10 行 |
| `04` ITEM-04 journal | **out of scope** | 入参已是 `AuditProjectionV1` / `TelemetryProjectionV1`；禁止 `/session/` |
| `05` Host durable sink | **out of scope** | 不发明 Host command；Memory ≠ Host 证据 |
| `06` 002-B / 006 / 007 / 009 | **out of scope** | Eval/Card/Scanner 不在本刀 |

## 1. 功能与目标

给 003 projector 一份可替换的生产形状 Memory sink：audit 只追加、同投影重放回同一 `ref`；telemetry 失败只报 health/gap。用户结果：before-commit audit down → 业务写 0；telemetry down → 业务仍可完成。

### 1.1 非目标

Host adapter、subscribe、export、TestKit、facade、Eval/Card/Scanner、第二 journal、`sourceEventRef`、改 001-A/002-A/003/004-A/005 产品文件、package/API、`OBS-M2` 关闭声明。

## 2. 必要背景与系统边界

003 的 test fake 把 `ref.id` 固定为 `aud-1`。本页是 **ref 分配 owner**：按冻结公式派生 `ExactRef<"audit-append">`。幂等键抄 002-A：`eventId + streamRef.kind + streamRef.id + streamRef.revision + sequence + projectionKind + schemaVersion`。同一 source 但 `auditKind` / `auditGate` / payload 不同 → `OBS_EVENT_INVALID`，不得写第二行。

只可 import 同域 `ports/*`、`domain/schemas` 的 type、kernel `ExactRef` / sha256。禁止 `/session/`、`/host/`、`/public/`、`fs`、`Date`。

开工前确认无其他 writer 占 `observability/adapters/**`。

## 3. 架构位置与调用链

```text
003 createCanonicalEventProjectionService
→ createMemoryAuditSinkV1 / createMemoryTelemetrySinkV1
   → AuditSinkPort.append / status
   → TelemetrySinkPort.emit / health
→ 测试 harness：仅当 project.ok 且（无 audit 或 auditCommitGate=passed）才 ++businessCommit
```

Host create/write 计数恒 0。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/observability/adapters/memory-audit-sink.ts
packages/sdk/src/observability/adapters/memory-telemetry-sink.ts
packages/sdk/test/item-24/sink-recovery.test.ts
packages/sdk/test/item-24/fixtures/sink-faults-v1.json
```

禁止第三生产文件、barrel、class、default export。标识符不得出现 `sourceEventRef`、`SecretScanner`、`EvalReplay`、`CompletionEvidence`。

```ts
export type MemoryAuditSinkModeV1 = "ok" | "unavailable" | "corrupt";
export type MemoryTelemetrySinkModeV1 = "accept" | "gap" | "degraded";
export function createMemoryAuditSinkV1(
  input?: unknown,
): AuditSinkPort;
export function createMemoryTelemetrySinkV1(
  input?: unknown,
): TelemetrySinkPort;
```

`createMemoryAuditSinkV1` 闭集可选 `{mode, entries}`。`entries` 是调用方持有的 append-only 数组（重启 = 新实例 + 同一数组）。缺省 `mode="ok"`，`entries=[]`。extra/symbol → 仍返回 Port，但 `append`/`status` 对非法 create 形态视为 `OBS_EVENT_INVALID`；更简单：create 非法（非 object / extra key / 非法 mode）→ 返回的 Port 每次调用都 `OBS_EVENT_INVALID`。推荐：create 只接受闭集，非法则当作 `{mode:"ok",entries:[]}` **禁止**——必须 fail closed：非法 create 返回的对象仍实现 Port，方法一律 `{status:"error",code:"OBS_EVENT_INVALID"}`。

`append`：

1. `validateAuditProjectionV1`；失败原样返回，log 不变。
2. `mode==="unavailable"` → `OBS_AUDIT_UNAVAILABLE`，log 不变。
3. `mode==="corrupt"` → `OBS_AUDIT_CORRUPT`，log 不变。
4. lookup key = 002-A 幂等键（**不含** `auditKind`）。
5. 已有行且 `auditKind`/`auditGate`/payload digest 全等 → 同 `ref`，`replayed:true`，不 push。
6. 已有行但字段不同 → `OBS_EVENT_INVALID`，不 push。
7. 否则 push 冻结行，`replayed:false`，`durable:true`。
8. 禁止 update/delete/splice；禁止改已有行字段。

`ref`：`kind:"audit-append"`，`revision:1`，

```text
id = "aud-" + sha256Hex(utf8(
  "prologue-audit-append-v1\0"
  + eventId + "\0"
  + streamRef.kind + "\0" + streamRef.id + "\0"
  + String(streamRef.revision) + "\0"
  + sequenceDecimal + "\0"
  + auditKind + "\0" + auditGate
)).slice(0, 32)
```

`sequenceDecimal` 为无前导零十进制。`status(ref)`：`unavailable`→`OBS_AUDIT_UNAVAILABLE`；`corrupt`→`OBS_AUDIT_CORRUPT`；无匹配 id→ok `{state:"absent",ref}`（无 source 键）；匹配→ok durable 行。

`createMemoryTelemetrySinkV1` 闭集可选 `{mode}`，缺省 `accept`。非法 create 同上，方法一律 `OBS_EVENT_INVALID`。

`emit`：先 `validateTelemetryProjectionV1`。`accept` → `{health:"ok",accepted:true}`；`gap`/`degraded` → `{health:该值,accepted:false}`。不 throw。不产生 `OBS_SINK_BACKPRESSURE`。`health()` 返回 `{schemaVersion:1,health}`：`accept`→`ok`，其余为对应字面。

## 5. Contract

### CTR-ITEM-24-004 / 006 / 012 / 014

- **Surface：** 两 factory + 两 Port 实现。无 package/API。
- **输入 / 输出：** 已投影的 `AuditProjectionV1` / `TelemetryProjectionV1` → 002-A receipt。
- **稳定错误：** audit：`OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED` / `OBS_AUDIT_UNAVAILABLE` / `OBS_AUDIT_CORRUPT`。telemetry：`OBS_EVENT_INVALID`（非法 create/input）。
- **Mock / 消费方：** 003 projector 与 focused test。未注入 Host 不得称 durable Host audit。
- **版本：** `obs-memory-sinks-v1` / schema `1`。改 ref 公式、允许 rewrite、把 telemetry 成功当 audit durable 为 breaking。

## 6. 行为与边界

适用 BEH-004 同投影 replay；BEH-008 telemetry down 不改业务；BEH-012 before-commit 失败业务写=0。

N/A：Host restart durability、Eval live effect、secret-scan、public subscribe。

并发：telemetry 有界仍由 003 inflight=1 负责；本页 emit 不阻塞。安全：error JSON 无 secret / 绝对路径 / reasoning。

永久禁止改 001-A～005 产品文件、ITEM-02/03/04/10/12/13/27、roadmap、其他 ITEM-24 WO。

## 7. 验收

cwd `/Users/yijunwang/code/prologue`，exit `0`。

`FX-ITEM-24-003`=`packages/sdk/test/item-24/fixtures/sink-faults-v1.json`。根 key 恰好且按序 `schemaVersion,fixtureId,rows`；`schemaVersion===1`，`fixtureId==="FX-ITEM-24-003"`。`rows` 恰好 10 元；行 key 恰好且按序 `id,operation,input,expected`。无真实 secret，无 `sourceEventRef` 字段。

从 `FX-ITEM-24-011` **抄** `EVT-KD`=`HAPPY-AUDIT-KEY-DESTROY` 的 `event`，`EVT-HH`=`HAPPY-AUDIT-HOST-HANDSHAKE` 的 `event`，`EVT-STD`=`HAPPY-SAFE-EVENT-STANDARD` 的 `event`。`KD` = 001-A 该行投影所需 `auditKind:"key_destroy"` / `auditGate:"auditBeforeCommit"`。runner 用 001-A `projectAudit` 得到投影再 `append`。禁止按 `id` 分派 expected。

| id | operation | input | expected |
|---|---|---|---|
| `HAPPY-AUDIT-APPEND` | `append` | mode ok + KD 投影 | ok；`durable:true`；`replayed:false`；`ref.kind=audit-append`；`ref.revision=1` |
| `REC-AUDIT-REPLAY` | `append` | 同一 entries 再 append 同投影 | 同 `ref`；`replayed:true`；`entries.length===1` |
| `NEG-AUDIT-KIND-CONFLICT` | `append` | 先 KD 成功，再同 event 改 `host_handshake` | `{status:error,code:OBS_EVENT_INVALID}`；length 仍 1 |
| `NEG-AUDIT-UNAVAILABLE` | `append` | mode unavailable + KD | `{status:error,code:OBS_AUDIT_UNAVAILABLE}`；length 0 |
| `NEG-AUDIT-CORRUPT` | `append` | mode corrupt + KD | `{status:error,code:OBS_AUDIT_CORRUPT}`；length 0 |
| `HAPPY-STATUS-ABSENT` | `status` | mode ok；ref.id=`aud-missing` rev 1 | ok `{state:absent}` |
| `HAPPY-TELEMETRY-ACCEPT` | `emit` | mode accept + STD telemetry 投影 | ok；`accepted:true`；`health:ok` |
| `HAPPY-TELEMETRY-GAP` | `emit` | mode gap + STD | ok；`accepted:false`；`health:gap` |
| `GATE-BEFORE-COMMIT-ZERO` | `projectGate` | audit unavailable + 003 + KD before-commit | project `{status:error,code:OBS_AUDIT_UNAVAILABLE}`；`businessCommit===0`；append length 0 |
| `GATE-TELEMETRY-GAP-BUSINESS-OK` | `projectGate` | audit 不请求；telemetry gap；route `[safe_event,telemetry]` | project ok；`businessCommit===1`；`telemetry.health=gap` |

独立断言：`REC-AUDIT-REPLAY` 用新 factory + 同一 `entries`（模拟重启）；`GATE-*` 必须 `createCanonicalEventProjectionService` + 本页 adapter，不得再写第三套 fake；`ref.id` 必须等于 §4 公式；生产源码零 `/session/` `/host/` `/public/` 与禁止标识符；error JSON 无 `secret`/绝对路径/`reasoning`；append-only：测试不得调用不存在的 delete/update。

```bash
node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-24/sink-recovery.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-24/projection.test.ts packages/sdk/test/item-24/obs-m2-ports.test.ts
git diff --check -- packages/sdk/src/observability/adapters/memory-audit-sink.ts packages/sdk/src/observability/adapters/memory-telemetry-sink.ts packages/sdk/test/item-24/sink-recovery.test.ts packages/sdk/test/item-24/fixtures/sink-faults-v1.json
```

DoD：产品 diff 恰好四 allowlist 文件；无 package/API；门绿；10 行命中；不改 001-A～005；不声明 `OBS-M2` 关闭。

## 8. 失败与恢复

若必须 import journal/Host、写第二 cursor、或把 Memory 标成 Host durable，停工 `contract_review`。失败只改四文件后重跑。

## 9. 开工顺序

1. 确认 002-A/003 `done/accepted`，`observability/adapters/` 不存在或仅本刀。
2. 写两 adapter，再写 10 行 fixture + focused test（含 003 gate）。
3. 跑 §7。实现者不改 README/roadmap。
