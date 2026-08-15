# WO-ITEM-33-003 Durable-binding usage normalizer与safe projection

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-003` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001 done；OWN-M11-03/06 durable projection contract names回签；**不依赖WO-013/additive/settle source** |

## 1. 功能与目标

实现`normalizePromptCacheUsage`与`projectPromptCacheUsage` pure reducers：从owner-verified durable Attempt-dispatch/observation projection生成internal record和public-safe usage，正确区分reported 0、typed unknown、not-requested、not-applied及applied。

Non-goals：raw Provider parser/stream merge、live lease验证、base token composition/cost、UsageReceipt proposal/append、terminal settle、repository/event/public export。

## 2. 必要背景与系统边界

Normalizer input是closed `UsageBindingLiteralInputV1`同构production projection：

- current durable dispatch binding digest + disposition；
- observation binding status=`present | absent | invalid_cache_detail`；
- present时仅有owner-verified closed observation fields；
- applied/non-applied decision proof digest一致性。

不得输入`AttachmentReceipt`、`AttachmentUseLease`、callback、runtime instance或raw receipt。Restart只需ITEM03/04 owner verifier重建上述projection；ITEM33不读取store。

## 3. 架构位置与调用链

`ITEM03/04 durable binding → owner verifier → closed projection → ITEM33 normalize/project → future ITEM03 safe additive`。本WO到safe projection为止，后半链不是依赖。

## 4. 技术逻辑

1. Binding Attempt/effect/dispatch mismatch先fail closed；不是absence。
2. Reported 0保留0；missing/ambiguous/invalid逐字段typed unknown，不推断hit/miss。
3. `not_requested + absent`不产record/public field；有verified observation才产disabled usage。
4. 三个opt-in disposition即使absent/invalid也产record/public usage；metrics typed unknown。Best-effort-not-applied始终保留requested retention/reason。
5. Applied必须匹配applied decision proof；non-applied必须匹配reason-specific proof；不得仅靠disposition string attach。
6. Public无Attempt/effect/provider/adapter/ref/version/receipt/binding/digest/raw reason context。
7. ITEM03 owner处理`inclusive_subset | disjoint_additive` base total；ITEM33只投影cache detail。Price未冻结保持owner unknown。

Cache-only invalid只产bounded safe diagnostic；合法base terminal不反转。Schema/record/public codecs=`1`。

### Recovery / idempotency

- Durable observation binding committed、normalize前crash：restart纯重算，bytes/digest相同，lease calls=0。
- Normalize后、proposal/append前crash：同binding确定性重算。
- Dispatch outcome unknown且binding缺失：本reducer不调用，owner reconcile。
- 本WO不创建idempotency key/store；append/rebind recovery只在WO006验证owner实现。

## 5. Contract

本WO实现`CTR-ITEM-33-003`；输入/输出、safe diagnostic、pure Mock/consumer与version遵循Item contract第2/5/6/8节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/src/prompt-cache/domain/usage.ts`
- `packages/sdk/test/item-33/usage.test.ts`
- `packages/sdk/test/item-33/fixtures/usage-v1.ts`

WO001 files只读。Deny：raw parser、live registry/lease、UsageReceipt/Attempt repository、application/public/package、owner tests/docs、extra artifacts。

Blocked gate：3路径必须absent。Ready gate：3路径全存在、diff无其他产品路径。

## 7. 验收

### Closed fixtures

只用`family:"usage"`，operation=`normalize | project`，closed `UsageBindingLiteralInputV1 → UsageLiteralExpectedV1`。

- Exact cases：`PC33-003-C001..C036`（36）。
- Exact mutants：`PC33-003-M001..M020`（20）。
- Required BEH map：025..037、042、043。
- Cases覆盖四disposition × present/absent/invalid合法组合、reported 0/positive、每个unknown reason、inclusive/disjoint owner projection、restart recompute、public stripping。
- Mutants至少：live lease required after restart、old Attempt/effect/dispatch attaches、absence masks corrupt binding、0→unknown、unknown→0、fake hit、reason dropped、not-requested absent emits object、opt-in absent omitted、fake observation digest、inclusive double-add、disjoint undercount、price estimated、internal digest/public leak、input mutation、owner receipt bypass verifier。

Expected record/public bytes/digests为literal或独立oracle，不调用production normalizer/projector。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | present/absent/invalid与4 disposition exact output；public stripping |
| 负向 | wrong durable relation fail closed；cache invalid不反转base；20 mutants全杀 |
| 边界 | zero/max safe token、unknown reasons、optional reason/retention、no observation |
| 恢复 | durable binding重算无需lease；missing binding不调用normalize |
| 并发 | two observers只有owner winner projection可attach；pure calls隔离 |
| 安全 | no raw receipt/live lease/ref/digest进入public/error |

## 8. 失败与恢复

Wrong durable relation fail closed；cache-only detail invalid只降为typed unknown。Restart deterministic recompute，不读取live lease或创建第二row。

### Direct argv（仅ready且outputs存在后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/usage.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/fixtures/usage-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/usage.test.ts
node scripts/check-architecture.mjs
```

## 9. 开工顺序

WO001 done → owner durable projection contract names回签 → conditional gate → 3-file pure实现/验证 → handoff future additive与WO006。

### Definition of Done

3-file diff only；36 cases/20 mutants/required BEH map全绿；restart path不依赖live lease；无WO013/additive/settle import；strict TS/Vitest/architecture全绿。Handoff safe projection给future OWN-M11-07，仅作为consumer，不形成反向依赖。
