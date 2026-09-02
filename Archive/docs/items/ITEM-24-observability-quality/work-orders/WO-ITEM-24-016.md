# WO-ITEM-24-016 OBS-M3 direct gate

> 本 WO 不实现业务能力，只对已验收 M3 装配产品做 requirement-aware、可重跑的直接检查。诚实范围是 prepared-handle composition（01-027 leftover-pin 08-016/14-013/12-013），不声称 execute、activate-turn 或全系统 Tool 集闭合。不得占用 `CTR-ITEM-24-022` / `BEH-ITEM-24-017` / `FX-ITEM-24-001`～`017`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-24` / `ACT-ITEM-24-016` / `CTR-ITEM-24-023` / `BEH-ITEM-24-018` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Contract review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `M3 release gate` |
| 前置 | `WO-ITEM-01-027` accepted |
| 后继 | 核心主链路完成裁决 |
| 迁移分类 | `全新验证`；vendor copy=`0` |

## 1. 功能与目标

执行并裁决 M3 的真实 public/package/composition 证据：`local_agent` thin `runtime.agent|{start}` / `runtime.tool|{prepare}` / `runtime.policy|{evaluate}`，以及全部已验收 M3 module source focused suites。输出单一 `pass|fail|not_run` receipt，防止用 type-only、Mock、source scan 或 M2 gate 冒充 M3 已完成。

## 2. 必要背景与系统边界

本检查消费当前代码、Git revision、命令结果与真实 consumer receipt，不复制 requirement 状态，不生成 evidence 目录。OBS owner 只验证 freshness、coverage 与红线；不修业务实现、不改 M3 factories、不把 Memory Host 当 Tauri。

01-027 已装配 prepared handle 纵切。OBS-M3 的 plan 句「Tool/Skill/Effect/Checkpoint receipt 链 exact」在本页诚实化为：对应 **已验收 source focused tests** 必须 pass，不是 public execute。invoke-skill 只验 20-011 target compile。Host command 增量仍为 0。

## 3. 架构位置与调用链

```text
current M3 requirements + accepted WOs (01-027 及全部 M3 sources)
→ run exact public/source/consumer/inspect/review commands
→ closed result rows
→ deterministic M3 gate receipt
```

不调用 `buildM2GateReceiptV1` / `judgeM2GateReceiptV1` / `M2_GATE_ROW_CATALOG`。不写 `verify-m2-gate.mjs`。

## 4. 技术逻辑

`scripts/verify-m3-gate.mjs` 是唯一 OBS-M3 writer。它冻结 21 行 command catalog，导出 pure `buildM3GateReceiptV1` / `judgeM3GateReceiptV1` / `planM3ConsumerLaunchV1` / `M3_GATE_ROW_CATALOG`，CLI 只跑相对 argv、读 current `git rev-parse HEAD`、把 closed rows 交给 judge。RC/clean-consumer 在 pinned Node 上真实 execFile：scratch 与 candidate-root 为 ephemeral 绝对路径，只出现在进程 argv，不得写入 receipt command。receipt 不含 stdout、secret、绝对路径或 mutable source hash。`receiptDigest = sha256(UTF8("prologue-m3-gate-receipt-v1\0") || houseCanonical({schemaVersion,revision,state,rows}))`。

每个 row 闭集九键 `{id,contractId,requirementId,command,kind,evidenceKind,result,revision,reasonCode}`。`contractId` 恰 `CTR-ITEM-24-023`。`result=pass` 时 `reasonCode=null` 且 `row.revision===receipt.revision`。任一缺失、失败、wrong revision、Mock-as-Host、workspace link、deep import、`local_agent` 的 agent/tool/permissions `facadeBound:false` 或未解释 smoke 均不能 pass。optional real Provider/Tauri 可为 `not_run`，但必须与 mandatory 证据分开。RC/clean-consumer 因 Node pin 不可用记 `not_run`/`TOOLCHAIN_UNAVAILABLE`，不得记 pass；launcher 能跑而 consumer 体失败记 `fail`。overall `state=pass` 当且仅当 mandatory 全 pass；mandatory 有 `not_run` 且无 `fail` 则为 `not_run`。

Node pin 与 24-015 同字面 `24.14.0`（toolchain 身份，不是复制 M2 catalog）。`RC_BUILD_ID="obs-m3"`。

冻结 catalog 声明序：

| id | kind | evidenceKind | command |
|---|---|---|---|
| `typecheck` | mandatory | static | `node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false` |
| `architecture` | mandatory | static | `node scripts/check-architecture.mjs --verify-only` |
| `write-owners` | mandatory | static | `node scripts/check-write-owners.mjs` |
| `docs` | mandatory | static | `node scripts/check-docs.mjs` |
| `composition` | mandatory | composition | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts --maxWorkers=1 --fileParallelism=false` |
| `loop` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/m3-agent-loop-source.test.ts packages/sdk/test/item-08/p0/start-agent.test.ts --maxWorkers=1 --fileParallelism=false` |
| `start-source` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/m3-start-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `policy` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/m3-policy-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `tool` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/m3-tool-broker-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `effect-chain` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/m3-prepared-effect-source.test.ts packages/sdk/test/item-10/p0/m3-authorized-effect-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `root` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/m3-authorized-root-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `checkpoint` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-16/p0/m3-checkpoint-source.test.ts --maxWorkers=1 --fileParallelism=false` |
| `invoke-skill` | mandatory | unit | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-20/p0/m3-invoke-skill-target.test.ts --maxWorkers=1 --fileParallelism=false` |
| `facade-bound` | mandatory | inspect | `inspect:m3-facade-bound` |
| `redline-deep-import` | mandatory | inspect | `inspect:deep-import` |
| `redline-workspace-link` | mandatory | inspect | `inspect:workspace-link` |
| `review-blocker-p1` | mandatory | review | `review:blocker-p1` |
| `rc-tarball` | mandatory | consumer | `node scripts/build-sdk-rc.mjs` |
| `clean-consumer` | mandatory | consumer | `node scripts/test-clean-consumer.mjs` |
| `host-tauri` | optional | host | `smoke:tauri-host` |
| `provider` | optional | provider | `smoke:model-provider` |

`inspect:m3-facade-bound` 只证明 `local_agent` requested 的 `agent|tool|permissions` 在 attach+M3 构造后 `facadeBound:true`；`finite_ai_workflow` 不得 facadeBound agent。不把 execute/activate-turn 当 inspect pass。

稳定错误码只复用 `M3_GATE_RECEIPT_INVALID`（本页唯一新码）。reasonCode 闭集与 24-015 同类字面（`FAILED`/`STALE`/`WRONG_REVISION`/`MOCK_AS_HOST`/`DEEP_IMPORT`/`WORKSPACE_LINK`/`FACADE_UNBOUND`/`MISSING`/`BLOCKER_OR_P1` / toolchain-not-run 族），不新增 `OBS_*`。

## 5. Contract

### CTR-ITEM-24-023

- **Surface：** `scripts/verify-m3-gate.mjs` 导出 `buildM3GateReceiptV1` / `judgeM3GateReceiptV1` / `M3_GATE_ROW_CATALOG`；CLI 写 stdout JSON。无 public SDK export。不得占用 CTR-ITEM-24-022。
- **输入 / 输出：** current Git revision、冻结 21 行 command/inspect/review 结果、`--review-blocker` / `--review-p1`。输出 closed `M3GateReceiptV1{schemaVersion,revision,state,rows,receiptDigest}`。`state=pass` 当且仅当 mandatory rows 全 pass、Blocker/P1=0、clean tarball 三 specifier implemented。
- **稳定错误：** `M3_GATE_RECEIPT_INVALID`。CLI `state=fail` 时 exit 1；`pass|not_run` exit 0。不新增 `OBS_*`。
- **Mock / 消费方：** focused `packages/sdk/test/governance/m3-release-gate.test.ts` / `FX-ITEM-24-018`。judge 接受完整 current pass receipt，拒绝 missing/failed/stale/wrong-revision/Mock-only/deep-import/workspace-link/facade-unbound mutants。Memory Host 不得当作 Tauri/Provider pass。不把 execute 行写成 pass。
- **版本：** `1`。改 catalog 行/闭集键/digest tag、把 optional Host 计为 mandatory pass、沿用旧 revision 结果、或声称全系统 Tool 集闭合为 breaking。

## 6. 行为与边界

允许修改：

```text
scripts/verify-m3-gate.mjs
packages/sdk/test/governance/m3-release-gate.test.ts
packages/sdk/test/fixtures/item-24/m3-release-gate.v1.json
docs/items/ITEM-24-observability-quality/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-016.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

