# Skill 在一次 Run 内保持启动时的精确定义

日期：2026-09-11。状态：SDK 功能可用，已验收集成。类型：已完成 Skill 定义/发现能力的真实消费缺陷修复，不开启其他排期。消费者：[Flyleaf Skill/MCP 本项合同](/Users/yijunwang/code/flyleaf/specs/flyleaf-v01/work-items/skill-mcp/spec.md)。完成等级：本项 SDK 功能可用；产品内部完整由 Flyleaf 真实任务验收。

## 目标、证据和主人

依据 `docs/product/requirements/modules/skill/definition.md` 的运行中更新/注销/恢复条款、`skill/discovery.md` 的本 Run 目录冻结、`packages/sdk/src/skill/README.md` 的 Contract 和 Agent start-input 的冻结合同。

Main 通过构建后的公开 `createRuntime` / `startAgentRun` / `skills.update` 复现：启动 Run，在第一个模型请求派出前用 Host Promise gate 阻止返回；更新 `method@1` 正文后释放，Run 的真实 `invoke-skill` 工具结果读到 `CHANGED AFTER RUN START`。测试来源是 `/private/tmp/flyleaf-skill-mcp-preflight/runtime-preflight.mjs`；使用测试 Host 的可控模型响应，断言真实生产循环工具结果。根因是调用器三处重新访问活的 SkillRegistry；目录和定义未形成同一份 Run 快照。registry 注释声称 Run 已握着副本，与实际接线不符。

Prologue 拥有 Skill 的精确定义和 Run 快照。Flyleaf 只登记声明和传选择，不能复制一套快照缓存补这个洞。

## 唯一行为合同

1. 每次 `startAgentRun` 在形成其可用 Skill 名单/冻结开始输入时取得一致的定义快照。该 Run 的目录摘要、精确版本解析、正文/参数/配方/工具需求与来源信任检查全部消费同一份快照，不在工具调用时查当前登记表。
2. 登记、更新、注销和外部调用方对原 manifest/返回对象的后续修改均不能改变已启动 Run 的行为。对象和嵌套可变字段不能跨快照共享。无需为所有普通 registry 调用增加新版本体系或改写 update 语义。
3. 新 Run 按当时登记表生成自己的快照，能看到更新/新增/注销后的结果。正在运行时新增的版本不能被旧 Run 点名获得。两个实际交错的 Run 分别使用各自快照。
4. 本轮 `skillNames`、自动选用、capability 过滤、参数校验、权限交集和项目信任仍沿用现有语义。Host 后续撤权/信任失效必须继续阻止执行；冻结内容不冻结授权。
5. `invoke-skill` 的 inline、配方与 fork 共用同一份父 Run 定义解析；不为此实现新的子 Agent 能力。不改变无 Skill 装配、工具审批或取消语义。
6. 快照由 Skill 模块提供窄口，composition 只装配；不往已有 Runtime 巨文件塞另一套 registry 逻辑。外部公开开始输入和回执无需为了此修复扩字段。内存 Run 不跨重启复活；重启缺失定义不能替换成最新版本，本项不新增恢复系统。

## 四层与取舍

硬边界：启动时固定内容、权限只收窄、后续 Host 撤权有效、同一工具/Effect 路径。可替换实现：沿现有 Host/模型槽，无新增槽。App 配置：沿现有 skillNames / autoSelect / capabilities。终端用户：更新/启用选择归消费 App，影响后续 Run。内部快照不使用 checksum/hash pin、额外 schema 或持久化 manifest 证明流程。

## 允许修改与依赖

生产：`packages/sdk/src/skill/core/definition.ts`、`packages/sdk/src/skill/core/index.ts`、`packages/sdk/src/skill/api/index.ts`、`packages/sdk/src/composition/core/runtime.ts`、`packages/sdk/src/composition/core/surfaces.ts`。如已有 export * 已覆盖，不改无必要 barrel。不得改其他生产文件；需要新增窄口可放当前 definition 的完整职责中，避免为单函数新建文件。

测试：`packages/sdk/test/skill-run-snapshot.test.ts`、必要的现有 `skill-execute.live.test.ts` / `skill-recipe.live.test.ts`。Main 独立验收不交给 writer 改。文档、队列、README 由 Main 维护。当前 compression、tool、Host、MCP、Character 与 Flyleaf 生产代码不可修改。

唯一 writer 为 Grok CLI / grok-4.6 / xhigh，在当前 Prologue 的隔离副本实施。读相关 AGENTS 和上述需求；不访问任何真实凭据、`.env`、其他工作目录、Archive；不 Git 写入、安装依赖或创建 subagent。

## 验证与交付

- 定向回归以真实 Runtime/工具结果验证 update、unregister、原对象嵌套修改、启动后新增版本不可见、下一次 Run 和两个 Run 交错、未选 Skill 与项目撤权。每条断言对应真实行为；不只验 clone 字段。
- `./node_modules/.bin/vitest run packages/sdk/test/skill-run-snapshot.test.ts packages/sdk/test/skill-execute.live.test.ts packages/sdk/test/skill-recipe.live.test.ts`（先确认现有测试名，缺文件不伪造）。
- `./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json --pretty false`；完整 typecheck 的现有 14 条测试诊断不属本刀。
- Main 用保持首请求 gate 的独立公开入口检查更新/注销和实际工具结果，然后审查 scoped diff 并集成。集成后真实 Tauri 模型调用由 Flyleaf 同一项继续完成。

交付改了哪些文件、快照生成/消费在哪里、针对性测试与构建结果；失败给出明确调用链和证据，不扩大实现。功能可用不冒充 Flyleaf 产品内部完整。


## 2026-09-12 验收结果

Grok CLI / grok-4.6 / xhigh 在隔离副本实现。Main 审查并集成三个生产文件与一个新测试：SkillRegistry.snapshot 在定义模块克隆完整定义，startAgentRun 在冻结名单前同步取得副本，目录、Character 绑定检查、调用及提醒共同使用该副本；实际 root 信任检查保持实时。

29 项定向回归与 SDK 构建通过。Main 4 项独立公开 Runtime 检查通过：两 Run 交错并在旧 Run 未结束时 update/unregister、启动后新版本不可调用、原 manifest 的嵌套工具/参数修改隔离、运行中撤销根信任。前三类在旧实现上实际失败；最后一类证明原有撤权边界保留。正式树已构建，独立验收重跑通过。

日志与脚本在 `/private/tmp/flyleaf-skill-mcp-preflight`：`skill-tests.log`、`skill-original-build.log`、`skill-acceptance-original.log`、`accept-skill-snapshot.mjs`。Grok 首次验证因隔离副本把 Vite 缓存也指向只读依赖目录而未运行，随后一条不在允许命令集里的诊断命令被其本地权限策略取消；Main 改成副本独立缓存并完成全部验证。不是产品失败，也未绕过原仓或扩大 worker 写权限。

本刀不涉及 Host/Provider/Native 行为；模型用可控 Host 响应验证真实生产循环时序。Flyleaf 的真实 Tauri/模型方法效果门仍未运行，SDK 功能完成不代替产品内部完整。未做 Git 写入。
