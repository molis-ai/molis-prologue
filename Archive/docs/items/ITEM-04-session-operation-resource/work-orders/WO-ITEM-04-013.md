# WO-ITEM-04-013 技术任务书

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-013` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前唯一 owner | ITEM-04 Session read-only replay application capability |
| 前置 Work Order | `WO-ITEM-04-004`、`WO-ITEM-04-005`、`WO-ITEM-04-006` |
| Requirement / Contract / Behavior | `CTR-ITEM-04-011` / `BEH-ITEM-04-016` |

> source 审计结论：ACT-013 的真实职责是独立 P1 read-only replay，不是 live delivery、第二套 Event/Operation/Result owner，也不是 ITEM-30 migration conformance。current source 与 canonical Item 文档尚未闭合 immutable replay window、Session→stream locator、terminal fact 一致观察和 projection preimage。因此本页给出唯一最小 target，但第 0.2 节 blocker 关闭前产品 write allowlist 为空，`设计状态` 保持 `incomplete`，`执行状态` 保持 `blocked`。

## 0. 当前裁决与 exact blockers

### 0.1 canonical 裁决和 source pins

1. ACT-013 只生产 exact Session immutable projection 与 frozen finite `CanonicalEvent` iterator。
2. finite replay 只消费 ACT-005 canonical page/cursor truth；ACT-006 只能是 composite/type-level prerequisite，runtime wake/subscribe/timer call count 必须为零。
3. Operation/Attempt terminal fact 归 ACT-004/005，ResultResource 归其既有 owner，public P1 facade 归 ACT-014-B。
4. ACT-014-B 是下游 consumer，其测试不能反向成为 ACT-013 focused gate。
5. ITEM-30/Nexus 只经 public facade 消费 offline history/recovery，不拥有第二 replay implementation。
6. schema v1 没有 accepted retention manifest 时，retained-prefix loss、断链或 digest mismatch 都是 `EVENT_GAP`，不得猜成 `partial`。

| source | 审计 SHA-256 | 本 WO 消费的事实 |
|---|---|---|
| `requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | P1 read-only history/replay 用户结果 |
| `architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | 分层、单写 owner、ref-only、安全摘要 |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-013、FX-010、VAL-007 |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | CTR-011 public shape、cursor range、errors |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | BEH-016 deterministic/partial/zero effects |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | terminal orchestration target |
| `WO-ITEM-04-005.md` | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | durable event page/cursor target |
| `WO-ITEM-04-006.md` | `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | live-only split |
| `WO-ITEM-04-012-B.md` | `d381de900597635f1ca28b7c51312e559ed2fb7d871c10afb107e7ce563d998a` | P1 metadata 与 replay 独立 |
| ITEM-02 Journal Contract | `58ef4bce754b45abaaa67a51ab142513ca62f77ee02254df7484813e584c601b` | durable read capability 上界 |

pins 是审计 preimage，不是 acceptance 证明；executor 开工前必须重算，改变即停止并重审。

