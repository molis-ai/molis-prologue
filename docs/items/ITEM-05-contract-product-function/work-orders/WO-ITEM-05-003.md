# WO-ITEM-05-003 semantic validator attachment lifecycle

> 本文件是本 Work Order 的唯一设计入口。真实 owner、generic registry 与 consumer 已完成审计，但 ITEM-05 shared Contract/Plan 尚未形成可实现 fixed point；第 4～8 节冻结的是唯一可接受的最小上游修订目标，不授权执行者先写 wrapper、callback Map或产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-003` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-002` / `BEH-ITEM-05-002`、`BEH-ITEM-05-009` |
| Attachment protocol target | `1` |

**不可开始开发。** ITEM-06 的 generic executable attachment lifecycle已经闭合，但当前 ITEM-05 callback shape、consumer context、descriptor binding、error ownership与 Action allowlist互相矛盾。任何 Runtime现在实现都必须猜 public/Port Contract或创建第二 callback identity owner，因此本页保持 `incomplete / blocked`。

## 0. 当前 blockers 与唯一解锁路径

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-003-01` | ITEM-06 CTR-006只接受 `typeof callback === "function"`；ITEM-05 `SemanticValidator`却是带 `validate` method的object。临时bind/wrapper会改变 `Object.is` identity，缓存wrapper又会创建第二Map/WeakMap owner | ITEM-05 CTR-002 | 把两类semantic validator改为第4.1节callable function types；禁止object callback与adapter wrapper | shared Contract type block、WO-001 descriptor helper target及focused type tests byte-equivalent；same function retry可直接交generic registry |
| `BLOCK-05-003-02` | descriptor允许 `output_only_v1`，但唯一callback context硬编码`functionRef + input`；direct ModelCall没有这些facts，也没有`attemptRef` | ITEM-05 CTR-002；ITEM-03只消费 | 接受第4.1节descriptor-discriminated callbacks/contexts；output-only不伪造function/input，ProductFunction-only不被direct ModelCall调用 | ITEM-05 Contract/Behavior明确两类exact key set、consumer relation与negative type/runtime cases；ITEM-03 WO-011投影一致 |
| `BLOCK-05-003-03` | generic descriptor只有`ref,key,version,fingerprint`，不含semantic `kind`；直接透传caller fingerprint不能证明slot/receipt绑定kind | ITEM-05 CTR-002 | 接受第4.3节 `validatorBindingFingerprint`，generic descriptor fingerprint改为domain binding digest；原callback fingerprint仍是App声明且不被伪装成本地code attestation | Contract冻结preimage/trust claim；independent digest vectors覆盖kind/key/version/original fingerprint任一变化 |
| `BLOCK-05-003-04` | `ContractSemanticValidatorDescriptor`只由WO-001 compiler内部校验，未导出可复用unknown-input helper；ACT-003若自行读accessor/重写regex会成为第二validator owner | ITEM-05 WO-001 / CTR-001 | WO-001导出 `compileContractSemanticValidatorDescriptorV1(unknown)` 或byte-equivalent safe helper，并把ACT-003列为consumer | helper返回detached frozen discriminated descriptor、沿用同一issue/limit规则；WO-001 focused oracle与pins更新 |
| `BLOCK-05-003-05` | compiler允许input Contract携带semantic descriptor，但F-03只有result validator；没有input semantic invocation owner | ITEM-05 CTR-001 compiler | closed rule：`semanticValidator` present只允许 `direction="output"`；input present为stable compiler issue | Contract、Behavior、WO-001/compiler fixture接受exact code/path，source/pins更新；不留“暂不调用”状态 |
| `BLOCK-05-003-06` | ACT-003位于ACT-004之前，无法查询Contract exists/state/direction/declared descriptor；attach orphan是否允许未定义，若强查会与ACT-004形成cycle | ITEM-05 Plan/CTR-002 | 接受第4.4节registry-only semantics：attach可先于durable definition，仅作exact slot binding；真正use必须由后续frozen Contract exact descriptor驱动 | Contract明确attach不证明definition存在/active；resolve caller只能提交accepted frozen descriptor；不存在latest lookup |
| `BLOCK-05-003-07` | CTR-002把 lifecycle errors与`VALIDATOR_THREW/TIMEOUT`混在一起；ACT-003没有Clock、deadline或callback invocation output，无法拥有后两者 | ITEM-05 Plan/CTR-002/Behavior | ACT-003只拥有attach/resolve/detach与missing/mismatch/duplicate映射；WO-009拥有调用、issue validation、throw/timeout/cancel/late result | Plan owner matrix和prerequisites明确；WO-009加入accepted Clock/deadline source且不创建第二registry |
| `BLOCK-05-003-08` | shared API只有旧shape `attachValidator`，没有internal resolve/use-lease/detach surface；hot replacement、ABA guard与restart reattach调用者不明 | ITEM-05 CTR-002 | 接受第4.1/4.2节：public protocol 1只保留exact typed attach且不暴露detach/hot replace；internal lifecycle Port供Runtime composition与WO-008使用 | Contract列出exact public member和internal methods；replacement在protocol 1只能new Runtime，未来public detach须breaking review；WO-009只接收typed lease，generic registry不直接公开 |
| `BLOCK-05-003-09` | ITEM-06 `ADMIN_INPUT_INVALID/ATTACHMENT_*`到 ITEM-05 `CONTRACT_INVALID/VALIDATOR_*`的trigger、retry/recovery、safe issue/error shape与factory owner未冻结；version/kind drift是否算fingerprint mismatch不明 | ITEM-05 CTR-002 | 接受第4.5节一一映射和precedence；增加唯一`CONTRACT_VALIDATOR_ATTACHMENT_INVALID` issue并指定本Action窄error factory或ITEM-05共享factory唯一owner | shared Contract error table、enumerable shape、path、redaction与test vectors exact；无raw generic error/cause透传 |
| `BLOCK-05-003-10` | Plan声明FX-ITEM-05-003，但ACT-003 output/placeholder allowlist没有fixture；同时ACT-003未列实际消费的ITEM-05 ACT-001、ITEM-06 ACT-001与ITEM-02 ACT-001 SHA | ITEM-05 Plan | 给ACT-003添加三个direct source predecessors与FX-003 path；allowlist变为第6.2节四文件 | Plan row、stable fixture table、focused validation ID一致；WO-001/002受影响pins逐项review，不静默漂移 |
| `BLOCK-05-003-11` | ITEM-06 WO-006仍blocked；`attachment-registry.ts`、fixture与Admin errors/exact-ref source均不存在 | ITEM-06 WO-001/006 | 只完成各自accepted allowlist，不由ITEM-05复制 | WO-001/006 `ready / done`，source/tests通过，并在本页追加actual source SHA；这是execution blocker，不替代其他design修订 |
| `BLOCK-05-003-12` | BEH-002要求validator missing在Provider call前拒绝，但Plan让WO-007与WO-009消费ACT-003，真正Provider dispatch owner WO-008却没有lease seam；prepare时resolve后丢弃会有detach TOCTOU，provider后再resolve又已产生外呼 | ITEM-05 Plan / CTR-005 / Behavior；WO-007/008/009只消费 | 接受single resolve owner：WO-008在每次run的Provider call前用frozen output Contract descriptor resolve一次，stack-held lease随该call传给WO-009；WO-007不持有/持久化lease，WO-009不重新resolve | Plan给ACT-008 direct ACT-003 prerequisite/input并从ACT-007移除callback availability claim；Contract冻结internal handoff，missing/mismatch时Provider call 0，resolve先于detach则该run可继续，detach先则deny |

解锁顺序固定：先由 ITEM-05 owners关闭 `01～10、12` 并同步 Contract/Behavior/Plan及受影响WO pins，再复审本页第4～8节；设计才可改为`ready`。随后关闭execution-only `11`：等待WO-001与ITEM-06 WO-001/006真实source accepted并补pins，执行状态才可改为`ready`。若上游接受的API/preimage与本页target不等价，不能status-only解锁，必须重审。

## 1. 功能与目标

### 1.1 真实职责

本 Action只把 ITEM-05 semantic validator callable绑定到当前Runtime唯一 ITEM-06 executable attachment registry：

- App/Runtime composition提交 exact Contract ref、semantic descriptor与opaque callable；
- ITEM-05安全编译descriptor，生成kind-bound generic descriptor并委托唯一registry attach；
- 后续consumer以同一exact facts取得process-local use lease；
- lifecycle owner用current receipt guard detach，关闭detach→reattach ABA；
- restart registry为空，durable Contract仍可查询，但exact reattach前resolve稳定missing。

它不调用semantic validator。Schema-valid output、original input、安全context、deadline/cancel、issue normalization与callback error属于WO-009；这样ACT-003没有Clock/Operation/Provider/terminal owner，也不会把lifecycle和execution state混在一起。

### 1.2 用户结果

- Contract definition可持久化descriptor而不持久化JS function；Runtime启动时按exact revision重新挂载。
- same descriptor + same function identity是安全retry；different function不silent replace，version/fingerprint/kind drift不误命中。
- 已发use lease保持旧callable identity；随后detach只影响future resolve。Restart不会伪恢复callback。
- public/domain error只含safe code/ref/retry/recovery；callback body/name/stack、descriptor text、runtime ID与private closure不泄漏。

### 1.3 明确非目标

- 不实现Contract compiler/schema validation/Admin CRUD/repository/freeze；不查询definition exists/current/latest。
- 不执行callback，不验证returned issues，不处理throw/reject/timeout/cancel或transform output。
- 不创建第二Map/WeakMap/cache/registry、callback wrapper/bind、lease manager、timer、Clock或background cleanup。
- 不持久化callback/use lease/receipt/runtime ID，不写Store/file/Host/Event/Operation/ResultResource。
- 不声明callback fingerprint是Runtime验证的code attestation；App负责提供真实content identity，Runtime只验证lexical并绑定descriptor facts。
- 不新增public facade/package export/API report/dependency、产品schema/entity、compat或额外结果目录。

## 2. 必要背景与系统边界

### 2.1 产品与架构来源

本任务支撑`F-01`启动重挂与`F-03` input-aware result validator，但只交付process attachment lifecycle。全局调用链仍是 `App adapter → public facade → application → Port → Host/Provider → receipt/event`；ITEM-06 registry是process-local generic primitive，不是Host authority。Domain callback可通过自身closure触碰外界，Runtime不能从function object证明pure；本任务只保证不向它注入Runtime/Host/Tool/Store/secret/path能力且自身不调用。

### 2.2 当前 source pins

这些SHA是审计时source truth，不是执行许可。上游修订必然改变其中部分；解锁时必须逐项review并替换literal，禁止相近ID或自动接受漂移。

| Source | 当前事实 | SHA-256（hex） |
|---|---|---|
| `docs/product/requirements.md` | `F-01/F-03` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | startup reattach、layer/Host/single-owner边界 | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `docs/items/ITEM-05-contract-product-function/plan.md` | spec `1.0.0-rc.2`；当前ACT/fixture gap | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `docs/items/ITEM-05-contract-product-function/contract.md` | Contract `1.0.0-rc.2`；当前callback/context/error gap | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `docs/items/ITEM-05-contract-product-function/behavior.md` | Behavior `1.0.0-rc.2` | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `WO-ITEM-05-001.md` | descriptor/compiler design `ready / blocked` | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` |
| `WO-ITEM-05-002.md` | value validator design `ready / blocked` | `18587a1eee5d415ace855899de7bb60c58ffdfe063dfef0fc20e6b22289de682` |
| `docs/items/ITEM-06-admin-registry/contract.md` | Contract `1.0.0-rc.7`；generic descriptor/registry/preimages | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` |
| `docs/items/ITEM-06-admin-registry/behavior.md` | Behavior `1.0.0-rc.8`；attachment/restart/race | `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` |
| `WO-ITEM-06-001.md` | exact-ref/Admin error design `ready / blocked`；source尚不存在 | `ebc8d7562dae2e991669d1ac6e1f5d86b60c53da7ad46a2c38bc11b0a72b1fb0` |
| `WO-ITEM-06-006.md` | generic registry design `ready / blocked`；页内旧rc引用须由其owner复核 | `2840c13a18b876ffaebcbb81a11d022d1161fb9185d1bfb64139c14b7ac8644c` |
| `packages/sdk/src/kernel/sha256.ts` | accepted唯一同步SHA | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |
| `WO-ITEM-05-007.md` | immediate prepare consumer placeholder `incomplete / blocked` | `974f4db4721e814a9c358801785ce86a367a8861c955b1e1a5e3c337ace742d8` |
| `WO-ITEM-05-008.md` | run/pre-Provider lease owner placeholder `incomplete / blocked` | `8f6c62ef42c081714b2f0f260e3da8beb62c61fcdd5b8da8e1b2fa50a11c8303` |
| `WO-ITEM-05-009.md` | semantic invocation owner placeholder `incomplete / blocked` | `76982423557128e0fb6c04947c91b298e58ec3a909f8f3670c970797e4fa78b1` |
| `WO-ITEM-05-011.md` | harness consumer placeholder `incomplete / blocked` | `f6aba8592f383e4e7c013a48c11748d536f399651e0f70e661a3d1157828d91d` |
| `WO-ITEM-05-013.md` | public facade consumer placeholder `incomplete / blocked` | `8aef4b953c42ff2b752278d58a459838d4e69a0d23829d0d6290d7ade0148eb5` |
| `ITEM-03/WO-ITEM-03-011.md` | direct ModelCall output-only consumer placeholder `incomplete / blocked` | `14af284a6837a119e71a8cfa7c320157106edf5c40cdd4957fd4ccfde7626022` |

### 2.3 当前真实source truth

- `packages/sdk/src/function/`、`packages/sdk/test/item-05/`、`packages/sdk/test/fixtures/item-05/`均不存在；WO-001/002尚未执行。
- `packages/sdk/src/kernel/admin/attachment-registry.ts`、ITEM-06 attachment fixture/test与其前置Admin source均不存在；WO-006仍blocked。
- 当前仓库没有可安全复用的semantic callback adapter、domain registry Port、ITEM-05 error factory或FX-003。
- 历史SDK、ITEM-03 candidate、PromptBuilder或其他domain attachment只能证明consumer need，不能成为source truth。

### 2.4 真实直接上下游

| 关系 | 唯一owner | 本任务消费/提供 |
|---|---|---|
| descriptor upstream | WO-001 / ITEM-05 CTR-001 | discriminated descriptor与safe unknown-input helper（当前缺） |
| registry upstream | ITEM-06 CTR-006 / WO-006 | one process registry、callable identity、attach/resolve/detach、receipt/lease preimages |
| identity/hash upstream | ITEM-02 ACT-001 | Host-minted runtime identity只由composition交给registry；本Action只直接消费accepted sync SHA用于binding digest |
| ref/error upstream | ITEM-06 ACT-001 | `validateExactRef(...,"contract")`与generic `AdminError` code；本Action不重写ref grammar/error parser |
| prepare consumer | WO-007 | 只冻结exact Contract descriptor/fingerprint到prepared truth；target不resolve、不持有callback/lease |
| direct resolve owner | WO-008 | 每个run在Provider call前exact resolve一次并stack-hold lease；missing/mismatch时Provider call 0 |
| invocation consumer | WO-009 | 只接收WO-008 lease，用schema-valid output + original input/context + deadline调用；处理issues/throw/timeout且不重新resolve |
| test/public consumers | WO-011/013 | harness parity与public `attachValidator`投影；不取得generic registry handle |
| external consumer | ITEM-03 WO-011 | 只用`output_only_v1` via future ITEM-05 output validation Port，不伪造ProductFunction context |

WO-007/008/009/011/013当前都是placeholder `incomplete / blocked`；它们不是本任务source，但其真实调用需求证明第0节缺口不能忽略。

## 3. 架构位置与调用链

### 3.1 Conditional target调用链

```text
Runtime composition（持有唯一 ITEM-06 registry；App不可mint runtime ID）
→ future Contract facade attachValidator
→ ValidatorAttachmentLifecycleService（本Action application）
→ compileContractSemanticValidatorDescriptorV1（WO-001唯一规则）
→ validatorBindingFingerprint（本Action唯一domain binding）
→ ValidatorAttachmentRegistryPort（本Action窄Port）
→ injected ITEM-06 ExecutableAttachmentRegistry
→ process-local attachment receipt

