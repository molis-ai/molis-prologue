# 撤销已发布资源时先作废索引，再 unlink 密文块

> 状态：done（2026-10-15）。消费侧性能修复，不是队列上的新项，不改 [`requirement-order.md`](./requirement-order.md) 的勾选。需求见 [过期与回收](../product/requirements/kernel/resource/gc.md)、[原子存储](../product/requirements/modules/host/storage.md)。

## 完成后能做什么

`runtime.resources.revoke` 和 `collectResources` 清一份多块的已发布资源时，不再按 64 KiB 一块把每块走一遍「读出、墓碑 fsync、再读、再删」。索引先走原来的墓碑（一次 fsync），重启就装不回这份资源；块用 `HostStorage.discard` unlink，最后把块目录 fsync 一次。8 MiB（128 块）的撤销从大约 0.8 s、130 次 fsync，变成少数几次 fsync。

## 当前问题与证据

撤销 8 MiB 持久资源约 0.8 s。时间几乎全在 `NodeStorage.write`：每块墓碑都是临时文件 + fsync + 改名。1 / 8 / 32 MiB 在这台机器上的撤销 fsync 次数是 18 / 130 / 514（2026-10-15，改之前，`model-only`，64 KiB 一块）。发布路径的写 fsync 不动。

## 调用链与写主人

```text
runtime.resources.revoke / collectResources
→ publishedRecords.destroy
→ 索引：get → remove（墓碑 fsync）→ purge
→ 每块：HostStorage.discard（unlink，不读、不墓碑）
→ 最后一块（或没有块时的哨兵）discard 时 fsync 块目录一次
```

- 写主人仍是 Host 存储。Resource 决定先作废哪条记录，不自己碰文件。
- `discard` 不接进会话和 Effect 用的 `remove`。
- 正在进行的 `publishDurable` 仍先等完。血缘 `flush()` 仍不在撤销里被 await。

## 四层

- **硬边界：** 索引不先作废就不能把资源说成已经撤销。块 unlink 失败，revoke / collect 失败。`NodeStorage.write` 的 fsync 不去掉。`discard` 不拿写声明（残留 `.cas` 会让重试报 `STORAGE_CONFLICT`）。
- **可替换：** Node Host 与桌面 Host 各实现同一条 `discard`。
- **App 可配：** 无新旋钮。块大小仍是 `config.resource.publish.maxChunkBytes`。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：索引先墓碑；`discard({ kind, id, syncDirectory? })`（2026-11-29 113-7：`syncDirectory` 已删除——两台 Host 的每次删除都是已落稳的 SQLite 提交）；按文件名清残留块；回收走同一条 `destroy`。
- 不包含：改发布时的逐块 fsync；改血缘提交时机；把 `discard` 用到会话或 Effect；真实断电和真实 Tauri 窗口。

## 允许修改路径

`packages/sdk/src/host/core/storage-contract.ts`、`packages/sdk/src/host/plugin/{node-storage,tauri-storage}.ts`、`packages/sdk/src/testing/api/memory-storage.ts`、`packages/sdk/src/runtime/core/scope.ts`、`packages/sdk/src/resource/core/stored-resource.ts`、相关测试替身、`packages/sdk/test/resource-revoke-discard.live.test.ts` 与既有存储 / 资源测试、`crates/prologue-host-tauri` 的存储与权限清单、`docs/product/requirements/kernel/resource/gc.md`、`docs/product/requirements/modules/host/storage.md`、本文件与切片 README。

## 正常 / 失败 / 取消 / 恢复

- 正常：多块资源撤销后没有索引、没有块文件；之后的读是 `RESOURCE_NOT_PUBLISHED`。
- 失败：unlink 或目录 fsync 失败，撤销失败。索引这时已经作废。
- 取消：不新加取消点。已经开始的销毁继续把错误抛出去。
- 恢复：崩溃留在索引作废和块 unlink 之间时，新 Runtime 装不回这份资源；再撤一次或再收一次按文件名 unlink 残留，缺文件算成功。

## 验证与完成标准

1. 多块撤销后盘上没有块和索引，新 Runtime 读是 `RESOURCE_NOT_PUBLISHED`。通过：`resource-revoke-discard.live.test.ts`。
2. `discard` 在第 2 块之前抛出：索引文件已经没了，残留块还在，新 Runtime 读不回来；再 `revoke` / 同一次 Runtime 再 `collect` 把残留清掉。通过：同一文件。
3. 8 MiB 撤销的 fsync 次数小于 8，其中有一次是块目录，没有块的 `.tmp` fsync。通过：同一文件（spy 看见了 `readFileSync`，撤销期间 `readN < 10`）。
4. `discard` 缺文件再调一次成功；`remove` 仍留墓碑。通过：Node live 与 `host-storage.test.ts`。Rust：`discard_unlinks_without_a_tombstone_and_is_idempotent`。
5. 这台机器、Node、`model-only`、64 KiB 一块，公开 dist。改之前 / 改之后：

| 大小 | 撤销（前） | fsync（前） | 撤销（后） | fsync（后） | 读次数（后） |
|---|---|---|---|---|---|
| 1 MiB | 86.7 ms | 18 | 12.2 ms | 3 | 6 |
| 8 MiB | 753.4 ms | 130 | 31.1 ms | 3 | 6 |
| 32 MiB | 2850.9 ms | 514 | 47.3 ms | 3 | 6 |

发布时间仍在同一量级（8 MiB 581.4 ms → 550.2 ms，32 MiB 2524.7 ms → 2610 ms）。三次 fsync 是索引墓碑、块目录、血缘快照。

`cargo test -p prologue-host-tauri`：98 passed。全库 `vitest run`：3918 passed，22 skipped，2 failed。失败的两条里，`desktop-computer-use.live` 在这台正在使用的 Mac 上把计算器读成 `134` 而不是 `7`；`agent-context.live` 在全库并发下 5 秒超时，单独再跑 5 passed（467 ms）。真实 Tauri 窗口未跑。断电未模拟。
