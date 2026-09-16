# 能完整审查并正确批准的检查点回退

状态：2026-09-11 本合同的 SDK/Host 受控回退入口已验收并集成，原仓 SDK 重建通过。完整审查、Session/路径范围、批准绑定和部分写入语义已通过真实 Node 与默认 Tauri IPC 验证；Flyleaf 可见界面和执行恢复仍由其父合同管理。

## 目标、依据和证据

Flyleaf 的 Coding Agent 用户从某次实际修改找到检查点，打开统一审查，看到每个文件当前正文及回退后的正文，明确批准或拒绝。批准只适用于看过的目录、会话、检查点及版本。依据 workspace/checkpoint.md、effect-policy/chain.md、Host/Workspace 模块 Contract；本合同恢复已有检查点需求的真实消费完成门，不推进新场景。

已确认的公开 SDK + Node Host + 真实合成磁盘缺口：

- rewind 的 Effect 没有 reviewRef，现有 preview 只有内容摘要，消费方不能审查完整回退正文。
- Effect 指纹仅有 checkpointId。先产生待审回退、批准它、外部改文件、取得新 preview，再调用同 checkpoint 的 rewind，新预览竟沿用旧批准并覆盖新内容。程序：/private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/rewind-review-preflight.mjs。
- 另一 Session 的列表虽为空，但知道原 id 后仍能 preview/rewind，实际覆盖原会话文件。项目策略拒绝 protected 路径后，rewind 仍实际恢复该路径，因为策略匹配的是 checkpointId。程序：同目录 checkpoint-review-scope-preflight.mjs。
- 同 Runtime 先对错误根请求同 checkpoint 回退，再对正确根请求，会复用已经占用的 Effect 派出槽。此现象在目录归属测试中已实际触发。
- Native preview 把解析/读取错误吞成不存在；Native 复验在写锁外，执行循环逐个解析目标，删除错误被忽略。该调用链不满足本分册的“完整预检、确认复验、结果诚实”约束；本次仅整理回退读写路径，不重做普通 patch/changePath。

## 主人、调用链和四层

Host 持有目录授权、检查点原文及实际读写；workspace 拥有回退内容、范围校验和受控回退用例；effect-policy 拥有唯一审批/派出/回执；resource 拥有不可变有界正文；composition 只接线。Flyleaf 消费公开引用与结果，不重建执行账。

App → Runtime.createMutator（固定根/可选 Session）→ workspace 回退用例 → Host 当前授权与检查点归属核验/完整读取 → resource 发布不可变 Review → 同一个 Effect/Pending → 明确决定 → Host 临界区内复验并恢复 → Effect/回执。

- 硬边界：目录授权、Session 范围、每条目标路径权限、完整预览与批准绑定、最多一次派出不可绕过。准备/拒绝/取消/过期/读失败均零目标写入；未知或部分完成不自动重放。
- 可替换：既有 host 槽和 resource 实现；不新增插件槽、检查点 registry 或第二条审批链。缺完整内容的旧 Host 只能提供轻量预览，不能假装支持可审查确认。
- App 配置：沿用 config.resource.publish.maxBytes/maxChunkBytes 限制审查资源；workspace 通过窄输入接收该上限并交给 Host。不要写入 Flyleaf 专属数值。既有策略和审批有效期继续生效。
- 用户可调：选检查点、查看全部差异、批准/拒绝/取消。UI 在后续 Flyleaf 切片实现，本 SDK 不内置页面或自动批准。

## 冻结公开行为

### 1. 保留轻量预览，按需取得完整内容

保持 WorkspaceMutator.previewRewind(checkpointId) 和现有摘要字段；根取自该 mutator，若它绑定 Session，则列表、预览和确认均固定在该 Session。scoped checkpoints() 默认自己的 Session；显式请求别的 Session 必须失败，不能用参数覆盖范围。未绑定 Session 的受信任 App 管理入口保留整根行为；不编造无归属检查点的 Session。

Host.previewRewind 的现有输入扩展可选 sessionId、includeContents、maxBytes。includeContents=true 时必须有合法正整数 maxBytes，返回每个 files 条目的可选 contents：current/restored 各有明确 exists:boolean 与 text:string；不存在时 text 为空字符串，已存在空文件为 exists=true。同时返回检查点实际 Session/Run 元数据。无完整内容请求时继续轻量摘要输出。Tauri 在边界正确处理 null/可选字段并验证新内容形状，不用类型断言冒充验证。

完整读取检查当前授权、持久目录身份、可选 Session、每条受跟踪路径；只能读取常规 UTF-8 文本。缺失与空正文、不可读、非文本、链接和超限分别处理；不能把读错误解释为不存在，不能截断后给出可批准结果。maxBytes 约束完整 UTF-8 审查载荷；超限/缺内容明确不可审查，目标写入为零。原文仍来自 Host 的检查点，禁止 App 用现有文件或摘要推测它。

