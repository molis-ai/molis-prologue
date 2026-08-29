# WO-ITEM-24-015 OBS-M2 direct release check

> 本 WO 不实现业务能力，只对 M2 已装配产品做 requirement-aware、可重跑的直接检查。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-24` / `ACT-ITEM-24-015` / `CTR-ITEM-24-022` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/4` |
| Milestone / 风险 / 完成等级 | `M2` / `A` / `M2 release gate` |
| 前置 | `WO-ITEM-01-026` accepted |
| 后继 | M3 实现队列 |
| 迁移分类 | `全新实现` |

## 1. 功能与目标

执行并裁决 M2 的真实 public/package/consumer/恢复证据，包括typed Model/Function、Session与AppData CRUD/query，输出单一 `pass|fail|not_run` receipt，防止用 type-only、Mock、source scan 或局部测试宣称 M2 已完成。

## 2. 必要背景与系统边界

本检查消费当前代码、Git revision、命令结果与真实 consumer receipt，不复制 requirement 状态，不生成 evidence 目录。OBS owner 只验证 freshness、coverage 与红线；不修业务实现。

## 3. 架构位置与调用链

```text
current M2 requirements + accepted WOs
→ run exact public/host/recovery/consumer commands
→ closed result rows
→ deterministic M2 gate receipt
```

## 4. 技术逻辑

`scripts/verify-m2-gate.mjs` 是唯一 OBS-M2 writer。它冻结 18 行 command catalog，导出 pure `buildM2GateReceiptV1` / `judgeM2GateReceiptV1` / `planM2ConsumerLaunchV1`，CLI 只跑相对 argv、读 current `git rev-parse HEAD`、把 closed rows 交给 judge。RC/clean-consumer 在 pinned Node 上真实 execFile：scratch 与 candidate-root 为 ephemeral 绝对路径，只出现在进程 argv，不得写入 receipt command。receipt 不含 stdout、secret、绝对路径或 mutable source hash。`receiptDigest = sha256(UTF8("prologue-m2-gate-receipt-v1\0") || houseCanonical({schemaVersion,revision,state,rows}))`。

每个 row 闭集九键 `{id,contractId,requirementId,command,kind,evidenceKind,result,revision,reasonCode}`。`result=pass` 时 `reasonCode=null` 且 `row.revision===receipt.revision`。任一缺失、失败、wrong revision、Mock-as-Host、workspace link、deep import、`facadeBound:false` 或未解释 smoke 均不能 pass。optional real Provider/Tauri 可为 `not_run`，但必须与 mandatory 证据分开。RC/clean-consumer 因 Node pin 不可用记 `not_run`/`TOOLCHAIN_UNAVAILABLE`，不得记 pass；launcher 能跑而 consumer 体失败记 `fail`。overall `state=pass` 当且仅当 mandatory 全 pass；mandatory 有 `not_run` 且无 `fail` 则为 `not_run`。

冻结 catalog 声明序：

