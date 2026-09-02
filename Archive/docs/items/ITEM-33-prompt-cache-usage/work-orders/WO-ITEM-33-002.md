# WO-ITEM-33-002 Closed staged control resolver

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-002` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001 done；OWN-M11-01..05的projection/export names回签（production owner source只在WO006 gate） |

## 1. 功能与目标

实现`advancePromptCacheResolution` pure reducer：每次只消费一个closed stage result，返回`next | awaiting_effect_approval | resolved | failed`，保证base egress/risk最先、唯一Model Effect、later calls=0，以及applied/non-applied都产生fence可验证owner proof。

Non-goals：执行Effect/Policy/approval、读取owner receipt、取得lease、dispatch、application service、Provider mapping、UsageReceipt/public/package。

## 2. 必要背景与系统边界

Foundation只定义closed projections；Effect/Approval/Pending与所有external receipts仍由owner创建/验证。本WO既不执行I/O，也不把target projection误写成current owner source。

## 3. 架构位置与调用链

```text
start
→ module readiness
→ exact resolution + create unique Model Effect
→ same-Effect base egress/risk authorization
→ capability/retention
→ same-Effect cache-control authorization
→ Context + serialized-prefix/breakpoint verifier
→ resolved decision proof
```

Disabled在start直接resolved，cache-specific calls=0。每个`next`只允许一个`nextCall`；proposal digest把前一verified projection串联。Awaiting approval只携带ITEM10 existing `Pending(kind="effect_approval")` verified projection，下一stage=0。

## 4. 技术逻辑

| Stage/result | best_effort | required | Later calls |
|---|---|---|---:|
| module unavailable | `CAPABILITY_UNAVAILABLE` | same | 0 |
| base deny/risk unacceptable | exact ITEM12 error | same | 0 |
| control unsupported | not-applied + capability proof | `MODEL_OPTION_UNSUPPORTED` | 0 |
| retention unavailable | not-applied + capability proof | owner exact error | 0 |
| cache-control denied，base/risk allowed | not-applied + same-Effect policy proof | exact ITEM12 error | 0 |
| breakpoint unavailable | not-applied + serializer proof | owner exact error | 0 |
| all verified | applied + full proof | applied + full proof | next is lease/fence outside reducer |

Malformed/stale/corrupt/foreign projection始终exact owner failure，不得映射closed not-applied。`reasonOwnerProofDigest`按reason唯一选择owner。Automatic-only/combined capability只能`breakpoint_unavailable`/required error，不能冒充`explicit_prefix_only`。

## 5. Contract

输入只能是WO001 closed proposal与owner verifier输出的closed bounded projection；raw receipt、callback、open record不可传。输出必须copied/frozen，schema/control=`1`。Reducer无I/O、Store、Clock、random、Effect或Pending constructor。

Error precedence：shape → module → Model Effect → base/risk → capability → cache authorization → context/prefix。前一步非success不得读取后一步参数；测试通过per-owner call counters证明。

本WO实现`CTR-ITEM-33-002`；输入/输出是closed proposal/result union，stable failure透传owner exact code，Mock/consumer与version遵循Item contract第2/3/8节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/src/prompt-cache/domain/control.ts`
- `packages/sdk/test/item-33/control.test.ts`
- `packages/sdk/test/item-33/fixtures/control-v1.ts`

WO001 files只读。Deny：owner/application/adapter/public/package、second Effect/Pending、Store/Clock/lease、spec/evidence/artifact。

Blocked gate：3路径必须absent。Ready gate：3路径全存在且产品diff只含该allowlist。

## 7. 验收

### Closed fixtures

只用`family:"resolver"`、`operation:"advance_stage"`、closed `ResolutionStageLiteralInputV1 → ResolutionStepLiteralExpectedV1`。

- Exact cases：`PC33-002-C001..C040`（40）。
- Exact mutants：`PC33-002-M001..M024`（24）。
- Required BEH map：`BEH-ITEM-33-001..021`。
- Cases冻结每个stage success/unavailable/awaiting/denied/stale、三mode、four reasons、same/wrong Effect revision、call-count vector。
- Mutants至少：second effect、second pending、capability before base、risk check omitted、pending continues、later-call-after-unavailable、base deny→not-applied、non-applied without owner proof、wrong reason proof、required downgraded、automatic mode applied、stale projection accepted、extra stage/field、input mutated。

Expected step/proof digest/call log为literal；不得运行production reducer生成expected。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | complete stage chain只用one Model Effect；applied full proof；disabled zero calls |
| 负向 | 所有fail/awaiting branch later calls=0；四reason proof owner exact；required不降级 |
| 边界 | retention profile exact match；automatic-only；same Effect revision；optional predecessor absent |
| 恢复/并发 | approval resume仍same Effect；重复pure input exact same output；无shared state |
| 安全 | raw receipts/secret/path不进args/result/error；no Effect/Policy execution |

## 8. 失败与恢复

Awaiting/failure不会推进stage；same proposal重放得到相同结果。Owner projection drift时回blocked复核contract，不增加catch-all reason。

### Direct argv（仅ready且outputs存在后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/fixtures/control-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/control.test.ts
node scripts/check-architecture.mjs
```

## 9. 开工顺序

WO001 done → owner projection names回签 → conditional gate → 3-file实现与focused验证 → handoff integration；任一前置缺失即停止。

### Definition of Done

3-file diff only；40 cases/24 mutants/BEH001..021 exact map全绿；no owner receipt parser、second Effect/Pending或later-call leak；strict TS/Vitest/architecture全绿。Handoff给WO005/006 exact reducer surface与proof shapes。
