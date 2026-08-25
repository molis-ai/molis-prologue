# WO-ITEM-03-034 Model network preparation boundary split

> 把 deterministic network intent/digest 收入 Model core，把 raw dependency capture 与 Host prepare/inspect/cancel factory 归入 adapter，拆开旧 Port 声明与实现混放。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-034` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 验收状态 | `pending` |
| 直接前置 | `WO-ITEM-03-033 done/accepted`；当前未满足，且其 `timeouts.ts` 新owner路径未稳定 |
| 迁移分类 | `机械归位 + 边界拆分` |
| 风险 / 完成等级 | `A`：prepare-only 安全禁令、Host capture、digest/fingerprint、97 个消费者；成熟度不变 |

## 1. 范围与结构

本页当前只冻结目标与owner，待033 accepted后必须重建exact import graph、allowlist和adapter seam再改为ready；不得按本draft实现。

十三个 deterministic Domain 文件原名迁入 `model/core/domain/`：五个 dispatch/route intent、五个 network digest/fingerprint、三个 prepared-attempt intent。九个当前位于 `application/`、实际负责捕获 raw dependency 并投影 `RuntimeHostError` 的 prepare wrapper，原名迁入 `model/adapters/network-preparation/`。

旧 `ports/network-host.ts`、`network-host-inspect.ts`、`network-host-cancel.ts` 不原样搬迁：Model-owned DTO/Port declaration 归 `model/core/ports/model-network-preparation.ts`，三份 concrete factory 分别归 adapter 的 `host-prepare.ts`、`host-inspect.ts`、`host-cancel.ts`。不得与 028 的 canonical Tauri-facing `core/ports/model-network-host.ts` 合并，两者 Contract 不同。

Core 只依赖 Kernel core 和 Model-local types；raw Host/dependency capture、method/receiver 校验与 RuntimeHostError mapping 留在 adapter。prepare-only 行为保持：不执行 network、不调用 `execute()`、不猜 origin/path、不改变 compatible unavailable。

## 2. Allowlist

允许修改本组 25 个旧 flat source、上述 core/adapter 目标、`model/core/index.ts`、21 个 ITEM-03 direct tests、`run-function.test.ts`、全部实际 direct import 的 75 个 ITEM-05 prepared-attempt tests，以及 ITEM-03 README/current contract/behavior/本 WO/roadmap。只允许 import/source-oracle 和必要相对路径变化；fixture literal、digest preimage、Host/Public/API/Runtime、029 不在范围。

## 3. 验收

运行 21 个 ITEM-03 network/prepared-attempt focused、`run-function.test.ts` 与完整 ITEM-05 prepared-attempt closure，再运行 ITEM-03 full、strict、architecture、API baseline、docs、diff、RC build 和 clean-installed consumer。

DoD：25 个旧 flat source/import/shim 为零；Port declaration 与 factory 实现不再混放；core 对 Host/adapter/extension/testing/composition 反向边为零；旧 Admin ExactRef import 为零；digest/fingerprint literal、prepare/inspect/cancel 调用数、method receiver、unknown/error mapping 与 prepare-only 禁令不变；不存在重复 DTO/factory/decoder；fresh A 级 review Blocker/P1 为零。通过后主 Session把 035 从 blocked 改为 ready，不触碰 029。
