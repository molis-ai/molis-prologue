# Prologue 第 113-7 批全量松绑、权限收口与 CI 瘦身合同

- **状态**：`planned`（2026-11-28 立项，对应消费 App Molis Work 决定 70 第 `113-7` 批；上游审计与施工基线为 `origin/main` `8c80bab3` / `@prologue/sdk@0.1.0-rc.4`，已含 PR `#140`–`#146`；不改变 [`requirement-order.md`](./requirement-order.md) 中既有 `[x]`/`[~]` 勾选状态，开工前切为唯一 `active` 短合同分波次推进）
- **所属队列与总则**：遵循 [`AGENTS.md`](../../AGENTS.md)（含 §3.5.1 五条硬安全底线与防线前移、§3.7 插件/装配/配置、§6.12 三问门槛/零死代码/废除机械行数锁）、[`GOAL.md`](../../GOAL.md)、[`architecture.md`](../product/architecture.md)、[`harness-optimization-plan.md`](./harness-optimization-plan.md) 与 [`requirement-order.md`](./requirement-order.md)；全部实现严格落在 [`packages/sdk/src/README.md`](../../packages/sdk/src/README.md) 封闭的 29 个 SDK 模块、4 个顶层入口及 `crates/prologue-host-{contract,tauri}/` 内，**不新增第 30 个模块**。
- **单次换包协同（`D-62`）**：本合同在 `molis-prologue` 主干一次性完成全 29 模块 + 双 Rust Crates 松绑、窗口 A 剩余未上项（`A1`/`A3` 与控制面/Tauri 真缺陷修复，**彻底删除 A4 过激熔断器**）与测试/CI 瘦身；经用户确认具名 `main` 提交后，消费 App Molis Work 在第 `113-7` 批执行**唯一一次 `vendor/prologue-sdk/` 换包**（同时吃进 PR `#142`–`#146` 与窗口 A，免除第 `91-2` 批重复换包）。

---

## 1. 用户与消费 App 完成后能做什么 & 六大系统性病灶

### 1.1 完成后的可观察结果

1. **只守 5 条不可退让的真安全硬底线（[`AGENTS.md`](../../AGENTS.md) §3.5.1）**，彻底拆除压在日常使用、编码与消费 App 接入上的无意义运行期拦截、6 套正则误杀、单向死锁、人工低硬上限与官僚仪式。
2. **目录极简两层模型 + `12 → 1` 权限门收口**：拆除叠在 OS 授权之上的 6 重目录仪式，将 Prologue 内部 12 处互殴的权限/拦截门收口为 **4 级 `effect-policy` 唯一评估 Port + 单一 `memory.authorize(req)`**，由消费 App `UnifiedPermissionService` 通过 1 个薄适配器一次性接通，大幅裁撤消费侧 34 个受迫胶水文件（~4,069 行）。
3. **热路径质变与真 Bug 清零**：落地 `B-17`～`B-22`、`D-62` 流式合并块追加写、`D-63` `invokeAll` 真并发波、`D-64` 独占本机记忆长连接 + 写代数缓存（`<5ms`）+ 坏行隔离、双端 `readBytes` 分块大读与 Tauri 滑动环形缓冲（解除 64 KiB 死顶）、移除 Tauri `.no_proxy()` 并放行回环无密码 Ollama。
4. **Zero Dead Code 与 CI 成本直降 75%–95%**：整删 11 个无权威礼仪/离线取证/墓碑整文件与 35–50+ 僵尸错误码；精简测试与门禁（26 删 + 97 TS / 3 Rust 改 + 104→~28 合并），废除机械行数锁并消除 436× `git show` 风暴；将 `.github/workflows/quality.yml` 重构为 `ubuntu-latest` TS 全核 ∥ 缓存 `macos-latest` Rust。

### 1.2 全仓审计定位的六大系统性病灶

| # | 系统性病灶 | 典型源码根因与表现 |
| :---: | :--- | :--- |
| **1** | **单机 SDK 强套银行级多租户对抗模型** | `memory/`（34 文件）、`host/plugin/node-storage-*` 与 Tauri `storage.rs` 把同进程可信 App 当作敌对攻击者：单次 `memory.recall()→toContextItems()` 跑 **9 轮鉴权 + 4 盘读**；SQLite 单读跑 **35+ syscall 且禁 WAL/禁 Windows/`.DS_Store` 锁库**；Tauri 每次翻页调 OS Keychain 给明文游标做 AES-GCM 加密；15+ 文件塞满原型/getter/未知键警察。 |
| **2** | **6 套互不兼容的正则/关键词“防泄密”疯狂误杀正常开发文本与 SQL** | `kernel/redact.ts`（拦 `api_endpoint`/`token_count`/`key_binding`）、`delivery/envelope.ts`（Agent 间发任何文件路径报 `DELIVERY_BODY_UNSAFE`）、`artifact.ts`（拦 `primaryKey`/`keywords`/`sortKey`）、`app-data/collection.ts`（拦 `tokenCount`/`maxTokens`）、`context/screening.ts`（炸受信任 `AGENTS.md`）+ `provenance.ts`（把源码 `<system>`/`[diagnostics]` 篡改全角）、`workspace/secrets.ts`（硬拒 `sk_test_`/`sk-`）、`memory/export.ts`（把 `src/app`/`CI/CD/release` 全抹为 `[redacted path]`）、`data-source/statement.ts` & `mutate.ts`（封杀 `SELECT replace()` 与全部 `ON CONFLICT DO UPDATE` UPSERT）。 |
| **3** | **到处都是“单向死锁 / 永久砖化 / 无核销出口”陷阱** | 无状态 `FunctionEngine` 模型超时永卡 `dispatched` 且无 `reconcile()`（`PL-07`）；`runtime/idempotency.ts` 失败即永久锁死且无 `release()`（`PL-04`）；`LocalQueue` 重启变 `reconcile-required` 无核销 API 永久锁键（`OM-O04`）；旧子会话被删永久砖化父会话（`OM-O02`）；慢工具超 `ttlMs` 后 `closeDispatch` 拒收口永卡 `unknown`（`HP-20`）；Tauri `.json.cas` 崩溃永锁记录（`HP-29`）；1 条孤立血缘边砖化 `createRuntime()`（`PL-24`）。 |
| **4** | **“硬编码微小常数 + 一错连坐全批”吞噬真实体验** | 47 系统工具写死 `timeoutMs: 30_000` 腰斩 10 分钟 `await-commands` 与正常构建（`T-01`）；双端 `readBytes` 写死 **64 KiB** 封杀图片/PDF（`HP-18`）；Tauri `BoundedStream` **64 KiB 生命周期硬顶**杀死桌面 stdio MCP（`HP-27`）；`invokeAll` 超 4 并发报错连坐取消（`T-04`）；`ui-control` 观察 10s 过期且 `scroll`/`hover`/`wait` 需审批（`PL-34`）；`ask-user` 7 重官僚校验拒 `camelCase`/`kebab-case`（`E-01`）；重复发两次 `"继续"`/`"ok"` 阻断续聊（`S-01`）。 |
| **5** | **12 处碎片权限门互殴、双层默认拒绝与“记住允许”失效** | Host、Tauri `HostGrants`、Workspace、Context、Tool、Effect-Policy、Agent、Memory、MCP、Orchestration、UI-Control、Data-Source 各自叠门；把 `web-search`/`fetch-page`/`command-stop`/本地只读全标 `mutate-external`；`sandbox-grant` 排在 `standing-approval` 之前令“记住允许”永不命中（`E-05`），PR `#141` 被迫跨 6 文件打 `OWNER_TOOL_ASK` `WeakSet` 补丁（`E-06`）。 |
| **6** | **规格边界与开发期契约混为一谈** | 未区分“安全硬底线”与“体验/开发期契约”，把大量应前移至 TypeScript 类型、构建 CLI 与开发期诊断的校验写进了运行时硬失败完成门（25 组规范根源见 §3.6）。 |

---

## 2. Pass 1 全量 Prologue 拍板与修复逐条映射矩阵

### 2.1 Bucket B 纯 Bug 与性能修补（`B-17` ～ `B-22`，含必补回归）

| 编号 | 核心问题与精确修复方案 | 落点模块与关键文件 | 必须补齐的回归测试 |
| :---: | :--- | :--- | :--- |
| **`B-17`** | `connectTimeoutMs`（默认 60s）被当整次流式请求总超时、收到响应头后未撤销，且退避重试 20ms 忙轮询 → 拆分为 `connectTimeoutMs`（建连+首包，收到响应头即 `clearTimeout`）+ `idleTimeoutMs`（两片之间最大静默）；Tauri 同步脱离整请求 timeout；重试退避改为 `AbortSignal` 瞬时取消 | `host/`、`model/`、`crates/prologue-host-tauri/`（`node-network.ts`、`node-outbound.ts`、`lib.rs`） | `model-timeout.live.test.ts`：`connectTimeoutMs: 150` + 20ms 返回头 + 持续 400ms 流式输出不被掐断；`model-retry.test.ts` 验证 `AbortSignal` 瞬时中断 |
| **`B-18`** | `workspace` `edit` 替换字符串被 JS `String.prototype.replace` 的 `$&`/`$1`/`$$`/`$'` 静默损坏，且多处命中缺少精确行号 → 改用 `slice()`/`split().join()` 免疫 `$` 特殊序列；支持 `replaceAll?: boolean`，非 `replaceAll` 多处命中返回精确行号列表 | `workspace/`、`tool/`（`mutate-patch.ts`、`system-tools-workspace.ts`） | `workspace-mutate.live.test.ts`：补齐替换串含 `$&`/`$1`/`$$` 零损坏及多处命中报行号回归 |
| **`B-19`** | `sessions.list()` 遍历全会话触发 N+1 次读盘解密 → 维护轻量会话元数据索引，列表查询直接读索引，打开 50 条会话列表零 `readSecure`/`openSession`；提供可选加密 FTS5 会话搜索 | `session/`、`host/`（`session.ts`、`metadata.ts`） | `session-metadata.live.test.ts`：50 条会话 `sessions.list()` 时 `storage.readSecure`/`openSession` 计数为 `0` |
| **`B-20`** | `LocalQueue` 及定时处存在 24.85 天（32-bit `setTimeout`）溢出、失败 0ms 立即重试风暴与外部条件队头阻塞 → `kernel/core/` 抽 `armBoundedTimeout` 修 `queue.ts:349`、`chain.ts:898`、`assemble-orchestration.ts:218,416`；`queue.ts` 失败改为指数退避（如 1s→4s→16s）与外部条件分道；补 `resolveReconcile` 解锁重启死锁（`OM-O04`） | `kernel/`、`orchestration/`、`effect-policy/`、`composition/` | `queue.test.ts`：断言指数退避、30 天超 32-bit 分段挂接与外部条件分道 |
| **`B-21`** | 双 Host `background` 128 FIFO 淘汰未读句柄，且 Tauri stdio 输出存在反压死锁风险 → 输出正文缓存与退出回执分离（淘汰旧正文绝不丢未读退出回执），Tauri stdio 全速抽干至滑动消费环形缓冲（`HP-27`）绝不反压卡死子进程 | `host/`、`orchestration/`、`crates/prologue-host-tauri/`（`node-processes.ts`、`processes.rs`） | `background-waits.test.ts` + Rust `tests/processes.rs`：保护未读句柄退出回执 + 大流量管道零反压 |
| **`B-22`** | `node-storage.commit()` 每次写盘调用 `clearAuthentication()` 清空全库认证缓存，且 `stableStringify` 重复序列化整段动态前缀 → `commit()` 精准仅失效本次写入的 `(kind, id)` 缓存项；`stableStringify` 仅冻结静态前缀缓存复用 | `host/`、`model/`（`node-storage.ts`、`node-indexed-records.ts`） | `host-storage.live.test.ts` & `host-indexed-storage.live.test.ts`：写 `(kindA, id1)` 仅失效该项，同库其他条目保持命中 |

### 2.2 Bucket A 全量 Prologue 拍板逐条映射（21 项）

