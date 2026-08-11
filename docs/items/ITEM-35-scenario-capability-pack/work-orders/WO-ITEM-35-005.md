# WO-ITEM-35-005 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。Pack snapshot/query DTO、cursor、selection truth 与 delegate explanation receipts 尚未冻结，当前不能实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-005` |
| 主题 | `get`、`list` 与安全 `explain` 投影 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

Facade 纲要只声明方法名，未定义 `ScenarioPackSnapshot`、`ScenarioPackListQuery/Page`、`ScenarioPackExplainReport`、cursor snapshot revision、limits、installed-vs-current capability语义或redaction bounds。当前也没有 pack store、lifecycle ledger或 delegate receipts可查询。

**解除阻塞的精确条件：** WO-001–004 accepted；ITEM-35 Contract冻结 snapshot/page/explain DTO闭包、stable ordering/cursor、authorization、installed truth与current availability的双层投影、truncation/bounds/error precedence；pack store提供snapshot-consistent read-only query。

## 1. 功能与目标

为 App 提供稳定、安全、只读的 pack 管理视图：

- `get` 返回一个 exact revision 的 immutable pack snapshot；
- `list` 按冻结排序与opaque cursor分页，不能泄漏其他 owner或source正文；
- `explain` 从 committed manifest/lifecycle ledger/delegate receipts投影“包声明、实际安装/启用、unavailable/removed原因、Fleet/Plan/permission交集与hard-boundary不变量”。

查询不得重新启用能力、修复状态、解析 latest、读取 secret/body/path或改写任何 owner state。

## 2. 必要背景与系统边界

- Explain是事实投影，不是第二 resolver。它只能读取 committed snapshot与明确的read-only current capability receipt。
- 必须区分：安装时已冻结的事实、当前 availability、当前被选中的 pack binding。后续 registry变化不能改写旧 ledger。
- content-only包必须明确标识；完整包也不能用“完整”暗示Host/Policy允许所有请求。
- Fleet输出是角色槽→exact Character/bindings safe projection，不生成 fleet ref，不合并各角色 Skill Set。
- Plan输出只说明 planner/builder/ingestion配置和Exit Plan requirement；不返回Board/Run正文。
- 大描述、prompt/material、Skill正文、secret/setup值、absolute path、stack、handler都不允许 inline。

## 3. 架构位置与调用链

```text
App → runtime.scenarioPacks.get/list/explain
  → Runtime-derived owner authorization
  → ITEM-35 read-only pack store query at one snapshot revision
  → committed lifecycle ledger + safe delegate receipt projections
  → optional current capability truth read（明确单独标注）
  → bounded immutable public DTO
```

| 组件 | Owner | 输入 → 输出 | 副作用 |
|---|---|---|---|
| pack query service | ITEM-35 | exact ref/query → snapshot/page | read only |
| explain projector | ITEM-35 | snapshot+ledger+safe owner receipts → report | pure |
| cursor codec | ITEM-35或accepted admin query owner | snapshot revision+sort key → opaque cursor | pure |
| capability/status projections | foreign owner | exact refs → safe current state receipt | read only；不可mutation |

## 4. 技术逻辑

### 必须冻结的 query 规则

1. Public input closed validation后由Runtime注入owner；跨owner ref统一deny/not-found语义必须防枚举并在Contract冻结。
2. `get`只接受 exact `scenario-pack` ref；tombstoned/uninstalled是否可按审计权限读取必须明确。
3. `list` filter闭集至少覆盖lifecycle states；排序键、limit、cursor payload/version、snapshot revision与stale cursor行为必须固定。
4. Page中的每项都来自同一 snapshot revision；并发生命周期mutation不能产生半新半旧页。
5. `explain`先投影installed truth，再可选投影current availability；current unavailable不能篡改历史 receipt，历史 success也不能冒充current可执行。
6. contributions、Fleet roles、per-role Skill Set、strategy/Plan/prompt/memory/start defaults按canonical顺序输出；每类有独立max/truncated/omitted count。
7. reasonCode必须来自closed safe vocabulary；foreign error只保留bounded code/ref/causeRef，不传message/stack。
8. 相同 exact snapshot+ledger+capability receipt产生byte-stable、deep-frozen report；不能依赖store iteration order。

### 仍待冻结的关键语义

