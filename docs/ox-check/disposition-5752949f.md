# ox-check 当前处置表

复验日期：2026-08-24
复验基线：`5752949f3d8d68e9383712822439cb511d59e9b5`
处置完成 HEAD：`2a8d2bb3`

本表只裁定旧审计结论在当前 HEAD 上是否仍成立，不替代 Item Contract、WO 或 roadmap。状态含义：

- `待修复`：当前可达缺陷或当前门禁错误，需由正常 WO 修复；
- `合理但阻塞`：判断有道理，但对应能力尚未到可执行切片，保留在 owner Item；
- `设计债/later`：不是当前行为错误，作为后续收敛项保留；
- `已修复/已失效`：旧报告的事实前提在当前 HEAD 已变化；
- `不成立`：与当前明确 Contract 或架构规则冲突，不进入修复队列。

## 当前基线

- `node scripts/check-architecture.mjs --verify-only`：通过，输出 `ARCHITECTURE_VALID`。
- `node scripts/check-docs.mjs --verify-only`：通过，输出 `DOCS_VALID items=36 workOrders=1310 ready=987 incomplete=323`；文档门根因修复 checkpoint `180d1dd7`。
- `node scripts/verify-toolchain-bootstrap.mjs --verify-only`：已由 `WO-ITEM-01-018` 修复，当前输出 `BUILD_INPUT_VALID`；v6 固定当前 lock SHA-256 `96d437a13f3705e789e5260ffe6e2bfc2ea619806bcda4d8f46bc8d92fead67b`，checkpoint `6660a2d1`。
- 全量 Vitest：`902/902` files、`10565/10565` tests 通过，Type Errors 0，总时长 `342.91s`。
- `cargo test --workspace`（在 `crates/`）：通过；现有 macOS Keychain 环境测试仍按既有条件 ignore。

## 逐项裁定

