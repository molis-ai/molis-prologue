# WO-ITEM-02-046 OS-process lease epoch restart

> 让同一 `prologue-host-v1.sqlite3` 的第二 OS 进程在旧 `runtime-schema` lease 已释放或 wall 过期后，用新 HostClock fingerprint `acquire` 成功。不是新 command、不是 durable 跨进程 monotonic、不是 01-109 实现。Memory Host 不能关闭本切片。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-02` / `ACT-ITEM-02-047` / `CTR-ITEM-02-032` / `BEH-ITEM-02-032` / `storage_conformance` `lease_epoch_restart_*` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。实现已落地；01-109 同库 recover 不再 `CLOCK_UNSAFE`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/6` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/0`；`lease_epoch_restart_*` 5/5，`storage_conformance` 16/16；授权 WebView 同库第二 OS 进程 `createRuntime` `state=ready` 66ms，`resumeSession`/`appData.get` exact-ref 成功。不改 public/`createTauriHost`/ACL/`HostClock::new` |
| 风险 / 完成等级 | `A` / `功能可用：同库新进程 createRuntime 不再因 CLOCK_UNSAFE 停在 lease-acquire` |
| 直接前置 | `WO-ITEM-02-008`、`WO-ITEM-02-045` 均 `done/accepted`；`WO-ITEM-01-109` 观察 `CLOCK_UNSAFE` |
| 后继 | `WO-ITEM-01-109` 重跑同库 recover；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `lease::acquire`、`mutation_clocks`、既有 `CLOCK_UNSAFE`/`LEASE_HELD`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。实现只改 Storage `acquire`；01-109 重跑是后继观察，不在本页改 SDK。不把 M2 标 complete。

## 1. 功能与目标

01-109 persist 进程已 `createRuntime` ready，encrypted Session 与 AppData 写入 `com.prologue.m2.host-ipc/prologue-host-v1.sqlite3`，shutdown `storageFlushed=true` 并 `leaseRelease` `runtime-schema`。recover 进程握手成功后在 `lease-acquire` 失败：`CLOCK_UNSAFE` `retry=after_restart`。根因是 `assert_mutation_clock` 把新进程随机 HostClock fingerprint 当成同一 epoch 的 drift；`monotonic_ms` 来自进程内 `Instant`，跨进程不可比。

完成后：lease 行不存在或 caller wall ≥ `expiresAtMs` 时，新 fingerprint 的 `acquire` 把 `mutation_clocks` 写成新 baseline 并返回新 fence；随后 `createRuntime` 可 ready，01-109 才能 `resumeSession` / `appData.get`。live（行仍在且 wall 未过期）且 fingerprint 不同时，仍 `CLOCK_UNSAFE`，holder/fence/`mutation_clocks` 不变（保住 02-011 两活进程）。

非目标：把 fingerprint 写入 sqlite 当跨进程 monotonic；改 `HostClock::new` 复用旧 fingerprint；改 handshake digest；新 command/ACL/`createTauriHost` 签名；改 JS `createRuntime`；Memory Host 当 OS restart 证据；实现 02-011；01-109 内改 SDK；把 M2 标 complete。

## 2. 必要背景与系统边界

已确认生产路径：

```text
HostClock::new() → 每进程 CSPRNG 24-byte fingerprint
createRuntime → handshake_v1 成功 → leaseAcquire({key:"runtime-schema"})
lease::acquire → assert_mutation_clock(owner_digest)
mutation_clocks 已有不同 fingerprint → CLOCK_UNSAFE
```

BEH-ITEM-02-016 已写：fingerprint drift 对旧 lease/grant 为 `CLOCK_UNSAFE`；**新 Runtime 可把新 reading 当新 baseline**。VirtualClock `restart` 也是新 epoch + 新 fingerprint。Tauri adapter reload 同样新 fingerprint。生产缺的是：无 live lease 时把该 baseline 写进 `mutation_clocks`。

CTR 租约段「fingerprint mismatch 不得 acquire」继续适用于 **live** 租约（行存在且 `wallTimeMs < expiresAtMs`）。这就是 02-011 fingerprint-drift case：两活 client 都不得获权。OS 重启后 lease 已 DELETE 或 wall 已过期，不是该 case。

跨进程活性只看 **wall**。monotonic 是进程局部 `Instant`，不得用来判断另一进程的租约是否仍活，也不得在 fingerprint 已变时要求 `monotonic >= last_monotonic_ms`。

`atomic.commit` 等其它 mutation 仍走现有 `assert_mutation_clock`：新进程必须先成功 `acquire` 完成 epoch restart；旧 fingerprint 的迟到 mutation 仍 `CLOCK_UNSAFE`。

owner=ITEM-02 Storage lease + mutation clock。JS 不改。Host command 增量=0。

## 3. 架构位置与调用链

```text
createTauriHost() 新进程
→ handshake_v1（已通过 02-045）
→ clock_sample_v1（本进程 fingerprint）
→ lease_acquire_v1 { key: runtime-schema, holder: 新 runtimeInstanceId }
→ lease::acquire
   → 读 leases + mutation_clocks
   → 无 live lease 且 fingerprint 不同 → 覆盖 mutation_clocks 为本次 reading
   → fence = max(historical)+1
