# 记忆配方的 namespace 范围单（113 换包前补的一刀，用户 2026-12-02 定）

插件 AI 的开场记忆要「只读本插件 + 共用 + manifest 点名的几个插件」。召回本来就能按 namespace 精确筛，但记忆配方里没有传它的口子。这一刀给配方加一个只收窄的范围单。见 [记忆写入与召回](../../product/requirements/modules/memory/write-recall.md) 第 7 条。

## A. 必须改

无。下面三处类型变化都只放宽或新增可选字段：

- `AgentStartInput.memory.filter?: { namespace: string | null | readonly (string | null)[] }`（新增，可选）。
- `MemoryRecallFilter.namespace` 从 `string | null` 放宽为 `string | null | readonly (string | null)[]`。只读这个字段、按单值处理的代码要跟着处理名单。
- 新导出类型 `FrozenMemoryFilter`（`FrozenStart.memory.filter` 的形状，冻成名单）。

## B. 行为变了

不给 `filter` 时，一切照旧。给了时：

1. **开场三条召回路都按名单筛**：常驻、任务、单一 `readMode`。条目的 namespace 没有就算 `null`，在名单里才读。
2. **常驻引用点到名单外的条目，静默拿不到**：和条目不存在一样，不报错，不暴露它存在，跑照常完成。
3. **`started.memory.expand` 也按名单筛**：名单外的引用得到 `outcome: "none"`。
4. **派出的孩子原样继承名单。** 模型派子任务的参数里没有记忆配方，放不宽。
5. **续跑：**
   - 不给 `memory`，或给了 `memory` 但不给 `filter`：沿用派发时的名单；
   - 给了 `filter`：只能是派发时名单的子集，否则 `SUBAGENT_ESCALATION`；
   - 派发时没给名单的孩子，续跑可以给。
6. **空名单一条都不读**，召回回执是 `none`。

## C. 新增

- `memory.filter`，见 A。单个值等于一项的名单，重复项只算一次。
- 开跑校验，报 `AGENT_START_INVALID`、零模型调用的情况：
  - 和 `pinned` 同给：点名读不走召回，两样一起给是配方自相矛盾；
  - `filter` 里有 `namespace` 以外的键（丢掉就是放宽）；
  - 缺 `namespace`；
  - 名单元素既不是字符串也不是 `null`；
  - namespace 超过记忆元数据的长度上限。

## D. 注意事项

- **Work 侧（A 线）**：
  - 插件 manifest 声明的读取范围，换成名单后放进开跑的 `memory.filter`。SDK 不读 manifest，也不做「插件 id → namespace」的映射。
  - 写入时每条记忆的 `meta.namespace` 要按插件写对；namespace 写入后不可改。
  - 「共用」用 `null`（不带 namespace）还是用一个专门的字符串都行。空串 `""` 和 `null` 是两样。
- App 的 `authorize` 回答里的 `restrictions` 仍叠在上面，取更严的一边。范围单不经过 App 的权限口，也不改变写到哪个 namespace。
- 范围单进开跑指纹：同一个开跑键换名单是冲突。
