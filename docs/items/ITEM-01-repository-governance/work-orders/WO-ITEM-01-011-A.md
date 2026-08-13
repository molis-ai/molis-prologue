# WO-ITEM-01-011-A 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只读取本页列出的 current source、focused test/fixture 与只读 boundary inputs；不得从 ITEM-02 实现或聊天记录反推另一套 validator。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-011-A` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 前置 Work Order | `WO-ITEM-01-011` 已 `done/accepted` |
| 迁移分类 | `借鉴`（Adeptify handshake 的 closed/fail-closed 姿态）+ `全新实现`（package-internal plan validator）；不复制源码 |

## 1. 功能与目标

为 ITEM-02 lifecycle 提供唯一的 package-internal composition-plan authority seam：Runtime 在 adapter compare、Host handshake、attach、lease、migration 或 effect 之前，把 caller 提交的 plan 与 owner-authored module registry 交给 ITEM-01 校验；只有 closed shape、registry binding、dependency/15-row partition、merged Host requirements 与 `planDigest` 全部匹配时才得到 copied/deep-frozen plan。

本切片只解除 `WO-ITEM-02-007` 的 Blocker A。它不实现 ITEM-02 Runtime 拒绝、adapter compare、Host handshake 或 effect=0 计数；Blocker B 的 lifecycle catalog authority 也不在本 WO。

## 2. 必要背景与系统边界

实现前必须确认以下 current facts；任一不符即 `precondition_failed`，零产品写入：

- `docs/items/ITEM-01-repository-governance/contract.md` version `1.0.0-rc.30` 的 `CTR-ITEM-01-006`，以及 `behavior.md` version `1.0.0-rc.24` 的 `BEH-ITEM-01-013`。
- `packages/sdk/src/composition/capability-truth.ts` 已有 private `cloneRegistryCandidate` 与 `parsePlan`。`cloneRegistryCandidate` 通过 current source-owner `resolveRuntimePreset` 路径复用 registry shape/digest/dependency validation；`parsePlan` 已拥有 closed plan、registry binding、dependency closure、15-row partition、merged requirements 与 plan digest validation。两者不得搬家、复制或平行重写。
- `packages/sdk/src/composition/capability-presets.ts` 继续唯一拥有 `CapabilityCompositionError`、registry DTO、resolver 与 current registry getter；本 WO 对该文件零修改。
- `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json`、`packages/sdk/test/governance/capability-presets.test.ts` 是 accepted focused oracle。fixture 保持原 bytes；test 可复用其 synthetic/current registry、`MUT-003/004/007/008` 与 independent digest oracle。
- `packages/sdk/package.json`、`packages/sdk/src/package-info.ts`、`packages/sdk/test/fixtures/item-01/export-manifest.v2.json`、`api-report/@prologue-sdk.api.md` 只作为 source/public/API boundary 的只读输入。

唯一依赖方向是：

```text
ITEM-02 createRuntime preflight
→ ITEM-01 package-internal validateRuntimeCompositionPlan
→ ITEM-02 adapter compare
→ ITEM-02 Host handshake / truth / attach
```

ITEM-01 不得 import ITEM-02 lifecycle、adapter 或 Host Port。新 helper 可以被 ITEM-02 source-import，但不得从 `@prologue/sdk` root、任何 public subpath、package export map 或 API Report 暴露。

### Adeptify 两轮 xhigh 窄查结论

- 第一轮定位到 `adeptify-next/client-core/ts/sdk/host/tauri/index.ts`、`host-protocol.ts`、`ai/model-runtime/runtime.ts`、`provider-adapter.ts` 及对应 tests：可借鉴 closed key/version/capability validation、required fail-closed 与 optional opt-in 姿态。
- 第二轮确认 Adeptify 没有 `RuntimeCompositionPlan`、module-registry binding、dependency closure、requirements merge 或 `planDigest` validator；也没有本 Contract 的 pre-Host plan authority。没有可直接迁移、部分迁移或适配复用的代码。
- 因此主体为全新实现；Adeptify 路径仅作行为参考，不进入 allowlist，不登记 vendor-in，不引入 runtime/path/git dependency。

## 3. 架构位置与调用链

`packages/sdk/src/composition/capability-truth.ts` 新增且只新增下列 runtime function export；输入/返回类型继续 source-import current DTO，不新增第二类型 owner：

```ts
export function validateRuntimeCompositionPlan(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;
```

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | ITEM-02 `createRuntime` preflight | caller plan + owner registry → validator input | 尚未 adapter compare 或调用 Host |
| 2 | ITEM-01 `validateRuntimeCompositionPlan` | closed input → copied/frozen accepted plan，或 stable composition error | pure、sync、零 I/O；本 WO 唯一 owner |
| 3 | ITEM-02 adapter/Host lifecycle | accepted plan → adapter compare、handshake、truth、attach | 只在第2步成功后进入；不由本 WO 实现 |

## 4. 技术逻辑

实现必须保持以下唯一控制顺序：

