# WO-ITEM-03-024 Model input typecheck discovery correction

> 把 accepted Model input compile-time assertions 从 Vitest runtime suite 语义中分离，同时保证常规验证仍执行 strict TypeScript，并阻止未来空 runtime test 再进入 discovery。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 完成等级 | `P2 correction` / `功能可用` |
| 直接前置 | `WO-ITEM-03-009-A/B/C` 与 `WO-ITEM-05-006-C` 均 `done/accepted` |
| Contract / Behavior | `CTR-ITEM-03-080` / `BEH-ITEM-03-045` |
| 迁移分类 | `全新实现`；不复制 Adeptify 或第三方源码 |

## 1. 功能与目标

现有 `model-input-declaration.test.ts` 是 177 行 positive assignments 与 `@ts-expect-error` negative assertions，零 Vitest case；Vitest 4.1.10 将它纳入 runtime include 后稳定报 `No test suite found`。本 correction 保留全部 `TYPE-01～06` 与 `SMODE-TYPE-01～06`，只把文件改名为 `model-input-declaration.typecheck.ts`，交给 repository strict TypeScript 门，而不增加假的 `it()`。

用户结果：常规 Vitest discovery 不再因纯类型文件失败；完整 Vitest 验证会启用 typecheck pool，direct strict tsc 与治理 suite 也会编译同一文件；新增空 `.test.ts/.test.mts` 会被治理回归定位为具体路径。

非目标：不改变 `kernel/model-input.ts`、public/runtime产品行为、declaration schema、package/API Report、README、roadmap或 ox 文档；不修改 accepted 009-A/B 原始命令记录。

## 2. 必要背景与系统边界

三个 named declarations 的语义与物理 owner 仍分别是 ITEM-03 与 `packages/sdk/src/kernel/model-input.ts`。本任务只纠正 test artifact classification 与 repository verification：

- 方案 A（采用）：改为 `.typecheck.ts`，用独立 strict tsconfig、Vitest typecheck pool和治理 tsc 三处形成同一可执行门。
- 方案 B（拒绝）：只在 Vitest `exclude` 旧 `.test.ts`；它消除 discovery 错误却不能保证常规验证编译 assertions。
- 方案 C（拒绝）：加入空或无行为意义的 runtime `it()`；它混淆 runtime/type contract且不能证明 negative assertions 被 TypeScript 消费。

009-A/B 与 006-C 中的旧 `.test.ts` argv 是 accepted 历史证据，保持可追溯；从本 correction 起，当前可执行路径统一为 `.typecheck.ts` 与 `tsconfig.typecheck.json`。

## 3. 架构位置与调用链

```text
kernel/model-input.ts
  → model-input-declaration.typecheck.ts
      → tsconfig.typecheck.json → strict tsc
      → vitest.config.ts typecheck pool

packages/**/test/**/*.test.{ts,mts}
  → test-file-conventions.test.ts → each runtime file owns an it/test registration
```

允许修改：本 WO、原 declaration test 的 rename、`tsconfig.typecheck.json`、`vitest.config.ts`、新 governance test，以及必要的 ITEM-03 plan current-gate correction。禁止修改 production source、fixture、package/lock、README/roadmap/ox/API Report及其他 WO 状态。

## 4. 技术逻辑

1. Runtime Vitest include继续只接收 `.test.ts/.test.mts`；typecheck pool显式接收 `packages/**/test/**/*.typecheck.ts`并使用 root `tsconfig.typecheck.json`。
2. Typecheck config继承 `tsconfig.base.json` 的 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`useUnknownInCatchVariables`、`verbatimModuleSyntax`与`isolatedModules`，仅关闭 emit/declaration/source map并固定 Node types。
3. Governance suite以 TypeScript AST识别从 `vitest` direct/aliased import 的真实`it|test`注册并全量扫描 runtime suffix。Direct/modifier调用至少有case参数；`.each/.for`第一层只创建builder，只有`it.each(data)(name, fn)`这种直接调用builder结果的完整外层调用才算注册（modifier若存在，必须位于builder之前，如`it.skip.each(data)(name, fn)`）。裸`it.each(data)`、裸`test.each(data)`、builder后的member/helper访问或调用、零参数member call与未知helper都不能通过。
4. Governance suite枚举 `.typecheck.ts`、断言当前 target被glob覆盖，并真实执行 `tsc --project tsconfig.typecheck.json`；配置错到零输入时 tsc也必须失败。
5. 文件 rename不修改177行type assertions；任何 unused `@ts-expect-error` 或非法 positive assignment均令门失败。

