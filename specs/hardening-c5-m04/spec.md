# Spec：收紧两处硬边界——C5 符号链接 cwd 与 M04 非终态导入

> 落点：`host/`（Node `node-workspace.ts` + Tauri `workspace.rs`）与 `session/`（`session.ts` + `export.ts`）。
> 需求主人：`docs/product/requirements/modules/host/sandbox.md`（§17.2 每次都核、符号链接逃逸失败；§40 绕开 JS 也拒得住）、`docs/product/requirements/kernel/session/lifecycle.md`（事件账是真值）+ `session.ts:1191-1195` / `export.ts:148-153`“不半懂不懂地导进去”。
> 完成等级：功能可用（两处拒绝路径真实工作）+ 内部完整（回归不红、Tauri 同义）。

## 1. 背景目标

上一轮只读复核确认 6 项里 3 项是真问题、3 项是债。本刀只修生产路径上的 2 个真问题：

1. **C5**：授权根里的符号链接目录可当命令 `cwd`，进程跑到根外去，`Host 最终强制`不成立。
2. **M04**：`importSession` 把非终态事件账按 `completed` 落盘，`事件账是规范事实`不成立。

修完：越根 cwd 零进程、脏包进不来。两者都是“原来能过的现在明确失败”，调用方要跟着改，不是 SDK 放宽。

## 2. 当前行为与问题证据

**C5**（`packages/sdk/src/host/plugin/node-workspace.ts:290-318`）：
- `resolveForWrite` 只向上找最近已存在祖先 `realpath` 再核，`joined` 本身若是已存在的 symlink 目录，直接 `return joined`，不核。
- `node-processes.ts:165,175` 把它交 `spawn{cwd}`，系统跟链接走。复现：`createMutator({mode:"build"})` + `prepareCommand({executable:"pwd", cwd:"link"})`（`link→根外临时目录`），回执 `stdout=根外真实路径 exit 0`（见 `grok/path-log.md` C5）。
- Tauri `crates/prologue-host-tauri/src/workspace.rs:400-440 resolve_for_write` 同构，`lib.rs` 命令 `cwd` 调它。
- 读路径是安全的（`resolvePath:320-351 realpath(joined)+O_NOFOLLOW`），`..`/绝对路径也挡（`host/core/workspace-path.ts:6-29`），唯写/命令 `cwd` 漏最后一段。

**M04**（`packages/sdk/src/session/core/session.ts:1141-1147,830-835,1197-1202` + `export.ts:154-185`）：
- `terminalStateOf` 最后一条非终态直接 `return "completed"`，注释却写“把一本**已终态**账接过来（只在分叉和导入时用）”。
- `readExport` 只核版本+摘要，不核逐账是否终态；`importSession` 逐账调 `adoptRun`，脏包悄悄落成 `completed`。
- 对照：`fork.ts:213-219` 只搬 `replay()` 已提交账（终态），不走默认值；`conversation.ts:66-80 terminalOf` 无终态直接抛 `SESSION_HISTORY_UNAVAILABLE`（“history cannot be invented”）——本刀照这个先例做。

## 3. 范围与非目标

**做**：
- C5：Node `resolveForWrite` 补“`joined` 存在则直接核它本身”；Tauri `resolve_for_write` 同义；回归测试（symlink dir 当 cwd 被拒、盘上零改动；正常目录/子路径仍过）。
- M04：`terminalStateOf` 非终态抛错不再默认 `completed`；`readExport` 逐账校验（空账/非终态结尾 → `SESSION_EXPORT_INVALID`）；`adoptRun` 非终态 → `RUN_NOT_REPLAYABLE`；回归测试（脏包导入失败、空账失败、正常终态包仍过、fork 不受影响）。

