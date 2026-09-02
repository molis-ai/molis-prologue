# WO-ITEM-33-004 Exact-predecessor-gated semantic invalidation classifier

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-004` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001 done；OWN-M11-05/06 exact predecessor projection names回签；**不依赖WO-013/additive/settle** |

## 1. 功能与目标

实现`classifyPromptCacheInvalidation` pure classifier：只有ITEM03 explicit-prior-binding或ITEM04 retry/failover owner verifier提供exact predecessor relation后，才比较previous/current stable semantic fingerprint并返回current/stale causes。

Non-goals：选择previous/latest、跨Operation查询、lineage/generation/store、Clock/CAS/lease、remote delete/clear、复用旧control、application retry。

## 2. 必要背景与系统边界

Previous pair selection是ITEM03/04 owner职责；ITEM33只消费已验证relation与两份stable semantic facts，不拥有lookup或durable state。

## 3. 架构位置与调用链

`owner exact predecessor verifier → closed pair → semantic compare → current/stale diagnostic → fresh current Attempt control`。

输入是closed exact-predecessor verified projection、previous semantic、current semantic。Owner relation只gate pair selection，不进入semantic bytes/digest。输出：

```ts
type PromptCacheInvalidationDecisionV1 =
  | Readonly<{ schemaVersion: 1; status: "current"; decisionDigest: `sha256:${string}` }>
  | Readonly<{
      schemaVersion: 1;
      status: "stale";
      causes: readonly PromptCacheInvalidationCauseV1[];
      decisionDigest: `sha256:${string}`;
    }>;
```

- 无owner relation：caller skip classifier，不合成current。
- relation supplied但foreign/nonlinked/corrupt：semantic read=0，exact owner error。
- gate成功：逐stable component比较；causes按contract closed rank去重。
- Attempt/ref/receipt/effect/dispatch/live lease/control digest不进semantic equality。
- Same semantics/different Attempt=`current`只代表诊断；new Attempt仍fresh Model Effect proof/policy/prefix/lease/control。

## 4. 技术逻辑

Closed causes：context compacted/changed、system tooling、canonical messages/tools、model、adapter、capability、retention policy、serialized prefix。Compaction cause在context change之前；其余按contract enum rank。Unknown/extra cause拒绝，不排序修复caller输入。

Version/codec=`1`。Classifier pure、copied/frozen、无I/O/state。

## 5. Contract

本WO实现`CTR-ITEM-33-004`；输入/输出、foreign failure、pure Mock/consumer与version遵循Item contract第2/6/7节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/src/prompt-cache/domain/invalidation.ts`
- `packages/sdk/test/item-33/invalidation.test.ts`
- `packages/sdk/test/item-33/fixtures/invalidation-v1.ts`

WO001 files只读。Deny：repository/lineage/latest picker/Clock/CAS/Provider calls、owner application/public/package、extra artifacts。

Blocked gate：3路径必须absent。Ready gate：3路径全存在、diff无其他产品路径。

## 7. 验收

### Closed fixtures

只用`family:"invalidation"`、`operation:"classify"`、closed `InvalidationLiteralInputV1 → InvalidationLiteralExpectedV1`。

- Exact cases：`PC33-004-C001..C024`（24）。
- Exact mutants：`PC33-004-M001..M014`（14）。
- Required BEH map：038..043。
- Cases覆盖no-link caller skip、foreign/nonlinked/corrupt reject、same semantics/different Attempt current、每个cause、multi-cause rank/dedupe、semantic mutation。
- Mutants至少：latest/session picker、no-link synthetic current、foreign accepted、relation digest进入semantic、Attempt change→stale、old control reused、cause input order preserved而非rank、duplicate cause、unknown cause、receipt/lease digest比较、remote delete、store/Clock import、input mutation、owner receipt bypass verifier。

Expected causes/bytes/digest literal，不调用production classifier生成。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | exact relation + same/different semantic outputs；closed cause rank |
| 负向 | no relation不调用；foreign/nonlinked/corrupt在semantic read前fail；14 mutants全杀 |
| 边界 | same semantic/different Attempt current但old control reject；multi-cause deterministic |
| 恢复/并发 | retry/failover owner pair固定；parallel pair无shared latest state |
| 安全 | no raw prompt/ref/lease/digest leak；no Provider/delete/Store/Clock |

## 8. 失败与恢复

Foreign/nonlinked/corrupt relation在semantic read前失败；pure retry相同。Owner projection漂移回blocked，不补latest picker或兼容store。

### Direct argv（仅ready且outputs存在后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/fixtures/invalidation-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/invalidation.test.ts
node scripts/check-architecture.mjs
```

## 9. 开工顺序

WO001 done → predecessor projection names回签 → conditional gate → 3-file实现/验证 → handoff WO005/006。

### Definition of Done

3-file diff only；24 cases/14 mutants/BEH038..043 exact map全绿；无lookup/store/old-control reuse；strict TS/Vitest/architecture全绿。Handoff给WO005/006 verifier input shape与skip/fail semantics。