## 5. Contract

### CTR-ITEM-03-080

**Surface：** repository-only test classification：runtime tests使用`.test.ts/.test.mts`且必须注册Vitest case；compile-time assertions使用`.typecheck.ts`并由`tsconfig.typecheck.json`覆盖。

**输入 / 输出：** 输入是 repository test files与strict TypeScript diagnostics；输出是Vitest runtime/typecheck结果和治理suite verdict，不产生SDK runtime value或产品状态。

**稳定错误：** 空runtime file由治理suite报告相对路径；类型关系漂移由tsc diagnostic/unused `@ts-expect-error`失败；typecheck glob为空由tsc配置错误失败。

**Mock / 消费方：** 消费方是常规Vitest、direct tsc、CI/维护者；AST sample只验证scanner正负/alias/table语法，不替代真实全树扫描与tsc。

**版本：** governance contract `1`；Model input/StructuredMode declaration schema仍为`1`且零行为变更。

## 6. 行为与边界

### BEH-ITEM-03-045

- Happy：常规Vitest把runtime suites与一份`TS` typecheck file分别发现；direct strict tsc exit 0。
- Negative：无`it/test`的`.test.ts/.test.mts`进入include时治理suite失败；type assertion失效时typecheck失败。
- Idempotency/concurrency：只读扫描与编译可重复；无Store、Clock、network、Host或共享状态。
- Crash/restart/recovery：进程失败只留下非零验证结果，无partial产品状态；修正文件/配置后重跑。
- Security：不读取secret/env/用户正文，不执行production副作用；scanner仅解析repository TypeScript source。

## 7. 验收

全部命令 `cwd=/Users/yijunwang/code/prologue`，expected exit `0`（docs gate在主 Session补README状态链接前允许精确报告该单一边界失败）。

```text
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/test-file-conventions.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --typecheck.only packages/sdk/test/item-03/model-input-declaration.typecheck.ts
node node_modules/vitest/vitest.mjs list --filesOnly
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
git diff --check -- <本WO exact allowlist>
```

Definition of Done：12组既有named type cases逐字保留；target不再匹配runtime include且被typecheck include命中；direct tsc、focused governance、Vitest typecheck-only、full discovery与architecture通过；治理scanner对当前全树零空runtime file，direct/alias/完整each positives为true，bare `it.each/test.each`、未调用member/零参数member、未知helper与dead-function negatives为false；无production/public行为或越界diff。

本轮验收结果（2026-08-24）：fresh review指出的bare builder误判已按AST registration语义纠正；governance `3/3`、target strict tsc及`--listFiles`精确命中、Vitest target typecheck、full discovery、runtime regression `24/24`、docs、architecture与scoped `diff --check`均通过。scanner样例同时证明direct/alias/完整`each`为true，bare `it.each/test.each`、builder member/helper、`extend`、零参数member与dead function为false。最终fresh review Blocker/P1/P2=`0/0/0`，本页accepted。

## 8. 失败与恢复

- Vitest typecheck pool无法稳定消费plain `@ts-expect-error`文件：保留rename与direct strict config，停止后报告exact runner差异；不得回退到假runtime case。
- Scanner对现有真实table/alias语法误报：先补AST root-call语法测试，再扩充最小解析；不得用文件名allowlist跳过。
- Strict compile需要放宽base选项、`skipLibCheck`、`any`或删除negative assertion：停止并回到Contract review。
- 回滚只涉及repository test/config/docs；不得回滚accepted kernel declarations。

## 9. 开工顺序

1. 先复现旧文件Vitest 0-test失败，并确认024编号、target与config无其他writer。
2. 创建本`ready / ready` correction WO；rename文件但不改assertion正文。
3. 接入strict config、Vitest typecheck pool与governance scanner/tsc regression。
4. 运行第7节direct、focused、discovery、docs、architecture与scoped diff；逐项记录结果。
5. 不自行更新README/roadmap/ox、状态或commit；把exact diff/results交给主 Session裁决与状态同步。