### 0.2 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-013-01` | ACT-004 未 accepted，terminal source 不存在 | ACT-004 | 接受 source/fixture/tests 与 immutable terminal observation |
| `BLOCK-04-013-02` | ACT-005 未 accepted，Event page/cursor source 不存在 | ACT-005 | 接受 source/fixture/tests；本 WO 只 import，不复制 codec |
| `BLOCK-04-013-03` | Plan 把 ACT-006 列为 runtime 前置 | ITEM-04 Plan | 标为 composite/type-only 或移除 runtime edge；calls=0 |
| `BLOCK-04-013-04` | Session→event stream locator/topology 未冻结 | CTR-003/004 source | source 内部解析 exact locator；Application 不拼 stream id |
| `BLOCK-04-013-05` | stale ref、archive、purge visibility 未冻结 | CTR-002 Session | 接受 visibility/authorization 与 `SESSION_NOT_FOUND` |
| `BLOCK-04-013-06` | immutable tail/range window 与 digest 未定义 | ACT-005/ITEM-02 | 接受 frozen tail、inclusive end、window digest |
| `BLOCK-04-013-07` | Event 与 terminal fact 无一致观察 | ACT-011/source | 接受 single snapshot 或 old/partial/new，禁止 torn complete |
| `BLOCK-04-013-08` | replay source Port 不存在 | CTR-011 | 接受第 5.3 节 narrow Port |
| `BLOCK-04-013-09` | Plan 两文件输出无法容纳 Domain/Port/fixture | ITEM-04 Plan | 接受第 7.4 节五文件 allowlist |
| `BLOCK-04-013-10` | FX-010 无 producer/schema/count | Plan/ACT-013 | 接受第 7.1～7.3 节 fixture |
| `BLOCK-04-013-11` | `partial` 与 `EVENT_GAP` 边界未闭合 | CTR-011/BEH-016 | 接受第 6.2 节 |
| `BLOCK-04-013-12` | projection arrays/observation 无 caps | CTR-011 | 接受第 5.5 节全部 caps |
| `BLOCK-04-013-13` | `limit` total/page 含义不明 | CTR-011 | 总 yield 1..1000，page≤200 |
| `BLOCK-04-013-14` | iterator lazy/return/concurrent-next/failure 未定义 | CTR-011 | 接受第 6.3 节 state machine |
| `BLOCK-04-013-15` | terminal event/ref/result binding proof 缺失 | ACT-004/005 | 提供 cursor/event digest/fingerprint/fact digest |
| `BLOCK-04-013-16` | terminal fact 已提交而 event intent pending 语义缺失 | ACT-004/005 transaction | bounded declared gap；不猜 terminal/resource |
| `BLOCK-04-013-17` | Operation ref revision/dedupe/order 未冻结 | CTR-003/011 | first-seen slot + verified higher revision replacement |
| `BLOCK-04-013-18` | ResultResource ref dedupe/order/cap 未冻结 | CTR-004/011 | exact tuple、terminal first-seen、每 fact≤32 |
| `BLOCK-04-013-19` | projection digest preimage 未冻结 | CTR-011 | 接受第 5.6 节 |
| `BLOCK-04-013-20` | gapRef grammar/mint/anchor 未冻结 | CTR-011 | 接受第 5.7 节，Domain 唯一 mint |
| `BLOCK-04-013-21` | capacity overflow 行为缺失 | CTR-011 | hard caps + deterministic partial gap |
| `BLOCK-04-013-22` | errors/precedence/source failure mapping 未闭合 | error registry/CTR-011 | 接受第 6.1 节与一个 stable source error |
| `BLOCK-04-013-23` | copy/freeze/alias 规则未定义 | CTR-011 Domain | recursive immutable copy，禁止 source alias |
| `BLOCK-04-013-24` | cancel/timeout v1 边界未冻结 | CTR-011 | v1 无 AbortSignal/timeout；return 是 caller stop |
| `BLOCK-04-013-25` | CAS/lease/idempotency/crash/response-loss N/A 未冻结 | BEH-016 | 接受零写入与 at-least-once resume |
| `BLOCK-04-013-26` | append/terminal/archive/purge linearization 未冻结 | Session/Journal source | 接受第 6.4 节 old/new window |
| `BLOCK-04-013-27` | zero network/live/body/mutation 未结构性强制 | architecture/CTR-011 | Port 仅三种 read，静态 deny gate |
| `BLOCK-04-013-28` | production/Memory capability truth 缺失 | ACT-011/native adapter | production consistent read；Memory 不宣称 durability |
| `BLOCK-04-013-29` | VAL-007 含 ACT-014-B public test，形成反向 gate | ITEM-04 Plan | focused gate 仅 replay test |
| `BLOCK-04-013-30` | ACT-014-B/ITEM-30 consumer 未 accepted | downstream owners | 接受 adapter；ACT-013 不 import consumer |

## 1. 功能与目标

给定 exact `SessionRef`，App 能在无 Provider、Tool、network 和写入的情况下：

1. 得到截至 immutable tail 或 caller 指定 `through` 的只读 Session 投影；
2. 以 after-exclusive / through-inclusive 顺序消费有限 `CanonicalEvent`；
3. 区分 `complete`、`partial` 和 stable integrity error；
4. response loss/restart 后从 caller 最后持久化的 durable cursor 重读。

本 WO 只生产 pure projection Domain、replay Application、narrow source Port、FX-010 与 focused test。非目标：live subscribe、body/attachment read、public facade、native Host、metadata/GC/export、cursor codec、Journal writer、terminal ledger、ITEM-30 adapter。

## 2. 必要背景与系统边界

| 方向 | owner | 本 WO 的关系 |
|---|---|---|
| upstream | Session core/visibility | exact Session existence、authorization、archive/purge visibility |
| upstream | ACT-004 | immutable terminal observation；不调用 reducer/command |
| upstream | ACT-005 | cursor、frozen window、page、event digest |
| upstream | ACT-011/source | event+terminal old/partial/new 一致观察 |
| type-only | ACT-006 | composite capability；runtime calls 0 |
| current | ACT-013 | deterministic projection 与 finite iterator |
| downstream | ACT-014-B | public P1 facade/TestKit |
| downstream | ITEM-30/Nexus | offline replay consumer；禁止 deep import |

ACT-013 是 projection algorithm/digest、projection-local gapRef 和 iterator lifecycle 的唯一 owner；不是 Event/cursor、Operation transition、terminal fact、ResultResource、Session visibility 或 public error registry owner。

Domain/Application 只依赖 TypeScript types 与 injected Port。禁止 runtime/model branch、`process.env`、filesystem、OS、network、wall clock 或 random。Mock 与 production 共用 Contract；Mock 不证明 Host durability/security。

## 3. 架构位置与调用链

```text
App adapter
→ ACT-014-B public facade（下游）
→ SessionReadonlyReplayApplicationService.readProjection
→ SessionReadonlyReplaySourcePort.captureProjection
→ accepted Session visibility + immutable Journal/terminal window
→ buildSessionReadonlyProjection
→ immutable SessionReadonlyProjection
```

```text
App adapter
→ ACT-014-B public facade
→ SessionReadonlyReplayApplicationService.replayEvents
→ lazy SessionReadonlyEventReplay
→ openEventWindow
→ readEventPage(window, after, min(200, remaining))
→ ordered CanonicalEvent / done / stable error
```

禁止链路：ACT-006 wake/subscribe/timer；Provider/Tool/network/approval execute；Session/Operation/Event mutation；ResultResource body read；ITEM-30 adapter。

## 4. 技术逻辑

