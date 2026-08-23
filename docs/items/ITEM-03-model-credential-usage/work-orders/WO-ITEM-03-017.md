# WO-ITEM-03-017 技术任务书

> 本页已完成逐任务技术审计，但 Usage terminal truth、预算 ledger transaction、ModelCall dispatch guard 与 Tokenizer/pricing source 尚未形成 accepted fixed point。第 4～8 节是供 source owner 上收的完整目标设计，不授权实现者先写产品代码、fixture 或替代 adapter。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-017` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / budget schema target `1` / decision schema target `1` |

独立切片 [`WO-ITEM-03-017-A`](./WO-ITEM-03-017-A.md) 只做 Domain `maxCostMicros` stored-record decimal codec（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-017-B`](./WO-ITEM-03-017-B.md) 只做 Domain 四槽 limits 闭集 + total 关系 + `limitsStored` envelope（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-017-C`](./WO-ITEM-03-017-C.md) 已验收配置 stored envelope Domain 半边。独立切片 [`WO-ITEM-03-017-D`](./WO-ITEM-03-017-D.md) 已验收 `accountingStored` Domain 半边。**本页仍 `incomplete/blocked`，不得标 ready。** 不是 `013-F`。不是 ledger / reserve / settle。

## 0. 当前裁决与 exact blockers

**不可开始开发。** UsageBudget 不是 usage 查询、商业计费、Agent Run 控制器，也不是调用方传一组 receipt 后做一次加法。它是 Runtime/Session 级的累计安全上限：每次 Model Provider dispatch 前必须以可信的最大责任额做 durable reservation，并发调用不能同时花掉同一余额；terminal 后再以 immutable usage truth 结算。unknown 从不按 0 处理，无法证明未 dispatch 时才允许 release。

当前 Item Contract 的 `evaluate({usageReceiptRefs, proposedMaximum})` 允许调用方漏掉 receipt、缩小 proposed maximum，并且没有 reservation/settlement 状态；两个并发调用可同时得到 allow。照此实现会给出错误的安全承诺，因此本页保持 `incomplete / blocked`。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本轮再核 ledger reserve：

- wrapping leftover-pin finalize 当 017 ledger reserve **过薄**。shipped `createModelCallV1` factory 无 `budget` / `reserve`；start 无 `reserveForModelCall`。不存在独立可观察 03-owned duck-type seam（callCount=0）。reserve 在 dispatch 前，不在 leftover-pin finalize 后。
- wrapping leftover-pin finalize 当 Clock / 008 pricing / Tokenizer **过薄**。017-A～D Domain 半边已关；ledger / reserve / settle 仍开。
- wrapping leftover-pin finalize 当 `013-F` **过薄**。`013-F` 已否决。
- **KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-013` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 017 / 013 / 010 整页标 ready。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-017-01` | 直接前置 `WO-ITEM-03-013` 仍为 `incomplete / blocked`；当前 `CTR-ITEM-03-005` 没有 accepted immutable receipt codec、terminal binding、frozen pricing 或 one-Attempt identity | ITEM-03 ACT-013 + ITEM-04 terminal owner | 先关闭 WO03-013 的十三项 source gap并真实验收；预算只读其 accepted receipt/ref/digest，不复制 usage/cost truth |
| `BLOCK-03-017-02` | current `UsageReceipt` 没有可信 Session ownership；caller-supplied `usageReceiptRefs` 可漏报、重排、混入 foreign Session 或未被 terminal Attempt 引用的 orphan。**Domain 交集半边已由 [`013-G`](./WO-ITEM-03-013-G.md) 关闭**（`ready/done/accepted`），不解本 blocker 整条 | ITEM-04 Operation/Attempt terminal projection；ITEM-03 ACT-013 exact reader | 提供 `BudgetSettlementSourceV1` 或 byte-equivalent read projection，原子证明 `sessionRef + operationRef + attemptRef + terminalFingerprint + usageReceiptRef/digest + dispatch conclusion`；public caller不能提交 owner/session/terminal assertion。013-G 只关 orphan 过滤公式，不解 Session ownership |
| `BLOCK-03-017-03` | current four-file scope没有预算 repository/ledger Port；Application direct AtomicStore会破坏分层，而 `CTR-ITEM-06-001/002/004` 只是 generic primitive，不给领域存储 owner | ITEM-03 ACT-017 | Plan增加第五文件 `packages/sdk/src/model/ports/usage-budget-ledger.ts`，冻结第 5.2 节窄 Port；ITEM-03是唯一 budget config/reservation/accounting writer |
| `BLOCK-03-017-04` | ITEM-06 的正式 matrix 只有十四个 resource kind且明确由领域注册；`usage-budget` 不在其中。Plan却依赖 ITEM-06 create/query Contract，没有 concrete registration、delete policy或factory owner | ITEM-03 Plan/Contract；ITEM-06保持不变 | 从 ACT-017 删除错误的 Admin resource 依赖；不得为预算创建第十五个未声明 registration。只复用 accepted ExactRef/error/canonical primitive时须列出实际 producer，不声称 Admin conformance |
| `BLOCK-03-017-05` | `AtomicStorePort`只保证单 record CAS；current Contract要求所有 active Runtime + matching Session budgets取交集，却没有 active-set index、multi-budget atomic reserve、durable command ledger或 crash-partial语义 | ITEM-03 budget ledger adapter；若需要新Host transaction则由 ITEM-02/Host owner交付 | 接受第 4.3/5.2 节 `reserveEffective` 单一线性化 Contract及真实 production adapter。若现有AtomicStore无法证明，先新增独立上游 Host transaction WO；不得用JS mutex、逐row read-then-write或测试Map冒充 |
| `BLOCK-03-017-06` | current `evaluate` 是read-only decision，没有 reservation、settlement、release或reconcile；并发调用都可通过，response loss后也不知道余额是否已占用 | ITEM-03 CTR-009 | 上收第 5.1～5.4 节 closed reservation API/state；allow必须对应 durable exact reservation，deny也须可幂等重放；同一reservation恰好 settle/release一次 |
| `BLOCK-03-017-07` | public caller能传 `proposedMaximum`，可低报 input/output/cost；current ACT-010 又未依赖 ACT-017，无法证明自动 gate存在 | ITEM-03 ACT-010 ModelCall owner + ACT-017 internal service | public `evaluate`收敛为明确无授权效力的 `preview`，dispatch只接受 ACT-010 内部构造的 `reserveForModelCall`；Plan给 ACT-010 增加 ACT-017 integration amendment或独立 wiring Action，不能靠ACT-019 facade约定 |
| `BLOCK-03-017-08` | input/total token maximum 必须消费最终 canonical messages + frozen Tool definitions 的 ITEM-11 Tokenizer receipt；current prerequisite没有 `CTR-ITEM-11-012/ACT-009` | ITEM-11 tokenizer owner；ITEM-03 ACT-010只组合 | accepted `TokenCountReceipt`成为hard prerequisite；unavailable、overflow或fingerprint drift时Provider dispatch=0。estimated可保守reserve但不能伪装reported |
| `BLOCK-03-017-09` | cost maximum必须消费调用时 frozen pricing与integer算法；WO03-008/013都指出 current resolution未冻结price。缺price时current Contract只说unknown，没有维度化preimage | ITEM-03 ACT-008 resolution + ACT-013 pricing/cost source | accepted exact pricing snapshot/digest与unsigned-decimal micros codec；cost proposal为`known|unknown(reason)` closed union，禁止current Model lookup、float、汇率或0替代unknown |
| `BLOCK-03-017-10` | budget decision与ITEM-04 `beginAttempt`之间没有绑定；旧receipt可被另一Attempt复用，crash在reserve后也无法证明是否安全释放 | ITEM-04 dispatch-fence owner + ITEM-03 ACT-010/017 | `beginAttempt`接收并原子复验exact budget authorization guard（或byte-equivalent不可伪造方案），绑定Operation/Attempt/model-call fingerprint；fence已存在先short-circuit，budget call=0 |
| `BLOCK-03-017-11` | current snapshot保存无界 `observedReceiptRefs[]`，会超过公共响应和AtomicStore 1 MiB上限；aggregate digest又没有count/unknown/reservation结构，无法独立恢复 | ITEM-03 CTR-009 | 用第 5.1 节bounded accounting summary + digest + counts替换无界refs；完整membership只在唯一ledger内部，public/event/error不展开receipt正文或任意长列表 |
| `BLOCK-03-017-12` | current `budgetId`允许任意多个active budget，但没有active-set排序、scope index、create/update/disable语义；同scope重置或revision更新也未定义 | ITEM-03 CTR-009 | 接受第 4.2/4.3 节identity/cardinality：多个budget可存在，active set由唯一ledger owner维护，按scope-rank + budget ref code-unit排序；create revision0、update exact CAS、disable不退款/不撤销既有reservation，无delete/reset P0 |
| `BLOCK-03-017-13` | `maxCostMicros: bigint`不能直接进入CanonicalStoreData。**Domain decimal 半边已由 [`017-A`](./WO-ITEM-03-017-A.md) 关闭**（`ready/done/accepted`）。**范围 / 空 limits / total 关系 / `limitsStored` envelope Domain 半边已由 [`017-B`](./WO-ITEM-03-017-B.md) 关闭**（`ready/done/accepted`）。**配置 identity stored envelope Domain 半边已由 [`017-C`](./WO-ITEM-03-017-C.md) 关闭**（`ready/done/accepted`）。**`accountingStored` Domain 半边已由 [`017-D`](./WO-ITEM-03-017-D.md) 关闭**（`ready/done/accepted`）。ledger / reserve / settle 仍开 | ITEM-03 domain/ledger codec | 017-A 只关单键 decimal。017-B 只关四槽 limits Domain。ledger 仍须第 5.1/5.3 节其余规则 |
| `BLOCK-03-017-14` | unknown只有一个policy，但token/cost可分别known/unknown；current reason precedence会把已知exceeded误藏在unknown后，也没有unknown reservation accounting | ITEM-03 CTR-009 | 逐configured dimension评估：任何已知exceeded优先deny；其余unknown按policy。`allow_with_warning`记录unknown liability，settlement unknown至少消费对应已知full reservation，永不退款为0 |
| `BLOCK-03-017-15` | ITEM-08已拥有Agent Run级 token/cost/iteration/wall-time reservation；若ACT-017再管理Run/iteration或直接pause/stop会成为第二owner；ITEM-08又允许later authoritative adjustment而ACT-013是one immutable receipt | ITEM-08 Run budget owner + ITEM-03 Runtime/Session budget owner | 冻结第 2.3/4.4 节交集链：ITEM-03不拥有Run/iteration/control，ITEM-08不拥有Runtime/Session config；两者由ACT-010固定顺序reserve/settle。ITEM-08须对齐accepted ACT-013 terminal receipt或另行定义adjustment owner，不能由ACT-017补写 |
| `BLOCK-03-017-16` | current error union只有五项，缺input/source/ledger corrupt/reservation mismatch/release unsafe/active-set drift/reconciliation；没有错误优先级或安全context | ITEM-03 CTR-009 | 上收第 5.4节 exact codes/projection/precedence；raw owner/key/prompt/response/provider body/path/price table不进error/log/event |
| `BLOCK-03-017-17` | `FX-ITEM-03-013` 只有一句目标，Plan四文件与aggregate `VAL-006`不能独立证明preimage、parallel reserve、partial/crash/restart与deny-import | ITEM-03 ACT-017 Plan | 接受第 6～7节exact 76-case fixture、五文件allowlist与四条direct Node/Vitest/ES2024 gate；aggregate validation不能替代focused gates |
| `BLOCK-03-017-18` | hard producers WO03-008/010/013、ITEM04 dispatch/terminal amendment、ITEM11 ACT-009、真实budget ledger adapter均未accepted | 各source owner | 全部source path/export/version/digest与本页byte-consistent并真实验收后，才可把execution改为ready；不得以设计文档、scripted double或Nexus实现替代 |

解锁顺序：`01/02/08/09/15`先冻结真实 usage/proposal truth；`03～06/11～14/16`再冻结唯一ledger与closed schema；`07/10`最后接入ModelCall dispatch fence；`17/18`补Plan、fixture与真实producer。十八项全部accepted前，设计状态不能改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

本任务交付 P0 **Runtime/Session UsageBudget 配置、预览与 ModelCall pre-dispatch reservation/terminal settlement**：

- App可创建、CAS更新、读取、禁用 Runtime级或exact Session级预算；至少一个token/cost上限，unknown策略显式。
- 每个ModelCall在Provider dispatch前，由SDK从最终canonical request、Tokenizer receipt、`maxOutputTokens`和frozen price生成可信worst-case proposal；public caller不能低报。
- 唯一ledger在一个线性化边界内读取全部active Runtime + matching Session预算并reserve；任一deny即整体不dispatch。
- 并发调用争用同一余额时只有可覆盖的调用得到reservation；失败者得到durable deny，不靠last-write-wins。
- terminal reported/estimated usage以immutable usage receipt结算；known actual退还`reservation-actual`，unknown消费full known reservation，never zero。
- reserve/settle/release发生response loss或restart时，相同identity返回原receipt；无法证明未dispatch时保持reserved/reconciliation，不自动释放或重发Provider。
- Budget只给出decision/receipt/safe warning；是否停止、暂停、扩容、询问人或新建Run由Agent/App owner决定。

需求：`M-06`、`A-23`、`SEC-01`、`SEC-04`、`SEC-14`、`REL-01`、`REL-04`、`REL-06`；行为：`BEH-ITEM-03-010`、`BEH-ITEM-03-018`。

### 1.2 明确非目标

- 不实现invoice、subscription、credit、quota销售、税、货币换算、按用户收费、billing webhook或产品analytics实体。
- 不实现P1 Usage time/model/provider query/trend/summary；这些只由ACT-021/CTR-012读取immutable receipt。
- 不拥有Agent Run/Turn、iteration/wall-time预算、pause/stop/resume、Pending approval、Goal或TaskBoard。
- 不读取prompt/response/reasoning/Tool body、credential、endpoint/header、owner raw value或Provider raw usage frame。
- 不直接调用Provider/network/Host command，不创建Operation/Attempt/Event/ResultResource或第二usage receipt。
- 不自动提高/重置上限，不用“同名最新”、current price、Date.now、random、process-local Map、JS mutex或background timer修复账本。
- 不新增`usage-budget` Admin registration，不修改ITEM-06 matrix，不把Nexus Task/UI budget observer迁入SDK。

## 2. 必要背景与系统边界

### 2.1 为什么不是“把receipts相加”

只读aggregate能回答“已经用了多少”，不能保证“接下来最多还能花多少”。例如余额100 token，两个并发调用各声明最多80；若都先读到0并各自allow，最终可能花160。正确模型必须先reserve 80，第二个调用在同一durable ledger看到reserved=80后deny。terminal后才把reservation转为actual；没有terminal truth时仍占用maximum，保证安全而不是可用性优先。

调用方提交receipt列表同样不可信。它可以漏掉昂贵调用、混入foreign Session，或引用未绑定terminal Attempt的orphan。本任务只能从ACT-010内部proposal、ITEM-04 terminal projection和ACT-013 immutable exact reader消费事实。

### 2.2 Nexus/Adeptify reshape裁决

- 保留：typed token limit、unknown显式、配置CAS/idempotency、预算边界前检查、safe decision receipt。
- 收紧：Nexus以Task/Run对象累积后再pause/ask；Prologue在Provider dispatch前durable reserve，unknown绝不按0，release必须有no-dispatch proof。
- 收紧：Nexus内存observer/caller usage不构成Host durability；Prologue需要唯一ledger、restart/replay与concurrency oracle。
- 排除：pause dialog、increase-budget按钮、Task status、Run policy、product copy和billing display。App可根据safe warning自行呈现，但不能把UI状态写回budget truth。

### 2.3 唯一owner与预算层级

| 事实 | 唯一owner | 本任务权限 |
|---|---|---|
| reported/estimated/unknown terminal usage + cost | ITEM-03 ACT-013 / CTR-005 | exact read并settle；不修改/复制receipt |
| Runtime/Session budget config、active index、reservation/accounting | ITEM-03 ACT-017 / CTR-009 | 唯一写owner |
| Agent Run token/cost/iteration/wall-time budget | ITEM-08 ACT-006 / CTR-08-005 | 只消费其reservation receipt；不读写Run ledger |
| final canonical messages/Tool definitions token count | ITEM-11 ACT-009 / CTR-11-012 | exact receipt；不实现第二Tokenizer |
| frozen Model/Provider/pricing | ITEM-03 ACT-008/013 | exact source；不读current catalog价格 |
| Operation/Attempt dispatch/terminal/no-dispatch proof | ITEM-04 | guard/settlement source；不改state |
| budget orchestration order | ITEM-03 ACT-010 ModelCall | 调用本任务窄service；本任务不dispatch |
| App行为：warning、暂停、扩容、继续 | App/ITEM-08 | 只消费receipt；不能改ledger |

同一个ModelCall可同时受三类约束：Runtime budget、Session budget、Agent Run budget。它们不是同一资源的第二writer，而是不同scope的约束交集。固定顺序由ACT-010执行；任一deny都不创建dispatch fence，已取得的reservation按第8节补偿。ITEM-03绝不管理iteration/wall-time或Run transition。

### 2.4 source pins

执行前只接受以下exact source，不接受相似ID、future implementation或聊天说明：

| Source | 本任务消费的accepted fact |
|---|---|
| WO-ITEM-02-003 / CTR-ITEM-02-003 | ExactRef/OwnerScope/AtomicStore的accepted primitive；不能由此推导multi-budget transaction |
| WO-ITEM-03-008 | exact Model resolution + frozen pricing snapshot/digest |
| WO-ITEM-03-010 | canonical ModelCall/Operation/Attempt identity与single orchestrator |
| WO-ITEM-03-013 / CTR-ITEM-03-005 | terminal-bound immutable UsageReceipt、exact reader、cost/unknown codec |
| ITEM-04 dispatch/terminal amendment | beginAttempt budget guard、terminal/no-dispatch proof、response-loss inspect |
| WO-ITEM-11-009 / CTR-ITEM-11-012 | final messages+Tool token count receipt/fingerprint |
| ITEM-08 ACT-006 / CTR-ITEM-08-005 | distinct Agent Run reservation/settlement seam；本任务不复制 |
| accepted budget ledger adapter | `reserveEffective/settle/release/inspect` 的真实durable/transaction语义 |

任一source缺失、未accepted或signature/digest漂移，执行立即`precondition_failed`并写入0；不得写shim、optional callback、`as unknown as`、Map或local pricing/tokenizer替代。

## 3. 架构位置与调用链

### 3.1 配置与预览

```text
App / public runtime.modelUsageBudgets
→ UsageBudgetService.configure/get/preview
→ closed domain validation + canonical preimage
→ UsageBudgetLedgerPort.configure/get/previewSnapshot
→ owner-bound durable budget row + active-scope index
→ immutable bounded UsageBudgetSnapshot / PreviewReceipt

