# 重启后能辨认并处理原待审与未收口操作

状态：2026-09-11 已验收并集成。SDK 384 项通过、1 项未配置真实 Provider 跳过，Main 46 项真实存储/强杀/公开消费验收通过，候选与原仓 消费 App 299 项 check 和构建通过，原 SDK 已重建。实际集成 47 个代码/测试文件，均在原 48 文件允许范围内。SDK 事实恢复与现役审批调用达到本合同功能可用；可见恢复面和真实 Tauri 重启由 消费 App 父项继续验收。

## 结果、等级与证据

承接 消费 App run-controls 的重启完成门，以及 Prologue effect-policy/chain、pending 和 observability/open-work 分册。目标等级为 SDK 执行事实恢复与现役 消费 App 审批调用功能可用；不代替最终真实 Tauri 退出重启、恢复交互和摘要质量验收。

已有真实 Node Host、磁盘与独立子进程证据：在消费者已收到原完整待审正文时强杀，原 Pending/Effect 可能丢失；在 Host 已实际回退文件但没有返回回执时强杀，文件已变而 open-work 为空；完成回执不应重新成为待办。另一个真实持久 Pending 在旧进程单调钟起点早一小时、实际期限已过后，新 Runtime 仍把它恢复为 open。

源码根因：Effect 只有本进程的 Held/byFingerprint；Pending 先返回再后台写盘；回答 Pending 与调用 effects.settle 是两个独立动作；保存的单调时间不能直接在新进程比较；恢复来源未保留真实 Session，且把 Effect id 当成操作 fingerprint。

## 保留、替换和非目标

保留唯一 Effect/Pending 主人、原精确引用与输入指纹、Resource 完整正文、Host 派出权威、真实批准/拒绝/调整/稍后、规则求交与取消派出边界。

替换为持久完成后才返回/通知的异步状态转换。回答关联审批时，Pending 与 Effect 的变化一次提交，由运行内核同步生效；消费方不用再补一次 settle。恢复原记录及实际 Host 状态，不恢复原 JS 闭包或旧目录授权。

不增加新的执行循环、审批库、消费 App 执行账、自动重放、模型请求、后台恢复任务、永久批准、Host 时钟替换、通用事务框架或数据迁移猜测。不扩展现役产品按钮；可见恢复面在 SDK 事实入口验收后按父合同串行接入。

## 主人、调用链和四层

Pending 拥有等待及回答，Effect 拥有动作及派出状态；同属 effect-policy 的窄协调入口提交两者已校验的状态变化。存储实现只保存/读取有界类型化快照与原子批次，不另掌握状态机。ScopedStorage/Host 负责实际原子加密写入。Resource 拥有 Review 正文，Session 拥有 Run/会话，Host 拥有派出真值。

调用链：插件 → 消费 App 公开入口 → adapter → Prologue Workspace/Tool → Effect/Pending → ScopedStorage/Host；恢复读取从同一主人取得原事实。composition 只装配，不承载新的记录格式和持久状态机。

- 硬边界：提交前不公布可批准状态、不唤醒后续执行；准备/拒绝/失败不产生目标副作用；已派出最多一次；未知只对账；过期不复活；操作内容改变旧批准失效；跨 App 隔离；原引用、来源与正文关联不可改写。
- 可替换实现：沿用 ScopedStorage/Host 与明确的内存配置，执行/审批状态规则相同；不新增可替换规则槽。缺少实际恢复能力必须明确 unavailable。
- App 声明：沿用既有规则、姿态和审批 TTL；来源由引擎/绑定 Session 的 Workspace 接线，不从任意回调或 Review 正文猜测。
- 用户行为：审阅、允许、拒绝、调整、稍后、取消；重启后读取原事实，未知操作凭 Host 证明收口，已知未执行时显式新发起并重新审查。

## 接口和状态合同

