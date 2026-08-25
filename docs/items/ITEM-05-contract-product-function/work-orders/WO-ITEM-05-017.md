# WO-ITEM-05-017 Function prepare core consolidation

> 把既有 ProductFunction prepare Domain/Application 全部归入 Function module-local core，并把错放在 generic Admin 下的三个 ProductFunction 专用 freeze owner 归还 Function；通过 Function-owned 窄 Port 接入 Admin freeze service。除统一 ExactRef 边界校验外，本刀只做 owner、依赖方向与物理分包整理，不改变 007/008 已验收状态机、public/Port Contract、wire、digest、安全或能力成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-017` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 执行阻塞 | 无；revision 1复核发现1 Blocker/3 P1，revision 2逐项修正后第三轮fresh scoped A级设计复核 `Blocker/P1/P2=0/0/0` |
| 验收状态 | `accepted`；fresh scoped A级实现终审 `Blocker/P1/P2=0/0/0` |
| 直接前置 | `WO-ITEM-05-016 done/accepted`；既有 007 prepare 微切片及 ITEM-06 005-A/B/C 均 `done/accepted` |
| 后继 | Function prompt/run 与 prepared-attempt core consolidation；之后继续全项目 active module cleanup；M2 仍冻结 |
| 迁移分类 | `机械归位 + owner correction + 内部 Port dependency inversion + ExactRef convergence + context delegation`；vendor copy=`0` |
| 风险等级 | `A`：跨 ITEM owner correction、内部 freeze Port、ExactRef、prepare/recovery/idempotency |
| 完成等级 | `功能可用 / internal_implemented`；不新增 composition/public capability |

## 1. 功能与目标

当前 Function prepare 仍散落在 `function/domain` 23 个文件、`function/application` 36 个文件，共 59 个 flat production source、约 13928 行。它们没有 SCC，但有 94 个 Function 内 production consumer、213 条 import edge；68 个 direct test、128 条 import edge、364 个测试。另有三个 ProductFunction 专用实现错放在 `kernel/admin/prepare-freeze-{plan,entries,persist}.ts`：plan/entries 是 Function prepare Domain，persist 是 Function 对“先冻 Function、再冻 Contract”的业务编排，不属于 generic Admin core。

本刀原子迁移 59 个 prepare source与上述三个 owner，建立真实 `function/core/{domain,application,ports}` prepare 闭包；所有真实消费者同刀换向，不保留旧 deep-import shim。20个Application当前type-import Session/Model public receipt，revision 2以Function-owned窄dependency Port + opaque/generic result解除，不复制外域receipt owner。accepted 后旧 62 条 source path、47个legacy ExactRef owner、core→foreign public/Admin reverse edge和 ProductFunction-specific generic Admin owner均为 0。

## 2. 必要背景与系统边界

本刀只整理016 accepted后的Function prepare闭包。外域Session、Model与generic Admin继续拥有自己的receipt、Application和状态机；Function只声明自己所需的窄Port，不复制这些owner，也不修改其实现。

非目标：不重写或合并 `prepare-product-function` / gate / resume / bind / halt 等高层状态机，不改变 stage、错误优先级、重试、恢复、idempotency 或 receipt；不搬 prompt/run/prepared-attempt 文件，只更新其 import；不新增 public export、composition、fixture、extension/testing空目录；不解冻 007～015父页或 M2。

## 3. 架构位置与调用链

精确归位：

```text
function/domain/prepare-*.ts
  → function/core/domain/prepare-*.ts
function/application/prepare-*.ts
  → function/core/application/prepare-*.ts
kernel/admin/prepare-freeze-{plan,entries}.ts
  → function/core/domain/prepare-freeze-{plan,entries}.ts
kernel/admin/prepare-freeze-persist.ts
  → function/core/application/prepare-freeze-persist.ts

+ function/core/ports/prepare-dependencies.ts
+ function/core/ports/prepare-freeze.ts
function/core/index.ts
  → 增加本刀 exact named projection
