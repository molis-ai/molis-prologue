# WO-ITEM-08-022 Agent private-root exact optional correction

> 本 WO 只关闭真实 `m2-runtime.ts` 私有组合图中归 ITEM-08 Agent owner 的 1 条 `exactOptionalPropertyTypes` 诊断。它复用 `CTR-ITEM-07-008` / `BEH-ITEM-07-009` 的既有 freeze 行为，不新增产品 Contract、Behavior、fixture 或 public surface。

| 项目 | 值 |
|---|---|
| Item / Action / 复用 Contract / Behavior | `ITEM-08` / `ACT-ITEM-08-022` / `CTR-ITEM-07-008` / `BEH-ITEM-07-009` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；revision 2已accepted |
| Design review | revision 1=`REJECT 0/1/0`：唯一 P1 为前置 `WO-ITEM-08-014` 尚缺 fresh A 级 accepted 事实；revision 2已关闭并 `ACCEPT 0/0/0` |
| Implementation review | fresh scoped C级 `ACCEPT 0/0/0` |
| 风险 / 完成等级 | `C` / owner strict closure：Agent-owned diagnostics `1→0`；不声称完整private root、package、tarball或M2闭合 |
| 直接前置 | `WO-ITEM-08-014`、`WO-ITEM-03-040`均已`done/accepted`；`WO-ITEM-07-004`的freeze行为保持accepted |
| 后继 | ITEM-16 Checkpoint owner strict correction；再后为ITEM-01 composition owner与`WO-ITEM-01-111` actual-tarball closure |
| 迁移分类 | `全新机械纠偏`；vendor copy=`0` |

## 1. 功能与目标

真实 `packages/sdk/src/composition/m2-runtime.ts` 以 `ES2024 + DOM + DOM.Iterable / NodeNext / strict / noUncheckedIndexedAccess / exactOptionalPropertyTypes / useUnknownInCatchVariables / verbatimModuleSyntax / isolatedModules / types=[] / skipLibCheck=false` 建Program后，当前剩余14条诊断。其中Agent owner唯一一条为：

```text
packages/sdk/src/agent/adapters/freeze-capabilities.ts:211:45 TS2379
```

两遍snapshot inspect比较时，数组下标在`noUncheckedIndexedAccess`下保持可空；`changed = second ?? first`因此可能为`undefined`。现实现仍把`changed?.ref.kind/id/revision`作为三个own keys传给`createAgentResolutionError`，形成`string | undefined` / `number | undefined`，与“optional字段absent或确定值”的exact optional输入不兼容。

完成后，Agent source可作为真实private graph的严格成员被证明；真实可达的两遍fingerprint/ref漂移仍返回`REF_STALE`，保留exact capability与首个漂移ref三元组，freeze调用为0。

非目标：不改ITEM-07 freeze Contract、error factory类型、safeContext输出、两遍inspect顺序、kind顺序、freeze/receipt/Store行为；不改public、Port、wire/schema、persistence、composition、API Report、tsconfig或其他owner诊断；不占用`CTR-ITEM-08-045`、`BEH-ITEM-08-037`或`FX-ITEM-08-039`。

## 2. 必要背景与系统边界

`freezeEffectiveCapabilities`由`agent/adapters/resolve-start-input.ts`调用，并通过M2 composition closure进入真实private root。两遍成功的resource arrays都由同一frozen `refs`逐项收集；任一inspect非`ok`会提前rejected，所以真实可达的fingerprint/ref mismatch中两项都存在。TypeScript无法从数组下标证明这一局部不变量，不能因此用cast、non-null assertion或compiler weakening绕过。

`createAgentResolutionError`当前只在输入值非`undefined`时把`refKind/refId/refRevision`复制进frozen `safeContext`。因此当`changed`不存在时，把调用输入从“三个显式undefined键”改为“三键absent”不会改变最终错误对象；当`changed`存在时，三键必须全部传确定值，输出逐字段不变。

保留：accepted `CTR-ITEM-07-008`两遍snapshot、first-error、fixed kind order、same-kind freeze、error code/category/recovery与safeContext闭集。改变：仅把mismatch error输入构造为exact-optional-safe closed union。忽略：Checkpoint与composition diagnostics由后继owner处理。

## 3. 架构位置与调用链

```text
m2-runtime.ts private root
→ resolve-start-input.ts
→ freezeEffectiveCapabilities
→ snapshots.inspect × 2
→ mismatch: createAgentResolutionError
→ REF_STALE safeContext / freeze=0
```

本切片是Agent adapter内部机械纠偏；不改变core、foreign ITEM-07行为owner或composition wiring。

## 4. 技术逻辑

在两遍比较的existing mismatch branch内保留`changed = second ?? first`。传给error factory的对象只能是以下closed union之一：

1. `changed===undefined`：基础字段`code/reasonCode/field/capability`，三个`ref*` own keys全部absent；
2. `changed!==undefined`：同一基础字段，加`refKind/refId/refRevision`三个确定值，禁止partial trio。

现有真实fingerprint/ref mismatch必须落入第二支并继续选择`second ?? first`；不得无条件省略ref context、改选另一ref、改变inspect/freeze调用数，或把factory optional输入放宽为`T | undefined`。禁止cast、non-null assertion、`@ts-ignore`/`@ts-expect-error`、adapter-only假root或compiler options弱化。