1. EffectChain.prepare、cancel 改为 Promise；PendingLedger.open、answer、cancel、sweep 改为 Promise。dispatch、reconcile、whenSettled 保持既有异步入口。get/find 仍为只读当前视图。纯内存实例使用相同语义，不保留另一套同步状态机或新增成套 Durable 后缀 API。
2. effects.pendings.answer 是同一等待实体的回答入口。对关联 Effect 的审批回答，内核验证当前唯一关联后，原子提交 Pending 和 Effect 的对应变化，再暴露返回值并唤醒等待者。取消与过期也走相同关联规则。移除需要调用方另传任意 authorized 布尔值的 effects.settle 步骤，现役调用方迁到一次 await answer 后读取已生效的 Effect；不留虚假的兼容空操作。非审批等待只改变自身。
3. 稍后：旧等待结束、新等待打开、同 Effect 指向新等待，一次提交；原期限和来源保持，动作仍未授权，已有等待者继续等待新题。调整：旧等待和旧授权结束，调整后的有界输入与结果一起保存，不自动批准或执行新操作。remember 只能跟随真实 allow 在已提交之后生效，不能盖过硬拒绝；不新增跨重启常驻批准。
4. 准备时先完成原提案及必要 Pending 的持久提交，才返回等待 Effect 或触发 awaitApproval/onAwaiting。任何必须写入被挂起或拒绝时，审批可见通知、模型继续、目标执行均为零；调用入口返回稳定存储错误，不要求消费者调用 shutdown/restore 代替提交。
5. 派出保留已经验收的并发/取消边界：Host 复核期间仍可取消；重新核对后，同一 Effect 只占一个派出窗口。持久派出意图必须在目标执行前落盘，派出状态等待期间不接受假取消、不派第二次。只有 Host 明确证明没有派出，才能把失败归为未执行；其他情况保持需对账。成功或失败回执在公开结果返回前落盘。持久完成失败不返回成功，目标已经可能发生时保留需对账事实，不自动重试。
6. 通过 typed narrow store 保存有界 Effect/Pending 记录与必要联合批次。用现役 Host secureBody 保存完整提案/回答等内容，元数据只保留索引和安全摘要/引用，不复制 Review 正文。恢复只在这个持久边界解码校验一次，读完实际分页；不接受任意对象作为已校验状态。
7. EffectOrigin 可保留确知的 Session，以及既有 Run/Character；单独发起的 Workspace 操作可以只有 Session。引擎与绑定 Workspace 设置其真实来源。记录实际准备时刻；不从 TTL、资源正文或临时目录推断。listOpenWork 的 fingerprint 必须是原操作输入指纹。
8. 持久 Pending 增加跨进程可比较的 Host 墙钟期限；本进程仍以 Host 单调钟判断。恢复时按原期限转换为新单调钟剩余时间，不重置 TTL，不延长期限。旧数据没有有效跨进程期限时不得复活审批；明确说明不可恢复/已过期。已结束的等待不会再进入可回答集合。
9. Runtime 初始化恢复 Effect/Pending 描述，但不请求模型、不执行目标、不重建旧闭包、不续旧根授权。准备/待审保留原完整提案引用和来源；已派出意图按实际 Host inspectDispatch 分类，unknown 留在 reconcile-required，已有可靠成功/失败回执保持终态，绝不自动重派。查询与对账只写自身执行事实，不产生目标文件/进程操作。
10. 查不到某类恢复事实必须通过现有 OpenWorkReport.unavailable 明说，不用空数组冒充成功；该类损坏/不可读不阻止 Run 和 Resource 等独立入口。缺少原 Effect 或 Review 的旧 Pending 不能被当作可批准的完整操作。直接读相应不可用主人时返回稳定错误。（113-7 R4-10 起：单条坏记录单独跳过、带编号列出，不让整类 unavailable；缺原 Review 的待审在批准时现查并拒这一笔，初始化不再整读原 Review、也不因它报整类 unavailable。见 `packages/sdk/src/effect-policy/README.md`「坏行隔离」。）
11. 消费 App 只适配两个现役审批/取消消费文件：等待单次回答的真实提交后再显示已决定；取消等待实际结果；继续使用 Prologue 当前状态和错误，不保存自己的授权/执行真值。

## 精确允许文件

Prologue：

