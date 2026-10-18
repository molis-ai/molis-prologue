# 写后检查按包里的标记认，不按工具名认：一台 Runtime 里几个包都带得了

> 状态：工程通过（2026-10-19）。不进队列：消费 App（Molis Work）写后检查的前置一刀，接着 [`after-write-check-key.md`](./after-write-check-key.md)。

## 完成后能做什么

- 包贡献的一样工具标上 `afterWriteCheck: true`，SDK 就把它当成装了这个包的会话的写后检查；工具叫什么名字由包定。同一台 Runtime 里几个包可以各带一样（名字各不相同），装这些包的会话各自查、各问各的执行器。
- 官方编码包那一样（`coding.diagnose-after-write`）标上了，行为不变。

## 当前问题与证据

- 装配根按名字找写后检查：`installed.pack.tools.find((one) => one.registration.name === "coding.diagnose-after-write")`（`agent-run-tool-runner.ts`）。
- 目录里一个名字只有一个包占得住：`tool/core/catalog.ts` 的 `register` 遇到同名就拒，`scenario-pack/core/pack.ts` 的 `enable` 于是整包回滚。所以按名字认，一台 Runtime 里只有一个包带得了写后检查。
- 实测（Molis vendored 的 `3adc5e87` 包，真实 Node Host）：同一台 Runtime 里两个包各带一样 `coding.diagnose-after-write`，第二条会话建不起来：`SCENARIO_PACK_INVALID: Enabling this pack failed and its tools were rolled back: A tool named "coding.diagnose-after-write" is already registered; update it instead.`
- 消费 App 给不同会话装的是不同的包：Molis Work 每一轮按这一轮冻住的业务动作造一个包（动作工具的名字带这组动作的哈希，包 id 也按它分），Coding 的会话各装各的那一份。按名字认的话，只有第一个包里的写后检查装得上，其余会话的写入就查不了。

## 调用链与写主人

```text
sessions.create / open({ pack, executors })
  → validatePack：一个包至多一样标了 afterWriteCheck
  → agent-run-tool-runner：declaredChecker = 包里标了 afterWriteCheck 的那一样；这条会话给了它的执行器（或这一次 / Runtime 给了整份执行器）→ afterWrite
  → after-write-check.ts：问、核、跑、记（不变）
```

- 标记归 `scenario-pack/core/pack.ts` 的 `PackTool`；认它归装配根 `agent-run-tool-runner.ts`；问、核、跑、记仍归 `composition/core/after-write-check.ts`。
- 标了的那一样仍是包贡献的一个普通工具：同一本目录、同一道门；模型直接调它时只回一条命令，什么都不跑（和原来一样）。

## 四层

- **硬边界：** 不变：执行器只解析不执行，命令经同一份命令审查，检查不能让写入失败，没声明或执行器不在时零调用、零文字。新增：一个包至多一样写后检查（一次写入只问一个执行器，两样都标的话问哪一个说不清），`validatePack` 拒。
- **可替换：** 哪一样是写后检查、叫什么名字，由包定。
- **App 可配：** 无新增。
- **用户可调：** 无。

## 包含

- `PackTool.afterWriteCheck?: true`；`validatePack` 拒两样都标的包；装配根按标记认；官方编码包那一样标上；`ToolRunner` 入参 `afterWriteCheck` 的说明改成按标记说。
- 文档：本文件、切片索引、场景包分册、执行顺序里场景包那一行。

## 不包含

- 一次写入跑几个检查（执行器仍只回一条命令；消费 App 那边记成它自己的待办）。
- 目录里同名工具由几个包共用（共用就得给墓碑和停用记数，那是另一件事，现在没人要）。
- 按名字认的兼容：只带名字、没标的那一样不再是写后检查。仓库里只有官方编码包这么写，已经标上；消费 App 没用过这一样。

## 允许修改路径

`packages/sdk/src/scenario-pack/core/pack.ts`、`packages/sdk/src/scenario-pack/plugin/official.ts`、`packages/sdk/src/composition/core/agent-run-tool-runner.ts`、`packages/sdk/src/tool/core/invoke.ts`；测试 `packages/sdk/test/{coding-diagnose-after-write,scenario-pack}.test.ts`；文档 `docs/product/requirements/modules/scenario-pack/pack.md`、`docs/slices/{README,requirement-order,after-write-check-key,after-write-check-marker}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：包里标了的那一样、这条会话给了它的执行器 → 每次写入后照原样问、核、跑、记。
- 失败：一个包标了两样 → 建会话或绑包时 `SCENARIO_PACK_INVALID`，什么都没登记。包里有一样叫 `coding.diagnose-after-write` 却没标 → 不是写后检查，零调用、观察不变。
- 取消、恢复：不变，无新增状态。

## 验证与完成标准

1. `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`。
2. `coding-diagnose-after-write.test.ts` 新增 2 条、改 1 条：同一台 Runtime 里两个包各带一样（名字不同），两条会话都建得起来、各自的写入各问各的执行器、两条命令都到 Host、两份观察都有事实；包里叫 `coding.diagnose-after-write` 却没标的那一样零调用、零进程、观察不变；官方编码包那一样标了。`scenario-pack.test.ts` 新增 1 条：两样都标的包被拒。
3. 变异：每条新用例各对应一处改动，记红绿。

## 落地记录

- 代码与证据：`coding-diagnose-after-write.test.ts` 39 条、`scenario-pack.test.ts` 61 条、`public-surface.test.ts` 4 条全过；`tsc` 过；先 build dist，再跑全部非 live 用例 208 个文件、2869 条全过、无类型错误。
- 变异（3 处，全红）：装配根改回按名字认 → 两条新用例红（两个包那条：两个包的执行器都没被问；没标那条：执行器被问了、命令也跑了）；`validatePack` 改成放过两样 → 那一条红；官方包不标 → 这个文件 39 条里 30 条红（「标了写后检查」那条和整组用官方包查的用例）。
- 真实 Host：这一刀不加 Host 行为；动机那一条（两个包同名、第二条会话建不起来）是在 Molis 的工作树里用 vendored 包和真实 Node Host 跑的一次性脚本，没入库。`coding-diagnose-after-write.live.test.ts` 没跑（Host 那一段没改）。
