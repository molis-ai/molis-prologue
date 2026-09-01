# ITEM-12-policy-sandbox

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-12-001](./work-orders/WO-ITEM-12-001.md) | `ready` | `done` |
| 1A | [WO-ITEM-12-001-A](./work-orders/WO-ITEM-12-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-12-001-B](./work-orders/WO-ITEM-12-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-12-001-C](./work-orders/WO-ITEM-12-001-C.md) | `ready` | `done` |
| 1D | [WO-ITEM-12-001-D](./work-orders/WO-ITEM-12-001-D.md) | `ready` | `done` |
| 1E | [WO-ITEM-12-001-E](./work-orders/WO-ITEM-12-001-E.md) | `ready` | `done` |
| 2 | [WO-ITEM-12-002](./work-orders/WO-ITEM-12-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-12-003](./work-orders/WO-ITEM-12-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-12-004](./work-orders/WO-ITEM-12-004.md) | `ready` | `done` |
| 5 | [WO-ITEM-12-004-A](./work-orders/WO-ITEM-12-004-A.md) | `ready` | `done` |
| 6 | [WO-ITEM-12-008](./work-orders/WO-ITEM-12-008.md) | `ready` | `done` |
| 7 | [WO-ITEM-12-009](./work-orders/WO-ITEM-12-009.md) | `ready` | `done` |
| 8 | [WO-ITEM-12-009-A](./work-orders/WO-ITEM-12-009-A.md) | `ready` | `done` |
| 8T | [WO-ITEM-12-009-A-TOPOLOGY](./work-orders/WO-ITEM-12-009-A-TOPOLOGY.md) | `ready` | `done` |
| 8B | [WO-ITEM-12-009-B](./work-orders/WO-ITEM-12-009-B.md) | `ready` | `done` |
| 8C | [WO-ITEM-12-009-C](./work-orders/WO-ITEM-12-009-C.md) | `ready` | `done` |
| 8D | [WO-ITEM-12-009-D](./work-orders/WO-ITEM-12-009-D.md) | `ready` | `done` |
| 8HAND | [WO-ITEM-12-009-HAND](./work-orders/WO-ITEM-12-009-HAND.md) | `ready` | `done` |
| 8VIEW | [WO-ITEM-12-009-VIEW](./work-orders/WO-ITEM-12-009-VIEW.md) | `ready` | `done` |
| 9A | [WO-ITEM-12-005-A](./work-orders/WO-ITEM-12-005-A.md) | `ready` | `done` |
| 9B | [WO-ITEM-12-005-B](./work-orders/WO-ITEM-12-005-B.md) | `ready` | `done` |
| 9C | [WO-ITEM-12-005-C](./work-orders/WO-ITEM-12-005-C.md) | `ready` | `done` |
| 9D | [WO-ITEM-12-005-D](./work-orders/WO-ITEM-12-005-D.md) | `ready` | `done` |
| 9LIVE | [WO-ITEM-12-005-LIVE](./work-orders/WO-ITEM-12-005-LIVE.md) | `ready` | `done` |
| 9 | [WO-ITEM-12-005](./work-orders/WO-ITEM-12-005.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-12-006](./work-orders/WO-ITEM-12-006.md) | `ready` | `done` |
| 11 | [WO-ITEM-12-007-A](./work-orders/WO-ITEM-12-007-A.md) | `ready` | `done` |
| 12 | [WO-ITEM-12-007-B](./work-orders/WO-ITEM-12-007-B.md) | `incomplete` | `blocked` |
| 12C | [WO-ITEM-12-007-C](./work-orders/WO-ITEM-12-007-C.md) | `ready` | `done` |
| 12D | [WO-ITEM-12-007-D](./work-orders/WO-ITEM-12-007-D.md) | `ready` | `done` |
| 13 | [WO-ITEM-12-010](./work-orders/WO-ITEM-12-010.md) | `ready` | `done` |
| 14 | [WO-ITEM-12-011](./work-orders/WO-ITEM-12-011.md) | `ready` | `done` |
| 15 | [WO-ITEM-12-012](./work-orders/WO-ITEM-12-012.md) | `ready` | `done` |
| 16 | [WO-ITEM-12-013](./work-orders/WO-ITEM-12-013.md) | `ready` | `done` |
| 17 | [WO-ITEM-12-014](./work-orders/WO-ITEM-12-014.md) | `ready` | `done` |
| 18 | [WO-ITEM-12-015](./work-orders/WO-ITEM-12-015.md) | `ready` | `done` |
| 19 | [WO-ITEM-12-016](./work-orders/WO-ITEM-12-016.md) | `ready` | `done` |

