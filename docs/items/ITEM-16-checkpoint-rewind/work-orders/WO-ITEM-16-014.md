# WO-ITEM-16-014 Checkpoint private-root bare-command narrowing correction

> 本 WO 只关闭真实 `m2-runtime.ts` 私有组合图中归 ITEM-16 Checkpoint owner 的 1 条 TS2322。它复用 accepted `CTR-ITEM-16-017`，不改变 rewind decoder、状态机、CAS、错误、fixture、public surface 或 emitted JavaScript。

| 项目 | 值 |
|---|---|
| Item / Action / 复用 Contract | `ITEM-16` / `ACT-ITEM-16-014` / `CTR-ITEM-16-017` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无；revision 1已accepted |
| Design review | fresh scoped `ACCEPT 0/0/2`；P2已修正文案与staged diff验收，不改变方案 |
| Implementation review | fresh scoped C级 `ACCEPT 0/0/0` |
| 风险 / 完成等级 | `C` / owner strict closure：Checkpoint-owned diagnostics `1→0`；不声称完整private root、package、tarball或M2闭合 |
| 直接前置 | `WO-ITEM-16-001-F`、`WO-ITEM-16-013`、`WO-ITEM-03-040`、`WO-ITEM-08-022`均accepted；`WO-ITEM-16-012`已补齐fresh A级`ACCEPT 0/0/0` |
| 后继 | ITEM-01 composition owner strict correction；再由`WO-ITEM-01-111`闭合完整private root与actual-tarball Gate 0 |
| 迁移分类 | `全新机械纠偏`；vendor copy=`0` |

## 1. 功能与目标

真实 `packages/sdk/src/composition/m2-runtime.ts` 以 `ES2024 + DOM + DOM.Iterable / NodeNext / strict / noUncheckedIndexedAccess / exactOptionalPropertyTypes / useUnknownInCatchVariables / verbatimModuleSyntax / isolatedModules / types=[] / skipLibCheck=false` 建 Program 后，当前剩余 13 条诊断。其中 Checkpoint owner 唯一一条为：

```text
packages/sdk/src/checkpoint/core/application/persist-rewind.ts:224:3 TS2322
```

`decodeCommand` 先单独处理 `{kind:"settle-rewind",outcome}`，再用 `isBareKind` 接受四种 `{kind}`。运行时 `BARE_KINDS` 已精确排除 `settle-rewind`，但 type predicate 错写为 `value is RewindCommandV1["kind"]`，把必须携带 `outcome` 的 `settle-rewind` 重新并入窄化结果。因此返回 `{kind}` 在类型上仍可能缺少 `outcome`。

完成后，谓词类型与同一 runtime tuple 保持单一真相源，Checkpoint source 在真实 private graph 下严格通过。候选单行变化经内存 Compiler Host 验证 emitted JavaScript byte-equivalent；这是静态窄化缺口，不是运行时状态机修复。

非目标：不改 `BARE_KINDS`、`RewindCommandV1`、decoder控制顺序、closed-read、codec、CAS/fingerprint、错误码、状态机、fixture、public、Port、composition、API Report、tsconfig或其他owner诊断；不占用新产品 Contract、Behavior 或 fixture ID。

## 2. 必要背景与系统边界

真实可达链为：

```text
m2-runtime.ts
→ m3-runtime.ts
→ checkpoint/core/index.ts
→ persist-rewind.ts
```

`WO-ITEM-16-001-F` 与 `CTR-ITEM-16-017` 已冻结 bare progression、settle+outcome、replay、CAS和四类稳定错误；`WO-ITEM-16-012` 已由 fresh A级复核确认为`ready/done/accepted`，当前 ITEM-16/P0 两轮 `30 files / 324 tests`、topology `3/3`、typecheck、architecture与API均通过。不存在未关闭的 foreign producer、Host topology或写owner冲突。

## 3. 架构位置与调用链

```text
unknown stored command
→ closed exact read {kind,outcome?}
→ settle-rewind 分支要求 outcome
→ isBareKind(value) 仅窄化到 typeof BARE_KINDS[number]
→ frozen bare {kind}
→ existing replay / transition / CAS
```

本 WO 位于 Checkpoint core Application，依赖方向不变。新增测试从真实 composition root 证明 owner graph，不给 Checkpoint core 增加 composition import。

## 4. 技术逻辑

唯一产品修复：

```ts
function isBareKind(
  value: unknown,
): value is (typeof BARE_KINDS)[number]
```

函数体继续使用既有 `BARE_KINDS.includes`；不得复制第二份 union、修改 tuple、cast、non-null assertion、`@ts-ignore` / `@ts-expect-error`、弱化 compiler options或改成仅适配单文件的假 root。

新增 strict gate 必须使用 TypeScript Compiler API，以真实 `packages/sdk/src/composition/m2-runtime.ts` 为唯一 root，固定 §1 完整 options，确认 program 实际包含 `persist-rewind.ts`，合并 syntactic 与 semantic diagnostics后只过滤 `packages/sdk/src/checkpoint/**`并断言为空。不得固定、隐藏或把另外 12 条 ITEM-01 composition diagnostics算成本 WO 失败。

