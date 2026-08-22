# WO-ITEM-12-009 Permission Snapshot issue + revalidate

> 本文件是本 Work Order 的唯一技术需求书。它为 ITEM-10 `BLOCK-10-002-02` 登记唯一 owner，并把剩余 aggregate 收成 **root** `issue()` / `get()` / `revalidate()`。字母切片 009-A/B/C/D/HAND/VIEW 保持 accepted，**不得**再拆 `009-E`。current attach/replace 仍是 ITEM-08 唯一写入；本页只 READ inspect。**不得**把 `13-004` / `10-002` / `12-005` 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-009` / `CTR-ITEM-12-011` + `CTR-ITEM-12-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | root `issue({compositionRef})`、`get({ref})`、`revalidate({contextRef,ref})`。**不覆盖** attach/replace、child/Skill current、18/20 contribution CRUD、12-005 lease、13-004 write、10-002 Effect identity |
| 已完成前置 | 009-A/B/C/D/HAND/VIEW `done`。`WO-ITEM-07-010` `done`（`getPermissionCompositionSlotsV1`、七键、`null` absent）。`WO-ITEM-08-011` `done`（inspect `{contextRef,currentRef,relationRevision}`、attach CAS）。`WO-ITEM-02-028` `done`（`createHostPhysicalCapabilitySourceV1().current()`）。WO-006-A hard-deny current |
| 直接后继 | ITEM-10 在 **本页 `done/accepted` 之后** 才可设计-close `WO-ITEM-10-002`。本页 ready **不解** `BLOCK-10-002-02` |
| 迁移分类 | `全新实现`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `BLOCK-12-009-01` composition locator + slots + current inspect | **closed**：07-010 七键 get；08-011 inspect/attach write。本页不写 current |
| `BLOCK-12-009-02` Host semantic ceiling digest | **closed**：02-028 `current()`。诚实表 write/send/exec=`closed`/`none`。不解 13-004 / 12-005 / ACT-006-B |
| `BLOCK-12-009-03` hard-deny corpus | **closed**（006-A） |
| `BLOCK-12-009-04` island/Start bodies | **closed as canonical absent**：`character/skill/start === null` → 空 island / `startInputOverride=null`。**不**等 18/20 CRUD。present 非 null → `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE` |
| `BLOCK-12-009-05` relation transaction | **closed**（004-A + 008-C + 009-A） |
| `BLOCK-12-009-06` root singular current lifecycle | **closed for root**：08-011 单 `agent-run` current、`relationRevision`、CAS、restart restore。child/Skill current **out of scope** |

无剩余外国 blocker 挡本页 ready。07 七键 **不含** authorized-root / posture / rule-set refs：Host 走 02-028；v1 两轴 leftover 钉 strict 地板；空 ruleSets。18/20 以后填同槽，不改 `compositionRef.kind`。

## 1. 功能与目标

1. `issue({schemaVersion:1,compositionRef})` 读 07 slots，组 `PermissionSnapshotValueV1`，经 009-D persist 发布 **candidate**。不 attach、不返回 verified。
2. `get({schemaVersion:1,ref})` 走 009-D get。不声称 current。
3. `revalidate({schemaVersion:1,contextRef,ref})` 先 009-D get，再 **只读** 08 `inspect`，要求 `contextRef → ref` 且 before/after 三事实相同，再复验 source，成功只返回 HAND 四键。

用户结果：同一 composition + 同一 Host root + 同一 hard-deny 重复 issue 得同一 `candidateRef`；未 attach 时 verified=0；08 attach 之后 revalidate 才把 `{ref,hash}` 交给 ITEM-10。

### 1.1 非目标

`startAgentRunWithPermissionCurrentV1` / replace；child `subagent-run` / Skill current；18/20 exact-get contribution；003 posture 当 composition 源；12-005 lease / 13-004 path / ACT-006-B physical class；public facade；标 `10-002` / `12-005` / `13-004` ready；新建字母 WO。

## 2. 必要背景与系统边界

