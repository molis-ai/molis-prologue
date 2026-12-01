# 结果回流：后台的结果和问题叫醒派出它的那一步

状态：已合入 main（PR #124，e0625b62，2026-11-15）；评审跟进在分支 `fix/result-return-review`。负责人：Claude（Molis 第 32 批）。来源：Molis 第 32 批「事项线」——人不停地和助理或 Character 说话，能放后台的放后台，后台做完或卡住时把结果交回给派出它的那一方，由它按上下文接着推进（[Molis 事项线需求](https://github.com/molis-ai/molis-work/blob/main/specs/work-line/spec.md) PWA-155、PWA-157）。Molis 原先靠每 25 秒一次的长轮询等结果，这一刀之后改成由 Runtime 推、App 只在关口答一句。

依据：[任务图统一协作合同](taskboard-collaboration.md)「等待」「接续」。缺口有五处：

1. **一个会话可以同时开两轮。** 合同写着「同一会话同时只起一轮」，开跑口只计数不拒绝，App 自己挡（Molis 的 `session_busy`）。
2. **App 不能说「过后再说」。** `startContinuation` 只有起了或拒绝；拒绝会把接续记 `blocked` 交人。会话正忙、或这个会话由 App 的另一部分自己起跑时，没有正确的答法。
3. **后台派出的孩子不叫醒父亲。** 只有 `yield` 在父亲的步骤上挂等待；`background` 派出、父跑照常收工后，孩子的回报只进父会话的下一轮，没有人接着干，除非人再说一句。
4. **孩子问问题，父亲听不到。** 等一个步骤只能等它结束；孩子卡在一个问题上时，父亲那一步坐到期限。
5. **重开后被截断的孩子让父亲干等。** 等的那一步要对账（它的跑没活过重启）时，等待照旧坐到期限；派出到一半被截断的尝试只写了原因码。

## 改法

- **一个会话一轮。** 会话还有一跑在跑或正在开时，开跑在 `session.startRun` 的关口就拒（`SESSION_RUN_ACTIVE`），不出网、不开跑。关口之前已经做了的照旧做了：拼上下文（含记忆召回）、存策略快照、开一次尝试并记作 `refused`，用接续的请求键起跑的还认领了接续、放进了材料，被拒后放回 `eligible`。关口不提前到开跑口：`history: "session"` 的续聊要等上一跑的终态写完，那时上一跑还算在跑。跨 Runtime 的同一会话仍由存储的占用拒（`STORAGE_CONFLICT`），不变。
- **接续等会话空下来。** 驱动器要请 App 起跑之前先看那个会话：有一跑在跑或正在开，先不问，记下；那个会话没有跑了（一跑结束、或开跑没成）再走一次。只在内存里——重开后 `resume` 本来就把每条 `eligible` 的接续走一遍。
- **`later` 答复。** `ContinuationStartAnswer` 多一种 `{ later: { code, note? } }`（原因码有界，同拒绝）：接续回 `eligible`，不记 `blocked`；不再追问，那个会话下一轮结束后再问一次；App 也可以随时用请求键自己起（开跑时照常认出这条接续）。不合规矩的答复仍按拒绝算（`HOST_FAILED`）。App 的起跑口因会话正忙而失败（`SESSION_RUN_ACTIVE`、`SESSION_RECOVERY_BUSY`、`SESSION_RUN_PARKED`，比如问过之后人刚好先开了一轮）也按 `later` 算，不交人；App 遇到这种情况答 `later` 也一样。
- **步骤条件听问题。** `node` 条件可选 `asks: { since? }`：那一步的持有会话在 `since`（毫秒，含）之后开了一个问题（只算问题，审批不算）也算这一项有了结果——satisfied，`factAtMs` 是提问时刻，`source` 是问题的引用，`note` 是 `asks question <id>`；描述里那一项写成「step … (or a question it asks)」。形状不对 `WAIT_CONDITION_INVALID`。读的是问题账本的现役集合（`PendingLedger.openOf(session)`）；问题开了、落定或过期时账本发一声（`PendingLedger.subscribe`），等待跟着再看一眼。问的是那个会话最新开着的问题。接续准备材料时，只带已经结束的那几步的回报：只问了问题的、`any` 下还没落定的，不等它的回报（它结束时回报照常进会话）。
- **`any + settled` 先到先定。** 有 satisfied 的 → satisfied；否则有 failed 的 → failed；都还没落定就等。`all + settled` 不变。
- **后台叫醒。** 绑定在步骤上的顶层跑（有没有 `rootRef` 都一样；2026-11-29 113-7 `PS-08` 之前 App-tools 模式不挂）正常收工时，这一步派到后台、还在跑的孩子（父跑绑在同一步、同一代上派出的），和这一跑自己派出、已经结束却没被提醒过的孩子（在最后一轮里结束的），各成一个 `node` 条件，带 `asks: { since }`——`since` 是这一跑那次尝试开始的时刻，越过这一步先前的等待已经为之叫醒过的问题，所以跑的期间问的、收工时还开着的问题也算，`any + settled`、`onFailure: continue`、`onEarlyContinue: keep`，期限取上限，`autoContinue` 照配置。条件数超过上限时多出来的照旧只回报告。这一步已有接续在路上（`armed` / `eligible` / `claimed`）、这一步已经不在 `running` 或换了代、没有还在跑的孩子时不挂。之后照合同的接续走：父亲那一步回到 `waiting`，孩子结束或开口时接续 `eligible`，App 起跑（或答 `later`）；那一跑结束时还有孩子在跑就再挂一次。挂失败记一笔 `collaboration-attempt-failed`，不改变这一跑的结果。这次挂是在跑结束之后（`WaitRegistry.arm` 的 `runEnded`）：挂的时候已经有结果（孩子刚好结束或开口），按等待自己的结果落——接续 `eligible`——不当作「结果先到」取消，因为没有一跑可以接住它。
- **重开对账。** 等的那一步要对账时，等待立刻 `needs-reconciliation`，同被截断的后台命令。派出到一半被截断的尝试，原因带说明「never started; dispatch again under the same key」。