### 2. 复用一次 rewind 的准备、等待与执行

WorkspaceMutator.rewind(checkpointId, now, expectPreview?, gate?) 增加可选 EffectGate；保留前三个参数和既有无需等待的程序化策略。方法先取完整 Host 预览，有 expectPreview 则必须与这次实际预览一致，再发布完整资源，之后才准备唯一 Effect。gate 沿用现有审批来源、期限和 awaitApproval；没有 gate 时仍可公开取得 Pending 并回答后对同一未变化操作再调用。不得新增另一套 prepare/approve 状态机。

新增公开 RewindReview v1，kind=workspace-rewind，经 EffectProposal.reviewRef 和现有 resources 读口发布。至少有 rootRef、checkpointId、实际 sessionId/runId（没有就明确缺失）、previewFingerprint，以及每条路径的 current/restored 存在性和完整正文。资源在 awaiting 通知前必须完整可读；正文、绝对根和私有目录身份不进入 Effect 摘要、事件或模型消息。这里只允许把正文放在既有受控资源中。

Effect 输入指纹绑定当前授权根、mutator 的 Session 范围、检查点及来源、全部实际回退正文/路径/存在性、预览版本，以及当前真实 Run（若存在）。同一个不可变操作保留最多一次派出；目录、Session 或正文变化必须是新提案，旧批准不能覆盖。失败的错误根请求必须在准备 Effect 之前拒绝，不能占用正确根的操作身份。

检查每条目标路径的 workspace 写权限和既有 Policy：使用 EffectChain.evaluate 的纯求值能力逐条检查、取更严格的结论后交给唯一 Effect；不得为每个路径各准备一次 Effect，也不得以首条路径、公共父目录或 checkpointId 代替其他目标的策略核验。继续使用现有策略种类，不新增通用多目标策略框架。派出前再核权限及已批准的固定输入。

返回值保持 restored，并增加 effectRef（公开类型 WorkspaceRewindReceipt），让 App 从真实 Effect 查完成/失败状态。按正常拒绝、取消或期限结束返回现有稳定错误，不能把未派出说成回退成功。

### 3. Host 最终复验与诚实结果

Host.rewindToCheckpoint 增加可选 sessionId。SDK 的可审查确认始终传入冻结的 expectPreview。Node 和 Native 在现有写入串行区内完成当前根/Session/检查点及全体路径的解析、类型与基线复验，全部通过后才写第一个目标。Native 复验不能留在写锁外。既有无预览的底层调用仍做全体路径与归属检查，不改变 Session 历史回退的调用签名。

写入范围仅为该检查点实际记录的目标，不碰其他文件，不重跑命令。删除失败不能记为 restored。准备/预检阶段错误有明确零写入语义；目标写入开始后若不能确认整批结果，使用既有 EFFECT_RECONCILE_REQUIRED，让同一 Effect 进入需对账，禁止自动重放或补偿回写。此次不新建跨进程事务、通用文件锁/租约系统、文件同步或恢复账；未完成/未知执行的持久恢复属于下一份合同。

## 文件边界

生产允许：

- packages/sdk/src/workspace/core/mutate.ts；可新增 core/checkpoint.ts 承载完整回退用例，避免继续扩大 mutate。只抽本次检查点方法/类型，不重构命令或普通 patch。
- packages/sdk/src/workspace/core/index.ts、workspace/api/index.ts、src/index.ts：公开回退 Review/Receipt 类型。
- packages/sdk/src/composition/core/runtime.ts：扩展现有 publishReview 联合与标签，传已有资源上限。
- packages/sdk/src/host/core/contract.ts、host/core/index.ts：现有预览/确认输入和有界内容类型。
- packages/sdk/src/host/plugin/node-mutation.ts、node.ts、tauri.ts：对应读取、归属、确认和原生边界转换。
- packages/sdk/src/testing/api/memory-host.ts：同合同的内存实现，不冒充真实文件安全。
- crates/prologue-host-tauri/src/mutation.rs、src/lib.rs：已有 IPC 的可选参数与相同 Host 语义。没有新命令，不改权限集合。

测试允许：SDK 新 checkpoint-review.live.test.ts，现有 checkpoint-root-ownership.live.test.ts、checkpoint-durable.live.test.ts、session-rewind.live.test.ts、tauri-contract.test.ts；Native 现有 mutation.rs、checkpoint_ownership.rs，可新增 checkpoint_review.rs 测试文件。必要的测试传参适配不能放宽旧约束或绕过 SDK 主路径。

主会话维护：本合同、Host/Workspace README 中的最小模块 Contract 补充、唯一队列；Grok 不改文档。任何新增生产路径、Effect/Session 状态机、IPC 命令或广泛重构先回报，不自行扩张。

