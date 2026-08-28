# ITEM-06-admin-registry

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-06-001](./work-orders/WO-ITEM-06-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-06-002](./work-orders/WO-ITEM-06-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-06-002-A](./work-orders/WO-ITEM-06-002-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-06-002-B](./work-orders/WO-ITEM-06-002-B.md) | `ready` | `done` |
| 5 | [WO-ITEM-06-003](./work-orders/WO-ITEM-06-003.md) | `ready` | `done` |
| 6 | [WO-ITEM-06-003-A](./work-orders/WO-ITEM-06-003-A.md) | `ready` | `done` |
| 7 | [WO-ITEM-06-004](./work-orders/WO-ITEM-06-004.md) | `ready` | `done` |
| 7A | [WO-ITEM-06-004-A](./work-orders/WO-ITEM-06-004-A.md) | `ready` | `done` |
| 7B | [WO-ITEM-06-004-B](./work-orders/WO-ITEM-06-004-B.md) | `ready` | `done` |
| 8 | [WO-ITEM-06-005](./work-orders/WO-ITEM-06-005.md) | `ready` | `done` |
| 8A | [WO-ITEM-06-005-A](./work-orders/WO-ITEM-06-005-A.md) | `ready` | `done` |
| 8B | [WO-ITEM-06-005-B](./work-orders/WO-ITEM-06-005-B.md) | `ready` | `done` |
| 8C | [WO-ITEM-06-005-C](./work-orders/WO-ITEM-06-005-C.md) | `ready` | `done` |
| 9 | [WO-ITEM-06-006](./work-orders/WO-ITEM-06-006.md) | `ready` | `done` |
| 10 | [WO-ITEM-06-006-A](./work-orders/WO-ITEM-06-006-A.md) | `ready` | `done` |
| 11 | [WO-ITEM-06-006-B](./work-orders/WO-ITEM-06-006-B.md) | `ready` | `done` |
| 12 | [WO-ITEM-06-007](./work-orders/WO-ITEM-06-007.md) | `ready` | `done` |
| 13 | [WO-ITEM-06-007-A](./work-orders/WO-ITEM-06-007-A.md) | `ready` | `done` |
| 14 | [WO-ITEM-06-008-A](./work-orders/WO-ITEM-06-008-A.md) | `ready` | `done` |
| 15 | [WO-ITEM-06-008](./work-orders/WO-ITEM-06-008.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-06-009](./work-orders/WO-ITEM-06-009.md) | `ready` | `done` |
| 17 | [WO-ITEM-06-010](./work-orders/WO-ITEM-06-010.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-06-011](./work-orders/WO-ITEM-06-011.md) | `ready` | `done` |
| 19 | [WO-ITEM-06-012](./work-orders/WO-ITEM-06-012.md) | `ready` | `done` |
| 20 | [WO-ITEM-06-013](./work-orders/WO-ITEM-06-013.md) | `ready` | `done` |
| 21 | [WO-ITEM-06-014](./work-orders/WO-ITEM-06-014.md) | `ready` | `done` |
| 22 | [WO-ITEM-06-015](./work-orders/WO-ITEM-06-015.md) | `ready` | `done` |
| 23 | [WO-ITEM-06-016](./work-orders/WO-ITEM-06-016.md) | `ready` | `done` |
| 24 | [WO-ITEM-06-017](./work-orders/WO-ITEM-06-017.md) | `ready` | `done` |
| 24A | [WO-ITEM-06-017-A](./work-orders/WO-ITEM-06-017-A.md) | `ready` | `done` |
| 25 | [WO-ITEM-06-018](./work-orders/WO-ITEM-06-018.md) | `ready` | `done` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-06-001 已完成：`ExactRef` / `OwnerScope` 直接消费 `packages/sdk/src/kernel/identity.ts` 唯一 declaration，Host contract 仅保留 compatibility type re-export；generic Admin error、exact-ref canonical bytes、不可搬运的 canonical definition issuance 与 immutable snapshot primitive 已通过 closed oracle、mutation、strict typecheck 和必要静态边界检查。后续仍须按各 WO 页首前置解锁，不授权直接跳到 WO-002。

WO-ITEM-06-002 current-owner/readiness revision 3 已`done/accepted`：真实前置WO-ITEM-02-001/002/002-C/002-D/002-E/003与WO-ITEM-06-001均done，未完成的WO-ITEM-02-012不是injected ClockPort前置；Kernel直接消费identity/runtime-error owner，Host只保留真实Port/Clock/receipt types。实现严格限定commands、stored-record、mutation-service、hand-authored closed fixture与focused test五文件；create/update fixed phase codec/max、intent/receipt/error/ledger literal bytes、detached copy、closed fixture rows与direct Node gates均已验收。只有exact resource-row commit site的coherent CAS conflict可新建command-specific Admin error并terminalize `rejected-r2`；其余Store/Clock site按closed matrix保持或归一Runtime error，不新增package export或真实domain consumer。

