# WO-ITEM-05-010 Product Function terminal replay / linked retry

> 本文件是这个 Work Order 的唯一设计入口。逐任务 source、owner、恢复与消费者审计已经完成，但 terminal Product Function result projection、public retry linkage、linked preparation transaction 与 retry safety evidence 尚未形成 accepted fixed point。第 3～8 节冻结的是唯一条件目标；在第 0 节 blockers 全部关闭前不授权任何产品 source、fixture 或 test 写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-010` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-05 Contract `1.0.0-rc.2` / replay-retry target schema `1` / `FX-ITEM-05-007` target `1` |
| 直接前置 | WO-ITEM-05-008、WO-ITEM-05-009；当前均 `incomplete / blocked` |
| 上游 source owner | ITEM-04 CTR-ITEM-04-002/007/008、WO-ITEM-05-007/008/009 与 attachment/freeze owners；均未形成 accepted source chain |

## 0. 当前裁决、唯一 owner 与精确 blockers

**不可开始开发。** ACT-010 只拥有 Product Function-specific replay/retry 输入编译、条件分支、override policy 与 source error projection。它不拥有 Operation/Attempt state、terminal receipt、ResultResource、reconciliation classifier、attachment registry、Function freeze、Model resolution或 preparation binding。正确实现必须满足：

- `replay` 只读取已存在的 local terminal/reconciliation truth；builder、validator、Provider、Effect、Model resolution、attachment resolve和任何 mutation调用数均为 `0`。
- `retry` 只接受已证明为 `failed|cancelled` 且可安全重试的 Product Function Operation；它创建一个不同 ID、不同 key、同 Runtime-derived owner、同 Session、`retryOf` 指向旧 Operation 的新 prepared Operation。旧 Operation/Attempt/result/evidence永不 reopen或覆盖。
- `reconciliation_required`、Attempt `unknown`、dispatch certainty不明或证据损坏都只能返回 reconciliation truth；即使调用者显式调用 `retry` 也不得自动重发。
- P0 override闭集只有 `timeouts|budget|modelSelection`，且每个字段还必须在 frozen Function `retryOverrides` 中被授权。P0 schema物理上不接受 fallback/candidate/confirmation字段，不 import、不调用 CTR-ITEM-03-008。

当前 blockers：

| ID | exact gap | 唯一 owner | 最小上游修订与 exact unlock |
|---|---|---|---|
| `BLOCK-05-010-01` | Plan只列 application/test 两文件；`FX-ITEM-05-007`被列为input却没有producer，且 VAL-003仍使用package-manager wrapper | ITEM-05 Plan / ACT-010 owner | 接受第3.3、7.1、7.6节五文件allowlist、fixture唯一producer与八条direct argv；Plan action/fixture/validation表逐字一致 |
| `BLOCK-05-010-02` | Architecture §5.3写retry创建新 Attempt，ITEM-04 CTR-008、BEH-008与ITEM-05却要求新 linked Operation | Architecture + ITEM-04 CTR-008 owner | 明确两层语义并统一：P0 Product Function public retry只能创建new Operation；old Operation/Attempt immutable。若保留internal Attempt retry，必须是另一个非public、具备独立安全证据的owner，ACT-010不消费 |
| `BLOCK-05-010-03` | CTR-ITEM-05-006只有概念行；public `replay`没有versioned wrapper，`retry`没有closed override decoder、terminal/result binding、error precedence或recovery contract | ITEM-05 CTR-006 / shared public API owner | 接受第4.1～5.6节V1 API、closed schemas、preimages、errors与call-count invariants；同步WO-012/013 command/public consumer |
| `BLOCK-05-010-04` | WO-008/009均是conditional design且source不存在；没有 durable completed Product Function result projection，也没有failed/cancelled/reconcile local outcome codec | WO-008 run terminal owner + WO-009 validation receipt owner + ITEM-04 terminal owner | 接受第3.4、4.4节 `ProductFunctionRecoveryReadPort` byte-equivalent source；completed replay直接返回原typed result，其他状态返回closed local fact，所有callback/provider/effect为0 |
| `BLOCK-05-010-05` | CTR-ITEM-04-008只给四字段 `RetryOperationInput` 与一行linkage；WO-004仍incomplete，Operation/Attempt aggregate、source revision、terminal receipt、CAS/idempotency/response-loss均无source | ITEM-04 CTR-002/008 + WO-003/004 owner | 接受第3.5、4.6、5.2节 linked-retry command/outcome/preimage；same key same bytes replay，changed bytes conflict，new child有`retryOf`且旧aggregate零写 |
| `BLOCK-05-010-06` | CTR-ITEM-04-007 / WO-009 recovery classifier尚未accepted，且current classifier只读status、无authoritative consistent observation；不能证明terminal-local与reconciliation | ITEM-04 CTR-007 / ACT-009 owner | 提供第3.4节owner-bound local recovery projection，或由accepted Operation query直接提供byte-equivalent truth；它必须read-only且Provider/Tool/Effect/retry/reconcile写入全0 |
| `BLOCK-05-010-07` | 新Operation linkage与Product Function preparation binding/resource/model receipt分属ITEM-04与WO-007；没有可恢复的单一semantic transaction，顺序create会留下bare child | WO-007 preparation application owner消费ITEM-04 CTR-008；ITEM-04仍唯一Operation writer | 接受第3.6节 `ProductFunctionLinkedRetryPreparationPort`：link reserve、input rebinding、new resolution与ready binding有closed stages；response loss按same key inspect/resume，ACT-010不直接写任一repository |
| `BLOCK-05-010-08` | terminal error只含string code，未冻结dispatch certainty、retry disposition、terminal/result/evidence digest；ACT-010无法区分known failure与unknown | WO-008/009 + ITEM-04 terminal receipt owner | 接受第4.4/4.5节durable failure binding；`retryDisposition`必须由terminal owner按真实dispatch/evidence产生并入digest，ACT-010不得按message/code substring猜 |
| `BLOCK-05-010-09` | exact Function revision、Contract/input resource与builder/validator descriptor availability在retry linearization时没有narrow use lease；current `ATTACHMENT_MISSING` stage又与WO-007“prepare不resolve attachment”漂移 | ITEM-05 WO-003/005/006/007 + ITEM-06 freeze/attachment owners | 接受第4.7/6.3节 availability lease：Function/input/Contract/descriptors在link commit前exact复验并stack-hold；missing无new child；detach-after-lease允许commit但future run仍需重新resolve |
| `BLOCK-05-010-10` | `retryOverrides`只列字段名；没有override own-key grammar、authorization顺序、effective value、default/preserve语义或model resolution规则 | ITEM-05 CTR-004/006 + ITEM-03 normal resolution owner | 接受第4.2/4.3/5.3节：absent字段preserve frozen value；present且authorized才替换；model override只走normal exact resolution，不fallback、不silent latest、不消费CTR-ITEM-03-008 |
| `BLOCK-05-010-11` | completed/failed/cancelled/nonterminal/reconcile、missing/foreign/wrong-kind、malformed source与unknown write的public error mapping/own-key/redaction未冻结 | ITEM-05 shared error owner + ITEM-04 source errors | 接受第5.4～5.6节closed mapping、first-failure precedence与safe context；source code只按closed discriminant映射，不读message/stack/raw cause |
| `BLOCK-05-010-12` | 本Action三个目标文件、全部Function source、Operation/Attempt aggregate/repository、recovery classifier、ResultResource与freeze/attachment source均不存在；只有kernel/Session基础source与operation-ref validator | 各direct/transitive predecessor WO唯一source owner | 各owner完成accepted allowlist/tests；第2.3/7.6节填actual SHA；WO-008/009及其source链全部 `ready / done` |

解锁顺序固定：先统一Architecture/CTR与public/terminal/retry semantics（02/03/08/10/11），再接受ITEM-04 recovery/link与WO-007 linked preparation（04/05/06/07/09），然后修正Plan/fixture/direct gates（01），最后等待真实source与重pin（12）。只有12项全部关闭才可把设计状态改为`ready`；执行状态还必须等待所有direct/transitive前置`ready / done`与actual source pins review后才可改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

- App可对completed Product Function Operation取得与首次完成时byte-equivalent的typed result；过程只读local terminal projection，Provider、PromptBuilder、validator、Effect、Model resolution、attachment registry与mutation调用数均为0。
- failed/cancelled Operation replay返回原durable public failure/cancel truth；`reconciliation_required` replay返回原reconciliation truth。它们都不尝试“帮用户恢复”。
- App显式retry一个durably retryable的failed/cancelled Product Function Operation时，得到一个新的`prepared` Product Function Operation；它与旧Operation同owner/session，`retryOf` exact指向旧Operation，尚无新dispatch fence且Provider call count 0。
- retry只继承旧Operation frozen preparation facts，并应用Function明确授权的P0 override patch。未授权字段、fallback字段、unknown extra在任何attachment/resource/model/write前失败。
- 同key/same command并发、response loss或restart只返回同一个new prepared Operation；same key changed bytes稳定conflict。不同新key是不同显式用户意图，可产生不同child，互不覆盖且均保留source link。
- Function revision、Contract/input resource或required descriptor当前不可用时，retry在new child写入前稳定失败；source Operation保持原终态。

### 1.2 唯一交付

在全部blockers accepted后，本Action交付：

1. pure replay/retry input、override、source/outcome validator与preimage compiler；
2. 两个type-only consumer Ports：owner-bound recovery read与linked retry preparation；
3. fixed-order Product Function recovery application service；
4. `FX-ITEM-05-007` closed every-fence fixture；
5. independent replay/retry oracle、recording Ports与mutation suite。

需求锚点为`S-04`、`S-05`、`F-02`、`M-05`、`A-13`、`REL-05`、`SEC-05`；Item行为锚点为`BEH-ITEM-05-005/006/008/009`。本WO只实现CTR-ITEM-05-006的Product Function slice，不扩大CTR-ITEM-04-007/008或CTR-ITEM-03-008 owner。

### 1.3 明确非目标

- 不实现Product Function首次prepare/run/output validation、public facade、typed command router、harness、P1 fallback retry或Agent integration；分别属于WO-007/008/009/011/012/013/014/015。
- 不reopen旧Operation，不给旧Operation新增Attempt，不重写terminal/result/usage/event/evidence，不删除或补偿旧Resource。
- 不执行reconcile、Host status query、Provider request、Tool/Effect、PromptBuilder、validator、fallback/failover或automatic retry/backoff。
- 不拥有Operation/Attempt/recovery/result/preparation repository，不直接调用Atomic/Journal/Lease/Resource Store，不建Map、mutex、retry ledger或terminal cache。
- 不从latest Function/Contract/Model、错误message、App提供的owner/session或raw body推断恢复；public input没有owner/session/attempt/function/receipt字段。
- 不保证process-local attachment永远存在；retry只证明link linearization时exact lease可用，future run仍按WO-008重新resolve。
- 不把input/output/prompt/provider frame、raw key、owner、callback、stack、path或secret写入Operation/error/event/log/fixture。

本页第3～8节是conditional target，不代表shared Contract已经accepted。实现者不得以本页类型名为理由先写shim或第二owner。

## 2. 必要背景与系统边界

### 2.1 架构调用方向

```text
App adapter
→ future ProductFunction public facade（WO-013）
→ ACT-010 replay/retry application service
→ owner-bound ProductFunctionRecoveryReadPort（ITEM-04 + WO-008/009 terminal projection）
├─ replay → closed local terminal/reconciliation projection → return/throw；all effects 0
└─ retry
   → pure source/eligibility/override compiler
   → exact Function/Contract/input/descriptor availability leases
   → ProductFunctionLinkedRetryPreparationPort（WO-007 composition over CTR-ITEM-04-008）
   → ITEM-04 creates linked Operation + Attempt prepared and owns CAS
   → WO-007 owners persist rebound input/freeze/model/preparation binding
   → new PreparedProductFunctionRunV1；Provider 0