| 缺口 | 为什么阻塞 | Owner / unlock |
|---|---|---|
| snapshot DTO | lifecycle state、semantic/registry revision、manifest/ledger safe fields未定义 | WO-004 + ITEM-35 Contract |
| selection truth | 多 pack如何组合/选择未定义 | ITEM-35/07 |
| cursor | owner、sort key、snapshot revision、expiry/invalid语义未定义 | ITEM-35或ITEM-06 query Contract |
| current availability | 哪些 owner提供read-only status receipt未接受 | WO-002 foreign owners |
| report bounds | fields/rows/reasons/body refs最大值未定义 | ITEM-35 Contract |

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/src/scenario-pack/application/query-service.ts`
- `packages/sdk/src/scenario-pack/application/explain.ts`
- `packages/sdk/src/scenario-pack/domain/public-projection.ts`
- `packages/sdk/src/scenario-pack/domain/cursor.ts`
- `packages/sdk/test/item-35/query-explain.test.ts`
- `packages/sdk/test/fixtures/item-35/query-explain-v1.json`

### 永久 denylist

- any mutation/reconcile method、foreign repository/registry、Host/Policy/Effect/Board/Run store
- source/package archive/body reader、secret/credential adapter、handler/loader
- ITEM-01 package/export/generator与其他 Item source
- product docs、package/lock、`node_modules`

## 5. Contract

### CTR-ITEM-35-005（待闭合）

- **Surface：** public `get/list/explain` only；内部读取 pack store与safe owner projections，不公开 handles。
- **输入 / 输出：** exact ref/closed query/opaque cursor → immutable snapshot/page/report；精确 DTO、ordering、bounds与cursor尚未定义，故当前不可实现。
- **稳定错误：** `SCENARIO_PACK_NOT_FOUND`、`SCENARIO_PACK_REVISION_CONFLICT`（若stale cursor使用此code仍待定）、`SCENARIO_PACK_RECONCILIATION_REQUIRED`、`CAPABILITY_UNAVAILABLE`；authorization/cursor/input错误闭集待冻结。
- **Mock / 消费方：** WO-007使用production projector/cursor；App安装/切换/诊断UI是消费者，不得取得正文或store。
- **版本：** snapshot/page/explain/cursor schema目标 `1`；ordering、authorization、installed/current distinction或redaction变化为 breaking/security review。

### Explain truth invariant

任何 `effective/enabled/available` 字段必须由明确 receipt支持并标注其 epoch。没有 receipt时只能输出 unavailable/unknown safe reason，不能从manifest声明或Mock脚本推断成功。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | content-only enabled/disabled pack explain | 标记content-only、历史/current分层、无虚构profile |
| 正向 | Fleet+Plan完整 pack | role排序稳定，各角色Skill不串套，Exit Plan safety可见 |
| 负向 | unknown/cross-owner/stale/tombstoned ref | 防枚举的stable error；foreign status reads按precedence停止 |
| 边界 | list limit、cursor、每类report rows在max/`+1` | max成功，超限truncated/拒绝按冻结Contract，无内存无界增长 |
| 恢复 | foreign current status timeout/unknown | 历史snapshot仍可读；current层明确unavailable，绝不触发repair |
| 并发 | list期间enable/disable/uninstall | 一页一个snapshot revision；cursor续页不混epoch |
| 安全 | manifest/delegate error含secret/path/body/stack | public JSON canary命中0；只refs/digests/counts/reasons |
| determinism | store/receipt输入顺序打乱 | snapshot/page/report bytes与fingerprint不变 |

## 7. 验收

### 验收矩阵

- `CASE-001`：get/list stable order、cursor roundtrip、exact max/`+1`。
- `CASE-002`：content-only、complete Fleet/Plan、disabled/uninstalled/reconcile explanations。
- `CASE-003`：installed success但current unavailable，以及历史 failure后current resource存在。
- `CASE-004`：cross-owner/not-found/stale cursor/concurrent mutation防枚举。
- `CASE-005`：secret/path/body/stack/handler redaction与bounded truncation。
- `CASE-006`：Runtime/Mock projector parity与input permutation determinism。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/query-explain.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/application/query-service.ts packages/sdk/src/scenario-pack/application/explain.ts packages/sdk/src/scenario-pack/domain/public-projection.ts packages/sdk/src/scenario-pack/domain/cursor.ts packages/sdk/test/item-35/query-explain.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

上述路径当前不存在；blocker解除前只运行文档校验。

### Definition of Done

- [ ] snapshot/page/explain/cursor DTO、bounds、authorization、ordering与installed/current truth精确冻结。
- [ ] query只读、snapshot-consistent、deterministic、bounded、deep-frozen；repair/mutation计数为0。
- [ ] concurrency/restart/unavailable/redaction/Mock parity矩阵通过。
- [ ] 向 WO-006/007/008 handoff exact safe projection与public query types。

## 8. 失败与恢复

- blocker存在时不创建 query/projector source。
- Current status读失败不能使历史snapshot不可审计，也不能回退manifest声明；返回明确safe unavailable层。
- Cursor invalid/stale只返回冻结错误；不扫描latest或重启整页来伪造连续性。
- 如需正文、secret、repository handle、mutation或未收据推断，停止并进入Contract review。

## 9. 开工顺序

1. WO-001–004 accepted，pack store/lifecycle ledger与safe delegate receipts可读。
2. ITEM-35/07冻结 selection truth；ITEM-35冻结 DTO/cursor/bounds/auth/error。
3. 将候选路径重签exact allowlist并把状态改为 `ready/ready`；否则不得实现。
4. 运行 §7全部命令并做public redaction review。
5. Accepted output交给 WO-006/007/008。
