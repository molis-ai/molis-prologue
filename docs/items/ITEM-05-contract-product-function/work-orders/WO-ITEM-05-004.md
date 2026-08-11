# WO-ITEM-05-004 Contract Admin / CAS persistence

> 本文件是本 Work Order 的唯一设计入口。当前已完成真实 source、owner、generic Admin primitive 与直接 consumer 审计；但 ITEM-05 shared Plan/Contract/Behavior 尚未形成可实现 fixed point。第 4～8 节冻结的是唯一可接受的最小上游修订目标，不授权执行者先写 repository wrapper、第二 ledger、进程锁或产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-004` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-001` / `BEH-ITEM-05-002`、`BEH-ITEM-05-007`（conditional） |
| Conditional registration schema | `1` |

**不可开始开发。** Contract compiler与ITEM-06 generic Admin设计已经给出可组合方向，但当前ACT-004没有domain registration/composition owner、typed Definition/Patch/Filter/Summary、可持久化snapshot codec、reference-truth transaction owner或closed fixture；public receipt/state/error又无法从generic receipt无损投影。任何Runtime现在实现都必须猜Contract或创建第二写owner，因此本页保持`incomplete / blocked`。

## 0. 当前 blockers 与唯一解锁路径

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-004-01` | Plan只允许`contract-admin.ts`、Port与test；没有文件拥有domain codec、stored-record codec、patch reducer、query codec、shared ledger与production composition。把这些塞进`ports/contract-repository.ts`会让Port层直接拥有Store/Clock实现 | ITEM-05 Plan / ACT-004 owner | 接受第3.2/7.1节新增`packages/sdk/src/function/contract-admin-registration.ts`，并把Port文件限定为窄type-only boundary；该文件只属Contract，未来ProductFunction registration不得共写 | Plan action row、allowlist和owner matrix逐字一致；registration是唯一Contract production composition，Port不import Store implementation且不持有state |
| `BLOCK-05-004-02` | ACT-002 instance value validation与ACT-003 process callback attachment不被CRUD调用，却被列为ACT-004前置；同时真正约束compiler-before-I/O的BEH-002未列入。这会把无关且当前incomplete的callback设计变成持久化阻塞并诱发cycle | ITEM-05 Plan / dependency owner | ACT-004 direct predecessor只保留ACT-001及ITEM-06 ACT-001～004，Behavior接受BEH-002/007；ACT-002/003改为后续prepare/run消费者，不得由ACT-004偷用 | Plan dependency row、README顺序说明和本页source gate一致；实现测试证明value validator/attachment call count始终0、invalid definition Admin call 0 |
| `BLOCK-05-004-03` | `ContractDefinition.contractId`到Admin `resourceId`、update rename规则、typed Definition/Patch/Filter/Summary、registration version、domain canonical bytes、patch fingerprint、changed-fields digest和nested snapshot bytes均未冻结 | ITEM-05 CTR-001 owner | 接受第4.1～4.5节exact schema、`resourceId=contractId`、preimage与registration facts；或提出byte-incompatible替代后重审本页，不能由实现者任选 | shared Contract逐字段/逐byte等价；independent vectors覆盖每个field、order、null/absent与一位digest mutation |
| `BLOCK-05-004-04` | public `ContractSnapshot.state`允许`tombstoned`，但ITEM-06禁止含definition的tombstoned snapshot；`DefinitionMutationReceipt.idempotencyReplay`不存在于durable Admin receipt，delete receipt也不返回`changedFieldsDigest` | ITEM-05 public Contract owner | 接受第4.6节：Contract snapshot只可能`active`；tombstone只由delete receipt/error表达；receipt删除不可证明字段并加入generic receipt已有的cross-links | shared public types与WO-013/API投影一致；无memory replay flag、伪changed digest或tombstoned value snapshot |
| `BLOCK-05-004-05` | generic duplicate/tombstone/idempotency/cursor/Host unavailable/corrupt没有完整domain code映射；现有`ContractFunctionError.recovery`缺`remove_references`，也没有Admin error的唯一safe factory/precedence | ITEM-05 shared error Contract owner | 接受第5.3节closed code/policy/mapping；`contract-admin.ts`成为本Action唯一domain error factory，generic/Host owners保持不变 | 每个source code恰好一个target policy；malformed/foreign/raw error同safe projection；无message/stack/cause/owner/schema/cursor泄漏 |
| `BLOCK-05-004-06` | ProductFunction definition已设计为active exact input/output Contract refs；`deny_while_referenced`的pre-dispatch active use也必须被同一truth链记账/释放，所以Contract delete不能声明“无active reference”。当前没有owner把definition add/remove、use guard与Contract tombstone在同一transaction内线性化，无法真实产生`CONTRACT_IN_USE` | ACT-006 `function-repository.ts` relation transaction owner | shared Plan/CTR-004/005接受第3.3/6.4节handoff：ACT-006唯一实现durable relation/use-guard add/remove、inspect与guarded tombstone；WO-007/008只调用其窄Port；ACT-004 factory只接收`ContractReferenceTruthPort`且绝不fallback | source owner/transaction语义、use guard lifetime、race truth table与wiring exact；delete/add/dispatch最多一个合法次序；无普通get-then-CAS、JS mutex、second reverse index或no-active declaration |
| `BLOCK-05-004-07` | ACT-004没有closed Admin fixture；复用FX-001/002只能证明compiler，不能独立证明CAS、ledger replay、cursor、reference race、crash/restart或receipt projection | ITEM-05 Plan / fixture registry owner | 不重编号既有FX-001～011；新增第7.2节`FX-ITEM-05-012`与fixture path，加入ACT-004 output/allowlist | Plan fixture table、fixture root ID、32 exact case IDs、16 mutant IDs、test与direct fixture argv全部一致且literal oracle非production生成 |
| `BLOCK-05-004-08` | ITEM-06 WO-001～004虽为`ready / blocked`，但全部Admin source文件当前不存在；ITEM-05 compiler source也不存在 | ITEM-06 WO-001～004与ITEM-05 WO-001各自source owner | 只完成各自accepted allowlist/tests，不由ACT-004复制generic primitive或compiler | WO-001与ITEM-06 WO-001～004均`ready / done`，source/test accepted；本页source gate填入actual SHA。这是execution blocker，不能替代`01～07、09`的设计修订 |
| `BLOCK-05-004-09` | downstream把CRUD snapshot当作Contract use/freeze事实的边界未冻结；snapshot没有use guard、attachment lease或dispatch fence，不能证明一次Provider call仍获授权 | ITEM-05 CTR-005 prepare/use owner | shared Contract明确第3.4节：本Action仅metadata CRUD；后续exact-use必须消费ITEM-06 freeze与独立fence/attachment handoff，不得由ACT-004追加latest lookup或虚假`usable`字段 | WO-006/007/008及ITEM-03 WO-011投影一致；本任务public snapshot无dispatch authorization claim，downstream blocker不被status-only掩盖 |

解锁顺序固定：先由ITEM-05 owners关闭`01～07、09`并同步Plan/Contract/Behavior、README投影及受影响WO pins，再逐节评审本页conditional target；全部byte/field/owner等价后设计状态才可改为`ready`。随后关闭execution-only `08`并填source gate；只有direct predecessors全部`ready / done`且本页设计仍无漂移时，执行状态才可改为`ready`。若上游接受的API、policy或preimage与本页不等价，不能只改状态，必须重审。

## 1. 功能与目标

### 1.1 真实职责

本Action是Contract definition durable Admin的唯一application write owner：

- create前同步编译closed `ContractDefinition`，用definition里的`contractId`创建revision 1 active row；
- update只接受exact ref、同值expected revision、full replacement和key，禁止rename/no-op/latest；
- get只读caller exact revision；list使用typed direction filter和Host opaque cursor，保持ITEM-06 one-raw-page sparse语义；
- delete只经registration-fixed `deny_while_referenced`和ACT-006 relation truth做guarded tombstone；
- application把generic Admin snapshot/receipt/error投影为ITEM-05 public-shaped事实，但不重新拥有CAS、ledger、cursor、tombstone或Host policy。

### 1.2 用户结果

- App能创建、精确读取、替换、分页列出和安全删除版本化Contract；所有mutation都有owner-isolated CAS与durable idempotency。
- caller object在调用返回后被修改不会改变已提交snapshot；同key/same command重放返回原terminal truth，不增加revision、Clock或Store effect。
- stale ref不会silent latest；tombstone不会携带旧schema value；被active ProductFunction引用的Contract不会被删成悬挂引用。
- error/page/receipt只含bounded machine facts；schema正文、owner、cursor、Store bytes、Host path与raw cause不泄漏。

### 1.3 明确非目标

- 不实现Contract schema compiler或instance value validation；只调用accepted WO-001 compiler，ACT-002 call count固定0。
- 不attach/resolve/invoke semantic validator；descriptor只是compiled definition中的data，ACT-003 registry call count固定0。
- 不实现ProductFunction Admin、reference add/remove transaction、prepare/freeze/run/Provider dispatch、Operation/Event/ResultResource或public facade。
- 不创建generic Admin store、second ledger、cursor parser/signer、tombstone codec、ExactRef/SHA/error policy、reverse index、Map/mutex/queue或background retry。
- 不声称CRUD snapshot是dispatch authorization/use lease/freeze receipt；不读取latest补exact ref。
- 不新增package export/API report/example/compat/vendor/manifest/evidence/artifact、dependency或lockfile。

## 2. 必要背景与系统边界

### 2.1 产品与架构边界

本任务支撑`F-01` Contract persistence与`F-03` typed result contract的metadata基础。固定调用方向仍是：

```text
App adapter
→ future @prologue/sdk Contract facade（WO-013）
→ ContractAdminService（本Action唯一public-shaped command owner）
→ ContractRepositoryPort（本Action窄Port）
→ createContractAdminRegistration（本Actiondomain composition）
→ ITEM-06 typed mutation/query/delete services
→ ACT-006 Contract reference-truth transaction（仅delete guard/commit）
→ ITEM-02 AtomicStore / Clock Host boundary
→ durable Admin receipt/snapshot/page
→ ContractAdminService safe projection
```

Domain compiler无I/O；application只编排；Port不实现Store；Host仍是storage/clock/cursor最终边界。Schema是data，不得`eval`、dynamic import或交给Provider解释。

### 2.2 当前 source pins

这些SHA是本次审计的current truth，不是执行许可。解锁所需上游修订会改变部分SHA；design owner必须逐项review并替换literal，禁止相近ID、目录hash或自动接受漂移。

| Source | 当前事实 | SHA-256（hex） |
|---|---|---|
| `AGENTS.md` | WO/single-owner/Host/security/verification规则 | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` |
| `docs/product/requirements.md` | `F-01/F-03` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | layer、exact ref、single writer、Host/cursor/error边界 | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `ITEM-05/README.md` | ACT-004 `incomplete / blocked` | `99e85484f0290c20f04d78d6633f6f92a2b2695bc6be7abef7da8cce156daa63` |
| `ITEM-05/plan.md` | spec `1.0.0-rc.2`；当前owner/prerequisite/fixture gap | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` |
| `ITEM-05/contract.md` | Contract `1.0.0-rc.2`；当前Admin schema/receipt/error gap | `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` |
| `ITEM-05/behavior.md` | Behavior `1.0.0-rc.2`；仅给出version/no-latest原则 | `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| `WO-ITEM-05-001.md` | compiler design `ready / blocked`；source尚不存在 | `e30332b57859d552240f86998e993ab0e9dd433daad92a01bcff47da26501116` |
| `WO-ITEM-05-002.md` | value validator `ready / blocked`；非本Action predecessor | `18587a1eee5d415ace855899de7bb60c58ffdfe063dfef0fc20e6b22289de682` |
| `WO-ITEM-05-003.md` | attachment lifecycle `incomplete / blocked`；非本Action predecessor | `e59970bbaecf8cdd347fd31a2eb854203e86c82a5d50af61e84c6ce52837d6cb` |
| `ITEM-06/contract.md` | generic Admin Contract `1.0.0-rc.7` | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` |
| `ITEM-06/behavior.md` | generic Admin Behavior `1.0.0-rc.8` | `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` |
| `WO-ITEM-06-001.md` | exact ref/error/snapshot design `ready / blocked` | `ebc8d7562dae2e991669d1ac6e1f5d86b60c53da7ad46a2c38bc11b0a72b1fb0` |
| `WO-ITEM-06-002.md` | mutation/ledger/stored record design `ready / blocked` | `d480cf2661d8f20e098053d99873adeb03c9c4a941118bcba2d6c44d2a6ca608` |
| `WO-ITEM-06-003.md` | query/cursor design `ready / blocked` | `7b8ab84c20736e75ede97df81c46d1d73bd5223ba299c04d28e975ec54289b67` |
| `WO-ITEM-06-004.md` | delete/reference truth/tombstone design `ready / blocked` | `d8d8ce9b54b551f48234f2c4af11a3851a522cb43e2832b1ea7bc5598f56d407` |
| `packages/sdk/src/kernel/sha256.ts` | accepted唯一同步SHA helper | `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |
| `packages/sdk/src/host/contract.ts` | accepted ExactRef/OwnerScope/Store/Clock types | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` |
| `packages/sdk/src/host/errors.ts` | accepted RuntimeHostError type/factory export | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` |
| `packages/sdk/src/storage/atomic-store.ts` | accepted Store commit fingerprint helper | `d597793093553a40bf0118b958f1f93aa86b91a697e126b8ee216eec2f30b5d1` |
| `WO-ITEM-05-006.md` | ProductFunction Admin/relation owner placeholder | `ab40f2718d5e5a7508fedb35776eeffa09b11a57726a8b77003ad6f229702ea6` |
| `WO-ITEM-05-007.md` | prepare consumer placeholder | `974f4db4721e814a9c358801785ce86a367a8861c955b1e1a5e3c337ace742d8` |
| `WO-ITEM-05-013.md` | public facade consumer placeholder | `8aef4b953c42ff2b752278d58a459838d4e69a0d23829d0d6290d7ade0148eb5` |

