# Wave 1 审查加固后交接与后续路线（含独立复查轮）

- **状态**：`handoff`（Wave 1 PR `#242` 已于 2026-12-08 合入 `main` `8993ecd15`；**下一会话首件事：执行 §3 Phase 0 独立冷启动复查轮**，再按用户拍板推进后续阶段）
- **依据事实源**：[`AGENTS.md`](../../AGENTS.md)、[`architecture.md`](../product/architecture.md)、[`harness-optimization-plan.md`](./harness-optimization-plan.md)、[`not-done.md`](./slimming-batch-113-work-swap/not-done.md)

---

## 一、双仓当前基线（2026-12-08）

| 仓库 | 当前 `main` | Open PR / 工作区 | 说明 |
| :--- | :--- | :--- | :--- |
| **`molis-prologue`** | **`8993ecd15`**（PR `#242` Wave 1，99 文件 `+9,684 / -1,145`，4/4 CI PASS） | 除本交接 PR 外 0 Open PR；仓内遗留 **45 个历史 `.claude/worktrees/*`** 待清理 | Wave 1 零破坏止血与真 Host 测试已全部合入 `main` |
| **`molis-work`** | **`377e2b9a1a`**（`#2779` 113.3 裁定） | 113.3 收尾全在 Work 侧，零 Prologue 冻结 | `vendor/prologue-sdk/` 仍锁在 **`cd6db35d22`**（Prologue `#240`，2026-12-06 打包），**尚未吃进 `#241` + `#242`** |

---

## 二、已闭环项（`#235`–`#242`，勿重复返工）

PR `#235`（全仓审计修复）、`#237`（等待盯步与不可信上限）、`#238`（存盘离池与 `RESOURCE_CAPACITY_FULL`）、`#240`（记忆上限可配）与 **`#242`（Wave 1 补完，`8993ecd15`）** 已关闭以下全部事项，并在 `8993ecd15` 上通过全量验证（TS `380/380` 文件 `6,276/6,276` 用例、Rust `217/217`、Host-Cage `118/118`、Clean Consumer PASS、Doc Links `423/423`、[`host-storage-full.live.test.ts`](../../evals/os-smoke/host-storage-full.live.test.ts) `2/2` 且 `0` 泄漏 RAM 盘）：

1. **安全底线与双 Host（`V-P0-01..06`、`RT-NEW-01`、`HS-09/14/20`、`V-P1-06/08`、`LIVE_PROCESSES`）**：
   - `V-P0-01`（护栏 #3）：`mcp/plugin/oauth-node.ts` 解除 `#235` 硬封私网回归，支持 `host?: ModelNetworkPort`（经 `mcp` 通道禁重定向）、`allowedPrivateHosts` 与尊重 `loopback: false`，`authorizationEndpoint` 放行 `http:`/`https:` 并拦危险 scheme；
   - `V-P0-02`：双 Host `searchFiles` / `workspace_search` 跳过硬敏感文件；
   - `V-P0-03`：新建/改名硬敏感路径与双 Host 前向 `lstat` 堵悬空中间软链，`changePath` 目标 `to` 进域预检与 `effect.subject`；
   - `V-P0-04`（护栏 #2）：双 Host 无条件绑定规范 AEAD AAD `prologue-record-v1\0${kind}\0${id}\0${version}`（零 `secure.v = 2`、零 `PRAGMA user_version`），Tauri 钥匙串按可信 `app.config().identifier` 隔离，`storage.rs` 密钥全量 `Zeroizing`（`HS-14`）；
   - `V-P0-05` + `RT-NEW-01`（护栏 #9）：将单次授权能力句柄 `WorkspaceGrant.ref`（每次独立随机 ID，防同目录双授权互相覆写扩权及旧句柄复活）与持久标识 `WorkspaceGrant.durableKey`（`input.id ?? root-${sha256(canonicalPath).slice(0,32)}`）解耦，贯通跨进程补丁/`changePath` 租约与跨重启路径长期授权；`node-lease.ts` 增加原子 `.lock` 串行与 stale 回收；
   - `V-P0-06`（护栏 #1）：`DEFAULT_DIAGNOSTIC_COMMANDS` 移出 `"cat"`，`mutate-contract.ts` 拦 `--no-index`/越根路径/缩写参数并注入 `-c core.fsmonitor=false -c core.hooksPath=/dev/null`（同时放行 `git diff main..HEAD`、`A...B`、`HEAD~1`）；
   - `V-P1-06`：MCP `tools/list` 全分页；`HS-09`：双 Host 进程回收清 `pid` 不误杀复用 PID（含 [`processes.rs`](../../crates/prologue-host-tauri/src/processes.rs) `try_wait` `EINTR` 重试）；`V-P1-08`：`closeInteractive` 排空后再终态；`LIVE_PROCESSES` 仅在有活进程时注册；`HS-20`：双 Host `model`/`mcp` 凭据分槽。
