# WO-ITEM-01-013 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-013` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M7` |

## 1. 功能与目标

一个从发布 tarball 安装的真实 consumer 能按 Character→Memory→Skill→Tool/MCP→Artifact 的顺序完成一次端到端运行，并在进程重启后用 exact refs 重连而不重复外部副作用。

**本次交付：** 交付 Character→Memory→Skill→Tool/MCP→Artifact 单一 clean-tarball E2E integration root 与 restart evidence。

## 2. 必要背景与系统边界

单领域测试无法证明六个领域共享同一 Runtime、Effect owner、ref identity 与恢复语义；必须等六条公开/TestKit链完成后，用一个 integration root 关闭 AC-5/AC-13。

**系统位置：** ITEM-01 只拥有 five-domains 的 package、root composition、E2E test 与验证器；各领域的 schema、repository、handler、public facade 和 TestKit 仍由 ITEM-14/18/19/20/21/23 独占。

**上游已冻结事实**

- WO-ITEM-01-012 提供 clean-tarball、public-import 与 App adapter composition模式。
- WO-ITEM-14-009-A、18-010-A、19-011-A、20-010-A、21-010-A、23-017-A 是六个领域当前 P0 public/TestKit completion终点。
- Memory fragment 仅由 ITEM-19 写 examples/five-domains/src/memory.ts，Artifact fragment 仅由 ITEM-23 写 examples/five-domains/src/artifact.ts；其余领域没有另一个 fragment文件，root 必须从公开 facade 编排。
- Work Order contractCoverage 已冻结65个exact CTR ID、七张terminal predecessor与FiveDomainSpec/1；执行者不得把contract.md whole-file当成可自行选择的接口菜单。
- 唯一public operation order是characters.create→resolveExecutor→memory.create→query→skills.register→MCP create/connect/refreshTools→tools.execute→Artifact harvest/confirm→runtime.reattach；MCP没有root-owned raw invoke旁路。

**下游消费者**

- WO-ITEM-01-016 只在本 E2E 与 Core gate 都 accepted 后运行 Full Capability Matrix。

**不做**

- 不创建或修改 Character/Memory/Skill/Tool/MCP/Artifact repository、handler、schema 或 domain-owned fragment。
- 不复刻 Nexus Admin、UI、路由、view-model、repository 或产品 DTO。
- 不允许 Tool/MCP 绕过 Effect/Policy/Approval/Host，也不以进程内 Mock 证明 crash durability。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | five-domains clean root<br>ITEM-01 | accepted tarball, exact domain refs and root manifest → validated public facade composition | root may compose only; no domain repository access |
| 2 | Character and Memory facades<br>ITEM-18/19 | character definition/binding and explicit memory mutation/query → characterRef, memoryRef and bounded recall | Memory writes are explicit and single-owner |
| 3 | finite Skill facade<br>ITEM-20 | exact skillRef/version and recalled context refs → finite execution plan and declared effects | Skill does not execute raw Host effects |
| 4 | Tool/MCP application path<br>ITEM-14/21 plus shared Effect owner | declared tool/MCP effect and policy context → attempt/effect receipt or reconciliation_required | prepare → policy/approval → execute → receipt; no bypass |
| 5 | Artifact intake/confirm<br>ITEM-23 | harvest candidate and exact upstream refs → artifactRef and confirmation receipt | Artifact repository is the unique write owner |
| 6 | restart/reattach harness<br>ITEM-01 integration test | durable exact refs and crash schedule → reattached terminal projection without duplicate effect | clean process only reads public APIs and receipts |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Compose the six accepted public facades into one clean-tarball root without taking ownership of any domain implementation.
- **RESP-02** Carry exact versioned refs from Character through Memory, Skill, Tool/MCP and Artifact, then reattach after a clean restart.

### 必须实现的机制

- **MECH-01** Require the exact 65-CTR set and seven current accepted predecessor identities frozen in the Work Order and reject missing, extra, wrong-version, wrong-revision, wrong-state or wrong-digest input before install.
- **MECH-02** Import every SDK symbol through published root/subpath exports and consume only ITEM-19 memory.ts and ITEM-23 artifact.ts as domain-owned fragments.
- **MECH-03** Route Tool and MCP work through the canonical shared Effect/Policy/Approval/Attempt pipeline and bind the resulting receipt ref.
- **MECH-04** Run all four frozen crash windows, persist only public exact refs and durable receipts needed by a distinct clean reattach process, and verify the post-dispatch window enters reconciliation_required without a second dispatch.
- **MECH-05** Use explicit Memory mutation and explicit Artifact harvest/confirm; no implicit write is permitted during recall or projection.
- **MECH-06** Execute the exact 12-operation order; MCP create/connect/refresh only discovers the MCP Tool, and the actual invocation must enter ITEM-14 tools.execute before Artifact harvest/confirm.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| root_uninitialized | all exact contracts and package identity valid | composed | public facades only<br>domain owners unchanged |
| composed | Character/Memory/Skill sequence completes | effect_prepared | exact refs bound<br>Memory writes explicit |
| effect_prepared | policy/approval and Tool/MCP execution | effect_receipted | single attempt/effect owner<br>terminal or reconciliation state durable |
| effect_receipted | Artifact harvest and confirm | artifact_confirmed | Artifact unique writer<br>upstream refs retained |
| artifact_confirmed | process restart and exact-ref reattach | reattached | no duplicate effect<br>terminal truth unchanged |
| effect_prepared | crash with unknown outcome | reconciliation_required | no automatic replay |

