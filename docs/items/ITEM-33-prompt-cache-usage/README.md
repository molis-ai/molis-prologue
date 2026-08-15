# ITEM-33 Prompt Cache / Usage 归一

## 1. 状态

| Field | Value |
|---|---|
| Requirement | `M-11` |
| Priority | P1 |
| Item status | `incomplete / blocked` |
| Work Orders | 8；全部 `incomplete / blocked` |

本 Item 已冻结最终target design，但未授权写product/test output。当前仓库没有ITEM33 conditional source/test/fixture；这与blocked状态一致。

## 2. 入口与唯一事实源

1. [plan.md](./plan.md)：范围、无环执行图、owner allocation、fixture与gate。
2. [contract.md](./contract.md)：closed staged resolver、唯一Model Effect、owner proof、durable recovery、codec grammar。
3. [behavior.md](./behavior.md)：`BEH-ITEM-33-001..044`。
4. 只领取一份`work-orders/WO-ITEM-33-*.md`；未同时`设计状态=ready`、`执行状态=ready`不得实现。

## 3. Work Order 顺序与状态

| Order | Work Order | Deliverable | Design | Execution | Blocking truth |
|---:|---|---|---|---|---|
| 1 | [WO-ITEM-33-001](./work-orders/WO-ITEM-33-001.md) | foundation vocabulary、validators、7 codecs | `incomplete` | `blocked` | final design review/write authority；conditional outputs absent |
| 2 | [WO-ITEM-33-002](./work-orders/WO-ITEM-33-002.md) | closed staged resolver + decision proof | `incomplete` | `blocked` | WO001；owner projection names/current seams未回签 |
| 3 | [WO-ITEM-33-003](./work-orders/WO-ITEM-33-003.md) | durable-binding projection → usage reducer | `incomplete` | `blocked` | WO001；ITEM03/04 durable projection contract未回签 |
| 4 | [WO-ITEM-33-004](./work-orders/WO-ITEM-33-004.md) | exact-predecessor-gated invalidation classifier | `incomplete` | `blocked` | WO001；ITEM03/04 predecessor verifier contract未回签 |
| 5 | [WO-ITEM-33-005](./work-orders/WO-ITEM-33-005.md) | Provider integration conformance | `incomplete` | `blocked` | WO001～004；ITEM03 provider owner sources/tests未done |
| 6 | [WO-ITEM-33-006](./work-orders/WO-ITEM-33-006.md) | application/fence/restart/append-bind conformance | `incomplete` | `blocked` | WO001～005；owner slots01～08、WO013、settle未done |
| 7 | [WO-ITEM-33-007](./work-orders/WO-ITEM-33-007.md) | 44-BEH + architecture/privacy conformance | `incomplete` | `blocked` | WO001～006未done |
| 8 | [WO-ITEM-33-008](./work-orders/WO-ITEM-33-008.md) | public/API/tarball/clean-consumer conformance | `incomplete` | `blocked` | WO007；ITEM03/01 public owner outputs未done |

WO001完成后，WO002～004可并行；它们不等待ITEM03 WO013、future M-11 UsageReceipt additive或ITEM04 terminal settle。WO005～008按plan的integration顺序串行。

## 4. Current external owners

- ITEM06 WO006已done；current names为`AttachmentReceipt`、`AttachmentUseLease`、`resolveUseLease`。Lease只在final resolution后、dispatch fence紧前取得，不持久化、不用于restart usage recovery。
- ITEM10/03须把Model call表示为现有唯一Model Effect；Approval与`Pending(kind="effect_approval")`仍复用同一Effect pipeline。
- ITEM12须先给same-Effect base egress/risk proof，再给cache-control proof。
- ITEM03/04须提供durable Attempt-dispatch/observation binding verifier；restart usage以此为准。
- ITEM03 WO013 P0 base append与future M-11 additive分离；后者只阻塞WO006/008。

实际owner WO编号必须由owner按当前最大canonical编号之后顺序分配。本文的`OWN-M11-01..09`只是collision-free拓扑slot，不是假装已存在的WO。

## 5. 开工门

每份WO开工前必须：

1. 页首Design/Execution都由owner改为`ready`，且所有`depends_on`已done。
2. 复读current owner source/export/test；用实际名字替换target projection占位。
3. 冻结该WO exact case/mutant ID set、BEH map与literal argv。
4. Blocked时conditional outputs必须absent；ready后只能写该WO allowlist。

禁止写product代码来“探路”，禁止source SHA/snapshot/evidence/artifact/model绑定，禁止恢复旧trace/evidence治理。

## 6. Definition of Done

- closed staged resolver在每个unavailable/awaiting/denied stage证明later calls=0。
- Applied与non-applied owner proofs均过current dispatch fence；base egress/risk最先且Effect/Approval/Pending唯一。
- Live lease只pre-dispatch；restart走durable Attempt bindings；八个crash cuts通过。
- 7 codecs的literal prefix/full tuple/FRAME/optional/number/array/order/self-field vectors与mutants通过。
- 44 behaviors、all exact fixture/mutant IDs、conditional output gate、owner focused tests、strict TS/Vitest/architecture/API/tarball/clean-consumer全绿。
- Actual diff只在当前WO allowlist；无owner越权、public leak或额外治理产物。
