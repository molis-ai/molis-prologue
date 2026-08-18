# WO-ITEM-02-026 ExactRef 单一 owner + Host type-only 拓扑纠偏

> 本页是 ITEM-02 shared kernel type owner 的 **002-D 后续纠偏** 唯一开工入口。实现者只读本页、CTR-ITEM-02-001/002、已验收 [`WO-ITEM-02-002-D`](./WO-ITEM-02-002-D.md)。**不得把 02-011 / 03-012 / 05-007 / 05-008 / 12-005 整页标 ready。** 不得改 42/13。不得 live send。不得发明 `app-data@1`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-002` 切片 `02-026` / `CTR-ITEM-02-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | 去掉 Function 第二份 `ExactRef` 声明；CASE-02 Host oracle 收纳已验收 type-only Port import。**不覆盖** 002-D 整页语义、Host execute、12-005 |
| 已完成前置 | 002-D revision 1 `done`；Host 已合法 compose root/fence/receipt/sandbox/model-network |
| 直接后继 | 002-D revision 2 historical note 由本页 supersede。02-011 / 03-012 仍 blocked |
| 迁移分类 | `适配复用` 002-D owner 规则；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 当前 CASE-02 失败根因 | **closed**：`function/application/prepare-contract-freeze.ts` 与 `prepare-contract-freeze-context.ts` 各有一份 local `type ExactRef`，`assertSoleOwners` 报 `declaration-count` |
| `02` 002-D revision 2 原文闭集 | **closed by this page**：revision 2 只列 root+receipt 两 import。current `host/contract.ts` 另有 fence / sandbox / model-network，全是已验收 type-only composition。本页扩闭集，不迁 Port owner |
| `03` 03-012 / 12-005 / live send | **out of scope** |

**2026-08-19 盘点（本页范围外，不得借本页标 ready）：** 无其它主链路 `ready/ready`。`03-010/012`、`05-007/008`、`12-005`、`10-002` handoff、`04-011` leftover 均已否决再切零 touch / 微 WO。`27-008` 仍等 12-005 与未冻 `app-data@1` command 表。002-D revision 2 不能按原文落地。

## 1. 功能与目标

`ExactRef` / `OwnerScope` 仍只在 `kernel/identity.ts` 声明。ITEM-05 prepare-freeze 两文件改为 type-only 消费 kernel。Host compatibility 继续 type-only re-export 这两个名字，并允许且只允许已验收的五条 type-only Port import。

### 1.1 非目标

改 Port 声明 owner；改 freeze 行为；标 002-D / 03-012 / 05-007 ready；加第四未知 import；value-space ExactRef。

## 2. 必要背景

002-D CASE-02 现失败：`packages/sdk/src/kernel/identity.ts|ExactRef|declaration-count`。扫描整个 `packages/sdk/src` 时，Function 两文件的 local alias 被算成第二 owner。这不是 Host import 数单独能修的。

## 3. 架构位置

```text
kernel/identity.ts 唯一声明 ExactRef / OwnerScope
→ function/application prepare-freeze* type-only import
→ host/contract.ts type-only identity re-export + closed Port compose
```

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/function/application/prepare-contract-freeze.ts
packages/sdk/src/function/application/prepare-contract-freeze-context.ts
packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-002-D.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-026.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止改 `host/contract.ts` 产品、Port 源、roadmap 以外的 Item 页首、42/13。

### 4.2 Function

删除两文件 local `type ExactRef<...>`。改为：

```ts
import type { ExactRef } from "../../kernel/identity.js";
```

行为与 fixture 不变。不得复制字段表。

### 4.3 Host oracle

`assertHostCompatibility`：

1. 恰好一条 `../kernel/identity.js` type-only import；named bindings exact `AppIdentity, ExactRef, OwnerScope`；无 default/alias。
2. 其余 import 全部 type-only、无 default/alias/duplicate；specifier→bindings 恰好属于闭集：
   - `../agent/ports/authorized-root-port.js` → `AuthorizedRootPort`
   - `../agent/ports/dispatch-fence-port.js` → `DispatchFencePort`
   - `../policy/ports/policy-receipt-port.js` → `PolicyReceiptPort`
   - `../policy/ports/host-sandbox-port.js` → `HostSandboxPort`
   - `../model/ports/model-network-host-port.js` → `ModelNetworkHostPort`
3. 恰好一条 `../kernel/identity.js` type-only export；named `ExactRef, OwnerScope`。
4. 其它 export 必须 type-only，且不得再导出 `ExactRef` / `OwnerScope`。
5. 无 value import/export。无 local `ExactRef` / `OwnerScope` 声明。
6. 合成 `canonicalContract()` 仍只含 identity import/export，必须继续合法。未知第四 specifier fail closed。

## 5. Contract

### CTR-ITEM-02-019

**Surface：** `ExactRef` / `OwnerScope` 唯一 declaration 仍是 `kernel/identity.ts`。本页只纠偏消费者与 CASE-02 Host oracle。

**输入 / 输出：** N/A runtime。

**稳定错误：** oracle `declaration-count` / `type-import` / `type-export` / `host-local-declaration`。

**Mock / 消费方：** 既有 `FX-ITEM-02-012`。005 prepare-freeze focused 回归。

**版本：** `1`。再声明 `ExactRef` / 放宽任意 type-only import / 标 03-012 ready 为 breaking。

## 6. 行为与边界

N/A secret。无 HTTP。无 Date。

## 7. 验收

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-02/shared-kernel-type-owner.test.ts packages/sdk/test/item-05/prepare-contract-freeze.test.ts packages/sdk/test/item-05/prepare-contract-freeze-context.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/function/application/prepare-contract-freeze.ts packages/sdk/src/function/application/prepare-contract-freeze-context.ts packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] CASE-02 绿；Function 两文件无 local `type ExactRef`
- [x] 02-011 / 03-012 / 05-007 / 05-008 / 12-005 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。owner 3/3；freeze 8/8 + 5/5；allowlist tsc 0；`ARCHITECTURE_VALID`。CASE-02 ~13.7s（全树扫描×4）。02-011 / 03-012 / 05-007 / 05-008 / 12-005 整页仍 `incomplete/blocked` 或 `ready/blocked`。

## 8. 失败与恢复

需要改 Port owner、加未知 import、live send、标整页 ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。
2. 改 Function 两文件，再改 CASE-02 Host oracle。
3. 跑 §7。不得改 42/13。