```

`prepare-dependencies.ts`定义13个method-specific窄Port：`beginProductFunctionPreparation`、`projectProductFunctionPreparationCancelledSignal`、`cancel`、`readProductFunctionPreparationLiveSignal`、`readProductFunctionPreparationDeadlineClock`、`checkProductFunctionPreparationDeadline`、`failProductFunctionPreparation`、`finalizeProductFunctionPreparationBinding`、`recoverPreparedInput`、`writePreparedInput`、`inspectProductFunctionPreparation`、`resolve`、`recordProductFunctionPreparationStage`。14个base/assembler Application直接消费它们；6个foreign-receipt context文件只把同一result generic委托给本地base；其余4个freeze/recover context同样只委托本地base，不声明第二份foreign dependency Port。Session/Model具体receipt保持外域owner；Function只用opaque/generic result，exported factory/Port名称、方法名、参数与运行时结果不变，internal interface只增加默认泛型且不进入package public/API。不得创建一个要求所有Session方法的万能Port。

所有generic factory按同一可实施模板冻结；typed overload负责推导concrete receipt，unknown overload保留hostile factory输入的运行时校验：

```ts
interface PrepareBeginDependencyPort<R> {
  beginProductFunctionPreparation(input: unknown): Promise<R>;
}
interface ProductFunctionPrepareBeginPort<R = unknown> {
  beginPreparation(input: unknown): Promise<R>;
}
export function createProductFunctionPrepareBegin<R>(
  input: Readonly<{ operationBegin: PrepareBeginDependencyPort<R> }>,
): ProductFunctionPrepareBeginPort<R>;
export function createProductFunctionPrepareBegin<R = unknown>(
  input: unknown,
): ProductFunctionPrepareBeginPort<R>;
```

只有Function确实读取的字段定义本地observation：live-signal只观察`{signal:AbortSignal}`；deadline-clock只观察`{startedAtMonotonicMs:number,expiresAtMonotonicMs:number,clockFingerprint:string}`。其余`OperationMutationReceipt`、cancelled/deadline-check/inspect、prepared-input write/recover与Model resolution均作为generic result原样透传。Session/Model现有service按TypeScript structural typing实现这些Function Port；当前没有production composition owner，因此本刀不制造无真实consumer的转发adapter。

`prepare-freeze.ts` 是 Function-owned internal seam，拆开freeze-only与read-only，不能因统一边界收紧既有factory/fake：

```ts
type ProductFunctionPrepareFreezableKindV1 = "product-function" | "contract";

interface ProductFunctionPrepareFreezeResourceV1<K extends ProductFunctionPrepareFreezableKindV1> {
  readonly ref: ExactRef<K>;
  readonly expectedFingerprint: `sha256:${string}`;
}

interface ProductFunctionPrepareFreezeOnlyPortV1<
  K extends ProductFunctionPrepareFreezableKindV1,
  Receipt = unknown,
> {
  freeze(input: {
    readonly sessionRef: ExactRef<"session">;
    readonly operationRef: ExactRef<"operation">;
    readonly resources: K extends "product-function"
      ? readonly [ProductFunctionPrepareFreezeResourceV1<"product-function">]
      : readonly [ProductFunctionPrepareFreezeResourceV1<"contract">, ProductFunctionPrepareFreezeResourceV1<"contract">];
    readonly capabilityContextDigest: `sha256:${string}`;
    readonly idempotencyKey: string;
  }): Promise<Receipt>;
}

interface ProductFunctionPrepareReadOnlyPortV1<Receipt = unknown> {
  readBundle(input: {
    readonly bundleRef: ExactRef<"frozen-resource-bundle">;
    readonly expectedReceiptDigest: `sha256:${string}`;
    readonly sessionRef: ExactRef<"session">;
    readonly operationRef: ExactRef<"operation">;
    readonly capabilityContextDigest: `sha256:${string}`;
  }): Promise<Receipt>;
}
```

core不得复用或import `kernel/admin/FrozenResourceReceipt`；各Application/factory以result generic保留调用处具体receipt。`prepare-function/contract-freeze`与两个persist依赖只要求freeze-only；两个recover只要求read-only；只有真实同时消费两者的组合方才允许intersection。现有Admin freeze service按structural typing实现Port；本刀无production composition，不新增unused adapter。Application factory仍只capture自身所需own-data method，以`.call(originalHost, same frozen payload)`恢复receiver并保持调用次数、fulfilled receipt object identity，以及既有stable coded-error同对象rethrow/uncoded-error site-specific mapping；Promise identity不属于accepted Contract，不新增保证。不生成digest、不排序、不重试、不碰Store/Clock。factory输入非法仍为`RUNTIME_OPTIONS_INVALID`；既有prepare call非法按原site错误，本刀不借owner迁移改code。

`prepare-freeze-persist` 保留既有顺序：Function freeze 成功后才调用 Contract freeze；Function 失败时 Contract call=0；same-key replay仍各调用 Port一次，真正去重由 generic Admin owner完成。capability digest继续只由 prepare factory注入。read recovery只走 `readBundle`，不得 fallback 到 `freeze`。

## 4. 技术逻辑

39 个旧Admin helper importer统一消费 `kernel/core/index.ts#decodeExactRefV1`；需要 canonical bytes 时使用 checked encoder。另有8个高层`prepare-product-function{,-gate,-bind,-bind-persist,-resume,-halt,-binding-project,-outcome}.ts`的local `readRef` owner同刀删除并按调用点传入expected kind。caller ref不要求原对象 frozen，合法 plain object被投影为 fresh frozen ExactRef。wrong kind、missing/extra/symbol/accessor/hidden key、非法/空/超长/unpaired-surrogate id必须保持调用点既有error或deterministic fallback，并在该分支后续SHA/Port/dependency前失败。合法输入的 canonical bytes、digest、ref字段和调用顺序不变。

