# `@prologue/sdk`

要嵌入消费 App 的那一份 TypeScript 引擎。创建 Runtime、开会话、调模型、跑 Agent 和工具，都从这里进。

SDK 规定合同和状态机，Host 负责凭据、HTTP 和磁盘。App 使用包根和公开子路径。

Tauri 原生 Host 通过系统凭据库管理密钥。Node Host 适合开发和 headless 场景，使用同进程闭包，同进程代码和内存转储仍可读取密钥。需要进程隔离时选原生 Host。

## 入口选择

从包根导入 createRuntime。Node 和 Tauri 应用分别从 @prologue/sdk/node 和 @prologue/sdk/tauri 装配 Host。@prologue/sdk/testing 供测试使用。模块职责与产品定义随源码提供，见 packages/sdk/src/README.md 和 docs/product/requirements/。

Swift 等原生应用可从 `@prologue/sdk/native` 导入 `createNativeModelHost`，传入应用实现的 `NativeModelTransport`，搭配 `model-only` 使用。原生端负责凭据、模型请求、存储和时钟。选传 `claimModelImage` 时，应用通过 `runtime.resources.claimModelImage(ticket)` 取得图片资源引用。票据只能用一次，原生端在派发前再次校验授权并替换占位符，取消或关闭时销毁暂存。这个入口不提供工作区和命令。

## 公开面的成熟度

公开接口分两档。

- **稳定**：有真实消费者在用，或是 `Runtime` 上分册定义的能力。破坏性变更走主版本。
- 试验性积木从 @prologue/sdk/experimental 显式导入，合同可能随实际接入调整。

随源码提供的 packages/sdk/test/public-api.snapshot.txt 记录导出名与类型。Runtime 上标注 @internal 的 random、assembled 和 defaults 不属于稳定合同。

## 变更日志

### 未发布 · 模型专用原生宿主

增加 `@prologue/sdk/native` 和图片引用接口。原有 Node、Tauri 宿主无须实现图片票据。

### 未发布 · 会话交接保留待核实的写入

可信 App 可向 `runtime.handoffSession` 传入 `acknowledgeUnknown`。包根导出元素类型 `UnknownForHandoff`。不提供清单时，未知写入仍会阻止交接。请先处理未决审批，再逐笔确认本次要移交的操作。以下示例假定只有这一笔写入待查。

```ts
const dispatch = await runtime.effects.inspectDispatch(effect)
const receipt = await runtime.handoffSession({
  from: session.ref,
  idempotencyKey,
  acknowledgeUnknown: [{ run: run.ref, effect, dispatchFingerprint: dispatch.fingerprint }],
})
const successor = await runtime.sessions.open(receipt.sessionSuccessor)
```

`SessionHandoff.checkFirst` 始终是数组。同键重试可沿用原会话和原任务板选择找回清单。用其中的 `effect` 调用 `runtime.effects.inspectDispatch` 查最新结果，拿到原 Host 回执后可用 `runtime.effects.reconcile(effect, { kind: "host-receipt", receiptId })` 对账。交接不会重发，核实前继任会话继续停写。指纹可能含工具输入，请勿记录到日志或发给模型。

## 不做什么

消费应用拥有界面、项目、任务和按钮状态。SDK 使用凭据引用。

## 在源码根目录验证

```bash
pnpm build
node scripts/quality.mjs ts consumer docs rust host-cage
```

构建成功后清理失去源码的旧 JS 和声明对。消费检查会安装干净包并拒收没有对应来源的输出。真实 Provider 验证使用独立配置和已授权的凭据，仅运行本机 Host 测试无法证明真实模型可用。

源码执行队列见 docs/slices/requirement-order.md。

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

## 上下文预算、工作区读取与观察

用 `config: { context: { maxUntrustedChars: { windowRatio: 0.25 } } }` 选择单条外来正文预算，实际大小随 `startAgentRun` 的 `context.windowTokens` 变化。保留原固定数字和默认不截（省略 / `Infinity`）的用法。需查看原始跨会话信件时，从 `pack.items` 或 `pack.omitted` 取得 `item.envelope` 后调用 `runtime.delivery.get(item.envelope)`；应用启用终态回收且 `payloadReleased` 为 `true` 时只剩元数据与引用。

