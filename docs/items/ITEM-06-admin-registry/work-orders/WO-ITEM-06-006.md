# WO-ITEM-06-006 技术任务书（current-owner/readiness revision 2）

> Revision 2 取代 revision 1 的旧前置与 import-owner 描述。Executable attachment 的 Item-local Contract 已闭合；执行者不得从 WO-005、领域实现、历史代码或聊天记录补猜 callback/lease/detach 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-006` |
| Design anchor / revision | `admin-attachment-registry-current-owner-v2` / `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Item design binding | Plan `1.0.0-rc.9`；Contract `1.0.0-rc.7`；Behavior `1.0.0-rc.8` |
| 已完成直接前置 | `WO-ITEM-02-002`、`WO-ITEM-06-001` 均 `done/accepted`；shared-kernel owner amendment `WO-ITEM-02-002-D` 已由 WO-001 消费 |
| 实现 allowlist | `attachment-registry.ts` + `attachment-restart-v1.json` + `attachment-registry.test.ts`，恰好三文件 |

**Revision 2 readiness 裁决：** `WO-ITEM-06-001` 已完成；current `kernel/identity.ts`、`kernel/sha256.ts`、`kernel/admin/errors.ts` 与 `kernel/admin/exact-ref.ts` 已提供本 Action 所需的唯一 declarations、同步 digest primitive、Admin error factory/policy及 exact-ref helpers。`WO-ITEM-02-002` 的 verified `RuntimeIdentity.runtimeInstanceId` 边界也已完成。因此当前没有 source 或 Contract blocker，设计/执行签为 `ready / ready`。执行者仍不得复制 hash primitive、重声明 exact ref、另建 AdminError factory，或创建临时/第二 callback Map。

**实现验收：** 三文件 allowlist 已完成并经独立代码复审接受。Focused Vitest 的 `CASE-01`～`CASE-14` 全部通过，direct strict TypeScript 通过；primitive invalid-return 的 closed-shape/frozen/value equality、fixture-driven lease/detach 顺序、restart/ABA/并发与零状态泄漏均已由实际测试覆盖。执行状态据此更新为 `done`。

本 revision 按当前单人仓库流程读取 current owner/source 与实际 diff，不建立普通源码 SHA pin、历史 pre/postimage、全树 snapshot、zero-drift 或独立 evidence/result 目录；Plan rc.9 的旧generic source-pin/action-evidence流程不作为本Action执行门。下文所有 `sha256:`、receipt/lease digest及 literal digest vector都是产品协议语义，必须保留并按固定 preimage验收。

本页在当时关闭了 WO-ITEM-06-005 的 attachment Contract gap：full descriptor、resolve-use-lease、detach/restart race 都已冻结。后续 WO-005 revision 2 已独立完成并 `done/accepted`；Policy、dispatch fence 与 capability evaluator 继续属于各自下游 owner，不是 WO-005 或本页尚未关闭的前置。

## 1. 功能与目标

交付 executable attachment 的唯一 process-local registry，使 durable definition / frozen receipt 只保存可验证 descriptor，而真实 JS callback 始终留在当前 Runtime process 内：

- full descriptor exact 为 `ref + key + version + fingerprint`，没有name-only/latest resolve；
- 每个 Runtime instance / owner composition只有一个 callback slot owner；
- `attach`支持same descriptor + same callback identity安全重试，但不自动替换不同callback或descriptor；
- `resolveUseLease`返回只供当前pre-dispatch call持有的process-local lease，不直接执行callback；
- `detach`用current attachment receipt digest防止detach→reattach的ABA误删；
- resolve与detach并发只有一个线性化顺序：已发lease继续指向旧callback，detach先赢则后续resolve missing；
- process restart后registry为空，definition仍可Admin inspect，但在full-descriptor exact reattach前execution fail closed；
- descriptor/receipt/lease metadata copied/frozen，callback不复制、不冻结、不hash、不持久化、不进入error/log。

用户可观察结果是：Function、Tool、Skill、Hook或Provider definition可以跨restart保留并被管理，但旧process callback不会被伪恢复；版本/fingerprint漂移不会silent replace；一次已经取得的pre-dispatch lease不因随后detach突然变成另一个callback。

## 2. 必要背景与系统边界

### 2.1 Accepted前置

