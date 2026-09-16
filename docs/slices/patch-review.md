# Prologue 前置：从实际待审补丁读取完整预览

这是补丁模块因 Flyleaf 真实消费回归而重新验收的补充合同，按本仓唯一队列执行；原生集成验收由 Flyleaf 消费方完成。

## 问题与证据

公开 SDK 的真实 Agent read → write 路径在 waiting 时，EffectProposal 只有 kind、subject、summary、inputFingerprint、origin；Pending 与事件也只有标识/摘要。workspace.preparePatch 虽返回 baseText/nextText/preview，但系统工具内部消费后没有公开引用。消费 App 不能证明它展示的是实际待执行的提案。

复现脚本保留于 /private/tmp/flyleaf-change-review-preflight/approval-preview.mjs，仅使用 @prologue/sdk 与 testing 公开包入口、合成文件与 MemoryHost，不调用外部 Provider。结果为 sample.ts 的 1 hunk 摘要，完整正文无公开引用；最终拒绝这次操作。

## 完成结果与边界

沿用同一 WorkspaceMutator → Effect/Pending → Host 链。工作区将它真实准备的不可变补丁预览以有界资源引用关联到对应 Effect；App 能从公开接口读取目标、基线、候选和差异，并核对该引用属于此操作。Effect 只持通用审查资源引用，不拥有工作区内容；SDK 不定义 Flyleaf ChangeSet 或 UI。

资源必须在 awaiting 通知前可读。事件仅携引用与安全摘要，不塞完整正文。没有/无法读取/不完整的预览不能假装可审查；宿主决定是否提供批准。预览不能由外层按工具参数重建、另读当前磁盘或重新准备一次代替。来源运行和固定内容同一绑定；改变输入得到新操作且不沿用旧批准。取消/拒绝/终态资源生命周期清楚，重启不能造成旧批准重放。

公开接口冻结如下：EffectProposal 增加可选 `reviewRef: ExactRef<"resource">`，只存不可变通用资源引用；工作区公开 `PatchReview` 类型，JSON 载荷为 `kind: "workspace-patch"`、`version: 1`、rootRef、path、baseExists、baseText、nextText、preview。同一个真实 PatchPlan 发布后绑定实际 Effect；消费 App 使用 `runtime.effects.get(ref)` 与 `runtime.resources.inspect/readChunk` 读取，不添加万能查询入口。工作区通过已注入的发布窄口交付资源，composition 接入已有 ResourceStore，effect-policy 不依赖 workspace 实现。资源按既有块/累计上限写读，失败不可得到貌似可批准的半份提案。

本切片资源在当前 Runtime 内可读；终态仍可供本次审查记录查看，关停后释放。跨重启只恢复等待事实时，若原预览不可取得，消费方必须明确不可批准并重新准备，绝不能按当前磁盘重建成原预览。完整继续/对账随后续恢复项处理；不得为此新建预览数据库。

不新增通用 registry、第二循环或新 npm 包。现有只读消费者兼容，未支持该预览的操作明确不可用；不扩展命令/删除/移动等其他操作的预览。

## 已复现的补丁身份与空基线修正

真实 Node Host 独立脚本 `patch-baseline.mjs`（与前述脚本同目录）验证：已有 empty.txt 从空串改为 filled 时错误报 PATCH_BASE_CHANGED；两个授权根的 same.txt 从 old 改 new 得到相同 fingerprint，第一根写入后第二根报 EFFECT_ALREADY_DISPATCHED、仍是 old。Rust apply_patch 同样用 base_text.is_empty() 推断不存在，因此这不是展示问题。

在同一前置内修正：PatchPlan 必须记录 `baseExists: boolean`，从实际读取结果取得；Host.applyPatch 的公开输入及 Tauri 线协议显式传 baseExists，Node/Memory/Rust 同一语义。Host 分开核对文件存在性和准确正文；已有空文件正常可改，新建等待期间出现空文件也必须冲突。禁止在 Host 猜空串等于不存在。现有内部调用点与测试按新明确字段迁移，不预埋兼容猜测。

操作 fingerprint 必须包含真实 rootRef 与模型路径实际 Run 归属（有 Run 时），以及文件存在性和正文；相同目录相同 Run 的同一提案保持既有幂等语义，不同目录/新 Run 不复用别人的决定或派出结果。直接 App 无 Run 时仍明确包含授权根，不伪造 Run。不要在 Flyleaf 用随机参数规避此缺陷。

