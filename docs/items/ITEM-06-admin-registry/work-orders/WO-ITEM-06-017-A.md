# WO-ITEM-06-017-A Admin core index type export correction

> 补齐外国 production 已经通过 `admin/core/index.js` 消费、但 index 漏掉的两个既有 type export。只修 module boundary，不改 Admin 行为或 package public surface。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-017-A` / `CTR-ITEM-06-021` correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2-A2 direct strict prerequisite` |
| 直接前置 | `WO-ITEM-06-017` 已完成外国 production 的 Admin deep-import 收口 |
| 直接消费者 | ITEM-27 `admin-registration.ts`、`collection-registry-service.ts`；`WO-ITEM-27-013` strict gate |
| 迁移分类 | `直接迁移`：补齐既有 declaration 的 named type re-export；vendor copy=`0` |
| 风险等级 | `A`：跨模块 core boundary；fresh scoped review 的 Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：外国 adapter 经唯一 Admin core index strict typecheck |

## 1. 功能与目标

`WO-ITEM-06-016/017` 已冻结 `admin/core/index.ts` 是外国 production 消费 Admin Application/Domain declaration 的唯一 module-local specifier。current AppData adapters 已按该 Contract 导入 `AdminMutationService` 与 `AttachmentInput`，但 index 只导出了对应 factory、receipt 与 registry type，没有导出这两个已经由 Admin Application 拥有的 type。结果是 strict TypeScript 在 AppData source 之外失败，并进一步把 callback 推断退化为 implicit `any`。

本修正只让 index named type-export：

- `AdminMutationService` from `./application/mutation-service.js`；
- `AttachmentInput` from `./application/attachment-registry.js`。

非目标：修改 mutation/attachment 实现、callback 形状、CAS/lease/receipt、AppData adapter、package export、API Report、Host、M2 runtime 或任何 public surface。不得恢复外国 deep import，也不得增加 shim/barrel 层级。

## 2. 必要背景与系统边界

输入是 Admin owner 已存在的两个 TypeScript interface declaration；输出是 `admin/core/index.ts` 的 named `export type`。该输出只在 SDK source-internal module boundary 可见，不进入 `@prologue/sdk` 或任何公开子路径。

## 3. 架构位置与调用链

依赖方向保持：

```text
foreign adapter --type--> admin/core/index.ts --type--> admin/core/application/*
```

## 4. 技术逻辑

只在 index 现有两个 `export type` block 中分别追加 declaration 名；不增加 value export、wrapper、alias 或 consumer fallback。

## 5. Contract

### CTR-ITEM-06-021

**Surface：** `admin/core/index.ts` named type-export `AdminMutationService` 与 `AttachmentInput`；不是 package public。

**输入 / 输出：** 输入为原 declaration，输出为 erased named type export；字段和 generic 不变。

**稳定错误：** `N/A`；无运行时调用或错误映射。

**Mock / 消费方：** ITEM-27 `admin-registration.ts`、`collection-registry-service.ts`；ITEM-06 owner tests 可继续同模块深路径。

**版本：** `CTR-ITEM-06-021` topology correction 1；删除任一 named type export 会重新破坏外国 production strict gate。

## 6. 行为与边界

运行时 import、状态、错误、effect、receipt、并发、重启与持久化全部 `N/A`：本切片只增加 erased type export，不生成 JavaScript value edge。

### 允许修改与禁止范围

允许修改：

```text
packages/sdk/src/admin/core/index.ts
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-017-A.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改 Admin Application 实现、外国 adapter、package exports、API baseline、fixture、Host/Rust、ITEM-27 产品实现或 scanner exemption。

## 7. 验收

```bash
node node_modules/typescript/bin/tsc \
  --noEmit --pretty false --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --noEmitOnError \
  --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node \
  packages/sdk/src/admin/core/index.ts \
  packages/sdk/src/app-data/adapters/admin-registration.ts \
  packages/sdk/src/app-data/adapters/collection-registry-service.ts
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06 \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/admin/core/index.ts docs/items/ITEM-06-admin-registry/README.md docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-017-A.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

- strict TypeScript 的三条 AppData foreign diagnostic 清零；
- 两个 type 可从 Admin core index 导入，且没有新增 runtime export；
- 外国 production 的 `admin/core/application/` 与 `admin/core/domain/` deep import 仍为 0；
- API baseline 不变；architecture、docs、diff 通过；
- fresh scoped A 级 review Blocker/P1=`0/0` 后才能标 `done/accepted`。

## 8. 失败与恢复

任一门失败时保持本 WO 未接受并回退两个 named type export；不得让 AppData 改回 Application deep import，也不得新增 shim。

## 9. 开工顺序

先冻结本页，再补两个 type export；定向与聚合门通过后做 fresh A 级复审，最后由协调者同步状态并创建精确 checkpoint。

## 10. 验收结果

2026-08-28 已 `ready/done/accepted`。实现只增加 `AdminMutationService` 与 `AttachmentInput` 两个 erased named type export；fresh scoped A 级 review 为 `ACCEPT 0/0/0`。在 `HEAD ca6452bd + 本 WO 精确改动` 的隔离 checkout 中，strict TypeScript、ITEM-06 + topology `16 files / 283 tests`、`ARCHITECTURE_VALID`、API baseline 与 docs 均通过，production SCC、foreign deep import 与 public/API diff 均为 0。当前共享工作树中的 Model revision 27 SCC 属于另一份未接受候选，不计入本 WO checkpoint。