### 4.1 projection control

1. closed-validate factory；
2. closed-validate exact call descriptor；
3. source 验证 Session visibility；
4. source 验证 through cursor grammar/owner/stream/generation/filter；
5. source 原子返回 events、terminal facts、declared gaps 与 frozen tail；
6. Domain 验证 schema/caps/same-stream/sequence/digest；
7. Domain 验证 terminal fact 绑定 included terminal event；
8. deterministic 投影 refs、completeness、reliableThrough、gapRefs；
9. exact preimage digest、recursive copy/freeze；
10. return；不写 ledger/receipt/event。

### 4.2 finite replay control

1. `replayEvents` 创建 iterator 时 source calls=0；
2. first `next` 才 open frozen window；
3. through absent 以 open 时 tail 为 end，present 为 valid inclusive end；
4. page limit 永远 `min(200, remainingTotal)`；
5. yield 前验证 same-window、strict sequence 与 digest；
6. total limit/end/return 后永久 done；
7. page failure reject 最早未 settled next 一次，随后 done。

### 4.3 deterministic projection

- stream 从 origin 严格连续；missing/duplicate/regression/digest mismatch → `EVENT_GAP`；
- Operation slot key 为 `(kind,id)`，first-seen 决定位置，更高 verified revision 只替换原 slot；
- ResultResource refs 只来自 verified terminal fact，terminal first-seen + fact 内 source order，exact tuple dedupe；
- terminal cursor/digest/operationRef 必须与 included terminal event 相等；
- pending event intent 只形成 gap，不猜 terminal/resource；
- caller through-before-tail、capacity、declared pending → partial；
- complete 仅当 origin→end 连续、tail/requested end reached、无 truncation/gap、terminal bindings 完整；
- reliableThrough 是最后 included cursor，无 event 时 absent。

## 5. Contract

> 本节是解除 blocker 所需的唯一最小 target。API/常量尚未进入 canonical `contract.md`/`behavior.md`/`plan.md`，executor 不能仅凭本页实现。唯一 owner 接受同义 amendment、更新 pins 后，本节才成为 executable Contract。

### 5.1 Domain closed types

```ts
export type SessionReplaySha256 = `sha256:${string}`;
export type SessionReplayGapRef = `replay-gap:v1:${string}`;

export interface SessionReplayTerminalObservationV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly terminalState: "completed" | "failed" | "cancelled";
  readonly terminalEventCursor: EventCursor;
  readonly terminalEventDigest: SessionReplaySha256;
  readonly terminalFingerprint: SessionReplaySha256;
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly factDigest: SessionReplaySha256;
}

export interface SessionReplayDeclaredGapV1 {
  readonly schemaVersion: 1;
  readonly gapRef: SessionReplayGapRef;
  readonly kind: "event-intent-pending";
  readonly reliableThrough?: EventCursor;
  readonly factDigest: SessionReplaySha256;
}

export interface SessionReplayProjectionObservationV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly sourceTailCursor?: EventCursor;
  readonly requestedThrough?: EventCursor;
  readonly sourceTailReached: boolean;
  readonly requestedThroughReached: boolean;
  readonly eventsTruncated: boolean;
  readonly terminalFactsTruncated: boolean;
  readonly events: readonly CanonicalEvent[];
  readonly terminalFacts: readonly SessionReplayTerminalObservationV1[];
  readonly declaredGaps: readonly SessionReplayDeclaredGapV1[];
  readonly sourceWindowDigest: SessionReplaySha256;
}

export type SessionReplayProjectionBuildResult =
  | { readonly status: "ok"; readonly value: SessionReadonlyProjection }
  | {
      readonly status: "error";
      readonly code: "SESSION_REPLAY_RANGE_INVALID" | "EVENT_GAP";
    };

export function buildSessionReadonlyProjection(
  input: SessionReplayProjectionObservationV1,
): SessionReplayProjectionBuildResult;
```

closed descriptor：exact own keys only、plain data object、无 accessor/symbol/prototype surprise、真实 array、有效 Unicode scalar sequence、canonical ref/cursor/digest validator。Domain 不接收 `Record<string, unknown>` 或 raw Provider payload。

### 5.2 immutable public projection

```ts
export interface SessionReadonlyProjection {
  readonly sessionRef: ExactRef<"session">;
  readonly readonly: true;
  readonly completeness: "complete" | "partial";
  readonly reliableThrough?: EventCursor;
  readonly operationRefs: readonly ExactRef<"operation">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly gapRefs: readonly SessionReplayGapRef[];
  readonly projectionDigest: SessionReplaySha256;
}
```

Application 返回前复制并递归 freeze top-level、arrays、refs 和 descriptor。source/caller 后续 mutation 不得改变已返回对象或相同 window 的下一次 digest。

### 5.3 source Port 与 frozen window

