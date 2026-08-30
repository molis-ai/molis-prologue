# WO-ITEM-02-043 R-D Kernel 拥有 atomic commit fingerprint

> Phase C 第四刀：`computeAtomicCommitFingerprint` 实现归 Kernel。Storage 消费 Kernel 并保持 named re-export。Kernel 零 Storage specifier。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-043` / `CTR-ITEM-02-003` owner correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D fingerprint owner` |
| 直接前置 | `WO-ITEM-02-042` |
| 后继 | R-D 平台 SCC 复算；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移 + owner 倒置`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：`kernel/` 零 `storage/` specifier；fingerprint bytes 不变 |

## 1. 功能与目标

当前 `kernel/atomic-commit-fingerprint.ts` 从 Storage re-export，形成 Kernel→Storage 与目录级 `kernel↔storage` SCC。完成后 Kernel 拥有 fingerprint 实现与 identity preimage；Storage `createAtomicStoreKernel` 调用 Kernel hash；`atomic-store.ts` 仍 named re-export `computeAtomicCommitFingerprint` / `AtomicCommitFingerprintInput` 以保持 CTR-ITEM-02-003 导出闭集。feature core 继续从 `kernel/atomic-commit-fingerprint.js` 消费。

非目标：改 CAS/window/cursor 算法；改 public export；M2。

## 2. 必要背景与系统边界

fingerprint 必须 Kernel-importable（feature core 不能 import Storage）。实现与 `prepareCommitCore` 共用 identity。本刀把 hash/preimage/public compute 收进 Kernel，Storage prepare 只调用 Kernel hash，不复制 preimage。

## 3. 架构位置与调用链

```text
kernel/atomic-commit-fingerprint.ts  # 唯一 compute + identity hash
        ↑
storage/atomic-store.ts              # re-export + persist 调用 hash
feature cores                        # kernel/atomic-commit-fingerprint.js
```

## 4. 技术逻辑

Kernel 实现 `hashAtomicCommitIdentity` 与 `computeAtomicCommitFingerprint`。Storage 删除反向 re-export，改为从 Kernel 导入并 named re-export。prepare 路径的 `sha256Digest(commitFingerprintPreimage(...))` 改为 Kernel hash。无第二 preimage。

## 5. Contract

### CTR-ITEM-02-003

- **Surface：** compute 函数行为与 bytes 不变。Kernel 为 implementation owner；Storage 保留 named export。
- **输入 / 输出：** ordinary commit 与 recovery input 互斥 shape、错误码不变。
- **版本：** topology revision `1`。

## 6. 行为与边界

CAS/idempotency/recovery inspect 的 fingerprint 比较结果不变。`kernel/**` 不含 `/storage/`。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02 \
  packages/sdk/test/item-06 \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：`kernel/atomic-commit-fingerprint.ts` 无 Storage specifier；`kernel/` 无 `/storage/`。

## 8. 失败与恢复

失败回滚本刀，不加 scanner exemption。

## 9. 开工顺序

1. Kernel 实现 hash + compute。
2. Storage 改调用与 re-export。
3. 更新 source oracle，跑 item-02/06 两次。

本 WO 已于 2026-08-30 formal accepted。fingerprint 实现与 identity hash 归 Kernel；Storage 从 Kernel 直接 named re-export 同一 binding，无 wrapper 或第二 preimage。MRI 同时验证 source 语法与跨路径函数 identity；冻结 digest bytes 不变。040→043 fresh A级整链review `Blocker/P1/P2=0/0/0`；7 个 focused files `74/74`、strict TypeScript 与 `ARCHITECTURE_VALID`。协调者广域回归除 write-owner 局部门超时外 `569/570`，该 gate 随后隔离运行 `12/12` 通过。目录级 kernel↔storage SCC 已解除；不解冻 M2。
