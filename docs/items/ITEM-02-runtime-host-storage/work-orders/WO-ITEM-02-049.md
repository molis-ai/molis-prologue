# WO-ITEM-02-049 production atomicGet missing-row null

> 让真实 `atomic_get_v1` 缺行的 success `value=null`（以及 JS invoke 把 JSON null 收成 `undefined` / 已解包 `null`）投影成 `AtomicStorePort.get` 的 JS `null`，使 ITEM-03 freeze `readByCommandKey` 走 `absent`、空 catalog 给出 Resolution 正码。不是新 command、不是改 ITEM-03 分类表、不是把真实畸形 envelope 改成 absent。Memory Host 不能关闭本切片。不得把 Host/Provider smoke `not_run` 写成 pass，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-02` / `ACT-ITEM-02-050` / `CTR-ITEM-02-035` / `BEH-ITEM-02-035` / focused bridge + adapter get |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused `18/18`。干净 persist 在本页 JS 补丁后仍 `stage=resolution` recon（`observe-run-049-persist.json`）；本页闭合缺行裸 null/undefined 投影，不把 persist 正码当本页证据。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/0` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 为 adapter 未单测 envelope `value:undefined` 端到端 |
| 风险 / 完成等级 | `A` / `功能可用：缺行 atomicGet 为 JS null；空 catalog Resolution 正码可达；Host execute 仍 0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-02-003`、`WO-ITEM-02-047`、`WO-ITEM-02-048`、`WO-ITEM-03-044` 均 `done/accepted`；01-109 干净 persist `stage=resolution` |
| 后继 | 01-109 重跑 persist；不解锁 03-012/018/019/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用已冻结 `atomic_get_v1` success envelope 与 `AtomicStorePort.get` `null`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public 增量=0。

## 1. 功能与目标

01-109 含 044 的干净 WebView persist：`runtime.model` leftover-pin 四方法已在；sqlite 无 `model` / `frozen-resource-bundle` 行。`model.prepare` purpose=`chat` 与 exact `model:model-1` 都是 `kind=reconciliation_required` `stage=resolution`。`functions.run` `modelCode=RECONCILIATION_REQUIRED`。Node Memory Host 同一 composition 是 `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`。

Rust `handle_atomic_get` 缺行 `Ok(Value::Null)`，`plugin_contract` 断言 `/value` 为 JSON null。JS `decodeTransport` 对 `{schemaVersion,status:"ok",value:null}` 已返回 `null`。但 WebView invoke 会把 JSON null 收成 `undefined`，或先解包成裸 `null`：

- `{status:"ok", value: undefined}` → decode 返回 `undefined` → adapter `result === null` 失败 → `projectStoredEnvelope` → `HOST_RESPONSE_INVALID`
- 裸 `null`/`undefined` → `decodeWireEnvelope` 非对象 → `HOST_RESPONSE_INVALID`

freeze `storeGet` 把该码收成 `STORAGE_CORRUPT`，Resolution `finalizeResolutionError` 再收成 `RECONCILIATION_REQUIRED`。purpose 与 exact 都在 freeze `readByCommandKey` 失败，到不了 catalog `RESOURCE_NOT_FOUND`。

完成后：缺行 `get` 必须是 JS `null`。freeze `absent` → 空 catalog purpose=`AMBIGUOUS`、exact=`STALE`。畸形非 null 对象仍 `HOST_RESPONSE_INVALID`。不发网。

非目标：新 command/ACL/public；改 ITEM-03 分类表；把畸形 envelope 当 absent；解冻 05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日（干净 sqlite）
atomic_get_v1 缺行 value=null
→ JS invoke 变成 undefined 或裸 null
→ decodeTransport / adapter get → HOST_RESPONSE_INVALID
→ freeze normalizeGetError → STORAGE_CORRUPT
→ Resolution recon stage=resolution

正确
缺行 → AtomicStorePort.get === null
→ freeze readByCommandKey {kind:"absent"}
→ catalog list/get 空 → AMBIGUOUS / STALE
```

owner=ITEM-02 Tauri `atomicGet` 缺行投影。ITEM-03 只消费 `null`。Host command 增量=0。

## 3. 架构位置与调用链

```text
createRuntime + createTauriHost
→ host.atomicStore.get({kind,id,codec})
→ bridge.atomicGet
   缺行：返回 null（含 envelope value=null、value=undefined、裸 null/undefined）
