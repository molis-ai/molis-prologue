# WO-ITEM-03-001-A 技术任务书（Provider attachment owner convergence correction）

> 这是本 Work Order 的唯一技术需求书。本页冻结 Provider adapter registry 向每 Runtime 唯一 ITEM-06 executable attachment registry 收敛的最小 correction；不实现 Model resolution、dispatch、Provider transport 或产品功能。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-001-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0 correction` / `M2` |
| 已验收前置 | `WO-ITEM-03-001`、`WO-ITEM-06-001/006/006-A` 均 `ready / done / accepted` |
| 唯一 execution blocker | `无`；本页实现与独立复审均已完成 |
| Contract 基线 | ITEM-03 Contract `1.0.0-rc.16` / Provider protocol `1.0` / attachment schema `1` |
| 兼容裁决 | internal breaking correction：factory、resolve、detach签名与同Runtime reattach/error行为改变；registry未从package公开、仓库无production consumer，故不修改public API Report/SemVer；所有consumer必须按§7迁移 |

**最终裁决：`ready / done / accepted`。** exact四文件实现、`VAL-ITEM-03-037～040`与独立Sol终验均已通过，Blocker/P1/P2=`0/0/0`。WO-ITEM-03-008的`BLOCK-03-008-04`据此关闭；其余proof、fence、resolution receipt与fixture blocker不因此自动关闭。

## 1. 功能与目标

actual `provider-adapter-registry.ts` 自己拥有：

```text
attachments Map + attachedRefs WeakMap + tombstones Map
```

它还自行生成 Provider receipt、直接返回 raw adapter、以tombstone永久禁止同Runtime reattach，并让detach只提交 descriptor digest而没有current attachment receipt guard。这与 accepted CTR-ITEM-06-006 冲突：同一 Runtime/owner composition 只能有一个 executable attachment slot owner，generation/lease/ABA/restart/error truth都必须来自 ITEM-06。

最小完整修复不是 callable wrapper 或并存 shim，而是删除 Provider 本地状态机，让ITEM-03只保留：

- Provider full descriptor/binding/ref/digest validation；
- Provider descriptor → exact ITEM-06 executable descriptor projection；
- Provider-safe receipt/use-lease/error projection；
- 注入同一个 registry 的窄 facade。

## 2. 必要背景与系统边界

accepted ITEM-03 ACT-001拥有Provider descriptor/binding/canonical protocol，但其process-local registry早于CTR-ITEM-06-006，实际形成了第二attachment owner。Provider adapter是frozen plain object；WO-ITEM-06-006-A已在generic owner完成并accepted安全identity widening，因此本页现可开工，但仍不能用domain wrapper绕过或保留第二registry。

2026-08-12 current source/export审计中，`createProviderAdapterRegistry`只出现在其定义与`provider-contract.test.ts`，没有package entrypoint、example或production consumer；`ProviderAttachmentReceipt`/registry也未公开。因此§5的签名、same-runtime行为与semantic-version输入修正裁决为internal breaking、consumer handoff替代compat overload/shim。若执行前出现新的真实consumer或public export，必须停止并重做兼容评审，不能按本页猜测迁移。

## 3. 架构位置与调用链

```text
Host-verified RuntimeIdentity
→ Runtime composition creates exactly one ITEM-06 registry owner
→ same registry object, or a composition-owned closed stateless forwarding view
  typed as ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>
