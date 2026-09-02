# WO-ITEM-03-026 Provider protocol module-local core 与 attachment registry dependency inversion

> 本 WO 是 R-D Model 主链整理的第二份生产切片。它把 Resolution 与 ModelCall 共同依赖的 canonical Provider protocol、Provider Adapter Port 和 Registry Port 收进 module-local core，并把 ITEM-06 attachment registry 实现归 adapter；不迁 Resolution/ModelCall 全链，不改变 wire、stream、attachment 或 public 行为。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-026` / `CTR-ITEM-03-082` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh implementation correction review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-03-001`、`001-A`、`001-B`、`010-E/F/G/I`、`WO-ITEM-03-025`均`done/accepted`；025 post-accept import correction已checkpoint |
| 后继 | Model Resolution core dependency inversion；其后ModelCall/Network/Usage纵向链 |
| 迁移分类 | `直接迁移 + 适配复用`；复用既有生产代码、ITEM-06 registry与全部fixture，vendor copy=`0` |
| 风险等级 | `A`：canonical wire/stream Port、attachment lease identity与Runtime callback边界同时受影响；fresh scoped review必须Blocker/P1=`0/0` |
| 完成等级 | `功能可用 / internal_implemented`：真实Provider protocol与registry adapter可执行；不激活新的package/Runtime能力 |

## 1. 功能与目标

Catalog core完成后，Model的Provider protocol仍横跨flat `domain/canonical-model.ts`、`ports/provider-adapter.ts`与`application/provider-adapter-registry.ts`。其中registry文件把稳定interface和依赖`kernel/admin/attachment-registry.ts`的实现混在一起，导致Resolution下一刀要么从core反向读取flat Application，要么把Admin实现带进core。

本刀建立最小完整闭包：canonical request/wire/event/result归core Domain；ProviderAdapter与ProviderAdapterRegistry归core Ports；registry实现归Model adapter；三个built-in adapters与一个shared adapter core（共四个production files）、四个prepared-attempt consumer与Resolution consumer统一改从explicit core index消费。完成后Provider protocol core不依赖Admin/Host/Storage/Composition，Resolution具备合法的Model-owned attachment Port前置。

## 2. 必要背景与系统边界

目标生产结构：

```text
packages/sdk/src/model/
├── core/
│   ├── domain/canonical-model.ts
│   ├── ports/provider-adapter.ts
│   ├── ports/provider-adapter-registry.ts
│   └── index.ts
└── adapters/
    ├── provider-adapter-registry.ts
    ├── openai-chat-completions-core.ts
    ├── openai.ts
    ├── openai-compatible.ts
    └── anthropic.ts
```

旧`model/domain/canonical-model.ts`、`model/ports/provider-adapter.ts`、`model/application/provider-adapter-registry.ts`物理删除且不保留re-export shim。不开空`extensions/`或`testing/`。

非目标：不迁`domain/resolution.ts`、`application/resolve-model.ts`本体、`call-model.ts`、Credential、Model input、Usage、Structured Output、Model Network Host Port、Tauri/Rust/Host/Storage；不修改package manifest、API Report baseline、Runtime composition、`facadeBound`、public capability或fixture expected值；不清零仍由后继拥有的Model顶层SCC。

## 3. 架构位置与调用链

```text
ModelCall / Resolution same-module consumer
→ model/core/index.ts
→ core/ports/provider-adapter[-registry].ts
← adapters/provider-adapter-registry.ts
→ ITEM-06 ExecutableAttachmentRegistry

Canonical request
→ core/domain/canonical-model.ts
→ core/ports/provider-adapter.ts
← built-in Provider adapter
→ deterministic wire request / ordered canonical events / result
```

- Core exact依赖只允许Model core自身、`kernel/core/**`、`kernel/identity.ts`、`kernel/sha256.ts`与`kernel/contract-schema.ts`。最后一项只提供accepted `CompiledJsonSchemaV1` stable seam，不泛化为任意Kernel依赖。
- `ProviderAdapterRegistry`与`ProviderAdapterUseLease`的声明唯一owner是`core/ports/provider-adapter-registry.ts`；`createProviderAdapterRegistry`实现唯一owner是`adapters/provider-adapter-registry.ts`。
- Registry adapter只捕获Runtime composition注入的同一个ITEM-06 registry receiver及三方法，保持原adapter object identity；不得重读、bind、decorate、cache或创建第二registry。
- Admin attachment registry只允许adapter消费。Core不得依赖Admin、Host、Storage、Composition、Model adapter/public/testing/extensions或foreign Application。
- 模块外production consumer不得deep-importModel core子层。本刀新增的Provider core target exact set为`core/domain/canonical-model.ts`、`core/ports/provider-adapter.ts`、`core/ports/provider-adapter-registry.ts`；所有Model非core production consumer必须经explicit core index消费这三项，不得deep-import其子层。该门不泛化为提前搬迁025后仍由后继拥有的`core/domain/model.ts|provider.ts` same-domain直接消费者。

## 4. 技术逻辑

允许创建、移动或修改的生产文件：

