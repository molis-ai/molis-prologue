# WO-ITEM-02-033 — ITEM-02 Host 类型拓扑治理门纠偏

> 本页是 `fault-host.contract.test.ts` 与 `shared-kernel-type-owner.test.ts` 对 current accepted Host type-only topology 误报及 focused timeout 风险的唯一 correction 入口。只修治理 oracle，不修改 runtime、Port、Host 行为或 public surface。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / governance correction `02-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M2 correction` |
| 完成等级 | `功能可用`：两项 focused 治理门恢复 current accepted topology 的真实回归保护；单 worker串行运行，只有真实 TypeScript declaration emit所在的Phase B使用局部15秒measured test budget |
| 已完成前置 | `WO-ITEM-02-010`、`WO-ITEM-02-026` 及后续 FileWrite / AuthorizationGrant / Command Host topology implementation 均已 accepted |
| 迁移分类 | `N/A / test-only correction`；不复制 Adeptify 或第三方源码，vendor-in=`0` |

**完成说明（2026-08-24）：** Host type-only闭集、FaultHost exact model dependency与负向mutation均恢复；production全树从四次降为一次，repeat/concurrency迁入窄synthetic corpus并保留mutant杀伤。重复TypeScript diagnostics已移除，compiler-heavy Phase B使用唯一局部15秒test budget。focused连续三次5/5、strict TypeScript、diff与fresh review通过，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

修复三个同源稳定失败和 fresh review 的两项 P1：

1. Shared-kernel CASE-02 报 `host/contract.ts|host|type-import`。oracle 只冻结到旧五条 Port import，未收纳后续已验收的 `FileWritePort`、`AuthorizationGrantPort`、`CommandPort` type-only composition。
2. FaultHost Phase A legal import graph helper count从 `0` 变为 `1`，Phase B 因同一 `ASSERT-12` unresolved。递归扫描经过 accepted `host/contract.ts` 后到达 `model/ports/model-network-host-port.ts`，旧分类却把它误计为第四个 FaultHost helper。
3. FaultHost accepted candidate 已存在，历史 `@ts-expect-error` 变为 TS2578。
4. Shared-kernel CASE-02 对约 959 个 production source 连续扫描四次，在 hard 30 秒附近不稳定。
5. FaultHost exact model suffix缺少可达未知 `model` sibling 负向图，不能证明未来放宽成整个目录豁免会被杀死。

完成后只执行一次 production 全树验收，重复/并发证明迁到窄 synthetic corpus；FaultHost 同时接受 exact model-network Port并拒绝可达未知 model sibling。产品 source、fixture、public API 与 runtime 行为零变化。

## 2. 必要背景与系统边界

`ExactRef` / `OwnerScope` 的唯一 declaration owner仍是 `kernel/identity.ts`；`host/contract.ts` 只做 type-only compatibility re-export及已验收 Port composition。current 三条新增 import来自 accepted FileWrite、AuthorizationGrant、Command Host topology implementation，均未给 `PrologueHost` 增加 field，也不产生 runtime edge。

FaultHost candidate 的 exports、八个 point、状态机、pass-through、12-row fixture、companion inspection和7个 mutants均未失败。误报只来自 ASSERT-12 reachable-module classification。`model-network-host-port.ts` 已是 accepted `host/contract.ts` 直接 type dependency；其他 `model/**` 不是自动合法 helper。

非目标：不新增 Host field、Port、capability、command、FaultHost point/helper；不改 Item Contract/Behavior、fixture、package/API report、README、roadmap或 ox-check；不改global Vitest config/其他test timeout，不传CLI `--testTimeout`，不加sleep，不减少一次真实全树 owner scan，不用目录级 `/model/` 豁免或删除 declaration emit/负向断言制造通过。

## 3. 架构位置与调用链

```text
production packages/sdk/src（一次全树）
→ parse TypeScript records
→ sole ExactRef / OwnerScope owner
→ exact Host type-only import/re-export compatibility
→ runtime erasure

OS-temp canonical kernel + Host corpus
→ baseline repeat scan + two concurrent scans
→ same projection judge
→ honest equal
→ reordered determinism mutant / missing-record concurrency mutant rejected

FaultHost candidate import graph
→ accepted recovery / Host / kernel dependencies
→ host/contract.ts
→ exact model-network-host-port.ts accepted
→ reachable unknown-model-helper.ts rejected
→ ASSERT-12 fourthHelperCount remains zero only for accepted graph
```

测试文件仍是 oracle owner；production module不消费测试白名单或 synthetic facts。

## 4. 技术逻辑

### 4.1 Shared-kernel exact closure

