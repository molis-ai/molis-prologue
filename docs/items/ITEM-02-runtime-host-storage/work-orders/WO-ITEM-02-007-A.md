# WO-ITEM-02-007-A Runtime lifecycle 归位 Composition Core

> 本 WO 只纠正 accepted Runtime lifecycle controller 的物理 owner 与依赖方向。它不改变公开 API、Runtime 行为、状态机、错误、Host/Storage authority、package export 或 API Report。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-007-A` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2→M3 core consolidation` |
| 直接前置 | `WO-ITEM-02-007` revision 5 `done / accepted`；architecture §3.1 module/platform core boundary |
| 后继 | Composition/core 收口；后续 Kernel/Host/Storage 与业务 module core 逐片整理 |
| 迁移分类 | `适配复用`：移动当前 Prologue accepted 实现并调整相对 import；vendor-in=`0` |
| 风险等级 | `A`：触及唯一 Composition root 的 source owner；要求 fresh scoped review |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.36`、contract `1.0.0-rc.40`、behavior `1.0.0-rc.35` |
| 完成等级 | `功能可用`：行为不变的内部 core 分包纠偏，不宣称 public consumer 或完整 SDK 分包已闭合 |

## 1. 功能与目标

把 `createRuntimeLifecycleController` 从共享 `kernel` 移到 `composition/core`。完成后，Runtime 的装配、启动、adapter ownership、operation gate、shutdown 与 partial receipt 仍保持 accepted 行为，但它们的核心 controller 与唯一 composition root 位于同一平台 core 边界；Kernel 不再反向依赖 Composition。

这是代码整理的第一份垂直切片：它先消除一条有真实拓扑影响的错误 owner，而不是批量创建空 `core` 目录或进行无行为证据的大搬家。

### 非目标

- 不修改 lifecycle 算法、14-key factory dependency、adapter 顺序、timeout/cancel、late cleanup、operation ref、shutdown receipt 或错误映射。
- 不移动 `kernel/lifecycle-scheduler.ts`、Runtime Contract、Session、Host、Storage 或其他 module 文件。
- 不新增 barrel、空目录、npm package、public export、compat alias 或旧路径转发层。
- 不顺带修复剩余九域 SCC；它们进入后续独立 WO。

## 2. 必要背景与系统边界

TypeScript 静态依赖审计显示 current 10 域 SCC 为：

```text
kernel → composition → session → storage → host
→ model → testing → tool → agent → policy → kernel
```

其中全部 `kernel → composition` direct imports 都来自 `kernel/lifecycle.ts`。该文件消费 Runtime Contract、capability truth 与 composition preset，并只由 `composition/create-runtime.ts` 组装；它是 Runtime composition controller，不是共享 Kernel primitive。删除这一反向 owner 后，Composition 成为只有面向下游装配依赖的 root，10 域 SCC 确定缩小为不含 Composition 的 9 域 SCC。

## 3. 架构位置与调用链

```text
App adapter / public createRuntime
→ composition/create-runtime.ts
→ composition/core/runtime-lifecycle.ts
   → Runtime contract + capability truth
   → Host/Clock/Scheduler/OperationRef authorities
   → attach / publish ready / shutdown receipt
```

`composition/core` 拥有 Runtime assembly 的最小生产 controller；`kernel` 只保留稳定共享 identity、error、clock 与 scheduler primitives。本 WO 不改变任何 authority，只纠正 controller 的物理归属。

## 4. 技术逻辑与允许范围

### 4.1 Production

1. 将 `packages/sdk/src/kernel/lifecycle.ts` 原样迁到 `packages/sdk/src/composition/core/runtime-lifecycle.ts`。
2. 只调整因目录变化而必须改变的相对 imports；export 闭集仍只有 `createRuntimeLifecycleController`。
3. 将 `packages/sdk/src/composition/create-runtime.ts` 的 controller import 改到 `./core/runtime-lifecycle.js`。
4. 不保留 `kernel/lifecycle.ts` compatibility shim，避免继续形成反向依赖和第二 source owner。

### 4.2 Test 与文档

- `runtime-lifecycle.test.ts` 改为导入并读取新路径；现有全部行为 case 原样运行。
- Item plan/contract 将 current owner 指向 `composition/core/runtime-lifecycle.ts`；历史 WO-007 保持原始交付记录，本页明确 supersede current source path。

### 4.3 Exact allowlist

```text
packages/sdk/src/kernel/lifecycle.ts                         # delete
packages/sdk/src/composition/core/runtime-lifecycle.ts       # create by move
packages/sdk/src/composition/create-runtime.ts
packages/sdk/test/item-02/runtime-lifecycle.test.ts
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-007-A.md
docs/items/ITEM-01-repository-governance/roadmap.md           # accepted 后只同步状态
```

禁止修改 runtime fixture、scheduler、public entrypoint、API Report、package manifest、architecture scanner、其他 Item source 或 ox 审计目录。

## 5. Contract

继续消费 accepted `CTR-ITEM-02-001/006/007/009`，不新增 public/Port/wire Contract。以下只冻结本纠偏对 `CTR-ITEM-02-001` current source owner 的投影。

### CTR-ITEM-02-001

**Surface：** source-internal `createRuntimeLifecycleController`；唯一 owner 改为 `composition/core/runtime-lifecycle.ts`。

**输入 / 输出：** 与 WO-007 revision 5 exact 相同；六键 controller input、Runtime/receipt output 和 14-key factory injection 均不变。

**稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_FAILED`、`SHUTDOWN_TIMEOUT`、`SHUTDOWN_INCOMPLETE` 及 retry/recovery policy 不变。

