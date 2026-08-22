# WO-ITEM-10-002 Effect identity / request fingerprint readiness

> 本Work Order已完成current-byte readiness调查并冻结候选边界，但 `BLOCK-10-002-02` 尚未accepted；本页不构成整页开发授权。独立切片 [`WO-ITEM-10-002-A`](./WO-ITEM-10-002-A.md) 已验收：只算 §4.2 `inputHash`。独立切片 [`WO-ITEM-10-002-B`](./WO-ITEM-10-002-B.md) 只关 identity/request **公式**半边：caller `permissionSnapshotHash` 仅 `sha256:` 原样绑定。**本刀不关 `BLOCK-10-002-02`。** **不得把本页标 ready。**

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-002` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 直接前置 | `WO-ITEM-10-001 ready/done/accepted`；ITEM-02 SHA/OwnerScope/ExactRef type owner、ITEM-05 WO-002-A canonical bytes owner、ITEM-06 exact-ref canonical bytes、ITEM-12 capability/effect-class vocabulary均accepted |
| 精确blocker | `BLOCK-10-002-01`已关闭；`BLOCK-10-002-02` permission-snapshot hash truth缺失 |
| 迁移分类 | `借鉴`；vendor copy=`0` |

## 当前结论

**整页不可开始开发。** `WO-ITEM-10-002-A` 已关 `inputHash` 公式。`WO-ITEM-10-002-B` 已冻 identity/request **公式**（caller `permissionSnapshotHash` 只做 `sha256:` 原样绑定，类似 13-004-B fingerprint）。二者都**不**关闭 `BLOCK-10-002-02`：仍缺 ITEM-12 current-binding revalidate / verified `{ref,hash}` handoff。ITEM-10 不得声称 002-B 绑的 hash 是 current binding，不得自签 permission digest，不得把 009-C `publication` / 009-D candidate row / `permissionSnapshotRef` / PolicyReceipt digest 当 identity fact。不要再切公式孪生。`WO-ITEM-12-009-D` 已交付 candidate persist/get，不解本 blocker。[`WO-ITEM-12-009-HAND`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-HAND.md) 只冻 verified 四键值形状；[`WO-ITEM-12-009-VIEW`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009-VIEW.md) 只冻五键自洽。二者都**不**关闭本 blocker，ITEM-10 不得把它们当 current identity。

## 1. 功能与目标

本切片最终要交付一个internal pure value object，让WO-003、ITEM-14/15/21/23/28对“要执行的是不是同一个Effect”使用同一个byte-stable答案：

1. 对canonical input计算domain-separated SHA-256。
2. 对Architecture七个identity facts计算Effect identity fingerprint。
3. 把exact Effect ref/revision、effect class与expiry额外绑定到request fingerprint，供Policy/approval/grant一次性复验。

明确不做：Effect/Pending record或public CTR变更、I/O、Clock、CAS/repository、Host/Policy求值、PolicyReceipt/Grant/Fence/Receipt authority、ref mint、Effect transition、public/package/Mock export。

## 2. 必要背景与系统边界

Adeptify只可借鉴行为：

- `adeptify-next/client-core/ts/ai/execution-store/capability-invocation-fingerprint.ts`的property-order independent fingerprint和`capability-invocation-record.ts`的fingerprint drift guard；
- `tests/ai/pending-capability-invocation-journal.test.ts`的exact invocation fingerprint变化进`reconciliation_required`、side effect前只刷新一个exact fingerprint；
- `ai/task-command/decision-gate/hash.ts`、`validation.ts`与`tests/ai/decision-gate-controller.test.ts`的input/target/scope/risk/version/expiry binding、adjust后重算和caller tamper拒绝。

不复制Adeptify的recursive key sort、`Object.entries().filter(undefined)`、`localeCompare`、`stableJson`或WebCrypto；它们不是accepted ITEM-05 JCS，不descriptor-safe，也缺Prologue owner/session/operation/capability/exact implementation/permission hash/ExactRef bytes/domain tag。

| Accepted source | 本切片只消费 |
|---|---|
| `packages/sdk/src/kernel/sha256.ts#sha256Digest` | 唯一同步browser-safe SHA-256；不复制实现 |
| `packages/sdk/src/kernel/identity.ts` | `OwnerScope`、`ExactRef<K>`、`deriveOwnerNamespaceDigest` |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`、`canonicalExactRefBytes` |
| `packages/sdk/src/kernel/contract-schema.ts` | 当前只有`CanonicalJson` type owner；没有callable bytes function，因此blocked |
| ITEM-12 accepted domain source | capability/effect-class exact vocabulary和Policy facts；当前没有permission-snapshot hash owner，因此blocked |
| `agent/domain/{pending,effect}.ts` | WO-001 accepted signatures/adjustment intent/`commit-adjusted-prepared(inputHash)` consumer relation；只读，不反向改record/reducer |

## 3. 架构位置与调用链

```text
future application / consumer
→ 获得Runtime-derived owner + exact refs + owner-issued permissionSnapshotHash
→ accepted capability/effect-class facts + accepted CanonicalJson bytes
→ kernel/effect-identity.ts pure hash/value object（本WO候选）
→ WO-003 prepare/adjust relation recheck + one atomic commit
→ Policy/approval → fence → executor → receipt/reconcile（后置）
```

Domain/kernel边界只产生detached value，不证明owner authentication、permission authority、commit或executor at-most-once。

## 4. 技术逻辑

### 4.1 Identity 与 request分层

- `EffectIdentityV1` exact绑定`owner + session + operation + capability + exact implementation ref + canonical input hash + permission snapshot hash`。Owner以accepted namespace digest进入preimage；refs以accepted canonical bytes进入。
- `effectRef`/revision、`effectClass`和`expiresAt`不属于identity，它们与identity fingerprint一起进`requestFingerprint`。State、idempotency key、PolicyReceipt、Grant、Fence、terminal receipt均排除。
- Optional expiry absent/present必须用discriminant编码，不使用empty-string/null猜测。Present值复用WO-001 canonical UTC规则。

### 4.2 Candidate preimages

`FRAME(x)=uint32-big-endian byteLength || x`，字段顺序不可交换：

```text
inputHash = SHA256("prologue-effect-canonical-input-v1\0"
  || FRAME(JCS_BYTES(canonicalInput)))