`WO-ITEM-12-013` 已`ready / done / accepted`，Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/2`。`createM3PolicySourceV1` 只签发 `m3-policy-decision` handle。不 mint PolicyReceipt、不 apply Host lease、不写 composition。12-005 整页仍 blocked。

`WO-ITEM-12-016` revision 1 为 `ready / done / accepted`：M2 sandbox logical-lease leftover-pin。design=`ACCEPT 0/0/0`；implementation=`ACCEPT 0/0/0`。诚实 `osAdapter="none"` 后走 005-A/D `apply`/`assert`，不再 none→deny。compose `8/8` start `20/20`。persist identity `item-12-016-observe-1` VERIFIED 623-path digest `sha256:0214194447d7fb71c5d1a5ea4813c2ac849dfdc1dce8ab225dbccfce141f6253` sourceRevision `16620294d991f2eb8a03cdeba4a1a3bad458225e` scratch `/Users/yijunwang/code/prologue-rc-m2-016obs`：start=`kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE` attempt `m2.observe` rev 2 op rev 3 receipt `sha256:22e07298d2af42b04f9d8bed58c9ce25548d5487c331dccfedd435a5c66f886a`；`functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE` receipt `sha256:ab3a772f2689372bbc87ab804d1ca1000b4b69d0158dbc50bcda2cc5f6da496b`。不再是 015 `NETWORK_DENIED`。不解冻 12-005 / 007-B / 03-012。不把 none 写成 isolation。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-12-015` revision 1 为 `ready / done / accepted`：M2 sandbox honest-none leftover-pin。design=`ACCEPT 0/0/0`；implementation=`ACCEPT 0/0/0`。policy 一条已验收 network allow 后，`capabilities()` 诚实 `osAdapter="none"` 收成 authority `kind=deny`，不再 `SANDBOX_UNAVAILABLE`。compose `8/8` start `20/20`。persist identity `item-12-015-observe-1` VERIFIED 623-path digest `sha256:65a7d4a27ebeae7d187198167eab9feff10ddbf776fa11c7c054f0eb4df41253` sourceRevision `9462026b3bb5db93c759caa1deea3f4dbdffe070` scratch `/Users/yijunwang/code/prologue-rc-m2-015obs`：start=`kind=failed` `NETWORK_DENIED` attempt `m2.observe` rev 2 op rev 3 receipt `sha256:2fd7e39911aa0bf1d3ece08f4db97d22016975c415e0d0a5d3045fb947bb59d5`；`functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED` receipt `sha256:440763d9f71691a979477609db10fd5f61e393700509087b03fc38894503844f`。apply=0。不解冻 12-005 / 007-B / 03-012。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-12-014` revision 2 为 `ready / done / accepted`：M2 PolicyReceipt leftover-pin。design=`REJECT 0/1/1` → `ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/1`。composition `createPolicyReceiptService`；一律 in-memory Port，不 wrap Tauri Host、不改 Memory Host stub。空 rules default deny → `NETWORK_DENIED`。persist identity `item-12-014-observe-2` VERIFIED 623-path digest `sha256:9a4622c9098f23831f25440afe851031a67b56e37d26f95136dc889d5bd7ce47` sourceRevision `f584995fa9027cd7fdb10489f1c0dc51894952b4` scratch `/Users/yijunwang/code/prologue-rc-m2-014obs2`：start=`kind=failed` `NETWORK_DENIED` attempt `m2.observe` rev 2 op rev 3 receipt `sha256:2fd7e39911aa0bf1d3ece08f4db97d22016975c415e0d0a5d3045fb947bb59d5`；`functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED` receipt `sha256:440763d9f71691a979477609db10fd5f61e393700509087b03fc38894503844f`。wrap Host 的 `item-12-014-observe-1` 是 `attempt_prepare` recon，不是本条。不解冻 12-005 / 03-012。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-12-010` 已 `ready / done / accepted`：Policy 已从flat `domain/application/ports`重组为module-local `core/{domain,application,ports,index.ts}`、`adapters`与`testing`；外国production deep import、旧路径shim、core反向依赖和重复snapshot rule-set binding owner均为0。最终Policy + foreign consumer为`36 files / 427 tests`，strict、architecture、API baseline、RC build与clean-installed consumer通过；`permissions/testing`仍诚实unavailable，fresh scoped review Blocker/P1/P2=`0/0/0`。