→ schema inspect/migrate
→ createRuntime state=ready
→ resumeSession / appData.get(exact ref)
```

所属层：Storage lease primitive + Host 已有 `lease_acquire_v1`。不是 public facade、不是 ITEM-01。

## 4. 技术逻辑

只改 `crates/prologue-storage/src/lease.rs` 的 `acquire`（必要辅助函数与 `mutation_clocks` UPSERT 的 crate-private SQL 同文件）。`renew` / `release` / `assert_current_fence` / `assert_mutation_clock` 函数体不变。`sqlite.rs` 不在 allowlist。

两个谓词不得混用：

- `same_epoch_active`：今日同 fingerprint 逻辑（wall **且** monotonic 均未过期；他 holder=`LEASE_HELD`；精确 monotonic expiry takeover 保持 02-004/02-011）。
- `epoch_live`：仅用于异 fingerprint。行存在且 `clock.wall_time_ms < expires_at_ms`。不用 monotonic。

`CurrentLease` 必须保存 `expires_at_ms`（今日 SELECT 已读、未保存）。

`acquire` 在同一 `BEGIN IMMEDIATE` 内，**在 fingerprint/`epoch_live` 分支完成前不得调用 `assert_mutation_clock`**：

1. 非法 owner/key/holder/empty fingerprint / `ttlMs` 仍 `OptionsInvalid`（先于 clock upsert）。
2. 读取 `mutation_clocks` 与该 key 的 lease 行。
3. **同 fingerprint：** 这是唯一可以调用 `assert_mutation_clock` 的分支；随后走 `same_epoch_active`（不调用 `epoch_live`）。
4. **异 fingerprint 且 `epoch_live`：** 永不调用 `assert_mutation_clock`；`CLOCK_UNSAFE`；零 UPSERT、零 DELETE、holder/fence/`mutation_clocks` 字节不变。
5. **异 fingerprint 且非 `epoch_live`（无行或 `wallTimeMs >= expiresAtMs`）：** 永不调用 `assert_mutation_clock`；在本事务用 crate-private SQL 把 `mutation_clocks` UPSERT 成本次 reading（owner-global epoch restart），再按「无当前 lease」分配 `fence = max(historical,0)+1`，写入新 lease 行。wall 过期 leftover 行在同一事务替换 holder/fence/fingerprint。其它 key 不被 takeover；它们之后用旧 fingerprint 的 mutation 仍 `CLOCK_UNSAFE`。
6. overflow 仍 `CLOCK_UNSAFE`。

禁止：把 fingerprint 持久成跨进程 monotonic；clamp；同 fingerprint 时跳过回归检查；让 atomic/journal 自己做 epoch restart；在分支前调用 `assert_mutation_clock`。

## 5. Contract

### CTR-ITEM-02-032

- **Surface：** 无新 public JS export、command、ACL。`lease_acquire_v1` 输入输出闭集不变。
- **输入 / 输出：** 输入是已有 `mutation_clocks` 行的 sqlite + 新进程 `LeaseClock`。无 live lease 时输出成功 `LeaseSnapshot`（新 `clockFingerprint`、fence 严格大于历史 max）。live + 异 fingerprint 输出 `CLOCK_UNSAFE` 且零写。
- **稳定错误：** 不新增 public 码。live 异 fingerprint 与同 fingerprint 回退仍 `CLOCK_UNSAFE`。live 同 fingerprint 他 holder 仍 `LEASE_HELD`。
- **Mock / 消费方：** Storage focused 文件 DB 证明 epoch restart；01-109 真实 WebView 两 OS 进程是消费者证据。Memory Host / 清库第二进程不能关闭本条。
- **版本：** 澄清 CTR 租约段：fingerprint mismatch 禁 acquire 只约束 live 租约。改变 live 定义或允许 atomic 自行 restart 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 epoch restart | persist 进程 release 后，recover 进程新 fingerprint acquire `runtime-schema` | success；`mutation_clocks` fingerprint=新值；fence=`oldMax+1` |
| 正向 wall 过期 leftover | 旧 lease 行仍在但 `wall >= expiresAtMs`，新 fingerprint | takeover success；新 holder/fence/fingerprint |
| 负向 live 异 fingerprint | 旧 lease 行在且 `wall < expiresAtMs`，新 fingerprint | `CLOCK_UNSAFE`；row/`mutation_clocks` 不变 |
| 负向 同 fingerprint 回退 | 同 fingerprint、monotonic 或 wall 回退 | `CLOCK_UNSAFE`；state 不变 |
| 边界 无 mutation_clocks 行 | 新库首次 acquire | 保持今日 insert baseline；fence=1 |
| 恢复 01-109 | 同 sqlite 两 OS 进程 | 第二进程 `createRuntime` 不再 `CLOCK_UNSAFE`；可 resume/get |
| 并发 两活进程 | 02-011 fingerprint drift | 仍双方不得获权；本页不改 02-011 |

设计阶段允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-046.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
crates/prologue-storage/src/lease.rs
crates/prologue-storage/tests/storage_conformance.rs
```

