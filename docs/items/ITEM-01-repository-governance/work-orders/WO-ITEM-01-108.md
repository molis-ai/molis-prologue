# WO-ITEM-01-108 M2 / M3 里程碑真相与执行前沿纠偏

> 本 WO 只纠正当前阶段、OBS direct gate 与完整里程碑之间的事实关系；不借文档修改宣称任何尚未完成的产品能力。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-108` / `CTR-ITEM-01-124` / `BEH-ITEM-01-106` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无 |
| Design review | revision 1 `REJECT 1/5/2`；revision 2 `REJECT 0/2/0`；revision 3 fresh scoped A 级复核=`ACCEPT 0/0/0` |
| Implementation review | first review=`REJECT 0/2/0`；fresh correction review=`ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `里程碑事实恢复` |
| 前置 | `WO-ITEM-01-026`、`WO-ITEM-24-015`、`WO-ITEM-01-027`、`WO-ITEM-24-016` 均 `done/accepted`，且 current direct gates 已重跑 |
| 后继 | `WO-ITEM-01-109` M2 consumer-proof correction 的 JIT 设计，以及其发现的精确 owner WOs；01-109 在取得独立 consumer-owner authorization 前保持 blocked，M2 完成前不得恢复 Stage 3 实现 |
| 迁移分类 | `全新纠偏`；product/runtime code=`0` |

## 1. 功能与目标

当前事实源同时声称：阶段顺序是 `Stage 0 → M2 → M3 → Runtime Core`、M2/M3 milestone 仍为 `planned`，以及当前已进入 Stage 3。实际重跑 `verify-m2-gate` / `verify-m3-gate` 只证明各自 Node mandatory catalog 通过；两份 gate Contract 均允许 Host/Provider `not_run`，M3 还明确不声称 execute。真实 Elsewhere 仍使用 Adeptify，in-tree minimal-agent 也只做类型 smoke。

完成后，调度者从 roadmap 唯一实时状态只能得出一个结论：当前回到 Stage 1，M2 尚未完成；最近关键路径是从真实 tarball 重新证明现有 Model/Function/Session/AppData public chain，并补齐真实 Elsewhere consumer、Host/Provider 与 restart/recovery 证据。只有该证明暴露精确行为缺口时，才交给对应 owner WO 实现。Artifact exact10/exact11、Stage 3 Runtime Core、M8/M9 在此前保持等待。

非目标：不改 requirements、public/Port Contract、Runtime、Host、Provider、gate catalog/digest/wire、fixture expected 或消费者仓库；不把 `state=pass` 改写为产品完成；不撤销已经通过的 Node/direct-gate 代码验收；不制造新的 evidence 状态系统。

## 2. 必要背景与系统边界

证据必须直接来自 current source 与真实消费者：

1. `GOAL.md` 的 M2 退出门要求真实 tarball、可用 Model/Function/Session、失败与 crash/restart、真实 Host/Provider 条件证据以及 Elsewhere/FlyLeaf；M3 还要求真实 execute/receipt/reconciliation 与外部 minimal-agent 六场景。
2. current M2 direct gate 的 mandatory rows 全绿，但 `host-tauri` / `provider` 为 optional `not_run`；仓内 installed-consumer 测试直接 import source，clean consumer 只验证 package/entrypoint，不运行真实 typed Function 与 restart。
3. current M3 direct gate 的 mandatory rows 全绿，但 `WO-ITEM-24-016`、composition 与 example 均明确只到 prepared handle，不声称 execute/activate-turn/真实 Host。
4. Elsewhere current production import 与依赖仍为 `@adeptify/client-core` / `file:../adeptify/...`；FlyLeaf 同样未迁移。synthetic example 不能替代真实消费者。

根因不是 OBS judge 算错，也不是 roadmap 把 M2/M3 milestone 标成 completed；roadmap 的 milestone 表仍诚实为 `planned`。错误发生在 current-stage projection：它在前序退出门未满足时越到了 Stage 3，违反硬阶段顺序。修复因此只恢复状态与调度语义；产品缺口由后继 owner WOs 真实实现。

## 3. 架构位置与调用链

本切片属于 governance / release-state projection：

```text
GOAL milestone exit criteria
+ current direct-gate receipts
+ current public/composition/runtime behavior
+ real consumer source state
→ derive milestone verdict
→ roadmap current stage / executable frontier
→ JIT next-WO selection
```

`CTR-ITEM-24-022/023` 继续拥有 direct-gate receipt；本 Contract 只禁止协调者把其有限 `pass` 投影为完整 M2/M3 completion。roadmap 唯一记录实时 current stage 与里程碑状态；GOAL 只保存长期阶段顺序和退出门，不再保留竞争性的实时阶段声明。

## 4. 技术逻辑与控制顺序

1. 先保留 Stage 0 accepted；将唯一当前阶段恢复为 Stage 1 M2。
2. 明确 OBS-M2/M3 的 current `pass` 是 Node mandatory/direct-gate 结果，Host/Provider `not_run`，不能关闭 GOAL milestone。
3. M2/M3 milestone 表继续为 `planned`；M3、Stage 3、M8、M9 的产品实现受硬顺序阻塞。
4. 将当前直接前沿改为 M2 production/consumer closure。`01-026` 的代码、Node composition tests 与 checkpoint 继续是已验收实现基线；本 WO supersede 它对 `consumer_proven` / 完整 DoD 的投影：Elsewhere 两文件迁移、真实 typed consumer call、真实 restart、Host/Provider 与 M2 milestone 证据均撤销为未完成。`24-015` 继续只是已验收 direct gate。后继 `01-109` 必须补真实 consumer proof，并把任何精确产品缺口交回其 module owner。
5. exact10/exact11 决策保留为 Stage 3 future blocker，不删除、不选择任一方案，但从“当前直接前置”移出。
6. 重新机械计算 WO 总数与页首状态，禁止继续保留旧数字。
7. 不把真实消费者 dirty working tree 当失败或证据；只引用 tracked production dependency/import 事实。`01-109` 在取得独立、显式且绑定 repository、exact revision、write-set 与 expiry 的 consumer-owner authorization 前保持 blocked；授权后也只能在该 exact revision 创建的临时 detached worktree 执行，并始终清理。不得修改 live checkout，不读未跟踪文件、`.env` 或 Keychain。该授权与 M2 Elsewhere proof 单独拥有，不从 ITEM-30 或其他消费者切片推断、复用或覆盖。

