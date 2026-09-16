# 子任务未知副作用不能被父任务重派

2026-09-16 V0.1 协作复查新增的真实回归。依赖已通过 SDK 定向验收的 agent-control-settlement；当前与子摘要继承/权限快照竞争修改共享 composition 文件，后者完成候选验证后串行实现。以下接线已由主会话结合两轮只读审查冻结；不把审查报告中的建议自动当作指令。

## 生产路径复现

主会话使用重新 npm pack/安装的控制修复候选，真实 Node Host、显式授权临时项目和本地 HTTPS Provider。父任务 dispatch-subagent 派出孩子 1；孩子实际执行命令将 count 加 1，Host 在真实执行后模拟回执丢失并抛 EFFECT_RECONCILE_REQUIRED。孩子正确结束为 failed，其 Effect 保持 reconcile-required。

父工具结果却只有 `subagent failed: the subagent ended as failed without saying anything`，未区分需要对账。Provider 接着要求以新幂等键派出孩子 2，第二次命令真的执行。最终 parent Run/control=completed、canRetry=true、6 次模型请求、2 次命令派出、count=2；孩子 1=failed、孩子 2=completed；底层孩子 1 的 Effect 仍未知。复现文件 `/private/tmp/flyleaf-v01-completeness/sdk-consumer/child-unknown.mjs`。

这不是要求禁止不同 Session 的正常执行，而是同一父子任务链把未知当作普通失败并自动再做。原单 Run 修复和同 Session 前置已经通过的事实保持；它们没有覆盖这条协作链。

## 必须行为

1. 孩子的未知副作用必须有可识别的安全失败原因及原孩子/Run/Effect 归属。普通失败和需要对账不能都变成同一段“没有说话”。父回报、等待结果和当前恢复视图必须一致，不能要求模型解析自由文本才能得到正确生命周期行为。
2. 正在运行的父任务发现孩子需要对账后，停止后续模型、工具及重新派发，父 control 不可重试，Run 以准确的需要对账原因结束；已发出但未执行的工具仍有明确占位结果。取消与此状态竞争时，未知不能变成“确定没发生”。
3. 前台和后台孩子都覆盖。后台孩子在父亲正在生成时发现未知，要终止当前继续执行的机会；父亲已结束则不追改它的终态，保留准确的子任务恢复事实，后续同父 Session 新 Run 受前置约束。
4. 同父任务链的已有未知事实在重启和新幂等键下仍有效。用执行主人已有 Effect 记录与持久父子关系查询，不能另存一个永远无法对账的 blocked 标志。无关 Session 保持可用。
5. 实际对账完成后，阻塞解除；已失败 Run 不改成“任务完成”。不能为了阻止父循环而把**已知派出成功的委派操作本身**也伪装为未知，制造第二笔无法核销的 Effect。

## 主人和限制

Effect 是副作用结果的唯一主人，SubagentRegistry/Session 关系是父子身份的唯一主人。composition 负责把两者连接给当前循环和后续启动校验；Agent loop 消费窄的控制/终态事实。orchestration 不反向值依赖 Session 聚合入口，不重新引入本轮已修的模块循环。

修复不能移到 Flyleaf Coding、不能靠模型 Prompt“请勿重试”、不能从工具正文抓 id、不能变成全 Runtime 禁止所有 Session。元数据和回报可以附原始稳定错误码/安全引用，但不复制执行账、正文或敏感路径。

Host 命令执行和凭据路径不改；普通命令的策略/审批保持。

## 冻结接线与公开类型

- `SubagentReport.state` 保留 completed/failed/cancelled；可选 `error: { readonly code: PrologueErrorCode }` 保存终止时的稳定错误原因，不带 Error/stack/任意异常正文。它是历史事实，对账后不删改。是否**当前仍需**对账只看当前 Effect + 父子关系 + 是否有可靠终态，不能用历史 error 码作为永久限制。
- composition 将现有关系收成父 Session 的后代集合，再与 openEffects 的真实 origin.session 求交，覆盖孙子和重启。当前没有可靠 Run 终态的恢复行仍待对账，不能用空 Effect 集伪造成功。`startAgentRun` 在消耗幂等键或开模型前检查本 Session 和后代；无关 Session 不受影响。
- 子终态订阅先同步通知原父 control，再 resolve 回报；不等 registry 落盘 Promise 才通知。只在父 Run 尚未真正终态时 markReconcileRequired：不能拿 control.shouldStop 当守卫，用户先 stop/cancel 而 Run 还在收尾时未知仍优先。父 Run 已终态不追改；后续启动由权威前置挡住。
- loop 复用当前 control 订阅与 liveHandle：reconcile 到达立即取消**当前模型网络**，静默无帧也能退出；不用 run.cancel，不置“打断后续跑”标记。已派出的工具正常收回执后停止。所有边界、网络返回/catch、工具前后和压缩取消口都按 reconcile 优先收成 failed+该码，未执行工具留正确占位。
- 子未知回报/await 正常返回，父已知委派或等待 Effect 不伪装未知。新派出前再次检查父状态；如果不得启动，使用既有明确“未派出”的普通失败语义，不能向父 Effect 扔 uncertain 码。系统工具正文带历史错误码与安全摘要，生命周期决定不解析正文。
- `list/get/wait` 的当前 handle 投影与实际对账同步：未知 Effect 尚在则 reconcile-required，已核销且有原 Run 终态则回到原 failed/completed/cancelled。无可靠终态的恢复行继续未知。三种回报终态和存储 schema 不扩，存储有可靠终态就存原终态；不另存 blocked。
- orchestration 只拥有关系、回报、占用与内存投影，通过 composition 提供的窄只读判定取得“当前需对账”，不导入 Effect/Session 的聚合值实现。沿现有对账装配入口刷新同一投影和占用，不新建账本或订阅系统；不能因为内部刷新方法而把 Runtime 暴露给 App。
- 绑定了独立 workspace 的未知孩子保留其原目录占用，恢复后由同一权威投影重建；有效对账后释放，同根新任务才可派。未指定独立 workspace 的现役派出不创造默认父根锁。只有失效占用可被刷新清除，不能无条件释放未知孩子的根。