## 验收与命令

1. 真实 Node 修改后公开 rewind 的 awaitApproval 回调能通过 resources 逐字读出完整两端正文、存在性、根、Session、checkpoint；批准前零写入，批准后磁盘与 Review 一致，receipt.effectRef 指向 completed。
2. 拒绝、取消、过期、内容资源不可读/超限、旧 Host 缺完整内容均零目标写入；空文件、新建回退为删除和删除回退为恢复不混淆。
3. 旧批准后外部改动：旧指纹确认拒绝；新指纹必须生成新的待审操作，不能沿用旧批准。相同操作再次派出不会重复写入。
4. 同真实根内另一个 Session 的 list/preview/confirm 被拒；两根相同 checkpoint id 请求不复用 Effect。受策略拒绝的任一目标均令整次回退零写入，包括移动检查点的第二条路径。
5. 多路径完整预检：一个目标已改变、不可读、被链接/目录替代时，其他目标也零写入；真正执行中发生的部分失败进入需对账，实际磁盘与 Effect 语义一致。使用真实磁盘并用可控交错/故障触发，不靠等待固定毫秒数猜时序。
6. SDK 构建、相关回归及 Native 完整编译通过；默认 Tauri 插件 IPC 验证完整内容、Session 拒绝、过期/错误零写和实际回退。之后 Flyleaf 再跑真实可见窗口的交互/双尺寸/重启门；本合同不替代它。

SDK 命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；./node_modules/.bin/vitest run --configLoader native packages/sdk/test/checkpoint-review.live.test.ts packages/sdk/test/checkpoint-root-ownership.live.test.ts packages/sdk/test/checkpoint-durable.live.test.ts packages/sdk/test/session-rewind.live.test.ts packages/sdk/test/tauri-contract.test.ts。全量测试类型检查有 13 处已确认原仓基线错误，不夹带修复，新增相关错误仍必须处理。

Native 由主会话执行：CARGO_TARGET_DIR=/private/tmp/flyleaf-native-review/target cargo test --offline --manifest-path crates/Cargo.toml -p prologue-host-tauri --test mutation --test checkpoint_ownership --test checkpoint_review；cargo check 同 manifest/package。单 writer 不探测或绕过已知 Grok cargo 沙箱限制。

## 非目标与实际缺口

不做 Session 消息历史回退的新产品入口、未知 Run/Pending 持久恢复、自动重试、命令撤销、摘要质量修正、跨进程全局事务或全盘文件备份。不改目录身份算法，不补无关全仓类型错误，不 commit/push/merge/发布。最终完成等级仅为这条 SDK/Host 受控回退入口功能可用；Flyleaf 父项仍须完成后续界面、压缩质量与重启恢复门。

## 原生基线补验（实现前，2026-09-11）

独立默认 Tauri 插件 IPC / 真实磁盘测试位于 /private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/checkpoint-native-ipc/src/main.rs 的 review_preflight。四个合同场景在未修复版本均失败：完整正文为缺失；session-b 的 preview 和 rewind 可访问 session-a 检查点并实际恢复；当前文件被目录替换时 preview 仍成功且 current=null；真实 move 检查点的第二目标被目录替换后 rewind 返回错误，但第一个目标已经恢复到盘上。最后一项证实预检失败可以造成部分写入，不只是源码推测。

测试仅使用唯一测试 App 私有目录和合成临时项目，已清理。无外发源码、无模型、无用户文件操作。该测试是命令层基线，不代替 Flyleaf 真实可见窗口验收。

2026-09-11 用户对本合同所列回退审查修复源码、合同和测试发送至已配置 Grok（grok-4.6 / xhigh）明确回复“确认”。仅合同范围的隔离副本，不包含凭据、环境文件或用户项目内容。

## 本合同验收结果（2026-09-11）

完成等级：SDK/Host 受控回退入口功能可用。18 个合同内源码/测试文件已核对原仓没有并发改动、候选没有越界后集成，原仓 SDK 重建通过。Grok 为唯一生产 writer；主会话独立验收与集成。未提交、推送或发布。

