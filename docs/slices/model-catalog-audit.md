# Slice：模型目录解析与审计投影

> 状态：done
> 完成等级：按两份完成门验收（桌面 smoke 未跑）
> 队列位置：第 4 段 ·「[模型目录与解析](../product/requirements/kernel/model/catalog.md)」与「[审计与错误](../product/requirements/modules/observability/audit.md)」
> 落点：`model/`（目录）、`observability/`（**第二个从 README 长成实现的模块**）

## 用户结果

App 可以登记有哪些模型、各自能干什么，然后按精确引用或用途解析出一份**改不动**的回执。两个模型都声称同一用途时解析失败，而不是悄悄挑一个。App 还能按一次 Run 拿到脱敏时间线；投影自己挂了不影响执行是否发生；公开错误里没有密钥也没有裸路径。

## 当前问题与证据

1. **没有模型目录。** `StartRunInput` 直接收 `protocol` + `endpoint` + `model`，能力靠调用方自己知道。`catalog.md` 完成门三条（引用解析出不可改回执、同名候选失败、备选链默认关）一条都没有落点。
2. **`observability/` 还只有 README。** 错误码在 `kernel/`（那是对的——错误类型是共用原语），但**对外投影**没有：没有安全摘要订阅、没有分轨、没有「投影挂了不影响执行」的保证。
3. **公开错误的清洁没有东西守着。** 现役错误确实不带密钥和裸路径，但那是靠「碰巧写对了」。

## 调用链与 owner

```text
runtime.models.register(entry)          → 登记：协议、端点、model、用途、能力
runtime.models.resolve({ref} | {purpose}) → 冻住的回执；歧义失败
run.subscribe(e => projection.observe(e)) → 只读投影
projection → AuditSink                   → sink 抛出一律吞掉
```

- **`model/` 写**目录与当次解析回执。回执 `Object.freeze`，拿到之后改不了。
- **`observability/` 只读投影**。它写不回执行账，也不许卡住执行。
- 错误的**类型与机器码**留在 `kernel/`；本模块拥有的是对外投影与清洁判据。

## 包含

- `ModelCatalog`：`register` / `list` / `resolve`。
- 能力**要明说**（`structuredOutput` / `promptCache` / `tools`），不靠品牌名猜——猜错了会在发出前一刻才炸。
- 端点必须 https，本机回环例外（本地模型服务通常没有证书）。
- 用途歧义 → `MODEL_PURPOSE_AMBIGUOUS`；引用不存在 / 用途没人认领 → `MODEL_NOT_FOUND`。
- 解析回执 `Object.freeze`，并记下 `resolvedBy: reference | purpose`。
- `createAuditProjection(sink)`：把 Run 事件投影成脱敏时间线，序号由投影给。**不抄模型正文**——`text-delta` 只记「有字出来」。
- 不认识的事件种类 → `unknown`，保留类型名，不丢弃也不当成成功。
- **sink 抛出一律吞掉**：指标挂了不改变业务结果。
- `isPublicErrorClean`：裸路径（`/Users/`、`/etc/` 等）和密钥形状（`sk-…`、`Bearer …`）的判据，由 live 测试对真实失败路径逐条验。

## 不包含

- **备选链（故障转移）** → `catalog.md` 第 4 步标为 `应有`。本刀只保证「默认关」——现役根本没有这条路径，所以默认就是关的。
- 失败建议（第 5 步，`应有`）、自定义端点的额外形态（第 3 步，`应有`）。
- 探测（第 6 步）——「可查是否就绪」需要一次不消耗推理预算的请求，没有必须档消费者。
- 用量查询入口（`audit.md` 第 5 步）——数字来自 `model/usage`，那在第 13 段。
- 卡片事件（`应有`）、完整隐私档。
- 目录的**落盘**：现役目录是进程内的。跨重启登记要等 AppData（第 12 段）。

## 前提

1. **`resolve` 的回执还没有接进 `startRun`。** 现役 `StartRunInput` 仍直接收协议和端点。把它改成只收 `ModelResolution` 会动公开合同，且真正需要它的是 Agent 那条路（第 9 段的「开始时指定」要求权限求交与冻住）。**第 9 段接线时这一项退回 `[~]`。**
2. **目录不落盘**，见上。
3. **桌面 smoke 未跑。**

## 行为

- **正常**：登记后按引用或用途解析出冻住的回执；订阅拿到脱敏时间线。
- **失败**：歧义 → `MODEL_PURPOSE_AMBIGUOUS`；引用/用途找不到 → `MODEL_NOT_FOUND`；非 https 端点 → `RUNTIME_OPTIONS_INVALID`。发出次数为零。
- **投影失败**：吞掉。Run 照跑到终态。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（168 passed）、`cargo check`（通过）。

真实证据（`audit-clean.live.test.ts`，真实磁盘 + 真实路径 + 真实密钥）——把**九条真实失败路径**逐条过清洁判据：

- 工作区：越根 `../../../etc/passwd`、指向 `/etc/passwd` 的符号链接、找不到的文件——错误里既不含项目绝对路径，也不含 `/etc/`。
- 密钥与出网：明文 http 被拒、私网 `169.254.169.254` 被拒、许可已用掉——都不含那串明文 Key。
- 存储：版本冲突、`..` 片段、没有加密体——都不含存储根路径。

状态机单测 12 项（`model-catalog-audit.test.ts`）：目录六条（引用解析 + 回执冻住不可改、用途唯一候选成功、两候选失败、引用/用途找不到、非 https 拒而回环放行、能力要明说）；审计四条（脱敏时间线且序号连续、**指标挂了 Run 照样完成**、失败记稳定机器码且不含密钥、未知事件标 unknown）；清洁判据两条。

### 关于 ✅ 只调模型

场景分册的验收是「真实 Host 打真实地址，看到流式文本、一次取消、一次失败；App 只从公开包根引入」。前两项在 S1 已经用真实 MiniMax 验过，第三项由现役 live 测试全部只从 `../src/index.js` 引入保证。**但「干净安装」那一半要等第 5 段**——现役包是 `private: true` 按路径消费。所以这一段的 `✅` 暂不勾。