preview is advisory only
→ no reservationRef
→ cannot be passed to beginAttempt
```

### 3.2 ModelCall dispatch gate

```text
ACT-010 ModelCall single orchestrator
→ detect existing ITEM-04 dispatch fence
   ├─ exists: replay/inspect existing path; budget/provider calls = 0
   └─ absent
→ canonical request/options/tool/resource guards
→ exact Model resolution + frozen pricing
→ ITEM-11 TokenizerPort.count(final messages + frozen Tools)
→ buildModelUsageMaximum(...)                         # pure
→ UsageBudgetDispatchService.reserveForModelCall(...)
   → UsageBudgetLedgerPort.reserveEffective(...)      # one durable linearization
   → all active Runtime + matching Session budgets
   → allow/deny/warnings + exact reservation set
→ ITEM-08 AgentBudget reserve（若存在Agent Run）
→ ITEM-04 beginAttempt(exact usage-budget + agent-budget guards)
→ Provider prepare/execute
```

任一预算deny时Provider prepare/execute、beginAttempt均为0。若一个reservation已取得而后续Agent budget或beginAttempt失败，ACT-010只在ITEM-04给出definite no-dispatch proof后调用release；否则保持reserved并进入reconciliation。

### 3.3 terminal settlement/recovery

```text
Provider terminal/unknown
→ ACT-013 commit immutable UsageReceipt
→ ITEM-04 settleAttempt binds exact usage ref/digest and terminal fingerprint
→ ACT-010 obtains BudgetSettlementSourceV1 from terminal truth
→ UsageBudgetDispatchService.settleModelCall(...)
   → exact-read usage receipt + source cross-check
   → UsageBudgetLedgerPort.settle(reservation set, contribution)
   → actual known: commit actual/refund positive remainder
   → unknown: commit full known reservation + unknown liability
