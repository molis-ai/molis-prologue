# WO-ITEM-01-025 R-F 全仓 consolidation Gate 证据

> 阶段 0 最后一刀：证明 GOAL.md §4.6 R-F 的零计数与全仓证据。不解冻 `WO-ITEM-03-029`，不进入 M2，不创建 `WO-ITEM-08-013`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-025` / `CTR-ITEM-01-039` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F 全仓 consolidation Gate` |
| 直接前置 | `WO-ITEM-03-036` 已切断 `{host,model}`；`WO-ITEM-01-028` revision 10 已`done/accepted`并关闭完整production source universe |
| 后继 | 不得解释为已进入 M2；Gate 通过后才允许重新审计 029 前置 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：全仓 Gate；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：R-F 证据全绿；不改变产品行为 |

## 1. 功能与目标

R-F 模块 core 与 Host-contract 环已收口。本刀只跑并锁住 Gate 证据，不新增 SDK 功能。

完成后：production source 只位于 architecture 声明的 owner/layer；未声明例外的 flat `domain/application/ports/other`、core 反向边、foreign core `domain/application` deep import、重复 canonical ExactRef decoder/validator、重复写 owner、生产多节点 SCC、旧路径 shim 和无 owner 顶层 abstraction 均为 0；architecture / write-owner / API Report / strict typecheck / RC / clean-installed 21-specifier consumer 通过。Host Tauri 实现 Agent/Policy/Session Ports 的单向边允许保留。

非目标：解冻 029、M2 新功能、public export、scanner exemption、兼容壳、把 Host feature Port 迁出 `host/tauri`。

## 2. 必要背景与系统边界

冻结基线：生产多节点 SCC 为 0；Host ↛ `model/`；Policy/Session production 零 `host/` specifier。Model adapter 可消费 Host-owned `SecureContentHostPort` 与 `host/errors`。本刀默认不改 production source；仅当某项零计数失败时，才改该零计数的直接 offender。

## 3. 架构位置与调用链

```text
packages/sdk/src/<module>/{core,adapters,extensions,public,testing}
scripts/{check-architecture,check-write-owners,generate-api-report,build-sdk-rc,test-clean-consumer}.mjs
tsconfig.typecheck.json
```

Gate 消费既有治理门，不新增 rule ID、scanner exemption 或第二份 architecture 矩阵。

## 4. 技术逻辑

Revision 3默认不再改production或治理算法，只消费accepted `WO-ITEM-01-028`：self-package由canonical entrypoint CLI plan解释；production owner/reachability只来自architecture §3.2 `RFProductionOwnership/1`；mutation authority由全量non-testing Program独立发现后与projection exact-one匹配。允许修改仅限本 WO、ITEM-01 README/roadmap与GOAL状态；任一Gate失败都停工回到对应owner WO，不在本聚合刀新增豁免或修补scanner。

禁止：public export、API baseline 无声明漂移、Host Rust、M2 WO、`WO-ITEM-03-029`、`WO-ITEM-08-013`、历史 accepted WO 正文。

## 5. Contract

### CTR-ITEM-01-039

- **Surface：** R-F Gate 完整零计数与既有治理 CLI。不是 package public。
- **输入 / 输出：** production source 图、architecture/write-owner/API/typecheck/RC/clean-consumer 现有输出。不新增 public 类型或错误码。
- **稳定错误：** 沿用既有 `ARCHITECTURE_*`、`WRITE_OWNER_*`、`API_*`、`BUILD_*`、`CLEAN_CONSUMER_*`。不新增产品错误码。
- **Mock / 消费方：** ITEM-01 governance tests + 本刀 topology；RC / clean-consumer 21 specifier。
- **版本：** Gate revision `3`。闭集扫描与 canonical architecture scanner 对齐八种 source extension、六种 dependency form；relative 与 `@prologue/sdk/*` self-package边只消费accepted canonical CLI plan；每production file exact owner/layout/reachability与全资源mutation authority只消费`RFProductionOwnership/1`及source-derived Program。把任一零计数改回非零、加shim/scanner exemption/第二owner truth为breaking。

## 6. 行为与边界

不改变 prepare/execute/persist/public capability。N/A：并发新语义、Host ACL、Provider 发网。Host Tauri 单向实现 feature Port 不是环，不构成本刀失败。

## 7. 验收

```bash
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/exact-ref-kernel.test.ts \
  packages/sdk/test/item-06/write-owner.test.ts \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs --verify-only
node scripts/build-sdk-rc.mjs --scratch '<fresh canonical repository-external root>' --build-id item-01-025-rf-gate
node scripts/test-clean-consumer.mjs --candidate-root '<same external root>' --candidate-build-id item-01-025-rf-gate --candidate-locator-ref '<builder stdout rcCandidateLocatorRef literal>'
```