| 编号 | 用户拍板与 Prologue 精确落点要求 | 关联二轮编号 / 关键位置 |
| :---: | :--- | :--- |
| **`D-04`** | 补齐已启用插件的原子原地升级能力（不再因启用态拒绝覆盖安装），保留版本回退与隔离态自救 | `plugin/core/`、`plugin-install.test.ts:292` |
| **`D-15`** | Git 技能/插件安装支持分支/标签/短 SHA 自动解析并锁定 40 位 SHA；文档正文正则扫描命中降级为醒目确认告警而非永久拒装；删除 `skill/plugin/git.ts` `NO_ENV = []`（保留 `SAFE_GIT_FLAGS` 同时透传 `PATH`/`HOME`/代理/`SSH_AUTH_SOCK`） | `PL-29`、`PL-30`、`skill-install.test.ts:51,122`、`plugin-install.test.ts:145,157` |
| **`D-19`** | 删除 Tauri Rust `.no_proxy()`（消除击穿代理与握手谎报 `proxy: "system"` 矛盾）；双端尊重系统代理与 `https://`/`socks5://`；增加显式 `allowedPrivateHosts` 放行自建局域网服务，仍硬守云元数据 `169.254.169.254` 与跨源去认证头 | `HP-21`、`HP-26`、`crates/prologue-host-tauri/src/lib.rs:1236-1241` |
| **`D-20`** | 放行工作区内安全 `rm`/本地脚本（如 `./scripts/test.sh`、`./node_modules/.bin/tsc`）与非密钥研发环境变量（`HTTP_PROXY`/`CARGO_HOME`/`GOPATH`/`VIRTUAL_ENV`/`SSH_AUTH_SOCK`/`PYTHONPATH` 等）；删除 `host-command-hard-deny.test.ts`（将 `sudo`/`mkfs`/越界删并入 `host-command-path.test.ts`）；修改 Rust `crates/prologue-host-tauri/src/processes.rs:888-902` 移出 `"rm.exe"`/`"chmod.BaT"`；写后检查支持预授权与多检查器合并跑；64 KiB 超长输出改为**留头+尾**与 UTF-8 对齐（`T-05`） | `HP-23`、`T-05`、`W-05`、`A-10`、`crates/prologue-host-tauri/src/processes.rs:888-902`、`tests/processes.rs:197-286` |
| **`D-22`** | MCP 协议版本采用向后兼容集合协商（兼容 `2025-03-26`/`2025-06-18`）；删除 16 关键字窄校验静默丢工具与本地重复校验；仅增可选参数发事件刷新不再报 `MCP_SHAPE_DRIFTED` 拒调；保留 `default` 字段；支持按服务器信任 `readOnlyHint`；只读 MCP 超时/取消绝不进对账；补齐 `oauth-node.ts` 持久 `refresh_token` 与 `:0` 端口及 `elicit` 全题型 | `HP-10` ～ `HP-16`、`OM-C10`、`mcp-schema-annotations.live.test.ts:36`、`mcp-discovery-refresh.live.test.ts:27` |
| **`D-28`** | 校准窗口 C（同步写入 [`harness-optimization-plan.md`](./harness-optimization-plan.md)）：OS 沙箱缺失或不可用时诚实报 `sandbox: "absent"` 并醒目标注风险，**允许消费 App 在用户知情自愿确认后放行（不再永久硬锁死）**；断网模式零代理；联网模式采用本地 CONNECT 域控隧道 + 常用开发包源预设 + 兼容本机 VPN / Fake-IP（保留 `198.18.0.0/15`） | 窗口 C、`host-handshake-clock.live.test.ts:26`、`sandbox-grants*.test.ts` |
| **`D-31`** | 彻底删除：① 写前必全读整文件（分页读后 `edit` 走正常 `digest` CAS，不再报 `WORKSPACE_NOT_OBSERVED`）；② 写前假测试密钥正则硬拦（整删 `workspace-secret-scan*.test.ts`、`sk_test_`/`sk-` 误杀，改可确认告警）；③ `.env.example`/`.env.sample`/`.env.template` 与 `src/credentials/` 源码永禁（仅守真 `.env`/`~/.ssh`/真私钥）；④ `.gitignore` 单行瑕疵崩全仓（跳过坏行不炸授权）；⑤ 入站正则硬拦受信任 `AGENTS.md` 与同级冲突拒跑（改双层叠加与字典序合并）；⑥ 校准 CJK Token 估算（~1.4 字/token，消除近 2 倍高估） | `C-02`、`C-04`、`W-01`、`W-06`、`W-07`、`patch-guards.live.test.ts:196`、`workspace-ignore.live.test.ts:169`、`context.test.ts:120,155,198` |
| **`D-32`** | **彻底删除窗口 A4 过激熔断器**及现役 `packages/sdk/test/circuit-breaker.test.ts`、`packages/sdk/test/circuit-breaker.live.test.ts`，不再因忽略结果哈希或报错递减误杀正常 `edit → test → fix` 调试循环 | [`harness-optimization-plan.md`](./harness-optimization-plan.md) 窗口 A4 |
| **`D-36`** | Host 对 HTTP 400/413/422 读 ≤4 KiB 在本地归类为闭集零泄密 `details.providerReason`（`context-overflow` / `quota-exceeded` / `model-not-found` / `param-unsupported` / `auth-invalid`）并调用 `response.body?.cancel()`；严禁把原始正文放进 `safeMessage`，彻底救活 `isContextOverflow()` 自动溢出压缩（SSE 200 错误帧同源分类） | 窗口 A1、`node-network.ts:660-674`、`crates/prologue-host-tauri/src/lib.rs:1364-1373`、`host-network.live.test.ts:369`、`loop-compaction.test.ts:593` |
| **`D-46`** | 提供官方可选标准默认件包（同模型压缩器 `createSameModelCompactor()`、纯文本解析器 `createBasicTextDocumentParser()`、开箱本地单用户记忆预设/taxonomy、基础护栏）；窗口尚能容纳时 `continueWhenCompactionFails` 默认 `true`（偶发抖动仅记事件不杀 Run）；护栏超时可配置（15–30s）且支持 `warn-and-continue`；截图超字节自动缩图而非硬拒 | `A-08`、`A-11`、`OM-C13`、`OM-M03`、`PL-06`、`loop-compaction.test.ts:279,398,484`、`guardrail.test.ts:142-172`、`ui-control.test.ts:190,204` |
| **`D-47`** | 放行 `workspace-write + never`（工作区内按策略走、越界静默拒，不再报 `POSTURE_COMBINATION_INVALID`）；修正 `expandPosturePreset("dangerous")` 不再展开为空白全拒；`plan` 模式放行经参数校验的纯只读 `git status`/`git diff`/`git log` 探测且 `leavePlan` 可同步授本会话写许可；交互进程启动审批时一次授权本进程后续 `stdin` 写入 | `E-05`、`W-05`、`A-11`、`effect-policy.test.ts:39,47`、`posture-preset.test.ts:36,52,160`、`agent-start-modes-control.test.ts:42,125,180`、`interactive-process.live.test.ts:114` |
| **`D-48`** | 场景包声明式身份（`packId + packVersion` + 配置覆盖）随会话落盘并通过 `packResolver` 重启恢复（缺单个执行器仅令该工具 `unavailable`）；以 `toolName + declarationDigest` 取代永久进程墓碑（允许热重装/升级）；支持内联 `persona` 消灭临时角色 UUID 泄漏；子代理在求交地板内安全继承父授权记忆只读与指定 `appTools`；`FrozenCharacter.model` 支持 `prefer` 回落，角色/包工具集与父 Run 求交而非缺一项拒跑 | `OM-C04`、`PL-28`、`PL-31`、`T-06`、`scenario-pack.test.ts:584,701,1120,1139`、`tool-catalog-frozen.test.ts:110-182`、`session-pack-bindings.test.ts:500,529`、`subagent-character.test.ts:225,274,291` |
| **`D-49`** | 区分**本机可核对文件改写**（重启自动比对磁盘指纹/checkpoint 自愈）与**不可核实外部发信/扣款**（继续保留 `EFFECT_RECONCILE_REQUIRED` 守底线）；关机停泊扩展覆盖 `effect-approval` 与 `sleep`，支持停泊期间新消息排队与 `answerAndContinue()` 一键续跑；空会话一步 `deleteIfEmpty()` 免两步预览 | `OM-C17`、`OM-C18`、`OM-O02`、`S-08`、`run-recovery.live.test.ts:756`、`ask-user-parked-restart.live.test.ts:348`、`session-lifecycle.test.ts:134` |
| **`D-50`** | `probeModel` 彻底脱钩业务预算门（永不被 `tokenBudget` 拦）；`cacheRead` 独立计量或折算计费（如 0.1x，不 1:1 惩罚开缓存）；提供可选 `priceEstimator` 与开跑期提示（不再在内置缺价目表时第 2 轮必杀 `A-07`）；默认阈值全面松绑：`agent.maxTurns: 20`、`tool.maxTimeoutMs: 180_000`、`leaseWaitMs: 500`，单工具/单跑超限自动夹紧而非报错 | `A-07`、`T-01`、`OM-C13`、`agent-budget.live.test.ts:151`、`loop-budget-repair.test.ts:130`、`module-config.test.ts:16`、`tool.test.ts:99`、`host-lease-queue.test.ts:131` |
| **`D-51`** | 系统工具拆为 **6–8 核心必带 + 按场景扩展**；彻底隐藏/移除未实现 `bounded-script`；开放 `pinnedToolNames` 常驻高频业务工具；补 `read-resource`/`grep-resource` 与 **80% 资源池自动 GC**；强化 `code-mode` 纯数据只读算子（`jsonPath`/`filter`/`map`/`slice`/`parallel`、行切分、超长留完整 `calls` 回执）；Artifact 轻量改标题一步提交 | `A-09`、`T-05`、`PL-13`、`PL-23..25`、`system-tools-closed-set.test.ts:30,44,68`、`tool-deferral.test.ts:119,374`、`code-mode.test.ts:138` |
| **`D-52`** | 同生共死纯只读子代理（含 `cacheSafeFork`）走免 TaskBoard 毫秒级快路径 + 普通对话懒建板；前置门控 Hook 保留默认 `blocking: true`，事后观测 Hook（`tool-after`/`tool-failed`/`session-start`/`session-end`/`subagent-end`）默认异步非阻塞 `blocking: false` 不杀业务 + `toolFilter` + 无监听零拷贝 | `A-03`、`OM-C14`、`OM-O01`、`OM-O06`、`PL-18`、`agent-collaboration.test.ts:383,417`、`hook-transport.test.ts:254` |
| **`D-53`** | 模型思考与结构化输出默认 `best-effort` 降级（切协议/切厂商自动剥离不支持旋钮并记 `droppedParams`，仅显式 `strict` 拒跑）；校准 Anthropic `thinking` 与 `temperature` 冲突；**Tauri 放行回环地址无密码本机 Ollama/LM Studio（`authScheme: "none"`）**；记忆提炼改逐条接收合法草稿 + 空白标点规范化 + 向量召回失败自动回落关键词；**彻底删除无权威 `acknowledge-inputs` 提醒、永久注入与工具（`A-01`）** | `A-01`、`HP-02`、`HP-08`、`HP-28`、`OM-C15`、`OM-M08`、`crates/prologue-host-tauri/tests/mcp_network.rs:556-571`、`memory-formation.live.test.ts:92` |
| **`D-59`** | 退役 `scripts/quality-ratchet.mjs` 800/150/300 行机械行数锁与 436× `git show` 风暴；退役 `live-tree.test.ts` 对 `composition/core` 40 文件 / 13,500 行机械硬锁；下沉/精简 `composition/core` 胶水；重构 `.github/workflows/quality.yml` | §6 门禁与 CI 瘦身全案 |
| **`D-62`** | 落地窗口 A3 流式合并块追加写热路径（区分状态边界落盘 vs 流式 `text-delta` 实时推送 + `host/log` O(1) 追加写）、默认支持 `prompt_cache`、跨 Run `compaction-checkpoint`；在 Molis Work 第 `113-7` 批做唯一一次换包 | `session-lifecycle.test.ts:410`、`prompt-cache-prefix.test.ts` |
| **`D-63`** | 修复 `ToolInvoker.invokeAll()`（真并发池分批限流、单错不连坐、透传 `signal` 与审批回调、校验 `input.allowed`）并接入 `agent/core/loop-tools.ts`，同一轮只读及无冲突自动放行写工具按 `lockOn` 真并发并按原序回填观察 | `T-04`、`tool/core/invoke.ts:897-936`、`agent/core/loop-tools.ts`、`tool-waves.test.ts` |
| **`D-64`** | 独占本机记忆（`exclusiveOwner`）改为池化长连接 + 单调写代数缓存（`<5ms`）+ 坏行隔离（单坏行不锁全局清理/恢复）；删除热路径 9 轮鉴权 / 4 盘读 / 150 行读时法医验尸；轻量观测去重 | `OM-M01`、`OM-M05`、`HP-19`、`HP-29`、`host-indexed-storage.live.test.ts`、`memory-indexed-storage.live.test.ts` |

---

## 3. 全 29 模块 + 双 Crates + 4 入口 163 项完整代码台账

### 3.1 覆盖与分类统计总表（`origin/main` `8c80bab3`）

| 域 / 模块分组 | 覆盖源码 | 发现总数 | `NEW` / `深化` | 彻底删除 / 宽松放开 / 前移指引 | 高 / 中 / 低 |
| --- | --- | ---: | :---: | :---: | :---: |
| **核心执行 6 模块**（`agent` / `session` / `effect-policy` / `tool` / `context` / `workspace`） | 126 `.ts` + 6 `.md` | **44** | 35 / 9 | 7 / 33 / 4 | 27 / 16 / 1 |
| **装配、编排与记忆 3 模块**（`composition` / `orchestration` / `memory`） | 119 `.ts` + 3 `.md` | **51** | 38 / 13 | 9 / 37 / 5 | 36 / 15 / 0 |
| **协议、MCP、Host、双 Crates 与 4 入口**（`model` / `mcp` / `host` / `crates/*` / 顶层入口） | 81 `.ts` + 29 `.rs` + 3 `.md` | **33** | 31 / 2 | 6 / 24 / 3 | 21 / 11 / 1 |
| **能力与平台 17 模块**（`kernel`..`testing`） | 106 `.ts` + 17 `.md` | **35** | 29 / 6 | 10 / 23 / 2 | 18 / 15 / 2 |
| **合计（100% 覆盖 29 模块 + 2 Crates + 4 入口 = 465 源码文件）** | **465 源码** | **163** | **133 / 30** | **32 / 117 / 14** | **102 / 57 / 4** |

### 3.2 核心执行 6 模块（`A-01..11`、`S-01..09`、`E-01..06`、`T-01..06`、`C-01..05`、`W-01..07`：44 项）

#### `agent`（11 项）
- **`A-01`** `[彻底删除][高]` 彻底删除无权威 `acknowledge-inputs` 官僚提醒、`preserve: true` 永久 `[input id]` 注入与 8×5×7×5 校验机并移出系统工具闭集（`agent/core/input-handling.ts:37-44,142-206,243-296,340-400`、`compaction-history.ts:668-685`、`loop-tools.ts:146-147`、`loop-reply.ts:258-265`）。
- **`A-02`** `[宽松放开][高]` `todo` 允许多条同时 `in-progress`、允许从 `done`/`abandoned` 重开、放宽至 100 条/1000 字且超长截断、允许任意非空字符串 ID（`agent/core/todo.ts:35-39,47-52,101-126,167-188`）。
- **`A-03`** `[宽松放开][高]` 取消 `dispatch-subagent`/`session-send`/`session-inject` 对 TaskBoard 强绑定（`TASKBOARD_NOT_BOUND`）；省略 `tools` 默认取角色或父只读工具集；`onFailure` 给默认；允许授权父目录根与 Unicode `WORKSPACE_ID`（`agent/core/system-tools-collaboration.ts:33-46,83-92,147-152,184-189,326,424,464`、`subagent-workspaces.ts:18,174,209-214,256-260`）。
- **`A-04`** `[宽松放开][高]` `freezeStart`：无 Character 且已装记忆模块时默认允许 App 开启读；`idempotencyKey` 可选（自动生成，任意非空串内部哈希）；未用 `taskText` 忽略、超长截断；未装配工具/技能/护栏求交过滤并记开发诊断；可写姿态默认 `build`（`agent/core/start-input.ts:139,159-227,264-280,517-532,545,560-567,610-631`）。
- **`A-05`** `[宽松放开][高]` 删除 `freezeAgentGrants` 锁死 `paths` 只能为 `[]`/`["."]` 的人为禁令，支持根内任意规范化相对子目录（`agent/core/agent-permissions.ts:11-23,38`）。
- **`A-06`** `[宽松放开][高]` 显式挂载文本资料解除 20K 硬顶，改受 `config.resource.publish.maxBytes` 与 `windowTokens` 约束；`assertRequiredTextMaterialsPacked` 仅核对来源与引用存在，允许 `context-pack` 分块/摘要（`agent/core/agent-materials.ts:7-9,47-52,107-112,138-157`）。
- **`A-07`** `[前移指引][高]` `maxCost` 遇内置 Adapter `cost.source === "unknown"` 时前移装配期提示，运行期提供 `onUnknownCost: "warn" | "stop"`（默认不因缺价目表在第 2 轮必杀 Run）（`agent/core/budget.ts:148-150,186-213`）。
- **`A-08`** `[宽松放开][高]` `continueWhenCompactionFails` 默认 `true`；默认模型超时从 60s 提至 180s–300s 入 `config.model.timeoutMs`；`toolNameRepaired` 改连续失败计数（成功清零）；`MAX_OVERFLOW_COMPACTIONS`/`MAX_RESAMPLES`/`MAX_CONTINUATIONS` 可配，耗尽 `maxTurns` 报清晰预算终态而非 `TOOL_FAILED`（`agent/core/loop-model-call.ts:43,108-120,411,569-593`、`loop-reply.ts:13-16,48-57,113-122`、`loop.ts:164-167`）。
- **`A-09`** `[宽松放开][中]` 移除 PR `#146` `compileSafeMatchPattern` 对 `(foo|bar)+?`/`.*build.*done` 等普通正则的误杀；点名 `read` 放行 `.gitignore`；`onCommandReceipt` 辅助回调写失败降为告警不锁 `EFFECT_RECONCILE_REQUIRED`；取消 `leavePlan` 10 分钟硬 TTL；彻底删除 `bounded-script` 死桩（`agent/core/system-tools-workspace.ts:48-60,139-142,229-237`、`system-tools-agent.ts:70-143,274,361,445-462`）。
- **`A-10`** `[宽松放开][中]` `fetch-page` 是否允许 `http://` 交 Host 出网策略；`surface` 文本/观察上限可配；单版本 Skill 接受裸 `id` 且 `find-skills` 改打分排序召回；`after-write-check` 忽略额外 JSON 键并允许工作区内可执行路径（`agent/core/system-tools-outward.ts:48-53,205-217`、`system-tools-surface.ts:30-40,179,215`、`skill-tools.ts:56,79-87`、`after-write-check.ts:87-97`）。
- **`A-11`** `[前移指引][中]` 非 system `zone` 前移 TS 类型检查运行期忽略；`resume`/同角色 `handoff` 幂等、`sleep` 夹紧、`withdrawSteer` 返回结构化结果；扩充 `debug` 常用只读命令（`pnpm`/`vitest`/`pytest`/`tsc`/`rg`）；护栏超时提至 15–30s 且支持宽松模式；动态记忆展开预算不足跳过新增条目（`agent/core/agent-context.ts:94-96`、`agent-memory-expansion.ts:48-51`、`modes.ts:41-52,193-215`、`control.ts:334-340,361-364,487-491`、`handoff.ts:73-90,111-122`、`guardrail.ts:35-38,76-84`）。

