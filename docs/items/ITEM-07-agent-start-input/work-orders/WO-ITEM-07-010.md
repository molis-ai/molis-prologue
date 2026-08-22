# WO-ITEM-07-010 Permission composition / single candidate owner correction

> 本文件是 BLOCK-12-009-01/06 的 ITEM-07 半边设计门。跨owner source与ITEM-08 exact surface尚未accepted，当前不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-010` / `CTR-ITEM-07-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `P-01/P-06/P-07/A-17/C-09/SEC-10/SEC-15`；不新增requirement ID |
| 迁移分类 | `借鉴`；借Adeptify owner-derived locator、immutable write/replay与只读revalidate姿势，不复制源码或其TaskContext身份模型 |

## 当前结论

**不可开始开发。** WO-ITEM-07-001 现已冻结 Start/Continue closed values，并禁止 public input 携带 owner、composition locator、permission-snapshot candidate/current 或 caller hash。本 WO 仍只拥有 composition locator / single-candidate / root current-ref owner correction。已裁决 `AgentResolutionReceipt.ref` 是ITEM-07唯一authoritative permission composition exact locator；`permissionSnapshotRef`与`executionPermissionSnapshotRef`都必须从receipt移除。ITEM-12基于该locator另行发布且只发布一个candidate identity，ITEM-08 `agent-run` owner再把candidate挂成root current。receipt、candidate content与current relation是三个不同owner事实，不能互相冒充。exact attach/replace/read Port 仍未冻结。

当前能冻结owner与控制边界，但不能冻结composition persisted DTO、source-ref kind/cardinality、ITEM-08 attach/read Port、stable errors、fixture、实现文件或产品验收命令。原因是ITEM-18尚无canonical Character permission contribution，ITEM-20尚未按finite/INLINE/FORK裁决Skill slot/context locator，ITEM-08 CTR-009也明确只冻结root owner responsibility而未冻结exact surface。

**本页仍 `incomplete/blocked`，不得标 ready。** leftover 半边 [`WO-ITEM-07-010-COMP`](./WO-ITEM-07-010-COMP.md) 只钉 composition locator kind，不解 slot DTO。

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-07-010-01` | composition locator kind=`agent-resolution-receipt` | **closed**（[`010-COMP`](./WO-ITEM-07-010-COMP.md) `done/accepted`）。slot record 仍开 |
| `BLOCK-07-010-02` | persisted slot DTO / Runtime·Character·Start·Skill source-ref kind/cardinality | **open**。不得发明 field 名或 canonical absent 编码（`absent` vs `null` 未写死） |
| `BLOCK-07-010-03` | 12 `issue` / 08 attach / parent 整页 | **open**。COMP 不是 issue 授权 |

## 1. 功能与目标

用户发起root Agent start时只提交既有`AgentStartInput`。Runtime自行解析并提交一个immutable resolution/composition receipt；调用方不交owner、composition locator、candidate ref、hash或source digest。ITEM-12只能按receipt exact ref读取每个适用slot，发布一个immutable permission candidate。只有ITEM-08在创建root Run的同一owner CAS里attach后，该candidate才是current；重启、并发或丢响应都不会产生第二permission identity。

## 2. 必要背景与系统边界

现有`AgentResolutionReceipt`同时出现`permissionSnapshotRef`与`executionPermissionSnapshotRef`，但Architecture与CTR-ITEM-12-011都只允许一个context current permission identity。ITEM-08 CTR-009已经裁决root current state owner是`agent-run`；ITEM-12只拥有candidate content。因此ITEM-07不能保留任一snapshot ref并让下游选择，也不能自己宣布current。

- ITEM-07只写resolution/composition receipt，不发布permission content、不写context current。
- ITEM-12只写immutable candidate content；content row/edge/latest均不声明current。
- ITEM-08既有root `ExactRef<"agent-run">` owner唯一写current relation；ITEM-04 Operation只供single-owner CAS/replay参考，不是shadow current。
- ITEM-18/20只生产各自canonical source contribution；不能持root current或把caller hash当authority。

### 2.1 Adeptify两轮窄查与迁移分类

Grok CLI xhigh第一轮定位source/test，第二轮按Prologue边界核对差异。可借鉴：

- `adeptify-next/client-core/ts/ai/execution-store/task-context-snapshot-store.ts` 的same-content replay / different-content conflict；
- `adeptify-next/client-core/ts/ai/task-board/run-records.ts#bindTaskBoardRunRecoverySnapshot` 的Run-owned locator与冲突检查；
- `adeptify-next/client-core/ts/ai/task-command/stored-run-retry-authority.ts` 的exact snapshot读取、current source只读复验与fail-closed；
- `adeptify-next/contracts/client/ai/session-task/execution-snapshot-persist-request.schema.json` 与 `client-core/ts/public-api/runtime/execution-snapshot.ts` 的caller只交scope、owner自行读取/计算/持久化。