**Mock / 消费方：** 唯一生产消费者仍为 `composition/create-runtime.ts`；focused harness 继续使用 synthetic authorities，但不构成真实 Host 安全证据。

**版本：** public 与 wire version 均不变；旧 internal deep import 不提供兼容承诺。

## 6. 行为与边界

本 WO 不改变 startup/shutdown total-budget、AbortSignal、late settle、adapter cleanup ownership、operation gate 或 immutable snapshot 行为。Host、Storage 与 Session authority 仍在原 owner；Composition 只编排，不直接实现 I/O。secret、network、file、command、persistent schema 与真实 crash recovery均 `N/A`：该切片不读取或修改这些内容。

并发语义由现有 lifecycle tests 继续覆盖；文件移动本身不新增 writer、queue 或 retry。回滚方式是恢复旧 source path 与 import；不得增加双路径 shim。

## 7. 验收

从仓库根目录运行，expected exit `0`：

```bash
./node_modules/.bin/vitest run --no-cache \
  packages/sdk/test/item-02/runtime-lifecycle.test.ts \
  packages/sdk/test/item-02/runtime-source-contract.test.ts \
  packages/sdk/test/governance/architecture.test.ts \
  --maxWorkers=1 --fileParallelism=false

./node_modules/.bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals \
  packages/sdk/src/composition/runtime-contract.ts \
  packages/sdk/src/composition/core/runtime-lifecycle.ts \
  packages/sdk/src/composition/create-runtime.ts \
  packages/sdk/test/item-02/runtime-lifecycle.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
node scripts/generate-api-report.mjs --verify-baseline
git diff --check
```

定点依赖门：

```bash
! rg -n 'from "\.\./composition/' packages/sdk/src/kernel --glob '*.ts'
! rg -n 'kernel/lifecycle\.(ts|js)' \
  packages/sdk/src \
  packages/sdk/test/item-02/runtime-lifecycle.test.ts
```

历史 WO 与 current Item 文档可为 supersede 说明保留旧路径字面；它们不得再被 production source 或 focused test import。

### Definition of Done

- [x] controller 只有 `composition/core/runtime-lifecycle.ts` 一个 source owner，export 闭集不变。
- [x] Kernel→Composition direct import 为 0；Composition 不再位于原 10 域 SCC。
- [x] existing lifecycle、source-contract 与 governance behavior tests 全绿。
- [x] public exports、API Report、package files、wire、fixture和其他 module source diff为0。
- [x] docs/typecheck/architecture/diff gates通过；fresh scoped review Blocker/P1为0。

**最终验收：`ACCEPT`。** Vitest 3 files `51/51`、scoped strict TypeScript、`ARCHITECTURE_VALID`、`DOCS_VALID`、API baseline candidate/baseline digest exact match、定点依赖门与 `git diff --check` 均通过。fresh scoped review Blocker/P1=`0/0`。独立 AST 依赖重算确认 Composition incoming domain edge=`0`、Kernel→Composition=`0`，最大 SCC 从 10 域缩为 `agent/host/kernel/model/policy/session/storage/testing/tool` 九域；未新增 production→testing 或 core→extension/adapter/public/testing 反向边。

后续非阻塞整理：`composition/core/runtime-lifecycle.ts` 仍消费现有 `session/domain/operation-ref.ts` type authority。待 Session core 切片把它收为 owner 冻结的 internal core interface；本 WO 不复制 validator 或提前移动 Session source。

## 8. 失败与恢复

若移动需要改 controller type、状态机、错误、Host/Storage/Session owner、public export或测试 fixture，立即停止并回到 Contract review。若 focused test 暴露旧路径之外的行为依赖，先报告 precise blocker，不建立 compatibility shim。若两次定点修复仍不能同时通过行为与依赖门，回滚本 WO scoped source move并保留诊断证据。

## 9. 开工顺序

1. 先以 `ready/ready` 文档冻结 owner、allowlist 与行为不变边界，并运行 `check-docs`。
2. 单次移动 controller、更新 imports 与 focused test 路径。
3. 跑 §7 全部门；交 fresh scoped reviewer，只处理 Blocker/P1。
4. accepted 后由主 Session 将本页/README/roadmap同步为完成状态并创建聚焦 checkpoint；不自动 push。
