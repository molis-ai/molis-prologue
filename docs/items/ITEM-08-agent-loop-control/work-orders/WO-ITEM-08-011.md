# WO-ITEM-08-011 root Run permission current attach / replace / inspect

> 本页是 ACT-ITEM-08-011 的**整页**开工入口。实现者只读本页、CTR-ITEM-08-009 / CTR-ITEM-08-024、已验收 [`008-002`](./WO-ITEM-08-002.md)、[`011-CUR`](./WO-ITEM-08-011-CUR.md)。**不是** loop / `activate-turn`。**不是** public `@prologue/sdk/agent`。**不是** steer / model / broker。**不得**新建 `011-A` / `011-*` 字母页。**不得**把 `08-004` / `12-009` / `10-002` / `07-010` 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-011` / `CTR-ITEM-08-009` + `CTR-ITEM-08-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `ACCEPT`；final fresh review Blocker/P1/P2=`0/0/0`；五组相关回归 `85/85`；isolated strict TypeScript、architecture、scoped diff-check 通过 |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `BEH-ITEM-08-017`～`022` 的 **root attach / replace / inspect**。不覆盖 loop、child/Skill current、ITEM-12 `issue`/`revalidate` |
| 已完成前置 | `WO-ITEM-08-002` `done`。`WO-ITEM-08-011-CUR` `done/accepted`（`contextRef` kind=`agent-run`）。07-010-COMP leftover 钉 composition locator=`ExactRef<"agent-resolution-receipt">`。ITEM-12 只读 consume：`inspect` view `{contextRef,currentRef,relationRevision}`；`get({schemaVersion,ref})` 失败则本页 fail-closed |
| 直接后继 | ITEM-12 `revalidate({contextRef,ref})` 只读本页 inspect。`08-004` loop 仍 blocked，且 **activate-turn 无 currentBinding 必须拒绝**（本页不实现 activate） |
| 迁移分类 | `全新实现`。Adeptify 无 durable permission-current relation / 独立 relation revision / ITEM-12 before-after Port。vendor copy=`0`。只借鉴 002 同 row CAS、004 Operation same-key replay、ResultResource current 与 content 分离 |

## 0. Blockers

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-08-011-01` | root `contextRef` kind=`agent-run` | **closed**（011-CUR） |
| `BLOCK-08-011-02` | `relationRevision` 起始/上限/codec | **closed**（本页） |
| `BLOCK-08-011-03` | inspect view / attach CAS / replace / parent 整页 | **closed**（本页） |

外国仍开、**不构成本页 blocker**：07-010 slot DTO、12-009 `issue()`、12-009 整页、17 child、20 Skill、08-004 loop。candidate `get` 失败 → fail-closed，允许用脚本 Port 测。禁止把 snapshot `value` 写入 Run。禁止 `011-A`。

## 1. 功能与目标

每个可执行 root `agent-run` 恰有一个由 ITEM-08 写入的 current `ExactRef<"permission-snapshot">`。initial attach 与 prepared Run + turn-1 **同一 Atomic commit**。replace 一个 CAS winner。inspect 只返回 `{schemaVersion,contextRef,currentRef,relationRevision}`，供 ITEM-12 日后 `revalidate({contextRef,ref})`。重启与丢响应只从该 owner row 恢复，不扫 content latest。

用户结果：同一 Run 不会因竞态、丢响应或 live latest 换成另一套“当前权限”。

### 1.1 非目标

loop / `activate-turn` / model / broker / public facade / steer / 改 `run.ts` 闭集 / 把 snapshot content 写入 Run / ITEM-12 `issue`/`revalidate` / child `subagent-run` / Skill current / 删 ITEM-12 historical row / 第二 Atomic kind / 顺序双写 Run 与独立 relation row。

## 2. 必要背景与系统边界

- 001 `AgentRunRecordV1` **禁止** `permission*` / `current` / `relationRevision`。current 是 **store envelope sibling**，不是 Domain Run 键。
- 002 `startAgentRunV1` 仍可写两键 `{schemaVersion,run}`（unattached 测试出生）。本页 **生产 attach 入口** 是 `startAgentRunWithPermissionCurrentV1`：同一 `kind="agent-run"` / `codecId="agent-run-v1"` / `expectedRevision=0` 一次 commit `{schemaVersion,run,currentBinding}`。禁止先 002 再第二 commit 补挂。
- 003/005-A 若重写 `{schemaVersion,run}` 会丢掉 sibling。本页 **必须** 让 continue/control 原样 round-trip `currentBinding`。无关 Run mutation **不**推进 `relationRevision`。
- ITEM-07 receipt 只提供 `receipt.ref` 作为 `compositionRef`；不写 current。禁止从 receipt 读 `permission*`。
- ITEM-12 只 READ inspect；本页 WRITE。`issue()` 未就绪时脚本 `snapshots.get` 失败 = 本页成功路径为 0。
- AtomicStore 单行 CAS：禁止第二 kind `agent-run-permission-current`。

## 3. 架构位置与调用链

```text
committed AgentResolutionReceipt.ref          # composition locator
→ 脚本或未来 ITEM-12 get({schemaVersion,ref}) # 未发布则停
→ startAgentRunWithPermissionCurrentV1
   ├─ 002 同序：session.get → operations.prepare → createAgentRunV1
   └─ 同一 store.commit expectedRevision=0
      value = { schemaVersion:1, run, currentBinding }
