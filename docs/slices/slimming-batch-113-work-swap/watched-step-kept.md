# 有人看着的已结束步骤不裁（113 换包前补的一刀，用户 2026-12-03 定）

`keepFinished: 0` 的板上有一步 X，App 挂了个等待，条件 `{ kind: "node", board, node: X }`、`until: "success"`。X 报 `succeeded` 的那次写里，板把它裁掉了：原来只留「还没结束的步骤依赖它或挂在它底下」的已结束步骤。等待随后去看，找不到这一步，答「the step is gone」（`unknown`），一直 `waiting` 到期限，看不到成功。X 被取消时（例如它所在的对话被删）也一样。

见 [任务板](../../product/requirements/engines/orchestration/taskboard.md)「只留最近几个已结束的，但不裁有人看着的」与 [orchestration README](../../../packages/sdk/src/orchestration/README.md)。

## A. 必须改

无。公开类型不变。

## B. 行为变了

1. **还在等的等待以步骤条件盯着的已结束步骤不裁。** 结束它的那次写把它留在板上，等待看得见它怎么结束的：
   - 成功：等待 `satisfied`；
   - 失败或取消：等待的这一条是 `failed`（note 为 `failed` / `cancelled`），按等待自己的 `mode` / `until` / `onFailure` 了结，不再挂到期限。
2. **等待了结之后照常裁。** 等待不再是 `waiting`，这张板下一次写就按 `keepFinished` 裁掉它。不另设保留期，也不给板留一份被裁步骤的终态。
3. 留下的这一步不占 `keepFinished` 的名额，和「被依赖、有子步骤」的那两种一样。
4. 只看步骤条件里点名的那张板、那一步。别的板上同名的步骤照常裁。没给 `keepFinished` 的板本来就不裁，不受影响。

## C. 新增

无公开新增。内部：`createRunBoard` 多一个可选末参 `watched(board) → 步骤名集合`，装配根从等待登记里还在等的等待答。

## D. 注意事项

- **Work 侧（A 线）**：
  - 删掉 `prologue-conversation-board.ts` 里 `settleCell` 那条 `runtime.waits.continueEarly` 绕法（`goOnAfter`）。等待现在自己看得见格的成功；
  - 格被取消（对话被删）的那条路，原来没有覆盖，现在等待也会立刻以 `failed`（note `cancelled`）了结。
- 重启：板与等待都读回之后才有板写，读回的还在等的等待照样护着它盯着的步骤。
- 开销：每次板落盘都扫一遍还在等的等待，等待多时是线性开销。现在不优化，等真有量再说。
- 等待了结后，要等那张板的下一次写才裁掉那一步，中间多留一步。这是预期，不另加一次写去裁。
