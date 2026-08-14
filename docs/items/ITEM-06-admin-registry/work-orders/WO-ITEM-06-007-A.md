# WO-ITEM-06-007-A 技术任务书（conformance Summary identity correction）

> 这是 WO-ITEM-06-007 的窄纠偏入口。它只关闭 query runner 对 domain `Summary` 误加顶层 `id` 的字段假设；不得借此修改 query、cursor、fixture/evidence preimage、领域 Summary schema或 production registration。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-007-A` |
| Design anchor / revision | `admin-conformance-summary-identity-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Frozen design | Plan `1.0.0-rc.17`；Contract `1.0.0-rc.15`；Behavior `1.0.0-rc.16` |
| 精确前置 | `WO-ITEM-06-007` 已 `done/accepted` |
| 唯一执行 blocker | `无`；exact三文件已实现并独立复审accepted |

**完成状态：`ready / done`。** VAL-ITEM-06-021～024全绿：focused 23/23、M01～M20 20/20、strict、source boundary及whitespace/scoped均通过。完整Summary/order/detachment、raw fixture full/nested alias与service receiver preservation均有真实行为回归；无public type、result、preimage、suite或schema漂移。

## 1. 功能与目标

修正 accepted conformance runner 的一个 generic Contract 漂移：`runQueryWindow` 当前从每个 `Summary` 读取顶层 `id`，但 `TypedAdminService<K,...,Summary>` 从未要求 Summary 具有该字段；合法 Credential Summary 的 identity 在 `summary.ref.id`，且其 accepted domain type不能增加假的顶层字段。

完成后：

- query runner只把领域 fixture 已有的 `expectedSummaries.initial/secondary` 当作 exact projection/order oracle；
- `list-all.items`必须与`[initial,secondary]`做closed safe-data exact comparison，`list-primary.items`必须与`[initial]`做同样比较；
- comparison覆盖own-key顺序、own enumerable data descriptor、array顺序、primitive的`Object.is`、nested object和`Uint8Array` exact bytes，并要求返回值与fixture不共享data object；
- runner不读取或接受`summary.id`、`summary.ref.id`、任意alternate identity accessor，也不允许`id | ref.id`宽松分支；
- Credential、Model及后续domain继续唯一拥有自己的Summary shape和canonical codec，无shim、fake field或第二projection owner。

## 2. 必要背景与系统边界

### 当前证据

- generic type `AdminConformanceScenarioFixture<...,Summary,...>.expectedSummaries` 已提供domain-owned exact expected values；Contract没有`Summary extends {id:string}`约束。
- `packages/sdk/src/testing/admin-conformance.ts` 的 `runQueryWindow` 当前在`list-all`和`list-primary`读取`ownDataValue(item,"id")`。
- accepted `CredentialLiveSnapshot`只有`ref.id`，并由`canonicalCredentialSummaryBytes`冻结exact shape；为runner添加顶层`id`会制造第二Summary schema并违反ITEM-03 owner。
- runner已有`assertExactDetachedData`，能在不理解domain字段的情况下比较closed safe-data值、key/descriptor/array order、bytes和detachment；无需新增generic identity callback。

### Owner边界

- ITEM-06只拥有conformance fixture relation和runner assertion；不拥有domain Summary字段、codec或identity projection。
- domain Item仍唯一拥有Definition/Patch/Filter/Summary和`expectedSummaries`的具体值。
- ITEM-06 query primitive仍只拥有one raw page与Host cursor pass-through；本纠偏不读取Store、cursor或definition。

### 明确非目标

- 不改变`AdminConformanceScenarioFixture`、`TypedAdminService`、`AdminQueryCodec`、result或evidence的public/testing type surface。
- 不新增`summaryIdentity` callback、`getId`、union field、generic `Record<string, unknown>`或Summary brand。
- 不要求Summary必须暴露ref；ref-shaped synthetic fixture只用于证明runner没有字段假设。
- 不修改scenario order、factory schedule、seed/descriptor/observation/outcome/evidence preimage、case IDs或M01～M20 cardinality。
- 不修改query/cursor/stored-record/freeze/attachment owner，不写ITEM-03、ITEM-33/34、roadmap、spec、checksum或evidence目录。

## 3. 架构位置与调用链

```text
domain factory fixture.expectedSummaries
→ service.list(one Host raw page)
→ StablePage<domain Summary>
→ runner validates frozen/closed page + exact Store/service call delta
→ runner exact-compares items with fixture-owned expected Summary sequence
→ fixed assertion observation
```

顺序固定：