#### `session`（9 项）
- **`S-01`** `[彻底删除][高]` 彻底删除 `projectOpening` 中 `earliest !== latest` 歧义硬失败（发两次 `"继续"`/`"ok"` 炸续聊），按事件账自然顺序归属并在 `readOpening` 不可用时回退持久化账本（`session/core/opening.ts:19-69`）。
- **`S-02`** `[宽松放开][高]` 归档会话允许只读查看与导出（`assertNotPurged("read")`）；`listUnfinishedRuns` 单条坏记录跳过并记可观察告警，绝不瘫痪全机恢复（`session/core/session.ts:439-446,776,816`、`run-journal.ts:249-255`）。
- **`S-03`** `[宽松放开][中]` 只读辅助函数 `collectRun` 超缓冲上限时仅停止订阅返回 `{ text, truncated: true }`，绝不调用 `run.cancel()` 杀活 Run（`session/core/collect-run.ts:43-46`）。
- **`S-04`** `[宽松放开][中]` 导出包兼容 v1/v2；取消非密码学 FNV `digest` 格式化重排导入硬拒；路径脱敏仅匹配本机真实 Home/工作区绝对路径前缀，不毁 `/api/v1/users` 等技术路径（`session/core/export.ts:15,44,149-152,160-180,202-227`）。
- **`S-05`** `[宽松放开][中]` `appendEntry` 对 `undefined` 属性对齐 `JSON.stringify` 忽略并支持 FIFO 淘汰；`updateMetadata` 归一化标题换行与截断，标签放开 Unicode/中文（`session/core/entries.ts:53-124`、`metadata.ts:28-32,57-122`）。
- **`S-06`** `[宽松放开][中]` 分叉摘要先合并连续 `text-delta`、超长截断而非扔掉/硬抛；回退支持 `scope: "conversation-only" | "conversation-and-files"` 与可选 `force: true`（`session/core/fork.ts:103-112,179-211`、`rewind.ts:184-195,238-246`）。
- **`S-07`** `[宽松放开][中]` `SessionObjective` 命令验收支持前缀匹配或自定义断言，放宽 500 字/8 条件/3 轮停滞硬顶（`session/core/objective.ts:60-63,71-117,136-152`）。
- **`S-08`** `[宽松放开][中]` 输入队列坏行隔离跳过、`takeQueued` 容忍已撤回项；`purge` 幂等且空会话一步 `deleteIfEmpty()` 免预览；`terminations` 仅校验目标记录不作整页 100 条冲突拒（`session/core/input-queue.ts:221-227,361-385`、`purge.ts:37-112`、`recovery-inspection.ts:75-92`）。
- **`S-09`** `[前移指引][低]` 单次 Run 启动运行期忽略非 system `zone`（交 TS 类型），默认超时统一取 `config.model.timeoutMs`（180s–300s）（`session/core/run.ts:102,546`）。

#### `effect-policy`（6 项）
- **`E-01`** `[宽松放开][高]` `ask-user` 问卷放开安全非空 ID（兼容 `camelCase`/`kebab-case`）、忽略跨题型无关键与坏默认值、可选题缺省视作 `null`、`allowOther` 默认 `true`、上限大幅放宽可配、兼容本地 ISO `datetime-local`（`effect-policy/core/questionnaire.ts:60,101-116,178-180,327,391-398,494-505,571-589,623-626`）。
- **`E-02`** `[宽松放开][高]` 审批等待取消 10 分钟硬过期判 `denied`（默认不过期或 App 可配超长 TTL），点 `later` 重置/解除倒计时，仅显式拒绝/取消/Run 结束关闭（`effect-policy/core/chain.ts:247`、`pending-effects.ts:183`、`pending-state.ts:560-570`）。
- **`E-03`** `[宽松放开][高]` 派出租约随操作 `timeoutMs` 动态加缓冲或心跳续租；动作已拿到明确结果后落盘失败改重试/告警，绝不伪造结果未知锁对账（`effect-policy/core/dispatch.ts:7,116-154`）。
- **`E-04`** `[宽松放开][高]` 单条坏记录隔离跳过记审计，绝不挂全局 `effectRecoveryIssue`/`pendingRecoveryIssue` 毒丸瘫痪全库其他会话；缺失预览按需重建（`effect-policy/core/chain.ts:620-710,836,845`、`stored-policy.ts:830-862`）。
- **`E-05`** `[宽松放开][高]` 同范围已签署 `standing-approval` 优先于 `escalation`/`grantsBeyondPosture` 放行；PR `#141` `dd` 仅拦写 `/dev/` 块设备或系统根；`assertScope` 自动归一化 URL `origin`/空白；从 `ESCALATING` 移出 `user-visible`；终态 Run 记住允许改为安全空操作（`effect-policy/core/rules.ts:208,259-335,515-560,679,690-709`、`remembered-rules.ts:68-73`）。
- **`E-06`** `[彻底删除][中]` 合并为单一资源主人门并彻底删除 PR `#141` 跨 6 文件 `OWNER_TOOL_ASK` `WeakSet` 偷渡链；`freezeOrigin` 超 256 字安全截断不阻断工具（`effect-policy/core/effect-persistence.ts:8-78`、`chain.ts:771-780`、`pending-state.ts:278-354`）。

#### `tool`（6 项）
- **`T-01`** `[宽松放开][高]` 解除 47 系统工具硬编码 `timeoutMs: 30_000`，按类别差异化超时，`run-command`/`await-commands`/`await-subagents`/`generate-image`/`transcribe` 默认跟随 `config.tool.maxTimeoutMs`（≥180s–600s）（`tool/core/system.ts:1520,1802`、`agent/core/system-tools-workspace.ts:242-245,391-395`）。
- **`T-02`** `[宽松放开][高]` 重定级 47 工具真实副作用：`web-search`/`fetch-page`/`transcribe`/`hand-off`/`command-stop`/`steer-subagent`/`session-create`/`session-fork`/`board-*` 降为 `safe-read` 或仅按已装配能力门控；编排壳工具（`dispatch-subagent`/`run-script`/`invoke-skill`）不在外层重复弹窗，交内部真实写动作过门（`tool/core/system.ts:13-154,483,585,637,661,689,715,730,748,814,946,1039,1078,1124,1290,1329,1356,1382,1501`）。
- **`T-03`** `[宽松放开][高]` `checkArgs` 取消全部 47 系统工具强制 `additionalProperties: false` 硬拒，改为白名单剥离未知附加字段透传合法参数（未知键记开发诊断）（`tool/core/system.ts`、`invoke.ts:432-441`）。
- **`T-04`** `[宽松放开][高]` `invokeAll` 将 `maxParallel` 改为真并发池分批限流跑完全部请求（不再超 4 个直接报 `TOOL_PARALLEL_LIMIT`）；单条普通失败只回错误观察绝不连坐取消无关工具（`tool/core/invoke.ts:897-904,923-936`）。
- **`T-05`** `[宽松放开][中]` 观察截断改为头+尾双端截断且 UTF-8 字符对齐；窗口图支持 PNG/JPEG/WebP 且超限优雅降级；`runCodeScript` 超长截断正文但保留完整 `calls` 回执（`tool/core/invoke.ts:32-47,446-500`、`code-mode.ts:339-349`）。
- **`T-06`** `[前移指引][中]` 版本规范前移构建指引，`unregister()` 释放版本锁允许热重载；允许场景包覆盖可替换工具；`idempotencyKey` 默认 `callId` 内部哈希（取消 48 ASCII 强限制）；`findDeferredTools` 改打分排序召回（`tool/core/catalog.ts:196-205,250-264`、`args-schema.ts:29-37`、`invoke.ts:310,424-431,586-594,793-811`、`deferral.ts:118-138`）。

#### `context`（5 项）
- **`C-01`** `[彻底删除][高]` 彻底删除 `assertInvariantsHeld` 扫描摘要正文是否含全部 47 系统工具名；摘录校验改为宽松归一化 + 单条跳过不废整批；`boundedCompactionOrigin` 保留相对路径与中文名（`context/core/compaction.ts:154-163,277-318,346-363`）。
- **`C-02`** `[彻底删除][高]` 彻底删除 `pack.ts:157-168` 对受信任指令（如 `AGENTS.md`）的正则硬阻断；`HARD_SENSITIVE` 精准收窄到真私钥/真实 `.env`，放行 `.env.example`/无 token `.npmrc`/公钥证书/`src/credentials/` 并支持 App 豁免（`context/core/screening.ts:50-68`、`pack.ts:157-168`、`ignore.ts:19-54`）。
- **`C-03`** `[彻底删除][高]` 彻底删除 `neutralizeFakeMarkers` 对源码正文 `<system>`/`[diagnostics]` 的全角 Unicode 篡改；数据上限按 `windowTokens` 动态计算且进 `config.context`；运行期忽略非法 `zone`（`context/core/provenance.ts:61,170-178,206-219`）。
- **`C-04`** `[宽松放开][中]` 嵌套规则默认从根到叶叠加、坏 glob 单条跳过、同级冲突字典序合并；指令按相对路径后缀精确匹配，上限放宽至 ≥100K 可配；用户亲选本地目录默认可信（`context/core/nested-rules.ts:89-91,100-104,160-187`、`instructions.ts:64-65,78,81,116-123`）。
- **`C-05`** `[彻底删除][中]` 删除续聊每轮注入 200 字 `[historical runtime]` 英文免责样板；0 预算或预算不足时优雅省略记忆投影不抛错（`context/core/conversation.ts:127-159,207-217`、`memory-projection.ts:50-63,103,144-212`）。

#### `workspace`（7 项）
- **`W-01`** `[宽松放开][高]` `.gitignore` 仅用于 `list`/`search` 默认过滤（支持 `includeIgnored: true`），点名 `reader.read(path)` 放行 `dist/`/`build/`/`coverage/`/`node_modules/*.d.ts`，仅拦真私钥/真 `.env`（`workspace/core/root.ts:643-646`）。
- **`W-02`** `[宽松放开][高]` 移除 `READ_ONLY_METADATA` 对 `.prologue`/`.claude`/`.husky` 的不可覆盖禁写限制（`.git/hooks`/`.husky` 顶多默认确认，仅硬保 `.git/objects` 核心对象库）（`workspace/core/root.ts:76-85,98-103,684`）。
- **`W-03`** `[宽松放开][高]` 无行窗口读 >64KB 文件默认返回有界前段 + `[truncated, totalLines=...]`；`sliceLines` 超 2000 行自动夹紧并标 `truncated: true`（`workspace/core/root.ts:193,651-670,696-718`）。
- **`W-04`** `[宽松放开][高]` 仅策略判 `ask` 或显式要求时延迟生成完整审查快照；大文件/二进制检查点支持按摘要回退；`baseText === nextText` 无变化补丁返回幂等成功（`workspace/core/checkpoint.ts:72-84,154-183`、`mutate-patch.ts:58-60,124-136`、`mutate-command.ts:198-215,366-380`）。
- **`W-05`** `[宽松放开][高]` 命令默认超时提至 120s–300s 可配；区分只读本地（`safe-read`）、沙箱内无网本地（`mutate-local`）与带网/逃逸（`mutate-external`）；`escalate` 吸收 `grants` 不互斥拒跑；交互进程启动一次授权后会话内 `writeInteractive` 沿用（`workspace/core/mutate-command.ts:23,113-118,205,242,286-289,373`）。
- **`W-06`** `[宽松放开][中]` 写入前密钥扫描降为默认可确认告警（支持路径/配置豁免），移除 `sk_test_`/`rk_test_` 与泛 `sk-` 误杀规则（`workspace/core/secrets.ts:19-29`）。
- **`W-07`** `[宽松放开][中]` 搜索文件/目录上限入 `config.workspace` 并大幅提高（如 5000）；修复 `assertPatternIsSafe` 转义误判 `(?:https?:...)+`；`authorize`/`adopt` 直接支持 `trusted?: boolean` 且忽略 `.gitignore` 单行瑕疵；移除 `unusedRoots` 一次性 WeakSet（`workspace/core/root.ts:58-63,409-428,469-478,556-599,749-790`）。

### 3.3 装配、编排与记忆 3 模块（`OM-C01..18`、`OM-O01..17`、`OM-M01..16`：51 项）

#### `composition`（18 项）
- **`OM-C01`** `[宽松放开][高]` `workspace: "app"`/`"none"` 仅拦真需磁盘根字段，全面放开无根助理使用 Skill、MCP、Sources、Artifacts 与 `runTool`；省略 `toolNames` 自动承接默认集（`composition/core/agent-run-admission.ts:108-119,171-186,215-235`、`agent-run-recipe.ts:273-286`、`agent-run-tool-runner.ts:548-553`）。
- **`OM-C02`** `[彻底删除][高]` 彻底删除自定义 `agent-loop` 槽禁止启用 Memory 的硬拦截（`execution.loop !== runAgentLoop`）（`composition/core/agent-run-drive.ts:541-543`）。
- **`OM-C03`** `[宽松放开][高]` `cacheSafeFork` 对候选工具与 `safe-read` 求交过滤而非自炸 `SUBAGENT_ESCALATION`；同根普通子代理默认继承 `projectTrusted`/`homeInstructions`/`nestedRules`（`composition/core/subagent-dispatch-parts.ts:100-125`、`subagent-dispatch.ts:80-107`）。
- **`OM-C04`** `[宽松放开][高]` 修复 `narrowKinds`（`recorded === undefined` 允许收窄）；拆除 `requireRenewedRoot`/`claimUnusedWorkspaceRoot`/全目录 `list({})` 仪式；支持重启续跑更新 `budget`/`mount`/`memory` 与工具求交（`composition/core/subagent-continuation.ts:25-43,68-72,89-99,115-118,187,202-204`）。
- **`OM-C05`** `[宽松放开][高]` `skill.maxSummaryChars` 提至 `8_000–16_000`；从 Host 读取真实已配凭据名替代写死 `[]`；`recipe+fork` 降级注入子代理；`hand-off` 无 `@version` 自动解析唯一版本（`composition/core/surfaces.ts:463,496-500,589`、`config.ts:343`、`agent-run-tool-runner.ts:410-416`）。
- **`OM-C06`** `[宽松放开][中]` 放行单次 `compactor`（不被全局槽挡）与 `history: "session"` 队列续跑；`withBranches` 未知键降为开发告警；`consumer`/`currentScene` 自动回退默认；`grants.toolNames` 求交过滤（`composition/core/agent-run-admission.ts:148-156,202-207`、`agent-run-recipe.ts:47-54,169-171,349-352`）。
- **`OM-C07`** `[前移指引][中]` 配合 `A-01` 裁撤 `acknowledge-inputs` 及其 `todo` 目标运行期冲突（`composition/core/agent-run-recipe.ts:563-569`）。
- **`OM-C08`** `[宽松放开][高]` 放开 `appMode` 下 `board-wait` 对子代理/信封/pending 等待与 `armBackgroundWake`；允许子代理等自身子任务；Code Mode 暴露全部授权工具（含 deferred）（`composition/core/agent-run-tool-runner.ts:109-115,207,470`、`agent-run-drive.ts:476`）。
- **`OM-C09`** `[宽松放开][中]` `subagents.readReport` 直读已缓存/落盘最终报告（含 `board-report` 正文），不再每次分页重放整条子会话磁盘，`offset >= length` 返回 `{ content: "", done: true }`（`composition/core/agent-run-tool-runner.ts:302-321`）。
- **`OM-C10`** `[宽松放开][中]` MCP 资源允许首调分页、仅目标 URI 消失才报错；`readMcpPrompt` 复用快照；`adoptMcpTools` 读 `config.tool.maxTimeoutMs` 不再写死 60s（`composition/core/assemble-tooling.ts:130-135`、`runtime-mcp.ts:240-253,275`）。
- **`OM-C11`** `[宽松放开][高]` `runtimeProbeModel` 委托 `selectAdapter(protocol)`（修复绕过协议槽硬编码 OpenAI 致 Gemini/Ollama 探活全挂）；场景包非必需 Skill 缺失降级跳过记诊断（`composition/core/runtime-facades.ts:171-179,246-265`）。
- **`OM-C12`** `[宽松放开][中]` `runtime-resources` 单次读+嗅探、UTF-8 默认回退、提供开箱纯文本抽取、支持递归与有界并发摄入（`composition/core/runtime-resources.ts:113-144,211-222,240-270`）。
- **`OM-C13`** `[前移指引][中]` `askUserReferenceKinds` 自动补全 `"reference"` 并去重；数值配置自动夹紧 + 开发警告（统一 `PrologueError` 替代裸 `RangeError`）；放宽 `maxTurns`/`skill.maxSummaryChars`/`maxReportSummaryChars`；允许无完整 taxonomy 单独覆写记忆预算（`composition/core/config.ts:343,474-476,491-495,519-524,545,573-586`、`assemble-domains.ts:89-93`、`assemble-opening.ts:322-325`）。
- **`OM-C14`** `[宽松放开][高]` `policySnapshot` 按指纹去重且 `ephemeral` 会话不落盘；合并首字前 4–5 次串行写盘；`onSteer` 随模型边界批量刷盘（`composition/core/start-agent-run.ts:344-348,387-395,596-602,616-624,629`、`agent-run-drive.ts:113,554`、`agent-run-collaborators.ts:131-140,150-157`）。
- **`OM-C15`** `[宽松放开][中]` 切模型遇不支持 `reasoningEffort` 自动剥离并发事件；场景包限额按配置链生效不强制 `Math.min`；单个子代理不确定仅标该子节点并回报父模型，不连坐杀父 Run（`composition/core/agent-run-collaborators.ts:167-170,255-268,297-303`）。
- **`OM-C16`** `[宽松放开][中]` `reviewAvailable` 只查元数据不逐块重读全字节；`canReceive` 支持查持久索引不拒未 `open()` 会话信封；`recheckWaits` 按索引精准唤醒（`composition/core/assemble-storage.ts:65-106,243`、`assemble-orchestration.ts:381,464-469`）。
- **`OM-C17`** `[宽松放开][高]` 冷启动终态历史懒加载、独立恢复并行化，单条损坏会话隔离降级绝不全局熔断健康会话（`composition/core/assemble-recovery.ts:29-109`、`subagent-message-recovery.ts:12-48`）。
- **`OM-C18`** `[彻底删除][高]` `session-recovery.close` 复用单次 `report()`、允许回答独立待答问题；冷恢复句柄打开时一次性鉴权，**彻底删除**操作前后双轨复鉴与 `composition/plugin/node-recovery-purge-authority.ts`；`purgeMemory` 幂等返回 `already-absent`（`composition/core/session-recovery.ts:156-263`、`plugin/node-recovery-inspection.ts:70-74,145-154,187-188`、`node-recovery-maintenance.ts:83-105,160-176`、`node-recovery-purge-authority.ts:14-24`）。

