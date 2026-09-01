# ITEM-10 HITL 与 Effect Contract

Contract version `2`. Public HITL 入口属于 `@prologue/sdk/agent`；internal `EffectPipeline` 是 ITEM-14/15/21/23/28 的唯一副作用 application contract。全部等人状态只使用一个 durable `pending` kind；`pending-input` / `decision-gate` 仅是迁移期读取 alias，canonical write/event/output 不再产生旧 kind。owner 由 Runtime 派生。ACT-ITEM-10-001 pure Domain foundation现已`done/accepted`；后继不得复制其record decoder、projection或edge table。

## CTR-ITEM-10-000 Pure Domain foundation（ACT-ITEM-10-001）

ACT-001 先交付 internal-only、schema `1` 的 `PendingRecordV1` / `EffectRecordV1`、closed decoder、安全 projection 和 pure proposal reducer。它不新增 package public export；后继 application/repository 是唯一 commit owner。`ExactRef<K>` 只 type-import ITEM-02 `kernel/identity.ts`，value 校验只调用 ITEM-06 accepted `validateExactRef`；`CanonicalJson`（本文既有逻辑名 `CanonicalValue` 的当前物理 type owner）只 type-import ITEM-05 `kernel/contract-schema.ts`。Effect record 逐字消费 CTR-ITEM-12-001 与 CTR-ITEM-10-004 / X-01 已冻结的 capability / effect-class literal vocabulary，但 `agent/domain` 不 import `policy/domain`，不导出重复类型，也不复制 Policy classifier。

```ts
interface PendingOptionV1 {
  readonly id: string;
  readonly value: string;
}

type PendingRecordV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"pending">; // ref.revision 是唯一 record revision
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: PendingState;
  readonly kind: PendingKind;
  readonly safePromptSummary: string;
  readonly expiresAt: string;
  readonly textMaxUtf8Bytes?: number;       // 只允许 text
  readonly options?: readonly PendingOptionV1[]; // 只允许 single_choice
  readonly effectRef?: ExactRef<"effect">; // 只允许 effect_approval
}>;

type EffectAuthorizationSourceV1 = "policy" | "approval";
interface EffectRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"effect">; // ref.revision 是唯一 record revision
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability:
    | Readonly<{ kind: "path"; operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
    | Readonly<{ kind: "process"; operation: "execute" }>
    | Readonly<{ kind: "network"; operation: "connect" }>
    | Readonly<{ kind: "tool"; operation: "invoke" }>;
  readonly implementationRef: ExactRef<EffectImplementationKind>;
  readonly effectClass: "safe_read" | "mutating_local" | "mutating_external" | "user_visible_effect" | "unknown";
  readonly state: EffectState;
  readonly inputHash: `sha256:${string}`;
  readonly expiresAt?: string;
  readonly permissionSnapshotRef: ExactRef<"permission-snapshot">;
  readonly policyReceiptRef?: ExactRef<"policy-receipt">;
  readonly approvalPendingRef?: ExactRef<"pending">;
  readonly authorizationSource?: EffectAuthorizationSourceV1;
  readonly grantRef?: ExactRef<"authorization-grant">;
  readonly fenceRef?: ExactRef<"dispatch-fence">;
  readonly terminalReceiptRef?: ExactRef<"effect-receipt">;
  readonly denialReceiptRef?: ExactRef<"denial-receipt">;
  readonly denialReasonCode?: string;
}
```

`PendingRecordV1` 的 kind-specific shape 是 closed union：`text` 必有 `textMaxUtf8Bytes` 且无 options/effectRef；`single_choice` 必有 `1..64` 个options，option id/value均分别唯一；`confirmation` 无options/effectRef并接受boolean command；`effect_approval` 必有 effectRef且无text/options。只有`open`可响应、取消或expiry；record不保存响应正文，accepted response只存在于transient proposal，后继receipt/resource owner决定其durable representation。

Pending bounds exact：option id UTF-8 `1..128` bytes且regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,127}$`；option value UTF-8 `1..4096` bytes、无NUL/control/unpaired surrogate；safePromptSummary UTF-8 `0..512` bytes、无NUL/control/unpaired surrogate；textMaxUtf8Bytes integer `1..65536`，response text必须不超过该值且无NUL/unpaired surrogate。`expiresAt`必须exact canonical UTC `YYYY-MM-DDTHH:mm:ss.sssZ`，同时通过Date parse且`new Date(value).toISOString() === value`；record/projector逐值保留该string，不引入ms时间语义。bounded reasonCode使用lower-kebab ASCII、UTF-8 `1..128` bytes。Effect inputHash只接受`sha256:<64 lowercase hex>`，implementation kind exact为CTR-ITEM-10-004七种lower-kebab literal。所有revision integer `1..2147483647`且拒绝`-0`。

`EffectRecordV1` state-specific refs 也是 closed：`prepared` 没有 policy/approval/grant/fence/terminal/denial facts；`awaiting-approval` 必有 policyReceiptRef + approvalPendingRef；`authorized` 必有 policyReceiptRef + authorizationSource，`approval` source 还必须有 approvalPendingRef + grantRef，`policy` source 不得有 grantRef；`dispatching` 及其后继保留 authorization facts并必有 fenceRef；`succeeded|failed` 另必有 terminalReceiptRef；`reconciliation-required` 不得有 terminalReceiptRef；`denied` 无 grant/fence/terminalReceiptRef，可带 bounded denial fact；`cancelled` 不得有 fence/terminal/denial receipt，且已存在 grant 只作为失效历史 ref。`approvalPendingRef`是approval issuance ref，不是current Pending revision pointer：canonical create固定revision 1，later后仍保留该ref。Decoder只验证单record内的exact ref shape、revision范围和state-specific optional-field absence；Pending/Effect 的same id/session/operation/effect identity与issuance/current relation必须由pair reducer同时看到两个record后验证。Effect record保存 `PrepareEffectInput.expiresAt` 的immutable optional copy，采用与Pending相同的canonical UTC string规则；全部transition逐值保留，safe projector不把它加入CTR-ITEM-10-004 snapshot。

```ts
type PendingResponseCommandV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "single_choice"; optionId: string }>
  | Readonly<{ kind: "confirmation"; confirmed: boolean }>
  | Readonly<{ kind: "allow" }>
  | Readonly<{ kind: "adjust"; canonicalInput: CanonicalJson }>
  | Readonly<{ kind: "deny"; reasonCode?: string }>
  | Readonly<{ kind: "later" }>;

type AcceptedPendingResponseV1 =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "single_choice"; optionId: string; selectedValue: string }>
  | Readonly<{ kind: "confirmation"; confirmed: boolean }>
  | Readonly<{ kind: "allow" }>
  | Readonly<{ kind: "adjust"; canonicalInput: CanonicalJson }>
  | Readonly<{ kind: "deny"; reasonCode?: string }>
  | Readonly<{ kind: "later" }>;

interface PendingRecordTransitionProposalV1 {
  readonly proposalKind: "pending-transition";
  readonly beforePendingRef: ExactRef<"pending">;
  readonly afterPending: PendingRecordV1;
  readonly acceptedResponse?: AcceptedPendingResponseV1;
  readonly effectMutation?: Readonly<{
    beforeEffectRef: ExactRef<"effect">;
    afterEffect: EffectRecordV1;
  }>;
}

interface PendingAdjustmentIntentProposalV1 {
  readonly proposalKind: "adjustment-intent";
  readonly beforePendingRef: ExactRef<"pending">;
  readonly afterPending: PendingRecordV1;
  readonly acceptedResponse: Readonly<{ kind: "adjust"; canonicalInput: CanonicalJson }>;
  readonly adjustmentIntent: Readonly<{ beforeEffectRef: ExactRef<"effect"> }>;
}

type PendingTransitionProposalV1 =
  | PendingRecordTransitionProposalV1
  | PendingAdjustmentIntentProposalV1;

interface PendingCreationProposalV1 {
  readonly pendingCreate: PendingRecordV1;
  readonly beforeEffectRef: ExactRef<"effect">;
  readonly afterEffect: EffectRecordV1;
}

interface EffectTransitionProposalV1 {
  readonly beforeEffectRef: ExactRef<"effect">;
  readonly afterEffect: EffectRecordV1;
}

type HitlDomainErrorCodeV1 =
  | "PENDING_INVALID" | "PENDING_NOT_FOUND" | "PENDING_STALE_REVISION"
  | "PENDING_NOT_OPEN" | "PENDING_KIND_MISMATCH" | "PENDING_RESPONSE_INVALID"
  | "PENDING_EFFECT_MISMATCH" | "PENDING_REVISION_EXHAUSTED"
  | "EFFECT_INVALID" | "EFFECT_NOT_FOUND" | "EFFECT_STALE_REVISION"
  | "EFFECT_INVALID_TRANSITION" | "EFFECT_REVISION_EXHAUSTED";

type HitlDomainResultV1<T> =
  | Readonly<{ status: "ok"; value: T }>
  | Readonly<{
      status: "error";
      code: Exclude<HitlDomainErrorCodeV1, "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION">;
    }>
  | Readonly<{
      status: "error";
      code: "PENDING_STALE_REVISION" | "EFFECT_STALE_REVISION";
      currentRevision: number;
    }>;
