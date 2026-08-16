# WO-ITEM-27-008-A Memory-only AppDataCommitPort

> 唯一开工入口。公共事实以 Contract §0.8 / CTR-ITEM-27-005 与 Behavior §1.11 为准。本页只冻 allowlist、argv 与验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-008` 第一刀（Memory 门面） |
| Design anchor / revision | `app-data-memory-commit-port-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | §0.8；CTR-005；BEH-001 + §1.11 |
| 前置 | 003 / 005 / 006 / 006-G / 009-C `done/accepted` |
| 迁移分类 | `借鉴` 003/005/006 已验收服务；vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；003/005/006 回归 49/49；主 Session scoped self-review Blocker/P1=`0/0`。Host N/A。008/009 页首仍 `incomplete/blocked`。

**已完成。** Host adapter **N/A**。不得把 27-008 / 27-009 整页标 ready。

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 前置 003 / 005 / 006 / 006-G / 009-C | **closed** |
| `02` 12-005 / `app-data@1` / Rust Host | **N/A**（本刀明确不做 Host） |
| `03` public / Operation / undecodable scan | **out of scope** |
| `04` Contract §0.8 | **closed**（本轮写入） |

## 1. 功能与目标

给已验收的 003/005/006 加一个 source-internal Memory `AppDataCommitPortV1`。调用方拿到一个门面，而不是手拼三套服务。`hostAdapter` 字面 `"unavailable"`，任何人不能把本切片当成 Host 资格。

用户结果：register ready metadata → `commitRecord({kind:"create",...})` 建 live 行 → `scan` 计到 healthy → 对 healthy `quarantine` 仍 `RECORD_INVALID`（006 语义，零写入）。

### 1.1 非目标

Host adapter；Rust `app_data/**`；`app-data@1`；`AsyncIterable` / undecodable lax scan；改 003/005/006 产品文件；public facade；把 008/009 整页标 ready。

## 2. 必要背景与系统边界

`WO-ITEM-27-008` 整页仍 blocked：完整 ACT-008 要 Port **和** Host adapter，前置 12-005。008 页写明 Memory-only 必须另开 `008-A` 并 N/A Host。

003/005/006 已用 generic `AtomicStorePort` 写同一批行。本刀只转发，不发明第二 writer。N/A：12-005、27-008 Host。

## 3. 架构位置与调用链

```text
createMemoryAppDataCommitPort({records,batches,compatibility})
→ commitRecord(kind) → 003 create/update/delete
→ commitBatch → 005 commit
→ scan → 006 scan
→ quarantine → 006 isolate
hostAdapter === "unavailable"
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-27-app-data-store/contract.md
docs/items/ITEM-27-app-data-store/behavior.md
docs/items/ITEM-27-app-data-store/README.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-008.md
docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-008-A.md
packages/sdk/src/app-data/ports/app-data-commit-port.ts
packages/sdk/src/app-data/adapters/memory-app-data-commit-port.ts
packages/sdk/test/item-27/memory-commit-port.test.ts
packages/sdk/test/item-27/fixtures/memory-commit-port-v1.json
```

禁止改 Domain、003/005/006/007/009 产品文件、`errors.ts`、`host/**`、`public/**`、`crates/**`、008/009 页首状态。

控制顺序逐字 §0.8.2。008 整页只许加「008-A 是独立切片」指针，不得改 `incomplete/blocked`。

## 5. Contract

### CTR-ITEM-27-005

**Surface：** `AppDataCommitPortV1` + `createMemoryAppDataCommitPort`。`hostAdapter:"unavailable"`。无 public export。无 Host command。

**输入 / 输出：** `commitRecord` tagged union；`commitBatch`/`scan`/`quarantine` 与 005/006 同形。scan 返回 006 一页 receipt，不是 `AsyncIterable`。

**稳定错误：** 复用 003/005/006 集合。无新码。factory 非法 deps → `RUNTIME_OPTIONS_INVALID`。

**Mock / 消费方：** Memory AtomicStore + 已验收 application 服务。本 Item test harness。不得用本 Port 证明 Host atomicity。

**版本：** `1`。把 `hostAdapter` 改成声称 Host 可用为 breaking。

## 6. 行为与边界

适用 BEH-001 脱敏。N/A：OS sandbox、Tauri、Rust。安全：fixture 无正文。本门面不是 Host 安全证据。

## 7. 验收

`FX-ITEM-27-031` 五行全过。003/005/006 回归绿。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/memory-commit-port.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-27/app-data-record.test.ts packages/sdk/test/item-27/app-data-batch.test.ts packages/sdk/test/item-27/app-data-compatibility.test.ts
git diff --check -- packages/sdk/src/app-data/ports/app-data-commit-port.ts packages/sdk/src/app-data/adapters/memory-app-data-commit-port.ts packages/sdk/test/item-27/memory-commit-port.test.ts packages/sdk/test/item-27/fixtures/memory-commit-port-v1.json
```

DoD：五行绿；`hostAdapter==="unavailable"`；source 无 `app-data@1` / `crates/`；003/005/006 回归绿；review Blocker/P1=0；008/009 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

若必须写 Host/Rust、改 008/009 页首为 ready，或实现 undecodable scan，停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`，008/009 仍 blocked。
2. 写 port 类型 + Memory factory，再 fixture/test。
3. 跑 §7。