WO-ITEM-06-002-A 窄兼容correction已`ready/done`并accepted：exact两文件只增加optional registration-fixed definition→`active|disabled` projection，缺省保留旧create-active/update-preserve语义。focused 17/17、strict与scoped diff-check均通过；最终复验确认raw/forged definition先经immutable validation copy，projection failure在Clock/prepared前保持ledger absent，prepared/terminal replay不重算，command/ledger/stored-record与`FX-ITEM-06-001` literal bytes不变。需要阶段化state的domain registration现可消费该accepted seam，但仍不能传public state、拿raw Store或建立第二mutation owner。

WO-ITEM-06-002-B 窄correction已`ready/done`并accepted：exact两文件让exact-current registration reducer把canonical `ADMIN_INPUT_INVALID`写成prepare `rejected-r1`并durable replay；update apply与create/delete仍拒绝该code。focused 17/17、strict、whitespace和独立复审全绿；未新增error/outcome/schema，未改fixture或ITEM-05 consumer。

WO-ITEM-06-003 已完成并通过Grok correction最终复审接受。三文件allowlist交付`queries.ts`、hand-authored cursor-window fixture与focused query test；focused Vitest 9/9和direct strict TypeScript均通过。复审核对401-row fixture、fixed raw-page projection、cursor concurrency/response-loss、sparse/empty continuation、error/redaction与no-second-owner均闭合，未决项为无。

WO-ITEM-06-003-A 窄correction已`ready/done`并accepted：filter ceiling保持65536，summary ceiling独立放宽到524288，以容纳合法Contract完整definition summary。focused 9/9、strict、whitespace和独立复审全绿；exact两文件未改fixture/query fingerprint/cursor/raw-page语义。与WO-002-B共同关闭ITEM-05 WO-004的owner gate。

WO-ITEM-06-004 已完成并通过独立复审。六文件实现交付 typed delete policy、no-active reference production adapter、minimal tombstone codec/preimage 与复用 WO-002 shared ledger 的 delete service；focused Vitest 22/22 和 strict TypeScript 通过。最大 live revision 保持 fresh nonterminal fail-closed，不写 ledger 或 reference effect。

`WO-ITEM-06-004-A` 已 `ready / done / accepted`：纯 Domain `classifyDeletePolicyV1`（`preserve_frozen_snapshot|revoke_on_next_use|deny_while_referenced`）。focused 9/9，004 回归 22/22，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-06-008`。不得把 008 / 010 整页标 ready。

`WO-ITEM-06-004-B` 已 `ready / done / accepted`：纯 Domain `classifyAdminDeleteCapabilityV1`（`enabled|disabled`）。focused 7/7，004-A 回归 9/9，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-06-009`。不得把 008 / 010 整页标 ready。不发 `DELETE_NOT_ALLOWED`。

WO-ITEM-06-006 current-owner/readiness revision 2 已完成并通过独立代码复审。实现严格限定为 attachment registry、hand-authored restart fixture 与 focused test 三文件；14项 closed matrix 和 direct strict TypeScript 均通过。`ExactRef`直接 type-import shared kernel；Host只保留 verified `RuntimeIdentity`/Port 边界，不是 registry import owner。

WO-ITEM-06-006-A owner-safe opaque identity correction已`ready/done/accepted`：exact registry/test两文件已把callback runtime allowlist从function扩大为non-null object或function，identity仍唯一使用`Object.is`，不读、不调用、不冻结、不hash、不serialize。原14/14 CASE、object/primitive与M01～M10、strict TypeScript及scoped diff-check全绿；fixture、descriptor、receipt/lease preimage、generation、detach ABA、restart和既有function消费者全部不变。该accepted source只解除ITEM-03 WO-001-A的唯一execution blocker，不代替其独立实现与验收。

WO-ITEM-06-006-B已`ready/done/accepted`：exact1只把accepted `attachment-registry.test.ts`中hostile dependency helper的唯一registry runtime import改为exact static literal，保持`doUnmock → resetModules → setup/doMock → import`顺序、14 CASE、OBJ-01～07、PRIM-01、M01～M10、fixture/source/preimage不变；独立终验focused `14/14`、strict、aggregate architecture `ARCHITECTURE_VALID`与diff-check全绿，未修改scanner。

