# WO-ITEM-03-027 Model Resolution module-local core 与 freeze/Credential dependency inversion

> 本 WO 是 R-D Model 主链整理的第三份生产切片。它把完整 Resolution domain/application 与 Model-owned Ports 收进 module-local core，并把 Admin freeze、Credential inspect 与 raw trust-boundary decode 归 adapter；不迁 ModelCall/Network/Usage，不改变 ACT-008 行为、public Contract、状态机或安全语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-027` / `CTR-ITEM-03-083` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation correction review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-03-005/007/008/025/026`、`WO-ITEM-06-005`均`done/accepted` |
| 后继 | ModelCall/Network/Usage core纵向链；随后Session/Operation/ResultResource |
| 迁移分类 | `直接迁移 + 适配复用`；复用ACT-008、ITEM-06 freeze、Credential Admin、现有fixture与Catalog codec，vendor copy=`0` |
| 风险等级 | `A`：freeze/credential trust boundary、durable snapshot、response-loss/restart与Provider lease同时受影响 |
| 完成等级 | `功能可用 / internal_implemented`；无production value composition consumer，不激活package/Runtime能力 |

Fresh scoped correction review已达到Blocker/P1=`0/0`；本WO现为`ready / ready`。

## 1. 功能与目标

Catalog与Provider protocol完成core收口后，Resolution仍位于flat `model/domain` / `model/application`，直接import Kernel Admin freeze DTO、AdminSnapshot、Credential Application/Domain与Kernel Admin ExactRef。测试还维护第二套Model stored-record codec。继续沿现状组装会让core反向依赖Admin/Credential实现，并让同一Model row存在两个编码事实源。

本刀建立一个完整、可独立验收的Resolution闭包：Resolution纯规则和用例进入core；core只看Model-owned freeze/Credential Ports；两个adapter分别拥有raw Admin freeze和Credential inspect trust boundary；Catalog registration与freeze adapter共用唯一stored-record codec factory。旧三条Resolution flat source物理删除且不保留shim，全部真实消费者同刀更新。

## 2. 必要背景与系统边界

目标生产结构：

```text
packages/sdk/src/model/
├── core/
│   ├── domain/resolution.ts
│   ├── application/resolve-model.ts
│   ├── ports/model-resolution.ts
│   └── index.ts
└── adapters/
    ├── model-catalog-admin-registration.ts
    ├── model-resolution-freeze.ts
    └── model-resolution-credential.ts
```

删除：`model/domain/resolution.ts`、`model/application/resolve-model.ts`、`model/application/resolution-receipt.ts`。不开空`extensions/`或`testing/`，不保留re-export、deprecated alias或deep-import兼容壳。

非目标：不迁Credential lifecycle/Admin全链、ModelCall、resolved model input、Structured Output、Usage/Budget、Network Host、Tauri/Rust/Host/Storage、Session/Operation；除§6冻结的一条历史test-only codec误分类外，不修改fixture expected/caseId；不改package manifest、API Report baseline、Runtime capability matrix、`facadeBound`或public method集合；不把本刀误报为production composition已装配。

## 3. 架构位置与调用链

```text
public type facade / future composition
→ model/core/index.ts
→ core/application/resolve-model.ts
   → ModelAdminService Port
   → ModelResolutionFreezePort ← adapters/model-resolution-freeze.ts
   │                              → ITEM-06 createAdminFreezeService
   │                              → unique Model stored-record codec
   → ModelResolutionCredentialPort ← adapters/model-resolution-credential.ts
   │                                  → CredentialAdminService.inspect
   → ProviderAdapterRegistry Port ← provider registry adapter
→ ModelResolutionReceipt / prepared use lease
```

Core exact依赖只允许Model core自身与Kernel core/stable identity/SHA seams。Core不得resolved-import Kernel Admin、Host、Storage、Composition、flat Credential/Model source、adapter/public/testing/extensions或foreign Application。模块外production consumer不得deep-importResolution core子层，只能经`model/core/index.ts`或已冻结public/Port seam。

