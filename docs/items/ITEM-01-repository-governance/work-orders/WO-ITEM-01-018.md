# WO-ITEM-01-018 Versioned bootstrap lock re-anchor

> 本 WO 是 F-13 / P3 bootstrap correction 的唯一需求书。它恢复 current committed lock 的 BuildInput gate，同时保留 raw anchor、semantic validator、path/race guard 与 bounded error 的 fail-closed 能力；不修改 lock 或以 current bytes 自生成 expected。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-001` correction |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance correction` / `M1` |
| 直接前置 | accepted `WO-ITEM-01-001`、`WO-ITEM-01-002-A`；current committed `pnpm-lock.yaml` |
| 后继 | `WO-ITEM-01-006` BuildInput consumer、CI `verify:bootstrap` |
| 迁移分类 | `全新实现`：修正 Prologue 自有 bootstrap anchor/test harness；Adeptify 与第三方 vendor-in=`0` |
| 冻结设计版本 | ITEM-01 plan/contract `1.0.0-rc.32`、behavior `1.0.0-rc.26` |
| 完成等级 | `功能可用`：current bootstrap module/CLI 恢复绿色，wrong input/path/race 仍稳定拒绝；不代表 package install、RC build 或 publish 已完成 |
| 验收状态 | `accepted`：focused 14/14、strict/checkJs、CLI text/JSON、docs、architecture与scoped diff通过；fresh review Blocker/P1/P2=`0/0/0` |

## 1. 功能与目标

把 `bootstrap-anchor-v5` 版本化升级为 `bootstrap-anchor-v6`。v6 对 current committed `pnpm-lock.yaml` 冻结独立 raw SHA-256 `sha256:96d437a13f3705e789e5260ffe6e2bfc2ea619806bcda4d8f46bc8d92fead67b`，并同步冻结其 current semantic shape：lockfile 9.0、`autoInstallPeers:true`、`excludeLinksFromLockfile:false`、唯一 root importer 的五个 exact devDependencies，以及唯一 `packages/sdk` importer 的 exact `@tauri-apps/api@2.11.1` dependency。

目标不是“读取当前文件后动态更新 expected”。生产 verifier 继续持有固定 literal anchor和 normalized-self anchor；测试继续持有另一份 literal oracle并独立复算 receipt。任一 raw byte drift仍在 semantic parser前拒绝；test-only re-anchor只用于证明 lock、manifest与toolchain semantic mutation实际到达对应 validator且必然失败。

同时修复三类测试假阴性/假阳性：mutation replace未命中造成 no-op；Git window probe 与相同 5 秒 outer watchdog竞争；deadline oracle依赖机器负载敏感的 `elapsed >= 1500ms`。v6 以 exact mutation precondition、相对 watchdog预算、probe-start marker及“产品在 outer watchdog前返回 bounded error”作为 oracle。

## 2. 必要背景与系统边界

2026-08-24 基线中 production/test仍 pin v5 lock digest `a2922f…`，current lock为 `96d437…`。`node scripts/verify-toolchain-bootstrap.mjs --verify-only` 稳定返回 `BUILD_INPUT_INVALID`；focused serial Vitest 13 cases中7个失败。失败包括 clean/bypass/process在 raw guard提前拒绝、lock mutation对旧 `packages/sdk: {}` 文本执行 no-op、两个 window probe未启动、deadline case在约几十毫秒提前拒绝。

非目标：不修改 `.npmrc`、root/package manifest、workspace、lock、toolchain、export manifest、`node_modules`、package manager安装状态、SDK产品代码、README、roadmap、ox disposition、Vitest config或release fixture；不改变 receipt schema、toolchain tuple、Git argv、2000 ms production timeout、错误码或 redaction。

## 3. 架构位置与调用链

```text
CLI / WO-006 caller
→ verifyBuildInput()
→ root/component/self guards
→ seven fixed raw anchors (v6 lock literal included)
→ package/workspace/lock/npmrc/tsconfig/rust/manifest semantics
→ current Node + two read-only Git HEAD probes
→ double canonical BuildInput + final full reread
→ bounded receipt or BUILD_INPUT_INVALID
```

`scripts/verify-toolchain-bootstrap.mjs` 是 production owner；`bootstrap.test.ts` 只在外部 `mkdtemp` repo消费它。测试自己的 literal digest、canonical JSON、external-candidate signer与probe脚本不能从 production import。所有 mutation repo均在 finally清理；production仍零写入。

## 4. 技术逻辑

production lock validator先验证 exact header/settings与唯一 importer order，再分别解析 root `devDependencies`和SDK `dependencies`。root必须等于五项 frozen tool dependencies；SDK必须恰有 `@tauri-apps/api`，specifier/version均为`2.11.1`。两 importer引用的 package/snapshot identities必须存在。wrong setting、missing/extra/duplicate importer/dependency、absolute/dot-dot/backslash key、malformed inline map、异常 indentation仍拒绝。

v6修改 production source后，normalized-self sentinel先置零，再用不复用 production helper的一次性 Node crypto oracle计算并只替换64位 lowercase hex；最终测试独立验证 sentinel count、expected与normalized digest相等。test external semantic candidate可自行 re-anchor/re-sign，但 helper必须先读取 original bytes并证明 mutated bytes不同、digest不同、target literal恰好一次；否则测试本身失败，不能把 no-op当 negative。

