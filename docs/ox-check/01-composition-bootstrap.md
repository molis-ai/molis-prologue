# 01 · 链路A：createRuntime 组合根装配链路

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `packages/sdk/src/composition/*`（4,748 行）+ 直接依赖（kernel/lifecycle、host/manifest、storage/schema-migration 等，核心链路约 8,400 行） |
| 结论 | 装配顺序与失败路径设计严谨、运行时 import 图无环；但 `createRuntime()` 当前是「密封脚手架」——公开入口今天必然以 `RUNTIME_CAPABILITY_UNAVAILABLE` 失败，且存在两处复制代码与类型级双向依赖 |

## 1. 装配结构：工厂的工厂 + 11 段启动流水线

`create-runtime.ts` 不直接构造子系统 service。它只绑定 14 个可注入工厂（`createRuntimeFactory`，[create-runtime.ts:1058-1073](../../packages/sdk/src/composition/create-runtime.ts#L1058-L1073)），子系统以外部传入的 `RuntimeAdapter[]` 按 plan 顺序 attach。

每次 `createRuntime(input)` 的启动流水线（每步 await 后有 late-stop 检查，错误按 stage 映射规范错误码）：

```text
request(handshake request 构造)
→ handshake(host.handshake)
→ receipt(validateHostHandshakeReceipt)
→ identity(finalizeRuntimeIdentity)
→ truth(capability truth + 本地复核)
→ lease-acquire("runtime-schema" 租约)
→ catalog/migration(schema migration coordinator inspectAndMigrate)
→ lease-release(单飞 promise，失败容忍)
→ adapter(逐个 attachAdapter，顺序必须等于 requestedModules)
→ ready-clock
→ publish(publishReady → Runtime facade)
```

关键实现位置：

| 阶段 | 文件 |
|---|---|
| 流水线编排 | [create-runtime.ts:892-1014](../../packages/sdk/src/composition/create-runtime.ts#L892-L1014) |
| 生命周期控制器 | [kernel/lifecycle.ts:323](../../packages/sdk/src/kernel/lifecycle.ts#L323) |
| deadline/signal 竞速 | kernel/lifecycle-scheduler.ts:238 |
| schema 迁移幂等键派生 | create-runtime.ts:805-816（域分隔 sha256） |

## 2. 核心事实：公开 createRuntime 今天必然失败

`buildCurrentRegistry()`（capability-presets.ts:670-685）把 15 个模块全部硬编码 `unavailable / ENTRYPOINT_SOURCE_UNAVAILABLE`；而 plan 校验强制 `requested ⊇ {model, session}`（capability-truth.ts:546-550），unavailable 模块的 truth 行永远非 ready → `validateCapabilityTruth` 抛错。**生产路径的 `createRuntime()` 只能以 `RUNTIME_CAPABILITY_UNAVAILABLE` 结束**；只有经 `createRuntimeFactory` 注入自定义 registry 的测试路径能走通（test/item-02/runtime-lifecycle.test.ts）。dist 各子路径入口由 `generate-entrypoints.mjs` 生成为 unavailable 桩——与 api-report 全部子路径 `unavailable` 一致，属有意的密封状态，但意味着「可运行主链路」尚未在组合根闭合。

## 3. 单向性与循环依赖检查

**运行时 import 图：严格 DAG，无环。** 方向 composition → {capability-presets ← capability-truth}、kernel/*、storage/schema-migration、host/{contract,manifest}。注册表数据层的依赖环另有 `hasDependencyCycle` 主动拒绝（capability-presets.ts:530-551）。

**类型级倒置（已记 findings F-06）**：
- [kernel/lifecycle.ts:16-19](../../packages/sdk/src/kernel/lifecycle.ts#L16-L19) type-import `composition/runtime-contract.js` / `capability-truth.js`，而 create-runtime value-import kernel → kernel↔composition 类型互指；
- host/contract.ts type-import agent/policy/model 的 5 个 port 文件（port 不回指，无环但方向概念倒置）。

## 4. 发现的问题

| ID | 级别 | 发现 | 证据 |
|---|---|---|---|
| F-12 | P2 | `mergeHostRequirements` 在 capability-presets.ts:624-653 与 capability-truth.ts:473-502 **逐字节相同的复制副本**（本次 diff 实测 IDENTICAL）。模块需求合并规则一旦单边修改即静默漂移 | 两文件对照 |
| — | P3 | `deriveMigrationIdempotencyKey` 把域分隔哈希协议常量放进组合根（轻微层级混杂）；启动租约 acquire→migrate→release 状态机整体内联在 create-runtime.ts（复杂度接近分布式协调，建议重点复验 releaseLeaseOnce 与各失败分支的释放路径 :963/:980/:984） | create-runtime.ts:805-816, 862-1018 |
| — | P3 | 错误码有损映射：`createStrategyResolutionPortV1` 把 resolve 全部失败统一压成 `STRATEGY_REGISTRY_INVALID`，丢失 `STRATEGY_UNAVAILABLE` 区分 | strategy-resolution-port.ts:84 |
| — | P3 | 封闭式防御读取助手（readClosedOwn 等）在 ≥7 个 composition/kernel 文件中复制粘贴；`cloneFrozenData` 有 create-runtime.ts:567 与 kernel/lifecycle.ts:193 两份。风格一致但维护面大 | grep 统计 |
| — | 观察 | 无默认 Host：整个 `PrologueHost` 9 个成员必须调用方提供，SDK 内唯一具体实现是 Tauri adapter；Node/browser 纯环境没有开箱即用 host。`RuntimeAdapter` 生产实现数量为 0（仅测试 fixture） | host/contract.ts:72-82 |

## 5. capability gate 分层（求交逻辑所在）

1. 模块需求合并（并集+版本取强+optional 吞并）：capability-presets.ts `mergeHostRequirements`（⚠️ 见 F-12 复制）；
2. manifest 能力满足判断（semver major/minor）：capability-truth.ts:591-600；
3. 逐模块 readiness 四态判定：capability-truth.ts:683-718；
4. 启动二次封缄（truth↔plan/registry/manifest 三 digest 相等 + adapter 指纹命中 ready 行）：create-runtime.ts:616-668；
5. 策略槽位 gate：strategy-resolution.ts:262-288/317-535 + strategy-core-gate.ts:469-545。

## 6. 测试覆盖

主要消费方为 test/item-02/runtime-lifecycle.test.ts 与 test/governance/*。governance/bootstrap.test.ts 存在确定性失败（见 findings F-01/F-13，与 wyj-verify 已登记的 lockfile 冻结不一致阻塞同源）。