#### `orchestration`（17 项）
- **`OM-O01`** `[宽松放开][高]` `cacheSafeFork` 提供免 TaskBoard 4 步落盘的只读分叉轻快路径；工具自动过滤 `safe-read`；`sharedPrefix` 允许已提交 `user+assistant` 前缀以真正命中 KV-Cache（`orchestration/core/cache-safe-fork.ts:45-57,71,80-88`、`composition/core/subagent-dispatch.ts:279,390-427`）。
- **`OM-O02`** `[彻底删除][高]` 彻底删除旧子会话已删（`child === undefined` 且无 `openEffects`）却永打 `reconcile-required` 永久砖化父会话的逻辑；已终态子代理不再重启重放（`orchestration/core/subagent-recovery.ts:148-179,202-231`、`subagent.ts:589-598`）。
- **`OM-O03`** `[宽松放开][高]` `occupyRoot` 改读写锁（多只读子代理同根并发共享）；`wait()` 改事件驱动 `Promise.race` 消除 25ms 忙等；带 `characterRef` 允许省略 `tools`；`steer` 超 2000 字自动截断或卸入 Resource（`orchestration/core/subagent.ts:125-133,288,640-667,1045-1055`、`subagent-report.ts:172-177`）。
- **`OM-O04`** `[宽松放开][高]` `LocalQueue` 补齐 `resolveReconcile(ref, "retry" | "cancel")` 解锁重启 `reconcile-required` 死锁，只读/幂等作业默认自动重排；`cancel()` 触发 `AbortSignal` 停运行中任务；回读无行不伪造 `STORAGE_RECONCILE_REQUIRED`（`orchestration/core/queue.ts:145-166,285-297,395-404`、`queue-admission.ts:20-34,46-52`）。
- **`OM-O05`** `[宽松放开][高]` TaskBoard 修复 `addNode` 读配置 `maxNodes`（不再硬用 200）；`maxInputRefs` 入配置默认 32；`note` 可空、`maxReportChars` 提至 4000 超长截断；`dependsOn` 自动去重、`onFailure` 给默认；允许 `retry`/`rewire`/`reassign` 处理 `blocked`/`cancelled` 节点（`orchestration/core/taskboard-contract.ts:13,43-48,368-373`、`taskboard-editing.ts:20-31,95-106,113-118`、`taskboard-graph.ts:184-186,209-214,226-231`、`taskboard-progress.ts:33-35,42-52`、`taskboard-ownership.ts:19-30,58-61,81-89`）。
- **`OM-O06`** `[宽松放开][高]` 取消 Agent 通信对 TaskBoard 紧邻拓扑的硬门（含目标持 ≥2 相邻步反拒投递），同项目授权会话默认互通（TaskBoard scope 降为可选追踪标签，多步自动取最近活跃步）（`orchestration/core/envelope-scope.ts:26-30,43-82,89-120`）。
- **`OM-O07`** `[宽松放开][中]` 子代理自动建步策略走配置默认（如 `"continue"` 不写死 `block-for-human`）；按 `boardId+nodeId` 精准路由事件消除 O(N×M) 全表投影刷新（`orchestration/core/subagent-placement.ts:58-60,69-75,87-98,116`、`subagent-input.ts:29-53`、`subagent-authority.ts:14-19`）。
- **`OM-O08`** `[宽松放开][高]` `background.ts` `peek()` 默认同时匹配 `stdout+stderr`（不再忽略 `stderr`）；`maxPerSession` 提至 16，`MAX_WAIT_OUTPUT_CHARS` 入配置默认 32K（`orchestration/core/background.ts:63,136,189-196,290-296`）。
- **`OM-O09`** `[宽松放开][中]` 取消 `checker-params.ts` 误用 16 关键字模型窄子集（整删或简化为薄封装）；`waits` 允许等 `effect-approval`、统一夹紧 `reason`/超期；5 次瞬时检查错转 `failed` 不进对账；删 `wait-retention` 整页冲突拒（`orchestration/core/waits.ts:139-145,340-363,450-452,560-563`、`wait-observations.ts:32,81-86`、`external-checks.ts:82`、`checker-params.ts:22`、`wait-retention.ts:13,30-55`）。
- **`OM-O10`** `[彻底删除][高]` 彻底删除无外部副作用的 `ask-user` 过期/取消与纯只读崩溃把任务板推进 `needs-reconciliation` 的逻辑（改回退 `blocked`/`ready`/`failed`），仅存在真实未决 `openEffects` 才进对账（`orchestration/core/run-parking.ts:58-70,81-83,133-140`、`attempt-recovery.ts:83-88`）。
- **`OM-O11`** `[彻底删除][高]` `continuations` 在 `catch` 中清除失败 Promise 缓存允许自愈重试；协作口超长 `code`/`note`/`reservation` 安全截断不改判 `HOST_FAILED`（`orchestration/core/continuations.ts:105-122,354-368`、`collaboration-host.ts:42-44`、`composition/core/subagent-dispatch-parts.ts:232-246`）。
- **`OM-O12`** `[宽松放开][中]` `run-collaboration.ts` 允许一步认领未指派节点、忽略扩展键、合批写板、取消 >8 子代理唤醒静默丢弃（`orchestration/core/run-collaboration.ts:37-39,79-91,151-174,279`）。
- **`OM-O13`** `[宽松放开][高]` `claim.ts` 重入性随 Lease 持久化或允许 `reclaim` 显式声明 `reentrancy`，修复崩溃重启后 `reclaimable` 永为 `false`（`orchestration/core/claim.ts:120-128,154-168,185-198`）。
- **`OM-O14`** `[宽松放开][高]` `harness.ts` 旧外部后端 `resetSession` 清理失败记告警后仍强制切回 `builtin`，删除 `cloud-sandbox` 硬拒（`orchestration/core/harness.ts:115-126,155-166,171-185`）。
- **`OM-O15`** `[宽松放开][高]` `schedule.ts` `driveBoard` 改动态并发池消队头阻塞，`transition` 前重读节点最新状态与版本防自改板炸 `TASKBOARD_CONFLICT`，限额接入 `config.orchestration.schedule`（`orchestration/core/schedule.ts:33,101-130,153-160`）。
- **`OM-O16`** `[前移指引][中]` `goal`/`acceptance`/`planner` 允许草案 Goal 暂缺验收、删 `uncovered` 逐字硬抛、开放草案任务预览、`confirm()` 幂等、验收规则开放扩展与前缀匹配（完整性校验前移开发诊断）（`orchestration/core/goal.ts:210-218,256-260,271-291`、`acceptance.ts:59-67,81-91`、`planner.ts:21,125-137,168-174,198-216,239`）。
- **`OM-O17`** `[宽松放开][中]` `heartbeat`/`refine` 的 `unsettled` 按 `sessionRef` 精准过滤（不被全局无关会话冻结）；`assertNotSelfAccepted` 仅防模型自批不拦单人本机同一自然人用户；`stop()` 幂等、`merge([])` 返回 `retry`（`orchestration/core/heartbeat.ts:135,218-222`、`refine.ts:51-55,210-220,273-283`、`collaborate.ts:73,135-140`）。

#### `memory`（16 项）
- **`OM-M01`** `[彻底删除][高]` 彻底删除单次召回最高 9 轮鉴权 + 4 盘读 + 4×`stableStringify` 风暴，收敛为「单次鉴权 + 单次读取 + 写代数缓存」（`memory/core/memory-read.ts:47-60,66-85,144-272,300-335`、`memory-recall.ts:107,132,191,218,249-253`、`management.ts:199,223,230-241`、`purge-preview.ts:93-116,148-252`、`candidates.ts:230-255`、`memory-storage.ts:111-120`、`access.ts:428-454,513-534`）。
- **`OM-M02`** `[前移指引][高]` 删除横扫 15+ 文件的运行期 `memoryDataFields` 原型/getter/白名单警察（前移 TS 类型 + 开发期告警）；技术文本不因宽正则拒写；改原生字节长计算（`memory/core/content.ts:10-31,50-118`）。
- **`OM-M03`** `[宽松放开][高]` 内置开箱默认 `taxonomy` 与本机单用户 `authority`；7 个独立 Authority 回调收口为单一 `authorize(req)`；默认 preset 允许 `"explicit"+"task"` 读（`memory/core/policy.ts:185-189,208-213`、`access.ts:111-135,208,212-249,484-491,607-615`）。
- **`OM-M04`** `[前移指引][高]` 修复 `createMemoryStore` 配 `budgetTokens` 必崩（删 `enforcedBudgets` 拒配）；缺可选插件仅调用时 `unavailable` 不炸启动；策略矩阵改确定性优先级（冲突提示前移静态 lint）；放宽未分类记忆读与 Unicode ID（`memory/core/policy.ts:227,362-375,436-459,499-504,586-606,682,712-733`、`memory.ts:193-195`）。
- **`OM-M05`** `[彻底删除][高]` 彻底删除读路径 ~150 行法医验尸（异步 SHA-256 重算与全修订历史重验），信任 Host 认证存储，仅做最小字段检查与按需历史校验，坏行单条跳过不连坐全域（`memory/core/memory-record.ts:487-567,613-652`、`business-key.ts:45-62`、`candidate-records.ts:96-155,172-192`）。
- **`OM-M06`** `[宽松放开][高]` `expectedVersion`/`operationId`/`reason` 改可选；允许 `disabled ↔ paused` 直接流转；统一 `validateExactRef` 替代 15 处写死 `revision !== 1` 与误导错误码（`memory/core/memory-record.ts:114-119,331-354`、`memory-mutations.ts:19-23,166-168,279-288`）。
- **`OM-M07`** `[宽松放开][高]` 提供免策略指纹直接批删/批改、默认 `continueOnError: true`、支持 `replace`/`renew`、缺 `scan` 回退 `list`/`get` 分页、游标解绑策略版本（`memory/core/memory.ts:270-295`、`management.ts:46,186-196,274-336`、`scope-scan.ts:27-36,42`、`purge-selection.ts:44-54`）。
- **`OM-M08`** `[宽松放开][高]` `candidate-formation` 改单条独立校验落盘绝不连坐全批；引文宽松归一化参考；来源单次拉取共享（消除 64 槽拉 64 遍）；`maxDrafts` 提至 10–20（`memory/core/candidate-formation.ts:52-87,109-124,135,152-175`、`formation.ts:25-27`）。
- **`OM-M09`** `[宽松放开][高]` 自动晋升 2PC 撤销账本降级为可选事后钩子 `onPromoted`；去掉 `records.reserve` 预占写盘；`inferred`/无来源是否允许交由 App `decide()` 决定（`memory/core/promotion.ts:55-64,109-160`、`candidates.ts:129-193`）。
- **`OM-M10`** `[彻底删除][高]` **彻底删除** `memory-reconciliation.ts` 与 `candidate-reconciliation.ts` 反僵尸墓碑屏障；允许直接 `discard`/`purge` 待决候选与覆盖采纳 `replacement` 候选（`memory/core/candidates.ts:170,296-302,376`、`candidate-records.ts:277-279`、`candidate-reconciliation.ts:37-87`、`memory-reconciliation.ts:52-124`）。
- **`OM-M11`** `[宽松放开][高]` 召回单条命中版本变动刷新最新版或跳过绝不炸 `recall()` 与 Run；`monotonicNow` 回退 `performance.now`；删除每步异步读钟轮询（`memory/core/recall-candidates.ts:220,250-251`、`memory-recall.ts:185,249-253`、`recall-reader.ts:115-135`）。
- **`OM-M12`** `[宽松放开][高]` `recall-plugin` 允许覆盖内置 `keyword`/`vector`、复用当轮授权候选、超 `maxItems` 自动截断并忽略调试字段（`memory/core/recall-plugin.ts:9-16,55-71,95,105-118`）。
- **`OM-M13`** `[宽松放开][中]` 删除把扫描计数全抹成 `"unknown"` 的 `storageCost` 侧信道脱敏盲盒；空 `scopes: []` 返回 `none`；允许 `references+text` 联用与 `resident` 列表读取（`memory/core/memory-recall.ts:178-180,192,250-258`、`recall-reader.ts:13,16,34,41,68-71`、`management.ts:242-246`、`memory-read.ts:157,237`）。
- **`OM-M14`** `[宽松放开][中]` `memoryKeywords` 放宽至 `[a-z0-9]{2,}`（保留 `AI`/`UI`/`Go`/`TS`/`JS`/`PR`/`DB`/`OS`/`CI`/`CD` 高频词，仅滤常见英语虚词），上限可配（`memory/core/memory.ts:68-75`）。
- **`OM-M15`** `[宽松放开][高]` `export.ts` 关闭 `includeAnyMultiSegmentUnix` 仅脱本机绝对路径（不再把 `src/app`/`CI/CD/release` 全毁为 `[redacted path]`）；取消二次 `getMany`；移除 5000 条不可突破硬顶；导入单条跳过不废全包（`memory/core/export.ts:87,94-97,224-233,307-373,479-481,509-524`）。
- **`OM-M16`** `[彻底删除][高]` **彻底删除** Session 关联清除遇已不存在条目报 `STORAGE_RECONCILE_REQUIRED` 的反幂等错误与 `purge-coverage.ts` / `sessionPurgeAccess` 4–5 次嵌套复鉴，目标不存在直接幂等返回 `already-absent`（`memory/core/purge-selection.ts:60-97`、`memory-purge.ts:22-30`、`candidates.ts:367-374`、`purge-coverage.ts:20-64`）。