→ ITEM-08 settles its own Run budget from same accepted usage truth
→ safe budget receipt/event projection through ITEM-04 event owner
```

Budget settlement失败不改写已确定的Model terminal outcome。recovery从ITEM-04 fence/terminal truth与ledger reservation inspect决定`settle | release | keep_reserved/reconcile`，绝不重新dispatch。

### 3.4 模块职责

Plan接受 `BLOCK-03-017-03/17` 后，目标文件恰好五个：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/model/domain/usage-budget.ts` | closed public/internal schema、validators、pure maximum/decision reducer、preimages、safe errors/codec | I/O、Store/Clock、Usage read、Operation/Run mutation |
| `packages/sdk/src/model/ports/usage-budget-ledger.ts` | 唯一durable config/active-index/reservation/accounting Port + production adapter factory seam | public API、Provider、Tokenizer、Agent Run budget、第二usage ledger |
| `packages/sdk/src/model/application/usage-budget-service.ts` | configure/get/preview与trusted reserve/settle/release/recover固定编排 | direct AtomicStore、Map/mutex、network、dispatch、pause/stop |
| `packages/sdk/test/fixtures/item-03/usage-budget-v1.json` | closed literal source/schedule/preimage/result/final-ledger oracle | production helper动态expected、真实owner/key/prompt/price/usage |
| `packages/sdk/test/item-03/usage-budget.test.ts` | focused contract/behavior/recovery/concurrency/static mutation-kill | production substitute、fake security/durability claim、real Provider |

本WO不写Rust。若 accepted ledger语义必须新增Tauri/SQLite multi-record transaction，先由ITEM-02/Host建立独立上游WO和Rust allowlist；不能把Rust偷偷加入ACT-017五文件scope。

## 4. 技术逻辑

### 4.1 closed values、bounds与归一化