## 验证与范围

以真实 SDK 系统 read/write/edit 路径观察 waiting 后读取完整提案，独立核对 old/new 与目标。批准后真实 Host 磁盘和预览一致；拒绝/取消零写入，基线变化冲突不覆盖。并发等待不串预览、内容资源按边界读取；测试不是仅检查字段存在。单独核查 Rust 对现有空文本与不存在目标的基线区分，若实测违反本项语义，先补合同再修。

候选改动限 SDK workspace/effect-policy/resource 的必要窄口与 composition 接线、Host applyPatch 类型/Node/Memory/Tauri adapter、公开导出、对应 Rust Host patch 命令与 mutation、必要线协议类型和定向测试，以及现有 applyPatch 调用点的机械字段迁移。Host 字段变更按本合同同步消费者，不改变检查点/租约/审批状态机。真实 Tauri 在 Flyleaf 集成时验证；前置自身先用真实 Node Host 与 Rust 临时磁盘测试，声明清楚尚未完成的原生界面门。

不可变操作绑定、唯一写主人与 Host 最终复核为硬边界；资源 Host 实现可替换；App 决定工具/策略装配；用户在消费 App 中审查和决定。SDK 不替用户批准，不读取用户凭据，不发送私有项目正文。由 Grok CLI / grok-4.6 / xhigh 实现，主会话独立审查与集成，不提交或推送。

## 定向验证发现的必要修正（2026-09-10）

候选 SDK 构建通过，Rust 真实临时磁盘 4 项补丁测试通过；公开 Agent / Node 定向测试暴露以下完成门问题。它们属于本项的不可变预览、取消和创建语义：

1. `effects.get(...).proposal.reviewRef` 与内部保存对象共享引用，外部赋值会改变后续读出的实际关联。准备时隔离输入、读视图时隔离输出，固定真实提案身份，不能只依靠 TypeScript readonly。
2. `effects.cancel` 已把 Pending/Effect 变为 cancelled，但没有唤醒既有 `whenSettled` 等待者；真实等待运行和 shutdown 因此挂起。沿同一链通知已经改变的终态，沿用既有批准路径的有界、unref 过期计时，不新增状态机或轮询。取消后不能再批准或写入。
3. 不存在的文件创建为空字符串也是实际创建，不能以 `baseText === nextText` 一律判无变化；仅已有目标正文完全相同时才是 no-op。

测试 Host 必须把 checkpoint/storage 指向合成临时目录，不为验证修改用户的默认 `~/.prologue/store`。完整测试类型检查的 10 条既有诊断已在候选与原始基线分别复跑，内容相同，本项不改这些无关测试。

## 当前验证证据

2026-09-10：候选 SDK 构建通过；7 个定向文件共 69 项测试通过；Rust 真实磁盘补丁 4 项及命令层 1 项通过；独立 Node / 实际 SDK Agent 脚本通过批准前零写、批准内容一致、拒绝零写、预览关联不可变、空文件与创建竞争、跨目录及基线冲突。完整测试类型检查有 10 条基线已有诊断，候选无新增。代码已按原仓前像核验后集成，真实 Flyleaf Tauri 窗口与 Provider 联验仍待消费项完成，不据此前置宣称整个消费功能可用。

## 系统工具空正文（已验证，接口不变）

2026-09-10 真实 SDK Agent read → write(text: "") 补测返回 `TOOL_ARGUMENTS_INVALID: "text" is required.`，目标保留旧正文，未进入审批。根因是 composition/system-tools.ts 共用的必填字符串函数拒绝长度为零；同一函数也用于 edit.replace。Workspace/Host 已能正确处理空文件，但模型工具链尚未兑现清空/空文件创建。

仅扩展 `packages/sdk/src/composition/core/system-tools.ts` 与对应定向测试：write.text、edit.replace 必须是字符串但允许空串；path、edit.find 及其他标识仍保持原非空规则，缺字段或非字符串仍拒绝。真实 read/write/edit → awaiting → 完整预览 → 批准/拒绝/取消验证，不能只测试 helper。文件存在性、审批和 Host 复核不改变。按单 writer 规则，在当前 Flyleaf 候选实现交回后串行补齐，再跑最终整链验证；不在 Flyleaf 重造工具替代它。

