# ITEM-25 Headless / Background / Harness 合同

## 合同版本

Contract version: 1.0.0-draft。Headless facade 为 opt-in surface；是否随 1.0 发布由 D-06 决定，不因 contract 草案而自动进入 P0。

## 条款

### CTR-ITEM-25-001 — input

background.enqueue 需要 frozen AgentStartInput、runAt、idempotencyKey；OwnerScope 由 Runtime 派生，public command 不接受 owner/appId/subjectId 覆盖。schedules.create 需要 IANA timezone、cron spec、missed-run/DST policy、job template 与 key；cancel/update/delete 需要 exact ref/expectedRevision。harness.start/continue 需要显式 requested harness 或 auto policy、capability requirements 和 deadline。workspace CRUD 只作用于 Runtime 当前 owner。

### CTR-ITEM-25-002 — output

返回 immutable Job/Schedule/Workspace snapshot、OperationHandle 与 receipt。claim receipt 含 lease token/expiry；HarnessResolutionReceipt 含 requested/effective adapter、capability matrix、opaque adapterSessionRef 与 fingerprint。通知返回 effect receipt；大 stdout/transcript 只返回 ResultResourceRef。

### CTR-ITEM-25-003 — error

稳定错误码至少包括 HEADLESS_CAPABILITY_UNAVAILABLE、BACKGROUND_JOB_NOT_FOUND、BACKGROUND_REVISION_CONFLICT、BACKGROUND_LEASE_LOST、BACKGROUND_DEADLINE_EXCEEDED、SCHEDULE_INVALID、SCHEDULE_DUPLICATE_TICK、HARNESS_UNAVAILABLE、HARNESS_CAPABILITY_MISMATCH、HARNESS_SESSION_LOST、WORKSPACE_SCOPE_DENIED、BACKGROUND_RECONCILIATION_REQUIRED。

### CTR-ITEM-25-004 — Host、queue 与 effect

HeadlessHost 实现 ITEM-02 同一 HostContract；缺 Keychain/sandbox/network enforcement 时明确 unavailable。队列以 CAS+lease 保证单 claim，不承诺 Provider exactly-once。notification、外部 harness 和任何 side effect 均走 Effect Ledger；dispatch 后未知不得自动重放。

### CTR-ITEM-25-005 — harness truth

HarnessPort 声明 executable/perception/unavailable/undetermined capability。显式选择不可用时 HARNESS_UNAVAILABLE；auto 仅按固定 policy 选择，并记录候选与 effective adapter，不静默改模型/权限。adapterSessionRef 对 App/Agent opaque，恢复时只用于对应 adapter 对账。

### CTR-ITEM-25-006 — mock

createHeadlessTestKit 提供 virtual clock、durable queue fake、lease/crash controls、scripted Harness、Notification fake 与 Workspace repository，复用生产 reducers/validators/resolver。Mock 不得宣称 OS sandbox、Keychain 或真实后台存活，除非注入相应 conformance adapter。

### CTR-ITEM-25-007 — consumer

消费者为 CLI/CI Host、App 后台服务、Agent runtime、通知 adapter 和单用户 workspace UI。消费方只持有 snapshots/receipts/opaque session refs；不得取得队列 repository、Host secret 或另一 owner 的 Workspace。

### CTR-ITEM-25-008 — version

Job template 固定所引用合同与 ExactRefs；恢复不得解析 latest。新增 schedule policy/harness capability 为 minor；改变 missed-run、lease、fallback、owner 或 side-effect 语义为 major。adapter capability matrix 独立带 schemaVersion。

### CTR-ITEM-25-009 — cron 与取消

Schedule tick identity 由 scheduleRef + nominal instant 组成，重复 tick 返回同一 enqueue receipt。取消只阻止后续 dispatch；已 dispatched 的 notification/harness attempt 根据 receipt 进入 completed/unknown，不伪称撤销。

### CTR-ITEM-25-010 — schedule/DST/missed-run 与 Job 状态