2. **核心引擎与工具笼（`V-P0-09..12`、`RT-NEW-04`、`V-P1-19`、`CE-05..11/17..19`、`#237` emoji）**：
   - `V-P0-09`（护栏 #7）：OpenAI/Anthropic SSE 解析器连续去重 `model-reported`（保 `A -> B -> A`）；
   - `V-P0-10` + `RT-NEW-04`：`board-open`/`await-commands`/`find-tools`/`surface-observe` 纳入 `ONE_SHOT_READS`，禁止流中途投机改盘；
   - `V-P0-11`（护栏 #6）：`code-mode.ts` + `recipe.ts` + `invoke.ts` + `loop-tools.ts` 端到端透传内层未知写至 `control.markReconcileRequired()` 并保留前序步骤回执，不退化普通 `read` 工具；
   - `V-P0-12` + `V-P1-19`：`ToolInvoker` `read` 路径补 `fireAfter`，所有 `await` 后与发布/截图前复查 `closed`，`replayKey` 移至 `tool-before` 改参后重算；
   - `CE-06..11/17..19` + `#237`：修 `control.ts` `receivingTail` 毒化与 `withdrawSteer` `interrupt`、`loop-reply.ts` 打断清 `continuedText`、`repair.ts` 禁执行正文裸 JSON、`session.ts` 异步后复查 `assertMutable`、`<injected>`/`<untrusted-page-content>` 转义、OpenAI 推理模型一律剥 `temperature`、`same-model-compactor.ts` 溢出分块与 UTF-8 字节计量、跨协议切换按目标协议解析默认参数、`agent-materials.ts` `maxUntrustedChars = 1` 遇高代理项防死循环。
3. **TaskBoard 与子代理（`V-P0-13..15`、`RT-NEW-02/03`、`V-P1-01/14..17`）**：
   - `V-P0-13`：`prune({ keepFinished: 0 })` 全量保护失败子步骤、含活尝试终态步、被等待步与悬空 `parent`；
   - `V-P0-14` + `RT-NEW-02`：`SubagentAuthority` 记录 `parentNode?`/`parentGeneration?`，修复父跑换步后权威校验与 `armBackgroundWake` 漂移；
   - `V-P0-15`（护栏 #5）：`settleEnding` 降级 `"blocked"` + `assemble-recovery.ts` 捕获启动期 `waits.check()` 瞬态抛错，同时保留对带未完子步骤父格挂 `armWait({ ends: true })`；
   - `RT-NEW-03`：T3b 顶层子步骤崩溃回交 `attempt.origin?.session` 并同步 `subagents.recordAuthority()`；
   - `V-P1-01` + `V-P1-14..17`（护栏 #8）：修 `"read-only"` 续跑误报、失败 `beginAttempt({ add })` 不误撤已有步、T3b 子代理 `board-open` 拆格死锁、`network.loopback`/`model` 保留、`projectedState` 不以 `reconcile-required` 遮蔽活子、`boards.remove` 拒删被跨板等待的板与 `reportsOf` 容错。