2026-09-10 空正文补充验证：SDK 构建通过，19 项定向测试通过，独立真实 Agent / Host 脚本通过清空、空文件创建、整段删除、拒绝及取消；原仓前像核验后仅集成 system-tools.ts 与 patch-review.test.ts。完整测试类型检查仍为既有 10 条诊断，无新增。真实 Flyleaf 原生窗口门继续由消费项验收。

## 真实审阅停留时间回归（2026-09-10）

新版 Tauri 1440×900、真实 MiniMax-M3 在 12:13 生成 approved.txt 的实际 edit 提案；约 30 秒后，未作任何决定即显示 Expired，磁盘仍是原文。代码证据：tool/core/invoke.ts 的 proposalFor 与 owner gate 两处把 registration.timeoutMs 赋给 approvalTtlMs；系统 edit 登记 30 秒。执行计时虽已在等待期间暂停，Pending 自己仍在 30 秒过期。这违反工具调用分册「登记的超时不算等人那一段」，阻挡完整长差异审阅。

最小修正：Tool 不再把执行超时作为审批 TTL 传给副作用主人，沿用 EffectPolicy 既有 10 分钟默认审批期限。直接 EffectProposal/EffectGate 的显式 approvalTtlMs 和到期拒绝仍保留；不新增配置层或无限等待，不延长实际执行超时，不改权限、身份、回执或恢复状态机。本次只是兑现已有时间语义。

限定生产文件 packages/sdk/src/tool/core/invoke.ts；限定测试 packages/sdk/test/tool-timeout-hooks.test.ts 与 packages/sdk/test/tool-approval-duration.test.ts。验证必须经过公开 Runtime/真实工具经纪人：owner gate 和 broker gate 各等待超过工具执行时限仍保持 open、执行零次，随后允许确实执行一次；拒绝/取消仍零执行，显式审批期限仍失效，实际执行卡住仍 TOOL_TIMEOUT。采用可控时钟或短执行时限，结果独立于实现常量，不仅检查 TTL 字段。主会话再以新 Tauri 包停留超过 30 秒、完整审查和真实磁盘批准验证。

这是当前消费项的前置回归修复，不推进 Prologue 的新场景。生产代码由 Grok CLI / grok-4.6 / xhigh 在新的当前源码副本实现；主会话更新合同、独立审查和集成。当前已发生的 Expired 是正确的过期状态投影，Flyleaf 不绕过它，重新准备才可批准。

## 原生租约接线前置（2026-09-10）

真实 Tauri 提案准备后返回 LEASE_LOST。只读源码确认 createTauriHost.acquireLease 固定抛出未装配，而 WorkspaceMutator.applyPatch 必须在批准后取得租约才派出；因此现有 Rust apply_patch 单独成功不能证明 Agent 修改路径可用。Host 租约需求册也明确记录 Tauri 尚缺原子建文件实现。本消费项必须补齐该已知实现缺口，不能绕过租约、把它改为 JS Map、直接调用 applyPatch 或隐藏 LEASE_LOST。

沿用现有 PrologueHost acquireLease / renewLease / releaseLease / listLeases 与 Lease / LeaseRecord，不新增 SDK 公开 API。Tauri adapter 经四个窄命令 lease_acquire / lease_renew / lease_release / lease_list 连接 Rust；资源是具名不透明标识，不能当任意路径。持有者由原生 Host 实例生成，调用方不能传 holder 或时钟。Rust 在 App 私有数据目录的租约目录落盘；完整资源标识转义、不截断、不泄漏绝对内部目录。截止时间由 Host 生成且能跨进程比较，避免每个进程从零计时导致互不承认过期；沿用现有 Node 租约的 Host 时间语义，不改公开 readClock 或 Pending 时钟。

同一资源的获取、续期、释放、过期回收必须由原生跨进程锁保护；在同一原子步骤内复验当前记录身份与到期情况，两个进程不能同时拿到，旧持有者不能续或删掉新持有者的记录。初次记录用原子独占创建，不能用读后覆盖竞争。可沿用现有 libc / 标准库，不增加依赖；在当前 macOS 原生目标验证，未实现的平台明确不可用。进程崩溃的记录可列出并在期限后重新获取；续期过期或外来 id 报 LEASE_LOST，被占报 LEASE_HELD；取消或关闭按现有释放路径收尾。记录读写失败明确报错，不把读不懂当空闲。不返回可供调用方任意读写的磁盘路径。