WO-007 prepared truth（只含exact output Contract ref/descriptor/fingerprint）
→ WO-008 starts one run and loads the frozen descriptor
→ lifecycle.resolveUseLease before Provider call
→ ITEM-06 current-generation lease + original callable（held on this run stack）
→ ITEM-03 ModelCall / Provider dispatch
→ WO-002 schema-valid output
→ WO-009 deadline/cancel + held callback invocation（no re-resolve）
→ safe semantic issues / Function output result
```

本Action不查询Contract repository。Attach receipt只证明“当前Runtime slot已绑定 exact descriptor facts与function identity”，不证明Contract存在/active/output或已被Admin commit。真正use由后续accepted exact Contract snapshot/guard提供descriptor；任何orphan slot在process退出时自然消失。

### 3.2 模块owner

| Conditional file | 唯一职责 | 永久禁止 |
|---|---|---|
| `function/ports/validator-registry.ts` | ITEM-05 lifecycle Port/types；隐藏generic registry与callable correlation | Map/WeakMap、callback wrapper/invocation、Store、Clock、public facade |
| `function/application/validator-attachments.ts` | safe ref/descriptor compile、binding digest、generic mapping、唯一narrow lifecycle error factory、receipt/error projection | Contract lookup/Admin write、callback execute、timeout、global state |
| `fixtures/item-05/attachment-restart-v1.json` | closed literal binding/receipt/lease/race/restart oracle | function源码、body/secret/path、production-derived expected |
| `test/item-05/validator-attachment.test.ts` | independent digest/error/call-order/mutation test | 第二production registry、Host/durability claim、修改upstream fixture |

该四文件owner只有在BLOCK-10的Plan修订accepted后成立；当前实现allowlist尚未成立。

## 4. 技术逻辑（conditional target，未accepted）

### 4.1 Required shared callback types

ITEM-05 shared Contract必须以callable discriminated types替换当前object method；exact target：

```ts
export type ContractSemanticValidatorDescriptor =
  | Readonly<{
      kind: "product_function_v1";
      key: string;
      version: string;
      fingerprint: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "output_only_v1";
      key: string;
      version: string;
      fingerprint: `sha256:${string}`;
    }>;