1. 继续由既有fixture validation证明`expectedSummaries`是closed safe-data并完成detached/frozen copy。
2. query scenario创建三个typed resources，不读取Summary字段。
3. `list-all`完成one-page call-count和cursor存在性验证后，对items与`[initial,secondary]`做exact detached comparison。
4. `list-primary`同理与`[initial]`比较。
5. sparse/empty/cursor changed/tamper/replay/restart语义原样保留。
6. mismatch只产生既有`CONTRACT_MISMATCH`，不返回partial scenario/result，不继续尝试alternate Summary shape。

## 4. 技术逻辑

### 允许修改（恰好三个文件）

- `packages/sdk/src/testing/admin-conformance.ts` (`modify`)
- `packages/sdk/src/testing/admin-fixtures.ts` (`modify`)
- `packages/sdk/test/item-06/conformance-kit.test.ts` (`modify`)

`admin-fixtures.ts`只把test-owned `SyntheticSummary`从顶层`id/revision`改为nested exact `ref`，并同步其literal expected summaries；这只是字段假设回归载体，不改变fixture root keys、fixture digest labels、scenario observation或production domain schema。

### 禁止修改

- `packages/sdk/src/kernel/admin/**`、其他ITEM-06 source/test/fixture、任何domain source/test；
- WO-007 result/type/preimage/suite schema、oracle CASE-01～21和M01～M20集合或顺序；
- package/API report、barrel、Host/Store/Clock/cursor、ITEM-03/33/34、roadmap；
- 新文件、JSON fixture、snapshot、spec/progress/decision/evidence/artifact/checksum。

## 5. Contract

### CTR-ITEM-06-007

- **Surface：** 既有`AdminConformanceScenarioFixture.expectedSummaries`与`runAdminConformanceKit`；不新增type field、identity accessor或overload。
- **输入 / 输出：** domain-owned arbitrary closed typed Summary + fixture-owned exact expected values → 完整projection/order/detachment oracle；result、scenario/evidence digest surface不变。
- **稳定错误：** 完整Summary、顺序或detachment漂移为`CONTRACT_MISMATCH`；malformed fixture仍为`CONFORMANCE_SETUP_INVALID`；无新code。
- **Mock / 消费方：** ref-shaped synthetic fixture证明runner无字段假设；十四domain factory仍各自拥有真实Summary schema，Credential不加shim。
- **版本：** conformance schema仍为1；本correction只收紧既有observable oracle，未来若新增identity callback或Summary constraint必须breaking review。

## 6. 行为与边界

| Case | 输入 | Exact结果 |
|---|---|---|
| ref-shaped Summary | synthetic Summary只有`ref:{kind,id,revision}`及domain allowlist字段，无顶层id/revision | production与scripted完整run通过；runner不读ref，也不依赖其存在 |
| list-all exact | page为`[expected.initial,expected.secondary]` | 通过；cursor/call delta保持原oracle |
| list-primary exact | page为`[expected.initial]` | 通过；sparse continuation保持原oracle |
| projection drift | ref/identity保持正确但label/display field、nested value、key顺序或bytes任一漂移 | `CONTRACT_MISMATCH`；无partial result |
| order drift | page交换secondary/initial或替换其中一项 | `CONTRACT_MISMATCH`，即使两项都含合法identity |
| alias drift | service直接返回fixture Summary object或其nested object | `CONTRACT_MISMATCH`；不能用同对象冒充detached projection |
| alternate shape fallback | 顶层id、nested ref或其他字段之一碰巧匹配resource ID，但完整Summary不等 | 一律`CONTRACT_MISMATCH`；不试第二shape |
| sparse/empty/cursor | 既有query scenario其余分支 | byte-for-byte行为、call delta与错误policy不变 |

错误只复用`CONTRACT_MISMATCH / never / contract_review`；malformed fixture仍是既有`CONFORMANCE_SETUP_INVALID`。不新增code、cause正文或Summary字段泄漏。

### Focused验收案例与回归变体

在既有CASE-06/07/14/18/20/21内增加或强化以下断言，不新增CASE ID，也不改变20-mutant oracle cardinality：

- `SUMMARY-R1_NO_TOP_LEVEL_ID`：`SyntheticSummary`只有nested ref；完整production/scripted conformance green。
- `SUMMARY-R2_FULL_PROJECTION`：query page保留同一ref但漂移一个非identity字段，必须被runner拒绝；证明不是只比identity。
- `SUMMARY-R3_ORDER`：交换两个完整expected summaries，必须被runner拒绝；证明raw order不是集合比较。
- `SUMMARY-R4_ALIAS`：返回fixture-owned summary或nested ref identity，必须被runner拒绝；证明detachment仍成立。
- `SUMMARY-R5_NO_FALLBACK`：伪造顶层id同时让完整value漂移，仍拒绝；证明没有`id|ref.id`fallback。