1. 以 current `readExactDataValues` closed-read outer input。outer 必须是 `Object.prototype` plain object，own keys 恰好为 enumerable data properties `compositionPlan,moduleRegistry`；missing/extra/symbol/inherited/accessor/non-enumerable key、array/class、Proxy/revoked trap 或 coercion 全部拒绝。
2. outer reject 直接抛同一 class identity 的 `CapabilityCompositionError("CAPABILITY_PLAN_INVALID", "composition-plan")`；不保留 raw cause/input/path。
3. 把 `moduleRegistry` 传给现有 private `cloneRegistryCandidate`。它必须继续使用 current resolver-owned registry validation；任何 registry shape/digest/unknown/duplicate/dependency/cycle/variant reject 保留 `CAPABILITY_REGISTRY_INVALID/module-registry`。
4. 把 `compositionPlan` 与第 3 步返回的 copied/frozen registry 传给现有 private `parsePlan`。任何 plan shape、preset、registry binding、dependency closure、15-row requested/disabled partition、required/optional merged requirements 或 `planDigest` drift 固定为 `CAPABILITY_PLAN_INVALID/composition-plan`。
5. 原样返回 `parsePlan` 生成的 copied/deep-frozen plan。返回 graph 不保留 caller plan 的 root、array 或 Host-request alias，registry 也必须在 validation 前复制；调用后修改 caller plan/registry 不影响返回值。

该 helper 同步、pure、零 I/O；不得读取 Host manifest，不得调用 `validateHostManifest`，也不得调用 Host/adapter/effect Port。不得新增 serializer、digest、requirement merge、registry validation、plan validation 或 error class。

### 文件边界

### 唯一允许修改

- `packages/sdk/src/composition/capability-truth.ts` (`modify`)
- `packages/sdk/test/governance/capability-presets.test.ts` (`modify`)

focused test必须把现有 `keeps all four seams source-internal and exposes no composition package subpath` boundary case替换为 exact title `keeps validateRuntimeCompositionPlan source-internal and public API unchanged`，把 truth runtime source-export oracle从2项改为上文exact 3项，并新增 API Report string absence；preset source-export 3项、package/export-manifest/package-info assertions 与全部旧案例保持不变。

### 只读输入

- `packages/sdk/src/composition/capability-presets.ts`
- `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json`
- 上文四个 source/public/API boundary 文件

### 禁止修改 / 非目标

- 不改 ITEM-01/02 的 requirements、architecture、roadmap、Contract、Behavior、README 或其他 WO；设计已经由本页冻结。
- 不改 preset baseline、current/synthetic registry、fixture literal、Host manifest/truth receipt、三类 digest、module/requirements merge 或 existing error semantics。
- 不改 package manifest、package-info、export manifest、generated entrypoint、API Report 或 public declaration；不新增 composition public subpath/barrel。
- 不写 ITEM-02 lifecycle、catalog、adapter、Host、lease、migration、attach/effect 实现或测试。
- 不新增依赖、generic canonical JSON、artifact/evidence/checksum、source hash、环境扫描或 ambient registry。

## 5. Contract

### CTR-ITEM-01-006

**Surface：** package-internal source export `packages/sdk/src/composition/capability-truth.ts#validateRuntimeCompositionPlan`；不进入 `@prologue/sdk` root、public subpath、package export map、generated declaration或 API Report。

**输入 / 输出：** 输入 exact closed `{compositionPlan: RuntimeCompositionPlan,moduleRegistry: RuntimeModuleRegistrySnapshot}`；按 outer closed read → existing `cloneRegistryCandidate` → existing `parsePlan` 返回 copied/deep-frozen `Readonly<RuntimeCompositionPlan>`。不读取 Host manifest，不产生 truth receipt。

**稳定错误：** outer shape 与全部 plan shape/binding/dependency/partition/requirements/digest reject 为同一 `CapabilityCompositionError` identity 的 `CAPABILITY_PLAN_INVALID/composition-plan`；registry reject 保留 `CAPABILITY_REGISTRY_INVALID/module-registry`；safe enumerable evidence恰为 `code,retryable,causeRef`。

**Mock / 消费方：** focused test只用 accepted current/synthetic fixture与独立 digest oracle；真实消费者为 `WO-ITEM-02-007#createRuntime` 的 pre-Host source import。Mock/fixture不获得 public 或生产安全 claim。

**版本：** 沿用 registry/plan schema `1` 与 `CTR-ITEM-01-006`；本 amendment 不改变 schema/digest/public API。error mapping、dependency direction或升为public均需 Contract review。

## 6. 行为与边界

### Literal behavior matrix