export interface ValidationIssue {
  readonly code: string;
  readonly path: string;
  readonly severity: "error" | "warning";
}

export type ProductFunctionSemanticValidatorV1<TInput, TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    input: Readonly<TInput>;
    context: Readonly<{
      consumer: "product_function";
      functionRef: ExactRef<"product-function">;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      modelResolution: ModelResolutionReceipt;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type OutputOnlySemanticValidatorV1<TOutput> =
  (input: Readonly<{
    output: Readonly<TOutput>;
    context: Readonly<{
      consumer: "model_call" | "product_function";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      modelResolution: ModelResolutionReceipt;
      signal: AbortSignal;
    }>;
  }>) => Promise<readonly ValidationIssue[]>;

export type ValidatorAttachmentInputV1<TInput, TOutput> =
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: Extract<ContractSemanticValidatorDescriptor, {
        kind: "product_function_v1";
      }>;
      validator: ProductFunctionSemanticValidatorV1<TInput, TOutput>;
    }>
  | Readonly<{
      contractRef: ExactRef<"contract">;
      descriptor: Extract<ContractSemanticValidatorDescriptor, {
        kind: "output_only_v1";
      }>;
      validator: OutputOnlySemanticValidatorV1<TOutput>;
    }>;
```

Shared `ContractApi`中只替换现有attachment member，其他member不变；protocol 1 exact public member为：

```ts
export interface ContractApi {
  attachValidator<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): Promise<ValidatorAttachmentReceiptV1>;
}
```

Protocol 1没有public `detachValidator`或hot-replace。App要替换callback必须创建new Runtime并按startup reattach；internal detach只供当前Runtime composition的有序dispose与本Port的ABA验收。未来若产品需要process内hot-replace，必须先新增public lifecycle Contract/version，不能让facade deep-import本Port。

`signal`由WO-009 invocation owner创建/触发；ACT-003只保存同一function reference，不创建signal或调用。Callable signature是App的typed declaration，不是Runtime可反射验证的安全证明；Runtime只验证`typeof validator === "function"`。

`ValidationIssue` response约束必须由WO-009冻结并执行：closed own keys、code regex、RFC6901 path≤256 UTF-8 bytes、severity union、maxIssues、stable ordering、no value/schema/cause。ACT-003不提前验证callback返回。

### 4.2 Required lifecycle Port

```ts
/** 只用于传入generic registry的contravariant-safe opaque erasure；从不直接调用。 */
export type SemanticValidatorCallableV1 =
  (...args: never[]) => Promise<readonly ValidationIssue[]>;

export type ValidatorUseLeaseV1 =
  | Readonly<{
      descriptor: Extract<ContractSemanticValidatorDescriptor, {
        kind: "product_function_v1";
      }>;
      contractRef: ExactRef<"contract">;
      attachmentReceiptDigest: `sha256:${string}`;
      leaseDigest: `sha256:${string}`;
      validator: ProductFunctionSemanticValidatorV1<unknown, unknown>;
    }>
  | Readonly<{
      descriptor: Extract<ContractSemanticValidatorDescriptor, {
        kind: "output_only_v1";
      }>;
      contractRef: ExactRef<"contract">;
      attachmentReceiptDigest: `sha256:${string}`;
      leaseDigest: `sha256:${string}`;
      validator: OutputOnlySemanticValidatorV1<unknown>;
    }>;

