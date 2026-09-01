# WO-ITEM-02-050 production atomicGet omitted-value absent

> 让 `atomic_get_v1` 缺行 success envelope **省略 `value` 键**（IPC 丢掉 JSON null）仍投影成 `AtomicStorePort.get` 的 JS `null`。049 已收裸 `null`/`undefined` 与 `value:null`；干净 persist 在那之后仍 `stage=resolution` recon，因为 purpose 与 exact 的共同第一步 `get:frozen-resource-bundle` 还不是 absent。不是 catalog list/get leftover、不是解冻 05-007、不是改 ITEM-03 分类表。Memory Host 不能关闭本切片。不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-02` / `ACT-ITEM-02-051` / `CTR-ITEM-02-036` / `BEH-ITEM-02-036` / focused bridge atomicGet |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `18/18`。干净 persist（`observe-run-050-persist.json`）purpose/exact 仍 `stage=resolution` recon。本页闭合省略 `value` 的 ok envelope；正码后继。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/0` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/0` |
| 风险 / 完成等级 | `A` / `功能可用：省略 value 的 ok envelope 为缺行 null；畸形仍 HOST_RESPONSE_INVALID` |
| 直接前置 | `WO-ITEM-02-049` `done/accepted`；01-109 干净 persist 仍 recon |
| 后继 | 01-109 persist；不解冻 05-007/03-012；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 049 `atomicGet` 专用解码；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。

## 1. 功能与目标

049 之后 Node 证明：

- purpose prepare 的 store 序是 `get:frozen-resource-bundle` 再 `list:model`
- exact 是 `get:frozen-resource-bundle` 再 `get:model`
- freeze get 抛 `HOST_RESPONSE_INVALID` → 两者都是 `stage=resolution` recon（与 persist 同形）
- freeze get 回 `null` 且 catalog 空页/缺行 → AMBIGUOUS / STALE
- freeze get 回 `null` 且 catalog list/get 抛错 → 也是 recon，但 purpose 走 list、exact 走 get，两者会在 catalog 分叉

干净 persist 在 049 补丁后 **purpose 与 exact 仍同时 recon**。共同第一步仍是 freeze `get:frozen-resource-bundle`，还没进 catalog。049 已收：裸 `null`/`undefined`、`value:null`。剩下 WebView IPC 常把 JSON null **整键丢掉**，得到 `{schemaVersion:1,status:"ok"}`。`decodeWireEnvelope` 要求三键，缺 `value` → `HOST_RESPONSE_INVALID`。

完成后：`atomicGet` 对 `{schemaVersion:1,status:"ok"}`（无 `value`）与 `value=null/undefined` 一律 `null`。`{bad:"response"}` 仍损坏。不把 list/get catalog 当本页。

非目标：改 ITEM-03 分类；catalog Admin 映射；解冻 05-007；新 command；M2 complete。

## 2. 必要背景与系统边界

```text
049 后仍
decodeWireEnvelope({schemaVersion,status:"ok"}) 无 value
→ HOST_RESPONSE_INVALID
→ freeze recon stage=resolution（purpose 与 exact 同形）

正确
atomicGet 专用：ok 且无 value / value 空 → null
→ freeze absent → catalog 空 → AMBIGUOUS / STALE
```

owner=ITEM-02 `atomicGet` 解码。catalog list/get 是后继，仅当 freeze 已 absent 且 purpose/exact 分叉时才开。

## 3. 架构位置与调用链

```text
bridge.atomicGet
  裸 null/undefined → null（049）
  {schemaVersion,status:"ok"} 无 value 或 value 空 → null（本页）
  其它仍 decodeWireEnvelope
→ AtomicStorePort.get == null → freeze absent
```

所属层：Host bridge。不是 catalog、不是 public。

## 4. 技术逻辑

只改 `createTauriBridge` 的 `atomicGet` 分支，在 `decodeWireEnvelope` 之前：

- 已有：`raw === null || raw === undefined` → `null`
- 新增：own keys 恰 `{schemaVersion,status}` 且 `schemaVersion===1` 且 `status==="ok"` → `null`
- 新增：三键 success 且 `value == null` → `null`（与 decoder 一致，显式钉住）
- 其它对象仍 `decodeWireEnvelope`；畸形仍 `HOST_RESPONSE_INVALID`

禁止改通用 `decodeTransport`（handshake/list 不得把缺 value 当成功）。禁止把 `{bad}` 当 absent。

## 5. Contract

### CTR-ITEM-02-036

- **Surface：** 无新 public/command/ACL。
- **输入 / 输出：** `atomicGet` 缺行：无 `value` 的 ok envelope、`value=null/undefined`、裸 null → `get()===null`。
- **稳定错误：** 非上述对象=`HOST_RESPONSE_INVALID` quarantine。invoke throw=`HOST_TRANSPORT_UNAVAILABLE`。
- **Mock / 消费方：** focused `createTauriBridge`。Memory 不能关闭。01-109 观察。
- **版本：** `1`。继续把省略 value 的 ok envelope 当损坏为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 省略 value | `{schemaVersion:1,status:"ok"}` | `get()===null` |
| 正向 value null | 三键 `value:null` | `get()===null` |
| 负向 畸形 | `{bad:"response"}` | `HOST_RESPONSE_INVALID` |
| 边界 list/handshake | 不走本分支 | 行为不变 |
| 恢复 persist | 空 catalog prepare | 后继 AMBIGUOUS/STALE |

设计允许：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-050.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

禁止：`adapter.ts`（049 已 `== null`）、`crates/**`、ITEM-03 分类、`default.toml`、05-007、push。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-02-036` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

DoD：

- [x] `{schemaVersion:1,status:"ok"}` 无 value → `atomicGet===null`
- [x] `value:null` / 裸 null 回归仍 null
- [x] `{bad:"response"}` 仍 `HOST_RESPONSE_INVALID`
- [x] 不改 list/handshake 通用 decoder
- [x] `check-docs` 0
- [ ] persist 后继观察仍 `stage=resolution` recon；不把 M2 标 complete

## 8. 失败与恢复

畸形仍 recon。省略 value 不得再当 protocol 损坏。失败只回滚 bridge 与本测试。

## 9. 开工顺序

1. `atomicGet` 收无 value 的 ok envelope 为 null。
2. focused 补省略 value 向量。
3. `check-docs`。
4. persist 后继。
5. 不把 M2 标 complete。

现在的问题：049 之后 freeze 缺行仍像 `HOST_RESPONSE_INVALID`，因为 ok envelope 丢了 `value` 键。完成后缺行是 JS `null`，catalog 空页才能给出 Resolution 正码。