```text
packages/sdk/src/model/core/domain/canonical-model.ts
packages/sdk/src/model/core/ports/provider-adapter.ts
packages/sdk/src/model/core/ports/provider-adapter-registry.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/provider-adapter-registry.ts
packages/sdk/src/model/adapters/{anthropic,openai-chat-completions-core,openai-compatible,openai}.ts
packages/sdk/src/model/application/{prepared-attempt-request-prepare,prepared-attempt-intent-network-prepare,prepared-attempt-intent-profile-prepare,prepared-attempt-network-host-prepare,resolve-model}.ts
```

允许同步ITEM-03 current README/plan/contract/behavior、本WO、accepted后的roadmap，以及下列测试：`model-core-boundary`、`provider-contract`、三个built-in adapter test、`model-resolution`、`model-resolution-p0-api`、四个prepared-attempt test。fixture只读，禁止修改`packages/sdk/test/fixtures/item-03/**`。

禁止修改Catalog/Credential registration、Model Admin adapter、Resolution/ModelCall/Usage/Network行为文件、Host/Storage/Composition/Rust、package/export manifest、API baseline与其他Item设计。不得新增Map、WeakMap、Store、ledger、mutex、callback cache、compat shim、第二attachment owner或source checksum状态源。

## 5. Contract

### CTR-ITEM-03-082

- **Surface：** source-internal `model/core/index.ts`显式named export canonical Provider protocol、`ProviderAdapter`、`ProviderAdapterRegistry`与lease types；registry factory只从`model/adapters/provider-adapter-registry.ts`提供，不进入package public surface。
- **输入 / 输出：** `CanonicalModelRequest`、Provider wire request/frame、event/result/failure、ProviderAdapter六成员、五个stream phase、registry `attach/resolveUseLease/detach`与receipt/lease/ref/digest shape逐字段保持CTR-ITEM-03-001原值。
- **身份 / 并发 / 恢复：** original adapter object identity、captured ITEM-06 receiver/method identity、same-identity replay、detach receipt guard、ABA与已签lease不追溯撤销保持不变。Restart仍必须从durable binding exact reattach；protocol不得自动重放结果不确定的dispatch。
- **稳定错误：** `PROVIDER_INVALID|PROVIDER_VERSION_CONFLICT|PROVIDER_CAPABILITY_INVALID|ATTACHMENT_MISSING|ATTACHMENT_MISMATCH`逐码不变。wire body/header/frame、SSE、usage、terminal、cancel和failure redaction bytes不变，不泄漏secret/raw body/header。
- **Mock / 消费方：** real ITEM-06 attachment registry、scripted adapter/stream、OpenAI/Anthropic/OpenAI-compatible built-in adapters；Resolution与四个prepared ModelCall consumer。Mock继续共享validator/state/error，但不声称真实network、secret或Host安全。
- **能力：** 本刀只改变source topology；`@prologue/sdk/model`、API Report、Runtime capability matrix与clean-installed consumer结果不变。Resolution、ModelCall和live network成熟度不得因本刀升级。
- **版本：** topology revision`2`；Provider protocol/binding/registry schema与三个built-in adapter版本不变。新增旧路径shim、第二registry/decoder或改变上述Contract均须Contract review。

## 6. 行为与边界

### BEH-ITEM-03-047

同一descriptor、adapter object、registry schedule、canonical request、wire frame/cancel schedule与failure输入，在重组前后必须产生逐字段相同的binding、attachment receipt/use lease、wire request、canonical event/result/failure与稳定错误。Build metadata、malformed/accessor/Proxy、identity mismatch、detach/reattach ABA、restart missing、frame gap/reorder/duplicate/overflow、cancel/finish race继续在原触点fail closed；已签lease不追溯撤销。路径迁移不能产生第二parser、registry、state、terminal或retry，也不能激活public/Runtime/network能力。

## 7. 验收

Focused基线为`11 files / 125 tests`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-03/provider-contract.test.ts \
  packages/sdk/test/item-03/openai-adapter.test.ts \
  packages/sdk/test/item-03/anthropic-adapter.test.ts \
  packages/sdk/test/item-03/openai-compatible-adapter.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts \
  packages/sdk/test/item-03/model-resolution-p0-api.test.ts \
  packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts \
  packages/sdk/test/item-03/prepared-attempt-intent-network-prepare.test.ts \
  packages/sdk/test/item-03/prepared-attempt-intent-profile-prepare.test.ts \
  packages/sdk/test/item-03/prepared-attempt-network-host-prepare.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