- `budgetId`：UTF-8 bytes `1..64`；单字符只能是lowercase ASCII字母或数字，长度`2..64`时首尾只能是lowercase ASCII字母或数字、中间只允许lowercase ASCII字母、数字、`.`、`_`、`-`；trim/case-fold/Unicode normalization均禁止。
- 每owner同`budgetId`唯一；scope是immutable identity字段。create固定`expectedRevision=0`，update/disable必须exact current revision `1..2147483646`。
- token limit为safe integer `1..9007199254740991`；`maxCostMicros`为bigint `1..99999999999999999999n`。至少一项limit存在；unknown/extra/undefined-as-field拒绝。
- `maxTotalTokens`只指canonical input tokens + Provider-visible output tokens；不猜Provider私有cache/reasoning breakdown。safe-add overflow拒绝。
- `enabled=false`保留limits、accounted usage、unknown counts与既有reservation；不接受新reservation，不撤销已授权dispatch。P0无delete、reset、time window或silent new epoch。
- public/domain bigint；stored/fixture一律canonical unsigned decimal string，无`+`、前导0（除exact `"0"`）、exponent/decimal/whitespace。decode→encode bytes不等为corrupt。**Domain `maxCostMicros` 半边见 [`017-A`](./WO-ITEM-03-017-A.md)。四槽 limits 闭集 / total / `limitsStored` 见 [`017-B`](./WO-ITEM-03-017-B.md)。**
- exact refs、snapshots、receipts均copy + deep-freeze；input mutation、returned array/object mutation不影响ledger。

### 4.2 config与active-set semantics

多个Budget可以同时active，用于不同产品策略叠加；不能由调用方选择“只评估其中一个”。唯一ledger以Runtime-derived owner维护active set：

1. Runtime scope rank `0`；matching Session scope rank `1`。
2. rank内按`budgetRef.id` UTF-16 code unit，再按revision numeric排序。
3. reservation线性化时冻结完整applicable refs/revisions/config digests与active-set digest。
4. 任一deny则整体deny且不产生partial allow reservation；若真实adapter只能saga，必须对外证明等价single outcome并按crash保持conservative reserved，不能声称atomic。
5. configure与reserve的winner由ledger线性化点决定。已reserve调用绑定旧policy revision，后续limit decrease/disable不追溯撤销；新调用使用new revision。
6. update不能改变`budgetId/scope`，不能降低revision；降低limit可使state立即`limit_reached`，但不退款、不取消已dispatch调用。
7. public preview读取同一active-set snapshot但不写reservation，返回`authorizationKind="none"`；它只用于展示/规划，不能进入dispatch guard。

### 4.3 maximum、decision与reservation算法

可信maximum只由ACT-010内部构造：

```text
inputTokens = TokenCountReceipt.tokens
outputTokens = ModelCallOptions.maxOutputTokens              # required when any token budget active
totalTokens = safeAdd(inputTokens, outputTokens)
costMaximum = frozen pricing × input/output maximum          # ACT-013 integer algorithm
proposalDigest = SHA-256(closed proposal preimage)
```

`quality=estimated`保留在proposal/receipt；它可用于保守reservation。Tokenizer unavailable/fingerprint drift由CTR-ITEM-11-012先fail，不能降为0。pricing缺失只使cost dimension unknown，不抹掉known token maximum。

每个applicable budget依次按以下pure precedence求结果：

1. disabled不在active set；不存在active budget返回`allow/no_active_budget`，但ledger仍返回active-set boundary digest。
2. 对每个configured known dimension计算`accounted + activeReservations + proposedMaximum`，任一overflow为ledger corrupt/reconcile。
3. 任一known dimension严格大于limit，结果`deny/limit_reached`；等于limit允许当前调用，下一正数调用deny。
4. 已知exceeded优先于任何unknown，防止unknown掩盖确定deny。
5. 剩余configured dimension有unknown：`fail_closed → deny/usage_unknown`；`allow_with_warning → allow_with_warning/usage_unknown`并记录unknown liability，不把其数值写0。
6. 全部known且未超限：`allow/within_limit`。

所有budget取交集：任一deny得到整体deny；否则任一warning得到整体`allow_with_warning`；其余allow。allow/warning必须在同一ledger linearization产生exact reservation set。deny也写幂等command receipt，但不增加reserved totals。

### 4.4 reservation settlement reducer

closed state：

```text
reserved
 ├─ terminal-bound immutable usage → settled
 ├─ definite no-dispatch proof      → released
 └─ source mismatch/corrupt/unknown dispatch conclusion → reconciliation_required

settled | released are terminal and byte-replayable
```

- 一个reservation绑定exact `owner + sessionRef + operationRef + attemptRef + modelResolutionRef + modelCallInputFingerprint + proposalDigest + activeSetDigest`；不能换Attempt、Session或request。
- known actual小于reservation：atomic commit actual并refund差额；等于时refund0；大于时完整记actual、state可变`limit_reached`并返回`actual_exceeded_reservation` warning，不能截断为reservation。
- token/cost unknown：所有对应known reservation按full amount commit、refund0；proposal本就unknown的dimension增加unknown liability count，绝不加0。已知另一维照常结算。
- `estimated` terminal receipt按其accepted数值记账并保留quality；ACT-017不创建later adjustment。若未来需要authoritative correction，必须由ACT-013/ITEM08先冻结独立adjustment receipt与唯一owner。
- duplicate exact settle/release返回原terminal receipt；同reservation不同terminal fingerprint、receipt digest或action返回`IDEMPOTENCY_CONFLICT/RECONCILIATION_REQUIRED`，不二次计数。
- release必须消费ITEM-04 `dispatchConclusion="not_dispatched"` exact proof。`unknown|dispatched|terminal`不能release；timeout/cancel/JS promise rejection不是proof。
- reserve后response loss由同idempotency identity inspect/replay；调用方不能生成新key重新reserve。无法inspect时Provider dispatch=0。

### 4.5 Config/update与in-flight race

| race | winner / exact outcome |
|---|---|
| two create same budget/revision0 | one create；same command replay原receipt；different command stable conflict |
| two update same expected revision | one revision+1；loser `USAGE_BUDGET_REVISION_CONFLICT`，无last-write-wins |
| reserve vs limit decrease | reserve先：旧revision reservation保留；update后新调用见新limit。update先：reserve按新limit决定 |
| reserve vs disable | reserve先可继续；disable先则该budget不进入active set；已有reservation仍须settle |
| two reserve shared余额 | ledger单线性化；只有余额覆盖者allow，另一durable deny |
| settle vs second settle/release | exact terminal replay；不同terminal action conflict，accounting只变一次 |
| release vs beginAttempt | ITEM-04 no-dispatch proof winner才可release；fence winner后release拒绝/转reconcile |
| terminal usage vs config update | settlement绑定reservation的policy revision并更新同budget accounting；config新revision保留累计truth |
| App pause/stop vs budget | Budget不参与Run transition；只由ITEM08/10依据自身facts处理 |

### 4.6 crash、response-loss与restart

| window | durable truth | restart动作 | 禁止 |
|---|---|---|---|
| config commit前 | old/absent | same command可重试 | 猜revision+1 |
| config commit后response丢 | new row + command receipt | same key返回原snapshot/receipt | 新key重复update |
| reserve commit前 | no reservation | same identity重试 | beginAttempt |
| reserve commit后response丢 | exact reserved/deny receipt | inspect/replay；allow receipt恢复后才继续 | 再reserve、假设deny/allow |
| reservation后、Agent budget前crash | usage reservation active | ITEM-04无fence proof后release；否则keep/reconcile | timeout即退款 |
| reservation后、beginAttempt前crash | active reservation | inspect ITEM-04；definite no-dispatch才release | 自动dispatch |
| beginAttempt后、Provider结果未知 | fence + active reservation | ITEM-04 reconciliation；budget保持full reservation | release/重发Provider |
| terminal receipt commit前crash | reservation + planned terminal | 恢复ACT-013同command，再settle | unknown填0 |
| terminal绑定后、budget settle前crash | terminal usage ref + reservation | exact read后同settle identity补账 | 改Model terminal outcome |
| settle commit后response丢 | terminal budget receipt | replay原receipt | 二次refund/计数 |
| ledger corrupt/active-set drift | typed failure | fail closed、dispatch0、`reconciliation_required` | reset/跳过某budget |

