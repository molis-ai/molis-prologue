# 推理力度：一次调用的旋钮，两条协议各自翻译

> 状态：done（2026-09-30）。队列项：[一次调用](../product/requirements/kernel/model/call.md)（第 4 段）的补充；来源是 2026-09-30 对照别家 harness 的第 1 项。

## 完成后能做什么

App 在发起一次模型调用或一次 Agent 执行时，可以说「这一次想多想一点 / 少想一点」：`params.reasoningEffort` 取 `low` / `medium` / `high` / `xhigh` / `max` 之一。Runtime 可以给一个默认档（`config.model.reasoningEffort`），场景包也可以带一档，显式的盖默认的。两条内置协议线各自翻译成对方的字段；不支持这个旋钮的 adapter 在发出前失败，出网次数为零。

## 当前问题与证据

- `ModelParams` 只有 `thinking: adaptive | disabled`（开关），没有力度。Claude Code、Codex、OpenCode、DeerFlow、MiniMax 都把力度做成一次调用的参数；Character 分册「绑推理力度」那条应有也因此没有依托。
- 2026-09 的线上形状（[claude-api 技能](../../AGENTS.md)与 MiniMax 文档核过）：Anthropic Messages API 与 MiniMax 的 Anthropic 兼容端点把力度放在 `output_config.effort`，五档 `low` / `medium` / `high` / `xhigh` / `max`；OpenAI 兼容线是顶层 `reasoning_effort`（MiniMax 同名，五档一样）。`budget_tokens` 在现行 Anthropic 模型上已被拒，两条内置线都没有它的落点——**思考预算这一半不做**，理由记在下面。

## 调用链与写主人

```text
App → session.startRun({ params }) / runtime.startAgentRun({ start: { params } })
    → composition：按这条会话冻住的配置（App 显式 › 场景包 › 模块默认）补上默认档
    → session/core：预检 assertParamsSupported（adapter 不支持 → 失败，零出网）
    → model/core prepareWire → adapter.buildBody（翻译成线上字段）
    → Host 出网门 → Provider
```

- 参数合同与闭集归 Model（`model/core/adapter.ts`）。
- 翻译归两份内置 adapter（`model/plugin/`）。
- 默认档归 Runtime 配置（装配根 `composition/core/config.ts` 的 `config.model`；该文件原在 `runtime/core/`，2026-10-01 上移），由装配根在开跑那一刻按会话解析并冻住。
- Session 只把参数传下去；不长自己的默认。

## 四层

- **硬边界：** 旋钮闭集；不支持就发出前失败，不删字段、不降级。SDK 不按模型名或地址猜哪一档合法：对方不认的档位由对方拒，这边照实报，不换一档再试。
- **可替换：** adapter 自己声明支不支持 `reasoningEffort`，怎么翻译由它定。自带的 adapter 不声明就是不支持。
- **App 可配：** `config.model.reasoningEffort` 作 Runtime 默认；场景包的 `config.model.reasoningEffort` 作一层（App 压得住包）；每次调用的 `params.reasoningEffort` 盖过两者。
- **用户可调：** 在界面上选档归消费 App；SDK 只收选好的那一档。

## 包含

- `ModelKnob` 加 `reasoningEffort`；`ModelParams.reasoningEffort`；闭集 `REASONING_EFFORTS` 与类型 `ReasoningEffort` 公开导出。
- 两条内置 adapter 声明支持并翻译：OpenAI 兼容 → `reasoning_effort`；Anthropic 兼容 → `output_config.effort`。
- `config.model.reasoningEffort` 默认档；装配根在纯模型调用与 Agent 两条路上都按「显式 › 会话冻住的配置」合并（`withParamDefaults`）。
- 默认档进的是同一条预检：配了一档而这台 Runtime 装的 adapter 不支持，第一次调用就失败，不静默丢掉。

## 不包含

- **思考预算（`budget_tokens` 一类）。** 现行 Anthropic 模型已拒收，MiniMax 与 OpenAI 兼容线都没有对应字段——今天没有一条内置线能把它发出去，做了就是一个只能在类型上看见的旋钮。要接的那家 Provider 出现时，作为新旋钮加进闭集。
- 力度与 `thinking` 的组合校验。两样在 Anthropic 线上可以同时给（效果由对方定），SDK 不替调用方判断矛盾。
- Character 绑力度（仍是 [profile.md](../product/requirements/modules/character/profile.md) 的应有）；按模型登记「支持哪几档」（目录那一册没有这一项，不为它先加字段）。
- OpenAI 兼容线上的 `thinking` 开关（MiniMax 的 OpenAI 兼容端点收，OpenAI 本家不收；维持不声明）。

## 允许修改路径

`packages/sdk/src/model/core/adapter.ts`、`model/core/index.ts`、`model/api/index.ts`、`model/plugin/registry.ts`、`model/plugin/openai-compatible.ts`、`model/plugin/anthropic-compatible.ts`、`runtime/core/config.ts`、`session/core/session.ts`、`composition/core/runtime.ts`、`src/index.ts`；`packages/sdk/test/model-reasoning-effort.test.ts`、`test/model-reasoning-effort.live.test.ts`；`docs/product/requirements/kernel/model/call.md`、`packages/sdk/src/model/README.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：给了档位，请求体里看得见对应字段；没给就没有那个字段；默认档只在没显式给时出现。
- 失败：闭集外的值、adapter 不声明支持 → `MODEL_PARAM_UNSUPPORTED`，发出前，出网为零，错误说得出是 `reasoningEffort`。对方拒收某一档 → 走既有的对方错误路径，不换档重发。
- 取消 / 恢复：不变，跟随一次调用那一册。

## 验证与完成标准

1. `./node_modules/.bin/tsc -p tsconfig.typecheck.json --pretty false`；`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`。
2. `./node_modules/.bin/vitest run packages/sdk/test/model-reasoning-effort.test.ts packages/sdk/test/model-thinking.test.ts packages/sdk/test/model-params.test.ts packages/sdk/test/live-tree.test.ts packages/sdk/test/reachability.test.ts`。
3. 真实 Node Host 证据：`packages/sdk/test/model-reasoning-effort.live.test.ts` 起一台本机 HTTP 服务，只走公开入口，真实网络，两条协议各抓一次请求体，核对字段确实到了线上；默认档与显式档各一次。
4. 真实 Provider 证据（MiniMax M3.1 Anthropic 兼容端点接受 `output_config.effort`）：本机没有 `MINIMAX_API_KEY`，**未跑**。完成等级按第 3 条算，不宣称 Provider 侧已验。