V1 cron 语法固定 5-field `minute hour day-of-month month day-of-week`，不支持 seconds/year/vendor macro；timezone 必须为锁定 tzdb version 可解析的 IANA name。DST repeated local time policy=`first | second | both`（P0 Domain `classifyDstRepeatedLocalTimePolicyV1({ dstRepeatedLocalTimePolicy })`；未知字面 `SCHEDULE_INVALID`），nonexistent local time policy=`skip | next_valid`（P0 Domain `classifyDstNonexistentLocalTimePolicyV1({ dstNonexistentLocalTimePolicy })`；未知字面 `SCHEDULE_INVALID`）；missed-run policy=`skip | run_latest | catch_up_bounded`（P0 Domain `classifyMissedRunPolicyV1({ missedRunPolicy })`；未知字面 `SCHEDULE_INVALID`；本刀不读 `maxRuns`），其中 catch-up 必须给 `maxRuns<=24` 和 oldest-first。`TickId = hash(schedule exact ref + nominal local datetime + UTC offset + tzdb version)`，因此 repeated hour 的两个 instant 可区分、重启可去重；tzdb/policy 改变创建新 Schedule revision，不重解释旧 Tick。

BackgroundJob 状态固定 `queued → claimed → running → completed | failed | cancelled | reconciliation_required`，另允许 `queued → cancelled`、`claimed → queued` 仅在 lease 过期且 dispatch fence 未写入。heartbeat 只续租当前 lease token；lease lost worker 不能 commit。missed/catch-up 只 enqueue frozen template，绝不绕过当前 policy/capability preflight。

### CTR-ITEM-25-011 — public facade 与 ports

```ts
interface BackgroundFacade {
  enqueue(input: BackgroundEnqueueInput): Promise<BackgroundEnqueueReceipt>;
  get(ref: ExactRef<"background-job">): Promise<BackgroundJobSnapshot>;
  list(input: BackgroundJobListQuery): Promise<BackgroundJobPage>;
  cancel(input: BackgroundCancelInput): Promise<BackgroundMutationReceipt>;
  schedules: ScheduleFacade;
}

interface BackgroundQueuePort {
  enqueue(input: BackgroundQueueRecord): Promise<BackgroundEnqueueReceipt>;
  claim(input: BackgroundClaimInput): Promise<BackgroundClaimReceipt>;
  heartbeat(input: BackgroundHeartbeatInput): Promise<BackgroundLeaseReceipt>;
  markDispatch(input: BackgroundDispatchFenceInput): Promise<BackgroundDispatchReceipt>;
  complete(input: BackgroundCompleteInput): Promise<BackgroundMutationReceipt>;
  releaseUnstarted(input: BackgroundReleaseInput): Promise<BackgroundMutationReceipt>;
  get(ref: ExactRef<"background-job">): Promise<BackgroundJobSnapshot | undefined>;
  list(input: BackgroundQueueQuery): Promise<BackgroundJobPage>;
}

interface HarnessPort {
  capabilities(input: HarnessCapabilityInput): Promise<HarnessCapabilityReceipt>;
  start(input: HarnessStartInput): Promise<HarnessDispatchReceipt>;
  continue(input: HarnessContinueInput): Promise<HarnessDispatchReceipt>;
  status(ref: ExactRef<"harness-attempt">): Promise<HarnessAttemptStatus>;
  cancel(input: HarnessCancelInput): Promise<HarnessCancelReceipt>;
  close(input: HarnessCloseInput): Promise<HarnessCloseReceipt>;
}

interface NotificationPort {
  prepare(input: NotificationPrepareInput): Promise<NotificationIntent>;
  dispatch(input: NotificationDispatchInput): Promise<NotificationEffectReceipt>;
  status(ref: ExactRef<"notification-effect">): Promise<NotificationEffectStatus>;
}
```