- 009-D 已能 persist/get candidate。009-C publication ≠ current ≠ HAND。
- 07-010：locator=`agent-resolution-receipt`；canonical absent=`null`；project 现写 Character/Start/parent/Skill=`null`。`skill:[]` 非法。digest 公式归 07，本页不重写。
- 08-011：**写** current；inspect 四键；缺 binding=`PERMISSION_CURRENT_NOT_FOUND`（lifecycle stale ≠ integrity）。`contextRef.kind="agent-run"`。
- 02-028：`current()` 四键与 `PermissionSourceBindingV1` 同构；`sourceRef` 为所选 `authorized-root`，非 null。七键 slots **无** root 槽；composition/Runtime 已选 opaque root 后注入 `hostPhysical.current`。
- 007 12 映射：`character/skill === null` → `islands.character/skill = []`；`start === null` → `startInputOverride = null`；`parent === null` → `parent = null`；无 `subagent` 键 → `islands.subagent = []`。
- v1 无 posture 槽：`sandboxMode="read_only"`、`approvalPolicy="untrusted"`、`ruleSets=[]`、四层 empty-layer digest。fail-closed，不把 dangerous 写进 snapshot。composition 身份仍因 `compositionRef` 进入 slots digest 而逐次唯一。

Adeptify 无该 aggregate。分类=`全新实现`。

## 3. 架构位置与调用链

```text
issue({schemaVersion,compositionRef})
→ composition.get  → 07 getPermissionCompositionSlotsV1 + digestPermissionCompositionSlotsV1
→ hostPhysical.current()  → 02-028
→ getCurrentHardDenyCorpus()  → 006-A（只取四键 binding，不写 corpus value）
→ projectRootPermissionSnapshotValueV1
→ 二次读 slots/host/hard-deny，digest 必须相同
→ candidates.persist  → 009-D（内调 009-C compile + 009-A publish）
→ candidates.get 复验 hash
→ PublishedPermissionSnapshotV1
→ （08 attach，非本页）
→ revalidate({contextRef,ref})
   inspect → get → 复验 source → inspect 三事实未变
   → validateVerifiedPermissionSnapshotV1
```

ITEM-12 Domain 只许 kernel / 同域 domain。Application **不** import `agent/**`、`composition/`、`host/`（含 `physical-capability.ts`）、`model/domain`。07/08/02 只经捕获函数进入。测试文件可调用 07/08/02 包装进脚本 Port。

### 3.1 捕获依赖