### 禁止替代实现

- **NO-01** Do not create root-owned domain repositories, handlers, schemas, fragments, generic Record DTOs or fake facades.
- **NO-02** Do not call Tool or MCP adapters, transports or raw commands directly from the integration root.
- **NO-03** Do not auto-replay an effect after crash when the durable outcome is unknown.
- **NO-04** Do not include Nexus UI/Admin/view-model or product-specific DTOs.
- **NO-05** Do not treat the synthetic pure-seam contract test as proof of real tarball installation, process isolation, Host/Effect durability or accepted predecessor evidence.

## 5. Contract

### CTR-ITEM-01-008

- **Surface：** five-domain integration owner
- **输入 / 输出：** `validateFiveDomainSpec → deriveFiveDomainPlan → verifyFiveDomainTrace` 绑定 exact package/65 CTR/7 accepted predecessors/12 operations/4 crash windows，真实 CLI 再执行 external clean-process E2E
- **稳定错误：** `FIVE_DOMAIN_SPEC_INVALID`、`FIVE_DOMAIN_CONTRACT_MISSING`、`FIVE_DOMAIN_PREDECESSOR_EVIDENCE_INVALID`、`FIVE_DOMAIN_PACKAGE_IDENTITY_MISMATCH`、`FIVE_DOMAIN_OWNER_VIOLATION`、`FIVE_DOMAIN_EXACT_REF_INVALID`、`FIVE_DOMAIN_MEMORY_MUTATION_INVALID`、`FIVE_DOMAIN_EFFECT_BYPASS`、`FIVE_DOMAIN_DUPLICATE_EFFECT_FORBIDDEN`、`FIVE_DOMAIN_REATTACH_INVALID`、`FIVE_DOMAIN_E2E_FAILED`、`FIVE_DOMAIN_TIMEOUT`、`FIVE_DOMAIN_CANCELLED`、`FIVE_DOMAIN_RECEIPT_INVALID`、`FIVE_DOMAIN_CLEANUP_FAILED`
- **Mock / 消费方：** design-frozen pure/mutation 验收测试 + domain TestKits + real clean-process aggregate E2E；AC-5/AC-13
- **版本：** spec/plan/receipt schema 1；operation/owner/ref/effect/crash semantics变化需跨 Item contract/recovery review；domain schemas remain owned by Items 14/18～21/23

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-015` Five-domain E2E / crash recovery | external clean root 按exact 12-operation sequence注册/resolve Character，显式create/query Memory，register finite Skill，create/connect/refresh MCP，将MCP tool汇入Tool broker execute，Harvest/confirm Artifact，并在四个crash window分别重启/reattach | 65 CTR与7 predecessor identity preflight后才物化；全部ref exact且无latest；Memory query零写；MCP无raw dispatch；Effect固定`prepare→policy→approval→execute→receipt`且dispatch最多1次；unknown outcome=`reconciliation_required`零autoreplay；clean process只靠refs/receipts得到同terminal truth；Artifact仍唯一writer；root无repository/handler/schema；同输入byte-stable bounded receipt关闭AC-5/AC-13 |

**允许修改**

- `examples/five-domains/package.json` (create_or_modify)
- `examples/five-domains/src/main.ts` (create_or_modify)
- `examples/five-domains/test/e2e.test.ts` (create_or_modify)
- `examples/five-domains/tsconfig.json` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/five-domains-e2e-v1.json` (create_or_modify)
- `scripts/test-five-domains.mjs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不写各领域 fragment/repository/handler；不复刻 Admin；MCP/Tool无旁路；无Nexus UI/产品DTO

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | One required domain contract ID, version, digest or accepted predecessor is missing. | Reject before materialization with FIVE_DOMAIN_CONTRACT_MISSING. |
| `CASE-02` | Root imports a deep path or writes a domain-owned fragment/repository. | Reject with FIVE_DOMAIN_OWNER_VIOLATION and relative owner/path evidence. |
| `CASE-03` | Memory recall or context projection attempts an implicit mutation. | Fail the scenario without producing a new memoryRef. |
| `CASE-04` | Tool or MCP is invoked outside the shared Effect/Policy/Attempt path. | Reject before adapter execution and produce no success receipt. |
| `CASE-05` | Crash occurs after dispatch but before terminal receipt is provable. | Restart enters reconciliation_required and does not replay automatically. |
| `CASE-06` | Reattach uses mutable latest or a different version of any ref. | Reject exact-ref mismatch; do not silently resolve a replacement. |
| `CASE-07` | The reattach process is not distinct, terminal truth drifts, duplicateEffectCount is non-zero, or cleanup cannot be proven. | Reject with FIVE_DOMAIN_REATTACH_INVALID or FIVE_DOMAIN_CLEANUP_FAILED and produce no passed receipt. |

### Definition of Done

- [ ] **DOD-01** The clean root composes all six accepted public contracts and completes Character→Memory→Skill→Tool/MCP→Artifact using only public exports and correct owners.
- [ ] **DOD-02** Crash and clean-process restart preserve exact refs and durable truth, reject mutable-latest resolution and never duplicate an unknown external effect.

### 必跑命令

- **VAL-ITEM-01-007** `node scripts/test-five-domains.mjs --fixture FX-ITEM-01-011` (cwd `.`, timeout 900s, exit 0)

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