| 前置 | Accepted source | 本任务只消费的事实 |
|---|---|---|
| `WO-ITEM-02-001`（经 accepted WO-001） | `packages/sdk/src/kernel/sha256.ts` | current value export `sha256Digest`；receipt/lease产品 digest只调用它，不复制算法/constants |
| `WO-ITEM-02-002`、`WO-ITEM-02-002-D`（经 accepted WO-001） | `packages/sdk/src/kernel/identity.ts` | current declarations `ExactRef<K>` / `RuntimeIdentity`；composition只把已验证的`RuntimeIdentity.runtimeInstanceId`交给factory，App/JS不能补造 |
| CTR-ITEM-02-002 Host boundary | `packages/sdk/src/host/contract.ts` | 只拥有handshake/Port边界与identity type compatibility re-export；本Action production target不得import Host |
| `WO-ITEM-06-001` | `packages/sdk/src/kernel/admin/errors.ts`、`packages/sdk/src/kernel/admin/exact-ref.ts` | current `AdminError` / `createAdminError`与`validateExactRef` / `canonicalExactRefBytes`唯一owners；`snapshot.ts`是accepted sibling但本Action不import |
| `CTR-ITEM-06-006` / `BEH-ITEM-06-008/010` | Plan `1.0.0-rc.9`、Contract `1.0.0-rc.7`、Behavior `1.0.0-rc.8` | three-file owner、full descriptor、single owner、receipt/lease preimage、linearization、restart、redaction与stable errors |
| `FX-ITEM-06-005` | 本Action在allowlist内创建的fixture | descriptor/generation/restart/race literal oracle；不提供callback源码或Host claim |

执行前只需读取上述current paths并核对actual exports、canonical exact-ref bytes与AdminError policy；不计算或回填普通文件checksum。任何语义surface或design version漂移都进入contract review；不得创建alias、近似helper、第二产品digest实现或宽松fallback。

### 2.2 Owner与真实消费者

- **Runtime composition：** 从CTR-ITEM-02-002已验证`RuntimeIdentity`读取本次Host-minted `runtimeInstanceId`，并为当前Runtime owner composition创建恰好一个registry实例。它负责把同一实例注入所有domain application services；App不能传入、选择或由JS mint runtime ID。
- **本任务唯一owner：** registry实例内部恰好一个private slot map，拥有`exact ref × attachment key → descriptor/callback/current receipt`。同一实例的generation和lease sequence也由它拥有；无module-global registry、domain-local registry、receipt cache或lease map。
- **Domain registration/application：** 唯一决定definition需要哪个descriptor，并在startup/hot reload调用attach/detach。registry只做syntactic exactness，不证明definition存在、不读取repository。
- **WO-005 frozen use：** durable bundle只保存full descriptor；pre-dispatch时调用`resolveUseLease`。它不能持久化callback/lease，也不能把registry当dispatch owner。
- **ITEM-04/10：** 唯一拥有dispatch fence、effect receipt、unknown outcome与reconciliation。只有fence成功后consumer才可调用lease中的callback；已有fence时不应重新resolve或重复execute。
- **真实消费者：** Contract、Tool、Skill、Hook、Provider等需要process executable binding的concrete domain service。它们消费同一registry实例，不各自复制Map。

### 2.3 明确不做

- 不持久化callback、lease、slot、generation、runtime ID；不导入AtomicStore、filesystem、Host adapter、Clock、random、timer、environment或event bus。
- 不实现definition CRUD/get/list/delete/freeze、capability/policy、dispatch fence、effect execution、receipt/reconciliation、audit或public generic registry。
- 不调用callback，不捕获callback执行错误，不给callback加timeout/cancel/retry，不把lease当durable authorization或dispatch receipt。
- 不验证resource是否live/disabled/tombstoned，不切换latest，不跨revision/key猜attachment。
- 不创建第二callback/lease owner、module singleton、WeakMap、detached tombstone、receipt ledger、lease reaper或background cleanup。
- 不把Memory test称为Host durability、authentication、OS sandbox或cross-process safety证明。

## 3. 架构位置与调用链

### 3.1 Attach / lifecycle

```text
Runtime startup / concrete domain application composition
→ derive current runtimeInstanceId（App不可覆盖）
→ createExecutableAttachmentRegistry（本任务；每Runtime instance恰好一个）
→ domain registration produces full descriptor for exact definition ref
→ registry.attach(descriptor + opaque callback)
→ process-local frozen AttachmentReceipt
→ domain lifecycle owner暂存current receipt digest用于future exact detach
```

### 3.2 Pre-dispatch use

```text
WO-005 / concrete pre-dispatch resolver
→ read durable frozen full descriptor（无callback）
→ registry.resolveUseLease(full descriptor)
→ process-local AttachmentUseLease（metadata + opaque callback）
→ ITEM-04/10 atomically writes dispatch fence
→ fence success后consumer调用held callback
→ existing effect receipt / reconciliation owner
```

### 3.3 Detach / restart

```text
Domain hot reload / shutdown
→ registry.detach(full descriptor + current attachment receipt digest)
→ exact current slot removed；已发lease不追溯撤销

Process restart
→ new runtimeInstanceId + new empty registry
→ durable definition/descriptor仍可inspect
→ resolveUseLease = ATTACHMENT_MISSING
→ full descriptor exact reattach后new generation才可resolve
```