### 2.3 当前真实source truth

- `packages/sdk/src/function/`、`packages/sdk/test/item-05/`和`packages/sdk/test/fixtures/item-05/`均不存在。
- `packages/sdk/src/kernel/admin/{errors,exact-ref,snapshot,commands,stored-record,mutation-service,queries,delete-policy,no-active-reference,tombstone,delete-service}.ts`均不存在。
- 因此当前没有可import的Contract compiler、typed Contract repository、Admin registration、reference adapter或FX-012；placeholder或历史实现不能替代source。
- 当前toolchain事实为Node `v24.14.0`、TypeScript `5.9.3`、Vitest `4.1.10`；它们只用于exact argv pin，不改变Contract。

### 2.4 真实直接上下游

| 关系 | 唯一owner | 本任务消费/提供 |
|---|---|---|
| compiler upstream | ITEM-05 WO-001 / CTR-001 | `compileContractDefinitionV1(unknown)`与detached compiled facts；本任务不重写schema/ref/limit/regex/number语义 |
| identity/storage upstream | ITEM-02 accepted Host/Store | Runtime-derived owner、AtomicStore、Clock与safe Host errors；public input永无owner/store/clock |
| generic Admin upstream | ITEM-06 WO-001～004 | exact ref、definition/snapshot canonicalization、one ledger、CAS、one-page query、cursor、guarded delete与tombstone |
| relation collaborator | ITEM-05 ACT-006 | ProductFunction→Contract active relation的add/remove/inspect/guarded commit；本Action只消费窄reference truth Port |
| immediate public consumer | ITEM-05 WO-013 | `ContractApi` create/update/delete/get/list facade；不exportgeneric Admin/Store/codec |
| prepare/run consumers | ITEM-05 WO-006/007/008 | exact refs与later frozen use；不允许name/latest或把本snapshot当dispatch lease |
| external direct consumer | ITEM-03 WO-011 | output Contract exact-use；仍需ITEM-06 freeze与attachment/fence，CRUD alone不解锁 |
| broader type consumers | ITEM-14/20/21/27 | public Contract definition/ref/snapshot shape；不得deep-importrepository |

## 3. 架构位置与调用链

### 3.1 Conditional target调用链

```text
ContractApi.create/update/delete/get/list（WO-013 later projection）
→ ContractAdminService（本Action；closed input、compiler、domain error/output projection）
→ ContractRepositoryPort（本Action；Pick<TypedAdminService,...>，无state）
→ createContractAdminRegistration（本Action；registration facts/codecs/composition）
   ├─ one createAdminMutationLedger
   ├─ createAdminMutationService（create/update）
   ├─ createAdminQueryService（get/list）
   └─ createAdminDeleteService（delete；same ledger）
      → injected ContractReferenceTruthPort（ACT-006唯一transaction owner）
→ AtomicStore / Clock Host
→ AdminMutationReceipt | AdminDeleteReceipt | AdminSnapshot | StablePage
→ ContractAdminService validates cross-links and returns public immutable projection
```

`ContractAdminService`是public-shaped Contract command唯一owner；ITEM-06 ledger/Store service是durable command/resource唯一owner；ACT-006 relation transaction是reference guard唯一owner。三者分别拥有不同事实且只经窄Port组合，不存在第二Contract row writer。

### 3.2 Conditional module owner