## 4. 技术逻辑

### 4.1 Core Port与Domain

`core/ports/model-resolution.ts`唯一声明以下完整closed Contract；所有input/output及nested ref/resource/array均为exact own data keys、plain deep-frozen值，`operationRef`有/无由两个union branch表达，不接受“optional但出现undefined”：

```ts
export type ModelResolutionDigest = `sha256:${string}`;

export type ModelResolutionFreezeInput =
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resources: readonly Readonly<{
        ref: ExactRef<"model">;
        expectedFingerprint: ModelResolutionDigest;
      }>[];
      capabilityContextDigest: ModelResolutionDigest;
      idempotencyKey: string;
    }>
  | Readonly<{
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resources: readonly Readonly<{
        ref: ExactRef<"model">;
        expectedFingerprint: ModelResolutionDigest;
      }>[];
      capabilityContextDigest: ModelResolutionDigest;
      idempotencyKey: string;
    }>;

export type ModelResolutionReadBundleInput =
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      capabilityContextDigest: ModelResolutionDigest;
    }>
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      capabilityContextDigest: ModelResolutionDigest;
    }>;

export type ModelResolutionResolveForUseInput =
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef?: never;
      resourceRef: ExactRef<"model">;
      capabilityContextDigest: ModelResolutionDigest;
    }>
  | Readonly<{
      bundleRef: ExactRef<"frozen-resource-bundle">;
      expectedReceiptDigest: ModelResolutionDigest;
      sessionRef: ExactRef<"session">;
      operationRef: ExactRef<"operation">;
      resourceRef: ExactRef<"model">;
      capabilityContextDigest: ModelResolutionDigest;
    }>;

export type ModelResolutionFrozenReceipt = Readonly<{
  bundleRef: ExactRef<"frozen-resource-bundle">;
  resources: readonly Readonly<{ snapshot: ModelCatalogSnapshot }>[];
  receiptDigest: ModelResolutionDigest;
}>;

export type ModelResolutionFrozenUse = Readonly<{
  snapshot: ModelCatalogSnapshot;
  useDigest: ModelResolutionDigest;
}>;

export interface ModelResolutionFreezePort {
  freeze(input: ModelResolutionFreezeInput): Promise<ModelResolutionFrozenReceipt>;
  readBundle(input: ModelResolutionReadBundleInput): Promise<void>;
  resolveForUse(input: ModelResolutionResolveForUseInput): Promise<ModelResolutionFrozenUse>;
}

export type ModelResolutionCredentialSnapshot =
  | Readonly<{ ref: ExactRef<"credential">; state: "ready"; providerId: string }>
  | Readonly<{
      ref: ExactRef<"credential">;
      state: "reauth_required" | "unavailable" | "deleted";
    }>;

export interface ModelResolutionCredentialPort {
  inspect(ref: ExactRef<"credential">): Promise<ModelResolutionCredentialSnapshot>;
}
```

不得import、alias或结构扩散`AdminFreezeService`、`FreezeExactInput`、`FrozenResourceReceipt`、`FrozenResourceUseLease`、`AdminSnapshot`、`CredentialAdminService`或flat `CredentialSnapshot`。Frozen Model snapshot必须复用现有Model-owned `ModelCatalogSnapshot`，不复制同形DTO。

`core/domain/resolution.ts`保留ACT-008全部closed parser、digest、capability和error语义；ExactRef decode/encoding切到`kernel/core`的`decodeExactRefV1` / `encodeCanonicalExactRefV1`。Core只映射Model/Provider自身稳定错误；raw Admin/Runtime/Credential error不得进入core。

### 4.2 唯一Model stored-record codec

`model-catalog-admin-registration.ts`具名导出一个仅供sibling adapter direct import的source-internal factory：

```ts
createModelCatalogStoredRecordCodec():
  CanonicalStoreCodec<AdminStoredRecord<"model", ModelCatalogDefinitionV1>>
```