| 捕获键 | 形 | owner |
|---|---|---|
| `composition.get` | `{schemaVersion,compositionRef}` → slots+binding 或 `RESOLUTION_RECEIPT_INVALID` | 07-010 wrap |
| `hostPhysical.current` | `() → PermissionSourceBindingV1` | 02-028 wrap |
| `candidates.persist/get` | 009-D | 009-D |
| `currentBinding.inspect` | 08 Port.inspect：成功四键 view；失败 **reject**（不是 `{ok,value}` 信封） | 08-011 |
| `codec` | 009-D get 所需 `CanonicalStoreCodec` | 本页 factory 捕获 |

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/policy/domain/permission-snapshot-project.ts
packages/sdk/src/policy/application/permission-snapshot-service.ts
packages/sdk/src/policy/ports/permission-snapshot-sources.ts
packages/sdk/test/fixtures/item-12/permission-snapshot-service.v1.json
packages/sdk/test/item-12/p0/permission-snapshot-service.test.ts
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/README.md
```

禁止改 009-A/B/C/D/HAND/VIEW 产品、005 / 007-B、`agent/**`、`host/physical-capability.ts`、42/13、public、roadmap。禁止占用 `FX-ITEM-12-001`～`026`，尤其 `003` / `016` / `018` / `023` / `024` / `025`。fixture `FX-ITEM-12-027`。数字字面不得下划线。产品源不得 `https://` / `fetch(` / `new Date` / `attach` / `startAgentRunWithPermissionCurrentV1` / `validateExactRef`。

### 4.1 Domain project

`projectRootPermissionSnapshotValueV1(input)`。无 I/O。闭集：`schemaVersion, compositionBinding, character, skill, start, parent, hostPhysicalCapability, hardDeny`。

- `compositionBinding`：`sourceVersion` leftover 钉 `permission-composition-slots-v1`；`sourceRef.kind` leftover 钉 `agent-resolution-receipt`；`sourceRef` 非 null。
- `character`/`skill`/`start` leftover 钉 `Object.is(..., null)`，否则本函数 `SNAPSHOT_INVALID`（Application 在调用前把 present 收成 `SOURCE_UNAVAILABLE`）。
- `parent` leftover 钉 `null`。
- `hostPhysicalCapability.sourceVersion` leftover 钉 `host-physical-capability-v1`；`sourceRef.kind` leftover 钉 `authorized-root`；`sourceRef` 非 null。
- `hardDeny` leftover 钉 `sourceVersion="hard-deny-corpus-v1"` 且 `sourceRef=null`。
- 成功 value：`sandboxMode="read_only"`、`approvalPolicy="untrusted"`、`ruleSets=[]`、`islands` 三列表均为 `[]`、`startInputOverride=null`、`parent=null`。
- `ruleLayers.*` = `digestPermissionRuleLayerV1({source,rules:[]})`。公式 CTR-011：`sha256Digest(UTF8("prologue-permission-rule-layer-v1\0")||T(source)||L(rules))`；空层 `L=[]` → `U32(0)`。`U32`/`F`/`T`/`L` 与 009-B 同形；**不得** import 009-B 私有 helper。测试独立 encoder 只准 `sha256Digest`。

### 4.2 Factory

`bindPermissionSnapshotServiceV1(input)`。根闭集恰好 `schemaVersion, composition, hostPhysical, candidates, currentBinding, codec`。`schemaVersion===1`。各 Port 必须 own enumerable data-descriptor 函数；`Function.prototype.bind` 捕获一次。extra `attach` / `issue` / `ruleSets` / `selectedAuthorizedRoot` / `path` / `list` → `RUNTIME_OPTIONS_INVALID`。成功 `{issue,get,revalidate}`。

### 4.3 issue

输入闭集 `{schemaVersion,compositionRef}`。first-error：

1. `schemaVersion===1`；`compositionRef` 三键 `kind="agent-resolution-receipt"`（本页 leftover 钉；**禁止** `validateExactRef`）。否则 `PERMISSION_SNAPSHOT_INPUT_INVALID`。
2. `composition.get`。error / throw → `PERMISSION_SNAPSHOT_SOURCE_STALE` / `SOURCE_UNAVAILABLE`。`binding.sourceRef` 必须与请求 `compositionRef` 三键全等。
3. `character`/`skill`/`start` 任一非 `null` → `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE`（18/20 未交付 contribution）。`parent` 非 `null` → `PERMISSION_SNAPSHOT_INPUT_INVALID`。
4. `hostPhysical.current()` → host binding。throw / 非法 → `SOURCE_UNAVAILABLE`。
5. `getCurrentHardDenyCorpus()` 投影四键 binding（丢 `value`）。
6. Domain project。失败 → `INPUT_INVALID`。
7. **再** get composition + `current()` + hard-deny；`contentDigest` / host digest / hard-deny digest 必须与步骤 2–5 逐字段相同，否则 `SOURCE_STALE` 且 persist=0。
8. `candidates.persist({schemaVersion:1,value})`。009-D/`SNAPSHOT_INVALID` → `PERSISTENCE_UNAVAILABLE` 或 `INPUT_INVALID`。
9. `candidates.get` 复验 `ref.id===hash`。成功返回 `PublishedPermissionSnapshotV1`（`candidateRef`/`contentHash`）。**禁止** 调 inspect / attach。

### 4.4 get

输入闭集 `{schemaVersion,ref}`。走捕获 `candidates.get({schemaVersion:1,ref,codec})`。miss → `PERMISSION_SNAPSHOT_NOT_FOUND`。不 inspect。

### 4.5 revalidate

输入闭集 `{schemaVersion,contextRef,ref}`。`contextRef.kind` leftover 钉 `agent-run`。

1. `get`。失败原码返回。
2. `inspect({schemaVersion:1,contextRef})`。成功必须四键 view：`schemaVersion=1`、`contextRef` 与请求三键全等、`currentRef` 与请求 `ref` 三键全等、`relationRevision` 整数 `1..2147483647` 非 `-0`。
3. 08 reject 映射：`PERMISSION_CURRENT_NOT_FOUND` / `CONFLICT` / `INVALID` → `PERMISSION_SNAPSHOT_SOURCE_STALE`；`AGENT_INPUT_INVALID` → `INPUT_INVALID`；其它 throw → `SOURCE_UNAVAILABLE`。**禁止**把 08 码或 `PERMISSION_SNAPSHOT_INTEGRITY_INVALID` 标成 unattached。
4. 按 stored `value.composition.sourceRef` 再 `composition.get`；再 `hostPhysical.current()` 与 hard-deny current。project 后 009-B hash 必须等于 stored `hash` 且 `ref.id`。漂移 → `SOURCE_STALE`。stored `parent !== null` → `PERMISSION_SNAPSHOT_NOT_SUBSET`（本页不签发 child）。
5. **再** inspect：`contextRef`/`currentRef`/`relationRevision` 必须与步骤 2 逐字段相同，否则 `SOURCE_STALE`。
6. `validateVerifiedPermissionSnapshotV1` 四键。成功 deep-frozen `{schemaVersion,snapshotVersion,ref,hash}`。无 receipt/cache/TTL。

## 5. Contract

### CTR-ITEM-12-011

**Surface：** 见 Item `contract.md` CTR-ITEM-12-011。本页实现 root issue/get/revalidate consume 形。无 public export。无 attach。

**输入 / 输出：** `issue({schemaVersion:1,compositionRef:ExactRef<"agent-resolution-receipt">})` → `PublishedPermissionSnapshotV1`。`get({schemaVersion:1,ref})` → `PermissionSnapshotV1`。`revalidate({schemaVersion:1,contextRef:ExactRef<"agent-run">,ref})` → `VerifiedPermissionSnapshotV1`。inspect view `{schemaVersion,contextRef,currentRef,relationRevision}`。

**稳定错误：** `PERMISSION_SNAPSHOT_INPUT_INVALID/never/fix_input`、`PERMISSION_SNAPSHOT_NOT_FOUND/never/re_evaluate`、`PERMISSION_SNAPSHOT_SOURCE_STALE/never/re_evaluate`、`PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE/after_restart/re_evaluate`、`PERMISSION_SNAPSHOT_NOT_SUBSET/never/fix_input`、`PERMISSION_SNAPSHOT_INTEGRITY_INVALID/never/reopen_runtime`、`PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE/after_restart/reopen_runtime`。unattached/replace/revision change=`SOURCE_STALE`，不是 integrity。Application `name:"PermissionSnapshotError"`。`safeContext` 仅 `operation,slot,reasonCode`。

**Mock / 消费方：** focused `FX-ITEM-12-027`。脚本 composition/host/inspect/009-D。不得当 10-002 / 12-005 / 13-004 已通。ITEM-10 不得把 publication 当 identity。

**版本：** `1`。改 composition/context kind、把 attach 写进本页、把 null island 当缺键、复用 `manifestDigest`、或标 `10-002` / `12-005` / `13-004` ready，均为 breaking。

### CTR-ITEM-12-031

**Surface：** `packages/sdk/src/policy/application/permission-snapshot-service.ts#bindPermissionSnapshotServiceV1`；`packages/sdk/src/policy/domain/permission-snapshot-project.ts#projectRootPermissionSnapshotValueV1` / `digestPermissionRuleLayerV1`；`packages/sdk/src/policy/ports/permission-snapshot-sources.ts`。无 public export。

**输入 / 输出：** factory `{schemaVersion,composition,hostPhysical,candidates,currentBinding,codec}` → `{issue,get,revalidate}`。project 见 §4.1。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法 CTR-011 七码。

**Mock / 消费方：** `FX-ITEM-12-027`。009-D / HAND / 07 get / 02-028 / 08 inspect 回归。不要冻 10-002 / 12-005 / 13-004。

**版本：** `1`。加 attach / 第八 factory 键当 required / `009-E` / 标 12-005 ready 为 breaking。

## 6. 行为与边界

- N/A：Host IPC、secret、Clock、OS sandbox。`current()` 无 Promise。issue/revalidate 无 `Date`。
- 崩溃：persist 前失败 → candidate=0、handoff=0。persist 后 attach 前 → candidate 可 get，revalidate=`SOURCE_STALE`。
- 重启：009-D/08 row 恢复 content 与 current；live receipt/lease=0；必须重新 revalidate。
- 并发：同 content create-or-verify 同 ref；inspect 前后 revision 变则失败。本页不 CAS current。
- 安全：error 无 path、prompt、corpus value、rule body、owner。产品源无 `agent/` import。

## 7. 验收

`permission-snapshot-service.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-12-027",contractVersion:1,cases:[...]}`。至少：

1. `issue-legal-null-islands`：七键 null island → publication；`islands.*.length===0`；`parent=null`；`startInputOverride=null`；inspect 调用=0；attach 调用=0；独立 009-B hash=`candidateRef.id`
2. `issue-repeat-same-facts`：两次 issue 同一 `candidateRef`/`contentHash`
3. `issue-host-root-changes-hash`：换 `current()` digest → 新 hash
4. `issue-present-character`：`character` ExactRef → `SOURCE_UNAVAILABLE`；persist=0
5. `issue-skill-empty-array`：脚本返回 `skill:[]` → `SOURCE_STALE` 或 `INPUT_INVALID`；不得当 empty island
6. `issue-source-drift`：两次 composition digest 不同 → `SOURCE_STALE`；persist=0
7. `issue-extra-attach-key`：issue 根带 `attach` → `INPUT_INVALID`
8. `revalidate-after-scripted-inspect`：inspect `currentRef` 匹配 → HAND 四键；`hash===ref.id`
9. `revalidate-unattached`：inspect `PERMISSION_CURRENT_NOT_FOUND` → `SOURCE_STALE`；**不是** `INTEGRITY_INVALID`
10. `revalidate-replaced`：`currentRef` 其它 snapshot → `SOURCE_STALE`
11. `revalidate-revision-change`：前后 inspect `relationRevision` 不同 → `SOURCE_STALE`
12. `revalidate-wrong-context-kind`：`contextRef.kind!=="agent-run"` → `INPUT_INVALID`
13. `get-unattached-ok`：issue 后 get 成功且不声称 current
14. 源码（新 Domain/Application/Port）不得含 `agent/`、`attach(`、`startAgentRunWithPermissionCurrentV1`、`new Date`、`validateExactRef`、`manifestDigest`

empty-layer expected digest 必须由测试内独立 encoder 手写，禁止从 production project 回填。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-service.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts packages/sdk/test/item-12/p0/permission-snapshot-content.test.ts packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts packages/sdk/test/item-12/p0/permission-snapshot-handoff.test.ts packages/sdk/test/item-12/p0/permission-snapshot-view.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

### Definition of Done

- [ ] root issue/get/revalidate；null island = 空列表；不 attach
- [ ] unattached/replace = `SOURCE_STALE` ≠ integrity
- [ ] 不 import `agent/**` / `host/`；无 public export；无 `009-E`
- [ ] `10-002` / `12-005` / `13-004` 整页仍 blocked；`BLOCK-10-002-02` 仍开直到本页 `done/accepted`
- [ ] §7 命令通过；review Blocker/P1=0

## 8. 失败与恢复

composition/Host 漂移不发布 candidate。unattached 不交 handoff。需要 attach 写进本页、等 18/20 CRUD、把 07 七键改成含 path、或把 `10-002` / `12-005` / `13-004` 标 ready 时停止 `contract_review`。回滚仅 §4 allowlist。

## 9. 开工顺序

1. Domain project + empty-layer digest + 独立 encoder。
2. factory 捕获 → issue（含二次 source read）→ get → revalidate before/after inspect。
3. 跑 §7。不得改 roadmap，不得新建字母 WO，不得改 07/08/02 产品。
