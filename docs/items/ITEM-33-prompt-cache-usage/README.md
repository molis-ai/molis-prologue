# ITEM-33 Prompt Cache / Usage 归一

这里是 `M-11` 的唯一 Item 入口。它让嵌入 Prologue 的 App 显式要求 Provider prompt-cache control，并把 Provider 已报告的 cache read/write/outcome 归一成安全、可比较、允许 `unknown` 的 usage。ContextPack、canonical request、模型、adapter、policy 或 serialized prefix 变化时，Runtime 只在 ITEM-03/04 owner 明确给出 exact predecessor linkage 后比较两份 stable semantic fingerprint；它不做 latest/session-wide lookup，也不宣称远端缓存已删除。

本能力整体为 **P1、默认关闭、成本优化而非正确性前提**。V1 public preference 为 `disabled | best_effort | required`：省略等于 disabled；public disposition 是闭合 union `not_requested | best_effort_applied | best_effort_not_applied(reason) | required_applied`。Best-effort 无法施加 control 时只允许在四个闭合 reason（`control_unsupported | retention_unavailable | breakpoint_unavailable | control_not_authorized`）下继续 base Model Call，并把 requested / not-applied / reason 明确写进最终可见 UsageReceipt；required 遇到同一条件则在 dispatch 前失败。Applied V1 只接受 ITEM-03 声明并由 ITEM-12 授权的 `explicit_prefix_only`；Provider automatic/combined placement仍是 capability/policy fact，不能冒充exact-one control。Provider 即使未收到 cache control，也可能自动缓存并报告 usage，因此“是否请求/施加 control”和“是否观察到 cache usage”是两条独立 capability 轴，`unknown` 永不补 0。

Best-effort 不是通用 fail-open：malformed/stale/corrupt owner fact、module/slot unavailable、base egress hard deny，或 Policy 判定“Provider 可能自动缓存且在未施加 control 时不可接受”都必须 fail closed。`control_not_authorized` 仅表示 ITEM-12 仍明确允许该 base Model Call 的 egress/retention 风险，只是不允许施加所请求的 cache control；dispatch 后失败不得去掉 control 自动重试。

Public error 不新建 ITEM-33 家族：module/slot 缺失映射 `CAPABILITY_UNAVAILABLE`，resolved Provider/model 无法表达 required option映射 `MODEL_OPTION_UNSUPPORTED`，Policy denial沿 ITEM-12 accepted code。Public cache usage 使用独立 safe aliases，不能通过 TypeScript indexed access 暴露 internal Provider observation union。

当前仓库没有 ITEM-33 产品源码、测试或消费者；ITEM-03/04/06/11/12 也没有所需 done source seams。8 份 WO 都保持 `incomplete / blocked`。每页给出目标设计和 owner 解锁条件；外部 owner WO `done`、current source 与 direct commands 全绿之前，不得通过本 Item 反向补 seam。

## Item 设计

- [Plan：用户结果、唯一 owner、调用链、依赖与实施顺序](./plan.md)
- [Contract：public / port / mock / consumer / version 目标合同](./contract.md)
- [Behavior：正常、失败、失效、并发、崩溃恢复与隐私](./behavior.md)

## 唯一 owner 与调用链

```text
App → ITEM-03 ModelCallOptions.promptCache? (disabled|best_effort|required)
  → ITEM-03 exact Model/Provider descriptor resolution
  → ITEM-06 current executable attachment receipt/use lease
  → ITEM-03 current Provider invocation proof + owner-bound capability projection
  → ITEM-12 base-egress authorization + cache-control authorization（独立）
  → ITEM-11 Operation-scoped ContextPack / system-tooling facts receipt
  → ITEM-03 current-Attempt canonical messages/tools + serialized-prefix / one-breakpoint receipt
  → ITEM-33 Attempt proof + stable semantic fingerprint + pure control resolver
  → ITEM-03 exact Provider adapter maps native request and parses raw response
  → ITEM-03 canonical base input total + ITEM-33 closed cache observation/detail
  → ITEM-33 invocation-bound internal usage record → safe public projection
  → ITEM-03 future collision-free M-11 UsageReceipt additive WO把safe projection接入WO-013 base proposal
  → ITEM-03 WO-013 appendOnce durable row
  → ITEM-04 settleAttempt single owner binds exact usage ref and terminal
```