→ createProviderAdapterRegistry({ attachments })
→ Provider full validation / exact descriptor projection
→ ITEM-06 attach | resolveUseLease | detach
→ Provider receipt/use-lease/error projection
→ ACT-008 resolution consumer → future ITEM-04/10 pre-dispatch fence
```

- Runtime composition唯一创建并注入 ITEM-06 registry owner；若全Runtime union typing需要closed forwarding view，该view也只能由composition创建、逐方法直接转发到同一owner，不存slot/callback/receipt/lease、不改adapter reference。Provider factory不得创建、clone、decorate或延迟替换registry/view。
- Provider adapter以原 frozen object identity直接成为 ITEM-06 callback；不得bind/wrap成function，不得建立object↔function Map/WeakMap/cache或第二identity。
- ITEM-03不拥有generation、lease sequence、attachment receipt/lease digest、slot/tombstone、restart restoration或ABA truth。
- Provider lease不是dispatch authorization；ITEM-04/10仍拥有dispatch/receipt/reconciliation。

## 4. 技术逻辑

### 4.1 Exact types 与 factory correction

以下是本 correction 的internal target surface：

`ProviderAttachmentReceipt`与Provider error code/factory仍由`domain/provider.ts`拥有；下列依赖`ProviderAdapter` port的`ProviderAdapterUseLease`与`ProviderAdapterRegistry`只声明在`application/provider-adapter-registry.ts`。domain不得反向import port/application，避免为projection引入依赖环。

```ts
import type {
  ExecutableAttachmentDescriptor,
  ExecutableAttachmentRegistry,
} from "../../kernel/admin/attachment-registry.js";

export interface ProviderAdapterUseLease {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"provider-adapter">;
  readonly runtimeInstanceId: string;
  readonly descriptorDigest: ProviderDigest;
  readonly implementationFingerprint: ProviderDigest;
  readonly attachmentReceiptDigest: ProviderDigest;
  readonly leaseDigest: ProviderDigest;
  readonly adapter: ProviderAdapter;
}

export interface ProviderAdapterRegistry {
  attach(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    adapter: ProviderAdapter;
  }>): ProviderAttachmentReceipt;
  resolveUseLease(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    expectedDescriptorDigest: ProviderDigest;
  }>): ProviderAdapterUseLease;
  detach(input: Readonly<{
    descriptor: ProviderAdapterDescriptor;
    expectedDescriptorDigest: ProviderDigest;
    expectedAttachmentReceiptDigest: ProviderDigest;
  }>): void;
}

