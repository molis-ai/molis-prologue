# WO-ITEM-03-029 ModelCall production composition dependency gate

> 本 WO 是 R-D ModelCall production composition 的 JIT 开工门。它记录真实 owner 缺口与最小退出条件；在这些条件 accepted 前，禁止实现或把 ModelCall 声称为 production composed。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-029` / `CTR-ITEM-03-085` |
| 设计修订 | `4`；revision 2关闭首轮fresh review三个P1；revision 3增加Operation ref production incompatibility；revision 4纠正disposition语义与terminal no-change Attempt投影 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `R-D M2 ModelCall production composition` |
| 已满足前置 | `WO-ITEM-03-028`、`WO-ITEM-04-024`均`done/accepted` |
| 未满足开工门 | §4 的三个source predecessor尚未accepted；Host preparation/attachment与Operation current-ref propagation Contract、输入与边界尚未在029 ready revision冻结 |
| 迁移分类 | `借鉴 + 全新组装`；对照 Adeptify composition，vendor copy=`0` |
| 风险等级 | `A`：Host/secret、Operation terminal、durable Resource/Usage、unknown recovery |
| 完成等级 | 目标`composed / 内部完整垂直切片`；当前仅依赖设计，未功能可用 |

## 1. 用户结果与非目标

目标是第一次把 accepted ModelCall Application core 装配成真实 production 链：同一 Host 执行 Provider network，正文写入真实 ResultResource Store，Usage receipt 由唯一 Usage owner 幂等提交，最后由唯一 Operation owner 绑定 terminal 关系。调用方不再提供低层 `execute/state`，JS 不触碰 raw credential secret。

非目标：不激活 package public export、Runtime `facadeBound`、Function/Agent 消费或 P1 failover；不修改 accepted network 三态、Operation/Attempt 状态机、ResultResource/Usage 持久化语义；不用 Memory/TestKit/scripted fake 作 production 证据；不借机重做 Session、Operation、Resource 或 Usage owner。

## 2. 已审计的真实 DAG

```text
03-027 Resolution core ─┐
03-028 ModelCall core ─┼─→ 03-029 production composition ─→ future public/runtime activation
04-024 production Store ─┤
three source exits ────┘
```

029 最终只能按下列顺序组装：

```text
Operation prepare → prepareAttempt
→ Resolution/prepareUse + Provider/request/options/input prepare
→ Credential authorize + Policy/Sandbox/Effect + Host network prepare(attemptRef)
→ markDispatched(applied)
→ canonical ModelNetwork Host execute
→ Provider consume/finalize
→ ResultResource create(begin/append/finalize/publish/inspect)
→ Structured Output owner（仅在其 Contract 已闭合的模式）
→ Usage commit(CAS/idempotency/response-loss)
→ Operation completed settle（绑定 Usage ref+digest）
```

Pure resolution 在不消费Attempt时可以更早计算，但Host network prepare必须后于prepareAttempt并消费attempt ref。`markDispatched`必须封住全部request/input/authorization/policy/sandbox/effect/network preparation事实，只有`applied`可execute。Operation receipt按disposition显式投影：`applied`是新commit refs，`replayed`是historical command-lineage refs，`no_change`是current Operation ref且无changed Attempt；三者不可统一当latest pair。`known_not_dispatched` 只进入 failed settle；Host open=`unknown` 只 `markAttemptUnknown` 并进入 reconciliation，不重放 network、Resource、Usage 或 terminal。

## 3. 六个 Model-owned consumer Ports

future composition 必须为 `ModelCallOperationPort`、`ModelCallNetworkPort`、`ModelCallResultResourcePort`、`ModelCallProviderTransitionPort`、`ModelCallStructuredOutputPort`、`ModelCallUsageCommitPort` 提供显式 anti-corruption adapter。Core 只依赖这六个 Port，不反向 import adapter、Host、composition 或 foreign Application 实现。

当前 Resource Port 只有 `{resourceId}→{ref}`，Usage Port 只有 `{attemptRef}→{ref,receiptDigest}`；028 的 compiler negatives 已证明它们不可直接赋值给真实 owner service。Operation receipt虽可选声明`committedOperationRef/changedAttemptRef`，core却在prepareAttempt后只读attempt ref，后续命令重用旧operation/attempt refs；现有DTO也无法表达no-change terminal已经owner验证的Attempt。029 不得用 cast、宽泛 `unknown`、latest lookup、closure/Map 补数据或 deep import 绕过这些边界；退出条件闭合后，须先修订本 WO 冻结disposition-aware typed mapping与terminal `verifiedAttemptRef`。

## 4. Blockers、owner 与最小退出条件

### BLOCK-03-029-01 ResultResource production Application（foreign owner ITEM-04）

`WO-ITEM-04-024` 交付的是 production `ResultResourceStorePort` factory，不是 `createResultResourceApplicationService`的全部依赖。代码仍只有 testing/memory 实现 `ResultResourceSessionBindingPort.bindForResource` 与 `ResultResourceAttemptBindingPort.bindDispatchedAttempt`。

最小退出条件：ITEM-04 accepted 一份可独立观察的 production binding/application WO，从 canonical Session/Attempt 真相产生 current revision、resource fence 与 dispatch fence，与 04-024 Store 组合成唯一 ResultResource Application source，并证明 restart/stale-attempt/response-loss。ITEM-03 只消费它，不创建第二 binding owner。

### BLOCK-03-029-02 canonical Provider artifact（owner ITEM-03）

`CanonicalModelResult` 只含 terminal/failure/cancel、usage 与 result fingerprint，不含可写的 body；现有 ModelCall 还丢弃 `ProviderAdapter.consume(...).events`。因此无法构造 ResultResource 要求的 chunks/media type/content digest/lineage/session-attempt binding。

最小退出条件：ITEM-03 accepted deterministic bounded artifact Contract，从 canonical events + terminal result 产生唯一 body/sink 与完整 `ResultResourceCreateInput`，冻结 cancellation、overflow、content digest、idempotency 与 response-loss；raw provider frame 与组装后的大正文不复制进error/log/终结event，accepted bounded canonical delta 语义不变。这是可独立观察的 Model artifact 生产者，不拆为微函数 WO。

### BLOCK-03-029-03 Usage terminal source（owner ITEM-03 Usage；terminal owner ITEM-04）

accepted `bindUsageReceiptCommitV1` 需 token observation、operation/attempt ref、terminal fingerprint、resolution/model/provider、Clock 与 pricing；ModelCall 只传 attempt ref。而 Usage durable type 仍需要 `model-resolution-receipt` ref，与 accepted Resolution 的“bundle 是唯一 durable truth、无第二 resolution receipt ledger”冲突。

最小退出条件：ITEM-03 accepted Contract correction，以 bundle-backed resolution identity 消除过期 ref，并从 trusted Provider/Resolution/Host Clock/frozen pricing source 构造完整 commit input。唯一 Usage owner 保持 CAS、same-digest replay、different-digest conflict 与 response-loss readback；Operation settle 核验并绑定 `{ref,receiptDigest}`。禁止 process-local Map/cache、attempt lookup 猜测或第二 Usage ledger。

### GATE-03-029-04 Host attachment 与 preparation（owner ITEM-03 adapter/composition）

canonical Tauri `createTauriModelNetworkHostPort` 已存在，但无法从同一 `PrologueHost` production source 取得；`execute` 的 19 键 payload 仍由 caller 预制。Accepted Resolution、Provider registry/lease、option preflight、provider prepared request/route 还没有与 network prepare、Credential authorize、Policy/Sandbox/Effect/dispatch fence 连成一条 production chain，也没有统一绑定 prepared request digest、target/route fingerprint 与 Host open result 三态。

开工门：029 ready revision自身冻结canonical Host attachment/source、输入与边界，并按§2顺序显式指定producers如何共用同一Host、network prepare如何消费attempt ref、markDispatched如何绑定全部preparation/authorization receipts及execute input。JS 只能持有 opaque credential use ref/token，secret 只在 Host；缺少 attachment/capability 时 fail closed/unavailable。不要求另一Host producer先accepted。

029 DoD：实现这个production source/attachment与preparation adapter，与同一Host及三个accepted source predecessor组合并完成风险A验证。Host实现失败是029未完成，不是029无法ready的循环前置。

### GATE-03-029-05 Operation disposition-aware ref propagation（owner ITEM-03 ModelCall core/consumer Port）

审计证据：`createModelCallV1` 在initial `prepare`后保留operation ref；`prepareAttempt`的applied receipt实际返回新`committedOperationRef`与`changedAttemptRef`，core只读attempt ref，却继续以initial operation ref调markDispatched。真实`createOperationApplicationService`的applied mutation递增Operation revision，Attempt mutation也递增Attempt revision；replayed receipt则投影原command fact的historical refs，no-change receipt投影current Operation ref且不带`changedAttemptRef`。ITEM-04 production tests的applied链把`attempted.committedOperationRef`传给markDispatched，再把`dispatched.committedOperationRef/changedAttemptRef`传给unknown/settle。现有ModelCall fake总返同一ref，同时掩盖了production `REVISION_CONFLICT`与disposition差异。

开工门：029 ready revision将Model-owned Operation receipt冻结为disposition-aware closed union。`applied`必须返当次新commit `committedOperationRef`，会改Attempt的command还必须返当次新`changedAttemptRef`。`replayed`返原command fact的historical `committedOperationRef/changedAttemptRef?`，只作response-loss/idempotency lineage，不得当latest pair传给新different command。`no_change`返owner receipt的current `committedOperationRef`且`changedAttemptRef` exact absent。Terminal `settleAttempt/markAttemptUnknown` no-change必须另显式返`verifiedAttemptRef`；adapter只能从已closed decode的command input取attempt ref，并用owner `operation` projection验证同id/revision Attempt存在且状态与terminal/no-change一致后投影它。任一失配进reconciliation，不得查latest、读foreign repository、伪造`changedAttemptRef`或让adapter用closure/cache恢复Attempt。

029 DoD：在ModelCall core/consumer Port实现这个disposition-aware纠偏，用真实Operation service证明applied/replayed/no-change、response loss与prepareAttempt→markDispatched→unknown/failed/cancelled/completed均无ref误用，并以stale-ref/latest-lookup/closure/replay-as-current/forged-changed-attempt mutants证明fail closed。这是029内部纠偏，不新增foreign predecessor。

## 5. 稳定 owner 与安全边界

Operation production repository/application primitives `createOperationRepository` / `createOperationApplicationService` 已能使用同一 Host 的 AtomicStore、LeaseStore 与 Clock 组合；029 future Model-owned narrow adapter 只做 closed DTO/error projection、调用 accepted service 并保持 terminal 顺序，它不是 foreign blocker，也不是第二 Operation owner。

Resource、Usage、Operation 各自只有一个 durable writer。Foreign DTO 在 adapter trust boundary 只 closed decode 一次；未知/畸形/跨 owner/ref/revision/digest 失配 fail closed。Secret、request/response body、绝对路径不进error/event/log。Structured Output 只能调用已 accepted 的模式；029 ready revision 必须根据 `WO-ITEM-03-011` 的当时真相冻结支持集，不得用 leftover service 冒充完整 validation。

当前稳定错误语义仍来自 028 与各 owner Contract：canonical invalid 在副作用前拒绝，`known_not_dispatched` 只失败 settle，`unknown`、Host response loss、Resource/Usage/terminal 结果不可判定时不重放并进入 reconciliation。Ready revision 必须逐个冻结 six-Port adapter 的 closed error mapping、retry/recovery 与副作用 call count；本 blocked revision 不发明新错误码或改写 foreign owner 错误。

最小terminal matrix：

| Provider / composition terminal | 唯一结果 | Resource / Usage / evidence |
|---|---|---|
| `finished` | artifact create→Structured Output（适用时）→Usage commit（owner Contract适用时）→`completed` settle；全链确定提交后才产typed success | 各owner持久并绑定ref/digest |
| Provider `failed` | canonical `failed` settle；不产typed success | 只按owner Contract保留已确定evidence/ref |
| Provider `cancelled` | canonical `cancelled` settle；不产typed success | 只按owner Contract保留已确定evidence/ref |
| output validation failed | canonical `failed` settle；不产typed success | 已确定Resource/Usage/evidence不删除，继续由owner Contract裁决 |
| Provider terminal、artifact/Usage commit或Operation terminal不确定 | `reconciliation_required`，不重放任一外部或durable commit | usage/evidence仍归各owner，029不发明第二truth |

该matrix只冻结最小状态/所有权，不提前冻结fixture、精确event bytes或argv。

## 6. Composition 归属、allowlist 与 consumer

未来 owner 边界是 `model/adapters` 承担六个 anti-corruption adapter，`src/composition/` 作唯一 production 装配根，Host/Tauri source 只在 Host adapter 边界暴露。Core 不依赖 adapter/Host/ITEM-04 实现；跨模块只经 accepted Port/use-case interface。

当前实现 allowlist 为空。本 design revision 只允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-029.md
```