在既有 `specifier → named binding` 闭集加入：

```text
../agent/ports/authorization-grant-port.js → AuthorizationGrantPort
../agent/ports/command-port.js             → CommandPort
../agent/ports/file-port.js                → FileWritePort
```

每条 import仍须唯一、type-only、无 default/alias；identity import/export保持 exact；其他 specifier继续 `type-import` fail closed；runtime projection保持空。

CASE-02 只对 production `SDK_SOURCE_ROOT` 扫描一次并运行完整 `assertCompleteMigration`。确定性与并发在 OS-temp canonical kernel + Host 两文件 corpus上运行：baseline、repeat和两个 concurrent结果均先过完整 migration judge，再由同一 projection comparator比较。反转repeat records必须得到 `scan-determinism`；从并发结果删除一条record必须得到 `scan-concurrency`。这两项证明排序/race变异仍被杀死，而不是把四次昂贵生产扫描改成无负向覆盖的一次扫描。

### 4.2 FaultHost exact reachable dependency

accepted suffix集合只增加 exact `/model/ports/model-network-host-port.ts`，不增加 `/model/` 前缀。Phase A 在 OS-temp建立两份真实可解析图：exact文件 helper count=`0`；同目录 `unknown-model-helper.ts` helper count>`0`。若未来改成目录级放行，后者必失败。原 unknown `fault-narrow.js`、同名 `fault-host*` sibling、7 mutants与 Phase B真实 candidate继续走同一 judge。

accepted candidate dynamic import前移除失效的 `@ts-expect-error`，保留 Phase A不执行该import的普通说明。

Phase B declaration erasure原先在 `noEmitOnError:true` 的 `program.emit` 完成诊断式 `.d.ts` emit后，又调用一次 `getPreEmitDiagnostics(program)`。profile 的一次失败样本为create `1.238s`、emit `2.167s`、重复diagnostics `8.001s`；其余11 facts合计约`0.35s`。本correction删除第二次全程序diagnostics，只消费 `program.emit(...).diagnostics`并继续要求declaration非空、exact六exports、public `PrologueHost` erasure；§7独立strict tsc仍验证完整类型图。不得删除 declaration emit、改用candidate自报或跳过diagnostic count。

删除重复diagnostics后，两次单worker样本的Phase B仍为`4.177s`与`6.318s`；剩余主要成本是不可删除的真实 TypeScript declaration emit，而不是产品deadline、fault schedule或Host timeout。故只给“validates the immutable FaultHost candidate against twelve independent facts”这一项显式`15_000ms` measured test budget：覆盖观测最大值并保留约2.37倍余量。它不改变任何行为判断、global config、Phase A/Shared-kernel timeout或CLI命令；若任一次Phase B超过15秒，仍必须失败并停止。

### 4.3 Exact allowlist

```text
packages/sdk/test/item-02/fault-host.contract.test.ts
packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-033.md
```

禁止修改任何 `packages/sdk/src/**`、fixture、dependency/lock、Item README、roadmap、contract/behavior、ox-check/ox-function-check或其他 Item。

## 5. Contract

### CTR-ITEM-02-001

**Surface：** existing `ExactRef<K>` / `OwnerScope` kernel declaration owner及其 source-only owner oracle；不新增 public export或 runtime value。

**输入 / 输出：** 一次 production TypeScript source tree与窄 synthetic corpus进入同一 owner/shape/projection judge；输出仅为测试通过或安全的相对路径 `OracleFailure`。

**稳定错误：** duplicate/shadow/shape/dependency仍使用 existing `declaration-count`、`declaration-owner`、`value-binding`、`field-shape`、`forbidden-dependency`；scan projection mutation新增 test-only `scan-determinism` / `scan-concurrency`。

**Mock / 消费方：** fixture `FX-ITEM-02-012` 与 ITEM-02 focused test消费；synthetic corpus只证明 scanner repeat/concurrency，不替代一次真实全树 owner evidence。

**版本：** Contract仍为 v1。改变 kernel owner、字段shape、runtime export或允许第二 declaration owner需要 ITEM-02 Contract review。

### CTR-ITEM-02-002

**Surface：** existing Host type compatibility与 test-only FaultHost oracle；不新增 Host field、command、capability、FaultHost export或package activation。

**输入 / 输出：** exact Host type-only import graph及 FaultHost reachable module graph进入 closed oracle；current accepted graph输出 helper count `0`，未知 reachable model sibling输出大于 `0`。

**稳定错误：** 未知 Host import继续 `type-import`；FaultHost product judge继续以 unresolved `fact:ASSERT-12` 拒绝非零 helper，runtime public error policy不变。