### 4.7 安全、隐私与容量

- owner/principal/runtimeInstanceId由Runtime composition注入，不在public command、fixture、digest display或safe error中接收raw值。
- budget只保存safe exact refs、counts、decimal micros、closed reason、digests与bounded timestamps（若source Contract明确）；无prompt/response/reasoning/Tool args/secret/path/endpoint/header/raw Provider object。
- public snapshot不列完整usage/reservation refs；`activeReservationCount`上限为safe integer，warnings最多64个且按budget order，超限fail closed而非截断授权事实。
- id/key不得写日志；safe error只可含budget ref、expected/current revision、scope kind、dimension、causeRef与recovery code。
- Mock运行相同domain reducer/codec/state machine；scripted ledger只证明observable parity，不声称Host fsync、cross-process transaction、owner authenticity或dispatch-fence atomicity。
- 不使用system time/random生成identity。若accepted source需要Clock，必须由ITEM-02 ClockPort提供并加入Plan前置/allowlist；当前候选preimage不依赖时间。

## 5. Contract

以下是 `BLOCK-03-017-*` 关闭时必须上收为byte-equivalent source的目标shape；在上收前它们是设计候选，不是实现者可自行发布的API。

### 5.1 domain/public schema target

```ts
export type UsageBudgetScopeV1 =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface UsageBudgetLimitsV1 {
  readonly maxInputTokens?: number;
  readonly maxOutputTokens?: number;
  readonly maxTotalTokens?: number;
  readonly maxCostMicros?: bigint;
}

export type UsageBudgetUnknownPolicyV1 = "fail_closed" | "allow_with_warning";

export interface UsageBudgetConfigureInputV1 {
  readonly budgetId: string;
  readonly scope: UsageBudgetScopeV1;
  readonly expectedRevision: number;
  readonly limits: UsageBudgetLimitsV1;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: UsageBudgetUnknownPolicyV1;
  readonly idempotencyKey: string;
}

export interface UsageBudgetAccountingV1 {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
  readonly costMicros: bigint;
  readonly tokenUnknownCount: number;
  readonly costUnknownCount: number;
  readonly settledReceiptCount: number;
  readonly activeReservationCount: number;
  readonly accountingDigest: `sha256:${string}`;
}

export interface UsageBudgetSnapshotV1 {
  readonly ref: ExactRef<"usage-budget">;
  readonly budgetId: string;
  readonly scope: UsageBudgetScopeV1;
  readonly limits: UsageBudgetLimitsV1;
  readonly enabled: boolean;
  readonly unknownUsagePolicy: UsageBudgetUnknownPolicyV1;
  readonly state:
    | "active"
    | "limit_reached"
    | "usage_unknown"
    | "disabled"
    | "reconciliation_required";
  readonly accounting: UsageBudgetAccountingV1;
  readonly configDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface UsageBudgetPreviewInputV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly proposedMaximum: UsageBudgetLimitsV1;
}

export interface UsageBudgetPreviewReceiptV1 {
  readonly authorizationKind: "none";
  readonly decision: "allow" | "deny" | "allow_with_warning";
  readonly reasonCode:
    | "no_active_budget"
    | "within_limit"
    | "limit_reached"
    | "usage_unknown";
  readonly evaluatedBudgetRefs: readonly ExactRef<"usage-budget">[];
  readonly warningBudgetRefs: readonly ExactRef<"usage-budget">[];
  readonly activeSetDigest: `sha256:${string}`;
  readonly proposalDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface UsageBudgetApiV1 {
  configure(input: UsageBudgetConfigureInputV1): Promise<UsageBudgetSnapshotV1>;
  get(ref: ExactRef<"usage-budget">): Promise<UsageBudgetSnapshotV1>;
  preview(input: UsageBudgetPreviewInputV1): Promise<UsageBudgetPreviewReceiptV1>;
}
```

`preview`不接受usage refs、owner或idempotency key，不产生authorization/reservation，不能被ACT-010消费。若产品不需要preview，可在Contract review中删除整个surface；绝不能继续把read-only `evaluate`命名为dispatch decision。

### 5.2 internal proposal、authorization与唯一 ledger Port

```ts
export type UsageBudgetCostMaximumV1 =
  | Readonly<{
      kind: "known";
      micros: bigint;
      pricingDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "unknown";
      reasonCode: "pricing_missing" | "pricing_mismatch" | "usage_basis_unknown";
    }>;

export interface ModelUsageMaximumV1 {
  readonly inputTokens: number;
  readonly inputQuality: "exact" | "estimated";
  readonly tokenizerFingerprint: string;
  readonly tokenCountInputFingerprint: string;
  readonly maxOutputTokens: number;
  readonly maxTotalTokens: number;
  readonly cost: UsageBudgetCostMaximumV1;
  readonly proposalDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface ReserveModelUsageInputV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelResolutionRef: ExactRef<"model-resolution-receipt">;
  readonly modelCallInputFingerprint: string;
  readonly maximum: ModelUsageMaximumV1;
  readonly idempotencyKey: string;
}

export interface UsageBudgetReservationGuardV1 {
  readonly reservationSetRef: ExactRef<"usage-budget-reservation-set">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly activeSetDigest: `sha256:${string}`;
  readonly proposalDigest: `sha256:${string}`;
  readonly guardDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface UsageBudgetAuthorizationReceiptV1 {
  readonly reservationSetRef: ExactRef<"usage-budget-reservation-set">;
  readonly decision: "allow" | "deny" | "allow_with_warning";
  readonly reasonCode:
    | "no_active_budget"
    | "within_limit"
    | "limit_reached"
    | "usage_unknown";
  readonly evaluatedBudgetRefs: readonly ExactRef<"usage-budget">[];
  readonly warningBudgetRefs: readonly ExactRef<"usage-budget">[];
  readonly reservationGuard?: UsageBudgetReservationGuardV1;
  readonly activeSetDigest: `sha256:${string}`;
  readonly proposalDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface BudgetSettlementSourceV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: string;
  readonly usageReceiptRef: ExactRef<"usage-receipt">;
  readonly usageReceiptDigest: `sha256:${string}`;
  readonly dispatchConclusion: "dispatched_terminal" | "dispatched_unknown";
}

export interface BudgetNoDispatchProofV1 {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchConclusion: "not_dispatched";
  readonly proofDigest: `sha256:${string}`;
}

export interface UsageBudgetSettlementReceiptV1 {
  readonly reservationSetRef: ExactRef<"usage-budget-reservation-set">;
  readonly state: "settled" | "released" | "reconciliation_required";
  readonly usageReceiptRef?: ExactRef<"usage-receipt">;
  readonly tokenDisposition: "actual" | "full_reservation" | "none";
  readonly costDisposition: "actual" | "full_reservation" | "unknown_liability" | "none";
  readonly warningCode?: "actual_exceeded_reservation" | "usage_unknown";
  readonly receiptDigest: `sha256:${string}`;
  readonly schemaVersion: 1;
}

export interface UsageBudgetLedgerPortV1 {
  configure(input: Readonly<{
    commandFingerprint: `sha256:${string}`;
    definition: UsageBudgetConfigureInputV1;
  }>): Promise<UsageBudgetSnapshotV1>;
  get(ref: ExactRef<"usage-budget">): Promise<UsageBudgetSnapshotV1>;
  preview(input: Readonly<{
    sessionRef: ExactRef<"session">;
    maximum: UsageBudgetLimitsV1;
    proposalDigest: `sha256:${string}`;
  }>): Promise<UsageBudgetPreviewReceiptV1>;
  reserveEffective(input: ReserveModelUsageInputV1): Promise<UsageBudgetAuthorizationReceiptV1>;
  settle(input: Readonly<{
    reservationSetRef: ExactRef<"usage-budget-reservation-set">;
    source: BudgetSettlementSourceV1;
    usage: UsageReceiptV1;
    commandFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<UsageBudgetSettlementReceiptV1>;
  release(input: Readonly<{
    reservationSetRef: ExactRef<"usage-budget-reservation-set">;
    proof: BudgetNoDispatchProofV1;
    commandFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<UsageBudgetSettlementReceiptV1>;
  inspect(
    ref: ExactRef<"usage-budget-reservation-set">,
  ): Promise<UsageBudgetAuthorizationReceiptV1 | UsageBudgetSettlementReceiptV1>;
}
```

