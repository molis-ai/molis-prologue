# WO-ITEM-04-002-C — Operation aggregate 容量负向测试的 portable SHA-256 热路径修复

> 这是本 Work Order 的唯一技术任务书。本刀只修复 CASE-24 在真实容量边界上的确定性性能退化，不改变任何产品 Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-002-C` |
| Design anchor / revision | `operation-limit-runtime-budget-rc.1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-04 Session Operation Resource；直接热区 owner 为 kernel SHA-256 |
| Contract / Behavior | current `CTR-ITEM-04-002`、`BEH-ITEM-04-005/011/012`，均零变化 |
| 已完成前置 | `WO-ITEM-04-004`、`WO-ITEM-04-004-AR` |
| 未完成前置 | 无 |
| 迁移分类 | 全新实现（existing implementation 的等价性能修复） |

## 1. 背景与用户结果

全量 Vitest 中 `operation-service.test.ts` 的 CASE-24 `SEC-02-LIMIT-REDACTION` 在其显式 `30000ms` 单例门上失败，其余 31/32 通过。该 case 必须用真实 Operation Application/Repository/AtomicStore 主链逐步把同一 aggregate 推到 `1048576` encoded-byte 上限，并证明：超限稳定返回 `OPERATION_LIMIT_EXCEEDED`、错误不泄漏 usage ref、最后一个合法 aggregate 仍可读，同时 descriptor、Proxy 与容量负向保护保持有效。

完成后，开发者可在普通本地负载下稳定运行完整 32-case 文件，而不依赖全局放宽 timeout；产品摘要值、持久化 bytes、错误与 revision 全部保持不变。完成等级为“内部完整”：真实 focused suite、strict TypeScript 与 scoped diff 均可复验。单例 profile 的 `35.25s` 包含 profiler开销并已高于旧门；优化后非profile单例为 `25.51s`～`26.89s`，因此本 case local timeout取覆盖已测最慢 profile再留约25%调度余量的 `45000ms`，其它31个case仍保持`5000ms`。

## 2. 当前证据与根因

独立运行 CASE-24 并采 Node CPU profile：worker profile 时长约 `35.25s`；`sha256Bytes` self samples 为 `10964/25538`，是最大热点。其次为 retained Attempt/ref 的 closed-data 安全复制与 event relation 核验，这些属于该安全场景必须保留的真实产品工作。

`sha256Bytes` 当前每处理一个 64-byte block 都重新分配 `Uint32Array(64)`。CASE-24 的 aggregate 随 revision 增长并在 repository/AtomicStore 边界多次摘要，形成大量短命 block 工作区分配。根因是 SHA 实现的 per-block 分配退化，不是 Vitest 初始化，也不是可以删除的大 payload/limit oracle。输入 defensive snapshot 是既有 caller-mutation / shared-view 边界，本刀明确保留。

## 3. 架构位置与调用链

```text
CASE-24 settle/retry loop
→ OperationApplicationService
→ owner-bound OperationRepository encode/decode/relation validation
→ AtomicStore canonical bytes / digest verification
→ kernel/sha256.ts portable SHA-256
```

本刀只优化调用链末端的纯函数内存布局。Kernel 仍不依赖 Node crypto、Host、网络、Clock、random 或环境 API；Operation Application、Repository、Domain、fixture 与 AtomicStore Contract 均不变。

## 4. 技术方案与控制顺序

`sha256Bytes(input)` 保持同步纯函数与相同 SHA-256 round：

1. 保留 `new Uint8Array(input)` defensive snapshot，再按 snapshot 分配 padded buffer；不改变 caller-mutation、shared view 或 detach 相关语义。
2. 每次函数调用只分配一个 64-word schedule buffer；每个 block 依序覆盖全部 64 words后复用，不在 block loop 内重复分配。
3. padding、64-bit bit length、round constants、word expansion、输出 byte order均保持原逻辑。

不缓存 digest，不跨调用复用可变 buffer，不跳过 repository/AtomicStore 校验，不改变 encoded byte limit。

## 5. 输入、输出、错误、版本与消费者

- 输入：任意现有 `Uint8Array`；调用方 ownership 不变。
- 输出：fresh 32-byte `Uint8Array`；`sha256Hex` / `sha256Digest` 格式不变。
- 错误：不新增错误；Operation 超限仍为 frozen、安全的 `OPERATION_LIMIT_EXCEEDED`。
- 版本：无 API、wire、codec、fixture、Contract 或 package version 变化。
- 消费方：Operation Repository、AtomicStore 及所有 existing kernel digest consumers；摘要等价性由现有 literal fixture/digest assertions回归证明。

## 6. 安全、并发、恢复与回滚

- 安全：CASE-24 的 64 usage refs/digests/result refs、limit、redaction、descriptor、revoked Proxy 与 negative capacity assertion不得删除或降级。
- 并发：工作区只在单次同步调用栈内局部复用，无共享 mutable state。
- 幂等/恢复：digest bytes不变，因此 command fingerprint、CAS、replay 与最后合法 aggregate均不变。
- 失败：若任何 fixture digest漂移、CASE-24 final revision/digest漂移或 strict gate失败，停止并回退优化；不得改 fixture吸收漂移。
- 回滚：单文件纯函数机械回退；无 durable migration。

## 7. 范围与非目标

允许修改：

- `docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-002-C.md`
- `packages/sdk/test/item-04/operation-service.test.ts`（只有测量证明必须调整单 case local budget 时）
- `packages/sdk/src/kernel/sha256.ts`

禁止修改 README、roadmap、fixture、Operation Contract/Domain/Application/Repository、AtomicStore、ox 文档、依赖、全局 Vitest timeout。不得删除或缩小负载、limit/redaction/descriptor/proxy/容量断言，不创建 commit。

## 8. 验收与验证命令

在仓库根目录运行：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-service.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-service.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/kernel/sha256.ts packages/sdk/test/item-02/identity.test.ts
git diff --check -- docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-002-C.md packages/sdk/src/kernel/sha256.ts packages/sdk/test/item-04/operation-service.test.ts
```

Definition of Done：连续至少两次完整 focused `32/32`；CASE-24 实测低于 `30000ms`，且只有该容量case使用基于profile证据的 `45000ms` local budget；fixture final revision `75`、digest与错误码不变；identity SHA known-vector/source-mutation回归、直接owner strict TypeScript和diff check通过；scope外零改动。

## 9. 执行与 handoff

先保留 failing profile 作为基线；实现单次调用工作区复用；运行两次完整 focused suite并记录 CASE-24/总时长；再跑 strict与scoped diff。handoff必须说明根因、优化为何语义等价、两次实际耗时、未运行的检查与现有工作树中不属于本 WO 的改动。
