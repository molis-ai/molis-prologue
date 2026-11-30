# model-session-tree（R5：模型建出来的会话挂进建它的会话树，方案 A）

合同条目见 [slimming-batch-113.md](../slimming-batch-113.md)；承接 [behaviour-tail](./behaviour-tail.md) 的作用域判据与 [composition-misc](./composition-misc.md) 的「一笔未知，整棵树停写」。

## A. 必须改

无。公开类型与导出不变（`effect-unknown` 的形状不变）。

## B. 行为变了

1. **模型建出来的会话算进建它的那棵会话树**：模型经系统工具 `session-create` / `session-fork` 建出来的会话挂在这一跑所在的会话底下。原来它们各自是一棵新树，建它的会话之后寄信、注入、等信、归档、分叉它都报 `DELIVERY_SCOPE_REFUSED`（除非同在一张图上持有步骤）；现在这棵树里的会话（建它的、建它的那条会话的祖先与兄弟、它们派出的孩子）都够得着它，它也够得着这棵树。
2. **模型建出来的会话里一笔结果未知的写，停建它的那整棵树**：原来它只停它自己（是一个绕开停写的出口）；现在建它的会话、它的祖先、兄弟的改写与新派出一起停（`EFFECT_PAUSED_FOR_RECONCILE`）。反过来，建它的那棵树停着时，它的写也停。收口入口仍是 `runtime.effects.reconcile`；`effect-unknown.rootSession` 是**建它的那棵树的根**，App 把收口卡片挂在这个根会话下面；事件照发给这棵树里每一条正在跑的 Run。
3. **重启后照旧**：这条挂靠关系和子任务登记落在同一个 Host 存储里，新的 Runtime 读回来，作用域与停写照旧按建它的那棵树认。这一刀之前建的会话没有这条关系，仍是各自一棵树（不做旧数据映射）。

## C. 新增

无。

## D. 注意事项

- 只有模型经系统工具新建 / 分叉的会话挂靠。App 自己调的 `runtime.sessions.create()` 与 `session.fork()` 建出来的会话仍各自是一棵树的根，模型够不着（除非同在一张图上持有步骤），也不被别的树停写。
- 挂靠只在同一个 App 的存储里：模型建的会话本来就在调用方 App 的作用域里，这条关系连不到别的应用的会话（C-11）。
- 挂靠落盘失败时那次 `session-create` / `session-fork` 报存储错误（模型拿不到新编号）；会话本身可能已经建好，App 侧会在会话列表里看到它。