```ts
export interface SessionReplayEventWindowV1 {
  readonly schemaVersion: 1;
  readonly sessionRef: ExactRef<"session">;
  readonly streamRef: ExactRef<"event-stream">;
  readonly initialAfter?: EventCursor;
  readonly rangeEndCursor?: EventCursor;
  readonly endReason: "empty" | "source-tail" | "requested-through";
  readonly windowDigest: SessionReplaySha256;
}

export interface SessionReadonlyReplaySourcePort {
  openEventWindow(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly after?: EventCursor;
    readonly through?: EventCursor;
  }): Promise<SessionReplayEventWindowV1>;

  readEventPage(input: {
    readonly window: SessionReplayEventWindowV1;
    readonly after?: EventCursor;
    readonly limit: number;
  }): Promise<CanonicalEventPage>;

  captureProjection(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly through?: EventCursor;
    readonly maxEvents: 512;
    readonly maxTerminalFacts: 256;
    readonly maxDeclaredGaps: 60;
  }): Promise<SessionReplayProjectionObservationV1>;
}
```

Port 只有三种 read method。它不得暴露 append、subscribe、wake、cancel command、ResultResource read、Provider/Tool 或 generic query。window/page 委托 ACT-005 cursor owner；Application 不 mint/decode cursor。`captureProjection` 必须来自 accepted consistent source，禁止顺序 read events 再 read terminal facts 后宣称 complete。

### 5.4 Application API 与 iterator

```ts
export interface SessionReadonlyEventReplay
  extends AsyncIterableIterator<CanonicalEvent> {
  next(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  return(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  [Symbol.asyncIterator](): SessionReadonlyEventReplay;
}

export interface SessionReadonlyReplayApplicationService {
  readProjection(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly through?: EventCursor;
  }): Promise<SessionReadonlyProjection>;

  replayEvents(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly after?: EventCursor;
    readonly through?: EventCursor;
    readonly limit: number;
  }): SessionReadonlyEventReplay;
}

export function createSessionReadonlyReplayApplicationService(input: {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly source: SessionReadonlyReplaySourcePort;
}): SessionReadonlyReplayApplicationService;
```

v1 不接收 `AbortSignal`、timeout、clock、logger 或 capability bag。factory exact keys only。并发 `next` 按调用顺序 FIFO settle；不得预取超过 `min(200, remainingTotal)`，不得建立 unbounded internal queue。

### 5.5 exact capacity constants

| constant | exact value | overflow behavior |
|---|---:|---|
| projection source events | 512 | verified prefix，`partial` + event-capacity gap |
| terminal facts | 256 | stop before excess，`partial` + terminal-capacity gap |
| declared source gaps | 60 | 超过 closed input → `EVENT_GAP`；预留 4 local gap slots |
| output Operation refs | 256 | `partial` + operation-ref-capacity gap |
| output ResultResource refs | 512 | `partial` + result-ref-capacity gap |
| ResultResource refs / fact | 32 | descriptor invalid → `EVENT_GAP` |
| output gap refs | 64 | validation failure；不得静默截断 |
| `replayEvents.limit` | integer 1..1000 | invalid → `SESSION_REPLAY_RANGE_INVALID` |
| internal page limit | 1..200 | `min(200, remainingTotal)` |

所有 caps 在遍历/分配前检查。相同 preimage 的 overflow boundary 必须产生相同 prefix、gapRef 与 digest。

### 5.6 `projectionDigest` exact preimage

1. SHA-256；
2. domain separator UTF-8 bytes：`prologue.session-readonly-projection.v1\0`；
3. 追加无 whitespace canonical UTF-8 JSON；
4. top-level key order：`sessionRef,readonly,completeness,reliableThrough,operationRefs,resultResourceRefs,gapRefs`；
5. absent `reliableThrough` 编码 JSON `null`；
6. ref key order：`kind,id,revision`；
7. arrays 保持第 4.3 节 stable order；
8. digest 自身不进 preimage；
9. 输出 `sha256:<64 lowercase hex>`。

同一 accepted source observation 必须 byte-identical。`sourceWindowDigest` preimage 归 source owner，本 WO 只校验格式并作为 gap anchor。

### 5.7 `gapRef` exact preimage

```text
replay-gap:v1:<lowercase sha256 hex(
  UTF8("prologue.session-replay-gap.v1\0")
  || UTF8(reason)
  || UTF8("\0")
  || UTF8(sourceWindowDigest)
  || UTF8("\0")
  || UTF8(anchor)
)>
```

`reason` closed union：

- `caller-through-before-tail`
- `event-capacity`
- `terminal-fact-capacity`
- `operation-ref-capacity`
- `result-ref-capacity`
- `event-intent-pending`

anchor：有最后可靠 event 时用 cursor canonical string；否则用 SessionRef canonical string；pending gap 再追加 source-declared gapRef。Domain 是 projection-local gap 唯一 mint owner。

### 5.8 stable errors 与 safe descriptor

```ts
export type SessionReadonlyReplayErrorCode =
  | "SESSION_NOT_FOUND"
  | "CURSOR_INVALID"
  | "SESSION_REPLAY_RANGE_INVALID"
  | "EVENT_GAP"
  | "SESSION_REPLAY_SOURCE_UNAVAILABLE";

export interface SessionReadonlyReplayErrorDescriptor {
  readonly code: SessionReadonlyReplayErrorCode;
  readonly operation: "read-projection" | "replay-events";
  readonly retry: "never" | "after-source-recovery";
  readonly lastReliableCursor?: EventCursor;
}
```

`SESSION_REPLAY_SOURCE_UNAVAILABLE` 是 proposed registry addition，未 accepted 前不得公开。descriptor exact own keys only；禁止 message、raw cause、path、stream locator、secret、body、event payload、Provider/Tool input。