| 事实 | 唯一 owner | ITEM-33 的边界 |
|---|---|---|
| Provider capability descriptor、application mode、retention duration/refresh、base-token relation、native request mapping、raw parser、stream merge、adapter semanticVersion | ITEM-03 | 只消费 owner-bound capability/invocation/prefix/observation facts；不实现 production adapter |
| Provider descriptor/ref、Model invocation/capability projection | ITEM-03 | 只消费exact Provider resolution并把ITEM-06 attachment proof绑定进current Attempt；不建第二adapter registry |
| Executable Provider attachment receipt/use lease | ITEM-06 | 只消费唯一process-local registry签发的current receipt/lease digests；不持久化、不公开、不建第二ref/store |
| ContextPack、ordered content、`system-tooling` atoms、compaction fact | ITEM-11 | 只消费Operation-scoped context facts receipt（携带session relation）；由ITEM-03 current-Attempt prefix证明选择，不读prompt正文、不决定serialized prefix |
| Canonical messages/tools、serialized prefix digest、V1 one-breakpoint receipt | ITEM-03 | 只组合 exact receipt；不重做 serializer/breakpoint placement |
| Retention policy authorization | ITEM-12 | 只消费 allow/deny receipt；不建第二 Policy |
| Canonical base UsageReceipt proposal/`appendOnce`、base usage/cost、append recovery | ITEM-03 `WO-013` | 只复用P0 base proposal/immutable append顺序；WO-013不接M-11 public/cache字段，不建第二 receipt/store |
| Safe cache projection接入proposal、`UsageReceipt.promptCache?`及focused source/tests | ITEM-03 future collision-free M-11 additive WO | owner须新增不冲突WO；只做additive接入，不修改WO-013 P0 completion |
| Operation/Attempt、terminal settle/ref bind、unknown/reconcile | ITEM-04 | 只把 ITEM-03 已 append 的 exact usage ref 交给 existing settle；不建第二 capability/ledger/CAS/journal |
| Preference/control/closed observation normalization/internal→public projection/semantic stale classifier | ITEM-33 | 本 Item 唯一拥有的 provider-neutral pure semantics；Attempt proof 不等于可跨 Attempt 复用的 semantic identity；previous selection 只接受 ITEM-03/04 owner exact predecessor linkage |
| Safe event / telemetry projection | ITEM-24 | 只消费 public-safe cache usage；不接 raw/internal binding |
| Public option、UsageReceipt field、version amendment | ITEM-03 | 固定扩现有 Model/Usage surface；无 ITEM-33 facade 或 subpath |
| API Report、compat classification、package/tarball/clean consumer | ITEM-01 | 只验证 owner 已完成的 existing root export；ITEM-33 不改 baseline/package |

## 当前依赖真相

