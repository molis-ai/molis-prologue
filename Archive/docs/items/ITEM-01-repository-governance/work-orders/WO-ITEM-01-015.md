# WO-ITEM-01-015 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-015` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M1` |

独立切片 [`WO-ITEM-01-015-A`](./WO-ITEM-01-015-A.md) 已验收：只做 descriptor 插入 + `registryDigest`。独立切片 [`WO-ITEM-01-015-B`](./WO-ITEM-01-015-B.md) 已验收：resolve 半边。独立切片 [`WO-ITEM-01-015-C`](./WO-ITEM-01-015-C.md) 已验收：Core 投影半边（无 `inputDigest`）。独立切片 [`WO-ITEM-01-015-D`](./WO-ITEM-01-015-D.md) 已验收：官方 Core gate DTO + 规则 9 `inputDigest`。独立切片 [`WO-ITEM-01-015-E`](./WO-ITEM-01-015-E.md) 已验收 **standard 九槽表半边**：`createStandardPresetDescriptorsV1` 冻结 9 条 `unavailable` + `presetTags=["standard"]` 的 house descriptor，不发明 live getter。**本页仍 `ready/blocked`，不得标 ready。** 不得把 07-009 / 01-014 整页标 ready。

2026-08-19 leftover：015-E 关闭的是表，不是 current Runtime snapshot。owner-available 领域实现、createRuntime 接线、`getCurrentStrategyRegistrySnapshot`（禁止发明）仍开。`standard-preset.ts` 由 015-E 领取；本页整页保持 blocked。

2026-08-30 correction：`WO-ITEM-01-015-F` revision 3 已 `ready/done/accepted`，canonical `agent-run` 纠偏与 `FX-ITEM-01-013` 七case internal组合门通过focused `65/65`及fresh A级实现复核`ACCEPT 0/0/0`。本页仍保持 `ready/blocked`；退出条件仍是production current registry、至少一个owner-available descriptor与run-start snapshot attachment。本页CASE-04/08只有fallback声明/allowlist/无声明/禁止二级chain属于ITEM-01，真实execution/linked Attempt由下游owner验收。

## 1. 功能与目标

SDK 提供一个可组合但不突破安全边界的九槽 strategy registry；standard preset 可零配置解析，显式 custom descriptor 可精确替换，失败与 fallback 都有冻结 receipt。

**本次交付：** Implement the Composable Core strategy registry and standard preset without moving any domain implementation or hard security boundary.

## 2. 必要背景与系统边界

capability preset 解决“启用哪些模块”，但 Runtime 仍需要回答“每个可替换算法由哪个 exact strategy 实现”；若没有统一 registry，各 Item 会各自解析 latest 或创建隐式 fallback。

**系统位置：** 本任务拥有 strategy descriptor registry、explicit→Runtime default→standard→unavailable resolution、fallback plan freezer 和 Core-only gate投影；registry只是 owner-authored candidate pool，不实现任何 strategy，也不把 Effect、Policy、Host、Attempt、Pending、单写 owner或 system tooling变成可替换槽。

**上游已冻结事实**

- WO-ITEM-01-011 提供 requested/effective/unavailable capability truth，strategy不能启用 Host不支持的模块。
- CTR-ITEM-01-010 冻结九槽 exact set、hard boundary和 Core/Full Matrix分离。
- Owner Item descriptors 在运行时作为 exact输入；实现 registry机制不要求这些领域实现先完成，也不捆绑它们的代码。

**下游消费者**

- WO-ITEM-01-014消费 strategy receipt与Core profile gate input。
- WO-ITEM-07-009、WO-ITEM-18-012、WO-ITEM-31-006消费其各自槽的标准/可替换策略边界。

**不做**

