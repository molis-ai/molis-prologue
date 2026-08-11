# WO-ITEM-35-002 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。当前下游 application use-case signatures 与 activation/reconciliation receipts 均未实现或未接受，不能据本文猜造 Port。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-002` |
| 主题 | Scenario pack source 与跨域 delegate ports |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

ITEM-35 必须通过窄 application Port 委托 ITEM-01/22/18/11/19/34/09 等 owner，但这些 Item 当前实现 WO 全部 `incomplete/blocked`（ITEM-01 composition 相关 WO 为 `ready/blocked`），源码中也没有对应 services。Port 的 exact input/output/error/receipt 不能从文档中的相似类型反推。

**解除阻塞的精确条件：** 每个被消费 owner 接受一个可被 orchestration 调用的 prepare/activate/deactivate/status/reconcile application surface，并冻结 receipt identity、known/unknown outcome、idempotency、CAS、cancel 与 redaction；ITEM-35 再只投影这些 accepted signatures，不接 repository。

## 1. 功能与目标

定义 ITEM-35 application 层所需的最窄 ports：读取 inert pack source、查询 capability/strategy truth、预检并委托内容/Fleet/prompt/memory/Plan 配置、查询委托状态与对账。Ports 让 WO-003/004 编排，而不会让 ITEM-35 成为 Skill、Character、TaskBoard、Memory、Hook、MCP、Tool 或 strategy 的第二写 owner。

本任务不实现任何 adapter、registry mutation、Host I/O、Policy 求值、安装 reducer 或 public facade。

## 2. 必要背景与系统边界

- Source Port 只能接收 Host/Runtime 签发的 opaque source ref 或 ITEM-22 inert PackageDraft；不得接 raw path、URL、branch latest、credential 或 callback。
- Delegate Port 必须面向 application use-case，不得暴露 repository、transaction、registry map、loader handler 或 Host authority。
- `prepare` 只产生 bounded plan/diff/intent；`activate/deactivate` 必须返回 durable、可幂等重放且可对账的 receipt。
- ITEM-35 只写 pack record与 orchestration state；所有 domain entity 仍由原 owner 写。
- 跨 repository 不假装单一 ACID transaction。known partial 保持 disabled；unknown outcome 进入 reconciliation required，不自动重放。

## 3. 架构位置与调用链

```text
WO-003 inspect/prepare
  → ScenarioPackSourcePort（opaque、bounded、inert）
  → RequirementTruthPort（ITEM-01/Host read-only）
  → StrategyProfilePort（ITEM-01 read-only resolve）
  → Content/Character/Prompt/Memory/Plan delegate prepare
  → frozen delegate plan

WO-004 accept/enable/disable/uninstall/reconcile
  → 同一 delegate ports 的 mutation methods
  → 各 owner 的 durable receipts
  → ITEM-35 pack lifecycle CAS
```

### 必需 Port 能力与唯一 owner

| Port 能力 | 真正 owner | 最小输入事实 | 最小输出事实 | 当前状态 |
|---|---|---|---|---|
| source inspect/read | ITEM-22 package-source 或 App adapter | opaque ref、digest、limits、deadline | inert bounded bytes/resource ref、provenance、source fingerprint | ITEM-22 WOs blocked |
| capability truth | ITEM-01 + Host handshake | requested modules/Host capabilities、truth snapshot ref | available/unavailable exact rows + digest | ITEM-01 WO blocked |
| strategy profile/slots | ITEM-01 | profile id 或 exact slot refs + capability truth | exact strategy resolution receipt 或 unavailable | ITEM-01 WO-015 blocked |
| content contributions | ITEM-22，最终 15/20/21/14 | exact Plugin/contribution plan + key/fingerprint | prepare/activation/deactivation/reconcile receipt | 所有实现 blocked |
| Character Fleet | ITEM-18 | per-role accepted Character draft/ref + bindings | per-role exact Character refs/revisions/fingerprints + mutation receipts | ITEM-18 blocked |
| prompt assembly | ITEM-11 | exact recipe/material refs | availability/fingerprint/activation projection | ITEM-11 blocked |
| memory/refine | ITEM-19/34 | exact policy refs、narrowing | availability/activation projection | ITEM-19/34 blocked |
| Plan/assignment validation | ITEM-09 | planner/builder role refs + ingestion strategy/hints | validation/resolution facts only；不写 Board | ITEM-09 blocked |
| permission diff | ITEM-12 | requested narrowing + frozen ceiling | deny-first safe diff/receipt | ITEM-12 blocked |