`WO-ITEM-12-011` 已 `ready / done`：Policy R-C 把 core ExactRef 从 Admin consumer 收敛到 Kernel decoder/encoder；core 与 Policy-owned testing 的 `kernel/admin` import 为 0，Admin mutation/query/delete/snapshot/error 仍只在 adapter。topology `9/9`，Policy P0 两次 `28/355`，`ARCHITECTURE_VALID`。不闭合 AppData / R-F / M2，不解冻 `12-005` / `007-B` / `03-029`。下一刀仍是 AppData module-core closure。

`WO-ITEM-12-012` 已 `ready / done`：R-F Policy adapter 脱离 Host contract。Clock/Store 类型走 Kernel；Policy production 零 `host/` specifier。item-12/p0 两次 `29/356`，`ARCHITECTURE_VALID`。生产多节点 SCC 现为 `{agent,host,model,session}`。不解冻 005 / 007-B，不进入 M2。

`WO-ITEM-12-009-A-TOPOLOGY` 已 `ready / done / accepted`：relation与PolicyReceipt Rust topology gate只验证各自唯一capability、exact-four/exact-three、registry/full-ID配对及default ACL隔离，不再冻结外国owner增长后的全局计数；focused 20/20、workspace全绿（原有macOS Keychain 1项ignored）、fresh review Blocker/P1/P2=`0/0/0`，production零改动。

WO-ITEM-12-001 已 `done/accepted`：`policy-domain-v1` 五个pure domain module、`FX-ITEM-12-002` 24个closed case/8 mutants与exact七文件均已交付；最终focused 41/41、strict TypeScript、accepted owner regression 140/140及scoped diff全绿，复审Blocker/P1/P2为0。它只交付typed target/rule/matcher/total ordering，不交付最终allow/ask/deny、PolicyReceipt、Admin、Effect ledger或Host sandbox。Adeptify disposition为`借鉴`，本WO未复制vendor代码。

`WO-ITEM-12-001-A` 已 `ready / done / accepted`：纯 Domain `classifySandboxModeV1`（`read_only|workspace_write|danger_full_access`）。focused 8/8，001 回归 41/41，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-12-009`。不得把 12-005 / 12-009 / 07-009 标 ready。

`WO-ITEM-12-001-B` 已 `ready / done / accepted`：纯 Domain `classifyApprovalPolicyV1`（`untrusted|on_request|never`）。focused 8/8，001-A 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-12-010`。不得把 12-005 / 12-009 / 07-009 标 ready。

`WO-ITEM-12-001-C` 已 `ready / done / accepted`：纯 Domain `classifySecurityPostureV1`（`strict|auto|dangerous`）。focused 8/8，001-B 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-12-011`。不得把 12-005 / 12-009 / 07-009 标 ready。

`WO-ITEM-12-001-D` 已 `ready / done / accepted`：纯 Domain `classifyRuleActionV1`（`allow|ask|deny`）。focused 8/8，001-C 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-12-012`。不得把 12-005 / 12-009 / 07-009 标 ready。