| 目标文件 | 唯一职责 | 输入 → 输出 | 副作用边界 |
|---|---|---|---|
| `packages/sdk/src/kernel/admin/attachment-registry.ts` | descriptor validation/canonical bytes、single slot owner、generation/lease digest、attach/resolve/detach线性化 | runtime ID + descriptor + opaque callback → frozen receipt/use lease或stable error | 只修改factory closure内一个Map和两个counter；无I/O、无callback invocation |
| `packages/sdk/test/fixtures/item-06/attachment-restart-v1.json` | literal descriptor/digest/generation/restart/race oracle | project-owned closed JSON → focused test vectors | callback只用label描述并由test构造，不保存function/body |
| `packages/sdk/test/item-06/attachment-registry.test.ts` | focused Contract/Behavior/model test | fixture + production factory + synthetic callbacks → assertions | 不创建production替代registry，不冒充Host或dispatch证据 |

## 4. 技术逻辑

### 4.1 必须实现的internal surface

下列surface只在SDK source内部使用；本WO不改`@prologue/sdk`或`@prologue/sdk/testing` export：

```ts
export type AttachmentDigest = `sha256:${string}`;

export interface ExecutableAttachmentDescriptor<K extends string = string> {
  readonly ref: ExactRef<K>;
  readonly key: string;
  readonly version: string;
  readonly fingerprint: AttachmentDigest;
}

export interface AttachmentInput<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly callback: Callback;
}

export interface AttachmentReceipt<K extends string> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly receiptDigest: AttachmentDigest;
}

export interface AttachmentUseLease<K extends string, Callback> {
  readonly descriptor: ExecutableAttachmentDescriptor<K>;
  readonly runtimeInstanceId: string;
  readonly attachmentReceiptDigest: AttachmentDigest;
  readonly leaseDigest: AttachmentDigest;
  readonly callback: Callback;
}

export interface ExecutableAttachmentRegistry<K extends string, Callback> {
  attach(input: AttachmentInput<K, Callback>): AttachmentReceipt<K>;
  resolveUseLease(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
  }>): AttachmentUseLease<K, Callback>;
  detach(input: Readonly<{
    descriptor: ExecutableAttachmentDescriptor<K>;
    expectedAttachmentReceiptDigest: AttachmentDigest;
  }>): void;
}

export function createExecutableAttachmentRegistry<K extends string, Callback>(
  options: Readonly<{ runtimeInstanceId: string }>,
): ExecutableAttachmentRegistry<K, Callback>;
```

Imports固定：`ExactRef`直接从`../identity.js` type-import；`sha256Digest`只从`../sha256.js` value-import；`AdminError` type与`createAdminError` value只从`./errors.js`；`validateExactRef` / `canonicalExactRefBytes`只从`./exact-ref.js`。`RuntimeIdentity`仅属于上游composition的verified identity handoff；`attachment-registry.ts`接收其已验证`runtimeInstanceId`字符串，不得import `host/contract.js`、Host adapter或Port。不得导入WO-002～005/007 outputs、Store/Clock/Host errors、Node crypto或Web Crypto，不得重声明任何前置type/factory。

registry facade、receipt、lease outer和所有metadata/ref/descriptor必须frozen。callback generic在runtime必须满足`typeof callback === "function"`；type参数不构成安全证明。registry只保存和返回原opaque function reference，唯一允许的identity检查是`Object.is(input.callback, storedCallback)`。不得读callback own keys/name/length/prototype/toString、执行、bind、clone、deep-copy、freeze或hash。

### 4.2 Closed validation与copy/freeze

所有validation在读取或修改slot/counter前完成：

1. factory options必须是plain closed exact object，字段恰好`runtimeInstanceId`；值必须来自CTR-ITEM-02-002 verified Runtime identity，并复验其exact shape：1～256 UTF-8 bytes safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。它永不解释为path。malformed composition为`ADMIN_INPUT_INVALID`，不创建registry；禁止JS clock/random/environment/process/path/history补造fallback。
2. `attach` input必须是plain closed exact object，字段恰好`descriptor,callback`；callback必须callable。`resolveUseLease`字段恰好`descriptor`；`detach`字段恰好`descriptor,expectedAttachmentReceiptDigest`。拒绝missing/extra/symbol/inherited/accessor/class/array/proxy/coercion。
3. descriptor必须是plain closed exact object，字段恰好`ref,key,version,fingerprint`。ref先验证plain closed exact shape，并只通过own property descriptor取得`kind`；该descriptor必须是`enumerable=true`的string data property且没有getter/setter。实现不得为获得expectedKind直接求值`ref.kind`。按WO-001 kind规则校验并复制该字符串后，才把detached kind传给accepted `validateExactRef(ref, kind)`得到detached frozen ref；`ownKeys/getOwnPropertyDescriptor`等任一Proxy trap异常都归一拒绝，不通过coercion推导expected kind。
4. key为1～128 bytes；version为1～64 bytes；两者regex均为`^[A-Za-z0-9][A-Za-z0-9._:@-]*$`。fingerprint和detach expected digest必须exact lowercase`sha256:<64 hex>`。所有字符串不trim、不normalize、不case-fold。
5. descriptor/ref在任何lookup前复制并深冻结。receipt/lease每次返回的outer与metadata frozen且不alias caller；callback是刻意排除在deep-copy/freeze之外的opaque executable reference。callback自身可变性不是registry可声称的immutable fact。