export interface ValidatorAttachmentReceiptV1 {
  readonly definitionRef: ExactRef<"contract">;
  readonly descriptor: ContractSemanticValidatorDescriptor;
  readonly attachedAtRuntimeInstanceId: string;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ValidatorAttachmentLifecyclePort {
  attach<TInput, TOutput>(
    input: ValidatorAttachmentInputV1<TInput, TOutput>,
  ): ValidatorAttachmentReceiptV1;
  resolveUseLease(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
  }>): ValidatorUseLeaseV1;
  detach(input: Readonly<{
    contractRef: ExactRef<"contract">;
    descriptor: ContractSemanticValidatorDescriptor;
    expectedAttachmentReceiptDigest: `sha256:${string}`;
  }>): void;
}
```

具体validator可安全赋给`(...args: never[])`，不会因`strictFunctionTypes`把具体input错误扩宽成`unknown`。`resolveUseLease`后唯一允许的type correlation位于`validator-attachments.ts`：先复验caller descriptor、domain binding、generic descriptor/receipt/lease完全一致，再按原descriptor `kind`把同一`lease.callback` reference投影为对应typed `validator`；不得`as any`、wrapper/bind或在验证前cast。Focused test对两kind同时断言`Object.is(returned.validator, attached.validator)`与错误kind无法取得lease。

三方法input都必须是ordinary plain closed object，拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/coercion。Own-key与字段validation order exact：attach=`contractRef,descriptor,validator`；resolve=`contractRef,descriptor`；detach=`contractRef,descriptor,expectedAttachmentReceiptDigest`。`contractRef`只调用accepted `validateExactRef(input,"contract")`；descriptor只调用WO-001 helper；expected digest exact lowercase SHA。任何local invalid在hash/generic call前结束。

Attach receipt own enumerable keys exact `definitionRef,descriptor,attachedAtRuntimeInstanceId,receiptDigest`；typed use lease各branch exact `descriptor,contractRef,attachmentReceiptDigest,leaseDigest,validator`；detach exact返回`undefined`。Outer/ref/descriptor metadata均fresh detached recursively frozen且不alias caller/generic object，所有digest exact lowercase SHA；opaque validator保持同一identity且不freeze。禁止额外generic descriptor、binding fingerprint、runtime ID出现在use lease。

Port implementation只包装Runtime composition注入的唯一
`ExecutableAttachmentRegistry<"contract", SemanticValidatorCallableV1>`。它不得实例化registry、保存function→wrapper correlation、暴露generic registry或跨runtime复用lease。Public `attachValidator`只把sync receipt包成Promise；sync lifecycle本身不创建async unknown window。Protocol 1不暴露public detach；internal detach必须存在以完成Runtime dispose并验收ABA。

### 4.3 Domain binding与generic preimages

`UTF8`无BOM，`FRAME(x)`为u32 big-endian length后接bytes。原descriptor `fingerprint`是App提供的implementation/content identity声明；Runtime只验证lowercase SHA lexical，不读取function text或声称attest code。

```text
validatorBindingFingerprint = SHA256(
  UTF8("prologue-contract-semantic-validator-binding-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(originalFingerprint))
)

genericDescriptor = {
  ref: contractRef,
  key,
  version,
  fingerprint: validatorBindingFingerprint
}
```

随后完全复用ITEM-06 accepted bytes，不创建domain第二receipt：

```text
descriptorBytes = UTF8("prologue-admin-attachment-descriptor-v1\0")
  || FRAME(canonicalExactRefBytes(contractRef, "contract"))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(validatorBindingFingerprint))