## 6. 行为与边界

### 6.1 error precedence

| priority | condition | stable outcome | 后续 source calls |
|---:|---|---|---:|
| 1 | factory descriptor invalid | accepted `RUNTIME_OPTIONS_INVALID` | 0 |
| 2 | call descriptor/ref/limit shape invalid | `SESSION_REPLAY_RANGE_INVALID` | 0 |
| 3 | missing/foreign/unauthorized/purged exact Session | `SESSION_NOT_FOUND` | page 0 |
| 4 | cursor grammar/owner/stream/filter/generation mismatch | `CURSOR_INVALID` | page 0 |
| 5 | explicit after/through ordering invalid | `SESSION_REPLAY_RANGE_INVALID` | page 0 |
| 6 | anchor/sequence/digest/terminal relation corrupted | `EVENT_GAP` | stop |
| 7 | accepted source/storage unavailable | `SESSION_REPLAY_SOURCE_UNAVAILABLE` | stop |
| success | caller range/cap/declared pending only | immutable `partial` | no side effect |

`after === through` 或 after 在 through 之后是 range invalid；through absent 且 after 等于 frozen tail 是合法 empty replay。projection `through` inclusive；events `after` exclusive、`through` inclusive。source error descriptor 未被 registry accepted 前 blocker 22 保持打开。

### 6.2 complete / partial / gap

- `complete`：origin→frozen source tail 连续、tail/requested end reached、无 truncation/gap、terminal bindings 全 verified；
- `partial`：caller 在 tail 前指定 through、capacity truncation，或 accepted source 声明 `event-intent-pending`；
- `EVENT_GAP`：非声明型 sequence gap、duplicate/conflict、digest mismatch、revision regression、terminal-event mismatch 或超出 closed source descriptor；
- schema v1 不支持 retained-prefix loss partial；未来必须由 retention owner 增 schema/version。

### 6.3 iterator state machine

```text
created (source calls 0)
  -- first next --> opening
  -- return -----> done
opening
  -- window ok --> reading
  -- error -----> failed_then_done
reading
  -- event/page --> reading
  -- limit/end --> done
  -- return ----> done
  -- error -----> failed_then_done
done
  -- next/return -> done
```

concurrent `next` FIFO settle；`return` 线性化后不再 yield。已经 resolve 的 event 不撤回。source/page failure 只 reject 最早未 settled `next` 一次，其余 queued calls 以 done settle。v1 不自动 retry；caller 用最后持久化 cursor 新建 iterator。

### 6.4 concurrency linearization

| race | 唯一允许结果 |
|---|---|
| append vs open | 完整旧 tail 或完整新 tail；existing window 不纳入 tail 后 event |
| terminal commit vs capture | old non-terminal complete、declared-gap partial、或 new terminal complete；禁止 torn complete |
| archive vs new read | accepted Session visibility 决定 snapshot 或 `SESSION_NOT_FOUND` |
| purge vs new read | purge 先线性化即 `SESSION_NOT_FOUND` |
| purge vs existing iterator | 每页按 accepted window revalidate；purge 赢后 stop/error，已 yield 不撤回 |
| identical observations | arrays、gapRefs、projectionDigest byte-identical |
| caller/source alias mutation | recursive copy/freeze；已返回值和后续结果不受影响 |

### 6.5 幂等、CAS、lease、crash 与 retry

- 零写入，所以 CAS、lease、mutation queue、idempotency key/ledger 全部 N/A；
- read 不产生 receipt/event，不取得 durable lease；
- ACT-013 无 crash recovery record；restart 后重新 open；
- response loss 可能令 caller 重收最后未持久化 event，语义 at-least-once；
- SDK 不替 caller 保存 acknowledgment，不猜 last processed cursor；
- retry 不得触发 Provider/Tool、command 或 Session/Event mutation。

### 6.6 安全、隐私与 capability truth

1. source Port shape 排除 write/live/body/network capability；
2. only exact Session ref；source 执行 current authorization/visibility；
3. projection 只含 exact refs、有界 gap refs、cursor 和 digest；
4. event payload 必须是 ACT-005 canonical bounded safe envelope；
5. error 不含 raw cause、absolute path、stream locator、正文或 secret；
6. Memory source 只声明 deterministic contract-test capability，不宣称 native durability/security；
7. production capability 只有 consistent source accepted 后才可 advertised；
8. 无 capability 时 fail closed，不 fallback memory，不拼 sequential storage reads。

## 7. 验收

### 7.1 FX-010 closed JSONL header

唯一 fixture：`packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl`。第一行必须是 header，随后恰好 192 个 local case；`caseId` ASCII 升序、全局唯一。

```ts
export interface SessionReadonlyReplayFixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-010";
  readonly localCaseCounts: {
    readonly projection: 40;
    readonly eventRange: 32;
    readonly errorDescriptor: 32;
    readonly recoveryRestart: 32;
    readonly concurrencyWindow: 32;
    readonly securityCapacity: 24;
  };
  readonly predecessorCaseCounts: {
    readonly session: 59;
    readonly operationService: 104;
    readonly eventJournal: 100;
    readonly eventSubscriptionComposite: 108;
  };
  readonly localTotal: 192;
  readonly predecessorTotal: 371;
  readonly acceptanceTotal: 563;
  readonly mutationCount: 16;
}
```

