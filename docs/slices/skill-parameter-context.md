# Skill 调用前可见参数合同

2026-09-12，状态：SDK 功能可用，已验收集成。属于 Flyleaf Skill/MCP 真实消费缺陷修复，不开启新的排期。完成等级：SDK 功能可用；真实 Provider 效果由 Flyleaf 同项验收。

## 证据、目标和边界

真实 Flyleaf Skills QA / Reader / MiniMax-M3 诊断任务调用 diagnose-fix，工具实际返回 SKILL_PARAMETERS_INVALID（无 schema 不接受参数），模型随后把失败误称已加载。Main 的公开 SDK 受控模型复现进一步捕获实际首请求：目录仅有名字/版本/shape/label，声明了 required target 的 Skill 也不含参数结构；invoke-skill.parameters 仅写 Arguments for the skill。非空 task 参数被既有校验正确拒绝。见临时 skill-parameter-before.log；未采集真实 Provider 原始帧或凭据。一次预检脚本 appVersion 不合约在创建 Runtime 时被正确拒绝，改成合法版本后才取得上述证据。

Prologue 拥有 Skill 调用合同，Flyleaf 不把提示补丁拼进用户消息，也不丢弃或放宽输入。模型在调用前必须能知道参数是否合法。沿用 Skill/Agent 的同一份 Run 定义快照、既有 SkillRegistry.resolve 窄口和上下文打包；不新增模型工具、公开 API、缓存或第二份参数校验。

## 行为合同

- 自动可选且被本 Run 选中的目录项，除原有摘要外提供调用参数元数据：无 schema 明确不收参数（省略 parameters 或空对象）；有 schema 展示完整 JSON schema。元数据来自该 Run 的冻结定义。不得截断 schema 后暗示完整可调用；沿现有可选上下文打包预算允许整项省略。
- 只披露参数合同，不提前注入正文、配方、文件包或执行结果。未选、能力不符、非自动可选和 autoSelect 关闭的 Skill 不进目录。
- invoke-skill 的工具/参数说明明确 task context 已在会话中，不能发明 task/arguments 等参数。传值必须按该 Skill 明示 schema；未提供 schema 时省略 parameters 或用空对象。
- 保留 fillSkillBody 的校验：无 schema 的非空参数仍报 SKILL_PARAMETERS_INVALID；有 schema 的不合法输入同样拒绝；inline/fork/权限/信任/快照/Effect/审批语义不变。不靠静默删字段、默认值或用户提示硬编码让调用成功。

四层：参数验证和权限是硬边界；Host/Provider 沿可替换槽；App 定义原有 parameters；用户仍只选方法。无新设置。

## 文件范围与验收

Grok CLI / grok-4.6 / xhigh 为唯一生产 writer，隔离当前 SDK 副本。仅可改 packages/sdk/src/composition/core/runtime.ts、packages/sdk/src/tool/core/system.ts、packages/sdk/test/skill-parameter-context.test.ts。不改 Skill validator/registry、公有类型、Host、Agent 循环、Flyleaf、依赖/锁/配置或其他生产文件。Main 串行维护本合同和需求说明，审查并集成。

测试走公开 createRuntime/startAgentRun，捕获实际 OpenAI-compatible / Anthropic-compatible 请求，验证参数元数据与正文分离、选用过滤、同一 Run 后续登记变化不改参数说明、合法调用加载真实正文、不合法输入仍失败。预期独立于实现生成，不只检查字符串常量或方法存在。

命令：./node_modules/.bin/vitest run packages/sdk/test/skill-parameter-context.test.ts packages/sdk/test/skill-run-snapshot.test.ts packages/sdk/test/skill-execute.live.test.ts packages/sdk/test/character-persona.test.ts；./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json --pretty false。Main 从构建包做独立参数/真实工具结果验证，Flyleaf 再跑真实 Native/Provider。

## 验收结果

Main 完整审查两处生产 diff 和新测试。Grok 定向 4 files / 34 tests 与 SDK build 通过；Main 从构建包走两种模型协议验证完整参数元数据、正文按调用加载、合法嵌套参数与原参数拒绝，4 组通过。初次独立脚本误将 Anthropic system 当数组且用了既有 JsonSchema 不支持的 minimum，修正脚本为实际 system 字符串与受支持 enum 后通过；没有修改生产校验来适配脚本。原树漂移与范围外生产改动均为空，已集成三个文件。真实 Native/Provider 效果由 Flyleaf 在重建后的消费 app 补验。
