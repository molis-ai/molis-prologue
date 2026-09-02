# WO-ITEM-01-023 — RC2-05 并发 build 回退与稳定验收

> 这是本 Work Order 的唯一技术任务书。本刀只回退 `WO-ITEM-01-022` 引入但未能证明稳定的 test-only 并发，不改变 production build、release 或 provenance Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-006` follow-up correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted` |
| 优先级 / Milestone | `governance correction` / `M1` |
| 直接前置 | accepted `WO-ITEM-01-022` |
| 迁移分类 | `全新实现`：Prologue 自有 test orchestration 纠偏；vendor-in=`0` |
| 完成等级 | `功能可用`：RC2-05 保留完整 oracle，并在 focused 与审计失败组合中稳定通过 |

## 1. 功能与目标

`WO-ITEM-01-022` 为解决 RC2-05 串行 success path 超过 Vitest 默认 5 秒的问题，同时引入了两棵 build 并发与该 case 的 10 秒局部门。writer、fresh review 和后续压力复验均可通过，但主 Session 将 package-integrity、reproducible-build、operation-service 三个曾失败文件组合运行时，RC2-05 的第一棵 in-process build 在 `1160ms` fail closed 为 `PROVENANCE_INCOMPLETE`。

当前没有证据定位到 production provenance 的共享 mutation；并发只是测试耗时优化，不是产品要求。本刀按 WO-022 已冻结的失败策略恢复原串行 producer 顺序，同时保留有 `5039ms` baseline 与 `5022ms` full-suite 样本支撑的 10 秒局部门。用户结果是审计回归门不再为了省几秒引入新的并发变量。

## 2. 背景与非目标

现有证据能确定失败来自第一棵 in-process build：`Promise.allSettled` 后只有该 rejection 会作为 `BuildError` 原样抛出；child CLI 的非零结果会在后续形成 Vitest assertion。只读审查没有发现两棵独立 root 的共享写 owner，但 `PROVENANCE_INCOMPLETE` 故意折叠 candidate、compiler、API、source window、scanner 与 artifact binding 的内部原因，因此不能据此修改 production。

非目标：不新增 retry、sleep、锁或诊断旁路；不放宽 provenance；不修改 builder/release/scanner/fixture；不减少 artifact、digest、ref、canonical bytes、redaction 或 fail-close 断言；不修改全局 Vitest timeout。

## 3. 架构位置与调用链

```text
RC2-05
→ in-process build(root A)
→ real builder CLI(root B)
→ real release CLI inspect(root B)
→ exact 8-artifact / 4-digest / 3-ref equality
```

本 WO 只改变 test orchestration 的等待顺序。Production facade、builder、release、scanner、provenance 与 staging wire 均不变。

## 4. 技术逻辑

1. 保留两棵 fresh、互异且 test-owned 的 scratch root 与 build id。
2. 先 `await build(firstRoot, "first")`，再运行真实 builder CLI；不再用 `Promise.allSettled` 并发 producer。
3. builder CLI 成功后原样运行真实 release inspect。
4. 保留 RC2-05 的 `10_000ms` case-local timeout；其余 13 case 与全局预算不变。
5. 原样保留之后全部 success、identity、canonical、redaction 与 fail-close 断言。

## 5. Contract

消费 current `CTR-ITEM-01-004` 与 `BEH-ITEM-01-004/005/006/007/010/011`，零变化。

- 输入：current accepted repository bytes 与两棵隔离 scratch root。
- 输出：原有两份 verified candidate、真实 release inspection 与 reproducibility verdict。
- 错误：沿用 current `BuildError` / `ReleaseError`；任一步失败仍直接 fail closed。
- 版本/API/Mock：全部不变；无 mock 替代真实 CLI。

## 6. 行为、边界与范围

- Success：两棵 build 串行完成，inspect 消费第二棵 staging，完整 oracle 通过。
- Failure：任一 build、inspect 或断言失败都终止 case；无自动重试。
- Concurrency：本 case 不再并发两个完整 producer；各 production owner 的并发语义不变。
- 恢复：现有 `afterEach` 清理所有登记的 temporary root。
- 安全：路径与 error redaction 断言不变。

唯一允许修改：

```text
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-023.md
packages/sdk/test/governance/reproducible-build.test.ts
```

主 Session 验收后才可串行更新 ITEM-01 README 与 roadmap。禁止修改 production、fixture、foreign test、ox disposition 或 package/lock。

## 7. 验收

1. RC2-05 不含 `Promise.allSettled`，两棵 build 与 inspect 恢复明确串行顺序。
2. 10 秒预算只属于 RC2-05；其余 case 与全局 timeout 不变。
3. 原 8 artifact byte identity、4 digest、3 ref、canonical bytes、verified/eligible/non-publishable、路径脱敏与 provenance fail-close 断言零删除、零弱化。
4. reproducible-build focused 连续两次 `14/14`。
5. package-integrity + reproducible-build + operation-service exact 组合全部通过。
6. strict/checkJs、scoped diff 与 whitespace 通过；production/fixture/foreign test 零改动。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false packages/sdk/test/governance/reproducible-build.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false packages/sdk/test/governance/package-integrity.test.ts packages/sdk/test/governance/reproducible-build.test.ts packages/sdk/test/item-04/operation-service.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/build-sdk-rc.mjs scripts/release-staging.mjs packages/sdk/test/governance/reproducible-build.test.ts
git diff --check -- packages/sdk/test/governance/reproducible-build.test.ts
test -z "$(git diff --no-index --check /dev/null docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-023.md 2>&1)"
```

## 8. 失败与恢复

若恢复串行后仍在 RC2-05 出现 `PROVENANCE_INCOMPLETE`，停止本 WO并单独设计 bounded internal phase 诊断；不得把 cause 暴露进 public error，也不得弱化 source-window fail-close。代码回滚只需恢复 WO-022 accepted orchestration；无 durable migration。

## 9. 执行与 handoff

先机械恢复 RC2-05 原串行顺序，不移动其他语句；连续跑两次 focused，再跑 exact 三文件组合与 strict/diff。handoff 记录每轮 RC2-05耗时、完整测试数、是否再现 provenance failure，以及 scope 外未运行检查。