`UsageBudgetLedgerPortV1`是领域内部transaction Port，不从public/testing root暴露repository handle。`reserveEffective`必须同时冻结active set并发布decision/reservation；它不允许application先`list`再逐项CAS。production adapter的真实file owner/source必须在Plan解锁时命名；scripted port不能解除Host durability blocker。

### 5.3 closed stored schema与canonical preimages

Stored graph只允许`null | boolean | number | string | array | closed object`；所有bigint改为decimal string。`maxCostMicros` Domain encode/decode 半边见 [`017-A`](./WO-ITEM-03-017-A.md)。四槽 `limitsStored` Domain 半边见 [`017-B`](./WO-ITEM-03-017-B.md)；本页不把完整 `UsageBudgetStoredV1` 标已通。closed row families：

```text
UsageBudgetStoredV1
  schemaVersion=1, budgetId, scope, revision, limitsStored,
  enabled, unknownUsagePolicy, accountingStored,
  configDigest, activeIndexDigest

UsageBudgetReservationSetStoredV1
  schemaVersion=1, ref, state,
  operationRef, attemptRef, sessionRef, modelResolutionRef,
  modelCallInputFingerprint, maximumStored, activeSetDigest,
  perBudgetReservations[bounded], commandFingerprint,
  terminalFingerprint?, usageReceiptRef?, usageReceiptDigest?, receiptDigest
```

所有preimage使用accepted SDK framing/SHA helper；禁止普通`JSON.stringify`、locale sort或Node crypto进入production。字段按下列exact顺序以length-prefixed UTF-8 frame编码：

| Digest | domain tag + ordered fields |
|---|---|
| config command | `prologue.usage-budget.configure.v1` + budgetId + scope kind/ref tuple + expectedRevision + four optional-limit presence/value pairs + enabled + unknownPolicy |
| config digest | `prologue.usage-budget.config.v1` + exact budget ref + scope + limits + enabled + unknownPolicy |
| maximum | `prologue.usage-budget.maximum.v1` + inputTokens + inputQuality + tokenizerFingerprint + tokenCountInputFingerprint + maxOutput + maxTotal + cost kind/value/reason + pricingDigest presence/value |
| active set | `prologue.usage-budget.active-set.v1` + sessionRef + ordered count + each exact budget ref/configDigest |
| reservation identity | `prologue.usage-budget.reservation-set.v1` + session/operation/attempt/model-resolution tuples + modelCallInputFingerprint + proposalDigest |
| guard | `prologue.usage-budget.guard.v1` + reservation ref + operation/attempt + activeSetDigest + proposalDigest |
| settle command | `prologue.usage-budget.settle.v1` + reservation ref + terminalFingerprint + usage ref/digest |
| release command | `prologue.usage-budget.release.v1` + reservation ref + no-dispatch proof digest |
| accounting | `prologue.usage-budget.accounting.v1` + exact budget ref + known counters + unknown counts + settled count + active count + ordered contribution accumulator |
| receipt | type-specific tag + all observable fields except receiptDigest；optional fields用presence frame |

Refs使用`kind/id/revision`三个frame，revision十进制无前导0；arrays带count且按第4.2节顺序。idempotency key不进入业务content digest，但作为ledger command identity保存；same key的command fingerprint必须exact相等。fixture expected digest由test-only Node crypto离线计算为literal，测试不得调用production preimage/helper动态改expected。

### 5.4 stable errors、decision mapping与precedence

```ts
export type UsageBudgetErrorCodeV1 =
  | "USAGE_BUDGET_INPUT_INVALID"
  | "USAGE_BUDGET_NOT_FOUND"
  | "USAGE_BUDGET_REVISION_CONFLICT"
  | "USAGE_BUDGET_EXCEEDED"
  | "USAGE_BUDGET_UNKNOWN"
  | "USAGE_BUDGET_SOURCE_MISMATCH"
  | "USAGE_BUDGET_RESERVATION_NOT_FOUND"
  | "USAGE_BUDGET_RESERVATION_CONFLICT"
  | "USAGE_BUDGET_LEDGER_UNAVAILABLE"
  | "USAGE_BUDGET_LEDGER_CORRUPT"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";
```

Public error context allowlist：`budgetRef?`、`reservationSetRef?`、`scopeKind?`、`dimension?`、`expectedRevision?`、`currentRevision?`、`causeRef?`、`recoveryCode?`。禁止owner/session raw id以外的authority、key、prompt/body、price table、Provider raw error/path/stack。

固定控制/错误优先级：

1. 已有ITEM-04 dispatch/terminal fence时，ACT-010先走existing recovery，ACT-017调用0。
2. closed input shape/bounds/extra fields/copy。
3. Runtime-derived owner/session authority与exact source tuple。
4. idempotency ledger：same key + same fingerprint返回原terminal；same key + different fingerprint先于live state返回conflict。
5. source digest/schema/ref完整性；malformed/cross-session/orphan为source mismatch或corrupt。
6. get/config exact ref与revision；foreign owner同形not-found，不泄露current revision。
7. active-set/accounting/reservation integrity与reconciliation state。
8. known limit exceeded。
9. unknown policy。
10. Host/ledger unavailable safe mapping。

`reserveEffective`对业务deny返回durable decision receipt；ACT-010将`limit_reached`稳定映射`USAGE_BUDGET_EXCEEDED`，将fail-closed `usage_unknown`映射`USAGE_BUDGET_UNKNOWN`，Provider dispatch=0。preview只返回decision，不抛这两个业务deny error。corrupt/reconcile永远fail closed，不能被`allow_with_warning`覆盖。

### 5.5 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer / version |
|---|---|---|---|---|---|
| `configure` | closed config + CAS + key；owner implicit | immutable snapshot revision1或+1 | input/not-found/revision/idempotency/ledger/reconcile | production reducer + scripted ledger | App/Runtime；budget schema1 |
| `get` | exact ref；owner implicit | bounded snapshot | not-found/ledger/corrupt | same codec projection | App/diagnostic；schema1 |
| `preview` | Session ref + advisory maximum | `authorizationKind=none` receipt | input/ledger/corrupt | same decision reducer | App planner only；preview1 |
| `reserveForModelCall` internal | trusted canonical proposal + exact dispatch identity + key | durable deny或allow reservation guard | source/exceeded/unknown/idempotency/ledger/reconcile | scripted schedules + production reducer | ACT-010/Function/Agent；authorization1 |
| `settleModelCall` internal | reservation + ITEM-04 terminal proof + ACT-013 receipt | settled/reconcile receipt | source/reservation/idempotency/ledger/reconcile | crash/response-loss scripts | ACT-010/08；settlement1 |
| `releaseUndispatched` internal | reservation + ITEM-04 no-dispatch proof | released/reconcile receipt | source/reservation/idempotency/ledger/reconcile | dispatch-race script | ACT-010 recovery；settlement1 |