禁止：`packages/sdk/src/**`、`crates/prologue-host-tauri/src/clock.rs` 改 mint 策略、`assert_mutation_clock` 对任意 mutation 放行异 fingerprint、`permissions/default.toml`、public/API、01-109 改 SDK、push、Memory Host 升格。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-02-032` 五字段闭合。
2. 页首冻死「非 live + 异 fingerprint = epoch restart」；明确不选 durable fingerprint。
3. `node scripts/check-docs.mjs` 退出 0。
4. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现（review 通过且执行状态=`ready` 后）：

```bash
cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --test storage_conformance -- --test-threads=1 \
  lease_epoch_restart
```

DoD：

- [x] 无 lease 行 + 新 fingerprint → acquire success 且 `mutation_clocks` 更新
- [x] live + 新 fingerprint → `CLOCK_UNSAFE` 且零写
- [x] wall 过期 leftover + 新 fingerprint → takeover `fence > old`
- [x] 同 fingerprint 回退仍 `CLOCK_UNSAFE`
- [x] 无先行 acquire 时，atomic/journal 新 fingerprint 仍 `CLOCK_UNSAFE`
- [x] 不改 public/API/ACL/`createTauriHost`
- [x] `node scripts/check-docs.mjs` 退出 0
- [x] 授权 worktree 同库第二 OS 进程 `createRuntime` 不再 `CLOCK_UNSAFE`（01-109 重跑；本页不把 M2 标 complete）

## 8. 失败与恢复

live 异 fingerprint 继续 `CLOCK_UNSAFE`，sqlite 不变。实现失败回滚 `lease.rs` / conformance，不改 `assert_mutation_clock` 全局语义。epoch restart 只发生在成功 `acquire` 的同一事务；失败回滚不得留下半更新 `mutation_clocks`。

## 9. 开工顺序

1. `CurrentLease` 保存 `expires_at_ms`；`acquire` 按 §4 两谓词分支；异 fingerprint 路径不调用 `assert_mutation_clock`。
2. `storage_conformance` 增加 `lease_epoch_restart_*`（含无 acquire 的 atomic/journal 负向）。
3. `check-docs`；01-109 同库两进程重跑 recover。
4. 不把 M2 标 complete。

现在的问题：生产 Host 每进程 mint 新 clock fingerprint，`mutation_clocks` 把它当 drift，同库第二进程在 `runtime-schema` acquire 失败。完成后调用方能在不擦盘的新 OS 进程里 `createRuntime` ready，再按 exact ref resume/get。保留 live 租约上的 fingerprint-drift `CLOCK_UNSAFE`。改变的是非 live 租约的 acquire 可 epoch restart。不做 Memory Host、不改 JS、不把 fingerprint 当跨进程 monotonic。