4. **域模块、装配、CI 与测试守卫（`F-04/08/09/10`、`OB-P1-10`、`AC-03..08`、`V-P1-02/07`、`TS-05/06/08`）**：
   - `F-04`（`byFingerprint` 按 Run 隔离）、`F-08`（护栏 #4，清 `#235` SQL 分类器 3 处误杀且零新绕过）、`F-09`（已知写库成功不误推对账）、`F-10`（`mutateBatch` 降至 1N 读/1N 授权）、`OB-P1-10`（`scope()` 归一化 + `actPicture()` 前记 `actions += 1`）；
   - `AC-03`（禁用 `model-protocol`/`tool-executor`/`collaboration` 全入口生效）、`AC-04`（`ScenarioPack` 仅剥离运行期 `resource.publish`/`parse`，保留 `resource.intake`）、`AC-06`（`discoverSkillsIn` 设 `{ observe: false }`）、`AC-08`（传播 `applyToolReadiness`）、`V-P1-02`（`webSearch` 迁入 `modelResponses`）；
   - 新增 5 份回归测试：[`wave1-engine-tools.test.ts`](../../packages/sdk/test/wave1-engine-tools.test.ts)（28）、[`wave1-taskboard-orch.live.test.ts`](../../packages/sdk/test/wave1-taskboard-orch.live.test.ts)（9）、[`wave1-host-security.live.test.ts`](../../packages/sdk/test/wave1-host-security.live.test.ts)（10）、[`wave1-domains-assembly.live.test.ts`](../../packages/sdk/test/wave1-domains-assembly.live.test.ts)（18）、[`wave1_security_host.rs`](../../crates/prologue-host-tauri/tests/wave1_security_host.rs)（9）；
   - [`live-tree.test.ts`](../../packages/sdk/test/live-tree.test.ts) 落地 TS AST 门禁封禁裸 `setTimeout` / `AbortSignal.timeout`；`.github/workflows/quality.yml` 补 `tauri*.ts`/`host/core/**` 触发 Rust 门禁；`tauri-contract.test.ts` 补全全部解码器；`plugin-install.test.ts` 改真实 `NodeHost` SQLite 权限留存测试；[`host-storage-full.live.test.ts`](../../evals/os-smoke/host-storage-full.live.test.ts) 补 `host.closeStorage()` 解决 RAM 盘泄漏。

---

## 三、Phase 0：对 PR `#242` 的强制独立冷启动复查轮（接手后第一步）

> **执行纪律**：由未编写 `#242` 的新冷启动视角（建议 `/swarm` 2–3 路只读红队并行）直接对照 `git diff 9b0653896..8993ecd15` 做对抗式证伪。**复查全程只读，不改源码、不提交、不动 `molis-work`**；若检出真缺陷，先单开 1 个小修 PR 清掉再进入后续阶段。

### 3.1 8 个定向对抗靶区（`R1–R8`）