| File | 唯一职责 | 永久禁止 |
|---|---|---|
| `function/application/contract-admin.ts` | public-shaped service、compiler调用、resource ID/ref一致性、generic error与snapshot/receipt/page safe projection | Store/Clock import、codec/preimage、ledger、cursor、reference index、semantic validation/attachment |
| `function/ports/contract-repository.ts` | source-internal typed Definition/Patch/Filter/Summary declarations及`ContractRepositoryPort`、`ContractReferenceTruthPort` aliases | class/implementation、state、Store/Clock、callback、generic bag、public export |
| `function/contract-admin-registration.ts` | Contract exact domain codecs/digests/reducer/registration；compose one shared ledger/query/delete with injected reference truth | ProductFunction registration、public validation/facade、第二generic algorithm、no-active declaration、relation table/index、latest lookup |
| `fixtures/item-05/contract-admin-v1.json` | closed literal CRUD/CAS/query/delete/crash/mutation oracle | secret/schema正文复制、runtime-generated expected、owner/path/cursor plaintext |
| `test/item-05/contract-admin.test.ts` | independent digest/fixture oracle、production composition call/effect checks与deliberate mutants | production实现、真实Host durability/transaction security claim、写fixture |

### 3.3 Reference truth唯一边界

Conditional Port只是ITEM-06 type的domain命名，不添加方法：

```ts
export type ContractReferenceTruthPort =
  AdminReferenceTruthAdapter<"contract", ContractAdminDefinitionV1>;
```

`createContractAdminRegistration`要求caller显式注入该Port；missing/extra/no-active adapter均构造失败。ACT-006未来在`function-repository.ts`唯一实现：ProductFunction create/update/delete对两个exact Contract refs的durable relation add/remove，WO-007/008在pre-dispatch形成并于terminal/reconcile释放的active use guard，以及Contract delete的`inspect/commitTombstone`，都在同一durable transaction/linearization owner内。dispatch fence先建立则该run按后续use Contract继续；delete先提交则新guard建立失败且Provider call 0。

Active use guard必须durable绑定Operation/Attempt fence；terminal receipt已证明且同一transaction释放后，历史bundle/receipt才不再计active reference。crash或结果不确定时guard保持active，不按wall-clock/lease/process exit自动过期；restart只能由Operation/Effect reconciliation证明terminal后释放，否则Contract delete持续`CONTRACT_IN_USE`。这组lifetime由CTR-005/WO-007/008 owner接受后才解锁BLOCK-06；ACT-004不实现guard。focused fake只能脚本化closed guard/results以验收调用与映射，不证明production cross-row atomicity。

### 3.4 CRUD snapshot不是use authorization

本任务的`ContractSnapshot`只证明某个exact revision曾由当前owner读取/提交为active metadata。它不含freeze bundle、reference guard、attachment use lease、Operation/Attempt fence、current-at-dispatch或`usable`boolean。WO-006/007/008及ITEM-03 WO-011必须另行消费accepted ITEM-06 freeze/use seam；已取得frozen snapshot的run与后续update/delete如何裁决，由那个use Contract拥有，ACT-004不得增加latest recheck猜测。

## 4. 技术逻辑

### 4.1 Source-internal typed schemas

```ts
export interface ContractAdminDefinitionV1 {
  readonly schemaVersion: 1;
  readonly compiled: CompiledContractDefinitionV1;
}

export interface ContractAdminPatchV1 {
  readonly schemaVersion: 1;
  readonly replacement: CompiledContractDefinitionV1;
}

export interface ContractAdminFilterV1 {
  readonly schemaVersion: 1;
  readonly direction: "input" | "output" | null;
}

export type ContractAdminSummaryV1 = ContractSnapshot<unknown>;

export type ContractRepositoryPort = Pick<
  TypedAdminService<
    "contract",
    ContractAdminDefinitionV1,
    ContractAdminPatchV1,
    ContractAdminFilterV1,
    ContractAdminSummaryV1
  >,
  "create" | "update" | "delete" | "get" | "list"
>;

export interface ContractAdminService {
  create<T>(input: ContractCreateInput<T>): Promise<ContractSnapshot<T>>;
  update<T>(input: ContractUpdateInput<T>): Promise<ContractSnapshot<T>>;
  delete(input: ContractDeleteInput): Promise<DefinitionMutationReceipt<"contract">>;
  get<T>(ref: ExactRef<"contract">): Promise<ContractSnapshot<T>>;
  list(input: ContractListInput): Promise<StablePage<ContractSnapshot<unknown>>>;
}

export function createContractAdminService(input: Readonly<{
  repository: ContractRepositoryPort;
}>): ContractAdminService;

export function createContractAdminRegistration(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
  clock: ClockPort;
  referenceTruth: ContractReferenceTruthPort;
}>): ContractRepositoryPort;
```

全部input/options是plain closed own-enumerable-data object；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/explicit `undefined`。definition/patch/filter/summary和所有return递归copy/freeze，不保留caller、codec或Store alias。两个factory及所有internal types不从package root或testing subpath导出。

### 4.2 Resource identity、bounds与更新规则

- kind exact=`contract`；resource ID exact=`compiled.definition.contractId`，不加prefix、不lowercase、不normalize。该ID已经由WO-001限制为UTF-8 `1..128` bytes、regex `^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$`，也是ITEM-06 safe ID的严格子集。
- application调用`repository.create({resourceId:contractId,definition:{schemaVersion:1,compiled},idempotencyKey})`恰好一次；registration adapter才向ITEM-06 mutation service补入fixed `changedFieldsDigest`，public/Port input不允许digest override。
- update必须`ref.kind="contract"`、`ref.revision===expectedRevision`且base revision `1..2147483646`；replacement先编译，随后要求`replacement.definition.contractId===ref.id`。不允许rename、alias或用current ID改写replacement。
- update patch reducer只在ITEM-06 ledger miss且exact current live base成立后执行一次；current internal variant/schema必须exact。replacement definition fingerprint与current exact相同是no-op，返回accepted `ADMIN_INPUT_INVALID`，Clock/Store commit 0；否则返回replacement canonical definition。
- delete base revision同为`1..2147483646`；policy/capability/reference count/digest不来自public input。
- list public own keys恰好`direction,limit`或`direction,limit,cursor`，也允许direction absent而不是`undefined`；absent投影internal `direction:null`。limit/cursor exact沿用ITEM-06：integer `1..200`；cursor absent或UTF-8 `1..4096` bytes、无C0/DEL，opaque且不trim/decode。
- idempotency key lexical/bounds由ITEM-06唯一validator拥有；本Action不复制regex/default/normalization。key在outer object中必须是own string data property；其进一步invalid由generic `ADMIN_INPUT_INVALID`映射。`create/update/delete`没有key自动生成。

### 4.3 Domain canonical bytes与digests

`UTF8`为无BOM `TextEncoder`；`FRAME(bytes)`为4-byte unsigned big-endian length加exact bytes；全部production SHA只调用accepted `sha256Digest`并返回lowercase `sha256:<64 hex>`。`fixedJson`只对本节已closed/fixed-key projection拼接；不得对arbitrary object依赖enumeration或`toJSON`。

```text
contractAdminDefinitionBytes =
  UTF8("prologue-contract-admin-definition-v1\0")
  || FRAME(UTF8(compiled.definitionCanonicalJson))

contractAdminPatchBytes =
  UTF8("prologue-contract-admin-patch-v1\0")
  || FRAME(UTF8(replacement.definitionCanonicalJson))

patchFingerprint = SHA256(contractAdminPatchBytes)

createChangedFields =
  "[\"contractId\",\"direction\",\"schemaDialect\",\"schema\",\"semanticValidator\",\"limits\"]"

updateChangedFields =
  "[\"direction\",\"schemaDialect\",\"schema\",\"semanticValidator\",\"limits\"]"

createChangedFieldsDigest = SHA256(
  UTF8("prologue-contract-admin-changed-fields-v1\0" + createChangedFields)
)

updateChangedFieldsDigest = SHA256(
  UTF8("prologue-contract-admin-changed-fields-v1\0" + updateChangedFields)
)

filterJson =
  "{\"schemaVersion\":1,\"direction\":" +
  (direction === null ? "null" : JSON.stringify(direction)) + "}"

contractAdminFilterBytes =
  UTF8("prologue-contract-admin-filter-v1\0" + filterJson)

contractAdminSummaryBytes =
  UTF8("prologue-contract-admin-summary-v1\0")
  || FRAME(canonicalExactRefBytes(summary.ref, "contract"))
  || FRAME(UTF8(summary.state))
  || FRAME(UTF8(summary.schemaFingerprint))
  || FRAME(UTF8(summary.limitsFingerprint))
  || FRAME(UTF8(summary.definitionFingerprint))
  || FRAME(UTF8(compileContractDefinitionV1(summary.definition).definitionCanonicalJson))
```

