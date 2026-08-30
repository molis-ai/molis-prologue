# WO-ITEM-02-040 R-D Kernel Clock/Store type owner inversion

> Phase C 第一刀：Clock/Store 类型声明归 Kernel；Storage 消费 Kernel types/errors，不消费 Host contract/errors。fingerprint 仍由 Storage 实现，经独立 Kernel 文件给 feature core。无 shim。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-040` / `CTR-ITEM-02-027` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh A级review `Blocker/P1/P2 = 0/0/0` |
| 优先级 / Milestone | `P0` / `R-D platform type owner` |
| 直接前置 | `WO-ITEM-06-015` Admin `kernel/admin` 已删除 |
| 后继 | Host/feature SCC 继续收窄；不得解释为 R-E/M2 |
| 迁移分类 | `直接迁移 + owner 倒置`；vendor copy=`0` |
| 风险等级 | `A` |
| 完成等级 | `功能可用`：Kernel 不 import Host；Storage 不 import `host/errors` / `host/contract` |

## 1. 功能与目标

完成后：`ClockReading`/`ClockPort` 唯一 declaration 在 `kernel/clock.ts`；Atomic/Journal/Lease/Schema store types 与 atomic recovery carriers 唯一 declaration 在 `kernel/store.ts`。`host/contract.ts` 只消费并 type re-export 这些 Kernel types 以组装 `PrologueHost`。`storage/*` 只消费 Kernel identity/store/clock/runtime-error。`computeAtomicCommitFingerprint` 仍由 Storage 实现，经 `kernel/atomic-commit-fingerprint.ts` 给 feature core，避免 `kernel/store.ts` 与 Storage 形成 ESM cycle。

非目标：把 fingerprint 算法搬进 Kernel；拆 Host contract 对 Agent/Policy/Model Port 的 type-only 边；改 public export；M2。

## 2. 必要背景与系统边界

当前 `kernel/clock.ts` 与 `kernel/store.ts` 从 `host/contract` re-export 类型，Kernel→Host 反向；Storage 从 `host/errors` 与 `host/contract` 取 error/store Port，Storage→Host 反向。Admin 已离开 `kernel/admin`，可以倒置这些平台类型 owner。fingerprint 算法与 `prepareCommitCore` 同文件，本刀不搬实现。

## 3. 架构位置与调用链

```text
kernel/clock.ts  /  kernel/store.ts     # 唯一 type declaration
        ↑                    ↑
host/contract.ts          storage/*
        ↓
PrologueHost 组合
kernel/atomic-commit-fingerprint.ts → storage/atomic-store.ts
feature core → kernel store types + fingerprint 文件
```

## 4. 技术逻辑

- `kernel/clock.ts` 本地声明 `ClockReading`/`ClockPort`，保留 `validateClockReading`/`assertClockContinuity`。
- `kernel/store.ts` 本地声明 Atomic/Journal/Lease/Schema Port 与 atomic recovery carriers/symbol；不 import Host/Storage。
- `kernel/atomic-commit-fingerprint.ts` 只 re-export Storage `computeAtomicCommitFingerprint`。
- `host/contract.ts` 删除对应 local interface，type-only import 并 re-export。
- `host/recovery-inspection.ts` 对 atomic recovery types/symbol 改为 Kernel re-export。
- Storage 四文件改 Kernel specifier；fingerprint/ClockPort consumer 同步换向。无旧路径壳。

## 5. Contract

### CTR-ITEM-02-027

- **Surface：** Kernel 为 Clock/Store type owner；Host 为 compatibility re-export；fingerprint 仍 Storage owner、Kernel 可消费。
- **输入 / 输出：** 类型形状、错误码、commit fingerprint bytes 不变。
- **版本：** topology revision `1`。

## 6. 行为与边界

Clock validator、Atomic CAS/idempotency、journal/lease/schema、recovery inspection 语义逐字等价。Kernel `clock.ts`/`store.ts` 零 Host/Storage specifier。Storage 零 `host/contract`、`host/errors` specifier。

## 7. 验收

Allowlist：`packages/sdk/src/kernel/{clock,store,atomic-commit-fingerprint}.ts`、`host/contract.ts`、`host/recovery-inspection.ts`、`storage/**`、fingerprint/ClockPort consumer specifier、ITEM-02 tests/docs、GOAL/roadmap。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02 \
  packages/sdk/test/item-06 \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
```

两次绿。topology：`kernel/clock.ts` 与 `kernel/store.ts` 零 Host/Storage；`storage/` 零 `host/contract` 与 `host/errors`。

## 8. 失败与恢复

失败回滚本刀，不加 scanner exemption 或旧路径壳。

## 9. 开工顺序

1. 写清 Kernel type owner 与 fingerprint 分文件。
2. 倒置 declaration 并换向 Storage/consumer。
3. 跑 item-02/item-06 两次与 architecture。

本 WO 已于 2026-08-30 formal accepted。Clock/Store types 归 Kernel；Storage 经 Kernel 消费，不直连 Host contract/errors。fingerprint 在本刀仍由 Storage 实现、经独立 Kernel 文件转口，并由直接后继 `WO-ITEM-02-043` 合法迁为 Kernel 唯一实现。040→043 fresh A级整链review `Blocker/P1/P2=0/0/0`；7 个 focused files `74/74`、strict TypeScript 与 `ARCHITECTURE_VALID`。协调者广域回归除 write-owner 局部门超时外 `569/570`，该 gate 随后隔离运行 `12/12` 通过。该 owner 纠偏不解冻 M2。