| 完成门 | 实际结果 |
|---|---|
| 完整审查与真实回执 | 通过。公开构建 SDK + Node Host 在 awaitApproval 内逐字读出中文完整正文、存在性、根、Session 和预览版本；批准前盘上保持修改后版本，批准后恢复与 Review 相符，receipt.effectRef 指向 completed。默认 Tauri IPC 同样返回实际 Session/Run 及正文。 |
| 拒绝、取消、过期和不可审查 | 通过。正常拒绝、取消、期限结束、旧 Host 缺内容、超限均零目标写入。原有空文件和新建空文件分别回到空正文和不存在；删除后可恢复原文。 |
| 固定批准内容 | 通过。旧预览拒绝覆盖新编辑；新内容必须新 Pending。未提供调用方指纹时，审批期间改文件也会在 Host 确认被拒。独立审查另复现同内容旧批准绕过后来 deny，补修后同调用被拒且磁盘不变；没有新拒绝的原批准仍可正常派出。 |
| 目录、Session 与目标路径 | 通过。其他 Session 的列表参数、预览和确认不能越界；错误根请求不占正确根的派出身份。移动检查点第二条路径被策略拒绝时，第一条也不写。之前持久目录归属的独立回归继续通过。 |
| 全体预检与部分失败 | 通过。目录或链接替代、无效 UTF-8、读失败等被拒；第二目标不可恢复时第一目标仍不变。实际原子写入在第二目标父目录权限处失败时，第一目标已恢复、第二目标保留原状，SDK Effect 为 reconcile-required，Native 返回 EFFECT_RECONCILE_REQUIRED，不能自动重放。 |
| 编译与回归 | 通过。SDK 构建、45 项 SDK 相关测试、20 项主会话独立公开 SDK 场景、27 项 Native 测试、8 项默认 Tauri 插件 IPC 场景和完整 Host cargo check 通过。全量测试类型检查仍有原仓已确认的 13 处既有错误，没有新增诊断；不能称全量类型检查通过。 |

独立 SDK 场景位于 /private/tmp/flyleaf-run-commands-m9vdrcnt/acceptance/checkpoint-review-public.test.ts 与 checkpoint-root-preflight.test.ts；原生 IPC 位于同目录 checkpoint-native-ipc/src/main.rs。测试使用合成临时目录、真实文件与唯一测试 App 私有数据，完成后清理。Tauri IPC 测试没有可见 Flyleaf 窗口，因此不替代父项的回退界面、双尺寸及重启交互验收。未知/未完成执行的跨进程恢复与摘要事实质量仍在 Flyleaf 父项中开放。


## 2026-09-11 消费接线补充：手动回退的再次发起

此前正文、归属、批准绑定与 Host 验收仍成立；Flyleaf 接线预检新增失败：同 Runtime、同真实 Session/根、相同正文的回退被用户拒绝后，新建 mutator 再次请求不会产生新 Pending，永远沿用原 denied Effect。独立真实 Node 程序 checkpoint-new-attempt-public.test.ts 已失败，磁盘保持 Edited，第二次审批回调没有进入。不能用虚构 runId 绕开，也不能由 Flyleaf 改 Effect 账。

冻结增量：WorkspaceMutator.rewind(checkpointId, now, expectPreview?, gate?, operationKey?) 末尾增加可选 string。由受信任消费方在用户明确开始一次新操作时生成；同一操作的等待、决定、重试只能复用同一值。不给时完整保留原签名与原身份语义。operationKey 参与回退 Effect 的输入指纹，并作为可选字段进入 RewindReview，便于消费方核对当前操作；它不是 Run/Session/Checkpoint id，不可写进这些事实。空字符串视作无效输入，在任何 Effect/目标副作用前用既有 RUNTIME_OPTIONS_INVALID 拒绝；不引入长度/字符白名单或通用重试机制。

新 key 的未执行操作重新准备并审批；拒绝、取消、过期后必须能由用户明确发起新 key，不继承旧批准。同 key 同内容保持最多一次；同 key 已拒绝/取消/过期不得复活。已有正文/Session/根/权限绑定仍全部成立。未知/部分执行仍需对账，消费方不得自动换 key 重放；这次不修改 EffectChain、Host、Session 生命周期或恢复协议。

生产只允许 packages/sdk/src/workspace/core/checkpoint.ts 与 mutate.ts；测试只允许 packages/sdk/test/checkpoint-review.live.test.ts。现有源码外发授权覆盖的 22 路径中仅这 3 个文件参与本增量；不外发新增仓库、凭据、环境文件或用户项目。主会话仍维护合同和集成，Grok 仅写隔离副本。

验收：真实 Node 先 patch 后 rewind 的拒绝/取消/过期零写；同 key 再请求无新批准/写入；用户新 key 得到不同 Pending，资源中的 key、真实 Session 和可选真实 Run 正确，批准后逐字恢复；同 key 再派出零重复写。无 key 的既有公开用法和已有 checkpoint 回归保持。运行 SDK 构建与现有五文件定向测试；Native 未改无需重跑原生组，Flyleaf 真桌面随后验证。

2026-09-11 本增量已验收并集成：SDK 构建及五文件 46 项通过；主会话独立 SDK/真实 Node 三文件 23 项通过，涵盖拒绝/取消/过期后的新请求审批、旧 key 不复活、已完成同 key 零重复写，以及既有正文/权限/归属/部分执行回归。只改上述 3 文件，Native 未改，未重复原生组。Flyleaf 交互仍待实现。
