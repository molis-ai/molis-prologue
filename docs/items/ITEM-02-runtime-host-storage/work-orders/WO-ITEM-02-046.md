# WO-ITEM-02-046 durable HostClock reopen across OS processes

> 01-109 在真实 WebView 上观察到：同一 `prologue-host-v1.sqlite3` 的第二 OS 进程 `createRuntime`=`CLOCK_UNSAFE`，exact-ref recover 无法开始。本页只冻结 HostClock / durable epoch 的生产 reopen 合同。未冻结 fingerprint 语义前不得实现。Memory Host 不能关闭本切片。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-02` / `ACT-ITEM-02-047` / `CTR-ITEM-02-003` production reopen / `BEH-ITEM-02-012` clock unsafe |
| 设计修订 | `1` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 当前 blocker | 01-109 同库新进程 `CLOCK_UNSAFE`（`retry=after_restart`，`recovery=reopen_runtime`）。须先冻结：fingerprint 是 sqlite epoch 上 mint-once，还是每进程新 fingerprint 且 Runtime 必须走 `reopen_runtime` 后再读 exact ref。不 Mock、不改 01-109 SDK |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-02-008`、`WO-ITEM-02-045` 均 `done/accepted`；`WO-ITEM-01-109` 观察 |
| 后继 | `WO-ITEM-01-109` 可重跑同库 recover；不把 M2 标 complete |

本页 `incomplete/blocked` 不计 executable buffer。

## 1. 功能与目标

授权 Elsewhere 工作副本在真实 Wry WebView 进程 1 已 `createRuntime` `state=ready`，encrypted Session 与 AppData 写入同一 `com.prologue.m2.host-ipc/prologue-host-v1.sqlite3`。进程 2 不擦盘、新 Host 实例：`createRuntime` 84–6161ms 后 `CLOCK_UNSAFE`。M2 要求新进程按 exact ref 恢复或对账。完成后，生产 Host 对同一 durable sqlite 的第二 OS 进程要么握手成功并允许 `resumeSession`/`appData.get`，要么以闭集码进入可执行的 `reopen_runtime` 路径且不丢失已持久化 ref。

非目标：改 JS `validateHostManifest`；改 handshake digest（02-045）；Memory Host 当 reopen 证据；多窗口 lease R-09（`WO-ITEM-02-011`）；01-109 内改 SDK；把 M2 标 complete。

## 2. 必要背景与系统边界

`CLOCK_UNSAFE` 已是 Host 闭集码：fingerprint drift / wall 或 monotonic 回退。生产 plugin 每次进程 mint 新 HostClock fingerprint，sqlite 里已有 durable epoch。新进程因此在 handshake/storage open 阶段失败，01-109 无法观察 exact-ref recover。

`WO-ITEM-02-011` 是两 PID 争同一 lease 的 R-09 conformance，不是 Runtime 重启后的 HostClock epoch。本页不替代 02-011。

owner=ITEM-02 HostClock + SQLite epoch。JS Runtime 不得自己改 fingerprint。

## 3. 架构位置与调用链

```text
createTauriHost()
→ handshake_v1 / clock_sample_v1
→ open app_data_dir/prologue-host-v1.sqlite3
→ HostClock fingerprint vs durable epoch
→ ready Runtime 或 CLOCK_UNSAFE
→ 仅 ready 后 session.resumeSession / appData.get(exact ref)
```

所属层：Host adapter + storage clock。不是 public facade、不是 ITEM-01。

## 4. 技术逻辑

设计未冻前禁止编码。必须先在 Contract 中二选一并写进 behavior：

1. **durable fingerprint：** 同一 sqlite epoch 跨进程复用 fingerprint，第二进程 handshake 成功；或
2. **explicit reopen：** 每进程新 fingerprint 保持 `CLOCK_UNSAFE`，但 Host 提供闭集 reopen 使 Runtime 在不丢 row 的前提下绑定新 clock 再读 exact ref。

禁止静默覆盖 epoch、禁止 clamp、禁止 Memory Host。实现前本页保持 `incomplete/blocked`。

## 5. Contract

### CTR-ITEM-02-003

- **Surface：** 无新 public JS export。生产 Host 打开已有 `prologue-host-v1.sqlite3` 时的 clock/epoch 关系。
- **输入 / 输出：** 输入是已有 durable epoch 的 sqlite + 新 OS 进程 `createTauriHost()`。输出要么 `createRuntime` `state=ready` 且 exact ref 可读，要么稳定 `CLOCK_UNSAFE` 且存在可执行 `reopen_runtime` 合同。
- **稳定错误：** 继续 `CLOCK_UNSAFE`。禁止新 public 码顶替 fingerprint drift。
- **Mock / 消费方：** 真实 WebView 两 OS 进程 + 同一 sqlite。Memory Host / 清库后的第二进程不是本条证据。
- **版本：** 沿用现有 clock Contract。改变 fingerprint 耐久语义为 breaking，必须由一骏确认。

## 6. 行为与边界

设计阶段允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-046.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段文件待设计冻结后写入 allowlist。禁止 `packages/sdk/src/host/tauri.ts` 产品字节、01-109 改 SDK、push、Memory Host 升格。

## 7. 验收

设计-ready（本页当前未达到）：

1. 九个必需章节存在；`### CTR-ITEM-02-003` 五字段闭合。
2. 页首明确 fingerprint durable vs reopen 二选一。
3. 不把 M2 标 complete；01-109 保持 blocked 直至真实同库 recover 或诚实 fail-closed 合同可执行。
4. `node scripts/check-docs.mjs` 退出 0。

实现验收待设计 `ready` 后另开。

## 8. 失败与恢复

当前生产路径保持 `CLOCK_UNSAFE` fail-closed，不丢 sqlite。设计失败则本页保持 blocked，不编码。实现失败回滚本刀，不 clamp fingerprint。

## 9. 开工顺序

1. 冻结 fingerprint durable vs `reopen_runtime` 合同，并由一骏确认若改变耐久语义。
2. 更新 CTR/BEH 与本页 `设计状态=ready`。
3. 实现后再用 01-109 同库两进程重跑 recover。
4. 不把 M2 标 complete。