window probe等待预算从 production Git timeout推导，且小于 outer surface watchdog；若 validation先结算、marker未出现或预算耗尽，测试以 harness failure结束。deadline test保留一个会 `exec sleep 30` 的 exact Git shim，必须观察3次start marker、module拿到产品 error envelope、两个CLI无`ETIMEDOUT`/signal/null status；只要求三者在独立 outer watchdog前结束，不使用wall-clock下限证明产品 timeout。

允许修改：本 WO、ITEM-01 `plan.md/contract.md/behavior.md`、`scripts/verify-toolchain-bootstrap.mjs`、`packages/sdk/test/governance/bootstrap.test.ts`。禁止修改 README、roadmap、ox、七个 anchored inputs、fixture bytes、package/lock、生产SDK、其他 tests或配置。

## 5. Contract

### CTR-ITEM-01-004

**Surface：** build-time internal `verifyBuildInput()` 与 CLI `--verify-only [--json]`；无 public SDK export。

**输入 / 输出：** 七个 v6 fixed raw anchors、normalized-self、current Node与两次 Git HEAD → schema-1 immutable `BootstrapBuildInputReceipt`；lock semantic projection固定root五项dev dependency与SDK one exact dependency。

**稳定错误：** 任一 anchor、semantic、path identity、Node、Git timeout/signal/output、final reread或race失败均为无cause的`BUILD_INPUT_INVALID`；CLI stdout empty、stderr exact、exit 1。

**Mock / 消费方：** 外部temp Git repo、independent literal/canonical/hash oracle与exact shims；真实消费者为WO-006、root verify script和CI。

**版本：** receipt/BuildInput schema仍`1`；design anchor升级为`bootstrap-anchor-v6`。再次改变任一 fixed raw anchor或lock semantic shape必须新revision，不得静默自签名。

## 6. 行为与边界

- clean current tree的module、text CLI、JSON CLI通过且byte-stable；receipt只含安全identity。
- raw wrong lock/manifest/toolchain、re-anchored semantic wrong lock/manifest/toolchain、symlink/special/intermediate path与Git window mutation都在partial receipt前拒绝，production零写入。
- import-only与invalid argv仍在fs/Git前返回；package/compiler/Rust/Tauri probe count保持0，Git exact两次。
- same immutable external repo重复验证幂等；不同repo并行无共享cache/state。中断后只从新temp repo重跑。
- N/A durable recovery：verifier只读；测试temp cleanup不能改变先前verdict。
- 错误与stdout不得包含绝对路径、source body、shim stderr、secret-like marker或raw cause。

## 7. 验收

1. v6 POS独立重算七 raw digest、self和receipt；current lock SHA必须exact为`96d437…ad67b`。
2. raw mutation逐项拒绝；semantic lock/manifest/toolchain mutation先证明bytes/digest确实变化，再证明normal reject、only-target-validator bypass success。
3. current lock root/SDK importer正向通过；setting/importer/path/dependency/indent negative均拒绝。
4. window byte与parent-symlink mutation都必须观察ready marker、当前调用拒绝、显式恢复后新调用成功。
5. deadline三surface均观察shim start并由production error先于outer watchdog结算；wrong Git/output/signal仍bounded。
6. process/import/path/redaction/deep-freeze/canonical/reread/race regressions保持；fixture、lock、package与node_modules零漂移。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/bootstrap.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/verify-toolchain-bootstrap.mjs packages/sdk/test/governance/bootstrap.test.ts
node scripts/verify-toolchain-bootstrap.mjs --verify-only
node scripts/verify-toolchain-bootstrap.mjs --verify-only --json
node scripts/check-docs.mjs --verify-only
node scripts/check-architecture.mjs --verify-only
git diff --check -- <§4 exact allowlist>
```

Definition of Done：focused/strict/module/CLI/architecture/scoped diff通过；docs若只因主Session尚未链接本WO或并发ITEM-13 current link失败则精确报告；七 anchored inputs与fixture/package/lock/node_modules未被修改；actual diff只在allowlist；无commit。

## 8. 失败与恢复

若 current lock bytes与冻结SHA不符、semantic shape无法由现有parser无歧义表达、self独立复算不一致或测试需要修改anchored input，停止并回到Contract review，不生成第三锚或修改lock。mutation helper发现no-op立即作为test harness failure；不能删case或只更新expected。window/deadline失败先区分probe未启动、production未结算、outer watchdog触发或CLI产品错误，不用增加随机sleep掩盖。

补丁中断无durable状态；只保留allowlist内reviewable diff，从当前bytes重新独立签self并重跑。rollback只回退本WO scoped files，不触碰共享ITEM-13/ox或用户改动。

## 9. 开工顺序

1. 冻结baseline SHA、7 failures与current lock semantic projection，建立本WO和CTR/BEH revision。
2. 更新production fixed lock anchor/parser与v6 labels，独立重签self。
3. 更新test literal oracle；先让no-op mutation precondition fail，再修current semantic mutations、toolchain negative、window readiness与deadline oracle。
4. 跑focused/strict/module/CLI；独立复算self/raw/receipt并检查zero-write。
5. 跑docs/architecture/scoped diff，向主Session报告exact files、命令结果和外部current-link失败；不改README/roadmap/ox，不commit。