既有`M15_QUERY_OVERSCAN_OR_CURSOR_CACHE`的kill assertion同步覆盖R2/R3，但M01～M20名称、执行次数和20/20 score不变。source-string grep不能替代上述行为运行；source boundary只作为补充证明runner没有重新引入字段读取。

## 7. 验收

### Direct validation

全部`cwd=/Users/yijunwang/code/prologue`，argv逐元素直传，expected exit `0`。

### VAL-ITEM-06-021 focused（180s）

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-06/conformance-kit.test.ts"]
```

要求既有23/23与M01～M20 20/20全部保持green，并真实执行SUMMARY-R1～R5。

### VAL-ITEM-06-022 strict（120s）

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/testing/admin-conformance.ts","packages/sdk/src/testing/admin-fixtures.ts","packages/sdk/test/item-06/conformance-kit.test.ts"]
```

### VAL-ITEM-06-023 source boundary（30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/src/testing/admin-conformance.ts';const s=fs.readFileSync(p,'utf8');const a=s.indexOf('async function runQueryWindow');const b=s.indexOf('async function runFrozenResolution',a);if(a<0||b<0)throw new Error('WINDOW');const w=s.slice(a,b);for(const q of ['ownDataValue(listAll.items[0], \"id\")','ownDataValue(listAll.items[1], \"id\")','ownDataValue(listPrimary.items[0], \"id\")'])if(w.includes(q))throw new Error('SUMMARY_FIELD:'+q);for(const q of ['fixture.expectedSummaries.initial','fixture.expectedSummaries.secondary','assertExactDetachedData'])if(!w.includes(q))throw new Error('MISSING:'+q);"]
```

### VAL-ITEM-06-024 scoped diff / whitespace（30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';import{spawnSync}from'node:child_process';const ps=['packages/sdk/src/testing/admin-conformance.ts','packages/sdk/src/testing/admin-fixtures.ts','packages/sdk/test/item-06/conformance-kit.test.ts'];for(const p of ps){const s=fs.readFileSync(p,'utf8');if(!s.endsWith('\\n'))throw new Error('EOF:'+p);for(const[l,n]of s.split('\\n').map((v,i)=>[v,i+1]))if(/[ \\t]+$/u.test(l))throw new Error('WS:'+p+':'+n)}const r=spawnSync('git',['diff','--check','--',...ps],{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);"]
```

### Definition of Done

- [x] 恰好三个allowlist文件修改；无新type field、callback、identity accessor或domain shim。
- [x] query exact比较完整fixture-owned Summary sequence，且不读取任何Summary identity字段。
- [x] ref-shaped/no-top-level-id完整run通过，完整projection/order/alias/fallback drift均行为失败。
- [x] one-page、sparse/empty、cursor、call-count、result/evidence、M01～M20均无漂移。
- [x] VAL-ITEM-06-021～024全部exit0；scoped diff无额外文件。
- [x] 独立复审确认后才把本WO标`done/accepted`并解除domain conformance activation blocker。

## 8. 失败与恢复

- focused失败时只修正三文件内的generic comparison或test fixture；不向Credential加字段，不改expected放宽oracle。
- 若实际实现需要知道Summary字段、调用domain codec、改变fixture/result/preimage或修改query owner，停止并回到Contract review。
- runner失败不产生partial result；既有scenario-local durable state的恢复规则不变。
- handoff只报告三文件、SUMMARY-R1～R5、23/23、M01～M20 20/20与四条direct gate结果；不生成额外artifact。

## 9. 开工顺序

1. 先在`admin-conformance.ts`把两处顶层`id`断言替换为`assertExactDetachedData`对完整expected arrays的比较；保留cursor与call delta断言。
2. 在`admin-fixtures.ts`把SyntheticSummary及三个expected literal改为nested exact ref；在test-local query codec同步project/canonical bytes。
3. 在test中加入SUMMARY-R1～R5真实行为覆盖，并把既有M15 kill扩到完整projection/order；不新增或改名M01～M20。
4. 运行VAL-ITEM-06-021～024；失败不得写ITEM-03 shim、用cast放宽Summary或退回字段union。
5. 回报exact diff、命令exit与未决项；不修改WO/README状态，由主线程验收后更新。