WO-ITEM-06-005 revision 2 已完成并通过 Terra 自测与 Grok 交叉验收：focused Vitest 16/16、strict TypeScript 与 scoped diff-check 均通过，未发现 Blocker/P1。三文件交付 same-kind immutable bundle、single-row AtomicStore state、two-pass freeze、只读bundle recovery、一次 frozen-use lease及三种 tombstone policy；因此状态为`ready/done/accepted`。

`WO-ITEM-06-005-A` 已 `ready / done / accepted`：纯 Domain `compileProductFunctionPrepareFreezePlanV1`（05-007 §3.5 Function 1 + Contract 2 distinct 排序）。focused 6/6，004-B 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-06-010`。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Domain；本历史WO保留旧路径。不实现 persist / capability digest。不得把 007 / 008 / 010 整页标 ready。

`WO-ITEM-06-005-B` 已 `ready / done / accepted`：Application 经已有 `freeze()` persist Function 1 + Contract 2。focused 8/8，005-A 回归 6/6，005 回归 16/16，review Blocker/P1=`0/0`。fixture `FX-ITEM-06-011`。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Application，并经Function-owned freeze-only Port结构化消费Admin service；当前无production composition，不创建unused adapter，本历史WO保留旧路径。不改 `freeze-service.ts`。不得把 007 / 008 / 010 整页标 ready。

`WO-ITEM-06-005-C` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPrepareFreezeEntriesV1`（005-A + 声称 1+2 entries exact）。focused 5/5，005-A 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-06-012`。当前架构owner由ITEM-05 `WO-ITEM-05-017`纠正为Function core Domain；本历史WO保留旧路径。不打开 FrozenResourceReceipt。不得把 007 / 008 / 010 整页标 ready。

WO-ITEM-06-003/004 source均已完成并通过独立复审接受；两者没有相互依赖且allowlist不重叠。WO-004不等待任何domain registration：它自己交付唯一production `createNoActiveReferenceTruthAdapter`，只供owner Contract明确没有active reference create path的kind消费，并以target-row Store seam验收。Model在WO-ITEM-03-007只硬编码declaration后消费该factory，因此没有互等；Artifact/AppData已有active relation，仍禁止使用此factory，它们各自的deny-while-referenced activation/conformance继续等待真实domain transaction adapter。

WO-ITEM-06-007 revision 2 exact三文件实现已`done/accepted`：focused 23/23、M01～M20 20/20、strict、source boundary与scoped whitespace全绿；独立Sol复审确认scripted/production十scenario oracle、固定typed trace、copy/detachment与19-key recovery delta闭合。它不等待ACT-008/009/010或任何domain registration，也未用untyped callback、scripted result或Memory result冒充production资格。

WO-ITEM-06-007-A 窄correction已`ready/done`并accepted：原三个testing文件把list结果与fixture-owned `expectedSummaries`做完整closed safe-data exact comparison，并以无顶层id的synthetic Summary、projection/order/raw alias与receiver guard真实回归。focused 23/23、M01～M20 20/20、strict/source/whitespace与独立复审全绿；未新增identity accessor、Summary union、type/preimage或domain shim，Credential activation blocker已关闭。

WO-ITEM-06-008-A docs-only topology correction已`ready/done/accepted`：14行矩阵中的ITEM-12行由逐rule `permission-rule`替换为immutable single-row aggregate `permission-rule-set`，owner path仍是ITEM-12的`packages/sdk/src/policy/admin-registration.ts`，delete固定`enabled/revoke_on_next_use`，current no-active declaration资格由`CTR-ITEM-12-006`支撑。该correction没有产品allowlist，不修改generic Kernel或ACT-008 shared matrix文件；ITEM-12 WO-004 exact四文件仍是registration唯一写owner，ACT-008继续等待完整14 factory/N/A前置。

WO-ITEM-06-008 的14 registration + 2 N/A topology、manifest聚合和focused validation也已细化，但仍直接依赖accepted WO-007 production result，以及13个domain owner尚未分配的14个named production factory exports；ITEM-29/31还需把N/A边界写入owner Contract。因此WO-008保持`incomplete/blocked`，不得先提交pending、scripted、手填digest或partial matrix。

`WO-ITEM-06-009` 已 `done/accepted`：current-tree write-owner import 图。focused 4/4，CLI `WRITE_OWNER_OK cases=6 scan=clean`。review Blocker/P1=`0/0`。不消费 008 matrix，不把 008/010 或禁标页标 ready。

`WO-ITEM-06-011` 已 `ready / done / accepted`：它以docs-only概念方案关闭Admin物理归位前的依赖设计blocker，不移动product。current `kernel/admin` 19文件/11,979行借Kernel路径隐藏了122个`src` direct importer（其中120个不在`testing/`目录）及大量cross-domain Admin type/service import；直接改成`src/admin/core`会被architecture gate正确拒绝。冻结路线是M2/M3各module先让domain只持本域DTO/Kernel、ports只持本域DTO/Kernel stable type、application通过same-module core Port调用local adapter，composition只做注入；Phase A仅冻结的adapter/registration/composition边和两份Admin-owned global testing文件暂连唯一旧owner，再串行迁Admin并以AST/import-resolution gate原子清除旧路径和双owner，不加scanner exemption或compat shim。ITEM-06 `265/265`、docs/architecture/API/diff与product allowlist全绿，fresh correction review Blocker/P1/P2=`0/0/0`。

`WO-ITEM-06-012` 已 `ready / done`：R-C Phase A consumer gate 收口。Host relation、Model testing 与 Agent harness 不再直接 import `kernel/admin`；src 剩余边仅为 `kernel/admin/**`、各模块 adapters 与两份 Admin-owned global testing。topology `2/2`，相关 suite 两次绿，`ARCHITECTURE_VALID`。不搬 `kernel/admin`，不进入 R-D/M2。

`WO-ITEM-06-013` 已 `ready / done`：R-D Phase B 第一刀。Admin CRUD 收入 `admin/core/{domain,application,index.ts}`；core 经 Kernel store/clock 消费，不直连 Host/Storage。`kernel/admin` 仅留 freeze/attachment/conformance-data。topology `2/2`，item-06 两次 `15/269`，`ARCHITECTURE_VALID`。不删 `kernel/admin`，不解冻 M2。

`WO-ITEM-06-014` 已 `ready / done`：R-D Phase B 第二刀。freeze/attachment 收入 `admin/core/application`；core 经 Kernel store/clock，不直连 Host/Storage。`kernel/admin` 仅留 conformance-data。topology `2/2`，item-06 两次 `15/269`，`ARCHITECTURE_VALID`。不删 `kernel/admin`，不解冻 M2。

`WO-ITEM-06-015` 已 `ready / done`：R-D Phase B 第三刀。conformance-data 归 `admin/core/domain`；Admin testing 归 `admin/testing`；`kernel/admin` 目录删除；src/test 无 `kernel/admin` import specifier。item-06 两次 `15/270`，`ARCHITECTURE_VALID`。下一刀为 Kernel/Host/Storage 反向边；不解冻 M2。

`WO-ITEM-06-016` 已 `ready / done`：R-F 外国 production 经 Admin core index 消费 Application。18 个 adapter 的 `admin/core/application/` specifier 改走 `admin/core/index.js`。item-06 两次 `15/270`，Gate topology `3/3`，`ARCHITECTURE_VALID`。不解冻 008 / 010 / 029，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。

`WO-ITEM-06-017` 已 `ready / done`：R-F 外国 production 经 Admin core index 消费 Domain。12 个 adapter 的 `admin/core/domain/` specifier 改走 `admin/core/index.js`。item-06 两次 `15/270`，Gate topology `3/3`，`ARCHITECTURE_VALID`。不解冻 008 / 010 / 029，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。

`WO-ITEM-06-017-A` 已 `ready/done/accepted`：M2-A2 strict 暴露 Admin core index 漏掉既有 `AdminMutationService` 与 `AttachmentInput` type export；实现只补两个 erased named type export，不改 Admin 实现、外国 adapter、package/API 或 runtime。fresh scoped A 级 review=`ACCEPT 0/0/0`；隔离 `HEAD ca6452bd + exact WO diff` 的 strict、ITEM-06+topology `16 files / 283 tests`、architecture、API 与 docs 全绿。其独立 checkpoint 完成后解除 `WO-ITEM-27-013` 的最后 hard prerequisite。

`WO-ITEM-06-018` revision 2 已 `ready/done/accepted`。fresh joint scoped A 级 Contract review=`ACCEPT 0/0/0`，fresh scoped A 级 implementation review=`ACCEPT 0/0/2`。唯一 `AdminFreezeService` 增加 internal `readBundleByCommandKey`：三键input以 factory-captured owner/resource kind 与 incoming key 定位 existing revision-1 bundle，单次 Store get 后按 stored historical exact scope/resources/capability digest与既有factory facts重证row内original command并返回`absent|present`。operation输入只绑定stable ID，current operation revision与由它派生的current capability digest漂移都不影响合法历史receipt；selection/requirements/payload equality由foreign consumer拿receipt后验证。它不新增row/schema/ledger/cache/index/public/API，也不改`freeze/readBundle/resolveForUse`。accepted 只解锁 `WO-ITEM-03-038` actual-export preflight。
