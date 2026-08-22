# 09 跨域一致性审计（第二轮）

> 第一轮按域深查；本轮横向扫描全仓一致性。方法：grep 统计 + 抽样精读。证据 `path:line`。

## 1. 错误码体系

src 内唯一大写字面量约 **512 个**。使用频次 Top（`code: "X"` 形态）：

| 码 | 出现次数 | 出现文件数 | 评价 |
|---|---|---|---|
| `RECONCILIATION_REQUIRED` | 217 | **83 文件** | 全局共享恢复码——符合 architecture §5.2 单一 category 设计，但 83 处手工重复，无单一构造点 |
| `MODEL_INPUT_INVALID` | 111 | — | 同上 |
| `RUNTIME_OPTIONS_INVALID` | — | **196 文件** | 工厂参数校验码被近 200 个文件各自抛出 |
| `SKILL_INVALID_MANIFEST` | 70 | skill 域 | 单码折叠（见 [02](./02-too-loose.md) L13） |

**同码不同义：未发现严重案例**（抽查 RECONCILIATION_REQUIRED/PENDING_NOT_OPEN/RESOURCE_NOT_FOUND 的语义一致）。真正的问题是反面——**同义不同构**：`*_STALE_REVISION`（CHARACTER_STALE_REVISION、PENDING_STALE_REVISION、…）、`*_INPUT_INVALID`、`*_NOT_FOUND` 后缀家族在各域自行繁殖，无注册表约束前缀词表。512 个码没有任何一处集中声明（kernel/runtime-error.ts 只有 shape 与错误策略表），新增域的命名全靠模仿先例。

功能影响：消费者无法程序化枚举"某域可能返回哪些码"；文档（contract.md 的 Stable failure 列）与代码之间靠人工同步。

## 2. ExactRef kind 词表

`ExactRef<"...">` 泛型实参去重后共 **102 个 kind**。头部：session(221)、operation(175)、result-resource(168)、tool(107)、secure-content(103)、attempt(96)。命名基本遵循 lower-kebab-case（X-06 裁决），抽样未发现 underscore 混用。但存在**粒度不一致**：同为持久实体，character/memory/skill 用裸名（`character`/`memory`/`skill`），而 taskboard 用 `task-board-entry`、delivery receipt 用 `delivery-receipt`——entry/receipt 后缀的使用无规则可循。102 个 kind 也未见单一词表文件（architecture.md §5.1 只给示例）。

## 3. 信封校验风格方差

抽样对比 10 个 domain validator：

| 维度 | 方差情况 |
|---|---|
| FORBIDDEN 键表 | 各域自拼列表，核心项（persist/callback/execute/path/grant）大体一致但**逐字不同**；skill/source-entry.ts:30 把 `modelVisible` 列非法而其他切片不查（第一轮 E 已记）；register-pack-blob.ts:30-43 的 FORBIDDEN 含 `contentHash/fingerprint/hashes` 三近似键，说明列表靠手抄累积 |
| 字符串上限 | identity UTF-8 ≤256B 高度一致（ID_PATTERN `/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/` 在多数文件重复定义而非共享导入，如 register-pack-blob.ts:44 与 memory/content.ts 各有一份） |
| revision 上界 | 2147483647 一致；`!Object.is(value,-0)` 检查普遍存在——这是全仓执行最彻底的一致性 |
| 错误折叠粒度 | 方差最大：memory/skill 多数单码折叠；agent/taskboard 有多码区分；session 最细 |

**模式结论：校验代码是"高保真复制粘贴文化"**——每个 WO 切片把上一份的骨架抄过来改字段。这保证了局部正确与风格统一，代价是：(a) 一个共性 bug（如 ID_PATTERN 需求变化）要改数百处；(b) 共享工具函数（readClosedOwn/readExactRef）在多域各有私有变体，行为细节（如 descriptor enumerable 要求）可能漂移。

## 4. 时间处理方差（补充第一轮 N4）

