# WO-ITEM-05-009 Product Function output validation / finalization

> 本文件是这个 Work Order 的唯一设计入口。逐任务 source、owner 与 consumer 审计已经完成，但共享 Contract、ITEM-03 output sink、ITEM-04 Resource/Operation capabilities 与 semantic callback crash 语义尚未形成 accepted fixed point。第 3～8 节冻结的是唯一条件目标，不授权执行者先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-05 Contract `1.0.0-rc.1` / output-finalization target `1` / `FX-ITEM-05-006` target `1` |
| 直接前置 | WO-ITEM-05-002、003、008；当前只有 WO-002 为 `ready / blocked`，其余均 `incomplete / blocked` |
| 直接后继 | WO-ITEM-05-010、011、013；ITEM-03 ACT-010/011；ITEM-04 terminal/recovery owner |

## 0. 当前裁决、唯一 owner 与精确 blockers

**不可开始开发。** ACT-009 的真实职责不是“把 `unknown` cast 成 `TOutput`”，也不是建立第二套 structured-output service。它只拥有 Product Function 已 dispatch 后的 output finalizer：验证已发布 output evidence，复用 WO-002 唯一 syntax/schema engine，按 WO-003 已持有的 exact lease 最多调用一次适用的 semantic validator，形成 durable validation receipt，再按 frozen Function result policy 返回 typed inline value或受控 resource ref。

唯一 owner 裁决：

