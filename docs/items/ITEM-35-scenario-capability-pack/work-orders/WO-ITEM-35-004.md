# WO-ITEM-35-004 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。跨 registry 生命周期没有原子事务，当前 delegate receipts、pack store与多 pack selection Contract 未冻结，不能实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-004` |
| 主题 | `acceptInstall`、`enable`、`disable`、`uninstall` 与 reconciliation 编排 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

Item 只冻结了“部分失败不能称 enabled、unknown 进入 reconcile、旧 Run 不漂移”的原则，没有冻结 pack snapshot/lifecycle DTO、selection scope、跨 pack冲突、delegate执行/撤回顺序、receipt journal或reconcile command。ITEM-06也没有 scenario-pack command/query/store注册，所有 foreign mutation services均未实现。

**解除阻塞的精确条件：** WO-001–003 accepted；ITEM-35 冻结 pack durable owner、state machine、CAS/idempotency、selection/precedence、delegate order/ownership ledger、known/unknown分类与reconcile surface；每个 delegate owner提供accepted mutation/status receipts。

## 1. 功能与目标

实现可审计的 pack lifecycle：显式接受未过期 intent，先建立不可用的 pack record，再逐 owner激活；只有所有 required delegate receipt均证明成功，才把 pack CAS为 enabled。Disable/uninstall阻止新 resolution并只撤回本 pack拥有的bindings；无法证明结果时进入 reconciliation required，绝不伪装成功或自动重放。

用户结果是“装包/启用/切换/卸载”在崩溃、并发和部分失败下仍有真实状态；已冻结 Run继续使用原 snapshot，新 Run只用明确选中的 committed pack truth。

## 2. 必要背景与系统边界

- ITEM-35 是 pack record与orchestration journal唯一 writer；foreign entity由各 Item唯一 writer。
- Plugin/Character/Skill/Hook/MCP/Tool/Prompt/Memory/strategy可能被多个 pack或App直接引用；uninstall不得删除共享资源。
- enable不是跨 repository ACID。必须区分 pack record commit、各 delegate activation、enabled CAS。
- Pack不能创建第二 Effect/Policy/Host/TaskBoard/Run状态机；每个真实副作用仍走原 owner安全链。
- Plan配置只影响新 resolution/ingest；批准前 write/command/Tool network仍为0。
- “切换场景”到底是 Runtime/owner全局唯一 active、Session binding还是每次 Start exact selection，当前未冻结；在此决策前不能写 resolver或冲突规则。

## 3. 架构位置与调用链

```text
acceptInstall(intent ref + expected fingerprints + key)
  → revalidate source/intent/policy/capability/delegate plan
  → ITEM-35 CAS pack = installed-disabled（候选词汇）
  → return pack snapshot/receipt；不隐式 enable

enable(pack exact ref + expected revision + key)
  → claim lifecycle lease/fence
  → activate delegates in frozen order, record each owner receipt
  → all required known-success → CAS enabled + outbox
  → known failure → disabled + failure receipt
  → unknown → reconciliation-required + no auto retry

disable/uninstall
  → first block new selection
  → detach only ledger-owned bindings in reverse frozen order
  → preserve shared resources and frozen Runs
  → CAS disabled/uninstalled or reconciliation-required
```

### 单一 owner表

| State/fact | Writer | ITEM-35可做什么 |
|---|---|---|
| pack snapshot/revision/lifecycle ledger | ITEM-35 | create/CAS/tombstone/query |
| strategy descriptor/resolution | ITEM-01 | request/read receipt only |
| Character/bindings | ITEM-18 | call accepted use-case，store receipt ref |
| Plugin/Skill/Hook/MCP/Tool | ITEM-22及各域 | call accepted use-case，store attachment receipt ref |
| prompt/context | ITEM-11 | bind accepted refs only |
| Memory/refine | ITEM-19/34 | bind policy refs only；不写 Memory entry |
| Plan/Board/mode | ITEM-09/07 | new resolution消费；不由 lifecycle直接写 Board/Run |
| Policy/Effect/Host | ITEM-12/10/Host | 始终原链执行；pack无 override |

