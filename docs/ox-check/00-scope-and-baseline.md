# 00 · 复验范围与基线验证

| 字段 | 内容 |
|---|---|
| 日期 | 2026-08-22 |
| HEAD | `8324cd10` feat(item-17): accept WO-ITEM-17-001-ANCHOR session fork anchorEventRef |
| 工作树 | 仅 `docs/wyj-verify/README.md` 有未提交改动；产品代码干净 |

## 1. 复验范围

以「已实现、已 accepted」的切片为对象，按运行时链路而非 WO 顺序组织：

| 链路 | 覆盖范围 |
|---|---|
| A 组合根 | `packages/sdk/src/composition/*`（createRuntime 装配、capability gate） |
| B Session 生命周期 | `src/session/**`（Session/Operation/ResultResource、事件、恢复分类） |
| C 副作用链 | prepare→policy→execute→receipt 统一链（policy/tool/hooks/mcp 接入点） |
| D Model 网络 | `src/model/**` + `src/agent/**` 主循环 + Rust `model_network*` |
| E 存储与恢复 | `src/storage/**`、`kernel/store.ts`、Rust `prologue-storage` |
| F Host 边界 | `src/host/**` ↔ `crates/prologue-host-{contract,tauri}` 命令契约对照 |

不在本轮范围：adeptify-compat 迁移包内部、examples、docs 产品文档正确性。

## 2. 基线验证结果（2026-08-22 实测）

| 门 | 结果 | 说明 |
|---|---|---|
| `node scripts/check-architecture.mjs --verify-only` | ✅ `ARCHITECTURE_VALID` | 但门规则窄于 architecture.md 文档规则，见 findings F-07 |
| `npx vitest run`（全量并发） | ❌ 14 文件 / 71 用例失败（9080 通过 / 9151 总数） | 其中负载敏感超时占多数；见 §3 |
| `npx vitest run`（14 个失败文件串行复跑） | ❌ **8 文件 / 16 用例确定性失败**，6 文件转绿 | 确定性失败四根因族见 §3 与 findings F-01 |
| Rust `cargo test --workspace` | ✅ 43 通过 / 0 失败 | prologue-host-tauri + prologue-storage + host-contract 全绿 |
| 根 tsconfig 直接 typecheck | ❌ 大量报错 | 含未构建 dist 导致的 clean-consumer 解析失败；仓库没有可直接跑通的 typecheck 入口脚本（P3 观察：缺统一 typecheck 门入口） |

公开面事实：`@prologue/sdk` 当前仅导出 `PACKAGE_NAME` / `SDK_VERSION`；全部子路径 entrypoint 在 api-report 中标记 `unavailable`。架构文档描述的 `src/public/` 目录不存在，facade 以各域 `*/public/*.ts` 形式存在。

## 3. 测试失败根因分析

### 3.1 确定性失败（8 文件 / 16 用例，串行复跑证实）

四个独立根因族，共同模式是「后续 WO 改源码/基线时未同步早期冻结的固定测试」：

1. **lockfile 冻结漂移**（7 例 → F-13/P1）：governance/bootstrap.test.ts V5 全族。WO-ITEM-01-001 冻结的 pnpm-lock.yaml digest 与仓库实际不一致（与 docs/wyj-verify 已登记阻塞同源）。
2. **surface 固定测试未随源码演进更新**（3 例 → P2）：
   - session-service CASE-002：[session-service.ts:20](../../packages/sdk/src/session/application/session-service.ts#L20) 的 export-from 边（`00e63aff` 引入）不在期望清单；
   - fault-host ORACLE-02 ×2：测试 allowlist 冻结于 08-15（WO-02-015），而 [host/contract.ts:10](../../packages/sdk/src/host/contract.ts#L10) 在 08-19（WO-03-012-S）新增 model port import，可达图计数 1≠0。
3. **空测试文件**（1 例 → F-20）：test/item-03/model-input-declaration.test.ts 纯类型声明零 suite，vitest 4 直接判失败。
4. **治理构建链漂移**（4 例 → F-19/F-21）：package-integrity PI2-GZIP/LIFE 边界 mutant 断言、reproducible-build RC2-03 PROVENANCE_INCOMPLETE、entrypoint-generation CASE-003 内部 15s 死线本机超时。

含义：自 2026-08-15 起，主分支的部分验收门处于红色状态被持续接受。按 AGENTS.md §7「full gates 在候选稳定后运行一次」，这批固定测试应在后续各 WO 验收时一并更新或明确豁免。

完整清单见 [findings.md](./findings.md) F-01。

### 3.2 负载敏感失败（6 文件，串行复跑全部转绿）

api-report、architecture、shared-kernel-type-owner、model-resolution、operation-service、policy-receipt。典型：policy-receipt oracle 用例单跑 ≈1.9s，贴近默认 5s testTimeout，并发负载下必超（F-02）。属于 timeout 余量不足的脆弱测试，不是产品 BUG；建议对重用例显式放大超时或拆分 fixture。

## 4. 最新切片抽查（工作树最新两次 accept）

| 切片 | 结论 |
|---|---|
| ITEM-17 `001-ANCHOR`（[fork-anchor.ts](../../packages/sdk/src/subagent/domain/fork-anchor.ts)） | 与 WO 契约一致：闭集四键、委托 FORK 三键且错误原样透传、`anchorEventRef` 钉 `ExactRef<"event">` 必填、缺锚不回退 FORK、错误码不新造、无 I/O 无 Date。测试 12/12 通过 |
| ITEM-20 `register-pack-blob`（[register-pack-blob.ts](../../packages/sdk/src/skill/domain/register-pack-blob.ts)） | 与 pack 变体互斥（pack 的 FORBIDDEN 含 `contentRef`，blob 的 allowlist 不含 `content`）；revision 上界 `2147483647` 与全仓 12+ 处 validator 一致。测试 12/12 通过 |

两处共享的写法观察（P3）：`readClosedOwn` 的 `forbidden` 参数在 allowlist 已完全封闭 key 集合的前提下永远不会触发，属冗余防御；不影响正确性。

## 5. 方法说明

- 静态：import 方向图全量扫描（见 [findings.md](./findings.md) F-05～F-07）、逐文件对照 Item contract。
- 动态：全量 vitest、定向复现失败用例、`check-architecture` 门。
- 每条结论都附 file:line 证据，可独立复核。