```

Domain只做closed decode/preimage；Application只编排；Port只声明窄capability；ITEM-04/03/06/07等producer保留真实I/O和single-write owner。`reconciliation_required`只有read branch，不进入linked preparation。

### 2.2 当前设计/source pins

这些SHA是本轮只读审计输入，不是source acceptance。任一drift必须逐字段review，不能机械换hash。

| Source | 本任务消费事实 | SHA-256 |
|---|---|---|
| `AGENTS.md` | WO单入口、single writer、Host/reconcile、安全与验证规则 | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` |
| `docs/product/requirements.md` | S-04/05、F-02、A-13、REL-05、SEC-05 | `10f02f52022fcc9cd1ddfbc8532950ce65dcc7b50394a9fb4116d2657769145a` |
| `docs/product/architecture.md` | Operation/Attempt、local replay、unknown/reconcile；存在new-Attempt冲突 | `16beac999ab9b63c652f29f72232fd04cb4c319ea1aa5ef8a8a99543459e2280` |
| ITEM-05 `README.md` / `plan.md` | WO010状态；ACT010/FX007/VAL003 candidate | `99e85484f0290c20f04d78d6633f6f92a2b2695bc6be7abef7da8cce156daa63` / `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| ITEM-05 `contract.md` / `behavior.md` | CTR05-006、P0/P1 split、BEH005/006/008/009 | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` / `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| WO-ITEM-05-007/008/009 | preparation binding、run terminal、validation receipt conditional targets | `f4c099a4eab99007322b67455a18d03782d989b39f2a370e33cb02aad9515aea` / `71cb05328eb728566be048ea47a6cd01e6d78367ccca4a66e744b8bea5c3ebb0` / `b3a18622c36e58e30ed353e689dc36f83808e8042606c8a5fa7f771f752bf6e5` |
| ITEM-04 `contract.md` / `behavior.md` | CTR04-007/008、BEH04-005/008 candidate | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` / `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` |
| WO-ITEM-04-003/004/009 | Domain/aggregate/link/recovery source gaps | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` |
| `kernel/identity.ts` / `session/domain/operation-ref.ts` | shared ExactRef type / accepted Operation ref validator | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` / `bb17eb740e9e57fc7a24ad5c5df3ac021378c42d33ab1aca28c38b65a0b4f54d` |

`WO-ITEM-05-007` pin取自当前文件；关闭blocker时必须重新计算，而不是继承其正文中的旧consumer摘要。

### 2.3 当前真实 source truth

当前存在的相关产品source只有shared kernel、Session core/application与accepted operation-ref validator。以下全部不存在：

```text
packages/sdk/src/function/**
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/recovery-classifier.ts
packages/sdk/src/session/application/recovery-status.ts
packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json
packages/sdk/test/item-05/replay-retry.test.ts
```

因此当前没有actual source pin。Memory fake、相邻WO的conditional declaration与current public type都不能被当成可import source。

### 2.4 唯一 owner与producer/consumer矩阵

| Fact / capability | 唯一owner | ACT-010关系 |
|---|---|---|
| Operation/Attempt state、revision、terminal/reconcile、retryOf、CAS/idempotency | ITEM-04 CTR-002/008 | 只消费closed read/link outcome；不拿repository |
| local recovery classification/status | ITEM-04 CTR-007 | 只读terminal-local/reconcile truth；不执行恢复 |
| Product Function preparation binding/input resource/model resolution | WO-007 +其ITEM-03/04/06 owners | linked retry只经窄Port请求复制/重绑；不读body或重写binding |
| run/result/dispatch/failure evidence | WO-008 + ITEM-03/04 | 只消费durable terminal projection与retry disposition |
| schema/semantic validation receipt/result digest | WO-009 | completed replay消费原typed terminal binding；不重验callback |
| Function/Contract revision与retry policy | WO-006 + ITEM-06 freeze owner | exact use lease；不latest resolve |
| builder/validator availability | WO-005/003 + ITEM-06 attachment owner | link前stack-held exact lease；callback calls0 |
| P0 override decode/effective patch/preimage | ACT-010 | 本任务唯一pure owner |
| normal Model resolution | ITEM-03 | linked preparation调用；P0没有fallback/candidate path |
| public facade/command | WO-013/012 | 只消费本页accepted API；不得建立第二service/key ledger |
| P1 fallback extension | WO-014 / CTR05-009 | 不在本WO import、route、fixture或surface |

## 3. 架构位置与调用链

### 3.1 Replay fixed call chain

```text
replay({schemaVersion:1, operationRef})
→ compileReplayProductFunctionInputV1                 [ACT-010 pure]
→ recoveryRead.inspect(operationRef)                  [owner-bound local read]
├─ not_found / wrong_kind / nonterminal              → stable local error
├─ reconciliation_required                           → RECONCILIATION_REQUIRED
├─ terminal failed|cancelled                         → original durable ProductFunction error
└─ terminal completed
   → validate terminal/result/validation cross-links
   → return original frozen ProductFunctionResultV1<TOutput>

builder=validator=provider=effect=modelResolution=attachment=resourceBodyRead=mutation=0
```

`inspect`必须按Runtime-derived owner执行；missing与foreign owner同形。ACT-010不先调用RecoveryStatus再调用Operation query制造torn view。source Port一次返回同一consistent terminal projection及state digest。

### 3.2 Retry fixed call chain

```text
retry(closed V1 input)
→ compile wrapper/ref/new id/key/override own keys        [pure]
→ recoveryRead.inspect(source Operation)                 [read only]
→ validate same ProductFunction kind + failed/cancelled
→ reject reconciliation/unknown/ineligible evidence
→ validate exact Function/preparation binding/revision
→ authorize and compile P0 override patch
→ acquire exact Function/Contract/input/descriptor availability leases
→ compute retry source/override/command fingerprints
→ linkedRetry.prepareLinked                              [WO-007 narrow Port]
   → ITEM-04 CTR04-008 reserve new linked Operation CAS
   → bind new Attempt prepared, input, freezes, resolution, preparation facts
   → same-key inspect/resume after each response loss
→ validate new prepared projection + source link + digests
→ return PreparedProductFunctionRunV1<TOutput>

old Operation writes=0; old Attempt writes=0; Provider/builder/validator/effect calls=0
```

任何step返回unknown时，不更换key或newOperationId重试。只允许同一显式call/same key通过owner Port inspect原command truth；无法证明commit/absence时返回`RECONCILIATION_REQUIRED`，不盲建第二child。

### 3.3 Conditional module与唯一write allowlist

只有BLOCK-01及全部design blockers被shared owners接受后，执行allowlist才恰好为：

| Conditional path | 唯一职责 | 永久不得包含 |
|---|---|---|
| `packages/sdk/src/function/domain/function-replay-retry.ts` | V1 inputs/overrides/source/outcome validators、canonical preimages与safe issues | I/O、callback、registry、Operation state、repository |
| `packages/sdk/src/function/ports/replay-retry.ts` | recovery read、availability与linked preparation type-only Ports | implementation、Store/Host/Provider、generic invoke |
| `packages/sdk/src/function/application/replay-retry-function.ts` | fixed control/error order、lease lifetime、Port result validation | Map/mutex/cache、raw repository、second state machine |
| `packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json` | FX-ITEM-05-007 closed literal state/fault/case/mutant data |正文、secret、raw key/owner、callback、absolute path |
| `packages/sdk/test/item-05/replay-retry.test.ts` | recording Ports、independent byte/state oracle、72 cases/32 mutants | fake Host guarantee、second production implementation |

当前`incomplete / blocked`时产品write allowlist为空；本WO Markdown是本轮唯一允许修改的文件。README行已经是`incomplete / blocked`，无需status-only改写。

### 3.4 Conditional owner-bound recovery read Port

```ts
export type ProductFunctionRecoveryReadOutcomeV1<TOutput> =
  | Readonly<{ outcome: "not_found" }>
  | Readonly<{
      outcome: "nonterminal";
      operationRef: ExactRef<"operation">;
      state: "prepared" | "running";
      stateRevision: number;
      stateDigest: `sha256:${string}`;
    }>
  | Readonly<{
      outcome: "reconciliation_required";
      operationRef: ExactRef<"operation">;
      stateRevision: number;
      reconciliationDigest: `sha256:${string}`;
      stateDigest: `sha256:${string}`;
    }>
  | Readonly<{
      outcome: "terminal";
      terminal: ProductFunctionTerminalBindingV1<TOutput>;
      stateDigest: `sha256:${string}`;
    }>;

export interface ProductFunctionRecoveryReadPort {
  inspect<TOutput>(input: Readonly<{
    operationRef: ExactRef<"operation">;
  }>): Promise<ProductFunctionRecoveryReadOutcomeV1<TOutput>>;
}
```