Definition codec descriptor固定：kind=`contract`、schemaVersion=`contract-admin-definition-v1`、maxCanonicalBytes=`524288`。`parse`只接受`ContractAdminDefinitionV1`，对`compiled.definition`调用WO-001 compiler并要求returned definition/schema/metrics/canonical strings/三个fingerprints与caller compiled value逐字段exact；成功返回fresh compiled wrapper。canonical bytes连续两次必须等于上式。不得用TypeScript shape、caller fingerprint或shallow freeze冒充recompile。

Patch codec只由registration拥有，不交给generic definition canonicalizer：validate/recompile replacement，bytes/digest如上。Query codec kind=`contract`、filter schemaVersion=`1`、summary schemaVersion=`1`、filter max=`512`、summary max=`524288`、sort exact`['id','revision']`。`parseFilter`只接受第4.1节closed filter；`matches`在direction为null时只返回true，否则code-unit exact比较`compiled.definition.direction`；`projectSummary`只接受active internal Contract variant并按第4.6节投影；canonical bytes如上。Summary不含owner/timestamps/Admin fingerprint/codec/receipt。

### 4.4 Nested snapshot codec与stored bytes

registration必须提供`CanonicalStoreCodec<AdminSnapshot<"contract", ContractAdminDefinitionV1>>`，codecId=`contract-admin-snapshot`、codecVersion=`1`。fixed header JSON exact键序：

```text
headerJson =
  {"schemaVersion":1,"kind":"contract","id":id,"revision":revision,
   "appId":appId,"ownerSubjectId":ownerSubjectId,"state":"active",
   "fingerprint":snapshotFingerprint,"createdAtMs":createdAtMs,
   "updatedAtMs":updatedAtMs}

contractAdminSnapshotBytes =
  UTF8("prologue-contract-admin-snapshot-record-v1\0")
  || FRAME(UTF8(headerJson))
  || FRAME(UTF8(value.compiled.definitionCanonicalJson))
```

上面换行只为阅读；production `headerJson`无whitespace，string用`JSON.stringify`，integers用无符号base10。encode closed-validate exact active snapshot、owner/ref/time/fingerprint/internal variant，重新编译definition并通过accepted `canonicalizeAdminDefinition/createImmutableAdminSnapshot`复算cross-link；caller supplied fingerprint drift为codec contract failure。

decode只解析exact tag/two frames/no trailing bytes。definition frame的canonical JSON固定含`semanticValidator`键：literal null表示returned definition必须省略该optional property，descriptor object表示保留。decoder先closed JSON-decode并按该规则构造fresh `ContractDefinition`（不把null传给compiler、也不mutate parsed object），再调用WO-001 compiler，要求其`definitionCanonicalJson`与原frame code-unit exact，随后用accepted Admin helpers重建snapshot并要求重编码byte-identical。unknown tag/key/frame、invalid UTF-8/JSON、owner/ref/time/schema/fingerprint/canonical drift统一`STORAGE_CORRUPT`，不返回partial value或raw bytes。

该nested codec只负责live snapshot；outer `AdminStoredRecord`与tombstone codec必须调用ITEM-06 `createAdminStoredRecordCodec/createAdminTombstoneCodec`，registrationVersion=`1`。本Action不得复制outer/tombstone bytes。

### 4.5 Registration exact facts与generic command inputs

| Fact | Exact value |
|---|---|
| kind | `contract` |
| definition / filter / summary schema | `contract-admin-definition-v1` / `1` / `1` |
| registrationVersion | `1` |
| stable sort | exact readonly `['id','revision']` |
| delete capability | `enabled` |
| delete policy | `deny_while_referenced` |
| generic ledger | registration构造恰好一个；create/update/delete共享 |
| reference truth | required injected ACT-006 Port；禁止no-active fallback |
| freeze / attachment | 不由本Port暴露；later owner另行组合 |

factory构造顺序固定：closed options→构造并closed-check definition/nested snapshot/patch/query codec descriptors→outer stored-record codec→one ledger→mutation service→query service→delete service with same ledger/codec and injected reference truth→返回只含bound `create/update/delete/get/list`的frozen Port。descriptor metadata在构造时检查；依赖具体值的double encode/decode/re-encode只在对应method处理该值时执行，factory不得伪造sample definition。任何codec/registration drift在service method可见前fail closed。

returned Port五个method的adapter顺序也固定：

1. `create` closed-validate typed input，用definition codec调用`canonicalizeAdminDefinition`一次，再调用mutation `create`并补fixed create changed-fields digest；
2. `update` closed-validate patch并recompile replacement，算patch fingerprint，调用mutation `update`并补fixed update digest；其唯一`prepareNextDefinition`执行第4.2节variant/ID/no-op reducer并返回canonical replacement；
3. `delete`只把exact ref/expected/key交给same-ledger delete service；
4. `get`只委托query get；
5. `list`只把typed filter/limit/optional cursor交给query list。

adapter不得把mutation/query/delete service、codec、ledger、owner、Store、Clock或referenceTruth暴露给application，也不得在method call时重建factory/ledger。

Generic command inputs固定：create typed payload fingerprint取ITEM-06 canonical Admin definition fingerprint；update取本页`patchFingerprint`；delete取ITEM-06 fixed delete payload。create/update分别传本页fixed changed-fields digest；delete digest由ITEM-06唯一拥有。owner/policy/capability从registration闭包注入，public不可覆盖。

为independent oracle自包含，generic command identity按accepted ITEM-06 preimage消费，不得在production重写：

```text
commandFingerprint = SHA256(
  UTF8("prologue-admin-command-v1\0")
  || FRAME(UTF8(ownerJson))
  || FRAME(UTF8(commandKind))
  || FRAME(targetBytes)
  || FRAME(UTF8(typedPayloadFingerprint))
  || FRAME(UTF8(base10ExpectedRevision))
  || FRAME(UTF8("deny_while_referenced"))
  || FRAME(UTF8(commandKind === "delete" ? "enabled" : "not-applicable"))
  || FRAME(UTF8(idempotencyKey))
  || FRAME(UTF8(changedFieldsDigest))
)

ledgerId = SHA256(UTF8(
  "prologue-admin-mutation-key-v1\0" +
  "{\"appId\":" + JSON.stringify(appId) +
  ",\"ownerSubjectId\":" + JSON.stringify(ownerSubjectId) +
  ",\"commandKind\":" + JSON.stringify(commandKind) +
  ",\"idempotencyKey\":" + JSON.stringify(idempotencyKey) + "}"
))
```

create target是kind/id/revision0 fixed JSON；update/delete target是accepted canonical exact ref bytes。测试可用test-only independent SHA重算expected，production只调用ITEM-06 service。

### 4.6 Public snapshot/page/receipt exact projection

shared Contract必须接受以下改动：

```ts
export interface ContractSnapshot<T> {
  readonly ref: ExactRef<"contract">;
  readonly definition: ContractDefinition;
  readonly schemaFingerprint: `sha256:${string}`;
  readonly limitsFingerprint: `sha256:${string}`;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly state: "active";
  readonly [contractType]?: T;
}

export interface DefinitionMutationReceipt<
  K extends "contract" | "product-function"
> {
  readonly previousRef: ExactRef<K>;
  /** exact tombstone ref */
  readonly ref: ExactRef<K>;
  readonly commandFingerprint: `sha256:${string}`;
  readonly mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
  readonly state: "tombstoned";
}
```

create/update从`AdminMutationReceipt.snapshot.value.compiled`投影active snapshot；要求receipt ref、snapshot ref、kind/id/revision、definition/resource ID与三个domain fingerprint exact，任何drift进入`RECONCILIATION_REQUIRED`。receiptRef/command/changed digest不添加到当前public create/update output。

delete投影`previousRef`、`ref=tombstoneRef`、`commandFingerprint`、`mutationReceiptRef`、`state='tombstoned'`；要求kind/id一致、tombstone revision=previous+1、policy=`deny_while_referenced`。不伪造`changedFieldsDigest`或`idempotencyReplay`。

get只投影live exact snapshot。ITEM-06 `RESOURCE_TOMBSTONED`映射not-found；不存在含old definition的tombstoned snapshot。list保持generic page `snapshotDigest/nextCursor`及items原序；tombstone/不匹配raw rows导致sparse/empty page时不跟随cursor补满。

## 5. Contract

### 5.1 Method fixed order