检查proxy/descriptor时任一trap或getter异常都归一为`ADMIN_INPUT_INVALID`，不透传raw cause。callback不进入object graph traversal，因此callback own property getter不会被registry触发。

### 4.3 Canonical slot、receipt与lease digest

`FRAME(bytes)`为4-byte unsigned big-endian byte length后接exact bytes。slot key用canonical bytes的lowercase hex作为private Map key，不使用callback/object identity、locale sort或通用object serializer：

```text
slotKeyBytes = UTF8("prologue-admin-attachment-slot-v1\0")
  || FRAME(canonicalExactRefBytes(ref, ref.kind))
  || FRAME(UTF8(key))

descriptorBytes = UTF8("prologue-admin-attachment-descriptor-v1\0")
  || FRAME(canonicalExactRefBytes(ref, ref.kind))
  || FRAME(UTF8(key))
  || FRAME(UTF8(version))
  || FRAME(UTF8(fingerprint))

receiptDigest = SHA256(
  UTF8("prologue-admin-attachment-receipt-v1\0")
  || FRAME(UTF8(runtimeInstanceId))
  || FRAME(UTF8(base10AttachmentGeneration))
  || FRAME(descriptorBytes)
)

leaseDigest = SHA256(
  UTF8("prologue-admin-attachment-use-lease-v1\0")
  || FRAME(UTF8(runtimeInstanceId))
  || FRAME(UTF8(attachmentReceiptDigest))
  || FRAME(UTF8(base10LeaseSequence))
  || FRAME(descriptorBytes)
)
```

`SHA256`生产实现只调用accepted `sha256Digest`并返回lowercase`sha256:<64 hex>`。receipt/lease preimage不含callback identity/function text、owner、Clock、random、path、definition body或slot Map enumeration。

factory closure只有：

- 一个`Map<string, AttachmentSlot<K, Callback>>`；slot closed保存frozen descriptor、opaque callback与frozen original receipt；
- `nextAttachmentGeneration`和`nextLeaseSequence`两个从`1n`开始的positive `bigint` counter；
- frozen facade methods。

successful new attach才消耗generation；successful exact resolve才消耗lease sequence。validation/missing/mismatch/duplicate不消耗counter。counter以无前导零base-10文本进入preimage，不转换为number，因此没有wrap/精度丢失分支。counter不持久化，restart从`1n`开始但runtimeInstanceId必须换新，因此digest不被误认为old process fact。

### 4.4 State machine与固定控制顺序

slot state只有：

```text
absent -- attach new generation --> active(descriptor, callback, receipt)
active -- exact same callback attach retry --> active（return original receipt）
active -- exact detach current receipt --> absent
```

use lease不是slot state，不建立lease Map、active count、timer或release ledger。issued lease是current pre-dispatch call持有的ephemeral object；registry无法也不得追溯改写它。

#### Attach

1. closed-validate/copy/freeze input descriptor并验证callback callable；失败`ADMIN_INPUT_INVALID`，slot/counter不读不写。
2. 用`exact ref + key`计算slot key并读取一次。
3. absent：使用current generation计算receipt，原子写入一个slot并递增counter；这是linearization point。
4. active且version/fingerprint不exact：`ATTACHMENT_MISMATCH`，原slot/counter不变。
5. active且descriptor exact、`Object.is(callback,storedCallback)`：返回原byte-equivalent frozen receipt；这是safe retry，不增加generation。
6. active且descriptor exact、callback identity不同：`ATTACHMENT_DUPLICATE`；不调用、不替换任一callback。

同callback可被不同exact ref/key显式attach；每个slot独立。registry不从callback identity反向搜索或建立第二index。

#### Resolve-use-lease

1. closed-validate/copy/freezefull descriptor；失败在slot前。
2. slot absent：`ATTACHMENT_MISSING`。其他revision/ref/key的slot不参与判断，不泄漏是否存在。
3. same slot但version/fingerprint不exact：`ATTACHMENT_MISMATCH`。
4. exact active slot：使用current lease sequence构造绑定current receipt的frozen lease、递增counter并返回；sequence allocation/lease construction是linearization point。callback不在digest中且不被调用。

consumer只能为当前pre-dispatch call持有lease；dispatch fence成功前不得调用callback。consumer若自行缓存、跨attempt复用或持久化lease属于调用方Contract violation，不授权registry建立第二lease manager补救。

#### Detach

1. closed-validatefull descriptor与expected current receipt digest。
2. slot absent：`ATTACHMENT_MISSING`。
3. same slot的version/fingerprint或current receipt digest不exact：`ATTACHMENT_MISMATCH`；不删除。
4. 全部exact：同步删除slot；delete是linearization point。方法返回后new resolve必为missing，除非显式new attach已经后线性化。

