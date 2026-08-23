# WO-ITEM-01-022 RC2-05 reproducible-build timing correction

> 本 WO 修复 `reproducible-build.test.ts` 中 RC2-05 在完整 success builder/release reinspection 迁入后撞上 Vitest 默认 5000ms 的机器速度敏感；不改变 production build/release 行为，也不削减 accepted reproducibility 与 provenance oracle。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-006` test correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted` |
| 优先级 / Milestone | `governance correction` / `M1` |
| 直接前置 | accepted `WO-ITEM-01-006`、`WO-ITEM-01-006-A`、`WO-ITEM-01-019` |
| 后继 | reproducible-build focused gate、RC release gates |
| 迁移分类 | `全新实现`：修正 Prologue 自有 test orchestration；Adeptify 与第三方 vendor-in=`0` |
| 冻结设计版本 | 沿用 current ITEM-01 plan/contract/behavior 与 `WO-ITEM-01-006-A` §6.3 |
| 完成等级 | `功能可用`：RC2-05 在保留完整 success 与 fail-close oracle 时稳定通过 focused gate；不重新宣称 production capability |

**Writer 验证记录（2026-08-24）：** baseline RC2-05=`5039ms`并命中默认`5000ms`；两次build并发后的targeted样本为`2561ms`、`3083ms`、`2957ms`。完整suite负载下另观察到`5022ms`，因此只给RC2-05冻结`10_000ms`局部budget；随后连续两次focused均为`14/14`，RC2-05分别`5195ms`、`3737ms`。strict/checkJs、scoped whitespace/diff与8-artifact/3-ref保留自检通过。稳定窗口外出现过已登记的外国 provenance偶发失败，未修改、未追查、未计入连续通过。

## 1. 功能与目标

RC2-05 当前先完成第一棵 in-process candidate build，再启动第二棵真实 builder CLI build，最后运行真实 release CLI reinspection。`WO-ITEM-01-019` 将 success builder/release 断言从 RC2-01 迁回该 reproducibility owner 后，两次相互独立的完整 build 仍被串行等待。2026-08-24 preflight 的 focused full run 中，RC2-05 在 `5039ms` 撞上 Vitest 默认 `5000ms`，其余已完成 case 通过；这证明测试 wall-clock budget 与现有职责不匹配，不证明 production 失败。

本 correction 优先把两棵独立 root 的 build 同时启动，等待两者完成后再运行必须消费第二棵 staging 的 release reinspection。若在连续 focused 验证中并发后仍接近默认边界，则只给 RC2-05 一个由真实 success path 支撑的局部 timeout；禁止修改 Vitest 全局 timeout。完整保留两棵 candidate、8-artifact byte identity、builder/release exact projection、3 refs、无路径泄漏、verified/non-publishable 与 provenance fail-close。

## 2. 必要背景与系统边界

RC2-05 的两次 build 输入均来自同一 accepted repository bytes，但 durable 输出分别位于 test-owned `prologue-rc-repro-a-*` 与 `prologue-rc-repro-b-*` root，build id 分别为 `first` 与 `second-cli`。它们无共享 staging owner、lease、fixture 写入或 durable mutation，真实 builder child 还显式使用 `cwd: ROOT`。因此两次 build 可正交执行；release inspect 必须在第二次 build 成功后串行消费其 staging。

非目标：不删除或迁回 `WO-ITEM-01-019` 接收的 success assertions；不减少 artifact/ref 数；不改 builder/release production、Contract、fixture、digest、error 或 provenance；不追查已登记的 RC2-07/09 `PROVENANCE_INCOMPLETE` 偶发 P2；不修改 README、roadmap、ox；不创建 evidence/artifact；不提交 Git。

## 3. 架构位置与调用链

```text
current accepted repository bytes
├─ in-process build → isolated root A ─┐
└─ real builder CLI → isolated root B ─┼→ exact 8-artifact bytes/digests
                                       └→ real release CLI inspect(root B)
                                          → exact success projection + 3 refs
```

本 WO 只拥有 governance test orchestration与该 case 的 test-owned wall-clock budget。Public facade、application、Port、Host、builder/release CLI、staging wire 与 provenance validation 均由现有 owner 持有且不变。

## 4. 技术逻辑

1. 签发两棵现有 fresh temporary roots，保持 cleanup owner 不变。
2. 同时启动 `build(firstRoot, "first")` 与真实 builder child；用一次 `Promise.allSettled` 等待两个独立 producer都结束，任何一方失败仍使 case fail closed，且不得让 `afterEach` 在另一个 producer仍写 staging 时提前清理 root。
3. 两个 build 均成功后，原样校验 builder stdout exact keys、verified state、build id 与路径脱敏。
4. 再串行运行依赖第二棵 staging 的真实 release inspect，原样校验 exact keys、verified/eligible/non-publishable、3 refs 与路径脱敏。
5. 原样比较八份 artifact bytes、四个 digest、三条 ref、第一棵 exact 8-entry staging、canonical plan/report/locator/marker 与 tar paths。
6. 并发不共享 cwd owner：in-process seam只把当前 cwd设为已是 canonical `ROOT`；child使用显式 `cwd: ROOT`。若实现发现 cwd 可由其他路径改变，停止并回到设计，不用锁或兼容层掩盖。
7. 局部 timeout仅在并发后实测仍不足时加入 RC2-05 的 `it(..., timeout)` 第三参数，数值必须覆盖两次完整 focused 的可见耗时且不影响其余 13 case。