1. Factory先closed/self-check registration；失败无service暴露、Store/Clock/reference call 0。
2. `create`：outer exact key set与definition/key primitive shape→WO-001 compile→build internal definition/digests→`repository.create`一次→validate/project。definition与key同时非法时compiler issue优先于generic key error。
3. `update`：outer shape→exact ref/expected equality/base bound→compile replacement→resource ID equality→patch/digests→`repository.update`一次；ledger miss后generic current-state检查优先于patch reducer/no-op；CAS loser不重读/重试。
4. `delete`：outer shape→exact ref/expected equality/base bound→`repository.delete`一次；generic顺序为command/ledger→capability→current record→reference inspect/policy→prepared guarded commit→terminal receipt。
5. `get`：accepted exact ref validation→`repository.get`一次→cross-link/project；stale exact ref不retry latest。
6. `list`：outer keys/direction→buildfilter→`repository.list`一次；limit/cursor/domain filter由generic query validation→Host one raw page→original-order projection。cursor failure不fallback。
7. 所有success-looking generic output先closed/cross-link validate再return；invalid output不返回partial snapshot/page/receipt。

应用层不能在调用generic service前读Store，也不能为计算digest读取current state。generic ledger的validation→terminal replay/conflict→resource/reference/Clock优先级保持不变。

### 5.2 State machine与observable transitions

```text
absent --create(key, expected 0)--> active revision 1
active N --update(exact N, key)--> active N+1
active N --delete(exact N, key, ref count 0)--> tombstone N+1
tombstone N+1 --create/update/delete--> stable domain error; never resurrect
```

- create current live=`CONTRACT_ALREADY_EXISTS`；current tombstone=`CONTRACT_NOT_FOUND`，不复活。
- get只在current live ref exact等于caller ref时成功；same ID different revision=`CONTRACT_NOT_FOUND`，不泄漏current revision。
- update/delete absent/tombstone=`CONTRACT_NOT_FOUND`；live ref/expected drift=`CONTRACT_REVISION_CONFLICT`。
- revision `2147483647`不能再update/delete；视contract/storage invariant drift并进入`RECONCILIATION_REQUIRED`，不overflow。
- delete policy固定deny；reference count>0=`CONTRACT_IN_USE`。commit guard drift/resource race=`CONTRACT_REVISION_CONFLICT`。

### 5.3 唯一domain error policy（需要shared Contract接受）

`contract-admin.ts`拥有本Action唯一`createContractAdminError`。它只识别accepted frozen `ContractSchemaError`、`AdminError`与`RuntimeHostError` shape，按source factory policy重建；不按任意object的message/name/stack猜code。compiler error原样safe-copy；其他exact mapping：

| Accepted source | ITEM-05 code |
|---|---|
| local outer/ID/ref/revision input invalid；Admin `ADMIN_INPUT_INVALID\|QUERY_INVALID`；Host `RUNTIME_OPTIONS_INVALID` | `CONTRACT_INVALID` |
| Admin `RESOURCE_ALREADY_EXISTS` | `CONTRACT_ALREADY_EXISTS` |
| Admin `RESOURCE_NOT_FOUND\|RESOURCE_TOMBSTONED`；Host `NOT_FOUND` | `CONTRACT_NOT_FOUND` |
| Admin `REVISION_CONFLICT\|REF_STALE\|FINGERPRINT_MISMATCH`；Host `REVISION_CONFLICT` | `CONTRACT_REVISION_CONFLICT` |
| Admin `RESOURCE_IN_USE` | `CONTRACT_IN_USE` |
| Admin/Host `IDEMPOTENCY_CONFLICT` | `IDEMPOTENCY_CONFLICT` |
| Admin/Host `CURSOR_INVALID` | `CURSOR_INVALID` |
| Host `STORAGE_UNAVAILABLE\|CLOCK_UNSAFE\|HOST_TRANSPORT_UNAVAILABLE` | `CONTRACT_ADMIN_UNAVAILABLE` |
| Admin `CONTRACT_MISMATCH\|DELETE_NOT_ALLOWED\|RESOURCE_DISABLED\|RESOURCE_REVOKED\|RESOLUTION_DENIED\|SECURITY_CLAIM_INVALID\|CONFORMANCE_SETUP_INVALID\|ATTACHMENT_MISSING\|ATTACHMENT_MISMATCH\|ATTACHMENT_DUPLICATE`；Host `STORAGE_CORRUPT\|HOST_RESPONSE_INVALID`；所有其他accepted Host code；malformed/foreign/unknown error或success drift | `RECONCILIATION_REQUIRED` |

Shared code union必须新增`CONTRACT_ALREADY_EXISTS`、`CONTRACT_ADMIN_UNAVAILABLE`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`；recovery union新增`remove_references`。不新增自动retry token；尤其list cursor可能已消费。固定policy：

| Code | retry | recovery |
|---|---|---|
| `CONTRACT_INVALID` | `never` | `fix_input` |
| `CONTRACT_ALREADY_EXISTS` | `never` | `fix_input` |
| `CONTRACT_NOT_FOUND` | `never` | `refresh_ref` |
| `CONTRACT_REVISION_CONFLICT` | `never` | `refresh_ref` |
| `CONTRACT_IN_USE` | `never` | `remove_references` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `CURSOR_INVALID` | `never` | `refresh_ref` |
| `CONTRACT_ADMIN_UNAVAILABLE` | `never` | `reconcile` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |

shared Contract另增closed `ContractAdminIssueCode = 'CONTRACT_ADMIN_INPUT_INVALID'`，并令`ContractFunctionError.issueRefs[].code`为`ContractSchemaIssueCode | ContractAdminIssueCode`。非compiler Admin input error的safe issue固定exact一项`{code:'CONTRACT_ADMIN_INPUT_INVALID',path:'/'}`；本地replacement ID mismatch path=`/replacement/contractId`，code=`CONTRACT_ID_INVALID`；其他compiler issues保持WO-001 exact code/path。error own enumerable keys只允许`name,code,retry,recovery`加存在时的copied `contractRef/issueRefs`；`name='ContractFunctionError'`、`message===code`、`stack=undefined`、object frozen。不得回显owner、schema/definition/filter/cursor/key、current revision、reference IDs/count、raw cause、Store bytes、path或Host metadata。

### 5.4 CAS、idempotency与并发

- public identity固定`owner × commandKind × idempotencyKey`，full target/payload/expected/policy/capability/changed fields进入command fingerprint。same identity/same fingerprint并发共享一个durable terminal；same identity/different fingerprint在resource/reference/Clock前=`IDEMPOTENCY_CONFLICT`。
- compiler与outer validation始终在generic ledger前。已成功key后来提交变为invalid definition时返回`CONTRACT_INVALID`而不是读取旧terminal；变为另一合法definition时generic key conflict优先于resource/reference/Clock。
- same active revision两个不同key updates/deletes最多一个CAS/guarded commit winner；loser是revision conflict/not-found truth，绝不自动读取latest、merge、换key或返回winner receipt。
- delete vs ProductFunction reference add：add先线性化→delete in-use；delete先线性化→add由ACT-006返回tombstoned/not-found domain truth；不能双方成功。
- reference remove或set drift使prepared guard变化→当前delete terminal revision conflict；caller刷新后必须新key。旧key永远重放原terminal，不能在环境变化后重新判定。
- returned/canonicalized data全量detached/deep-frozen；caller并发修改原definition/filter/ref不改变command、snapshot或digest。

## 6. 行为与边界

### 6.1 Cancel / timeout

CRUD API没有`AbortSignal`、deadline、timer或timeout字段；本Action不发明隐式timeout。caller丢弃Promise不撤销已进入ITEM-06的command/query：

- generic service调用前由outer取消的正确做法是不调用本API，所有effect 0；
- service开始后必须等待accepted terminal/Host error，不能用JS race把已提交结果伪成cancelled；
- list cursor可能在Host call时已消费；response loss、outer cancellation或projection failure后禁止自动重放同token，只能无cursor开始新window；
- future cancellable API需要new Contract/review，不在实现中读取ad-hoc `signal` extra key。

### 6.2 Crash / restart / reconciliation

- compiler或ledger prepare前crash：无durable mutation；原合法command可同key重发。
- ledger prepared后crash：public重入仍可重跑pure compiler以重建same typed command；generic ledger命中prepared后只apply durable intent，不再运行patch reducer/Clock/reference inspect来替换intent。
- resource/guarded tombstone commit后response loss：同key重入原phase并由Store/reference transaction的idempotency receipt证明；不能证明old/new时返回Admin unavailable/reconciliation，不猜成功。
- finalize response loss：同key读terminal，返回byte-equivalent snapshot/delete receipt；没有memory replay flag。
- restart保留AtomicStore rows、ledger与Host cursor policy；service factory重建codec/registration必须byte-equivalent。process内semantic attachment为空与本ActionCRUD无关，snapshot不得写`attached=true`。
- storage corrupt、malformed success或unknown outcome不repair、不delete row、不rollback、不自动重放；进入`RECONCILIATION_REQUIRED`并由外部运维流程处理。
- tombstone不可rollback/physical delete/recreate。未来补偿必须新显式Contract与revision策略，不能复活旧exact ref。

### 6.3 Security / privacy boundary

- OwnerScope只由Runtime composition注入并关闭在registration/service；public/App input出现owner/app/principal/store/clock/policy/capability/guard/digest/receipt字段均closed reject。
- Contract schema可能含业务结构，但error/event/log/receipt不得携带definition/schema/canonical JSON/cursor/key/owner/reference set/Store bytes。fixture只含synthetic结构且无secret、prompt、response、endpoint或绝对路径。
- JS不读取secret、filesystem/network/environment，不执行schema或semantic descriptor；Host唯一拥有durable store、clock与cursor真实性。
- 禁止consumer deep importgeneric Admin、codec或repository；public只经WO-013 facade。Port/registration不从package root export。
- 禁止latest/name lookup、in-process mutex/Map/reverse index、last-writer-wins、retry loop、cursor解析、random/time/path/function identity进入digest。
- focused MemoryHost/recording reference adapter只证明Contract与调用序；不能声称SQLite crash durability、Host authentication、cursor unforgeability或cross-row production transaction安全。

### 6.4 Reference race truth table

| Linearization | Contract delete | ProductFunction relation add | Contract row |
|---|---|---|---|
| existing active refs at inspect | `CONTRACT_IN_USE` | unchanged | active N |
| add commits before guarded delete | `CONTRACT_IN_USE`或guard-changed→revision conflict | success | active N |
| delete commits before add | success tombstone N+1 | ACT-006 tombstoned/not-found | tombstone N+1 |
| pre-dispatch use guard commits before delete | `CONTRACT_IN_USE`或guard-changed→revision conflict | Provider dispatch可按fence继续 | active N直到guard释放 |
| delete commits beforepre-dispatch use guard | success tombstone N+1 | guard失败，Provider call 0 | tombstone N+1 |
| ref remove changes guard before delete commit | revision conflict | remove success | active N |
| two delete keys race same N | one success | n/a | tombstone N+1；loser不可返回winner receipt |

任何两边都success、count来自eventual index、inspect后普通Store CAS、或process lock才正确的实现都是Contract violation。

## 7. 验收

### 7.1 Conditional write allowlist / denylist

只有BLOCK-01/07的Plan修订accepted后，执行allowlist才恰好为：

1. `packages/sdk/src/function/application/contract-admin.ts`
2. `packages/sdk/src/function/ports/contract-repository.ts`
3. `packages/sdk/src/function/contract-admin-registration.ts`
4. `packages/sdk/test/fixtures/item-05/contract-admin-v1.json`
5. `packages/sdk/test/item-05/contract-admin.test.ts`

永久deny：WO-001/002/003和ACT-005以后任何source/test/fixture；ITEM-02/06 source；public/testing entrypoint、API Report、example；ProductFunction/relation transaction实现；Host/Rust/Tauri/Provider/Operation/Event/ResultResource；package/lock/config/dependency；其他Item与其他fixture；artifact/evidence/manifest/vendor/migration。不得顺手改shared Contract/Plan/Behavior来“适配实现”；缺seam立即停止并回到design owner。

### 7.2 `FX-ITEM-05-012` closed schema

不重编号既有fixture。新增`contract-admin-v1.json`，root和每个nested object/union都等价于JSON Schema `additionalProperties:false`；数组dense、有本节exact长度/顺序；optional一律用discriminated union，不用显式`undefined`。SHA字段必须是hand-authored literal lowercase `sha256:<64 hex>`。

```ts
interface FxItem05012V1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-012";
  readonly source: Readonly<{
    validFixtureId: "FX-ITEM-05-001";
    validFixtureSha256: `sha256:${string}`;
    hostileFixtureId: "FX-ITEM-05-002";
    hostileFixtureSha256: `sha256:${string}`;
  }>;
  readonly registration: Readonly<{
    kind: "contract";
    definitionSchemaVersion: "contract-admin-definition-v1";
    filterSchemaVersion: "1";
    summarySchemaVersion: "1";
    registrationVersion: 1;
    sort: readonly ["id", "revision"];
    deleteCapability: "enabled";
    deletePolicy: "deny_while_referenced";
  }>;
  readonly seeds: readonly FxContractAdminSeed[]; // exact 3, ordered a/b/c
  readonly cases: readonly FxContractAdminCase[]; // exact 32 IDs below
  readonly mutants: readonly FxContractAdminMutant[]; // exact 16 IDs below
}