### 3.4 协议、MCP、Host、双 Crates 与顶层入口（`HP-01..33`：33 项）

#### `model`（9 项）
- **`HP-01`** `[宽松放开][高]` 修复 PR `#146` 零参数流式工具被误判 `MODEL_OUTPUT_TRUNCATED` 并阻断并发：`tool.stopped && tool.json.trim().length === 0` 视为合法 `{}` 立即发射，仅未收结束帧或损坏非空 JSON 才判截断（`model/plugin/anthropic-compatible.ts:36-50,217,330-334`、`anthropic-content.ts:10,42,60,305-314`、`openai-compatible.ts:228,344-354,540-551`）。
- **`HP-02`** `[宽松放开][高]` `structured.ts` 放开 16 关键字窄白名单支持标准 JSON Schema 并透传注解关键字；OpenAI `strict` 默认 `false` 可选；`local` 模式默认剥 ```` ```json ```` 围栏走流水线修复；`mode: "none"` 忽略 `schema`（`model/core/structured.ts:41,53-108,208-225,257-264`、`repair.ts:15-29`、`openai-compatible.ts:69`）。
- **`HP-03`** `[宽松放开][高]` 删除 `restoreToolNames()` 遇 1 个幻觉工具名即抛 `MODEL_TOOL_NOT_DECLARED` 强杀整轮并吞掉合法正文/工具的逻辑，透传交 Tool/Agent 层回喂 `tool-result(ok: false)` 自纠（`model/core/adapter.ts:441-458,627-683`）。
- **`HP-04`** `[宽松放开][高]` `maxRequestBytes` 入 `config.model`（默认 ≥32 MiB 或交上游 413，解除 4 MiB 硬顶）；Anthropic 默认 `max_tokens` 提至 `16384`；为 `payload.tools` 尾项补挂缓存断点（`model/core/adapter.ts:139,426-432`、`anthropic-compatible.ts:23,115,121-160`）。
- **`HP-05`** `[宽松放开][高]` 语音转写 `response_format` 可配且兼容纯 `json`（修复硬绑 `verbose_json` 击穿 `gpt-4o-transcribe`）、单段缺时间戳留 `text`、允许静音空串；结合 `Content-Type` 与真解析 `error` 判断错误 JSON，彻底移除 `bytes[0] === 0x7b` 魔数猜错（`model/plugin/openai-speech.ts:53-79,101-113,143-144,161-172`）。
- **`HP-06`** `[宽松放开][中]` 图像/语音/TypeSafe 全表面支持 `auth?: "none"` 与 `AbortSignal`；移除硬编码 6 MiB 语音 / 4 MiB 图像常数改走 `config`；base64 解码前去空白；放宽图片 MIME 归一化；取消静态 `maxPerCall`/`maxChars` 硬前置拒绝（`model/core/speech-surface.ts:48-78,101,143-285`、`image-surface.ts:21-26,40,100-105`、`typesafe-surface.ts:6,13`、`image-bytes.ts:3-5`、`gemini-images.ts:6-7`、`openai-images.ts:59,80`、`image.ts:163-178`、`speech.ts:225-230`）。
- **`HP-07`** `[宽松放开][中]` `ModelCatalog.resolve({ purpose })` 解析前先剔除停用模型；`noteFailure` 带短 TTL 且任意成功自动清零（不再永久锁死）；`PROBE_MAX_TOKENS` 由 `1` 提至可配 `16`/`64` 避免击穿推理模型（`model/core/catalog.ts:72-73,92-94,203-212,230-239,265-278`）。
- **`HP-08`** `[宽松放开][中]` 切模型遇不支持默认旋钮自动剥离记诊断不硬挂；保留脱敏 `errorType`/`retryable`；`<think>` 跳过前导空白匹配（`model/core/adapter.ts:360-415`、`anthropic-compatible.ts:182,302-305,527`、`openai-compatible.ts:107,138-151,310-314,600-609`）。
- **`HP-09`** `[彻底删除][低]` 彻底删除 `input-identity.ts` 与 `event-validation.ts` 的 `strictFields`、`recallAttempts <= 5`、非纯对象 Proxy 拒收与 ASCII 正则限制，前移 TS 类型（`model/core/input-identity.ts:29-38,45-48,66-70`、`event-validation.ts:40-56,92`）。

#### `mcp`（7 项）
- **`HP-10`** `[宽松放开][高]` `protocolVersion` 维护向后兼容版本集合按 MCP 规范协商降级，兼容现役 `2025-03-26`/`2025-06-18` 服务（`mcp/core/protocol.ts:16,24,271,310-337`、`connection.ts:206-214`）。
- **`HP-11`** `[彻底删除][高]` **彻底删除** `readToolList()` 复用 16 关键字 `assertSchemaSupported` 静默丢弃真实 MCP 工具及 `lifecycle.ts` 调用前重复 `validateAgainst` 强拦截，合法 JSON 对象直接透传（`mcp/core/protocol.ts:2,349-403`、`lifecycle.ts:4,392-396`）。
- **`HP-12`** `[宽松放开][高]` 仅对未声明只读/幂等的写类 `tools/call` 保留对账标记，只读 MCP 方法（`tools/list`/`resources/read`/`ping`）超时/取消返回普通可重试 `CANCELLED`/`MCP_CALL_FAILED`，绝不打 `EFFECT_RECONCILE_REQUIRED` 锁死会话（`mcp/plugin/stdio.ts:327-330,407,460-472`、`http.ts:345-348,570-588`）。
- **`HP-13`** `[宽松放开][高]` `oauth-node.ts` 将 `refresh_token` 持久化进 Host 凭证库；先 `listen(0)` 再拼 `redirect_uri`；补超时与可选 `client_secret` 并从 `@prologue/sdk/node` 导出；`logout` 幂等（`mcp/plugin/oauth-node.ts:56,103,120-127,202-254`、`auth.ts:304-311`、`mcp/README.md:33-37`）。
- **`HP-14`** `[宽松放开][高]` `elicit.ts` 支持 MCP 标准全题型（`string`/`number`/`boolean`/枚举）、缺描述回退字段名、解除 20 项低上限、支持 `string | number` JSON-RPC `id`、补齐 HTTP SSE `elicitation/create` 转发（`mcp/core/elicit.ts:25-29,77-82,104-138,259`、`protocol.ts:246,510`、`http.ts:455-466`）。
- **`HP-15`** `[宽松放开][中]` `stdio.ts` 提供无 `rootRef` / 不强制 `workspace-write` 的独立受控子进程启动口；环境白名单补 `TMPDIR`/`USER`/`XDG_*`/`HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`；事件驱动替代 10ms 轮询；透传脱敏后远端 `frame.message`（`mcp/plugin/stdio.ts:57,73,130-133,160,206-210,323`、`http.ts:461,529`）。
- **`HP-16`** `[宽松放开][中]` 非文本 MCP 多媒体块（截图/音频/资源）自动落 `ResourceStore` 返回引用；`inlineChars` 由 4 KiB 提至 `32_768` 并支持 `nextCursor`；解除 `snapshot` 指针锁死已下载分页；HTTP 采用 `connect+idle` 超时、404 自动重握一次、支持自定义头鉴权（`mcp/core/protocol.ts:420-433,670-679,726-735`、`resources.ts:33,39-40,159,200-211,303-315`、`resource-pages.ts:13-28`、`http.ts:54,142,234,436,507`）。

#### `host`（9 项）
- **`HP-17`** `[宽松放开][高]` 拆分“写保护”与“搜索默认跳过”，Node + Rust 双端全面放开对 `node_modules/`（`.d.ts`/`package.json`）及 `.git/HEAD` 的显式只读访问（`host/core/workspace-path.ts:4,8,27-32`、`crates/prologue-host-tauri/src/workspace.rs:12,494,582`）。
- **`HP-18`** `[宽松放开][高]` 根治双端 `readBytes` / `workspace_read_bytes` 写死 64 KiB 封杀图片/PDF/音频：支持按 `offset` + `maxBytes` 分块流式读，默认上限对齐 20–50 MiB 可配（`host/plugin/node-workspace.ts:26,224-236,469`、`crates/prologue-host-tauri/src/workspace.rs:18,297-313`）。
- **`HP-19`** `[彻底删除][高]` **彻底删除** 4 个离线取证整文件（`node-storage-verification.ts`、`node-storage-inspection.ts`、`node-storage-inspection-files.ts`、`node-storage-existing.ts`）、加密游标与 `NodeRecoveryCloseFailure`；恢复标准 SQLite 长连接 + WAL + Windows 支持；目录扫描忽略 `.DS_Store` 等无关隐藏文件（`host/plugin/node-indexed-records.ts:46-59,89,92-183,244-277`、`node-storage-reader.ts:106-142,289-294,379-413`）。
- **`HP-20`** `[宽松放开][高]` 双端 `dispatch` 将 `expiresAtMs` 仅用于 `openDispatch` 开闸前检查，删除 `closeDispatch` 超时拒绝（避免慢工具永久卡 `unknown`）；停止落盘单调钟；清理永远命不中的 `host-receipt` 死分支（`host/plugin/node-dispatch.ts:23-24,93,100-101,129-139,172-183`、`crates/prologue-host-tauri/src/dispatch.rs:23,55-56,127,138-139,177-198,243-265`）。
- **`HP-21`** `[宽松放开][高]` 网络层放开 `web`/`mcp` `GET` 与逐跳 SSRF 校验的无认证图片重定向；重试码补 `529`/`500`；`connectTimeoutMs` 拿到响应头即清；增加显式 `allowedPrivateHosts`/`privateNetwork` 放行自建 Ollama/vLLM（云元数据 `169.254.169.254` 永远硬拒）；支持系统代理与 `https://`/`socks5://`（`host/plugin/node-network.ts:44,155,387-393,438,548,607-610`、`network-guard.ts:42,116-123,159-176,207-234`、`node-outbound.ts:17,70-83,197-199`、`crates/prologue-host-tauri/src/network_guard.rs:17-18,58-92,149-176`）。
- **`HP-22`** `[彻底删除][高]` **彻底删除** `node-headless.ts` 人为摘除 `intake` 与拒附件代码块（CLI/Server/Daemon 允许从授权目录/内存字节吸入多模态）；缺失可选凭证环境变量记 `missing` 不炸启动；允许授权已配置根的子目录（`host/plugin/node-headless.ts:31,45,69-89,107-116,148,168-199`）。
- **`HP-23`** `[宽松放开][高]` 命令环境黑名单收窄为真注入/真密钥（`LD_*`/`DYLD_*`/`NODE_OPTIONS`/`AWS_SECRET_ACCESS_KEY`/`GITHUB_TOKEN`），允许白名单放行 `SSH_AUTH_SOCK`/`PYTHONPATH`/`AWS_REGION`/`GITHUB_REF` 等研发 env；`PATH` 仅删 `.`/相对项绝不跨根抹除 `$HOME` 工具链与 `.venv/bin`；主进程退出给短宽限即返回退出码；修 `closeInteractive` 泄漏与 `startBackground` 超时（`host/plugin/node-command-env.ts:54-74,79-106`、`node-processes.ts:22-24,224,294,357,399-411,577-606`、`crates/prologue-host-tauri/src/processes.rs:594,687-705`、`tests/command_path.rs:159-218`）。
- **`HP-24`** `[宽松放开][中]` `listDir` 排序上限由 256 提至 2000 并返 `truncated`；写队列按 `rootRef` 分片取消跨项目单锁；`changePath` 走原子 `rename`/`unlink` 不损坏二进制；检查点惰性加载+淘汰且按规范路径归属（拆 inode 重克隆丢检查点死锁）（`host/plugin/node-workspace.ts:22,90-92`、`node-mutation.ts:37-49,55,148-161`、`node-checkpoints.ts:69-151,329-350`）。
- **`HP-25`** `[宽松放开][中]` `node-intake.ts` `holdBytes` 放开所有合法媒体类型并启动清旧；`node-lease.ts` 租约文件名改 `sha256(resource)` 恒定 64 字节（修复 ~80 字符路径崩溃）；`node-log.ts` 改批量/异步刷盘取消每行同步 `fsync`（`host/plugin/node-intake.ts:354-376`、`node-lease.ts:48-52`、`node-log.ts:24,83-96`）。

#### 原生 Rust Crates（`prologue-host-contract` + `prologue-host-tauri` + `tauri.ts`：6 项）
- **`HP-26`** `[宽松放开][高]` Tauri Rust 移除 `.no_proxy()`（修复击穿代理且握手谎报 `proxy: "system"`）、复用长寿命 `reqwest::Client` 连接池、完整按 `408/429/500/502/503/504/529` 与 `Retry-After` 填 `retryable`（`crates/prologue-host-tauri/src/lib.rs:1236-1241`、`network_calls.rs:268-285`、`packages/sdk/src/host/plugin/tauri.ts:903`）。
- **`HP-27`** `[宽松放开][高]` Tauri Rust 交互进程 `BoundedStream` 升级为滑动消费环形缓冲，读取推进即释放旧字节，根除 64 KiB 生命周期硬顶杀死桌面 stdio MCP（`crates/prologue-host-tauri/src/processes.rs:12,76-85,141-150,231-240,746-750`）。
- **`HP-28`** `[宽松放开][高]` 抹平 Tauri Host 与 Node Host 能力割裂：放开桌面端回环 `model+none`（无密码 Ollama）、`GET`、`maxResponseBytes`/`imageDownloadOf`；补齐 `connectTimeoutMs`/`idleTimeoutMs`/`truncated`；二进制走 Raw/Base64 消 IPC `number[]` 4 倍膨胀（`packages/sdk/src/host/plugin/tauri.ts:90,102,117-146,352-381,525,1027-1049,1239-1261`、`crates/prologue-host-tauri/src/lib.rs:1001-1015,1194-1197`）。
- **`HP-29`** `[彻底删除][高]` **彻底删除** Tauri `storage.rs` 加密游标与 `.json.cas` 崩溃永久锁记录；主密钥在 Rust 私有内存缓存一次（不再每次读写翻页狂调 OS Keychain）；改用标准本地 SQLite WAL 事务消除 `commit_batch` 三次重读（`crates/prologue-host-tauri/src/storage.rs:195-222,300-361,429,444-458,482,530-556`）。
- **`HP-30`** `[宽松放开][中]` 补齐 Tauri Windows 抽象、统一双端 `list_dir` 不静默隐藏 `dist`/`target`、写补丁保留原文件可执行 mode、`credential_replace` 保留 `label`、`lease.rs` 用 `sha256` 命名并跳过单条坏租约（`crates/prologue-host-tauri/src/workspace.rs:29,180-191,612-614`、`mutation.rs:346-375,447-492,616,684-691`、`credential.rs:101-115,164,174`、`lease.rs:18,84,274-285,313-336`）。
- **`HP-31`** `[前移指引][中]` `prologue-host-contract` & `HostGrants` 通过构建期单一真相 ACL 模板与 `build.rs` 检查替代运行时手工镜像双份能力开关（`crates/prologue-host-tauri/src/lib.rs:73,189-195,310-311`、`tests/capability_truth.rs:1-150`、`crates/prologue-host-contract/src/lib.rs:30-69`）。