| id | kind | evidenceKind | command |
|---|---|---|---|
| `typecheck` | mandatory | static | `node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false` |
| `architecture` | mandatory | static | `node scripts/check-architecture.mjs --verify-only` |
| `write-owners` | mandatory | static | `node scripts/check-write-owners.mjs` |
| `docs` | mandatory | static | `node scripts/check-docs.mjs` |
| `composition` | mandatory | composition | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-runtime-composition.test.ts --maxWorkers=1 --fileParallelism=false` |
| `model` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-call-production.test.ts packages/sdk/test/item-03/model-call-operation-ref.test.ts --maxWorkers=1 --fileParallelism=false` |
| `session` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/m2-session-source.test.ts packages/sdk/test/item-04/m2-session-recovery.test.ts --maxWorkers=1 --fileParallelism=false` |
| `function` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/m2-function-production.test.ts packages/sdk/test/item-05/m2-function-recovery.test.ts --maxWorkers=1 --fileParallelism=false` |
| `app-data` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-27/m2-app-data-source.test.ts packages/sdk/test/item-27/m2-app-data-recovery.test.ts --maxWorkers=1 --fileParallelism=false` |
| `installed-consumer` | mandatory | composition | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-installed-consumer.test.ts --maxWorkers=1 --fileParallelism=false` |
| `facade-bound` | mandatory | inspect | `inspect:facade-bound` |
| `redline-deep-import` | mandatory | inspect | `inspect:deep-import` |
| `redline-workspace-link` | mandatory | inspect | `inspect:workspace-link` |
| `review-blocker-p1` | mandatory | review | `review:blocker-p1` |
| `rc-tarball` | mandatory | consumer | `node scripts/build-sdk-rc.mjs` |
| `clean-consumer` | mandatory | consumer | `node scripts/test-clean-consumer.mjs` |
| `host-tauri` | optional | host | `smoke:tauri-host` |
| `provider` | optional | provider | `smoke:model-provider` |

## 5. Contract

### CTR-ITEM-24-022

- **Surface：** `scripts/verify-m2-gate.mjs` 导出 `buildM2GateReceiptV1` / `judgeM2GateReceiptV1` / `M2_GATE_ROW_CATALOG`；CLI 写 stdout JSON。无 public SDK export。
- **输入 / 输出：** current Git revision、冻结 18 行 command/inspect/review 结果、`--review-blocker` / `--review-p1`。输出 closed `M2GateReceiptV1{schemaVersion,revision,state,rows,receiptDigest}`。`state=pass` 当且仅当 mandatory rows 全 pass、Blocker/P1=0、clean tarball consumer current。
- **稳定错误：** `M2_GATE_RECEIPT_INVALID`。CLI `state=fail` 时 exit 1；`pass|not_run` exit 0。不新增 `OBS_*`。
- **Mock / 消费方：** focused `packages/sdk/test/governance/m2-release-gate.test.ts`。judge 接受完整 current pass receipt，拒绝 missing/failed/stale/wrong-revision/Mock-only/deep-import/workspace-link/facade-unbound mutants。Memory Host 不得当作 Tauri/Provider pass。
- **版本：** `1`。改 catalog 行/闭集键/digest tag、把 optional Host 计为 mandatory pass、或沿用旧 revision 结果为 breaking。

## 6. 行为与边界

允许修改：

```text
scripts/verify-m2-gate.mjs
packages/sdk/test/governance/m2-release-gate.test.ts
docs/items/ITEM-24-observability-quality/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-015.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改模块实现、fixture expected 以制造通过、CI/publish、M3 source。

## 7. 验收

judge self-test 必须接受完整 current receipt并拒绝 missing/failed/stale/wrong-revision/Mock-only/deep-import/workspace-link/facade-unbound mutants。随后运行 M2 exact commands、docs/architecture/API/diff 与 fresh A 级 review。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/m2-release-gate.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/verify-m2-gate.mjs
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
git diff --check -- scripts/verify-m2-gate.mjs packages/sdk/test/governance/m2-release-gate.test.ts docs/items/ITEM-24-observability-quality/README.md docs/items/ITEM-24-observability-quality/plan.md docs/items/ITEM-24-observability-quality/contract.md docs/items/ITEM-24-observability-quality/behavior.md docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-015.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

## 8. 失败与恢复

命令 crash/timeout 记 fail 或 not_run（仅 optional）；不得沿用旧结果。修正业务后重新完整运行一次，不增设状态数据库。

## 9. 开工顺序

01-026 accepted → 冻结 exact command rows → judge self-test → current run → review `ACCEPT 0/0/4` → 协调者串行把本 WO 标 `done/accepted` 并开放 M3 JIT。overall receipt 在本环境为 `not_run`（RC/clean-consumer toolchain、Host/Provider 不可用）；不得把 M2 milestone 标 completed。