- `packages/sdk/src/effect-policy/core/chain.ts`
- `packages/sdk/src/effect-policy/core/pending.ts`
- `packages/sdk/src/effect-policy/core/pending-state.ts`
- `packages/sdk/src/effect-policy/core/stored-policy.ts`
- `packages/sdk/src/effect-policy/core/index.ts`
- `packages/sdk/src/effect-policy/api/index.ts`
- `packages/sdk/src/index.ts`
- `packages/sdk/src/composition/core/runtime.ts`
- `packages/sdk/src/composition/core/system-tools.ts`
- `packages/sdk/src/workspace/core/mutate.ts`
- `packages/sdk/src/workspace/core/checkpoint.ts`
- `packages/sdk/src/tool/core/invoke.ts`
- `packages/sdk/src/data-source/core/mutate.ts`
- `packages/sdk/src/ui-control/core/control.ts`
- `packages/sdk/test/approval-attribution.test.ts`
- `packages/sdk/test/approval-lands.live.test.ts`
- `packages/sdk/test/approval-lands.test.ts`
- `packages/sdk/test/approval-remember.test.ts`
- `packages/sdk/test/checkpoint-review.live.test.ts`
- `packages/sdk/test/command-control.live.test.ts`
- `packages/sdk/test/command-review.test.ts`
- `packages/sdk/test/data-source-mutate.test.ts`
- `packages/sdk/test/effect-dispatch-cancellation.live.test.ts`
- `packages/sdk/test/effect-policy.test.ts`
- `packages/sdk/test/effect-reconcile.test.ts`
- `packages/sdk/test/gate-closers.test.ts`
- `packages/sdk/test/heartbeat.test.ts`
- `packages/sdk/test/loop-awaits-person.test.ts`
- `packages/sdk/test/mcp-elicit-wire.live.test.ts`
- `packages/sdk/test/mcp-elicit.live.test.ts`
- `packages/sdk/test/open-work.test.ts`
- `packages/sdk/test/patch-review.live.test.ts`
- `packages/sdk/test/patch-review.test.ts`
- `packages/sdk/test/pending-survives-restart.test.ts`
- `packages/sdk/test/pending.test.ts`
- `packages/sdk/test/questionnaire.test.ts`
- `packages/sdk/test/queue.test.ts`
- `packages/sdk/test/sandbox-escalation.test.ts`
- `packages/sdk/test/session-long.live.test.ts`
- `packages/sdk/test/tool-approval-duration.test.ts`
- `packages/sdk/test/tool-timeout-hooks.test.ts`
- `packages/sdk/test/ui-control.test.ts`
- `packages/sdk/test/review-resource-recovery.live.test.ts`
- `packages/sdk/test/fixtures/review-resource-recovery-child.mjs`
- `packages/sdk/test/effect-pending-recovery.live.test.ts`
- `packages/sdk/test/fixtures/effect-pending-recovery-child.mjs`

消费 App：

- `flyleaf/packages/prologue-adapter/src/review.ts`
- `flyleaf/packages/prologue-adapter/src/checkpoint.ts`

其中 stored-policy.ts 只承载类型化存储；可新增的 pending-state.ts 只在必要时放完整的纯等待转换规则与类型，不预建空文件、不拆成每函数一文件。UiController.prepare 随必须等待的 Effect 准备改为 Promise。Workspace/Tool/data-source/ui-control 只适配该准备/取消合同，保持其业务规则。

现役测试只做真实 API 迁移与本合同回归；新增执行恢复 live 文件及其公开 SDK 子进程夹具。原 Resource 夹具只迁移被改变的回答/准备签名。不得放宽状态、真实副作用、时间与恢复断言。需要范围外文件时先报告具体调用点或诊断，不自行扩权。

Main 维护合同、需求边界、队列、独立验收与集成。worker 沿用 Grok CLI/grok-4.6/xhigh 单 writer、隔离副本；不使用 ForkLight/子 agent，不 commit/push/merge/发布，不访问凭据、环境文件或真实用户目录。2026-09-11 用户明确授权当前任务后续必要操作，本范围向 Grok/xAI 的源码外发、隔离实现、验证和集成均可继续，不再重复询问；仍只修改本合同允许范围。

## 验证命令

SDK：`./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json`；`./node_modules/.bin/vitest run --configLoader native --config vitest.config.ts` 后接上列实际测试文件（不把子进程 .mjs 当独立测试入口）。先做当前逻辑的定向检查，最终执行全部实际受影响清单；不改断言凑绿。

消费 App：`npm run check`、`npm run build`。Main 验收通过后集成并验证原仓消费者，不重复无关全量测试。