#### 顶层公开入口（2 项）
- **`HP-32`** `[彻底删除][中]` **彻底删除** `packages/sdk/src/index.ts` 几十个内部 `assert*`/`MAX_*`/`PROBE_MAX_TOKENS`/`ELICIT_LIMITS` 导出与 `node.ts:18,25-27` 4 个离线取证恢复导出；从 `node.ts` 导出 `createNodeMcpAuthPort`；补齐 `tauri.ts` 类型导出（`packages/sdk/src/{index,node,tauri,experimental}.ts`）。
- **`HP-33`** `[前移指引][中]` 将格式/Schema/配置一致性 `assert*` 校验从运行期强杀前移至开发与构建期诊断入口（如 `@prologue/sdk/dev-check` 或插件构建检查 CLI）。

### 3.5 能力与平台 17 模块（`PL-01..35`：35 项）

- **`PL-01`** (`kernel`) `[彻底删除][高]` **彻底删除** `GENERIC_SECRET_HINT_RE` 宽词缀正则（停拦 `api_endpoint`/`token_count`/`key_binding`），仅保留高置信真密钥格式（`sk-proj-`/`ghp_`/`AKIA`/`-----BEGIN PRIVATE KEY-----`）；`BROAD_UNIX_PATH_RE` 收窄为真实本机 Home/绝对盘符路径，不再毁 `/api/v1/users`（`kernel/core/redact.ts:17,23`）。
- **`PL-02`** (`kernel`) `[宽松放开][高]` `sniffMediaType` 检查 bytes `8..12` brand（`M4A `/`M4B ` → `"audio/mp4"`），补齐 FLAC/WebM/SVG/DOCX/ZIP 魔数（`kernel/core/media-type.ts:61-68`）。
- **`PL-03`** (`kernel`) `[彻底删除][中]` 随本合同裁撤限制同步从 `kernel/core/error-codes.ts:1-769` 删除 35–50+ 僵尸错误码（清单见 §5.2）。
- **`PL-04`** (`runtime`) `[宽松放开][高]` `runIdempotent` 纯本地/非外部写失败自动释放 `claimed` 或记终态错误，补齐显式 `release`/`resolveReconcile` API（`runtime/core/idempotency.ts:40-48,92-105`）。
- **`PL-05`** (`runtime`) `[宽松放开][中]` `registry-store.ts` 消除 3 次串行回落读；允许重建已清理版本；改用明确分隔符/双射编码消除 `acme` vs `acme.sub` 前缀冲突误报对账（`runtime/core/registry-store.ts:252-260,431-438,646-648`）。
- **`PL-06`** (`runtime`) `[宽松放开][中]` 从 `HARD_BOUNDARIES` 移除非安全性的 `"system-tool-atoms"`，提供更贴近真实应用的默认装配预设（`runtime/core/preset.ts:53-67`、`slots.ts:139-190,266-276`）。
- **`PL-07`** (`function`) `[彻底删除][高]` **彻底删除**零外部副作用纯无状态 `FunctionEngine` 的强制 `idempotencyKey` 与 `prepared→dispatched→settled` 永久对账死锁（仅在显式缓存复用时可选提供键，超时/非 JSON 直接允许重试）（`function/core/execute.ts:158-198,255-257,290-297`）。
- **`PL-08`** (`function`) `[宽松放开][中]` 支持一步内联运行有限函数与同版本热重载覆盖注册（`function/core/contract.ts:44-51,98-105`）。
- **`PL-09`** (`app-data`) `[彻底删除][高]` **彻底删除** `SECRET_HINTS` 字段名子串黑名单（停拦 `tokenCount`/`maxTokens` 报 `APPDATA_HEADER_UNSAFE`）（`app-data/core/collection.ts:91,120-121`）。
- **`PL-10`** (`app-data`) `[彻底删除][中]` **彻底删除** `list()` 游标绑定全集合 `entry.epoch` 致无关写入杀翻页（`APPDATA_PAGE_STALE`），改标准基于 key/id 的稳定键集分页（`app-data/core/collection.ts:388-397`）。
- **`PL-11`** (`app-data`) `[宽松放开][中]` 允许直接以新 shape 覆写旧行（删 `APPDATA_SHAPE_STALE`）；支持 `n→n+k` 跨版本迁移；`operations` Map 加容量上限；二进制改 Base64/字节持久化（`app-data/core/collection.ts:232,235-242,275-285,298`、`migrate.ts:43-49`）。
- **`PL-12`** (`artifact`) `[彻底删除][高]` **彻底删除** `assertIndexSafe` 键名含 `key`/`token` 正则拦截（停拦 `primaryKey`/`sortKey`/`keywords`/`hotkey`/`keyPoints`/`tokenCount`），放宽 200 字索引值上限（`artifact/core/artifact.ts:184-199`）。
- **`PL-13`** (`artifact`) `[宽松放开][中]` 开放直接创建/改标题更新入口（`preview()→commit()` 改可选）；`registerType` 幂等；移除 `promote(ref, boolean)` 形式主义参数并区分错误码（`artifact/core/artifact.ts:127-135,316-325,349-360,414-429`）。
- **`PL-14`** (`delivery`) `[彻底删除][高]` **彻底删除** Agent 间内部通信信封的 `includeGenericHints` 与 `hasRawPath` 禁令（停拦含 `<repo>/src/foo.ts` 路径或 `api_endpoint`/`token_budget` 报 `DELIVERY_BODY_UNSAFE`，仅脱敏高置信真密钥）（`delivery/core/envelope.ts:183-187,262-263,322-323,432,528`）。
- **`PL-15`** (`delivery`) `[宽松放开][中]` 放宽 `maxBodyChars`/`maxHops`/`maxFanOut`/TTL 默认上限并可配；允许从 `queued`/`delivered` 直接完成或回复；`cancel()` 幂等；终态信封加有界淘汰（`delivery/core/envelope.ts:174-181,400-426,462-512`）。
- **`PL-16`** (`data-source`) `[彻底删除][高]` **彻底删除** `statement.ts:216` & `mutate.ts:72` 全语句粗暴词法扫（根治封杀 `SELECT replace(...)`、只读 `PRAGMA table_info(...)` 与全部 `INSERT ... ON CONFLICT DO UPDATE / DO NOTHING` UPSERT），改驱动只读事务 + 首词/语句级解析，仅对无 `WHERE` 的 `DROP`/`TRUNCATE`/`DELETE` 做确认提醒（`data-source/core/statement.ts:216-220,249-256`、`mutate.ts:72-85`）。
- **`PL-17`** (`data-source`) `[宽松放开][高]` 免 `SELECT` 前强制 `inspect()` 传指纹；已物化游标不再因无关表变化报错；超 `maxRows`/`maxBytes` 返回 `truncated: true` 而非 `failed`；补齐 `unregister()`；区分普通 SQL 语法/约束错与真网络断连对账（`data-source/core/query.ts:95,183,244-262,319`、`registry.ts:307-312,426-440`、`mutate.ts:367-372`）。
- **`PL-18`** (`hooks`) `[宽松放开][高]` `commandHook` 载荷改走 `stdin`（防 `ARG_MAX` 与 `ps aux` 泄露）、补环境白名单、exit-0 空 stdout 视为 `allow/pass`；`promptHook` 超时提至 30s 且容忍 Markdown 代码围栏 JSON（`hooks/plugin/transport.ts:27,96-123,164-188,228-238`、`verdict-text.ts:18-62`）。
- **`PL-19`** (`hooks`) `[宽松放开][中]` `bus.register()` 支持 `replace: true` 热替换；全局 `MAX_INFLIGHT_FIRES = 64` 改排队或按 Session 独立计数，绝不因别会话繁忙对无关工具静默返回 `deny`（`hooks/core/bus.ts:278-281,337-345`）。
- **`PL-20`** (`observability`) `[宽松放开][中]` `event-log` 支持字节偏移/索引跳读（不再每次翻页从字节 0 扫 EOF）、真正实现 `subscribe({ after })`、提高缓冲上限并做流式合并背压（`observability/core/event-log.ts:38,154-164,184-213`）。
- **`PL-21`** (`observability`) `[宽松放开][中]` 开放扩展卡片类型且超限保留预览切片不清空成 `[]`；`audit.project()` 补齐全量现代 Run 事件映射并加有界环形缓冲（`observability/core/card.ts:13-15,33-38,97-127`、`audit.ts:118-140,153-157`）。
- **`PL-22`** (`observability`) `[前移指引][低]` 录制夹具脱敏合规前移测试/CI 指引，不再运行期默认拒收强逼传 `{ allowRecorded: true }`（`observability/core/fixtures.ts:32-52`）。
- **`PL-23`** (`resource`) `[宽松放开][高]` 批量吸入支持部分成功返回明细（不再第 10 个坏文件毁前 9 个）；允许并发 `batch.add()`；修复 `Math.min(32 MiB, 8 MiB)` 误压齐 `maxItemBytes` 配置（`resource/core/intake.ts:82-88,128,170-191`）。
- **`PL-24`** (`resource`) `[宽松放开][高]` 删除原始大文件时派生缩略图/解析文本保留独立可用（仅标 `originDeleted: true`）；允许跨 `original`/`derived` 复用；`hydrate()` 遇孤立血缘边记录告警并自动清理，绝不砖化 `createRuntime()`（`resource/core/lineage.ts:140-158`、`publish.ts:778-782`）。
- **`PL-25`** (`resource`) `[宽松放开][中]` `stage()` 允许流式暂存不预传精确 `byteLength`；提高 `maxOpenStages` 上限；修复 `publishDurable` 持久化 `mediaType`（`resource/core/publish.ts:385-391,477-483`、`stored-resource.ts:96-102,153-165`）。
- **`PL-26`** (`plugin`) `[彻底删除][高]` **彻底删除** `PluginCatalog` 目录索引源 40 位 Git SHA 硬禁令与 1 条缺 SHA 连坐作废整本 200 项目录（支持分支/标签/HTTPS 索引，坏条目单条跳过并告警）（`plugin/core/catalog.ts:91-116,142-162`）。
- **`PL-27`** (`plugin`) `[前移指引][中]` 由声明的工具/MCP/技能自动推导基础权限集，将清单双份抄写一致性校验前移至插件构建打包 CLI 与开发指引（`plugin/core/manifest.ts:199-235`）。
- **`PL-28`** (`scenario-pack`) `[前移指引][高]` `roster`/`planning`/`memory` 改为可选默认；修复 `packsAreCompatible` 允 `afterWriteCheck: false`；`OFFICIAL_CODING_PACK` 将 `coding.notebook-edit` 改可选；包结构校验前移构建期（`scenario-pack/core/pack.ts:215-245,280-290,303-315`、`plugin/official.ts:87-105`）。
- **`PL-29`** (`skill`) `[彻底删除][高]` **彻底删除** `skill/plugin/git.ts` `NO_ENV = []` 清空全部环境变量，保留 `SAFE_GIT_FLAGS`（`core.hooksPath=/dev/null`）同时透传 `PATH`/`HOME`/`HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`/`SSH_AUTH_SOCK`（`skill/plugin/git.ts:48,165,176,187`）。
- **`PL-30`** (`skill`) `[宽松放开][高]` `MAX_SKILL_BODY_CHARS` 提至可配 ≥100K；`fillSkillBody` 字符串直接插值不套 JSON 引号、无 schema 允许传参；元数据字数检查前移构建指引；运行中 `SKILL.md` 被改继续用开跑快照不崩 Run（`skill/core/invoke.ts:147,178-197,211-226`、`definition.ts:382-384,404-418`、`discovery.ts:116-123`）。
- **`PL-31`** (`character`) `[宽松放开][中]` 支持一步创建即可用（或默认 `published`），不带 `@version` 的裸角色名自动解析唯一/最新版本（`character/core/profile.ts:118-128,182-202,226-231`）。
- **`PL-32`** (`source`) `[宽松放开][高]` 隔离坏块后只要有有效块即置 `ready = true`（不再永久 `SOURCE_INDEX_NOT_READY`）；支持直接 `purge()` 免先 `revoke`；超 `maxChunks` 截断标 `truncated: true`；`ingestWebPage` 正常索引截断长网页；增强多词评分搜索（`source/core/source.ts:256-260,297-317,347-364`、`ingest.ts:22,144-158,202-213`）。
- **`PL-33`** (`source`) `[宽松放开][中]` LLM 抽取回复超 2000 字截断返回不弃果、允许空结果、>100K 分块抽取；搜索自动夹紧 `limit`；`tavily.ts` 单条缺 URL 跳过不毁全批并支持 GET 搜索接口（`source/core/extract.ts:38-41,125-136,151-173`、`search.ts:112-116,193-215`、`plugin/tavily.ts:40-48`）。
- **`PL-34`** (`ui-control`) `[宽松放开][高]` `observationTtlMs` 从 10s 提至 120s+ 可配；`scroll`/`hover`/`wait` 降为 `safe-read` 零审批；`assess()` 抖动不无故升级成不可逆；`observe` 遇 `ask` 走正常询问而非硬拒；`identity()` 允许忽略 `#hash`/追踪参数；导航按项目/浏览器信任列表平滑放行（`ui-control/core/surface.ts:358-361,517-563,733-750`、`control-operations.ts:50-57,117-138,156-162,338-344`）。
- **`PL-35`** (`testing`) `[宽松放开][低]` `MemoryHost` 补齐 `GET`/`imageDownloadOf` 与真实 Host 保持同一合同，`MemoryStorage` 支持直接 `purge()`（`testing/api/memory-host.ts:449`、`memory-storage.ts:144-149`）。

### 3.6 实施时同步松绑的 25 组规格与切片根源文档

实施上述代码改动时，按 `AGENTS.md §4` 同步修订下列滋生过度限制的文档条款，确保文档与代码一致：
- **`STD-01` ～ `STD-06`**：[`AGENTS.md`](../../AGENTS.md)（已随本批修订 §3.5.1 / §3.7.1–3.7.4 / §6.12）、[`harness-optimization-plan.md`](./harness-optimization-plan.md)（已同步校准）、`docs/product/architecture.md`（收窄启动读回坏行不砖化全机）、`docs/product/requirements/programs/extension-seams.md`（区分安全底线与可选默认件）。
- **`DOC-01` ～ `DOC-12`**（核心 6 模块）：`docs/slices/input-handling.md`、`ask-user-fields.md`、`compaction-retention.md`、`workspace-secret-scan.md` 及 `docs/product/requirements/` 下对应 `workspace/{root,patch,checkpoint}.md`、`context/{ignore,untrusted,compaction}.md`、`tool/system.md`、`effect-policy/{pending,rules}.md`、`agent/{start-input,loop,todo}.md`、`session/metadata.md`。
- **`OM-S01` ～ `OM-S04`**（编排与记忆）：[`memory-strategy.md`](./memory-strategy.md)、`docs/slices/taskboard-collaboration.md`、`docs/slices/subagent-user-input.md`、`docs/slices/ask-user-parked-restart.md` 及对应 `memory/`、`orchestration/`、`runtime/composition.md` 分册。
- **`HP-34` ～ `HP-36`**（协议、MCP 与 Host）：`packages/sdk/src/host/README.md` 及 `model/{structured-output,protocol,call,catalog,speech}.md`、`mcp/{invoke,elicit,connection,resources}.md`、`host/{headless,storage,dispatch,sandbox,network}.md`。

---

## 4. 架构收口：目录两层模型 + `12 → 1` 权限门收口对接 `UnifiedPermissionService`

### 4.1 本机目录极简两层模型（拆除 6 重目录仪式）