Port由Runtime composition注入并owner-bound；public caller不能传OwnerScope/session/kind。foreign owner、missing或非Product Function kind都返回`not_found`。Port返回fresh/deep-frozen closed data；malformed shape、digest/cross-link drift由ACT-010映射`CONTRACT_MISMATCH`或reconciliation，不用cast继续。

### 3.5 Conditional terminal binding

```ts
export type ProductFunctionTerminalBindingV1<TOutput> =
  | Readonly<{
      schemaVersion: 1;
      state: "completed";
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      functionRef: ExactRef<"product-function">;
      inputContractRef: ExactRef<"contract">;
      outputContractRef: ExactRef<"contract">;
      preparedFingerprint: `sha256:${string}`;
      dispatchContextDigest: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      result: ProductFunctionResultV1<TOutput>;
      resultDigest: `sha256:${string}`;
      terminalReceiptDigest: `sha256:${string}`;
      stateRevision: number;
    }>
  | Readonly<{
      schemaVersion: 1;
      state: "failed" | "cancelled";
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      functionRef: ExactRef<"product-function">;
      preparedFingerprint: `sha256:${string}`;
      dispatchCertainty: "not_dispatched" | "known_dispatched";
      retryDisposition: "never" | "new_operation" | "after_reattach";
      publicError: ProductFunctionTerminalErrorV1;
      failureFingerprint: `sha256:${string}`;
      evidenceDigest: `sha256:${string}`;
      terminalReceiptDigest: `sha256:${string}`;
      stateRevision: number;
    }>;
```

failed/cancelled binding不得表达`unknown`；unknown必须在Operation state层成为`reconciliation_required`。`dispatchCertainty`、`retryDisposition`和error都是terminal receipt owner产生并进入digest，ACT-010不按error string推断。completed binding的`result`就是首次terminal commit的closed immutable projection；replay不得read body、重跑schema/semantic或重新组装latest refs。

### 3.6 Conditional linked preparation Port

```ts
export interface ProductFunctionLinkedRetryRequestV1 {
  readonly schemaVersion: 1;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceStateRevision: number;
  readonly sourceTerminalReceiptDigest: `sha256:${string}`;
  readonly sourceFailureFingerprint: `sha256:${string}`;
  readonly newOperationId: string;
  readonly idempotencyKey: string;
  readonly overridePatch: ProductFunctionRetryOverridePatchV1;
  readonly overridePatchDigest: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly availability: ProductFunctionRetryAvailabilityV1;
}

export type ProductFunctionLinkedRetryOutcomeV1<TOutput> =
  | Readonly<{
      outcome: "prepared" | "replayed";
      prepared: PreparedProductFunctionRunV1<TOutput>;
      linkReceipt: ProductFunctionRetryLinkReceiptV1;
    }>
  | Readonly<{
      outcome: "reconciliation_required";
      sourceOperationRef: ExactRef<"operation">;
      newOperationRef?: ExactRef<"operation">;
      causeRef?: string;
    }>;

export interface ProductFunctionLinkedRetryPreparationPort {
  prepareLinked<TOutput>(
    input: ProductFunctionLinkedRetryRequestV1,
  ): Promise<ProductFunctionLinkedRetryOutcomeV1<TOutput>>;
}
```

Port实现归WO-007 preparation application composition，内部只经ITEM-04 CTR04-008创建Operation/Attempt；ACT-010不实现transaction。它必须有closed stage `link_reserved → input_rebound → function_contracts_frozen → model_resolved → ready | failed | cancelled | reconciliation_required`。每个stage有独立subkey/fingerprint与same-key inspect；new Operation在`ready`前不得被public run当成prepared。若owner选择单次atomic commit，也必须产生byte-equivalent external outcome与response-loss行为。

## 4. 技术逻辑

### 4.1 Conditional public V1 API

```ts
export interface ReplayProductFunctionInputV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
}

export interface RetryProductFunctionInputV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly idempotencyKey: string;
  readonly overrides?: ProductFunctionRetryOverridesV1;
}

export interface ProductFunctionRetryOverridesV1 {
  readonly timeouts?: ProductFunctionTimeoutsV1;
  readonly budget?: ProductFunctionBudgetV1;
  readonly modelSelection?: ProductFunctionModelSelectionV1;
}

export interface ProductFunctionRecoveryApi {
  replay<TOutput>(
    input: ReplayProductFunctionInputV1,
  ): Promise<ProductFunctionResultV1<TOutput>>;
  retry<TOutput>(
    input: RetryProductFunctionInputV1,
  ): Promise<PreparedProductFunctionRunV1<TOutput>>;
}
```

两种wrapper都必须是ordinary plain object，own enumerable data keys exact；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/coercion/explicit `undefined`。`schemaVersion` exact `1`。Operation ref只调用accepted `validateOperationRef`；`newOperationId`与`idempotencyKey`都为UTF-8 `1..256` bytes且exact匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，不trim/casefold/normalize/default。

`overrides` absent必须物理absent；present object可含的own keys仅`timeouts,budget,modelSelection`且至少一项。任何`fallback`、`fallbackConfirmation`、`candidate`、`provider`、`adapter`、`endpoint`、`owner`、`sessionRef`、`attemptRef`或unknown key都是`FUNCTION_INVALID`，后续calls/writes全0。

这会把current `replay(operationRef)`改为versioned wrapper，是BLOCK-03的显式public Contract修订；未接受前本页不能标ready。

### 4.2 Override authorization与effective patch

```ts
export type ProductFunctionRetryOverrideNameV1 =
  | "timeouts" | "budget" | "model_selection";

export interface ProductFunctionRetryOverridePatchV1 {
  readonly schemaVersion: 1;
  readonly timeouts:
    | Readonly<{ kind: "preserve" }>
    | Readonly<{ kind: "replace"; value: ProductFunctionTimeoutsV1 }>;
  readonly budget:
    | Readonly<{ kind: "preserve" }>
    | Readonly<{ kind: "replace"; value: ProductFunctionBudgetV1 }>;
  readonly modelSelection:
    | Readonly<{ kind: "preserve_exact_effective_model" }>
    | Readonly<{
        kind: "replace";
        value: ProductFunctionModelSelectionV1;
      }>;
  readonly authorizedNames: readonly ProductFunctionRetryOverrideNameV1[];
  readonly patchDigest: `sha256:${string}`;
}
```

Function definition里的`retryOverrides`必须先由WO-006 validator证明是closed、unique且按固定order `timeouts,budget,model_selection` canonicalized。ACT-010规则：

1. public structural decode在source read前完成；value compiler复用accepted Function domain validators，不复制timeouts/budget/model grammar。
2. 取得terminal source和exact frozen Function后，present public field必须有对应授权name；否则`RETRY_NOT_SAFE`，availability/link calls0。
3. absent `timeouts|budget`保留旧preparation frozen effective value，不回读latest Function default。
4. absent `modelSelection`保留旧Operation effective exact model revision；linked preparation为new Operation mint新的resolution receipt，但不得重新按旧purpose查询catalog或silent换model。
5. present `modelSelection`只有被授权才走ITEM-03 normal resolution；它仍不得使用fallback candidate/confirmation，不得消费CTR-ITEM-03-008。显式purpose在当前catalog不可执行就`MODEL_RESOLUTION_FAILED`，不会退回旧model。
6. patch与返回值fresh/deep-frozen；caller后续mutation不能改变preimage。

第4条是本页的最小安全target；若shared owner选择“absent purpose也重新解析”，必须先作为breaking行为修订并重新审查P0 fallback边界，不能由实现者决定。

### 4.3 Pure compile与first-await顺序

#### Replay

1. closed-copy wrapper；验证version/ref；计算request fingerprint。
2. 仅调用`recoveryRead.inspect`一次。
3. validate outcome closed shape、ref/revision/state digest；source malformed时所有其他calls0。
4. 按第4.4节投影local result/error。

#### Retry

1. closed-copy wrapper/version/ref/new ID/key/override outer shape；拒绝P1/unknown字段。
2. pure compile每个present override value；尚不做Function policy authorization。
3. 调`recoveryRead.inspect`一次并validate source。
4. 按第4.5节验证state/dispatch/retry disposition。
5. 从terminal/preparation exact binding取得Function policy，authorization并生成patch/preimages。
6. 调availability Port一次；validate exact lease/source/patch cross-links。
7. 调linked preparation Port一次；validateoutcome、source link/new refs/binding/digests。
8. 在`finally`释放process-local lease references；release不是durable rollback，也不改变prepared child。

任何await后先validate source outcome，再观察既有reconciliation/terminal truth，最后才处理later cancellation/error。unknown source/commit优先于timeout/cancel；Promise settlement不是CAS线性化点。

### 4.4 Replay state projection

| `inspect` outcome | public结果 | forbidden calls |
|---|---|---|
| `terminal/completed`且binding exact | return same frozen `ProductFunctionResultV1<TOutput>` | builder/validator/provider/effect/model/attachment/resource-body/mutation全0 |
| `terminal/failed|cancelled`且binding exact | throw rehydrated original `ProductFunctionTerminalErrorV1` | 同上 |
| `reconciliation_required` | throw `RECONCILIATION_REQUIRED` + operationRef | status mutation/reconcile/Host/provider全0 |
| `nonterminal prepared|running` | throw `OPERATION_NOT_TERMINAL` + operationRef | downstream全0 |
| `not_found` | throw same-shape `OPERATION_NOT_TERMINAL`；不暴露existence/owner/kind | downstream全0 |
| malformed/cross-link/digest contradiction | throw `CONTRACT_MISMATCH`；若source不能证明local read consistency则`RECONCILIATION_REQUIRED` | downstream全0 |

completed result validator逐字段重算existing WO-008 result digest、exact function/contracts/model/operation/attempt/usage/validation links，绝不重新计算typed value。failed/cancelled error validator只允许accepted terminal code/retry/recovery/refs/causeRef；不从error message重建。

### 4.5 Retry eligibility与stable order