## 公开面

`SESSION_RUN_ACTIVE`（错误码）；`ContinuationStartAnswer` 的 `later`；`WaitCondition` 的 `node.asks`（可选）；`WaitSources.question`（可选）；`PendingLedger.openOf`、`PendingLedger.subscribe`；`WaitRegistry.arm` 的 `runEnded`（可选）。持久化形状不变：旧行没有 `asks`，读作不听问题。没有新的配置、槽或依赖。

## 对消费方的行为变化

- 同一会话同时开第二轮被拒（原先在一个 Runtime 里能开起来，再由存储或 App 挡）。App 已经自己挡的（Molis 的 `session_busy`）可以去掉。
- 后台派出、父跑收工后，父亲那一步不再停在 `running`：挂着等待、回到 `waiting`；孩子结束后会话下一轮除了孩子的回报，还有一条等待结束的话。没给 `startContinuation` 的 App 看到接续停在 `eligible`，照旧自己起或不起。
- `any + settled` 的等待不再等齐。

## 验收

- **RR-01**：同一会话一跑在跑时再开被拒（`SESSION_RUN_ACTIVE`）、不出网，结束后照常能开；同一实例两跑抢同一条排队输入，输的那跑在关口就被拒；跨 Runtime 仍是 `STORAGE_CONFLICT`。
- **RR-02**：等待结束时会话正忙：不问 App；那一轮结束后问，接续记 `started`。
- **RR-03**：App 答 `later`：接续回 `eligible`、不 `blocked`，不追问；会话下一轮结束后再问一次；App 用请求键自己起也行。
- **RR-04**：步骤条件带 `asks`：`since` 之前的问题不算，之后的算，带问题引用；形状不对拒绝、不登记。
- **RR-05**：`any + settled` 先落定的那个就定；`all + settled` 等齐。
- **RR-06**：后台派出、父跑收工：步骤 `waiting`、等待是 `any + settled` 带 `asks`；孩子一结束 App 被请起跑，那一跑看得见孩子的回报（一次）与等待结束；那一跑结束时没有孩子在跑，不再挂。
- **RR-07**：后台的孩子问了一个问题：父亲那一步不等孩子做完就被叫醒，那一跑看得见是哪个问题；孩子还在等答案。
- **RR-08**：等的那一步要对账：等待立刻 `needs-reconciliation`；被截断的派出带说明。
- **RR-06（评审补）**：两个后台孩子只结束一个：第一个结束就叫醒，那一跑只带它的回报；孩子在父亲最后一轮里结束、没被提醒过：收工后照样叫醒，回报一次。
- **RR-07（评审补）**：孩子在父跑期间问、收工时还开着的问题：收工后照样叫醒。
- **RR-09**：App 起跑时会话正忙（三种原因码）：按 `later` 算，接续回 `eligible`、不 `blocked`；会话下一轮结束后再问。
- **RR-10**：跑结束后才挂的等待已有结果：satisfied、接续 `eligible`；跑里挂的仍是「结果先到」。
- **RR-11 · 已归档与归档中同一口径**（2026-12-01）：接续推送只给活动状态的会话——归档的会话不开新一轮（`startAgentRun` 也拒），所以推送撞上已经归档的会话和撞上正在归档的一样：不问 App、什么都不起，记 `continuation-failed` / `SESSION_NOT_ACTIVE`，接续留在 `eligible`，会话恢复后 App 用请求键起的那一轮照常接上。以前只有「正在归档」这样走；已经归档的会话过得了推送前的核对（那道核对是给回写这类子任务效果的，归档的会话照收），等待带来的材料又已写过，就去问了 App。改法：会话的子任务效果准入 `authorize(session, { active: true })` 要求活动状态，只有接续驱动这样接；回写、等待恢复照旧收归档的会话。证据：`taskboard-continuations.test.ts` 新增一条（板的写入等归档写完再落，放回 `eligible` 之后那次推送撞上已归档的会话：零次问 App、零跑、记 `SESSION_NOT_ACTIVE`；去掉这一接线就红），`session-child-access.test.ts`（归档的会话照收回写与 `present`，`{ active: true }` 拒；恢复后收，清除后两样都拒）。

验证：`pnpm exec vitest run packages/sdk/test/taskboard-continuations.test.ts packages/sdk/test/subagent-writeback.test.ts packages/sdk/test/background-waits.test.ts packages/sdk/test/input-queue.test.ts packages/sdk/test/subagent-node.live.test.ts packages/sdk/test/attempt-recovery.live.test.ts`；SDK 全量（不跑操作真人桌面、要 Provider 凭据的 live 用例）；`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；`pnpm build`；公开面快照、质量棘轮、文档链接、干净消费方。