它无参数并固定现有kind、registration version、snapshot codec ID/version、tombstone codec、definition canonical bytes和fingerprint重验。Model production中`createAdminStoredRecordCodec`调用与`admin-snapshot-model` literal各只有一个owner。唯一production consumers是Catalog registration与Resolution freeze adapter；只允许后者从该adapter文件direct import，不得由core barrel、composition、public或package export重新导出。删除`model-resolution.test.ts`中的`makeModelStoredRecordCodec`及其codec helper。

Catalog adapter同时具名导出唯一`decodeModelAdapterDependencyError` tagged Admin/Runtime structural decoder，Catalog mapping与freeze adapter共同消费；只允许sibling adapter direct import，不得由barrel/composition/public/package re-export。Freeze adapter可有自己的Resolution语义映射，但不得复制error object shape/policy decoder。Model Catalog snapshot投影复用该文件既有`projectModelCatalogPortSnapshot` sibling seam，不创建第二Model definition/snapshot decoder。

### 4.3 Freeze adapter

`createModelResolutionFreezeAdapter({owner,store,clock})`内部验证closed factory，调用唯一codec factory并固定组合：`resourceKind="model"`、`deletePolicy="preserve_frozen_snapshot"`、accepted `createAdminFreezeService`。Composition不得传raw freeze service或codec。

每个方法复制Model-owned input为Admin input，调用一次raw method，再完整closed decode raw输出后投影。必须验证plain/frozen exact own data keys、dense frozen arrays、session/operation/context/receipt digest与请求一致、bundle/resource refs、snapshot ref/fingerprint与请求对应、snapshot owner等于factory owner、definition可由Model parser接受、delete policy固定且无attachment。Use lease还验证bundle/resource/context/receipt cross-link与observed row；observed live/tombstone允许同ID较新revision，不错误要求等于frozen revision。Malformed/accessor/Proxy/extra/symbol/inherited/mutable/wrong-owner/alias一律`RECONCILIATION_REQUIRED`；accessor调用数为0。

错误映射固定为：

- `ADMIN_INPUT_INVALID|RUNTIME_OPTIONS_INVALID → MODEL_INPUT_INVALID`
- `IDEMPOTENCY_CONFLICT → IDEMPOTENCY_CONFLICT`
- `REF_STALE|RESOURCE_TOMBSTONED|FINGERPRINT_MISMATCH|RESOURCE_REVOKED → MODEL_REF_STALE`
- `RESOURCE_DISABLED|RESOLUTION_DENIED → MODEL_RESOLUTION_DENIED`
- `ATTACHMENT_MISSING → ATTACHMENT_MISSING`
- `ATTACHMENT_MISMATCH|ATTACHMENT_DUPLICATE → ATTACHMENT_MISMATCH`
- 其他合法或malformed/foreign/unknown Admin/Runtime error → `RECONCILIATION_REQUIRED`

### 4.4 Credential adapter

`createModelResolutionCredentialAdapter({credentials})`只捕获/bind一次`inspect`。它先完整验证raw Credential snapshot，再投影最小DTO：deleted exact两键；live exact六键，ref逐字段等于请求，state/provider/label/time均合法且对象冻结；之后才删除label/timestamps。Accessor/Proxy/extra/symbol/inherited/mutable/wrong ref/state/time/provider均reconciliation。

Credential error必须严格验证frozen `Error.prototype`、exact own descriptors、name/message/stack/code/retry/recovery与逐码policy。映射固定为：

- `CREDENTIAL_NOT_FOUND → CREDENTIAL_NOT_FOUND`
- `REAUTH_REQUIRED → REAUTH_REQUIRED`
- `CREDENTIAL_UNAVAILABLE → CREDENTIAL_UNAVAILABLE`
- `CREDENTIAL_INVALID → MODEL_INPUT_INVALID`
- `IDEMPOTENCY_CONFLICT → IDEMPOTENCY_CONFLICT`
- `CREDENTIAL_REVISION_CONFLICT|RECONCILIATION_REQUIRED → RECONCILIATION_REQUIRED`
- malformed/foreign/unknown → `RECONCILIATION_REQUIRED`

