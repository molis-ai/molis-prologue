# plugin

这里的 plugin 指 **App 安装的扩展包**（技能、MCP、钩子那一类），不是每个 SDK 模块目录里那个空的 `plugin/` 文件夹。旧代码还只是安装合同，不是插件市场。

旧代码实际在做这些事：

- **清单身份。** manifest-identity 是 id + version。技能、MCP、钩子、动态工具、权限请求都还不能写进这份身份合同，要另层再叠。
- **安装意图。** install-intent 对着当前策略版本，带过期时间。内容哈希、依赖哈希、权限 diff 不在这层。
- **生命周期。** lifecycle-state：installed-disabled → enabled / disabled → uninstalled，或 reconciliation-required。
- **这个插件要的秘密。** secret-kind 只有 environment 或 credential-file。secret-setup-status：configured / missing / denied / unavailable。没有「把密钥值写进清单」的字段。

## 现役怎么拆

- `core/`：清单身份、安装意图、生命周期和密钥需求规则。
- `api/`：安装、启用、卸载插件的入口。
- `plugin/`：具体扩展怎么挂到 Runtime；密钥仍走 Host，不进清单。

现役尚未实现。不从 Archive 迁回源码。