## 4. 技术逻辑

### 必须冻结的生命周期最小语义

- 必须存在“已安装但未启用”、“已启用”、“已禁用”、“已卸载 terminal”、“需要对账”五类可观察事实；exact string与合法 transitions待 Contract重签。
- 每个 mutation输入必须绑定 exact pack ref、expected pack revision、idempotency key、current intent/ledger fingerprint与AbortSignal/deadline。
- Pack semantic version与registry revision必须分离；更新/重装/同id新版本关系尚待冻结，不能解析 latest。
- Delegate ledger逐项保存 section/role/action、target exact ref、prepare/activation/deactivation receipt refs、known outcome和fingerprint；不能保存 handler/secret/body。
- Enable order必须 deterministic；disable/uninstall使用与创建ledger绑定的逆向撤回，不重新按 current manifest发现。
- Same key+same fingerprint replay原 mutation receipt；same key+changed action/ref/revision/plan冲突。
- Lifecycle lease/CAS确保一个 writer；失去 lease/fence后不再 dispatch任何 delegate。

### 多 pack选择 blocker

在实现前 ITEM-35/07必须选择且只冻结一种 public truth：

1. Start/Runtime 显式 exact pack snapshot/binding；或
2. owner/runtime/session上有可CAS的 active selection。

无论选择哪一种，都必须定义多个 enabled pack是否组合、冲突field winner、permission只收紧、content shared attachment、disable竞态与 frozen receipt。不得以“最后 enable者获胜”或 name/latest作为默认。

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/src/scenario-pack/domain/lifecycle.ts`
- `packages/sdk/src/scenario-pack/application/lifecycle-service.ts`
- `packages/sdk/src/scenario-pack/application/reconcile.ts`
- `packages/sdk/src/scenario-pack/ports/pack-store.ts`
- `packages/sdk/src/scenario-pack/ports/lifecycle-journal.ts`
- `packages/sdk/test/item-35/lifecycle.test.ts`
- `packages/sdk/test/fixtures/item-35/lifecycle-v1.json`

### 永久 denylist

- foreign repositories、direct registry maps、Host/Policy/Effect/Board/Run stores
- source code owned by ITEM-01/07/09/10/11/12/14/15/18/19/20/21/22/34
- package/export/lock、`node_modules`、product docs、其他 Item docs

## 5. Contract

### CTR-ITEM-35-003（待闭合）

- **Surface：** `acceptInstall` + `enable`，各自必须是显式 command，prepare intent不是隐式 authority。
- **输入 / 输出：** exact input/output DTO尚未定义；必须产出 immutable pack snapshot、mutation receipt、ordered delegate receipt refs与replayed flag。
- **稳定错误：** `SCENARIO_PACK_REQUIREMENT_UNAVAILABLE`、`SCENARIO_PACK_DELEGATE_FAILED`、`SCENARIO_PACK_REVISION_CONFLICT`、`SCENARIO_PACK_RECONCILIATION_REQUIRED`；intent expired/hash/key/state/lease errors仍待闭集。
- **Mock / 消费方：** App管理面、WO-005 queries、WO-007 scripted crash kit；schema/lifecycle目标 `1`。
- **版本：** state/selection/order/unknown/replay/shared ownership变化均为 breaking/security review。

### CTR-ITEM-35-004（待闭合）

- **Surface：** `disable` + `uninstall` + internal reconciliation。
- **输入 / 输出：** exact pack revision + ledger fingerprint → safe mutation receipt；只移除本 pack attachment/binding并保留 frozen Runs/shared resources。
- **稳定错误：** 同上，加 not-found/in-use/state-invalid是否独立 code待 Contract冻结。
- **Mock / 消费方：** App切换/卸载、recovery worker；不得公开 repository/reconcile write authority给普通 consumer。
- **版本：** uninstall terminal、frozen-run、cleanup ownership或reconcile权限变化为 breaking。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | accept→enable所有 delegates成功 | 先 installed-disabled，后唯一 enabled revision；完整 ledger/receipt |
| 负向 | expired/drifted intent、stale revision、hard deny | pack/delegate writes=0或保持既有 disabled；不 enabled |
| 部分失败 | 前N个 known success、N+1 known failure | pack不 enabled；已应用facts如实记录；只按 frozen cleanup policy处理 |
| unknown | dispatch后无 durable receipt | reconciliation-required；后续 delegate/auto retry=0 |
| disable | 新 Start与disable竞态 | 要么新 Start完整冻结旧 enabled snapshot，要么明确不可选；无半 profile |
| uninstall | shared Skill/Character/Plugin binding | 只移除ledger-owned attachment；shared entity/其他 pack保持 |
| 并发 | enable/disable/uninstall同 expected revision | 只有一个 CAS winner；失败者revision conflict |
| 崩溃 | pack commit、每个 delegate、enabled CAS、outbox各 kill window | 重启读取journal/owner status；不双激活、不伪成功 |
| 安全 | pack要求关闭 hard deny/system-tooling/Exit Plan | 所有 delegate/Host/Run dispatch=0；状态不 enabled |

## 7. 验收

### 验收矩阵

- `CASE-001`：accept与enable分离、happy ledger、exact replay/conflict。
- `CASE-002`：每个 delegate位置的 known fail/unknown/cancel/timeout。
- `CASE-003`：每个 commit/outbox kill window与restart reconcile。
- `CASE-004`：enable/disable/uninstall/update并发CAS与lease loss。
- `CASE-005`：shared dependency、in-use frozen Run、新 Start selection。
- `CASE-006`：hard boundary/Plan write计数/secret-path-stack redaction。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/lifecycle.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/domain/lifecycle.ts packages/sdk/src/scenario-pack/application/lifecycle-service.ts packages/sdk/src/scenario-pack/application/reconcile.ts packages/sdk/src/scenario-pack/ports/pack-store.ts packages/sdk/src/scenario-pack/ports/lifecycle-journal.ts packages/sdk/test/item-35/lifecycle.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

上述路径当前不存在，不能作为当前通过证据。

### Definition of Done

- [ ] pack state/identity/store/selection/ledger/delegate order与reconcile command已精确冻结。
- [ ] success、known fail、unknown、cancel、crash/restart、CAS/lease与shared-resource矩阵全绿。
- [ ] 任何 enabled snapshot都可由完整 owner receipts证明；自动重放与last-write-wins计数为0。
- [ ] 向 WO-005/007/008交付 exact lifecycle/query facts与public mutation DTO。

## 8. 失败与恢复

- blocker存在时不写 lifecycle source/store。
- known applied不是“可随意回滚”；只有owner提供幂等deactivate Contract且ledger匹配时才发撤回。
- unknown只读对账；无法归类保持 reconciliation-required并要求显式操作，不自动 retry/fallback。
- outbox可补发，但不得重做delegate mutation；frozen Run不可被update/delete改写。
- 若需要跨 repository事务、raw repository handle、silent latest或安全旁路，停止并回到 Contract review。

## 9. 开工顺序

1. WO-001/002/003 accepted，所有 delegate mutation/status receipts accepted。
2. ITEM-35/07冻结 multi-pack selection与新 Run binding；ITEM-35/06冻结 pack store与revision语义。
3. ITEM-35重签 state/error/lease/journal/ledger/reconcile/cleanup Contract。
4. 将候选路径变为 exact allowlist并改为 `ready/ready`；否则不得实现。
5. 实现并运行 §7全部命令；接受后 handoff WO-005/007/008。