- 不实现 agent loop、tool scheduler、compaction、context assembler、model resolution、taskboard、background/refinement或UI-control算法。
- 不解析同名 latest，不扫描目录注册strategy，不允许未声明fallback。
- 不把安全/状态 owner伪装成 strategy slot。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | strategy descriptor registry<br>ITEM-01 composition | exact descriptor refs with slot/version/fingerprint/capability/fallback metadata → validated immutable descriptor index | pure registration; no strategy execution |
| 2 | strategy resolver<br>ITEM-01 composition | explicit override, Runtime default, standard preset and capability truth → one exact descriptor or stable unavailable per slot | resolution only; cannot widen capability truth |
| 3 | receipt freezer<br>ITEM-01 composition | resolved slot map and fallback declarations → canonical StrategyResolutionReceipt | receipt freezes run-start truth before effects |
| 4 | Runtime/owner strategy executor<br>consumer Item | frozen descriptor and typed strategy port → domain result/failure | actual behavior remains with the owner Item and existing security boundaries |
| 5 | Core gate projection<br>ITEM-01 governance | receipt plus frozen Core Profile → enabled/unavailable strategy gate input | does not alter Full Matrix scope |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Own the closed nine-slot registry, descriptor schema and exact resolution algorithm without owning any strategy implementation.
- **RESP-02** Freeze an exact nine-row requested/effective/unavailable partition containing source, exact ref, owner, version, fingerprint and bounded fallback plan for every slot.
- **RESP-03** Project a verified strategy receipt into runtime-1.0-core gate input without reading or shrinking the Full Matrix.

### 必须实现的机制

- **MECH-01** Validate the exact nine-slot owner/standard-owner/minimum-module table, descriptor ref/source-contract/version/availability/fingerprint and same-slot fallback graph before registry insertion.
- **MECH-02** Resolve each slot only by explicit override then Runtime default then its unique standard-tagged descriptor then unavailable; registry insertion order is never a selection source.
- **MECH-03** Intersect slot minimum module plus descriptor requiredModules with the validated CTR-ITEM-01-006 capability truth; extra ready modules cannot activate an unselected descriptor.
- **MECH-04** Resolve preflight fallback once only when its frozen trigger is declared and exact same-slot fallback is available; freeze execution_failure fallback/error allowlist without executing it during resolution.
- **MECH-05** Reject Effect, Policy, Host, Operation-Attempt, Pending, single-write owners, frozen resolution and system tooling as slots.
- **MECH-06** Compute exact versioned hard-boundary, registry, resolution and Core gate SHA-256 bytes; derive strategy-resolution ref from the fingerprint; deep-copy/deep-freeze every output.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unregistered | valid exact descriptor inserted | registered | closed slot<br>unique exact identity |
| registered | resolution precedence and capability checks pass | resolved | one descriptor per slot<br>fallback declaration frozen |
| resolved | receipt canonicalized | frozen | identity cannot change for run |
| resolved | selected strategy unavailable and exact fallback declared | fallback_resolved | fallback exact and available |
| registered | conflict hard boundary or missing undeclared fallback | rejected_or_unavailable | no partial receipt |

### 禁止替代实现

- **NO-01** Do not scan modules, resolve mutable latest, infer descriptor identity from function names or accept unversioned refs.
- **NO-02** Do not bundle, import or implement owner Item strategies inside ITEM-01 composition.
- **NO-03** Do not silently fallback or retry a different strategy after run start.
- **NO-04** Do not use the Core Profile to redefine the registry or Full Matrix slot/check set.

## 5. Contract

### CTR-ITEM-01-006

