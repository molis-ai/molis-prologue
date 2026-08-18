# WO-ITEM-01-014 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-014` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M8` |

独立切片 [`WO-ITEM-01-014-A`](./WO-ITEM-01-014-A.md) 已冻 `ready/ready`：只做 CASE-06 / MECH-04 的 `StrategyCoreGateInput` 核验。**本页仍 `ready/blocked`，不得标 ready。** 不得把 015 / 007 / 008 / 03-012 整页标 ready。

## 1. 功能与目标

M8 Core release owner 可以用一条 fail-closed、可重复的机器检查回答：冻结 Core Profile 中每条需求和 reviewed source row，是否都绑定 current owner、Contract、Behavior、可执行 Work Order、实现路径和已通过的必跑命令。

**本次交付：** 交付 build-time `CapabilityCoverageReport` 与 conformance gate；它直接读取当前文档、代码、同一 Git revision 的测试结果和 `StrategyCoreGateInput`，不依赖独立 trace/evidence/dispatch 体系。

## 2. 必要背景与系统边界

Core gate 只证明冻结 profile 的最小发布范围。它不拥有 requirement、Item 状态、实现或测试结果，也不把普通 review 变成额外发布系统。

**上游事实**

- `WO-ITEM-01-005` 提供 package integrity gate。
- `WO-ITEM-01-009` 提供 required CI/release jobs。
- `WO-ITEM-01-012` 提供 starter 与真实 Host swap 检查。
- `WO-ITEM-01-015` 提供 frozen strategy receipt 与 Core profile gate input。

**下游消费者**

- `WO-ITEM-01-016` 可读取本 gate 的 pass/fail，但不得用 Core Profile 缩减 Full Matrix。

**不做**

- 不导出 Runtime 或 `@prologue/sdk/testing` API。
- 不修改 requirements、Core Profile、Item docs、代码、测试或 roadmap 来制造 pass。
- 不从文件名、broad test label 或 Mock 推断真实 Host 能力。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | input loader / ITEM-01 | frozen profile、three requirement snapshots、reviewed mapping、current Item/WO/code、Git revision、validation results、Strategy input → closed canonical input | 只读；输入无效即停止 |
| 2 | exact-set reconciler / ITEM-01 | profile requirement/module set + 70 reviewed source rows → missing/extra/duplicate/drift verdict | pure comparison |
| 3 | direct-check verifier / ITEM-01 | requirement → owner/CTR/BEH/WO/path/command results → per-row state | 不读取测试正文，不改状态 |
| 4 | report emitter / ITEM-01 | canonical rows → bounded, redacted, byte-stable report | 只写 stdout/CI log |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Validate frozen Core scope and the three closed requirement sections as exact sets.
- **RESP-02** Prove every required row through current documents, implementation paths and same-revision validation results.

### 必须实现的机制

- **MECH-01** Profile 必须 schema-valid 且 `status=frozen`，否则不进入 row evaluation。
- **MECH-02** 按 Contract 的 frozen section/row algorithm 从 requirements §6.3/§6.5/§6.10 提取 exact 70 reviewed rows；双向比较 missing、extra、duplicate、digest drift 与 Core disposition。
- **MECH-03** 每个 Core requirement 必须唯一解析到 current owner Item、至少一个 CTR、一个 BEH、非 `incomplete` 的 Work Order、实现路径及至少一条同一 Git revision 的 `passed` 必跑命令。真实 Host/consumer 要求必须运行相应真实检查，Mock 不能替代。
- **MECH-04** `StrategyCoreGateInput/1` 必须绑定同一 frozen profile digest、exact nine-slot partition、strategy fingerprint 与可重算 input digest。
- **MECH-05** Report 按 requirement/source row key code-unit 排序，只含安全 refs、revision、argv、state 和 stable code；重复输入必须 byte-stable。
- **MECH-06** 只暴露两个同步 pure seam：`validateCapabilityCoverageSpec` 与 `verifyCapabilityCoverage`。CLI 只做固定相对路径读取、digest、调用 pure seams 和输出结果。

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unvalidated | schemas、digests、frozen state、Git revision valid | loaded | exact source snapshots；canonical profile |
| loaded | exact sets reconciled | evaluated | one row per requirement/source row |
| evaluated | every required direct check is passed | passed | report byte-stable；zero truth writes |
| loaded/evaluated | any required check missing, failed or not run | blocked | exact stable gap code |
| unvalidated | invalid or drifted input | failed | no partial pass report |

### 禁止替代实现

- **NO-01** Do not use broad test/example labels, path existence or status files as a passing validation result.
- **NO-02** Do not mutate or regenerate any truth source from the verifier.
- **NO-03** Do not widen Core from Full Matrix or shrink enabled-module checks.
- **NO-04** Do not introduce a second manifest, signature chain, reviewer role or artifact store.

## 5. Contract

### CTR-ITEM-01-009