1. **彻底拆除的 6 重目录仪式**：
   - `workspace/core/root.ts:233,369-371`：进程退出授权即废、`ROOT_NOT_FOUND` 重启重授/领养仪式；
   - `workspace/core/root.ts:236-251,426`：已授权本地目录默认 `trusted: false` 二次信任闸；
   - `workspace/core/root.ts:58-63,302`：`unusedRoots` 一次性续借 `WeakSet`；
   - `workspace/core/root.ts:66-70,383-402`：`copyOf` 副本血缘与 `POSTURE_RANK` 只许收窄硬拒；
   - `workspace/core/root.ts:76-85,643-646` + `host/core/workspace-path.ts:4` + Rust `workspace.rs:12`：`.gitignore` 拦点名 `read`、`node_modules` 禁只读、`.prologue`/`.claude`/`.husky` 永禁写；
   - `agent/core/agent-permissions.ts:19-21` + `composition/core/subagent-continuation.ts:25-43,187,202-204` + `host/plugin/node-checkpoints.ts:348`：强锁 `["."]`、重启换根百行仪式、inode 变动丢检查点。
2. **收口后的两层模型**：
   - **第一层（OS 授权 + 极简硬红线）**：用户本机授给消费 App 的目录默认可访问，Host 仅守 `realpath`/`O_NOFOLLOW` 越根逃逸、`~/.ssh`/真私钥/真实 `.env`/`.git/objects`/系统高危目录红线；
   - **第二层（项目级 `read-only` / `workspace-write`）**：目录权限直接承接项目级读写开关，项目内主 Agent、子代理（多只读并发共享 `OM-O03`）、工具与命令统一继承。

### 4.2 `12 → 1` 碎片权限门收口映射表（对接消费 App `UnifiedPermissionService`）

| 原 Prologue 内部碎片门（12 处） | 原痛点 | 收口后去向（唯一薄适配接口） |
| --- | --- | --- |
| 1. `effect-policy/core/rules.ts` 9 层求值器 + `OWNER_TOOL_ASK` `WeakSet` | `sandbox-grant` 压死 `standing-approval`，双层默认拒绝打架 | **保留为唯一策略评估 Port**，精简为 4 级清晰链：**硬底线 → 显式拒绝 → 用户已批/记住允许 → 轻量姿态默认**，由消费 App `UnifiedPermissionService` 一次性挂接 |
| 2. `tool/core/system.ts` 47 工具滥标 `mutate-external` + `invoke.ts` `safe-read` 钩子转拒 | 编排壳与只读工具制造海量假审批 | 重定级真实副作用，编排壳不重复审批，归并唯一策略 Port |
| 3. `agent/core/modes.ts` + `start-input.ts` + `agent-permissions.ts` | 默认 `plan`、无档案封记忆、仅许 `["."]` | 仅留轻量只读/读写模式映射，不再自造独立拦截墙 |
| 4. `workspace/core/root.ts` + `mutate-command.ts` + `secrets.ts` | `.gitignore` 拦读、禁写 `.claude`/`.husky`、全命令 `mutate-external`、不可关扫描 | 回归目录两层模型，命令按真实风险分级过唯一策略 Port，扫描改可确认告警 |
| 5. `context/core/screening.ts` + `ignore.ts` + `provenance.ts` | 正则阻断受信任 `AGENTS.md`、篡改源码、误封 `.npmrc` | 彻底退出权限裁决（仅保留来源分级与真私钥/真 `.env` 过滤） |
| 6. `host/plugin/node-network.ts` + `node-processes.ts` + `node-headless.ts` | `beforeModelDispatch` 多跳复核、跨根抹 `PATH`、无界面摘 `intake` | Host 退回极简硬底线（越根/SSRF 云元数据/密钥隔离/`shell:false`）+ `AbortSignal` |
| 7. `crates/prologue-host-tauri/src/lib.rs` `HostGrants` | 手工双份镜像 Tauri ACL | 拆除运行时双份开关，构建期单一真相 |
| 8. `mcp/plugin/{stdio,http}.ts` `McpRequestGuard` | 4 段式逐请求租约 + 只读也进对账 + 强绑可写根 | 归并统一策略 Port + `AbortSignal`，只读免对账 |
| 9. `memory/core/access.ts` 7 个独立回调 + `node-recovery-*` 双轨鉴权 | 单次召回 9 轮鉴权、漏接 1 个即 `unavailable` | 收口为单一轻量 `authorize(req)`（复用 `UnifiedPermissionService`）+ 内置本机单用户默认 |
| 10. `orchestration/core/envelope-scope.ts` 紧邻拓扑门 | 把 TaskBoard 父子/兄弟拓扑当通信权限系统 | 拆除拓扑门，回归同项目/同会话统一边界 |
| 11. `ui-control/core/surface.ts` + `control-operations.ts` | `scroll`/`hover`/`wait` 需审批、`observe` 遇 `ask` 转拒 | 仅敏感写提交与跨源导航过唯一策略 Port |
| 12. `data-source/core/statement.ts` + `mutate.ts` 词法拦截门 | 误杀 `SELECT replace()` 与全部 `ON CONFLICT DO UPDATE` | 靠驱动只读事务 + 写操作过唯一策略 Port |

### 4.3 四层边界拆分（对齐 [`AGENTS.md`](../../AGENTS.md) §3.7）

1. **硬边界（不可配、不可插件关掉）**：§7 五条硬安全底线（密钥隔离、Host 路径/SSRF/命令注入边界、真实不可逆外部写副作用单链、单一写主人与取消/撤权零写及迟到隔离、指令与数据信任分级）。
2. **插件 / 可装配**：`model-protocol`、`context-compaction`、`document-parser`、`guardrail`、`hook-transport`、`effect-policy` 策略评估 Port、`memory.authorize`、`exporter`；提供 `D-46` 可选官方标准默认件包，显式 `disabled` 槽保持零调用。
3. **App 可配置**：`config.<module>` 统一承载全部松绑后默认阈值（`agent.maxTurns: 20`、`tool.maxTimeoutMs: 180_000`、`host.leaseWaitMs: 500`、`model.priceEstimator`/`promptCache`/`timeoutMs`、`tool.pinnedToolNames`、`ui-control.observationTtlMs` 等），超限安全夹紧；消费 App 通过 `UnifiedPermissionService` 统一挂接唯一策略评估 Port 与 `memory.authorize`。
4. **终端用户可调**：目录项目级「只读/可读写」、项目 AI 信任档位、缺 OS 沙箱知情确认、MCP 信任与一次性审批决定归消费 App 界面，SDK 只消费冻结输入与发回执。

---

## 5. Zero Dead Code 彻底清理清单（预计净减 5,000–7,000 行生产代码）

凡裁撤的限制、仪式与胶水，**严禁保留关闭开关、注释块或空壳**，须在同一波次连根清除：

### 5.1 11 个整文件彻底删除清单

| # | 精确文件路径（`origin/main`） | 规模 / 关联编号 | 彻底删除原因 |
| ---: | :--- | :---: | :--- |
| 1 | `packages/sdk/src/agent/core/input-handling.ts` | ~420L / `A-01` | 无权威 `acknowledge-inputs` 官僚提醒、永久 `[input id]` 注入与 8×5×7×5 校验机 |
| 2 | `packages/sdk/src/host/plugin/node-storage-verification.ts` | `HP-19` | 把同进程 App 当敌对攻击者的离线密封存储取证 |
| 3 | `packages/sdk/src/host/plugin/node-storage-inspection.ts` | `HP-19` | 同上：离线存储取证检视仪式 |
| 4 | `packages/sdk/src/host/plugin/node-storage-inspection-files.ts` | `HP-19` | 同上：目录文件法医扫描（`.DS_Store` 锁库根因） |
| 5 | `packages/sdk/src/host/plugin/node-storage-existing.ts` | `HP-19` | 同上：离线存储存在性取证辅助 |
| 6 | `packages/sdk/src/memory/core/purge-coverage.ts` | ~64L / `OM-M16` | Session 关联清除 4–5 次嵌套复鉴与反幂等报错 |
| 7 | `packages/sdk/src/memory/core/memory-reconciliation.ts` | ~125L / `OM-M10` | 反僵尸墓碑屏障 |
| 8 | `packages/sdk/src/memory/core/candidate-reconciliation.ts` | ~88L / `OM-M10` | 待决候选 `cancelCandidate` 墓碑屏障 |
| 9 | `packages/sdk/src/composition/plugin/node-recovery-purge-authority.ts` | ~38L / `OM-C18` | 冷恢复操作前后双轨重复鉴权壳 |
| 10 | `packages/sdk/src/orchestration/core/checker-params.ts` | ~52L / `OM-O09` | 误复用 16 关键字模型子集卡崩非模型检查器（整删或并入薄封装） |
| 11 | `packages/sdk/src/memory/core/purge-selection.ts` | ~97L / `OM-M16` | 反幂等清除选择与策略指纹锁（整删或裁剪 80%+ 并入 `memory-purge.ts`） |

### 5.2 大块死代码段、入口导出瘦身与僵尸错误码清理

- **大块死代码段彻底删减**：
  - `effect-policy/core/effect-persistence.ts:8-78`（跨 6 文件 `OWNER_TOOL_ASK` `WeakSet`）；
  - `context/core/pack.ts:157-168`（受信任指令正则阻断）、`provenance.ts:206-219`（`neutralizeFakeMarkers` 源码篡改）、`compaction.ts:154-163`（摘要正文扫 47 工具名）；
  - `session/core/opening.ts:48-61`（重复短句禁续聊）；
  - `tool/core/system.ts:461-470` + `agent/core/system-tools-agent.ts:445-462`（`bounded-script` 死桩）；
  - `host/plugin/node-storage-reader.ts` & Rust `storage.rs`（AES-GCM 加密翻页游标与 `.json.cas` 写声明）；
  - `host/plugin/node-dispatch.ts:129,172` & Rust `dispatch.rs:177,243`（超时拒收口 + 死 `host-receipt` 分支）；
  - `host/plugin/node-headless.ts:107-114,194-195`（摘除 `intake` 代码块）；`crates/prologue-host-tauri/src/lib.rs`（重复 `HostGrants` 与 `.no_proxy()`）；
  - `model/core/adapter.ts:627-683`（`MODEL_TOOL_NOT_DECLARED` 整轮强杀）、`structured.ts:53-108`（16 关键字拒杀）、`openai-speech.ts:57-79`（`0x7b` 魔数）；
  - `mcp/core/protocol.ts:391-395`（静默丢工具）& `lifecycle.ts:392-396`（本地重复校验）；
  - `memory/core/content.ts`（`memoryDataFields` 原型警察删 85%）、`memory-record.ts:487-652`（150 行读时验尸）、`promotion.ts`（2PC 撤销账本删 70%）、`memory-read.ts` 二次重读重鉴；
  - `composition/core/subagent-continuation.ts`（`requireRenewedRoot`/`claimUnusedWorkspaceRoot`/`list({})` 删 60%）、`agent-run-drive.ts:541-543`（自定义循环禁记忆）；
  - `orchestration/core/envelope-scope.ts`（紧邻拓扑门删 75%）、`subagent-recovery.ts:152-154`（缺子会话锁父）；
  - `kernel/core/redact.ts:17`（`GENERIC_SECRET_HINT_RE`）、`app-data/collection.ts:91,388`（`SECRET_HINTS` 与 epoch 锁）、`artifact/artifact.ts:184-199`（`key` 拦截）、`data-source/statement.ts:216` & `mutate.ts:72`（全句词法扫 `replace`/`do`）、`function/execute.ts:158-198`（无状态函数死锁）、`skill/plugin/git.ts:48`（`NO_ENV=[]`）、`plugin/catalog.ts:91-116`（目录 40 位 SHA 锁）；
  - 过激熔断器相关死实现与测试（`D-32`）。
- **顶层入口导出瘦身（`HP-32`）**：清理 `packages/sdk/src/index.ts` 中几十个内部 `assert*` 守卫与写死 `MAX_*`/`PROBE_MAX_TOKENS`/`ELICIT_LIMITS` 导出；清理 `packages/sdk/src/node.ts:18,25-27` 4 个离线取证恢复导出；从 `node.ts` 导出 `createNodeMcpAuthPort`；补齐 `tauri.ts` 类型导出并同步刷新唯一公开面快照 `packages/sdk/test/public-api.snapshot.txt`。
- **僵尸错误码清理（`PL-03`，`kernel/core/error-codes.ts` 287 码中预计裁撤 35–50+ 码）**：`AGENT_INPUT_NOT_READ`、`AGENT_INPUT_REF_REJECTED`、`AGENT_LEAVE_PLAN_STALE`、`CONTEXT_INBOUND_HELD`、`TOOL_PARALLEL_LIMIT`、`MODEL_TOOL_NOT_DECLARED`、`APPDATA_HEADER_UNSAFE`、`APPDATA_PAGE_STALE`、`APPDATA_SHAPE_STALE`、`DELIVERY_BODY_UNSAFE`（误杀分支）、`DELIVERY_SCOPE_REQUIRED`、`DELIVERY_SCOPE_REFUSED`、`DATA_SOURCE_SCHEMA_DRIFTED`、`ARTIFACT_PREVIEW_STALE`、`MEMORY_SCOPE_CHANGED`、`MEMORY_PROMOTION_RECORD_PENDING`、`FIXTURE_NOT_USABLE`、`CARD_KIND_UNKNOWN`、`RESOURCE_LINEAGE_BROKEN` 等。
- **解锁消费侧 Molis Work 胶水清零（供第 `113-8` 批联动）**：本合同落地后，消费 App `horizontal/agent-host/src/adapters/`（103 文件 / 17,352L）中 **34 个受迫胶水文件（~4,069L）**可直接整删或归并 70%+（离线取证/开口归属/原始输入/正则筛查 5 文件 296L、多层审批/审阅文档/精确权限 7 文件 1,017L、记忆多轨鉴权/2PC/冷恢复 4 文件 464L、写后检查/外部检查器 6 文件 649L、任务板/委派/等待/停止守卫 7 文件 1,008L、重启恢复/能力补丁 5 文件 623L）。

---

## 6. 测试、门禁与 CI 瘦身方案（26 删 + 97 TS / 3 Rust 改 + 104→~28 合）

基线（`origin/main` `8c80bab3`）：454 个 TS `.test.ts`（140,508L / 4,926 用例）+ 3 个 `.typecheck.ts` + 2 份快照（16,724L）+ `scripts/quality-gates.test.mjs` + 20 个 Rust 测试文件（123 用例）+ 5 个门禁脚本 + `.github/workflows/quality.yml`。

### 6.1 直接删除 / 迁出测试树的 26 个 TS 文件（+ 1,368L 重复快照）

1. **5 个锁死已删规则的测试（整删）**：
   - `packages/sdk/test/workspace-secret-scan.test.ts` & `workspace-secret-scan.live.test.ts`（`D-31`）
   - `packages/sdk/test/circuit-breaker.test.ts` & `circuit-breaker.live.test.ts`（`D-32`）
   - `packages/sdk/test/host-command-hard-deny.test.ts`（`D-20`，将 `sudo`/`mkfs`/越界删并入 `host-command-path.test.ts`）
2. **6 个纯形式主义 / 文档正则 / 重复快照测试（整删）**：
   - `packages/sdk/test/migration-guards.test.ts`（仅将 `package.json` 禁 `file:/link:/portal:` 1 行并入 `scripts/clean-consumer.mjs`）
   - `packages/sdk/test/extension-seams.test.ts`（扫中文注释与表格末列 `>= 4` 字）
   - `packages/sdk/test/error-codes.test.ts`（全仓拼大串数次数 + 强检 `/第 \d+ 段/` 注释）
   - `packages/sdk/test/slot-wiring.test.ts`（硬锁内部函数名 `resolveAssemblyPhase` 与 29 份 README 反引号）
   - `packages/sdk/test/host-ports.test.ts`（花括号正则数接口方法个数，已由 TS 与 `mutator-reach.typecheck.ts` 编译期守住）
   - `packages/sdk/test/public-surface.test.ts` + `packages/sdk/test/__snapshots__/public-surface.txt`（1,368L，完全重复唯一权威 `scripts/public-api.mjs` + `public-api.snapshot.txt`）