| 编号 | 复查靶区 | 具体证伪目标 |
| :---: | :--- | :--- |
| **R1** | **AEAD AAD & Tauri 钥匙串隔离** (`V-P0-04`) | ① 核查双 Host 所有加密读写入口（含 `observations`/batch/restore）是否 100% 绑定同一规范 AAD；② 核查 Tauri 真实 `app.config().identifier` 与无头单测钥匙串 service/account 隔离无撞名；③ 确认无双轨版本兼容壳。 |
| **R2** | **`WorkspaceGrant.ref` vs `durableKey`** (`V-P0-05` + `RT-NEW-01`) | ① 验证同目录双授权（`read-only` + `workspace-write`）生成不同 `ref.id` 互不覆写 posture；② 验证传 `authorizeRoot({ path, id: "dir_123" })` 时 Node/Tauri/MemoryHost 三端均将 `durableKey` 设为 `"dir_123"`，跨进程租约碰撞且跨重启路径长期授权命中；③ 审查 `node-lease.ts` `.lock` 异常崩溃后 stale 回收有无死锁或误删活锁竞态。 |
| **R3** | **安全底线与防误杀** (`V-P0-01/03/06`、`HS-20`) | ① 尝试用新变体（如 `git -C /etc diff`、`git --git-dir=...`、`git diff -S`）击穿 `mutate-contract.ts`，同时确认 `git diff main..HEAD`、`A...B`、`HEAD~1`、`git status --porcelain` 全部放行；② 核查前向 `lstat` 在 macOS `/var -> /private/var`、多级不存在父目录新建与软链逃逸下无误杀/漏拦；③ 核查 MCP OAuth `host`/`allowedPrivateHosts`/`loopback: false`/`169.254.169.254`；④ 核查 `HS-20` 凭据分槽与 `molis-work` 现役模型/MCP 凭据命名 100% 兼容。 |
| **R4** | **核心引擎、流式与对账单链** (`V-P0-09..12`、`CE-06..19`、`#237`) | ① 端到端验证 `run-script`/`invoke-skill` 内层写抛 `EFFECT_RECONCILE_REQUIRED` 或 `TOOL_TIMEOUT` 时 `Run` 真进 `reconcile-required`、前序回执保留且普通 `read` 不受波及；② 核查 `ToolInvoker` 并发波下 `close()` 后绝对零 `ResourceStore`/`holdWindowPicture` 写入与改参后 `replayKey` 重算；③ 核查 `same-model-compactor.ts` 超长单条消息不死循环、`CE-19` `Symbol.for(...)` 不在克隆/序列化路径丢失、`maxUntrustedChars = 1` 遇纯 emoji / ZWJ 组合 emoji 有限终止且合法 UTF-16。 |
| **R5** | **TaskBoard & 子代理重启恢复** (`V-P0-13..15`、`RT-NEW-02/03`、`V-P1-01/14..17`) | ① 核查 `SubagentAuthority.{parentNode, parentGeneration}` 落盘 SQLite 重启读回后完整保留；② 核查 T3b 子代理在父步骤下拆子并 `board-open` 后能正常返回父格并 `board-report("succeeded")`，撤权时 `assertReachHeld()` 零漏拦；③ 核查 `projectedState` 在子任务真实停跑对账后正确投影 `"reconcile-required"`。 |
| **R6** | **SQL 分类器、记忆批改与装配** (`F-04/08/09/10`、`OB-P1-10`、`AC-03/04/06/08`、`V-P1-02`) | ① 用边界 SQL 正反用例再渗透（`CREATE FUNCTION ... AS $$ DROP TABLE $$`、`WITH ... DELETE`、`EXPLAIN (ANALYZE true)`、`SELECT * INTO` vs 合法 `SELECT a AS into`、`CREATE FUNCTION f(grant text)`、`EXPLAIN (ANALYZE false)`）；② 核查 `mutateBatch` 去重后并发 CAS 与 `C-09` 中途撤权；③ 核查默认全开零回归、禁用槽位零外部副作用、`ScenarioPack` 保留 `resource.intake`。 |
| **R7** | **`molis-work` 消费兼容性预演（只读）** | ① 逐行核查 [`public-api.snapshot.txt`](../../packages/sdk/test/public-api.snapshot.txt) 在 `9b0653896..8993ecd15` 的全部 diff；② 检查 `molis-work` 是否依赖已移出的 `"cat"`、旧错误形状或受 AEAD AAD / `HS-20` 影响的本地 Home 行为；③ 确认 `molis-work` 现役调用的 4 组 B5 内部 API 未被意外破坏。 |
| **R8** | **薄弱点复核与全量实跑** | ① 连跑 5–10 次 [`lease.rs`](../../crates/prologue-host-tauri/tests/lease.rs) 复核 `:584` 既有竞争时序抖动，决定是否顺手加固；② 实跑 `evals/os-smoke/host-storage-full.live.test.ts` 与 `computer-use.live.test.ts`；③ 抽检 5 份 `wave1-*` 新增测试确为真实行为断言（零假绿/剧场测试）。 |

### 3.2 Phase 0 实跑命令

```bash
git diff --stat 9b0653896..8993ecd15
git diff 9b0653896..8993ecd15 -- packages/sdk/test/public-api.snapshot.txt
node scripts/quality.mjs ts consumer docs rust host-cage
pnpm exec vitest run --config evals/vitest.config.ts evals/os-smoke/host-storage-full.live.test.ts
for i in {1..5}; do cargo test --manifest-path crates/Cargo.toml --package prologue-host-tauri --test lease --locked || break; done
```

---

## 四、后续工作路线图（Phase 0 通过后按序推进）