**不做**：
- OAuth `postForm` 直连 fetch：test-only、无公开入口、无消费方，Q7 已裁决不动。真有 Node App 要用时再走 Host 出网闸（另起一刀）。
- Host 内 `Date.now/Math.random`：`live-tree` 明示允许落点，是可测性债不是违规。
- 拆 `chain.ts/session.ts`、搬配置默认：重构/整理，等 `computer-use` / `ask-user` 落袋。
- 逐段 `openat` 防换名竞赛、TOCTOU、DNS 重绑定：分册前提里本来就是“随真 OS 隔离一起做”，不在完成门内。本刀仍是 check-then-use，只是把最后一段的洞堵上。

## 4. 使用场景

1. 攻击/误配：授权根里有 `link→/tmp/outside`（或 App 误把用户家目录链进来），Agent 或 App 传 `cwd:"link"` 跑命令。修前：进程在根外执行，输出回 Run。修后：准备阶段 `ROOT_PATH_DENIED`，进程次数为零。
2. 正常：`cwd:"."` / 根内真实子目录 / 新建深路径（父目录还不存在）。行为不变，仍放行。
3. 脏包：Molis 或测试手造一个 `runs:[{events:[...无终态]}]` 的导出包调 `importSession`。修前：落成 `completed` 可回放。修后：`SESSION_EXPORT_INVALID`，零落盘。已落盘的脏数据重读走原 `replay` 口，不在本刀迁移范围内，失败即如实报。
4. 正常包：终态结尾的包导入、fork 继承已提交账，行为不变。

## 5. 方案与关键决策

**C5**：在现有祖先核之前加一段——`joined` 存在则 `realpathSync(joined)` 直接核 `inside(root)`，落在根外即 `ROOT_PATH_DENIED`；不存在才走原祖先逻辑（新建深路径仍可用）。返回仍是 `joined`（保持调用方可读路径，不改 `NodeProcesses`/`NodeMutation` 的使用方式）。Tauri 侧同义（`canonicalize(&joined)` 先核）。**不改** `resolvePath`（读路径已对）、`normalizeRelativePath`（`..` 已挡）。
- 为什么不是“返回 canonical”：`joined` 经核已在根内时，两种都安全；保持 `joined` 改动最小，`cwd` 显示仍是用户给的相对形。
- 为什么祖先逻辑保留：`src/new.ts` 这类父目录尚不存在的写入必须可用，删掉会误杀正常新建。

**M04**：`terminalStateOf` 去掉 `return "completed"` 默认，无终态即抛 `RUN_NOT_REPLAYABLE`（adopt 语义：只有已终态账可接）；`readExport` 逐 `run.events` 校验：非数组/空/最后一条非终态 → `SESSION_EXPORT_INVALID`（包自称完整会话但账不完整）。`fork` 不受影响（它只喂 `replay()` 已提交账）。错误码沿用现有两枚，不新增机器码。
- 为什么 `readExport` 也要拦：`adoptRun` 拦是第二道，包在 `importSession` 之前就该被认出来是坏包，和现有版本/摘要校验同一位置。
- 为什么空账也算坏：空账没有终态，落成 `completed` 同属编造；`replay` 对空账本就不可回放。

## 6. 输入输出与依赖

- C5 输入：`resolveForWrite(rootId, relativePath)` 的 `relativePath`（已 `normalizeRelativePath`）；输出：根内路径或 `ROOT_PATH_DENIED`，零进程。依赖：`realpathSync/existsSync`（已在用）、`inside()`（已在用）。`NodeProcesses` 经构造注入的 `resolve` 间接受益，无需改它。
- M04 输入：`adoptRun(ref, events)` / `readExport(value)`；输出：终态正常接、非终态明确抛。依赖：`isTerminalEventType`（`run.ts:56`，同模块内，`export.ts` 从 `run.js` 引，不新增跨模块边）。
- 不新增 Port、槽、配置、公开出口、存储形状。`live-tree` 层方向与跨模块边不受影响（`export.ts` 引 `run.js` 是同模块内）。

## 7. 文件/模块边界（只许动这些）