expected receipt digest是generation guard：old lifecycle owner在`detach old → reattach same descriptor`后重放old detach，只得到mismatch，不能误删new callback。detach同步且无I/O，不需要durable idempotency ledger；process在返回前终止时registry整体消失，没有可对账的durable partial state。

### 4.5 Stable errors与唯一触发

| 触发 | Stable error | `retry / recovery` | Registry effect / redaction |
|---|---|---|---|
| malformed factory/method/descriptor/ref/key/version/digest、extra authority、non-callable callback | `ADMIN_INPUT_INVALID` | `never / fix_input` | lookup前0；只可带已验证safe ref，不带descriptor text/callback/raw cause |
| ref+key在当前registry无active slot | `ATTACHMENT_MISSING` | `after_refresh / reattach` | 0；不说明其他revision/key是否存在 |
| current slot的version/fingerprint或detach receipt generation不同 | `ATTACHMENT_MISMATCH` | `after_refresh / reattach` | 原slot不变；不回显current descriptor/receipt |
| exact descriptor已由different callback identity占用 | `ATTACHMENT_DUPLICATE` | `never / reattach` | 原slot不变；不比较/打印function text |
| accepted internal primitive出现不可能违约 | `CONTRACT_MISMATCH` | `never / contract_review` | registry不变；无raw state/callback leak |

所有错误只能调用WO-001唯一`createAdminError`；`message===code`，stack/raw cause不可枚举。attachment error/log不得含runtimeInstanceId、key、version、fingerprint、receipt/lease digest、callback name/body/stack、owner、path、secret或其他slot。receipt和lease按Contract有意公开自己的full descriptor/process-safe digests，但永远不含callback以外的函数metadata；lease callback字段只存在process object，不进入任何error/log/fixture/durable bytes。

本任务不产生`RESOURCE_NOT_FOUND`、`REF_STALE`、`RESOURCE_REVOKED`、`RESOLUTION_DENIED`或Host error；这些需要definition/current row/policy/capability/dispatch事实，registry不得伪造。

### 4.6 并发线性化、cancel、crash与restart

所有三个方法都是无I/O同步operation。JS实现不得`await`、排microtask或在state transition中调用外部callback；其他Runtime实现必须提供等价的单registry critical section，但不能因此暴露第二owner或durable lock。

| Race / failure | 唯一结果 |
|---|---|
| two attach different callbacks, same empty descriptor | 一个new generation成功；后线性化者`ATTACHMENT_DUPLICATE`；不允许last-writer-wins |
| two attach descriptor drift, same empty ref+key | 一个成功；后线性化者`ATTACHMENT_MISMATCH` |
| same callback exact retry并发 | 都返回同receipt；generation只分配一次 |
| resolve先、detach后 | resolve返回old generation lease；detach移除slot；issued lease继续供这一pre-dispatch call，new resolve missing |
| detach先、resolve后 | detach成功；resolve `ATTACHMENT_MISSING`，callback不返回 |
| detach old、reattach same descriptor、old detach replay | reattach产生new receipt；old expected receipt mismatch，new slot保留 |
| attach/resolve validation或digest失败 | 无slot/counter partial state；有效重试等同clean run |
| outer cancel/timeout before call | caller不调用，registry 0 effect |
| outer cancel after sync return | 已返回receipt/lease或已detach是process fact；不伪造rollback |
| process crash/restart | 全部slot/lease/counter丢失；new registry empty；definition inspect正常，execution missing直到exact reattach |

callback invocation失败、fence后process crash或effect outcome unknown不回到registry重放；它们必须进入ITEM-04/10 existing receipt/reconciliation。已发lease不是可跨restart恢复的执行权。

## 5. Contract

### CTR-ITEM-06-006

- **Surface：** internal `ExecutableAttachmentDescriptor/Receipt/UseLease/Registry`与`createExecutableAttachmentRegistry`；不作为generic App CRUD/repository export。
- **输入 / 输出：** Runtime-bound instance ID + full descriptor + opaque callback → process-local frozen attach receipt；exact descriptor → current-generation use lease；full descriptor + expected receipt digest → exact detach。
- **稳定错误：** `ADMIN_INPUT_INVALID`、`ATTACHMENT_MISSING`、`ATTACHMENT_MISMATCH`、`ATTACHMENT_DUPLICATE`、`CONTRACT_MISMATCH`；不产生definition/policy/Host errors。
- **Mock / 消费方：** focused test直接使用production factory与synthetic callback；Contract/Tool/Skill/Hook/Provider及WO-005 resolver消费同一Runtime registry。Mock不扩大Host/security/durability claim。
- **版本：** protocol/descriptor/receipt/lease schema `1`；descriptor字段、canonical preimage、slot identity、duplicate/mismatch触发、linearization、lease或detach generation guard变化是breaking review。

