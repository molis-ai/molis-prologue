# Slice：Session 加密生命周期与 Run 终态回放

> 状态：done
> 完成等级：按两份完成门验收（跨重启事件账与桌面 smoke 见前提）
> 队列位置：第 3 段 ·「[Session 生命周期](../product/requirements/kernel/session/lifecycle.md)」与「[Run 与事件](../product/requirements/kernel/session/run.md)」
> 落点：`session/`、`composition/`（`sessions.create` / `open`）

## 用户结果

Session 默认落盘且**正文加密**；归档之后能按精确引用再打开、还能恢复成活跃；清除按密钥作废，之后读不到也打不开。两个 App 共用一个存储根也打不开彼此的 Session。已经跑完的 Run 可以按引用回放整本事件账，**Provider 调用次数为零**。

## 当前问题与证据

1. **Session 完全没有持久化。** `SessionState` 只有 `"active"`，`createSession` 就是个进程内闭包。`lifecycle.md` 的完成门「能创建加密 Session，归档后再打开，清除后不可读」四条一条都不成立。
2. **Run 没有精确引用，也不能回放。** `run.md` 的完成门要求「同一进程内已终态的有限结果可按精确引用回放，Provider 调用次数为零」——现役 `Run` 连 `ref` 都没有。

## 调用链与 owner

```text
runtime.sessions.create()            → 默认加密落盘（要 storage 能力）
runtime.sessions.create({ephemeral}) → 进程内，不承诺跨进程
runtime.sessions.open(ref)           → 按引用打开；异应用与已清除都是 undefined
session.startRun(...)                → Run 带 ExactRef<"run">
Run 到终态 → onTerminal 把整本事件账交给 Session
session.replay(runRef)               → 只读事件账，不碰 Host
session.archive() / restore()        → 状态落盘（CAS）
session.previewPurge() → purge(预览) → 版本变过则预览作废
```

- **`session/` 写** Session 与 Run 的状态、事件顺序、终态账。
- **`runtime/` 提供**按身份隔离的存储视图；隔离不是 `session/` 自己发明的。
- 事件账的**跨重启持久化**不在本刀（见前提）。

## 包含

- `SessionState`：`active` / `archived` / `purged`。归档是墓碑、**可恢复**；清除按密钥作废、不可逆。
- 默认加密：Session 私有正文走 `secureBody`，元数据只留状态。**加密不可用则创建失败**，不退成明文存一份。
- `ephemeral: true` 显式声明才不落盘。
- `sessions.open(ref)`：异应用、已清除、不存在，统一返回 `undefined`——报「不许」会泄漏存在性。
- 清除前预览带当时的版本；**过期预览不能拿来真删**（用存储的 CAS 版本判）。
- `Run.ref` + `session.replay(runRef)`：只读已终态的事件账。
- 一条重构：Session 的新建与重开合成**一个工厂**。第一版写成了「先造临时壳再绑回落盘记录」，持久化逻辑有两份——那是补丁摞补丁，已经拆掉。

## 不包含

- **事件账落盘**（跨重启回放）→ 见前提。
- 标签、收藏、按标签过滤列表（`lifecycle.md` 第 5 步的列表过滤）——没有必须档消费者。
- 「同一 Session 里改世界的写路径默认串行」——写路径在第 10 段才有。
- 「并行模型调用有上限」——并发发起者在第 14 段。
- 隐私开关（关掉推理细节）→ 归 `observability/` 的投影，第 4 段已有错误脱敏，完整隐私档等真有推理事件。

## 前提

1. **跨重启的是 Session 记录，不是事件账。** 本刀让 Session 的**状态**跨重启（归档后换实例仍能打开），但已终态 Run 的事件账仍在进程内 `Map` 里。`run.md` 的完成门本来就把跨重启部分标成「持久化进入切片后才适用」，事件账落盘归**第 13 段「导出与导入」**。届时这一项退回 `[~]`。
2. **桌面 smoke 未跑。**

## 行为

- **正常**：创建加密 Session → 归档 → 换实例打开 → 恢复 → 清除。已终态 Run 按引用回放。
- **失败**：归档态开 Run → `SESSION_NOT_ACTIVE`；清除态归档或恢复 → `SESSION_NOT_ACTIVE`；过期预览 → `SESSION_PURGE_PREVIEW_STALE`；未终态或跨 Session 的引用 → `RUN_NOT_REPLAYABLE`；无落盘能力建持久 Session → `HOST_CAPABILITY_MISSING`。
- **越权**：`open` 返回 `undefined`，不报拒绝。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（153 passed）、`cargo check`（通过）。

真实证据（`session-lifecycle.live.test.ts`，真实磁盘 + 真实加密 + 真实跨实例）：

- **加密 Session 的正文在磁盘上是密文**：把整棵存储目录拼起来搜 `sessionId`，搜不到。
- **归档后换一个 Host 实例仍能按引用打开**，状态是 `archived`，还能恢复成 `active`。
- 清除之后换实例也打不开，磁盘上记录已经没了。
- 同一个存储根，异应用 `open` 得到 `undefined`，自己那边打得开。

状态机单测 15 项（`session-lifecycle.test.ts`）：默认落盘带加密体、临时不落盘、无落盘能力时持久失败而临时仍可用、归档可再打开可恢复、归档态不能开 Run、清除后不可读不可打开、过期预览被拒且没删掉、别的 Session 的预览不能用、清除后不能归档/恢复、异应用打不开；回放五条——**Provider 调用次数为零**（比对 `commandCount`）、两次回放同一份账、未终态不可回放且不会悄悄再打模型、跨 Session 引用不可回放、取消也是终态且回放读到取消。

### 顺带

守护测试抓到我自己：session id 生成用了 `Date.now()`，违反「领域不直取系统时钟」。改成进程内计数器 + Runtime 随机源——种子下可复现，且不编码时间。