Main 独立文件位于同一副本根的 acceptance/：restart-public.test.ts、pending-expiry-restart-public.test.ts，以及必要的提交/回答/派出故障与竞争场景。writer 只读这些文件。旧 Main 子进程夹具的 SDK 路径和新异步签名由 Main 适配，不改变强杀边界与实物断言。最终真实 Tauri 仍按 消费 App 父合同，SDK 完成不代表桌面完成。

## 验收与停止条件

- 真实公开待审通知后立即强杀，重启找回同一 Pending、Effect、原完整 Review 与实际 Session/Run 来源，目标未执行。
- 真实目标写入但 Host 回执扣住时强杀，重启可见需对账且磁盘结果不再被重放；成功回执已返回后强杀，不重新成为待办。
- 在准备、回答和派出前提交上挂起/拒绝，检查公开返回、通知、最终持久状态和目标次数；显式后续新请求可继续。回答允许/拒绝与取消竞争必须得到一套一致结果，无重复派出或复活等待。
- 稍后跨重启只有一笔当前等待且 TTL 未延长；调整旧批准失效；同键重复准备和同一回答重试不产生重复事实/副作用。
- 跨进程单调钟起点变化、真实期限已过时不得恢复为 open；原记录缺期限/损坏/存储不可读明确 unavailable，独立 Run/Resource 查询仍可用。
- 保持已有真实命令、回退、取消、过期、规则求交和 App 隔离。恢复读零模型/命令/目标写入；Host 证明收口后再重启仍为同一终态。
- SDK 构建与所有实际受影响回归、Main 独立公开 SDK/Node 验收、消费 App 标准 check/build 通过；最后按父合同补真实 Tauri。不能用 API 类型或全绿单测代替实际恢复。

若协调需要改 Host 权限/协议、其他模块写主人、未列出的生产入口，或恢复分类不能满足上述边界，先由 Main 调整合同，不继续堆补偿状态。验收满足即停止，不横向扩展。

## 启动状态与新增基线（2026-09-11）

Grok 启动的自动审批已拒绝：本次会向 Grok/xAI 发送新的 46 个 Prologue 文件和 2 个 消费 App 文件，此前明确源码外发授权只覆盖 Resource 的 19 文件。随后用户明确回复“后续我都授权，不用询问我”，本项 48 文件源码外发与后续必要实施操作已获授权；此前拒绝已由这次明确授权解除。合同、隔离源码、原文件基线、精确权限和集成检查均已准备。

在已集成 Resource 修复后的 SDK 上，Main 重新验证三项实际强杀边界：待审项仍丢失、缺 Host 回执的已执行操作仍缺 Effect，两项失败；有完成回执的操作不重现为待办，一项通过。Reference Review 的持久读取已在前置独立验收中证明，不再混入同一个未定位原因。

Main 另新增 effect-durability-public.test.ts。准备边界基线明确失败：实际 Host 提交尚未放行时，prepare 已返回，find 已公布 awaiting-approval 及 open Pending。该文件同时准备了回答与 Effect 同次提交、存储拒绝后仍能明确回答的独立场景；回答场景尚未运行，后续按新合同实现再验。既有跨进程单调钟起点变化造成过期 Pending 复活的失败基线仍有效。


## 首轮候选的独立验收（2026-09-11）

生产 SDK 编译通过后，Main 用实际 Node Host/真实磁盘、提交闸门和独立强杀子进程运行初步验收，当前选中 4 文件为 11 通过、5 失败。通过项包含原待审/完整 Review/来源、未知实际写入与成功回执三种强杀恢复边界，以及跨进程期限不延長；不是最终验收。已复现的问题：链的全局队列包住外部 target，导致其他 Effect 的准备/回答被挡；Host 回执保存失败时当前 SDK 已显示 completed；复核拒绝只改内存，重启回到 authorized；直接读取不可用 Effect 主人返回 undefined；联合提交失败漏掉既有 pending-store-failed 记录。

另两项冻结边界预检失败：原 Review 已被公开 revoke 后，恢复报告仍没有 unavailable；持久边界读到非法 ExactRef 时异常从解码逸出，导致整个 Runtime 创建失败，无法保留独立 Session/Resource 入口。用例 effect-recovery-unavailable-public.test.ts，结果 effect-recovery-unavailable-first.log。第一个用例后续回答断言尚未到达，不能将未执行断言说成实测结果。

