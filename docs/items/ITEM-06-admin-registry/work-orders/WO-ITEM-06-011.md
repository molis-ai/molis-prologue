# WO-ITEM-06-011 Admin module-core 依赖倒置与迁移 DAG

> 本 WO 关闭 R-C Admin 物理归位前的真实设计 blocker：`kernel/admin` 当前借 Kernel 路径隐藏大量跨域 Domain/Application 依赖，且 CRUD/freeze 直接耦合 Host/Storage。它只冻结依赖倒置、分期顺序与验收门，不移动产品代码、不放宽 architecture scanner，也不把设计完成冒充 production core 已实现。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-06` / `ACT-ITEM-06-011` / `CTR-ITEM-06-015` / `BEH-ITEM-06-014` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C Admin module-core consolidation` |
| 直接前置 | `WO-ITEM-01-024`、`WO-ITEM-12-010`、`WO-ITEM-02-035`均`done/accepted` |
| 后继 | M2/M3 module-local consumer detachment；Admin domain/application/ports/adapters 串行归位；Composition/Host/Storage继续收窄 |
| 迁移分类 | `全新设计纠偏`：基于current Prologue依赖图；vendor copy=`0` |
| 风险 / 完成等级 | `A` / `概念方案`：冻结可执行边界，不宣称功能或目录已迁移 |

**最终验收：`ACCEPT`。** docs/architecture/API/diff/product-allowlist全绿，ITEM-06 `13 files / 265 tests`通过；两轮fresh scoped correction收敛Domain/Application/Port、wiring/runtime call与testing分期，最终review Blocker/P1/P2=`0/0/0`。本WO只达到概念方案等级，Admin production core仍未实现。

## 1. 功能与目标

冻结一条不靠兼容壳或 scanner exemption 的 Admin module-core 迁移路线。最终物理结构为：

```text
packages/sdk/src/admin/
├── core/{domain,application,ports,index.ts}
├── adapters/
├── extensions/
└── testing/
```

当前基线是 `packages/sdk/src/kernel/admin` 19 文件、11,979 行，ITEM-06 `13 files / 265 tests`、`ARCHITECTURE_VALID`、API baseline matched。`packages/sdk/src`中有122个源文件直接import `exact-ref.ts`，其中120个不在`testing/`目录；`errors/snapshot/mutation/freeze` 还被 Model、Function、Policy、Tool、Agent、AppData 与 Host 等 Domain/Application直接消费。若只改路径，scanner会正确报 `ARCHITECTURE_LAYER_VIOLATION`。

本页的用户结果是把“搬 Admin”从危险大爆炸变成可恢复 DAG：先让foreign core/application通过本模块Port与adapter接入，并让composition只负责组装，再移动唯一Admin owner。未完成consumer detachment前，Admin物理迁移保持blocked。

## 2. 必要背景与系统边界

Admin是ITEM-06拥有的共享管理能力，不是Kernel、不新增`RuntimeModuleId`、不自动成为package public module。它拥有generic mutation/query/delete/freeze状态机与相关value/receipt；Host/Storage只实现它需要的窄Port，foreign module只拥有自己的definition、local Port和registration adapter。

非目标：在本WO修改任何production/test/package/API；创建`admin/core`空壳；允许foreign Domain deep-import Admin core；把Admin加入Kernel allowlist；保留`kernel/admin` re-export shim；激活blocked `WO-ITEM-06-008/010`；迁移历史accepted WO路径。

## 3. 架构位置与调用链

目标生产链固定为：

```text
foreign module core/application
→ same-module core/ports Admin-facing Port
→ same-module adapter / registration
→ Admin core application/state machine
→ Admin-owned persistence/clock/reference/attachment Port
→ Admin adapter
→ Host/Storage/Clock/registry
→ receipt/snapshot/recovery result
```

composition只执行依赖装配：它创建/持有local adapter并把既有或归位后的Admin internal use-case注入adapter，不处于每次runtime call的中间层。`foreign core/domain`只依赖same-module core/domain DTO或Kernel，不依赖ports；`foreign core/ports`只声明本域DTO/Kernel stable type形成的窄边界；`foreign core/application`才能依赖same-module core/ports。禁止 `foreign core/domain → ports|admin/core/**`、`foreign core/ports|application → admin/core/**`、`admin/core → host|storage|composition|adapter|extension|testing`。

