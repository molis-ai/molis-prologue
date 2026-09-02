# context-source

「上下文从哪来、索引能走多深」的闭集合同，不是爬虫，也不在这里真正读盘或抓网页。路径、URL、locator 不允许出现在这份合同里。

旧代码实际在做这些事：

- **来源种类。** provider-kind 只有四种：local-file、local-folder、public-web、connector。不是任意插件名。
- **索引清单状态。** index-manifest-state：staging / ready / quarantined。坏了的清单进隔离，不假装能搜。
- **有硬上限。** max-depth（0–64）、max-files（最多 10000）、search-limit（1–200）、redirect-limit（0–10）。超了直接拒绝，不在运行时再发明一套配额。

真正去扫文件夹、跟跳转、建检索块，是 Host / 别的包装的 driver 的事。这包只把边界钉死。

## 现役怎么拆

- `core/`：来源种类、索引清单状态和这些上限。
- `api/`：登记来源、查询索引时要遵守的入口形状。
- `plugin/`：不同 provider-kind 的收取方式；不另建一套权限，也不能把路径写进合同。

现役尚未实现。不从 Archive 迁回源码。