```

Strict TypeScript必须覆盖全部`model/core/**/*.ts`、registry/built-in adapters、四个prepared consumer、`resolve-model.ts`与topology/provider/resolution tests，并证明不存在悬空module edge。执行者可在shell中展开这个已冻结集合，但不得排除报错文件或放宽compiler option：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/model/core/index.ts \
  packages/sdk/src/model/adapters/provider-adapter-registry.ts \
  packages/sdk/src/model/adapters/anthropic.ts \
  packages/sdk/src/model/adapters/openai-chat-completions-core.ts \
  packages/sdk/src/model/adapters/openai-compatible.ts \
  packages/sdk/src/model/adapters/openai.ts \
  packages/sdk/src/model/application/prepared-attempt-request-prepare.ts \
  packages/sdk/src/model/application/prepared-attempt-intent-network-prepare.ts \
  packages/sdk/src/model/application/prepared-attempt-intent-profile-prepare.ts \
  packages/sdk/src/model/application/prepared-attempt-network-host-prepare.ts \
  packages/sdk/src/model/application/resolve-model.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  packages/sdk/test/item-03/provider-contract.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Topology gate必须以TypeScript AST + module resolution提供以下可执行证明：

1. 三条legacy source不存在；全部Model production与本刀direct scoped tests中，旧specifier、旧resolved target和unresolved edge均为0。
2. Core resolved dependency只落入closed exact allow set；foreign production deep import所有Model core子层为0。对本刀三个Provider core target，扫描全部Model非core production source，任何直接resolved edge均失败，唯一允许入口是`model/core/index.ts`。
3. `ProviderAdapterRegistry`、`ProviderAdapterUseLease` declaration location exact为`core/ports/provider-adapter-registry.ts`；`createProviderAdapterRegistry` declaration及registry adapter exported factory exact为`adapters/provider-adapter-registry.ts`且只一份。
4. `kernel/admin/attachment-registry.ts`在Model production内的resolved importer exact只有新registry adapter；Model production中`createExecutableAttachmentRegistry`调用为0。Registry adapter不得含Map/WeakMap/Store/ledger/cache/mutex或第二state constructor。
5. 至少为same-module Provider core deep import、旧production/test import、重复/异名exported factory与第二state各提供代表mutant并验证non-zero；既有static/export/import-equals/dynamic/require/unresolved mutants继续通过。

Core index仍须explicit named export且不export adapter/public/testing。上述oracle与strict gate共同证明所有真实consumer已同步，不能只靠review或source字符串spot-check。

RC build与clean consumer按`WO-ITEM-03-025`同一exact coordinator规则执行，build id改为`item-03-provider-core`。Builder须`status:"verified"`；consumer须离线安装candidate，21个public specifier resolution/declaration通过，已有implemented行执行通过，unavailable行保持not_applicable，外部root最终`lstat=ENOENT`。本刀production composition smoke为N/A；real ITEM-06 registry行为测试是内部生产实现证据。

Definition of Done：focused不低于125 tests、ITEM-03 full不低于674 tests；strict、architecture、API、docs、diff、RC clean consumer全绿；三条flat source和所有真实consumer旧路径清零；core无Admin/Host/Storage/Composition反向边；registry interface/factory/attachment owner唯一；fresh review Blocker/P1=`0/0`。

## 8. 失败与恢复

如果实现需要改变wire/stream bytes、Provider error、attachment receipt/lease identity、callback object identity、cancel/terminal顺序、public/API/runtime capability或ITEM-06 owner，立即停止并回到Contract review。失败不能靠旧路径shim、scanner exemption、second registry/cache、cast-through raw Admin DTO或弱化fixture恢复绿色。未accepted前不更新roadmap、不创建checkpoint。

## 9. 开工顺序

1. 先原子移动canonical protocol与ProviderAdapter Port，建立registry Port并扩展explicit core index。
2. 把旧registry实现移入adapter，改为从core Port取interface/type，保持ITEM-06 receiver/方法/adapter identity。
3. 同步三个built-in adapters、一个shared adapter core、四个prepared consumer、Resolution consumer与全部测试旧路径；删除三条legacy source，无shim。
4. 加强topology/owner gate，跑focused、ITEM-03 full、strict、architecture/API/docs/diff和RC clean consumer。
5. fresh scoped review清零Blocker/P1，由主Session同步accepted状态、roadmap并精确checkpoint。

## 10. 验收记录

2026-08-25 已完成实现并验收。Canonical Provider protocol、ProviderAdapter Port与ProviderAdapterRegistry Port已进入真实Model core；registry implementation归`model/adapters/provider-adapter-registry.ts`。三条旧flat source已删除且无shim；三个built-in adapters、一个shared adapter core、四个prepared consumer、Resolution consumer与direct tests均改从explicit core index消费。Registry interface/use lease、factory、ITEM-06 attachment importer与runtime export各只有一个owner；core对Admin/Host/Storage/Composition的反向依赖为0。

最终证据：focused `11 files / 132 tests`、ITEM-03 full `61 files / 681 tests`、direct strict TypeScript、architecture、API baseline、docs、diff、RC build与canonical external-root clean-installed consumer均通过；21个public specifier resolution/declaration通过，外部root清理后`lstat=ENOENT`。Fresh implementation review发现的runtime factory alias、export alias与second state oracle P1已补exact type-only import、完整runtime export及constructor mutants并复核关闭；最终Blocker/P1/P2=`0/0/0`。本切片只达到Provider protocol `internal_implemented`，不代表Resolution、ModelCall、live network或公开Runtime composition完成。
