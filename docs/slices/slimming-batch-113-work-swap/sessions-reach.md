# App 的可达判定 `sessionsReach`（113 换包前补的一刀，用户 2026-12-02 定）

每个对话一张板以后，手上没有格的对话（闲着、只聊天）互相收不到信。原来的规则是：会话之间寄信要么同一棵会话树，要么经板够得着，即双方各在板上持有步骤、App 的板规则许双方改对方的板。项目板对模型只读，于是同项目里互不相干的两个对话没有一条合法的路。

用户定：**谁能给谁发由产品定，底座只负责送。** 这一刀让 App 给一个可达判定。见 [控制面](../../product/requirements/engines/orchestration/control-surface.md)「过门」与 [orchestration README](../../../packages/sdk/src/orchestration/README.md)。

## A. 必须改

无。只新增：

- `createRuntime({ sessionsReach?: SessionsReach })`；
- 新导出类型 `SessionsReach = (from: ExactRef<"session">, to: ExactRef<"session">) => boolean`。

## B. 行为变了

**不给 `sessionsReach` 时与原来逐条一致**（同一棵会话树，或经板够得着）。给了时：

1. **寄信够得着 = 同一棵会话树，或判定回 `true`。** 不再看双方在板上有没有持有步骤。没占格的对话收得到；没在跑的，信留在投递箱等它下一轮。覆盖的路：
   - 模型发的各种信：`session-send` 的 request / notice / reply / status / inject / cancel-request，以及 `session-inject`；
   - 投递箱 `admitScope` 核的 request / notice / reply，App 与模型两条路都过。
   - 回信（`reply`）走同一个口：回信方到原发件方也要判定说可以。
2. **判定抛错或回的不是 `true`（含返回 Promise）一律按够不着**：`DELIVERY_SCOPE_REFUSED`、零入队，不放行。
   - 判定是同步口，没有超时一说；要查别处的，App 先算好再答。
3. **判定只回答够不够得着**，不带也不改变信的位置、主体或权限：
   - 位置仍按这一跑的绑定和收件会话派生：收件会话在绑的板上持有步骤才带位置，否则不带；
   - 两端都来自 Runtime 受信的一侧：发件是这一跑的会话或 App 投递的发件人，收件是解析过的收件会话。模型给不了判定的输入。
4. **交接（`handoff`）不受影响**：仍要求两条会话在同一张板上持有步骤、板规则许两边都改它。跨板交办走 `board-plan`。
5. **归档、分叉、等信不受影响**：模型的 `session-archive` / `session-fork` 和 `session-wait` 仍按原来的作用域（同一棵会话树或经板够得着）。

## C. 新增

见 A。

## D. 注意事项

- **Work 侧（A 线）**：
  - 把 `prologue-messages.ts` 里「同项目、同人、非子任务」的判据挪进这个判定，经 `createRuntime({ sessionsReach })` 传入。
  - handoff 信退场，改用 `board-plan` 交办。
- 判定是 App 的产品规则，SDK 不内置任何判断（不认识项目、账号）。判定要对称时由 App 自己保证：回信方向也会被问到。
- 同一棵会话树（含子任务、模型建出或分叉出的会话）不问判定，照旧互通。
