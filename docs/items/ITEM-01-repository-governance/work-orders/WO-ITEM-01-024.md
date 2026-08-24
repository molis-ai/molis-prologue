# WO-ITEM-01-024 Module Core 路径架构门

> 本 WO 让现有 architecture scanner 正确识别 `src/<module>/core/{domain,application,ports}`。它是后续逐模块重组的前置，不移动任何业务模块，不改变 SDK public API、运行时行为或 package exports。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-024` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M2→M3 core consolidation` |
| 直接前置 | `WO-ITEM-01-003`、`WO-ITEM-01-017`、`WO-ITEM-02-007-A` 均 `done / accepted`；architecture §3.1 |
| 后继 | `WO-ITEM-12-010` Policy module core 归位；随后按主链迁移 Model / Session / Function / Agent / Tool |
| 迁移分类 | `适配复用`：扩展现有 TypeScript AST scanner 的路径分类；vendor-in=`0` |
| 风险等级 | `A`：治理门若漏扫会让错误依赖静默通过；要求 focused mutation 与 production scan |
| 完成等级 | `功能可用`：legacy与module-core source均有明确出边规则；不宣称任何业务模块已经完成重组 |

## 1. 功能与目标

现有 scanner 只把 `src/<module>/domain`、`application`、`ports`、`public` 识别为受治理层。新架构要求已进入正向实现范围的模块逐步迁到 `src/<module>/core/{domain,application,ports}`；如果直接搬迁，scanner 会把新路径分类为 `other`，原 Domain/Application 约束反而失效。

本切片补齐这一治理缺口：legacy flat path 与新 module-core path 在迁移期映射到同一个逻辑 module/layer；legacy 继续执行原矩阵，module core 额外执行 architecture §3.1 的 `core → public` 禁令。这样后续可以逐模块迁移，不需要一次搬完 967 个 source 文件，也不会通过移动目录逃逸架构门。

非目标：不自动移动或修复source；不新增物理npm package；不冻结全部模块的迁移顺序；不引入迁移manifest、allowlist或第二registry；不新增rule ID、finding code或report schema，不改变public specifier或package capability truth。`FX-ITEM-01-002`仍为schema 2和五条ordered rule，但Application rule的current path profile与fixture/rule-set digest随本修订重锚。

## 2. 必要背景与系统边界

现有scanner的路径模型仍停留在新规范确认前。它对legacy flat path有完整快照、AST与mutation防护，但nested module core会落入`other`。本WO只修复治理门与当前architecture §3.1的时间差：保留legacy矩阵，同时给core Application、core Ports与core index补齐更严格的core出边约束。

## 3. 架构位置与调用链

调用链保持：

```text
repository source snapshot
→ TypeScript AST dependency extraction
→ path classifier
→ existing five-rule evaluator
→ canonical ArchitectureReport/1
```

唯一行为变化位于 path classifier：

```text
src/model/domain/x.ts       → module=model, layer=domain
src/model/core/domain/x.ts  → module=model, layer=domain
```

`kernel/**` 继续是 Kernel；`composition/core/**`、`host/**`、`storage/**` 等平台包不因本 WO 自动冒充 feature Domain/Application。后续平台 core 需要独立 Contract，不在本页猜测。

## 4. 技术逻辑

1. `classifyPath` 先验证 SDK production source，再识别 Kernel。
2. 对普通module，真实source path只接受第六段`domain|application|ports`目录或exact `core/index.ts`；前三者映射到对应logical layer，`core/index.ts`使用core Application闭合矩阵。AST dependency target另接受NodeNext对应的`core/index.js`，只用于映射真实`index.ts`的logical surface，不能成为磁盘source。
3. legacy flat `domain|application|ports|public` 保持当前分类，支持按模块 JIT 迁移。
4. `public` 仍位于 module root；`core/public|adapters|testing`、unknown child 与 direct `core/domain.ts` 都以现有 `ARCHITECTURE_PATH_INVALID/source` fail closed。Composition/Host/Storage/Testing/Observability 等平台 core 不套用 feature module layout，由各自平台 Contract治理。
5. nested core Domain沿用现有Domain矩阵；nested core Application与`core/index.ts`只允许Kernel及same-module Domain/Application/Ports，不允许same-module或foreign Public；nested core Ports只允许Kernel、same-module Domain与same-module Ports。legacy Application保持当前Public seam兼容，legacy Ports不在本刀静默升级。
6. 五条rule ID保持不变；`APPLICATION_DEPENDENCY_DIRECTION`的current profile同时约束legacy/core Application与core Ports，fixture与rule-set digest按revision 3重锚。type-only import不豁免。
7. 测试必须同时证明allowed same-module/Kernel edge和denied adapter、extension、Host、Public、Testing、Composition、foreign core与bare edge，避免只验证“路径能被扫描”。

### 4.1 允许范围与禁止范围

允许修改：

```text
scripts/check-architecture.mjs
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/fixtures/item-01/illegal-imports.v2.json
docs/items/ITEM-01-repository-governance/{README,plan,contract,behavior}.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-024.md
docs/items/ITEM-01-repository-governance/roadmap.md   # accepted 后同步
```

