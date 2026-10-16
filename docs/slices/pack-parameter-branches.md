# 会话给自己包里的工具参数加分支

> 状态：done（2026-10-16）。消费侧（Molis）点名的缺口，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。需求见 [场景包](../product/requirements/modules/scenario-pack/pack.md)「会话给参数加分支」。

## 完成后能做什么

1. App 绑包时给一个 `parameterBranches`：工具名 → 「属性名 → 几份 JSON Schema」。每次组请求时现问一次，所以可以跟着这一跑走到了哪变（比如只给找过的那几样）。
2. 声明出去的那个属性是 `anyOf: [...分支, 登记时那一份]`；顶层的参数名、必填项、`additionalProperties` 一个不变。
3. 调用照旧按登记核：分支以外、登记收的写法照样执行；登记不收的照样拒，有没有分支都一样。
4. 只问这一条会话自己包里的工具；系统工具、MCP、App 直接登记的、别的包的都不问。
5. 点了登记里没有的属性就是 App 写错了：开跑时就错的起不来，跑到一半错的那一跑失败，都是 `SCENARIO_PACK_INVALID`。不悄悄丢掉。
6. 延后的工具一样：`find-tools` 交出的形状、之后照常声明的形状都带着分支。

## 当前问题与证据

- 工具目录是一台 Runtime 一本，一个名字只登记一份形状（版本号是形状指纹）；场景包按会话绑，但绑的是同一份定义，同 id 不同形状的包会被 `SCENARIO_PACK_INVALID` 拒。所以「同一个工具在这条会话里多告诉模型几种写法」在 SDK 之外做不到。
- Molis（2026-10-16，P3c）：助理的动作网关是一个固定的包，`read-capability`、`change-capability` 等几样共用一份参数：身份三个字符串加 `input`（六种 JSON 类型都收）。能力真正的形状只在 `find-capabilities` 的结果文字里，模型写出 `{"item"}`、字符串布尔这类东西。按能力各开一个工具不行：Molis 主轮正好 20 个工具，再多一个就整批延后；而整个目录有四百多样，全声明进去十几万字节。所以要的是「已有的那个工具，这一跑多声明找过的那几样」。

## 调用链与写主人

```text
绑包
sessions.create / open({ pack, executors, parameterBranches })
→ bindSessionPack：和执行器一样存成这条会话的活对象 → 开跑时冻这个引用

这一轮给模型的工具
recipe.splitSpecs → visibleToolSpecs
→ 目录里的登记：是这条会话自己包里的 → parameterBranches(name) → withBranches(登记, 分支)
→ splitDeferredTools → declaredSplit → toolSpecs（请求、窗口估算、压缩、find-tools 结果都用这一份）

调用
loop-tools → invoker.checkArgs(registration)：只认登记，不看分支
```

- 写主人不变：分支是 App 的活对象，SDK 不存、不落盘。重启后 App 再绑一次包时再给。
- 每次组请求都现问：窗口估算、请求本身、明文调用提升和压缩用的都是同一次 `toolSpecs()` 算出来的那一份。

## 四层

- **硬边界：** 分支只能**加在登记里已有的属性上**，登记时那一份永远是其中一支；顶层参数名、必填项不变。Tool 那道门照旧按登记核（必填、允许的参数名、幂等键），所以分支不放宽也不收紧能调什么。只问自己包里的工具。
- **可替换：** 无新槽。
- **App 可配：** `parameterBranches`，可选；不给就和以前一字不差。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`sessions.create` / `open` 的选项与公开类型 `PackParameterBranches`；绑定里存、开跑时冻；`visibleToolSpecs` 里给自己包的登记套分支；`find-tools` 交出的形状跟着带。
- 不包含：给系统工具、MCP 工具加分支；改顶层参数、必填项；按分支核调用（那是 App 执行器的事，Molis 在审查前另核）；大小上限（App 自己定，SDK 照旧用窗口估算把整份请求算进去）。

## 允许修改路径

`packages/sdk/src/composition/core/{session-pack-bindings,session-surface,runtime,agent-run-recipe,index}.ts`、`packages/sdk/src/composition/api/index.ts`、`packages/sdk/src/index.ts`、`packages/sdk/test/pack-parameter-branches.test.ts`、`packages/sdk/test/__snapshots__/public-surface.txt`、`docs/product/requirements/modules/scenario-pack/pack.md`、`docs/product/requirements/modules/tool/deferral.md`、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：给了分支的那条会话，声明里那个属性多了几支；别的会话、别的工具照旧。
- 失败：点了登记里没有的属性，或给的不是对象，`SCENARIO_PACK_INVALID`：开跑时起不来（模型那边一次请求都没发），跑到一半那一跑失败。App 自己的回调抛错照原样往上抛。
- 取消：没有新的取消点。
- 恢复：分支不落盘。重启后 App 再绑包、再给回调；它答什么，下一次请求就声明什么。

## 验证与完成标准

`pack-parameter-branches.test.ts`，6 条：

1. 同一个包两条会话：给了分支的那条请求里有 `anyOf: [分支, 登记那一份]`，顶层参数名、必填项、`additionalProperties` 不变；另一条和登记一字不差。
2. 一跑之中分支变了：第一次请求没有分支（一支都没有时不包 `anyOf`），工具跑完之后的第二次请求带上新的那一支。
3. 调用照旧按登记核：不合分支、登记收的照样执行；少了登记必填的照样拒。
4. 只问自己包里的工具：回调只听到 `acme-lookup`，系统工具和直接登记的都没问；回 `undefined` 时与登记一字不差。
5. 点了登记里没有的属性：开跑时就错的，`startAgentRun` 被拒，模型那边没有请求；跑到一半错的，那一跑 `failed`，第二次请求没发。
6. 延后了：第一次请求里没有它；`find-tools` 的结果里有分支；第二次请求声明的形状带着分支。

2026-10-16 在这台机器上：

- `tsc --noEmit -p tsconfig.typecheck.json` 退出码 0。
- 1～6 里除 3 以外的 5 条，在旧实现（`be78f726` 的 `src`）上失败。3 在旧实现上也过：它守的是新行为不越界。
- 全库 `vitest run`，除去 `desktop-computer-use.live`（它会操作真实桌面，按用户的规矩不跑）：355 个文件里 349 通过、6 跳过；3944 条通过、21 跳过、0 失败。公开面快照先红了一次，差别只有多出的 `type PackParameterBranches` 一行，已更新。
- 消费侧：Molis 换包后，助理网关用它声明找过的能力，另有用例；真实模型评测由 Molis 那边跑。
