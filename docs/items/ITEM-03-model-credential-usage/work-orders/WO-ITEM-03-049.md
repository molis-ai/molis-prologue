# WO-ITEM-03-049 public createOpenAIProvider leftover-pin

> 让 shipped `createRuntime` 的 clean consumer 能 public 拿到已验收 OpenAI adapter，再 `attachProvider`。composition import `openai.ts` 使它和 `openai-chat-completions-core.ts` 进入 private compile 图。不是 package entrypoint re-export，不是 composition 自动 attach，不是解冻 05-007 / 03-012。不得用随后 start/run 证明 attach。不把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-049` / `CTR-ITEM-03-105` / `BEH-ITEM-03-069` / FX-075 compose + source import |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `7/7`；01 composition `14/14`。计数 557/620 retarget 归后继 `WO-ITEM-01-116`。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/3` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2：compose no-deep-import 守卫是单行 `import`，不扩本页 |
| 风险 / 完成等级 | `A` / `功能可用：public createOpenAIProvider 返回 {descriptor,adapter}，再 attachProvider 得 receipt；Host execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-03-002`、`WO-ITEM-03-044`、`WO-ITEM-05-027`、`WO-ITEM-01-026` 均 `done/accepted` |
| 后继 | `WO-ITEM-01-116` 计数 557→559、620→622 并打含 openai 的 tarball；persist 观察 attach 后 run/start 下一诚实码；不解冻 05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR` + `createOpenAIChatCompletionsAdapter()`；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public specifier 增量=0。不解冻 007 / 012。

## 1. 功能与目标

05-027 persist：`functions.attachPromptBuilder` ok；`functions.run`=`reconciliation_required` `stage=model_resume`；`start` 仍 `ATTACHMENT_MISSING`。044 leftover-pin `attachProvider({descriptor,adapter})` 已在 `runtime.model`。clean consumer 拿不到 pair：`openai.ts` 未被 composition import，不在 620 tarball；WO-002 禁 package entrypoint re-export；禁 deep import。044 禁 composition 自动 attach。

完成后：public `runtime.model.createOpenAIProvider()` 返回 frozen `{descriptor,adapter}`，own enumerable keys 恰好这两键。descriptor 是已冻 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR`（`providerId="openai"`，fingerprint `sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39`）。adapter 是当次 `createOpenAIChatCompletionsAdapter()`。调用方再 `attachProvider(pair)` 得 `ProviderAttachmentReceipt`。composition `attach()` **不得** 自动 `registry.attach`。未调用 attach 时 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。`credential.authorizeUse` 仍 UNAVAILABLE stub。**禁止**用随后 `start`/`run` 不是 MISSING 证明本页。

非目标：package entrypoint re-export；composition 自动 attach；改 openai parser；解冻 05-007 / 03-012；改 `authorizeUse` stub；发网；改 557/620 计数（归 01-116）；M2 complete。

## 2. 必要背景与系统边界

```text
今日
attachProvider 已 leftover-pin
→ openai.ts 不在 composition import
→ clean consumer 无 pair、无 deep import、无 public createOpenAI
→ persist 不能 attach

正确
m2-runtime.ts import openai.ts
→ createOpenAIProvider() 返回 {descriptor,adapter}
→ 调用方 attachProvider(pair)
→ 不得自动 attach
```

owner=ITEM-03 public OpenAI leftover-pin。WO-002 仍禁 entrypoint re-export。计数 owner=ITEM-01。不是 Host execute。

## 3. 架构位置与调用链

```text
createRuntime(...)
→ model attach 组装 registry（044，本页不改接线）
→ wrap runtime.model 增加 createOpenAIProvider
createOpenAIProvider()
→ frozen {descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR, adapter: createOpenAIChatCompletionsAdapter()}
→ 调用方 attachProvider(pair) 对 original registry.attach
```

所属层：composition leftover-pin。不是新 Runtime 键，不是 package export，不是 03-012 topology。

## 4. 技术逻辑

1. `m2-runtime.ts` static import `../model/adapters/openai.js` 的 `OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR` 与 `createOpenAIChatCompletionsAdapter`。这把 `openai.ts` 与 `openai-chat-completions-core.ts` 拉进 private compile 图。不 import `openai-compatible.ts`。
2. `M2ModelPublicLeftoverPinV1` **只增加** `createOpenAIProvider`。044 四方法与 `start/prepare/resume/abandon` 不变。不进 `createM2ModelCallSourceV1` 闭集。
3. `createOpenAIProvider()` 无输入。每次调用新 adapter 实例。返回 `Object.freeze({descriptor,adapter})`，keys 恰好 `{descriptor,adapter}`。descriptor 保持模块冻对象 identity。
4. composition `attach()` 不得调用 `providerRegistry.attach(`。044 wrap 的 `Reflect.apply(providerRegistry.attach, …)` 保留。`createOpenAIChatCompletionsAdapter()` 只出现在 `createOpenAIProvider` 体内。自动 attach 为 breaking。
5. `attachProvider` 仍 044 闭集 `{descriptor,adapter}`，抛 registry 错，不包 ModelCall terminal。attach 成功只看 receipt。
6. `authorizeUse` stub 保持。不得用随后 start/run 证明 attach。
7. focused compose **不得** deep import `openai.js`。正向 attach 只用 `createOpenAIProvider()` 返回的 pair。catalog seed 的 descriptor 也从该 pair 取。
8. 计数 557/620 本页不改。01-116 后继实测 559/622。