interface FxContractAdminSeed {
  readonly seedId: "contract-a" | "contract-b" | "contract-c";
  readonly sourceCaseId: "scalar-null" | "object-closed" | "semantic-validator";
  readonly contractId: string;
  readonly direction: "input" | "output";
  readonly definitionCanonicalJson: string;
  readonly definitionFingerprint: `sha256:${string}`;
  readonly adminDefinitionBytesHex: string;
  readonly adminDefinitionFingerprint: `sha256:${string}`;
  readonly createChangedFieldsDigest: `sha256:${string}`;
  readonly updateChangedFieldsDigest: `sha256:${string}`;
  readonly patchFingerprint: `sha256:${string}`;
}

type FxDefinitionSource =
  | Readonly<{ kind: "valid"; seedId: FxContractAdminSeed["seedId"] }>
  | Readonly<{ kind: "hostile"; sourceCaseId:
      "contract-id-invalid" | "definition-extra-key" | "precedence-contract" }>;

type FxContractAdminCommand =
  | Readonly<{ kind: "create"; definitionSource: FxDefinitionSource; key: string }>
  | Readonly<{ kind: "update"; ref: FxRef; expectedRevision: number;
      definitionSource: FxDefinitionSource; key: string }>
  | Readonly<{ kind: "delete"; ref: FxRef; expectedRevision: number;
      key: string }>
  | Readonly<{ kind: "get"; ref: FxRef }>
  | Readonly<{ kind: "list"; direction: "input" | "output" | null;
      limit: number; cursorToken: "absent" | "opaque-a" | "replayed-a" }>;

type FxSchedule =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "parallel"; lane: "same-key" | "different-key" }>
  | Readonly<{ kind: "fault"; point: "before-prepared" | "after-prepared" |
      "after-resource-commit" | "after-finalize" }>
  | Readonly<{ kind: "reference-race"; winner: "add" | "delete" | "remove" }>;

interface FxRef {
  readonly kind: "contract" | "admin-mutation-receipt";
  readonly id: string;
  readonly revision: number;
}

type ContractAdminExpectedCode =
  | "CONTRACT_INVALID" | "CONTRACT_ALREADY_EXISTS" | "CONTRACT_NOT_FOUND"
  | "CONTRACT_REVISION_CONFLICT" | "CONTRACT_IN_USE"
  | "IDEMPOTENCY_CONFLICT" | "CURSOR_INVALID"
  | "CONTRACT_ADMIN_UNAVAILABLE" | "RECONCILIATION_REQUIRED";

type FxContractAdminCaseId =
  | "ADM-01-registration" | "ADM-02-create" | "ADM-03-create-replay"
  | "ADM-04-create-key-conflict" | "ADM-05-create-existing"
  | "ADM-06-create-invalid-definition"
  | "ADM-07-create-invalid-definition-vs-key" | "ADM-08-get-exact"
  | "ADM-09-get-stale" | "ADM-10-get-tombstone"
  | "ADM-11-list-direction" | "ADM-12-list-sparse-page"
  | "ADM-13-list-cursor-replay" | "ADM-14-update"
  | "ADM-15-update-replay" | "ADM-16-update-key-conflict"
  | "ADM-17-update-id-mismatch" | "ADM-18-update-noop"
  | "ADM-19-update-cas-race" | "ADM-20-delete"
  | "ADM-21-delete-replay" | "ADM-22-delete-reference-present"
  | "ADM-23-delete-reference-add-race" | "ADM-24-delete-double-race"
  | "ADM-25-crash-before-prepared" | "ADM-26-crash-after-prepared"
  | "ADM-27-crash-after-resource-commit"
  | "ADM-28-restart-terminal-replay"
  | "ADM-29-host-unavailable-redaction"
  | "ADM-30-host-corrupt-reconciliation"
  | "ADM-31-caller-mutation-detach" | "ADM-32-promise-drop-no-cancel";

type FxContractAdminMutantId =
  | "MUT-01-skip-compiler" | "MUT-02-prefix-resource-id"
  | "MUT-03-allow-contract-rename" | "MUT-04-latest-get"
  | "MUT-05-ledger-per-method" | "MUT-06-no-active-reference-fallback"
  | "MUT-07-auto-retry-cas" | "MUT-08-tombstoned-value-snapshot"
  | "MUT-09-memory-replay-flag" | "MUT-10-refill-sparse-page"
  | "MUT-11-replay-consumed-cursor"
  | "MUT-12-accept-key-different-payload"
  | "MUT-13-shallow-copy-caller" | "MUT-14-preimage-field-reorder"
  | "MUT-15-leak-owner-or-cursor" | "MUT-16-process-lock-reference-race";

