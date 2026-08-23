# ox-check 问题汇总（findings）

持续更新。分级：**Blocker**（安全/数据正确性/主链路不通）＞ **P1**（行为与 Contract 不一致、明确 BUG、门禁红）＞ **P2**（边界不干净、单向性弱化、真实缺口）＞ **P3**（观察项/文档漂移/脆弱性）。

截至 2026-08-23（HEAD `9919fef4`）共登记 24 项：P1×3、P2×13、P3×6、观察×2。无当前可达的 Blocker。F-22～F-24 是相对 2026-08-22 基线 `8324cd10` 的增量复验结果。

## P1

| ID | 链路 | 发现 | 证据 |
|---|---|---|---|
| F-01 | 基线 | 主分支 vitest 门禁红：全量并发 14 文件 / 71 用例失败；串行复跑后仍有 **8 文件 / 16 用例确定性失败**，其余为负载敏感超时。根因分四族（见下），共同模式是「后续 WO 改源码/基线时未同步早期冻结的固定测试」 | /tmp 复跑日志；[00-scope-and-baseline.md](./00-scope-and-baseline.md) §3 |
| F-13 | E 存储 | 治理锚漂移：WO-ITEM-01-001 冻结的 pnpm-lock.yaml digest（a2922f…）≠ 仓库实际（96d437…），bootstrap V5 门禁 7 用例确定性失败。与 docs/wyj-verify 已登记的人工阻塞同源，独立复现确认至今未修复 | test/governance/bootstrap.test.ts V5-POS-001 |
| F-22 | G Patch 写入 | **尚未接入生产，但接入前的安全阻塞**：`assert_path` 完成第二次 no-follow walk 后只返回 `PathBuf`；`patch_swap` 随后通过路径式 `OpenOptions` 和 `fs::rename` 写入。检查与 rename 之间祖先目录仍可被换成 symlink/新目录，违反 policy 后 swap 必须拒绝且 I/O=0 的约束；同时 rename 后未 fsync parent，成功回执不等于 crash-durable | `root_guard.rs:163-177,260-370`；`patch_swap.rs:58-157`；[07-current-increment-and-patch-write.md](./07-current-increment-and-patch-write.md) §2 |

## 确定性失败根因族（F-01 展开）

1. **lockfile 冻结漂移**（7 例）：bootstrap V5-POS/SEM-MANIFEST/SEM-LOCK/WINDOW-001/WINDOW-002/GIT-002/PROCESS-001 → F-13。
2. **surface 固定测试未随源码演进更新**（3 例）：
   - session-service CASE-002：`session-service.ts:20` 新增 export-from 边（00e63aff），期望清单未含；
   - fault-host ORACLE-02 ×2：测试 allowlist 冻结于 8月15日（WO-02-015），`host/contract.ts:10` 在 8月19日（WO-03-012-S）新增 `import type { ModelNetworkHostPort } from "../model/ports/model-network-host-port.js"`，可达图计数 1≠0；
3. **空测试文件**（1 例）：test/item-03/model-input-declaration.test.ts 纯类型声明零 suite → F-20。
4. **治理构建链漂移**（4 例）：package-integrity PI2-GZIP/LIFE、reproducible-build RC2-01 内部死线 + RC2-03 PROVENANCE_INCOMPLETE、entrypoint-generation CASE-003 内部 15s 死线 → F-19/F-21。

负载敏感超时（非产品缺陷）：api-report、architecture、shared-kernel-type-owner、model-resolution、operation-service、policy-receipt（单跑 ≈1.9s 贴近默认 5s 超时线）。

## P2