### CTR-ITEM-06-005 / BEH-ITEM-06-007（下游边界）

- WO-005 frozen receipt只能保存本页full descriptor；callback/attachment receipt/use lease均不持久化。
- WO-005 `resolveForUse`必须提交bundle中exact descriptor调用`resolveUseLease`；missing/mismatch保持本页error，不silent reattach或切latest。
- use lease只能在ITEM-04/10 dispatch fence成功后由current attempt消费；detach不改写already issued lease或existing dispatch truth。
- 本任务不读取tombstone/delete policy，不产生`RESOURCE_REVOKED`；WO-005 已独立 `done/accepted`，其下游 Policy、dispatch fence 与 capability evaluator 边界仍由对应 owner 负责。

### BEH-ITEM-06-008 / BEH-ITEM-06-010

- restart恢复durable definition而不是callback；newregistry exact resolve在reattach前稳定missing。
- descriptor/receipt/lease metadata detached/frozen；callback作为opaque process reference保留，不被clone/freeze/hash。
- error/log/fixture不含callback、function text、raw cause、owner、secret/body/path；full descriptor只出现在明确的receipt/lease typed output。

## 6. 行为与边界

| 类别 | 场景 | 固定结果 |
|---|---|---|
| Happy | attach → resolve-use-lease → fence owner消费 → detach | receipt/lease exact frozen；callback identity保持；detach后new resolve missing |
| Idempotency | same descriptor + same callback attach retry | original byte-equivalent receipt；generation不增加 |
| Duplicate/mismatch | different callback或version/fingerprint drift | stable duplicate/mismatch；原slot不替换 |
| Concurrency | attach/attach、resolve/detach、detach/reattach ABA | 按4.6唯一linearization结果；无last-write-wins或两可分支 |
| Restart / BEH-008 | durable definition restored、callback未reattach | Admin inspect不受影响；resolve missing；reattach后new runtime receipt/lease |
| Cancel/timeout | sync call前后cancel | 前者0 effect；后者process fact已linearize，无async unknown window |
| Crash/recovery | attach/detach后process终止 | registry全丢；不持久化/对账/自动execute；restart exact reattach |
| Redaction / BEH-010 | callback closure/raw proxy error含private marker | receipt/error/log/fixture无marker、function text、stack或path |
| Copy/freeze | caller在attach后修改descriptor/ref/input | stored receipt、resolve comparison和lease不变；返回metadata frozen/no alias；callback本身不被registry改写 |

### 允许修改（恰好三个文件）

- `packages/sdk/src/kernel/admin/attachment-registry.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-06/attachment-restart-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-06/attachment-registry.test.ts` (`create_or_modify`)

### 禁止修改 / 越界

- WO-001 predecessor：`errors.ts`、`exact-ref.ts`、`snapshot.ts`；缺export时contract review，不偷改。
- 任何ITEM-02/04/05/10/12 source/test、Host/Store/Clock/Rust/Tauri/file adapter、其他ITEM-06 source/test/fixture或领域registration/repository/service。
- package exports、API report、Item README/plan/contract/behavior、roadmap、产品文档、package/lockfile或任何额外artifact/result目录；这些SSOT已在设计阶段同步，执行WO不得再改。
- 第二产品digest实现/AdminError/ExactRef/registry/callback map/lease map/receipt cache、module singleton、WeakMap、Store/file persistence、Date/random/timer/path、callback serialization/invocation。

实现中若必须改变public/Port Contract、descriptor/preimage、error trigger、linearization、file owner或allowlist，立即停止并先修订设计；不用实现或宽松测试反向定义Contract。

## 7. 验收

### 7.1 FX-ITEM-06-005 exact schema

路径固定为`packages/sdk/test/fixtures/item-06/attachment-restart-v1.json`，为ACT-006 hand-authored project-owned JSON。top-level closed字段恰好：

