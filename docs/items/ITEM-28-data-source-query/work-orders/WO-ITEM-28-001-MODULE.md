# WO-ITEM-28-001-MODULE DataSource module-local core 归位

> 本 WO 只整理已 accepted 的四个 DataSource 纯 Domain 切片，建立 module-local core 并移除 flat `domain`。它不实现 driver/query/credential/Tool adapter，不激活 `@prologue/sdk/data-source`，不改变现有 closed decode 或错误语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-28` / `ACT-ITEM-28-001-MODULE` / `CTR-ITEM-28-017` / `BEH-ITEM-28-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0 architecture cleanup` / `pre-M2 module consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-28-001-A/B/CORE/POLICY` 均 `done/accepted` |
| 迁移分类 | `直接迁移`：只改变内部路径与 core surface；vendor-in=`0` |
| 风险 / 完成等级 | `C` / `internal_implemented`；Runtime/public/composition 继续 unavailable |

**最终验收：`ACCEPT`。** 四个 focused suite `41/41`；strict tsc、architecture、API baseline、docs与diff全部通过。四个owner除目录加深所需的两条Kernel相对import外与迁移前等价，fixture、package public、Runtime与composition diff=`0`；fresh review确认旧flat路径、shim、重复owner与core反向依赖为0，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

把四个已验收的 DataSource 纯 Domain owner 从 flat `domain` 原子归入 module-local core，并保持 definition policy 对唯一 definition core decoder 的调用关系。

## 2. 必要背景与系统边界

当前 `packages/sdk/src/data-source/domain` 恰好四个生产文件：source state、statement kind、definition core 与 definition policy。生产侧没有 foreign consumer、adapter、Host、Storage 或 composition；真实调用只来自 `packages/sdk/test/item-28/p0`。非目标是实现 blocked driver/query/credential/Tool adapter、激活 Runtime/public 或改变现有 decoder。

## 3. 架构位置与调用链

目标结构：

```text
packages/sdk/src/data-source/core/domain/*.ts
packages/sdk/src/data-source/core/index.ts
```

四文件原子迁入 `core/domain`，`core/index.ts` 以 named export 投影四个已冻结 surface。调用关系保持 `test → definition-policy → definition-core → Kernel ExactRef`；删除旧 flat `domain`，不建 application/ports/adapters/extensions/public/testing 空壳或旧路径 shim。

非目标：改变 closed key set、ExactRef kind、`unknown` 合法语义、错误码/返回对象、fixture、package export、Runtime registry；实现 blocked 001整页/002～010；把 internal core 宣称为 composed/public。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/data-source/**
packages/sdk/test/item-28/**                    # 只改 import path
docs/items/ITEM-28-data-source-query/{README,plan,contract,behavior}.md
docs/items/ITEM-28-data-source-query/work-orders/WO-ITEM-28-001-MODULE.md
docs/items/ITEM-01-repository-governance/roadmap.md  # accepted 后由主 Session 更新
```

历史 accepted WO 与 fixture 只读。全部 test consumer 在同刀换向；不得新增 validator、写 owner、adapter、public export或测试分派。core Domain只依赖Kernel core与same-module Domain；不得 import Admin、Host、Storage、composition、public/testing。实现顺序为移动 source、建立精选 index、改写 consumer、跑门、最后同步 current docs。

## 5. Contract

沿用四份前置 WO 的 exact Contract。移动前后输入、返回、fresh invalid verdict、literal、closed-object、ExactRef kind与冻结语义一致。`core/index.ts` 仅为 source-internal稳定边界；不存在 package entrypoint binding，仍保持 capability unavailable。版本、fixture schema、package export与public API不变。

### CTR-ITEM-28-017

- **Surface：** `packages/sdk/src/data-source/core/index.ts`与四个`core/domain` owner；source-internal，不是package public。
- **输入 / 输出：** 沿用`CTR-ITEM-28-013`～`016`，只改变物理owner path。
- **稳定错误：** 继续为`DATA_SOURCE_INVALID`或`DATA_QUERY_INVALID`，不得新增错误或映射。
- **Mock / 消费方：** 现有ITEM-28 focused tests；production composition为0且capability仍unavailable。
- **版本：** core boundary `1`；public/fixture/domain contract version不变。

## 6. 行为与边界

正常、非法与边界输入继续由原四组 fixture/suite验证；policy validator必须继续抽取恰好三键调用core validator，不能复制或绕过。无I/O或可变状态；core反向依赖、Admin依赖与跨模块Application deep import必须为0。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-28/p0
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024 --types node,vitest packages/sdk/src/data-source/core/index.ts packages/sdk/test/item-28/p0/*.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

Definition of Done：ITEM-28现有四个 focused suite全绿；strict/architecture/API/docs/diff通过；`data-source/domain`、旧import、重复definition decoder与core反向依赖为0；新core含真实生产代码；package/Runtime/public diff=0；Blocker/P1=0。clean install本模块为`N/A`，最终仓库整理Gate统一验证未激活的published subpath仍稳定 unavailable。

## 8. 失败与恢复

恢复、并发、I/O、Host与持久化 `N/A`：四个实现均为同步纯函数。失败时必须整体恢复旧路径或完成新路径，禁止双 owner和兼容壳；若行为/API/fixture变化立即停止并回到 Contract review。

## 9. 开工顺序

先冻结四 source、现有 test consumer 与零 production consumer基线；再原子搬迁、更新 import、验证全部门。只有 scoped review 的 Blocker/P1 清零后，主 Session 才同步 done/roadmap并精确 checkpoint。