→ inspect / bindRootPermissionCurrentReadPortV1.inspect
   → { schemaVersion:1, contextRef, currentRef, relationRevision }
→ replaceRootPermissionCurrentV1（日后 narrowing）
→ ITEM-12 revalidate（非本页）
```

Provider / Tool / Host command / `activate-turn` / `policy/**` import = 0。

### 3.1 只读 source

| Owner | Source | 只消费 |
|---|---|---|
| 011-CUR | `permission-current-context.ts` | `validateRootPermissionContextRefV1`。禁止改该文件 |
| 001 | `run.ts` | `createAgentRunV1` / decode / project。禁止加 Run 键 |
| 002 | `start-agent.ts` | codec / prepare / create。本页只加 3-key 兼容与 attach 入口 |
| 07-004/COMP | receipt `ref` kind | `ExactRef<"agent-resolution-receipt">` |
| 12 consume | CTR-ITEM-12-011 | inspect **view 三事实**；get 输入 `{schemaVersion,ref}`。禁止 import `policy/**` |

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/agent/domain/permission-current.ts
packages/sdk/src/agent/application/permission-current.ts
packages/sdk/src/agent/application/start-agent.ts
packages/sdk/src/agent/application/continue-agent.ts
packages/sdk/src/agent/application/control-agent.ts
packages/sdk/src/agent/ports/permission-current-binding-read.ts
packages/sdk/test/fixtures/item-08/permission-current.v1.json
packages/sdk/test/item-08/p0/permission-current.test.ts
```

continue/control **只**把 commit value 改为 `copyAgentRunStoreValueV1(row, after)`；不得改 transition 表。禁止改 `run.ts` / `permission-current-context.ts` / `policy/**` / public / 07 / 12 / 13 / roadmap。禁止占用 `FX-ITEM-08-001`～`021`。fixture `FX-ITEM-08-022`。数字字面不得下划线。产品源不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `issue(` / `revalidate(`。

### 4.1 Envelope 与 relationRevision

`AGENT_RUN_STORE_CODEC` 仍 `codecId="agent-run-v1"` / `codecVersion=1`。decode/encode **恰好**两形态：

- `{schemaVersion:1, run}` — 002 unattached
- `{schemaVersion:1, run, currentBinding}` — 本页 attached

其它 extra-key 非法。`currentBinding` 闭集 `{schemaVersion,currentRef,relationRevision,lastCommand}`。**不**存 snapshot `value`/`hash`/`parent` 对象。

| 字段 | leftover 钉 |
|---|---|
| `relationRevision` | 整数 `1..2147483647`，`Object.is` 拒 `"1"` 与 `-0`。initial attach=`1`。replace winner=`observed+1`。到达上限再 replace → `PERMISSION_CURRENT_INVALID`，写 0 |
| `currentRef` | `ExactRef<"permission-snapshot">`；`revision` leftover 钉数字 `1`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。不 leftover 钉 `sha256:` 前缀 |
| `contextRef` | 只走 CUR；kind=`agent-run`。**不**漂移 |
| `parent` | candidate identity leftover 钉 JSON `null`（root）。非 null → `PERMISSION_CURRENT_INVALID`。禁止 `"absent"` |

`lastCommand` 闭集 `{kind:"attach"|"replace", idempotencyKey, commandFingerprint, compositionRef, candidateRef}`。attached binding 的 cross-field invariant 恒为 `currentRef === lastCommand.candidateRef`；shared Domain decode/transition 必须统一拒绝不一致行，attach existing-row replay 与 replace 都 fail-closed 为 `PERMISSION_CURRENT_INVALID`，不得由各 Application 入口各写一份校验。inspect **不**返回它。

`copyAgentRunStoreValueV1`：row 有 `currentBinding` 则原样拷进下一 commit（continue/control 必用）；无则两键。

### 4.2 Candidate get（注入，fail-closed）

```ts
snapshots.get({ schemaVersion:1, ref }): Promise<{ schemaVersion:1, candidateRef: ExactRef<"permission-snapshot">, parent: null }>
```

闭集三键。throw / 非对象 / extra-key → `PERMISSION_CURRENT_UNPUBLISHED`，prepare=0、commit=0。返回 `candidateRef` 与请求 `ref` 三键不全等 → `PERMISSION_CURRENT_MISMATCH`。禁止 import 12 产品。12 `issue()` 未就绪时脚本 get 失败即本路径。

### 4.3 start-with-attach（同一 CAS）

`startAgentRunWithPermissionCurrentV1(input)`。信封 = 002 闭集 **加** 必填 `snapshots`、`candidateRef`。缺一/只一 → `AGENT_INPUT_INVALID`。`compositionRef=receipt.ref`。控制顺序 first-error：

1. 闭集 decode（含 CUR 非法键）。
2. 从 decoded receipt / owner / session / key 计算 exact `runId`、002 start `commandFingerprint` 与本页 attach `commandFingerprint`，然后**先**对 owner-bound `kind="agent-run"` / `codecId="agent-run-v1"` 做一次 exact row `get`。
3. 已有 row：无 `currentBinding` → `PERMISSION_CURRENT_NOT_FOUND`（不把 002 unattached 冒充 attached）。attached row 只有同时满足以下两组 exact replay binding 才返回原 `{handle,current}`：
   - Run `lastCommand` 的 `idempotencyKey`、002 start `commandFingerprint`、`resolutionReceiptRef`、`sessionRef` 分别等于本次重算值；
   - binding `lastCommand` 的 `kind="attach"`、`idempotencyKey`、本页 attach `commandFingerprint`、`compositionRef`、`candidateRef` 分别等于本次重算值。

   任一 fingerprint 或其它 binding 不同一律 `IDEMPOTENCY_CONFLICT`；**同 key + 同 candidateRef 不能替代 fingerprint 全等**。existing-row replay/conflict 路径的 `snapshots.get` / `session.get` / `operations.prepare` / Clock / `store.commit` 调用均为 `0`。
4. 只有 row absent 才调用 `snapshots.get({ref:candidateRef})` 校验 candidate；失败则 session/prepare/Clock/commit=0。
5. candidate 合法后与 002 相同：session.get → prepare → 再做一次 exact row `get` 关闭并发窗口；若出现 row，按第 3 步 replay/conflict，且不再调用 Clock/commit；仍 absent 才 `createAgentRunV1` → **一次** `commit expectedRevision=0` 三键。`relationRevision=1`。禁止 `startAgentRunV1()` 后再 commit。
6. 成功 `{status:"started", handle, current}`。`handle` 仍是 002 五键，无 `permission*`。`current` 为 inspect view：`contextRef=run.ref`，`currentRef=candidateRef`，`relationRevision=1`。

attach fingerprint 前缀 `prologue-agent-run-permission-current-attach-v1\0`；facts 键序 `schemaVersion,compositionRef,candidateRef,parent`（`parent` JSON `null`）。limits 与 002 `FINGERPRINT_LIMITS` 相同。导出 `computeRootPermissionAttachFingerprintV1` 供测试独立复算。

### 4.4 replace

`replaceRootPermissionCurrentV1` 信封闭集：`schemaVersion, runtime, store, snapshots, contextRef, candidateRef, expectedRunRevision, expectedRelationRevision, idempotencyKey`，可选 `signal`。`compositionRef` **不得**由 caller 另给，必须等于 stored `run.resolutionReceiptRef`。

1. CUR 校验 `contextRef`。get row；缺行或缺 `currentBinding` → `PERMISSION_CURRENT_NOT_FOUND`。
2. `contextRef` 三键必须等于 `run.ref`，否则 `PERMISSION_CURRENT_CONFLICT`（stale locator）。
3. `run.state ∈ {prepared,running,waiting-input,paused}`；终态 / `reconciliation-required` → `PERMISSION_CURRENT_INVALID`。
4. Application 先识别唯一 response-loss post-state：stored `lastCommand.kind="replace"`，其 `idempotencyKey`、`candidateRef`、`compositionRef` 与本次外部输入/authoritative Run exact 相等，且 `expectedRunRevision===run.revision`、`expectedRelationRevision+1===currentBinding.relationRevision`。只有这组 external binding exact 时，Application 才把 stored original `lastCommand.commandFingerprint` 交给 Domain，Domain 仍以 fingerprint 全等返回 replay；`snapshots.get` / commit=0。不得在 Domain 用 candidate/composition/revision 猜 fingerprint replay。
5. 除第 4 步 exact post-state 外，Application 按 observed preimage 计算本次 fingerprint。Domain 对同 key 同 fingerprint才 replay；同 key 任意异 fingerprint（即使 candidate/composition/revision relation看似相同）固定 `IDEMPOTENCY_CONFLICT`。Domain direct caller 也遵守该规则。
6. 对新 key/fresh command，`expectedRunRevision===run.revision` 且 `expectedRelationRevision===currentBinding.relationRevision`；否则 `PERMISSION_CURRENT_CONFLICT`。
7. fresh `candidateRef` 三键等于旧 `currentRef` → `no_change`，写 0，不推进 revision。
8. 再 `snapshots.get`；失败码同 attach。
9. winner：`currentRef=new`，`relationRevision=observed+1`，**Run Domain 记录逐字段不变**（含 `run.revision`）。Atomic `expectedRevision=row.ref.revision`。loser 零写，`PERMISSION_CURRENT_CONFLICT`，禁止 silent rebase。
10. 不调 12 publish/delete/list。旧 ref 只不再出现在 inspect。

replace fingerprint 前缀 `prologue-agent-run-permission-current-replace-v1\0`；facts 键序 `schemaVersion,compositionRef,previousCurrentRef,candidateRef,expectedRunRevision,expectedRelationRevision`。导出 `computeRootPermissionReplaceFingerprintV1`。

### 4.5 inspect / Port

`inspectRootPermissionCurrentV1` 与 `bindRootPermissionCurrentReadPortV1({schemaVersion:1,store,owner}).inspect` 读同一 owner row。Port 只有 `inspect`。输入闭集 `{schemaVersion,contextRef}`，**先** `validateRootPermissionContextRefV1`。禁止键同 CUR（含 extra `currentRef` / `relationRevision` / `runRef` / `inspect`）。

`inspectRootPermissionCurrentV1` 返 `{status:"ok",value}|{status:"rejected",error}`，不 throw 业务错。`Port.inspect` 成功直接返四键 view（ITEM-12 consume 形 `Promise<View>`）；失败 **reject** 同一 `PermissionCurrentError`，不包 status 信封。

- 缺行或缺 `currentBinding` → `PERMISSION_CURRENT_NOT_FOUND`（lifecycle stale，**不是** integrity）
- `contextRef` ≠ `run.ref` 三键 → `PERMISSION_CURRENT_CONFLICT`
- 成功四键 view，`contextRef` 回放 stored `run.ref`；无 hash/value/compositionRef/lastCommand

ITEM-12 before/after 自己比三事实；本页测：无 mutation 两次 inspect 逐字段相同；replace 后 `currentRef`/`relationRevision` 变、`contextRef.kind/id` 不变。新 Application 实例 + 同一 store `get` = restart restore；MemoryHost 不声称 OS restart。

## 5. Contract

### CTR-ITEM-08-009

**Surface：** `packages/sdk/src/agent/application/start-agent.ts#startAgentRunWithPermissionCurrentV1`、`copyAgentRunStoreValueV1`、`AGENT_RUN_STORE_CODEC` 3-key 兼容；`packages/sdk/src/agent/application/permission-current.ts#replaceRootPermissionCurrentV1`、`inspectRootPermissionCurrentV1`、`bindRootPermissionCurrentReadPortV1`、fingerprint compute；`packages/sdk/src/agent/ports/permission-current-binding-read.ts`。无 public export。

**输入 / 输出：** attach 信封 = 002 + `snapshots`+`candidateRef` → `{started,handle,current}` 或 rejected。replace → `{replaced|replayed|unchanged,current}` 或 rejected。`inspectRootPermissionCurrentV1` → `{ok,value}|{rejected,error}`。`Port.inspect` → 四键 view 或 reject error。不把 snapshot content 写入 store。

**稳定错误：** `AGENT_INPUT_INVALID`、`PERMISSION_CURRENT_UNPUBLISHED`、`PERMISSION_CURRENT_MISMATCH`、`PERMISSION_CURRENT_NOT_FOUND`、`PERMISSION_CURRENT_CONFLICT`、`PERMISSION_CURRENT_INVALID`、`IDEMPOTENCY_CONFLICT`；attach 路径另发 002 的 `AGENT_START_DENIED` / `AGENT_START_TIMEOUT`。全部 `retryable=false`、`recovery="none"`。missing / unattached / stale / loser **禁止**映射为 `PERMISSION_SNAPSHOT_INTEGRITY_INVALID`。禁止发明 `PERMISSION_CONTEXT_INVALID`。Application 错 `name:"PermissionCurrentError"`（start 既有错仍 `AgentStartError`）。`safeContext` 仅 `field,reasonCode`。

**Mock / 消费方：** focused `FX-ITEM-08-022`；脚本 `snapshots.get` / AtomicStore / 002 session+prepare。ITEM-12 只读 inspect。ITEM-10 不得把 unattached 当 identity。不要冻 08-004 / 12-009 / 10-002 / 07-010。

**版本：** envelope/view `1`。改 `contextRef` kind、把 current 写入 `AgentRunRecordV1`、第二 kind/双写、replace 删 12 content、latest 恢复、public export、activate-turn 并进本页，均为 breaking。

### CTR-ITEM-08-024

**Surface：** `packages/sdk/src/agent/domain/permission-current.ts#compileRootPermissionCurrentViewV1`、`transitionRootPermissionCurrentV1`。无 I/O。无 public export。

**输入 / 输出：** view 闭集四键 → frozen view 或 `{status:"error",code:"AGENT_INPUT_INVALID"}`。transition `{schemaVersion,binding,command,facts}` → `applied`（write true）/ `replay`/`no_change`（write false）或上列 PERMISSION_* / `IDEMPOTENCY_CONFLICT` / `AGENT_INPUT_INVALID`。不读 store。

**稳定错误：** 与 CTR-009 同一 code 闭集减去 start-only 码。Domain 只返 `{status,code}`，无 path/secret。

**Mock / 消费方：** 同 `FX-ITEM-08-022`。Application 必须调用本 Domain；禁止在 Application 重写 revision 算术。

**版本：** `1`。改起始值/上限或让无关 command 推进 `relationRevision` 为 breaking。

## 6. 行为与边界

- N/A：Host/sandbox/secret I/O；本页不读 secret。Lease N/A（prepared 无 activate）。Clock 只 attach 新建 Run 时走 002 一次。replace/inspect 无 Clock、无 `Date`。
- 崩溃：publish 成功、本页 commit 前 → 无 Run、无 current、handoff=0。commit 后丢响应 → 同 key 且两组 exact fingerprint/binding 全等时 inspect/replay；不重新读 candidate snapshot 当权威、不第二 winner-write。任一 fingerprint 不同均 `IDEMPOTENCY_CONFLICT`。
- 重启：只 `store.get` 同 kind/id/codec。12 content/edge/latest、receipt、Operation、journal、live Character/Skill = 0。
- 并发：同 row CAS 一个 winner。continue 与 replace 争同一 `row.ref.revision`；loser 不 rebase。continue 成功不得改变 `currentRef`/`relationRevision`。
- 安全：error/log 无 prompt、secret、绝对路径、snapshot value、raw digest body。

## 7. 验收

`permission-current.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-022",contractVersion:1,cases:[...]}`。至少：

1. attach 合法 → started；inspect `relationRevision` 为 `1`；`currentRef` 三键相等；commit=1
2. `snapshots.get` throw → `PERMISSION_CURRENT_UNPUBLISHED`；prepare=0；commit=0
3. get 返回其它 `candidateRef` → `PERMISSION_CURRENT_MISMATCH`；commit=0
4. `parent` 非 `null` → `PERMISSION_CURRENT_INVALID`；commit=0
5. inspect extra `currentRef` / `relationRevision` / `runRef` → `AGENT_INPUT_INVALID`
6. 002 两键行 inspect → `PERMISSION_CURRENT_NOT_FOUND`
7. inspect `contextRef.revision` 与 `run.ref` 不同 → `PERMISSION_CURRENT_CONFLICT`
8. replace winner → 新 `currentRef`，`relationRevision=2`，`run.revision` 不变；12 delete/publish=0
9. 双 replace 一个 winner；loser 写 0、`PERMISSION_CURRENT_CONFLICT`
10. 同 key 且 full exact fingerprint/binding 全等时 replay attach 与 replace；异 candidate 或任一 fingerprint 不同均 `IDEMPOTENCY_CONFLICT`
11. attach 后 continue：`currentBinding` 仍在；`relationRevision` 不变
12. commit 后丢响应、显式同 input retry：replay，无第二 winner-write
13. 新 bind/inspect 实例 + 同 store：view 逐字段相同
14. 两次 inspect 无 mutation 逐字段相同
15. 源码不得 `policy/` / `new Date` / `issue(` / `revalidate(` / `validateExactRef`
16. attach commit 后 response-loss，重试注入会 throw 的 `snapshots.get` / `session.get` / `operations.prepare` / Clock：仍从 exact existing row replay 原 `{handle,current}`；这些调用与 commit 均为 `0`，owner row get 恰好 `1`
17. replace 首次 `A → B` 成功后，以同一 replace `idempotencyKey` + 同一 `candidateRef=B`，但改变 `expectedRunRevision` 或 `expectedRelationRevision` 使本次 external binding 不再等于 accepted post-state：Application 必须 `IDEMPOTENCY_CONFLICT`，`snapshots.get` / commit 均为 `0`。另以 original facts/revisions + 相同 candidate/composition 但任意不同合法 `commandFingerprint` 直接调用 Domain，必须 `IDEMPOTENCY_CONFLICT`，证明 Domain 不以关系字段替代 fingerprint 全等

focused test 必须把 16、17 写成独立对抗案例；不得只靠 fixture `expected` 反向配置 fake。另须断言已有 row 的 replay/conflict 判定发生在任何 candidate/session/prepare/Clock side effect 之前。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/permission-current.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/permission-current-context.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/start-agent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/continue-agent.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/agent-control.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 同一 CAS attach；codec 2/3-key；continue/control round-trip；inspect 四键
- [x] 未发布 / mismatch / loser fail-closed；lifecycle stale ≠ integrity
- [x] 不改 `run.ts` 闭集；不 import `policy/**`；无 public export；无 `011-A`
- [x] 08-004 / 12-009 / 10-002 / 07-010 整页仍 blocked
- [x] §7 命令通过；review Blocker/P1=0

## 8. 失败与恢复

未发布 candidate 不得留下 prepared Run。需要改 public handle、把 current 写入 `AgentRunRecordV1`、第二 store kind、activate-turn、或改 07/12 owner 时停止 `contract_review`。回滚范围仅 §4 allowlist。

## 9. 开工顺序

1. Domain view/transition → codec 2/3-key 与 `copyAgentRunStoreValueV1` → attach 同 CAS → inspect/Port → replace → continue/control round-trip。
2. 跑 §7；失败只在 allowlist 修。
3. 不得改 004/12-009/07-010 页首，不得新建字母 WO。
