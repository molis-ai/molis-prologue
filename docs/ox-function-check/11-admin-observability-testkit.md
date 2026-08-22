# 11 Admin、Observability 与 TestKit 深查（第二轮）

> 第一轮只给了这三个面粗粒度状态；本轮查覆盖缺口与 TestKit 的角色错位。证据 `path:line`。

## 1. Admin registry：合同厚、覆盖薄

- **设计**：ADM-01～10 要求十四类 definition 资源统一 CRUD/CAS/owner/mock 合同；D-16 裁决"shape/CAS/list 为 P0，只对 enabled module 强制域 CRUD"。
- **实现**：全 src 只有 4 处 admin-registration.ts（model / tool / policy / function 的 contract-admin+function-admin）。对照十四类 definition 资源（character/memory/skill/tool/mcp-server/plugin/artifact/memory-policy/permission-profile/data-source/context-source/prompt-template…），**admin 注册覆盖率约 3～4/14**。character/memory 有真实 CRUD 服务但没有 admin-registration 接线——即"域 CRUD"与"Admin 面"目前是两套并行事实。
- kernel/admin/mutation-service.ts（2617 行）与 freeze-service.ts（2142 行）是真实的中层服务（变更校验、冻结投影），但同样只有上述四域在消费。
- **过严**：统一 shape 对 skill progressive disclosure、mcp transport attach 这类特有操作没有扩展位（contract 只给 CRUD/CAS/list 三件套），各域特色操作只能绕开 admin 自建端口——统一性正在制造第二套私有管理口的风险。
- **过宽**：mutation-service 的 owner 校验依赖注入的 TypedAdminService 正确传递 OwnerScope；抽样未见裸 revision 窗口。TestKit conformance 是主要防线（见 §3），但防线本身只覆盖已注册的四域。

## 2. Observability：域内最厚的实现、最薄的出口

第一轮已确认 canonical 事件路由/redaction/error catalog/memory audit sink 共约 3608 行真实逻辑。本轮补充：

- ITEM-24 README 中 **13 处 blocked**：diagnostics 公开出入口、health check（006/007）、Eval、公开 listErrors 均未动。
- O-01～O-08 需求中，audit/error/privacy 有代码；**card/completion evidence/diagnostics 面向消费者的形态为零**。
- secret-scan 规则硬编码 7 条 + redaction 整包拒绝（[02](./02-too-loose.md) L9）——观测面的"安全过滤"比它要观测的业务逻辑还容易误伤。
- 结构性问题：**observability 的 sink 只有 memory adapter 一种落点**（adapters/memory-audit-sink.ts），journal/exporter 缺位使 audit 数据不可导出、不可持久化到 Host——"审计"当前等于"进程内存里最近一条"。

## 3. TestKit：角色错位

- [testing/admin-conformance.ts](../../packages/sdk/src/testing/admin-conformance.ts)（3910 行）是全仓第二大文件：定义 TypedAdminService 合同、conformance 场景序、durable projection 断言——本质是"域 CRUD 的合规测试框架"。
- **角色错位（ox-check F-05，本轮精确定位）**：生产代码 `model/admin-registration.ts:49-59` 从 testing 包做值级导入（`ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS`、`deepFreezeData`）。testing 包因此进入生产依赖图，"测试资产"与"运行时资产"边界被打破；应把这两个常量/工具下沉 kernel。
- KIT-01～06 承诺（starter/preset/TestKit→Host swap 等）与现状差距：capability preset/truth 在 composition 层有真实实现（capability-presets.ts/capability-truth.ts），但 examples/clean-consumer 无法跑（vendor 缺失）、21 个 subpath 无成员——**Kit 故事对消费者当前完全不可体验**。
- mergeHostRequirements 在 capability-presets.ts:624-653 与 capability-truth.ts:473-502 **逐字节相同**（diff 实测 IDENTICAL，ox-check F-12 独立复核属实）——组合层内部已经出现复制漂移前兆。

## 4. 实现状态盘点

| 面 | 真实逻辑 | 仅骨架 | 缺失 |
|---|---|---|---|
| Admin kernel | mutation/freeze service | 四域注册 | 其余十类资源注册、admin public 出口 |
| Observability | 路由/redaction/catalog/sink | — | journal/OTel/health/Eval/public diagnostics |
| TestKit | admin-conformance 框架、preset/truth | clean-consumer 冒烟 | 可运行的 starter、TestKit 文档化承诺 |

## 5. 功能影响与拓展

- Admin 是 M8/M9 Gate（"Admin CRUD + 精确 ref + Mock parity 通过"）的必要件；当前 3/14 覆盖意味着 M6 里程碑实际距离比 roadmap 表格呈现的更远。
- 拓展优先级：(1) character/memory 补 admin-registration（服务已在，接线成本低、直接提高五域演示完整度）；(2) observability 增加 file/journal sink（复用 prologue-storage journal primitive）；(3) testing 下沉后把 admin-conformance 改为可选 peerDependency 形态，恢复生产包纯净性。
