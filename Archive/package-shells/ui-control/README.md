# ui-control

让 Agent 看一眼界面、点一下、打几个字。不是产品自己的 UI 框架，是受控的「观察 + 动作」合同。

旧代码实际在做这些事：

- **观察。** observation-kind：dom、accessibility-tree、screenshot、window-metadata。observe 留下 observation-receipt，不是把整棵 DOM 当聊天记录存。
- **动作。** pointer、key、text、navigate、wait。先 prepare 成 action-intent（带过期），再 commit。回执记下对哪一个 view、产生了什么 effect。指针有按键（pointer-button），文本走资源引用，不把长文散在意图里。
- **不管渲染。** 没有按钮组件、没有布局。FlyLeaf 的窗口怎么画，不归这包。

动作仍然是副作用，要过政策/审批，不能因为是「点一下」就跳过授权。

## 现役怎么拆

- `core/`：观察种类、动作意图和回执规则。
- `api/`：观察界面、准备/提交动作的入口。
- `plugin/`：具体怎么抓 DOM/截图由 Host 或驱动提供；意图形状不变。

现役尚未实现。不从 Archive 迁回源码。
