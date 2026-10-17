# 业务 Agent 使用已有持久等待

> 状态：实现完成、工程回归中（2026-10-16）。消费方 Molis Work 已授权实现、验证、本地提交并接入；不推送或发布。

Molis 的个人助理以 `workspace: "app"` 运行，在需要本人登录时应登记等待、结束当轮，条件满足后由现有接续记录继续原任务。目前 `board-wait` 已具备节点绑定、持久化、只读检查器与接续合同，但 App-tools 白名单拒绝该工具，业务 Agent 在开跑前失败。

将 `board-wait` 纳入公开 `APP_MODE_SYSTEM_TOOLS`。只有绑定到当前 Session/Character 所持节点的顶层 Run 可实际登记等待；未绑定时不向模型展示，强行调用仍拒绝。App-tools 仅接受 `external` 条件：命令、信封、节点和待答问题条件在读取原对象前拒绝，防止新入口旁读其他执行的输出或状态。沿用[任务图合同](taskboard-collaboration.md)的 scope、代次、外部检查、取消与接续，不新增等待表、轮询器或运行循环。文件、shell、任意 runner、其他 Session 的业务工具与子任务能力仍按 App-tools 原边界拒绝。外部检查器由受信 App 注入，每次以当前授权复核；SDK 不推断业务权限。

实现边界是 composition 的工具白名单、其模块说明与回归用例。编排模块拥有的等待与接续状态保持原协议；只有真实回归证明存在缺陷才调整相关实现。公开常量新增一个成员，消费方可直接使用现有工具参数，未增加接口或持久化形状。

验收：

- ATW-01：真实 Node Host、磁盘和回环 HTTP 模型协议下，App-tools Agent 登记外部等待，Run 完成而节点 waiting；检查继续且不增加模型请求、不访问工作目录或 shell。
- ATW-02：关闭并重开相同存储后等待保留，条件满足后唯一接续变 eligible；用同一接续请求键继续当前 Session，执行一次业务动作，无重复接续。
- ATW-03：未绑定与其他 Session 所有节点不能登记等待；未知、非只读或参数无效的检查器不产生等待；App-tools 拒绝所有非外部检查条件，不透露其他执行的状态或输出。
- ATW-04：当前授权被拒后等待交给人处理，不自动续办；取消在途检查后迟到满足结果不能重新激活接续。
- ATW-05：原 App-tools 文件、shell、其他 Session 工具、子任务与权限边界测试继续通过。

验证：定向运行 `app-mode*.live.test.ts`、`taskboard-waits*.test.ts`、`taskboard-external-checks*.test.ts` 与 `taskboard-continuations.test.ts`；运行 `pnpm exec tsc -p tsconfig.typecheck.json --noEmit`、`pnpm build`、SDK 全量用例（不操作真人桌面的 live 用例），并在打包后的干净消费者和 Molis 生产调用链回归。回环协议服务证明 SDK 的真实 I/O 与状态合同，不代表真实外部模型或账号已验收。

已验证：新增 11 项 Node Host 回归、原 App-tools/等待/外部检查/接续 52 项、绑定与协作 23 项通过；完整 TypeScript 类型检查、SDK 构建、候选 tgz 的 13 个干净安装消费者脚本通过。原版先复现业务等待录取拒绝，修复后通过。全量正在等待机器浏览器槽位；Molis 换包后的启动、自动续办与最新意图回归尚待运行，因此此处不宣称消费 App 已完整可用。