第一轮 writer 在尝试批量 Python shell 编辑测试时收到工具取消，本轮返回 cancelled，未完成测试迁移。保留全部现有改动，继续沿用同一精确文件范围和 Grok 4.6/xhigh；通过已允许的文件 Edit/Write 继续，不重试被取消的批量 shell 变更。后续 writer 先修已复现生产问题并完成真实 API 迁移、相关回归和最终构建，Main 再独立复验及集成。当前没有集成 Effect/Pending 生产改动。


## 第二轮候选与剩余修复交接（2026-09-11）

Main 在最终重建的候选 SDK 上运行恢复 18 项及检查点公开消费 22 项，结果为 38 通过、2 失败（acceptance/effect-final-review-independent.log）。首轮五项持久化缺陷均通过复验。剩余两项仍在冻结 §10 范围：公开 revoke 原 Review 后，重建 Runtime 没有报告 unavailable 且旧 Pending 的 allow 实际成功；持久记录含非法 ExactRef 时，异常仍逸出 Runtime 初始化。这两项集中交回同一范围修复，Main 验收不由 worker 修改。

SDK 受影响集合曾运行 30 个文件：378 通过、2 失败、1 跳过；两个失败位于已允许的 session-long.live.test.ts，其旧夹具在 Run 开始前把整个存储设为只读，现被已验收的执行前持久化规则正确拦下。只将故障注入收窄到实际终态提交，继续验证真实 Node 持久化失败与 audit sink 隔离；不得改 Session 生产语义或放宽断言。最终构建后的 64 项恢复/core 定向复验已通过；全体集合仍须在最终修复后完成。

第二轮 writer 在从 Prologue 工作目录用 cd 切往 消费 App 执行 check 时，工具返回取消，Grok 以 cancelled 结束；没有把它当作成功完成。此前裸 npm run check 在 Prologue 目录没有对应脚本。后续 writer 不重试跨目录 shell，消费 App 标准验证由 Main 直接在准确工作目录执行。

Main 核对发现隔离 消费 App 原 node_modules 链接原仓，默认加载的是旧 SDK。已只在临时副本建立本地依赖链接，使 @prologue/sdk 指向同一候选 SDK；原仓链接未变。正确依赖下 消费 App 类型检查与 37 文件 299 项测试通过。此前旧 SDK 下的审批超时不作为产品失败，也不据此修改生产逻辑。精确集成范围检查通过，共 46 个实际变更文件，未 apply；原 48 文件允许范围不变。

## 可见恢复消费补充（2026-09-11，Main 冻结）

前一 writer 已结束。SDK 受影响集合为 380 通过、0 失败、1 个未配置 Provider 的显式跳过，最终 SDK 构建通过；Main 原 40 项独立验收全部通过，候选 消费 App 299 项 check 与构建通过。仍未集成原仓。以下两个已证消费问题属于同一恢复前置，不另推进队列：

1. **原正文无法读取但索引仍在。** Main 新用例 effect-recovery-unavailable-public.test.ts 第三项，以实际 Node 存储准备并持久发布原 Review，仅在该原 Resource 分块的 Host readSecure 边界注入不可读。公开 readChunk 明确失败，但 listOpenWork 的 unavailable 为空，旧 Pending 的 allow 成功。根因是 composition 给 reviewAvailable 的实现只查 resources.inspect 元数据。需让此窄口按 Resource 主人的完整有界分块读口验证原字节确实可读；链不解析 Workspace JSON、不复制正文、不新建资源。检查原引用、分块边界、实际结束和总长度，不用摘要、截断、单个首块或伪造的空内容代替完整性。沿用 Resource 已有发布/分块限额，不新增全局配额系统。原资源撤销、缺失或任一必要块不可读，初始化恢复须报 unavailable，allow 须拒绝，目标零派出；独立 Session/Resource 不受影响。
2. **读不到已结束的原审批。** Main 真实 Node probe 显示：cancel 返回后同进程 Pending 为 cancelled；新 Runtime get 原 Pending 为 undefined；真实期限过后的审批虽可凭已知 ref 在首次恢复读到 expired，restorePendings/listOpenWork 都没有这条记录，消费者无法发现。两笔 Host 都是 not-dispatched。消费 App 的重启界面要求显示原取消/过期结论，不能把消失当作已展示。