### 7.2 closed case schema

```ts
export type SessionReplayFixtureStepV1 =
  | "source.open"
  | "source.capture"
  | "source.read"
  | "source.response_lost"
  | "source.fail"
  | "iterator.next"
  | "iterator.return"
  | "append.commit"
  | "terminal.commit"
  | "purge.commit"
  | "restart"
  | "barrier.release";

export interface SessionReplayFixtureCallsV1 {
  readonly open: number;
  readonly capture: number;
  readonly readPage: number;
  readonly liveWake: 0;
  readonly subscribe: 0;
  readonly mutation: 0;
  readonly provider: 0;
  readonly tool: 0;
  readonly network: 0;
  readonly resultBodyRead: 0;
}

export type SessionReplayFixtureCommandV1 =
  | {
      readonly kind: "readProjection";
      readonly sessionRef: ExactRef<"session">;
      readonly through?: EventCursor;
    }
  | {
      readonly kind: "replayEvents";
      readonly sessionRef: ExactRef<"session">;
      readonly after?: EventCursor;
      readonly through?: EventCursor;
      readonly limit: number;
    };

export type SessionReplayFixtureExpectedV1 =
  | {
      readonly kind: "projection";
      readonly value: SessionReadonlyProjection;
      readonly calls: SessionReplayFixtureCallsV1;
    }
  | {
      readonly kind: "events";
      readonly values: readonly CanonicalEvent[];
      readonly done: true;
      readonly calls: SessionReplayFixtureCallsV1;
    }
  | {
      readonly kind: "error";
      readonly code: SessionReadonlyReplayErrorCode;
      readonly atStep: number;
      readonly calls: SessionReplayFixtureCallsV1;
    };

export interface SessionReplayFixtureSourceV1 {
  readonly schemaVersion: 1;
  readonly sessionExists: boolean;
  readonly sessionAuthorized: boolean;
  readonly sessionRef: ExactRef<"session">;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sourceTailCursor?: EventCursor;
  readonly events: readonly CanonicalEvent[];
  readonly terminalFacts: readonly SessionReplayTerminalObservationV1[];
  readonly declaredGaps: readonly SessionReplayDeclaredGapV1[];
  readonly sourceWindowDigest: SessionReplaySha256;
}

export interface SessionReadonlyReplayFixtureCaseV1 {
  readonly recordType: "case";
  readonly caseId: `R04-013-${string}`;
  readonly category:
    | "projection"
    | "eventRange"
    | "errorDescriptor"
    | "recoveryRestart"
    | "concurrencyWindow"
    | "securityCapacity";
  readonly initialSource: SessionReplayFixtureSourceV1;
  readonly command: SessionReplayFixtureCommandV1;
  readonly schedule: readonly SessionReplayFixtureStepV1[];
  readonly expected: SessionReplayFixtureExpectedV1;
}
```

每行 exact own keys only。`CanonicalEvent`/`CanonicalEventPage` 嵌套 schema 只引用 accepted ACT-005 fixture Contract，不复制或放宽。

### 7.3 independent oracle 与 mutation score

oracle 不得 import candidate builder、preimage helper、cursor comparator 或 gap mint。它独立实现 cursor/vector relations、sequence/digest chain、terminal binding、Operation revision/stable slot、ResultResource dedupe/order、caps/completeness/gaps、canonical JSON/SHA-256、iterator schedule 与 exact external call counts。

16 mutants 必须逐个被至少一个 case 杀死：

1. 接受 wrong-owner cursor；
2. Application 自行 decode/mint cursor；
3. 调用 live wake；
4. open 后 tail 未冻结；
5. through 当 exclusive；
6. after 当 inclusive；
7. limit 当 page size 或无限总量；
8. 跳过 sequence gap；
9. integrity gap 降级 partial；
10. partial 标 complete；
11. 接受 Operation revision regression；
12. 接受 terminal event mismatch；
13. digest 漏 gaps/resource refs；
14. dereference ResultResource body；
15. 调用 Provider/Tool/mutation；
16. purge 后 existing window 继续读。

mutation score 必须 `16/16`，不得用 candidate throw、snapshot update 或复写 expected 掩盖。

### 7.4 唯一 write allowlist / denylist

source amendments accepted 后唯一产品 allowlist：

1. `packages/sdk/src/session/domain/session-readonly-replay.ts`
2. `packages/sdk/src/session/application/session-readonly-replay.ts`
3. `packages/sdk/src/session/ports/session-readonly-replay-source.ts`
4. `packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl`
5. `packages/sdk/test/item-04/session-readonly-replay.test.ts`

current Plan 未接受五文件投影，所以当前产品 write allowlist 为 **空**。

denylist：Session predecessor；Operation/Attempt reducer/service/repository；Event writer/page/cursor/live subscriber；ResultResource/Attachment/Usage/GC/metadata/directory；public index/facade/TestKit/`public-p1-contract.test.ts`；native/Rust/Host；package/Cargo/lock；其他 WO/fixture；artifact/evidence。

### 7.5 acceptance matrix

