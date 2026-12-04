# Slice：大结果的暂存与原子发布

> 状态：done
> 完成等级：按完成门验收（落盘与吸入见前提）
> 队列位置：第 5 段 ·「[引用与发布](../product/requirements/kernel/resource/publish.md)」
> 落点：`resource/`（**第三个从 README 长成实现的模块**）

## 用户结果

大正文和二进制对外只给精确引用——事件、错误、句柄里都不放整段正文。未发布的暂存块读不成正式资源。容量在**分配阶段**就判，不等到撑爆内存。写少了不许发布，所以不会留下「看起来成功、内容残缺」的资源。

## 当前问题与证据

`resource/` 只有 README。这一项挡在 Tool（第 7 段）前面：`tool/invoke.md` 第 3 步是必须档，明写「大正文进资源引用」。没有它，工具观察就只能整段塞进事件——正是这一块要挡住的事。

## 调用链与 owner

```text
runtime.resources.stage(declaration)   → 容量在这里判；超限直接失败
  stage.write(bytes)                   → 暂存，**不可正式读**
  stage.publish()                      → 原子：published 里出现那一刻才可读
runtime.resources.inspect(ref)         → 未发布/已放弃取不到
runtime.resources.read(ref, offset, n) → 分块，一次不超过 maxChunkBytes
```

- **`resource/` 写**发布与引用。JavaScript 不持有正文拷贝当持久态。
- 本机吸入路径、过期回收归同模块的另两份分册（第 11 段）。
- 模型怎么组 multipart 不在这里。

## 包含

- `stage` / `write` / `publish` / `discard`；`inspect` / `read`。
- 四道容量闸：单资源 `maxBytes`、单次读 `maxChunkBytes`、同时打开的暂存数 `maxOpenStages`、累计已发布 `maxTotalBytes`。**都在 `stage` 阶段判**（除了分块读上限）。
- 声明字节数与实际写入必须相等才能发布——写少了 `RESOURCE_DECLARATION_INVALID`，写多了在 `write` 那一刻就 `RESOURCE_LIMIT_EXCEEDED`。
- 发布是原子的：句柄进 `published` 那一刻才可读，失败则仍不可读。
- 已发布或已放弃的暂存不能再 `write` / `publish`。

## 不包含

- **本机吸入**（大文件由 Host 读进来）、**血缘**、**过期回收** → 第 11 段的另三项。
- **落盘**：现役资源在进程内。跨重启的资源引用要接 Host 存储的加密体，见前提。
- 模型侧的图文 multipart 组装。

## 前提

1. **资源不落盘。** 现役 `createResourceStore` 是进程内的：进程退出资源就没了。分册说「不学用 Mock 存储证明加密发布」——真正的加密发布要接 `host.storage` 的 `secureBody`。**第 11 段「本机吸入」是它的第一个真实下游，届时这一项退回 `[~]`。**
2. **还没有真实消费者。** 工具观察在第 7 段才会用它。本刀的完成门（未发布不可读、超限在发布前失败、引用里无正文）可以直接验，但「事件里只有引用」要等 Tool 接上才能端到端证明。

## 行为

- **正常**：声明 → 写满 → 发布 → 按引用分块读。
- **失败**：未发布读 → `RESOURCE_NOT_PUBLISHED`；超单块/打开数上限 → `RESOURCE_LIMIT_EXCEEDED`；累计（共用容量）满了 → `RESOURCE_CAPACITY_FULL`；写入量与声明不符、读偏移越界 → `RESOURCE_DECLARATION_INVALID`。
- **取消**：`discard` 之后永远读不到——未发布的块不能被当成成功结果读出。
- **恢复**：要么完整新值要么不发布，中间态不可读。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（180 passed）、`cargo check`（通过）。

状态机单测 12 项（`resource-publish.test.ts`）：

- **未发布不可读**四条：暂存块读正式资源失败、发布后才可分块读、放弃的永远读不到、发布过的不能再发布也不能再写。
- **要么完整要么不发布**两条：写少了发布失败且仍读不到、写多了在写的那一刻失败。
- **容量在分配前就判**五条：单块超限在 `stage` 失败且错误带上限值、累计超限在 `stage` 失败、同时打开数有上限、一次读不超过分块上限（要 100 只给 16）、越界偏移明确失败。
- **引用里不带正文**一条：句柄和错误序列化后都不含那 300 字节正文，但含得到人看的标签。
