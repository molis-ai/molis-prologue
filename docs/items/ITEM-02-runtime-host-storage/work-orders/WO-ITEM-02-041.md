# WO-ITEM-02-041 R-D Host 非 PrologueHost feature Port 转口拆除

> Phase C 第二刀：`host/contract.ts` 不再 type-import / re-export 未进入 `PrologueHost` 的 feature Port。PolicyReceipt 改从 owner port 文件取类型，不再经 Policy core barrel。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-041` / `CTR-ITEM-02-028` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D Host type-only detach` |
| 直接前置 | `WO-ITEM-02-040` |
| 后继 | `PrologueHost.authorizedRoot` / `policyReceipt` 字段是否迁出仍属后续刀；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：Host contract 零 FileWrite/Command/Grant/Fence/Sandbox/ModelNetwork specifier |

## 1. 功能与目标

当前 `host/contract.ts` 为了 compatibility 转口六个未出现在 `PrologueHost` 字段上的 feature Port（`FileWritePort`、`CommandPort`、`AuthorizationGrantPort`、`DispatchFencePort`、`HostSandboxPort`、`ModelNetworkHostPort`），并把 `PolicyReceiptPort` 从 `policy/core/index.js` barrel 拉进来。这让 Host 源图连上 Agent/Policy/Model 实现 barrel，维持平台多模块 SCC。

完成后：

- 上述六 Port 的 import 与 `export type` 从 `host/contract.ts` 删除。
- `PolicyReceiptPort` 只从 `policy/core/ports/policy-receipt-port.js` type-import，不经 Policy core index。
- `PrologueHost` 仍保留 `authorizedRoot` 与 `policyReceipt` 字段；形状与 runtime 行为不变。
- 真实消费者已从 owner module 取类型；本刀不保留 Host 转口壳。

非目标：把 `authorizedRoot` / `policyReceipt` 移出 `PrologueHost`；搬 fingerprint 算法；改 public export；M2。

## 2. 必要背景与系统边界

`WO-ITEM-02-033` 把这六条 type-only 边收进 shared-kernel / FaultHost oracle，因为当时它们已存在。R-D 要求消除平台 SCC；这些边不是 `PrologueHost` 字段，Tauri adapter 已直连 owner Port。`02-040` 已倒置 Clock/Store。现在可以拆除未使用转口，而不改 Host 执行语义。

## 3. 架构位置与调用链

```text
PrologueHost
  authorizedRoot → agent/core/ports/authorized-root-port.ts
  policyReceipt  → policy/core/ports/policy-receipt-port.ts
  clock/store    → kernel

Host Tauri adapters / Tool builtins / tests
  → owner module Port（已是现行路径）
```

禁止 `host/contract` → `agent/core/ports/{file,command,authorization-grant,dispatch-fence}`、`policy/core/index`、`model/core/index`。

## 4. 技术逻辑

从 `host/contract.ts` 删除六条 type-only import 与 `export type`。将 PolicyReceipt import specifier 改为 owner port 文件。同步 `HOST_PORT_IMPORTS` 与断言 `CONTRACT_SOURCE` 含 Port 名的 focused tests。不加 Host re-export 壳。

## 5. Contract

### CTR-ITEM-02-028

- **Surface：** `PrologueHost` 字段表不变。Host contract 不再投影未入字段的 feature Port。
- **输入 / 输出：** handshake/clock/store/secure-content/schema/authorizedRoot/policyReceipt 行为不变。
- **版本：** topology revision `1`。

## 6. 行为与边界

Host Tauri Port factory、Policy receipt、Authorized root、FaultHost 观察语义不变。`host/contract.ts` 源码不含六个转口 Port 名。PolicyReceipt 不经 `policy/core/index.js`。

## 7. 验收

Allowlist：`packages/sdk/src/host/contract.ts`、ITEM-02 shared-kernel/FaultHost/topology tests、ITEM-13 file-write/command focused oracle、ITEM-02/12/03 若 pin CONTRACT_SOURCE Port 名、GOAL/roadmap、ITEM-02 README。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02 \
  packages/sdk/test/item-13/p0/file-write.test.ts \
  packages/sdk/test/item-13/p0/execute-program-host.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：`host/contract.ts` 零上述六 Port specifier，PolicyReceipt 不从 `policy/core/index` 导入。

## 8. 失败与恢复

失败回滚本刀，不加 scanner exemption 或 Host 转口壳。

## 9. 开工顺序

1. 冻结未入 `PrologueHost` 的六条转口与 PolicyReceipt barrel 边。
2. 删除转口、换向 PolicyReceipt port 文件、更新 oracle。
3. 跑 item-02 与相关 focused 两次，以及 architecture。

本 WO 已于 2026-08-30 formal accepted。`host/contract.ts` 不再转口 FileWrite/Command/Grant/Fence/Sandbox/ModelNetwork；PolicyReceipt 从 owner port 文件 type-import。041 的临时 `PrologueHost` 字段保留要求由直接后继 042 合法覆盖，Memory/Tauri/Fault 运行时能力未丢失。040→043 fresh A级整链review `Blocker/P1/P2=0/0/0`；7 个 focused files `74/74`、strict TypeScript 与 `ARCHITECTURE_VALID`。不解冻 M2。