interface FxExpectedDurableState {
  readonly resourceId: string | null;
  readonly resourceRevision: number | null;
  readonly resourceState: "absent" | "active" | "tombstoned";
  readonly ledgerState: "absent" | "prepared" | "committed" | "rejected";
  readonly ledgerRevision: number | null;
  readonly referenceCount: number;
}

interface FxContractAdminCase {
  readonly caseId: FxContractAdminCaseId;
  readonly command: FxContractAdminCommand;
  readonly schedule: FxSchedule;
  readonly expected: Readonly<{
    outcome: "snapshot" | "delete_receipt" | "page" | "error";
    code: ContractAdminExpectedCode | null;
    ref: FxRef | null;
    previousRef: FxRef | null;
    itemRefs: readonly FxRef[];
    commandFingerprint: `sha256:${string}` | null;
    mutationReceiptRef: FxRef | null;
    state: FxExpectedDurableState;
    stateDigest: `sha256:${string}`;
    calls: Readonly<{
      compiler: number; adminCreate: number; adminUpdate: number;
      adminDelete: number; adminGet: number; adminList: number;
      clock: number; storeGet: number; storeCommit: number;
      referenceInspect: number; referenceCommit: number;
      valueValidator: 0; attachmentRegistry: 0;
    }>;
  }>;
}

interface FxContractAdminMutant {
  readonly mutantId: FxContractAdminMutantId;
  readonly killedBy: readonly FxContractAdminCaseId[];
}
```

`FxRef` own keys exact为`kind,id,revision`，ID/revision服从accepted exact rules；`mutationReceiptRef`如非null必须kind为`admin-mutation-receipt`，其余ref必须kind为`contract`。fixture list command的`direction:null`表示public property absent，test不得把null传给public API。合法command key是UTF-8 `1..64` bytes并匹配`^key-[a-z0-9-]+$`；唯一invalid sentinel exact为`"bad key"`且只允许ADM-07使用，用来证明definition compiler错误先于generic key错误。hex是even-length lowercase、长度`2..1048576`；counts是integer `0..4`，itemRefs长度`0..200`；state revision为null或integer `1..2147483647`，reference count为`0..2147483647`。fixture不得保存raw owner、cursor text、schema object、key以外的auth fact、reference IDs、Host cause/path或callback。

`stateDigest`不是opaque随意值。`stateJson`固定无whitespace键序：

```text
{"resourceId":resourceIdOrNull,"resourceRevision":revisionOrNull,
 "resourceState":resourceState,"ledgerState":ledgerState,
 "ledgerRevision":ledgerRevisionOrNull,"referenceCount":referenceCount}