| Case | 触发 | Exact oracle |
|---|---|---|
| `PLAN-A01` | synthetic `finite_ai_workflow` canonical plan + same registry | 返回值逐字段等于输入 plan；root、module arrays 与 Host-request rows均非同一引用且递归 frozen；修改 caller plan/registry 后返回值不变 |
| `PLAN-A02` | current getter 产生的 registry + current canonical plan | 校验成功；不需要 Host manifest，也不产生 Host/truth receipt |
| `PLAN-A03` | outer missing/extra/symbol/inherited/accessor/non-enumerable、array/class、Proxy/revoked trap | 同一 `CapabilityCompositionError` class；own enumerable fields恰为 `code="CAPABILITY_PLAN_INVALID",retryable=false,causeRef="composition-plan"`；无 partial plan/raw cause |
| `PLAN-A04` | fixture registry digest/cycle mutants `MUT-003/004` | `CAPABILITY_REGISTRY_INVALID/module-registry`；不能归一成 plan error，也不能继续 parse plan |
| `PLAN-A05` | `MUT-007` registry binding drift、`MUT-008` plan digest drift | `CAPABILITY_PLAN_INVALID/composition-plan` |
| `PLAN-A06` | test-owned clone 分别改变 requested/disabled partition、dependency closure、required/optional requirements，并用现有 independent oracle重签合法 `planDigest` | 每个仍为 `CAPABILITY_PLAN_INVALID/composition-plan`，证明不是只验 digest；不得调用 production serializer替 candidate 自证 |
| `PLAN-A07` | valid call without Host/adapter input | helper 成功且调用链在 plan validation 结束；实现 diff 内没有该 helper 对 `validateHostManifest`/Host Port 的调用 |
| `PLAN-A08` | exact source/public/API boundary | `capability-presets.ts` runtime source exports仍恰好3个；`capability-truth.ts` runtime source exports恰好 `createCurrentRuntimeCapabilityTruth,createRuntimeCapabilityTruth,validateRuntimeCompositionPlan`；package export map/export manifest/package-info/API Report 均不含新 helper 或 composition subpath |
| `PLAN-A09` | 全量 current focused test | accepted 30 fixture rows、13 mutants、current registry、plan/truth literals与三类 digest oracle全部不变并通过 |

并发、幂等、崩溃与恢复均为 `N/A`：函数无 I/O、无共享 mutable state、无 durable write；相同 immutable input 必须返回逐字段相同的 frozen plan或同一 stable error，进程中断只需重跑。

## 7. 验收

### Definition of Done

- [x] **DOD-01** exact helper signature、outer closed validation 与唯一控制顺序实现，且直接复用 `cloneRegistryCandidate` 和 `parsePlan`，没有复制算法。
- [x] **DOD-02** PLAN-A01～A07 通过；registry/plan error phase 与 safe enumerable evidence 精确，valid pre-Host path 零 Host/adapter/effect 调用。
- [x] **DOD-03** PLAN-A08 direct source/public/API boundary 通过；产品 allowlist外零 diff，fixture与 package/API inputs零 diff。
- [x] **DOD-04** PLAN-A09 accepted regression 与 strict targeted type closure通过。
- [x] **DOD-05** fresh scoped review Blocker/P1/P2=`0/0/0`；本 WO 已 `done/accepted`，可创建聚焦 checkpoint。

验收结果（2026-08-14）：focused `38/38`、strict TypeScript exit `0`、exact boundary `1/1`、docs与scoped diff-check exit `0`。Fresh reviewer确认唯一控制顺序、错误phase、no-alias/deep-freeze、hostile input、重签semantic drift与public/API neutrality均符合本页 Contract。

### 必跑 direct argv

- **VAL-ITEM-01-014-A1 focused**
  `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/capability-presets.test.ts`
- **VAL-ITEM-01-014-A2 strict**
  `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/kernel/sha256.ts packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/composition/capability-presets.ts packages/sdk/src/composition/capability-truth.ts packages/sdk/test/governance/capability-presets.test.ts`
- **VAL-ITEM-01-014-A3 source/public/API boundary**
  `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/capability-presets.test.ts -t "keeps validateRuntimeCompositionPlan source-internal and public API unchanged"`
- **VAL-ITEM-01-014-A4 docs**
  `node scripts/check-docs.mjs`
- **VAL-ITEM-01-014-A5 scoped diff**
  `git diff --check -- packages/sdk/src/composition/capability-truth.ts packages/sdk/test/governance/capability-presets.test.ts`

全部命令 cwd=`/Users/yijunwang/code/prologue`；A1～A3 timeout 240s、A4～A5 timeout 120s、exit 0。直接使用 installed binaries，不运行 install、package-manager wrapper 或 full gates。

## 8. 失败与恢复

- helper 如果不能只靠 existing private validators 实现，或必须改变 public/Port Contract、error mapping、registry/plan semantics、digest、file owner 或 allowlist，立即停止并提交 precise Contract blocker；不得复制算法、补 compatibility layer 或扩大 WO。
- 任一测试失败先判断本切片行为与原 30-row regression 的差异；不得改 fixture expected、删除 existing assertion 或读取 expected 反向生成 candidate。
- ready-for-review handoff 只包含两文件 scoped diff、A1～A5 结果与未决项；不 stage/commit/push。验收与状态同步由主 Session 串行完成。

## 9. 开工顺序

1. 核对页首 `ready/ready`、accepted WO-ITEM-01-011、current Contract/Behavior version 与允许文件。
2. 先扩 PLAN-A01～A09 focused assertions，再以最小 source change导出 helper。
3. 运行 A1～A3；失败只在两文件范围内定点修复。
4. 运行 A4～A5并逐条核对 DOD；输出 ready-for-review handoff后退出。