禁止：entrypoint re-export；自动 attach；改 openai parser；解冻 execute；读 secret；发网。

## 5. Contract

### CTR-ITEM-03-105

- **Surface：** 无新 package specifier、无新 Runtime 键。`runtime.model` 增加 `createOpenAIProvider`。`attachProvider` 闭集不变。
- **输入 / 输出：** `createOpenAIProvider()` 无输入，返回 frozen `{descriptor,adapter}`。descriptor exact 002 OpenAI descriptor。随后 `attachProvider(pair)` 返回 `ProviderAttachmentReceipt`。composition 构造时 attach=0。未 attach 的 `prepareUse` 仍 BEH-034 `ATTACHMENT_MISSING`。
- **稳定错误：** 不新增 public 码。`attachProvider` 畸形仍 `PROVIDER_INVALID`。禁止 stub 顶替真实 adapter。禁止用随后 start/run 证明 attach。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host 不能关闭 WebView 后继。tarball 计数归 01-116。
- **版本：** `1`。composition 自动 attach、entrypoint re-export、或声称 tarball 已含 openai 却不改计数 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 factory | `createOpenAIProvider()` | frozen keys 恰好 `{descriptor,adapter}`；providerId=`openai`；fingerprint exact 002 |
| 正向 attach | 将该 pair 交给 `attachProvider` | `ProviderAttachmentReceipt`；不发网；compose 不得另 deep import openai 造第二 pair |
| 负向未 attach | 不调用 factory/attach | `prepareUse` 仍 `ATTACHMENT_MISSING`；missing-lease `prepare` 仍 `ready` |
| 负向畸形 attach | `{descriptor}` 缺 adapter | 抛 `PROVIDER_INVALID`，不是 `{kind:failed}` |
| 边界 source | composition source | static import `openai.js`；`providerRegistry.attach(` 调用=0；`createOpenAIChatCompletionsAdapter()` 只在 `createOpenAIProvider` |
| 并发 / 幂等 | 两次 factory；双 attach | N/A：每次新 adapter、descriptor 模块 identity；无 CAS；双 attach 仍走 044 registry 既有错 |
| 恢复 persist | 01-116 后同款 seed + attach | attach receipt 可观察；下一码观察；不得用 start 成功当本页 DoD |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-049.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`packages/sdk/src/model/adapters/openai.ts` 与 core parser、`crates/**`、package entrypoint、05-007、03-012、`scripts/build-sdk-rc.mjs` 计数、push、发网。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-105` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] public `createOpenAIProvider` 存在；返回 frozen `{descriptor,adapter}`；descriptor fingerprint exact 002
- [x] `attachProvider(pair)` 返回 receipt；composition `attach()` 不自动 attach
- [x] 未 attach 的 missing-lease `prepare` 仍 `ready`；`authorizeUse` stub 仍在
- [x] source：`m2-runtime.ts` import `openai.js`；`providerRegistry.attach(` 调用=0；adapter factory 只在 `createOpenAIProvider`；compose 无 `openai.js` deep import
- [x] `check-docs` 0
- [x] 不把 M2 标 complete；tarball/persist 归 01-116：identity `item-01-116` digest `sha256:29db9b5c…`。persist `createOpenAIProvider` ok；`attachProvider` receipt `sha256:ec59ed6f…`；prepare.seeded=`ready`；start 仍 `ATTACHMENT_MISSING`（authorizeUse stub）；`functions.run` 仍 `reconciliation_required` `stage=model_resume`

## 8. 失败与恢复

未 attach 仍 BEH-034。失败只回滚本页 allowlist。不解冻 05-007。计数不一致保持 01 builder `PROVENANCE_INCOMPLETE`，本页不放宽。

## 9. 开工顺序

1. composition import openai + wrap `createOpenAIProvider`。
2. focused compose：factory、attach receipt、未 attach、source oracle。
3. `check-docs`。
4. 不改计数、不打 tarball、不把 M2 标 complete。

现在的问题：`attachProvider` 已有，clean consumer 拿不到 OpenAI pair，openai 也不在 RC 图。完成后同一 Runtime 可以 public 拿到 pair 再 attach。不发网、不解冻 03-012。