3. **4 个纯 `MemoryHost` 假 Live 完全重复（整删）**：
   - `code-mode.live.test.ts`、`handoff.live.test.ts`、`notify.live.test.ts`、`skill-recipe.live.test.ts`（零 `NodeHost`、零子进程，纯用 `createMemoryHost()` 复读同名 `.test.ts`）
4. **11 个长期僵尸 `MINIMAX_API_KEY` 外网 Live（迁出 `packages/sdk/test/` → `evals/live-provider/`）**：
   - `approval-attribution.live.test.ts`、`approval-lands.live.test.ts`、`ask-user-fields.live.test.ts`、`board-shared.live.test.ts`、`character-persona.live.test.ts`、`function-engine.live.test.ts`、`host-headless.live.test.ts`、`image-generation.live.test.ts`、`inbound-screening.live.test.ts`、`s2-readonly-agent.live.test.ts`、`scenarios.live.test.ts`（删去与确定性单测重复的 7 个，仅留 2–3 个端到端冒烟）；另将 3 个本机 GUI/RAM 盘测试（`computer-use.live`、`desktop-computer-use.live`、`host-storage-full.live`）迁至独立 `test:os-smoke`，消灭 `quality.mjs` 手工黑名单。

### 6.2 改写 / 反转断言 / 简化的 97 个 TS 文件 + 3 个 Rust 文件（5 用例）

- **91 个 TS 测试文件按新语义逐条反转/改写**：
  - `D-31`：`patch-guards.live.test.ts:152,176,196`、`workspace-mutate.live.test.ts:112`、`subagent-workspaces.test.ts:1790`、`workspace-ignore.live.test.ts:63,70,162,169`、`context.test.ts:74,94,120,143,155,198-201`、`inbound-screening.test.ts:105`、`agent-context.live.test.ts:132`、`instruction-layers.live.test.ts:88`；
  - `D-20`：`workspace-mutate.live.test.ts:332,341`、`harness-hardening-phase-b.test.ts:320`、`coding-diagnose-after-write.test.ts:314,333,443,597`、`command-review.test.ts:200`；
  - `D-46..53` & `D-36` & `D-04/15/22/28`：`loop-compaction.test.ts`、`agent-compaction-public.test.ts`、`guardrail.test.ts`、`document-parse.live.test.ts`、`ui-control.test.ts`、`slot-state.test.ts`、`slot-injection.test.ts`、`runtime-slots.test.ts`、`effect-policy.test.ts:39,47`、`posture-preset.test.ts:36,52,160`、`agent-start-modes-control.test.ts:42,125,180`、`interactive-process.live.test.ts:114`、`scenario-pack.test.ts`、`session-pack-bindings.test.ts`、`tool-catalog-frozen.test.ts`、`subagent-character.test.ts`、`subagent-continuation-safety.test.ts`、`run-recovery.live.test.ts:756`、`effect-pending-recovery.live.test.ts:157`、`ask-user-parked-restart.live.test.ts:348`、`session-lifecycle.test.ts:134,410`、`agent-budget.live.test.ts:151`、`loop-budget-repair.test.ts:130`、`module-config.test.ts:16`、`tool.test.ts:99`、`host-lease-queue.test.ts:131`、`system-tools-closed-set.test.ts:30,44,68`、`tool-deferral.test.ts:119,374`、`code-mode.test.ts:138`、`agent-collaboration.test.ts:383,417`、`hook-transport.test.ts:254`、`model-reasoning-effort.test.ts:164`、`agent-model-switch.test.ts:166`、`structured-output.test.ts:40,223`、`host-network.live.test.ts:369`、`memory-formation.live.test.ts:92`、`memory-bounded-recall.live.test.ts:277`、`skill-install.test.ts:51,122`、`mcp-schema-annotations.live.test.ts:36`、`plugin-install.test.ts:145,157,292`、`host-handshake-clock.live.test.ts:26`、`host-indexed-storage.live.test.ts`、`memory-indexed-storage.live.test.ts`、`queue.test.ts:166`、`workspace-root.live.test.ts` 等（同步移除 `input-handling*.test.ts` 对 `acknowledge-inputs` 的锁定）；
  - 随目录两层模型与 `HP-19`/`HP-29` 清理，同步删除/精简旧目录仪式与离线密封取证断言（`workspace-grant-adopt.live`、`workspace-copy-root*`、`node-storage-verification*`、`node-recovery-inspection*`、`memory-purge-coverage*`、`envelope-scope*`、`ask-user-fields*`）。
- **1 个结构测试瘦身**：`packages/sdk/test/live-tree.test.ts`（395L → ~160L）——删除 9 条文档格式与 **`composition/core` ≤40 文件 / ≤13,500 行机械计数（L376–382）**；保留 5 条高价值架构图守卫（跨模块禁 deep import、领域层禁直调 `Date.now`/`Math.random`/`randomUUID`、层依赖方向、Tarjan SCC 无环、源码零 NUL）。
- **5 个真实长 sleep 热点改为短超时 / 事件信号 / 虚拟时钟**（立省 35–45s 墙钟）：`command-control.live.test.ts`（~21.9s）、`research-scenario.live.test.ts`（~15.8s）、`ask-user-parked-restart.live.test.ts`（~6.2s）、`command-stop-reason.test.ts`（~2.5s）、`background-waits.test.ts`（纯 `MemoryHost` 用 700ms 真实 `setTimeout` → <5ms）。
- **3 个 Rust 测试文件微调（5 处用例；其余 17 文件 / 118 用例零水分全部保留）**：
  1. `crates/prologue-host-tauri/src/processes.rs:888-902`：移出 `"rm.exe"`/`"chmod.BaT"`，保留 `"sudo"`/`"mkfs"`/`"shutdown"`；
  2. `crates/prologue-host-tauri/tests/processes.rs:197-236,262-286`（3 用例）：对齐 `D-20` 工作区内 `rm`/授权根脚本、非密钥研发 env 白名单与 64KB 留头+尾；
  3. `crates/prologue-host-tauri/tests/mcp_network.rs:556-571`：对齐 `D-53` 放行回环地址 `channel: "model", authScheme: "none"`（无密码 Ollama/LM Studio），公网无认证仍硬拒。
  *(同时按 `HP-18`/`HP-29`/`HP-30`/`HP-31` 同步更新 `workspace_large_read.rs`、`capability_truth.rs`、`command_path.rs:159-218`、`storage.rs:352-448`、`checkpoint_ownership.rs:129-267` 中的过苛旧锁，保留全部真实安全原语断言。)*

### 6.3 合并归拢 104 个碎片/重跑文件 → ~28 文件

- **`packaged-consumer.test.ts` 并入 `scripts/clean-consumer.mjs`**（1 文件）：消除连续跑两次 `pnpm pack` + `pnpm install --offline` 的双倍开销（立省 10–15s）。
- **7 个误标 `.live.test.ts` 的纯内存单测摘后缀归位**：`agent-control-settlement.live`、`evidence-wiring.live`、`hook-events.live`、`memory-extract.live`、`session-rewind.live`、`skill-execute.live`、`subagent-fleet.live`。
- **20 个仅 1–3 用例的薄配对 `.live.test.ts`** 归并为 4–5 个共享 `NodeHost` 夹具的领域集成文件。
- **76 个高度碎片化文件按领域合并**：`memory-*`（48 文件 / 14,012L → **~10 文件**）、`subagent-*`（20 文件 / 8,051L → **~6 文件**）、`input-*-node.live`（5 → **1–2 文件**）、`recovery-*` + `node-storage-*`（8 → **2 文件**）。瘦身后 CI 实跑 TS 测试由 440 降至 **~338**（净减 ~102 个文件模块加载周期）。

### 6.4 门禁脚本与 `.github/workflows/quality.yml` 重构

| 脚本 / 工作流 | 现状病灶 | 重构方案与收益 |
| --- | --- | --- |
| **`scripts/quality-ratchet.mjs` & `quality-gates.test.mjs`** | 锁 800/150/300 行机械计数（违背 `D-59`）；每次串行 fork **436 次 `git show`** + 872 次 TS AST（8–15s） | 彻底删除 800/150/300 行数检查及 2 条门禁单测；仅留 `explicit-any`/`as unknown as`/`@ts-ignore` 3 项类型计数且改 `git diff --name-only` 增量扫描（耗时降至 **<0.2s**） |
| **`scripts/public-api.mjs`** | 唯一公开面权威真值，但被 `public-surface.test.ts` 重复 | **保留作为唯一公开 API 快照**，删除重复的 `public-surface.test.ts` 与 `public-surface.txt` |
| **`scripts/check-doc-links.mjs`** | 硬编码 `grok/` 且绑在代码热路径 | 移出代码核心热路径（CI 仅 `**/*.md` 变更触发）并清理 `grok/` 残留 |
| **`scripts/clean-consumer.mjs`** | 与 `packaged-consumer.test.ts` 重复打包安装 | 吸收 `packaged-consumer.test.ts` 精华与 `package.json` 禁 `file:/link:/portal:` 校验，全流程只跑一次 `pnpm pack` + `pnpm install --offline` |
| **`scripts/quality.mjs` & `.github/workflows/quality.yml`** | 单 Job `macos-latest`（10× 费率）以 `--maxWorkers=4` 跑纯 TS + 无缓存冷编 Rust（8–14m，80–140 计费分/PR） | 拆为 `quality:ts`、`quality:consumer`、`quality:rust`；CI 拆 **`ubuntu-latest` 全核 TS Job ∥ 缓存 `macos-latest` Rust Job**（加 `Swatinem/rust-cache` + `crates/**` 路径过滤，纯 TS PR 0s Rust），单 PR 墙钟 **1.2–2.5m（提速 70–85%）**，账单 **省 75–95%** |

---

## 7. 必须绝对保留的 5 条硬安全底线与必留守卫矩阵（零削弱）

本合同只精准切除无意义限制与官僚仪式，[`AGENTS.md`](../../AGENTS.md) §3.5.1 五条硬安全底线与对应守卫测试 **100% 保持原力、零削弱**：

| # | 硬安全底线 | 必留 TS & Rust 核心守卫测试（零削弱） |
| :---: | :--- | :--- |
| **1** | **密钥只进不出（Secret Isolation）** | `host-secrets.test.ts`、`.live.test.ts`、`security-hardening-phase-a.test.ts`（L62）、`observability-exporter.test.ts`、`memory-export.test.ts`、Rust `src/lib.rs` & `tests/credential.rs` |
| **2** | **Host 路径 / SSRF / 命令注入边界（Host Hard Cage）** | `workspace-root.live.test.ts`、`workspace-symlink-cwd.live.test.ts`、`workspace-ignore.live.test.ts`（真 `.env`/`.ssh`/`id_rsa`）、`resource-intake.live.test.ts`（L108）、`host-storage.live.test.ts`（L148）、`host-network.test.ts`/`.live.test.ts`（L75–310）、`host-enterprise-network.live.test.ts`、`host-command-path.test.ts`（7 用例 + 并入 `sudo`/`mkfs`）、Rust `src/network_guard.rs`、`tests/workspace_grant.rs`、`tests/command_path.rs`（14 用例）、`tests/plugin.rs`、`tauri-contract.test.ts` |
| **3** | **真实不可逆外部写副作用单链与真未知不自动重放** | `host-call-sites.test.ts`（AST 单链守卫！）、`effect-policy.test.ts`（L194–667）、`effect-reconcile.test.ts`、`effect-dispatch-cancellation.live.test.ts`、`effect-pending-recovery.live.test.ts`（不可核实外部动作）、`dispatch-authority.test.ts`、`tool-idempotency.test.ts`、`model-retry.test.ts`、`run-recovery.live.test.ts`、Rust `tests/checkpoint_{ownership,review}.rs` |
| **4** | **单一写主人、跨作用域隔离、取消 / 撤权零写与迟到结果隔离** | `agent-control-public.test.ts`、`agent-control-settlement-node.live.test.ts`、`agent-compaction-public.test.ts`、`tool-timeout-hooks.test.ts`、`command-cancel.live.test.ts`、`session-lifecycle.test.ts`（L295–341）、`host-network-retention.live.test.ts`、`session-lifecycle-retention.test.ts`、`host-storage-concurrency.live.test.ts`、`host-lease*.live.test.ts`、`effect-policy.test.ts`（地板单调性）、`test-storage-roots.test.ts`、Rust `src/network_calls.rs`、`tests/lease.rs`、`tests/storage_concurrency.rs`、`tests/mutation.rs` |
| **5** | **指令与不可信数据来源分级** | `context.test.ts`（L36/51/205 来源必填、数据不提权）、`inbound-screening.test.ts`（不可信外部数据标记）、`session-injection-boundaries.test.ts`、`memory-auto-promotion.test.ts`、`long-session-parts.test.ts`（L76 摘要永为数据）、`harness-hardening-phase-b.test.ts`（L140） |

---

## 8. 正常、失败、取消、恢复预期与分波次验证及换包标准

### 8.1 行为预期

- **正常路径**：消费 App 经公开入口挂载 `UnifiedPermissionService` 到唯一 4 级 `effect-policy` Port + `memory.authorize`；默认配置与可选标准件开箱顺畅，多工具按 `lockOn` 真并发，流式 delta 走追加写热路径，独占记忆 `<5ms`，桌面与 Node Host 能力对齐（支持回环无密码 Ollama、系统代理、分块大读与滑动环形 stdio）。
- **失败路径**：仅触及五条硬底线或显式 `strict` 时 `fail-closed` 并返回稳定错误码；非安全格式/字段偏差、坏行、可选扩展缺失、预防压缩抖动与超限阈值采取宽容降级/夹紧/隔离并记可观察诊断；HTTP 400 溢出稳定分类为闭集零泄密 `details.providerReason` 触发压缩自救。
- **取消路径**：`AbortSignal` / `run.cancel()` 立即中断在途网络、重试退避（无 20ms 轮询）、前景/队列命令与后续业务写盘，清零飞行中 `useTokens`，迟到帧/工具观察不污染终态。
- **恢复路径**：重启时单条损坏会话/记忆/审批/租约记录隔离跳过不砖化全机；本机可核对文件改写比对磁盘指纹自愈，不可核实外部写副作用维持对账态并具备成对核销出口；`LocalQueue`/`FunctionEngine`/`closeDispatch`/`.json.cas` 零单向死锁；场景包经 `packId+packVersion` + `packResolver` 自动恢复。

### 8.2 分波次实施与完成标准（按 [`README.md`](./README.md) 下限）

1. **Wave A（门禁、形式主义清理与 CI 解绑）**：删 6 个形式主义测试 + `public-surface.txt` + 4 个假 live、迁出 11 个 `MINIMAX_API_KEY` 外网 live；改造 `quality-ratchet.mjs` / `quality-gates.test.mjs` / `live-tree.test.ts` / `clean-consumer.mjs` / `quality.mjs` / `.github/workflows/quality.yml`。
2. **Wave B（代码全量松绑 + 窗口 A 剩余项 + 97 TS / 3 Rust 断言对齐 + `B-17..B-22` 回归）**：落地 §2–§5 全部代码改动、11 整文件删除与僵尸错误码清理，同步删 5 个锁限测试、改写 91 TS + 3 Rust（5 用例）、补齐 `B-17..B-22` 真 Bug 回归，更新 `public-api.snapshot.txt` 与对应需求/切片文档。
3. **Wave C（测试归拢、真实 Host 证据与消费侧唯一换包）**：合并 104→~28 碎片测试、虚拟化 5 个长 sleep 热点；跑通 `quality:ts`、`quality:consumer`（唯一 `pnpm pack` 干净安装验收）、`quality:rust`（`cargo fmt/clippy/test` + `tauri-contract.test.ts`）、`node scripts/check-doc-links.mjs` 与全部 5 条硬安全底线真实 Node / Tauri Host 证据（缺环境如实标「未跑」）；**经用户确认 `molis-prologue/main` 具名提交后，在 Molis Work 第 `113-7` 批完成唯一一次 `vendor/prologue-sdk/` 换包并跑通消费 App 回归验收**。
