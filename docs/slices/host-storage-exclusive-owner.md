# 独占写主人重开时清掉死去主人的写声明

> **2026-11-29（113-7）：** 本页描述的`exclusiveOwner` 与 `.json.cas` 写声明已被替换为单一 SQLite（WAL）存储引擎：写锁由 SQLite 持有，进程崩溃由 SQLite 回滚，没有遗留写声明（见 [`slimming-batch-113.md`](./slimming-batch-113.md) `HP-19` / `PS-09`）。下文保留原文作历史记录。

> 状态：done（2026-10-09）。补 [Runtime 质量修复](./runtime-quality-repair.md) 第 2 步的「崩溃遗留的写声明」；需求见 [原子存储](../product/requirements/modules/host/storage.md)「恢复」。来源：消费 App（Molis Work）升级评估——它在进程整个生命里握着落盘位置的独占锁，一个写进程被强杀在提交的同步区段里，之后那条记录（例如会话索引）每次写都报 `STORAGE_CONFLICT`，会话就再也开不了新一轮，而没有任何活着的另一方会来放开它。

## 完成后能做什么

App 建 Node Host 时说 `exclusiveOwner: true`，担保这个进程整个生命里握着 `storageRoot` 的 OS 级独占锁、没有别的进程写这里。Host 开起来那一刻把 `records/` 下遗留的写声明（`*.json.cas`）清掉：它们只可能是上一个已经死掉的主人留下的。记录本身一字不动——改名是原子的，记录文件就是已提交的事实。不说就照旧：遗留声明让那条记录明确冲突、等人对账。

## 调用链与写主人

```text
App 拿到落盘位置的独占锁 → createNodeHost({ storageRoot, exclusiveOwner: true }) → NodeStorage 构造：清 records/*/*.json.cas
之后每次提交照旧：exclusive-create 声明 → 核版本 → 临时文件 + fsync + 改名 → 放开声明
```

- 写主人仍是 Host 的 `NodeStorage`；「谁是唯一主人」由 App 担保（它握着锁），SDK 不去猜。

## 四层

- **硬边界：** 没有担保就不清；清的只是声明，不碰记录与临时文件；CAS 语义不变。
- **可替换：** 无。
- **App 可配：** `NodeHostOptions.exclusiveOwner`（默认没有）。
- **用户可调：** 无。

## 包含 / 不包含

- 包含：`NodeHostOptions.exclusiveOwner`、`NodeStorage` 构造时清理、真实多进程崩溃用例的续段。
- 不包含：桌面 Host（Rust）同名语义；运行中途发现的遗留声明（运行中只能是另一个活着的写者，照旧冲突）；按时限自动抢占。

## 允许修改路径

`packages/sdk/src/host/plugin/{node,node-storage}.ts`；`packages/sdk/test/host-storage-concurrency.live.test.ts`；`docs/product/requirements/modules/host/storage.md`、`packages/sdk/src/host/README.md`、`docs/slices/{requirement-order,README}.md`、本文件。

## 正常 / 失败 / 取消 / 恢复

- 正常：写进程持有声明时被 `SIGKILL`；不带担保的 Host 仍然冲突；带担保重开后声明没了、已提交的那一版原样、按版本写成功。
- 失败 / 取消：不变。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/host-storage-concurrency.live.test.ts packages/sdk/test/host-storage.live.test.ts packages/sdk/test/host-storage.test.ts packages/sdk/test/host-call-sites.test.ts packages/sdk/test/live-tree.test.ts`。
2. 变异：不清声明 → 崩溃用例红（2026-10-09 实测）。