新增strict gate必须用TypeScript Compiler API，以真实`packages/sdk/src/composition/m2-runtime.ts`为唯一root，固定§1完整options，确认program实际包含`freeze-capabilities.ts`，合并syntactic与semantic diagnostics后只过滤`packages/sdk/src/agent/**`并断言为空。不得固定、隐藏或把其他owner diagnostics算成本WO失败。

existing `two-pass-mixed-rev`行为测试必须锁定：`REF_STALE`、inspect exact 4、freeze exact 0；`safeContext` exact own-key序列与值为`field/reasonCode/capability/refKind/refId/refRevision`，首个漂移ref为`skill.a@1`。这既防止为过类型检查丢失ref trio，也防止JSON stringify吞掉显式undefined造成假阳性。

## 5. Contract

本WO不创建新产品Contract。唯一行为权威继续为`CTR-ITEM-07-008`：same-kind freeze、两遍snapshot、`REF_STALE`及safeContext exact ref projection保持不变。Agent owner只增加真实private-root strict证据；Contract/source/schema/API version均不变。

### CTR-ITEM-07-008

**Surface：** 复用既有internal `resolveStartInputV1` / `createAgentResolutionError` surface；本WO只改Agent adapter内部输入构造，不新增export或package public。

**输入 / 输出：** two-pass mismatch输入保持基础字段加optional exact ref trio的既有closed shape；输出仍为frozen `AgentResolutionError`，真实mismatch继续带完整`refKind/refId/refRevision`。

**稳定错误：** 保持`REF_STALE` / `ref_stale` / `/input`与既有category、retryable、recovery；不得改写、丢失或partial投影ref trio。

**Mock / 消费方：** existing ITEM-07 production-function fixture与scripted ports继续消费同一surface；新增strict gate只消费production source，不声明Host、Provider、restart或tarball安全。

**版本：** 沿用schema `1` / fixture `item-07-start-resolution/1`；Contract/source/schema/API version均不变。

## 6. 行为与边界

正常成功、lookup非`ok`、freeze throw、receipt persist与replay路径零变化。两遍mismatch仍在Clock/freeze/Store前fail closed。无外部副作用、crash/recovery、并发、secret、Host或rollback新语义；这些项均`N/A`，因为本切片不改变runtime observable result。

允许修改：

```text
packages/sdk/src/agent/adapters/freeze-capabilities.ts
packages/sdk/test/item-07/p0/resolve-start.test.ts
packages/sdk/test/item-08/m2-agent-private-root-strict.test.ts
docs/items/ITEM-08-agent-loop-control/README.md
docs/items/ITEM-08-agent-loop-control/plan.md
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-022.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改ITEM-07 docs/fixture、ITEM-08 contract/behavior、Agent core、composition、Checkpoint、public/package、API baseline、tsconfig、requirements、architecture、GOAL、lockfile、Rust/Host或消费者仓库。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-08/m2-agent-private-root-strict.test.ts \
  packages/sdk/test/item-07/p0/resolve-start.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-07 \
  packages/sdk/test/item-08 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/agent/adapters/freeze-capabilities.ts packages/sdk/test/item-07/p0/resolve-start.test.ts packages/sdk/test/item-08/m2-agent-private-root-strict.test.ts docs/items/ITEM-08-agent-loop-control docs/items/ITEM-01-repository-governance/roadmap.md
```

Definition of Done：Agent-owned真实root diagnostics `1→0`；两遍漂移exact safeContext、inspect/freeze calls通过mutation-sensitive test；ITEM-07/08 full与governance gates全绿；public/API/Port/composition/Contract/Behavior diff=`0`；scoped C级review Blocker/P1=`0/0`；状态同步后创建只含allowlist的本地checkpoint。完整private root、actual tarball与M2继续由后继证明。

## 8. 失败与恢复

若修复需要放宽error factory type、改变safeContext、修改ITEM-07 Contract/fixture、改变inspect/freeze调用或跨入composition，立即停止并升级为至少B级重新设计。测试失败时只定位Agent adapter与direct consumer，不用条件过滤、cast或compiler flag掩盖。回滚本WO单一checkpoint即可；无数据迁移或外部补偿。

## 9. 开工顺序

1. revision 2 fresh scoped design re-review已`ACCEPT 0/0/0`。
2. 单一writer只修改§6产品/测试allowlist，先补strict与safeContext assertions使baseline失败，再做exact optional最小修复。
3. 跑focused → ITEM-07/08 full → typecheck/governance/API/docs/diff。
4. scoped C级review清零Blocker/P1；协调者同步状态并创建精确本地checkpoint。
5. 转入ITEM-16 Checkpoint owner strict correction；全部owner accepted后才执行`WO-ITEM-01-111`。

本 WO 已于 2026-08-31 完成并 `ready / done / accepted`。exact-optional输入现为closed union，真实mismatch保留完整`skill.a@1` ref trio；focused `2 files / 22 tests`、ITEM-07/08 full `53 files / 591 tests`、Type Errors `0`，typecheck、architecture、write-owner、API、docs与diff gates全绿。fresh scoped C级implementation review=`ACCEPT 0/0/0`。真实private root diagnostics由`14→13`，Agent owner `1→0`；剩余ITEM-16 Checkpoint owner `1`与ITEM-01 composition owner `12`不属于本WO。
