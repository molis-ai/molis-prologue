# WO-ITEM-02-048 model-network domain envelope decode

> 让 `model_network_inspect_v1` 的 `MODEL_NETWORK_NOT_FOUND` 原样到达 ITEM-03 `inspectBinding`，不要被通用 Host decoder 改写成 `HOST_RESPONSE_INVALID`。不是把 model-network 塞进 default ACL，不是发网，不是改 03-041 把 inspect 损坏改成 `ATTACHMENT_MISSING`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-02` / `ACT-ITEM-02-049` / `CTR-ITEM-02-034` / `BEH-ITEM-02-034` / focused bridge + ITEM-03 durable inspect |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。实现已落地；01-109 persist `model.start` 为 `kind=failed` `ATTACHMENT_MISSING`。Function catalog 与 Host/Provider smoke 是后继缺口，不在本页。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/2`；DoD focused `51/51`（adapter `17/17`、dispatch-inspection `14/14`、03-041 `12/12`、03-042 `8/8`）；614-path tarball `item-02-048-observe-1` digest `sha256:f464c1db603e48d5e318927ac1ecda42fff9284ae719921960c9cc270bab4cc9`。授权 WebView persist：`createRuntime` ready 50ms，`model.start` **return** 33ms `kind=failed` `ATTACHMENT_MISSING` `operation.m2.observe` rev 3 / `attempt.m2.observe` rev 2 receiptDigest `sha256:24b22e52dc82c567392f5c5e1c6a4d715de9df900bdffb82f3fb7ef2d16438ac`。同库 recover `createRuntime` 39ms + exact-ref `resumeSession`/`appData.get` 成功。P2=invoke-throw focused 与 Host Port envelope 解包 later |
| 风险 / 完成等级 | `A` / `功能可用：缺席 authority binding 解码为 MODEL_NETWORK_NOT_FOUND，01-109 start 才能走到 03-041 ATTACHMENT_MISSING` |
| 直接前置 | `WO-ITEM-02-018`、`WO-ITEM-02-047`、`WO-ITEM-03-042` 均 `done/accepted`；01-109 观察 `dispatch_prepare` |
| 后继 | `WO-ITEM-01-109` persist+recover 已用本页 tarball 重跑；Function catalog 仍归 `WO-ITEM-05-007`。不把 M2 标 complete；不解锁 03-012 整页 |
| 迁移分类 | `适配复用`：复用 ITEM-03 `decodeModelNetworkTransport` 与 Host `MODEL_NETWORK_NOT_FOUND`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。实现改 Tauri bridge envelope 传递；01-109 persist+recover 已重跑。不把 M2 标 complete。

## 1. 功能与目标

02-047 之后，WebView `model.start` **return** `kind=reconciliation_required` `stage=dispatch_prepare`。诊断 `observe-run-048-inspect.json`：`inspectBinding` 内层是 `HOST_RESPONSE_INVALID`（`retry=after_restart`）。不是 prepare `STORAGE_CORRUPT`，不是 `validateStart`。

Host `inspect_authority_binding` 对缺席 row 已经返回 `MODEL_NETWORK_NOT_FOUND`（never/fix_input）。Tauri bridge 四条 `modelNetwork*` 却走通用 `decodeTransport` → `parseWireError`，只认 `HOST_*`/`RUNTIME_*`。领域码被改写成 `HOST_RESPONSE_INVALID`。`start()` 只把 `MODEL_NETWORK_NOT_FOUND` 当「尚无 binding，继续 Resolution」；其它码 `reconTerminal("dispatch_prepare")`。于是缺席 binding 永远走不到 03-041 的 `ATTACHMENT_MISSING`。

完成后：缺席 binding 的 inspect 必须把 `MODEL_NETWORK_NOT_FOUND` 交给 ITEM-03 decoder。03-041/042 的 inspect **损坏**（真实 `HOST_RESPONSE_INVALID` / `STORAGE_CORRUPT`）仍 recon。不把 model-network 写入 `default.toml`。execute/发网仍 0。

非目标：default16 membership；`PrologueHost` 加 field；改 `validateReceipt`；把 inspect 损坏改成 MISSING；03-012 HTTP；把 M2 标 complete。

## 2. 必要背景与系统边界

```text
start() inspectBinding
→ createTauriModelNetworkDurableDispatchAuthorityPortV1
→ bridge.modelNetworkInspect
   今日：decodeTransport → parseWireError
        MODEL_NETWORK_NOT_FOUND 不是 RuntimeHostErrorCode
        → throw HOST_RESPONSE_INVALID
→ start() catch ≠ NOT_FOUND → reconTerminal dispatch_prepare
正确：缺席 envelope 原样交给 decodeModelNetworkTransport
        → throw {code:MODEL_NETWORK_NOT_FOUND, operation:"inspect"}
→ resolution stub RUNTIME_CAPABILITY_UNAVAILABLE
→ failAttemptPreparation → kind=failed ATTACHMENT_MISSING
```

ITEM-03 focused 用 fake `getBridge().modelNetworkInspect` **直接返回 envelope**，所以 Node 测试绿、生产 WebView 红。02-018 冻 model-network 为 explicit ACL；本页不改 default16。owner=ITEM-02 Host bridge envelope。ITEM-03 不在本页改 `start()` 分类表。

