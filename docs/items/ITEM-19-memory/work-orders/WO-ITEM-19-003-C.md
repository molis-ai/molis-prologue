# WO-ITEM-19-003-C Memory list persist-intent page

> 本页是 ACT-ITEM-19-003 的 **003-C** 唯一开工入口。实现者只读本页、CTR-ITEM-19-027、已验收 003-A / 003-B / 001-B。这是一份可独立观察的组合切片：按 Runtime owner 列出 AtomicStore `memory-entry` 窗口，Host cursor 原样往返。**不得把 19-001 / 19-002 / 19-003 整页标 ready。** 不得 purge、不得 query ranking、不得编解码 cursor、不得冻 001-K、不得改 003-A / 003-B 产品。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-003` 切片 `19-003-C` / `CTR-ITEM-19-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Application `listMemoryWriteV1`：owner 窗口 + Host token 往返。**不覆盖** scope/states 过滤、MemorySnapshot、purge、query ranking、002 ports、003 整页 |
| 已完成前置 | `WO-ITEM-19-003-B` / `WO-ITEM-19-001-B` `done/accepted` |
| 直接后继 | 001 / 002 / 003 整页仍 blocked。不得冻 001-K。不得把 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 003-A codec + 001-B limit + ITEM-06 list token；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A persist + 003-B get | **closed** |
| `02` 001-B `limit 1..200` | **closed** |
| `03` scope/states 过滤 / query ranking | **out of scope** |
| `04` 19-001 / 002 / 003 整页 | **out of scope** |

本页关闭 003 leftover 的 **raw list 窗口 + cursor 往返半边**。003 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 6/6；003-B 回归 8/8；`ARCHITECTURE_VALID`。003 整页仍 `incomplete/blocked`。

## 1. 功能与目标

调用方给出 store + Runtime owner + `limit`，可选 Host `cursor`。本刀只读。

- 根闭集：`store`、`runtimeOwner`、`limit`；可选 `cursor`
- 禁止键：`execute` / `path` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `current` / `latest` / `command` / `create` / `update` / `scope` / `states`
- 调用方不得提交 `queryFingerprint`。本刀内部计算
- `store` 必须有 `list`
- extra-key / 非法 store / 非法 owner：`MEMORY_INVALID_INPUT`，list=0
- `limit` 只走一次 001-B `validateMemoryQueryLimitV1({ limit })`。失败原样 `MEMORY_INVALID_INPUT`
- `cursor` 若出现：必须是 string，原样交给 Store。本刀不解析、不重签、不缓存
- `kind="memory-entry"`，`codecId="memory-entry-v1"`，复用 003-A codec
- `queryFingerprint` 写死：tag=`prologue.memory.list.v1\0`；`encodeCanonicalJsonValueV1({schemaVersion:1,value:{kind:"memory-entry"},limits})`；`sha256Digest(UTF8(tag)||FRAME(encoded.bytes))`。limits 写死 `{maxDepth:4,maxNodes:16,maxObjectProperties:8,maxArrayItems:8,maxStringUtf8Bytes:256,maxCanonicalBytes:1024}`。encoder invalid → `MEMORY_INVALID_INPUT`。不含 owner / limit / cursor / scope / states
- `store.list({ owner, kind, queryFingerprint, limit, cursor?, codec })`
- Store `CURSOR_INVALID` / `STORAGE_CORRUPT` → `MEMORY_CURSOR_INVALID`
- 其他 Store 抛错 → `MEMORY_INVALID_INPUT`
- 行投影同 003-B：`persistIntent.owner` 非 sameOwner → `MEMORY_SCOPE_DENIED`；id/kind/revision 对不上 → `MEMORY_INVALID_INPUT`
- 不 persist、不 `commit`、不调 001-OWNER / 001-INPUT / 003-B 产品函数
- 不 import `host/` 路径、`storage/`、`session/**`、`agent/**`
- 无 `Date`；不投影 MemorySnapshot；不实现 scope/states 过滤（那会拆坏 Host 窗口）

成功 `{status:"ok", value:{ items, nextCursor? }}`。`items` 每项 `{ persistIntent, memoryRef, storeRevision }`。`nextCursor` 仅当 Store 交回 string 时原样出现。

### 1.1 非目标

purge；query ranking / `queryFingerprint` 作为 public 输入；scope/states 过滤；MemorySnapshot；改 003-A / 003-B 产品；003 整页。

## 2. 必要背景与系统边界

ITEM-19 独占 `memory/**` 与 `test/item-19/**`。list cursor 的签发/校验 owner 是 ITEM-06 AtomicStore。本刀只往返 token。跨 owner 窗口不相通。

## 3. 架构位置与调用链

```text
listMemoryWriteV1({ store, runtimeOwner, limit, cursor? })
→ 001-B limit
→ 内部 list queryFingerprint
→ store.list memory-entry
→ 投影 persist-intent 页
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-B.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-003-C.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/application/list-memory.ts
packages/sdk/test/fixtures/item-19/list-memory.v1.json
packages/sdk/test/item-19/p0/list-memory.test.ts
```

禁止改 001 / 002 / 003 整页页首为 ready；禁止改 003-A / 003-B 产品。fixture `FX-ITEM-19-023`。禁止占用 `FX-ITEM-19-001`～`022`。

## 5. Contract

### CTR-ITEM-19-027

**Surface：** `packages/sdk/src/memory/application/list-memory.ts#listMemoryWriteV1`。无 public export。

**输入 / 输出：** store + runtimeOwner + limit + optional cursor → persist-intent 页 + optional nextCursor。

**稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_CURSOR_INVALID`、`MEMORY_SCOPE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-19-023`。不要冻 003 整页。

**版本：** `1`。scope/states 过滤 / MemorySnapshot / purge / query / 003 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host 发网。N/A：secret。只读 AtomicStore 窗口。无 `Date`。不写。cursor 单次使用，重放或篡改发 `MEMORY_CURSOR_INVALID`。

## 7. 验收

`list-memory.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-023",contractVersion:1,cases:[...]}`。至少：空页；extra-key `MEMORY_INVALID_INPUT` 且 list=0；非法 limit。组合测试再覆盖：两条 create 后第一页 + cursor 第二页；同一 cursor 重放 `MEMORY_CURSOR_INVALID`；003-B 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/list-memory.test.ts packages/sdk/test/item-19/p0/get-memory.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 scope/states 过滤 / MemorySnapshot / purge / query / 003 整页，或把 19-001 / 19-003 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 / 002 / 003 整页保持 blocked。