固定 eligibility：

| Source truth | retry结果 |
|---|---|
| missing/foreign/wrong kind、prepared/running | `OPERATION_NOT_TERMINAL`；writes0 |
| completed | `RETRY_NOT_SAFE`；writes0 |
| reconciliation_required或任何Attempt/external outcome unknown | `RECONCILIATION_REQUIRED`；writes0 |
| failed/cancelled + disposition `never` | `RETRY_NOT_SAFE`；writes0 |
| failed/cancelled + `new_operation` | 继续availability/patch/link |
| failed/cancelled + `after_reattach` | exact attachments available才继续，否则`ATTACHMENT_MISSING` |

`known_dispatched`本身不自动禁止retry；只有terminal owner能在拥有durable external/result evidence时签发`new_operation|after_reattach`。无receipt、stream中断无法判定或unknown不得签发。ACT-010不维护error-code allowlist来覆盖receipt disposition。

资格检查的唯一顺序：source shape/cross-link → Operation state → reconciliation/dispatch certainty → terminal receipt/failure digest → retry disposition → Function revision/preparation availability → override authorization/value → attachments → Contract/input resource → linked write。较晚错误不能覆盖较早source unknown。

### 4.6 Linked Operation state、CAS与idempotency

```text
old failed|cancelled terminal (immutable)
  --same source revision/receipt + new id/key command-->
new link_reserved
  → input_rebound
  → function_contracts_frozen
  → model_resolved
  → ready(prepared Operation + prepared Attempt)
  | failed | cancelled | reconciliation_required
```

- `retryOf` exact等于source Operation ref；new Operation/Attempt refs必须different，owner/session exact相同。old Operation/Attempt revision、result/evidence/event/usage增量写入恒0。
- same owner + source + key + command bytes：running join、ready/failed/reconcile replay原truth。same key differentnew ID/patch/source digest：`IDEMPOTENCY_CONFLICT`，已有child不变。
- differentkeys是不同显式retry intentions，可创建不同siblings；各自`retryOf`相同但ID/Attempt/key/facts独立。没有“latest child”指针或last-writer-wins。
- source terminal revision/receipt digest作为CAS preimage；terminal理论上immutable，任一drift视为corruption/reconciliation，不refresh latest ref。
- newOperationId collision到same exact command可replay；collision到其他source/command是`IDEMPOTENCY_CONFLICT`。不能自动mint替代ID。
- stage response loss只用same command/key inspect；known no-commit可重试该stage，unknown进入reconciliation。不得换key重复create。
- child在ready前不可run；ready后首次run才允许Provider dispatch。retry call无新dispatch fence。

### 4.7 Availability capability与lease lifetime

```ts
declare const productFunctionRetryAvailabilityBrand: unique symbol;

export interface ProductFunctionRetryAvailabilityV1 {
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceTerminalReceiptDigest: `sha256:${string}`;
  readonly functionRef: ExactRef<"product-function">;
  readonly functionUseDecisionDigest: `sha256:${string}`;
  readonly inputContractUseDecisionDigest: `sha256:${string}`;
  readonly outputContractUseDecisionDigest: `sha256:${string}`;
  readonly inputResourceReceiptDigest: `sha256:${string}`;
  readonly builderAttachmentLeaseDigest: `sha256:${string}`;
  readonly validatorAttachmentLeaseDigest?: `sha256:${string}`;
  readonly availabilityDigest: `sha256:${string}`;
  readonly [productFunctionRetryAvailabilityBrand]: true;
}

export interface ProductFunctionRetryAvailabilityPort {
  acquire(input: Readonly<{
    terminal: Extract<ProductFunctionTerminalBindingV1<unknown>, {
      state: "failed" | "cancelled";
    }>;
    overridePatch: ProductFunctionRetryOverridePatchV1;
  }>): Promise<ProductFunctionRetryAvailabilityV1>;
}
```

所有digest template literal都必须是合法TypeScript `` `sha256:${string}` ``；本页snippet gate会拒绝任何拼写漂移。Capability包含opaque process-local leases，不能serialize/clone/persist/log/public export；列出的字段只是safe validation projection。

Acquire顺序exact：Function exact revision/frozen preparation → input/output Contract exact revisions → prepared input resource published/integrity metadata → builder descriptor lease → optional output validator descriptor lease。Input semantic validator必须absent。Missing Function revision=`FUNCTION_REVISION_UNAVAILABLE`；attachment missing/mismatch=`ATTACHMENT_MISSING`；Contract/input resource contradiction=`RETRY_NOT_SAFE`或source-corrupt reconciliation，按第5.5节。Callback invocation全0。

Detach先linearize则acquire失败且child0；lease先linearize则detach不撤销当前link commit，但future run仍需重新resolve。process restart使capability失效；same-key retry重新acquire并通过Port inspect已有stage，绝不把lease写进stage。

### 4.8 禁止替代实现

- 禁止调用old `run`、`prepare` direct method来伪装retry而丢失`retryOf`或CAS；只能调用accepted linked preparation Port。
- 禁止在old Operation上`beginAttempt`、修改state、附加retry metadata或把failed改prepared。
- 禁止在replay时读取Provider/Host status、重跑schema/semantic、重新attach callback、读取ResultResource body或从latest Function重建result。
- 禁止将`reconciliation_required`当failed/cancelled，或用explicit retry调用作为“用户授权重发unknown”。
- 禁止导入CTR-ITEM-03-008、fallback extension、candidate catalog、Provider adapter或raw Model resolution repository。
- 禁止`JSON.stringify`/object insertion order/locale comparator做preimage；禁止raw key/owner/body/error message入digest。
- 禁止process Map/WeakMap、mutex、latest cache、child index、second command ledger、direct Store/Operation repository。
- 禁止shallow freeze/cast/generic `Record<string, unknown>`替代closed validators。

## 5. Contract

### CTR-ITEM-05-006

**Surface：** `ProductFunctionRecoveryApi.replay/retry`、pure V1 compilers、`ProductFunctionRecoveryReadPort`、`ProductFunctionRetryAvailabilityPort`与`ProductFunctionLinkedRetryPreparationPort`；ACT-010只实现application orchestration和pure preimages。

**输入 / 输出：** replay收versioned exact Operation ref并只返回original completed typed result或original local terminal/reconcile error；retry收failed/cancelled exact Operation、new ID/key与authorized P0 overrides，返回different linked `PreparedProductFunctionRunV1`。owner/session/Attempt/function/evidence都从Runtime-bound durable source派生，public不能覆盖。