`WO-ITEM-12-001-E` 已 `ready / done / accepted`：纯 Domain `classifyRuleSourceV1`（`managed|runtime|project|user`）。focused 9/9，001-D 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-12-013`。不得把 12-005 / 12-009 / 07-009 标 ready。

WO-ITEM-12-002 已 `done/accepted`：`policy-v1` pure application evaluator已交付fixed `hard deny → deny → ask → allow → default deny`、never ask→deny、bounded safe winner/explanation及closed 14-case/8-mutant oracle；focused `29/29`、WO-001 regression `41/41`与独立Sol终验全绿。它不交付profile/Admin/public、PolicyReceipt/approval ledger、Host或execution authority；下一顺序是闭合WO-003设计。

WO-ITEM-12-003 已 `done/accepted`：`permission-profile-v1` pure resolver交付 `strict/auto/dangerous → sandbox+approval+canonical rule-set refs`，focused `21/21`、accepted regressions `195/195`与独立Sol终验全绿。它不持有profile current/persistence，不实现Admin/public、rule resolution/evaluator、approval ledger或Host；下一顺序是闭合WO-004设计。

WO-ITEM-12-004 已`done/accepted`：exact四文件交付single-row aggregate `permission-rule-set` registration，14/14 fixture expected、8/8 behavioral mutants与额外Store/Clock hostile Proxy安全回归均通过；focused 23/23、strict、accepted owner regression 264/264及scoped diff全绿。实现复用ITEM-06 mutation/query/delete/no-active seams，无逐rule row、第二Store、public/profile/evaluator/approval/Host越界。

WO-ITEM-12-004-A已`done/accepted`：把ACT-004原先私有于Admin adapter的canonical definition serializer移回`policy/domain/rule-set.ts`唯一owner，并交付non-public SDK internal canonical bytes与direct content digest；Admin wire、codec与operation prefixes保持不变。Focused `9/9`、原Admin `23/23`、strict TypeScript与owner/source门全绿；fresh Terra额外验证hostile descriptor/Proxy `8/8`及真实snapshot/ledger DAG，Blocker/P1/P2=`0/0/0`。它已解除WO-009 `BLOCK-12-009-05`的definition digest半边；relation transaction半边已由accepted WO-ITEM-02-008-C与done/accepted WO-ITEM-12-009-A收口。迁移=`全新实现`、vendor copy=`0`。

WO-ITEM-12-008已`ready/done/accepted`：exact union20交付internal evaluate→Host issue/inspect/revoke、Host process-private authority table、TTL/restart/idempotency/capacity、独立receipt digest与closed safe error；它不签发approval grant/fence、不执行touch、不实现sandbox。最终TS focused 10/10、Rust authority 7/7、plugin 6/6、accepted predecessor 124/124、strict TypeScript、workspace all-targets与union20 diff全绿，fresh review Blocker/P1/必要P2=`0/0/0`。

WO-ITEM-12-009 parent 现为 `ready / done`：root `issue({compositionRef})` / `get({ref})` / `revalidate({contextRef,ref})`。`compositionRef` leftover 钉 `agent-resolution-receipt`，读 07-010 `getPermissionCompositionSlotsV1`（七键、`null` absent）；`character/skill/start === null` → 空 island / `startInputOverride=null`，**不等** ITEM-18/20 CRUD。`hostPhysicalCapability` 消费 02-028 `createHostPhysicalCapabilitySourceV1().current()`。current attach/replace 仍是 08-011 唯一写入；本页只 READ inspect（`contextRef.kind="agent-run"`）。candidate persist/get 走 009-D。unattached/replace leftover 钉 `PERMISSION_SNAPSHOT_SOURCE_STALE`，不是 integrity。`BLOCK-12-009-01/02/03/04/05/06` 已收口。**不得**把 `10-002` / `12-005` 整页标 ready。fixture `FX-ITEM-12-027` / `CTR-ITEM-12-031`。无 `009-E`。

WO-ITEM-12-009-A已`done/accepted`：它把accepted 008-C的optional exact4 Host/SQLite seam接成permission snapshot↔permission-rule-set relation Port，把CTR-ITEM-12-006改为required `referenceTruth`注入，并验证row+marker+edges+guard heads+receipts在一个`BEGIN IMMEDIATE`中all-or-none；typed get、reserved-kind fence、retained replay、legacy no-active compatibility、publish/delete race与descriptor-safe semantic graph均闭合。Official Vitest `65/65`、strict TypeScript、relation `18/18`、storage `6/6`、plugin `6/6`、PolicyReceipt `7/7`、Tauri relation `5/5`及workspace/fmt/scoped/public gates通过，fresh scoped review Blocker/P1=`0/0`。它关闭`BLOCK-12-009-05`，但不交付snapshot aggregate composition、context attachment/current、revalidate/handoff、release或GC；那些由 parent 009 `ready/ready` 领取 issue/revalidate（仍不 attach）。

`WO-ITEM-12-009-B` 已 `ready / done / accepted`：Domain `computePermissionSnapshotContentHashV1`，按 CTR-ITEM-12-011 已写死 preimage 出 content hash 与 `ref.id=hash`。focused 5/5，001-A 回归 8/8，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-016`。本刀不 issue / attach / revalidate。不得占用 `FX-ITEM-12-003`。不得把 10-002 / 12-005 整页标 ready。