Breaking：改变scope、limit relation、unknown accounting、active-set order、reservation linearization、release proof、preimage或error precedence。Additive：新optional safe metadata、全新budget dimension（经capability/version negotiation）、新ledger adapter。Mock必须共享reducer/codec/state machine，但不冒充Host guarantees。

## 6. 行为与边界

### 6.1 positive / boundary matrix

| Case | Input/schedule | Exact result |
|---|---|---|
| runtime create/get | revision0，token limit | revision1 active snapshot；accounting全0；same key replaybyte-equal |
| session create | exact Session scope + cost limit | active index只匹配该Session |
| multi-budget allow | Runtime + matching Session均有余额 | ordered two refs；one reservation set；beginAttempt可消费guard |
| exact boundary | accounted+reserved+proposal == limit | allow；余额变0；下一positive proposal deny |
| estimated tokenizer | quality estimated + known count | conservative reserve；quality/digest保留 |
| known settle/refund | reserve100，reported actual60 | accounted+60，reserved-100，refund40，settled count+1 |
| actual over reserve | reserve100，actual120 | accounted+120，warning exact，future可能deny；不截断 |
| token known/cost unknown warning | token内限，price missing，policy warning | allow_with_warning；token reserve known、cost unknown liability |
| disable | update enabled=false | new calls不受该row；existing reservation仍settle |
| no active budget | none matching | allow/no_active_budget + active-set boundary；无fake budget ref |

### 6.2 negative/security matrix

| Case | Exact result / call counts |
|---|---|
| empty/all-zero/negative/overflow/extra-field limits | `USAGE_BUDGET_INPUT_INVALID`；ledger0 |
| malformed id/key/ref/decimal/unknown enum | input/corrupt按boundary；Provider0 |
| stale update | revision conflict with safe current revision only for same owner |
| foreign budget/session | same-shape not-found/source-mismatch；无owner泄漏 |
| caller omitted receipts | public surface无该字段；static test禁止旧symbol |
| caller low proposal | public preview无authorization；internal input只能由ACT-010 factory产生 |
| orphan usage receipt | settlement source mismatch；accounting0，keep reserved/reconcile |
| cost unknown fail_closed | durable deny/usage_unknown；beginAttempt/Provider0 |
| known token exceeded + cost unknown | deny/limit_reached优先，不返回warning allow |
| tampered active-set/proposal/guard/usage digest | corrupt/source mismatch；dispatch0 |
| release without no-dispatch proof | reconciliation required；reserved不减 |
| unknown dispatch after cancel/timeout | keep full reservation；无auto release/retry |
| raw secret/path/body in source error | public projection match0；only causeRef |

### 6.3 recovery/concurrency matrix

| Case | Exact oracle |
|---|---|
| reserve response loss | inspect/same key返回原ref/digest；reservation count不增 |
| settle response loss | original terminal receipt；refund/settled count不重复 |
| restart reserved/no fence | ITEM-04 proof后release once |
| restart reserved/fence unknown | reconciliation；reservation保持maximum |
| restart terminal usage bound | settle once；Model terminal不变 |
| two reserve limit150 each100 | one allow one deny；final reserved100，不是200 |
| runtime allow then session deny | overall deny；production adapter final无可dispatch partial reservation；crash时conservative truth可恢复 |
| two updates same revision | one success one conflict |
| settle vs release | one terminal winner；loserconflict/replay，accounting一次 |
| limit decrease vs reserve |按第4.5节唯一winner；无old read/new write混合 |
| disable vs reserve |按linearization；已reserve不撤销 |
| ModelCall replay with existing fence | budget/Tokenizer/Provider new call counts all0 |

### 6.4 exact write allowlist / denylist

执行只允许修改下列五个文件，必须与Plan修订后的owner一致：

```text
packages/sdk/src/model/domain/usage-budget.ts
packages/sdk/src/model/ports/usage-budget-ledger.ts
packages/sdk/src/model/application/usage-budget-service.ts
packages/sdk/test/fixtures/item-03/usage-budget-v1.json
packages/sdk/test/item-03/usage-budget.test.ts
```

Exact deny：其他ITEM-03 source/test/fixture、ITEM-02/04/06/08/11 source、package barrels/public/testing facade、API Report、Rust/Cargo/Tauri/ACL/manifest、requirements/architecture/SSOT/其他Item docs、package/lockfile、Adeptify/CodePilot/Nexus path、artifact/evidence目录。

Import/static deny：`@adeptify/*`、Nexus product module、consumer deep import、`node:crypto`/WebCrypto production、raw AtomicStore in application/domain、`Date.now`/random/timer/env/process、`fetch`/network、`Map`/`Set`/mutex作为durable ledger、`Record<string, unknown>`、`any`、double-cast、raw SQL/path、Agent Run control、Admin registration、Provider raw frame。

若执行发现必须修改Contract/Behavior/Plan、ACT-010、ITEM-04 fence、ITEM-11 tokenizer、ITEM-08 budget或Host adapter，立即停止并返回`contract_review_required`；不能扩大allowlist。

## 7. 验收

### 7.1 `FX-ITEM-03-013` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/usage-budget-v1.json`；root `additionalProperties:false`，字段恰好：

```text
schemaVersion=1
preimageVectors
configurationCases
previewCases
reservationCases
settlementCases
recoveryCases
concurrencyCases
invalidCases
```

恰好76 cases：

- 10 `preimageVectors`：config/minimum/all-limits、runtime/session、known/unknown maximum、active-set、reservation、settle、release、accounting/receipt；每项literal canonical hex + sha256。
- 10 `configurationCases`：create runtime/session、get、same replay、A→B→A key、CAS winner/loser、disable、lower-below-used、scope mutation deny、foreign owner。
- 6 `previewCases`：no active、allow、exact boundary、known exceeded、unknown fail_closed、unknown warning；全部authorization none。
- 14 `reservationCases`：runtime/session/both/no-active、token四维、cost known/unknown两policy、estimated count、exact boundary、over-limit、tampered proposal、existing fence short-circuit。
- 12 `settlementCases`：reported less/equal/greater、estimated、token unknown、cost unknown、both unknown、duplicate replay、different terminal conflict、orphan reject、foreign session reject、disable-after-reserve。
- 8 `recoveryCases`：六个第4.6节crash window + reserve response loss + settle response loss。
- 8 `concurrencyCases`：reserve/reserve、update/update、reserve/decrease、reserve/disable、settle/settle、settle/release、runtime/session partial crash、restart owner isolation。
- 8 `invalidCases`：ID、limits、safe integer、decimal codec、extra field、ref/digest、active-set corruption、unsafe release proof。

每case closed字段：`caseId,category,initialLedger,input,schedule,expectedResult,expectedFinalLedger,expectedCalls`；calls恰好`ledgerConfigure,ledgerGet,ledgerPreview,ledgerReserve,ledgerSettle,ledgerRelease,ledgerInspect,usageRead,operationInspect,beginAttempt,providerPrepare,providerExecute,agentBudgetReserve`。无真实owner/key/prompt/response/secret/path/endpoint；IDs和prices均synthetic。

独立oracle规则：fixture所有canonical hex/digest/final rows手工固定或由一次性test-only Node crypto离线计算后提交literal；test先用独立minimal framing oracle复算literal，再调用production surface。禁止production digest/reducer/codec生成`expected*`，禁止update mode、snapshot overwrite、动态删case或`expect.anything()`放宽。

### 7.2 assertion groups

