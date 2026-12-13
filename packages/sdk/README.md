# `@prologue/sdk`

要嵌入消费 App 的那一份 TypeScript 引擎。创建 Runtime、开会话、调模型、跑 Agent 和工具，都从这里进。

它规定合同和状态机，但不自己保管 API Key、不自己发 HTTP、不自己读写磁盘。这些交给原生 Host。App 只走包根公开入口，不 deep import。

**Host 选型会影响这条边界。** Tauri / 原生 Host 把密钥交给钥匙串，JavaScript 域代码拿不到明文；Node Host 是同一进程内的开发 / headless Host，密钥只留在 Host 闭包里、域代码拿不到，但同进程代码和内存转储能拿到——它不是钥匙串级隔离。需要严格密钥边界时用原生 Host，见 [`src/host/README.md`](./src/host/README.md)。

## 现役模块

模块清单和各自职责见 [`src/README.md`](./src/README.md)。功能定义在 [`docs/product/requirements/`](../../docs/product/requirements/)，本包不复述。

现役树只包含已经做过的模块。需要新模块时由带来它的队列项新建，不预建空壳。

## 公开面的成熟度

根入口导出的名字分两档：

- **稳定**：有真实消费者在用，或是 `Runtime` 上分册定义的能力。破坏性变更走主版本。
- **experimental**：已实现、已测试，但**还没有真实消费者、或没接到 Runtime 上**——要么是独立的积木（调度、精炼、插件目录、数据源注册表……），要么是被顺手导出的内部常量。**可以用，但不承诺稳定**：有第二家 App 真去用之前，形状可以改，不走主版本。

公开面的导出名与类型形状只由一份快照守着：[`test/public-api.snapshot.txt`](./test/public-api.snapshot.txt)（`scripts/public-api.mjs` 生成与比对，`pnpm quality:api:update` 更新）。`Runtime` 句柄上标 `@internal` 的三个成员（`random`、`assembled`、`defaults`）同理，不是稳定合同。

## 不做什么

不提供产品 UI。不拥有消费 App 的项目、任务和按钮状态。不在 JavaScript 里保存或读回 API Key。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test
```

真实证据走 `test/*.live.test.ts`，需要仓库根 `.env.local` 里的 Key。缺 Key 时跳过，**跳过不算完成证据**。

下一项做什么看 [`docs/slices/requirement-order.md`](../../docs/slices/requirement-order.md)。

## 给业务请求估算费用

App 提供按百万 token 计的单价。查不到时返回 `undefined`。回执 `usage-recorded` 的 `receipt.cost.source` 区分上报、估算和未知。单价由应用维护，同一套路径同时支持单次调用和 Agent。

```ts
import type { ModelPrice, PriceEstimator } from "@prologue/sdk";

function pricesFor(catalog: ReadonlyMap<string, ModelPrice>): PriceEstimator {
  return ({ origin, protocol, model }) => catalog.get(JSON.stringify([origin, protocol, model]));
}
// createRuntime({ app, host, config: { model: { priceEstimator: pricesFor(catalog) } } })
```

Agent 的 `usage-recorded` 也包含已派出的模型工具用量，`callId` 用于按请求去重，带 `toolCallId` 的是工具费用。计算主模型上下文时跳过工具费用。

外接图像、转写与 TypeSafe Adapter 如果要让业务校验失败的响应保留已报用量，可在 readOutcome 接收可选尾参 reportUsage，一次 JSON 解码后先调用 reportUsage?.(receipt) 再检查内容。旧实现可继续按成功结果提供用量。

用 `config: { context: { maxUntrustedChars: { windowRatio: 0.25 } } }` 选择单条外来正文预算，实际大小随 `startAgentRun` 的 `context.windowTokens` 变化。保留原固定数字和不设置的用法。需查看原始跨会话信件时，从 `pack.items` 或 `pack.omitted` 取得 `item.envelope` 后调用 `runtime.delivery.get(item.envelope)`。

工作区整读默认保留全文。App 可指定 `config.workspace.read.wholeReadBytes`，超出时返回前段与总行数。显式传入 `Infinity` 可移除场景包指定的截点。模型的工具观察上限仍另算，行窗读取才显示行号。

行窗 `await reader.read({path, lines:{from:'tail', take:3000}})` 按请求取末尾 3000 行，返回实际行号与整份摘要。原 `MAX_READ_LINES` 已移除。自定义 Host 可以用同一 `readFile` 实现分块取窗，返回 `range`，仅支持全文的 Host 则由 SDK 对全文取窗。

如需整文件覆写，请先 `await reader.read({ path })`，确认全文与磁盘摘要。`runtime.workspace.observedOn(rootRef).seen(path)` 可查询已读版本，原人工登记 `note` 已从运行中工作区移除。项目说明不会替用户或模型确认读过。

**Host 采用**　协议 4.0 要求原生壳与 SDK 一起升级或回退。自定义 Host 完成整读与显式上限、命令进度等合同后使用同一协议主版本。旧 3.x 在握手返回 `HOST_PROTOCOL_MISMATCH`。

`discoverSkills({ dirs, maxSummaryChars, async *read(dir) { yield { path: dir + '/SKILL.md', text: await load(dir) } } })` 逐份产出目录。已有返回文件数组的异步读取器继续适用。扫描不执行 Skill。

直接使用 HostIntake 时，open 返回的 source 若未成功 stage，请调用 `await intake.discard({ stageIds: [], sources: [source.ref] })`。通过 runtime.beginIntake 加入文件会自动处理。自定义 Host 在 discard 内同时处理可选的 sources。

不再导出 MAX_COMPACTION_SUMMARY_BYTES。消费方可直接提交自然语言工作快照，SDK 校验真实缩短和上下文窗口。确有单独预算时，设置 config.context.compaction.maxSummaryBytes。自定义摘要器从请求的 maxSummaryBytes 读取可选声明，不要复制常量或自行截断原文。

CompactionModelRun 的取消与用量按终态收尾，不按秒数猜。使用 runtime.sessions 无附加要求。外部实现应在发完用量后发终态，确认已封口且不会再发终态时可给只读 sealed，取消完成时为 true 才按封口处理。取消失败时不能提交部分摘要。

createSameModelCompactor 的冷请求没有独立默认字数、块数或尝试次数。可选 maxInputChars 按系统文字、换行和用户材料合计 UTF-16 码元。Agent 同时交入真实窗口计量，复用前缀仍由父请求核账。超出预算或 Provider 报明确窗口溢出则按完整码点逐段送入，保留来源和前次工作快照。已成功部分不因后续溢出重跑。连分隔符、前次快照和一个码点也放不下时保留原文并报告失败。分块可能发生多次收费调用，每次都应服从调用方的预算与取消。