generic receiptDigest / leaseDigest = exact CTR-ITEM-06-006 preimages
```

ITEM-05 public receipt的`receiptDigest` exact等于generic receipt digest；`definitionRef=generic.ref`、`attachedAtRuntimeInstanceId=generic.runtimeInstanceId`，descriptor投影回原四字段。Use lease隐藏runtimeInstanceId与binding fingerprint，只返回原descriptor、generic receipt/lease digests与same callable reference。任一kind/key/version/original fingerprint变化必须改变binding与generic receipt；callback object identity不进digest。

### 4.4 Control order与state

#### Attach

1. closed-validate call wrapper、exact Contract ref与descriptor via accepted helpers；validator须callable。任何失败generic registry calls=0。
2. 计算binding fingerprint与fresh generic descriptor；无Contract repository/read。
3. generic `attach`恰好一次；same function retry返回original receipt，different function duplicate，binding drift mismatch。
4. 复验generic receipt exact descriptor/ref/digest shape；投影fresh frozen ITEM-05 receipt。

#### Resolve

1. 只接受future frozen Contract use提供的exact ref+persisted descriptor；compile/copy并重算binding。
2. generic `resolveUseLease`恰好一次；missing/mismatch按第4.5节映射。
3. 复验lease绑定same generic descriptor/current receipt，返回fresh frozen domain metadata与原callable。不得调用validator。

#### Detach

1. safe compile descriptor、重算binding、验证expected digest。
2. generic `detach`恰好一次；current exact成功，missing/mismatch映射。
3. 不撤销已发lease；不保留domain tombstone/cache。后续reattach由generic new generation决定。

本Action自身无state；唯一slot/generation/lease sequence都在ITEM-06 registry。Attach允许orphan exact ref，因为不读durable truth；orphan receipt不是Contract use proof。WO-008只有在accepted active output Contract snapshot的descriptor exact相等后才能在Provider call前resolve；WO-009只调用该run已持有的lease。

### 4.5 Error mapping与precedence target

| Priority / trigger | ITEM-06 source | ITEM-05 stable code | retry / recovery | effect |
|---:|---|---|---|---|
| 1 wrapper/ref/descriptor/callback/digest invalid | accepted local helper拒绝；generic call 0 | `CONTRACT_INVALID` + one `CONTRACT_VALIDATOR_ATTACHMENT_INVALID` issue | `never / fix_input` | slot/counter 0 |
| 2 accepted helper/generic contract或binding/hash/receipt/lease shape内部矛盾 | unexpected `ADMIN_INPUT_INVALID`、`CONTRACT_MISMATCH`或local invariant | `CONTRACT_MISMATCH` | `never / contract_review` | 不返回domain result；若generic已linearize则不伪造rollback |
| 3 exact slot absent on resolve/detach | `ATTACHMENT_MISSING` | `VALIDATOR_MISSING` | `after_reattach / reattach` | slot unchanged |
| 4 version/original fingerprint/kind/binding/current receipt drift | `ATTACHMENT_MISMATCH` | `VALIDATOR_FINGERPRINT_MISMATCH` | `after_reattach / reattach` | existing slot unchanged |
| 5 exact descriptor occupied by different function | `ATTACHMENT_DUPLICATE` | `VALIDATOR_DUPLICATE` | `never / reattach` | existing callback unchanged |

Input validation按 wrapper own-key order → `contractRef` via accepted `validateExactRef` → descriptor `kind,key,version,fingerprint` via WO-001 helper → callable或detach digest → binding顺序；safe issue path只指最早字段，不含值。不可安全枚举的wrapper/proxy path=`""`；missing/extra/field invalid用对应RFC 6901 path。Generic error只按closed `code`映射，不按message/cause判断。

`CONTRACT_INVALID` enumerable own keys exact `code,retry,recovery,issueRefs`，`issueRefs`为frozen singleton `{code:"CONTRACT_VALIDATOR_ATTACHMENT_INVALID",path}`。其余四lifecycle errors与`CONTRACT_MISMATCH` enumerable own keys exact `code,retry,recovery,contractRef`，其中`contractRef`是fresh frozen validated exact ref。所有error均`message===code`、`name/message` non-enumerable、`stack=undefined`，无cause/key/version/fingerprint/runtime ID/receipt/lease/callback/body/value。`VALIDATOR_THREW/TIMEOUT`不在本Action产生。

### 4.6 Concurrency、cancel、crash、restart与security

- 三方法sync且无I/O；outer cancel在call前为0 effect，sync return后事实已linearize，不伪造rollback/timeout。
- attach/attach、resolve/detach、detach/reattach ABA完全继承同一ITEM-06 registry顺序；domain wrapper不得在generic call前后保留可竞争state。
- return前process crash使整个registry/receipt/lease丢失；restart new runtime registry为空，resolve missing，exact reattach产生new receipt。Durable Contract不删除。
- issued lease只供当前pre-dispatch validation call；detach不改写。WO-009 callback timeout/cancel后late result丢弃，不能回到registry重放或自动detach。
- callback opaque：不读name/length/prototype/keys/toString，不bind/freeze/clone/hash/serialize/call。Error/log/fixture无function/private marker。
- App code可在closure内部自行I/O；本Contract不声称sandbox或purity enforcement。Product安全依赖App信任与WO-009 capability-minimal input，不以Mock伪证。

## 5. Contract（当前未accepted）

### CTR-ITEM-05-002

**Surface：** 条件目标为callable discriminated semantic validator types、`ValidatorAttachmentLifecyclePort`与`validatorBindingFingerprint` mapping；底层只消费每Runtime唯一ITEM-06 registry。本Action不拥有callback invocation、semantic result normalization或public registry handle。

**输入 / 输出：** exact Contract ref + compiled descriptor + same opaque function → sync frozen attach receipt；public facade只把该receipt包成Promise。Exact frozen-use ref/descriptor → sync process-local typed use lease；exact descriptor/current receipt digest → internal sync detach。Attach不查询或证明durable Contract存在；use caller必须另持accepted active output Contract truth。

**稳定错误：** lifecycle只产生`CONTRACT_INVALID`、`CONTRACT_MISMATCH`、`VALIDATOR_MISSING`、`VALIDATOR_FINGERPRINT_MISMATCH`、`VALIDATOR_DUPLICATE`，trigger/precedence/retry/recovery按第4.5节。`VALIDATOR_THREW/TIMEOUT`归WO-009，未完成owner修订前CTR-002不闭合。

**Mock / 消费方：** focused test使用accepted production generic registry与synthetic function A/B；WO-008直接resolve、WO-009消费typed lease，WO-011/013与ITEM-03 output-only Port消费domain attachment surface。WO-007只冻结descriptor truth。Mock不声称Host identity authenticity、callback content attestation/purity、durability、timeout preemption或跨process lease。

**版本：** attachment/binding protocol `1`，generic registry protocol `1`。改变callback object/function representation、descriptor kind/context、binding domain/preimage、generic mapping、error trigger、orphan attach、linearization、detach guard或restart语义均为breaking/security review。当前shared Contract未投影，故本Contract仍未accepted。

## 6. 行为与边界

### 6.1 Conditional behavior matrix

| 类别 | 场景 | exact target |
|---|---|---|
| Happy | product-function/output-only function各attach→resolve→detach | kind-bound receipt/lease exact；callback calls=0；detach后resolve missing |
| Safe retry | same descriptor + same function repeated/interleaved | same receipt；generation一次；domain hash calls deterministic |
| Duplicate | same descriptor + different function | `VALIDATOR_DUPLICATE`；old function仍resolve；no wrapper/replace |
| Mismatch | kind/version/original fingerprint drift | binding changes；stable fingerprint mismatch；old slot不泄漏/替换 |
| Orphan | exact ref尚无durable Contract | attach receipt可成功但不是use proof；later frozen mismatch/absent不能invoke |
| Lease/detach | resolve first then detach；detach first then resolve | old lease retained/new resolve missing；或resolve missing |
| ABA | detach old→reattach same descriptor/new function→old detach | new receipt；old guard mismatch；new function保留 |
| Restart | durable descriptor存在、new registry empty | resolve missing；exact reattach后new runtime receipt |
| Cancel/timeout | lifecycle call前/后cancel | pre-call 0；post-return process fact；本Action无timeout |
| Redaction | function/Proxy/private marker | error/receipt/log/fixture无marker/function text/stack；trap safe mapping |

### 6.2 当前唯一write裁决

**当前design incomplete时产品write allowlist为空。** 不得创建以下candidate文件。

BLOCK-10 accepted后，唯一conditional allowlist为：

1. `packages/sdk/src/function/ports/validator-registry.ts`
2. `packages/sdk/src/function/application/validator-attachments.ts`
3. `packages/sdk/test/fixtures/item-05/attachment-restart-v1.json`
4. `packages/sdk/test/item-05/validator-attachment.test.ts`

### 6.3 永久denylist

- `contract.ts`、`schema-validation.ts`、其他ITEM-05 source/test/fixture、其他Item、docs、examples、scripts、native/Host/Store/Provider。
- ITEM-06 registry/error/exact-ref/SHA source；缺export必须由其owner修订，不复制。
- package/lock/tsconfig/export/API report/generated bundle/coverage/cache。
- second Map/WeakMap/registry/error ledger、callback wrapper/bind/cache、Clock/timer/signal creator、semantic invocation、Contract repository/latest lookup。
- callback serialization/function text、产品schema/entity、真实正文/secret/path。

## 7. 验收目标（BLOCK-10 accepted后生效）

### 7.1 FX-ITEM-05-003 closed schema

Top-level own keys exact为`schemaVersion,fixtureId,descriptors,attachCases,useDetachCases,restartCases,invalidCases`；`schemaVersion=1`、`fixtureId="FX-ITEM-05-003"`。

```ts
interface ValidatorAttachmentFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-003";
  readonly descriptors: readonly Readonly<{
    descriptorId: string;
    contractRef: Readonly<{ kind: "contract"; id: string; revision: number }>;
    kind: "product_function_v1" | "output_only_v1";
    key: string;
    version: string;
    fingerprint: `sha256:${string}`;
    expectedBindingFingerprint: `sha256:${string}`;
  }>[];
  readonly attachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    firstDescriptorId: string;
    retryDescriptorId: string;
    firstCallbackLabel: "validator-a" | "validator-b";
    retryCallbackLabel: "validator-a" | "validator-b";
    relation: "same" | "different-callback" | "kind-drift" |
      "version-drift" | "fingerprint-drift";
    expected: "SUCCESS" | "VALIDATOR_DUPLICATE" |
      "VALIDATOR_FINGERPRINT_MISMATCH";
    expectedReceiptDigest?: `sha256:${string}`;
  }>[];
  readonly useDetachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    descriptorId: string;
    initialCallbackLabel: "validator-a" | "validator-b";
    reattachCallbackLabel?: "validator-a" | "validator-b";
    order: "resolve-then-detach" | "detach-then-resolve" |
      "detach-reattach-old-detach" | "two-resolves";
    expectedResolve: readonly ("SUCCESS" | "VALIDATOR_MISSING")[];
    expectedDetach: readonly ("SUCCESS" |
      "VALIDATOR_FINGERPRINT_MISMATCH")[];
    expectedAttachmentReceiptDigests: readonly `sha256:${string}`[];
    expectedLeaseDigests: readonly `sha256:${string}`[];
  }>[];
  readonly restartCases: readonly Readonly<{
    caseId: string;
    descriptorId: string;
    oldRuntimeInstanceId: string;
    newRuntimeInstanceId: string;
    callbackLabel: "validator-a" | "validator-b";
    reattach: boolean;
    expected: "VALIDATOR_MISSING" | "SUCCESS";
    expectedReceiptDigest?: `sha256:${string}`;
    expectedLeaseDigest?: `sha256:${string}`;
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    method: "attach" | "resolveUseLease" | "detach";
    target: "wrapper" | "contractRef" | "descriptor" | "callback" |
      "expectedAttachmentReceiptDigest";
    variant: "missing" | "extra" | "accessor" | "inherited" |
      "proxy-throw" | "kind" | "key" | "version" | "fingerprint" |
      "ref" | "non-callable" | "receipt-digest";
    expectedCode: "CONTRACT_INVALID";
    expectedIssuePath: string;
    expectedGenericCalls: 0;
  }>[];
}
```

Fixture literal baseline固定：所有descriptor使用ref `{kind:"contract",id:"validator.fixture",revision:7}`与key `semantic.main`。`product-base`为kind `product_function_v1`、version `1`、fingerprint `sha256:` + 64个`1`；`output-kind-drift`只把kind改为`output_only_v1`；`product-version-drift`只把version改为`2`；`product-fingerprint-drift`只把fingerprint hex改为64个`2`。Runtime IDs只用`runtime-fixture-a`与restart new instance `runtime-fixture-b`。每个case创建fresh registry；不同case不共享counter或slot。

Counts exact：descriptors `4`、attachCases `6`、useDetachCases `6`、restartCases `2`、invalidCases `12`。各数组顺序与ID exact：

```text
descriptors:
product-base,output-kind-drift,product-version-drift,product-fingerprint-drift

