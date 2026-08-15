# WO-ITEM-33-007 Full behavior、architecture与privacy conformance

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-007` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-001～006 done |

## 1. 功能与目标

建立一个test-only总门：逐条证明`BEH-ITEM-33-001..044`，校验all prior fixture exact IDs/mutants、forbidden imports、owner boundaries、privacy与conditional output scope，避免局部测试绿但系统契约漂移。

Non-goals：新增production behavior、owner transaction、public export、package/API修改、第二实现oracle、额外治理/evidence目录。

## 2. 必要背景与系统边界

本WO只组合WO001～006 current outputs；不复制算法、不改owner/public/package。Internal reducer TestKit只封装同一production pure functions，不声明I/O能力。

## 3. 架构位置与调用链

`prior fixtures + current pure reducers + owner TestKits → exact BEH/import/privacy assertions → WO008 public gate`。

Suite只组合WO001～006现有exports/TestKits和closed fixtures，不复制reducer算法。Assertions至少包括：

- one Model Effect/Approval/Pending；base egress/risk before capability；later calls=0；
- applied/non-applied reason owner proof + fence；
- live lease仅pre-dispatch，restart durable bindings only；
- raw external receipt只走owner verifier；
- 7 codec literal vectors/mutants；
- usage zero/unknown/base relation/public stripping；
- exact predecessor/no-link/foreign与old-control rejection；
- eight crash cuts、append orphan、terminal winner；
- no deep import、second registry/store、Host/network/Clock in pure domain。

## 4. 技术逻辑

### Closed fixture / exact map

只用`family:"conformance"`，operation=`behavior | architecture | privacy`，closed input/expected。

- Exact cases：`PC33-007-C001..C044`（44）。
- Mapping固定：`PC33-007-Cnnn`的唯一primary behavior是同序`BEH-ITEM-33-nnn`；case可另列secondary BEH，但必须unique/sorted。
- Exact mutants：`PC33-007-M001..M024`（24）。
- Suite读取WO001～006 fixture exports，校验每份exact case/mutant set、无extra/missing/duplicate、每mutant有existent killer、union覆盖44 BEH且无unknown ID。

24 mutants fixed families至少为：second-effect、second-pending、base-order-swap、later-call-leak、non-applied-proof-drop、owner-verifier-bypass、early-live-lease、persisted-live-lease、restart-needs-lease、fence-bypass、unknown-auto-replay、observation-binding-bypass、codec-prefix/frame/optional/number/array/self-field、raw-public-leak、latest-picker、old-control-reuse、orphan-visible、late-attach、forbidden-import。每个mutant ID固定并有literal killedByCaseIds。

Expected architecture/import/privacy/call-count是literal assertions；不得读production output后更新snapshot。

## 5. Contract

本WO实现`CTR-ITEM-33-007`；closed TestKit input/output、invalid fixture error、test consumer与contract-major version遵循Item contract第2/8节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts`
- `packages/sdk/test/item-33/conformance.test.ts`
- `packages/sdk/test/item-33/fixtures/conformance-v1.ts`

Deny：除上述internal TestKit外的`packages/sdk/src/**`、owner tests/docs、public/package、snapshot auto-update、spec/evidence/artifact。

Blocked gate：3路径必须absent。Ready gate：3路径全存在，WO001～006 outputs只读，diff无allowlist外产品路径。

Architecture assertions禁止：

- ITEM33 foundation import ITEM03/04/06/10/11/12 receipt/application modules；
- ITEM33定义Effect/Pending/Policy/Attachment registry/Attempt or UsageReceipt store；
- raw Provider frame或owner receipt进入ITEM33 codec；
- live lease进入durable/public/semantic usage；
- public type indexed-access/re-export internal observation；
- adapter/model name binding、deep import、Clock/network/Host in pure reducers。

## 7. 验收

| Kind | Required evidence |
|---|---|
| 正向 | 44 primary cases逐一通过；all prior case/mutant exact sets通过 |
| 负向 | 24 cross-cutting mutants全杀；forbidden imports/types/paths被检出 |
| 边界 | stage call-count、codec bytes、zero/unknown、same semantic/new Attempt、public omit |
| 恢复 | eight crash cuts与owner reconciliation/visibility assertions |
| 并发 | lease/detach、append、terminal、parallel Attempt winner semantics |
| 安全 | public/error/log/durable stripping；no raw receipt bypass |

## 8. 失败与恢复

任何BEH/ID/mutant/import/privacy mismatch均fail，不更新expected追candidate。只回退本WO三个allowlist files，不改owner contract。Owner source漂移则WO回blocked并重新冻结actual imports/argv。

### Direct argv（仅ready且outputs存在后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/domain/types.ts packages/sdk/src/prompt-cache/domain/codecs.ts packages/sdk/src/prompt-cache/domain/control.ts packages/sdk/src/prompt-cache/domain/usage.ts packages/sdk/src/prompt-cache/domain/invalidation.ts packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/fixtures/domain-v1.ts packages/sdk/test/item-33/fixtures/control-v1.ts packages/sdk/test/item-33/fixtures/usage-v1.ts packages/sdk/test/item-33/fixtures/invalidation-v1.ts packages/sdk/test/item-33/fixtures/provider-integration-v1.ts packages/sdk/test/item-33/fixtures/application-v1.ts packages/sdk/test/item-33/fixtures/conformance-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts
node scripts/check-architecture.mjs
```

## 9. 开工顺序

WO001～006 done → 校验prior exact fixture exports → conditional gate → 3-file TestKit/conformance实现 → strict全门 → handoff WO008。

### Definition of Done

3-file internal-TestKit/test diff；44 primary cases、24 mutants、prior exact sets与all BEH union全绿；strict TS/Vitest/architecture全绿；无public/package变更。Handoff exact conformance结果给WO008。