三个source predecessor都 accepted 后，必须用新修订冻结Host设计、Operation disposition-aware ref纠偏、exact product/test allowlist、DTO、terminal matrix与可执行验收命令；本页不提前猜路径、fixture或 argv。Foreign producer 不进入029 allowlist，Host product source与ModelCall core/Port纠偏则在ready revision内进入029 allowlist并作为DoD实现。

production consumer 是 source-internal composition 工厂，不是 testing factory。在 public/Runtime activation 未有 accepted Contract 前，clean-installed consumer 只验证现有 unavailable projection 不漂移，不得 deep import internal composition 制造假的 package 消费证据。

## 7. Smoke、验收与 Definition of Done

当前只有 design gates：

```text
node scripts/check-docs.mjs
git diff --check
```

029 ready revision 必须补齐与风险 A 匹配的验收：正常真实 Host 链、canonical invalid、same-key replay/conflict、network 三态、Resource/Usage/terminal 各阶段 response loss、durable restart、stale Session/Attempt fence、concurrent duplicate dispatch、secret/log 脱敏、production/TestKit parity、architecture/API/docs、build 与 clean-installed unavailable truth。无 Provider key 时可以用脱敏合成 credential + planted/fake transport 证明真实 Host command 与durable stores，但必须明示“不证明外部 Provider/TLS”。真实 Provider smoke 必须显式 opt-in，key 仅从 Host 安全配置取得，不作普通单测前置。