stateDigest = SHA256(
  UTF8("prologue-contract-admin-fixture-state-v1\0" + stateJson)
)
```

上面换行只为阅读；strings用`JSON.stringify`、null用literal `null`、integers用无符号base10。test-only oracle从`expected.state`独立重算并与literal digest比，再检查MemoryHost bounded projection；production不实现该fixture-only preimage。

Exact case order：

```text
ADM-01-registration
ADM-02-create
ADM-03-create-replay
ADM-04-create-key-conflict
ADM-05-create-existing
ADM-06-create-invalid-definition
ADM-07-create-invalid-definition-vs-key
ADM-08-get-exact
ADM-09-get-stale
ADM-10-get-tombstone
ADM-11-list-direction
ADM-12-list-sparse-page
ADM-13-list-cursor-replay
ADM-14-update
ADM-15-update-replay
ADM-16-update-key-conflict
ADM-17-update-id-mismatch
ADM-18-update-noop
ADM-19-update-cas-race
ADM-20-delete
ADM-21-delete-replay
ADM-22-delete-reference-present
ADM-23-delete-reference-add-race
ADM-24-delete-double-race
ADM-25-crash-before-prepared
ADM-26-crash-after-prepared
ADM-27-crash-after-resource-commit
ADM-28-restart-terminal-replay
ADM-29-host-unavailable-redaction
ADM-30-host-corrupt-reconciliation
ADM-31-caller-mutation-detach
ADM-32-promise-drop-no-cancel
```

Exact mutant order：

```text
MUT-01-skip-compiler
MUT-02-prefix-resource-id
MUT-03-allow-contract-rename
MUT-04-latest-get
MUT-05-ledger-per-method
MUT-06-no-active-reference-fallback
MUT-07-auto-retry-cas
MUT-08-tombstoned-value-snapshot
MUT-09-memory-replay-flag
MUT-10-refill-sparse-page
MUT-11-replay-consumed-cursor
MUT-12-accept-key-different-payload
MUT-13-shallow-copy-caller
MUT-14-preimage-field-reorder
MUT-15-leak-owner-or-cursor
MUT-16-process-lock-reference-race
```

### 7.3 Independent oracle / mutation strength

- fixture canonical JSON、domain/generic preimage与expected SHA只由test-only `node:crypto` oracle按本页bytes独立重算；test不得importproduction `sha256Digest`、codec/digest helper来生成expected，也不得在运行时改写fixture。
- 每个seed的literal canonical/digest先与independent oracle比，再与production output比；改变tag、frame、field order、null/absent、resource ID或任一byte必须至少杀死一个named mutant。
- test定义16个deliberately wrong local functions/adapters，对每个`mutantId`运行其`killedBy` cases并断言至少一项失败；仅做source regex或snapshot text不算mutation kill。
- reference fake只接受fixture schedule并输出ITEM-06 closed union；test断言inspect/commit call order和effect count。`MUT-16`必须被truth-table oracle拒绝，但结果不作为production transaction证据。
- 用accepted deterministic AtomicStore/Clock测试generic composition；Clock reading、fault point与Store response由test固定，不从wall clock/random/environment读取。
- source scan额外拒绝`Date.now`、timer、`node:crypto` production import、WebCrypto、`eval`、dynamic import、fetch、generic JSON bag、Map/WeakMap/mutex、no-active declaration与silent latest tokens。

### 7.4 Acceptance matrix

| 类别 | 必须证明 |
|---|---|
| Positive | create/get/list/update/delete exact projection；direction filter；opaque continuation；three fingerprints与receipt cross-links |
| Negative | malformed wrapper/ref/revision/key/filter/cursor、invalid definition、rename/no-op、duplicate/tombstone/foreign、in-use、unsafe generic output均safe error且正确zero-call fence |
| Boundary | contract ID、definition bytes、revision `1/2147483646/2147483647`、limit `1/200`、cursor `1/4096` bytes、null/absent direction、digest one-bit drift |
| Concurrency | same/different key races、update/delete CAS、delete/delete、reference add/remove/delete linearization；无auto retry/latest/merge |
| Idempotency | same command returnsbyte-equivalent terminal，different fingerprint conflicts before resource/reference/Clock；no replay flag |
| Crash/restart | four durable fences；prepared resumes same intent；commit/finalize response loss；restart terminal replay；tombstone never resurrects |
| Cancel/timeout | promise drop不撤销；无hidden timer/signal；consumed cursor不自动replay |
| Security | owner/definition/cursor/raw cause/path/Store bytes零泄漏；public无owner/policy/guard override；all outputs detached frozen |

## 8. 失败与恢复

### 8.1 Design/source gate（当前故意失败）

design owner只有关闭第0节全部design blockers后，才可把`accepted`改为`true`并填入**实际文件**SHA；执行者不得自行改gate或用doc hash代替source hash。

```text
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const accepted=false;const pins={};const required=['packages/sdk/src/function/domain/contract.ts','packages/sdk/src/kernel/sha256.ts','packages/sdk/src/host/contract.ts','packages/sdk/src/host/errors.ts','packages/sdk/src/storage/atomic-store.ts','packages/sdk/src/kernel/admin/errors.ts','packages/sdk/src/kernel/admin/exact-ref.ts','packages/sdk/src/kernel/admin/snapshot.ts','packages/sdk/src/kernel/admin/commands.ts','packages/sdk/src/kernel/admin/stored-record.ts','packages/sdk/src/kernel/admin/mutation-service.ts','packages/sdk/src/kernel/admin/queries.ts','packages/sdk/src/kernel/admin/delete-policy.ts','packages/sdk/src/kernel/admin/tombstone.ts','packages/sdk/src/kernel/admin/delete-service.ts'];if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');for(const p of required){if(!existsSync(p))throw new Error('MISSING:'+p);const h=createHash('sha256').update(readFileSync(p)).digest('hex');if(pins[p]!==h)throw new Error('SHA_DRIFT:'+p)}"]
```

### 8.2 Toolchain与fixture gate

```text
["node","--input-type=module","--eval","import{execFileSync}from'node:child_process';const exact=(a,b)=>{if(a.trim()!==b)throw new Error(a+' != '+b)};exact(process.version,'v24.14.0');exact(execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--version'],{encoding:'utf8'}),'Version 5.9.3');if(!execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','--version'],{encoding:'utf8'}).startsWith('vitest/4.1.10 '))throw new Error('VITEST_DRIFT')"]
```

```text
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p='packages/sdk/test/fixtures/item-05/contract-admin-v1.json',x=JSON.parse(readFileSync(p,'utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),cases='ADM-01-registration,ADM-02-create,ADM-03-create-replay,ADM-04-create-key-conflict,ADM-05-create-existing,ADM-06-create-invalid-definition,ADM-07-create-invalid-definition-vs-key,ADM-08-get-exact,ADM-09-get-stale,ADM-10-get-tombstone,ADM-11-list-direction,ADM-12-list-sparse-page,ADM-13-list-cursor-replay,ADM-14-update,ADM-15-update-replay,ADM-16-update-key-conflict,ADM-17-update-id-mismatch,ADM-18-update-noop,ADM-19-update-cas-race,ADM-20-delete,ADM-21-delete-replay,ADM-22-delete-reference-present,ADM-23-delete-reference-add-race,ADM-24-delete-double-race,ADM-25-crash-before-prepared,ADM-26-crash-after-prepared,ADM-27-crash-after-resource-commit,ADM-28-restart-terminal-replay,ADM-29-host-unavailable-redaction,ADM-30-host-corrupt-reconciliation,ADM-31-caller-mutation-detach,ADM-32-promise-drop-no-cancel'.split(','),mutants='MUT-01-skip-compiler,MUT-02-prefix-resource-id,MUT-03-allow-contract-rename,MUT-04-latest-get,MUT-05-ledger-per-method,MUT-06-no-active-reference-fallback,MUT-07-auto-retry-cas,MUT-08-tombstoned-value-snapshot,MUT-09-memory-replay-flag,MUT-10-refill-sparse-page,MUT-11-replay-consumed-cursor,MUT-12-accept-key-different-payload,MUT-13-shallow-copy-caller,MUT-14-preimage-field-reorder,MUT-15-leak-owner-or-cursor,MUT-16-process-lock-reference-race'.split(',');if(!keys(x,['schemaVersion','fixtureId','source','registration','seeds','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-012'||!Array.isArray(x.seeds)||x.seeds.length!==3||x.cases.map(v=>v.caseId).join(',')!==cases.join(',')||x.mutants.map(v=>v.mutantId).join(',')!==mutants.join(',')||new Set(cases).size!==32||new Set(mutants).size!==16)throw new Error('FIXTURE_SHAPE');const raw=JSON.stringify(x);if(/authorization|bearer|secret|responseBody|prompt|endpoint/i.test(raw)||raw.includes('/Users/'))throw new Error('SENSITIVE_FIXTURE')"]
```

### 8.3 Focused Vitest / TypeScript exact argv

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/contract-admin.test.ts"]
```

```text
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/application/contract-admin.ts","packages/sdk/src/function/ports/contract-repository.ts","packages/sdk/src/function/contract-admin-registration.ts","packages/sdk/test/item-05/contract-admin.test.ts"]
```

### 8.4 Source-boundary与whitespace exact argv

```text
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/ports/contract-repository.ts','packages/sdk/src/function/contract-admin-registration.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n');for(const[x,r]of[['node crypto',/node:crypto|createHash\\s*\\(/],['web crypto',/subtle\\.digest|crypto\\.subtle/],['ambient time',/Date\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|\\bfetch\\s*\\(|import\\s*\\(/],['process state',/\\b(?:Weak)?Map\\s*[<(]|mutex|latest/i],['no-active fallback',/createNoActiveReferenceTruthAdapter|activeReferenceCreatePaths/],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/]])if(r.test(s))throw new Error('FORBIDDEN:'+x);if(/AtomicStorePort|ClockPort|createAdminMutationLedger/.test(readFileSync(fs[0],'utf8')))throw new Error('APPLICATION_LAYER_IO');if(/AtomicStorePort|ClockPort|createAdminMutationLedger/.test(readFileSync(fs[1],'utf8')))throw new Error('PORT_LAYER_IO')"]
```

```text
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/ports/contract-repository.ts','packages/sdk/src/function/contract-admin-registration.ts','packages/sdk/test/fixtures/item-05/contract-admin-v1.json','packages/sdk/test/item-05/contract-admin.test.ts'];for(const p of fs){const s=readFileSync(p,'utf8');if(/\\r/.test(s)||!/\\n$/.test(s)||/[ \\t]+$/m.test(s))throw new Error('WHITESPACE:'+p)}"]
```

所有argv从repository root直接执行；不使用package-manager wrapper，不写artifact/evidence，不修改fixture。timeout建议：gate 30s、Vitest 240s、TypeScript 180s、source/whitespace 30s。

### 8.5 Definition of Done

- [ ] `DOD-01` 第0节design blockers全部由唯一owner关闭，shared Plan/Contract/Behavior/README与本页byte/field/owner一致；页首设计`ready`。
- [ ] `DOD-02` WO-001和ITEM-06 WO-001～004均`ready / done`，actual source pins填入并通过；页首执行`ready`后才开工。
- [ ] `DOD-03` 改动恰好五个allowlist文件；无denylist、package/lock、artifact/evidence/manifest漂移。
- [ ] `DOD-04` typed Definition/Patch/Filter/Summary、resource identity、registration facts、nested codec与全部domain/generic preimage逐字匹配。
- [ ] `DOD-05` create/update/delete/get/list fixed order、one ledger、CAS/idempotency、one raw page、delete reference guard与public projections全部通过32 cases。
- [ ] `DOD-06` shared public snapshot/receipt不含不可证明`tombstoned value/idempotencyReplay/changedFieldsDigest`；cross-link drift fail closed。
- [ ] `DOD-07` 9-code error mapping/policy、precedence与redactionexact；raw Admin/Host/unknown error不穿透。
- [ ] `DOD-08` crash/restart/cursor/cancel/timeout/race truth全部通过；无automatic replay/latest/repair/recreate。
- [ ] `DOD-09` FX-012 deep closed schema、3 seeds、32 ordered cases、16 mutants和literal independent SHA oracle通过；每个mutant有named kill。
- [ ] `DOD-10` direct toolchain/fixture/Vitest/TypeScript/source/whitespace argv全部exit 0；focused tests无skip/todo/only。
- [ ] `DOD-11` review确认MemoryHost/reference fake只证明Contract，不声称Host/cross-row production safety；无secret/schema/cursor/owner/path泄漏。

### 8.6 Handoff

- 给WO-006：resource ID=`contractId`，只消费exact active refs；`function-repository.ts`必须成为definition relation、active use guard与reference-truth transaction唯一owner，并满足第3.3/6.4节。
- 给WO-007/008与ITEM-03 WO-011：本snapshot不是use authorization；另取accepted freeze/attachment/fence，并经同一relation owner建立/释放active use guard；Provider dispatch前拒绝stale/tombstoned/direction/mismatch。
- 给WO-013：只投影本页`ContractAdminService`，不exportrepository/registration/codec/generic Admin；同步public API/API report由其owner完成。
- 给ITEM-14/20/21/27：只依赖public Contract/ref/snapshot；不deep import内部admin schema或推断tombstone body。
- 给review/CI：只需Git diff、direct commands与测试事实；不生成额外结果目录。未决仅允许记录第0节仍未关闭的owner-owned blockers，不能由实现者在代码中兼容shim。

## 9. 开工顺序

1. ITEM-05 design owners按第0节顺序关闭`BLOCK-05-004-01～07、09`，同步shared Plan/Contract/Behavior、README状态投影与受影响consumer pins；若接受的shape/preimage不同，先重审本页。
2. reviewer逐项确认第1～8节、五文件allowlist、唯一write/reference owner、fixture/mutation oracle与direct argv；全部闭合后才把设计状态改为`ready`。
3. 等待WO-001及ITEM-06 WO-001～004 source/tests `ready / done`，填actual source SHA并运行source gate；全部前置accepted后才把执行状态改为`ready`。
4. 执行者一次只领取本WO，只改五个allowlist文件，按registration→Port/application→fixture/test顺序实现；遇到Contract/owner/transaction缺口立即停止，不写compat shim。
5. 依次运行第8节全部direct argv与repository docs check；review Git diff、测试和未决项。完成后只handoff变更文件、检查结果与真实剩余blocker，不生成额外证据目录。