允许生产文件：`packages/sdk/src/composition/core/{runtime,surfaces,subagent-recovery,system-tools}.ts`、`packages/sdk/src/orchestration/core/subagent.ts`、`packages/sdk/src/agent/core/loop.ts`。不改 effect-policy/chain、control、Host、持久关系 schema、model event 联合或再次搬终态分类器。现有再导出已覆盖 SubagentReport，不额外造公开入口。必要新增测试为 `subagent-uncertain-effects.test.ts`，可修改既有 subagent-recovery、subagent-workspaces、subagent-visible、agent-control-settlement、public-consumer.typecheck 的相关用例；超出允许文件先报具体必要性，不自行横向扩展。

## 验收

- 原实际 Node 父子复现：count=1，第二个孩子/命令没有派出，父终态/不可重试与孩子原未知记录一致；原委派记录保留已知派出的事实。
- 前台、后台生成中、父已结束、重启和新键再次启动的真实交错都按上述语义收口；无关父任务仍可用。
- 有效对账后可在新明确指示下继续，历史 Run 不改写；假证明不解除阻塞，重复查询不再执行旧命令。
- 类型、构建、当前 SDK 子任务/取消/恢复/工具行为和独立安装消费通过；Flyleaf 再消费安全投影并做真实 Tauri 协作验收。

附加故障敏感场景：后台父静默模型及时结束、父已终态后孩子才未知、stop 已标但 Run 未终态的交错、同一批工具中后续派出零执行、独立目录未知占用与核销后释放。独立实际 Node 脚本 `child-unknown-recovery-node.mjs` 验证原命令一次、父委派已完成、重启仍拒、无关 Session 可用、假证明无效、迟到真实 Host 回执核销后新明确任务能继续；不使用虚假“未发生”证明掩盖已发生写入。

### 实施审查补充：孙任务的中间父亲已结束

主会话检查首轮候选，发现 direct-session 的投影判定与仅直接父亲通知尚不足以覆盖已冻结的后代合同。必须覆盖：根任务仍在静默模型请求中，中间子任务已 completed，后台孙任务随后出现未知。中间已终态不得被改写，但根任务仍必须停止；新根任务前置阻止不能代替正在运行的祖先停止。独立 workspace 绑定在中间子任务、孙任务使用继承目录时，中间把手和其目录占用也必须依据后代未知保持，直至真正核销。

接线仍复用现有父子登记及控制闭包；允许在现有 Entry/controls 中附窄的通知/查询以遍历祖先或后代，不另建持久状态、第二份关系表或全局事件订阅系统。查询必须基于原始关系和原可靠终态，不能投影递归调用 list 或让历史 reconcile 状态自我锁死。新增测试应制造上述实际交错，并验证核销后的历史 completed 回报和目录释放。

独立安装的 child-2 候选包已用 `grandchild-unknown-node.mjs` 确认失败基线：真实 Node 独立目录写入一次，根请求 2 次、中间子任务 2 次、孙任务 1 次；中间 completed、孙任务 failed、未知 Effect 为 1，根仍 running 且静默 HTTPS 未关闭，4 秒有界等待超时。早先脚本误用了 workspaceId 的准备失败不计为产品证据；改用公开工具的 workspace 参数后才得到上述真实链路。

### 验收收口

Grok 两次执行中止后，主会话接手候选审查与最终收口，不新增并行 writer。真实 Node 前台/后台/已结束父/孙任务与对账后继续均已获得通过证据；根内授权和 Node 内存凭据在新进程重新显式配置，Host 迟到回执使用实际 closeDispatch，夹具准备错误不作为产品失败。

后代关系遍历和当前是否需对账统一归既有 SubagentRegistry 的内部查询；composition 的启动前置只消费该查询，不与 registry/recovery 重复实现树遍历。恢复先从原 Run 取得历史回报，全部关系进入现有 registry 后统一刷新当前投影。后代既有未知 Effect、或恢复行没有可靠终态，都保持祖先的未知投影和原独立目录占用；不能只检查 openEffects，亦不能用旧投影自我锁死。内部查询不暴露为 Runtime 的新 App 能力。

同一真实孙任务场景还要求：中间父已 completed 但后代仍在使用其独立目录时，目录继续占用；历史 completed 本身不改写。后代可靠结束时统一刷新祖先占用，未知则仍持有到核销。否则未知通知到来之前已有一个可重叠写入的空隙。测试应验证其他父任务同根 claim 在等待中被拒、可靠收尾后才允许。