| 类别 | 必测结果 |
|---|---|
| positive | empty；complete origin→tail；inclusive through；after-exclusive；Operation revisions；terminal refs |
| negative | invalid descriptor/ref/limit；missing/foreign/purged；wrong cursor；invalid range；event/terminal mismatch |
| boundary | 0/1/512 events；1/256 facts；32 refs/fact；256 Operation；512 Result；60/64 gaps；limit 1/1000；page 1/200 |
| partial | through-before-tail；event/fact/ref cap；declared pending |
| recovery | response loss；restart/resume；source failure；return；delivered event not revoked |
| concurrency | append/open；terminal/capture；archive/purge；concurrent next FIFO；alias mutation |
| security | zero live/network/Provider/Tool/mutation/body read；bounded safe errors |
| mutation | 16 named mutants，score 16/16 |

### 7.6 direct zero-drift validation argv

所有 command 从 repository root 运行；禁止 shell wrapper、glob、隐式 package script 和环境依赖。timeout 到期 terminate process tree；非 expected exit 即失败。exact 9 blocks 见下。

Focused Vitest：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-readonly-replay.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
```

predecessor/composite regression：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

ES2024 strict TypeScript exact source set：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/session-readonly-replay.ts","packages/sdk/src/session/application/session-readonly-replay.ts","packages/sdk/src/session/ports/session-readonly-replay-source.ts","packages/sdk/test/item-04/session-readonly-replay.test.ts"],"timeoutMs":120000,"expectedExitCode":0}
```

FX-010 header/count/order：

```json
{"cwd":".","argv":["node","--input-type=module","-e","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl';const lines=fs.readFileSync(p,'utf8').split(/\\r?\\n/u).filter(Boolean);const h=JSON.parse(lines.shift());const e={projection:40,eventRange:32,errorDescriptor:32,recoveryRestart:32,concurrencyWindow:32,securityCapacity:24};if(h.recordType!=='header'||h.schemaVersion!==1||h.fixtureId!=='FX-ITEM-04-010'||JSON.stringify(h.localCaseCounts)!==JSON.stringify(e)||JSON.stringify(h.predecessorCaseCounts)!==JSON.stringify({session:59,operationService:104,eventJournal:100,eventSubscriptionComposite:108})||h.localTotal!==192||h.predecessorTotal!==371||h.acceptanceTotal!==563||h.mutationCount!==16||lines.length!==192)throw new Error('FX010_HEADER_OR_COUNT');const rows=lines.map(JSON.parse);const ids=rows.map(x=>x.caseId);if(rows.some(x=>x.recordType!=='case')||new Set(ids).size!==192||ids.some((x,i)=>i>0&&x<=ids[i-1]))throw new Error('FX010_CASE_ORDER');for(const [k,n] of Object.entries(e))if(rows.filter(x=>x.category===k).length!==n)throw new Error('FX010_CATEGORY_'+k);"],"timeoutMs":30000,"expectedExitCode":0}
```

source capability/static deny：

```json
{"cwd":".","argv":["node","--input-type=module","-e","import fs from 'node:fs';const ps=['packages/sdk/src/session/domain/session-readonly-replay.ts','packages/sdk/src/session/application/session-readonly-replay.ts','packages/sdk/src/session/ports/session-readonly-replay-source.ts'];const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n');const deny=['CanonicalEventJournalWriter','CanonicalEventSubscriber','EventJournalWakePort','OperationCommandPort','ResultResourceApi','Record<string, unknown>','process.env','Date.now','setTimeout(','setInterval(','console.','append(','subscribe(','executeTool(','executeProvider('];for(const x of deny)if(s.includes(x))throw new Error('WO013_DENY:'+x);"],"timeoutMs":30000,"expectedExitCode":0}
```

exact five-file product allowlist：

