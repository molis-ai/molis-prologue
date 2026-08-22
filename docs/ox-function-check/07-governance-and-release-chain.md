# 07 治理与发布链深查（第二轮）

> 第二轮补充第一轮未覆盖的 ITEM-01 治理层与 scripts/ 门禁体系。视角：这些门**实际保护了什么、付出了什么、哪里已经失效**。证据 `path:line`。

## 1. 门禁体系盘点

scripts/ 下 11 个治理脚本共约 **11,700 行**，构成发布链：

| 脚本 | 行数 | 保护对象 | 锚定方式 |
|---|---|---|---|
| verify-toolchain-bootstrap.mjs | 1002 | 构建输入（lockfile/manifest/tsconfig 等 7 文件 + git HEAD + Node 版本） | **字节级 SHA256 冻结** + 语义结构校验 |
| check-architecture.mjs | 1092 | import 依赖方向（domain/application/ports 分层） | 规则校验（当前 `ARCHITECTURE_VALID`） |
| check-docs.mjs | 318 | 文档结构：目录白名单、必需章节、链接、**WO 文件名语法**、退役词 | 语法/结构校验（**当前 522 处失败**） |
| check-api-compat.mjs | 414 | API surface schema-2 兼容 | declaration graph digest |
| generate-api-report.mjs | 2029 | API surface 清单生成 | 结构生成 |
| generate-entrypoints.mjs | 1839 | 21 个 subpath 入口生成 | 结构生成 |
| check-package-integrity.mjs | 1484 | 打包产物封闭性（无网络/无提取/路径边界） | 结构 + mutant 断言 |
| build-sdk-rc.mjs | 2116 | RC 构建编排（绑定上述各 owner 输出） | 流程编排 |
| release-staging.mjs | 1080 | RC staging 检查与版本 fencing | digest + 状态机 |
| test-clean-consumer.mjs | 1206 | 干净消费者冒烟 | 流程 |
| check-write-owners.mjs | 261 | 跨 Item 写入 owner 边界 | 规则校验 |

**核心观察：为公开面只有 2 个常量的包（见 [01](./01-implementation-status.md)），治理与发布机器投入约 1.2 万行代码 + 37 个失败测试的维护负担。** 投入产出比是治理层最大的功能问题。

## 2. 新发现：check-docs 在 HEAD 上 522 处失败，门禁与实践已脱节

实测 `node scripts/check-docs.mjs --verify-only` 返回 **522 条 DOCS_INVALID**，分四族：

| 族 | 数量 | 本质 |
|---|---|---|
| WO 文件名语法违规 | **335** | [check-docs.mjs:86](../../scripts/check-docs.mjs#L86) 只允许 `/^WO-ITEM-\d{2}-\d{3}(?:-[A-Z])?$/`（单字母后缀），而后期的微切片实践使用了长词后缀（`WO-ITEM-05-008-DOCK`、`WO-ITEM-16-001-SNAP`、`WO-ITEM-31-001-VIEW`…）。重灾区：ITEM-05 252 份、ITEM-20 72 份、ITEM-17 64 份 |
| 结构/章节/状态缺失 | 185 | 「缺少章节：## 2. 必要背景」「标记 ready 但没有精确 Contract」等——WO 模板要求与实际写作风格漂移 |
| 顶层目录白名单 | 1 | `docs/` 白名单只允许 `README/items/product/wyj-verify`；`ox-check`、`ox-function-check` 均不在列。每新增一个顶层文档目录都要手工改门禁（wyj-verify 当时也是这么加进去的）——**本报告目录自身也触发了这条**，如实记录 |
| 坏链接/退役引用 | 3 | ITEM-05 README 两条链接多写一层 `../`（目标文件实际存在，路径算错）；WO-ITEM-30-001-A.md:49 引用已退役的 `artifacts/` 流程 |

含义：**文档门禁已经事实上停摆**——没有人能在 522 个失败下把门当回事；同时它仍在 roadmap（§1 文档所有权表）被宣称为"验证 36 Items、303 requirement counts"的活门。治理层的公信力问题与测试层（37 连败，见 [03](./03-too-strict.md) P3）同构：**冻结式门禁遇到活仓库，必然走向"常态红灯→集体忽略"。**

## 3. 过严（治理层特有）

1. **字节级 digest 锚定活文件**（bootstrap 锁 pnpm-lock.yaml、七文件 raw bytes）：lockfile 是高频演化文件，锚它等于锚一条移动的河。发布物（tarball/digest）锚字节是对的；活仓库状态应锚语义（结构/schema/依赖语义等价）。
2. **WO 文件名语法与命名实践冲突**（见上）：门禁语法从未随微切片命名演进更新，说明**门禁本身没有随仓库演化的维护机制**。
3. **顶层目录白名单刚性**：新增文档目录 = 改门禁代码。治理工具应按"声明式配置"而非"代码白名单"演进。
4. **机器速度敏感死线**（ox-check F-21 已登记，本轮确认存在）：RC2-01/CASE-003 内部 15s 死线在本机串行仍超时；policy-receipt oracle 单跑 1.79s 贴近 5s 默认超时线（本轮单测复现：单跑通过、全量并发失败）。

## 4. 过宽（治理层特有）

1. **治理门没有统一入口与聚合报告**：11 个脚本各自为政，没有一条 `verify-all` 命令输出单一汇总——失败被分散感知，加剧"红灯疲劳"。
2. **check-architecture 规则窄于 architecture.md**（ox-check F-07，本轮确认其结论可信）：application→他域 public facade 值级依赖 7 处通过检查但文档未记载豁免。
3. **治理测试大量"读源码文本做断言"**：如 test/item-29/p0/envelope-ttl.test.ts 直接字符串匹配 forbidden 键。这类元测试保护的是**文本形状**而非行为，重构注释即红、真实断裂不报。

## 5. ITEM-01 的 16 份 WO 里混着什么

26 个文件中，纯治理（bootstrap/entrypoint/api-report/package-integrity/RC 链）约占 2/3；**承载真实功能的**：WO-011（strategy registry 与 capability truth）、WO-014（Core/Full profile gate）、WO-015 系列（九槽 strategy registry：standard preset 冻结 9 条 `unavailable` descriptor——[WO-ITEM-01-015.md:18](../../docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-015.md#L18)）。九槽表把 architecture §6.1 的 9 个 strategy slot 全部冻成 unavailable 占位——**这是"组合能力"在文档层已设计、在运行层为零的直接体现**。

## 6. 拓展建议

1. **门禁分层重构**：发布物字节锚（保留）／活仓库语义锚（改造）／风格检查（降级为 warning 或移入 CI 可选档）。目标：主干常绿，发布时才全量字节校验。
2. **单一 verify 入口**：`scripts/verify-all.mjs` 聚合 11 门 + 失败分类汇总（哪个门、哪族、是否阻塞发布），消灭红灯疲劳。
3. **治理代码预算**：1.2 万行治理代码 vs 2 常量公开面——建议冻结治理新功能，把同等工时投入 execute/loop 纵切；治理链在 API 面扩张前已超前建设完毕。
4. **文档门修复顺序**：先修 335 文件名（改 regex 接受 `[A-Z]+` 词后缀即可，一行）→ 再修 185 结构项（或放宽为 warning）→ 白名单改配置化。