Public input 不接受 owner/app/principal、queue/lease token、raw notification endpoint、Harness session object、workspace repository 或 credential。OwnerScope 由 Runtime 派生；lease/fence token 只在 worker application 内传递。通知目标是 App composition 签发的 opaque local callback ref；任意 remote destination、多协议 outbound 与可靠 delivery 是 ITEM-26 P2 port，不由 NotificationPort暗中实现。

### CTR-ITEM-25-012 — queue lease/fence、retry 与 recovery

claim 以 job exact revision + opaque lease token + monotonic lease expiry返回；只有当前 token 可 heartbeat、写 dispatch fence、commit terminal。dispatch fence 固定 attempt/AgentStart resolution/policy/capability/idempotency fingerprints；fence 前 lease expiry可 `claimed→queued`，fence 后 worker loss 只能 status/reconcile，不能 reclaim并重复 dispatch。provider/harness/notification retry 仅遵从其 Effect receipt与 deadline/backoff，queue重新 claim不是重试授权。

enqueue identity为 owner+action+idempotencyKey+frozen template fingerprint；cron enqueue额外绑定 TickId。相同 key/fingerprint返回原receipt，不同fingerprint=`IDEMPOTENCY_CONFLICT`。terminal immutable；late worker completion只写bounded reconciliation observation，不能覆盖已提交 terminal。

### CTR-ITEM-25-013 — Harness resolution/capability boundary

Harness descriptor/ref kinds使用 lower-kebab，例如 `harness-adapter`、`harness-session`、`harness-attempt`。resolution 固定 requested adapter exact ref或 explicit auto policy exact ref、candidate ordered list、required/effective capabilities、Host/policy fingerprints和expiry。capability状态=`executable | perception-only | unavailable | undetermined`；只有executable且满足全部要求可start。explicit不可用不fallback；auto只按固定policy选一次，恢复使用原effective ref，不重新解析latest。

Harness input只有frozen AgentStart/Continue envelope、ResultResource refs、opaque authorized-root/credential grants与deadline；stdout/transcript/body进入ResultResource。start/continue/notification按canonical Effect class `safe_read | mutating_local | mutating_external | user_visible_effect | unknown` 分类；external Harness通常`mutating_external|unknown`，notification为`user_visible_effect`。dispatch unknown进入 `BACKGROUND_RECONCILIATION_REQUIRED`。

### CTR-ITEM-25-014 — Schedule/Workspace/notification ownership

Schedule repository是唯一 schedule/Tick writer；扫描器只产生 nominal tick candidates，由同一 service CAS enqueue。tzdb version作为runtime asset exact digest记录；系统tzdb漂移不能重解释既有schedule。Schedule update创建新revision，旧tick identity保留。Workspace是当前owner的可选本地聚合，方法create/get/list/update/archive，输入不接受subject；它不提供ACL/grant/channel/team，不能替代OwnerScope。

Notification只在Job terminal commit后由outbox record准备并经ITEM-10 Effect dispatch；App callback返回immutable receipt/status。通知失败不改Agent terminal，但outbox保持failed/reconciliation-required并可显式重试；内容只有safe summary/ref，不含stdout/transcript/secret/path。

### CTR-ITEM-25-015 — local V1/P1 与 Nexus cloud boundary

ITEM-25只拥有本机 HeadlessHost、local durable queue/schedule、local Harness adapter contract、personal Workspace与local Notification callback。Nexus `NX-AUT-*` 本地schedule/background/worker lifecycle下沉到此处；cloud scheduler/reliability、多设备sync、external/local-agent connection、任意Destination/OutboundEffect、多人scope属于ITEM-26 P2 ports。P1未启用时production composition返回structured unavailable且无timer/worker/process/network；Mock不可把virtual clock/worker声称真实后台存活。

改变cron/DST/TickId、lease/fence/reclaim、Harness resolution/fallback、notification Effect/recovery、workspace owner或local/P2 boundary属major/security review。