```

ACT-001 exports exact value functions `decodePendingRecordV1`、`projectPendingSnapshotV1`、`proposePendingTransitionV1` from `pending.ts`, and `decodeEffectRecordV1`、`projectEffectSnapshotV1`、`proposeEffectTransitionV1`、`proposePendingBoundEffectTransitionV1` from `effect.ts`. 最后一个是source-internal narrow helper，唯一consumer为`pending.ts`且不进入package export；它拥有全部approval-linked Effect edge，避免pending.ts复制Effect state table。Each accepts `unknown`, returns a fresh recursively frozen `HitlDomainResultV1<T>`, and never throws for hostile input。Internal record永不直接作为public snapshot返回；projector总是创建detached、与CTR-ITEM-10-001/004 byte-compatible的safe snapshot，`snapshot.revision === snapshot.ref.revision === record.ref.revision`。Pending projection只由single_choice options派生`optionIds`，不输出machine value；confirmation不伪造options；expiresAt逐字输出record string。Effect projection不增加任何CTR-004字段。Projectors永不输出 accepted response中的canonical input/selectedValue、denial detail或 dependency cause。

`proposePendingTransitionV1` 的 closed outer input一般为`{record, command, boundEffect?}`；创建approval的唯一特例为`{pendingCreate, command:{kind:"open-effect-approval",policyReceiptRef}, boundEffect}`。command 只允许：

- `open-effect-approval`：pendingCreate必须是Application-supplied、ref revision=1的new open `effect_approval` record；boundEffect必须prepared；
- `{kind:"respond", pendingRef, response, approvalFacts?}`；普通三种 kind 不得有 approvalFacts；single_choice command只含optionId，reducer从冻结options解析并在acceptedResponse内填selectedValue，caller不能重复提供value；confirmation command/accepted response都是confirmed:boolean。Effect response对应facts exact为allow+grantRef、deny+optional denialReceiptRef；adjust与later无approvalFacts；
- `{kind:"cancel", pendingRef, reasonCode?}`；
- `{kind:"expire", pendingRef}`，Clock 是否到期是 Application-supplied fact，Domain 不读时间。

`effect_approval` 的 boundEffect 必须为current `awaiting-approval`，Pending.effectRef exact指向current Effect，Effect.approvalPendingRef与Pending ref同id且是revision-1 issuance ref，session/operation exact匹配；普通Pending禁止boundEffect。发生Effect mutation时`afterPending.effectRef === afterEffect.ref`，afterEffect保留issuance approvalPendingRef。allow → Pending resolved + Effect authorized(approval)；deny → Pending resolved + Effect denied；later → 只产生Pending open(new revision)，Effect零写；cancel → Pending cancelled + Effect cancelled；expire → Pending expired + Effect denied(reason=`approval-expired`)。adjust只返回`proposalKind:"adjustment-intent"`：Pending resolved、acceptedResponse携带detached CanonicalJson、`adjustmentIntent.beforeEffectRef`指向current Effect，且afterPending.effectRef预指向该Effect的下一revision；它不含afterEffect，不能单独commit。Pending或bound Effect revision已耗尽时分别返回对应`*_REVISION_EXHAUSTED`，不产出悬空next ref。普通text/single_choice/confirmation匹配后只把Pending置resolved。

下表是`effect.ts`唯一内部edge table；标为pair-only的edge只能由`proposePendingTransitionV1`调用source-internal `proposePendingBoundEffectTransitionV1`并包进cross-record proposal，standalone `proposeEffectTransitionV1({record,command})`必须拒绝这些command。其余edge才属于standalone Effect proposal：

| before | command | after |
|---|---|---|
| prepared | pair-only `request-approval(policyReceiptRef,pending)` | awaiting-approval + new open effect_approval Pending |
| prepared | `authorize-by-policy(policyReceiptRef)` | authorized(policy) |
| prepared | `deny(reasonCode,denialReceiptRef?)` | denied |
| prepared / authorized | `cancel(reasonCode?)` | cancelled |
| awaiting-approval | pair-only `deny/expire/cancel` | denied / cancelled |
| awaiting-approval | pair-only `authorize-by-approval(grantRef)` | authorized(approval) |
| prepared / awaiting-approval / authorized | `commit-adjusted-prepared(inputHash)` | prepared(new revision, authority cleared) |
| authorized | `begin-dispatch(fenceRef)` | dispatching |
| dispatching | `settle-succeeded(effectReceiptRef)` | succeeded |
| dispatching | `settle-failed(effectReceiptRef)` | failed |
| dispatching | `require-reconciliation` | reconciliation-required |
| reconciliation-required | `reconcile-succeeded(effectReceiptRef)` | succeeded |
| reconciliation-required | `reconcile-failed(effectReceiptRef)` | failed |
| reconciliation-required | `keep-reconciliation` | reconciliation-required no-change |

`request-approval` edge只由`proposePendingTransitionV1`的`open-effect-approval` command调用；pendingCreate.effectRef预指向afterEffect.ref，afterEffect.approvalPendingRef exact等于该revision-1 issuance ref，session/operation双向一致。它返回`PendingCreationProposalV1`，后继repository必须一次atomic create+update；standalone Effect reducer不接受该edge。

未列 state/command 组合全部 `EFFECT_INVALID_TRANSITION`；terminal record 没有 transition。Applied proposals always preserve id/session/operation/expiresAt and increment each changed record ref revision exactly by one；`keep-reconciliation` 返回 frozen no-change proposal，before/after exact同一revision，不能借此重放executor。`later` only increments Pending，Effect record/inputHash/policyReceipt/issuance ref/expiresAt全部零写，不产生grant或expiry extension。`commit-adjusted-prepared`只接收ACT-002已计算的合法inputHash，不接收canonical input；它支持prepared、awaiting-approval和无fence authorized，以覆盖首次adjust与BEH-008已批准input adjust，并清除policy/approval/authorization/grant/fence/terminal/denial facts，同时保留effect identity、permission snapshot与expiresAt。ACT-003必须把Pending adjustment intent、ACT-002 hash结果和该Effect proposal做exact relation复验后一次atomic commit；adjustment intent本身不得持久化。没有`restart` command：重启后ACT-001只closed-decode/project已提交record，不改变state、不产生executor replay proposal；startup classification/commit归WO-004。No reducer mints refs, hashes, grants, fences or receipts.

Stable pure-domain codes are `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_STALE_REVISION(currentRevision)`、`PENDING_NOT_OPEN`、`PENDING_KIND_MISMATCH`、`PENDING_RESPONSE_INVALID`、`PENDING_EFFECT_MISMATCH`、`PENDING_REVISION_EXHAUSTED`、`EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_STALE_REVISION(currentRevision)`、`EFFECT_INVALID_TRANSITION`、`EFFECT_REVISION_EXHAUSTED`. Errors only contain code；currentRevision只在两个stale code存在。Dependency errors/raw cause/body/path/canonical input are never copied. Public error mapping remains CTR-ITEM-10-006 owner of WO-003/005.

Error precedence exact：Pending先preflight/decode record，再preflight/decode command；outer只确认`boundEffect`键是否存在，不先读取其nested value。随后依次检查command ref id/revision、open、kind compatibility与response bounds/issued option；只有这些通过后，存在的boundEffect才调用Effect decoder，hostile或invalid值固定`EFFECT_INVALID`，再检查binding relation。`effect_approval`缺boundEffect、ordinary Pending带valid boundEffect、或identity/issuance不匹配均`PENDING_EFFECT_MISMATCH`。因此Pending semantic precedence为`PENDING_NOT_FOUND/PENDING_STALE_REVISION → PENDING_NOT_OPEN → PENDING_KIND_MISMATCH → PENDING_RESPONSE_INVALID → EFFECT_INVALID → PENDING_EFFECT_MISMATCH`。Effect随后查state/command edge (`EFFECT_INVALID_TRANSITION`)；最后在applied前检查revision exhaustion。任何较早失败后续validator/reducer调用数为0。

### CTR-ITEM-10-000-A Effect identity（ACT-002；公式 CTR-027/054，verified consume CTR-061）

ACT-002 internal surface：公式半边只落在`packages/sdk/src/kernel/effect-identity.ts`（002-A/B，不得改函数体）；verified consume 落在`packages/sdk/src/agent/application/effect-identity-binding.ts`（本整页）。不新增package/public export，不修改CTR-ITEM-10-001～010。`inputHash` 公式已由 CTR-ITEM-10-027 冻结；identity/request **公式**已由 CTR-ITEM-10-054 冻结。生产路径 **禁止** 把 caller `permissionSnapshotHash` 当 current：必须经 CTR-ITEM-10-061 调 12-009 `revalidate`，只把 HAND `hash` 喂给 002-B。`BLOCK-10-002-01` / `BLOCK-10-002-02` 均已关闭。

```ts
interface ComputeEffectIdentityInputV1 {
  readonly schemaVersion: 1;
  readonly owner: OwnerScope; // 只接受Runtime-derived internal fact
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: CapabilityDescriptor;
  readonly implementationRef: ExactRef<EffectImplementationKind>;
  readonly canonicalInput: CanonicalJson;
  readonly permissionSnapshotHash: `sha256:${string}`;
}

interface EffectIdentityV1 {
  readonly schemaVersion: 1;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly capability: CapabilityDescriptor;
  readonly implementationRef: ExactRef<EffectImplementationKind>;
  readonly inputHash: `sha256:${string}`;
  readonly permissionSnapshotHash: `sha256:${string}`;
  readonly fingerprint: `sha256:${string}`;
}

interface ComputeEffectRequestFingerprintInputV1 {
  readonly schemaVersion: 1;
  readonly identity: EffectIdentityV1;
  readonly effectRef: ExactRef<"effect">; // revision在这里绑定
  readonly effectClass: EffectClass;
  readonly expiresAt?: string;
}

