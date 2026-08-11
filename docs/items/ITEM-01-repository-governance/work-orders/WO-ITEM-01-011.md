# WO-ITEM-01-011 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-011` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

App 只需选择一个有名字的 capability preset 并声明少量 override，就能得到可解释、可复现且诚实反映 Host 支持情况的 composition plan 与 capability truth。

**本次交付：** 交付 deterministic capability preset composition plan 与 Host handshake 后 truth receipt；required 缺失时 Runtime 不 ready。

## 2. 必要背景与系统边界

package 入口已冻结，但 starter、App adapter、strategy registry 和真实消费者都需要先共享同一套 preset 解析与 Host truth，避免各自创建第二套 Runtime 组装逻辑。

**系统位置：** 本任务位于公开 RuntimePresetRequest 与 ITEM-02 Runtime/Host composition 之间；它把 public preset/override 与 internal owner-authored module registry 解析为 plan，再把 accepted Host manifest 投影为 truth；它不执行 Provider、Host、Policy、存储或领域逻辑。

**上游已冻结事实**

- WO-ITEM-01-002 已接受 package specifier 与 package identity，是 composition 文件可被公开入口消费的基础。
- CTR-ITEM-02-001/002 定义 Runtime composition 与 Host capability handshake 的唯一边界；Host 是 environment capability truth authority，module registry 则只来自 source-binding 与各 module owner accepted descriptor。
- BEH-ITEM-01-013 要求 preset expansion 与 Host truth byte-stable，并明确 required unavailable 时 ready=0。

**下游消费者**

- WO-ITEM-01-012 用它驱动六个 starter 与 Host swap matrix。
- WO-ITEM-01-015 在其上叠加 strategy slot registry，不能重新定义 capability truth。
- WO-ITEM-02-007 在 Host handshake 后调用 source-bound current-registry evaluator，并在任何 lease、migration 或 adapter attach 前要求 truth.ready=true。
- WO-ITEM-27-011 和 WO-ITEM-30-014 用 exact preset/truth contract 做真实 adapter/consumer conformance。

**不做**

- 不创建 Runtime、Policy、Provider、Host 或领域 capability 的实现。
- 不从已安装模块、文件存在性或环境变量猜测 capability。
- 不把 optional unavailable 投影为 effective，也不让 override 绕过 Host truth。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | resolveCapabilityPreset<br>ITEM-01 composition | closed preset name plus explicit module overrides → canonical requested module plan | pure resolution; no Host or Provider I/O |
| 2 | Host capability handshake<br>ITEM-02 port/runtime | requested plan and exact Host manifest → supported and unsupported capability facts | Host is the only authority for environment capability |
| 3 | createCapabilityTruth<br>ITEM-01 composition | requested plan plus Host facts → effective/unavailable sets, readiness and truth digest | projection only; it cannot enable a capability absent from Host |
| 4 | starter/runtime consumer<br>downstream Item | frozen plan and truth receipt → start or stable not-ready result | runtime effects begin only after required capabilities are effective |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Define the exact three preset names and expand each to a canonical closed module request without filesystem discovery.
- **RESP-02** Produce the exact 15-row ready/unavailable/disabled partition, required/optional Host gaps, readiness and canonical truth digest.
- **RESP-03** Validate and bind an internal 15-module registry snapshot whose descriptors come from exact accepted module owners, expose a frozen current snapshot and bound truth evaluator only to SDK-internal lifecycle, and never accept a second App/Runtime registry.

### 必须实现的机制

- **MECH-01** Expand the exact baselines model_only=[model,session], finite_ai_workflow=[app-data,function,model,session], local_agent=[agent,model,permissions,session,tool]; apply explicit enable/disable, then dependency closure; reject unknown, duplicate, overlap, disabled dependency, self-edge, cycle or loss of model/session.
- **MECH-02** Merge requested descriptors' Host requirements by exact capability ID, strongest major/minor and required-wins; intersect only with the accepted Host manifest and retain every missing required capability in unavailable.
- **MECH-03** Return stable typed errors for unknown preset/module, override/dependency conflict, invalid registry/plan/truth and unavailable required capability; expected unavailable still yields a bounded truth receipt before ITEM-02 refuses ready.
- **MECH-04** Verify registry, plan and truth SHA-256 bytes with the exact versioned prefixes and fixed-key canonical JSON defined by CTR-ITEM-01-006; deep-copy and deep-freeze outputs.
- **MECH-05** `packages/sdk/src/composition/capability-presets.ts` uniquely source-exports `getCurrentRuntimeModuleRegistrySnapshot(): Readonly<RuntimeModuleRegistrySnapshot>` and returns the exact source-bound 15-row snapshot. `packages/sdk/src/composition/capability-truth.ts` uniquely source-exports `createCurrentRuntimeCapabilityTruth({compositionPlan,hostManifest}): Readonly<RuntimeCapabilityTruthReceipt>`, obtains that snapshot internally and delegates to the same evaluator. Neither seam is package-public or accepts a second registry.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unresolved | valid preset and overrides | planned | requested set is closed, unique and canonical |
| planned | Host manifest received | truth_frozen | effective and unavailable partition requested<br>required unavailable implies ready=false |
| unresolved | unknown preset or override conflict | rejected | no partial plan or truth receipt is emitted |