- `packages/sdk/src/host/plugin/node-workspace.ts`（`resolveForWrite` 一处）
- `crates/prologue-host-tauri/src/workspace.rs`（`resolve_for_write` 一处同义）
- `packages/sdk/src/session/core/session.ts`（`terminalStateOf` 一处）
- `packages/sdk/src/session/core/export.ts`（`readExport` 加逐账校验）
- 测试：`packages/sdk/test/workspace-root.live.test.ts`（或同级真实磁盘用例）+ `packages/sdk/test/session-lifecycle.live.test.ts`（或同级）加定向回归；Rust 侧若有 `workspace` 单测则同加，否则 `cargo check/test` 过即可。
- 不碰：`node-processes.ts`、`node.ts` 装配、`run.ts`、`fork.ts`、`conversation.ts`、OAuth、config、chain。

## 8. §3.7 四层与四问（简答）

- 硬边界：授权根由 Host 强制解析（C5）、事件账是规范事实不可编造终态（M04）。两者都不可配、不可插件关掉。
- 插件/可装配：无新增槽，不改 `SLOT_NAMES`；`host` 槽实现换的是哪台 Host，本刀两台同改同义。
- App 可配：无新增配置。`cwd` 仍由 App 传，校验结果不变“能传什么”，只变“越根的原来误放行现在拒”。
- 终端用户可调：无。人选目录、点批准仍归 App UI，SDK 只收已决定的输入。
- 四问：① 无第二家 App 要换的执行逻辑，不进槽；② 无新阈值清单档位；③ 不可配的是越根必拒 + 非终态不可落成完成；④ 用户在界面改的是选目录/批命令，SDK 只校验结果。

## 9. 验收标准

- C5-1（拒）：授权根内 `link→根外` 当 `prepareCommand cwd`，`ROOT_PATH_DENIED`，进程 spawn 次数为零，盘上零改动。Node 与 Tauri 同义（Tauri 以 `cargo test/check` + 代码同构验收，无桌面窗口不强求真机）。
- C5-2（放）：根内真实目录、新建深路径（父不存在）、`"."` 仍放行；读路径行为不变。
- M04-1（拒）：`events` 空 / 最后一条非终态的包，`readExport` 抛 `SESSION_EXPORT_INVALID`；直接调 `adoptRun` 喂非终态抛 `RUN_NOT_REPLAYABLE`；零落盘。
- M04-2（放）：终态结尾包导入成功可回放；`fork` 继承已提交账不变；既有 `session-lifecycle` / `fork` / `export` 相关用例全绿。
- 变异敏感（抽一条即可）：把 C5 新增的 `realpath(joined)` 核去掉 → C5-1 必须变红；把 `terminalStateOf` 默认改回 `completed` → M04-1 必须变红。

## 10. 验证命令

```bash
# 类型与结构门（必过）
pnpm exec tsc --noEmit -p tsconfig.typecheck.json
pnpm exec vitest run packages/sdk/test/live-tree.test.ts --reporter=dot

# 定向回归（本刀新增 + 相邻）
pnpm exec vitest run packages/sdk/test/workspace-root.live.test.ts packages/sdk/test/session-lifecycle.live.test.ts --reporter=dot

# Rust 同义（workspace.rs 改动）
cargo check -p prologue-host-tauri
# 若有 workspace 单测则再跑：cargo test -p prologue-host-tauri workspace

# 全量（收尾，允许基线网络失败项如实保留、不顶替）
pnpm exec vitest run packages/sdk/test --reporter=dot
```

## 11. 假设与开放问题

- 假设：check-then-use 的 TOCTOU 仍在前提外（逐段 `openat` 随真 OS 隔离），本刀只关最后一段语义洞。
- 假设：此前已落盘的脏数据（非终态却记成 `completed`）不在本刀迁移范围；重读失败即如实报，由 Molis 消费侧决定丢弃或重跑，不在本刀静默修。
- 开放：Tauri 真机窗口验收（本仓无窗口）留给消费 App 联合验收，本刀以 `cargo` + 代码同构为证，不宣称桌面完成。
- 开放：OAuth 是否推翻 Q7 走 Host 出网闸，另起一刀裁决，不在本刀。
