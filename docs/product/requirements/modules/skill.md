# Skill

> 集合：通用模块
> 模板：模块 / 引擎父分册

## 文档身份

- 拥有：只留最新版的能力说明（唯一 `id`、保存即生效）及其发现与调用。状态机在下面各逻辑说明里。
- 不拥有：Plugin 打包格式、子 Agent 编排本身、Character 绑定的写权。
- 依赖：Tool、Agent 或编排、副作用链。
- 被谁组合：Agent、有界工作流、场景包、Character。

## 这是什么

Skill 可以很窄，只当有限工作流里的一步；也可以是完整包。激活时可以收紧工具集。

## 逻辑说明

- [Skill 定义](./skill/definition.md)
- [Skill 发现](./skill/discovery.md)
- [Skill 调用](./skill/invoke.md)
- [有限配方](./skill/recipe.md)：钉死步骤，没有开放循环
- [安装与来源](./skill/install.md)：任意 git 引用、只守注入与 hook、扫描只给建议、不半启用

## 不拥有

Plugin、场景包、子 Agent 权限岛的通用规则。

## 依赖哪些其他模块

Tool、编排、Agent、Context 忽略规则、Plugin、Host。

## 同名但不是本模块的概念

调用 Skill 的系统工具入口在 Tool；包语义在这里。