### 禁止替代实现

- **NO-01** Do not probe installed packages, process environment, source files or globals to infer capability availability.
- **NO-02** Do not silently drop required modules or auto-select a smaller preset when Host support is missing.
- **NO-03** Do not claim TestKit, memory fake or Node support as Tauri Host security capability.
- **NO-04** Do not accept App, Plugin, environment or Host input as the authority for module availability, dependency or implementation fingerprint.

## 5. Contract

### CTR-ITEM-01-006

- **Surface：** capability preset / module-registry-bound truth receipt
- **输入 / 输出：** closed preset + exact override + internal owner-authored module registry → deterministic dependency-closed composition plan；accepted Host handshake 后返回 full requested/effective/unavailable/disabled truth、readiness 与 exact digests
- **稳定错误：** `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_MODULE_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`CAPABILITY_REGISTRY_INVALID`、`CAPABILITY_PLAN_INVALID`、`RUNTIME_CAPABILITY_UNAVAILABLE`、`CAPABILITY_TRUTH_INVALID`
- **Mock / 消费方：** contract-frozen resolver/registry/Host matrix + mutation 验收测试；ITEM-02/27/30、所有 starter
- **版本：** preset/registry/plan/truth schema 1；baseline、module set/dependency、digest 或 availability 语义变化需 API/behavior/security review

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-013` Preset / registry / Host truth | `model_only`、`finite_ai_workflow`、`local_agent` 在 exact owner-authored 15-module registry、override/dependency closure 与 complete/missing/disabled Host matrix 解析 | baseline/requested/disabled 与 required/optional Host requests按冻结算法 byte-stable；truth 恰好分区 15 modules；descriptor unavailable 或 required Host capability missing 时 receipt ready=0、Runtime attach/effect=0；optional missing 只报告；input permutation digest不变；registry digest/unknown/duplicate/cycle/conflict/plan mismatch fail before partial output；preset 不扩大 Policy、module owner 或 Host truth |

**允许修改**

- `packages/sdk/src/composition/capability-presets.ts` (create_or_modify)
- `packages/sdk/src/composition/capability-truth.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json` (create_or_modify)
- `packages/sdk/test/governance/capability-presets.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不创建第二 Runtime/Policy owner；preset 不 silent fallback；缺 required 不 ready

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Unknown preset name or unknown module override is supplied. | Reject with stable unknown/invalid code and emit no partial plan. |
| `CASE-02` | The same module is enabled and disabled by conflicting overrides. | Reject deterministically with CAPABILITY_OVERRIDE_CONFLICT. |
| `CASE-03` | A required capability is absent from the Host manifest. | Keep it unavailable and return ready=false without selecting a fallback preset. |
| `CASE-04` | Equivalent inputs arrive in a different object or array order. | Canonical plan, truth bytes and digest remain identical. |
| `CASE-05` | A descriptor is missing/duplicated, its snapshot digest is false, dependency is disabled/cyclic, or plan binds another registry digest. | Fail before partial plan/truth with CAPABILITY_REGISTRY_INVALID, CAPABILITY_OVERRIDE_CONFLICT or CAPABILITY_PLAN_INVALID. |
| `CASE-06` | Only an optional Host capability is absent or Host reports an unrelated extra capability. | Requested implemented module stays ready; optional gap is reported; unrelated Host capability activates nothing. |
| `CASE-07` | Caller mutates request, registry, Host arrays or returned nested rows after resolution. | Frozen plan/truth and their digests remain unchanged with no retained caller alias. |

### Definition of Done

- [ ] **DOD-01** All three exact preset baselines, override/dependency-closure cases and registry authority checks produce the canonical plan or stable pre-output rejection.
- [ ] **DOD-02** Complete, required-missing, optional-missing, descriptor-unavailable and disabled matrices produce an exact 15-row truth partition, readiness and byte-stable digests.

### 必跑命令

- **VAL-ITEM-01-006** `corepack pnpm exec vitest run packages/sdk/test/governance/capability-presets.test.ts` (cwd `.`, timeout 240s, exit 0)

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
