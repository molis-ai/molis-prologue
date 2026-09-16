# 公开已有 Skill 取包器

2026-09-12，已验收并集成。消费者为 Flyleaf 的 Skill 产品切片。本项目标：消费 App 能从 @prologue/sdk 使用现有默认取包器，目录读取继续走 Host 窄口，不复制 SDK 的收集实现。

事实：skill/plugin/git.ts 已有 createGitSkillFetcher / SkillFetchPort，且只依赖 Kernel、Skill 类型和 Host 类型，不直接使用 OS。它没有从 skill/api 或包根导出；Flyleaf 首轮候选因此复制了目录收集逻辑。本项补公开入口，消费者随后删掉复制实现。

依据：modules/skill/install.md 的有界取包与扫描，skill/README.md 的职责及公开窄口。调用链为 App → @prologue/sdk → skill/api → 现有 plugin/git → 调用方提供的 SkillFetchPort → Host。原安装与扫描策略、来源限制、取消和副作用语义不变。

只改 packages/sdk/src/skill/api/index.ts 与 packages/sdk/src/index.ts，导出已有 createGitSkillFetcher 及 SkillFetchPort 类型；新增 packages/sdk/test/skill-fetcher-public.test.ts 通过包公开入口验证实际取包。Main 维护本合同、Skill README 和队列备注。不改 plugin/git 实现、Runtime、Host、Skill 快照、其他模块、依赖或 Git。

四层：Host 授权根、扫描、零脚本执行等边界不变；公开已有可替换读取/命令窄口；调用方选择目录源和上限；终端用户选择来源与安装。此次 Flyleaf 只消费 directory 分支，给 runCommand 的实现始终拒绝，未配置 Host 窄口不产生外部副作用。

验收：默认包入口可消费现有 factory/type；真实 Host 授权目录含 SKILL.md 与一份嵌套正文，经 factory 后相对路径/正文正确，调用 installSkill 能接同一包，目录分支命令派出为零。SDK 构建、受影响 Skill 安装/结构回归通过。Main 重建原 SDK，并在 Flyleaf 删除复制逻辑后复验安装和重启。没有 Native/模型证据时不声明 Flyleaf 内部完整。

验证命令：./node_modules/.bin/tsc -p packages/sdk/tsconfig.build.json；./node_modules/.bin/vitest run packages/sdk/test/skill-fetcher-public.test.ts packages/sdk/test/skill-install.live.test.ts packages/sdk/test/live-tree.test.ts。既有全量 typecheck 的 14 条测试诊断不在此项。

验收结果：两个公开 re-export 与一份真实 Host 测试经 Main scoped diff 审查后集成，原文件在集成前与基线一致。SDK 构建通过；公开入口、Skill 安装 live 和结构测试共 20 项通过。安装 live 使用独立临时 Git fixture，并将全局 Git 配置隔离到 /dev/null；不改用户仓库 Git。Main 另从重建后的 dist 包根导入 factory，经真实 Node Host 授权目录取出 SKILL.md 与嵌套正文，内容/路径及 installSkill 提交相符，安装默认关闭、命令派出为零。Flyleaf 删除复制实现与 Native/模型效果仍由产品合同后续验收，不作为此次 SDK 入口完成声明。