### 阶段 0.5：仓库卫生与活文档对齐（低风险小 PR）
1. 清理 45 个遗留 `.claude/worktrees/*`（先确认 0 脏改动再 unlock/remove）与历史 squash-merged 过期本地分支。
2. 如 Phase 0 复现 [`crates/prologue-host-tauri/tests/lease.rs`](../../crates/prologue-host-tauri/tests/lease.rs) `:584` 时序抖动，改为确定性同步原语加固。
3. 同步 16+ 处文档状态漂移：更新 [`taskboard-refactor.md`](./taskboard-refactor.md)（标记 `T1–T6` 已完成）、[`harness-optimization-plan.md`](./harness-optimization-plan.md)（补记 T6 `#229`、Wave 1 `#242`、C4 `MemoryMeta.appliesWhen` 与 C6 `PLAN_INVALID`/`PLAN_NOT_CONFIRMED`）、[`slimming-batch-113.md`](./slimming-batch-113.md) 以及 `composition`/`observability`/`effect-policy`/`hooks` README 与公开 JSDoc。

### 阶段 1（可选快车道）：`molis-work` 吃进 `#242` 加固包（须用户拍板）
- 零破坏性签名变更，一次性吃进 Wave 1 全部加固；在 `molis-work` 调用 `authorizeRoot({ path, id: dir_id })` 即可彻底兑现跨重启路径长期授权。
- 注意事项：因 `V-P0-04` 落地无条件 AEAD AAD，本地开发期旧 Home 需按发布前零迁移策略清空重建；换包前核实无测试/提示词依赖只读 `"cat"`。

### 阶段 2：Window B（`B1–B6` · 串行小切片 PR，对应下游 `62-0`，合完后再做一轮独立复查）
完整规格见 [`harness-optimization-plan.md`](./harness-optimization-plan.md) 窗口 B：
- **B1**：`openai-responses` 协议适配器、DeepSeek 工具轮 `reasoning_content` 回放、Anthropic `output_config`/`structuredOutput`/`parallelToolCalls`/`defer_loading`。
- **B2**：`read-resource`/`grep-resource`、80% 资源池自动 GC、`pinnedToolNames`、`apply_patch` 多段原子编辑。
- **B3**：持久化 `compaction-checkpoint` + 短期压缩 4 项内核升级（废除 `retained: true` 棘轮、窗口占比动态留尾、Cache-Safe 同前缀压缩、`beforeCompaction`）+ board-unaware `SessionObjective` 四态裁决 + `runtime.handoffSession({ from, idempotencyKey, boards? })` + `sessionSuccessor` 链 + `answerAndContinue()` + `continuationCoalesceMs` + `NodeAttempt` 只读回执索引 + `hand-off` `filterHistory` 晋升。
- **B4**：`SKILL.md` YAML Frontmatter & 内联正文通道、`FrozenCharacter.model` 路由、4 零触发 Hook。
- **B5（动刀前必先与 `molis-work` 对齐！）**：退役 `GoalRegistry`/`HeartbeatRegistry`；收窄全部 20 个泄漏 `Runtime` 门面与 `Session` 内部方法（**先为 `molis-work` 仍在活调的 `effects.*`、`delivery.{markDelivered,receiveInjection}`、`store.{commit,get,list}`、`memory.hydrate`+`candidates.settleInto` 敲定公共替代入口**）；延迟 `reviewRef`（`V-P1-66`）+ `PendingLedger.readByOrigin` 索引（`V-P1-63`）；将 `composition/core/` 越权持有的 7 套领域状态机下沉归位。
- **B6**：`after-write-check` 改 `resolveCheck(ctx)`、清理 `official.ts`、宽容 `ask-user`/`board-plan` 默认 `onFailure`、去二次回溯 `assertPatternIsSafe`、`subagent-authority` O(1) 化、`cacheRead` 定价/`priceEstimator`、`surfaces.limits` 进 `config["ui-control"]`。

