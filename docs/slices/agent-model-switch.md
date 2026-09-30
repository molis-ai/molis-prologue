# 中途换模型：在下一个模型边界换目标，轨迹保留

> 状态：done（2026-09-30）。队列项：[开始时指定](../product/requirements/engines/agent/start-input.md)（第 9 段）的「中途换模型」由应有落地；来源是 2026-09-30 对照别家 harness 的第 4 项。

## 完成后能做什么

一次 Agent 还在跑，人在界面上换了模型（Claude Code 的 `/model`、Pi 与 OpenCode 的中途切换都是这个动作）。App 调 `control.switchModel(target)`：这一跑**不结束、不新开 Run**，已冻住的历史、工具名单、权限一样不动；从**下一个模型边界**起，请求发往新目标。账上留一条 `model-switched`。上一个模型的原生思考块**不跟着过去**——那条规则早就在。

## 当前问题与证据

- 两次 Run 之间换模型早就可以（每次 `startAgentRun` 自带目标，`history: "session"` 续聊保留轨迹）；缺的是**一跑之内**换。
- [control.md](../product/requirements/engines/agent/control.md) 明写「转向不改当前轮已冻住的模型」——所以换模型不能借转向的口子，它是**另一条命令**，有自己的校验和事件。
- 恢复那一册说恢复不是续跑：崩了之后旧 Run 只修终态、不复活循环。所以「排了队还没到边界的换模型」在崩溃时丢掉是可接受的，落地的那一次已经在账上。

## 调用链与写主人

```text
App → control.switchModel(target)
    → composition 的校验钩子：adapter 装了吗、这一跑冻住的 params 新协议支不支持
    → 通过：排进控制面（后一次盖前一次）；失败：零变化，原目标照跑
循环 → 下一个模型边界（转向之后）取走它 → 发 model-switched → 之后每次调用按新目标准备
```

- 命令与排队归 Agent 控制面（`agent/core/control.ts`）；边界消费归循环（`agent/core/loop.ts`）；校验所需的 adapter 名单和冻住的 params 由装配根接进钩子，控制面自己不认识协议。
- 事件形状归 Model（`ModelEvent`），只带协议名和模型名，不带凭据引用。
- 凭据：不给就沿用这一跑开始时的那一把；给了就用新的。

## 四层

- **硬边界：** 换目标只换「往哪儿发、发给谁」；权限、工具、工作目录、预算一样不扩；对已结束的跑换目标零变化；不支持冻住 params 的协议换不过去（和一次调用同一条判据，发出前失败）。
- **可替换：** 无——换的是目标，不是循环。
- **App 可配：** 无新配置。
- **用户可调：** 选哪个模型归 App 的界面，SDK 只收选好的目标。

## 包含

- `AgentControl.switchModel(target)` 与 `takeModelSwitch()`；`createAgentControl` 的 `onModelSwitch` 校验钩子。
- 循环：当前目标从 `recipe.start` 变成可在边界被替换的一份；备选链仍按开始时那份接在新目标后面。
- `ModelEvent` 加 `model-switched`。

## 不包含

- 纯模型调用（`session.startRun`）没有边界，不适用。
- 子 Agent 各有各的控制面，父亲换目标不传给孩子。
- 排队未落地的换模型跨重启保留（恢复不续跑，没有意义）。
- 按目录引用（`ModelCatalog`）换——和开始输入一样，这里收精确目标。

## 允许修改路径

`packages/sdk/src/agent/core/control.ts`、`agent/core/loop.ts`、`model/core/types.ts`、`composition/core/runtime.ts`；`packages/sdk/test/agent-model-switch.test.ts`；`docs/product/requirements/engines/agent/start-input.md`、`control.md`、`docs/slices/requirement-order.md`、`docs/slices/README.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：边界之前的请求仍发旧目标，之后发新目标；账上一条 `model-switched`；同一 Run 引用不变。
- 失败：协议没装 → `MODEL_PROTOCOL_UNSUPPORTED`；冻住的 params 新协议不支持 → `MODEL_PARAM_UNSUPPORTED`；跑已结束 → `RUN_NOT_RUNNING`。三种都零变化。
- 取消：边界之前取消，排着的换模型作废，不发事件。
- 恢复：不复活循环；已落地的换模型在账上。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/agent-model-switch.test.ts packages/sdk/test/agent-control-public.test.ts packages/sdk/test/agent-native-continuation.test.ts packages/sdk/test/model-fallback*.test.ts`。
2. 公开入口证据（内存 Host 探针）：暂停在工具回执后的边界，换目标，恢复；第二次请求的模型与地址是新的，正文里带着第一轮的用户消息与工具回执；`model-switched` 在账上且只有一条；后一次换盖前一次；三种失败零变化。
3. 真实 Provider 中途切换（MiniMax 两个模型）：本机无 Key，**未跑**。
