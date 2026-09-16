# MCP 的断开、取消和关闭必须到达实际会话

日期：2026-09-11，更新：2026-09-12。状态：已验收并集成；SDK 141 项定向回归、候选和原仓构建通过。Main 独立真实 Host 验收覆盖主链 8 项、关闭/时序 5 项和 HTTP/取消收尾 3 项；最后改动后重跑受影响 8+3 项通过。此刀达到 SDK 功能可用。完整标准 HTTP、模型线上工具名及 Flyleaf 真桌面仍由后续子合同完成；Skill 产品原生验证暂待系统钥匙串授权，不降低其完成门。消费方为 Flyleaf 的 [Skill/MCP 本项](/Users/yijunwang/code/flyleaf/specs/flyleaf-v01/work-items/skill-mcp/spec.md)。

## 证据、目标、模块主人

依据 `mcp/connection.md` 连接中可停、断线快照失效，`mcp/invoke.md` 当前调用可取消/形状漂移拒绝/未知不重试，以及 Host 最终执行、同一 Tool/Effect 链的硬边界。

Main 通过已构建 SDK 的公开 Runtime 和 Node Host 复现：`mcp.disconnect` 后状态已 disconnected，已有工具仍实际发往原进程；shutdown 后交互进程 done 为 false。Run cancel 仍等慢 MCP 调用完成才结束并收到工具结果；50ms 工具 deadline 报 `TOOL_TIMEOUT` 后服务端仍完成工作。脚本、受控服务端及日志在 `/private/tmp/flyleaf-skill-mcp-preflight`；只在模型一侧用可控响应，管道和进程真实。测试进程均由 Main 收回。

2026-09-12 Main 的 `mcp-effect-timeout-preflight.mjs` 使用同一 SDK/真实 Node Host 与进程验证：超时立即和服务端完成后，公开 `effects.readRecovery()` 均返回该 mutate-external Effect.state=failed。已发送操作的未知语义被 Tool deadline 结算成确定失败，因而行为 5 的最小 Tool 交接修复有实际证据。日志 `mcp-effect-timeout-before.log`。不要通过更改 EffectChain 全局失败语义修 MCP。

根因：连接状态/快照归 mcp registry，实际 session 留在 composition 的私有 Map；失效没有传给 Map/传输。system tool runner 不传 ToolAbort；Run 的 runAbort 未接 MCP；HTTP 口也未接已有 Host cancelModelNetwork。修复在 Prologue；Flyleaf 不保存私有 session 或模拟停止。

2026-09-12 的调用链复查进一步确定：`ToolRegistration.version` 对 MCP 就是已准备的 shapeFingerprint，system-tools 可以随 connection/tool/args 传给实际 MCP 入口，在当前 session.tools 外发前调用既有形状复验。不能只用工具名查询新会话后直接发送。Tool deadline 已等待 abort listeners 的异步收尾，但会丢掉此期间工作 Promise 的 `EFFECT_RECONCILE_REQUIRED`，统一改成 TOOL_TIMEOUT；只需保留已明确产生的未知错误并带安全超时原因，EffectChain 已会将该码持久化为 reconcile-required，不改该链的全局语义。

Main 后续独立超时验收直接在首次登记时使用真实 snapshot.shapeFingerprint 与 60ms timeout，不先 adopt 再伪造一个 version。旧 preflight 的自定义 version 只用于证明当时 deadline 抹掉未知状态，不作为修复后形状校验的输入。

## 行为合同

