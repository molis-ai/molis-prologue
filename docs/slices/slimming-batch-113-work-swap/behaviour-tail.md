# behaviour-tail（R5：树停写之后开跑照常；模型归档 / 分叉 / 等信过作用域一关；停写时模型不分叉；MCP stdio 各按自己的期限结束）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)；承接 [composition-misc](./composition-misc.md) 的「一笔未知，整棵树停写」。

## A. 必须改

无。公开类型与导出不变。

## B. 行为变了

1. **会话树里有结果未知的写时，同一会话照常开跑**：原来 `startAgentRun` 在这条会话（含它派出的子树）里有一笔开着的未知写时报 `EFFECT_RECONCILE_REQUIRED`、起不来；现在照常开跑，传不传 `history` 都一样。新的一跑读、提问、回答照常；改写类调用与新派出照旧由整棵树停写停住（`EFFECT_PAUSED_FOR_RECONCILE`，执行器零调用，派出前那一道把等人批完、排队等完的那一笔撤成 `cancelled`）；`runtime.effects.reconcile` 收口之后照常写。人在这条会话里还能问「刚才到底怎么了」。
   - 一条没人派出的会话自成一棵树：一个 Agent 自己留下的未知写（它那一跑照旧以 `failed EFFECT_RECONCILE_REQUIRED` 收场、`control.state` 是 `reconcile-required`）同样只停这条会话的写，不再挡它的下一次开跑。
   - 那一笔未知的写不会被重做：新的一跑里模型再要同一个动作，同样停在门口。
   - 副作用账本身读不回来（`effectRecoveryIssue`）时开跑仍报 `EFFECT_RECONCILE_REQUIRED`，不变。
2. **模型的 `session-archive` / `session-fork` 只够得着同一作用域里的会话**（C-11）：点名的那条会话要和这一跑的会话同在一棵会话树，或同在一张任务图上持有步骤（与模型寄信同一个判据）；别处的报 `DELIVERY_SCOPE_REFUSED`（`nothing was archived` / `nothing was forked`），在打开那条会话之前就拒，不归档、不分叉。原来模型能点名这台 Runtime 盘上任何一条会话。App 直接调的会话入口（`session.archive()`、`session.fork()`）不变。
3. **会话树停写时模型不分叉**：这一跑所在的会话树、或被分叉的那条会话所在的树里有一笔开着的未知写时，模型的 `session-fork` 按新派出算，报 `EFFECT_PAUSED_FOR_RECONCILE`，什么都不分叉（原来照分：分出去的那条会话不在那棵树里，在它里面再做一遍就绕开了停写）；`runtime.effects.reconcile` 收口之后照常分叉。App 直接调的 `session.fork()` 不变。
4. **模型的 `session-wait` 只看得到够得着的信**（C-11）：这一跑的会话是那封信的一端，或两端里有一条和它同一棵会话树 / 同一张任务图；别处两条会话之间的信报 `DELIVERY_SCOPE_REFUSED`（`nothing was read`），读不到状态。原来模型给任何一封信的编号都能读到它的状态。
5. **MCP stdio 请求在自己的期限那一刻结束**：几笔请求共用同一次读时，剩得少的那一笔搭上别人起的一次更长的读，对方又一直不吭声，原来要等那次读回来才发现自己到期（最多晚将近一整个 `requestTimeoutMs`）；现在各自拿自己剩下的时间和那次读赛跑，到点就结束——写类 `tools/call` 照旧 `EFFECT_RECONCILE_REQUIRED`（进对账、发 `notifications/cancelled`），其余照旧 `MCP_CALL_FAILED`。控制面上的取消不变。

## C. 新增

无。

## D. 注意事项

- Work 若靠「开跑被拒（`EFFECT_RECONCILE_REQUIRED`）」来提示对账：改看 `effect-unknown` 事件（`rootSession`）或 `effects.readRecovery()`。开跑不再替 App 拦着；树没收口之前，那棵树里的写一直停着（读照常）。
- ~~模型经 `session-create` / `session-fork` 建出来的会话不在这一跑的会话树里~~：已由 [model-session-tree](./model-session-tree.md) 改为挂进建它的那棵树。`session-create` 的工具说明随那一刀改准（「在你的会话树里新建」，并写明停写对它同样生效）。
- **停写期间仍可请树外的同伴代做**：会话树停写只停这棵树自己的改写与新派出。这一跑仍能经 `session-send` 寄交接（`handoff`）或请求（`request`）信封，请同一张任务图上持有步骤、但不在这棵树里的同伴会话去做事；那边的写不受这棵树停写约束（方案 A 的范围：寄信的作用域按「同树或同图」放行，停写只按树算）。
- **App 的 `onQueuedWork` 要改判据**：原来开跑被拒（`EFFECT_RECONCILE_REQUIRED`），App 能据此把排队项记成 `reconcile-required`。现在开跑照常，那一跑会正常收场（`completed`），但其中的改写被停写挡下、没有做。App 要看 `effect-unknown` 事件或 `runtime.effects.readRecovery()` 判这棵树是否还停着，不能再从开跑成败推断。
- **`hand-off` 的 `drop` 在内置循环里不过滤历史**（R4-01 遗留）：模型调 `hand-off` 带 `drop`（`reasoning` / `tool-results` / `reminders`）时，闭集照样核（写错的类名报 `HANDOFF_FILTER_INVALID`），`handed-off` 事件和工具结果也写着「history dropped: …」；但内置 Agent 循环接着发给新角色的历史**没有按它删**，新角色看到的仍是整段历史。按类过滤的函数是公开的 `filterHistory`（`@prologue/sdk/experimental`），循环没有调它。Work 若靠 `drop` 不让新角色看到推理或工具结果，换包后这一点并不成立；要真删，得由后续刀把过滤接进循环（见 [not-done](./not-done.md)「113-7 收口汇总」）。
