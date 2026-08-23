# WO-ITEM-10-007 技术任务书

> 本页是 ACT-ITEM-10-007 的唯一开工入口。本刀只增加四个安全/并发验收测试，直接调用已交付的 ITEM-10 Application/Domain 与 accepted AtomicStore；不得借测试补生产实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-10` / `ACT-ITEM-10-007` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**已 `ready/done/accepted`。** 直接前置 `WO-ITEM-10-006` 已 `done/accepted`；四个 test-only 文件的 focused 与 producer regression 通过，scoped diff review clean。isolated strict TypeScript 曾暴露的 10-004 owner 类型缺口已由 `WO-ITEM-10-004` §0.1 correction 关闭，同一 exact tsc 与相关回归均通过。

本刀只证明当前已实现的四件事：安全 snapshot/error 不回显测试 canary；prepared Effect 被拒绝后不能再打开 approval；同一 approval 的并发响应只有一个 pair CAS winner；allow 与已注入的 expiry fact 竞争后只留下一个一致终态。它不证明 Policy evaluator 到 hard-deny command 的映射、真实 Clock 调度、Grant mint/nonce、Fence、executor、public event/audit 或真实 Host 安全。

本页未修改任何 `packages/sdk/src/**`；类型纠偏由 `WO-ITEM-10-004` owner 独立交付。最终复跑 §7 exact gates 与 scoped review后未重写测试或 Contract。

## 0. 复杂度必要性与迁移分类

**当前必须：** 复用 `persistPreparedEffectV1`、`persistPreparedEffectTerminalV1`、`persistHitlPairV1`、`recoverHitlPairAtStartupV1`、safe snapshot getter 与 `createAtomicStoreKernel`，在四个测试文件内写最小 builder 和代表性 schedule。

**可以延后：** 真实 Host sandbox/network/process；Policy hard rule 到 Effect command 的集成；Clock owner 判定“已到期”并发出 expire command；kill/restart、public facade/event/audit 与 release full gates。对应 producer 接通时再扩展集成验收，不能用本测试冒充。

**应当删除：** 新 runner、ledger、fixture、virtual-clock 产品封装、共享测试框架、生产抽象、目录 glob、固定 case 数和 source-scan 自证。`FX-ITEM-10-004` 本刀不创建、不占用；代表 schedule 直接写在测试中。

迁移分类：**借鉴，vendor copy = 0**。只把 Item Contract 已冻结的“拒绝不可被 approval 覆盖、CAS 唯一 winner、expiry 确定 denied、敏感正文不进安全投影”写成 Prologue 当前实现的组合验收，不复制 Adeptify 源码或测试。

## 1. 功能与目标

当 App 把正文、路径或 secret 放进 Effect input / Pending response 时，后续安全读取与稳定错误不泄漏这些值；当 Effect 已被硬拒绝或多个参与者同时响应时，不会再创建第二个 approval 结果或产生混合终态；expiry 赢得竞争时，Effect 确定为 `denied(approval-expired)`，不会自动 reprepare。

## 2. 必要背景与系统边界

ACT-001/004 已分别交付 safe projection 与 pair CAS/recover，006 已交付最后一份直接前置 mock。007 不再补 capability，只消费这些 shipped 行为做组合验收。当前 public facade/event/audit、Policy→hard-deny 映射、Clock 调度和 Host execute 没有形成同一条可验收链，因此明确排除，避免用内存测试冒充真实安全。

本刀不拥有输入正文、Policy、Clock、Grant/Fence、executor、event sequence 或 durable ledger；也不修改生产实现。若四个测试暴露 Contract/实现不一致，执行者必须报告精确 blocker，不能在测试 WO 内修产品。

## 3. 架构位置与调用链

本刀位于 test consumer 层，无生产副作用 owner：

```text
test-local input
→ existing ITEM-10 Application
→ existing Domain reducer
→ accepted AtomicStore CAS
→ existing safe snapshot / startup pair recovery
→ Vitest assertion
```

- 上游 owner：CTR-ITEM-10-000/035/041/042/064 与 CTR-ITEM-04-005 的现有实现。
- 写 owner：ACT-007 仅拥有 §6 四个测试文件。
- 下游消费者：ITEM-10 scoped regression、fresh reviewer 与 CI；无 package/public export。
- Mock 边界：只使用内存 AtomicStore 作为 accepted CAS Contract 的可控实现；不构造 Mock executor，不声称证明 Host/OS 安全。

## 4. 技术逻辑

### 4.1 Redaction

以三个不同 canary 表示 secret、绝对路径与长正文：

1. canonical input 经现有 prepare/persist 后，只从 `getEffectSnapshotV1` 读取；序列化 snapshot 可含 `inputHash`，不得含任一 canary、canonical input 或 raw cause。
2. text Pending 接受 canary 正文后，只从 `getPendingSnapshotV1` 读取 resolved snapshot；不得含 text、acceptedResponse 或 canary。
3. 让 test-local store `get` 抛出带 canary 的 Error；safe getter 必须只返回稳定 `EFFECT_INVALID` / `PENDING_INVALID`，序列化结果不含 cause。

`safePromptSummary` 是已验证的调用方安全摘要，不在本刀重新做内容审查；测试必须使用不含 canary 的摘要。

### 4.2 Hard deny

prepared Effect 调 `persistPreparedEffectTerminalV1({kind:"deny", reasonCode:"hard-deny"})` 后必须为 `denied`。随后用下一 revision 的候选 Pending 尝试 `open-effect-approval`，必须返回 `EFFECT_INVALID_TRANSITION`，store commit 数不再增加，候选 Pending 查询为 `PENDING_NOT_FOUND`。这里只验收 post-policy Effect/HITL 拒绝语义，不验证 ITEM-12 hard rule 求值或 executor=0。

### 4.3 CAS race

先 durable prepare + open approval，再用同一个 pending revision 并发提交两个不同 idempotency key / grantRef 的 `allow`。必须恰好一个 `ok`、一个 `EFFECT_STALE_REVISION`；最终 Effect/Pending 是单一 `authorized/resolved` pair，durable `grantRef` 等于 winner，loser citation 不得出现。startup recover 返回同一 pair，不增加 revision。

### 4.4 Expiry race

对同一 approval 分别运行两种明确 schedule：`allow` 先入队对 `expire`，以及 `expire` 先入队对 `allow`。每次都必须恰好一个 `ok`、一个 `EFFECT_STALE_REVISION`：

- allow winner：`authorized/resolved`，只保留 winner grantRef；
- expiry winner：`denied/expired`，reason=`approval-expired`，无 grant，且不回到 prepared。

最终再经 startup recover 复验 pair 一致。`expire` 是已由上游 Clock 校验后的注入 fact；测试禁止 `Date.now`、sleep 或自建 Clock。

## 5. Contract

### CTR-ITEM-10-069

ACT-007 test consumer contract；不新增 production/public surface。

- **Surface：** §6 列出的四个精确测试文件；无 package export、runner、fixture 或目录 glob。
- **输入 / 输出：** 输入为 test-local schema-v1 owner、ExactRef、canonical input、Pending record、deny/respond/expire command、idempotency key 与同一 captured store；输出只断言既有 frozen result、safe snapshot、stable error 与 recovered pair。
- **稳定错误：** redaction fault=`EFFECT_INVALID|PENDING_INVALID`；拒绝后 reopen=`EFFECT_INVALID_TRANSITION`；race loser=`EFFECT_STALE_REVISION`。不得添加或映射新错误码。
- **Mock / 消费方：** accepted in-memory AtomicStore；消费者为 ITEM-10 scoped regression、fresh reviewer 与 CI。无 Mock executor/Clock/Host。
- **版本：** `1`，消费 Item Contract `2` 与 CTR-ITEM-10-000/035/041/042/064。改变错误、状态、pair authority、expiry 语义或把真实 Host/Clock 纳入本刀为 breaking，必须 `contract_review`。

## 6. 行为与边界

允许新增且仅允许新增：

```text
packages/sdk/test/item-10/security/redaction.test.ts
packages/sdk/test/item-10/security/hard-deny.test.ts
packages/sdk/test/item-10/concurrency/cas-race.test.ts
packages/sdk/test/item-10/concurrency/expiry-race.test.ts
```

禁止修改任何 `packages/sdk/src/**`、`crates/**`、现有 fixture/测试、ITEM-04/12/13/14、barrel/public export、roadmap/requirements/architecture。禁止新建 fixture、runner、artifact 或字母 WO。状态验收由主 Session 串行更新，不属于 implementation writer 的产品 diff。

## 7. 验收

- 正向：safe effect/pending snapshot 只含 Contract 允许字段；hard deny、两个 race schedule 得到合法单一终态。
- 负向：raw dependency error、deny 后 reopen、race loser 均只返回稳定码且零敏感回显。
- 边界：长正文接近 Pending 允许上限；绝对路径和 secret 作为不同 canary；winner 不依赖测试读取内部 Map。
- 并发：必须真正 `Promise.all` 调用同一 AtomicStore，不用顺序 await 冒充 race；断言一个 winner，不断言理论随机性。
- 恢复：race 后调用 shipped `recoverHitlPairAtStartupV1`；torn pair 的 crash window 继续由 004 accepted regression 覆盖，本刀不重复造 fault runner。

### Direct commands

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/security/redaction.test.ts packages/sdk/test/item-10/security/hard-deny.test.ts packages/sdk/test/item-10/concurrency/cas-race.test.ts packages/sdk/test/item-10/concurrency/expiry-race.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/get-hitl-snapshot.test.ts packages/sdk/test/item-10/p0/persist-effect-terminal.test.ts packages/sdk/test/item-10/p0/persist-hitl-pair.test.ts packages/sdk/test/item-10/p0/recover-effect-startup.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/test/item-10/security/redaction.test.ts packages/sdk/test/item-10/security/hard-deny.test.ts packages/sdk/test/item-10/concurrency/cas-race.test.ts packages/sdk/test/item-10/concurrency/expiry-race.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

四个 focused 文件全绿；指定 producer regression 与 isolated strict TypeScript 全绿；architecture gate 通过；实际 diff 只有 §6 四文件；redaction 断言三个 canary 均为零命中；每个 race 恰好一个 CAS winner 且 recover 后无混合 pair；无新 fixture/runner/生产抽象。真实 Host、真实 Clock 调度、Policy 映射、public event/audit 与 release 仍明确为 **未验收**，不得扩大完成结论。

**验收结论（2026-08-24）：** focused 4 files / 6 tests、producer regression 4 files / 31 tests、isolated strict TypeScript与architecture全绿；fresh scoped review Blocker/P1/P2=`0/0/0`。工程验证仅覆盖本页四类 test consumer行为，真实 Host/Clock/Policy/public event/audit与用户验收仍未覆盖。

## 8. 失败与恢复

- 任一测试需要修改 production、现有 fixture、错误码或状态机时，停止实现并提交精确 Contract blocker；不得写兼容层。
- race 后只用 shipped startup recover 复验 winning pair；不模拟 kill、Host receipt 或 executor replay。
- 回滚只删除四个新增测试文件；无 schema、生产状态或数据迁移。

## 9. 开工顺序

1. 先写 redaction 与 hard-deny，确认只消费 shipped safe/deny 路径。
2. 再用同一 AtomicStore 写 CAS race 与两种 allow-vs-expiry schedule，不加 sleep/Clock/runner。
3. 运行 §7 focused、producer regression、isolated tsc 与 architecture gate；对照 §6 审核 diff 后交 fresh review。