1. Runtime 的连接状态与自带传输会话拥有一致的生命周期。断开、停用、删除立即封闭该连接的新外发，并终止/收回本次 Runtime 拥有的传输；旧工具目录、旧 invoker、资料/提示读取均不能继续绕过。提供可 await 的 `runtime.disconnectMcp(ref)` 供 App 在关闭已确认后更新交互。既有 `runtime.mcp.disconnect/setEnabled(false)/remove` 也必须触发同一失效，不保留只改目录的暗门；同步 API 的含义是立即撤销并请求清理，可 await 入口负责完成清理。精确参数形状在真正派出前与当前同一会话快照复验。
2. `connectMcp` 增加可选 `signal`。连接/握手中取消、停用/删除或 Runtime shutdown 后，迟到握手不得把连接改回 connected；任何已经打开的进程必须关闭。重连要收掉旧会话再绑定新会话；并发连接或重复断开的结果可解释，不泄漏进程、不让旧结果覆盖新会话。不得自动重连或自动重放工具。
3. 本 Run 的取消 signal 与 ToolAbort deadline 传到实际请求。进行中的 MCP 请求收到取消意图后及时停止等待，发送该已支持协议的取消通知并取消底层 HTTP 请求；stdio 请求按 id 取消，不因取消一个 Run 就杀掉其他 Run 正在用的同一连接。对端不支持/不遵守取消时，已发送操作的结果保持未知，不能说目标动作没有发生。未发送就取消则目标执行为零。
4. Run 结束/取消后迟到响应不能成为它的 tool-result 或后续模型输入。明确取消不依赖服务端先正常完成。Tool deadline 的异步收尾按既有协议等待实际取消请求完成；不能仅 Promise.race 后让底层请求无人管理。一次请求超时或取消不自动重试，健康的后续请求仍可使用其连接。
5. 已发出的 MCP 操作遇到取消/超时/断线而缺服务端最终结果时，同一本 Effect 记录为 `reconcile-required`，保持真实 origin 和只派出一次；不能写成确定失败/未执行/已成功。使用已有 `EFFECT_RECONCILE_REQUIRED` 与 effect/receipt 语义，不另加执行台账。工具超时仍须可观察到是期限导致。仅在证明工具 deadline 抹掉执行不确定性时，最小修改 Tool 的交接；不得改其他命令/文件的结算语义。
6. Runtime shutdown 等待其管理的 MCP 连接与在途连接收回。协议失败、握手失败、对端进程退出等必须释放对应资源、更新健康。HTTP 通过 Host prepare/execute/cancel 口，stdio 通过 Host 四个 interactive 口；域核心不碰 OS / fetch / socket。
7. 已支持版本的 stdio 补 initialized/cancelled 通知；`initialize` 请求本身不发 cancelled 通知，取消连接用关闭传输。HTTP 完整标准互操作另刀冻结，不在这刀静默升级协议或宣称已兼容新版本。

## 边界、四层与取舍

MCP core 拥有连接/请求生命周期，纯 registry 的元数据与传输接缝分清；transport plugin 按协议发送/取消，composition 只装配 Host 和 Run。只建一个承担完整生命周期职责的模块文件（若现有模块容纳不清），不让 Runtime 再长一套私有管理器逻辑。

硬边界是单一执行链、真实取消/未知语义、冻结形状复验、立即撤权、凭据不可见。可换实现仍为 Host / 已有传输。App 配置是现有 MCP spec 的 timeout / endpoint / root / env 名单和新增可选取消 signal，不能配掉未知保护。终端用户控制连接、启用、取消与批准。无自动重连、连接池扩展、事件框架、hash pin、遥测系统或新后台队列。

## 允许路径与依赖

在 Skill 快照候选独立验收并集成后，从当前树生成新隔离副本；不得复用旧原仓覆盖 Skill 修复。

允许生产：`packages/sdk/src/mcp/core/connection.ts`、`protocol.ts`、`invoke.ts`、新 `lifecycle.ts`、`core/index.ts`、`mcp/api/index.ts`、`mcp/plugin/stdio.ts`、`http.ts`、`composition/core/runtime.ts`、`composition/core/system-tools.ts`、必要的 `tool/core/invoke.ts`。仅有必要公开导出时可改 `packages/sdk/src/index.ts`。不改 Host、Provider、Agent loop、compression、Skill、Character、Flyleaf 或数据库；若未知状态需超范围修改，先向 Main 报现有 dispatch 调用证据，再修合同。

允许测试：新的 `packages/sdk/test/mcp-lifecycle.live.test.ts`，现有 `mcp-stdio.live.test.ts`、`mcp-http.live.test.ts`、`mcp-dispatch.live.test.ts`、`mcp-resources.live.test.ts`、`mcp-elicit-wire.live.test.ts`、`tool-timeout-hooks.test.ts`、`bounded-workflow.test.ts`（已有 connection/shape 纯状态测试），新受控 `packages/sdk/test/fixtures/mcp-lifecycle-server.mjs`。独立 Main 验收不交给 writer 修改。共享合同/README/队列由 Main 维护。

## 验收