不得继续用宽松`readCode`或未验证的`isCredentialDomainError`跨Port猜错误。

### 4.5 修改范围

允许产品文件exact为：

```text
packages/sdk/src/model/adapters/model-catalog-admin-registration.ts
packages/sdk/src/model/adapters/model-resolution-freeze.ts
packages/sdk/src/model/adapters/model-resolution-credential.ts
packages/sdk/src/model/core/ports/model-resolution.ts
packages/sdk/src/model/core/domain/resolution.ts
packages/sdk/src/model/core/application/resolve-model.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/domain/resolution.ts                 # 删除
packages/sdk/src/model/application/resolve-model.ts         # 删除
packages/sdk/src/model/application/resolution-receipt.ts    # 删除
packages/sdk/src/model/public/resolution.ts
packages/sdk/src/model/public/model-resolution-p0-api.ts
packages/sdk/src/model/domain/model-call.ts
```

允许测试exact为：

```text
packages/sdk/test/item-03/model-resolution-adapters.test.ts # 新增
packages/sdk/test/item-03/model-resolution.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/item-03/model-resolution-p0-api.test.ts
packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts
packages/sdk/test/item-05/prepare-binding-compile.test.ts
packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts
packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts
packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts
packages/sdk/test/item-05/prepare-pipeline.test.ts
packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts
packages/sdk/test/item-05/prepare-product-function-binding-project.test.ts
packages/sdk/test/item-05/prepare-product-function-halt.test.ts
packages/sdk/test/item-05/prepare-product-function-outcome.test.ts
packages/sdk/test/fixtures/item-03/model-resolution-use-v1.json # 只改§6两字段
```

ITEM-05旧Resolution importer的真实数量是10份，全部已枚举；不得开放式增加测试路径。允许修改ITEM-03 current README/plan/contract/behavior、本WO与accepted后的roadmap。除`RES-NEG-binding-digest-drift`的`expectedCode/frozenResourceCount`外，所有fixture只读。

禁止修改其他production Item、Host/Storage/Composition/Rust、package/export manifest/API baseline、fixture bytes、Model/Provider/Credential产品Contract。不得新增Store、ledger、mutex、cache、retry、compat shim、第二codec/decoder/write owner或source checksum状态源。

## 5. Contract

### CTR-ITEM-03-083

- **Surface：** source-internal explicit `model/core/index.ts` named exports；两个adapter factory不进入package public surface；三条legacy source删除无shim。
- **输入 / 输出：** ACT-008 `resolve/prepareUse`、receipt/use shapes、canonical digest、37行行为与全部caseId/count/race不变；唯一corruption row按§6显式纠正历史test-only codec误分类。Port只收发Model-owned DTO。
- **稳定错误：** 十二个`ModelResolutionErrorCode`、retry/recovery与触发顺序不变；raw dependency error只在adapter严格decode并映射，unknown fail closed且无raw context。
- **Mock / 消费方：** real ITEM-06 freeze、Credential inspect、Provider registry adapter、38-row fixture；public type facade、ModelCall helper与ITEM-05 direct tests。Mock不替代Host/secret证据。
- **版本：** topology revision`3`；Model Catalog、Resolution receipt、Provider/Credential schema与package/API/runtime capability不变。

## 6. 行为与边界

### BEH-ITEM-03-048