工作区整读默认保留全文。App 可指定 `config.workspace.read.wholeReadBytes`，超出时返回前段与总行数；显式传入 `Infinity` 可移除场景包指定的截点。模型的工具观察上限仍另算，行窗读取才显示行号。

行窗 `await reader.read({ path, lines: { from: "tail", take: 3000 } })` 按请求取末尾 3000 行，返回实际行号与整份摘要（不设 `MAX_READ_LINES` 固定顶）。自定义 Host 可用同一 `readFile` 实现分块取窗并返回 `range`，仅支持全文的 Host 由 SDK 对全文取窗。

如需整文件覆写，先 `await reader.read({ path })` 确认全文与磁盘摘要。`runtime.workspace.observedOn(rootRef).seen(path)` 可只读查询已读版本，项目说明不会替用户或模型确认读过。

## Host 协议 5.0、进程双游标与吸入

当前 SDK 与原生 Host 统一使用 **Host 协议 5.0**。SDK 与原生壳成对升级和回退，旧主版本混装在握手返回 `HOST_PROTOCOL_MISMATCH`。

后台命令用 `backgroundOutput(commandId, cursor, stderrCursor)`，交互进程用 `readInteractive(sessionId, cursor, stderrCursor, waitMs)`。将两路返回的字节位置分别传回，并检查 `droppedBytes` 与 `stderrDroppedBytes`。交互读取省略 `stderrCursor` 时错误流只交付一次。

`discoverSkills({ dirs, maxSummaryChars, async *read(dir) { yield { path: dir + "/SKILL.md", text: await load(dir) }; } })` 逐份产出目录，已有返回文件数组的异步读取器继续适用；扫描不执行 Skill。

直接使用 `HostIntake` 时，`open` 返回的 source 若未成功 `stage`，调用 `await intake.discard({ stageIds: [], sources: [source.ref] })`；经 `runtime.beginIntake` 加入文件会自动处理。自定义 Host 在 `discard` 内同时处理可选的 `sources`。

## 上下文压缩与同模型压缩器

SDK 不再对摘要设内置字数顶（已移除 `MAX_COMPACTION_SUMMARY_BYTES`），消费方可直接提交自然语言工作快照，SDK 校验真实缩短和上下文窗口。确有单独预算时设置 `config.context.compaction.maxSummaryBytes`；自定义摘要器从请求的 `maxSummaryBytes` 读取可选声明，不自行复制常量或截断原文。

`CompactionModelRun` 的取消与用量按终态收尾，不按秒数猜。使用 `runtime.sessions` 无附加要求；外部实现应在发完用量后发终态，确认已封口且不会再发终态时提供只读 `sealed`，取消完成为 `true` 才按封口处理；取消失败不得提交部分摘要。

`createSameModelCompactor` 的冷请求没有独立默认字数、块数或尝试次数。可选 `maxInputChars` 按系统文字、换行和用户材料合计 UTF-16 码元；Agent 同时交入真实窗口计量，复用前缀仍由父请求核账。超出预算或 Provider 报明确窗口溢出时按完整码点逐段送入，保留来源和前次工作快照，已成功部分不因后续溢出重跑；连分隔符、前次快照和一个码点也放不下时保留原文并报告失败。分块可能发生多次收费调用，每次均服从调用方的预算与取消。

### 按需绘制插图

从 `@prologue/sdk/illustration` 导入。发现阶段只提供 `illustrationSkill.name` 和 `summary`，模型选择后才提供 `body`。用 `illustrationGuide` 说明这次宿主可用格式。若需要预检，将 `illustrationTool` 声明交给已有工具目录，在获准的轮次用 `checkIllustration(input)` 取得诊断。修改时重交完整稿。工具回执本身不展示图，也不证明图文相符。

```ts
import { decodeVisual, restoreValues } from '@prologue/sdk/illustration'

const figure = decodeVisual(completeBlock, 'motion')
if (figure) {
  const state = restoreValues(figure, savedValues)
  // 应用显示静态 SVG 或声明式图形，管理状态的归属和保存时机。
}
```

只接受最终答复中独立且完整的图稿块。未提供格式或稿件损坏时返回 undefined，保留正文即可。传 `svg` 只接收静态图，传 `motion` 还可接收无脚本动画。只有提供隔离运行环境才能启用 `web`。该值允许返回未经信任的 HTML 源码，不能在应用页面中执行。SVG 用图片方式展示。