### 阶段 3：Window C（`C1–C6` · 对应下游 `65-0`，合完后再做一轮独立复查）
完整规格见 [`harness-optimization-plan.md`](./harness-optimization-plan.md) 窗口 C：
- **C1**：macOS Seatbelt + Linux `bwrap`/`seccomp` 真 OS 沙箱（缺沙箱诚实标注 + 知情放行）+ **Windows 补齐**（原降级 P1 `V-P0-07`/`08`：Windows 编译、Job Objects 进程树强杀、`workspace.rs` `key_inside`）+ 干净包 `.d.ts` `tsc --noEmit`。
- **C2**：断网零代理 + 联网 CONNECT 域控隧道（兼容 VPN/Fake-IP，保 `169.254.169.254` 硬拦）+ Tauri 删 `.no_proxy()` 与补 `allowedPrivateHosts`。
- **C4**：`memory/` 深度瘦身——泛化 `tags` 替代 `facts` **及 `MemoryMeta.appliesWhen.{plugins,objectKinds,objects,goals}`**、删原型/getter 警察、去 `AuthenticatedEnvelopes` 证明仪式（保 WAL 失效 LRU 与 `HARD_SECRET_PATTERNS`）。
- **C5**：`lineage`/`input-queue` 每项独立行、`WaitRegistry` `{ kind: "session" }`、删 `BUILT_IN_ARTIFACT_TYPES`/`app-data` 原型警察与 `shapeVersion`/`function` 整数 `contractVersion`、开放直接幂等删除。
- **C6**：MCP OAuth `refresh_token` 落 Host 凭据槽（`destroy` 原子双删）、`listCredentials()`、`stderrCursor`、Tauri `resource.intake`/`watchWorkspace`/`openLog` + **Tauri 存储 IPC 改 base64 消 4× 膨胀（`V-P1-67`）**、`TYPESAFE_SYSTEMONE` 迁可插拔槽、单窗口 `ScenarioPack -> DynamicTool` 收口、删死 API 与死错误码（`lockOn`/`intoWaves`/5 旧码 **+ `PLAN_INVALID`/`PLAN_NOT_CONFIRMED` `AC-14`**；先改 `guardrail.ts:127` 内部哨兵再删 `GUARDRAIL_FAILED`）。

### 阶段 4：Later (`L1`)、[`not-done.md`](./slimming-batch-113-work-swap/not-done.md) 漏接债务清账与测试长尾
1. **`L1`**：`code-mode`/`skill/recipe` 收口、`delivery/` 终态保留治理。
2. **漏接债务裁决（逐项决定并入 Window B/C 或正式关闭）**：
   - 19 项单条坏行隔离恢复尾巴（`resources`/`goals`/`boards`/`waits`）；
   - `B-19`（`sessions.list()` 消 N+1 `openSession()` + FTS5）、`PS-10`（统一 `spawnProcess`/`ProcessHandle`）、`HP-33`（`@prologue/sdk/dev-check`）、`PS-16`（80 处 `ephemeral` 分支）；
   - `CE-28`（`C-05` 记忆超预算省略、`C-04` 嵌套规则根到叶叠层、80 字压缩来源截断可配）、`F-31`（`createBasicTextDocumentParser` `NaN` `maxChars`）、`HP-15/16/24`（MCP 无 `rootRef` / connect+idle 超时 / 自定义鉴权头 / 检查点懒加载淘汰）。
3. **测试长尾（`TS-09..18`）**：真 `NodeHost` 覆盖 T4/T5/T6/子树停写重启/真 SSE 取消/KV 缓存线级验证/MCP 注入隔离；修齐 `MemoryHost` 7 处可修语义漂移；加固 4 处弱测试（`model-catalog-audit.test.ts`、`system-tools-closed-set.test.ts`、`gate-closers.test.ts`、重命名假 `.live` `function-engine.live.test.ts`）并以行为测试替代 `reachability.test.ts` 子串搜索。

---

## 五、Phase 0 后待用户拍板的 3 个决策

1. **换包节奏**：Phase 0 通过后，是先让 `molis-work` 快车道吃进 `8993ecd15`（阶段 1，零破坏 + 接 `dir_id`），还是直接留在上游推进 Window B，等 `62-0` 统一换包？
2. **B5 4 组内部口替代方案**：在 Window B5 收窄门面前，先定 `molis-work` 仍在活调的 `effects.*`、`delivery.{markDelivered,receiveInjection}`、`store.{commit,get,list}`、`memory.hydrate` + `candidates.settleInto` 的公共替代入口。
3. **`not-done.md` 漏接债务取舍**：明确阶段 4 列出的漏接项哪些并入 Window B/C、哪些正式废弃。