同一输入、Catalog/Credential/attachment状态、freeze Store/Clock与race schedule在重组前后必须产生相同receipt、digest、resource count、use lease、call count和stable error，唯一例外是历史test-only codec误分类：`RES-NEG-binding-digest-drift`实际构造的是definition/provider digest与stored snapshot fingerprint不自洽的durable row。唯一production codec必须在freeze decode/roundtrip阶段先拒绝为`STORAGE_CORRUPT`，adapter投影`RECONCILIATION_REQUIRED (never,reconcile)`；该row `frozenResourceCount`从`1`纠正为`0`，F/C/A保持`1/0/0`，不得提交bundle、调用Credential/attachment或泄漏raw cause/context。其余37行逐字段不变。38-row`FX-ITEM-03-024`仍保持4 positive / 18 negative / 4 recovery / 12 concurrency，caseId/order/fault不变，正常exact/purpose bundle为1/2，Policy/authorize/dispatch/fence始终0。Response-loss、restart-before-reattach、purpose/model/credential/attachment races不变；validated Credential provider mismatch与runtime attachment drift继续覆盖`ATTACHMENT_MISMATCH`；无第二state、retry或durable truth。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-03/model-resolution-adapters.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts \
  packages/sdk/test/item-03/model-resolution-p0-api.test.ts \
  packages/sdk/test/item-03/model-call-options.test.ts \
  packages/sdk/test/item-05/prepare-binding-claimed-digests.test.ts \
  packages/sdk/test/item-05/prepare-binding-compile.test.ts \
  packages/sdk/test/item-05/prepare-binding-freeze-entries.test.ts \
  packages/sdk/test/item-05/prepare-binding-model-resolution.test.ts \
  packages/sdk/test/item-05/prepare-binding-schema-kind.test.ts \
  packages/sdk/test/item-05/prepare-pipeline.test.ts \
  packages/sdk/test/item-05/prepare-product-function-bind-persist.test.ts \
  packages/sdk/test/item-05/prepare-product-function-binding-project.test.ts \
  packages/sdk/test/item-05/prepare-product-function-halt.test.ts \
  packages/sdk/test/item-05/prepare-product-function-outcome.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/model/core/index.ts \
  packages/sdk/src/model/adapters/model-catalog-admin-registration.ts \
  packages/sdk/src/model/adapters/model-resolution-freeze.ts \
  packages/sdk/src/model/adapters/model-resolution-credential.ts \
  packages/sdk/src/model/public/resolution.ts \
  packages/sdk/src/model/public/model-resolution-p0-api.ts \
  packages/sdk/src/model/domain/model-call.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-03/model-resolution-adapters.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Topology/trust-boundary gate必须以TypeScript AST + module resolution证明：三条legacy source/old specifier/unresolved edge为0；Resolution core对Admin/Host/Storage/flat Credential/Application/adapter反向边为0；foreign production direct core sublayer import为0；Resolution domain/service/Ports与两个adapter factory各一个owner；stored codec factory/declaration、底层constructor call、codec literal与Model snapshot projector唯一；raw Admin/Runtime error decoder只一份且Catalog/freeze共同消费；raw Credential snapshot/error decoder只在Credential adapter。必须覆盖static/export/import-equals/dynamic/require、alias/default/export assignment、第二factory/codec/decoder/state及malformed DTO代表mutants。

`model-resolution-adapters.test.ts`最小矩阵必须逐项证明：freeze/readBundle/resolveForUse与Credential inspect四个方法的合法投影、exact input/output keys、receiver捕获/单次调用与call count；上述Admin/Runtime与Credential映射表每个合法code；每种raw DTO都覆盖accessor、throwing Proxy、extra、symbol、inherited/class与mutable等通用hostile shape，再按该DTO真实拥有的ref/digest/owner/session/operation/context/policy/attachment字段覆盖wrong cross-link，accessor调用数必须为0。不得以一个generic malformed case代替四个方法或逐码映射。

Focused不得少于现有Resolution/Provider baseline且新增adapter suite必须全绿；ITEM-03 full不得少于681 tests。`FX-ITEM-03-024`只允许`RES-NEG-binding-digest-drift.expectedCode=RECONCILIATION_REQUIRED`与`frozenResourceCount=0`两处纠正；caseId/order/category/input/seed/fault、其他37行、四组数量与Model resolution receipt digest字面值不得改变。Adapter suite须证明合法`STORAGE_CORRUPT→RECONCILIATION_REQUIRED`且无raw cause/context；topology gate须证明production codec唯一且未弱化。