错误族保持：digest producer非法=`FUNCTION_PREPARE_INPUT_INVALID`且 SHA=0；binding projector非法=`CONTRACT_MISMATCH`；普通 prepare Application非法=`FUNCTION_PREPARE_INPUT_INVALID`且 dependency=0；迁入的 plan/entries/persist仍=`ADMIN_INPUT_INVALID`。stage fact expected kind固定：function/contract bundle=`frozen-resource-bundle`、input=`result-resource`、model=`model-resolution-receipt`，operation/attempt各为自身kind。八个高层reader逐文件冻结：

| 文件 | invalid / fallback | 调用边界 |
|---|---|---|
| `prepare-product-function.ts` | begun operation=`RESOURCE_NOT_FOUND`；begun attempt、mutation/final ref=revision+1 fallback；function/contract/input resource分别=`RESOURCE_INVALID`/`RESOLUTION_DENIED`/`RESOURCE_UNAVAILABLE` | fatal失败点后freeze/recover/model/stage/finalize=0；fallback继续原流程 |
| `prepare-product-function-gate.ts` | inspect/stage ref=`RECONCILIATION_REQUIRED`；resource同上；mutation ref fallback | 失败点后recovery/新副作用=0 |
| `prepare-product-function-bind.ts` | 与gate相同 | 失败点后recovery/compiler/finalize=0 |
| `prepare-product-function-bind-persist.ts` | gate规则；claimed resource=`RECONCILIATION_REQUIRED`；compile session/operation/attempt=`FUNCTION_PREPARE_INPUT_INVALID`；mutation ref fallback | claimed/compile失败后compiler或finalize=0 |
| `prepare-product-function-resume.ts` | inspect/stage ref=`RECONCILIATION_REQUIRED`；resource同base；mutation ref fallback | 失败点后recovery/新副作用=0 |
| `prepare-product-function-halt.ts` | inspect operation/attempt=`RECONCILIATION_REQUIRED` | cancel=0 |
| `prepare-product-function-binding-project.ts` | input-resource ref=`FUNCTION_PREPARE_INPUT_INVALID`；stage ref=`RECONCILIATION_REQUIRED` | 前者inspect=0；后者inspect已发生但compiler=0 |
| `prepare-product-function-outcome.ts` | inspect/binding/input-resource ref=`RECONCILIATION_REQUIRED` | inspect已发生；无后续dependency |

失败点之后的新调用为0，失败点之前已发生的调用不回滚；deterministic fallback不属于失败分支。不得用新通用decoder改写site-specific error priority。

10 个 `*-context` 文件保留 accepted symbol、输入输出和物理文件，但完成自身 context closed validation后，恰好委托对应 base Application一次：deadline-check、record-stage、finalize-binding、function-freeze、contract-freeze、input-write、model-resolve、function-recover、contract-recover、input-recover。context非法时 base/dependency=0；合法时结果identity与底层错误不变。不得创建第二套通用 context decoder或让 wrapper直接持有外部 Port。

`function/core/index.ts`只 exact named 投影全部迁入的 exported declarations与新增 Port；core内部继续 relative import，不经 index 自引。Function core禁止 import `function/adapters|public|testing|composition`、`kernel/admin`、Host/Storage/Provider。prompt/run/prepared-attempt文件只能作为 import consumer，不在本刀改变逻辑。

## 5. Contract

### CTR-ITEM-05-174

- **Surface：** 本WO执行`CTR-ITEM-05-174`与`BEH-ITEM-05-019`；ITEM-06 `CTR-ITEM-06-012/013/014`只保留accepted行为并纠正current物理owner。Function prepare只从`function/core/index.ts`做internal named projection，不新增package public/API。
- **输入 / 输出：** §3的13个method-specific generic dependency Port、freeze/read-only Port与factory overload保持现有方法、payload、concrete receipt、receiver和调用次数；§4的47-site ExactRef与十个context delegation保持既有stage、digest、fallback、idempotency和恢复。
- **稳定错误：** factory invalid=`RUNTIME_OPTIONS_INVALID`；普通prepare、binding、freeze plan/entries/persist及八个高层reader严格按§4现有site-specific error/fallback；coded error同对象rethrow，uncoded error按site映射；不泄raw cause。
- **Mock / 消费方：** §6冻结94个production consumer、68个ITEM-05 direct tests、3个ITEM-06 owner tests、新增topology test与016既有Function core boundary test的stale truth更新；Session/Model/Admin现有service结构化实现Function Port，不新增unused adapter或第二receipt owner。
- **版本：** topology revision=`1`；internal generic revision=`1`；public/API/wire/schema/digest/fixture/capability maturity不变。恢复旧路径、core foreign-public/Admin边、第二decoder/owner或收紧factory dependency为breaking。