- **Surface：** exact capability coverage conformance engine / Core gate
- **输入 / 输出：** `gateProfile=runtime-1.0-core` 读取 frozen profile、requirements snapshots、reviewed mapping、current Item/CTR/BEH/WO、implementation paths、Git revision、`GovernanceValidationResult[]` 与 `StrategyCoreGateInput`，输出逐 requirement/source-row direct-check state；不读取 Full Matrix 扩大 Core，也不用 Core 缩减已启用模块检查
- **稳定错误：** `CAPABILITY_COVERAGE_INPUT_INVALID`、`CAPABILITY_COVERAGE_SPEC_INVALID`、`CAPABILITY_SCOPE_DRIFT`、`CAPABILITY_OWNER_MISSING`、`CAPABILITY_CONTRACT_MISSING`、`CAPABILITY_BEHAVIOR_MISSING`、`CAPABILITY_WORK_ORDER_MISSING`、`CAPABILITY_IMPLEMENTATION_MISSING`、`CAPABILITY_VALIDATION_NOT_PASSED`、`GIT_REVISION_MISMATCH`、`CORE_RELEASE_PROFILE_NOT_FROZEN`、`CORE_RELEASE_PROFILE_INVALID`
- **Mock / 消费方：** reviewed Core fixtures；CI、M8 Core release owner；真实 Host/consumer 命令在对应环境直接运行
- **版本：** report/profile/spec schema `1`；Core Profile、row-key 或 required validation 语义变化必须 governance/security review

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-016` Capability coverage / Core fail closed | M8 gate 读取 schema-valid frozen profile、requirements snapshots、reviewed fixture、current Item/CTR/BEH/WO/code、same-revision validation results 与 `StrategyCoreGateInput`；并行或重复运行同一输入 | 仅 exact Core ID set、valid strategy projection 且每个 required direct check=`passed` 时产生 deep-frozen byte-stable pass report；缺/多/重复/unknown/non-P0、scope drift、wrong revision、命令失败/未运行、broad label 或 Mock 替代真实 Host 均 fail；失败不改任何真相源且不泄正文、绝对路径或 secret |

**允许修改**

- `packages/sdk/test/fixtures/item-01/capability-coverage-v1.json` (create_or_modify)
- `packages/sdk/test/governance/capability-coverage.test.ts` (create_or_modify)
- `scripts/verify-capability-coverage.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/**`：执行期间只读
- `docs/items/ITEM-01-repository-governance/roadmap.md`：状态由主 Session 维护
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部 Runtime 依赖
- 不得写独立治理清单、任务分派包、验收归档目录或额外 Runtime/testing export

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Core profile 是 draft、schema invalid 或 exact requirement set 错误。 | Row evaluation 前 fail。 |
| `CASE-02` | Reviewed source row missing、extra、duplicate 或 digest drift。 | `CAPABILITY_SCOPE_DRIFT` / spec error。 |
| `CASE-03` | 任一需求缺 owner、CTR、BEH、可执行 WO 或 implementation path。 | 仅该 row 标记 exact gap；overall fail。 |
| `CASE-04` | 必跑命令 failed/not_run、来自其他 Git revision，或只有 broad label。 | `CAPABILITY_VALIDATION_NOT_PASSED` / `GIT_REVISION_MISMATCH`。 |
| `CASE-05` | 真实 Host/consumer 门只有 Mock 或 fixture。 | Fail；不得升级为 pass。 |
| `CASE-06` | Strategy input profile/digest/slot/fingerprint/inputDigest 不一致。 | Row evaluation 前 `CAPABILITY_COVERAGE_INPUT_INVALID`。 |
| `CASE-07` | 输入顺序变化但语义等价。 | Report bytes、row order 与 digest 相同。 |

### Definition of Done

- [ ] **DOD-01** Frozen Core scope 和 70 条 reviewed source rows exact reconcile，无 missing/extra/duplicate/drift。
- [ ] **DOD-02** 每个 required Core row 都有 current owner/CTR/BEH/WO/code 和 same-revision passed command。
- [ ] **DOD-03** StrategyCoreGateInput 绑定 current profile 与 exact nine-slot partition；任何 stale/invalid input 零 truth-source write。

### 必跑命令

- **VAL-ITEM-01-008** `corepack pnpm exec vitest run packages/sdk/test/governance/capability-coverage.test.ts` (cwd `.`, timeout 180s, exit 0)

## 8. 失败与恢复

- 开始前确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 实现或测试失败时保留可检查 diff，不伪造 pass，也不改需求或删断言。
- 崩溃或输出不确定时重读同一 Git revision 的输入；无法证明结果就返回 failed，不自动复用旧结果。
- 若必须改变 public/Port Contract、状态机、安全、恢复语义或文件 owner，停止实现并先修订设计。

## 9. 开工顺序

1. 先确认页首 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 与本页 inputs 已完成。
3. 只修改允许清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败按第 8 节处理。
5. 输出改动摘要、命令结果和未决项；通过普通代码审查后由 owner 更新状态。