- Current `ProviderAdapterCapabilities`、`CanonicalModelRequest/Event/Result` 没有 prompt-cache control/observation seams；ITEM-03 `WO-013` 的P0 base UsageReceipt proposal/append仍 `incomplete / blocked`，且尚无M-11 UsageReceipt additive WO。
- Current ITEM-06 executable attachment Contract 已设计，但唯一registry source 尚不存在；ITEM-33 不得自建callback/lease Map或伪造receipt/use lease。
- Current ITEM-11 只有 whole-pack fingerprint，没有供 ITEM-03 serializer 消费的 cache-specific context/system-tooling receipt。
- Current ITEM-03 `WO-013` 已冻结P0顺序为 canonical base proposal → `UsageReceiptRepository.appendOnce` → ITEM-04 `settleAttempt(usageReceiptRefs)`；它仍 `incomplete / blocked`。ITEM-33 必须复用该顺序，但`UsageReceipt.promptCache?`与proposal接收safe cache projection必须由ITEM-03另增collision-free M-11 additive WO，不能改变WO-013的P0 completion。未绑定 durable orphan row仍禁止从public/query可见，不得再设计第二 settlement-capability receipt。
- Current ITEM-12 没有把 base egress authorization 与 cache-control authorization 分开的 prompt-cache action/receipt。
- Current ITEM-03/04 还没有给 prompt-cache diagnostic 冻结 exact predecessor producer/selection seam。只有 ITEM-04 retry/failover linkage 或 ITEM-03 explicit prior binding 这类 owner-signed relation 才可触发比较；已提供却 foreign/nonlinked 的 relation 作为 owner-fact corruption fail closed，跨 Operation 根本没有 exact predecessor 时才跳过 classifier、用 current prefix 生成新 Provider request/key 并重建 proof/control。未来跨 call 连续诊断也必须由 owner 补该 signed ref，ITEM-33 不建 lineage ledger。
- Current package exports/API baseline 没有新 prompt-cache surface；本设计也不新增 subpath，只要求未来 ITEM-03/01 additive amendment。
- D-23 后验收只看当前文档、代码、自动化测试、Git diff、CI 与 packed consumer，不创建独立旧治理产物。

## Work Orders

| 顺序 | Work Order | 唯一交付边界 | 设计 | 执行 |
|---:|---|---|---|---|
| 1 | [WO-ITEM-33-001](./work-orders/WO-ITEM-33-001.md) | provider-neutral closed domain/codecs/projections | `incomplete` | `blocked` |
| 2 | [WO-ITEM-33-002](./work-orders/WO-ITEM-33-002.md) | disabled / best-effort / required control resolver over owner receipts | `incomplete` | `blocked` |
| 3 | [WO-ITEM-33-003](./work-orders/WO-ITEM-33-003.md) | closed observation → internal/public usage | `incomplete` | `blocked` |
| 4 | [WO-ITEM-33-004](./work-orders/WO-ITEM-33-004.md) | owner-exact-predecessor-gated stable semantic classifier；Attempt proof remains non-reusable | `incomplete` | `blocked` |
| 5 | [WO-ITEM-33-005](./work-orders/WO-ITEM-33-005.md) | ITEM-03 Provider integration conformance；test-only | `incomplete` | `blocked` |
| 6 | [WO-ITEM-33-006](./work-orders/WO-ITEM-33-006.md) | owner application/settlement integration conformance；test-only | `incomplete` | `blocked` |
| 7 | [WO-ITEM-33-007](./work-orders/WO-ITEM-33-007.md) | pure-reducer TestKit + closed adversarial matrix | `incomplete` | `blocked` |
| 8 | [WO-ITEM-33-008](./work-orders/WO-ITEM-33-008.md) | existing public surface + packed consumer conformance | `incomplete` | `blocked` |

## 开工纪律

1. External owner 先把对应 WO 做到 `done`；ITEM-33 再读取 current source，确认 exact owner exports/relations、fixture行为、mutants与direct argv，并以实际tests、Git diff/CI验收。
2. WO 页只有同时 `ready / ready` 且 predecessors 完成时才允许实现。Blocked 页的产品/test/package write allowlist 为 `∅`。
3. ITEM-33 不得写 ITEM-03 adapter/capability/raw parser、ITEM-11 context producer、ITEM-12 Policy、ITEM-04 settlement、package/API baseline 来给自己解锁。
4. Package-manager wrapper、deep import、generic raw parser、caller fingerprint/clock、auto-warm、auto-failover、第二 ledger 与新 public subpath 都不是合法捷径。