## 5. Contract

消费既有 `CTR-ITEM-01-004` 与 `BEH-ITEM-01-004/005/006/007/010/011`，不修改它们。

- **Surface：** test-only RC2-05 orchestration；production exports与CLI不变。
- **输入：** current accepted bytes、两棵 test-owned canonical scratch roots、两个互异 build id。
- **输出：** 原有 in-process build、builder CLI projection、release inspect projection与 reproducibility verdict。
- **错误：** 沿用 current `BuildError` / `ReleaseError` closed set；child non-zero、projection drift、byte/ref drift或provenance drift继续直接失败。
- **Mock / 消费方：** 无 mock 替代；focused reproducible-build gate消费真实 in-process builder、builder CLI与release CLI。
- **版本：** BuildInput/receipt schema 1、BuildManifest/VERIFIED schema 2及其余 current wire不变。

## 6. 行为与边界

- Success：两个独立 producer并发完成，随后真实 inspect；所有原 success assertions 保持。
- Failure：任一 producer、inspect、artifact/ref/canonical/provenance断言失败都使 case fail closed；不降级为 partial success。
- Concurrency：仅两棵互不相含的 test-owned roots并发；每棵 root仍单写 owner，不并发执行依赖第二棵结果的 inspect。
- Idempotency：N/A；每次 case签发 fresh roots/build ids，不重放外部副作用。
- Crash / Recovery / Rollback：test无durable resume；失败后现有 `afterEach` 清理两棵 root。代码回滚只需恢复本 test orchestration。
- 安全：stdout/stderr仍有界，继续断言不含 scratch absolute path；不泄漏 source body、secret或raw cause。

唯一允许修改：

```text
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-022.md
packages/sdk/test/governance/reproducible-build.test.ts
```

只有发现重复 orchestration 必须抽取且不改变 production 时，才允许增加/修改该 test 的直接 test-only helper；禁止修改 production、fixture、package/lock、ITEM-01 plan/contract/behavior、README、roadmap、ox或其他 test。

## 7. 验收

1. RC2-05仍保留两棵隔离 candidate、真实 success builder CLI与真实 release CLI reinspection。
2. exact 8-artifact bytes、四个 digest、三条 ref、canonical bytes、verified/eligible/non-publishable和路径脱敏断言均保留。
3. 只并发无共享 owner的两次 build；inspect保持在第二棵 build完成之后。
4. 连续两次 focused full run均为 `14/14`，逐次记录 RC2-05 reporter耗时；不得用全局 timeout取得通过。
5. strict/checkJs Type Errors 0；scoped diff证明无 production/fixture/foreign test变更，`git diff --check`通过。
6. 已登记的 `PROVENANCE_INCOMPLETE` 偶发 P2若出现，只报告精确 case并按本 WO 非目标停止，不弱化 provenance或扩展调查。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false --reporter=verbose packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false --reporter=verbose packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/build-sdk-rc.mjs scripts/release-staging.mjs packages/sdk/test/governance/reproducible-build.test.ts
git diff --check -- docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-022.md packages/sdk/test/governance/reproducible-build.test.ts
git diff -- docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-022.md packages/sdk/test/governance/reproducible-build.test.ts
test -z "$(git diff --no-index --check /dev/null docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-022.md 2>&1)"
```

## 8. 失败与恢复

若并发暴露共享 cwd、共享 staging owner或production不支持正交 build，停止并记录精确证据；不得新增锁、sleep、retry或改变 production来服务测试。此时可退回串行执行并给 RC2-05 设置有实测依据的局部 budget，因为该 case 按 accepted Contract 必须完成两次 build和一次 inspect。

若出现已登记的无关 provenance偶发失败，先确认失败 case不是 RC2-05，然后停止扩展调查。中断后只保留本 WO 与目标 test scoped diff；temporary roots由现有 cleanup回收。

## 9. 开工顺序

1. 记录 current focused baseline与 RC2-05耗时，确认默认5000ms是唯一目标症状。
2. 冻结本 WO，再把两次独立 build改为并发等待，不移动或删除 success assertions。
3. 定点运行 RC2-05检查功能与 reporter耗时；需要时才冻结 test-owned局部 timeout。
4. 连续运行两次 focused `14/14`并记录 RC2-05耗时，再运行 strict/checkJs与 scoped diff/whitespace。
5. 回报根因、exact files/results与无关偶发P2边界；不改状态页、不commit。