## 4. 技术逻辑

### Port 设计规则

1. 每个 request 都由 Runtime 注入 owner scope；public/App 不能覆盖 owner/app/principal。
2. 每个 mutation request 必含 pack operation ref、delegate action id、idempotency key、input fingerprint、expected target revision（若有）、deadline/AbortSignal；exact 字段名待 owner Contract 接受后冻结。
3. 每个 receipt 至少可证明 delegate kind、target exact refs、action、known outcome、committed revision/fingerprint、replayed、safe error/cause ref；unknown 不得编码成 success。
4. `prepare` 与 `activate` 必须是不同方法/intent；prepare receipt 不能当 execution authority。
5. `deactivate/uninstall` 只移除本 pack 建立的 attachment/binding，不删除 shared entity；需要引用建立时 receipt/binding identity。
6. `status/reconcile` 只读取 owner truth并分类 `not_started | known_applied | known_not_applied | unknown`（最终词汇待冻结）；不能触发 mutation。
7. 列表排序、Port 调用顺序和 aggregate digest 必须由 ITEM-35 冻结；不能依赖 object key、registry insertion 或 promise completion order。

### 仍需决策但不得由实现者猜测

- 一个 inline contribution 是先由 ITEM-22 形成 Plugin，还是分别调用各 domain service；两条路径的 ownership 与 shared-resource卸载语义不同。
- Character draft 的实际类型是 ITEM-18 `CharacterDraft` 还是新的 accepted preset input；当前 `CharacterPresetDraft` 不存在。
- Prompt/material、memory policy、plan ingestion profile 是否有可安装/attach use-case；当前仅有诉求或 query surface。
- 多 pack 同时 enabled 时使用何种 exact selection key、冲突/precedence与 start-resolution绑定。
- delegate unknown outcome 的统一分类、重试权限与 reconciliation owner。

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/src/scenario-pack/ports/source.ts`
- `packages/sdk/src/scenario-pack/ports/capability-truth.ts`
- `packages/sdk/src/scenario-pack/ports/delegates.ts`
- `packages/sdk/test/item-35/delegate-ports.contract.test.ts`
- `packages/sdk/test/fixtures/item-35/delegate-port-v1.json`

### 永久 denylist

- 任一 foreign repository/store/registry、Host adapter、loader implementation
- ITEM-01 export/package/strategy implementation
- ITEM-09 Board reducer、ITEM-10 Effect/Pending、ITEM-12 Policy evaluator
- ITEM-14/15/18/19/20/21/22/34 implementation files
- product docs、其他 Item docs、package/lock、`node_modules`

## 5. Contract

### CTR-ITEM-35-002-P（待闭合）

- **Surface：** internal source/requirement/delegate application ports；不从 public subpath 导出 repository handles。
- **输入 / 输出：** exact shapes 尚待各 owner accepted Contract；冻结方向为 opaque bounded source、read-only truth、prepare intents、mutation receipts 与 read-only reconciliation facts。
- **稳定错误：** `SCENARIO_PACK_REQUIREMENT_UNAVAILABLE`、`SCENARIO_PACK_DELEGATE_FAILED`、`SCENARIO_PACK_RECONCILIATION_REQUIRED`；必须保留下游 safe `causeRef`，不得转储 raw error/stack。
- **Mock / 消费方：** WO-007 scripted adapters实现同一 ports；WO-003/004 是唯一内部消费者。
- **版本：** Port family `1` 候选；任一 owner/outcome/idempotency/reconciliation 语义变化都需 Contract review。

### Ownership Contract

- ITEM-35 不直接写 foreign state；delegate 调用次数必须可观察。
- ITEM-35 receipt 只能引用 owner receipt，不能伪造 Skill/Character/Policy/Host 成功。
- Mock 无 delegate 时必须 unavailable，不能把计划状态当已激活。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | 所有 owner prepare 返回确定 receipt | stable ordered delegate plan；mutation count=0 |
| 负向 | 缺 module/attachment/ref、owner mismatch、stale revision | fail closed；后续 delegate=0 |
| 边界 | source/rows/receipts 到 exact max 与 `max+1` | max 成功、`+1` 在调用下游前拒绝；bounds 待冻结 |
| 恢复 | activate dispatch 前 cancel | target mutation=0；可清理 staging |
| 恢复 | dispatch 后无 receipt | aggregate outcome unknown；仅 status/reconcile read；自动 retry=0 |
| 并发 | enable/disable/update 同 target revision | owner CAS 决胜；ITEM-35 不 last-write-wins |
| 安全 | delegate 试图返回 repository/secret/path/handler | schema reject；不进入 pack snapshot |
| 共享资源 | 两 pack 引用同一 Skill/Character | disable 一个只移除其 attachment/binding；另一个保持 |

## 7. 验收

### 验收矩阵

- `CASE-001`：每个 Port exact valid request/receipt roundtrip与 deep freeze。
- `CASE-002`：owner/ref/revision/fingerprint/key drift逐字段拒绝。
- `CASE-003`：prepare 不 mutation；activate/deactivate 调用各 owner 恰一次。
- `CASE-004`：cancel/timeout、known fail、unknown、status mismatch、reconcile no-write。
- `CASE-005`：repository/secret/path/stack/callback leakage 对抗。
- `CASE-006`：delegate completion permutation 仍产生同一 ordered aggregate。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/delegate-ports.contract.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/ports/source.ts packages/sdk/src/scenario-pack/ports/capability-truth.ts packages/sdk/src/scenario-pack/ports/delegates.ts packages/sdk/test/item-35/delegate-ports.contract.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

这些 source/test 路径当前不存在；blocker 未解除时不得运行后把缺文件解释为测试结果。

### Definition of Done

- [ ] 每个 Port 都绑定 accepted foreign surface/version，DTO 无 `unknown`/裸 `Record`/相似名猜测。
- [ ] prepare、mutation、status/reconcile 三类权限与 receipt identity 完全分离。
- [ ] owner、idempotency、CAS、cancel、unknown、redaction和shared-resource矩阵全部通过。
- [ ] 向 WO-003/004 交付 exact Port signatures、scripted fixture schema 与 delegate order。

## 8. 失败与恢复

- 当前任何 foreign use-case 未接受：保持 `incomplete/blocked`，零 source write。
- known failure 可按尚未执行的 frozen delegate plan停止/清理；不得把“补偿请求已发”当回滚成功。
- unknown outcome 只允许 read-only reconcile；只有明确的新用户/owner命令和冻结 Contract 才可 mutation。
- 如需 repository、raw registry、Host authority、secret value或跨 owner transaction，停止并请求 owner Contract 修订。

## 9. 开工顺序

1. WO-001 接受 exact manifest/identity/fingerprint Contract。
2. ITEM-01/09/11/12/18/19/22/34 各自接受本任务实际消费的 application use-case与 receipts。
3. ITEM-35 冻结 delegate route、order、shared-resource ownership、selection key和unknown/reconcile vocabulary。
4. 将候选路径改为 exact allowlist并把状态改为 `ready/ready`；否则不得创建 Port source。
5. 通过 §7 后把 exact Port/Test doubles 交给 WO-003/004/007。
