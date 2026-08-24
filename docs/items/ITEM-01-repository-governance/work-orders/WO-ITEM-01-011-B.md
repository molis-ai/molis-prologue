# WO-ITEM-01-011-B 技术任务书

> 本页是 ox-check F-12 的唯一 correction 需求书；它修复 composition 内部重复 owner，不改变 capability composition 的产品 Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-011` correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1=`0/0` |
| 优先级 / Milestone | `P1` / `M2` |
| 前置 Work Order | `WO-ITEM-01-011`、`WO-ITEM-01-011-A` 已 `done/accepted` |
| 迁移分类 | `全新实现`（composition internal owner 收敛）；不复制 Adeptify 或第三方源码 |

**完成说明（2026-08-24）：** 两个 production consumer 已统一依赖同一 internal owner；TypeChecker oracle以resolved symbol identity证明两个active initializer直接调用import binding，并杀死copy+unused import、local alias与destructuring shadow三类行为等价绕过。focused 39/39、strict TypeScript、docs、architecture与scoped diff通过，fresh review Blocker/P1=`0/0`。

## 1. 功能与目标

`capability-presets.ts` 与 `capability-truth.ts` 当前各自声明一份逐字相同的 `mergeHostRequirements`。两份实现虽然今天结果一致，但任何单边修改都可能让 resolver 生成的 plan 与 validator/truth 接受的 plan 发生静默漂移。

本 correction 在 composition 层建立唯一的 production merge owner，并让 resolver 与 plan/truth consumer 都运行时依赖它。调用者仍得到相同的 required/optional 并集、最强版本、required-wins、canonical ID 排序与 deep-frozen rows；public API、source seam 名称、digest、错误和 Host 调用顺序均不变。完成等级为“功能可用的内部纠偏”，不激活任何 module 或 public subpath。

## 2. 必要背景与系统边界

直接设计输入是 current `plan.md` 的 `ACT-ITEM-01-011/011-A`、`contract.md` version `1.0.0-rc.32` 的 `CTR-ITEM-01-006`，以及 `behavior.md` version `1.0.0-rc.26` 的 `BEH-ITEM-01-013`。composition declarations、resolver 与 truth 仍归 ITEM-01；`HostCapabilityRequest` 仍归 `host/contract.ts`。

## 3. 架构位置与调用链

唯一依赖方向为：

```text
resolveRuntimePreset ─┐
                     ├→ composition internal mergeHostRequirements
parsePlan/truth ──────┘
```

新 helper 只消费 descriptor 所需的 required/optional Host request 投影并返回 frozen merge 结果；它不读取 registry、plan、Host manifest、环境或文件，不拥有 public DTO。`capability-truth.ts` 原有 `parsePlan`、registry clone、Host truth 与错误 phase 继续原位拥有其行为。

## 4. 技术逻辑

1. 在 `packages/sdk/src/composition/` 新建单一 internal production helper；参数只要求 `requiredHostCapabilities` 与 `optionalHostCapabilities` 两个 readonly 数组，避免把 helper 变成 registry/descriptor 的第二类型 owner。
2. 对每个 descriptor 的两组 request 按现有顺序遍历，同 ID 选择 `(minMajor,minMinor)` 字典序更强版本；`required` 为所有声明的逻辑 OR。
3. 结果按 capability ID code-unit 排序，再分为互斥 required/optional 数组；每行、两个数组和返回 object 均冻结。
4. 删除两个 consumer 内的私有复制，改为 static runtime import 同一 helper。resolver 的 plan 构造与 truth 的 `parsePlan` 均不改变其他控制顺序。
5. focused behavior 继续用独立测试 oracle 验证 required-wins/强版本/排序，并明确让生成 plan 同时通过 validator 与 truth。架构回归必须是可接收 owner/preset/truth 任意 source bytes 的 test-owned virtual TypeScript `Program/TypeChecker` module oracle：真实相对 import由virtual host解析；除验证整个 composition production目录中merge symbol只有helper一处声明及两个consumer static value-import，还要定位`resolveRuntimePreset`的`requirements`与`parsePlan`的`expectedRequirements` initializer，把callee symbol与对应import binding symbol各自解alias后做identity比较。不得用callee文本或有限binding-pattern枚举替代symbol resolution。至少用三个行为等价mutant证明gate reachability：不同名复制owner helper并保留未使用import；为active call增加alias间接层；以strict-valid destructuring `BindingElement` shadow同名import并调用复制helper。不得只做文本包含判断。

安全、并发、幂等、崩溃与恢复均为 `N/A`：helper 同步、pure、零 I/O、无共享 mutable state；相同输入返回逐字段相同 frozen value，进程中断后直接重跑。失败语义仍由既有 resolver/validator 输入校验拥有，helper 不新增错误。

### 文件 owner 与 allowlist

唯一允许修改：

- `packages/sdk/src/composition/capability-requirements.ts`（create，唯一 merge owner）
- `packages/sdk/src/composition/capability-presets.ts`（modify，consumer）
- `packages/sdk/src/composition/capability-truth.ts`（modify，consumer）
- `packages/sdk/test/governance/capability-presets.test.ts`（modify，behavior + AST architecture regression）
- `docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-011-B.md`（本唯一 WO）

禁止修改 fixture、Host owner、package/export manifest、package-info、API Report、Contract、Behavior、Item README、roadmap、ox 文档、ITEM-02 lifecycle、依赖与 lockfile。主 Session 后续单独同步 README/roadmap/ox 状态，不属于本 writer。

## 5. Contract

### CTR-ITEM-01-006

**Surface：** package-internal source export `packages/sdk/src/composition/capability-requirements.ts#mergeHostRequirements`；两个 existing source consumer 运行时 import；不进入 `@prologue/sdk` root、public subpath、package export map、generated declaration或 API Report。