禁止修改 M3 module sources、01-027 composition 公式、08-016 digest、`verify-m2-gate.mjs`、M2 fixture expected、CI/publish、Host ACL/`crates/**`。禁止占用 `CTR-ITEM-24-022` / `FX-ITEM-24-001`～`017`。禁止把 Mock 当 Host。禁止新增 execute/activate-turn 检查行冒充已实现。

## 7. 验收

fixture `{schemaVersion:1,fixtureId:"FX-ITEM-24-018",contractVersion:1,cases:[...]}`。至少：legal 21-row pass；missing row fail；failed row fail；stale row fail；wrong revision fail；Mock-as-Host fail；deep-import fail；workspace-link fail；facade-unbound fail；RC toolchain not_run → overall not_run 且不得 pass。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/m3-release-gate.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/verify-m3-gate.mjs
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
git diff --check -- scripts/verify-m3-gate.mjs packages/sdk/test/governance/m3-release-gate.test.ts packages/sdk/test/fixtures/item-24/m3-release-gate.v1.json docs/items/ITEM-24-observability-quality/README.md docs/items/ITEM-24-observability-quality/plan.md docs/items/ITEM-24-observability-quality/contract.md docs/items/ITEM-24-observability-quality/behavior.md docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-016.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

随后运行 M3 exact catalog 与 fresh A 级 review。overall receipt 在本环境允许 `not_run`（RC/clean-consumer toolchain、Host/Provider 不可用）；不得把 M3 milestone 标 completed 若 mandatory 非全 pass。

## 8. 失败与恢复

命令 crash/timeout 记 fail 或 not_run（仅 optional / toolchain）；不得沿用旧结果。修正业务后重新完整运行一次，不增设状态数据库。

## 9. 开工顺序

01-027 accepted → 冻结 exact command rows → Contract review → judge self-test → current run → review → `done`。当前 `ready / done / accepted`。修订 1 冻结 21 行 prepared-handle catalog 与 `prologue-m3-gate-receipt-v1`。Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/3`。overall receipt 本环境 `not_run`。