RC build/clean-installed consumer使用外部canonical root：

```text
["node","scripts/build-sdk-rc.mjs","--scratch","<external root>","--build-id","item-03-resolution-core"]
["node","scripts/test-clean-consumer.mjs","--candidate-root","<same root>","--candidate-build-id","item-03-resolution-core","--candidate-locator-ref","<builder stdout literal>"]
```

同一coordinator替换真实绝对路径与locator，timeout各180s。Builder须`verified`；consumer离线安装candidate并通过21 public specifier resolution/declaration，implemented recipe继续通过、unavailable行保持not_applicable；清理后`lstat=ENOENT`。本刀production value composition smoke为N/A，不能据此升级maturity。

Definition of Done：focused、ITEM-03 full、strict、architecture、API、docs、diff、RC clean consumer全绿；三条旧source和真实consumer旧路径清零；core raw Admin/Credential边为0；codec/decoder/Port/factory owner唯一；fresh scoped implementation review Blocker/P1=`0/0`。

## 8. 失败与恢复

若实现需要改变Resolution receipt/digest/error、§6唯一纠偏之外的38-row fixture expected、freeze/Credential/Provider状态机、public/API/runtime capability、Host/Storage或Credential产品Contract，立即停止并回到Contract review。失败不得靠old-path shim、cast-through raw DTO、scanner exemption、第二codec/decoder或弱化closed validation恢复绿色。Raw response-loss/unknown仍进入reconciliation且不自动重放。未accepted前不更新roadmap、不创建checkpoint。

## 9. 开工顺序

1. 先提升唯一stored-record codec与shared raw Admin/Runtime decoder seam，Catalog focused保持绿色。
2. 创建Model-owned Resolution Ports与两个adapter，完成adapter hostile/mapping tests。
3. 原子移动Resolution domain/application进core，切换Kernel ExactRef seam并扩展explicit core index。
4. 同步public/ModelCall/ITEM-03/ITEM-05真实消费者，删除三条legacy source无shim。
5. 加强topology/trust-boundary mutants，跑focused、ITEM-03 full、strict、architecture/API/docs/diff与RC clean consumer。
6. Fresh scoped review清零Blocker/P1；主Session同步accepted状态、roadmap并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Resolution domain/application与Model-owned freeze/Credential Ports已进入真实`model/core`；Admin freeze与Credential inspect归两个adapter trust boundary。Catalog registration与Resolution freeze共用唯一production stored-record codec、Admin/Runtime decoder与snapshot projector，三条legacy flat source已物理删除且无shim，public、ModelCall与10份ITEM-05真实consumer已同步切换。

实现期确认`RES-NEG-binding-digest-drift`原历史test-only codec绕过了storage fingerprint重验；design revision 2仅把该row纠正为`RECONCILIATION_REQUIRED`与实际冻结数`0`，其余37 row、receipt、digest、race和调用次序保持不变。Fresh review发现的raw receipt `Object.hasOwn`异常泄漏P1已通过fail-closed `rawHasOwn`与freeze/readBundle四个null/throwing-Proxy回归关闭；最终Blocker/P1/P2=`0/0/0`。

最终证据：WO focused `15 files / 216 tests`、adapter trust-boundary matrix `123/123`、ITEM-03 full `62 files / 812 tests`、strict TypeScript、architecture、API baseline、docs、diff、RC build与canonical external-root clean-installed consumer均通过；21个public specifier resolution/declaration通过，implemented root/function/model/session执行通过，unavailable行保持`not_applicable`，外部root清理完成。本切片只达到Resolution `internal_implemented`，不代表ModelCall、Network、Usage或public Runtime composition完成。