existing `persist-rewind.test.ts` 与 `rewind-state.test.ts`继续证明运行时行为不变；本 WO 不修改它们或 fixture。回退谓词修复会让真实-root gate重新出现 TS2322，因此新 gate 本身是mutation-sensitive oracle。

## 5. Contract

本 WO 不创建新产品 Contract，只在本页精确复用既有权威。

### CTR-ITEM-16-017

**Surface：** `packages/sdk/src/checkpoint/core/application/persist-rewind.ts#persistRewindV1` internal surface；不新增 export 或 package public。

**输入 / 输出：** store + owner + id + command + key → `{ record, rewindRef, storeRevision }`；bare 四种 `{kind}` 与 settle `{kind,outcome}` 闭集保持不变。

**稳定错误：** `REWIND_INPUT_INVALID`、`REWIND_INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`REWIND_STALE_REVISION`保持不变。

**Mock / 消费方：** existing `FX-ITEM-16-012`与Memory AtomicStore继续消费production函数；新增strict gate只读production graph，不声明Host、restart或tarball安全。

**版本：** `1`；Contract/schema/API version、JavaScript emit与declaration emit均不变；仅TypeScript私有谓词注解变化。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/checkpoint/core/application/persist-rewind.ts
packages/sdk/test/item-16/m2-checkpoint-private-root-strict.test.ts
docs/items/ITEM-16-checkpoint-rewind/README.md
docs/items/ITEM-16-checkpoint-rewind/plan.md
docs/items/ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-014.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改 Checkpoint domain/index/M3 source、composition、contract/behavior、fixture、public/package/API baseline、tsconfig、requirements、architecture、GOAL、lockfile、Rust/Host或消费者仓库。

运行时正常、invalid、replay、fault、CAS conflict与恢复行为零变化。无外部副作用、crash/recovery、并发、secret、Host或rollback新语义；这些项均`N/A`，因为本切片只纠正静态窄化。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-16/m2-checkpoint-private-root-strict.test.ts \
  packages/sdk/test/item-16/p0/persist-rewind.test.ts \
  packages/sdk/test/item-16/p0/rewind-state.test.ts \
  packages/sdk/test/item-16/p0/checkpoint-module-core.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-16 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/checkpoint/core/application/persist-rewind.ts packages/sdk/test/item-16/m2-checkpoint-private-root-strict.test.ts docs/items/ITEM-16-checkpoint-rewind docs/items/ITEM-01-repository-governance/roadmap.md
git diff --cached --check
git diff --cached --name-only
```

`--cached`两条命令在精确暂存allowlist后运行；staged name-only必须是§6 allowlist子集且不含`.pnpm-store/`。Definition of Done：Checkpoint-owned真实root diagnostics `1→0`、完整private root `13→12`；focused与ITEM-16 full、typecheck/governance/API/docs/diff gates全绿；runtime/public/API/Contract/Behavior diff=`0`，JavaScript/declaration emit byte-identical；scoped C级review Blocker/P1=`0/0`；状态同步后创建只含allowlist的本地checkpoint。完整private root、actual tarball与M2继续由后继证明。

## 8. 失败与恢复

若修复需要改变 `BARE_KINDS`、command union、decoder、状态机、CAS、错误或composition，立即停止并升级为至少B级重新设计。测试失败只定位Checkpoint owner与direct consumer，不用cast、source过滤或compiler flag掩盖。回滚本 WO 单一checkpoint即可；无数据迁移或外部补偿。

## 9. 开工顺序

1. revision 1 fresh scoped design review已`ACCEPT 0/0/2`，两项P2已吸收。
2. 单一writer只修改§6产品/测试allowlist，先证明baseline Checkpoint TS2322，再做单行谓词修复与真实-root gate。
3. 跑focused → ITEM-16 full → typecheck/governance/API/docs/diff，并核对emitted JavaScript等价。
4. scoped C级review清零Blocker/P1；协调者同步状态并创建精确本地checkpoint。
5. 转入ITEM-01 composition owner strict correction；所有owner accepted后才执行`WO-ITEM-01-111`。

本 WO 已于 2026-08-31 完成并`ready / done / accepted`。产品diff仅把`isBareKind`谓词从`RewindCommandV1["kind"]`收窄到`(typeof BARE_KINDS)[number]`；JavaScript与declaration emit均byte-identical。真实private root diagnostics `13→12`，Checkpoint owner `1→0`；focused `4 files / 19 tests`、ITEM-16 full `31 files / 325 tests`、Type Errors `0`，typecheck、architecture、write-owner、API、docs、Biome与diff gates全绿。fresh scoped C级implementation review=`ACCEPT 0/0/0`。剩余12条均为ITEM-01 composition owner，不属于本WO。
