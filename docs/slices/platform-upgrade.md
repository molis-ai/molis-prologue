# 平台升级 · B · Node 存储上的启动回调取消与显式零检索

- 状态 `verified`。目标为内部完整，顺序与其余事项见[唯一队列](requirement-order.md)。
- 允许修改 test/subagent-node.live、test/session-search.live、对应分册、模块合同、定向测试及现有索引。保留单一 SDK、现有主人和公开路径，其他切片不在本次行为变更内。

独审指出 onStarted 中取消仅由内存替身验证。补到真实 Node 存储、真实父子编排，在启动回调已进入时取消父 Run，断言子派发为零、终态不变。删掉空转的测试闸门。检索显式零命中、零会话与默认分开断言。只改定向验证，不改授权、配置、恢复或运行期。

验收运行 pnpm exec vitest run subagent-node.live session-search.live，类型并重核候选包。阶段复核含构建、质量门、干净安装、独立复查和实际消费。