### CTR-ITEM-25-016 — Runtime-attached Heartbeat（P0）

```ts
interface RuntimeHeartbeatFacade {
  attach(input: {
    sessionRef: ExactRef<"session">;
    runRef: ExactRef<"agent-run">;
    intervalMs: number;
    triggerRef: ExactRef<"heartbeat-trigger">;
    idempotencyKey: string;
  }): Promise<RuntimeHeartbeatReceipt>;
  detach(input: {
    heartbeatRef: ExactRef<"runtime-heartbeat">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<RuntimeHeartbeatReceipt>;
  get(ref: ExactRef<"runtime-heartbeat">): Promise<RuntimeHeartbeatSnapshot>;
}
```

Heartbeat 是当前 Runtime instance 存活期内的 Session-attached 有界唤醒，不是 BackgroundJob lease heartbeat、cron、HeadlessHost 或 App 关闭后存活保证。`intervalMs` 固定在 5s..24h，同 Session/Run 最多一个 active registration。每个 tick 只通过 ITEM-08 committed continuation/control boundary 提交一个 `heartbeat` trigger fact，不直接调用 model/Tool/Host。Run 已有 active Turn 时 tick coalesce；Pending、paused、terminal、reconciliation-required 时只记录 bounded skipped receipt，不越过 gate。

Runtime shutdown 必须先停止 timer 与新 tick；未消费 tick 不 catch up，不转换为 P1 queue/schedule。重启后只有 App 重新 attach 才继续。Mock 可用 virtual clock 证明 coalescing/idempotency/state gate，但不声称真实后台存活。

## CTR-ITEM-25-017 Missed-run policy domain（001-A）

`WO-ITEM-25-001-A` 已验收 `classifyMissedRunPolicyV1` 的三字面。不实现 maxRuns、oldest-first、cron、tzdb 或 TickId。

- **Surface：** `packages/sdk/src/headless/core/domain/missed-run-policy.ts#classifyMissedRunPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ missedRunPolicy }` → frozen `{ missedRunPolicy }`。
- **稳定错误：** `SCHEDULE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-25-011`。后继 001 reducer / 005 scheduler。
- **版本：** `1`。maxRuns/cron/tzdb/TickId/001 整页进入本切片为 breaking。

## CTR-ITEM-25-018 DST repeated-local-time policy domain（001-B）

`WO-ITEM-25-001-B` 已验收 `classifyDstRepeatedLocalTimePolicyV1` 的三字面。不实现 nonexistent、cron、tzdb 或 TickId。

- **Surface：** `packages/sdk/src/headless/core/domain/dst-repeated-policy.ts#classifyDstRepeatedLocalTimePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ dstRepeatedLocalTimePolicy }` → frozen `{ dstRepeatedLocalTimePolicy }`。
- **稳定错误：** `SCHEDULE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-25-012`。后继 001 reducer / 005 scheduler。
- **版本：** `1`。nonexistent/cron/tzdb/TickId/001 整页进入本切片为 breaking。

## CTR-ITEM-25-019 DST nonexistent-local-time policy domain（001-C）

`WO-ITEM-25-001-C` 已验收 `classifyDstNonexistentLocalTimePolicyV1` 的两字面。不实现 cron、tzdb 或 TickId。

- **Surface：** `packages/sdk/src/headless/core/domain/dst-nonexistent-policy.ts#classifyDstNonexistentLocalTimePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ dstNonexistentLocalTimePolicy }` → frozen `{ dstNonexistentLocalTimePolicy }`。
- **稳定错误：** `SCHEDULE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-25-013`。后继 001 reducer / 005 scheduler。
- **版本：** `1`。cron/tzdb/TickId/001 整页进入本切片为 breaking。

## CTR-ITEM-25-020 Headless module-local core（013）

`WO-ITEM-25-013` 把已验收 Domain 收入 `headless/core/{domain,index.ts}`。不改变 missed-run / DST policy 分类行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/headless/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-25/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