对应测试证据集中在`adeptify-next/client-core/ts/tests/ai/execution-store-path-integrity.test.ts`、`stored-run-retry-authority.test.ts`、`task-command-retry-lineage.test.ts`与`task-command-capability-profile.test.ts`；它们证明TaskContext immutable/retry行为与closed capability gate，不证明permission aggregate/current relation。

不能迁移其TaskContext模型：它没有durable permission composition/snapshot/current；`persistAcceptedTask`先建Run，`runtime-node-execution`后写TaskContext并补绑；snapshot id从`runId`派生；retry会把parent recovery snapshot复制给新Run；asset resolver没有显式slot/canonical absent；部分intent允许caller传`argsHash`。这些都违反ITEM-07/12/08单owner边界。因此整体分类为`借鉴`，无vendor copy。

## 3. 架构位置与调用链

```text
AgentStartInput
→ ITEM-07 resolve/freeze closed composition slots
→ committed AgentResolutionReceipt.ref        # authoritative composition locator
→ ITEM-12 issue(composition locator)
→ one PublishedPermissionSnapshot candidate   # immutable content, not current
→ ITEM-08 root Run owner create/state-lineage CAS
   └─ attach candidate as the only current ref
→ ITEM-12 read-only current/source revalidate
→ ITEM-10 verified hash consumer
```

## 4. 技术逻辑

### 4.1 Receipt 与single candidate

permission candidate完全移出`AgentResolutionReceipt`。receipt中`permission-snapshot` ref字段数固定为零；其exact `ref`定位owner-scoped immutable composition record。ITEM-12的published result是唯一candidate ref来源，candidate identity不得从Run/Operation/Character/Skill id派生。ITEM-08 attach后仍只有同一个ref成为current，不mint“execution snapshot”别名。

该拆分避免循环依赖：composition receipt先提交，ITEM-12才能按exact locator签发candidate；若把candidate塞回content-addressed receipt，就会要求receipt与candidate互相先存在。

### 4.2 Slot selection

root composition record必须显式覆盖Runtime、Character、Start、parent、Skill五类slot。Runtime必有exact immutable source；Character是selected exact revision或default-executor canonical absent；Start是ITEM-07 owner生成的immutable contribution locator或canonical absent；root parent固定absent；Skill只按ITEM-20 accepted execution-mode规则选择exact contribution或absent。Canonical absent是identity事实，不能省字段后让ITEM-12从live latest、raw StartInput或registry猜。

Host physical fact、hard-deny、rule layer aggregate/hash不属于该slot record的owner范围，仍由ITEM-12及对应source owner现验。本WO不冻结它们。

### 4.3 Root initial attach输入边界

public caller不能分别传composition/candidate。ITEM-08 internal start chain只能消费已committed resolution locator，以及ITEM-12针对同一locator返回的published candidate；root Run ref由ITEM-08在自身mutation中分配。candidate parent必须为absent，Run create/state-lineage/current attach同一CAS提交。publication成功但attach前崩溃只留下unattached historical candidate；receipt或Operation不能补挂。Exact handoff DTO、revision字段和stable error由ITEM-08 owner后续冻结。