只接通租约所需 Rust lease.rs、lib.rs 的 HostState/命令注册、build.rs、权限声明/自动生成文件、SDK host/plugin/tauri.ts 及其必要结构/行为测试，允许 Rust tests/lease.rs 与既有 tests/plugin.rs。无新 crate/依赖，不重构网络、凭据、存储或检查点，不改 Node 租约实现。生产代码由 Grok 单 writer 在当前源码独立副本完成。已有 Flyleaf grant 仅补 lease-acquire / lease-release 两条命令，write-files 能力探测同时检查它们和 apply-patch；不开放全部 workspace-write 或命令组。

验证：Rust 两个真实子进程竞争同名资源只一方成功；过期后重新获取、旧 id 不能释放或续新租约；读取/写入失败安全失败；正常释放后下一次可取得。命令层验证参数、结果和 ACL，SDK adapter 验调用与安全失败。最终真实 Flyleaf Tauri + MiniMax-M3 审查批准后磁盘与预览逐字一致，拒绝/取消/冲突仍保持原文；这是本项内部完整的必要证据。未通过之前不集成 Flyleaf 生产候选。

2026-09-10 审阅等待修正已集成：invoke.ts 不再把工具执行时限传作审批期限，74 项相关回归通过，SDK 构建通过，完整测试类型检查仍是既有 10 条诊断。独立公开 SDK / Node Host 验证 owner 与 broker 两条路径等待超过执行时限仍可批准，批准前零写、批准后执行一次且真实磁盘一致。Flyleaf 新 Tauri 包与真实 MiniMax-M3 提案停留超过 60 秒仍 Awaiting approval，原生拒绝/取消均保持文件不变，取消后同一会话能继续真实工具任务。租约接线和批准写入门仍待完成。

原生租约候选审查（尚未集成）：SDK 构建及 16 项定向测试通过，类型检查无新增；真实 Tauri 命令层与 ACL 两项通过，独立 LeaseStore 的坏记录/真实写权限失败安全失败。已复现 :a 与 U+03AA 编码碰撞，以及 macOS 大小写不敏感文件系统上 Name-A / name-a 碰撞；同一候选限定修正，并补双进程受真实 guard 约束的过期争用证据。新租约根必须直接来自 App 私有数据目录，路径不可得则安全失败，不继承旧通用存储的全局临时目录兜底。

2026-09-10 原生租约源码已集成：SDK 构建与 16 项定向测试通过；8 项 Rust 租约测试通过，含真实父进程 guard 阻塞下两子进程过期争用、旧持有者保护和名称隔离；2 项 Tauri 命令/ACL 测试通过。独立生产 LeaseStore 的 Unicode/大小写隔离、坏记录与真实写权限失败检查通过，碰撞测试在旧候选上确实失败。15 个限定路径均核验原仓前像后集成，SDK 原仓重建成功，完整类型检查仍是既有 10 条诊断。Flyleaf 原生窗口批准写入仍待消费门，不据此宣称该消费项完成。

## 最终 Flyleaf 原生消费门（2026-09-10）

最终租约/ACL 版本已经通过真实 Tauri + MiniMax-M3 + 合成临时目录验收，并集成 Flyleaf 原仓。720×600 键盘批准后磁盘与固定预览逐字一致，320 行文件只替换指定一行；提案准备后注入外部编辑，批准得到 Baseline conflict 并保留外部内容。1440×900 实际创建零字节文件、清空已有文件且文件仍存在，Files 在成功回执后自动显示新内容。拒绝和取消保持原始磁盘，取消后同一会话可继续；最终租约版本再次拒绝实际提案，返回 EFFECT_NOT_AUTHORIZED，未再被 LEASE_LOST 掩盖。人工审阅超过 60 秒仍可决定。

Flyleaf 原仓类型检查、247 项回归、22 项 Native 测试与构建通过。完整画面和逐门结果位于 Flyleaf specs/flyleaf-v01/work-items/change-review/spec.md 及其 evidence/。本前置原生消费门已完成；不代表全部 Prologue 场景重验，本次未重跑整套 SDK 测试，完整测试类型检查仍为已确认的 10 条旧诊断。未提交、推送或发布。