| ID | 当前裁定 | 当前事实与处置 |
|---|---|---|
| F-01 | 已修复 | 原 31 个 Vitest suite / 38 个测试失败已按真实 owner 分别关闭：外国 WO 状态 oracle、Session type facade、ITEM-02 Host topology、Rust ITEM-10/12 topology、package-integrity scanner/LIFE、reproducible-build 与 Operation 容量热路径均已修复；全量最终为 `902/902` files、`10565/10565` tests，Rust workspace也通过。主要 checkpoints：`83dcb305`、`b11462d1`、`29d7a90e`、`3a42dff2`、`d2af0b58`、`38ed4cad`、`4da18d6e`、`2a8d2bb3`。 |
| F-02 | 已修复当前故障，保留later | 已观察到的负载敏感失败分别用 test-owned scanner root、单编译阶段局部门、portable SHA-256 热路径复用、RC2-05串行+10s局部门闭合；没有修改全局 timeout，也没有删负载或安全断言。最终单 worker全量门全绿。任意高并发机器矩阵的预算仍可作为后续性能基线工作，但不再是当前失败。checkpoints `29d7a90e`、`38ed4cad`、`4da18d6e`、`2a8d2bb3`。 |
| F-03 | 合理但阻塞 | Tauri `SecureContentHostPort` 仍 fail-closed；这是已接受的阶段边界，真实 Host 两阶段命令由后续 WO 承接，当前不应伪造实现。 |
| F-04 | 合理但阻塞 | Rust 可产生而 TS 闭集未声明的 resource 错误仍存在，但当前没有注册 handler 可达。接通 resource authority 前必须统一错误合同。 |
| F-05 | 已修复 | `WO-ITEM-03-023` 保持 ITEM-06 为 Admin conformance 唯一 owner，并将 canonical runtime seam委托到中立 kernel；ITEM-03 production consumer不再value-import testing。AST/module-resolution gate覆盖五类direct/transitive runtime edge，focused 54/54 + 23/23、strict、architecture与fresh review通过；checkpoint `012e042d`。 |
| F-06 | 设计债/later | type-only 分层倒置仍存在；没有运行时环，也未破坏当前门禁。应按 owner 收敛，不能为审计一次性跨域重构。 |
| F-07 | 不成立 | 当前 `architecture.md` 已明确允许 application 调用其他域公开的 internal use-case，`check-architecture` 也检查该规则；旧报告的“未记载豁免”前提已失效。 |
| F-08 | 设计债/later | 错误策略表仍有多份实现，当前由一致性测试兜底。它是漂移风险，不是已观察到的错误行为。 |
| F-09 | 设计债/later | 两处 `.expect()` 仍是可去除的 unwind 点，但紧邻 push 后取值，现有控制流不可失败；不升级为产品 bug。 |
| F-10 | 不成立（仓库责任） | App 的 Tauri ACL 本就由消费方 App 拥有；SDK/Host 已提供 default 闭集和 attestation。保留为集成清单，不在本仓库补 App 配置。 |
| F-11 | 合理但阻塞 | 当前 builtin 只有 `safe_read`，写/执行类 builtin 尚未开放。总装层接入危险能力前必须强制 fence；当前不应在 read adapter 中伪造不存在的总装逻辑。 |
| F-12 | 已修复 | `WO-ITEM-01-011-B` 将 `mergeHostRequirements` 收敛为 composition 内部唯一 production owner，preset resolver与truth parser直接调用同一import binding。TypeChecker symbol-identity gate杀死copy+unused import、local alias与destructuring shadow三类等价绕过；focused 39/39、strict、architecture与fresh review通过，checkpoint `8f6ff8d5`。 |
| F-13 | 已修复 | `WO-ITEM-01-018` 已把 bootstrap anchor版本化升级到v6，固定 current lock与root/SDK importer语义；production verifier仍零签名/零写入。mutation reachability、Git window和deadline oracle同步修复，focused 14/14、strict/checkJs、CLI text/JSON、docs、architecture与fresh review通过；checkpoint `6660a2d1`。 |
| F-14 | 不成立 | ITEM-04 Contract 明确 Session repository 不使用 lease；跨 runtime 线性化由 claim/CAS 保证，并要求 lease 字段缺席。不能以 OperationService 的设计替换 Session Contract。 |
| F-15 | 合理但阻塞 | resource cascade owner 尚未实现，`WO-ITEM-04-012-A` 已诚实 blocked；当前 SessionService 的边界与已接受切片一致。 |
| F-16 | 合理但阻塞 | resource-reference txn/content authority 仍只有内存实现，这是明确的 durable Host 后续能力，不应把 memory mock 宣称为生产持久性。 |
| F-17 | 已失效，另有阻塞 | Rust 已不再返回 `MODEL_NETWORK_SEND_CLOSED`，因此旧 retry/reconciliation 论证失效；但当前 `dispatch_live` 仍是合成帧而非真实 socket/HTTP，真实网络仍未完成。 |
| F-18 | 已修复 | `projectAgentEventV1` 已有 `agent/application/project-agent-event.ts` 的生产消费者，旧“零消费者”结论失效。 |
| F-19 | 已修复，另有P2观察 | `WO-ITEM-01-019` 先把 zero-write oracle移到受控repository cwd，不再递归共享`.git`/`node_modules`；`WO-ITEM-01-021` 又把 PI2-BOUND-002 移到test-owned scanner root并恢复`slice-before-sort` mutant。entrypoint 18/18、package-integrity连续22/22、reproducible连续14/14及最终全量均通过；checkpoints `11489a27`、`38ed4cad`。较早曾观察RC2-07/09把内部原因归一化为`PROVENANCE_INCOMPLETE`，最终窗口未再现；仍作为separate P2/later观察，不弱化fail-close。 |
| F-20 | 已修复 | `WO-ITEM-03-024` 将177行compile-time assertions逐字迁到`.typecheck.ts`，由direct strict tsc与Vitest typecheck pool真实执行；全树治理scanner拒绝空runtime test、bare `.each` builder和未注册case。governance 3/3、typecheck/discovery/runtime、docs、architecture与fresh review通过，checkpoint `2f2d5685`。 |
| F-21 | 已修复 | 旧 CASE-003 “内部15秒死线”在修复前已不存在；真实风险是RC2-05需要两棵完整build与release inspect却落在默认5秒。`WO-ITEM-01-019` 先完成职责迁移，`WO-ITEM-01-022/023` 保留全部8 artifact、4 digest、3 ref与provenance oracle，最终采用明确串行顺序和该case独有的10s预算。focused连续14/14、三文件组合68/68、最终全量通过；checkpoints `11489a27`、`b24203f2`、`2a8d2bb3`。 |
| F-22 | 已修复 | reviewer确认macOS现有原语无法同时证明 exact HOLD source、expected destination CAS与owned cleanup；`WO-ITEM-13-011` 因此按审计要求让registered `file_commit_patch_v1`安全fail-close。全部既有前置校验后固定 `PATCH_UNAVAILABLE`，实际file/process mutation I/O=`0`；focused 16/16 + 51/51、Host lib/check、docs、architecture与fresh review通过，checkpoint `dfa674b7`。重新开放必须先证明conditional commit/cleanup。 |
| F-23 | 已失效，保留观察 | “16 个 Rust 模块全部不可达”和旧 TS 数量已失效；当前 Host 注册 49 条命令，patch/file/program/network 多条链已接入。仍有集成债，但需按当前调用图重新立项，不能复用旧计数。 |
| F-24 | 设计债/later | 判断合理：可信 composition adapter seam 不能复用为第三方 Plugin seam。ITEM-22 Contract 已明确 Plugin 不得取得 Host handle；当前无违规实现，因此不是待修 bug。 |

## 修复顺序

1. F-22 已由 `WO-ITEM-13-011` 安全 fail-close并 accepted，checkpoint `dfa674b7`；重新开放写能力前必须先满足其conditional commit/cleanup退出门。
2. F-13 / F-19 / F-20 / F-21 已分别完成版本化re-anchor、隔离治理oracle、真实typecheck discovery与测试职责/预算纠偏；checkpoints `6660a2d1`、`11489a27`、`38ed4cad`、`2f2d5685`、`2a8d2bb3`。早期repro intermittent归separate P2/later观察，最终窗口未再现。
3. F-05 与 F-12 已分别由 `WO-ITEM-03-023`、`WO-ITEM-01-011-B` 修复并 accepted，checkpoints `012e042d`、`8f6ff8d5`。
4. 其余 `合理但阻塞` 项只进入对应 Item 的依赖队列，不把未实现能力伪装成当前 bug 修补。

## 最终处置结论

- 当前可执行缺陷已修复并形成聚焦本地 checkpoints；没有通过删除产品/安全断言、修改全局 timeout 或伪造未实现能力取得绿色。
- `合理但阻塞` 继续由其 owner Item 与前置 DAG 承接；`设计债/later` 保留为后续选项；`不成立` 项不进入修复队列。
- 本轮没有 push、merge、reset、clean 或改写历史。