## 4. 技术逻辑

迁移DAG与文件归属如下。

### Phase A：消费者脱钩，与module-local core同刀完成

按主链顺序在对应module自己的WO中处理，不另建横向批量writer：

1. M2：Model → Session/Operation/ResultResource → Function。
2. M3：Policy correction → Tool → Agent → Host relation。
3. 必要平台/真实消费者：AppData，以及各module自己的testing consumer；Admin-owned global conformance/fixture按Phase B归位。

每个module切片必须：

- generic `validateExactRef/canonicalExactRefBytes` 改为Kernel core result seam，并在本领域错误边界映射；
- foreign Domain/Application不再直接引用Admin error/snapshot/receipt/service；Domain改用本域DTO，core/ports只用本域DTO/Kernel stable type声明窄边界，Application消费该Port，由registration/adapter映射；
- 同刀更新该module全部真实core consumer、module-owned testing与行为测试；Phase A只允许WO冻结的local adapter/registration/composition边，以及Admin-owned `packages/sdk/src/testing/admin-conformance.ts`、`admin-fixtures.ts`暂时import唯一`kernel/admin` owner，不允许shim、re-export、第二owner或其他旧路径consumer；
- 不提前实现与当前M2/M3主链无关的横向能力。

### Phase B：Admin owner 归位，串行2～3个内聚实现WO

只有Phase A达到“foreign core/domain/application/ports与module-owned testing旧Admin import为0，剩余旧路径仅为各WO冻结的adapter/registration/composition集合和两份Admin-owned global testing文件”时，才冻结Phase B exact allowlist：

1. Domain + CRUD/query/delete：拆分`errors/commands/snapshot/stored-record/tombstone/delete-policy`；`mutation/query/delete`进入core application；定义Admin-owned persistence/clock/reference Ports；Host `AtomicStorePort`、Store codec/receipt与fingerprint只在`admin/adapters`出现。
2. Freeze + attachment：freeze core只消费executable-attachment Port；process-local callback map/lease owner进入extension或adapter，由composition持有唯一instance。
3. Extensions/testing cleanup：ProductFunction prepare三文件进入Function-specific extension；conformance data进入Admin conformance extension，`packages/sdk/src/testing/admin-conformance.ts`与`admin-fixtures.ts`按真实生产测试消费归`admin/testing`；原子改写Phase A暂存的adapter/registration/composition importer，并删除这两个旧global testing位置和整个`kernel/admin`。

不得为保持旧import创建barrel/shim。若一个源文件不能在单刀中移动并更新全部真实consumer，则继续blocked，而不是半搬。

### Phase C：后继平台收窄

Admin完成后再继续Composition/Host/Storage SCC。Composition strategy与Function等各自的历史inline ExactRef reader归相应module core WO；Admin验收不得宣称这些foreign reader已经清零。

## 5. Contract

### CTR-ITEM-06-015

- **Surface：** 后继实现完成后的`admin/core/index.ts`只精选Admin内部domain/use-case/Port named export，不`export *`，不反向导出adapter/extension/testing/public。它不是package public或foreign Domain共享工具箱；本docs-only WO不新增runtime surface。
- **输入 / 输出：** 本WO输入为当前TypeScript production import graph、既有ITEM-06 Contract/Behavior与R-C module-core目标；输出为Phase A/B/C依赖DAG、每阶段owner/seam和可开工/阻塞条件。后继runtime输入输出保持现有Admin typed command/snapshot/receipt语义。
- **稳定错误：** 本WO不新增runtime错误。后继consumer在本域边界映射既有领域错误；Admin既有稳定错误码、CAS/idempotency/freeze/recovery语义不得改变。
- **Mock / 消费方：** 直接消费方是后继M2/M3 module-local WO、Admin归位WO和主Session排程；各module Mock/TestKit在Phase A归本module `testing`，两份Admin-owned global conformance/fixture在Phase B归`admin/testing`，不得成为core生产依赖或替代Host/Storage真实证据。
- **Foreign seam：** foreign core/domain只消费same-module domain DTO或Kernel stable ref；foreign core/ports只以这些本域DTO/Kernel stable type声明窄边界；foreign core/application只消费same-module core Port；adapter/registration实现该Port并调用Admin use-case，composition只负责构造和注入。
- **Persistence seam：** Admin core Port必须是实际算法所需的窄行为，不type re-export Host/Storage Contract，不复制fingerprint/cursor/ledger authority；Host/Storage adapter保持唯一物理owner。
- **ExactRef：** canonical grammar/object+byte decoder继续唯一归Kernel core。Admin只保留自身错误映射；foreign module自己映射本领域错误。Admin内嵌reader随Admin归位清除，foreign reader归各module WO。
- **Public/API：** 本迁移本身不新增public subpath、Runtime module、capability或API Report symbol。未来public Admin能力仍由blocked WO-010独立设计。
- **版本：** topology revision`1`。新增cross-domain core import、scanner exemption、compat shim、第二Store/Clock/registry owner或改变public/Port/state/wire/bytes/error/recovery均需Contract review。