禁止修改package manifest、API report、业务module source/test、public entrypoint、build/release script、lockfile与历史accepted WO。不得为通过测试把nested core归类成`other`，也不得放宽existing legacy rule；fixture只允许重锚existing Application rule row，禁止新增第六条rule或改变其余四行。

## 5. Contract

继续使用 `CTR-ITEM-01-013`、`BEH-ITEM-01-020`、`ArchitectureReport/1` 与 `FX-ITEM-01-002`。新增的只是 source-internal path-classification profile：

### CTR-ITEM-01-013

- **Surface：** source-internal `checkArchitecture` / CLI；`classifyPath` 仍不导出；package resolver与public SDK surface不变。
- **输入 / 输出：** POSIX relative source ref + AST dependency → nested `core/domain|application|ports|index.ts` 与legacy flat path得到同一logical module/layer及明确core marker；source只接受`index.ts`，dependency target的`index.js`映射该surface；core Application执行no-public收窄，core Ports只可依赖Kernel/same-module Domain/Ports，非法feature core layout以既有path error fail closed；成功仍输出既有`ArchitectureReport/1`。
- **稳定错误：** 沿用 `ARCHITECTURE_*` scanner errors与`ARCHITECTURE_LAYER_VIOLATION` finding；不新增或重命名 code。
- **Mock / 消费方：** external `prologue-architecture-*` fixture root与production root运行同一classifier；CI、API/integrity/build gates继续消费report，Mock不升级capability truth。
- **版本：** design anchor `architecture-scanner-v2-core-paths` revision 3；fixture `2`、report `1`、五条rule ID与21-entry package truth不变；Application rule row、fixture digest与rule-set digest重锚。

不合法或无法解析的 dependency/path 继续 fail closed。此切片不读取 secret、正文、网络、Host 或持久化数据，安全/恢复/并发只沿用 scanner snapshot、abort 与 no-write 语义。

## 6. 行为与边界

- 正向：legacy 与 nested core Domain 都可 import same-module Domain 与 Kernel；nested core Application与`core/index.ts`只可import Kernel及same-module Domain/Application/Ports；legacy Application保留既有Public seam。
- 负向：nested core Domain导入Host、adapter、same-module Application/Port/Public、foreign Domain或bare Node包产生Domain finding；nested core Application/core surface导入任意Public、adapter、foreign core或bare包产生Application finding；nested core Ports导入Application/Public/adapter/extension/testing/composition/Host、foreign core或bare包也产生Application rule finding。
- 边界：feature module中的`core/public|adapters|testing|unknown`、direct `core/domain.ts`或非index direct source file以`ARCHITECTURE_PATH_INVALID/source`终止；真实`core/index.js` source同样拒绝，但NodeNext dependency target `core/index.js`合法映射`index.ts`；platform core不被误判为feature core；type-only edge与value edge同规则。
- 回归：production scan 仍为 `passed`、finding=0；fixture/report保持deterministic、deep-frozen、no-write。
- 恢复/并发：N/A；本切片不写持久状态，沿用 scanner 现有 snapshot/abort/concurrency cases。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/governance/architecture.test.ts \
  --maxWorkers=1 --fileParallelism=false

node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024 --types node,vitest --allowJs --checkJs \
  scripts/check-architecture.mjs packages/sdk/test/governance/architecture.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
git diff --check
```

Definition of Done：nested core Domain/Application/Ports/index不能逃逸core出边规则，core→Public与非法feature core layout fail closed；legacy source结果不变；fixture/report schema和五条rule ID不变且new digest由独立oracle重算；production finding=0；public/package/API/source binding diff=0；Blocker/P1=0。

## 8. 失败与恢复

若支持nested path必须新增rule ID、finding code、改变report schema/package truth或业务import，停止并回到Contract review。existing Application rule允许按本revision 3重锚current core path profile；其余fixture行不得漂移。若测试暴露existing production violation，只报告精确source edge，不增加路径豁免。回滚只撤销classifier/fixture/test/docs；不得通过把module core归类为`other`恢复绿色。

## 9. 开工顺序

本 WO 已于 2026-08-24 完成并验收：focused architecture suite `21/21`；scanner/test strict TypeScript + checkJs、`node --check`、docs gate 与 `git diff --check` 均通过；production scan 覆盖 `1905` 个 source、`4` 个 package manifest、finding=`0`；API baseline/candidate matched。`FX-ITEM-01-002` digest 为 `sha256:6d412702b588ce49cb0ea1d9c20e9ae1c62dd614f2f1245dad6095ab31088eec`，rule-set digest 为 `sha256:dbc5c613244508bb4011469e2f1f87f0dec78a7ceff85e2b86b2788dc3e817a4`；fresh scoped review Blocker/P1/P2=`0/0/0`。

1. 先以本页 `ready/ready`、current CTR/BEH 与 clean worktree完成preflight。
2. 单次修改classifier和nested core focused cases，不触碰业务source。
3. 运行§7全部门；只处理本切片Blocker/P1。
4. 交付scoped diff、focused test、strict typecheck、production architecture、docs与diff结果。accepted后主Session同步本页、README、roadmap并创建聚焦checkpoint；下一份`WO-ITEM-12-010`才允许移动Policy source。