attachCases:
product-same-callback,output-same-callback,product-different-callback,kind-drift,version-drift,fingerprint-drift

useDetachCases:
product-two-resolves,output-two-resolves,product-resolve-then-detach,product-detach-then-resolve,product-aba,output-aba

restartCases:
restart-missing,restart-reattach

invalidCases:
wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,fingerprint-invalid,callback-non-callable,receipt-digest-invalid
```

Attach rows全部使用`runtime-fixture-a`，exact关系为：

| caseId | first → retry descriptor | callback | relation | expected |
|---|---|---|---|---|
| `product-same-callback` | product-base → product-base | a → a | same | SUCCESS |
| `output-same-callback` | output-kind-drift → output-kind-drift | a → a | same | SUCCESS |
| `product-different-callback` | product-base → product-base | a → b | different-callback | VALIDATOR_DUPLICATE |
| `kind-drift` | product-base → output-kind-drift | a → a | kind-drift | VALIDATOR_FINGERPRINT_MISMATCH |
| `version-drift` | product-base → product-version-drift | a → a | version-drift | VALIDATOR_FINGERPRINT_MISMATCH |
| `fingerprint-drift` | product-base → product-fingerprint-drift | a → a | fingerprint-drift | VALIDATOR_FINGERPRINT_MISMATCH |

Use/detach rows全部使用`runtime-fixture-a`。`two-resolves`的resolve=`SUCCESS,SUCCESS`、detach为空；`resolve-then-detach`的resolve=`SUCCESS,VALIDATOR_MISSING`、detach=`SUCCESS`；`detach-then-resolve`的resolve=`VALIDATOR_MISSING`、detach=`SUCCESS`；两ABA行initial a/reattach b，resolve=`SUCCESS`、detach=`SUCCESS,VALIDATOR_FINGERPRINT_MISMATCH`。Product rows用`product-base`，output rows用`output-kind-drift`。Restart两行old/new runtime exact为a/b：missing不reattach且先在old attach a、new resolve missing；reattach行在new attach a后resolve success。

Invalid rows的`method / target / variant / expectedIssuePath` exact为：

| caseId | method | target | variant | path |
|---|---|---|---|---|
| `wrapper-missing` | attach | wrapper | missing | `/validator` |
| `wrapper-extra` | attach | wrapper | extra | `/extra` |
| `wrapper-accessor` | attach | wrapper | accessor | `/validator` |
| `wrapper-inherited` | attach | wrapper | inherited | `/contractRef` |
| `wrapper-proxy-throw` | attach | wrapper | proxy-throw | `""` |
| `ref-invalid` | attach | contractRef | ref | `/contractRef` |
| `kind-invalid` | attach | descriptor | kind | `/descriptor/kind` |
| `key-invalid` | attach | descriptor | key | `/descriptor/key` |
| `version-invalid` | attach | descriptor | version | `/descriptor/version` |
| `fingerprint-invalid` | attach | descriptor | fingerprint | `/descriptor/fingerprint` |
| `callback-non-callable` | attach | callback | non-callable | `/validator` |
| `receipt-digest-invalid` | detach | expectedAttachmentReceiptDigest | receipt-digest | `/expectedAttachmentReceiptDigest` |

`caseId`跨四case数组全局唯一，descriptorId唯一且所有reference必须命中。Attach `SUCCESS`恰好前两行且必须含`expectedReceiptDigest`；其他四行该key absent。ABA行才含`reattachCallbackLabel`且有两个attachment receipt literals；其他use/detach行该key absent且只有一个attachment receipt。Restart `SUCCESS`行才含receipt/lease digest，missing行两key absent。Invalid row的method/target/variant/path是上述ID的literal语义，全部在generic call前拒绝；private-marker是valid callback redaction case，不得伪装invalid fixture。

Callback只用label由test构造real functions，不进入JSON。All expected binding/receipt/lease digests是lowercase literal，由independent Node SHA离线计算，不调用production helper生成；test-local oracle必须先重算fixture literals，再dynamic import candidate。

### 7.2 Focused cases与independent oracle

Test必须在dynamic import candidate前：

1. 读取fixture并验证exact keys/count/order/unique/lowercase digest与sensitivity；
2. test-local实现UTF8/FRAME、validator binding preimage与ITEM-06 descriptor/receipt/lease oracle，只用`node:crypto`；
3. dynamic import accepted ITEM-06 registry，证明fixture generic facts；再import candidate；
4. 对attach/retry/duplicate/mismatch/resolve/detach/ABA/restart逐字段比较domain projection、generic call count与literal digest；
5. callback A/B各带throwing own properties，断言未inspect/execute/freeze/serialize；
6. source scan证明没有Map/WeakMap/wrapper/bind/call/Clock/timer/Store/Contract lookup或second registry。

### 7.3 Mutation strength

| Mutant | 必须失败的oracle |
|---|---|
| object validator被bind/wrap后attach | same function retry变duplicate；source scan |
| kind未进入binding preimage | two-kind descriptor binding literal相撞 |
| original fingerprint/key/version/frame/domain tag漏掉或换序 | independent digest mismatch |
| generic descriptor直接用original fingerprint | expected binding/generic receipt mismatch |
| attach前查latest/Contract repository | orphan attach call-order/source scan |
| different function silent replace/last-writer-wins | duplicate后old function resolve identity |
| mismatch按message映射或回显current descriptor | exact code/retry/recovery/redaction |
| detach无receipt guard | ABA old detach误删new slot |
| issued lease被detach改写 | resolve-first case old identity丢失 |
| callback序列化/冻结/执行/hash | throwing property/call counter/private scan |
| module-local Map/WeakMap/cache | restart/concurrent Runtime isolation/source scan |
| ACT-003产生timeout/threw | error coverage exact排除 + callback calls 0 |

### 7.4 Direct argv target

全部`cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、timeout`180s`。toolchain为Node`v24.14.0`、TypeScript`5.9.3`、Vitest`4.1.10`。当前preflight必须失败`DESIGN_NOT_ACCEPTED`；design blockers `01～10、12`关闭后由维护者把`accepted=false`改为`true`并重pin所有source，才可期望exit`0`。

