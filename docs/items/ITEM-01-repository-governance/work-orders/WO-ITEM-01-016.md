# WO-ITEM-01-016 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-016` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M9` |

## 1. 功能与目标

M9 release owner 可以得到一份不可被 Core 缩表的 460-row Full Capability Matrix：208 个 current P0、四个真实消费者和 Nexus 248 个 exact feature disposition，都由各自唯一真相源和 current direct checks 证明。

**本次交付：** 从 requirements v1.10 §5 机械派生 303 个功能需求及 208 个 P0；逐项检查 owner/CTR/BEH/WO/code/test，并直接运行 four-consumer 与 Nexus audits，生成 `208 + 4 + 248 = 460` 行 fail-closed report。

## 2. 必要背景与系统边界

Core gate 只证明冻结的最小 profile；它不能替代完整 P0 closure、消费者迁移或 Nexus disposition 审计。Full Matrix 读取 current requirements、Item docs、代码/测试、consumer source lock 与 Nexus disposition，不维护另一份完成状态。

**上游事实**

- `WO-ITEM-01-013` 提供六领域 AC-5/AC-13 E2E 与 restart checks。
- `WO-ITEM-01-014` 提供 Core direct-check report；它只是 predecessor，不是 P0 allowlist。
- `CTR-ITEM-30-014` 定义四消费者 cutover truth。
- `consumer-source-lock.json` 拥有四消费者 exact revision/import/scenario/CTR/BEH；`nexus-feature-disposition.yaml` 拥有 248 个 exact NX ID/disposition。

**下游消费者**

- 本 report 是 M9 release decision input，但本任务不 publish。

**不做**

- 不读取 Core Profile、fixture 或旧 count 作为 current P0 allowlist。
- 不修改 requirements、Item docs、consumer lock、Nexus disposition、代码、测试或 roadmap。
- 不把 unavailable、failed、not_run、旧 Git revision 或 broad label 当 pass。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | current P0 derivation / ITEM-01 | requirements v1.10 §5 raw bytes → 303-row inventory、208-P0 exact set、digest | pure parser；无手工 allowlist |
| 2 | direct truth loader / ITEM-01 | Item/WO bytes、implementation paths、same-revision validation results、consumer lock/WO projections/audits、Nexus bytes/WO/audits → closed canonical input | 只读；无效即停止 |
| 3 | matrix reconciler / ITEM-01 | 208 P0 rows + 4 consumer rows + 248 NX rows → exactly 460 statuses | pure exact-set comparison |
| 4 | report emitter / ITEM-01 | canonical rows → bounded redacted report | 只写 stdout/CI log |
| 5 | release workflow | passing report + normal review → allow/block publish | 本任务不 publish |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Mechanically derive the complete current P0 set and close every row through current owner/Contract/Behavior/WO/code/test.
- **RESP-02** Require exact closure for all four consumer roles and all 248 Nexus feature IDs in the same report.

### 必须实现的机制

- **MECH-01** Parse only requirements v1.10 §5 with the Contract algorithm; require exactly `303={P0:208,P1:84,P2:11}` unique rows, code-unit-sort 208 P0 IDs and hash IDs joined by LF.
- **MECH-02** For each P0, read current Item/CTR/BEH/WO and implementation path; require a non-`incomplete` WO and same-Git-revision required commands in `passed` state. Real Host requirements must use real Host commands.
- **MECH-03** Validate exact consumer role set `collision/elsewhere/flyleaf/pocket-museum` and reviewed two-WO mapping. Each pair's CTR/BEH union must equal its lock row, each direct check must pass, and `audit-consumer-source-lock.rb` must pass for the locked revision/imports.
- **MECH-04** Validate the frozen Nexus disposition raw digest and exactly 248 unique sorted NX IDs; require current `WO-ITEM-30-003` projection and Nexus audit commands to pass. P1/P2/OUT rows prove disposition/source identity only, not implementation.
- **MECH-05** Emit exactly 460 rows in category order `requirement → consumer → nexus`, then code-unit rowKey order. Report includes safe refs/digests/states/codes only and is deep-frozen/byte-stable.
- **MECH-06** Expose exactly three synchronous pure seams: `deriveCurrentP0Requirements`, `validateFullCapabilityMatrixSpec`, `verifyFullCapabilityMatrix`. CLI only reads fixed relative inputs, projects closed WO fields, calls seams and writes stdout/CI results.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unvalidated | requirements/docs/lock/disposition/check inputs valid | loaded | 208 P0；4 roles；248 NX IDs |
| loaded | exact categories reconcile | evaluated | exactly 460 unique rows |
| evaluated | all required direct checks passed | passed | report digest byte-stable |
| loaded/evaluated | any row missing, failed, not_run or revision-drifted | blocked | exact stable gap code；zero input mutation |
| unvalidated | schema/count/digest invalid | failed | no partial pass report |

### 禁止替代实现

- **NO-01** Do not use Core Profile, fixture allowlist or a prior P0 list to shrink current requirements.
- **NO-02** Do not use path existence, Mock, broad label or old test result as a passing direct check.
- **NO-03** Do not replace consumer source lock with mutable HEAD discovery or exact NX IDs with counts/prefixes.
- **NO-04** Do not create a parallel manifest/reviewer/signature/artifact store or publish a package.

## 5. Contract

### CTR-ITEM-01-011

