# 本机吸入采用当前资源限额

状态：SDK 实现与工程验证通过，Molis 更新包及消费者验证继续。原缺陷：消费方 Molis 的共享图片推理接入 Node Host intake 后，真实 32 MiB 输入因装配根硬编码默认 8 MiB 而失败。`publishHostBytes` 未检查共享总量，异步 Host 发布与取消/另一批发布交错时可能越过限额或恢复已取消批次。

对齐 [本机吸入合同](../product/requirements/kernel/resource/intake.md) 与 [资源模块](../../packages/sdk/src/resource/README.md)。修复公开 Runtime → intake → ResourceStore → Host 的现有调用链；消费方继续选择材料、模型及展示。只改 composition/core/runtime、resource/core/intake/publish、资源合同及对应测试，不新增模块或执行器。

App 配置继续来自 config.resource.publish/intake，单份同时满足两者较小上限；批次还受共享当前总容量约束。原子发布、已取消批次不复活、越根拒绝、Host 持有字节属于不可关闭的硬边界。Host 可替换，限額由 App 决定，用户界面归 App。默认值和公开批次状态不变。

一批只允许一个 add/publish 在途，冲突调用明确失败；cancel 可以中断其后续推进并等在途操作收尾后清理。发布前及 Host 等待后复核整批共享容量，失败不得留下部分正式资源；资源发布本身也检查容量并保持重复标记幂等。不自动重试读取或发布。原有持久格式不迁移，源码回滚不会改历史引用。

验证真实 Node Host 的自定义大于 8 MiB 输入、小于默认的限额、两批发布交错与内存资源竞争、发布等待中取消和暂存销毁、原件保持。SDK build、typecheck 及 resource intake/publish/lineage/gc 和本地模型附件相关回归；重新打包后由 Molis 的真实共享推理/HTTP 验 32 MiB、图片顺序、取消和撤权。商业模型质量与 UI 验收不在此 SDK 修复中冒称完成。

初次完整类型检查暴露原有 compaction 测试夹具复制了旧 context 类型，现有用例已传 continueWhenCompactionFails/windowTokens。夹具改为引用 Runtime.startAgentRun 的实际 context 类型，行为与断言不变，并复验原 compaction 测试；不改生产整理逻辑。

验证：`pnpm build` 与根 `tsconfig.typecheck.json` 通过。资源/配置/持久恢复 8 文件 96 项通过，整理夹具、现役结构、app 模式和网络派出授权 5 文件 41 项通过，均无跳过。日志 `/tmp/platform-intake-sdk-build.log`、`/tmp/platform-intake-sdk-typecheck.log`、`/tmp/platform-intake-sdk-test.log`、`/tmp/platform-intake-sdk-regression.log`。仅本地源码改造与包，不发布 npm，不声称付费模型或终端用户验收。