## 5. Contract

CTR-ITEM-07-007当前只冻结第2～4节的owner、single-candidate、composition locator、slot applicability与root attach输入边界。Exact persisted DTO、source-ref kind/cardinality、internal Port、stable error、Mock/version均未冻结；当前文字不能反向生成实现API。

| Owner | 当前缺口 | 本WO转ready前必须accepted的最小事实 |
|---|---|---|
| Runtime / profile composition | ITEM-12 named profile只有pure projection，无current/default exact locator；Runtime preset也未冻结permission source identity | 一个可exact-get、可revalidate的immutable Runtime permission contribution locator及唯一precedence；不得是名称/latest/digest |
| ITEM-18 | Character exact ref存在，但permission profile/current/content contribution未冻结；旧`ResolveExecutorInput.permissionSnapshotRef`反向要求预先snapshot | Character selected/absent语义、canonical permission contribution及exact source revalidation；Character不接收或写current snapshot |
| ITEM-20 | `effectivePermissionHash`无authority provenance，finite/INLINE/FORK的root/child/invocation locator未统一 | 逐mode冻结Skill slot是否适用于root、exact contribution locator、parent/context owner；caller/live latest hash不得成为authority |
| ITEM-08 | root `agent-run` owner responsibility已明确，exact initial attach/read surface仍blocked | 接受“internal committed resolution locator + matching ITEM-12 candidate”边界，并冻结同Run create/state-lineage CAS、relation revision/replay/restart与ITEM-12只读view |

上述事实全部accepted后，fresh designer重读current source，只补exact persisted slot DTO、kind/cardinality、internal Ports/errors、文件范围、fixtures与validation；不得改变本WO已冻结的owner或把candidate放回receipt。

## 6. 行为与边界

明确非目标：修改requirements/architecture/roadmap或其他Item；设计ITEM-12 aggregate hash/Host fact；实现product/tests；冻结fixture、argv、file allowlist、stable error或Port version；裁决child/Skill context owner；复制Adeptify源码。

所有正常、失败、并发与恢复路径都保持同一分层：receipt只说明composition；candidate publication不说明current；root owner CAS是current唯一线性化点。任何reader都不能从receipt、Operation、content edge/hash或latest推导current。

## 7. 验收

当前只验收以下设计事实：

1. ITEM-07 receipt中permission candidate/current ref为零，receipt ref唯一定位composition；
2. ITEM-12 candidate identity恰好一个，publication不等于current；
3. Runtime/Character/Start/parent/Skill slot必须selected或canonical absent，caller digest与latest lookup均禁止；
4. root parent absent，ITEM-08同Run-owner CAS才可initial attach；
5. ITEM-04 Operation、receipt、content edge/hash均非shadow current。

本WO保持blocked时没有implementation fixture、allowlist、test argv或Definition of Done产品声明。仓库文档结构检查只能证明文档可被治理门读取，不能解除blocker。

## 8. 失败与恢复

- composition commit前失败不发布receipt/candidate/Run；commit后response loss只inspect/replay同一receipt。
- candidate publish后attach前失败允许留下unattached historical content，current与verified handoff为零。
- attach commit后response loss/restart只由ITEM-08 exact Run owner恢复；ITEM-07 receipt和ITEM-12 latest都不能推断current。
- 任一依赖只能提供mutable latest、caller hash、synthetic Character、双candidate或顺序双写Run/current时，本WO保持blocked；不增加兼容mapping。
- 达到上述owner correction后停止，不提前猜实现surface。

## 9. 开工顺序

1. Runtime/profile、ITEM-18、ITEM-20按第5节接受各自source contribution与slot事实。
2. ITEM-08基于本WO已冻结输出边界接受root initial attach/read owner Contract。
3. fresh ITEM-07 designer重读current contracts，JIT补齐exact surface、文件范围、fixture与validation。
4. 只有本页同时改为`ready / ready`后，writer才可实现；不得用现有receipt shape或Mock替代前置。