## 3. 架构位置与调用链

```text
createTauriBridge().modelNetworkInspect
→ 原始 invoke 结果（success/error envelope）
→ ITEM-03 decodeModelNetworkTransport（只在 Model adapter）
→ inspectBinding MODEL_NETWORK_NOT_FOUND | snapshot
```

所属层：Host adapter wire decode。不是 public facade，不是 Model start 分类，不是 ACL topology。

## 4. 技术逻辑

`packages/sdk/src/host/tauri/bridge.ts` 四条 `modelNetworkPrepare|Execute|Inspect|Cancel` **停止**调用通用 `decodeTransport`。它们只做：invoke 成功则原样返回 envelope；invoke throw 且非 `RuntimeHostError` 则 `HOST_TRANSPORT_UNAVAILABLE`。

ITEM-03 `decodeModelNetworkTransport` 仍是领域 envelope 的唯一 decoder（focused 已按 envelope 编写）。禁止 Host `src/host/**` import `src/model/**`。禁止把 `MODEL_NETWORK_*` 塞进 `parseWireError` / `RuntimeHostErrorCode`。禁止改 `default.toml`。

## 5. Contract

### CTR-ITEM-02-034

- **Surface：** 无新 public export、command、ACL。`model.network@1` 仍 explicit-only。
- **输入 / 输出：** `modelNetworkInspect` 对 Host error envelope `{code:MODEL_NETWORK_NOT_FOUND,retry:never,recovery:fix_input}` 不得改写成 `HOST_RESPONSE_INVALID`。success envelope 仍把 `value` 留给 ITEM-03 decoder 解包。
- **稳定错误：** 领域码由 ITEM-03 decoder 投影。invoke 失败仍 `HOST_TRANSPORT_UNAVAILABLE`。畸形 envelope 仍可由 ITEM-03 判 `HOST_RESPONSE_INVALID`。
- **Mock / 消费方：** focused fake transport + durable `inspectBinding`；01-109 WebView 是产品消费者。Memory Host 不能关闭本条。
- **版本：** `1`。继续用通用 `parseWireError` 吞掉 `MODEL_NETWORK_NOT_FOUND` 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 缺席 | inspect 缺席 row，Host `MODEL_NETWORK_NOT_FOUND` envelope | durable `inspectBinding` throw `MODEL_NETWORK_NOT_FOUND` |
| 正向 成功 | inspect 返回 binding snapshot envelope | durable 投影 snapshot；不 `HOST_RESPONSE_INVALID` |
| 负向 损坏 | ITEM-03 stub 直接 throw `HOST_RESPONSE_INVALID` | start 仍 `dispatch_prepare` recon（03-041/042 保留） |
| 负向 invoke throw | Tauri invoke 拒绝 | `HOST_TRANSPORT_UNAVAILABLE` |
| 边界 default ACL | 不改 `default.toml` 16 项 | topology 不把 network 写入 default |
| 恢复 | 同 idempotency 无 prior binding | 继续 Resolution → `ATTACHMENT_MISSING` |
| 并发 | N/A | 只改 decode，不改 CAS |

设计阶段允许：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-048.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/host/tauri/bridge.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts
```

禁止：`permissions/default.toml`、`m2-model-call-source.ts` 分类表、`src/model/**` production（测试除外）、public/API、发网、push。

## 7. 验收

设计-ready：九章存在；`### CTR-ITEM-02-034` 五字段；`check-docs` 0；design review `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node --disable-warning=ExperimentalWarning node_modules/vitest/vitest.mjs run \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-03/model-network-dispatch-inspection.test.ts \
  packages/sdk/test/item-03/model-call-start-classification.test.ts \
  packages/sdk/test/item-03/model-call-production-start-gap.test.ts
```

DoD：

- [x] 缺席 `MODEL_NETWORK_NOT_FOUND` envelope 经 `createTauriBridge` 不被改写成 `HOST_RESPONSE_INVALID`
- [x] durable `inspectBinding` 对该 envelope throw `MODEL_NETWORK_NOT_FOUND`
- [x] 03-041 inspect-damage 仍 `dispatch_prepare`
- [x] 不改 default ACL / public / `start()` 分类表
- [x] `check-docs` 退出 0
- [x] 01-109 persist `model.start` 为 `kind=failed` `ATTACHMENT_MISSING` 或其它非 `dispatch_prepare` 的诚实 typed terminal（本页不把 M2 标 complete）

## 8. 失败与恢复

畸形 snapshot 仍 `HOST_RESPONSE_INVALID` → start recon。缺席 binding 解码失败不得再伪装成 Host protocol 损坏。实现失败只回滚 bridge 与两个测试文件。

## 9. 开工顺序

1. bridge 四条 model-network 方法改为传递原始 envelope。
2. focused：bridge + durable inspectBinding 缺席码。
3. 回归 03-041/042 inspect-damage。
4. RC tarball；01-109 persist+recover。
5. 不把 M2 标 complete。

现在的问题：通用 Host decoder 把缺席 binding 的领域码改写成 `HOST_RESPONSE_INVALID`，start 在 dispatch_prepare 对账。完成后无 catalog 的 WebView `model.start` 能走到 03-041 的 `ATTACHMENT_MISSING`。保留 inspect 损坏 recon。不改 default ACL，不发网。