export declare function createProviderAdapterRegistry(input: Readonly<{
  attachments: ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>;
}>): ProviderAdapterRegistry;
```

`createProviderAdapterRegistry` closed input key恰好`attachments`。旧`runtimeInstanceId` factory input删除；runtime ID只从 ITEM-06 receipt/lease投影。factory必须capture accepted registry的三个own enumerable data method references一次；每次用captured original registry receiver调用（例如`Reflect.apply`），之后不得重读method property、bind出第二method identity或包裹adapter。accessor/inherited/extra/proxy/missing method在任何slot调用前以Provider-safe error关闭。它不接受generic callback adapter、callable wrapper factory或optional compatibility mode。

`ProviderAttachmentReceipt`字段保持不变，但 `receiptDigest` 从此必须逐字等于 ITEM-06 `AttachmentReceipt.receiptDigest`。删除 `createProviderAttachmentReceipt`及旧`prologue-provider-attachment-receipt-v1` mint path；Provider不再有第二receipt preimage。

### 4.2 Exact descriptor mapping

每次method必须先closed-validate full Provider descriptor，重算 `descriptorDigest`，并在需要时证明它exact等于caller `expectedDescriptorDigest`。attach还必须closed读取 `adapter.descriptor`，证明其canonical bytes与input descriptor相等，再把原adapter object传给ITEM-06。

唯一 projection：

```ts
function toExecutableAttachmentDescriptor(
  descriptor: Readonly<ProviderAdapterDescriptor>,
): Readonly<ExecutableAttachmentDescriptor<"provider-adapter">> {
  return {
    ref: providerAdapterRef(descriptor),
    key: "provider-adapter",
    version: descriptor.semanticVersion,
    fingerprint: descriptor.implementationFingerprint,
  };
}
```

projection必须用validated/copy-frozen Provider descriptor；不得从model name、current slot、adapter constructor/name/property或 durable binding之外猜值。传给 ITEM-06 的 own keys、值与顺序exact为`ref,key,version,fingerprint`。

Provider旧SemVer validator允许`+build` metadata，但CTR-ITEM-06-006的exact `version` grammar `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`不允许`+`。本correction不得encode、replace、hash或丢弃build metadata来制造另一version identity；Provider `semanticVersion`因此收窄为SemVer 2.0.0且**build metadata absent**（prerelease仍按SemVer合法），`1.0.0+build`在任何ITEM-06调用前为`PROVIDER_INVALID`。这是§2审计覆盖的internal breaking input correction，current三个built-in `1.0.0`与actual consumers不受影响。

### 4.3 Delegation、projection 与错误

#### 4.3.1 attach

1. validate closed method input、Provider descriptor、`adapter.descriptor` canonical equality；
2. 构造§4.2 exact descriptor；
3. 调用 injected `attachments.attach({descriptor, callback: adapter})` 恰好一次；
4. 从returned ITEM-06 receipt投影并冻结：

```ts
const providerReceiptProjection = {
  schemaVersion: 1,
  ref: item06Receipt.descriptor.ref,
  runtimeInstanceId: item06Receipt.runtimeInstanceId,
  descriptorDigest: providerAdapterDescriptorDigest(providerDescriptor),
  implementationFingerprint: providerDescriptor.implementationFingerprint,
  receiptDigest: item06Receipt.receiptDigest,
} as const;
```

same descriptor+same adapter identity retry由ITEM-06返回原generation receipt；Provider投影允许是新的outer object，但字段必须byte-equivalent。different adapter object即使内容相同也由ITEM-06判`ATTACHMENT_DUPLICATE`，投影为§4.3.4的Provider error。

#### 4.3.2 resolveUseLease

1. validate full descriptor并证明expected digest；
2. 调用 injected `resolveUseLease({descriptor})` 恰好一次；
3. 验证 returned closed receipt/lease metadata与requested descriptor exact cross-link；
4. identity truth不靠本地lookup：把callback值验证为Provider adapter closed surface，并证明其`adapter.descriptor` canonical bytes exact等于本次requested Provider descriptor；随后把owner返回的原reference投影为`adapter`，不得clone/wrap/freeze/call它；
5. `attachmentReceiptDigest`与`leaseDigest`逐字投影ITEM-06值，Provider不得复算。

注意：Provider facade不可能也不得用local Map证明“originally attached”；identity truth由ITEM-06 slot与lease保证。Provider只重新验证该opaque object满足Provider adapter contract并返回同一reference。

#### 4.3.3 detach 与 ABA

1. validate full descriptor、expected descriptor digest和expected attachment receipt digest；
2. 调用 injected `detach({descriptor, expectedAttachmentReceiptDigest})` 恰好一次；
3. 不写tombstone、不保存receipt、不伪造幂等成功。

first exact detach成功；repeat detach为`ATTACHMENT_MISSING`；detach后可exact reattach并取得new ITEM-06 receipt；旧 receipt guard 对new generation为`ATTACHMENT_MISMATCH`且不能删除新slot。已签lease继续持有旧adapter；detach不追溯撤销。

#### 4.3.4 Closed error projection

Provider facade绝不把dependency error object/raw cause原样穿透，也不靠`instanceof`、constructor或name判断provenance。它只从unknown error读取closed enumerable own-data projection `code,retry,recovery`与optional safe `ref`：字段descriptor/value必须与accepted ITEM-06 policy一致，extra enumerable key、symbol、accessor、inherited字段或任一Proxy trap失败均拒绝；standard non-enumerable `message/stack`既不读取也不返回。随后用ITEM-03 `createProviderProtocolError`重建：

| ITEM-06 code / site | Provider code | recovery |
|---|---|---|
| `ATTACHMENT_MISSING` | `ATTACHMENT_MISSING` | `recompose_runtime` |
| `ATTACHMENT_MISMATCH` | `ATTACHMENT_MISMATCH` | `recompose_runtime` |
| `ATTACHMENT_DUPLICATE` | `ATTACHMENT_MISMATCH` | `recompose_runtime` |
| `ADMIN_INPUT_INVALID` from injected dependency after Provider validation | `ATTACHMENT_MISMATCH` | `recompose_runtime` |
| `CONTRACT_MISMATCH` or unknown/malformed throw | `ATTACHMENT_MISMATCH` | `recompose_runtime` |

Provider validation在dependency调用前继续产生`PROVIDER_INVALID`或`PROVIDER_CAPABILITY_INVALID`。旧 attach-slot `PROVIDER_VERSION_CONFLICT`触发被明确移除：Provider facade没有读current slot的权力，version/fingerprint slot drift统一由ITEM-06 owner返回并投影`ATTACHMENT_MISMATCH`；`PROVIDER_VERSION_CONFLICT`仅保留给ITEM-03同时持有两个validated Provider descriptor/binding的其他pure comparison，不得通过第二slot introspection恢复旧行为。

这是internal breaking compatibility裁决，不是实现猜测。新增 `ProviderProtocolErrorCode` 的`ATTACHMENT_MISSING`并令其recovery为`recompose_runtime`；不改变public package surface。

### 4.4 Restart、failure 与 concurrency

- process restart由Runtime composition创建new ITEM-06 registry并注入new Provider facade；它在exact reattach前resolve为`ATTACHMENT_MISSING`。durable binding可inspect但不证明attached。
- two attach竞争只按ITEM-06唯一slot线性化；Provider不加mutex/Promise/latch。
- resolve先赢：returned Provider lease继续持有old adapter；detach先赢：resolve missing。
- dependency方法throw或返回malformed值时，Provider不猜operation outcome、不重试、不调用其他method；error按§4.3.4关闭。因为ITEM-06方法同步无I/O，不新增durable reconciliation。
- callback/adapter方法从不由registry facade调用；Provider request/stream行为仍由accepted ACT-001其他测试拥有。

## 5. Contract

### CTR-ITEM-03-001

**Surface：** internal `ProviderAdapterRegistry.attach/resolveUseLease/detach`、`ProviderAttachmentReceipt`与`ProviderAdapterUseLease`；factory closed-injects the Runtime's existing `ExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>`。

**输入 / 输出：** attach输入full validated Provider descriptor与原adapter object，输出Provider receipt且`receiptDigest`逐字等于ITEM-06 owner receipt；resolve输入full descriptor+expected Provider digest，输出ITEM-06-bound Provider use lease并保持adapter原object identity；detach输入full descriptor+expected Provider digest+current attachment receipt digest，成功无输出。

**稳定错误：** Provider own validation为`PROVIDER_INVALID|PROVIDER_CAPABILITY_INVALID`；ITEM-06 missing投影`ATTACHMENT_MISSING`；duplicate/mismatch/validated-dependency-invalid/contract或malformed throw统一由ITEM-03 factory重建`ATTACHMENT_MISMATCH`；attachment errors recovery均`recompose_runtime`且raw cause不穿透。旧attach-slot `PROVIDER_VERSION_CONFLICT` trigger移除，仅保留pure descriptor/binding comparison code。

**Mock / 消费方：** focused lifecycle test注入真实ITEM-06 registry；仅closed error negative允许无状态throwing dependency double。真实consumer为Runtime composition、ACT-008 resolution与future ITEM-04/10 pre-dispatch。Mock不得用Map/proxy/wrapper/scripted lease代替owner registry或声称Host/dispatch能力。

**版本：** Provider protocol/binding/projection schema仍为`1`；factory、resolve、detach internal signature、same-runtime reattach/error semantics及`semanticVersion`禁build metadata是明确breaking correction。surface未package-export且仓库无production consumer，所以不改public API Report/SemVer；所有internal consumer按§7 handoff迁移。

### 5.1 Exact 文件范围

只允许修改：

1. `packages/sdk/src/model/domain/provider.ts`
2. `packages/sdk/src/model/application/provider-adapter-registry.ts`
3. `packages/sdk/test/fixtures/item-03/provider-contract-v1.json`
4. `packages/sdk/test/item-03/provider-contract.test.ts`

永久禁止：其他 ITEM-03 source/test/fixtures、ITEM-06 source、built-in adapters、Model/Credential/resolve-model、ports、package/testing export、API Report、example、Rust/Tauri/Host、ITEM-33/34与产品文档。

不得保留old factory/resolve/detach overload、compat shim、local callable wrapper/cache、second identity、Map/WeakMap/tombstone/counter、module singleton、lazy fallback registry或“先本地resolve再申请lease”的后置修补。

## 6. 行为与边界

`FX-ITEM-03-017`仍schema 1、hand-authored、无callback/secret/raw error。其ordered case IDs精确改为22项：

```text
descriptor-valid
descriptor-build-metadata-invalid
descriptor-extra-key
capability-order-invalid
binding-roundtrip
binding-drift
attachment-descriptor-projection
attach-replay
attach-object-mismatch
resolve-use-lease
detach-receipt-guard
detach-reattach-aba
restart-missing-reattach
request-schema-owner
request-byte-copy
wire-happy-path
wire-gap
wire-duplicate
wire-overflow
finalize-early
cancel-before-start
cancel-finish-race
```

fixture不出现ITEM-06 generation/lease-sequence字段或preimage算法，但可hand-author已知runtime/descriptor/first-use的exact owner receipt/lease digest literals，作为Provider projection output oracle；candidate test不得计算/update这些literal。focused test的全部success/replay/lease/detach/ABA/restart lifecycle都必须注入真实ITEM-06 registry，并以literal、可观察outcome与identity证明delegation。只在closed error-projection negative case允许无状态throwing dependency double；它不返回success、不存slot/callback、不作为owner或lifecycle evidence。禁止capture proxy、adapter wrapper、scripted lease或second registry冒充真实owner。

第三个现有top-level registry test改名并闭合：full mapping、same identity replay、different identity、lease original object、detach guard、ABA、restart、safe errors。其他四个descriptor/request/stream top-level test必须保持，focused仍为5/5。

必须杀死：

- M01 Provider source仍出现`new Map`/`WeakMap`/tombstone/counter；
- M02 factory仍接收/mint `runtimeInstanceId`；
- M03 facade自己创建ITEM-06 registry；
- M04 adapter被bind/wrap/clone或lease identity变化；
- M05 mapping key/version/fingerprint/ref任一取错；
- M06 Provider自算receipt/lease digest或generation；
- M07 resolve直接返回adapter、先本地resolve后lease或无lease；
- M08 detach不提交current receipt guard；
- M09 detach tombstone/repeat detach伪成功/禁止reattach；
- M10 old receipt可删除reattach generation；
- M11 restart恢复callback或旧receipt；
- M12 raw Admin error/cause穿透或缺missing/mismatch projection；
- M13 dependency method在factory后被换掉而生效；
- M14 malformed adapter/result在dispatch前未关闭；
- M15 fixture写入callback/function text/ITEM-06 private counter。
- M16 接受或编码`semanticVersion="1.0.0+build"`后调用ITEM-06。
- M17 把`ProviderAdapterUseLease`放进domain并造成`domain/provider.ts → ports/provider-adapter.ts`反向依赖。

## 7. 验收

全部命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `0`；只有 `WO-ITEM-06-006-A done / accepted` 后才运行。

### VAL-ITEM-03-037 focused Vitest（180s）

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/provider-contract.test.ts"]
```