`WO-ITEM-12-009-C` 已 `ready / done`：Domain persist-intent + exact-ref get。输出 `PublishedPermissionSnapshotV1` candidate，不 attach current，不调 Host。focused 7/7，009-B 回归 5/5，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-018`。不得占用 `FX-ITEM-12-003` / `FX-ITEM-12-017` / `CTR-ITEM-12-021`。不得把 10-002 / 12-005 整页标 ready。

`WO-ITEM-12-009-D` 已 `ready / done / accepted`：candidate persist/get。`bindPermissionSnapshotCandidateStoreV1` 调用 009-C compile/read + 009-A 形 Port，不 attach。parent issue/get 经本刀。focused 9/9，009-C 回归 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-023`。不得把 10-002 / 12-005 / 03-012 / 05-008 整页标 ready。

`WO-ITEM-12-009-HAND` 已 `ready / done / accepted`：Domain `validateVerifiedPermissionSnapshotV1`，闭集四键 `{schemaVersion,snapshotVersion,ref,hash}`。`hash` leftover 钉等于 `ref.id`，`ref.revision` leftover 钉 `1`。focused 11/11，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-024` / `CTR-ITEM-12-028`。独立复核 P1 已修。不是 revalidate，不是 current，不是 `009-E`。parent revalidate 必须调用本刀。ITEM-10 不得把本刀当 identity fact。不得把 10-002 整页标 ready。

`WO-ITEM-12-009-VIEW` 已 `ready / done / accepted`：Domain `validatePermissionSnapshotV1`，闭集五键，必须调用 009-B CAS `ref/hash`。focused 6/6，009-B 5/5，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-025` / `CTR-ITEM-12-029`。独立复核 ACCEPT，Blocker/P1=`0/0`。与 HAND 正交。不是 009-C get，不是 revalidate。不得把 10-002 整页标 ready。

