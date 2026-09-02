# WO-ITEM-03-030 Canonical Provider artifact producer

> 冻结029缺失的Provider artifact producer：canonical events/result→有界terminal artifact→完整ResultResource create input→production writer。Usage terminal source不进入本WO。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-030` / `CTR-ITEM-03-086` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review最终 `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 ModelCall production composition predecessor` |
| 直接前置 | `WO-ITEM-03-026/028`、`WO-ITEM-04-022/025`均`done/accepted`；04-025 HEAD `01619ec0`、fresh A级review `0/0/0` |
| 迁移分类 | `部分直接迁移 + 全新实现`；Adeptify commit `02401953a1a0bcf0962a35b8ad7382fb6529e621`只借鉴text/tool/reasoning分lane与accumulator，vendor copy=`0` |
| 风险等级 | `A`：canonical validator、跨模块create、正文完整性、幂等/response-loss、安全边界 |
| 完成等级 | `internal_implemented` + production consumer组合证据；不声称029 composed/public |

## 1. 功能与目标

完成后，ModelCall后继不再从`resourceId`或terminal fingerprint猜正文：每个`ProviderTransition.events`进入唯一decoder，final result产生frozen `finished|failed|cancelled` artifact；只有finished由唯一writer映射并调用真实`ResultResourceApi.create`。visible text是Resource body，Tool/reasoning/usage是typed bounded lanes；failed/cancelled/Host unknown不伪造空Resource，output-validation-failed保留已publish raw output ref。

非目标：改`call-model.ts`或029状态；设计Usage pricing/Clock/resolution/commit source；改Provider wire/raw parser、Session/Host/Storage、Structured Output、public/Runtime export；创建第二Store/ledger。

## 2. 必要背景与系统边界

accepted canonical event validator只验证单批形状，现有`CanonicalModelResult`没有validator；ModelCall也丢弃events且只给Resource `{resourceId}`。04-025现已交付paired Operation/Attempt `ResultResourceCreateInput` revision 2和production Application，故原foreign blocker关闭，030可实现。

Adeptify本地证据为`adeptify-next/client-core/ts/ai/model-runtime/public-types.ts`、`adeptify-next/client-core/ts/ai/single-agent/model-caller/openai-phase-parser.ts`、`adeptify-next/client-core/ts/ai/single-agent/model-caller/anthropic-stream.ts`与`adeptify-next/client-app-adeptify/pc/shell/src/ai/createShellAppAiComposition.ts`：前三者可复用text/tool/reasoning分lane与stream accumulator行为，后者可借鉴单一Resource composition；它们没有本Contract的closed decoder、digest/idempotency/response-loss，故vendor copy=0。

Model core拥有result validator、artifact decoder/state/digest；Model adapter拥有跨模块mapper/writer；ITEM-04拥有body consume、encrypt/persist、private inspection/replay。Host拥有secret/network/raw frame，Provider adapter拥有wire→canonical。Core禁止import Session，adapter只从`model/core/index.ts`和`session/core/index.ts`消费accepted seam。

## 3. 架构位置与调用链

```text
Provider adapter.consume → canonical events → decoder.consume(batch,state)
Provider adapter.finalize ────────────────→ decoder.finalize(result,state)
                                              ├─ failed/cancelled → ModelCall terminal input
                                              └─ finished → mapper → writer
                                                                     → ResultResourceApi.create
                                                                     → encrypted Resource ref