```ts
interface AttachmentRestartFixtureV1 {
  readonly schemaVersion: 1;
  readonly runtimeInstances: readonly Readonly<{
    id: string;
  }>[];
  readonly descriptors: readonly Readonly<{
    descriptorId: string;
    kind: "synthetic-executable";
    id: string;
    revision: number;
    key: string;
    version: string;
    fingerprint: `sha256:${string}`;
  }>[];
  readonly attachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    firstDescriptorId: string;
    retryDescriptorId: string;
    firstCallbackLabel: "callback-a" | "callback-b";
    retryCallbackLabel: "callback-a" | "callback-b";
    relation: "same" | "different-callback" | "version-drift" | "fingerprint-drift";
    expected: "SUCCESS" | "ATTACHMENT_DUPLICATE" | "ATTACHMENT_MISMATCH";
    expectedReceiptDigest?: `sha256:${string}`;
  }>[];
  readonly leaseDetachCases: readonly Readonly<{
    caseId: string;
    runtimeInstanceId: string;
    descriptorId: string;
    initialCallbackLabel: "callback-a" | "callback-b";
    reattachCallbackLabel?: "callback-a" | "callback-b";
    order: "resolve-then-detach" | "detach-then-resolve" |
      "detach-reattach-old-detach" | "two-resolves";
    expectedResolveResults: readonly ("SUCCESS" | "ATTACHMENT_MISSING")[];
    expectedDetachResults: readonly ("SUCCESS" | "ATTACHMENT_MISMATCH")[];
    expectedLeaseDigests: readonly `sha256:${string}`[];
  }>[];
  readonly restartCases: readonly Readonly<{
    caseId: string;
    descriptorId: string;
    oldRuntimeInstanceId: string;
    newRuntimeInstanceId: string;
    reattach: boolean;
    callbackLabel: "callback-a" | "callback-b";
    expected: "ATTACHMENT_MISSING" | "SUCCESS";
  }>[];
  readonly invalidCases: readonly Readonly<{
    caseId: string;
    target: "factory" | "attach" | "resolve" | "detach" | "descriptor" | "callback";
    variant: "extra-key" | "accessor" | "inherited" | "proxy-throw" |
      "ref-kind-accessor" | "ref-kind-non-enumerable" | "ref-kind-proxy-throw" |
      "runtime-id-shape" | "ref-shape" | "key-empty" | "key-over-max" |
      "key-control" | "version-empty" | "version-over-max" |
      "fingerprint-uppercase" | "fingerprint-shape" | "receipt-digest-shape" |
      "callback-non-callable" | "stale-receipt" | "private-marker";
    expectedCode: "ADMIN_INPUT_INVALID" | "ATTACHMENT_MISMATCH";
    expectedSlotDelta: 0;
    expectedGenerationDelta: 0;
    expectedLeaseDelta: 0;
  }>[];
}
```

fixture必须包含：

- exact ref、key 1/128 bytes、version 1/64 bytes、lowercase SHA边界；
- fresh attach的literal receipt digest；same callback retry、different callback duplicate、version/fingerprint mismatch；
- two resolves的literal distinct lease digests；resolve-first/detach-first两种race；detach→same descriptor reattach→old detach ABA；
- old/new runtime restart missing与exact reattach success；
- invalid variant union中每个值至少一行。JSON不能表示accessor/proxy/function时，test只按closed variant/callback label构造adversarial input，不自选近似case。

literal SHA由test-only Node `createHash("sha256")`独立离线计算后写入fixture；运行时不能调用production helper动态改expected。fixture不放callback源码、function text、产品entity、secret、prompt、owner credential、path、真实runtime token或Host key；`callback-a/b`仅是test构造选择标签。

fixture schema与focused test必须共同关闭下列exact 14-case matrix：`CASE-01`～`CASE-14`逐项唯一、顺序固定、无skip/todo/only。可JSON表达的descriptor/digest/generation/race/restart/invalid rows必须来自fixture；function、accessor、Proxy及source scan由test按fixture的closed label/variant构造，不能用一行字符串登记代替真实production调用或静态oracle。14项以本节表为完整集合，不允许执行者删项、合并成更弱的happy-path assertion或新增未设计的第15项。

### 7.2 Focused验收案例

| Case | 触发 | 必须观察到 |
|---|---|---|
| `CASE-01 descriptor` | valid exact ref + key/version/fingerprint边界 | full descriptor detached/deep-frozen；canonical bytes与literal vectors exact |
| `CASE-02 attach` | empty slot attach | onegeneration、frozen receipt、callback不调用/不inspect；receipt digest exact |
| `CASE-03 retry` | same descriptor + same callback identity重复/并发attach | 原byte-equivalent receipt；generation只1 |
| `CASE-04 duplicate` | same descriptor + different callback | `ATTACHMENT_DUPLICATE`；原callback仍resolve；无replace |
| `CASE-05 mismatch` | same ref/key、version或fingerprint漂移 | attach/resolve/detach均`ATTACHMENT_MISMATCH`；不泄漏current descriptor |
| `CASE-06 resolve` | exact active descriptor连续两次resolve | 两个lease绑定same receipt/callback、lease digest不同且literal exact；无lease Map |
| `CASE-07 resolve→detach` | lease先发、后detach | issued lease仍含old callback；new resolve missing；detach不追溯撤销 |
| `CASE-08 detach→resolve` | detach先线性化 | resolve missing；callback不返回 |
| `CASE-09 ABA` | detach old、same descriptor reattach new callback、old receipt detach | reattach receipt不同；old detach mismatch；new callback仍resolve |
| `CASE-10 restart` | oldregistry有slot，newruntime registry为空 | old durable descriptor不恢复callback；newresolve missing，exact reattach后success |
| `CASE-11 validation` | extra/accessor/inherited/proxy、ref.kind getter/non-enumerable/Proxy trap、unsafe token/digest/ref、noncallable callback | expectedKind只从own enumerable data descriptor复制，getter求值次数0；stable pre-lookup error；slot/generation/lease delta0；raw marker不回显 |
| `CASE-12 copy/freeze` | attach后mutation caller descriptor/ref/input，尝试mutation receipt/lease | registry comparison和digest不变；metadata frozen/no alias；callback object未被freeze/读取 |
| `CASE-13 callback failure boundary` | lease callback自身throw private marker | registry未调用；consumer invocation error不被包装/记录，slot仍由explicit detach决定 |
| `CASE-14 source scan` | 扫描production file/import/state | exactly one private Map；两个counter为positive bigint且不转number；无module singleton/WeakMap/lease Map/Store/file/Clock/Date/random/timer/Node crypto/callback serialization/invocation |

