# Slice：能力回执、应用身份隔离与幂等键

> 状态：done
> 完成等级：按两份完成门验收（桌面 smoke 未跑）
> 队列位置：第 2 段 ·「[能力是否可用](../product/requirements/kernel/runtime/capability.md)」与「[应用身份与幂等](../product/requirements/kernel/runtime/identity.md)」
> 落点：`runtime/`（**终态骨架里第一个从 README 长成实现的模块**）、`composition/`（公开面）

## 用户结果

App 能查到「要的能力」和「实际有的能力」，未装的入口稳定返回不可用且外部副作用为零。两个 App 装在同一台电脑、共用同一个存储根，也读不到彼此的数据，而且越权的形状是「没有」而不是「不许」。同一个幂等键同一份内容不会跑两次；同一个键不同内容冲突而不是覆盖。抖动在同一颗种子下可复现。

## 当前问题与证据

1. **能力表只能整表读，没有「请求 vs 实际」，也没有调用前核对。** `createRuntime` 会在启动时求交，但之后每个入口都不再核；`capability.md` 第 2、3 步要求调用前核对且两边都进回执。
2. **存储完全没有身份维度。** 上一刀刚做的 `NodeStorage` 按 `kind` + `id` 寻址，**两个 App 共用一个存储根就会互相看到对方的记录**——这是我上一刀引进的真实缺口，`identity.md` 的完成门第一条正是这个。
3. **没有幂等账。** `identity.md` 第 3 步要求「同一键不同内容冲突，不覆盖」。
4. **随机源没有 Port。** `capability.md` 完成门要求「同一测试种子下抖动可复现」，且「领域模块不得直取系统随机源」。现役领域里确实没有直取——但那是靠「碰巧没有」，没有东西守住它。

## 调用链与 owner

```text
createRuntime
→ 握手 → 能力求交 → buildCapabilityReport（请求 + 实际 + 生效都留痕）
→ 冻住身份（只由握手派生）
→ ScopedStorage：把应用身份缀进寻址前缀
→ Runtime.store / .idempotent / .random / .capabilityReport
```

- **`runtime/` 写** Runtime 自己的事实：能力回执、身份范围、幂等账、随机源。
- **Host 写**存储原语。它不认识「谁的数据」——身份是 Runtime 的事实，所以隔离这一层由 `runtime/` 加。
- 落盘真值仍归 Host；`ScopedStorage` 只缀前缀，不自己碰盘。

## 包含

- `CapabilityReport`：`requested` / `actual`（四态全表）/ `effective`（只有 `present` 算）。
- `assertCapability`：调用前核对，不可用就抛且**外部副作用为零**。`Runtime.store` 与 `.idempotent` 都过这道。
- `ScopedStorage`：`<appId>~<kind>` 前缀。回执里把前缀剥掉，给回调用方自己的 `kind`。`~` 声明为**保留分隔符**，调用方的 `kind`/`id` 含它就拒——否则可以拼出邻域的前缀。
- `runIdempotent`：碰撞范围 = 应用身份 × 命令种类 × 键。同键同内容回放上次结果（`replayed: true`），同键不同内容报 `RUNTIME_IDEMPOTENCY_CONFLICT`。账落在存储上，所以跨重启有效。
- `RandomSource` Port + `createSeededRandom`（mulberry32）。`createRuntime({ randomSeed })` 只给测试用。
- 两条新的守护测试：**有代码的模块 README 不能还写着未开工**；**领域源码不许直取 `Math.random` / `Date.now` / `randomUUID`**（Host 实现、测试替身和 Port 自身除外）。

## 不包含

- 「一页启动」预设（`capability.md` 第 6 步）——它要一个可安装的干净包，属于第 5 段收口。
- 「可选个人范围」（`identity.md` 第 5 步）——没有必须档消费者。
- 故障注入的测试 Host（`capability.md` 第 5 步「可做故障注入」）——内存 Host 已有 `script.fail`，够用；更全的注入等真有需要。

## 前提

**桌面 smoke 未跑。** Rust 侧的存储原语已实现，但 `ScopedStorage` 是 JS 侧的一层，桌面路径要连着钥匙串一起验。

## 行为

- **正常**：查能力表与实际调用一致；自己的数据读得到；同键同内容回放。
- **失败**：能力不可用 → `HOST_CAPABILITY_MISSING`（零副作用）；片段含保留分隔符 → `STORAGE_KEY_INVALID`；同键不同内容 → `RUNTIME_IDEMPOTENCY_CONFLICT`。
- **越权**：不报错，报「没有」——`get` 返回 `undefined`，`list` 返回空。
- **恢复**：重启后能力表重新发布，不沿用上一进程的说法；幂等账在磁盘上，跨重启仍不重跑。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（118 passed）、`cargo check`（通过）。

真实证据（`runtime-identity.live.test.ts`，真实磁盘 + 同一个存储根 + 两个应用身份）：

- **共用一个 Host 和一个磁盘目录，两个 App 读不到彼此。** 隔离只能来自身份，不是分库。邻域看到的是「没有」，`list` 是空。
- 同名 `kind` + `id` 在磁盘上是两条，互不覆盖。
- 调用方想用 `someone.else~notes` 伪造邻域前缀——被 `STORAGE_KEY_INVALID` 挡住。
- **幂等账跨重启有效**：换一个 Host 实例（等价于新进程），同键同内容回放上次结果，业务函数只跑过一次。

状态机单测 17 项（`runtime-capability-identity.test.ts`）：请求与实际都进回执、未装能力入口零副作用、`undetermined` 按缺处理、跨应用隔离三条、身份由握手派生、幂等四条（回放 / 冲突 / 命令种类维度 / 身份维度）、随机四条（同种子可复现 / 不同种子不同 / Runtime 注入种子 / 上界校验）。