## 6. 行为与边界

Behavior ID：`BEH-ITEM-06-014`。

正常路径：consumer先经本域校验，由core/application调用本域Port，local adapter再调用Admin use-case；composition只预先完成依赖装配，不参与每次调用。Admin use-case只收到typed/frozen input；Host/Storage只在Admin adapter后执行。非法输入保持既有领域错误；CAS/idempotency/cursor/fingerprint/tombstone/freeze/attachment lease与restart结果逐字等价。

迁移期间若foreign core/domain/application/ports或module-owned testing仍依赖旧Admin，或Admin core仍依赖Host/Storage，则不得accepted；Phase A唯一testing例外是两份明确的Admin-owned global conformance/fixture。现有architecture scanner不会单独识别旧新双owner，因此Phase B必须补充基于AST/import resolution的focused no-old-path/no-dual-owner gate，并保持原architecture gate全绿；不得靠`rg`或人工判断替代。Phase A/B均不得改变state machine、wire、public、持久化schema或安全语义；未知副作用仍按既有reconciliation规则，不自动重放。

## 7. 验收

本docs-only WO允许修改：

```text
GOAL.md
docs/product/architecture.md
docs/items/ITEM-06-admin-registry/{README,plan,contract,behavior}.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-011.md
docs/items/ITEM-01-repository-governance/roadmap.md # accepted后主Session同步
```

禁止修改`packages/`、`crates/`、scripts、fixture、package/API baseline和任何其他Item状态。后继实现WO必须从其开工HEAD用TypeScript import resolution冻结exact consumer allowlist；`rg`只作复核，不创建迁移manifest。

验收命令：

```bash
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
git diff --check
git diff --name-only -- packages crates scripts
```

Definition of Done：三阶段DAG、Domain/Application/Port层级、wiring/runtime call、owner/consumer seam、blocked/ready条件、最终AST/import-resolution旧路径与双owner清零门和验证范围均自包含；product diff为0；architecture/API/docs/diff全绿；fresh scoped design review Blocker/P1=`0/0`。

## 8. 失败与恢复

若某consumer必须deep-import Admin Domain/Application才能保持行为，先在该consumer Item冻结local Port/DTO，不放宽scanner。若Admin算法必须直接使用Host/Storage type，先抽Admin-owned narrow Port并在adapter做映射，不把foreign Contract搬进core。若同一切片需要旧路径shim、第二owner或无法列出全部consumer，保持blocked并缩小/重签WO。

本WO无product write，rollback只需恢复docs diff。后继实现失败时回退该WO scoped diff，不保留半搬目录或两套owner。

## 9. 开工顺序

1. 接受本设计纠偏并更新GOAL/architecture/ITEM-06 current facts。**已完成。**
2. 按M2/M3主链在对应module WO中把foreign core/domain/application/ports与module-owned testing旧Admin import清零；仅保留WO冻结的adapter/registration/composition进口和两份Admin-owned global testing文件，不另起横向批量迁移。
3. Phase A consumer gate闭合后冻结Admin Phase B第一份implementation-ready WO与exact allowlist。
4. Admin每刀实现、验证、fresh review、checkpoint后再进下一刀；最后原子改写暂存进口，以AST/import-resolution gate证明`kernel/admin`与旧testing路径、双owner均清零。