interface EffectRequestFingerprintV1 {
  readonly schemaVersion: 1;
  readonly effectIdentityFingerprint: `sha256:${string}`;
  readonly effectRef: ExactRef<"effect">;
  readonly effectClass: EffectClass;
  readonly expiresAt: string | null;
  readonly fingerprint: `sha256:${string}`;
}
```

`CapabilityDescriptor`/`EffectClass`/`EffectImplementationKind`上述只是对accepted CTR-ITEM-12-001、X-01与CTR-ITEM-10-004 vocabulary的逻辑引用，kernel module不导出重复type owner或Policy classifier。Identity exact绑定Architecture §9的`owner + session + operation + capability + exact implementation ref + canonical input hash + permission snapshot hash`。`effectRef`/revision、`effectClass`和`expiresAt`只进request fingerprint，不进identity；state、idempotency key、PolicyReceipt、Grant、Fence、Receipt与Clock reading两者均排除。

候选canonical preimage version/order固定为：

```text
inputHash = sha256Digest(
  UTF8("prologue-effect-canonical-input-v1\0")
  || FRAME(acceptedCanonicalJsonBytes(canonicalInput))
)

identityFingerprint = sha256Digest(
  UTF8("prologue-effect-identity-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(acceptedCanonicalJsonBytes(canonicalCapability))
  || FRAME(canonicalExactRefBytes(implementationRef, implementationRef.kind))
  || FRAME(UTF8(inputHash))
  || FRAME(UTF8(permissionSnapshotHash))
)

requestFingerprint = sha256Digest(
  UTF8("prologue-effect-request-v1\0")
  || FRAME(UTF8(identityFingerprint))
  || FRAME(canonicalExactRefBytes(effectRef, "effect"))
  || FRAME(UTF8(effectClass))
  || OPTIONAL_UTF8(expiresAt) // absent=0x00，present=0x01||FRAME(UTF8(value))
)
```

`FRAME` 是4-byte unsigned big-endian length + exact bytes。SHA只调用ITEM-02 accepted `sha256Digest`；owner只经ITEM-02 accepted `deriveOwnerNamespaceDigest`；refs只经ITEM-06 accepted `validateExactRef`/`canonicalExactRefBytes`；canonical input/capability bytes只经ITEM-05 owner待accepted的单一JCS seam。Permission snapshot必须是 ITEM-12 `revalidate` 成功 HAND 四键的 exact lowercase `hash`（`hash===ref.id`）。`permissionSnapshotRef`、PolicyReceipt digest、009-C/D `publication`/`candidateRef`/`contentHash`、HAND 四键单独出现、或 ITEM-10 自行 hash 均不能替代。002-B 仍只绑 `sha256:` 形；生产路径只许 CTR-ITEM-10-061 把 verified `hash` 填入该键。

002-A/B 公式函数均同步接受`unknown`，返回fresh recursively frozen closed result；malformed/extra/missing/symbol/inherited/accessor/class/null-prototype/sparse/cycle/throwing/revoked Proxy、unsafe Unicode/number/ref/digest/UTC string、depth `>64`、nodes `>100000`或canonical bytes `>1048576`均是safe invalid，getter读取0，dependency throw/raw cause/input/body/path/owner不进error。它们不读Clock/random/env/path，不做I/O/CAS/Host/Policy求值/authority assert/ref mint。CTR-ITEM-10-061 `compute` 为 async：只增加一次捕获的 12 `revalidate` I/O，公式仍只调 002-A/B。Mock与production必须调用同一公式函数；生产 identity 不得绕过 061 把 caller hash 当 current。

Adjust时WO-003必须对WO-001 adjustment intent中的detached canonical input重算identity，把新`inputHash`交给`commit-adjusted-prepared`，再以next Effect exact revision重算request fingerprint并做relation recheck + atomic commit。即使canonical input hash不变，next revision也使request fingerprint变化；旧grant不得复活。

当前blocker exact为：

1. `BLOCK-10-002-01`（已关闭）：ITEM-05 WO-002-A已`done/accepted`，唯一source为`packages/sdk/src/kernel/canonical-json.ts#encodeCanonicalJsonValueV1`；ITEM-10只消费，不得复制recursive sort/`JSON.stringify`实现。
2. `BLOCK-10-002-02`（已关闭）：`WO-ITEM-12-009` parent `done/accepted`。content hash 公式归 009-B；candidate persist/get 归 009-C/D；HAND 四键归 009-HAND；current 写入归 08-011；ITEM-10 只经 `bindPermissionSnapshotServiceV1().revalidate({contextRef,ref})` 收 verified `{ref,hash}`。unattached/replace leftover 钉 12 `PERMISSION_SNAPSHOT_SOURCE_STALE`，本刀映射 `EFFECT_PERMISSION_SNAPSHOT_STALE`。ITEM-10不得以ref/digest shape自证authority，不得把 009-C `publication` 当 identity fact，不得再发明第二 snapshot hash。

### CTR-ITEM-10-027 Effect canonical inputHash（002-A）

`WO-ITEM-10-002-A` 已验收 kernel `computeEffectCanonicalInputHashV1`：按 10-002 §4.2 已写死 tag `prologue-effect-canonical-input-v1\0`，对 `canonicalInput` 做 JCS + FRAME。不读 permission snapshot hash。不算 identity/request fingerprint。已关闭 10-002 inputHash 公式半边。identity/request 公式见 CTR-ITEM-10-054。

- **Surface：** `packages/sdk/src/kernel/effect-identity.ts#computeEffectCanonicalInputHashV1`。无 public export。
- **输入 / 输出：** `{schemaVersion,canonicalInput}` → `{schemaVersion:1,inputHash}`。
- **稳定错误：** `EFFECT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-005`。不要改 002-A 函数体来接 revalidate。
- **版本：** `1`。改 tag / 002-A 函数体为 breaking。

### CTR-ITEM-10-028 prepare 信封 + inputHash（003-B）

`WO-ITEM-10-003-B` 已验收：编译 CTR-004 `PrepareEffectInput` 闭集，只调已验收 `computeEffectCanonicalInputHashV1` 出 `inputHash`。`permissionSnapshotRef` 只验形。不吐 `policyRequestFingerprint`。不算 identity/request。不组装 EffectRecord。

- **Surface：** `packages/sdk/src/agent/domain/prepare-effect-input.ts#compilePrepareEffectInputV1`。无 public export。
- **输入 / 输出：** 9 键或 10 键闭集 → 冻结信封 + `inputHash`（不回显 `canonicalInput`）。
- **稳定错误：** `EFFECT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-006`。不要冻 10-003 整页。
- **版本：** `1`。identity / request / persist / 10-003 整页进入本切片为 breaking。

### CTR-ITEM-10-029 prepared record 组装（003-C）

`WO-ITEM-10-003-C` 已验收：把 003-B 信封与 caller `effectRef`（`revision=1`）收成 10-001 prepared `EffectRecordV1`。不 persist，不 mint，不吐 `policyRequestFingerprint`。

- **Surface：** `packages/sdk/src/agent/domain/prepare-effect-record.ts#assemblePreparedEffectRecordV1`。无 public export。
- **输入 / 输出：** `{schemaVersion,prepare,effectRef}` → prepared record。
- **稳定错误：** `EFFECT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-007`。不要冻 10-003 整页。
- **版本：** `1`。identity / persist / 10-003 整页进入本切片为 breaking。

### CTR-ITEM-10-030 issue 信封 + Domain assert_active（003-A-A）

`WO-ITEM-10-003-A-A` 已验收：编译 003-A 五键 issue 信封，并对 caller snapshot 做 `assert_active` 三元组比较。不 mint，不写 Host 表。不关 `BLOCK-12-005-04`。

- **Surface：** `packages/sdk/src/agent/domain/dispatch-fence-intent.ts#compileIssueDispatchFenceIntentV1` 与 `assertDispatchFenceActiveV1`。无 public export。
- **稳定错误：** `FENCE_INPUT_INVALID`、`FENCE_REVOKED`、`FENCE_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-10-008`。不要冻 003-A 整页。
- **版本：** `1`。Host mint / 003-A 整页进入本切片为 breaking。

### CTR-ITEM-10-031 inspect/revoke 信封 + Domain revoke（003-A-C）

`WO-ITEM-10-003-A-C` 已验收：编译 inspect 两键、revoke 三键，并把已给 active snapshot 推成 `revoked`。已 revoked 回放。不 mint。不关 `BLOCK-12-005-04`。

- **Surface：** `packages/sdk/src/agent/domain/dispatch-fence-revoke.ts`。无 public export。
- **稳定错误：** `FENCE_INPUT_INVALID`、`FENCE_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-10-009`。不要冻 003-A / 003-A-B。
- **版本：** `1`。Host 表 / 003-A 整页进入本切片为 breaking。

### CTR-ITEM-10-032 fence retry 表 + mint 字面（003-A-D）

`WO-ITEM-10-003-A-D` 已验收：冻 Host fence 八码 `retry/recovery` 与 `ref.id` 文法。不写 Host 表。不抄 `re_evaluate`。不发明 digest id。

**retry / recovery：**

| code | retry | recovery |
|---|---|---|
| `FENCE_INPUT_INVALID` | `never` | `fix_input` |
| `FENCE_NOT_FOUND` | `never` | `fix_input` |
| `FENCE_REVOKED` | `never` | `fix_input` |
| `FENCE_MISMATCH` | `never` | `fix_input` |
| `FENCE_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `FENCE_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `FENCE_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `FENCE_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

**mint：** `id = "fence:" || URL_SAFE_NO_PAD(CSPRNG(32 bytes))`；`kind=dispatch-fence`；`revision=1`；最多 8 次；失败 `FENCE_UNAVAILABLE`。禁止 caller / AtomicStore / `sha256:` digest 当 id。

- **Surface：** 无代码。
- **版本：** `1`。改前缀 / 字节数 / 尝试次数 / 抄入 `re_evaluate` 为 breaking。

### CTR-ITEM-10-033 Host-private fence 表（003-A-E）

`WO-ITEM-10-003-A-E` 已验收：`DispatchFenceState` issue/inspect/revoke + private `assert_active`。挂 `HostState.dispatch_fences`。handshake bind attested authority。不注册 JS command。31/10 不变。

- **Surface：** `crates/prologue-host-tauri/src/dispatch_fence.rs`。无 public JS export。
- **稳定错误：** 八码 + 003-A-D retry 表。
- **Mock / 消费方：** focused `FX-ITEM-10-010` + Rust `item_10_dispatch_fence`。不要冻 003-A / 12-005 整页。
- **版本：** `1`。改 31/10 / 加 JS command 为 breaking。

### CTR-ITEM-10-034 JS Port + 三 dispatch-fence command（003-A-F）

`WO-ITEM-10-003-A-F` 已验收：`createTauriDispatchFencePort` + 三 typed command。无 `PrologueHost` field。无第四 JS command。accepted 拓扑现为 34/11。

- **Surface：** `packages/sdk/src/host/tauri/dispatch-fence.ts#createTauriDispatchFencePort` + `DispatchFencePort`。无 public export。
- **稳定错误：** 八码 + 003-A-D retry 表 + existing `HOST_*`。
- **Mock / 消费方：** focused `FX-ITEM-10-011`。不要冻 003-A / 12-005 整页。
- **版本：** `1`。第四 command / Host field / 发明 digest 为 breaking。

### CTR-ITEM-10-035 prepared Effect persist + get（004-A）

`WO-ITEM-10-004-A` 已验收：`persistPreparedEffectV1` + `getPreparedEffectV1`。不发明 identity / Grant。

- **Surface：** `packages/sdk/src/agent/application/persist-effect.ts` 与 `get-effect.ts`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`EFFECT_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-10-012`。不要冻 10-004 整页。
- **版本：** `1`。identity / Grant / adjust persist 进入本切片为 breaking。

### CTR-ITEM-10-036 Effect session/operation 索引（004-B）

`WO-ITEM-10-004-B` 已验收：`persistEffectSessionIndexV1` + `getEffectSessionIndexV1`。refs 只从 004-A 行拷贝。不 list。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-session-index.ts` 与 `get-effect-session-index.ts`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`EFFECT_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-10-013`。不要冻 10-004 整页，不要冻 list。
- **版本：** `1`。list / 换绑 session 进入本切片为 breaking。

### CTR-ITEM-10-037 open Pending persist + get（004-C）

`WO-ITEM-10-004-C` 已验收：`persistOpenPendingV1` + `getOpenPendingV1`。不 respond。

- **Surface：** `packages/sdk/src/agent/application/persist-pending.ts` 与 `get-pending.ts`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`PENDING_STALE_REVISION`、`EFFECT_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-014`。不要冻 10-004 整页。
- **版本：** `1`。respond persist / list 进入本切片为 breaking。

### CTR-ITEM-10-038 普通 Pending respond persist + get（004-D）

`WO-ITEM-10-004-D` 已验收：`persistOrdinaryPendingRespondV1` + `getPendingRecordV1`。不 approval respond。

- **Surface：** `packages/sdk/src/agent/application/persist-pending-respond.ts` 与 `get-pending.ts#getPendingRecordV1`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_KIND_MISMATCH`、`PENDING_RESPONSE_INVALID`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`PENDING_EFFECT_MISMATCH`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-015`。不要冻 10-004 整页。
- **版本：** `1`。approval respond / receipt / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-039 普通 Pending cancel/expire persist（004-E）

`WO-ITEM-10-004-E` 已验收：`persistOrdinaryPendingTerminalV1`。不 approval pair，不读 Clock。

- **Surface：** `packages/sdk/src/agent/application/persist-pending-terminal.ts`。get 复用 `getPendingRecordV1`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`PENDING_EFFECT_MISMATCH`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-016`。不要冻 10-004 整页。
- **版本：** `1`。approval pair / Clock / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-040 Pending session/operation 索引（004-F）

`WO-ITEM-10-004-F` 已验收：`persistPendingSessionIndexV1` + `getPendingSessionIndexV1`。不 list。

- **Surface：** `packages/sdk/src/agent/application/persist-pending-session-index.ts` 与 `get-pending-session-index.ts`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`PENDING_STALE_REVISION`。
- **Mock / 消费方：** focused `FX-ITEM-10-017`。不要冻 10-004 整页，不要冻 list。
- **版本：** `1`。list / 换绑 session / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-041 prepared Effect cancel/deny persist + get（004-G）

`WO-ITEM-10-004-G` 已验收：`persistPreparedEffectTerminalV1` + `getEffectRecordV1`。不 authorize-by-policy。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-terminal.ts` 与 `get-effect.ts#getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-018`。不要冻 10-004 整页。
- **版本：** `1`。authorize-by-policy / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-042 Pending/Effect safe snapshot get（005-A）

`WO-ITEM-10-005-A` 已验收：`getPendingSnapshotV1` + `getEffectSnapshotV1`。不 public facade。

- **Surface：** `packages/sdk/src/agent/application/get-pending-snapshot.ts` 与 `get-effect-snapshot.ts`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`EFFECT_INVALID`、`EFFECT_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-019`。不要冻 10-005 整页。
- **版本：** `1`。public facade / receipt / 10-005 整页进入本切片为 breaking。

### CTR-ITEM-10-043 Effect startup classifier（004-H）

`WO-ITEM-10-004-H` 已验收：`classifyEffectStartupV1` + `classifyPersistedEffectStartupV1`。`authorized` 一律 `re-evaluate`。不 inspect Host，不 persist authorize。

- **Surface：** `packages/sdk/src/agent/domain/effect-startup.ts` 与 `packages/sdk/src/agent/application/classify-effect-startup.ts`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-020`。不要冻 10-004 整页。
- **版本：** `1`。authorize persist / pair / list / Host inspect / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-044 dispatching require-reconciliation persist（004-I）

`WO-ITEM-10-004-I` 已验收：`persistEffectRequireReconciliationV1`。不 Host receipt / settle。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-reconcile.ts`。get 复用 `getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-021`。不要冻 10-004 整页。
- **版本：** `1`。Host receipt / settle / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-045 prepared authorize-by-policy persist（004-J）

`WO-ITEM-10-004-J` 已验收：`persistPreparedEffectAuthorizeByPolicyV1`。不 inspect Host。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-authorize.ts`。get 复用 `getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-022`。不要冻 10-004 整页。
- **版本：** `1`。Host inspect / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-046 authorized begin-dispatch persist（004-K）

`WO-ITEM-10-004-K` 已验收：`persistEffectBeginDispatchV1`。不 inspect Host fence。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-begin-dispatch.ts`。get 复用 `getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-023`。不要冻 10-004 整页。
- **版本：** `1`。Host fence inspect / settle / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-047 dispatching settle persist（004-L）

`WO-ITEM-10-004-L` 已验收：`persistEffectSettleV1`。不 inspect Host receipt。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-settle.ts`。get 复用 `getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-024`。不要冻 10-004 整页。
- **版本：** `1`。Host receipt / reconcile-settled / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-048 reconciliation-required settle persist（004-M）

`WO-ITEM-10-004-M` 已验收：`persistEffectReconcileSettleV1`。不 inspect Host receipt。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-reconcile-settle.ts`。get 复用 `getEffectRecordV1`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-025`。不要冻 10-004 整页。
- **版本：** `1`。Host receipt / keep-reconciliation / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-049 keep-reconciliation persist（004-N）

`WO-ITEM-10-004-N` 已验收：`persistEffectKeepReconciliationV1`。

- **Surface：** `packages/sdk/src/agent/application/persist-effect-keep-reconciliation.ts`。get 复用 `getEffectRecordV1`。无 public export。

### CTR-ITEM-10-070 — Effect current-lineage internal inspection

`WO-ITEM-10-011`唯一拥有`createEffectCurrentLineagePortV1({store,runtimeOwner})`与internal module-core `EffectCurrentLineagePortV1.inspectCurrent`。method input exact=`{schemaVersion:1,originalPreparedEffectRef}`且original revision必须为1；owner内部按该id读取唯一accepted `effect-record` row并复用accepted codec/decoder，success closed投影`schemaVersion,originalPreparedEffectRef,currentEffectRef,state,sessionRef,operationRef,inputHash,policyReceiptRef?,fenceRef?,terminalReceiptRef?,storeRevision`。optional presence服从`EffectRecordV1`：`awaiting-approval | authorized | dispatching | succeeded | failed | reconciliation-required`必有Policy lineage，dispatching及后继另按state保留Fence/terminal；不暴露approval/grant/denial detail。无行=`EFFECT_NOT_FOUND`，invalid input/owner/envelope/record/presence/store=`EFFECT_INVALID`。Port不list/latest、不算successor revision、不mutation、不新增row/codec/index/public surface。Model/01只消费accepted Port；不得import Effect codec/decoder或直读raw Store。
- **稳定错误：** 恰为既有`HitlDomainResultV1`可表达且本inspect可真实返回的`EFFECT_INVALID | EFFECT_NOT_FOUND`。mutation专属`EFFECT_INVALID_TRANSITION | EFFECT_STALE_REVISION | EFFECT_REVISION_EXHAUSTED`不属于本Port；不存在于`HitlDomainErrorCodeV1`的`IDEMPOTENCY_CONFLICT`更不得声明或合成。
- **Mock / 消费方：** focused `FX-ITEM-10-044`；literal state rows与mandatory Policy lineage逐字服从accepted decoder。不要冻 10-004 整页。
- **版本：** `1`。settle / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-071 M3 prepared Effect source（10-009）

`WO-ITEM-10-009` 唯一拥有 `createM3PreparedEffectSourceV1`。factory 时刻捕获 `store.get`/`store.commit` 与 owner，并构造一次 011 port。`prepare` 委托 `persistPreparedEffectV1`；`inspect` 原样返回 `EffectCurrentLineageInspectionResultV1`。handle 七 own-keys `schemaVersion,kind,effectRef,state,inputHash,storeRevision,handleDigest`；`kind="m3-prepared-effect"`；`state="prepared"`。不签发 Grant/Fence/PolicyReceipt，不写 composition。

`handleDigest` 唯一算法：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = { schemaVersion: 1, kind: "m3-prepared-effect",
          effectRef: {kind,id,revision}, inputHash, storeRevision, idempotencyKey }
encoded = encodeCanonicalJsonValueV1({ schemaVersion: 1, value, limits })
encoded.status !== "valid" → {status:"error", code:"EFFECT_INVALID"}
handleDigest = sha256Digest( UTF8("prologue-m3-prepared-effect-v1\0") CONCAT encoded.bytes )
         branded `sha256:` + 64 lowercase hex
```

`effectRef`/`inputHash`/`storeRevision` 只取 persist ok value；`effectRef` 三键 copy。NUL 在 tag 后。独立 oracle 不得只用生产 helper。

- **Surface：** `packages/sdk/src/agent/adapters/m3-prepared-effect-source.ts#createM3PreparedEffectSourceV1`。types / `computeM3PreparedEffectHandleDigestV1` 可从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`prepare` `{schemaVersion,prepare,effectRef,idempotencyKey}` → `{status:"ok",handle}` 或 `{status:"error",code}`。`inspect` 原样 011 `{status:"ok",value}|{status:"error",code}`。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`EFFECT_STALE_REVISION`、`EFFECT_NOT_FOUND`。factory 非法 throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-10-045`；Memory AtomicStore + 真实 persist/011。后继 12-013 / 10-010 / 01-027。
- **版本：** `1`。改 handle 键、digest tag / preimage / branding / NUL、升 public/composition、authorize/dispatch 进入本切片为 breaking。design revision `2`。

### CTR-ITEM-10-072 M3 authorized Effect source（10-010）

`WO-ITEM-10-010` 唯一拥有 `createM3AuthorizedEffectSourceV1`。leftover-pin 12-013 allow handle 后引用 caller `policyReceiptRef` 并委托 `persistPreparedEffectAuthorizeByPolicyV1`。handleDigest 唯一算法见 WO §4（tag `prologue-m3-authorized-effect-v1\0`）。不 mint PolicyReceipt、不 begin-dispatch、不写 composition。

- **Surface：** `packages/sdk/src/agent/adapters/m3-authorized-effect-source.ts#createM3AuthorizedEffectSourceV1`。types/digest 从 `agent/core/index.ts` 具名导出；factory 不得上 barrel。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,store,runtimeOwner}`。`authorize` 四键 → ok handle 或 persist 错误码。handle 七 own-keys 见 WO §4。
- **稳定错误：** persist 六码。leftover-pin/extra → `EFFECT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-10-046`。后继 13-012 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、dispatch/receipt mint 进入本页为 breaking。

### CTR-ITEM-10-073 M2 dispatch-fence leftover-pin（10-012）

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory dispatch-fence Port。
- **输入 / 输出：** sandbox lease active 后 `fences.issue` 五键 → 七键 `status=active`。不再 `FENCE_UNAVAILABLE`。bindPrepared 失败仍 051 error recon。
- **稳定错误：** 不新增码。issue 非法仍 `FENCE_UNAVAILABLE`。禁止把 in-memory fence 写成 Host same-command assert。禁止发网。不解冻 10-003-A / 12-005 / 03-012。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。
- **版本：** `1`。把 fences 收回收 `closedUnavailablePort`、或解冻 10-003-A / 03-012 / 12-005 均为 breaking。

### CTR-ITEM-10-050 Effect recovery view（005-B）

`WO-ITEM-10-005-B` 已验收：`getEffectRecoveryViewV1`。

- **Surface：** `packages/sdk/src/agent/application/get-effect-recovery-view.ts`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-027`。不要冻 10-005 整页。
- **版本：** `1`。public facade / persist / 10-005 整页进入本切片为 breaking。

### CTR-ITEM-10-051 dispatching startup recovery persist（004-O）

`WO-ITEM-10-004-O` 已验收：`recoverPersistedEffectAtStartupV1`。只对 `dispatching` 调 004-I；其余 class 写 0。

- **Surface：** `packages/sdk/src/agent/application/recover-effect-startup.ts`。无 public export。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-028`。不要冻 10-004 整页。
- **版本：** `1`。keep / settle / Host receipt / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-052 Pending startup classifier（004-P）

`WO-ITEM-10-004-P` 已验收：`classifyPendingStartupV1` + `classifyPersistedPendingStartupV1`。`open`=`recoverable-wait`；terminal 三态=`local-replay`。不读 Clock。不 persist。

- **Surface：** `packages/sdk/src/agent/domain/pending-startup.ts` 与 `packages/sdk/src/agent/application/classify-pending-startup.ts`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-029`。不要冻 10-004 整页。
- **版本：** `1`。Clock expiry persist / pair / list / 10-004 整页进入本切片为 breaking。

### CTR-ITEM-10-053 Pending recovery view（005-C）

`WO-ITEM-10-005-C` 已验收：`getPendingRecoveryViewV1`。`open`=`recoverable-wait`；terminal=`local-replay`。不读 Clock。不 persist。

- **Surface：** `packages/sdk/src/agent/application/get-pending-recovery-view.ts`。无 public export。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-10-030`。不要冻 10-005 整页。
- **版本：** `1`。public facade / persist / pair / 10-005 整页进入本切片为 breaking。

### CTR-ITEM-10-054 identity / request fingerprint 公式（002-B）

`WO-ITEM-10-002-B` 冻结 kernel `computeEffectIdentityFingerprintV1` 与 `computeEffectRequestFingerprintV1`：按 10-002 §4.2 已写死 tag 计算 identity/request fingerprint。`inputHash` 只调 002-A。caller `permissionSnapshotHash` / request `identityFingerprint` 只验 `sha256:` 形并原样绑定。本切片仍不是 current binding。生产 verified consume 见 CTR-ITEM-10-061。不得把 009-C `publication` / `permissionSnapshotRef` / PolicyReceipt digest 当 identity fact。

- **Surface：** `packages/sdk/src/kernel/effect-identity.ts#computeEffectIdentityFingerprintV1` 与 `#computeEffectRequestFingerprintV1`。无 public export。
- **输入 / 输出：** identity 8 键 → 冻结 identity 值（含 `fingerprint`，不回显 raw owner / `canonicalInput`）；request 4/5 键 → 冻结 request 值（缺省 `expiresAt=null`）。
- **稳定错误：** `EFFECT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-031`。不要占用 `FX-ITEM-10-002`。不要改本切片函数体来接 revalidate。
- **版本：** `1`。改 tag / FRAME / OPTIONAL_UTF8 / 把本切片 caller hash 写成 current 为 breaking。

### CTR-ITEM-10-055 MockEffectLedger persist/get（006-A）

`WO-ITEM-10-006-A` 已验收 testing `bindMockEffectLedgerV1`。捕获 `store`，`persistPrepared` / `getPrepared` 必须调用 004-A。不 pair。不 list。

- **Surface：** `packages/sdk/src/testing/mock-effect-ledger.ts#bindMockEffectLedgerV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, store}` → `{ persistPrepared, getPrepared }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-032`。不得当 pair / 10-006 整页已通。
- **版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

### CTR-ITEM-10-056 MockHitlController 普通 Pending（006-B）

`WO-ITEM-10-006-B` 已验收 testing `bindMockHitlControllerV1`。捕获 `store`，open / get / ordinary respond 必须调用 004-C/D。不 pair。不 list。

- **Surface：** `packages/sdk/src/testing/mock-hitl-controller.ts#bindMockHitlControllerV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, store}` → `{ persistOpen, getOpen, respondOrdinary, getRecord }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-033`。不得当 pair / 10-006 整页已通。
- **版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

### CTR-ITEM-10-057 MockHitlKit 组合（006-C）

`WO-ITEM-10-006-C` 已验收 testing `bindMockHitlKitV1`。一次 bind 必须调用 006-A 与 006-B，方法引用二者输出，不重写 persist/respond。不 pair。不 list。

- **Surface：** `packages/sdk/src/testing/mock-hitl-kit.ts#bindMockHitlKitV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, store}` → `{ persistPrepared, getPrepared, persistOpen, getOpen, respondOrdinary, getRecord }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-034`。不得当 pair / 10-006 整页已通。
- **版本：** `1`。重写 persist/respond / 加 pair/list / 标 10-006 ready 为 breaking。

### CTR-ITEM-10-058 MockHitlTerminal 普通 cancel/expire（006-D）

`WO-ITEM-10-006-D` 已验收 testing `bindMockHitlTerminalV1`。捕获 `store`，open / cancel / expire 必须调用 004-C/E。不 pair。不 later。不 list。

- **Surface：** `packages/sdk/src/testing/mock-hitl-terminal.ts#bindMockHitlTerminalV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, store}` → `{ persistOpen, persistTerminal, getRecord }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-035`。不得当 pair / 10-006 整页已通。
- **版本：** `1`。加 pair/list / 标 10-006 ready 为 breaking。

### CTR-ITEM-10-059 PendingResponseReceipt 核心信封 domain（005-D）

`WO-ITEM-10-005-D` 冻结 `validatePendingResponseReceiptCoreV1`：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef }`。必须调用 `validateExactRef`。`responseRevision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`outcome` leftover 钉三字面 `accepted|rejected|deferred`。`fingerprint` / `respondedAt` extra。不解 persist / Clock / facade / digest。不发明 `PENDING_RECEIPT_INVALID`。不泄漏 `ADMIN_INPUT_INVALID`。