future WO-03-029 → Structured Output / Usage owner / Operation settle
```

本WO明确调用ResultResource Application，不只返回test DTO：`createProviderArtifactResultResourceWriterV1({resources})`捕获真实`resources.create`，每次writer invocation finished-validator=1/private projection=1/create=1，public mapper=0，且writer不inspect/retry。production combination test把真实`createResultResourceApplicationService`注入writer；仅其Store/binding prerequisites可用deterministic Port fake。

## 4. 技术逻辑

### 4.1 exact executable surface

`canonical-model.ts`新增唯一`validateCanonicalModelResult(input: unknown): Readonly<CanonicalModelResult>`并由core index导出。`provider-artifact.ts`及core index导出：

```ts
createProviderArtifactDecoderV1(): ProviderArtifactDecoderV1
decoder.create(input: unknown): ProviderArtifactStateV1
decoder.consume(batch: unknown, state: unknown): ProviderArtifactStateV1
decoder.finalize(result: unknown, state: unknown): ProviderArtifactTerminalV1
validateProviderArtifactFinishedV1(input: unknown): ProviderArtifactFinishedV1
```

factory零参数；create exact输入=`{schemaVersion:1,sessionRef,operationRef,attemptRef}`。state exact包含identity、`awaiting_start|streaming|finished|failed|cancelled`、started、batch/event/delta counts、text/reasoning/tool/usage/terminal lanes、byte counts、state fingerprint；每次输出递归frozen，consume/finalize closed-decode并重算state，不信任caller alias。canonical result validator自身仍抛`PROVIDER_INVALID`，decoder.finalize捕获并唯一投影`PROVIDER_ARTIFACT_INVALID`。

finished validator由`provider-artifact.ts`唯一拥有并经core index导出；它closed-decode全graph，fresh-copy refs，以private UTF-8 bytes重算text/per-lane/total bytes、content/tool/reasoning/usage/terminal/identity/artifact digests及`resourceId/idempotencyKey`关系，任何不一致都`PROVIDER_ARTIFACT_INVALID`。artifact graph因此显式含derived `resourceId/idempotencyKey`。adapter禁止复制reader/digest/relation grammar。

`model/adapters/provider-result-resource.ts` source-internal导出：

```ts
mapProviderArtifactToResultResourceCreateInputV1(input: unknown): ResultResourceCreateInput
createProviderArtifactResultResourceWriterV1(input: unknown): ProviderArtifactResultResourceWriterV1
writer.create(input: unknown): Promise<ProviderArtifactResultResourceReceiptV1>
```

factory exact `{resources: Pick<ResultResourceApi,"create">}`；map/writer exact `{schemaVersion:1,artifact:ProviderArtifactFinishedV1,signal?}`。standalone mapper和writer各先调用finished validator恰好一次，再共享private `mapValidated`；writer不调用public mapper。receipt exact `{schemaVersion:1,resourceRef,artifactFingerprint,contentDigest,byteLength}`。writer closed-decode full published snapshot并逐项核对ref/session/body/attempt/retention；malformed→safe `RECONCILIATION_REQUIRED`，accepted Resource owner errors原样传播。

### 4.2 accumulator与terminal

每批先调唯一event validator（≤256）。全call最多4,096 batches、8,192 events、4,096 deltas；空batch计batch，present空text/reasoning/arguments计event/delta但加0 bytes。text≤1,048,576 bytes、reasoning≤262,144、distinct callId≤128、每call arguments≤262,144、全calls arguments≤1,048,576。

Tool按callId first-seen排序；首次delta必须有name，重复name可absent、present时exact equal；present arguments按event原序逐字拼接。canonical lane没有completed marker，故finished完整条件只为每call已有稳定name；arguments可空、不parse JSON、不从finishReason互推call数，兼容OpenAI/Anthropic真实transition。

started前只许empty或末尾failed/cancelled；started必须首个非terminal event且恰好一次；finished只许started后，failed/cancelled允许pre/post-start；terminal最后且一次，之后仅empty。finalize要求event/result terminal、finishReason/reason、failure全部optional字段presence/value一致；finished usage必须两边同时absent或三字段全等。failed/cancelled可保留此前observation，但不生成Usage commit input。

## 5. Contract

### CTR-ITEM-03-086

- **Surface：** canonical result validator、decoder `create/consume/finalize`、唯一finished-artifact validator与artifact types从Model core index named export；mapper/writer只从Model adapter source-internal export；无public/Runtime export。
- **输入 / 输出：** exact identity + ordered canonical batches/result→immutable state→typed三terminal union；finished→full revision 2 create input→published Resource receipt。
- **Resource字段：** `kind="text"`、`mediaType="text/plain"`、`maxBytes=1_048_576`、actual declared bytes/content digest、`lineage=[]`、paired refs、Session retention、optional captured signal。private UTF-8 body按262,144 bytes切片；每iteration fresh bytes，空正文零yield。
- **Digest/ID：** CTR-086 §086.3唯一规定U32BE/FRAME、ExactRef canonical bytes、identity/content/tool/reasoning/usage/failure/terminal/artifact/state preimage与四组literal。`resourceId="model-output:"+identity hex`；`idempotencyKey="provider-artifact:"+artifact hex`；Tool first-seen、reasoning event order进入digest，batch/frame分割不进入artifact fingerprint。
- **稳定错误：** exact codes=`PROVIDER_ARTIFACT_INVALID|PROVIDER_ARTIFACT_TOO_LARGE|RECONCILIATION_REQUIRED`；own keys exact `name,message,stack,code,retry,recovery`，enumerable仅后三者。前两码=`never/fix_input`；malformed writer receipt=`after_reconcile/reconcile`；stack undefined，无context/cause/raw content。
- **Mock / 消费方：** OpenAI、Anthropic production transitions与真实ResultResource Application；future 029。Memory/TestKit/scripted create不替代production consumer。
- **版本：** artifact/digest schema 1；04-025 input revision 2；Provider wire/adapter、ResultResource manifest/Store/public/API/runtime均不变。

## 6. 行为与边界

same artifact的ID/key/digests/chunks稳定。writer无public inspect：首次absent或staging正文acquisition=1；同一次create的begin/publish response loss由ITEM-04 private inspection恢复，writer create=1/body=1；已published后same-input显式重调仍create=1/body=0；staging后显式重调create=1/body=1。owner无法证明published→reconciliation，不自动重发Provider/create/Usage/settle。

positive已published后，CTR-086完整重算的body/control/result drift literal保持resourceId、改变key；每个writer/create=1、body acquisition=0，唯一错误`REVISION_CONFLICT(currentRevision=1)`，不是`IDEMPOTENCY_CONFLICT`。若只forge body/lane/ref/terminal/fingerprint/resourceId/key而未同步全graph，finished validator先报`PROVIDER_ARTIFACT_INVALID`且create/body acquisition=0。failed/cancelled create=0；output-validation-failed保留ref；network unknown不finalize。正文/Tool/reasoning/raw frame/header/secret/path不得进error/log/event/fixture expected。

## 7. 验收

实现exact allowlist：

```text
packages/sdk/src/model/core/domain/canonical-model.ts
packages/sdk/src/model/core/domain/provider-artifact.ts
packages/sdk/src/model/adapters/provider-result-resource.ts
packages/sdk/src/model/core/index.ts
packages/sdk/test/fixtures/item-03/provider-artifact-v1.json
packages/sdk/test/item-03/provider-artifact.test.ts
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-030.md
```

fixture必须执行正向、pre/post-start三terminal、跨batch/empty、全部总上限、Tool first/repeat/interleave、usage/result drift、extra/accessor/Proxy、buffer mutation、四组literal、response-loss counts、forged body/lane/ref/terminal/fingerprint/ID/key create=0与敏感marker扫描。OpenAI和Anthropic各至少一条production transition经decoder→writer→真实ResultResource Application，再read exact text/digest；Memory/TestKit/scripted create不算。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/provider-artifact.test.ts packages/sdk/test/item-03/provider-contract.test.ts packages/sdk/test/item-03/openai-adapter.test.ts packages/sdk/test/item-03/anthropic-adapter.test.ts packages/sdk/test/item-04/result-resource.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

DoD：exact surface、两唯一validators、state/terminal矩阵、create input、literal/replay/coherent drift与forged-artifact create=0、production combo和secret scan全部通过；foreign deep import/第二grammar/owner=0；fresh A级review Blocker/P1=0。

## 8. 失败与恢复

shape/order/equality错在任何Resource/Usage/Operation调用前fail closed；数量/bytes越界为too-large。未知create outcome只接受ITEM-04同一次create内部inspection或same-input显式重调，不自行retry。若实现需要foreign source、raw frame持久化、第二DTO/Store/ledger、Usage source或修改call-model，立即停止并回设计。回滚只移除本WO allowlist实现，不动04-025或其他accepted工作。

## 9. 开工顺序

1. 实现canonical result validator、decoder与digest literal；2. 实现唯一finished-artifact validator及forged graph tests；3. 实现共享private projection、mapper/chunk与writer receipt boundary；4. 跑OpenAI/Anthropic→真实ResultResource组合及recovery/drift counts；5. focused→strict→architecture/API/docs/diff；6. fresh A级review；7. 主Session验收后再同步029/roadmap与checkpoint。

## 10. 验收结果

225个focused行为测试通过，覆盖OpenAI/Anthropic production transition→decoder→writer→真实ResultResource Application、三terminal、begin/publish response-loss、replay/drift、forged state/artifact/foreign snapshot、四组digest literal、完整上限与增量CPU边界。strict typecheck、architecture、API baseline、docs与diff均通过；fresh A级review最终`Blocker/P1/P2 = 0/0/0`。本WO达到`internal_implemented + production consumer组合证据`，只关闭029的canonical Provider artifact前置，不声称Usage、029 composition、public或Runtime已完成。