Ready gate：三个source predecessor均 done/accepted；029新修订冻结Host Contract/输入/边界、Operation disposition-aware receipt/ref传递与terminal `verifiedAttemptRef`、exact implementation allowlist、six-Port mapping、terminal matrix与验收命令，然后才可标`ready/ready`。

Definition of Done：029自己实现并验证production Host source/attachment/preparation、ModelCall disposition-aware ref propagation与全部composition adapters；同一 production Host 上的 Provider→Resource→Usage→Operation terminal 链可观察；使用真实Operation revision演进逐条覆盖finished、failed、cancelled、output-validation-failed与unknown/reconciliation terminal matrix；restart/concurrency 不重放且无第二 owner；所有验收与fresh A 级 review Blocker/P1 清零。Host/ref-propagation implementation通过不是ready gate，而是这个DoD的结果。

## 8. 参考与停止规则

Adeptify `adeptify-next/client-app-adeptify/pc/shell/src/ai/createShellAppAiComposition.ts` 已将 runtime session、file ResultResource Store、provider registry/fetch model caller 与 API 组在一处；`adeptify-next/client-core/ts/ai/single-agent/model-caller/index.ts` 展示 provider adapter 路由与终结的实用拆分。可借鉴其单组装根与 owner 分层，但其 direct fetch/file-store 路径绕过 Prologue Host/Policy/Effect/Receipt 语义，不可直接迁移。

若任一 producer 继续缺 source、Contract 互相冲突，或需要改 public/Port、状态机、secret 或 terminal 语义，停止 029 实现并回到 owner Item 做最小设计纠偏。不写 compatibility shim、second truth、manifest/taskboard/evidence 机制，不用 test double 填洞。
