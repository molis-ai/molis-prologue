# WO-ITEM-03-033 Model input / call primitives consolidation

> 把 Model input、call option、ResultResource binding 等已验收 primitive 收入 module-local core；未装配的 availability 与 structured output 明确归 extension，不升级成熟度。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-033` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 验收状态 | `pending` |
| 直接前置 | `WO-ITEM-03-028/030` accepted；调度前置 `WO-ITEM-03-032` |
| 迁移分类 | `机械归位 + Kernel core 适配复用` |
| 风险 / 完成等级 | `A`：ExactRef、ResultResource use binding、ITEM-05/Prompt 大消费者闭包；成熟度不变 |

## 1. 范围

迁入 core 的已验收源：`frozen-model-tools.ts`、`model-call.ts`、`model-input-intent.ts`、`resolved-model-input.ts`、`reasoning-effort.ts`、`timeouts.ts`、`resolve-model-input.ts`、`result-resource-model-input.ts`。`availability.ts` 移入 `model/extensions/availability/domain/`；`structured-output-service.ts` 移入 `model/extensions/structured-output/application/`。旧 flat source 删除且同一切片更新 ITEM-03、ITEM-05、Prompt 的全部真实 consumer。

所有旧 `kernel/admin/exact-ref` import 改为 `kernel/core/index.ts` 的唯一 decoder/encoder，调用域继续映射原有 `MODEL_INPUT_INVALID` 或既有错误；不得新增 parser、grammar、wire bytes 或错误码。Core 不 import extension；extension 继续未装配/unavailable，不进入 Runtime/public。

## 2. Allowlist 与边界

允许修改上述十个旧/新 Model 源、`model/core/index.ts`、九个 ITEM-03 direct tests、`packages/sdk/test/item-05/run-function.test.ts`、所有实际 direct import 的 `run-product-function-prepared-attempt-*.test.ts`、Prompt 十一份 direct tests，以及 ITEM-03 README/current contract/behavior/本 WO/roadmap。只更新 import 与因 Kernel core API 所需的局部错误映射；不改 fixture literal、public/API、状态机、Provider/Host、Store/Clock 或 029。

目标路径：

```text
model/core/domain/{frozen-model-tools,model-call,model-input-intent,resolved-model-input,reasoning-effort,timeouts}.ts
model/core/application/resolve-model-input.ts
model/core/ports/result-resource-model-input.ts
model/extensions/availability/domain/availability.ts
model/extensions/structured-output/application/structured-output-service.ts
```

## 3. 验收

Focused 至少覆盖 ITEM-03 的 availability、frozen tools、model-call options/timeouts、model-input-intent、multipart-input、prepared-attempt bound、reasoning、structured-output；随后运行全 ITEM-03、全 ITEM-05 prepared-attempt closure、相关 Prompt tests、strict、architecture、API baseline、docs、diff、RC build 与 clean-installed consumer。

DoD：十个旧 flat 路径/import/shim 为零；Model core 反向边与旧 Admin ExactRef import 为零；六个 core Domain、一 Application、一 Port 从 core index 真实投影；两 extension 不从 core/public/runtime 反向接入；96 个既有 test consumer 全部换向且行为/字节不变；fresh A 级 review Blocker/P1 为零。通过后主 Session把 034 从 blocked 改为 ready，不触碰 029。
