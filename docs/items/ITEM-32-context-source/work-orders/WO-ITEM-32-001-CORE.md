# WO-ITEM-32-001-CORE ContextSource module-local core 归位

> 本 WO 只整理已 accepted 的六个 ContextSource 纯 Domain 切片：建立真实 module-local core、更新全部真实消费者并删除 flat `domain`。它不激活 ContextSource、不补写 blocked ingestion/index/search 功能，也不改变任何 validator 的输入、输出、错误或 fixture。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-32` / `ACT-ITEM-32-001-CORE` / `CTR-ITEM-32-015` / `BEH-ITEM-32-011` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh correction review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0 architecture cleanup` / `pre-M2 module consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-32-001-A`～`001-F` 均 `done/accepted` |
| 迁移分类 | `直接迁移`：只改变内部路径与 core surface；vendor-in=`0` |
| 风险 / 完成等级 | `C` / `internal_implemented`；Runtime/public/composition 继续 unavailable |

**最终验收：`ACCEPT`。** 六个行为 suite 45/45；strict tsc、architecture gate、API baseline、docs 与 `git diff --check` 全部通过。六个 owner 与迁移前 byte-identical，fixture、package public、Runtime、composition 与历史 accepted WO diff=`0`。Fresh correction review在roadmap状态同步后Blocker/P1/P2=`0/0/0`；clean installed-package smoke按本WO为`N/A`，capability继续unavailable。

## 1. 功能与目标

把六个已验收的 ContextSource 纯 Domain owner 从 flat `domain` 原子归入 module-local core，在不改变行为的前提下形成可继续组装的内部边界。

## 2. 必要背景与系统边界

当前 `packages/sdk/src/context-source/domain` 恰好六个生产文件，分别拥有 provider kind、max depth、max files、redirect limit、search limit 与 index-manifest state 的纯校验行为；外部真实消费者只来自 `packages/sdk/test/item-32/p0`，没有 package public、composition、Host、Storage、Admin、adapter 或跨模块生产消费者。非目标是实现 blocked ingestion/index/search、激活 Runtime/public 或改变产品 Contract。

## 3. 架构位置与调用链

目标结构只有真实需要的内容：

```text
packages/sdk/src/context-source/core/domain/*.ts
packages/sdk/src/context-source/core/index.ts
```

六个 owner 原子迁入 `core/domain`，`core/index.ts` 以 named export 投影这六个已冻结 surface。调用关系保持 `module-owned test → core/domain pure validator`；未来生产 consumer 只能从 core stable surface 或后继 public facade 接入。删除旧 flat `domain`，不建立旧路径 shim，不创建空 application/ports/adapters/extensions/public/testing。

非目标：改变函数名、literal、错误码、冻结/拷贝语义、fixture bytes、requirement、package export、Runtime module registry；实现 blocked `WO-ITEM-32-001/002...010`；把没有生产装配的模块宣称为 composed/public。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/context-source/**
packages/sdk/test/item-32/**                    # 只改 import path
docs/items/ITEM-32-context-source/{README,plan,contract,behavior}.md
docs/items/ITEM-32-context-source/work-orders/WO-ITEM-32-001-CORE.md
docs/items/ITEM-01-repository-governance/roadmap.md  # accepted 后由主 Session 更新
```

历史 accepted WO 与 fixture 只读。所有 source/test consumer 必须在同一切片改到 current path；不得保留 re-export、duplicate validator、第二 owner或修改测试 input/expected/case count。core 只依赖 Kernel 或 same-module core Domain；当前六文件实际无跨模块运行依赖。实现顺序为移动 source、建立精选 index、改写 test consumer、跑门、最后同步 current docs。

## 5. Contract

沿用 `WO-ITEM-32-001-A`～`001-F` 冻结的六个 exact Contract。移动前后每个函数的参数、返回对象、错误、literal、deep-freeze 与 canonical invalid 行为逐字等价。`core/index.ts` 是 source-internal stable core surface，不是 npm public export；不得通过它激活 capability truth。版本、fixture schema与 public API 不变。

### CTR-ITEM-32-015

- **Surface：** `packages/sdk/src/context-source/core/index.ts`与六个`core/domain` owner；source-internal，不是package public。
- **输入 / 输出：** 沿用`CTR-ITEM-32-009`～`014`，只改变物理owner path。
- **稳定错误：** 继续为`SOURCE_INPUT_DENIED`，不得新增错误或映射。
- **Mock / 消费方：** 现有ITEM-32 focused tests；production composition为0且capability仍unavailable。
- **版本：** core boundary `1`；public/fixture/domain contract version不变。

## 6. 行为与边界

正常、非法与边界输入继续由原六个行为 fixture 验证；不得减少 case、改变 expected 或按 caseId 分派。无 adapter/extension/Host/Storage 边，因此 core 出边只允许 same-module Domain/Kernel；module capability 继续 unavailable。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-32/p0
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024 --types node,vitest packages/sdk/src/context-source/core/index.ts packages/sdk/test/item-32/p0/*.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Definition of Done：六个行为 suite 全绿；strict/architecture/API/docs/diff 通过；`context-source/domain`、旧 source import、重复 validator、core 反向依赖均为0；新 core 有六个真实生产实现；package/Runtime/public diff=0；Blocker/P1=0。clean installed-package smoke 对本模块为 `N/A`，因为它仍未公开/装配；仓库级整理 Gate 统一证明 unavailable 未被误激活。

## 8. 失败与恢复

恢复、并发、I/O、Host 与持久化均 `N/A`：本切片全部为同步纯函数且不写状态。失败回滚必须恢复完整旧目录或完整新目录，不能留下双路径；若行为/API/fixture变化立即停止并回到 Contract review。

## 9. 开工顺序

先冻结六 source、六 test consumer 与零 production consumer基线；再原子搬迁、更新 import、验证全部门。只有 scoped review 的 Blocker/P1 清零后，主 Session 才同步 done/roadmap并精确 checkpoint。