topology：production source 使用 exact owner/layer allowlist；未声明例外的 flat production `domain/application/ports/other`、core 反向边、foreign core `domain/application` deep import、旧路径 shim 与无 owner 顶层 abstraction 为 0；生产多节点 SCC 为 0。testing只排除global `testing/**`或`RFProductionOwnership/1` declared root直属`<root>/testing/**`，unknown root直属与更深同名目录仍是production。parser 以对抗 fixture 覆盖八种 source extension、六种 dependency form、self-package deep import、non-literal fail-closed 与 layout mutation。ExactRef owner test 证明唯一 canonical decoder/validator；write-owner gate 证明重复写 owner 为 0。Gate topology 与 write-owner 跑两次。

## 8. 失败与恢复

失败只回滚本刀文档/topology 与零计数 offender，不加 shim 或 scanner exemption。需要改 public Contract 或 M2 时停工回设计。

## 9. 开工顺序

先锁 topology 测试，再跑 typecheck/architecture/write-owner/API/docs，最后 RC 与 clean-consumer。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO revision 1 已于 2026-08-27 完成实现与首轮本切片验收，但 A 级 Codex fresh scoped review 结论为 `REJECT`、Blocker/P1/P2=`0/3/0`。Revision 2 已补齐八种 source extension、六种 dependency form、阶段状态和第一层完整零计数，focused 两轮均 `20/20`，strict/static/API/docs/diff 全绿；fresh correction review 仍为 `REJECT`、Blocker/P1/P2=`0/3/0`。剩余三项Contract blocker已由`WO-ITEM-01-028` revision 8关闭：canonical entrypoint CLI self-package seam、每production file owner/reachability projection、全资源source-derived mutation authority；028 fresh Contract与最终implementation review均`ACCEPT 0/0/0`，focused `36/36`及static gates全绿。Revision 3现`ready / ready`，只重跑本页完整聚合Gate与fresh A级最终复核；不改production、不解冻M2/M3直到本WO accepted。

Revision 3首轮最终fresh复核为`REJECT`、Blocker/P1/P2=`0/1/0`：`WO-ITEM-01-028` scanner无条件跳过五个目录名，不能证明全部non-testing production source进入Program。当前回到`ready / blocked`，等待028 revision 9补齐枚举与对抗测试后重跑相关Gate；M2/M3继续冻结。

`WO-ITEM-01-028` revision 9 correction已`done/accepted`：五目录mutant、focused连续两次`37/37`、static gates与scoped review `ACCEPT 0/0/0`。本WO恢复`ready / ready`，只重跑final aggregate Gate与新的fresh A级终审。

Revision 3第二次final aggregate Gate、canonical RC与21-row clean consumer均全绿，但新的fresh A级终审为`REJECT 0/2/0`：legacy architecture scanner仍跳过五个production目录名；topology与mutation testing exclusion未绑定declared root，`rogue/testing/**`可逃逸。当前`ready / blocked`，等待`WO-ITEM-01-028` revision 10关闭完整source universe后再重跑final Gate；M2/M3继续冻结。

`WO-ITEM-01-028` revision 10已`done/accepted`：focused连续两次`39/39`、static gates与fresh scoped review `ACCEPT 0/0/0`。本WO恢复`ready / ready`，只重跑第三次final aggregate Gate、canonical RC、clean consumer与新的fresh A级终审；M2/M3仍冻结。

Revision 3第三次final Gate已完成：strict、`ARCHITECTURE_VALID`、write-owner `966/87/223`、aggregate `26/26`、Type Errors 0、API baseline `sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`、docs与diff全绿。全新canonical RC build=`item-01-025-rf-gate-r10`、locator=`sha256:d1b8d11b02d446e85f52ec0c4e9bc25d66d1bdafcb39f3f677a2075d89d6bcce`、manifest=`sha256:aade71799d1b9a786e54718047583f30bd2ae7adc65529b45d0a51e669b165c1`、tarball=`sha256:a82fbfc87586be524bbd1832ab057321d824eb9d04135fdf919fa9076051dbcd`；clean consumer 21 rows通过、network disabled、cleanup completed，receipt=`sha256:2e466ae6ec5dec6393bc90a9b1305ce94c5f79f52842e940028a65b750967b7c`。当前`ready/verifying`等待新的fresh A级最终验收；M2/M3仍冻结。

本轮fresh最终验收为`REJECT 0/1/0`，唯一P1是CTR-039/WO025自身仍混用revision 2、028 revision 9与宽泛testing排除。现已统一为Gate revision 3、028 revision 10和exact declared-root testing语义；实现、测试、RC与consumer证据未变化，等待新的fresh scoped final review。

Contract定点纠偏后的fresh scoped final review最终`ACCEPT 0/0/0`。本WO现`ready/done/accepted`，Stage 0 R-F Gate accepted；允许协调者切换到Stage 1并复核M2-A直接前置，本结论不替代任何M2实现验收。
