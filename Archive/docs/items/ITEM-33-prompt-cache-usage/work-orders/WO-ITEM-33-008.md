# WO-ITEM-33-008 Public/API/tarball clean-consumer conformance

| Field | Value |
|---|---|
| Action | `ACT-ITEM-33-008` |
| Requirement | `M-11` / P1 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| depends_on | WO-007 done；OWN-M11-07..09、ITEM03 WO-013、ITEM04 terminal bind与ITEM01 package owner outputs done |

## 1. 功能与目标

用test-only compile/runtime/tarball consumer证明现有`@prologue/sdk` root surface的optional `ModelCallOptions.promptCache?`与`UsageReceipt.promptCache?`安全可用，default-off兼容，internal proof/observation/lease无法导入或泄漏。

Non-goals：本WO不修改public types/barrel/version/API report/package manifest，不新增subpath，不写production facade/owner adapter，不发布package。

## 2. 必要背景与系统边界

Public fields/version/API report/package都由ITEM03/01 owner交付；本WO只读current packed output，不能通过test任务越权补barrel或manifest。

## 3. 架构位置与调用链

`owner public source/API report → sdk build/pack → temporary clean install → root-only compile/runtime assertions`。

### Public contract assertions

- Root-only positive imports：public preference/usage safe aliases及existing Model facade；无deep import。
- Omitted/disabled behavior不做cache-specific calls；opt-in module unavailable exact`CAPABILITY_UNAVAILABLE`。
- Positive compile覆盖三mode、three retention intents、four dispositions、reported0/typed unknown。
- Negative compile覆盖caller breakpoint/TTL/key/fingerprint、unknown mode/reason、internal Attempt/effect/ref/digest/observation/live lease、internal subpath。
- Runtime projection：not-requested absent时field omitted；opt-in absent/invalid仍保留disposition/retention/reason和typed unknown。
- API report只包含owner-approved additive optional fields；tarball没有新增`prompt-cache` public subpath或internal files export。

## 4. 技术逻辑

### Owner/recovery assertions

Public Usage只从accepted ITEM04 terminal snapshot绑定的WO013 receipt可达。Durable orphan、loser ref、raw observation、dispatch binding、`AttachmentReceipt`/`AttachmentUseLease`都不可查询/序列化到public。Cache tier价格未冻结保持owner unknown。

## 5. Contract

本WO实现`CTR-ITEM-33-008` test-only conformance；input/output、public canonical errors、clean consumer与ITEM03 public minor candidate version遵循Item contract第2/9节。

## 6. 行为与边界

Ready后唯一可写：

- `packages/sdk/test/item-33/public-consumer.test.ts`
- `packages/sdk/test/item-33/fixtures/public-consumer-v1.ts`

Deny：全部`packages/sdk/src/**`、API report/package/version、owner tests/docs、consumer checked-in temp目录、snapshot/evidence/artifact。

Blocked gate：2路径必须absent。Ready gate：2路径全存在；owner public/API/package outputs已done且只读；diff无allowlist外产品路径。

## 7. 验收

### Closed fixtures

只用`family:"public_consumer"`，operation=`compile_positive | compile_negative | runtime_projection | package`，closed source template/expected diagnostic/runtime shape/package expectation。

- Exact cases：`PC33-008-C001..C028`（28）。
- Exact mutants：`PC33-008-M001..M016`（16）。
- Required BEH map：001、028..037、042。
- Cases覆盖root imports/default-off、all dispositions、zero/unknown/omit、orphan invisibility、compile negatives、API/tarball/subpath。
- Mutants至少：deep import accepted、public internal alias、required reason omitted、unknown→0、0→unknown、not-requested absent object、opt-in field omitted、reason dropped、Attempt/effect/ref/digest/lease leak、orphan visible、new subpath、API report missing field、tarball missing types、consumer depends workspace source、runtime raw observation leak。

Compile source与expected diagnostics必须literal closed variants；runtime/package expected不得由candidate output snapshot生成。

### 验收矩阵

| Kind | Required evidence |
|---|---|
| 正向 | root-only compile/runtime；default-off；28 exact cases；tarball install/run |
| 负向 | 16 mutants与all forbidden public shapes/imports失败 |
| 边界 | optional fields、reported0/typed unknown/omit、four dispositions |
| 恢复 | only terminal winner visible；orphan/loser invisible |
| 并发 | winning terminal projection stable；consumer不观察intermediate state |
| 安全 | no prompt/raw/secret/path/owner refs/digests/lease/internal union |

## 8. 失败与恢复

Public/API/tarball mismatch先由ITEM03/01 owner修正；本WO不越权补barrel/manifest。Clean consumer失败不得改expected掩盖。临时consumer可删除，repo files不新增。

### Direct argv（owner outputs done后）

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/test/item-33/public-consumer.test.ts packages/sdk/test/item-33/fixtures/public-consumer-v1.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-33/public-consumer.test.ts
node scripts/check-api-surface.mjs
node scripts/check-architecture.mjs
pnpm --filter @prologue/sdk build
pnpm --filter @prologue/sdk pack
```

Pack后在`mktemp -d`创建临时consumer、安装生成tarball并只从`@prologue/sdk` root执行strict compile/runtime；临时目录不进repo。转ready时把完整literal argv写入本节，禁止shell wrapper/glob/workspace deep path。

## 9. 开工顺序

WO007 + OWN-M11-07..09 + WO013/settle done → 冻结owner/API/tarball argv → conditional gate → 2-file public consumer conformance。

### Definition of Done

2-file test-only diff；28 cases/16 mutants/required BEH map全绿；root compile/runtime/API/build/pack/clean-consumer全绿；无public source/package修改、deep import或internal leak。
