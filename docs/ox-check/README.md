# ox-check 持续复验记录

状态：进行中

本目录是对 Prologue 已实现代码的持续复验（re-verification）记录，与 `docs/wyj-verify/` 的人工逐份 WO 对齐不同：ox-check 按**运行时调用链路**组织，不按 WO / ITEM 顺序。每份报告回答同一组问题：

1. **BUG**：代码实现有没有缺陷（并发、边界、错误路径、恢复）？
2. **行为符合预期**：实际行为是否与 Item `contract.md` / `behavior.md` 一致？
3. **链路单向**：调用链是否保持 `App adapter → public facade → application → domain → Port → Host/adapter` 单向，有无反向依赖或越层调用？
4. **边界完整**：模块职责是否闭合，有没有泄漏（裸 SQL、裸路径、raw frame、`Record<string, unknown>`、跨层直接 I/O）？
5. **逻辑不符点**：任何读起来「与文档说法不一致」的实现细节。

## 方法

- 以 `docs/product/architecture.md` 与各 Item `contract.md` / `behavior.md` 为预期基准。
- 每条链路从入口（facade 或 composition root）沿真实函数调用向下读到 Port/Adapter 边界，再沿 receipt/event 返回路径读回。
- 静态阅读 + 定向测试运行交叉验证；发现的问题标注证据文件与行号。
- 问题分级：
  - **Blocker**：破坏安全语义、数据正确性或主链路无法走通；
  - **P1**：行为与 Contract 不一致、明确的 BUG 或边界漏洞；
  - **P2**：边界不干净、单向性弱化、可维护性风险；
  - **P3**：观察项 / 文档漂移。

## 报告索引

| 报告 | 链路 | 状态 |
|---|---|---|
| [00-scope-and-baseline.md](./00-scope-and-baseline.md) | 复验范围、基线验证结果 | 初版完成（2026-08-22） |
| [01-composition-bootstrap.md](./01-composition-bootstrap.md) | A：createRuntime 组合根装配链路 | 初版完成 |
| [02-session-lifecycle.md](./02-session-lifecycle.md) | B：Session 生命周期链路 | 初版完成 |
| [03-effect-chain.md](./03-effect-chain.md) | C：prepare→policy→execute→receipt 副作用链路 | 初版完成 |
| [04-model-network.md](./04-model-network.md) | D：Model network / agent loop 链路 | 初版完成 |
| [05-storage-recovery.md](./05-storage-recovery.md) | E：Storage / persistence / recovery 链路 | 初版完成 |
| [06-host-boundary.md](./06-host-boundary.md) | F：Host(Tauri/Rust) JS↔Rust contract 边界 | 初版完成 |
| [07-current-increment-and-patch-write.md](./07-current-increment-and-patch-write.md) | G：8324cd10→9919fef4 增量集成度与 patch 写入链 | 复验完成（2026-08-23） |
| [findings.md](./findings.md) | 全部问题汇总清单（按严重度，24 项） | 持续更新 |
| [disposition-5752949f.md](./disposition-5752949f.md) | 24 项旧发现相对最新 HEAD 的逐项裁定与修复队列 | 完成（2026-08-24） |

## 规则

- 本目录只是复验记录，不是第二事实源：WO 状态、Contract 行为的权威仍在 `docs/items/` 与代码。
- 发现 Blocker/P1 后先在 `findings.md` 登记，修复由正常 WO 流程承接；ox-check 不直接改产品代码。
