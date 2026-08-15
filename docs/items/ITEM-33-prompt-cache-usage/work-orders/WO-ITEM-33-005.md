# WO-ITEM-33-005 Provider owner integration conformance

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-005` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001～004 done；OWN-M11-03/05 current source/tests done |

## 1. 功能与目标

增加test-only conformance，证明每个current cache-declaring ITEM03 production adapter按descriptor事实映射exact explicit prefix control，并把native final usage归一为owner-verified closed observation/base relation；ITEM33不写production adapter。

Non-goals：新增/修改adapter、network smoke、credential、Model application orchestration、Policy/Effect、lease/fence、UsageReceipt append/public package。

## 2. 必要背景与系统边界

Test只从current ITEM03公开/测试seam读取：descriptor validator、capability projection verifier、native request mapper、stream/final observation merger、canonical base total。Raw Provider frames只留在owner adapter harness，ITEM33 assertion只看closed projection。

Ready review必须在fixture中冻结current adapter literal list；不得运行时按文件glob发现并悄悄漏测。每个declaring adapter运行全部36 fixed semantic-family cases；每个native semantic family至少一个real current adapter，未覆盖则WO保持blocked。

Semantic families固定：

- `explicit_control_and_observation`
- `automatic_observation`
- `observation_only`

Descriptor absent=control unsupported + observation unreported；不按provider/model/endpoint猜。Automatic-only不能标成ITEM33 applied。Native routing hint若需要，只能由owner从stable prefix semantics派生，不能含Attempt/lease/caller key。

## 3. 架构位置与调用链

`current adapter descriptor/native fixtures → owner mapper/parser/verifier → closed capability/observation/base total → ITEM33 assertions`。Raw frames不越过owner harness。

## 4. 技术逻辑

- Control与observation分轴；not-requested/not-applied仍可观察automatic cache usage。
- Exact retention profile逐字段映射semantics/duration/refresh；无profile不fallback。
- One serialized-prefix breakpoint only；native request不得出现第二breakpoint。
- Stream delta/cumulative/final合并与terminal dedupe归owner；至多一个closed final observation。
- `inclusive_subset`不重复加；`disjoint_additive`安全求和；partial/invalid/overflow不低报。
- Raw receipt先经owner verifier；ITEM33 codec不解析。

## 5. Contract

本WO实现`CTR-ITEM-33-005` test-only surface；输入/输出、owner exact errors、Mock/consumer与version遵循Item contract第2/4节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/test/item-33/provider-integration.test.ts`
- `packages/sdk/test/item-33/fixtures/provider-integration-v1.ts`

Deny：`packages/sdk/src/**`、owner tests/fixtures/docs、network fixture录制、credential/env读取、public/package、extra artifacts。

Blocked gate：2路径必须absent。Ready gate：2路径全存在、literal adapter list与current descriptor registry exact match、diff无allowlist外产品路径。

## 7. 验收

### Closed fixtures

只用`family:"provider"`，operation=`map_request | merge_observation | verify_projection`，closed provider input/expected与三semantic families。

- Exact cases：`PC33-005-C001..C036`（36）；每个current declaring adapter参数化运行同一exact set。
- Exact mutants：`PC33-005-M001..M018`（18）。
- Required BEH map：009..017、028..034、043。
- Mutants至少：name-based capability、automatic marked explicit、caller cache key、two breakpoints、profile fallback、duration/refresh swapped、observation gates control、raw frame escapes、duplicate terminal accepted、delta/cumulative double count、inclusive double-add、disjoint undercount/overflow、missing→0、fake hit、price estimated、owner verifier bypass、dynamic adapter omission。

Native frames可以是closed literal bytes object；expected request/projection/base total必须literal或independent oracle，不调用candidate mapper/parser生成。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | every declaring adapter × 36 cases；三family覆盖；exact request/observation/base total |
| 负向 | malformed/duplicate/partial/overflow与18 mutants全拒绝或typed unknown |
| 边界 | reported zero、not-requested automatic observation、one breakpoint、retention bounds |
| 恢复/并发 | stream chunk order/duplicate terminal按owner contract；parallel invocations隔离 |
| 安全 | no raw body/secret/path/public leak；no network/env/credential read |

## 8. 失败与恢复

Owner mapper/parser drift使WO回blocked；不得更新literal expected追candidate。只回退两test outputs，不修改adapter或descriptor。

### Direct argv（ready时回签owner actual commands）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/fixtures/provider-integration-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/provider-integration.test.ts
node scripts/check-architecture.mjs
```

转ready之前必须把OWN-M11-03/05 owner focused tests以literal argv追加到本节；当前owner source尚未done，所以不得填猜测命令或声称通过。

## 9. 开工顺序

WO001～004与OWN-M11-03/05 done → 冻结literal current adapter list/owner argv → conditional gate → 2-file conformance实现/验证。

### Definition of Done

2-file test-only diff；literal current adapter set exact；每个adapter×36 cases、18 mutants、required BEH map全绿；owner focused/strict TS/Vitest/architecture全绿；无production/public/package改动。Handoff current adapter matrix与owner verifier calls给WO006/007。
