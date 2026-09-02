# Slice：密钥一次性许可与状态五态

> 状态：done
> 完成等级：按完成门验收（桌面 smoke 未跑）
> 队列位置：第 1 段 ·「[密钥库](../product/requirements/modules/host/secrets.md)」
> 落点：`host/`（原生侧 `crates/`）、`composition/`（公开面）

## 用户结果

密钥写进去读不回来。出网前 Host 为**这一次请求**签发用过即废的许可；同一次准备派不出第二次，许可过期也不能再用来出网。查状态能区分就绪、缺失、不可用，且回执里永远没有明文。空字节表示清除。

## 当前问题与证据

1. **没有一次性许可。** prepared call 直接握着 `credential_id`，等于可重放的引用——拿到 handle 就能反复派出。完成门「过期许可不能再用来出网」根本无从满足。
2. **状态只有一种。** `CredentialState = "ready"`。分册要求五态：就绪、缺失、要重新验证、不可用、需要对账。`missing` 和 `unavailable` 对 App 的意思不同（一个该让用户重填，一个不该），混成一种就说不清。
3. **空字符串是报错，不是清除。** 分册第 4 步明写「空字符串清除」。
4. **刷新没有串行。** 分册第 6 步要求同一密钥的刷新串行。

## 包含

- `UseToken`：prepare 时签发并绑定这一次调用，execute 时**取走再核过期**。重放 → `CREDENTIAL_USE_TOKEN_SPENT`；过期 → `CREDENTIAL_USE_TOKEN_EXPIRED`；两者出网次数都为零。许可不落盘，进程退出即全部失效。
- `CredentialState` 五态闭集。现役 Host 产出 `ready` / `missing` / `unavailable`；`reauth_required` 与 `reconcile` 要等刷新轮换和持久化才有产出方，但消费方现在就得处理。
- `inspectCredential`：查状态不读明文。Tauri 侧还会挡住「Host 把明文送回来」——真送了就是合同失败。
- 空字节清除，返回 `missing`。
- 桌面 Host 一把写锁串行所有密钥写入。密钥写入是稀有的用户动作，不为并发写造分片。

## 不包含

- 刷新与轮换的**完整语义**（轮换中新旧钥匙的切换编排）——现役只保证写入串行，轮换要有真实产出方时再做。
- 环境变量覆盖：现役根本不从环境读密钥，所以「环境变量不能静默覆盖」自然成立，无代码。
- `reauth_required` / `reconcile` 的产出方。

## 前提

**桌面 Tauri smoke 未跑。** Rust 侧实现同一份许可与五态语义（真实钥匙串 + `Instant` 单调钟），但本刀只在真实 Node Host 上验证。钥匙串相关的 `unavailable` 分支需要桌面环境才能真验。

## 验证

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（43 passed）、`cargo check`（通过）。

真实证据（`host-secrets.live.test.ts`，真实 Node Host）：

- 交出去的 `SecretIngress` 当场被拿空——调用方手里 `plaintext.byteLength === 0`，不能再读回来。
- 回执与状态查询序列化后都不含那串字符。
- 一次性许可用过即废：第一次真的出网并按网络层失败，**第二次连出网都到不了**，报 `CREDENTIAL_USE_TOKEN_SPENT`。
- 公开错误里不含明文。

内存 Host 侧（`host-secrets.test.ts`，6 项）：写入只回引用、查状态不带明文、空字节清除成 `missing`、缺 label 是调用方的错、许可重放与过期两条路径。不算真实证据。
