# 四、公开 API 合同、干净消费、真实 Host 证据与测试断言侵蚀排查

本分册核查 `@prologue/sdk` 公开合同稳定性、干净离线包消费、真实 Host 完成证据下限，以及**多轮迭代下的测试断言侵蚀排查**与反假测治理。

---

## 1. 公开 API 合同与干净离线包消费核查

1. **5 个公开子路径与唯一快照**：
   - 核对 [`packages/sdk/package.json`](../../../packages/sdk/package.json) `exports`（`.`、`./experimental`、`./node`、`./tauri`、`./testing`）与 [`packages/sdk/test/public-api.snapshot.txt`](../../../packages/sdk/test/public-api.snapshot.txt)（由 [`scripts/public-api.mjs`](../../../scripts/public-api.mjs) 生成）。
   - 审查 `public-api.snapshot.txt` 变更时逐条确认：是否存在无意破坏性改名/收紧必填字段/泄露内部类型？是否把标注 `@internal` 的基础设施成员（`random` / `assembled` / `defaults`）暴露成稳定合同？试验性积木是否正确落在 `./experimental`？
2. **宿主隔离与干净安装消费**：
   - 核实 `index.ts`、`experimental.ts` 仅从 `./<module>/api/index.js` 转出；`index.ts`、`experimental.ts` 与 `tauri.ts` 传递依赖闭包**零 `node:*` 内置模块**；
   - 核实 [`scripts/clean-consumer.mjs`](../../../scripts/clean-consumer.mjs) 全部约束：根与 SDK `package.json` 零 `file:`/`link:`/`portal:` 依赖、SDK 零运行时 `dependencies`、`sideEffects: false`、`@tauri-apps/api` 仅为 `optional` peer、`prune-sdk-output.mjs` 清净陈旧产物、`pnpm pack` + 离线安装不拉入 `@tauri-apps/api`、内部路径被 `exports` 封口、公开消费冒烟与 OS 沙箱行为一致；
   - 核实 CI `paths-filter` 与 OS 矩阵覆盖全部跨语言编译期嵌入资产（如策略 JSON、C seccomp 源码、`include_str!`）与分平台沙箱作业，且门禁脚本（`scripts/*.mjs`）正确处理未暂存删除、跨平台路径分隔符、AST 导入解析与文档 `#anchor` 锚点校验。

---

## 2. 真实 Host 证据下限与诚实分级

按 [`GOAL.md` §3](../../../GOAL.md#3-完成证据的下限) 与 [`DEVELOPMENT.md` §3](../../../docs/development/DEVELOPMENT.md#3-分层验证体系与命令速查) 严格区分证据等级：

| 证据类型 | 能证明什么 | 绝对不能证明什么 |
| --- | --- | --- |
| **`MemoryHost` 单测** | 状态机流转、策略求值、拒绝逻辑、确定性编排 | **不能证明**凭据隔离、路径笼、OS 沙箱、SSRF、多进程存储 CAS 或跨重启恢复 |
| **本地真实 `NodeHost`（`packages/sdk/test/*.live.test.ts`）与 `crates/prologue-host-tauri/tests/*.rs`** | 真实磁盘、真实进程、真实回环 HTTP、真实 SQLite WAL/CAS、真实 Seatbelt/`bwrap` 隔离、真实 Rust 钥匙串/IPC 命令层 | 不能证明商业外部 Provider 在线协议兼容性或真实 Tauri WebView 图形窗口握手 |
| **`evals/live-provider` & `evals/os-smoke`** | 真实商业 Provider 在线流式/工具调用、真实 Chrome/macOS 桌面 GUI 与 RAM 盘行为 | 缺 Key 或环境被 `skipIf` 跳过时等于**未跑**，绝不得计作通过 |

- **严打虚标完成**：若改动触及凭据、文件、命令、OS 隔离、网络或恢复，却只补了 `MemoryHost` 单测或源码正则检查而无真实 `NodeHost` / Rust `TauriHost` 行为验证，直接按证据不足检出（P1）。

---

## 3. 测试有效性审查（反假测、反脆测）

1. **禁止源码正则冒充产品行为测试**：AST / 源码静态守卫只用于依赖方向、公开面、副作用调用点白名单、TS↔Rust 契约对账与增量类型安全债；任何产品/安全行为（如审批、脱敏、撤权、压缩、恢复）必须经公开入口实跑并断言真实输入/输出/状态/事件/副作用/回执。
2. **拒绝断言强度**：每条安全或权限拒绝测试必须断言精确错误码/状态且验证零外部副作用（盘上不变、出网为零、进程为零、密文/钥匙串未变）；严禁只测「不抛错」「字段存在」「mock 被调用」或与实现共享同一错误默认值。
3. **真交错与确定性**：并发、取消、撤权与恢复用例须制造真实异步交错并断言最终持久化状态；严禁硬编码长 `sleep` 与慢 CI 赛跑、严禁依赖会过期的写死日历日期；改动静态门禁脚本时核对 `scripts/quality-gates.test.mjs` 对变异敏感且不误杀合法写法。

4. **逐次请求对账**。从各公开入口驱动同一失败场景，以接收端实际请求为准核对次数上限，排除上下层重试相乘。验证 App 在每次发送前能识别并拒绝目标。逐笔关联请求标识、目标、服务方报告、用量和终态。未派出不计费，取消与回放不增加发送，旧记录仍可读。

---

## 多轮迭代下的测试断言侵蚀排查

审 PR、瘦身重构或多轮提交窗时，测试目录的删改与生产代码同等重要——隐性回归常伴随断言被悄悄削弱而逃过 CI：

- **差异取证动作**：
  ```sh
  git diff --stat <base>..HEAD -- packages/sdk/test/ crates/*/tests/ evals/ scripts/quality-gates.test.mjs
  git diff <base>..HEAD -- packages/sdk/test/ crates/*/tests/
  ```
  重点审查被删测试文件/用例、新增跳过标记，以及全部被删或被改写的断言行（`expect(`、`assert.`、`assert_eq!`、`assert!`、`#[ignore]`）。
- **四类高危红旗**：
  1. **无对应已批准合同/裁定变化**却删除测试文件或用例、新增 `.skip` / `skipIf` / `.todo` / `#[ignore]`；
  2. **放宽既有断言为弱检查**（例如删去精确 `PrologueErrorCode`/`HostError` 码断言改为任意 reject、去掉磁盘/网络零副作用断言、用过宽正则或「非空即可」替代精确状态断言）；
  3. **重构打碎既有预期后迁就坏行为**（不追查产品回归而把测试改成接受空态、丢失字段、跳过审批或降级裸跑）；
  4. **用隔离 Mock、`MemoryHost` 或纯静态检查替代原本覆盖真实 Host / 跨层接缝的 `*.live.test.ts` 或 Rust 集成测试**，导致接缝破口不再触发失败。
- **闭环判据**：每一处被删除或放宽的断言必须二选一闭环——① 指向明确的已批准合同/裁定变化，或 ② 由同样强或更强的真实行为断言替代（且能证明回归复发时该断言必败）。无法闭环者按 **P1** 检出；凡削弱 [`SECURITY-INVARIANTS.md`](../../../docs/development/SECURITY-INVARIANTS.md) `HF1..HF5` 安全拒绝或防丢数据断言的，直接按 **P0** 死卡！
