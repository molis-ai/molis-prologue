# scenario-pack

一套可分发的情景包：带着人设、技能、记忆策略一起来。旧代码还只是清单上的三个开关，不是完整安装器。

旧代码实际在做这些事：

- **包从哪来。** source-kind：local、fixed-git、catalog-draft、app-embedded。路径和签名不写进这层。
- **记忆能写到哪。** memory-scope：session / character / app / owner。
- **能不能写记忆。** memory-write-policy：deny、explicit-only、policy-governed。没有「默认自动记」这一档。

## 现役怎么拆

- `core/`：来源种类、记忆作用域和写入策略。
- `api/`：安装、启用情景包时要遵守的入口形状。
- `plugin/`：从 git/目录/内嵌读取包内容；写入记忆仍走 memory 包的规则。

现役尚未实现。不从 Archive 迁回源码。