### 7.3 必跑命令

全部`cwd=/Users/yijunwang/code/prologue`、expected exit`0`。

#### VAL-ITEM-06-012（focused Vitest，timeout 120s）

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/attachment-registry.test.ts
```

#### VAL-ITEM-06-013（ES2024 / NodeNext complete strict surface，timeout 120s）

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/kernel/admin/attachment-registry.ts packages/sdk/test/item-06/attachment-registry.test.ts
```

两条命令直接使用已安装的Vitest/TypeScript入口，不经`corepack`、package-manager wrapper或隐式脚本。当前仓库没有已配置lint script/linter；不为本WO引入依赖。Item聚合`VAL-ITEM-06-002`由维护者集成时另跑，不替代上述focused gates。

### Definition of Done

- [x] `DOD-01` 页首accepted前置已完成，恰好三个allowlist文件修改；无package/lockfile、docs、Host、domain或额外artifact/result夹带。
- [x] `DOD-02` full descriptor exact包含ref/key/version/fingerprint；expectedKind只从own enumerable data descriptor取得且不触发getter/Proxy求值；validation/canonical bytes/receipt/lease literal vectors全部通过，只消费current `sha256Digest` / kernel `ExactRef` / Admin error owners。
- [x] `DOD-03` 每registry实例exactly one callback slot Map；无module singleton、second registry/receipt cache/lease Map/Store/file persistence。
- [x] `DOD-04` same callback retry、different callback duplicate、descriptor mismatch均为唯一结果；callback不silent replace、不被inspect/call/freeze/hash。
- [x] `DOD-05` resolve-use-lease、detach current receipt guard、two attach与resolve/detach/ABA races全部按matrix线性化；已发lease不追溯撤销。
- [x] `DOD-06` restart missing/exact reattach、bigint sequence、cancel/crash和callback failure boundary通过；无durable recovery或自动execute伪造。
- [x] `DOD-07` descriptor/receipt/lease metadata copied/frozen/no alias；error/log/fixture无callback/private/raw cause/runtime ID/path泄漏。
- [x] `DOD-08` `VAL-ITEM-06-012/013` direct Node argv均exit0；14/14 case IDs与所有closed fixture variants真实执行，测试未删除、放宽或动态重算fixture oracle。

## 8. 失败与恢复

- current accepted owners在开工读取时若缺export、发生语义漂移或有并行同路径写入，则零产品写入并回到设计review；不能先建临时Map、Host alias或复制primitive。
- method validation/digest失败发生在线性化点前，slot/counter无partial state；修正本WO三个文件后可clean retry。
- attach/resolve/detach都是sync process fact；返回后不伪造rollback。process在任意时刻崩溃，整个registry/lease消失，restart以new runtime ID empty registry开始并要求exact reattach。
- issued lease后的callback/fence/effect失败不由registry恢复或重放；已有dispatch truth进入ITEM-04/10 reconciliation，未fenced则丢弃lease并按上游规则重新resolve。
- stale detach receipt只返回mismatch，不自动detach current generation；callback replacement必须explicit exact current detach后new attach。
- 若实现需要改变descriptor/API/preimage/error policy/linearization、增加release/lease manager、持久化callback或扩大allowlist，立即停止并先修订Item Contract/Behavior/Plan与本WO。
- rollback只限三个allowlist文件，不覆盖用户或并行任务改动。

## 9. 开工顺序

1. 确认页首为`设计状态=ready / 执行状态=ready`、revision `2`，并完整读取本页。
2. 确认WO-001已`done`，逐项核对current `sha256Digest`、`AdminError/createAdminError`、`ExactRef`与exact-ref helper exports，并确认factory值来自CTR-ITEM-02-002 current verified Runtime identity；语义漂移即停，不做普通source hash pin。
3. 先实现closed descriptor/canonical bytes，再实现single-slot state machine与digests，最后fixture/test；只改三个allowlist文件。
4. 运行`VAL-ITEM-06-012/013`和source scan；失败不删case、不放宽race、不同步改前置或引入第二owner制造通过。
5. 交付只报告三个文件、两条authoritative命令结果和真实未决项；维护者审查后更新执行/完成状态。