### 唯一新增公开查询

在 Effect 主人增加：

```ts
interface EffectRecoveryReport {
  readonly effects: readonly Effect[];
  readonly unavailable: readonly {
    readonly kind: "pending" | "effect";
    readonly why: string;
  }[];
}
// EffectChain
readRecovery(): Promise<EffectRecoveryReport>;
```

本入口返回当前 Runtime 应用作用域内已有 Effect 的只读快照，包括仍打开、未知与已结束的原记录；Effect.pending 关联原 Pending 的原引用、真实状态、来源和时刻，包含 cancelled/settled/expired。没有可信来源时保持缺省，不猜 Session/Run/Character。资源仍只传原 reviewRef，正文通过 Resource 读口取。该查询不是插件入口；消费 App adapter 必须在其外层核对会话/工作区/插件/目录归属。

读取路径由 Effect 主人组合当前已提交 Effect 视图、Pending 主人的现役视图及 typed StoredPolicy 中的已结束快照；不要求另建历史存储、第二账或把 ended Pending 安装到可回答集合。恢复初始化及现役 sweep/restore 继续拥有期限判断和必要提交；readRecovery 本身只读，不准备、不回答、不取消、不派出、不改 Host 回执，不请求模型，不续旧闭包。不得为查询改变 PendingLedger.get/restore 对结束等待的既有语义。当前进程中取消/回答已返回后，此查询与新 Runtime 查询的结论一致；过期状态来自原期限及主人判断，不能从缺失记录倒推。

没有存储的同进程模式也返回其已有事实；持久来源读取/校验失败按 effect/pending 分类 unavailable，不能返回空成功，也不让一类失败挡住独立 Session/Resource。对已有损坏记录的当前拒绝语义保持。查询结果的嵌套 proposal/subject/options/引用必须与主人内部状态隔离：修改返回值不能改变后续查询、原授权或派出。

### 精确范围与验证

沿用原 48 文件 allowlist 与尚未集成的原仓基线。此次只需要其中 chain.ts、必要的类型导出、composition/core/runtime.ts、必要的 typed 存储读口及 effect-pending-recovery.live.test.ts 等当前域测试；不得扩大到 Session、Resource 生产实现、Host 协议或 消费 App 界面。若因完整职责需要新生产文件，先把确切路径交 Main，不自行写入。共享合同由 Main 维护。

Main 独立验收新增：缺一段原正文时不能批准；公开查询在取消/过期/稍后后重建 Runtime 仍对应原引用、状态和唯一当前等待；查询零目标执行、零新模型请求、不改变存储版本；返回值修改不污染主人；结束等待仍不能回答；损坏来源明确 unavailable。旧 40 项验收仍保留。worker 不改或运行 Main 独立文件，不以自己代跑宣称 Main 通过。

SDK 验证先跑当前恢复/pending/effect/open-work 定向，再执行原 30 文件清单和最终 SDK build。Main 随后执行独立验收、正确链接候选 SDK 的 消费 App check/build、审查与受控集成。最终 Tauri 恢复和摘要质量门仍未完成。Grok 4.6/xhigh 单 writer、原精确 Edit/Write 权限、已有源码外发与集成授权、禁止 Git 写入继续有效。


## 2026-09-11 最终验收与集成

原 Review 索引存在但首块或后续正文块不可读、公开 revoke、持久非法引用均已独立验证：恢复明确 unavailable，旧批准被拒，独立 Session 与 Resource 仍可读。`effects.readRecovery()` 通过取消/过期/稍后、多次新 Runtime、嵌套返回值隔离、真实目标已发生但回执丢失、真实 Host receipt 后收口等公开验收；读取和再次重开不重放目标。已结束的等待没有重新进入可回答集合。

最终 SDK 30 文件回归为 384 通过、0 失败、1 跳过（真实 Provider 未配置），生产 tsc 构建通过。Main 独立 9 文件 46 项通过；消费 App 候选与原仓各 299 项 check、前端构建通过。集成脚本先验证原文件仍等于既有基线、全代码差异在允许范围，再复制 47 个实际变更文件；未提交、推送或发布。原 SDK 重建成功。此结果不代替 消费 App 恢复界面、摘要事实质量或真实桌面完成门。