- `isCanonicalUtc` 全仓只有 **2 个文件**使用（agent/domain/start-input.ts 等）——即只有 agent StartInput 校验了时间格式。
- 其余所有 createdAt/expiresAt/deadlineAt 均为 opaque identity string（≤256B UTF-8，不解析）。
- ClockPort 数值型 wallTimeMs/monotonicMs 只存在于 application/kernel 层内部，**从未进入任何 wire/domain 快照**。
- 结论维持并强化：wire 层时间字段实际处于"无格式契约"状态；跨域快照时间不可比较、不可排序（字典序≠时序）、过期判定无处落地。

## 5. 文档-代码漂移（新发现的漂移点）

| # | 漂移 | 证据 |
|---|---|---|
| D1 | check-docs 门禁 522 失败（详见 [07](./07-governance-and-release-chain.md) §2）——文档治理门整体停摆 | scripts/check-docs.mjs 实测输出 |
| D2 | ITEM-05 README 两条链接路径算错一层 `../`（目标存在但相对路径错） | docs/items/ITEM-05-contract-product-function/README.md |
| D3 | roadmap 宣称"check-docs 验证 …303 requirement counts"，而该门当前不可能通过——宣称的保护与实际状态矛盾 | roadmap.md §1 表 + 实测 |
| D4 | architecture.md §5.2 承诺 `causeRef?: string` 安全诊断 ref；机制存在但全仓 599 个 `createRuntimeHostError(` 调用中仅 3 处传入 context——0.5% 使用率 | kernel/runtime-error.ts:244-258（签名支持）+ 全量 grep 计数 |
| D5 | BEH-ITEM-17-019 要求 wait 支持 per-target afterCursor 与 timeoutMs=0，而已验收的 domain validator 把两者列入 FORBIDDEN——**同一 Item 内 behavior 与已验收代码直接冲突** | subagent/domain/wait-targets.ts:13-27 vs ITEM-17 behavior.md |
| D6 | specs/ 目录仍存三个 spec.md（AGENTS 明言已被 WO 取代）；specs/architecture-layer-corrections 所述"9 findings"现状为 ARCHITECTURE_VALID——已完成未归档，构成潜在第二事实源 | specs/*/spec.md + 本轮实测 |

其中 **D5 是本轮最锐利的发现**：不是文档落后于代码，而是**已验收代码与同 Item 未实现的 behavior 目标相反方向冻结**——等 17-019 开工时必须先推翻自己已 accepted 的 validator。

## 6. 结构方差

- application 命名三种范式并存：`persist-*`（五域 CRUD）、`*-service`（session/policy）、`run-*`/`prepare-*`（function 微步）。命名本身尚可分辨，但 ports 目录分布失衡：44 个 ports 文件集中在 session(2 大文件)/policy/tool/model，**skill/mcp/plugin/artifact/subagent/delivery/ui-control 七域零 ports**——这些域因此无法接线 store/host（与 [01](./01-implementation-status.md) 分域矩阵的 ○ 状态互为因果）。
- admin-registration.ts 只存在于 model/tool/policy/function(function-admin/contract-admin) 四处，对照 ADM-01～10 的十四类 definition 资源，admin 覆盖率约 3/14（详见 [11](./11-admin-observability-testkit.md)）。

## 7. 一致性总评

工程纪律的真实水平：**微一致性极强（revision/-0/UTF-8 上限/kebab-case），宏一致性缺失（错误码无注册表、kind 无词表、校验器无共享库、ports 分布断层）**。这正是"每 WO 独立 fresh context + 复制粘贴骨架"开发模式的必然产物：单切片视角内一切完美，跨切片的公共抽象没人负责。修复杠杆点：建一个共享 `domain-kit`（validator 骨架 + ID_PATTERN + readClosedOwn 家族 + 错误码注册表），不必重写存量，只要求新切片引用——成本一次性，收益随切片数量线性放大。
