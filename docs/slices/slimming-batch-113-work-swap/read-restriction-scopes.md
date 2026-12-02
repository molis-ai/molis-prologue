# 读限制按空间圈（113 换包前补的一刀，用户 2026-12-02 定）

App 的类别开关与使用方许可是分空间的：个人一份，每个项目一份。Run 开场召回一次扫个人和项目两个 scope，授权口对这一次操作只被问一次，只回一份读限制；原来的限制只能按分类和来源圈条目，圈不出「哪个空间」，跨空间那一次没法两边各按各的。这一刀给读限制加 `scopes` 一维。见 [记忆写入与召回](../../product/requirements/modules/memory/write-recall.md)「App 权限口只有一个」一条与 [memory README](../../../packages/sdk/src/memory/README.md)。

## A. 必须改

无。`MemoryReadRestriction.scopes?: readonly { scope: MemoryScope; owner: string }[]` 新增、可选。

## B. 行为变了

1. 不带 `scopes` 的限制，一切照旧：作用于这次操作涉及的全部空间。
2. 带了的只圈这些空间里的条目：`scope` 与 `owner` 都对上才算，再和这条限制列出的其它维度一起要全部命中。
3. 一次跨个人与项目的读（Run 开场召回、跨两边的 `recall` / 点名读）里，App 在同一份回答里给两边各写各的限制，两边各按各的：
   - 个人关掉的类别，个人那边不读；
   - 项目没关，项目那边照读。
4. 点名读、Run 复核已带入记忆时退下、写与删除不受限制，这些规则都不变。限制仍只收窄，给不出 SDK 矩阵没给的读法。

## C. 新增

- `scopes`，见 A。
- 形状坏时按拒绝处理：这次读操作报 `MEMORY_SCOPE_DENIED`，不再问第二次。坏的情况有：
  - 不是数组；
  - 元素不是对象；
  - `scope` 不是 `user` / `app` / `character` / `session` / `project` 之一；
  - `owner` 缺失或为空白。
  - 写错的空间会让限制悄悄失效，所以算坏，不当没写。

## D. 注意事项

- **Work 侧（A 线）**：
  - 把旧口逐条判的分空间开关翻成限制时，每个空间的那几条各带上自己的 `scopes: [{ scope, owner }]`，一起放进同一份回答，不用再取两边并集。
  - 单一空间的读带不带 `scopes` 结果一样。
- 旧 SDK 收到 `scopes` 会当未知键丢掉，限制改为作用于全部空间，只会更严，不会放宽。