### VAL-ITEM-03-038 strict TypeScript（180s）

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/admin/attachment-registry.ts","packages/sdk/src/model/domain/provider.ts","packages/sdk/src/model/application/provider-adapter-registry.ts","packages/sdk/src/model/ports/provider-adapter.ts","packages/sdk/test/item-03/provider-contract.test.ts"]
```

### VAL-ITEM-03-039 source owner boundary（60s）

```json
["node","-e","const fs=require('node:fs');const p='packages/sdk/src/model/application/provider-adapter-registry.ts';const d='packages/sdk/src/model/domain/provider.ts';const s=fs.readFileSync(p,'utf8');const q=fs.readFileSync(d,'utf8');for(const x of ['new Map','WeakMap','tombstone','createExecutableAttachmentRegistry','runtimeInstanceId: string','createProviderAttachmentReceipt','sha256Digest','nextAttachmentGeneration','nextLeaseSequence'])if(s.includes(x))throw new Error('forbidden '+x);for(const x of ['ExecutableAttachmentRegistry','resolveUseLease','expectedAttachmentReceiptDigest','ProviderAdapterUseLease'])if(!s.includes(x))throw new Error('missing '+x);if(q.includes('ports/provider-adapter'))throw new Error('domain-to-port cycle');"]
```

### VAL-ITEM-03-040 exact scoped diff（60s）

```json
["git","diff","--check","--","packages/sdk/src/model/domain/provider.ts","packages/sdk/src/model/application/provider-adapter-registry.ts","packages/sdk/test/fixtures/item-03/provider-contract-v1.json","packages/sdk/test/item-03/provider-contract.test.ts"]
```

Consumer handoff必须同时写明：

1. Runtime composition每Runtime创建且只创建一个ITEM-06 registry owner，并把同一object注入Provider facade和所有读取同一attachment truth的freeze/resolution路径；若只为generic union typing提供closed stateless forwarding view，它必须composition-owned、direct-forward且不改变adapter identity，不得每service新建或持有第二state。
2. attach consumer保存 `ProviderAttachmentReceipt.receiptDigest`，detach原样作为`expectedAttachmentReceiptDigest`提交；不得只存descriptor digest。
3. ACT-008只调用`resolveUseLease`并消费`ProviderAdapterUseLease`；不得恢复old `resolve`、cache adapter或先resolution后补lease。
4. restart先根据durable `ProviderAdapterBindingV1.descriptor` exact reattach，再resolve；missing保持fail closed。
5. WO-ITEM-03-008的BLOCK-04只有在本WO `done / accepted` 后才关闭；其ITEM-12 proof、ITEM-04/10 fence、resolution receipt等其他blocker不因此自动关闭。

## 8. 失败与恢复

dependency方法同步且无I/O；Provider validation/dependency error时不重试、不调用另一个method、不猜outcome。source若需要第二slot/cache/wrapper、不能保持adapter identity、不能用ITEM-06 receipt guard关闭ABA，或必须改变public export/Provider wire protocol，立即停止并回到Contract review；不得以兼容shim继续。process crash后整个registry为空，只能由Runtime composition从durable binding exact reattach，不恢复旧receipt/lease/callback。

Definition of Done：

- [x] prerequisite `WO-ITEM-06-006-A`已有真实source/test与review `accepted`。
- [x] exact四文件diff，无产品、ITEM-06、ITEM-33/34或public export改动。
- [x] Provider registry零状态owner；full descriptor映射与三个method都委托同一injected registry。
- [x] receipt/use lease逐字投影ITEM-06 digest，adapter保持原object identity。
- [x] detach receipt guard、ABA、issued lease、restart、closed error mapping全部通过。
- [x] `FX-ITEM-03-017` exact 22 cases、focused 5/5、M01～M17与四条direct gate通过。
- [x] handoff完成且WO-008只更新BLOCK-04，不假签整个WO ready。

本页已完成并accepted；后续consumer只能消费本页冻结的shared-registry、receipt/use-lease与guard语义，不得恢复本地owner、test-local wrapper或兼容shim。

## 9. 开工顺序

1. `WO-ITEM-06-006-A done / accepted`、actual object identity tests与三条direct gate已核验。
2. `provider.ts`与`provider-adapter-registry.ts`已删除本地owner并闭合types/mapping/error projection，ITEM-06 source未由本WO改动。
3. `FX-ITEM-03-017`与focused test已证明真实shared registry delegation/identity/guard/restart并完成protocol回归。
4. `VAL-ITEM-03-037～040`、exact四文件diff、consumer handoff与public API零变化已通过。
5. 独立review已accepted并只关闭WO-008 BLOCK-04；WO-008继续保持`incomplete/blocked`直到其余owner blockers全部关闭。