- **Surface：** Full Capability Matrix release gate
- **输入 / 输出：** current requirements v1.10 §5、current Item/CTR/BEH/WO/code/test、Git revision、consumer lock/eight WO projections/direct audits、Nexus disposition/current WO/direct audits → `208 P0 + 4 consumers + 248 Nexus = 460` row report；不用 Core Profile 缩表
- **稳定错误：** `FULL_MATRIX_INPUT_INVALID`、`FULL_MATRIX_SPEC_INVALID`、`FULL_MATRIX_P0_SET_MISMATCH`、`CAPABILITY_OWNER_MISSING`、`CAPABILITY_CONTRACT_MISSING`、`CAPABILITY_BEHAVIOR_MISSING`、`CAPABILITY_WORK_ORDER_MISSING`、`CAPABILITY_IMPLEMENTATION_MISSING`、`CAPABILITY_VALIDATION_NOT_PASSED`、`GIT_REVISION_MISMATCH`、`CONSUMER_SOURCE_LOCK_INVALID`、`CONSUMER_CUTOVER_COVERAGE_MISMATCH`、`CONSUMER_CUTOVER_CHECK_FAILED`、`NEXUS_DISPOSITION_SET_MISMATCH`、`NEXUS_DISPOSITION_CHECK_FAILED`、`FULL_MATRIX_REPORT_BOUNDS_EXCEEDED`
- **Mock / 消费方：** design-frozen exact fixture/mutation tests + current source/surface/consumer/Nexus audits；M9、ITEM-24/30 与所有 P0 owner
- **版本：** spec/report schema `1`；requirements version `v1.10`；P0 必须从 current requirements 机械派生

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-018` Full Matrix gate / no Core shrink | M9 gate 从 current requirements §5 机械派生 208 个 P0，读取 current Item/CTR/BEH/WO/code/test、四 consumer lock rows/八张 WO projections/direct audits 与 Nexus 248 IDs/disposition/direct audits | 仅 208 个 P0 的全部 direct checks、四消费者 exact target union 与 audits、Nexus exact set/current WO/audits 均 passed 时返回 460-row pass；source-lock drift、Core/旧 fixture 缩表、wrong revision、missing/failed/not_run check、缺/多/重复 NX 或 Mock 替代真实环境均 stable fail；相同语义输入 permutation 产生 byte-stable report，失败零 truth/publish 写入 |

**允许修改**

- `packages/sdk/test/fixtures/item-01/full-capability-matrix-v1.json` (create_or_modify)
- `packages/sdk/test/governance/full-capability-matrix.test.ts` (create_or_modify)
- `scripts/verify-full-capability-matrix.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`、`docs/product/architecture.md`、`docs/items/**`：执行期间只读
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现不顺带改状态
- `/Users/yijunwang/code/adeptify/**`：只读参考，不能成为 Runtime 依赖
- consumer-owned lifecycle、产品 UI、public/Port Contract、未登记 vendor-in
- 不得写独立治理清单、任务分派包、验收归档目录或 publish

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Current P0 不在 fixture，或 requirements count 不是 303/208/84/11。 | Exact-set fail；不复用旧 count/Core list。 |
| `CASE-02` | Core report pass，但某个 non-Core P0 缺 owner/CTR/BEH/WO/code/test。 | Full Matrix 对 exact row fail。 |
| `CASE-03` | Consumer role 缺失、revision drift、target CTR/BEH union 不等或 audit fail。 | 该 consumer row 以 exact code fail。 |
| `CASE-04` | Nexus 只有 247 行、重复 ID、prefix range、digest drift 或 audit fail。 | Exact-set/check fail，即使 aggregate count 看似接近。 |
| `CASE-05` | Required command failed/not_run、来自不同 Git revision，或真实 Host 被 Mock 替代。 | Direct-check fail；overall fail。 |
| `CASE-06` | 输入排列变化但语义相同。 | 460 行 order、report bytes 与 digest 相同。 |
| `CASE-07` | Output 将 requirement/consumer/Nexus 任一类截断、重复或多出。 | `FULL_MATRIX_REPORT_BOUNDS_EXCEEDED`；不得产生假 pass。 |
| `CASE-08` | Consumer lock audit 与两张 reviewed WO projection 不一致。 | `CONSUMER_SOURCE_LOCK_INVALID` 或 `CONSUMER_CUTOVER_COVERAGE_MISMATCH`。 |

### Definition of Done

- [ ] **DOD-01** Requirements parser exact 得到 303 IDs、P0 208/P1 84/P2 11；matrix 含每个 current P0 的 direct checks。
- [ ] **DOD-02** 四消费者 exact two-WO target union + source-lock audit passed；248 Nexus IDs 绑定 current disposition/WO/audits。
- [ ] **DOD-03** Report 恰好 460 unique rows；等价输入 byte-stable；任何运行都不改 truth 或 publish。

### 必跑命令

- **VAL-ITEM-01-010** `corepack pnpm exec vitest run packages/sdk/test/governance/full-capability-matrix.test.ts` (cwd `.`, timeout 600s, exit 0)
- **VAL-ITEM-01-011** `ruby scripts/migration/audit-consumer-source-lock.rb` (cwd `.`, timeout 120s, exit 0)
- **VAL-ITEM-01-012** `ruby scripts/migration/audit-adeptify-sdk-surface.rb` (cwd `.`, timeout 120s, exit 0)

## 8. 失败与恢复

- 开始前确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 实现或测试失败时保留可检查 diff，不伪造 pass，也不改需求或删断言。
- 崩溃或输出不确定时重读同一 Git revision 的 inputs；无法证明结果就返回 failed，不自动复用旧结果。
- 若必须改变 public/Port Contract、状态机、安全、恢复语义或文件 owner，停止实现并先修订设计。

## 9. 开工顺序

1. 先确认页首 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 与本页 inputs 已完成。
3. 只修改允许清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败按第 8 节处理。
5. 输出改动摘要、命令结果和未决项；通过普通代码审查后由 owner 更新状态。
