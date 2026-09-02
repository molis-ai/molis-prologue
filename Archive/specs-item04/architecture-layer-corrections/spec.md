# Architecture layer corrections

## 背景与目标

ITEM-01 WO-007 的 accepted architecture scanner 在 current source 中报告 9 个 finding（10 条非法 import edge）。目标是在不修改 scanner 规则、不复制 owner type、不增加 compatibility shim 的前提下，让 Domain/Application 依赖方向恢复为 accepted Contract，并解锁 WO-007 最终验收。

## 当前行为和问题证据

- Domain 只能依赖 kernel 或同 domain Domain；Application 只能依赖 kernel、Public 或同 domain Domain/Application/Ports。
- current findings 分为四类：Function Application 直接 import Host `StablePage`；Model Application 越过 Ports import composition owner；Function/Model Domain 跨 Item 直接 import type；Credential/Model Domain import Host type。
- `node scripts/check-architecture.mjs --verify-only --json` 当前稳定返回 9 findings；ITEM04 Session findings 已由其 owner 修到 0。

## 范围与非目标

- 范围：ITEM-03/05 的窄 source-owner correction Work Orders、对应 source/test、必要 README/plan/contract/behavior/roadmap 投影。
- 非目标：不放宽 scanner；不新增 public API；不修改 Host wire、storage、runtime state；不推进 ITEM33/34；不借 correction 重构业务语义。

## 方案与关键决策

1. Function Application 从同域 Repository Port 的 `list` 返回类型派生 page，不新建 page owner。
2. Credential/Model Admin Port 声明移入 `model/ports/**`；Application 只依赖 Port，composition owner消费该 Port。
3. `StructuredMode` / `ModelMessageInputV1` 声明迁到 `kernel/model-input.ts`，保持 ITEM-03 语义 owner；因为删除旧 owner 与两个 Function consumer 必须同一时刻完成，ITEM-03 先以 docs-only delegation 冻结 owner change，ITEM-05 implementation WO 再一次性执行 exact union（kernel owner、旧 owner 删除、compile-time test、两个 Function consumer）。
4. schema value type cluster 迁到 `kernel/contract-schema.ts`，保持 ITEM-05 语义 owner；Function compiler与Model consumer共享唯一声明。
5. Credential secret-bearing input/validation移到 Application，由 Credential Host Port 参数派生；Model list service/page projection移回 Application。

## 输入、输出与依赖

- 输入：accepted architecture scanner、current ITEM-03/05 Contract/Behavior/WOs、现有 production/test bytes。
- 输出：7 份窄 correction WO；实现后 architecture findings exact 0。
- 依赖：`03-005-B → 03-007-A`（共享 `admin-registration.ts`）；`03-009-C` docs-only accepted delegation → `05-006-C` exact union implementation；`05-001-A → 03-001-B`。

## 文件或模块边界

- 每份 WO 自带 exact allowlist；实现不得跨 WO 修改。
- 共享 Item 文档串行更新；产品 source 只在依赖满足后按无重叠组执行。

## 验收标准

- 每个 correction focused/strict/scoped diff 通过。
- source owner 唯一，无复制声明、无 layer laundering、无旧路径 runtime wrapper。
- `node scripts/check-architecture.mjs --verify-only` 输出 `ARCHITECTURE_VALID`。
- ITEM-01 WO-007 的 focused、strict、real external locator、API、docs、architecture 全部通过。

## 验证命令

- 各 WO 冻结的 focused Vitest 与 direct strict TypeScript 命令。
- `node scripts/check-architecture.mjs --verify-only`
- `node scripts/check-docs.mjs`
- 各 WO exact paths 的 `git diff --check`。

## 假设与开放问题

- 假设 compatibility type re-export 不形成第二 declaration owner，且 scanner允许 Domain→kernel。
- ITEM13 real native picker 仍受锁屏外部环境阻塞，与本 correction 无依赖。
- ITEM04 WO-005 的真实 100-case runner correction独立进行，不作为本 correction 的 source 前置。

## 后续正常顺序收口

### ITEM-04 WO-005

- 目标：按该 WO 的 exact9 交付 single-aggregate event intent、Journal writer/page reader，以及真实逐行消费的 100-case oracle。
- 当前定点修正：所有 nested safe payload 的 Proxy-sensitive probe 必须在安全边界内归一为 `EVENT_INVALID`；fixture schedule 必须比较真实 telemetry 的精确顺序和重复次数，不能折叠为阶段集合。
- 验收：WO 冻结七门全部通过，再由独立 reviewer 给出 Blocker/P1/P2=`0/0/0` 后才能更新状态；WO-006 在此之前不推进。

### ITEM-02 / ITEM-01 release 链

- 当前真实顺序：先让 ITEM-13 WO-001 的 shared Host `default16 + explicit root4` 拓扑完成验收，再修订 ITEM-02 WO-009/012 的 current Contract 与完整 direct gates。
- 之后依次执行并验收 WO-009（MemoryHost）→ WO-012（Clock parity）→ ITEM-01 Tauri/testing/native source-binding release cut → WO-ITEM-01-008。
- ITEM-13 real macOS picker selected/cancel smoke 受锁屏交互环境阻塞；未获得真实通过前不把它、ITEM-02 或 ITEM-01 release chain 标记为完成。
- ITEM-33/34 保持正常队尾，不因局部实现已存在或文档成熟度提前推进。