- **Surface：** `packages/sdk/src/agent/domain/pending-response-receipt.ts#validatePendingResponseReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ ref, pendingRef, responseRevision, outcome, operationRef }`。
- **稳定错误：** `PENDING_INVALID`。本切片不发 `PENDING_RECEIPT_INVALID` / `ADMIN_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-036`。005-C 回归。不要冻 10-005 整页。
- **版本：** `1`。facade / Clock / persist / leftover 钉 digest / leftover 钉 `respondedAt` / leftover 钉 `responseRevision === ref.revision` / 独立 `{ outcome }` / 标 10-005 ready 为 breaking。

## CTR-ITEM-10-060 PendingResponseReceipt respondedAt 信封 domain（005-TIME）

`WO-ITEM-10-005-TIME` 冻结 `validatePendingResponseReceiptTimedV1`：闭集 `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }`。必须抽出 005-D 五键。`respondedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`fingerprint` extra。不解 persist / Clock / facade / digest。不发明 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID`。005-D 合法五键对本刀非法。缺 `respondedAt` 不得退回 005-D。

- **Surface：** `packages/sdk/src/agent/domain/pending-response-receipt-timed.ts#validatePendingResponseReceiptTimedV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ ref, pendingRef, responseRevision, outcome, operationRef, respondedAt }`。前五键为 005-D frozen 成功值。`respondedAt` leftover identity。
- **稳定错误：** `PENDING_INVALID`。本切片不发 `PENDING_RECEIPT_INVALID` / `PENDING_TIME_INVALID` / `ADMIN_INPUT_INVALID`。005-D 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-10-037`。005-D 回归。不要冻 10-005 整页。
- **版本：** `1`。Date / facade / Clock / persist / leftover 钉 digest / 独立 `{ respondedAt }` / 整包喂 005-D / 缺 respondedAt 退回 005-D / 抽出 001 / 标 10-005 ready 为 breaking。

### CTR-ITEM-10-061 verified Effect identity binding（002）

`WO-ITEM-10-002` 冻结 application `bindVerifiedEffectIdentityV1`：捕获 12-009 `revalidate`，成功 HAND `hash` 只喂已验收 002-B。不发明第二 snapshot hash。不 import `policy/**`。不改 002-A/B 函数体。unattached/replace leftover 钉 `EFFECT_PERMISSION_SNAPSHOT_STALE`。不得把 10-003 标 `ready/ready`，不得把 12-005 整页标 ready。

- **Surface：** `packages/sdk/src/agent/application/effect-identity-binding.ts#bindVerifiedEffectIdentityV1`。无 public export。
- **输入 / 输出：** factory `{schemaVersion,revalidate}` → `{compute}`。`compute` 闭集 `schemaVersion,owner,sessionRef,operationRef,capability,implementationRef,canonicalInput,contextRef,permissionSnapshotRef,effectRef,effectClass`（可选 `expiresAt`）→ `{schemaVersion:1,identity,request}`。`contextRef.kind` leftover 钉 `agent-run`。`permissionSnapshotRef.kind` leftover 钉 `permission-snapshot` 且 `revision=1`。`revalidate` 实参 leftover 钉 `{schemaVersion:1,contextRef,ref}`。
- **稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法 `EFFECT_INVALID`、`EFFECT_PERMISSION_SNAPSHOT_STALE`、`EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE`。12 `SOURCE_STALE` / `NOT_FOUND` → `STALE`。caller `permissionSnapshotHash` / `publication` extra → `EFFECT_INVALID` 且 revalidate=0。
- **Mock / 消费方：** focused `FX-ITEM-10-038`。脚本 `revalidate`。002-A / 002-B 回归。不要冻 10-003 `ready/ready` / 12-005。不要占用 `FX-ITEM-10-002`。
- **版本：** `1`。自签 digest / 收 caller hash / import `policy/**` / 调 009-B / `002-C` 为 breaking。本条关闭的是 identity 消费。Grant 见 CTR-ITEM-10-062 / 063。

### CTR-ITEM-10-062 Grant response-channel proof（003）

`WO-ITEM-10-003` 冻结 Architecture §9「响应通道真实性」为 Grant 行闭集 digest+check。Owner=ITEM-10。权威=02-029 durable `authorization-grant` 行。无 `ExactRef<"response-channel">`。005-D/TIME receipt、Pending event、ITEM-25 callback 均 extra/非法。重启后从同行重算；004-H `authorized` 仍 `re-evaluate`（可验证 ≠ 可 consume）。

```ts
interface GrantResponseChannelProofV1 {
  readonly schemaVersion: 1;
  readonly proofVersion: "grant-response-channel-v1";
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly pendingIssuanceRef: ExactRef<"pending">; // revision 必须 1
  readonly respondedPendingRevision: number; // 1..2147483647，非 -0
  readonly digest: `sha256:${string}`;
}
```

`digest = sha256Digest(UTF8("prologue-grant-response-channel-v1\0") || FRAME(UTF8(ownerNamespaceDigest)) || FRAME(canonicalExactRefBytes(sessionRef,"session")) || FRAME(canonicalExactRefBytes(operationRef,"operation")) || FRAME(canonicalExactRefBytes(pendingIssuanceRef,"pending")) || FRAME(canonicalSafeIntegerDecimalBytes(respondedPendingRevision)) || FRAME(UTF8("allow")))`。caller `digest` extra 非法。Host INSERT/consume/lookup 必须重算，不信 JS。

- **Surface：** `packages/sdk/src/agent/domain/grant-response-channel.ts#computeGrantResponseChannelProofV1` 与 `checkGrantResponseChannelProofV1`。无 public export。
- **输入 / 输出：** compute 六键 → 冻结 `GrantResponseChannelProofV1`。check `{schemaVersion, proof, expected}` → ok 或 `GRANT_MISMATCH`。
- **稳定错误：** `GRANT_INPUT_INVALID`、`GRANT_MISMATCH`。
- **Mock / 消费方：** focused `FX-ITEM-10-039`。不要占用 `FX-ITEM-10-002` / `FX-ITEM-10-036`。不要冻 10-004 / 12-005。
- **版本：** `1`。改 tag / 发明 `response-channel` kind / 把 receipt 当证明 / 标 10-004 ready 为 breaking。

### CTR-ITEM-10-063 AuthorizationGrant mint（003）

`WO-ITEM-10-003` 已验收 Grant 行、issue/inspect/revoke（02-029 字面）、crate-internal `consume_authorization_grant_nonce`、lookup 复算通道证明。permission snapshot hash 只许 CTR-061。nonce 非 JS。accepted 拓扑 **47/15**。页首 `ready/done`。

- **Surface：** `AuthorizationGrantPort` + `createTauriAuthorizationGrantPort` + 三 command + `prologue-storage` `authorization_grants` + `consume_authorization_grant_nonce` + `lookup_authorization_grant(grant_id, revision)`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** issue 十三键 / inspect 两键 / revoke 三键 → 十八键 snapshot。consume 原子 nonce `0→1`。lookup 失败 `FILE_POLICY_DENIED`。
- **稳定错误：** `GRANT_INPUT_INVALID`、`GRANT_NOT_FOUND`、`GRANT_REVOKED`、`GRANT_MISMATCH`、`GRANT_EXPIRED`、`GRANT_NONCE_CONSUMED`、`GRANT_IDEMPOTENCY_CONFLICT`、`GRANT_STALE`、`GRANT_AUTHORITY_INVALID`、`GRANT_UNAVAILABLE`、`GRANT_PROTOCOL_INVALID` + existing `HOST_*`。
- **Mock / 消费方：** focused `FX-ITEM-10-039`。13-004 只消费 lookup。不要冻 10-004 / 12-005 / 03-012 / 13-004。
- **版本：** `1`。第四 command / JS consume / pair 表冒充 Grant / 改 47/15 为 breaking。

### CTR-ITEM-10-064 HITL pair persist + torn recover（004）

`WO-ITEM-10-004` 已验收 pair：`request-approval` / allow / deny / later / cancel / expire。AtomicStore 单行，故 **一次** `effect-record` commit 为 pair 权威；信封可选 `pair` 持 after-pending。`pending-record` 同 codec materialize，不是第二 ledger，不得走 `persistOpenPendingV1`（after 已非 prepared）。`grantRef` / `policyReceiptRef` / `denialReceiptRef` 只 citation。Grant nonce **不得**进本行。`later` 要求 durable `awaiting-approval`；004-C bootstrap 不是前置。无 `004-Q`。不得把 12-005 / 03-012 标 ready。

- **Surface：** `packages/sdk/src/agent/application/persist-hitl-pair.ts#persistHitlPairV1` 与 `recover-hitl-pair.ts#recoverHitlPairAtStartupV1`。无 public export。
- **输入 / 输出：** pair `{store,runtimeOwner,command,idempotencyKey}`（create 另 `pendingCreate`）→ `{effectRecord, effectRef, effectStoreRevision, pendingRecord, pendingRef, pendingStoreRevision, acceptedResponse?, terminal?}`。recover `{store,runtimeOwner,effectRef}` → `{effectRecord, effectRef, effectStoreRevision, pendingRecord?, pendingRef?, pendingStoreRevision?}`。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_NOT_OPEN`、`PENDING_KIND_MISMATCH`、`PENDING_RESPONSE_INVALID`、`PENDING_EFFECT_MISMATCH`、`PENDING_ALREADY_EXISTS`、`PENDING_STALE_REVISION`、`PENDING_REVISION_EXHAUSTED`、`EFFECT_INVALID`、`EFFECT_NOT_FOUND`、`EFFECT_INVALID_TRANSITION`、`EFFECT_STALE_REVISION`、`EFFECT_REVISION_EXHAUSTED`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-10-040`。Memory AtomicStore。禁止 Grant Port / 061。
- **版本：** `1`。第二 ledger / nonce 行 / Host 新 command / `004-Q` 为 breaking。

### CTR-ITEM-10-065 HITL adjust persist（004）

`WO-ITEM-10-004` 已验收 adjust：10-001 `adjustment-intent` 不可单独 commit；本条调 standalone `commit-adjusted-prepared(inputHash)`，relation 复验后一次 Effect CAS + pending materialize。`inputHash` leftover 钉 `sha256:`+64 小写 hex，由 10-003 经 CTR-061 计算后传入；本条 **不**调 061/002。根上 `identityFingerprint` / `requestFingerprint` / `permissionSnapshotHash` extra 非法。after 保留 session/operation/capability/implementationRef/permissionSnapshotRef/expiresAt，清旧 authority。intent 不落盘。

- **Surface：** `packages/sdk/src/agent/application/persist-hitl-adjust.ts#persistHitlAdjustV1`。无 public export。
- **输入 / 输出：** `{store,runtimeOwner,command,inputHash,idempotencyKey}` → `{effectRecord, effectRef, effectStoreRevision, pendingRecord, pendingRef, pendingStoreRevision, acceptedResponse}`，`effectRecord.state=prepared`，`pendingRecord.state=resolved`。
- **稳定错误：** 同 CTR-ITEM-10-064。
- **Mock / 消费方：** 同一 `FX-ITEM-10-040`。不要冻 10-003。
- **版本：** `1`。本页计算 identity / 持久化 intent 为 breaking。

### CTR-ITEM-10-066 Effect/Pending session-index list（004）

`WO-ITEM-10-004` 已验收 004-B/F 索引 kind 的 owner 窗口 list。caller 不得交 `queryFingerprint`。不 session/states 过滤。不编解码 cursor。limit leftover 钉整数 `1..200` 非 `-0`。空页合法。

- **Surface：** `packages/sdk/src/agent/application/list-effect-session-index.ts#listEffectSessionIndexV1` 与 `list-pending-session-index.ts#listPendingSessionIndexV1`。无 public export。
- **输入 / 输出：** `{store,runtimeOwner,limit,cursor?}` → `{items, nextCursor?}`。每项 `{effectId|pendingId, sessionRef, operationRef, storeRevision}`。
- **稳定错误：** `EFFECT_INVALID`、`EFFECT_CURSOR_INVALID`、`PENDING_INVALID`、`PENDING_CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-041` + 004-B / 004-F 回归。
- **版本：** `1`。caller `queryFingerprint` / session 过滤 / 编解码 cursor 为 breaking。

### CTR-ITEM-10-067 PendingResponseReceipt persist（005 leftover）

`WO-ITEM-10-005` leftover 剩余唯一产品已交付：Application `persistPendingResponseReceiptV1` + `getPendingResponseReceiptV1`。必须调用 shipped `validatePendingResponseReceiptTimedV1`。Clock / public facade / fingerprint digest out of scope。禁止 `005-E`。

- **Surface：** `packages/sdk/src/agent/application/persist-pending-response-receipt.ts#persistPendingResponseReceiptV1`。无 public export。
- **输入 / 输出：** persist closed `{ store, owner, receipt, idempotencyKey }` → `{ receipt, receiptRef, storeRevision }`。get closed `{ store, owner, receiptRef }` → 同行。
- **稳定错误：** `PENDING_INVALID`、`PENDING_NOT_FOUND`、`PENDING_ALREADY_EXISTS`、`IDEMPOTENCY_CONFLICT`、`PENDING_STALE_REVISION`。`origin` / `path` / `fetch` / `fingerprint` extra 非法。
- **Mock / 消费方：** focused `FX-ITEM-10-042`。005-D / TIME 回归。不得占用 `FX-ITEM-10-002` / `003` / `039`。
- **版本：** `1`。public facade / Clock / digest / `005-E` 进入本切片为 breaking。

### CTR-ITEM-10-068 HITL pair mock bind（006 leftover）

`WO-ITEM-10-006` leftover 剩余唯一产品已交付：testing `bindMockHitlPairV1`。必须调用 shipped `persistHitlPairV1` 与 session-index list。Grant / public TestKit out of scope。禁止 `006-E`。

- **Surface：** `packages/sdk/src/testing/mock-hitl-pair.ts#bindMockHitlPairV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion:1, store }` → `{ persistPair, listEffects, listPendings }`。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-10-043`。006-C 回归。不得占用 `FX-ITEM-10-002` / `003` / `039`。
- **版本：** `1`。public TestKit / Grant / `006-E` 进入本切片为 breaking。

### CTR-ITEM-10-026 Host-private dispatch fence（003-A，candidate）

`WO-ITEM-10-003-A` 写出 12-008 同构的 Host-private fence 目标：issue / inspect / revoke + private `assert_active`。第一刀只绑定 10-001 已有的 `effectRef` / `effectRevision` / `inputHash`。不 mint 进 Domain reducer。不发明 permission-snapshot digest。不把 AtomicStore 当权威。**本条未冻结，不可实现。** 页首保持 `incomplete/blocked`。详见 [`WO-ITEM-10-003-A`](./work-orders/WO-ITEM-10-003-A.md)。

## CTR-ITEM-10-001 Public commands and identity

```ts
type PendingState = "open" | "resolved" | "cancelled" | "expired";
type PendingKind = "text" | "single_choice" | "confirmation" | "effect_approval";

interface RespondPendingCommand {
  pendingRef: ExactRef<"pending">;
  expectedRevision: number;
  idempotencyKey: string;
  response:
    | { kind: "text"; text: string }
    | { kind: "single_choice"; optionId: string }
    | { kind: "confirmation"; confirmed: boolean }
    | { kind: "allow" }
    | { kind: "adjust"; canonicalInput: CanonicalValue }
    | { kind: "deny"; reasonCode?: string }
    | { kind: "later" };
}
interface HitlFacade {
  respondPending(input: RespondPendingCommand): Promise<PendingResponseReceipt>;
  getPending(ref: ExactRef<"pending">): Promise<PendingSnapshot>;
  getEffect(ref: ExactRef<"effect">): Promise<EffectSnapshot>;
  reconcileEffect(input: ReconcileEffectCommand): Promise<EffectReceipt | EffectSnapshot>;
}

interface PendingSnapshot {
  ref: ExactRef<"pending">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  effectRef?: ExactRef<"effect">;
  state: PendingState;
  kind: PendingKind;
  optionIds?: readonly string[];
  safePromptSummary: string;
  expiresAt: string;
  revision: number;
}
interface PendingResponseReceipt {
  ref: ExactRef<"pending-response-receipt">;
  pendingRef: ExactRef<"pending">;
  responseRevision: number;
  outcome: "accepted" | "rejected" | "deferred";
  decision?: "allow" | "adjust" | "deny" | "later";
  effectRef?: ExactRef<"effect">;
  operationRef: ExactRef<"operation">;
  respondedAt: string;
  fingerprint: string;
  grantRef?: ExactRef<"authorization-grant">;
  denialRef?: ExactRef<"denial-receipt">;
  adjustedEffectRef?: ExactRef<"effect">;
}
interface ReconcileEffectCommand {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  proof:
    | { kind: "host-receipt"; receiptRef: ExactRef<"host-execution-receipt"> }
    | { kind: "known-no-effect"; evidenceRef: ExactRef<"reconciliation-evidence"> };
  idempotencyKey: string;
}
```

Command 不得包含 app/owner/principal。响应 union 必须与已冻结 `Pending.kind` 匹配；`allow/adjust/deny/later` 只对 `effect_approval` 有效。文本、option、adjustment 持久化前经过 size/schema/sensitivity 校验；public snapshot/event 不回显正文。

## CTR-ITEM-10-002 Pending output

`respondPending` 返回 immutable `PendingResponseReceipt`；pendingRef、responseRevision、outcome、operationRef、respondedAt 与 fingerprint。仅 open/current revision 可响应。Operation cancel 使 Pending=`cancelled`；clock expiry 使 Pending=`expired`；二者均不可再响应且 executor=0。

同 idempotencyKey + canonical command返回原receipt；同key异input=`IDEMPOTENCY_CONFLICT`。

## CTR-ITEM-10-003 Effect approval via Pending

- allow：产生 one-shot `AuthorizationGrant`。
- adjust：创建新 Effect revision，旧fingerprint/grant全部失效并回`prepared`。
- deny：Effect=`denied` + `DenialReceipt`。
- later：Pending 保持 `open` 的新 revision，不产生 grant、不延长 Effect input expiry；Consumer 需按新 revision 响应。
- approval expiry：Pending=`expired`、Effect=`denied(reason=approval-expired)`；**不得自动 reprepare**。

Grant绑定 Runtime-derived owner、session、operation、Effect ref/revision、canonical Effect class、capability、exact implementation ref、input hash、permission snapshot hash、expiry、single-use nonce与response-channel proof。

permission snapshot hash 现只许来自 CTR-ITEM-10-061 `compute`（12-009 `revalidate` HAND `hash`）。response-channel proof owner/type 已由 CTR-ITEM-10-062 冻在 Grant 行上：闭集 digest+check，Host 从 durable 行重算；**不是** `ExactRef<"response-channel">`，**不是** 005-D/TIME `PendingResponseReceipt`，**不是** Pending event，**不是** ITEM-25 App callback。Grant mint / issue/inspect/revoke / crate-internal nonce consume 见 CTR-ITEM-10-063（02-029 IDs；accepted 拓扑 **47/15**）。`WO-ITEM-10-003` 现 `ready/done`。不得新建 `003-D`，不得把 003-A / 12-005 / 03-012 / 13-004 整页标 ready。不得用 003-A-E/12-008 空表或 JS Map/AtomicStore 冒充跨重启 nonce。13-004 `lookup_authorization_grant` 失败仍 `FILE_POLICY_DENIED`。

## CTR-ITEM-10-004 EffectPipeline

```ts
type EffectClass = "safe_read" | "mutating_local" | "mutating_external" |
  "user_visible_effect" | "unknown";
type EffectImplementationKind = "tool" | "mcp-tool" | "hook" |
  "artifact-driver" | "data-source-driver" | "command" | "script";
type EffectState = "prepared" | "awaiting-approval" | "authorized" |
  "dispatching" | "succeeded" | "failed" | "denied" | "cancelled" |
  "reconciliation-required";

interface PrepareEffectInput {
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  capability: CapabilityDescriptor;
  implementationRef: ExactRef<EffectImplementationKind>;
  effectClass: EffectClass;
  canonicalInput: CanonicalValue;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  idempotencyKey: string;
  expiresAt?: string;
}
interface EffectPipeline {
  prepare(input: PrepareEffectInput): Promise<PreparedEffect>;
  authorize(input: AuthorizeEffectInput): Promise<AuthorizationOutcome>;
  beginDispatch(input: BeginDispatchInput): Promise<DispatchFence>;
  commitReceipt(input: CommitEffectReceiptInput): Promise<EffectReceipt>;
  markFailed(input: MarkEffectFailedInput): Promise<EffectReceipt>;
  requireReconciliation(input: ReconcileInput): Promise<EffectSnapshot>;
}

interface PreparedEffect {
  effect: EffectSnapshot & { state: "prepared" };
  policyRequestFingerprint: string;
}
interface AuthorizeEffectInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  policyReceiptRef: ExactRef<"policy-receipt">;
  idempotencyKey: string;
}
type AuthorizationOutcome =
  | { kind: "authorized"; effect: EffectSnapshot & { state: "authorized" }; grantRef?: ExactRef<"authorization-grant"> }
  | { kind: "awaiting-approval"; effect: EffectSnapshot & { state: "awaiting-approval" }; pendingRef: ExactRef<"pending"> }
  | { kind: "denied"; effect: EffectSnapshot & { state: "denied" }; denialRef: ExactRef<"denial-receipt"> };
interface BeginDispatchInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  policyReceiptRef: ExactRef<"policy-receipt">;
  authorizationGrantRef?: ExactRef<"authorization-grant">;
  executorRef: ExactRef<"effect-executor">;
  canonicalInputHash: string;
  idempotencyKey: string;
}
interface DispatchFence {
  ref: ExactRef<"dispatch-fence">;
  effectRef: ExactRef<"effect">;
  effectRevision: number;
  executorRef: ExactRef<"effect-executor">;
  grantNonceConsumed: boolean;
  fencedAt: string;
}
interface CommitEffectReceiptInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  executorReceiptRef: ExactRef<"executor-receipt">;
  outcome: "succeeded" | "failed";
  safeOutputRefs: readonly ExactRef<"result-resource">[];
}
interface MarkEffectFailedInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef?: ExactRef<"dispatch-fence">;
  errorCode: string;
  dispatchProvenAbsent: boolean;
}
interface ReconcileInput {
  effectRef: ExactRef<"effect">;
  expectedRevision: number;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  reasonCode: string;
}
interface EffectSnapshot {
  ref: ExactRef<"effect">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  capability: CapabilityDescriptor;
  implementationRef: ExactRef<EffectImplementationKind>;
  effectClass: EffectClass;
  state: EffectState;
  inputHash: string;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  policyReceiptRef?: ExactRef<"policy-receipt">;
  approvalPendingRef?: ExactRef<"pending">;
  grantRef?: ExactRef<"authorization-grant">;
  fenceRef?: ExactRef<"dispatch-fence">;
  terminalReceiptRef?: ExactRef<"effect-receipt">;
  revision: number;
}
interface EffectReceipt {
  ref: ExactRef<"effect-receipt">;
  effectRef: ExactRef<"effect">;
  outcome: "succeeded" | "failed" | "denied";
  executorReceiptRef?: ExactRef<"executor-receipt">;
  safeOutputRefs: readonly ExactRef<"result-resource">[];
  committedAt: string;
}
```

调用顺序固定。`beginDispatch` 输入必须含 matching grant（若Policy ask）、current PolicyReceipt、Effect expected revision、executor identity；它原子消费nonce并持久化fence。成功前executor调用为0。

## CTR-ITEM-10-005 State and recovery

```text
prepared → denied | awaiting-approval | authorized | cancelled
awaiting-approval → authorized | prepared(adjust/new revision) | denied(expiry/deny) | cancelled
authorized → dispatching | cancelled(before fence; grant invalidated)
dispatching → succeeded | failed | reconciliation-required
reconciliation-required → succeeded | failed | reconciliation-required
```

`dispatching` 不允许 cancelled/authorized/retry。Host可按同Effect/idempotency identity证明receipt时才从reconcile terminalize；unknown保持reconcile。Terminal snapshot只local replay。

## CTR-ITEM-10-006 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `PENDING_NOT_FOUND` | validation | false | none |
| `PENDING_RESPONSE_INVALID` | validation | false | none |
| `PENDING_KIND_MISMATCH` | validation | false | none |
| `PENDING_STALE_REVISION` | conflict | true | resume |
| `PENDING_ALREADY_RESOLVED` | conflict | false | resume |
| `PENDING_CANCELLED` | conflict | false | none |
| `PENDING_EXPIRED` | policy | false | none |
| `EFFECT_CLASS_INVALID` | validation | false | none |
| `EFFECT_POLICY_DENIED` | policy | false | none |
| `EFFECT_APPROVAL_REQUIRED` | policy | false | resume |
| `EFFECT_GRANT_EXPIRED` | policy | false | none |
| `EFFECT_GRANT_CONSUMED` | conflict | false | reconcile |
| `EFFECT_INPUT_CHANGED` | conflict | true | resume |
| `EFFECT_DISPATCH_UNKNOWN` | reconciliation | false | reconcile |
| `EFFECT_RECONCILIATION_PROOF_INVALID` | reconciliation | false | reconcile |
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |

safeContext只允许 refs/revision/state/reason/size；canonical input、secret、path、raw observation禁止。

## CTR-ITEM-10-007 Events

公开 payload types 为 `pending.opened/resolved/cancelled/expired` 和 `effect.prepared/authorized/dispatching/terminal/reconciliation-required`；Pending event 必带非敏感 `kind`，不带响应正文。全部经 ITEM-04 journal/outbox 分配 sequence/cursor；本 Item 不得有第二 emitter sequence。正文只进授权的 ResultResource。

## CTR-ITEM-10-008 Mock

MockPendingController/MockEffectLedger 运行生产 reducers、CAS、fingerprint、virtual clock 和 crash fixtures。Mock executor 只能返回脚本化 `not-dispatched | durable-receipt | unknown`，不能证明真实 Host 安全。

## CTR-ITEM-10-009 Consumer

Consumer订阅安全snapshot/event并调用public methods；不能构造Grant/Fence/PolicyReceipt、改Effect state或直接调用executor。ITEM-14等internal consumer只使用`EffectPipeline`，不写ledger repository。

## CTR-ITEM-10-010 Versioning

新增 Pending kind/response、Effect state/class、fingerprint 字段、expiry/adjust/unknown 恢复变化均 breaking。新增可选安全摘要字段可兼容。任何 grant scope 放宽必须 security breaking review；canonical Effect class 不允许 domain alias。Legacy `pending-input/decision-gate` 只许由一次性 migration adapter 读取并映射到 `Pending`，禁止新写或双写。