→ freeze.readByCommandKey absent
→ model.prepare / functions.run Resolution 正码
```

所属层：Host adapter + bridge。不是 public facade、不是 ITEM-03 分类、不是 sqlite schema。

## 4. 技术逻辑

`packages/sdk/src/host/tauri/bridge.ts` `atomicGet` **单独**解码：transport 结果为 `null`/`undefined` 时直接返回 `null`，不得再喂 `decodeWireEnvelope`。其它命令仍走 `decodeTransport`。`{schemaVersion:1,status:"ok",value:null}` 继续返回 `null`。

`packages/sdk/src/host/tauri/adapter.ts` `atomicStore.get`：`result == null`（`null` 与 `undefined`）返回 `null`。非空再 `projectStoredEnvelope`；失败仍 `HOST_RESPONSE_INVALID`。

禁止：改 `handle_atomic_get` 已冻结 JSON null；把 `{bad:"response"}` 当 absent；改 ITEM-03 `classifyPreDispatchResolutionError`；新 command。

## 5. Contract

### CTR-ITEM-02-035

- **Surface：** 无新 public export、command、ACL。`AtomicStorePort.get` 缺行仍是 `null`。
- **输入 / 输出：** 缺行 success `value=null`、JS `undefined`、或已解包 `null` → `get()` 返回 `null`。present envelope 仍投影 `StoredEnvelope`。
- **稳定错误：** 畸形非 null 对象=`HOST_RESPONSE_INVALID` 并 quarantine。invoke 抛错仍 `HOST_TRANSPORT_UNAVAILABLE`。不新增码。
- **Mock / 消费方：** focused fake transport 经 `createTauriBridge` + adapter `get`。`plugin_contract` `/value=null` 已存在，本页只补 JS。Memory Host 不能关闭本条。01-109 WebView 是观察。
- **版本：** `1`。继续把缺行改写成 `HOST_RESPONSE_INVALID` 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 envelope null | `{schemaVersion:1,status:"ok",value:null}` | `get()===null` |
| 正向 JS undefined | `{schemaVersion:1,status:"ok",value:undefined}` | `get()===null` |
| 正向 已解包 null | transport 返回 `null` | `get()===null` |
| 负向 畸形对象 | `{bad:"response"}` | `HOST_RESPONSE_INVALID` quarantine |
| 负向 invoke throw | transport 拒绝 | `HOST_TRANSPORT_UNAVAILABLE` |
| 边界 present | 合法 StoredEnvelope | 投影不变 |
| 恢复 persist | 空 catalog prepare/run | 后继观察 AMBIGUOUS/STALE，不是 recon resolution |
| 并发 | N/A | 只改缺行投影 |

设计阶段允许：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-049.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

禁止：`permissions/default.toml`、`m2-model-call-source.ts` 分类表、`crates/**`、public/API、发网、push、05-007 整页 ready。

## 7. 验收

设计-ready：九章存在；`### CTR-ITEM-02-035` 五字段；`check-docs` 0；design review `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
```

DoD：

- [x] envelope `value=null` → `get()===null`
- [x] envelope `value=undefined` 或已解包 `null` → `get()===null`
- [x] 畸形对象仍 `HOST_RESPONSE_INVALID` 并 quarantine
- [x] 不改 default ACL / public / ITEM-03 分类表
- [x] `check-docs` 退出 0
- [ ] 01-109 persist 空 catalog 不再是 `stage=resolution` recon（后继观察仍 recon；不把 M2 标 complete）

## 8. 失败与恢复

畸形 envelope 仍 `HOST_RESPONSE_INVALID`。缺行不得再伪装成 protocol 损坏。实现失败只回滚 bridge/adapter 与本测试文件。

## 9. 开工顺序

1. `atomicGet` 把裸 `null`/`undefined` 收成 `null`；adapter `== null`。
2. focused：null / undefined / 畸形 / present。
3. `check-docs`。
4. 01-109 persist 后继观察。
5. 不把 M2 标 complete。

现在的问题：缺行 atomicGet 在 WebView 被收成 `HOST_RESPONSE_INVALID`，空 catalog 永远 `stage=resolution` recon。完成后缺行是 JS `null`，Resolution 正码可达。保留畸形 recon。不改 ITEM-03 分类表，不发网。