```json
{"cwd":".","argv":["node","--input-type=module","-e","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/session/application/session-readonly-replay.ts','packages/sdk/src/session/domain/session-readonly-replay.ts','packages/sdk/src/session/ports/session-readonly-replay-source.ts','packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl','packages/sdk/test/item-04/session-readonly-replay.test.ts'].sort();const r=spawnSync('git',['diff','--name-only','--','packages/sdk'],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(/\\r?\\n/u).filter(Boolean).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('WO013_ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

TypeScript snippet syntax：

```json
{"cwd":".","argv":["node","--input-type=module","-e","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-013.md';const s=fs.readFileSync(p,'utf8');const f=String.fromCharCode(96).repeat(3);const re=new RegExp(f+'ts\\\\n([\\\\s\\\\S]*?)'+f,'gu');const bs=[...s.matchAll(re)].map(x=>x[1]);if(bs.length<7)throw new Error('TS_SNIPPET_COUNT:'+bs.length);for(const [i,b] of bs.entries()){const o=ts.transpileModule(b,{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true});const ds=(o.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(ds.length)throw new Error('TS_SNIPPET_'+i+':'+ds.map(d=>d.code).join(','));}"],"timeoutMs":30000,"expectedExitCode":0}
```

exact argv JSON parse：

```json
{"cwd":".","argv":["node","--input-type=module","-e","import fs from'node:fs';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-013.md';const s=fs.readFileSync(p,'utf8');const f=String.fromCharCode(96).repeat(3);const re=new RegExp(f+'json\\\\n([\\\\s\\\\S]*?)'+f,'gu');const xs=[...s.matchAll(re)].map(x=>JSON.parse(x[1]));if(xs.length!==9)throw new Error('ARGV_COUNT:'+xs.length);for(const [i,x] of xs.entries())if(x.cwd!=='.'||!Array.isArray(x.argv)||x.argv.length<2||!Number.isInteger(x.timeoutMs)||x.timeoutMs<=0||x.expectedExitCode!==0)throw new Error('ARGV_SCHEMA:'+i);"],"timeoutMs":30000,"expectedExitCode":0}
```

scoped whitespace：

```json
{"cwd":".","argv":["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-013.md","packages/sdk/src/session/domain/session-readonly-replay.ts","packages/sdk/src/session/application/session-readonly-replay.ts","packages/sdk/src/session/ports/session-readonly-replay-source.ts","packages/sdk/test/fixtures/item-04/session-readonly-replay-v1.jsonl","packages/sdk/test/item-04/session-readonly-replay.test.ts"],"timeoutMs":30000,"expectedExitCode":0}
```

Rust gate：**N/A**。本 WO 不拥有 Rust/native/Host/Cargo 文件。若实现必须新增 Rust，视为 owner/architecture 变化，停止并修订上游，不扩 allowlist。

## 8. 失败与恢复

### 8.1 failure matrix

| failure | externally visible result | recovery boundary |
|---|---|---|
| invalid input | stable safe error | source 0；无 recovery record |
| missing/purged Session | `SESSION_NOT_FOUND` | caller 重新取得 exact ref；不 fallback |
| invalid cursor/range | `CURSOR_INVALID` / `SESSION_REPLAY_RANGE_INVALID` | caller 修正 descriptor |
| event/terminal integrity gap | `EVENT_GAP` | fail closed；canonical owner reconcile |
| source unavailable | proposed stable source error | source recovery 后新建 read/iterator |
| projection response lost | caller 可重读 | same observation 可重现；new open 可见新 tail |
| event response lost | caller 从最后 durable cursor 重开 | 最后未 durable event 可重复 |
| process crash | 无 ACT-013 state | restart 重新 open；不恢复 memory buffer |
| iterator return | clean done | 无 mutation/cancel receipt |
| purge wins | stop/error | 已交付 event 不撤回；不得继续读 purge data |

### 8.2 rollback / reconciliation

ACT-013 零写入，所以 rollback、compensation、CAS reconcile 均 N/A。`EVENT_GAP` 修复归 Journal/terminal transaction owner；ACT-013 禁止补 event、重写 digest、mint replacement cursor、跳过 corrupted row 或把 error 伪装 partial。

### 8.3 recovery invariant

- restart 不改变 accepted durable cursor grammar；
- caller 显式持久化 last processed cursor；
- Application 不保存 hidden checkpoint；
- source window/projection observation immutable；
- crash/retry 不触发 Provider/Tool、Session command 或 Event append；
- partial 的 gapRefs、reliableThrough、digest 必须说明不完整，但不泄漏正文；
- response loss 后重新 read 是安全的 read-only retry，不是 exactly-once guarantee。

## 9. 开工顺序

### 9.1 唯一解锁顺序

1. ITEM-04 Plan owner 修订五文件 allowlist、FX-010 producer、ACT-006 type-only edge、VAL-007/ACT-014-B gate split；
2. CTR-011 owner 接受第 5 节 API/caps/preimages/errors/iterator；
3. BEH-016 owner 接受第 6/8 节 partial/integrity/concurrency/recovery；
4. ACT-004、ACT-005、consistent-source owner 完成并 accepted；
5. ACT-006 accepted composite types，但 focused fixture 固定 runtime calls=0；
6. 重算 direct source pins，逐行关闭 30 个 blocker；
7. design review 后才可 `设计状态 = ready`；
8. 所有真实 predecessor accepted 后才可 `执行状态 = ready`；
9. executor 只按五文件 allowlist 实现并运行 9 个 direct gates；
10. reviewer 验证 no-owner-duplication、mutants 16/16、zero effects 后 handoff ACT-014-B/ITEM-30。

### 9.2 Definition of Done

- [ ] 30 blockers 全部有 accepted source/amendment；
- [ ] 页首 design/execution 均 ready，真实 predecessor accepted；
- [ ] 仅五个 allowlist 文件变化，denylist 零变化；
- [ ] Domain/Application/Port 与 canonical CTR-011 无 drift；
- [ ] FX-010 = 192 local / 371 predecessor / 563 acceptance cases；
- [ ] mutation score 16/16；
- [ ] complete/partial/error、cursor range、caps、digest/gap preimage byte-exact；
- [ ] append/terminal/purge、response loss、restart、iterator lifecycle 全覆盖；
- [ ] live wake/subscribe/network/Provider/Tool/mutation/body-read calls 全为 0；
- [ ] 9 个 direct argv exit 0，ES2024 strict TS 与 scoped whitespace 通过；
- [ ] 无 Rust/native/package/lock/artifact/evidence 变化；
- [ ] handoff 只给 ACT-014-B accepted Application API；ITEM-30 只经 public facade 消费。

### 9.3 当前 handoff

- `design = incomplete`；
- `execution = blocked`；
- 产品 write allowlist = empty；
- 下一 owner：ITEM-04 Plan/Contract/Behavior + ACT-004/005/consistent-source；
- executor 不得猜 source window、storage error、cursor codec、second ledger 或第二 owner。
