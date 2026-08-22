# 04 · 链路D：Model 网络与 Agent Loop

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `packages/sdk/src/model/**`、`packages/sdk/src/agent/**`、`crates/prologue-host-tauri/src/model_network.rs`、`crates/prologue-storage/src/model_network_dispatch.rs` |
| 结论 | **当前不存在真正发网**：Rust execute = 校验→claim→promote(烧 use token)→拒绝字节→`MODEL_NETWORK_SEND_CLOSED`，属刻意的两阶段封口架构。JS 侧封闭工厂 + 全仓无 fetch，结构性无法绕过 Host。Agent loop 是零依赖 model 的纯持久化状态机。发现 1 个补偿语义风险（F-17） |

## 1. Model Call 调用链（JS → Rust → 存储）

```text
[JS application] dispatch-prepare → request-prepare(provider adapter.prepare → ProviderWireRequest + digest)
→ intent 编译(execute-intent / network-prepare 意图, providerEffect=0)
→ network-host-prepare 组合 → [Port] model-network-host-port(prepare/inspect/cancel/execute:never)
→ [Bridge] plugin:prologue-host|model_network_{prepare,execute,inspect,cancel}_v1
→ [Rust] handle_model_network(单调时钟采样) → model_network::handle
    prepare : 幂等建绑定行（同 scope 不同 facts → IDEMPOTENCY_CONFLICT；16384 行上限）
    execute : refuse_request_bytes(精确8键+三digest断言) → claim_or_fault(sqlite INSERT claimed)
              → promote_or_fault(consume_use_token_in 烧一次性凭证 → CAS dispatching_ambiguous)
              → record_refuse → Err(MODEL_NETWORK_SEND_CLOSED)
```

- Rust crate **无 reqwest/hyper/tokio 依赖**；`FailClosedClient` 只是记录常量的 stub；route_profile/network_address/planted_resolver 是 `#[allow(dead_code)]` 的就绪件。
- 存储状态集：`claimed / dispatching_ambiguous / provider_auth`——**没有终态**，终局由上层 receipt 体系承载。
- 权威绑定：handshake 时以 webview.label 为 transport_id 绑定 `NetworkAuthority{owner_digest, runtime_instance, host_instance_epoch}`。

## 2. 结果回程

发网封口下「结果」以两类 receipt 存在：usage receipt（attemptRef/terminalFingerprint/tokenUsage/cost/receiptDigest，AtomicStore 承载）与 credential authorize receipt（useTokenRef+expiresAtMs）。流式回传设计为**拉取式帧序列 + 纯 reducer**（ProviderWireFrame response_start/body/response_end，sequence 单调；Anthropic/OpenAI SSE 解析是纯状态机），生产代码中尚无 frame 生产者、无推送通道。

## 3. Agent Loop（与 model 完全解耦）

- **实测 agent 模块对 model 模块零 import**（grep 无命中）。模型轮次只体现为 budget slice 种类 `"model-turn"` 与 turn 状态 `model-dispatched/receiving`。
- Run 状态机：prepared/running/waiting-input/paused/completed/failed/cancelled/reconciliation-required；Turn：prepared→model-dispatched→receiving→awaiting-tools→committing→terminal。迁移引擎 `transitionAgentV1`（lifecycle.ts:769）带 revision 冲突、幂等重放、attempt 对齐检查。
- retry 门禁严格：run=failed + failedTurn revision 精确匹配 + facts.retryable && allEffectsKnownTerminal && budgetReservable && turn.retryEligible≠false，否则 RETRY_NOT_SAFE / RETRY_RECONCILIATION_REQUIRED；新 turn 上限 256。
- Budget ledger：reserve/commit|release 双记录写入 agent-run + agent-budget。
- 事件投影器 text-delta 只带 size 不带内容（FORBIDDEN_KEYS 禁 message/text/delta/secret/reasoning/body）。

## 4. 发现的问题

| ID | 级别 | 发现 | 证据 |
|---|---|---|---|
| F-17 | P2 | **SEND_CLOSED 补偿语义**：execute 失败时 use token 已被烧毁、claim 已 promote 到 dispatching_ambiguous，而错误策略是 `never/fix_input`——retry 无法补偿，只能靠 inspect_dispatch 对账走 reconciliation。该路径目前没有任何自动发现机制（无轮询、无事件通知），若上层不主动 inspect，凭证已耗且无结果的状态会静默滞留 | [model_network.rs:419-425](../../crates/prologue-host-tauri/src/model_network.rs#L419-L425) 时序；host/tauri/model-network.ts:77-86 策略表 |
| F-18 | P3 | `projectAgentEventV1` 事件管道已定义但在 src 内零消费者——agent 事件尚未接线到任何运行时发射点（与 sealed scaffold 状态一致，非缺陷但影响「可观察行为」判断） | event.ts:262 定义，全仓无调用方 |
| — | 观察 | JS 侧防绕过是**对象形状校验**（closed factory FORBIDDEN 键 fetch/execute/dispatch/Date 等），不是沙箱级隔离：正常组装路径无法触达 I/O，但宿主注入恶意工厂理论上可绕过。最终保证在 Rust 无网络依赖这一点上 | 各 closed-factory 文件 |
| — | 观察 | `permissions/default.toml` 16 条默认放行不含 model_network_*，需显式授予 `model.network@1` capability——有意设计，与 ACL 封闭清单一致 | prologue-host-contract/src/lib.rs |

## 5. 测试覆盖

- TS：test/item-03/（51 个文件覆盖 prepare 幂等、send-closed 断言、claimed/ambiguous 对账、四类 digest、三 provider adapter、credential admin conformance、usage receipt）；item-05/（约 90 个 product-function 两阶段 stage 测试）；item-07/08/（start/continue/control/steer/budget/event/window）。
- RS：item_03_model_network.rs（prepare 幂等/冲突、execute 七键、send-closed、IO 计数）、storage 侧 claim/promote/secure_use_token_consume。