- JSON syntax、schema assertions、canonical value frame、value fingerprint与 schema issue receipt唯一属于 WO-ITEM-05-002；本任务只调用其 public-internal pure symbols。
- Product Function 内 `product_function_v1` callback，以及 Product Function 选择使用的 `output_only_v1` callback，其 invocation/finalization orchestration唯一属于本 Action。
- direct ModelCall 的 `output_only_v1` structured-output projection唯一属于 ITEM-03 ACT-011；ACT-009不实现 `StructuredOutputService`，ACT-011也不得复制 ITEM-05 parser、registry或 issue normalizer。
- semantic attachment slot/generation/lease唯一属于 WO-ITEM-05-003 + ITEM-06；本任务只消费 WO-008 在 dispatch 前取得并持有的 lease，不 current-resolve、不 reattach、不 serialize callback。
- Provider output sink / canonical Provider result唯一属于 ITEM-03；ResultResource manifest/read/publish唯一属于 ITEM-04 ACT-007；Operation/Attempt stage、CAS、terminal与 reconciliation唯一属于 ITEM-04 ACT-004/009。
- typed Product Function terminal result由 WO-008/ITEM-03 driver交 ITEM-04 single writer提交；ACT-009只返回 closed finalization outcome，绝不直接 settle Operation。

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-009-01` | 直接前置 WO-003/008仍是 conditional design；validator callable/lease、frozen Contract use、prepared input、existing Attempt ModelCall与 finalizer seam均无产品 source | WO-003、WO-008及其真实 producers | 先关闭各自 blockers并实现 accepted source；本页只 import，不复制候选类型 | 两个 WO 达到 `ready / done`，actual exports、source SHA、tests与本页逐字段相容 |
| `BLOCK-05-009-02` | CTR-ITEM-05-002只写 attachment identity；没有 callback result closed schema、stable order、malformed-result error、invocation fence或 outer validation receipt | ITEM-05 CTR-002 / BEH-003/004/006/009 owner | 接受第 4.4～5.5 节 issue、receipt、preimage、error与 recovery 规则 | shared Contract/Behavior与本页 byte-equivalent；不再让实现者自行决定 code/path/order/overflow |
| `BLOCK-05-009-03` | CTR-ITEM-05-005 / WO-008 finalizer input缺 `inputContractUse`，因此本任务无法独立证明 `originalInput`仍是 WO-007 exact typed input；evidence又缺 Session/Attempt/manifest/output-sink cross-links | WO-008 consumer seam owner；ITEM-03/04 source owners | 用第 3.4/3.5 节 V1 shape替换 candidate seam，加入 input use与完整 evidence receipts | accepted WO-008、ITEM-03、ITEM-04 source signatures相同；mutation test能拒绝任一 cross-link drift |
| `BLOCK-05-009-04` | ITEM-03没有 Product Function prepared Attempt 专用 output sink receipt；Provider result是正文/event candidate，不能证明恰好一份 JSON resource属于同 dispatch | ITEM-03 ACT-010 output reducer/sink | 接受第 3.5 节 evidence producer：同 Session/Operation/Attempt、role、manifest/content/provider-result/dispatch digests | output sink在 Provider finalize后发布exact evidence；body只在Resource；journal只有bounded ref/digest；sink response loss可inspect |
| `BLOCK-05-009-05` | ITEM-04 `ResultResourceValidationReadPort` target只收 ref/manifest/max，且本身 incomplete；不能证明same Session/Attempt/role、declared bytes、content digest和purpose | ITEM-04 CTR-005 / ACT-007 | 接受第 3.6 节 narrow Product Function view或 byte-equivalent strengthened shared Port；实现仍复用同一 reader | exact evidence mismatch在yield bytes前拒绝；reader source accepted且无第二 store/cache/repository |
| `BLOCK-05-009-06` | ITEM-04 aggregate没有 output schema receipt、semantic invocation fence/result、finalized digest的 durable stages与 idempotent CAS commands | ITEM-04 CTR-002 / ACT-004 Operation owner | 接受第 3.7、4.6、6.3 节窄 `ProductFunctionOutputValidationStatePort` | 一个 aggregate原子记录每stage；same key replay、different fingerprint conflict、terminal immutable；无第二 ledger/latch |
| `BLOCK-05-009-07` | semantic callback是 App closure，WO-003明确允许 closure自行 I/O；current WO-008/ITEM-03 target却允许 crash 后凭 exact reattach再次调用，无法证明 at-most-once | ITEM-05 BEH-004/006 + WO-008；ITEM-03 ACT-011 recovery owner；ITEM-04 fence owner | 接受第 4.6/6.4 节 durable invocation fence：只有新 fence返回的ephemeral permit可调用；fence无receipt在restart恒 reconcile | shared docs删除“同 fingerprint即可自动重调”；所有 crash fixture在fence后 callback增量调用0 |
| `BLOCK-05-009-08` | output-only owner分界未上收：ITEM-03 ACT-011 candidate同时声称 semantic pipeline，可能与本Action各建一套 normalizer/recovery | ITEM-03 CTR-004/ACT-011 + ITEM-05 CTR-002/005 | 接受第 2.4/3.2 节 consumer split；共享 issue compiler只在 ITEM-05，两个application owner各自只编排自己的Operation kind | source scan无第二parser/registry/normalizer；direct ModelCall不伪造 function/input，Product Function不调用 ACT-011 service |
| `BLOCK-05-009-09` | Function result policy与output sink metadata关系未冻结：resource policy可声明任意media type，而 WO-008假定直接返回Provider evidence ref | ITEM-05 CTR-004/005 + ITEM-03 output sink | 接受第 4.8 节：Product Function sink按 frozen resource policy发布 evidence metadata；inline比较 canonical bytes；两种均受Contract raw bytes limit | evidence media/max与policy exact；resource不复制body、不创建第二validated resource；invalid无silent policy switch |
| `BLOCK-05-009-10` | shared terminal error union缺 `VALIDATOR_RESULT_INVALID`；outer issue fields、safe context与 throw/timeout/cause redaction不完整 | ITEM-05 shared error owner + ITEM-02 error shape owner | 接受第 5.4/5.5 节 code、retry/recovery、enumerable keys与precedence | WO-008/010/013与ITEM-03 mapping同步；public error无 body/value/schema/message/stack/callback |
| `BLOCK-05-009-11` | Plan ACT-009只允许 `domain/result-validation.ts` + test，无法合法做 Resource I/O/deadline/state Port；FX-006登记却无producer；VAL-003仍是聚合且使用禁止的wrapper | ITEM-05 Plan owner | 接受第 3.3/7.1/7.5 节五文件allowlist、fixture producer与六条direct argv IDs | Plan action/fixture/validation表逐字一致；domain仍纯，application只经窄Ports |
| `BLOCK-05-009-12` | 当前 `packages/sdk/src/function/**`、ITEM-03 ModelCall、ITEM-04 Resource/Operation与ITEM-06 attachment source均不存在；只有少量 kernel/storage/session source | 各 predecessor source owner | 只实现各自 accepted WO，不在ACT-009补stub、memory registry、fake operation或resource | 第 7.5 节 source gate填入actual SHA且通过；所有 direct predecessor `ready / done` |

设计解锁顺序固定：先关闭 shared owner `02/07/08/09/10/11`，再让 WO-008/ITEM-03/04接受 consumer seams `03～06`，最后等待真实 source `01/12`并重pin。只有 `01～12` 全部关闭后设计才可改 `ready`；执行还必须等待所有直接前置实现与测试 accepted。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。05-008 leftover Host execute 已 `ready/done`；Function `copyOpen` leftover-pin 忽略 extra frames。本轮再核：

- wrapping leftover-pin 当 typed `T` / `ProductFunctionOutputFinalizerPort` **过薄**。OutputContractValidationPort / 本页 `BLOCK-05-009-01～12` 仍开。ACT-009 真实职责不是把 `unknown` cast 成 `TOutput`，也不是第二套 structured-output service。
- wrapping leftover-pin 当 Function 调 `structuredOutput.finalize` 且无 Function-owned `resultRef` **过薄**。这是 wrapping 03-010 leftover unique。
- wrapping leftover-pin 当 ResultResource sink / `resources.create` **过薄**。05-008 leftover 已禁止 sink。`BLOCK-05-009-04/05` 仍外国。
- wrapping leftover-pin extra frames 当 iterate **过薄**。03-010 leftover consume 已关 frames。
- wrapping leftover-pin 当 public **过薄**。`WO-ITEM-05-012` / `013` 仍占位。
- **KEEP_BLOCKED。** 不得新建航海词 / `007-PUBLIC`。不得占用 `FX-ITEM-05-015`。不解 blocker。页首保持 `incomplete/blocked`。不得把 `007` / `008` / `009` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready。

## 1. 功能与目标

### 1.1 用户结果

- Product Function只有在Provider output通过 strict JSON syntax、frozen output Contract schema与可选 semantic validator后才产生可信 typed result。
- schema-invalid或semantic-invalid只返回稳定失败与bounded issue refs；typed value物理不存在，原output只以受控 ResultResource ref保留。
- validator throw、timeout、malformed response、取消与crash不会泄漏body/stack，也不会产生第二 terminal或自动重发Provider。
- same Operation/Attempt/evidence的pure schema阶段可以安全恢复；semantic callback一旦 durable fenced就最多调用一次。fence无receipt时宁可 reconciliation，不猜结果。
- inline/resource policy没有silent fallback：inline超限失败；resource返回同一已验证evidence ref和exact metadata。

### 1.2 本任务唯一 outcome

在全部 blockers accepted 后，交付一个 `ProductFunctionOutputFinalizerPort` implementation及其 pure receipt/issue compiler。它消费：

1. WO-007 durable preparation binding；
2. WO-008 exact input/output Contract uses与detached original input；
3. ITEM-03/04 durable Provider output evidence；
4. WO-003 pre-dispatch held validator lease；
5. ITEM-04 output-validation stage capability；
6. WO-008 trusted validator phase deadline capability。

它只输出 `ProductFunctionValidatedOutputV1<TOutput>`或一个 closed safe failure。Operation terminal仍由调用者经 ITEM-04提交。

需求锚点：`F-01`、`F-02`、`F-03`、`M-05`、`M-08`、`S-04`、`S-05`、`REL-01`、`REL-05`、`REL-06`、`SEC-04`、`SEC-05`、`SEC-07`。行为锚点：`BEH-ITEM-05-003/004/006/009`。

### 1.3 明确非目标

- 不定义/编译第二 schema dialect，不使用 Ajv/Zod/Provider validator，不 repair/coerce/extract Markdown JSON。
- 不实现 direct ModelCall `StructuredOutputService`；不建立第二 output-only validator registry或callback map。
- 不读取Provider raw frame/event正文，不调用Provider，不重发、fallback或新增Attempt。
- 不直接读 ResultResource repository/Store/path，不publish/patch/delete resource，不创建validated-body副本。
- 不直接写Operation/Attempt/Event/Usage，不建terminal latch、idempotency Map、mutex或latest cache。
- 不resolve/current lookup validator，不attach/detach/reattach，不persist callback、AbortSignal或typed value。
- semantic validator不能transform output；返回issue只决定valid/invalid。normalization属于App显式Function/Tool，不属于validator。
- 不声称callback pure、sandboxed或可被AbortSignal抢占；App closure可自行I/O正是必须durable fence的原因。

## 2. 必要背景与系统边界

### 2.1 需求、架构与规则来源

全局调用方向固定为：

```text
App adapter
→ future @prologue/sdk ProductFunction facade
→ WO-007 prepare / WO-008 run
→ ITEM-03 existing prepared Attempt ModelCall
→ Host/Provider dispatch + ITEM-04 output Resource
→ ACT-009 ProductFunction output finalizer
→ ITEM-04 single terminal writer
→ OperationHandle<ProductFunctionResultV1<TOutput>>
```

Domain不做I/O；Application只编排窄Port；Host/ITEM-04保持Resource和durable state truth。大正文不进入error/event/receipt，只有受控ref、count、digest与safe issues。

### 2.2 当前 source pins

下列 SHA-256 是本次设计审计时的输入，不表示 candidate 已accepted。任一 drift均先由对应owner评审；实现者不得写shim。

| Source | SHA-256 / revision | 本任务只消费 |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO结构、owner、安全、验证纪律 |
| `docs/product/requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | F/M/S/REL/SEC需求 |
| `docs/product/architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | layer、Port、Host、single writer、reconciliation |
| roadmap | `d72f4a032ea3b2b4966d6abb7a5e315653c7e7e0f268d92163eab3a76852427d` | M2/ITEM-05依赖与状态 |
| ITEM-05 README / Plan | `99e85484f0290c20f04d78d6633f6f92a2b2695bc6be7abef7da8cce156daa63` / `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` | 顺序、ACT-009 candidate、FX-006、VAL-003 |
| ITEM-05 Contract / Behavior | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` / `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` | CTR-002/005、BEH-003/004/006/009 candidate |
| WO-ITEM-05-001～004 | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` / `18587a1eee5d415ace855899de7bb60c58ffdfe063dfef0fc20e6b22289de682` / `e59970bbaecf8cdd347fd31a2eb854203e86c82a5d50af61e84c6ce52837d6cb` / `abadb789cdc10c689e1e4e9d2f8049ecfd721ae13fdbbae2006b6fac90dcfaf2` | compiler、schema engine、lease、Contract Admin/use |
| WO-ITEM-05-005～008 | `5838c1e54bf90292131a7692e710bbc315ebc131fa1a214bbaae508a5ff2ca38` / `88af3bc013d0ea8d9f669d3a124ba32ed9f4f824b352304f84b502da2b003353` / `f4c099a4eab99007322b67455a18d03782d989b39f2a370e33cb02aad9515aea` / `71cb05328eb728566be048ea47a6cd01e6d78367ccca4a66e744b8bea5c3ebb0` | builder、definition policy、prepare、run seam |
| ITEM-03 WO-010 / WO-011 | `7410d91ffbafeb7eac920555dad374393daef232dd567055792504757f4e8290` / `14af284a6837a119e71a8cfa7c320157106edf5c40cdd4957fd4ccfde7626022` | prepared Attempt driver、direct ModelCall output-only consumer边界 |
| ITEM-04 WO-004 / WO-007 | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | Operation aggregate、ResultResource owner candidate |
| ITEM-06 WO-005 / WO-006 | `fa8b4a7a8653919178d1e387dff843ef01f7cf94502249674cd0b7465ec4911f` / `2840c13a18b876ffaebcbb81a11d022d1161fb9185d1bfb64139c14b7ac8644c` | frozen use / attachment lease owner candidate |
| `scripts/check-docs.mjs` | `58c652d8d81ce9d61f9b8e9a156d8b67eae34d55cc44970d1492a66104ce5186` | current WO structure checker |

完整实际hash由第 7.5 节source gate重算；外部参考文件的完整SHA只用于审计，不作为运行时依赖。

### 2.3 真实 source truth与参考 disposition

- 当前产品 source只有 Host、kernel、storage和少量Session；`packages/sdk/src/function/`、ModelCall orchestrator、ResultResource service、Operation aggregate与attachment registry均不存在。
- Adeptify只作为作者授权的行为基线。本次只读审计pin为commit `02401953a1a0bcf0962a35b8ad7382fb6529e621`；相关文件SHA为 `contract-public-types.ts=bd530f4c5a1c71c27593964643c896a5f8236a8f9028880abb56f63c0835aff5`、`contract-registry.ts=715c33a68525608d7622441a3b029c7b03ae874c427b7826c642ce8addfc425c`、`product-function.ts=30f5e4ee2eedcf01e89ac992f9a9f556960b130679cb3e52fd82752d4775c5de`。
- 参考实现确认用户需求：output先schema再semantic，并让ProductFunction validator看到原typed input。但它使用`JSON.parse`、进程内WeakMap/Map、boolean callback、restart时重跑validation并在对象内拥有terminal；这些均不能成为本WO Contract或恢复依据。
- 本WO不vendor-in、不写迁移登记。若未来复制源码，必须另走ITEM-30逐文件登记。

### 2.4 真实直接上下游与 consumer split

| 方向 | owner | 本任务关系 |
|---|---|---|
| schema/compiler | WO-001/002 | import compiled Contract与pure value validator；不复制 |
| semantic attachment | WO-003 + ITEM-06 | consume exact held lease；不lookup registry |
| Function policy/prepared input | WO-006/007/008 | consume frozen policy、binding、input use与revalidated input |
| output evidence | ITEM-03 ACT-010 + ITEM-04 ACT-007 | consume published immutable JSON resource evidence |
| deadline/state | WO-008 + ITEM-04 ACT-004 | consume phase deadline、output-validation commands与CAS facts |
| direct ModelCall | ITEM-03 ACT-011 | only consumer of output-only service for `model_call`; imports shared ITEM-05 validator capability |
| terminal/replay | WO-008/010 + ITEM-04 | consume finalizer result/receipt；own terminal/retry/reconcile |
| facade/harness | WO-011/013 | expose/test existing finalizer only；不改 semantic semantics |

`output_only_v1`描述callback需要的context，不决定哪个application owner调用：`consumer="model_call"`由ITEM-03 ACT-011调用；`consumer="product_function"`由本Action调用。`product_function_v1`只允许本Action，direct ModelCall必须pre-dispatch拒绝。

## 3. 架构位置与调用链

### 3.1 完整 happy path

```text
WO-008 / ITEM-03 prepared Attempt driver
→ Provider finalize
→ ITEM-04 output sink publishes immutable product_function_provider_output
→ ProductFunctionProviderOutputEvidenceV1
→ ACT-009 closed wrapper/cross-link validation
→ inputContractUse + validateJsonValueV1(originalInput) integrity recheck
→ outputContractUse + compileContractDefinitionV1(output snapshot)
→ ITEM-04 readBounded(exact manifest/content/attempt, maxValueBytes)
→ bounded detached Uint8Array
→ WO-002 parseAndValidateJsonValueV1 exactly once
→ schema receipt durable stage
→ if semantic absent: deterministic not-configured receipt
→ if semantic present: open validator deadline
→ durable semantic_invocation_fenced CAS
→ ephemeral permit → exact held callback once
→ closed-copy/sort semantic issues
→ durable semantic receipt CAS
→ outer validation receipt
→ apply frozen inline/resource result policy
→ ProductFunctionValidatedOutputV1<TOutput>
→ WO-008/ITEM-03 verifies digests
→ ITEM-04 terminal CAS + active-use release
```

Schema invalid在callback前终止；semantic error返回invalid；throw/timeout/malformed callback返回对应safe failure。任何body都不经过Event/Error/Operation snapshot。

### 3.2 direct ModelCall与Product Function不能互调

```text
Direct ModelCall                      Product Function
ITEM-03 ACT-011                       ITEM-05 ACT-009
consumer="model_call"                 consumer="product_function"
output_only_v1 only                   product_function_v1 | output_only_v1
no original input/functionRef         exact original input for product kind
own ModelCall projection              own Function resultPolicy projection
                 \                   /
                  WO-002 schema engine
                  WO-003 lease types
                  ITEM-05 issue compiler
                  ITEM-04 durable fence semantics
```

共享的是pure source与durable security rule，不是第二application service。ACT-009不得 import ITEM-03 `StructuredOutputService`；ACT-011不得 import `finalize-function-output.ts`。

### 3.3 Conditional module与唯一 write allowlist

Plan accepted后，产品实现diff必须恰好在下列五个path内：

| Path | mode | 唯一职责 |
|---|---|---|
| `packages/sdk/src/function/domain/result-validation.ts` | `create` | semantic issue compiler、closed receipts/preimages、source/result validation；纯同步、无I/O |
| `packages/sdk/src/function/ports/output-finalizer.ts` | `create` | finalizer、evidence read、state/deadline narrow capability types；无implementation |
| `packages/sdk/src/function/application/finalize-function-output.ts` | `create` | fixed control order、bounded read、schema call、callback fence/invocation、policy projection |
| `packages/sdk/test/fixtures/item-05/function-invalid-output-v1.json` | `create` | FX-ITEM-05-006 closed literal cases/mutants |
| `packages/sdk/test/item-05/result-validation.test.ts` | `create` | independent oracle、recording Ports、race/recovery/mutation tests |

当前Plan的两文件候选不是合法allowlist；BLOCK-11关闭前上述路径均禁止创建。

### 3.4 WO-008 finalizer seam required revision

```ts
export interface ProductFunctionOutputFinalizeContextV1<TInput> {
  readonly schemaVersion: 1;
  readonly functionRef: ExactRef<"product-function">;
  readonly sessionRef: ExactRef<"session">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly dispatchContextDigest: `sha256:${string}`;
  readonly modelResolution: ModelResolutionReceiptV1;
  readonly originalInput: Readonly<TInput>;
  readonly validatorLease?: ValidatorUseLeaseV1;
  readonly signal: AbortSignal;
}

export interface ProductFunctionOutputFinalizerPort<TInput, TOutput> {
  finalize(input: Readonly<{
    binding: ProductFunctionPreparationBindingV1;
    functionUse: ProductFunctionFrozenUseDecisionV1;
    inputContractUse: ProductFunctionContractUseDecisionV1;
    outputContractUse: ProductFunctionContractUseDecisionV1;
    evidence: ProductFunctionProviderOutputEvidenceV1;
    context: ProductFunctionOutputFinalizeContextV1<TInput>;
  }>): Promise<ProductFunctionValidatedOutputV1<TOutput>>;
}

export type ProductFunctionValidatedOutputV1<TOutput> =
  | Readonly<{
      kind: "inline";
      value: Readonly<TOutput>;
      canonicalJsonUtf8Bytes: number;
      valueFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      validatedOutputDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "resource";
      resourceRef: ExactRef<"result-resource">;
      mediaType: string;
      encodedBytes: number;
      contentDigest: `sha256:${string}`;
      valueFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      validatedOutputDigest: `sha256:${string}`;
    }>;

export declare function createProductFunctionOutputFinalizer<TInput, TOutput>(
  input: Readonly<{
    evidence: ProductFunctionOutputEvidenceReadPort;
    state: ProductFunctionOutputValidationStatePort;
    deadlines: ProductFunctionPhaseDeadlinePort;
  }>,
): ProductFunctionOutputFinalizerPort<TInput, TOutput>;
```

Outer wrapper own enumerable keys exact按声明顺序；所有refs/digests/use decisions/binding逐字段cross-link。`inputContractUse.role="input"`且validator lease absent；`outputContractUse.role="output"`。在第一个await前用input snapshot重新compile，并调用 WO-002 `validateJsonValueV1`；必须得到与binding `inputValidationReceipt`相同 definition/schema/limits/value/receipt digests。不同是internal durable corruption，进入reconciliation，绝不是新input validation error。

### 3.5 Provider output evidence exact target

```ts
export interface ProductFunctionProviderOutputEvidenceV1 {
  readonly schemaVersion: 1;
  readonly role: "product_function_provider_output";
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly resourceKind: "json";
  readonly mediaType: string;
  readonly encodedBytes: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly providerResultFingerprint: `sha256:${string}`;
  readonly dispatchContextDigest: `sha256:${string}`;
  readonly outputSinkReceiptDigest: `sha256:${string}`;
  readonly evidenceDigest: `sha256:${string}`;
}
```

ITEM-03 producer必须从same prepared Attempt dispatch/output reducer取得全部事实；resource metadata与manifest由ITEM-04 producer返回。`encodedBytes`为raw resource bytes，不是canonical JSON byte count。evidence不含body、provider raw frame、usage、secret、endpoint或terminal claim。

### 3.6 ITEM-04 bounded read capability target

```ts
export interface ProductFunctionOutputEvidenceReadPort {
  readBounded(input: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resourceRef: ExactRef<"result-resource">;
    expectedRole: "product_function_provider_output";
    expectedManifestDigest: `sha256:${string}`;
    expectedContentDigest: `sha256:${string}`;
    expectedBytes: number;
    maxBytes: number;
    signal: AbortSignal;
  }>): Promise<Readonly<{
    evidence: ProductFunctionProviderOutputEvidenceV1;
    chunks: AsyncIterable<Readonly<Uint8Array>>;
  }>>;
}
```

这是ITEM-04同一 `ResultResourceValidationReadPort` 的fixed-purpose view，不是本Action可实现的reader。Port在返回iterator前验证same owner-scope/Session/Attempt/published role/manifest/digest/bytes；逐chunk验证integrity并返回fresh buffer。`maxBytes` exact等于 output Contract `maxValueBytes`，不得clamp/default。metadata已超限时bytes yield=0，ACT-009投影一个source-stage `VALUE_BYTES_EXCEEDED`，仍不创建第二schema engine。

### 3.7 ITEM-04 output-validation state capability target

```ts
export type ProductFunctionOutputValidationStageV1 =
  | "provider_output_published"
  | "schema_validated"
  | "semantic_invocation_fenced"
  | "semantic_validated"
  | "output_validation_failed"
  | "output_finalized";

export interface ProductFunctionOutputValidationStateV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly stage: ProductFunctionOutputValidationStageV1;
  readonly evidenceDigest: `sha256:${string}`;
  readonly schemaReceiptDigest?: `sha256:${string}`;
  readonly semanticInvocationFingerprint?: `sha256:${string}`;
  readonly semanticReceiptDigest?: `sha256:${string}`;
  readonly validationReceiptDigest?: `sha256:${string}`;
  readonly validatedOutputDigest?: `sha256:${string}`;
  readonly failureDigest?: `sha256:${string}`;
  readonly stateRevision: number;
  readonly stateDigest: `sha256:${string}`;
}

export type ProductFunctionOutputValidationCommandV1 =
  | Readonly<{ kind: "record_schema"; schemaReceipt: JsonValueValidationReceiptV1 }>
  | Readonly<{
      kind: "fence_semantic";
      invocationFingerprint: `sha256:${string}`;
      validatorDeadlineDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "record_semantic";
      semanticReceipt: ProductFunctionSemanticValidationReceiptV1;
    }>
  | Readonly<{
      kind: "record_failure";
      failure: ProductFunctionOutputValidationFailureV1;
      validationReceipt?: ProductFunctionOutputValidationReceiptV1;
    }>
  | Readonly<{
      kind: "record_finalized";
      validationReceipt: ProductFunctionOutputValidationReceiptV1;
      validatedOutputDigest: `sha256:${string}`;
    }>;

declare const semanticInvocationPermitBrand: unique symbol;
export interface ProductFunctionSemanticInvocationPermitV1 {
  readonly invocationFingerprint: `sha256:${string}`;
  readonly stateRevision: number;
  readonly [semanticInvocationPermitBrand]: true;
}

export interface ProductFunctionOutputValidationStatePort {
  inspect(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    evidenceDigest: `sha256:${string}`;
  }>): Promise<
    | Readonly<{ outcome: "progress"; state: ProductFunctionOutputValidationStateV1 }>
    | Readonly<{ outcome: "terminal" | "reconciliation_required" }>
  >;

  apply(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    expectedStateRevision: number;
    idempotencyKey: string;
    commandFingerprint: `sha256:${string}`;
    command: ProductFunctionOutputValidationCommandV1;
  }>): Promise<
    | Readonly<{ outcome: "applied" | "replayed"; state: ProductFunctionOutputValidationStateV1 }>
    | Readonly<{
        outcome: "semantic_execute";
        state: ProductFunctionOutputValidationStateV1;
        permit: ProductFunctionSemanticInvocationPermitV1;
      }>
    | Readonly<{ outcome: "terminal" | "reconciliation_required" }>
  >;
}
```

`semantic_execute`只能由一次新 `fence_semantic` commit的成功response返回；replay/inspect永不返回permit。Permit不可序列化、clone、persist或public export，且application必须在调用callback前核对fingerprint/revision。Port仍由ITEM-04实现并写同一Operation aggregate；ACT-009不拥有repository或reducer。

State字段presence也是closed：`schemaReceiptDigest`从schema stage起present，只有source-invalid failure可absent；`semanticInvocationFingerprint`从fence起present；`semanticReceiptDigest`只在semantic recorded/finalized present；`validationReceiptDigest`只在完整outer receipt已record时present；`failureDigest`只在failed stage present；`validatedOutputDigest`只在finalized present。Earlier stage出现later字段、later stage缺required字段或任一digest无法重算均为reconciliation，不做repair。

## 4. 技术逻辑

### 4.1 Domain exact types

```ts
export type ProductFunctionOutputIssueStageV1 =
  | "source" | "syntax" | "schema" | "semantic" | "policy";

export interface ProductFunctionOutputIssueRefV1 {
  readonly stage: ProductFunctionOutputIssueStageV1;
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}

export type ProductFunctionSemanticValidationReceiptV1 =
  | Readonly<{
      schemaVersion: 1;
      outcome: "not_configured";
      issues: readonly [];
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      outcome: "valid" | "invalid";
      descriptor: ContractSemanticValidatorDescriptor;
      attachmentReceiptDigest: `sha256:${string}`;
      leaseDigest: `sha256:${string}`;
      invocationFingerprint: `sha256:${string}`;
      invocationFenceStateDigest: `sha256:${string}`;
      validatorDeadlineDigest: `sha256:${string}`;
      issues: readonly ProductFunctionOutputIssueRefV1[];
      issuesDigest: `sha256:${string}`;
      receiptDigest: `sha256:${string}`;
    }>;

export interface ProductFunctionOutputValidationReceiptV1 {
  readonly schemaVersion: 1;
  readonly functionRef: ExactRef<"product-function">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly dispatchContextDigest: `sha256:${string}`;
  readonly outputContractRef: ExactRef<"contract">;
  readonly outputContractUseDecisionDigest: `sha256:${string}`;
  readonly evidenceDigest: `sha256:${string}`;
  readonly schemaValidationReceiptDigest?: `sha256:${string}`;
  readonly semanticValidationReceiptDigest?: `sha256:${string}`;
  readonly outcome: "valid" | "invalid";
  readonly completedStage:
    | "source" | "syntax" | "schema" | "semantic" | "policy" | "complete";
  readonly valueFingerprint?: `sha256:${string}`;
  readonly canonicalJsonUtf8Bytes?: number;
  readonly issues: readonly ProductFunctionOutputIssueRefV1[];
  readonly issuesTruncated: boolean;
  readonly issuesDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ProductFunctionOutputValidationFailureV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalCode:
    | "FUNCTION_OUTPUT_INVALID"
    | "VALIDATOR_THREW"
    | "VALIDATOR_TIMEOUT"
    | "VALIDATOR_RESULT_INVALID"
    | "FUNCTION_CANCELLED"
    | "FUNCTION_TIMEOUT"
    | "RECONCILIATION_REQUIRED";
  readonly failedStage: ProductFunctionOutputIssueStageV1;
  readonly evidenceDigest: `sha256:${string}`;
  readonly validationReceiptDigest?: `sha256:${string}`;
  readonly safeCauseDigest?: `sha256:${string}`;
  readonly failureDigest: `sha256:${string}`;
}

export type ProductFunctionSemanticIssuesCompileResultV1 =
  | Readonly<{
      status: "valid";
      issues: readonly ProductFunctionOutputIssueRefV1[];
      hasErrors: boolean;
      issuesDigest: `sha256:${string}`;
    }>
  | Readonly<{
      status: "invalid";
      issueRef: Readonly<{
        code: "VALIDATOR_RESULT_INVALID";
        path: string;
      }>;
    }>;

export function compileProductFunctionSemanticIssuesV1(input: Readonly<{
  issues: unknown;
  maxIssues: number;
}>): ProductFunctionSemanticIssuesCompileResultV1;

export function validateProductFunctionSemanticValidationReceiptV1(
  input: unknown,
): ProductFunctionSemanticValidationReceiptV1;

export function validateProductFunctionOutputValidationReceiptV1(
  input: unknown,
): ProductFunctionOutputValidationReceiptV1;

export function validateProductFunctionOutputValidationFailureV1(
  input: unknown,
): ProductFunctionOutputValidationFailureV1;
```

`result-validation.ts`只导出本节types/functions，不导出callback executor、Resource/Operation Port或public facade。Compile function纯同步且无I/O；三个receipt validators重算全部preimage并返回fresh frozen clone，source contradiction统一抛accepted internal `CONTRACT_MISMATCH` safe error。所有outer objects/arrays/issues fresh、plain、closed、递归freeze。Invalid receipt没有typed `value`。字段presence固定：source invalid时两个stage receipt digest都absent；syntax/schema invalid时只有schema digest present；semantic/policy/complete时两个digest都present。`valueFingerprint/canonicalJsonUtf8Bytes`在schema-valid后才同时present；source/syntax/schema invalid同时absent。`record_failure.validationReceipt`只在能形成完整outer invalid receipt的`FUNCTION_OUTPUT_INVALID`分支present；throw/timeout/malformed/cancel/reconcile分支absent。Optional字段只能物理absent，不能显式undefined。

### 4.2 Evidence与Contract fixed checks

第一个await前固定顺序：

1. outer plain closed keys；
2. binding compiler与context refs/digests；
3. Function use exact snapshot/guard/decision与binding；
4. input Contract use role/ref/fingerprint/descriptor absence；
5. output Contract use role/ref/fingerprint/descriptor/lease relation；
6. evidence role/Session/Operation/Attempt/resource/number/digests；
7. Function result policy与evidence media/max relation；
8. compile input Contract → `validateJsonValueV1(originalInput)` → exact binding receipt/value fingerprint；
9. compile output Contract并验证definition/schema/limits与use decision。

任何wrapper/source contradiction在Resource read和callback前进入`RECONCILIATION_REQUIRED`；不能把internal drift伪装成Provider invalid。Input Contract带semantic descriptor恒为contract contradiction。Output descriptor absent时lease必须absent；present时kind/key/version/fingerprint/contractRef/receipt/lease全部exact。

### 4.3 Bounded resource read与唯一 schema call

1. `encodedBytes > outputContract.limits.maxValueBytes`时不打开iterator，产生一个source issue `{stage:"source",code:"VALUE_BYTES_EXCEEDED",path:"",severity:"error"}`，构造outer source-invalid receipt并record failure；schema/semantic calls=0。
2. 其余调用 `readBounded`一次。复验returned evidence byte-equivalent，逐chunk要求真实 `Uint8Array` + `ArrayBuffer`、非Shared、非detached；每chunk立即copy。
3. 累计前检查 next length；总量不得超过expected/max/16MiB。underflow、digest/manifest/iterator failure是evidence contradiction→reconcile，不是JSON invalid。
4. 完成后得到一份detached exact-length `Uint8Array`，调用 WO-002 `parseAndValidateJsonValueV1`恰好一次；raw bytes随后释放引用，不承诺JS heap zeroization。
5. invalid syntax/schema receipt直接按原issue order投影stage；先构造outer invalid receipt，record_schema后以same receipt record_failure。semantic calls=0。
6. valid receipt的value是唯一typed candidate；立即记录schema receipt。caller/resource mutation不改变它。

不允许streaming parser副本、`JSON.parse`、先decode string、从Provider `structured_data` object跳过bytes边界或用native success跳过local schema。

### 4.4 Semantic issue closed schema与normalization

Callback response必须满足：

- 真Array、prototype exact、dense、无extra/symbol/accessor；长度 `0..outputContract.limits.maxIssues`。超限整个response malformed，不能truncate后把隐藏error当valid。
- 每项ordinary plain object，own enumerable keys exact `code,path,severity`，无symbol/accessor/inherited/class/proxy/coercion。
- `code` UTF-8 `1..64`且regex exact `^[A-Z][A-Z0-9_.:-]{0,63}$`。
- `path`为well-formed Unicode、UTF-8 `0..256` bytes；exact `""`或以`/`分隔的RFC6901 pointer；每个`~`后必须是`0|1`。拒绝C0/C1 control、U+2028/U+2029与bidi control，避免error/event注入。
- `severity` exact `error|warning`；无默认/coerce。

成功copy后用下列stable comparator排序，callback原array不修改：`path` JS UTF-16 code-unit ASC → `code` code-unit ASC → severity rank `error=0,warning=1` → original index ASC。完全重复issues保留，不dedupe。任一`error`使semantic outcome invalid；warnings-only或empty为valid。Callback不能返回replacement value。

Schema issues保持 WO-002原序与cap，不走上述semantic排序；outer receipt只加stage，不重排它们。Schema `issuesTruncated=true`保持true且一定invalid。

### 4.5 Descriptor-specific callback input

只有schema valid且descriptor present才进入：

```ts
if (lease.descriptor.kind === "product_function_v1") {
  await lease.validator({
    output: schemaResult.value,
    input: validatedOriginalInput,
    context: {
      consumer: "product_function",
      functionRef: context.functionRef,
      operationRef: context.operationRef,
      attemptRef: context.attemptRef,
      modelResolution: context.modelResolution,
      signal: phaseDeadline.signal,
    },
  });
} else {
  await lease.validator({
    output: schemaResult.value,
    context: {
      consumer: "product_function",
      operationRef: context.operationRef,
      attemptRef: context.attemptRef,
      modelResolution: context.modelResolution,
      signal: phaseDeadline.signal,
    },
  });
}
```

Input/output与safe context fresh/deep-frozen；AbortSignal和callback identity保持opaque，不inspect/freeze/clone/hash。Output-only callback物理上没有`input/functionRef`。两kind均没有Runtime、Host、Tool、Store、Clock、owner、path、resource bytes、Provider raw frame或secret capability。

### 4.6 Durable semantic invocation fence

固定顺序：

1. 调 WO-008 `phaseDeadline.open(phase="validator", timeoutMs=frozen validatorMs)`；复验deadline digest和same Operation。
2. 计算semantic invocation fingerprint并 `state.apply(fence_semantic)`。
3. 只有`outcome="semantic_execute"`且permit exact时调用callback一次。`applied/replayed/progress`停在fenced且无semantic receipt时立即reconcile；不能从“本进程大概没调用”推断安全。
4. callback Promise与`expired`只作wake-up；随后必须调deadline `classify`。active + resolved才copy/normalize response；active + rejected映射`VALIDATOR_THREW`；phase timeout映射`VALIDATOR_TIMEOUT`；operation timeout/cancel映射Function code；unknown/terminal按handle truth。
5. malformed callback response映射`VALIDATOR_RESULT_INVALID`，不是semantic error。raw thrown value/message/stack/response object不进cause；safe cause digest只能由accepted safe-cause owner提供。
6. valid/invalid semantic receipt通过 `record_semantic` CAS。commit response loss后inspect：exact receipt可继续；仍只有fence或unknown则reconcile，不再调用callback。
7. late resolve/reject始终被观察并丢弃，避免unhandled rejection；不得再record、terminal或detach。

Fence前crash可从same evidence重跑pure schema。Fence后无receipt crash永远reconcile。Receipt durable后restart可重新读evidence并重跑pure schema以重建typed value，验证same value fingerprint后跳过callback；semantic增量call=0。

### 4.7 Fixed overall control order

```text
closed call/context/use/evidence checks
→ inspect existing output-validation state
→ existing terminal/reconcile short-circuit
→ revalidate original typed input
→ compile exact output Contract
→ result-policy/evidence metadata precheck
→ bounded resource read
→ strict syntax/schema exactly once
→ record schema receipt
→ schema invalid: outer receipt + failure fact
→ semantic absent: not-configured receipt
→ semantic existing receipt: verify and skip callback
→ semantic needed: deadline → durable fence → callback once → normalize → receipt
→ semantic invalid: outer receipt + failure fact
→ semantic valid: build outer valid receipt
→ apply result policy
→ record finalized digest
→ return closed ProductFunctionValidatedOutputV1
```

每个await后先validate source outcome，再检查existing terminal/reconciliation，再决定下一command。Source malformed/unknown优先于较晚cancel/timeout。ITEM-04 CAS是唯一线性化点，Promise settlement order不是。

### 4.8 Result policy exact semantics

`functionUse.functionSnapshot.definition.resultPolicy`是唯一policy source：

- `inline_bounded`：比较 WO-002 valid receipt `canonicalJsonUtf8Bytes <= maxEncodedBytes`。成功返回同一detached frozen value；超限产生policy issue `RESULT_INLINE_BYTES_EXCEEDED`和`FUNCTION_OUTPUT_INVALID`。不得改为resource。
- `resource`：在schema/semantic valid后返回原 `evidence.resourceRef`，且 `evidence.mediaType===policy.mediaType`、`encodedBytes<=policy.maxBytes`；两项必须已由ITEM-03 sink按frozen policy发布。metadata drift是reconciliation，不重新publish、改MIME或复制body。
- 两variant都返回same `valueFingerprint`、outer `validationReceiptDigest`与 WO-008 `validatedOutputDigest`。Resource variant无`value`；inline variant无resource metadata。
- raw JSON whitespace可以使 `encodedBytes`不同于canonical bytes；两者不能互换。Inline cap看canonical bytes，Resource cap看raw published bytes，Contract `maxValueBytes`限制raw parse source。

### 4.9 禁止的替代实现

- 禁止 `JSON.parse/stringify`作为parser/receipt/canonical owner；禁止 Ajv/Zod、regex schema、remote ref、Provider-native validator shortcut。
- 禁止 `as TOutput`、phantom generic success、partial parsed value、semantic transform、issue truncation后success。
- 禁止 direct registry resolve、latest Contract/function lookup、callback wrapper/bind/toString/identity hash。
- 禁止 semantic fence的memory boolean、module Map/WeakMap/mutex或“exact reattach所以可重跑”。
- 禁止 direct ResultResource/Operation repository、Store、Host invoke、Event append、terminal settle或resource publish/delete。
- 禁止 timer/`Date.now`/`performance.now`/random决定deadline或digest；只消费trusted phase Port。
- 禁止从exception message/stack/cause判断error或hash raw cause；禁止body/value/schema/issue actual进入error/log/event。

## 5. Contract

### 5.1 Canonical primitive rules

`UTF8`无BOM；`EMPTY`是zero bytes；`U32(n)`为4-byte unsigned big-endian；`FRAME(x)=U32(byteLength(x)) || x`；`OPTIONAL(x)` absent=`0x00`，present=`0x01 || FRAME(x)`。ExactRef、安全整数与SHA只复用accepted kernel bytes；strings不trim/casefold/normalize。Object insertion order、locale、Clock reading、signal、callback identity、raw body/value/schema不参与。

### 5.2 Evidence、invocation与issue preimages

```text
outputEvidenceDigest = SHA256(
  UTF8("prologue-product-function-output-evidence-v1\0")
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8("product_function_provider_output"))
  || FRAME(canonicalExactRefBytes(resourceRef,"result-resource"))
  || FRAME(UTF8("json")) || FRAME(UTF8(mediaType))
  || FRAME(canonicalSafeIntegerDecimalBytes(encodedBytes))
  || FRAME(UTF8(contentDigest)) || FRAME(UTF8(manifestDigest))
  || FRAME(UTF8(providerResultFingerprint))
  || FRAME(UTF8(dispatchContextDigest))
  || FRAME(UTF8(outputSinkReceiptDigest))
)

semanticInvocationFingerprint = SHA256(
  UTF8("prologue-product-function-semantic-invocation-v1\0")
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(dispatchContextDigest))
  || FRAME(UTF8(outputContractUseDecisionDigest))
  || FRAME(UTF8(evidenceDigest))
  || FRAME(UTF8(schemaValidationReceiptDigest))
  || FRAME(UTF8(valueFingerprint))
  || FRAME(validatorDescriptorCanonicalBytes)
  || FRAME(UTF8(attachmentReceiptDigest))
  || FRAME(UTF8(leaseDigest))
  || (kind === "product_function_v1"
       ? 0x01 || FRAME(UTF8(originalInputValueFingerprint)) : 0x00)
  || FRAME(canonicalExactRefBytes(modelResolution.ref,
       "model-resolution-receipt"))
  || FRAME(UTF8(modelResolution.receiptDigest))
  || FRAME(UTF8(validatorDeadlineDigest))
)

semanticIssuesDigest = SHA256(
  UTF8("prologue-product-function-semantic-issues-v1\0")
  || FRAME(UTF8(base10(issueCount)))
  || FRAME(UTF8(stage)) || FRAME(UTF8(code))
  || FRAME(UTF8(path)) || FRAME(UTF8(severity))
  || ... in normalized order
)

outputIssuesDigest = SHA256(
  UTF8("prologue-product-function-output-issues-v1\0")
  || FRAME(UTF8(base10(issueCount)))
  || FRAME(UTF8(issuesTruncated ? "1" : "0"))
  || FRAME(UTF8(stage)) || FRAME(UTF8(code))
  || FRAME(UTF8(path)) || FRAME(UTF8(severity))
  || ... in outer receipt order
)
```

`not_configured`用同issue digest的zero-count值；不使用literal null descriptor。

### 5.3 Receipt、failure与state-command preimages

```text
semanticReceiptDigest = SHA256(
  UTF8("prologue-product-function-semantic-receipt-v1\0")
  || FRAME(UTF8("1")) || FRAME(UTF8(outcome))
  || OPTIONAL(descriptorCanonicalBytes)
  || OPTIONAL(UTF8(attachmentReceiptDigest))
  || OPTIONAL(UTF8(leaseDigest))
  || OPTIONAL(UTF8(invocationFingerprint))
  || OPTIONAL(UTF8(invocationFenceStateDigest))
  || OPTIONAL(UTF8(validatorDeadlineDigest))
  || FRAME(UTF8(issuesDigest))
)

outputValidationReceiptDigest = SHA256(
  UTF8("prologue-product-function-output-validation-receipt-v1\0")
  || FRAME(UTF8("1"))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(dispatchContextDigest))
  || FRAME(canonicalExactRefBytes(outputContractRef,"contract"))
  || FRAME(UTF8(outputContractUseDecisionDigest))
  || FRAME(UTF8(evidenceDigest))
  || OPTIONAL(UTF8(schemaValidationReceiptDigest))
  || OPTIONAL(UTF8(semanticValidationReceiptDigest))
  || FRAME(UTF8(outcome)) || FRAME(UTF8(completedStage))
  || OPTIONAL(UTF8(valueFingerprint))
  || OPTIONAL(canonicalSafeIntegerDecimalBytes(canonicalJsonUtf8Bytes))
  || FRAME(UTF8(issuesTruncated ? "1" : "0"))
  || FRAME(UTF8(issuesDigest))
)

validatedOutputDigest = SHA256(
  UTF8("prologue-product-function-validated-output-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(valueFingerprint))
  || FRAME(UTF8(validationReceiptDigest))
  || FRAME(resourceRef
       ? canonicalExactRefBytes(resourceRef,"result-resource") : EMPTY)
  || FRAME(mediaType ? UTF8(mediaType) : EMPTY)
  || FRAME(encodedBytes === undefined
       ? EMPTY : canonicalSafeIntegerDecimalBytes(encodedBytes))
  || FRAME(contentDigest ? UTF8(contentDigest) : EMPTY)
)

outputValidationFailureDigest = SHA256(
  UTF8("prologue-product-function-output-validation-failure-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(terminalCode)) || FRAME(UTF8(failedStage))
  || FRAME(UTF8(evidenceDigest))
  || OPTIONAL(UTF8(validationReceiptDigest))
  || OPTIONAL(UTF8(safeCauseDigest))
)

validationSubkey(label) = "pfv:" + label + ":" + digestHex(SHA256(
  UTF8("prologue-product-function-output-validation-subkey-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(evidenceDigest)) || FRAME(UTF8(label))
))

commandCoreDigest =
  label === "schema"          ? schemaValidationReceiptDigest
  : label === "semantic-fence" ? SHA256(
      UTF8("prologue-product-function-semantic-fence-command-v1\0")
      || FRAME(UTF8(semanticInvocationFingerprint))
      || FRAME(UTF8(validatorDeadlineDigest)))
  : label === "semantic-result" ? semanticValidationReceiptDigest
  : label === "failure"          ? outputValidationFailureDigest
  :                                validatedOutputDigest

validationStateCommandFingerprint = SHA256(
  UTF8("prologue-product-function-output-validation-command-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(evidenceDigest)) || FRAME(UTF8(label))
  || FRAME(canonicalSafeIntegerDecimalBytes(expectedStateRevision))
  || FRAME(UTF8(commandCoreDigest))
  || (label === "failure" && validationReceiptDigest
       ? 0x01 || FRAME(UTF8(validationReceiptDigest)) : 0x00)
)
```

label闭集=`schema,semantic-fence,semantic-result,failure,finalized`。每stage command fingerprint绑定label、expected revision和该command receipt/digest canonical bytes；同一key绝不换bytes。上面 `validatedOutputDigest` 是WO-008第4.8节同一bytes的自包含复述，不创建第二version/owner；两页任一byte drift必须共同contract review。

### 5.4 Stable terminal codes与policy

```ts
export type ProductFunctionOutputFinalizationTerminalCodeV1 =
  | "FUNCTION_OUTPUT_INVALID"
  | "VALIDATOR_THREW"
  | "VALIDATOR_TIMEOUT"
  | "VALIDATOR_RESULT_INVALID"
  | "FUNCTION_CANCELLED"
  | "FUNCTION_TIMEOUT"
  | "RECONCILIATION_REQUIRED";
```

| Code | exact trigger | retry | recovery |
|---|---|---|---|
| `FUNCTION_OUTPUT_INVALID` | raw limit、syntax/schema issue、semantic error、inline policy cap | `never` | `fix_input` |
| `VALIDATOR_THREW` | fenced callback sync throw/reject且deadline classifier active | `new_operation` | `retry_as_new` |
| `VALIDATOR_TIMEOUT` | trusted validator phase timeout wins classification | `new_operation` | `retry_as_new` |
| `VALIDATOR_RESULT_INVALID` | callback return不是第4.4节closed issue array | `never` | `contract_review` |
| `FUNCTION_CANCELLED` | trusted operation cancel，且无unknown source/terminal winner | `new_operation` | `retry_as_new` |
| `FUNCTION_TIMEOUT` | trusted outer operation deadline，且无unknown source/terminal winner | `new_operation` | `retry_as_new` |
| `RECONCILIATION_REQUIRED` | evidence/state/source contradiction、unknown CAS/read、fence无receipt、terminal uncertainty | `never` | `reconcile` |

WO-010才决定是否真的允许new Operation；本表只是closed guidance。Provider call count在本Action开始前已经1，任何code都不得使其增加。

### 5.5 Exact error precedence与redaction

固定优先级：

1. outer wrapper/context/use/evidence closed shape；
2. existing terminal/reconciliation；
3. binding/use/evidence cross-link与receipt digest；
4. original input integrity recheck；
5. output Contract compile/use/descriptor/lease relation；
6. result policy/evidence metadata relation；
7. evidence raw-size precheck；
8. Resource open/metadata/chunk/integrity；
9. WO-002 syntax/schema result；
10. existing durable semantic receipt/fence state；
11. deadline open/classify；
12. new semantic fence CAS；
13. callback reject/return normalization；
14. semantic receipt CAS；
15. outer receipt/policy/finalized CAS。

每个await先处理malformed/unknown source；unknown高于later cancel/timeout。Existing terminal始终获胜。Schema failure使semantic calls=0；semantic callback malformed优先于其issues内容，不投影partial issues。

Public terminal error own enumerable keys exact：

- `FUNCTION_OUTPUT_INVALID`：`code,retry,recovery,operationRef,resourceRef,issueRefs,validationReceiptDigest`；receipt尚无时该key物理absent。
- `VALIDATOR_THREW|VALIDATOR_TIMEOUT|VALIDATOR_RESULT_INVALID`：`code,retry,recovery,operationRef,contractRef,resourceRef`；safe cause只允许额外`causeRef`，无raw cause。
- cancel/timeout/reconcile：复用 accepted Operation error shape，不由ACT-009新增字段。

所有error `message===code`，`name/message` non-enumerable，`stack=undefined`，无`cause`。Refs/issues fresh frozen；无body/value/schema/descriptor key/version/fingerprint/lease/runtime ID/owner/path-to-file/provider message/callback source。Event只允许 terminal code、operation/resource ref、bounded issue count/digest，不带完整issue list。

### 5.6 Contract六要素

| 要素 | Conditional fixed target |
|---|---|
| Surface | internal `ProductFunctionOutputFinalizerPort` implementation + pure receipt/issue symbols；无public facade |
| Input | exact binding/function/input/output use/evidence/context；所有body只经ITEM-04 bounded read |
| Output | closed `ProductFunctionValidatedOutputV1<TOutput>`或第5.4节safe terminal candidate |
| Error | 第5.4/5.5节closed codes、policy、precedence、redaction |
| Mock / consumers | recording evidence/state/deadline Ports；WO-008/010/011/013与ITEM-03/04；Mock不声称Host durability或callback purity |
| Version | evidence/semantic/outer receipt/state/preimage schema `1`；issue/ordering/fence/policy/recovery变化为breaking + security review |

## 6. 行为与边界

### 6.1 正常、失败与typed-value invariant

| 场景 | 必须观察到 |
|---|---|
| schema valid、无semantic、inline within cap | schema 1、semantic 0、not-configured receipt、inline typed value |
| product validator pass/warnings | callback 1；warnings保留；typed result存在 |
| output-only validator in Product Function | callback context无input/function；consumer exact product_function |
| syntax/schema invalid | semantic 0；typed value物理absent；resource retained |
| semantic error | callback 1；typed absent；normalized safe issues |
| throw/reject | `VALIDATOR_THREW`；message/stack/body absent |
| malformed/oversize issues | `VALIDATOR_RESULT_INVALID`；不截断/不部分接受 |
| inline canonical bytes over cap | `FUNCTION_OUTPUT_INVALID`；不改resource variant |
| resource policy success | same evidence ref/metadata；无第二resource write |

### 6.2 Cancel、timeout与late work

- pre-call already cancelled且无existing terminal/unknown时，Resource/schema/callback/state writes=0；返回accepted cancel truth。
- Resource read期间cancel通过same signal关闭iterator；若read outcome可证明无state commit，deadline classify决定cancel/timeout；integrity/unknown优先reconcile。
- semantic fence前cancel/timeout使callback=0。Fence后signal只cooperative；callback可能继续，terminal由classify + ITEM-04 CAS决定。
- timeout wake-up不等于timeout proof；必须调用phase `classify`。Callback first-settled也不等于valid proof。
- late callback result/reject、resource chunk、timer与cancel在terminal/reconcile后增量writes=0；Promise rejection始终被观察。

### 6.3 CAS、idempotency、lease与并发

- same Operation/Attempt/evidence只有一个 output-validation state chain。same stage key+fingerprint replay original state；same key changed bytes=`IDEMPOTENCY_CONFLICT`并进入contract contradiction，不覆盖。
- 一个 run execution lease使new worker串行；cross-process由ITEM-04 lease+CAS裁决。ACT-009不acquire Store lease、不传raw fence。
- 两个finalize并发：existing terminal/finalized replay；只有一个new semantic fence可得到ephemeral permit。另一个看见fence时不能调用callback。
- Contract/Function/resource delete vs dispatch已由WO-008 fence裁决；post-dispatch validation只用frozen snapshot与published evidence。Active-use只在durable terminal proof释放。
- terminal immutable；finalized state不是terminal owner。finalized后terminal commit response loss由ITEM-04 query/replay，finalizer不重复callback/resource publish。
- returned values/receipts/callback issues全量copy/freeze；caller、chunk producer、validator后续mutation不改变digest。

### 6.4 Crash、restart与reattach矩阵

| Crash point | Durable truth | restart action | forbidden |
|---|---|---|---|
| evidence前 | dispatch/output owner truth | ITEM-03/04 inspect | Provider replay |
| evidence published、schema前 | immutable resource | reread + pure schema | new resource/request |
| schema计算后、record前 | no semantic fence | safe rerun pure schema | trust stack value |
| schema receipt durable、semantic absent | receipt/evidence | reread schema to reconstruct value；callback0 | typed value from receipt alone |
| semantic fence前 | no fence | reopen deadline and attempt new fence | current registry lookup |
| fence durable、callback前 | indistinguishable from callback started | reconciliation | callback invocation |
| callback running/returned、receipt前 | fence only | reconciliation | reattach then rerun callback |
| semantic receipt commit response loss | receipt or fence/unknown | exact receipt→continue；otherwise reconcile | duplicate callback |
| semantic receipt durable、finalize前 | issue/value fingerprint receipt | reread + pure schema；callback0；verify fingerprint | trust unvalidated persisted value |
| finalized durable、terminal前 | validated digest/evidence | ITEM-04 settle/query | callback/resource republish |
| terminal commit response loss | immutable terminal or unknown | local handle query/reconcile | finalizer/Provider replay |

Restart后的exact reattach只可证明当前Runtime拥有相同descriptor；它不证明旧callback未执行，也不授予rerun permit。普通run与explicit reconciliation都不得越过已存在无receipt fence。未来若产品需要可重调，必须新增public `idempotent_semantic_v1`类Contract及App提供的dedupe proof，不能复用V1。

### 6.5 Security、privacy与resource bounds

- 读取上限来自frozen output Contract，hard cap仍为16MiB；每chunk、累计、allocation前检查。无unbounded concatenate/string decode。
- ResultResource/Host负责encrypted storage与integrity；ACT-009只短暂持有detached bytes/value，不读取key/path或声称heap zeroization。
- semantic callback只获最小typed data/context；Closure内部I/O由App信任边界承担，Runtime不把它描述为sandbox。
- Output body、typed value、schema、original input、validator response/stack绝不进入error/event/log/receipt。Issue path/code本身也先执行第4.4节防注入约束。
- resource content digest是授权范围内敏感metadata，只在internal receipts/result中出现；generic telemetry只用bounded ref/count/digest policy。
- Fixture只含synthetic JSON hex与literal digests；不含真实用户内容、产品schema/name、secret、endpoint、绝对路径或callback source。

### 6.6 唯一 write allowlist与永久 denylist

BLOCK-11关闭前唯一允许修改的是本WO。执行ready后才允许第3.3节五个产品/test path，除此之外永久deny：

- ITEM-01/02/03/04/06 source/tests/fixtures与其他Item文档；
- WO-001～008 predecessor source/tests与 shared Contract/Plan/Behavior（实现者不能自行改设计）；
- package、lock、node_modules、generated/API report、artifact/evidence/manifest目录；
- public/testing exports、examples、consumer/migration产品数据；
- Provider adapters、Host/Tauri/Rust、Resource/Operation repository/Store；
- 第二schema engine、attachment registry、output sink、resource reader、Operation writer、terminal latch或callback cache。

缺export/seam时立即contract review，不扩大allowlist、不deep import、不写compat shim。

## 7. 验收

### 7.1 `FX-ITEM-05-006` closed schema

```ts
interface ProductFunctionOutputValidationFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-006";
  readonly source: Readonly<{
    kind: "synthetic";
    sensitivity: "none";
    license: "project-owned";
  }>;
  readonly constants: Readonly<{
    maxValueBytes: 1024;
    maxIssues: 4;
    issuePathMaxUtf8Bytes: 256;
    codePattern: "^[A-Z][A-Z0-9_.:-]{0,63}$";
  }>;
  readonly cases: readonly ProductFunctionOutputValidationCaseV1[];
  readonly mutants: readonly ProductFunctionOutputValidationMutantV1[];
}

type ProductFunctionOutputValidationCaseIdV1 =
  | "POS-01-inline-no-semantic"
  | "POS-02-inline-product-validator"
  | "POS-03-inline-product-warnings"
  | "POS-04-inline-output-only-validator"
  | "POS-05-resource-no-semantic"
  | "POS-06-resource-product-validator"
  | "POS-07-canonical-whitespace-diff"
  | "POS-08-terminal-handoff"
  | "INV-01-evidence-size-over-contract"
  | "INV-02-evidence-manifest-drift"
  | "INV-03-evidence-content-drift"
  | "INV-04-evidence-attempt-drift"
  | "INV-05-utf8"
  | "INV-06-bom"
  | "INV-07-empty"
  | "INV-08-multiple-values"
  | "INV-09-trailing-prose"
  | "INV-10-markdown-fence"
  | "INV-11-duplicate-key"
  | "INV-12-number-unsafe"
  | "INV-13-depth-nodes"
  | "INV-14-schema-error"
  | "INV-15-inline-policy-overflow"
  | "INV-16-resource-policy-metadata-drift"
  | "VAL-01-product-context-exact"
  | "VAL-02-output-only-context-exact"
  | "VAL-03-semantic-error"
  | "VAL-04-warning-only"
  | "VAL-05-sync-throw"
  | "VAL-06-async-reject"
  | "VAL-07-timeout"
  | "VAL-08-malformed-array"
  | "VAL-09-malformed-issue-extra"
  | "VAL-10-code-regex"
  | "VAL-11-pointer-control"
  | "VAL-12-issue-count-overflow"
  | "REC-01-crash-before-schema"
  | "REC-02-schema-record-response-loss"
  | "REC-03-crash-after-schema"
  | "REC-04-crash-before-semantic-fence"
  | "REC-05-fence-response-loss"
  | "REC-06-crash-after-fence-before-call"
  | "REC-07-crash-callback-running"
  | "REC-08-semantic-record-response-loss-committed"
  | "REC-09-semantic-record-response-loss-fence-only"
  | "REC-10-crash-after-semantic-receipt"
  | "REC-11-finalized-response-loss"
  | "REC-12-terminal-replay"
  | "CON-01-two-finalizers-before-schema"
  | "CON-02-two-semantic-fences"
  | "CON-03-cancel-vs-resource"
  | "CON-04-cancel-vs-callback"
  | "CON-05-timeout-vs-callback"
  | "CON-06-finalize-vs-terminal"
  | "CON-07-resource-purge-vs-read"
  | "CON-08-caller-validator-mutation";

type ProductFunctionOutputValidationScheduleStepV1 =
  | "start" | "inspect" | "open-resource" | "yield-chunk"
  | "validate-schema" | "record-schema" | "open-deadline"
  | "fence-semantic" | "invoke-semantic" | "semantic-resolve"
  | "semantic-reject" | "expire" | "cancel" | "record-semantic"
  | "apply-policy" | "record-finalized" | "observe-terminal"
  | "lose-response" | "crash" | "restart" | "purge";

type ProductFunctionSemanticFixtureScriptV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "return";
      issues: readonly Readonly<{
        code: string;
        path: string;
        severity: "error" | "warning";
      }>[];
    }>
  | Readonly<{ kind: "sync_throw" | "async_reject" | "never" }>
  | Readonly<{
      kind: "malformed";
      variant:
        | "not_array" | "sparse_array" | "array_extra_key"
        | "issue_not_plain" | "issue_missing_key" | "issue_extra_key"
        | "code" | "path" | "severity" | "too_many";
    }>;

interface ProductFunctionOutputValidationCaseV1 {
  readonly caseId: ProductFunctionOutputValidationCaseIdV1;
  readonly group: "positive" | "invalid" | "validator" | "recovery" | "concurrency";
  readonly input: Readonly<{
    contractCaseId: "object-closed" | "array-bounded" | "scalar-string";
    descriptorKind: "absent" | "product_function_v1" | "output_only_v1";
    evidenceMutation:
      | "none" | "encoded_bytes_over_contract" | "manifest_digest"
      | "content_digest" | "attempt_ref" | "media_type";
    resultPolicy:
      | Readonly<{ kind: "inline_bounded"; maxEncodedBytes: number }>
      | Readonly<{ kind: "resource"; mediaType: string; maxBytes: number }>;
    sourceUtf8Hex: string;
    semantic: ProductFunctionSemanticFixtureScriptV1;
  }>;
  readonly schedule: readonly ProductFunctionOutputValidationScheduleStepV1[];
  readonly expected: Readonly<{
    terminalCode: ProductFunctionOutputFinalizationTerminalCodeV1 | null;
    completedStage: "source" | "syntax" | "schema" | "semantic" | "policy" | "complete";
    outputKind: "none" | "inline" | "resource";
    providerCalls: 1;
    resourceReads: 0 | 1 | 2;
    schemaCalls: 0 | 1 | 2;
    semanticCalls: 0 | 1;
    stateWrites: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
    terminalWritesByAct009: 0;
    typedValues: 0 | 1;
    expectedReceiptDigest: `sha256:${string}` | null;
    expectedValidatedOutputDigest: `sha256:${string}` | null;
  }>;
}

type ProductFunctionOutputValidationMutantIdV1 =
  | "MUT-01-skip-original-input-recheck"
  | "MUT-02-skip-evidence-crosslink"
  | "MUT-03-trust-provider-object"
  | "MUT-04-json-parse"
  | "MUT-05-skip-local-schema"
  | "MUT-06-semantic-after-schema-fail"
  | "MUT-07-resolve-validator-latest"
  | "MUT-08-product-context-without-input"
  | "MUT-09-output-only-context-with-input"
  | "MUT-10-truncate-semantic-issues"
  | "MUT-11-accept-extra-issue-key"
  | "MUT-12-locale-sort-issues"
  | "MUT-13-warning-is-error"
  | "MUT-14-error-is-warning"
  | "MUT-15-callback-before-fence"
  | "MUT-16-permit-on-replay"
  | "MUT-17-reinvoke-after-crash"
  | "MUT-18-timeout-by-promise-race"
  | "MUT-19-accept-late-callback"
  | "MUT-20-inline-fallback-resource"
  | "MUT-21-republish-resource"
  | "MUT-22-mix-raw-canonical-bytes"
  | "MUT-23-omit-semantic-receipt-digest"
  | "MUT-24-preimage-field-reorder"
  | "MUT-25-last-writer-wins"
  | "MUT-26-terminal-write-in-finalizer"
  | "MUT-27-leak-body-or-stack"
  | "MUT-28-shallow-copy-callback-result";

interface ProductFunctionOutputValidationMutantV1 {
  readonly mutantId: ProductFunctionOutputValidationMutantIdV1;
  readonly killedBy: readonly [
    ProductFunctionOutputValidationCaseIdV1,
    ...ProductFunctionOutputValidationCaseIdV1[],
  ];
}
```

Top-level own keys exact `schemaVersion,fixtureId,source,constants,cases,mutants`；case keys exact `caseId,group,input,schedule,expected`；input/nested variant keys逐字按上面声明。`sourceUtf8Hex` lowercase even hex、最多8192 chars；更大边界只用evidence metadata mutation，避免fixture内嵌16MiB正文。Policy整数必须positive safe且分别不大于65536/2147483648；media type复用WO-006 grammar。Cases exact `56`：positive 8、invalid 16、validator 12、recovery 12、concurrency 8；mutants exact `28`。所有IDs唯一且按第7.2/7.4节顺序。

### 7.2 Exact case IDs与观察矩阵

```text
POS-01-inline-no-semantic
POS-02-inline-product-validator
POS-03-inline-product-warnings
POS-04-inline-output-only-validator
POS-05-resource-no-semantic
POS-06-resource-product-validator
POS-07-canonical-whitespace-diff
POS-08-terminal-handoff

INV-01-evidence-size-over-contract
INV-02-evidence-manifest-drift
INV-03-evidence-content-drift
INV-04-evidence-attempt-drift
INV-05-utf8
INV-06-bom
INV-07-empty
INV-08-multiple-values
INV-09-trailing-prose
INV-10-markdown-fence
INV-11-duplicate-key
INV-12-number-unsafe
INV-13-depth-nodes
INV-14-schema-error
INV-15-inline-policy-overflow
INV-16-resource-policy-metadata-drift

VAL-01-product-context-exact
VAL-02-output-only-context-exact
VAL-03-semantic-error
VAL-04-warning-only
VAL-05-sync-throw
VAL-06-async-reject
VAL-07-timeout
VAL-08-malformed-array
VAL-09-malformed-issue-extra
VAL-10-code-regex
VAL-11-pointer-control
VAL-12-issue-count-overflow

REC-01-crash-before-schema
REC-02-schema-record-response-loss
REC-03-crash-after-schema
REC-04-crash-before-semantic-fence
REC-05-fence-response-loss
REC-06-crash-after-fence-before-call
REC-07-crash-callback-running
REC-08-semantic-record-response-loss-committed
REC-09-semantic-record-response-loss-fence-only
REC-10-crash-after-semantic-receipt
REC-11-finalized-response-loss
REC-12-terminal-replay

CON-01-two-finalizers-before-schema
CON-02-two-semantic-fences
CON-03-cancel-vs-resource
CON-04-cancel-vs-callback
CON-05-timeout-vs-callback
CON-06-finalize-vs-terminal
CON-07-resource-purge-vs-read
CON-08-caller-validator-mutation
```

每个case断言所有Port call counts、ordered trace、stage/receipt keys、typed value physical presence、raw body scan、terminal writes=0。Recovery `REC-06/07/09`必须semantic增量call0且reconcile；`REC-08/10/11/12`callback增量0、Provider增量0。

### 7.3 Independent oracle

- Fixture literal digest由test-local `node:crypto` + independently written `U32/FRAME/OPTIONAL/ref bytes`计算；test不得 import production receipt/preimage helper生成expected。
- Independent semantic issue validator/normalizer写在test内，使用显式descriptor检查、UTF-8 counter、RFC6901 parser与code-unit comparator；candidate output逐字段比较。
- Schema syntax/assertion expected code/path来自 WO-002 accepted fixture/literal receipts；ACT-009 test只断言调用与outer projection，不复制第二parser作为oracle。
- Recording Resource Port按fixture schedule返回fresh chunks、manifest/digest faults；Recording State Port实现本页closed command/result trace，不实现另一业务reducer。它不能声称真实Host/Atomic durability。
- Test对callback input逐own-key、freeze、alias检查；对output-only branch断言`input/functionRef`物理absent。
- Security scan把source bytes中独特canary放入raw input，断言errors/events/receipts/log capture零命中；只允许controlled fixture source字段本身出现。

### 7.4 Exact mutation strength

```text
MUT-01-skip-original-input-recheck
MUT-02-skip-evidence-crosslink
MUT-03-trust-provider-object
MUT-04-json-parse
MUT-05-skip-local-schema
MUT-06-semantic-after-schema-fail
MUT-07-resolve-validator-latest
MUT-08-product-context-without-input
MUT-09-output-only-context-with-input
MUT-10-truncate-semantic-issues
MUT-11-accept-extra-issue-key
MUT-12-locale-sort-issues
MUT-13-warning-is-error
MUT-14-error-is-warning
MUT-15-callback-before-fence
MUT-16-permit-on-replay
MUT-17-reinvoke-after-crash
MUT-18-timeout-by-promise-race
MUT-19-accept-late-callback
MUT-20-inline-fallback-resource
MUT-21-republish-resource
MUT-22-mix-raw-canonical-bytes
MUT-23-omit-semantic-receipt-digest
MUT-24-preimage-field-reorder
MUT-25-last-writer-wins
MUT-26-terminal-write-in-finalizer
MUT-27-leak-body-or-stack
MUT-28-shallow-copy-callback-result
```

Fixture `mutants`必须按上列顺序；每个至少一个named `killedBy`，且test运行一个故意错误的local implementation/adapter证明case确实失败。仅source regex/snapshot text不算kill；source scan只作为额外deny gate。

### 7.5 Exact direct argv

全部 `cwd=/Users/yijunwang/code/prologue`，environment exact `CI=1,NO_COLOR=1`，expected exit `0`；不使用package manager wrapper。

Design/source gate（当前故意失败；owner accepted后把literal `accepted`改true并填actual pins，timeout 60s）：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const accepted=false,pins={};const files=['packages/sdk/src/function/domain/contract.ts','packages/sdk/src/function/domain/schema-validation.ts','packages/sdk/src/function/ports/validator-registry.ts','packages/sdk/src/function/application/validator-attachments.ts','packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/prepare-function.ts','packages/sdk/src/function/application/run-function.ts','packages/sdk/src/model/application/call-model.ts','packages/sdk/src/session/application/operation-service.ts','packages/sdk/src/session/application/resource-service.ts'];if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');for(const p of files){if(!existsSync(p))throw new Error('MISSING:'+p);const h=createHash('sha256').update(readFileSync(p)).digest('hex');if(pins[p]!==h)throw new Error('SHA_DRIFT:'+p)}"]
```

Toolchain gate（60s）：

```json
["node","--input-type=module","--eval","import{execFileSync}from'node:child_process';const eq=(a,b)=>{if(a.trim()!==b)throw new Error(a+' != '+b)};eq(process.version,'v24.14.0');eq(execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--version'],{encoding:'utf8'}),'Version 5.9.3');if(!execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','--version'],{encoding:'utf8'}).startsWith('vitest/4.1.10 '))throw new Error('VITEST_DRIFT')"]
```

Fixture closed-schema gate（60s）：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p='packages/sdk/test/fixtures/item-05/function-invalid-output-v1.json',x=JSON.parse(readFileSync(p,'utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),groups={positive:8,invalid:16,validator:12,recovery:12,concurrency:8},m='MUT-01-skip-original-input-recheck,MUT-02-skip-evidence-crosslink,MUT-03-trust-provider-object,MUT-04-json-parse,MUT-05-skip-local-schema,MUT-06-semantic-after-schema-fail,MUT-07-resolve-validator-latest,MUT-08-product-context-without-input,MUT-09-output-only-context-with-input,MUT-10-truncate-semantic-issues,MUT-11-accept-extra-issue-key,MUT-12-locale-sort-issues,MUT-13-warning-is-error,MUT-14-error-is-warning,MUT-15-callback-before-fence,MUT-16-permit-on-replay,MUT-17-reinvoke-after-crash,MUT-18-timeout-by-promise-race,MUT-19-accept-late-callback,MUT-20-inline-fallback-resource,MUT-21-republish-resource,MUT-22-mix-raw-canonical-bytes,MUT-23-omit-semantic-receipt-digest,MUT-24-preimage-field-reorder,MUT-25-last-writer-wins,MUT-26-terminal-write-in-finalizer,MUT-27-leak-body-or-stack,MUT-28-shallow-copy-callback-result'.split(','),caseKeys=['caseId','group','input','schedule','expected'],inputKeys=['contractCaseId','descriptorKind','evidenceMutation','resultPolicy','sourceUtf8Hex','semantic'],expectedKeys=['terminalCode','completedStage','outputKind','providerCalls','resourceReads','schemaCalls','semanticCalls','stateWrites','terminalWritesByAct009','typedValues','expectedReceiptDigest','expectedValidatedOutputDigest'];if(!keys(x,['schemaVersion','fixtureId','source','constants','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-006'||!keys(x.source,['kind','sensitivity','license'])||!keys(x.constants,['maxValueBytes','maxIssues','issuePathMaxUtf8Bytes','codePattern'])||x.constants.maxValueBytes!==1024||x.constants.maxIssues!==4||x.cases.length!==56||x.mutants.map(v=>v.mutantId).join(',')!==m.join(','))throw new Error('SHAPE');for(const[g,n]of Object.entries(groups))if(x.cases.filter(v=>v.group===g).length!==n)throw new Error('GROUP:'+g);const ids=x.cases.map(v=>v.caseId),raw=JSON.stringify(x);if(new Set(ids).size!==56||new Set(m).size!==28||x.cases.some(v=>!keys(v,caseKeys)||!keys(v.input,inputKeys)||!keys(v.expected,expectedKeys)||!/^(?:[0-9a-f]{2})*$/.test(v.input.sourceUtf8Hex)||v.input.sourceUtf8Hex.length>8192||!Array.isArray(v.schedule))||x.mutants.some(v=>!keys(v,['mutantId','killedBy'])||!Array.isArray(v.killedBy)||v.killedBy.length<1||v.killedBy.some(id=>!ids.includes(id)))||/authorization|bearer|secret|tokenValue|responseBody|endpoint/i.test(raw)||raw.includes('/Users/'))throw new Error('CONTENT')"]
```

Focused Vitest（180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/result-validation.test.ts"]
```

Strict TypeScript（180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/domain/result-validation.ts","packages/sdk/src/function/ports/output-finalizer.ts","packages/sdk/src/function/application/finalize-function-output.ts","packages/sdk/test/item-05/result-validation.test.ts"]
```

Source deny / allowlist gate（60s）：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/result-validation.ts','packages/sdk/src/function/ports/output-finalizer.ts','packages/sdk/src/function/application/finalize-function-output.ts'],s=fs.map(readFileSync).join(String.fromCharCode(10));for(const x of['JSON.parse(','Ajv','zod','resolveUseLease(','attach(','detach(','new Map(','new WeakMap(','Date.now','performance.now','setTimeout(','fetch(','node:fs','node:crypto','repository','settleAttempt','publish('])if(s.includes(x))throw new Error('FORBIDDEN:'+x);if(!s.includes('parseAndValidateJsonValueV1')||!s.includes('validateJsonValueV1'))throw new Error('MISSING_UNIQUE_VALIDATOR')"]
```

Whitespace gate（60s）：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const lf=String.fromCharCode(10),cr=String.fromCharCode(13),tab=String.fromCharCode(9);for(const f of['packages/sdk/src/function/domain/result-validation.ts','packages/sdk/src/function/ports/output-finalizer.ts','packages/sdk/src/function/application/finalize-function-output.ts','packages/sdk/test/fixtures/item-05/function-invalid-output-v1.json','packages/sdk/test/item-05/result-validation.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith(lf)||s.includes(cr)||s.split(lf).some(v=>v.endsWith(' ')||v.endsWith(tab)))throw new Error('WHITESPACE:'+f)}"]
```

### 7.6 Acceptance matrix

| 类别 | 必须证明 |
|---|---|
| owner/source | 五文件之外零diff；schema/registry/resource/Operation/terminal都只经accepted owner |
| positive | 两descriptor kind、semantic absent、warnings、inline/resource全部exact |
| invalid | raw limit/UTF-8/JSON/schema/semantic/policy无typed value、body retained by ref |
| state | every stage same-key replay、different conflict、CAS loser、terminal winner exact |
| cancel/timeout | trusted classify、late work ignored、unknown priority、no unhandled rejection |
| recovery | fence前pure resume；fence无receipt恒reconcile；receipt后callback0；Provider0 |
| security | body/value/schema/input/stack/callback/secret/path扫描零泄漏 |
| mutation | 28 named mutants全杀死；literal preimage独立oracle |

## 8. 失败与恢复

### 8.1 Definition of Done（当前均不可勾选）

- [ ] `DOD-01` BLOCK-01～12全部由唯一owner关闭；shared Contract/Behavior/Plan/README和consumer WOs同步；本页设计=`ready`。
- [ ] `DOD-02` WO-002/003/008及ITEM-03/04/06真实producer `ready / done`；source gate填actual SHA并通过；执行=`ready`后才写代码。
- [ ] `DOD-03` 产品diff恰好第3.3节五文件；denylist、package/lock/node_modules/generated/artifact/evidence/manifest零修改。
- [ ] `DOD-04` finalizer/evidence/read/state/API shapes、closed validation、all cross-links与preimages逐字段一致，无shim/deep import/cast。
- [ ] `DOD-05` original typed input重验、bounded evidence read与 WO-002 schema engine唯一调用链通过；invalid typed value物理absent。
- [ ] `DOD-06` 两semantic descriptor context exact；issue schema/order/overflow/warnings/error、throw/timeout/malformed与redaction全通过。
- [ ] `DOD-07` durable invocation fence证明callback at-most-once；所有crash/response-loss/restart/reattach cases无自动重调或Provider replay。
- [ ] `DOD-08` inline/resource policy无silent fallback/republish；validated output/outer receipt/state/WO-008 result digests exact。
- [ ] `DOD-09` concurrency、CAS/idempotency、terminal/reconcile、cancel/timeout/late work全通过，ACT-009 terminal writes恒0。
- [ ] `DOD-10` FX-006 56 ordered cases、28 mutants、independent oracle与敏感canary扫描全部通过。
- [ ] `DOD-11` 第7.5节七条direct commands exit0；无skip/todo/only；Mock未声称Host/resource durability或callback purity。

### 8.2 Failure handling与不可回滚事实

- Blocker未关闭时产品写入0；本页不允许“先做内存版本”。
- Resource read/schema前失败不产生semantic fence；已发布Provider output resource不可回滚或删除。
- schema receipt/fence/semantic receipt/finalized fact一旦ITEM-04 CAS提交不可覆盖；response loss只inspect/replay exact truth。
- callback side effect不是Runtime可回滚事实。Fence无receipt只能reconcile，不能调用compensation、reattach重跑或把timeout当未执行。
- terminal/result/usage/active-use release由ITEM-04/WO-008处理；ACT-009失败不直接修改这些事实。
- 若实现需要改变public/Port shape、issue/preimage/error、fence/recovery/result policy或allowlist，停止并先修订shared design；不得从实现反推新Contract。

### 8.3 Handoff

- 给WO-008：finalizer input必须增加input use与完整evidence/context；调用者只消费closed output/failure，不读取body或调用validator。
- 给ITEM-03 ACT-010：prepared Attempt output sink必须产生第3.5节 evidence；Provider body只进ITEM-04 resource；Function policy决定sink media/max。
- 给ITEM-03 ACT-011：direct ModelCall只用 `output_only_v1`，复用ITEM-05 schema/issue source与同一durable fence安全规则；不得调用ProductFunction finalizer。
- 给ITEM-04：接受第3.6/3.7节 narrow read/state capabilities并保持Resource/Operation single writer；semantic permit只在new fence response产生。
- 给WO-010：terminal replay读existing validated result，resource/schema/validator calls=0；retry新Operation；reconciliation不能越过fence无receipt。
- 给WO-011/013：Harness/facade只能投影accepted Contract；Mock不允许把callback设成“天然pure”来跳过fencecase。
- 给review/CI：交接只包含scoped Git diff、七条direct command结果和未决blockers；不生成额外结果目录。

## 9. 开工顺序

1. ITEM-05 shared owners先关闭 BLOCK-02/07/08/09/10/11，并同步 Contract/Behavior/Plan/README及受影响WO；accepted值若与本页不同，先重审本页。
2. WO-008、ITEM-03、ITEM-04按 BLOCK-03～06接受byte-equivalent seams与at-most-once recovery；不得由ACT-009实现其source。
3. 等WO-002/003/008、ITEM-03/04/06真实source与tests完成，重算第2.2节/7.5节actual pins；BLOCK-01/12关闭后才把执行状态改ready。
4. 执行者一次只领取本WO，按 domain receipt/issue → type-only Ports → application orchestration → fixture/test顺序创建五文件。
5. 运行第7.5节全部direct argv与scoped `git diff --check`；失败不删case、不弱化fence、不扩大allowlist。
6. Reviewer逐项核对DOD、56 cases、28 mutants、source scan与consumer handoff；全部通过后才关闭本Action。
