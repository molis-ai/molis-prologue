# Nexus 处置账

> 集合：程序 / [迁移约束](./migration.md) 的一张表
> 这不是需求分册，也不定义任何新功能。它只回答一件事：**Nexus 那些可跨 App 的机制，各自去了哪。**

## 为什么要有这张表

Nexus 作为产品已经退役，但退役的是**界面和产品主人**，不是它底下那些机制。迁移约束里那一条写着：可跨 App 的东西「要逐项决定留下、重塑、归 App 或删除。不能因为产品退役整包丢掉。删除必须说明是界面、壳或已被替代」。

一句「都还在」是不可查的。所以每一项都得有一个决定和一个**能打开的落点**（仓库内路径）。改这张表、或搬走某个落点的那一刀，由评审核对落点还打得开、决定和理由齐全；不另设逐行核对的测试（`D-59`）。

## 四种决定

- **留下**：机制照搬进现役分包，落点是一个现役文件。
- **重塑**：机制留下但换了形状，落点是现在承担它的那个文件，并写清换了什么。
- **归 App**：SDK 不该拥有它，落点是「哪一层拥有」。
- **删除**：只有界面、壳，或已被别的机制替代。**必须写理由。**

## 表

| 机制 | 决定 | 落点 | 说明 |
| --- | --- | --- | --- |
| 会话 | 留下 | `packages/sdk/src/session/core/index.ts` | 跨进程还在、可导出可检索，形状没变。 |
| 任务图 | 留下 | `packages/sdk/src/orchestration/core/taskboard.ts` | 整张成功或整张为零；失败策略进图时冻住。 |
| 角色 | 留下 | `packages/sdk/src/character/core/index.ts` | 实体仍是 Character；场景包的舰队只是给它分槽。 |
| 计划 | 删除 | — | **零消费方且已被替代。** 独立 `TargetPlanner`/`TaskPlanner`（原 `orchestration/core/planner.ts`）已于 2026-12-01 删除且明确不再恢复；执行步骤规划走[任务图](../engines/orchestration/taskboard.md)（`board-plan`/`board-revise`），业务目标树归消费 App。 |
| 干预 | 留下 | `packages/sdk/src/orchestration/core/subagent.ts` | 等、掐、转向都在；派出去之后仍说得上话。 |
| 上下文 | 留下 | `packages/sdk/src/context/core/index.ts` | 出处和信任级是这一层的，不由调用方自己填。 |
| 结果 | 留下 | `packages/sdk/src/resource/core/index.ts` | 大正文只给引用；血缘和保留窗口跟着落盘。 |
| 收获 | 重塑 | `packages/sdk/src/memory/core/memory.ts` | 旧版「收获」把「记下来」和「算完成」混在一起。现在分开：记忆归记忆，「算不算做到」归消费 App 验收与单会话[目标](../kernel/session/objective.md)（`SessionObjective`）；固定 Goal 注册表已退役。 |
| 等人 | 留下 | `packages/sdk/src/effect-policy/core/pending.ts` | 落盘的等待账；重启之后「有一笔写在等你点」还在。 |
| 回调用 | 留下 | `packages/sdk/src/hooks/core/bus.ts` | 钩子只能**加严**：它返回允许只是一条 `runtime` 来源的 allow，落在最后一档。 |
| 隐私 | 留下 | `packages/sdk/src/host/core/contract.ts` | 密钥只进不出这条硬边界在握手合同里；没有「读回明文」的口。 |
| 用量 | 留下 | `packages/sdk/src/model/core/usage.ts` | 预算与计数；`runtime.usage` 是它的外露口。 |
| 工人 | 重塑 | `packages/sdk/src/orchestration/core/subagent.ts` | 旧版「工人」是一个常驻角色。现在是**子 Agent 的权限岛**：有效权限 = 父亲 ∩ 请求 ∩ Host ∩ 策略，只收窄；场景包的舰队负责给它配技能。 |
| 商店 / 目录界面 | 删除 | — | **是界面。** 曾留下的目录源机制 `plugin/core/catalog.ts` 未接线、零消费者，已于 113-7 整删（`PS-01` / `PS-02`）；没有评分、推荐、远端索引服务。 |
| Nexus 产品壳 | 删除 | — | **是产品主人。** 它编排的那几样各自有了主人（上面这张表），壳本身没有可跨 App 的机制。 |
| 云 worker | 删除 | — | **已被替代且明确后置。** 本机那一半在 `orchestration/core/queue.ts`；没有云沙箱后端（原 `orchestration/core/harness.ts` 外部执行后端登记表零消费者，已于 113-7 整删，换循环只走 `agent-loop` 槽，`PS-15`）。 |

## 还没搬的

没有。这张表覆盖 [`migration.md`](./migration.md) 点名的全部机制；新发现的要**先加进这张表**再动手——不然它会以「反正没人记得」的方式消失，而那正是这条约束要挡的。