## 5. Contract

### CTR-ITEM-01-124

- **Surface：** `GOAL.md` 阶段顺序/退出门、roadmap 顶部状态/里程碑表/current note、ITEM-01 README/plan/contract/behavior 与本 WO。无 SDK export。
- **输入 / 输出：** 输入 GOAL M2/M3 退出门、current direct-gate receipts、24-015/016 明示边界、真实消费者 tracked import/dependency 事实与机械 WO 页首状态；输出 roadmap 唯一 `Stage 1 / M2 incomplete` 调度结论，保留 Node direct gates=`pass`、M2/M3 milestones=`planned`，并把 Stage 3 exact10/exact11 留作 future blocker。
- **稳定错误：** N/A；这是文档投影。任何把 optional/not-run、source test、Memory Host 或 in-tree example 升格成完整 milestone 的文本都使本 Contract 不满足。
- **Mock / 消费方：** 调度者与后继 WO 消费该投影；Memory Host、source tests、in-tree examples 与 clean package import 只能保留其已证明范围，不能替代 Elsewhere、真实 Host/Provider 或 crash/restart。
- **版本：** `1`。改变阶段顺序、M2/M3 退出门、public Contract、release scope 或真实消费者选择必须另行设计并由一骏确认；本切片不做这些改变。

## 6. 行为与边界

### BEH-ITEM-01-106

Given OBS-M2/M3 current Node mandatory rows全pass，但真实 consumer、Host/Provider或M3 execute/recovery任一缺失，When重建execution frontier，Then current stage=`Stage 1 M2`、M2/M3 milestone=`planned`、Stage 3实现blocked；direct-gate pass事实原样保留。Given future完整M2与M3退出门均有直接证据，Then才允许另一个经复核的状态更新把当前阶段推进到Stage 3。

允许修改：

```text
GOAL.md
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-108.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改：`packages/**`、`scripts/**`、fixtures、24-015/016 historical Contract、requirements/architecture、其他 Item/WO、消费者仓库、API Report、package/lock、Git history。安全/并发/持久化/恢复均 N/A：本切片无 runtime I/O 或状态机。

## 7. 验收与 Definition of Done

1. roadmap 是唯一实时状态 owner并记录 current stage=`Stage 1 M2`；GOAL 不含竞争性的实时阶段声明，Stage 3 只作为 future blocked stage出现。
2. M2/M3 milestone 均保持 `planned`；文本明确 direct-gate pass ≠ milestone pass。
3. 当前前沿要求从 tarball 重新证明现有 public chain，并列出 Elsewhere、Host/Provider、crash/restart 的缺失证据；只有证明发现精确行为缺口才新建 owner WO。M3 execute/minimal-agent 在 M2 后。
4. exact10/exact11 事实完整保留，但不再占用 current frontier。
5. 机械状态数字与全部 WO 页首一致：revision 2 开工态应为 `total=1517 / ready=1 / done=1188 / blocked=328`；最终 accepted 应为 `total=1517 / ready=0 / done=1189 / blocked=328`。
6. fresh scoped A 级 design/implementation review 均 `ACCEPT` 且 Blocker/P1=`0/0`。
7. 文档检查与 scoped diff 通过，随后创建只含 allowlist 的本地 checkpoint。

```bash
node scripts/check-docs.mjs
find docs/items -path '*/work-orders/WO-*.md' -type f | wc -l
awk '/^\| 执行状态 \|/{if (!seen[FILENAME]++) count[$4]++} END {printf "ready=%d done=%d blocked=%d\n", count["`ready`"], count["`done`"], count["`blocked`"]}' docs/items/*/work-orders/WO-*.md
rg -n "当前阶段|current executable buffer|M2|M3|Stage 3|exact10|exact11" GOAL.md docs/items/ITEM-01-repository-governance/roadmap.md
git diff --check -- GOAL.md docs/items/ITEM-01-repository-governance/README.md docs/items/ITEM-01-repository-governance/plan.md docs/items/ITEM-01-repository-governance/contract.md docs/items/ITEM-01-repository-governance/behavior.md docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-108.md docs/items/ITEM-01-repository-governance/roadmap.md
```

## 8. 失败与恢复

若 direct evidence 证明真实 consumer/Host/execute 已完成，则停止本纠偏并以该证据更新设计；若只是 Node/direct gate pass，则不得继续 Stage 3。文档改动可独立回滚，不影响 runtime。若后继需要改 public/Port、状态机、安全或消费者仓库，必须领取各 owner 的独立 WO，不得扩大本 allowlist。

## 9. 开工顺序

revision 1 design review=`REJECT 1/5/2` → revision 2 `REJECT 0/2/0` → revision 3 只允许独立授权的临时 detached worktree并改用first-status机械oracle → fresh A 级 design review → 串行更新 GOAL/ITEM-01/roadmap → 机械状态与 docs/diff 验证 → fresh A 级 implementation review → `ready/done/accepted` checkpoint → JIT 冻结 `01-109` 与最近精确 M2 owner WO。