`WO-ITEM-12-005-A` 已 `ready / done / accepted`：`BLOCK-12-005` apply 信封 Domain 半边。Domain 只编译 §4.1 五键闭集，不签发 lease，不发网。focused 8/8，12-001-A 回归 8/8，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-014`。不得占用 `FX-ITEM-12-003`。12-005 整页仍 blocked。

`WO-ITEM-12-005-B` 已 `ready / done / accepted`：revoke 三键 + 收窄 assert 五键 Domain。focused 10/10，005-A 回归 8/8，`ARCHITECTURE_VALID`。fixture `FX-ITEM-12-015`。不发明 digest，不写 `executorRef`，不领 02-016。不得把 12-005 / 007 / 008 / 03-012 整页标 ready。

`WO-ITEM-12-005-C` 已 `ready / done / accepted`：Host-private lease 表 + private `assert_active`。focused Rust 8/8，当时 `COMMAND_NAMES.len()==34`，`ARCHITECTURE_VALID`。不注册 JS command，不改 `lib.rs` / 34/11，不领 02-016 §4.3。fixture `FX-ITEM-12-017`。不得把 12-005 / 007 / 008 / 03-012 整页标 ready。

`WO-ITEM-12-005-D` 已 `ready / done / accepted`：lease 产品接线。`createTauriHostSandboxPort` + 四 command + `HostState` 挂 005-C 表。focused TS 14/14，005-A/B 18/18，adapter 14/14，Rust 10/10，plugin 8/8，protocol 3/3，`ARCHITECTURE_VALID`。accepted 拓扑现为 **38/12**。`osAdapter="none"`，无 path，无 OS isolation。不解 `BLOCK-03-012-02` 整行。不得把 12-005 / 03-012 / 13-004 / 10-003 / 27-008 整页标 ready。

`WO-ITEM-12-005-LIVE` 现为 `ready / done`：Domain `validateSandboxLeaseActiveFactV1`，闭集四键 `assert_active` fact，`status` 仅 `active`。fixture `FX-ITEM-12-026` / `CTR-ITEM-12-030`。不是 005-C wrap，不是 inspect 九键，不是 `005-E`，不是 `009-C`。不得把 12-005 / 13-004 整页标 ready。禁止占用 `FX-ITEM-12-003`。

`WO-ITEM-12-005-D` 已 `ready / done`：lease 产品接线。`createTauriHostSandboxPort` + 四 command + `HostState` 挂 005-C 表。02-016 §4.3 已领取并落地。产品测试拓扑 38/12；正式 accepted 投影待主 Session。fixture `FX-ITEM-12-019`。不得占用 `FX-ITEM-12-003` / `017`。不解 `BLOCK-03-012-02` 整行。12-005 / 03-012 / 13-004 / 10-003 / 27-008 整页仍 blocked。

WO-ITEM-12-005 已完成current-byte readiness审计，诚实终态仍为`incomplete/blocked`。005-A/B/C/D/LIVE 均 accepted。13-004 / 03-012 已消费 same-command `assert_active`。2026-08-24 M3 leftover-check **KEEP_BLOCKED**：仍否决 `005-E`（字母 E 仍空）、OS `sandbox-exec`、digest 预像与父页 ready。wrapping leftover-pin 当 isolation / 预像 / crate **过薄**。13-008-A Mock / 14-008 tool-search 不解本页。不得占用 `FX-ITEM-12-003` / `012-G`。不得把 12-005 / 007-B / 13-004 / 03-010 整页标 ready。

`WO-ITEM-12-007-A` 已 `ready / done`：ACT-007 的 MockPolicyEvaluator 半边。`bindMockPolicyEvaluatorV1` 调用生产 `evaluatePolicy`，与 `FX-ITEM-12-001` 矩阵同形。不写 `mock-sandbox-host`、不建 `crates/prologue-sandbox`、不声称 OS isolation。fixture `FX-ITEM-12-020`。focused `10/10` + parity `17/17` + 002 回归 `29/29`，`ARCHITECTURE_VALID`。007-B / 12-005 整页仍 blocked。不得把 12-005 / 03-012 / Host execute / 10-002 整页标 ready。

`WO-ITEM-12-007-C` 已 `ready / done`：ACT-007 的 MockSandboxHost 半边。`bindMockSandboxHostV1` 实现 `HostSandboxPort`；capabilities 与 005-D 同形 `osAdapter="none"`。clock / revoke / loseCapability 可注入。不建 crate，不标 007-B / 12-005 ready。fixture `FX-ITEM-12-021`。focused `14/14` + 005-D 回归 `14/14`，`ARCHITECTURE_VALID`。007-B / 12-005 整页仍 blocked。

`WO-ITEM-12-007-D` 已 `ready / done`：ACT-007 的 Mock policy+sandbox kit。`bindMockPolicyKitV1` 调用 007-A + 007-C，不重写。不建 crate，不标 007-B / 12-005 ready。fixture `FX-ITEM-12-022`。focused `9/9` + 007-A `10/10` + 007-C `14/14`，`ARCHITECTURE_VALID`。007-B / 12-005 整页仍 blocked。

WO-ITEM-12-007-B 页首仍 `incomplete/blocked`。2026-08-24 M3 leftover-check **KEEP_BLOCKED**：wrapping leftover-pin 当 OS isolation / `sandbox-exec` / `prologue-sandbox` 过薄。P0 Mock 已由 007-A/C/D 关。005-D / 007-C 诚实 `osAdapter="none"`。不得建 crate。不得把 12-005 / 007-B / 13-004 / 03-010 整页标 ready。

WO-ITEM-12-006的`ACT-ITEM-12-006-A` pure source已`done/accepted`：exact三文件交付`hard-deny-corpus-v1` domain-discriminated closed value、逐class normative semantics、guarantee-inclusive canonical digest、compile-time singleton current lookup（`sourceRef=null`）与descriptor-safe metadata query，给WO-009提供required version+digest。Process hard floor只保留current evidence支持的filesystem format、process amplification及明确no-shell eval bypass，普通inline code/recursive delete/remote pipe-to-shell不误标hard deny。最终focused `10/10`、accepted predecessor `82/82`、strict TypeScript与diff全绿；fresh Grok review发现的revoked Proxy `Array.isArray`泄漏已定点修复并通过最终相关门，Blocker/P1/P2=`0/0/0`。迁移分类=`借鉴`、vendor copy=`0`。`ACT-ITEM-12-006-B` Host integration仍`incomplete/blocked`：ITEM-13继续唯一拥有physical path truth，ITEM-03/Host继续拥有DNS/IP/redirect与transport，command executable/classifier也待owner冻结；只有owner证明class guarantee才可投影，catalog hit/null不是allow/deny或Host evidence。按JIT原则当前不创建空的006-B WO，exact facts、Host semantic digest与same-touch seam accepted后再登记。