**Mock / 消费方：** Shared-kernel与FaultHost focused tests消费；Memory/FaultHost仍只提供 `securityEvidence="none"`，不能替代真实 Tauri/Host durability证据。

**版本：** Host protocol与FaultHost test contract保持 v1。放宽任意 model directory、增加 helper/output/activation或改变 point/state语义需要独立 Contract review。

## 6. 行为与边界

- production全树仍被真实读取、解析并完整验收一次；不会因性能修复丢掉新第二 owner、value shadow、非法Host import或runtime edge。
- synthetic repeat/concurrent scans无外部状态；每次使用独立OS-temp root，结束递归清理且路径前缀受限。
- FaultHost model mutation同样只写OS-temp；exact accepted module与未知 sibling都经实际相对import resolution可达，不直接调用predicate伪造结论。
- N/A secret/network/Clock/Host mutation：测试只读取source并写临时TypeScript文本，不持久化产品数据，不记录正文或绝对路径到OracleFailure。
- 并发仅测试两次read-only scan；无共享writer。失败可直接回退三文件diff，不需要数据恢复。

## 7. 验收

### 7.1 必跑命令

仓库根目录，均 expected exit `0`；focused不得传 `--testTimeout`，并固定单 worker、关闭文件并行。Phase B唯一局部15秒预算写在test declaration末尾，不由命令覆盖：

```bash
./node_modules/.bin/vitest run packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/shared-kernel-type-owner.test.ts --reporter=verbose --maxWorkers=1 --fileParallelism=false
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/test/item-02/fault-host.contract.test.ts packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
git diff --check
```

### 7.2 Definition of Done

- [x] FaultHost Phase A legal graph及 exact model-network graph helper count=`0`，可达未知 model sibling>`0`；真实 candidate为12/12 assertions、7/7 mutants、unresolved `[]`。
- [x] Shared-kernel CASE-02只执行一次 production全树扫描；synthetic repeat/concurrent诚实结果通过，determinism/concurrency mutants被同一 judge拒绝；CASE-03继续拒绝未知import。
- [x] `--maxWorkers=1 --fileParallelism=false` 下focused连续两次5/5；Phase B每次小于局部15秒budget，其他tests保持默认timeout且不使用CLI/global timeout放大；两文件strict TypeScript和`git diff --check`通过。
- [x] 产品source、fixture、public surface、README、roadmap与ox-check路径零修改。

验证结果（2026-08-24）：按§7.1 exact单worker命令连续运行两次，均5/5。第一次Phase B `1.284s`、Shared-kernel CASE-02 `3.210s`、命令wall `5.70s`；第二次Phase B `0.894s`、Shared-kernel CASE-02 `4.013s`、命令wall `5.78s`。两次Phase B均远低于局部15秒budget；Phase A与其他tests保持默认timeout，CLI/global timeout零修改。strict TypeScript exit `0`、`git diff --check` exit `0`。预算前证据保留为设计依据：一次Phase B `4.177s`通过、一次`6.318s`撞默认5秒。`check-docs`已越过本WO九章与两个CTR五字段检查，随后仅因本任务明确禁止修改README而报告 `ITEM-02 README未链接WO-ITEM-02-033`，并另报非本WO的ITEM-12未链接文件；这两项不由本allowlist修复。

## 8. 失败与恢复

若一次 production scan仍超时，不删除真实scan、不改其30秒budget；先报告文件规模与首个慢点。若两次exact串行focused任一次Phase B超过局部15秒、任一其他test失败或结果不是5/5，保留完整耗时并停止。若 exact import更新暴露真实第二 owner、runtime edge或FaultHost行为失败，停止本 correction，不继续加白名单。若未知 model sibling无法经真实graph被拒绝，回退 exact suffix改动并报告 ASSERT-12 blocker。

本WO没有产品副作用。测试失败只保留scoped diff供复核；rollback为回退本WO三文件，不删除用户数据、不改依赖、不提交Git。共享工作树其他Item或ox-check改动不属于本WO，保持未触碰。

## 9. 开工顺序

1. 复现两个 focused 文件原始3个失败，确认FaultHost runtime facts与kernel owner未损坏。
2. 冻结本WO `ready/ready`；先更新 exact Host/model闭集，再加入窄synthetic repeat/concurrency及可达未知model mutation。
3. 只给Phase B test declaration追加`15_000`；运行§7单worker串行focused两次、strict TypeScript与diff gate；任次超过15秒或其他test失败立即停止。
4. 交主Session fresh scoped review；执行者不改ITEM-02 README/roadmap，不提交commit。