- 公开 Runtime 起真实 stdio：断开/停用/删除后旧 invoker 外发为零，进程被收回；shutdown 包括已连接与握手在途的进程。两个连接互不牵连。
- 真实时序：旧握手晚到、断开后重连、两个并行 Run 共用连接，取消一个请求不取消另一个。按 request id 观察服务端接收/取消/完成事实，禁止只断言 registry 状态。
- Run cancel、Tool timeout、HTTP Host cancel 到达传输；服务端配合/忽略取消时都不接迟到结果，不自动重放；Effect 的持久状态与最终可见状态一致。
- 冻结 invoker 跨重连遇形状漂移在外发前拒绝。未批准/未连接/未装配时工具执行为零。
- 定向 MCP 和 Tool timeout 回归、SDK build；Main 对照实际进程/磁盘与 Effect recovery 输出独立验证后集成。

Main 已准备 `accept-mcp-lifecycle.mjs` 和独立 `mcp-acceptance-server.mjs`（尚未运行）。通过 SDK 构建包公开入口与真实 Node Host 验证撤权后旧调用、在途握手关闭、连接取消、重连形状漂移、超时后的持久未知与同连接双 Run 取消隔离。服务端坚持先 initialized 再 list，不从生产实现生成 expected；模型部分是受控请求，不冒充真实 Provider。HTTP 标准 fixture 与 Native 验证仍独立进行。

本刀不等于 HTTP 标准兼容完成或 Native 安全验收通过；这些随后由同一 Flyleaf 队列项继续承担。

2026-09-12 首轮候选：132 项合同测试与构建通过，Main 8 项独立验收通过；Main 补充真实时序/网络复现仍有四项 P1，未集成：同 id 重连在旧 close 完成前已经 connected、Host open 尚未返回时 shutdown 提前完成且进程仍活、自带 stdio requestTimeoutMs 未发 cancelled、HTTP 收到调用后断流将 Effect 写为 failed。按原合同集中修正，尤其保持会话关闭身份、等待 Host 在途工作以及未知结算一致；详细证据在 `/private/tmp/flyleaf-skill-mcp-preflight/mcp-lifecycle-review.md` 与 `mcp-lifecycle-boundaries-before.log`。不是新增机制或降低完成门。

验证命令：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；`./node_modules/.bin/vitest run packages/sdk/test/mcp-lifecycle.live.test.ts packages/sdk/test/mcp-stdio.live.test.ts packages/sdk/test/mcp-http.live.test.ts packages/sdk/test/mcp-dispatch.live.test.ts packages/sdk/test/mcp-resources.live.test.ts packages/sdk/test/mcp-elicit-wire.live.test.ts packages/sdk/test/tool-timeout-hooks.test.ts packages/sdk/test/bounded-workflow.test.ts packages/sdk/test/live-tree.test.ts`。Main 独立验收从候选 dist 读取实际构建包，不把受控模型称为真实 Provider。

同轮审查补证：初轮 Tool deadline 为保留未知而添加的直接 reject 会绕过异步取消 listener 完成等待。Main 真 MCP + Host 取消写屏障已复现提前结算（mcp-deadline-cleanup-before.log）。writer 尚未写代码时暂停，补入原 Tool 交接允许范围后继续同一修复，最终独立门为初组 8 项加补充 5 项；不得用传输延时补偿 Tool 主人的错误顺序。


## Main 最后对照：HTTP 无答复与请求自身超时

2026-09-12 修复候选 137 项回归、Main 原 8+5 场景通过，尚未集成。对照原合同仍有三项明确失败：正常 HTTP EOF 但没有本次匹配答复仍写 failed；断流且 Host inspect 不可用仍写 failed；stdio requestTimeoutMs 仍在取消通知实际写出前结算。只改原 HTTP/stdin 两条路径及相应真实测试，原 lifecycle / Tool 收尾修复不动；不升级 HTTP 协议。复现和审查见 `/private/tmp/flyleaf-skill-mcp-preflight/mcp-lifecycle-final-review.md` 与 `mcp-lifecycle-final-boundaries-before.log`。只有 Host 明确未派出才是零副作用，查证不可用与已派出无最终答复保持未知；超时通知实际收尾后返回终态。


## 最终验收

2026-09-12 Main 对照全部 scoped diff，15 个代码/测试文件在允许范围内，原仓允许文件与基线一致，无候选越界代码。137 项后的三处 HTTP/stdio 边界已补齐，最终 141 项与 SDK build 通过。Main 原 8+5 检查、最后新增 3 项均有真实 Host 通过证据，最后受影响的 8+3 复验通过；已逐文件集成且原仓 SDK build 通过。历史失败段落是修复依据，已由本结论关闭。真实模型和桌面尚未完成，不用本结论冒充产品完整。