**输入 / 输出：** 输入 readonly descriptor requirement projections；输出按 ID 合并、最强版本、required-wins、code-unit 排序且递归 frozen 的 required/optional 数组。`resolveRuntimePreset`、`validateRuntimeCompositionPlan`、`createRuntimeCapabilityTruth` 与 current wrapper 的签名、source export、digest preimage和返回值不变。

**稳定错误：** helper 对已校验 descriptor projection 不新增错误；registry、plan、truth reject 继续由 existing owner 产生原 `CapabilityCompositionError` identity、code 与 causeRef。

**Mock / 消费方：** focused test 保留独立 merge/digest oracle；真实消费者仅为 `capability-presets.ts` resolver 与 `capability-truth.ts` plan/truth parser。测试层不成为 production owner。

**版本：** 沿用 registry/plan/truth schema `1` 与 `CTR-ITEM-01-006`；本 correction 不改变 schema、digest 或 public API。

helper 不校验 caller shape；它只消费已经由现有 registry parser 复制、排序和校验的 descriptor 投影。任何 registry、plan 或 truth reject 继续由现有 owner 产生，不能因本 correction 改 code/causeRef 或接受面。

## 6. 行为与边界

| Case | 输入 / 检查 | Exact oracle |
|---|---|---|
| `F12-01` | 同 ID 跨 required/optional，版本高低交错 | 取最强 major/minor；任一 required 使最终 required；数组按 ID 排序且冻结 |
| `F12-02` | resolver 生成 canonical plan，再交给 validator 与 truth | validator 接受同值 frozen copy；truth 保持现有 missing/ready 投影与 digest |
| `F12-03` | 独立 AST/module oracle 扫描真实 source | `mergeHostRequirements` 的 function/variable declaration总数恰为1且位于helper；两个consumer static value-import；两个指定 initializer 的callee恰为对应 imported binding |
| `F12-03A` | preset 注入从owner body派生的不同名复制helper，active call切到复制，原import保留 | 即使运行结果等价，oracle仍拒绝unused owner import / active copied owner |
| `F12-03B` | truth active call经本地alias间接调用owner | 即使运行结果等价，oracle仍拒绝非direct imported-binding call |
| `F12-03C` | preset保留unused import并注入等价复制helper；函数内以`const { mergeHostRequirements }={mergeHostRequirements:mergeHostRequirementsCopy}` shadow import | mutant保持strict-valid且callee文本未变，TypeChecker解出的active symbol不是import/owner symbol，oracle必须拒绝 |
| `F12-04` | 读取真实 package/export manifest 与 API Report owner | preset/truth既有runtime source exports不变；明确拒绝`./capability-requirements`、`@prologue/sdk/capability-requirements`及API Report中的`mergeHostRequirements` symbol |
| `F12-05` | accepted focused matrix | current/synthetic registry、30-row fixture、mutants、三类 digest 与 stable errors 全部保持通过 |

## 7. 验收

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/capability-presets.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/kernel/sha256.ts packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/composition/capability-requirements.ts packages/sdk/src/composition/capability-presets.ts packages/sdk/src/composition/capability-truth.ts packages/sdk/test/governance/capability-presets.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
git diff --check -- packages/sdk/src/composition/capability-requirements.ts packages/sdk/src/composition/capability-presets.ts packages/sdk/src/composition/capability-truth.ts packages/sdk/test/governance/capability-presets.test.ts docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-011-B.md
```

DoD：F12-01～05 通过；两个旧复制均删除；唯一 helper 被两个 consumer 运行时依赖；focused、strict 与 architecture exit 0；docs 若仅因主 Session 尚未链接本 WO 而失败，必须精确报告唯一 finding；scoped diff 只含 allowlist；不 stage、commit 或 push。

## 8. 失败与恢复

若 helper 必须改变 descriptor/public/Port Contract、digest、error mapping、Host order或 package surface，立即停止并报告 precise blocker。测试失败不得修改 fixture expected 或弱化独立 oracle；先判断是 import wiring、类型边界还是行为漂移，再在 allowlist 内定点修复。所有改动均为普通未提交文件，可由主 Session scoped review 后接受或回退。

## 9. 开工顺序

先新增 helper 与两处 import，再删除旧复制；补 F12-02/F12-03 回归；依次运行 focused、strict、architecture、docs、scoped diff；最后逐项核对 DoD并提交 exact handoff，不更新共享状态。