- `ASSERT-01` schema/bounds/deep-freeze/extra-field deny。
- `ASSERT-02` config CAS/idempotency/A→B→A/scope immutable。
- `ASSERT-03` bigint decimal round-trip/preimage literal parity。
- `ASSERT-04` active-set owner/scope/order/full-intersection。
- `ASSERT-05` preview无authorization且不能dispatch。
- `ASSERT-06` trusted maximum/tokenizer/pricing dimension semantics。
- `ASSERT-07` exact boundary/known-exceeded-before-unknown。
- `ASSERT-08` durable reservation防oversubscription。
- `ASSERT-09` settle/refund/full-reservation unknown/actual-over-reserve。
- `ASSERT-10` no-dispatch-only release与reconcile。
- `ASSERT-11` crash/response-loss/restart exact replay。
- `ASSERT-12` ITEM08交集且无Run/control第二owner。
- `ASSERT-13` safe error/event/log redaction与bounded snapshot。
- `ASSERT-14` runtime/scripted reducer parity；Host-only claims exact excluded。
- `ASSERT-15` exact file/import/symbol deny与zero-drift argv。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得用shell glob、package script别名或aggregate test替代。

#### `VAL-WO-03-017-001` fixture + independent digest oracle（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/usage-budget-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','preimageVectors','configurationCases','previewCases','reservationCases','settlementCases','recoveryCases','concurrencyCases','invalidCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1)throw new Error('root');const groups=[['preimageVectors',10],['configurationCases',10],['previewCases',6],['reservationCases',14],['settlementCases',12],['recoveryCases',8],['concurrencyCases',8],['invalidCases',8]];let n=0;for(const [k,c] of groups){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==76)throw new Error('count');for(const v of x.preimageVectors){const got='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(got!==v.expectedDigest)throw new Error(v.caseId);}"]
```

#### `VAL-WO-03-017-002` focused Vitest（timeout 180s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/usage-budget.test.ts"]
```

#### `VAL-WO-03-017-003` ES2024 / NodeNext strict exact surface（timeout 120s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/usage-budget.ts","packages/sdk/src/model/ports/usage-budget-ledger.ts","packages/sdk/src/model/application/usage-budget-service.ts","packages/sdk/test/item-03/usage-budget.test.ts"]
```

#### `VAL-WO-03-017-004` exact scope/import/symbol deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const source=['packages/sdk/src/model/domain/usage-budget.ts','packages/sdk/src/model/ports/usage-budget-ledger.ts','packages/sdk/src/model/application/usage-budget-service.ts'];const deny=['@adeptify/','Nexus','Record<string, unknown>',': any',' as any','as unknown as','Date.now','Math.random','node:crypto','fetch(','new Map','new Set','pause','stopRun','resumeRun','usageReceiptRefs:'];for(const f of source){const s=fs.readFileSync(f,'utf8');for(const q of deny)if(s.includes(q))throw new Error(f+':'+q);}const app=fs.readFileSync(source[2],'utf8');for(const q of ['AtomicStorePort','.commit(','.list('])if(app.includes(q))throw new Error('direct store:'+q);"]
```

当前没有配置可直接运行且限定五文件的lint命令，本WO不新增依赖。实现阶段还须跑Item aggregate `VAL-ITEM-03-006`，但它不能替代以上四条direct gate。Rust gate不适用；若需要Rust，先返回source/owner gap。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 十八项blocker全部由唯一source owner accepted，source path/version/SHA pins无漂移。
- [ ] `DOD-02` Plan/Contract/Behavior上收本页byte-equivalent schema、Port、owner、preimage、error与ACT-010/ITEM04 wiring；无第二owner。
- [ ] `DOD-03` 五个allowlist文件且仅这些文件修改；无product/public/upstream/Rust/artifact/evidence变更。
- [ ] `DOD-04` 76-case fixture schema/count/literal digest与独立oracle精确；不由production生成expected。
- [ ] `DOD-05` Runtime/Session多budget交集、并发oversubscription、known/unknown、exact boundary、CAS/idempotency全部通过。
- [ ] `DOD-06` reserve→beginAttempt→settle/release/reconcile所有crash窗口唯一；unknown/full reservation不退款。
- [ ] `DOD-07` ITEM08只管理Run budget，ACT-017只管理Runtime/Session；Agent/App control副作用为0。
- [ ] `DOD-08` public snapshot/error/event/log无secret/path/body/raw owner/key且bounded；Mock Host-only claims exact excluded。
- [ ] `DOD-09` 四条direct argv与`VAL-ITEM-03-006` exit0；无删case、cast、动态expected或timer制造通过。
- [ ] `DOD-10` handoff只包含source pin表、五文件diff、76-case/15 assertion coverage、direct gate results、production ledger adapter identity与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以“unit tests通过”关闭P0 safety Contract。

## 8. 失败与恢复

### 8.1 implementation failure

- source Contract漂移、accepted adapter缺失或发现需要新transaction/Rust：停止，产品写入0，返回exact owner + minimal amendment；不创建local shim。
- 实现/fixture/test任一失败：五文件作为一个交付边界回退本任务patch；不得保留半个schema、删fixture case或放宽expected。
- config/ledger迁移不在本WO。遇到unknown newer schema或malformed row必须fail closed/isolate并`RECONCILIATION_REQUIRED`，不得自动reset usage。

### 8.2 runtime recovery invariant

1. 先查ITEM-04 existing dispatch/terminal fence，再查budget reservation；绝不先新reserve。
2. no fence + accepted exact no-dispatch proof才能release。
3. fence存在但结果未知：保持full reservation，交给ITEM-04/10 reconcile，Provider replay0。
4. terminal usage已绑定：same settle identity补账；budget失败不改变Operation terminal。
5. same key same fingerprint返回原receipt；different fingerprint不读取live balance前即conflict。
6. ledger unavailable/corrupt时新dispatch0；`allow_with_warning`只处理业务usage unknown，不覆盖storage/security unknown。

### 8.3 handoff到后续Action

- ACT-018 failover只消费本任务accepted remaining/deny fact；每个新Attempt须新reservation，不继承旧guard。
- ACT-019只导出accepted P0 budget management types/facade；不导出ledger Port、repository、raw reservation mutation或Usage query。
- ACT-021 Usage query只读ACT-013 receipts；不能修改budget accounting或用query结果重建余额。
- ITEM-08消费同一terminal usage truth结算Run budget；不能调用ACT-017 pause/stop，也不能让ACT-017接管iteration。

## 9. 开工顺序

1. **保持blocked并先修source：** 关闭WO03-013、WO03-008 pricing、ITEM11 Tokenizer、ITEM04 terminal/dispatch guard与ITEM08 terminal usage对齐；不得写ACT-017产品文件。
2. **冻结ledger owner：** ITEM-03 Contract/Plan明确第五文件与production adapter；若需Host multi-record transaction，先完成独立ITEM-02/Host WO并验收。
3. **上收本页设计：** Sol XHigh把closed schema、Port、preimages、error、active-set/reservation/settlement/recovery矩阵同步到ITEM-03 plan/contract/behavior，并给ACT-010建立无环integration source。
4. **复核状态：** 十八项设计gap全关后仅把本页改为`ready / blocked`；所有真实producer accepted后才能`ready / ready`。
5. **Luna Max执行：** 只改五个allowlist文件，顺序`domain → port → application → fixture → test`；不得先用fixture倒推Contract。
6. **direct验收：** 依次运行`VAL-WO-03-017-001～004`与aggregate `VAL-ITEM-03-006`；任一失败不扩大scope。
7. **Sol复审：** 检查source pins、owner、preimage、unknown/full-reservation、race/crash、安全和Mock claims；通过后交主Session按真实证明关闭Action。