- **Surface：** capability preset / module-registry-bound truth receipt
- **输入 / 输出：** closed preset + exact override + internal owner-authored module registry → deterministic dependency-closed composition plan；accepted Host handshake 后返回 full requested/effective/unavailable/disabled truth、readiness 与 exact digests
- **稳定错误：** `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_MODULE_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`CAPABILITY_REGISTRY_INVALID`、`CAPABILITY_PLAN_INVALID`、`RUNTIME_CAPABILITY_UNAVAILABLE`、`CAPABILITY_TRUTH_INVALID`
- **Mock / 消费方：** contract-frozen resolver/registry/Host matrix + mutation 验收测试；ITEM-02/27/30、所有 starter
- **版本：** preset/registry/plan/truth schema 1；baseline、module set/dependency、digest 或 availability 语义变化需 API/behavior/security review

### CTR-ITEM-01-010

- **Surface：** Composable Core strategy registry / `standard` preset / Core release projection
- **输入 / 输出：** exact owner descriptors + explicit overrides + Runtime defaults + standard tag + CTR-ITEM-01-006 capability truth → frozen nine-row `StrategyResolutionReceipt`；frozen Core Profile只生成 Core gate input且不触碰 Full Matrix
- **稳定错误：** `STRATEGY_SLOT_UNKNOWN`、`STRATEGY_DESCRIPTOR_INVALID`、`STRATEGY_REGISTRY_INVALID`、`STRATEGY_RESOLUTION_CONFLICT`、`STRATEGY_PLAN_INVALID`、`STRATEGY_UNAVAILABLE`、`STRATEGY_FALLBACK_UNDECLARED`、`STRATEGY_HARD_BOUNDARY_FORBIDDEN`、`STRATEGY_PROFILE_SCOPE_MISMATCH`、`CORE_RELEASE_PROFILE_INVALID`
- **Mock / 消费方：** contract-frozen registry/selection/fallback/profile matrix + mutation 验收测试；ITEM-03/08/09/11/14/25/31、Runtime composition/Core release；schema `1`
- **版本：** 新 non-standard descriptor additive；slot/owner/minimum-module/precedence/fallback/digest/hard-boundary/Core projection变化必须 governance/security review

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-017` Composable Core / Core projection | owner-authored descriptor registry在 standard、explicit、Runtime default、missing/unavailable、preflight fallback、execution error fallback、hard-boundary与 Core/Profile mutation matrix解析 | 九槽按 `explicit→Runtime default→standard→unavailable` 产生 byte-stable strict partition；registry不是 precedence source；owner/minimum module/ref/version/fingerprint/digest错误 fail；preflight fallback只一次且 exact，execution fallback仅冻结 allowlist并由 linked Attempt消费；hard boundary零注册；Core只投影 frozen runtime-1.0-core且不能缩/污染 Full Matrix；同输入 permutation receipt/ref/gate digest相同，output deep-frozen且不改 requirements/SSOT |

**允许修改**

- `packages/sdk/src/composition/standard-preset.ts` (create_or_modify)
- `packages/sdk/src/composition/strategy-registry.ts` (create_or_modify)
- `packages/sdk/src/composition/strategy-resolution.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/composable-core-v1.json` (create_or_modify)
- `packages/sdk/test/governance/composable-core.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Execution cannot mutate requirement truth
- `docs/product/architecture.md`：Architecture changes require design review
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/**`：Contract or Behavior changes require contract review
- `/Users/yijunwang/code/adeptify/**`：Reference repository is read-only and cannot become a runtime dependency
- Outputs belonging to another delivery priority or release target
- Public or Port Contract mutation and files outside the write allowlist
- Unapproved vendor-in, product UI, second repositories and consumer-owned lifecycle

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Unknown slot or a hard security/state boundary is registered as a slot. | Reject with SLOT_UNKNOWN or HARD_BOUNDARY_FORBIDDEN before resolution. |
| `CASE-02` | Two descriptors claim the same precedence for one slot. | Reject deterministic resolution conflict. |
| `CASE-03` | Selected descriptor requires an unavailable capability. | Return STRATEGY_UNAVAILABLE and do not execute it. |
| `CASE-04` | Selected strategy fails without a frozen fallback declaration. | Do not choose standard/latest; return FALLBACK_UNDECLARED. |
| `CASE-05` | Equivalent registry input order is permuted. | Resolution receipt bytes and digest remain identical. |
| `CASE-06` | Core and Full Matrix gate inputs are swapped or one is used to shrink the other. | Reject profile/scope mismatch without changing registry. |
| `CASE-07` | Registry insertion order or request rows are permuted, or caller mutates nested inputs/outputs after resolution. | Registry/receipt/ref/gate bytes stay identical and every returned nested object is a non-aliased frozen clone. |
| `CASE-08` | Execution failure code is not in the frozen allowlist, primary is cancelled/timed out/unknown, or fallback itself fails. | No fallback resolution/retry occurs; no latest lookup or second fallback chain is possible. |

### Definition of Done

- [ ] **DOD-01** The exact nine-slot owner/minimum-module registry validates descriptor and fallback identity, and rejects unknown/conflicting/cyclic/hard-boundary registration.
- [ ] **DOD-02** Standard, explicit, Runtime-default, unavailable, preflight/execution fallback and Core-profile cases produce exact byte-stable frozen receipts and a Core-only projection.

### 必跑命令

- **VAL-ITEM-01-009** `corepack pnpm exec vitest run packages/sdk/test/governance/composable-core.test.ts` (cwd `.`, timeout 600s, exit 0)

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