1. Design/source gate：

```json
["node","--input-type=module","--eval","import{createHash}from'node:crypto';import{existsSync,readFileSync}from'node:fs';const accepted=false;if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');const p={},required=['packages/sdk/src/function/domain/contract.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/attachment-registry.ts'];if(required.some(f=>!existsSync(f))||Object.keys(p).sort().join(',')!==[...required].sort().join(','))throw new Error('UPSTREAM_NOT_ACCEPTED');for(const f of required)if(createHash('sha256').update(readFileSync(f)).digest('hex')!==p[f])throw new Error('SOURCE_DRIFT:'+f)"]
```

2. Closed fixture：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/attachment-restart-v1.json','utf8')),exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),order=(a,s)=>a.map(v=>v.caseId??v.descriptorId).join(',')===s,d=/^sha256:[a-f0-9]{64}$/;if(!exact(x,['schemaVersion','fixtureId','descriptors','attachCases','useDetachCases','restartCases','invalidCases'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-003')throw new Error('FIXTURE_ROOT');const di='product-base,output-kind-drift,product-version-drift,product-fingerprint-drift',ai='product-same-callback,output-same-callback,product-different-callback,kind-drift,version-drift,fingerprint-drift',ui='product-two-resolves,output-two-resolves,product-resolve-then-detach,product-detach-then-resolve,product-aba,output-aba',ri='restart-missing,restart-reattach',ii='wrapper-missing,wrapper-extra,wrapper-accessor,wrapper-inherited,wrapper-proxy-throw,ref-invalid,kind-invalid,key-invalid,version-invalid,fingerprint-invalid,callback-non-callable,receipt-digest-invalid';if(!order(x.descriptors,di)||!order(x.attachCases,ai)||!order(x.useDetachCases,ui)||!order(x.restartCases,ri)||!order(x.invalidCases,ii))throw new Error('FIXTURE_ORDER');const one='sha256:'+'1'.repeat(64),two='sha256:'+'2'.repeat(64),ids=new Set(x.descriptors.map(v=>v.descriptorId));if(ids.size!==4||x.descriptors.some(v=>!exact(v,['descriptorId','contractRef','kind','key','version','fingerprint','expectedBindingFingerprint'])||!exact(v.contractRef,['kind','id','revision'])||v.contractRef.kind!=='contract'||v.contractRef.id!=='validator.fixture'||v.contractRef.revision!==7||v.key!=='semantic.main'||!d.test(v.expectedBindingFingerprint)))throw new Error('DESCRIPTOR_SHAPE');const [p,o,v,f]=x.descriptors;if(p.kind!=='product_function_v1'||p.version!=='1'||p.fingerprint!==one||o.kind!=='output_only_v1'||o.version!=='1'||o.fingerprint!==one||v.kind!=='product_function_v1'||v.version!=='2'||v.fingerprint!==one||f.kind!=='product_function_v1'||f.version!=='1'||f.fingerprint!==two)throw new Error('DESCRIPTOR_BASELINE');const ap=x.attachCases.map(c=>[c.caseId,c.firstDescriptorId,c.retryDescriptorId,c.firstCallbackLabel,c.retryCallbackLabel,c.relation,c.expected]),ae=[['product-same-callback','product-base','product-base','validator-a','validator-a','same','SUCCESS'],['output-same-callback','output-kind-drift','output-kind-drift','validator-a','validator-a','same','SUCCESS'],['product-different-callback','product-base','product-base','validator-a','validator-b','different-callback','VALIDATOR_DUPLICATE'],['kind-drift','product-base','output-kind-drift','validator-a','validator-a','kind-drift','VALIDATOR_FINGERPRINT_MISMATCH'],['version-drift','product-base','product-version-drift','validator-a','validator-a','version-drift','VALIDATOR_FINGERPRINT_MISMATCH'],['fingerprint-drift','product-base','product-fingerprint-drift','validator-a','validator-a','fingerprint-drift','VALIDATOR_FINGERPRINT_MISMATCH']];if(JSON.stringify(ap)!==JSON.stringify(ae)||x.attachCases.some(c=>c.runtimeInstanceId!=='runtime-fixture-a'||!ids.has(c.firstDescriptorId)||!ids.has(c.retryDescriptorId)||!exact(c,c.expected==='SUCCESS'?['caseId','runtimeInstanceId','firstDescriptorId','retryDescriptorId','firstCallbackLabel','retryCallbackLabel','relation','expected','expectedReceiptDigest']:['caseId','runtimeInstanceId','firstDescriptorId','retryDescriptorId','firstCallbackLabel','retryCallbackLabel','relation','expected'])))throw new Error('ATTACH_CASE');const okR=new Set(['SUCCESS','VALIDATOR_MISSING']),okD=new Set(['SUCCESS','VALIDATOR_FINGERPRINT_MISMATCH']);if(x.useDetachCases.some(c=>!ids.has(c.descriptorId)||c.runtimeInstanceId!=='runtime-fixture-a'||!exact(c,c.order==='detach-reattach-old-detach'?['caseId','runtimeInstanceId','descriptorId','initialCallbackLabel','reattachCallbackLabel','order','expectedResolve','expectedDetach','expectedAttachmentReceiptDigests','expectedLeaseDigests']:['caseId','runtimeInstanceId','descriptorId','initialCallbackLabel','order','expectedResolve','expectedDetach','expectedAttachmentReceiptDigests','expectedLeaseDigests'])||!Array.isArray(c.expectedResolve)||c.expectedResolve.some(z=>!okR.has(z))||!Array.isArray(c.expectedDetach)||c.expectedDetach.some(z=>!okD.has(z))))throw new Error('USE_DETACH_CASE');if(x.restartCases.some(c=>!ids.has(c.descriptorId)||c.oldRuntimeInstanceId!=='runtime-fixture-a'||c.newRuntimeInstanceId!=='runtime-fixture-b'||!exact(c,c.expected==='SUCCESS'?['caseId','descriptorId','oldRuntimeInstanceId','newRuntimeInstanceId','callbackLabel','reattach','expected','expectedReceiptDigest','expectedLeaseDigest']:['caseId','descriptorId','oldRuntimeInstanceId','newRuntimeInstanceId','callbackLabel','reattach','expected'])||(c.expected==='SUCCESS')!==c.reattach))throw new Error('RESTART_CASE');const im=[['wrapper-missing','attach','wrapper','missing','/validator'],['wrapper-extra','attach','wrapper','extra','/extra'],['wrapper-accessor','attach','wrapper','accessor','/validator'],['wrapper-inherited','attach','wrapper','inherited','/contractRef'],['wrapper-proxy-throw','attach','wrapper','proxy-throw',''],['ref-invalid','attach','contractRef','ref','/contractRef'],['kind-invalid','attach','descriptor','kind','/descriptor/kind'],['key-invalid','attach','descriptor','key','/descriptor/key'],['version-invalid','attach','descriptor','version','/descriptor/version'],['fingerprint-invalid','attach','descriptor','fingerprint','/descriptor/fingerprint'],['callback-non-callable','attach','callback','non-callable','/validator'],['receipt-digest-invalid','detach','expectedAttachmentReceiptDigest','receipt-digest','/expectedAttachmentReceiptDigest']];if(JSON.stringify(x.invalidCases.map(c=>[c.caseId,c.method,c.target,c.variant,c.expectedIssuePath]))!==JSON.stringify(im)||x.invalidCases.some(c=>!exact(c,['caseId','method','target','variant','expectedCode','expectedIssuePath','expectedGenericCalls'])||c.expectedCode!=='CONTRACT_INVALID'||c.expectedGenericCalls!==0))throw new Error('INVALID_CASE');const rows=[...x.attachCases,...x.useDetachCases,...x.restartCases,...x.invalidCases],caseIds=rows.map(v=>v.caseId),dig=[...x.descriptors.flatMap(v=>[v.fingerprint,v.expectedBindingFingerprint]),...x.attachCases.flatMap(v=>v.expectedReceiptDigest?[v.expectedReceiptDigest]:[]),...x.useDetachCases.flatMap(v=>[...v.expectedAttachmentReceiptDigests,...v.expectedLeaseDigests]),...x.restartCases.flatMap(v=>[v.expectedReceiptDigest,v.expectedLeaseDigest].filter(Boolean))];if(new Set(caseIds).size!==caseIds.length||dig.some(v=>!d.test(v))||/authorization|bearer|secret|tokenValue|prompt|responseBody|endpoint|\\/Users\\//i.test(JSON.stringify(x)))throw new Error('FIXTURE_CONTENT');"]
```

3. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/validator-attachment.test.ts"]
```

4. Strict direct TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","--pretty","false","packages/sdk/src/function/domain/contract.ts","packages/sdk/src/function/ports/validator-registry.ts","packages/sdk/src/function/application/validator-attachments.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/admin/errors.ts","packages/sdk/src/kernel/admin/exact-ref.ts","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/test/item-05/validator-attachment.test.ts"]
```

5. Source-boundary scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const ps=['packages/sdk/src/function/ports/validator-registry.ts','packages/sdk/src/function/application/validator-attachments.ts'],s=ps.map(p=>readFileSync(p,'utf8')).join('\\n');for(const x of ['new Map','WeakMap','createExecutableAttachmentRegistry(','.bind(','.call(','.apply(','Reflect.apply','Object.is(','callback(','validator(','toString','JSON.stringify','Date.now','Math.random','setTimeout','setInterval','fetch(','node:','readFile','writeFile','process.env','repository','latest'])if(s.includes(x))throw new Error('FORBIDDEN:'+x)"]
```

6. Scoped whitespace：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';for(const f of['packages/sdk/src/function/ports/validator-registry.ts','packages/sdk/src/function/application/validator-attachments.ts','packages/sdk/test/fixtures/item-05/attachment-restart-v1.json','packages/sdk/test/item-05/validator-attachment.test.ts']){const s=readFileSync(f,'utf8');if(!s.endsWith('\n')||/[\t ]+$/m.test(s)||s.includes('\r'))throw new Error('WHITESPACE:'+f)}"]
```

## 8. 失败与恢复

### 8.1 当前失败行为

- design blockers存在时allowlist为空；任何product source/fixture/test写入都越界。
- generic source缺失不能用test double、domain Map、callback wrapper或copy-paste预实现。
- shared docs任一修订会使WO-001/002 pins drift；owner必须显式review/re-pin，不能只改本页状态。

### 8.2 Conditional Definition of Done

只有全部成立才完成：

1. Design blockers `01～10、12`由唯一owner关闭，shared Contract/Behavior/Plan与第4节byte-equivalent；本页design改ready。
2. WO-001/002受影响source pins完成review；WO-001与ITEM-06 WO-001/006均done，actual source SHA进入command1；execution改ready后才写代码。
3. 四个conditional allowlist文件是全部diff；denylist零修改，无dependency/export/generated output。
4. 两kind callable、binding digest、generic descriptor/receipt projection、five error mappings与orphan semantics exact。
5. fixture counts/closed schema/literal digests通过；independent oracle先于candidate import，全部mutation rows被杀死。
6. attach/retry/duplicate/mismatch/resolve/detach/ABA/restart/concurrency/redaction通过；callback invocation count始终0。
7. 六条direct argv exit0，无skip/todo/only/flaky retry；source scan无第二state owner。
8. Handoff只报告四个changed paths、六条结果与unresolved；成功时unresolved exact为`无`，不生成额外状态文件。

### 8.3 Crash/restart与不可回滚边界

- lifecycle validation/hash failure在generic call前无effect；generic sync failure按accepted slot state，domain无partial cache。
- attach/resolve/detach return后是process fact，不伪造rollback。Process crash使slot/lease全部丢失；new runtime exact reattach。
- issued lease后callback/terminal failure归WO-009/ITEM-04，不由registry重放、detach或reconcile。
- descriptor/callback replacement只允许current receipt exact detach后new attach；不同callback attach不能silent overwrite。

### 8.4 Handoff when still blocked

若accepted owner选择不同callback/API/preimage/error/allowlist，维护者必须保留`incomplete`并报告：exact changed symbol、唯一owner、最小修订、受影响pins与machine unlock case。不得让实现者自行裁决。

## 9. 开工顺序

1. **Design owners：** 按0节顺序修订ITEM-05 Contract/Behavior/Plan与WO-001 compiler/helper；同步受影响pins。
2. **Design review：** 逐项证明第4～8节与accepted source byte-equivalent，再把design改`ready`；不等价则继续incomplete。
3. **Execution prerequisites：** 等WO-001与ITEM-06 WO-006 done，补actual SHA并把execution改`ready`。
4. **Fixture/oracle first：** 创建FX-003与independent test，dynamic candidate import红灯只因target modules missing。
5. **Implement lifecycle：** 创建Port/application adapter，仅委托唯一generic registry，不实现callback invocation/state。
6. **Verify：** 依次运行第7.4节commands 1→2→3→4→5→6；不放宽fixture/error/race/source scan。
7. **Scope/handoff：** 比较开工前后status，只交付四个allowlist文件与exact results，保留共享工作树其他改动。