**稳定错误：** `FUNCTION_INVALID`、`OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`FUNCTION_REVISION_UNAVAILABLE`、`ATTACHMENT_MISSING`、`MODEL_RESOLUTION_FAILED`、`FUNCTION_CANCELLED`、`FUNCTION_TIMEOUT`、`IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH`、`RECONCILIATION_REQUIRED`；第5.5节固定mapping/precedence。

**Mock / 消费方：** recording recovery/availability/link Ports；App recovery、ITEM-30、WO-011 harness、WO-012 command、WO-013 facade。Mock只证明call order/state/preimage/error parity，不证明Host durability、cross-store atomicity或external dispatch certainty。

**版本：** replay/retry/input/patch/source/link/fixture schema `1`。改变terminal eligibility、override preserve语义、new Operation linkage、preimage、unknown policy或P0/P1 split是breaking + security review。

### CTR-ITEM-04-007

**Surface：** owner-bound read-only recovery observation or byte-equivalent Operation terminal projection；ACT-010只消费`terminal_local|reconciliation_required`事实，不消费App status DTO。

**输入 / 输出：** exact Operation ref → one consistent local outcome/state digest；missing/foreign同形；no public evidence/owner injection。

**稳定错误：** source owner保留`RECOVERY_EVIDENCE_CORRUPT`、`RECOVERY_CAPABILITY_MISSING`；ACT-010只按closed outcome映射`CONTRACT_MISMATCH|RECONCILIATION_REQUIRED`。

**Mock / 消费方：** deterministic read-only scenario Port；Runtime/App status和ACT-010。Mock不执行resume/retry/reconcile。

**版本：** decision/status schema `1`；ACT-010需要的terminal projection必须与same consistent window绑定。

### CTR-ITEM-04-008

**Surface：** public/application linked-retry command由ITEM-04 Operation owner实现；ACT-010通过WO-007 composite Port消费，不拥有repository或aggregate。

**输入 / 输出：** exact failed/cancelled source revision/terminal receipt + new ID/key + allowed override digest → new prepared Operation with exact `retryOf`；old unchanged；same command replay original child。

**稳定错误：** `OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`及source-safe storage errors；Product Function层按第5.5节投影。

**Mock / 消费方：** operation aggregate fixture、Product Function/App recovery；fixture显式schedule CAS/response loss，不用Memory success证明durability。

**版本：** linkage/command/stage preimage schema `1`；source terminal binding、new Operation而非Attempt、same owner/session与old immutable都是breaking invariants。

### 5.1 Canonical bytes与preimages

`UTF8`无BOM；`U32(n)`为4-byte unsigned big-endian；`FRAME(x)=U32(byteLength(x))||x`；`EMPTY`为zero bytes；`OPTIONAL(x)` absent=`0x00`，present=`0x01||FRAME(x)`。ExactRef、安全整数、ProductFunction value canonical bytes与SHA只复用accepted kernel/domain helpers；string不trim/normalize。raw owner/key/body/callback/Clock/error text不参与。

```text
replayRequestFingerprint = SHA256(
  UTF8("prologue-product-function-replay-request-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
)

retryKeyDigest = SHA256(
  UTF8("prologue-product-function-retry-key-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(idempotencyKey))
)

overridePatchCanonicalBytes =
  UTF8("prologue-product-function-retry-overrides-v1\0")
  || FRAME(UTF8("1"))
  || FRAME(timeouts.kind === "preserve"
       ? UTF8("preserve") : productFunctionTimeoutsCanonicalBytes(timeouts.value))
  || FRAME(budget.kind === "preserve"
       ? UTF8("preserve") : productFunctionBudgetCanonicalBytes(budget.value))
  || FRAME(modelSelection.kind === "preserve_exact_effective_model"
       ? UTF8("preserve_exact_effective_model")
       : productFunctionModelSelectionCanonicalBytes(modelSelection.value))
  || FRAME(UTF8(base10(authorizedNames.length)))
  || FRAME(UTF8(authorizedName[0])) || ...

overridePatchDigest = SHA256(
  UTF8("prologue-product-function-retry-override-patch-v1\0")
  || FRAME(overridePatchCanonicalBytes)
)

retrySourceDigest = SHA256(
  UTF8("prologue-product-function-retry-source-v1\0")
  || FRAME(canonicalExactRefBytes(sourceOperationRef,"operation"))
  || FRAME(canonicalSafeIntegerDecimalBytes(sourceStateRevision))
  || FRAME(UTF8(sourceTerminalReceiptDigest))
  || FRAME(UTF8(sourceFailureFingerprint))
  || FRAME(UTF8(evidenceDigest))
  || FRAME(UTF8(dispatchCertainty))
  || FRAME(UTF8(retryDisposition))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
)

retryCommandFingerprint = SHA256(
  UTF8("prologue-product-function-retry-command-v1\0")
  || FRAME(UTF8(retrySourceDigest))
  || FRAME(UTF8(newOperationId))
  || FRAME(UTF8(retryKeyDigest))
  || FRAME(UTF8(overridePatchDigest))
  || FRAME(UTF8(availabilityDigest))
)
```

`authorizedNames`固定order且只写实际被Function允许的完整policy set，不是只写present patch fields。这样Function retry policy变化会改变command preimage；same raw key不能在policy漂移后静默join。

```text
retryLinkReceiptDigest = SHA256(
  UTF8("prologue-product-function-retry-link-receipt-v1\0")
  || FRAME(UTF8(retryCommandFingerprint))
  || FRAME(canonicalExactRefBytes(sourceOperationRef,"operation"))
  || FRAME(canonicalExactRefBytes(newOperationRef,"operation"))
  || FRAME(canonicalExactRefBytes(newAttemptRef,"attempt"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(preparationBindingDigest))
  || FRAME(UTF8(modelResolutionReceiptDigest))
)
```

Receipt validator还必须证明`newOperationRef != sourceOperationRef`、new Attempt不属于old Operation、`retryOf` exact、sameowner/session、new state=`prepared`与Provider dispatch fence absent。任一一位变化必须改变digest或fail closed。

### 5.2 Retry link receipt

```ts
export interface ProductFunctionRetryLinkReceiptV1 {
  readonly schemaVersion: 1;
  readonly sourceOperationRef: ExactRef<"operation">;
  readonly sourceTerminalReceiptDigest: `sha256:${string}`;
  readonly newOperationRef: ExactRef<"operation">;
  readonly newAttemptRef: ExactRef<"attempt">;
  readonly sessionRef: ExactRef<"session">;
  readonly functionRef: ExactRef<"product-function">;
  readonly retryOf: ExactRef<"operation">;
  readonly overridePatchDigest: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly preparationBindingDigest: `sha256:${string}`;
  readonly modelResolutionReceiptDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}
```

Receipt无raw key、owner、input、model prompt、attachment lease或resource body。`retryOf`不是stable ID；它是source terminal exact ref revision。返回data fresh/deep-frozen。

### 5.3 P0 override闭集与P1隔离

- P0 direct API、schema-v1 command、fixture和implementation import graph都不得出现`ModelFallbackConfirmationReceipt`、`retryWithFallback`、`fallbackConfirmation`或CTR-ITEM-03-008 symbol。
- `modelSelection` replacement仍只接受ProductFunctionDefinition已有的`exact|purpose`closed union。它不是fallback chain，不接受candidate list、trigger、silent default或confirmation。
- Function未授权字段时，即便replacement与旧值byte-equal也拒绝；授权是capability，不以“没有实际变化”绕过。
- authorized replacement与old value byte-equal仍进入present patch preimage；same key从absent改present必须conflict。
- values越界/unknown keys=`FUNCTION_INVALID`；well-formed但policy未授权=`RETRY_NOT_SAFE`。两者都在availability/link前失败。

### 5.4 Public terminal error snapshot

```ts
export interface ProductFunctionTerminalErrorV1 {
  readonly code: ProductFunctionRunTerminalCodeV1 |
    "VALIDATOR_RESULT_INVALID";
  readonly retry: "never" | "new_operation" | "after_reattach";
  readonly recovery:
    | "fix_input" | "retry_as_new" | "reattach" | "reconcile"
    | "contract_review";
  readonly operationRef: ExactRef<"operation">;
  readonly functionRef?: ExactRef<"product-function">;
  readonly contractRef?: ExactRef<"contract">;
  readonly causeRef?: string;
  readonly issueRefs?: readonly Readonly<{ code: string; path: string }>[];
  readonly errorDigest: `sha256:${string}`;
}
```

Source validator固定own-key presence并重算error digest；optional absent必须物理absent。Replay用accepted error factory生成`message===code`的public error；不保留source Error prototype/stack/cause。ACT-010不改变original retry/recovery guidance，但是否准许retry仍只看terminal `retryDisposition`。

### 5.5 Stable error mapping与first-failure precedence

| Condition | Public code | retry / recovery | writes / effects |
|---|---|---|---|
| wrapper/version/ref/id/key/override shape or value invalid | `FUNCTION_INVALID` + one safe issue | never / fix_input | all 0 |
| missing/foreign/wrong kind/prepared/running | `OPERATION_NOT_TERMINAL` | never / refresh_ref | all 0 |
| completed retry或terminal disposition never | `RETRY_NOT_SAFE` | never / contract_review或fix_input按receipt | all 0 |
| source reconciliation/Attempt unknown/dispatch uncertainty | `RECONCILIATION_REQUIRED` | never / reconcile | all 0 |
| exact Function revision/frozen binding unavailable | `FUNCTION_REVISION_UNAVAILABLE` | never / refresh_ref | child 0 |
| required descriptor unavailable/mismatch | `ATTACHMENT_MISSING` | after_reattach / reattach | child 0 |
| override well-formed但not authorized | `RETRY_NOT_SAFE` | never / fix_input | child 0 |
| same key changed command或ID collision | `IDEMPOTENCY_CONFLICT` | never / contract_review | existing child unchanged |
| normal explicit model resolution deny | `MODEL_RESOLUTION_FAILED` | new_operation / retry_as_new | new child按owner failed truth；Provider0 |
| linked preparation lifecycle cancel/deadline | `FUNCTION_CANCELLED|FUNCTION_TIMEOUT` | new_operation / retry_as_new | owner terminal truth；Provider0 |
| malformed source/receipt/cross-link | `CONTRACT_MISMATCH` | never / contract_review | no guessed repair |
| link/prepare commit outcome unknown | `RECONCILIATION_REQUIRED` | never / reconcile | no duplicate child |

`refresh_ref`需要加入当前Contract recovery union或由shared owner选择现有byte-equivalent值；current union已含`refresh_ref`。Error precedence exact：public shape → scoped read outcome → source closed validation → state/reconcile → terminal receipt/digests → disposition → Function/preparation → override authorization → attachments → Contract/input → linked CAS/outcome。Source unknown总是高于later cancel/timeout/business error。

### 5.6 Error own keys与redaction

所有新建public error：`name/message` non-enumerable、`message===code`、`stack=undefined`、无`cause`；object/nested refs/issues fresh frozen。Enumerable own keys exact：

| Family | own enumerable keys |
|---|---|
| malformed input | `code,retry,recovery,issueRefs`；singleton `{code,path}` |
| operation-scoped local state | `code,retry,recovery,operationRef` |
| Function availability | `code,retry,recovery,operationRef,functionRef` |
| attachment | `code,retry,recovery,operationRef,functionRef`；descriptor identity不公开 |
| source/linked reconcile | `code,retry,recovery,operationRef,causeRef`；cause absent则物理absent |

Input issue code闭集：`FUNCTION_RECOVERY_INPUT_INVALID`、`FUNCTION_RECOVERY_SCHEMA_VERSION_INVALID`、`FUNCTION_RECOVERY_OPERATION_REF_INVALID`、`FUNCTION_RETRY_OPERATION_ID_INVALID`、`FUNCTION_RETRY_IDEMPOTENCY_KEY_INVALID`、`FUNCTION_RETRY_OVERRIDES_INVALID`。path precedence outer → `/schemaVersion` → `/operationRef` → `/newOperationId` → `/idempotencyKey` → `/overrides`及fixed nested field order；extra key按UTF-16 code-unit最小并RFC6901 escape。Issue/path≤256 UTF-8 bytes，无field value。

Error/Event/log/fixture不得含owner namespace、raw key/new ID、input/output/prompt/provider frame、schema fragment、Function definition、model policy、descriptor key/version/fingerprint、lease/runtime ID、stack、credential/header/endpoint/path。Exact public refs、bounded code/path/count/digest与Host-minted safe causeRef可用。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

### 6.1 正常/失败call-count invariant

| Branch | recovery read | availability | linked prepare | builder | validator | Provider | Effect | old writes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| completed/failed/cancelled/reconcile replay | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| invalid/nonterminal/ineligible retry | 0或1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| eligible retry, availability deny | 1 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| eligible retry success/replay | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |
| linked preparation known failure/unknown | 1 | 1 | 1 | 0 | 0 | 0 | 0 | 0 |

Attachment registry“availability”只解析lease，不调用callback。Normal Model resolution可由linked preparation执行，但Provider network/ModelCall count仍0；fixture单独记录`modelResolution`与`provider`。

### 6.2 Cancel、timeout与Promise drop

- Public replay/retry没有caller `AbortSignal`。调用前不调用即0 effect；调用后丢弃Promise不取消已accepted linked command。
- Runtime/Session lifecycle可在new child preparation阶段通过ITEM-04取消；source old Operation不变。cancel/deadline的linearization由linked owner CAS决定，ACT-010不使用JS timer。
- Replay是bounded local read；若source read pending且lifecycle shutdown导致outcome unknown，返回reconciliation/unavailable，不发外调。
- availability callback不存在；lease acquire/release超时由source owner stable code决定。ACT-010不以`Promise.race`、`Date.now`、`setTimeout`制造事实。
- late availability/link resolve在existing terminal/reconciliation后只能被观察并丢弃，不得创建第二public outcome或unhandled rejection。

### 6.3 Availability、delete与scope races

- Function preserve-delete vs availability：delete先赢且revision不可用→`FUNCTION_REVISION_UNAVAILABLE`、child0；exact use lease先赢→link可提交旧revision，future latest不参与。
- builder/validator detach：detach先赢→`ATTACHMENT_MISSING`；lease先赢→currentlink可完成，callback0；restart/future run仍需exact reattach。
- Contract/input Resource purge/delete先赢→retry deny或reconcile、child0；availability/use guard先赢→owner按existing guard完成copy/rebind，purge不能同时成功。
- public没有session/owner；Port返回same Session link。new receipt跨Session/owner、source/new ref相同或Attempt反向link错误一律`CONTRACT_MISMATCH`，不尝试修补。
- Model catalog变化只有present+authorized modelSelection可观察；absent patch保留source effective exact model，catalog query0。

### 6.4 Crash/response-loss/restart矩阵

| Crash point | Durable truth | same-key explicit retry/replay | increment after restart |
|---|---|---|---:|
| before recovery read | none | rerun local read | Provider/builder/validator 0 |
| recovery read response loss | source immutable | reread same Operation | all effects 0 |
| before link reserve | none | validate/acquire again then reserve | child at most1 |
| link reserve commit response loss | none或`link_reserved` | linked Port inspect same key；unknown→reconcile | no second child |
| after link before input rebound | linked child stage | resume local preparation | Provider0 |
| input rebound response loss | input receipt maybe | inspect/recover exact receipt；no body from caller | Provider0 |
| freeze stage response loss | bundle receipt maybe | owner inspect exact bundle | Provider0 |
| model resolution response loss | exact receipt maybe | ITEM-03 inspect same key；no fallback | Provider0 |
| ready binding commit response loss | ready maybe | inspect returnssame prepared projection | Provider0 |
| failed/cancelled child response loss | child terminal maybe | return same child truth；old unchanged | Provider0 |
| reconciliation child | uncertain stage | returnreconcile；no automatic local resume unless owner proves safe | Provider0 |
| caller Promise drop after reserve | stages may continue | later same key observestruth | Provider0 |

Replay completed terminal response loss只重复local read；typed result digest必须相同。任何restart路径不得调用builder/validator/Provider/Effect或old Operation mutation。

### 6.5 Concurrency与CAS

- 两个completed replay并发各自只读、byte-equivalent；无shared cache/mutex要求。
- replay与retry并发：replay始终看到old immutable terminal；retry只写new child，结果不互相遮蔽。
- same key/same command两个retry只有一个link worker；loser join/replaysame child。same key changed override/ID必须conflict。
- differentkeys可以建立different siblings；每个child有独立Operation/Attempt/preparation facts，source不持有mutable“current retry”。
- availability lease与Function/attachment mutation由各owner linearize；ACT-010不排序跨owner writes。Link transaction必须复验所有availability digests，否则TOCTOU fail closed。
- new child ready与lifecycle cancel只有ITEM-04 CAS winner；不能同时返回prepared和cancelled。CAS loser读取winner truth。

### 6.6 Security、privacy与Mock boundary

- Replay只返回原授权typed result；任何failure/reconcile路径都不返回value/body/resource bytes。Retry从不返回source input/result，只返回new prepared refs/digests。
- Availability capability、callback/lease/AbortSignal不可persist、clone、postMessage、log或public export；ACT-010不inspect function source。
- JS不接触credential、endpoint/header、Host token、native path或Provider response。No real key/network smoke属于本WO。
- Fixture只含synthetic refs、states、digests、call counts与schedule；canary只用于断言不泄漏，不复制真实App数据。
- Recording Ports证明application order/idempotency/error；不声称真实Host/Atomic transaction、cross-process durability、encrypted Resource或dispatch certainty。真实producer acceptance仍是execution前置。

### 6.7 当前allowlist / denylist

当前产品write allowlist为空。设计与前置accepted后唯一conditional allowlist是第3.3节五个path。

永久denylist：

- 其他ITEM-05 source/test/fixture、WO-001～009/011～015实现、shared public/testing exports、API report、examples或consumer migration。
- ITEM-03/04/06 source/tests/fixtures；缺symbol必须回唯一owner，不复制到Function目录。
- P1 fallback extension source/fixture/test、CTR-ITEM-03-008 imports或schema-v2 command。
- package/lock/tsconfig/generated/cache/node_modules、Rust/Tauri/Host/Provider/Store/repository。
- second Operation/Attempt/Event/Resource/result/recovery/attachment/freeze/model-resolution owner；Map/WeakMap/mutex/latest cache/ledger。
- raw network/fs/env/time/random、automatic retry/failover/reconcile、callback invocation/serialization、body/error stack logging。

## 7. 验收

### 7.1 `FX-ITEM-05-007` closed schema

```ts
interface ProductFunctionReplayRetryFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-007";
  readonly source: Readonly<{
    preparationFixtureId: "FX-ITEM-05-015";
    preparationFixtureSha256: `sha256:${string}`;
    runFixtureId: "FX-ITEM-05-005";
    runFixtureSha256: `sha256:${string}`;
    outputFixtureId: "FX-ITEM-05-006";
    outputFixtureSha256: `sha256:${string}`;
    operationContractSha256: `sha256:${string}`;
    recoveryContractSha256: `sha256:${string}`;
    attachmentContractSha256: `sha256:${string}`;
  }>;
  readonly seeds: readonly ProductFunctionRecoverySeedV1[];
  readonly cases: readonly ProductFunctionRecoveryCaseV1[];
  readonly mutants: readonly ProductFunctionRecoveryMutantV1[];
}

interface ProductFunctionRecoverySeedV1 {
  readonly seedId:
    | "completed-inline"
    | "completed-resource"
    | "failed-not-dispatched"
    | "failed-known-dispatched"
    | "cancelled-not-dispatched"
    | "cancelled-known-dispatched"
    | "reconciliation-required";
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly functionRef: ExactRef<"product-function">;
  readonly state: "completed" | "failed" | "cancelled" |
    "reconciliation_required";
  readonly stateRevision: number;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly terminalReceiptDigest: `sha256:${string}`;
  readonly resultDigest: `sha256:${string}` | null;
  readonly failureFingerprint: `sha256:${string}` | null;
  readonly evidenceDigest: `sha256:${string}`;
  readonly dispatchCertainty:
    | "not_dispatched" | "known_dispatched" | "unknown";
  readonly retryDisposition:
    | "never" | "new_operation" | "after_reattach";
  readonly stateDigest: `sha256:${string}`;
}

type ProductFunctionRecoveryScheduleStepV1 =
  | "start" | "inspect-source" | "validate-source"
  | "compile-overrides" | "acquire-availability"
  | "reserve-link" | "rebind-input" | "freeze-definitions"
  | "resolve-model" | "finalize-binding" | "lose-response"
  | "detach-builder" | "detach-validator" | "delete-function"
  | "cancel-child" | "crash" | "restart" | "return";

interface ProductFunctionRecoveryExpectedCallsV1 {
  readonly recoveryRead: number;
  readonly availability: number;
  readonly linkedPreparation: number;
  readonly modelResolution: number;
  readonly builder: 0;
  readonly validator: 0;
  readonly provider: 0;
  readonly effect: 0;
  readonly oldOperationWrites: 0;
  readonly newOperations: 0 | 1;
  readonly newAttempts: 0 | 1;
}

interface ProductFunctionRecoveryCaseV1 {
  readonly caseId: ProductFunctionRecoveryCaseIdV1;
  readonly group: "replay" | "retry" | "recovery" | "concurrency";
  readonly seedId: ProductFunctionRecoverySeedV1["seedId"];
  readonly action: "replay" | "retry";
  readonly inputMutation: ProductFunctionRecoveryCaseIdV1 | null;
  readonly overrideVariant:
    | "none" | "timeouts" | "budget" | "model_exact"
    | "model_purpose" | "all" | "fallback_extra" | "invalid";
  readonly schedule: readonly ProductFunctionRecoveryScheduleStepV1[];
  readonly expected: Readonly<{
    outcome: "result" | "prepared" | "error";
    code: ProductFunctionRecoveryObservedCodeV1 | null;
    sourceState: ProductFunctionRecoverySeedV1["state"];
    childState: "prepared" | "failed" | "cancelled" |
      "reconciliation_required" | null;
    calls: ProductFunctionRecoveryExpectedCallsV1;
    expectedDigest: `sha256:${string}`;
  }>;
}

interface ProductFunctionRecoveryMutantV1 {
  readonly mutantId: ProductFunctionRecoveryMutantIdV1;
  readonly mutation: ProductFunctionRecoveryMutantIdV1;
  readonly killedBy: readonly [
    ProductFunctionRecoveryCaseIdV1,
    ...ProductFunctionRecoveryCaseIdV1[],
  ];
  readonly mustNotCall: readonly (
    keyof ProductFunctionRecoveryExpectedCallsV1
  )[];
}
```

Top-level own keys exact `schemaVersion,fixtureId,source,seeds,cases,mutants`；source/seeds/cases/expected/calls/mutants逐字按上面声明。`source` SHA都是lowercase `sha256:<64 hex>`并在upstream accepted后从actual files离线取得。Seeds exact顺序是`completed-inline,completed-resource,failed-not-dispatched,failed-known-dispatched,cancelled-not-dispatched,cancelled-known-dispatched,reconciliation-required`。

Fixture不得含typed/body input/output、prompt/messages、provider frame、secret、credential、endpoint/header、owner namespace、raw idempotency key、callback/error message/stack、absolute path。`inputMutation`只允许`null`或自身caseId；schedule非空且所有steps来自closed union。所有counts integer `0..8`，五个fixed-zero字段必须literal 0。

### 7.2 Exact 72 case IDs

`ProductFunctionRecoveryCaseIdV1`唯一成员与fixture顺序：

```text
RPL-01-completed-inline
RPL-02-completed-resource
RPL-03-failed-terminal
RPL-04-cancelled-terminal
RPL-05-reconciliation-local
RPL-06-same-terminal-repeat
RPL-07-terminal-read-response-loss
RPL-08-invalid-wrapper
RPL-09-invalid-schema-version
RPL-10-invalid-operation-ref
RPL-11-operation-not-found
RPL-12-foreign-owner
RPL-13-wrong-operation-kind
RPL-14-prepared-not-terminal
RPL-15-running-not-terminal
RPL-16-terminal-binding-corrupt
RPL-17-result-digest-corrupt
RPL-18-redaction-canary

RET-01-failed-no-overrides
RET-02-cancelled-no-overrides
RET-03-timeouts-override
RET-04-budget-override
RET-05-model-exact-override
RET-06-model-purpose-override
RET-07-all-overrides
RET-08-same-key-prepared-replay
RET-09-same-key-response-loss
RET-10-invalid-wrapper
RET-11-invalid-schema-version
RET-12-invalid-operation-ref
RET-13-invalid-new-operation-id
RET-14-invalid-idempotency-key
RET-15-fallback-confirmation-extra
RET-16-fallback-candidate-extra
RET-17-completed-denied
RET-18-prepared-denied
RET-19-running-denied
RET-20-reconciliation-denied
RET-21-unknown-dispatch-denied
RET-22-retry-disposition-never
RET-23-override-not-allowed
RET-24-override-value-invalid
RET-25-function-revision-unavailable
RET-26-builder-missing
RET-27-validator-missing
RET-28-input-resource-unavailable
RET-29-source-revision-drift
RET-30-new-operation-id-collision

REC-01-source-read-response-loss
REC-02-crash-before-link-reserve
REC-03-link-reserve-response-loss
REC-04-crash-after-link-before-input
REC-05-input-rebind-response-loss
REC-06-freeze-response-loss
REC-07-model-resolution-response-loss
REC-08-ready-binding-response-loss
REC-09-child-known-failure
REC-10-child-unknown
REC-11-caller-promise-drop
REC-12-restart-same-key
REC-13-source-replay-after-child
REC-14-terminal-replay-after-restart

CON-01-two-completed-replays
CON-02-replay-vs-retry
CON-03-same-key-same-command
CON-04-same-key-different-overrides
CON-05-same-key-different-new-id
CON-06-different-keys-distinct-children
CON-07-detach-before-lease
CON-08-detach-after-lease
CON-09-function-delete-vs-link
CON-10-cross-session-malformed-link
```

分组count exact：replay 18、retry 30、recovery 14、concurrency 10。每case必须逐项断言ordered trace、所有call counts、old Operation writes0、source/child refs、`retryOf`、same owner/session、result/error physical keys与expected digest。

矩阵最低覆盖：

- RPL-01～07证明local terminal/reconcile与response loss都零外调；RPL-16/17不能fallback到latest或重算body。
- RPL-08～15证明public shape、existence/owner probing与nonterminal first failure；RPL-18扫描所有safe outputs。
- RET-01～09证明authorized patch、preserve语义、same-key replay与Provider0；RET-15/16静态/动态证明P0不消费fallback。
- RET-17～30证明state/disposition/unknown、field authorization、revision/attachment/input availability与ID collision均在正确边界失败。
- REC-01～14逐stage response loss/restart；source old truth永远可replay，child不duplicate，unknown不auto resume/request。
- CON-01～10使用显式winner schedule；same-key CAS、different siblings、lease/detach/delete/link不能both-success，cross-session link永不公开。

### 7.3 Exact 32 mutation targets

`ProductFunctionRecoveryMutantIdV1`唯一成员与fixture顺序：

```text
MUT-01-replay-calls-provider
MUT-02-replay-calls-builder
MUT-03-replay-calls-validator
MUT-04-replay-calls-effect
MUT-05-replay-uses-latest-result
MUT-06-retry-reopens-old-operation
MUT-07-retry-adds-old-attempt
MUT-08-retry-allows-reconciliation
MUT-09-retry-ignores-dispatch-unknown
MUT-10-retry-allows-completed
MUT-11-consume-fallback-confirmation
MUT-12-call-ctr-item-03-008
MUT-13-accept-extra-override
MUT-14-ignore-function-retry-overrides
MUT-15-drop-unsupported-override
MUT-16-use-latest-function
MUT-17-use-latest-contract
MUT-18-reuse-old-model-resolution-receipt
MUT-19-reresolve-absent-purpose
MUT-20-skip-attachment-lease
MUT-21-ignore-function-availability
MUT-22-ignore-input-resource-availability
MUT-23-trust-caller-owner-session
MUT-24-json-stringify-preimage
MUT-25-omit-source-terminal-digest
MUT-26-same-key-changed-command-joins
MUT-27-create-child-before-validation
MUT-28-sequential-link-without-recovery
MUT-29-auto-create-after-response-loss
MUT-30-last-writer-wins
MUT-31-rethrow-raw-source-error
MUT-32-shallow-freeze-result
```

每个mutant至少一个named `killedBy`，全部32个实际执行test-local semantic mutant或production strategy injection并被杀死；只检查ID存在、source regex或snapshot text不算kill。`mustNotCall`无duplicate且都指向closed call keys。

### 7.4 Independent oracle

1. Expected preimage/digest用test-local Node built-in `crypto`与独立`UTF8/U32/FRAME/OPTIONAL/ref/safe integer`实现生成literal；运行actual时不得import production hash/canonical helper产生expected。
2. Independent state oracle只读fixture source state、action、schedule与owner outcomes，按第4.4～4.6节计算expected outcome/calls/child state；不import production service/reducer。
3. Terminal result/error oracle逐own-key、field presence、deep-freeze、ref/digest关系比较；它不重跑Product Function schema/semantic validation。
4. Override oracle独立验证closed keys、authorization与preserve/replace bytes；absent vs present-byte-equal必须产生不同command fingerprint。
5. Recording Ports只记录method、safe refs/digests/counts；不记录body/raw key/owner/callback，不实现第二Host/Operation repository。
6. 每个seed对source revision、terminal/evidence/availability/override field order/optional presence/new ref任一bit mutation必须改变expected digest或产生closed deny。

### 7.5 Stable observed code闭集

```ts
type ProductFunctionRecoveryObservedCodeV1 =
  | "FUNCTION_INVALID"
  | "OPERATION_NOT_TERMINAL"
  | "RETRY_NOT_SAFE"
  | "FUNCTION_REVISION_UNAVAILABLE"
  | "ATTACHMENT_MISSING"
  | "MODEL_RESOLUTION_FAILED"
  | "FUNCTION_CANCELLED"
  | "FUNCTION_TIMEOUT"
  | "IDEMPOTENCY_CONFLICT"
  | "CONTRACT_MISMATCH"
  | "RECONCILIATION_REQUIRED"
  | ProductFunctionTerminalErrorV1["code"];
```

Fixture不得用arbitrary string code或同时把`outcome=result|prepared`与non-null code组合。Replay failed/cancelled的code必须等于seed terminal error；retry preflight/child failure按第5.5节。

### 7.6 Exact direct argv

全部`cwd=/Users/yijunwang/code/prologue`，environment exact `CI=1,NO_COLOR=1`，expected exit `[0]`，不使用package-manager wrapper。当前design incomplete时只解析argv/snippet并运行docs/scoped checks；第1条应抛`DESIGN_NOT_ACCEPTED`，后续产品gate不得执行。Blockers关闭、source accepted后维护者把`accepted=true`并填reviewed pins，八条才都必须exit0。

1. Design/source gate；timeout `60s`：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const accepted=false,pins={};const required=['packages/sdk/src/function/domain/prepared-function.ts','packages/sdk/src/function/domain/function-run.ts','packages/sdk/src/function/domain/result-validation.ts','packages/sdk/src/function/domain/function-replay-retry.ts','packages/sdk/src/function/ports/replay-retry.ts','packages/sdk/src/function/application/replay-retry-function.ts','packages/sdk/src/session/domain/operation.ts','packages/sdk/src/session/domain/attempt.ts','packages/sdk/src/session/application/operation-service.ts','packages/sdk/src/session/application/recovery-classifier.ts'];if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');for(const p of required){if(!existsSync(p))throw new Error('MISSING:'+p);const h=createHash('sha256').update(readFileSync(p)).digest('hex');if(pins[p]!==h)throw new Error('SHA_DRIFT:'+p)}"]
```

2. Toolchain gate；timeout `60s`：

```json
["node","--input-type=module","--eval","import{execFileSync}from'node:child_process';const eq=(a,b)=>{if(a.trim()!==b)throw new Error(a+' != '+b)};eq(process.version,'v24.14.0');eq(execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--version'],{encoding:'utf8'}),'Version 5.9.3');if(!execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','--version'],{encoding:'utf8'}).startsWith('vitest/4.1.10 '))throw new Error('VITEST_DRIFT')"]
```

3. Fixture closed/semantic gate；timeout `60s`：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json','utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),dig=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v),groups={replay:18,retry:30,recovery:14,concurrency:10},seedIds=['completed-inline','completed-resource','failed-not-dispatched','failed-known-dispatched','cancelled-not-dispatched','cancelled-known-dispatched','reconciliation-required'],calls=['recoveryRead','availability','linkedPreparation','modelResolution','builder','validator','provider','effect','oldOperationWrites','newOperations','newAttempts'];if(!keys(x,['schemaVersion','fixtureId','source','seeds','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-007'||x.seeds.map(v=>v.seedId).join(',')!==seedIds.join(',')||x.cases.length!==72||x.mutants.length!==32)throw new Error('ROOT');for(const[g,n]of Object.entries(groups))if(x.cases.filter(v=>v.group===g).length!==n)throw new Error('GROUP:'+g);const ids=new Set(x.cases.map(v=>v.caseId));if(ids.size!==72||new Set(x.mutants.map(v=>v.mutantId)).size!==32)throw new Error('IDS');for(const c of x.cases)if(!keys(c,['caseId','group','seedId','action','inputMutation','overrideVariant','schedule','expected'])||!keys(c.expected,['outcome','code','sourceState','childState','calls','expectedDigest'])||!keys(c.expected.calls,calls)||!dig(c.expected.expectedDigest)||c.expected.calls.builder!==0||c.expected.calls.validator!==0||c.expected.calls.provider!==0||c.expected.calls.effect!==0||c.expected.calls.oldOperationWrites!==0||!Object.values(c.expected.calls).every(v=>Number.isInteger(v)&&v>=0&&v<=8)||!(c.inputMutation===null||c.inputMutation===c.caseId)||!Array.isArray(c.schedule)||c.schedule.length<1)throw new Error('CASE:'+c.caseId);for(const m of x.mutants)if(!keys(m,['mutantId','mutation','killedBy','mustNotCall'])||m.mutation!==m.mutantId||!Array.isArray(m.killedBy)||m.killedBy.length<1||m.killedBy.some(v=>!ids.has(v))||m.mustNotCall.some(v=>!calls.includes(v))||new Set(m.mustNotCall).size!==m.mustNotCall.length)throw new Error('MUTANT:'+m.mutantId);const raw=JSON.stringify(x);if(/authorization|bearer|secret|credential|endpoint|header|prompt|responseBody|callback|stack|rawOwner|rawKey|\\/Users\\//i.test(raw))throw new Error('SENSITIVE')"]
```

4. Focused Vitest；timeout `240s`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/replay-retry.test.ts"]
```

5. Exact strict TypeScript ES2024；timeout `240s`：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/domain/function-replay-retry.ts","packages/sdk/src/function/ports/replay-retry.ts","packages/sdk/src/function/application/replay-retry-function.ts","packages/sdk/test/item-05/replay-retry.test.ts"]
```

6. Source allow/deny + P0 fallback isolation gate；timeout `60s`：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/function-replay-retry.ts','packages/sdk/src/function/ports/replay-retry.ts','packages/sdk/src/function/application/replay-retry-function.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n');for(const[x,r]of[['package wrapper',/corepack|pnpm|npm exec|npx/],['fallback',/retryWithFallback|fallbackConfirmation|ModelFallbackConfirmation|CTR-ITEM-03-008/],['network',/\\bfetch\\s*\\(|node:http|node:https/],['ambient time',/Date\\.now|performance\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|import\\s*\\(/],['process state',/\\b(?:Weak)?Map\\s*[<(]|mutex|latest/i],['repository',/OperationRepository|ResourceStore|AtomicStorePort|JournalStorePort|LeaseStorePort/],['unsafe cast',/\\bas any\\b|as unknown as/],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/]])if(r.test(s))throw new Error('FORBIDDEN:'+x);const a=readFileSync(fs[2],'utf8');for(const q of ['beginAttempt','retryAsNewOperation(','prepare(','run(','JSON.stringify'])if(a.includes(q))throw new Error('BYPASS:'+q)"]
```

7. Exact whitespace/allowlist file gate；timeout `60s`：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/function-replay-retry.ts','packages/sdk/src/function/ports/replay-retry.ts','packages/sdk/src/function/application/replay-retry-function.ts','packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json','packages/sdk/test/item-05/replay-retry.test.ts'];for(const p of fs){const s=readFileSync(p,'utf8');if(!s.endsWith('\\n')||s.includes('\\r')||/[ \\t]+$/m.test(s))throw new Error('WHITESPACE:'+p)}"]
```

8. Focused zero-drift gate；timeout `300s`：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';import{createHash}from'node:crypto';import{execFileSync}from'node:child_process';const fs=['packages/sdk/src/function/domain/function-replay-retry.ts','packages/sdk/src/function/ports/replay-retry.ts','packages/sdk/src/function/application/replay-retry-function.ts','packages/sdk/test/fixtures/item-05/function-crash-replay-v1.json','packages/sdk/test/item-05/replay-retry.test.ts'],h=()=>Object.fromEntries(fs.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')])),before=h();execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run','--no-cache','--pool=forks','--maxWorkers=1','packages/sdk/test/item-05/replay-retry.test.ts'],{stdio:'inherit',env:{...process.env,CI:'1',NO_COLOR:'1'}});const after=h();if(JSON.stringify(before)!==JSON.stringify(after))throw new Error('SOURCE_DRIFT')"]
```

### 7.7 Acceptance matrix

| 类别 | exact oracle |
|---|---|
| Happy | inline/resource completed replaybyte-equivalent；failed/cancelled local error；eligible retry new linked prepared Operation、Provider0 |
| Negative | public shape、state/disposition/unknown、override、revision/attachment/input/source link按第5.5节first failure |
| Boundary | ID/key 1/256 bytes、revision/digest、all override min/max、optional absence、7 seeds/72 cases/32 mutants exact |
| Idempotency | same key same command join/replay；changed conflict；response lossinspect；differentkeys distinct siblings |
| Concurrency | replay/retry、lease/detach、Function delete/link、same/different key与cross-session唯一winner |
| Crash | every linked preparation stage、read/link/result response loss、Promise drop/restart；no duplicate child/request |
| Security | all forbidden call counts0；body/key/owner/fallback/callback/stack/path canary零泄漏 |
| Mutation | 32 mutants全杀；literal preimages不由production helper产生；source regex只作额外gate |

## 8. 失败与恢复

### 8.1 Definition of Done（当前均不可勾选）

- [ ] `DOD-01` BLOCK-05-010-01～12全部关闭；Architecture、ITEM-04/05 Plan/Contract/Behavior、README与consumer WOs逐字段一致，本页设计状态才为`ready`。
- [ ] `DOD-02` WO-007/008/009及ITEM-03/04/06真实producer全部`ready / done`；第2.3/7.6节actual source pins填满并review，执行状态才为`ready`。
- [ ] `DOD-03` 产品diff恰好第3.3节五文件；denylist、其他Item、package/lock/config/generated/node_modules与额外结果目录零写。
- [ ] `DOD-04` public V1 wrapper、terminal binding、recovery/availability/link Ports、patch/link receipts和error shapes exact，source/test无cast、generic bag、deep import或second owner。
- [ ] `DOD-05` completed/failed/cancelled/reconcile replay都只读local truth；builder/validator/Provider/Effect/model/attachment/resource-body/mutation calls exact0。
- [ ] `DOD-06` retry只接受durably eligible failed/cancelled；old Operation/Attempt/evidence writes0；new Operation/Attempt different、sameowner/session、retryOf exact、Provider0。
- [ ] `DOD-07` P0 overrides只有timeouts/budget/modelSelection且Function policy逐字段授权；absent preserve语义exact；fallback/CTR03-008静态动态调用0。
- [ ] `DOD-08` Function/Contract/input/descriptor availability lease、TOCTOU guard与detach/delete/purge/link races有唯一winner；no latest。
- [ ] `DOD-09` same key join/replay、changed conflict、different siblings、source revision CAS与每stage response-loss/restart全部通过；unknown无duplicate child或request。
- [ ] `DOD-10` canonical preimages、receipt validators、stable error precedence/redaction与deep-freeze逐bit/field/absence oracle通过。
- [ ] `DOD-11` FX-007 exact 7 seeds/72 cases/32 mutants；独立byte/state/override oracle和sensitive canary全部通过，无skip/todo/only。
- [ ] `DOD-12` 第7.6节八条direct argv、`node scripts/check-docs.mjs`、argv JSON/snippet parse、scoped whitespace/diff全部exit0；focused zero-drift before=after。
- [ ] `DOD-13` WO-011/012/013 handoff与public API compatibility review完成；P1 WO-014 fallback slice仍独立且不成为P0前置。

### 8.2 Failure、不可回滚事实与rollback边界

- 当前`incomplete / blocked`时任何第3.3节产品/fixture/test写入都越界；本轮只改本WO。试验代码不能反向定义Contract。
- Replay在local read前失败无write；local terminal/result/reconciliation receipt不可由ACT-010删除、覆盖或补偿。
- Retry在link reserve前失败child0。link reserve、input resource、freeze bundle、resolution receipt、ready/failed/reconcile child一旦owner commit都不可由ACT-010 rollback。
- Commit response loss只inspect exact same key/command；不能换new ID/key、delete可能存在child或顺序补偿后重建。
- Unknown/reconciliation保持old truth与可能child facts；不调用Provider/Builder/validator/Effect，不释放可能仍需的owner use guard，不按wall-clock猜failed。
- New child known failure只追加其自己terminal；old source保持immutable。再次retry必须由App对一个exact terminal Operation提出另一个显式new key。
- 实现需要改变public/Port shape、owner、state、eligibility、override、preimage、error、recovery或allowlist时立即停止，先由shared owner修订；不得在ACT-010加compat shim。

### 8.3 Handoff content

完成实现时只报告：

1. 五个allowlist文件与actual SHA；
2. 八条direct argv、docs、scoped diff与zero-drift结果；
3. terminal/recovery/link/preparation/availability真实source owner与transaction test位置；
4. FX-007 SHA、7/72/32 counts与32/32 mutation kill；
5. replay所有effect0、retryold-write0/new Operation1/Attempt1/Provider0的call-count摘要；
6. P0 fallback isolation与public API compatibility review；
7. unresolved items（必须为`无`）。

不创建额外验收目录，不修改package/lock，不把recording fake结果描述为Host durability/dispatch certainty。任一blocker、source drift、mutation survivor、zero-drift变化或需第六文件时保持`incomplete / blocked`或回到Contract review。

## 9. 开工顺序

1. Architecture、ITEM-04/05 shared owners按第0节顺序关闭new Attempt/new Operation冲突、terminal projection、retry linkage/eligibility、override与error fixed point；ACT-010当前只允许文档review。
2. WO-007/008/009、ITEM-04 recovery/Operation与ITEM-06 availability owners接受第3.4～3.6、4.4～4.7节byte-equivalent seams；不得由ACT-010实现upstream source。
3. Plan接受五文件allowlist、FX-007唯一producer与direct gates；reviewer解析所有TS/JSON snippet、重算source pins。12个blocker全关后才把设计改ready。
4. 等全部真实前置`done`、actual pin review与README execution行ready；执行者一次只领取本WO，不能因设计文档完整提前编码。
5. 实现顺序固定为fixture/independent oracle红灯 → pure domain compilers/preimages → type-only Ports → replay branch → retry availability/link branch → recovery/concurrency/mutation tests。
6. 每层运行fixture gate、strict TS与focused Vitest；发现source/Contract差异停止并回唯一owner，不扩大allowlist或复制实现。
7. 最后运行source isolation、whitespace、zero-drift、`node scripts/check-docs.mjs`与scoped `git diff --check`；逐项满足第8.1节后handoff。