| ID | 链路 | 发现 | 证据 |
|---|---|---|---|
| F-03 | F Host | Tauri 适配器上 SecureContentHostPort 两阶段方法全部硬编码 `HOST_COMMAND_MISSING`；Rust 存储原语存在但未挂命令。fail-closed 安全方向正确，能力缺口待 WO 承接 | host/tauri/adapter.ts:1086-1105 |
| F-05 | 全局 | 生产代码反向依赖 testing 包：model/admin-registration.ts:59 从 testing/admin-conformance.js 取值级导入（ADMIN_CONFORMANCE_EXCLUDED_HOST_CLAIMS、deepFreezeData）；应下沉 kernel。无循环风险 | 该文件 import |
| F-06 | 全局 | 分层类型倒置三组：kernel/lifecycle.ts:16-19 ← composition 类型；kernel/clock、kernel/admin/* 等 11 处 ← host/contract 类型；app-data/function 的 ports ← 自域 application 类型。均 type-only 无运行时环，但 kernel↔composition 形式双向 | 各文件 import |
| F-07 | 全局 | 架构门规则窄于文档规则：check-architecture 通过但存在 application→他域 public facade 值级依赖 7 处（app-data→function/public，来自 00e63aff 有意改造）、agent/application→session/public 类型依赖 2 处；architecture.md 未记载该豁免模式 | import 全图扫描 |
| F-08 | F Host | 错误策略表四处重复（Rust policy()、TS matchesErrorPolicy、kernel ERROR_POLICY、各域解码器自有表），漂移靠测试兜底，缺单一事实源 | bridge.ts:267-290、runtime-error.ts:41-76 等 |
| F-11 | C 效果 | 结构性缺口：builtin 工具 invoke 直连 FileReadPort，SDK 内无「fence 后才可 invoke」强制——按合同属于尚未实现的 runtime 总装层。当前仅开放 safe_read 类兜底；写入类 builtin 落地前必须先闭合总装层 | tool/adapters/builtin/read-file.ts:88-93 |
| F-12 | A 组合 | mergeHostRequirements 在 capability-presets.ts:624-653 与 capability-truth.ts:473-502 逐字节复制（diff 实测 IDENTICAL），规则漂移风险 | 两文件对照 |
| F-14 | B Session | SessionService 无跨进程租约（OperationService 有 lease+fence），跨 runtime 并发同一 session 只靠 CAS+stage 幂等收敛，失败面更宽 | session-service.ts 全文无 lease |
| F-15 | B/E | purge 不清理关联行（operation aggregates、event streams、resource rows 留存）；ResultResourceSessionPurgePort src 内零调用方；GC 不运行则 orphan staging 与 cleanup-pending 密文滞留 | ports/resource-retention.ts:301 |
| F-16 | E 存储 | resource-reference-txn 与 resource-content-authority 只有内存实现，生产持久性依赖宿主侧另建；Tauri host 未暴露对应命令 | storage/resource-reference-txn.ts:687 |
| F-17 | D 网络 | SEND_CLOSED 补偿语义：execute 时序为 claim→promote(烧 use token)→拒绝字节→错误策略 never/fix_input——retry 无法补偿，只能 inspect_dispatch 对账走 reconciliation，且无自动发现机制 | model_network.rs:419-425 |
| F-19 | E 治理 | 治理构建链漂移：PI2 边界 mutant 断言失败 ×2、RC2-03 PROVENANCE_INCOMPLETE、CASE-003 内部死线超时；治理脚本期望与当前树状态脱节 | test/governance/* |
| F-23 | G 增量集成 | `8324cd10..9919fef4` 新增 62 个 TS 导出函数，其中 48 个在 `packages/sdk/src` 无消费者；新增 16 个 Rust 模块全部未进入 crate `lib.rs`，只由 focused test 用 `#[path]` 编译。局部代码可测，但无法形成生产调用链，进度与产品可用性继续脱钩 | 增量 import/usage 扫描；`crates/prologue-host-tauri/src/lib.rs:5-18`；[07-current-increment-and-patch-write.md](./07-current-increment-and-patch-write.md) §1/§3 |
| F-24 | A/Plugin | `RuntimeAdapter.attach` 接收完整 `PrologueHost`（root/store/secure-content/schema）。它可作为可信 composition adapter seam，但不能复用为 ITEM-22 第三方 Plugin/ExtensionLoader seam；否则绕过窄 Port 和“Plugin 无 Host handle”边界。当前 public entrypoint 全 unavailable，风险尚不可达 | `composition/runtime-contract.ts:21-31`；`host/contract.ts:72-82`；ITEM-22 contract CTR-004/010；[07-current-increment-and-patch-write.md](./07-current-increment-and-patch-write.md) §4 |

## P3

| ID | 链路 | 发现 |
|---|---|---|
| F-02 | 基线 | policy-receipt oracle 用例单跑 ≈1.9s 贴近 5s 默认超时，并发下必超——timeout 余量不足 |
| F-04 | F Host | Rust storage_fault 可产出 RESOURCE_IN_USE/RESOURCE_EXPIRED/RECONCILIATION_REQUIRED，不在 TS ERROR_CODES 闭集；当前不可达（防御性死映射），未来接通会静默折叠成 HOST_RESPONSE_INVALID |
| F-09 | F Host | files.rs:567,650 生产路径两处 .expect()（逻辑不可失败但属 unwind 点）；Mutex 中毒已统一 HOST_TRANSPORT_UNAVAILABLE |
| F-18 | D 网络 | projectAgentEventV1 事件管道已定义但 src 内零消费者——agent 事件未接线到发射点（与 sealed scaffold 一致） |
| F-20 | E 治理 | 空测试文件 model-input-declaration.test.ts 占用 .test.ts glob 导致 vitest 判失败；类型声明文件应改名或补最小 suite |
| F-21 | E 治理 | RC2-01/CASE-003 内部死线机器速度敏感（本机串行仍超），建议放大或改相对测量 |

## 观察

- F-10：仓库无应用侧 tauri.conf.json/capabilities，最终 ACL 范围取决于消费方 App；插件 default 仅 16 条封闭集 + 握手 attestation 兜底。
- JS 侧防绕过是对象形状校验（closed factory FORBIDDEN 键），最终保证在 Rust crate 无网络依赖。

## 已核实为健康的点

- TS↔Rust 42 条命令 1:1，单一封闭清单驱动两侧 + ACL 生成；CASE-06 逐一绑定回归。
- secret 边界干净：Keychain 字节只做 HMAC/AES-GCM；use token 一次性且只在 Rust 侧消费。
- 运行时 import 图无环；domain 无 I/O、application 无绕 port 直连 host/tauri（全图扫描通过）。
- Effect 状态机单一（七类实现共用），Tool broker 是唯一入口；policy 求交唯一纯函数点，hard-deny 进同一 winner 选择。
- 存储不变量齐全：journal 物理偏移单调、lease fence 单调 + 时钟指纹防回拨、CAS 显式冲突、dispatch 记账幂等。
- Agent loop 与 model 模块零耦合；text-delta 事件只带 size 不带内容。
- 最新 accepted 切片（ITEM-17 ANCHOR、ITEM-20 register-pack-blob）实现与 WO 契约一致。
- Rust cargo test --workspace 43 通过 0 失败（2026-08-22 实测）。