## 6. 行为与边界

Production allowlist：上述62条现有source、两个新core Port、`function/core/index.ts`，以及94个current consumer（`run-function.ts`与run begin/fence共3文件/8边、75个prepared-attempt/168边、14个prompt/35边、`function/ports/run-function.ts`与`function/public/product-function-p0-partial.ts`各1边）；consumer只换import。八个高层reader只允许decoder/import与必要类型改动，不改control flow。Test allowlist：`packages/sdk/test/item-05/prepare-*.test.ts` 62文件，加`product-function-p0-partial`和run begin/fence/prompt-build/prompt-write/prompt 6文件；ITEM-06三份prepare-freeze test；新增`function-prepare-core-boundary.test.ts`；更新016既有`packages/sdk/test/item-05/function-core-boundary.test.ts`的stale source/index truth，使其保留原catalog/Admin/attachment gates并接受017 prepare core。Docs allowlist：ITEM-05 README/plan/contract/behavior/本WO，ITEM-06 README/contract/behavior current owner correction，以及主Session串行更新的GOAL/roadmap；ITEM-06 plan已有generic owner inversion，无需修改。

禁止修改 fixture 内容、public/package exports/API baseline、007～015父页状态、Kernel generic Admin freeze service/Store/Clock、Host/Storage/Provider、其他 Item 产品实现。历史 accepted WO 保留旧路径作为历史，不回写。

## 7. 验收

实现后至少运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-05/prepare-*.test.ts \
  packages/sdk/test/item-05/{product-function-p0-partial,run-product-function-begin,run-product-function-fence,run-product-function-prompt-build,run-product-function-prompt-write,run-product-function-prompt}.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06/prepare-freeze-{plan,entries,persist}.test.ts \
  packages/sdk/test/governance/function-prepare-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05 packages/sdk/test/governance/function-p0-surface.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/{app-data-record,app-data-record-migration,app-data-compatibility,app-data-repair,collection-registry,secure-record-commit,app-data-batch}.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh repository-external root>' --build-id item-05-017-function-prepare-core
node scripts/test-clean-consumer.mjs --candidate-root '<same root>' --candidate-build-id item-05-017-function-prepare-core --candidate-locator-ref '<builder locator>'
```

本刀成熟度仍为`internal_implemented`且没有独立production composition owner，因此额外Function production smoke=`N/A`；当前production门为完整ITEM-05 behavior与RC clean-installed 21-specifier consumer，不得用不存在的smoke命令伪造证据。

DoD：旧59 flat prepare source/path/shim=0；旧三个`kernel/admin/prepare-freeze-*` source/current import=0；20个core→Session/Model public type-import=0；Function core→foreign public/Admin/Host/Storage/Provider=0；39个Admin helper importer与8个local reader owner清零；10个context wrapper直接外部Port调用=0且各有invalid base/dependency=0、legal base=1 mutant；94个production consumer、68个direct test与3个ITEM-06 test全部换向；高层状态机除decoder/import/type外control-flow diff=0；Function无新增SCC；API digest不变；fresh scoped A级设计与实现review Blocker/P1=0。任一Contract、状态机、错误/fallback优先级、digest、fixture或public API需要改变时，停止实现并回到设计。

验收结果（2026-08-26）：prepare focused=`68 files / 364 tests`，ITEM-06 owner + 新topology=`4 / 24`，ITEM-05 full + Function public surface=`339 suites / 925 tests`，ITEM-27=`7 / 99`，最终topology focused=`5 / 32`；fresh独立终审另跑topology/core-boundary/十个context=`12 / 63`。strict typecheck、architecture、write-owner、API baseline、docs/diff、RC builder与clean-installed 21-specifier consumer均通过；API digest保持`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`。fresh A级实现终审`ACCEPT`，Blocker/P1/P2=`0/0/0`。

## 8. 失败与恢复

若迁移中发现必须改变public/API、foreign receipt、prepare状态机、错误/fallback优先级、digest/fixture、Admin freeze算法或持久化恢复，立即停止并把WO退回`incomplete/blocked`。任一中间状态不得保留old/new双路径、partial core index或compat shim；未完成验收不得更新Item/roadmap为done。

## 9. 开工顺序

先建立两个Function core Port与generic factory类型闭包，再迁Domain、base Application和三个freeze owner；随后完成十个context→base委托与八个local reader纠偏，最后原子换向94个production consumer、68个direct tests和3个ITEM-06 tests并删除旧路径。通过focused/strict/architecture后再跑full、API、RC/clean和fresh A级实现review；Blocker/P1清零后才accepted并创建本地main checkpoint。
