# plugin

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/plugin/`](../../../../docs/product/requirements/modules/plugin.md)
> 进入队列：第 20 段

## 唯一职责

App 扩展包的安装合同：清单与安装。注意这不是模块目录里那个 `plugin/` 落点。

## 不拥有

不拥有被装的能力本身。插件不能移除系统工具闭集，也不能关掉硬边界。

## 可配与可换

**开工前按 [AGENTS.md §3.7.4](../../../../AGENTS.md) 四问回答，答案写在这一节。** 答不上来就是还没想清楚。

1. 有没有一段执行逻辑，第二家 App 或另一个场景几乎一定要换掉？→ 属于哪个槽。
2. 哪些阈值、清单、档位是当前场景的习惯而不是语义本身？→ 进 `config.<模块>`。
3. 哪几样绝对不能配掉？→ 点名。
4. 人在界面上能改的是哪几样？→ 归消费 App 的 UI。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**未开工。目录只占名字，不是开工理由。** 由执行队列 第 20 段 带进来；在那之前这里只有本文件，不建 `core/`、`api/`、`plugin/`，也不放代码。

## 旧实现做过什么（行为参考）

下面是 `plugin` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **清单身份**是 id + version。技能、MCP、钩子、动态工具、权限请求不能写进这份身份合同，要另层再叠。
- **安装意图**对着当前策略版本，带过期时间。内容哈希、依赖哈希、权限 diff 不在这层。
- **生命周期。** installed-disabled → enabled / disabled → uninstalled，或 reconciliation-required。
- **这个插件要的秘密。** secret-kind 只有 environment 或 credential-file；status configured / missing / denied / unavailable。**没有「把密钥值写进清单」的字段。**

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。