identityFingerprint = SHA256("prologue-effect-identity-v1\0"
  || FRAME(ownerNamespaceDigest)
  || FRAME(CANONICAL_REF(sessionRef))
  || FRAME(CANONICAL_REF(operationRef))
  || FRAME(JCS_BYTES(canonicalCapability))
  || FRAME(CANONICAL_REF(implementationRef))
  || FRAME(inputHash)
  || FRAME(permissionSnapshotHash))

requestFingerprint = SHA256("prologue-effect-request-v1\0"
  || FRAME(identityFingerprint)
  || FRAME(CANONICAL_REF(effectRef))
  || FRAME(effectClass)
  || OPTIONAL_UTF8(expiresAt))
```

SHA/JCS/ref bytes必须分别调用accepted唯一owner。本WO不提前伪造exact JCS bytes/vector。

### 4.3 Adjust和旧grant失效

WO-003必须先对WO-001 `adjustment-intent` 的detached canonical input重算input/identity，再用next Effect exact revision重算request fingerprint；新`inputHash`只能通过`commit-adjusted-prepared`与adjustment intent做relation recheck后一次atomic commit。若新旧input canonical-equivalent，input/identity fingerprint可相同，但next Effect revision必须使request fingerprint变化，因此旧grant仍失效且必须重新Policy/approval。

## 5. Contract

- **Input：** closed schema-1 unknown object，identity含Runtime-derived owner、exact session/operation/implementation refs、canonical capability/input和owner-issued permission snapshot hash；request另含exact Effect ref、effect class、optional expiry。
- **Output：** fresh recursively frozen `EffectIdentityV1`或`EffectRequestFingerprintV1`；不输出canonical input/raw owner。
- **Error：** 只能是closed safe invalid result，不throw；dependency cause、input/body/path/owner不回显。Exact names/precedence等待两个blocker解锁后冻结。
- **Mock：** future Mock和production调用同一value functions；不按caseId返回hash，不声称Host/permission安全。
- **Consumer：** WO-003直接消费；ITEM-14/15/21/23/28通过EffectPipeline间接消费，不deep import或自算fingerprint。
- **Version：** domain tags/schema `1`；identity field membership/order、JCS语义、permission hash语义、ref bytes、expiry/revision分层变化都需Contract review。

## 6. 行为与边界

- Plain closed descriptor preflight；拒给getter/accessor/symbol/inherited/class/null-prototype/sparse/cycle/throwing/revoked Proxy，getter读取0次。Canonical input候选cap为depth `64`、nodes `100000`、canonical bytes `1048576`；无NUL/unpaired surrogate，number finite/non-`-0`/safe range。
- Invalid/oversize/dependency throw时零partial output，无Clock/random/env/path/I/O/callback。Output detached/deep-frozen，caller mutation不改已返回hash/value。
- Kill/restart只丢失pure candidate，不留durable fact；同input重算byte-identical。并发caller不在本模块产生winner，CAS属于WO-003/004。
- Log/event/error只可使用bounded digest/ref/type/size/reason；canonical input、owner、raw path/target、secret与dependency cause均禁止进入output。Digest/ref shape不能替代permission/Host authority。

## 7. 验收

### `BLOCK-10-002-01` — callable JCS bytes owner（已关闭）

ITEM-05 WO-002-A已在kernel-safe path交付同步、descriptor-safe、bounded `encodeCanonicalJsonValueV1`，明确path/signature/version/error/bounds并`done/accepted`。ITEM-10只能direct-import该owner；`canonicalValueFrame`仍是Function source-private equality owner，不是可消费JCS seam。

### `BLOCK-10-002-02` — permission snapshot hash truth

对应语义owner必须冻结immutable permission snapshot digest的value/source/version、exact ref↔hash relation和consumer handoff，并`done/accepted`。`WO-ITEM-12-009-B` 只关 hash 公式。`WO-ITEM-12-009-C` 只关 persist-intent + exact-ref get，输出 candidate，不是 current，也不是 verified `{ref,hash}`。`WO-ITEM-10-002-B` 只关 identity/request **公式**，caller hash 原样绑定，**不**关闭本 blocker。ITEM-10 不得把 009-C `publication` 当 identity fact。当前仍缺 current-binding revalidate。`permissionSnapshotRef` 本身不是hash，PolicyReceipt digest也不是snapshot hash。

公式半边的 production owner 已由 002-A / 002-B 写到：

```text
packages/sdk/src/kernel/effect-identity.ts
```

`FX-ITEM-10-002` 仍不冻结（整页 verified matrix）。002-B 使用新 ID `FX-ITEM-10-031`。整页不得改为`ready/ready`。

2026-08-19 leftover：公式半边已分给 002-A / 002-B。剩余只是 verified handoff。不要再切航海词孪生。

本轮docs-only validation：

```json
["node","scripts/check-docs.mjs"]
```

```json
["git","diff","--check","--","docs/items/ITEM-10-hitl-effect-reconcile/README.md","docs/items/ITEM-10-hitl-effect-reconcile/plan.md","docs/items/ITEM-10-hitl-effect-reconcile/contract.md","docs/items/ITEM-10-hitl-effect-reconcile/behavior.md","docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md","docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002-B.md"]
```

## 8. 失败与恢复

- 本整页仍不得写产品/test/fixture。公式半边只由 [`002-B`](./WO-ITEM-10-002-B.md) 按自己的 allowlist 实现。不允许本整页追加local recursive sort、WebCrypto、ref-as-hash、caller-supplied owner override或permission digest mint作为compat layer。
- 若upstream seam与候选preimage无法对齐，停止并做Contract review，不修改accepted owner或CTR-ITEM-10-001～010迎合实现。
- 回滚只涉及本次五份ITEM-10文档patch；不清理、覆盖或还原shared dirty worktree的其他改动。

## 9. 开工顺序

1. 主Session确认两个blocker的exact accepted source/export/signature/status。
2. 设计writer把候选surface/error/test/fixture allowlist收敛为唯一implementation-ready Contract，并保持future product owner只有`kernel/effect-identity.ts`。
3. 只有本页与Item README同时为`ready/ready`时，writer才可修改已登记的exact source/test/fixture。
4. 验收后由主Session串行更新shared status/roadmap；本designer不修改roadmap。
