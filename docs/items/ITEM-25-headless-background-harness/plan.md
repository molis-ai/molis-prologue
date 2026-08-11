# ITEM-25 Headless / Background / Harness 实施计划

## 目标与边界

本 Item 规划 P0 Runtime-attached Heartbeat，以及 P1 CLI/Headless Host、durable background queue/cron、完成通知、可插拔 Harness 和单用户 Personal Workspace，覆盖 R-08、A-31、A-34、A-34b、A-38、WS-01。Heartbeat 只承诺 Runtime 进程存活期内唤醒，不因其 P0 地位把 Headless 提前。D-06 决定 Headless 是否进入 P0；无论排序如何，Headless 都必须实现与 Tauri 相同的 Host contract，不能降低 secret、sandbox、approval 或恢复承诺。

纳入本地单用户能力；云 worker、多人 scope、共享 channel、远程 sandbox 均归 ITEM-26。

## 依赖

- ITEM-02：Host handshake/storage/lease/capability truth。
- ITEM-04：Operation/Attempt、journal、ResultResource。
- ITEM-08：Agent loop/continue 与预算。
- ITEM-12：sandbox × approval 与 Host enforcement。
- ITEM-17：worker/subagent lease、取消与隔离上下文。
- 决策 D-06：推荐保持 P1，P0 安全证据由 Tauri thin consumer 提供。

## Action 索引

唯一规范 Action 表位于本文“冻结执行规范 / 原子 Actions”；本节不复制 ID、文件 owner 或验收条件。

## 测试与失败注入

规范测试文件、fixtures 与 argv 只见“冻结执行规范”；本节仅说明失败注入范围。

注入 worker kill、lease 过期、重复 cron tick、DST 跳转、notification timeout、explicit harness 不可用、adapter session 丢失、并发 cancel/complete 与 workspace 越 owner。

## 退出门

- D-06 已决定发布排序；若未进入 P0，不得让任何 P0 example 依赖 Headless。
- Heartbeat P0 只在 Runtime 存活期内工作；不绕过 active Turn/Pending/pause/reconcile，shutdown 后不 catch up。
- Headless capability receipt 真实区分 executable/unavailable/undetermined；显式 Harness 不可用时 fail closed，不 fallback。
- queue/cron exactly-once 不被夸大：只承诺一次 claim 与幂等/对账，未知副作用不自动重放。
- Personal Workspace 仅聚合单用户资源，ownerSubjectId 仍是安全身份。
- Runtime/Mock parity、Host conformance、restart/concurrency/redaction、API Report 与包扫描通过。

## 冻结执行规范

D-06 决定发布排序；在确认前本 Item 保持 P1 design-ready、不可进入 P0 production composition。未来 Work Order 逐 Action 派发，schedule/queue/Harness/notification/Workspace 分开验收。

### 精确前置 Contract / Behavior

- `CTR-ITEM-02-001`～`CTR-ITEM-02-007`：Runtime/Host handshake、CAS/journal/lease/SecureContent/shutdown/migration。
- `CTR-ITEM-04-002`～`CTR-ITEM-04-007`：Operation/Attempt/ResultResource/canonical event/recovery。
- `CTR-ITEM-07-001`～`CTR-ITEM-07-004`：frozen AgentStart/Continue exact resolution。
- `CTR-ITEM-08-001`～`CTR-ITEM-08-006`：Agent loop/control/budget/terminal truth。
- `CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：Effect/reconciliation/approval。
- `CTR-ITEM-12-001`～`CTR-ITEM-12-005`、`CTR-ITEM-12-008`～`CTR-ITEM-12-010`：Headless sandbox/approval/Host capability truth。
- `CTR-ITEM-17-001`～`CTR-ITEM-17-006`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`：worker/subagent lease/cancel/result boundary；不创建第二Agent runtime。
- 本 Item `CTR-ITEM-25-001`～`CTR-ITEM-25-015`、`BEH-ITEM-25-001`～`BEH-ITEM-25-014`。

### write owner / allowlist / denylist

ITEM-25 独占 `packages/sdk/src/headless/**`、`packages/sdk/src/public/headless.ts`、`packages/sdk/src/composition/headless-module.ts`、`packages/sdk/src/testing/headless-test-kit.ts`、`packages/sdk/test/item-25/**`。HeadlessHost adapter实现若需平台专属文件，必须位于 `packages/sdk/src/headless/adapters/**`；共享 Host协议、Agent、Effect/Event、Workspace外的Memory/Artifact repositories由其Item owner接线。

禁止 owner override、raw lease/session/endpoint/credential/path/stdout、silent Harness fallback/latest、lease expiry即重复dispatch、notification改变Agent terminal、5-field以外cron、system tzdb静默重解释、多人ACL/channel/team、cloud scheduler/remote destination/sync/local-agent connector、UI/Settings/产品DTO、Mock冒充真实后台/OS sandbox、未登记vendor-in。

### 稳定 fixtures

| ID | Path | 来源/敏感性/许可 | 验收测试 |
|---|---|---|---|
| `FX-ITEM-25-001` | `packages/sdk/test/item-25/fixtures/job-template-v1.json` | hand-authored exact refs | frozen resolution/policy/capability/idempotency fingerprint |
| `FX-ITEM-25-002` | `packages/sdk/test/item-25/fixtures/job-transitions-v1.json` | synthetic transition table | only legal states；lease token/fence/terminal immutability |
| `FX-ITEM-25-003` | `packages/sdk/test/item-25/fixtures/worker-crash-v1.json` | deterministic fault schedule | before-fence reclaim、after-fence no redispatch、late commit reject |
| `FX-ITEM-25-004` | `packages/sdk/test/item-25/fixtures/cron-dst-v1.json` | fixed tzdb digest/time vectors | 5-field、spring gap、fall repeat、TickId byte oracle |
| `FX-ITEM-25-005` | `packages/sdk/test/item-25/fixtures/missed-run-v1.json` | virtual offline clock | skip/run_latest/catch_up_bounded≤24 oldest-first |
| `FX-ITEM-25-006` | `packages/sdk/test/item-25/fixtures/harness-resolution-v1.json` | synthetic adapters/capabilities | explicit no fallback；auto order；session loss no re-resolve |
| `FX-ITEM-25-007` | `packages/sdk/test/item-25/fixtures/notification-crash-v1.json` | synthetic callback receipt | outbox/Effect/status/unknown no replay；safe body only |
| `FX-ITEM-25-008` | `packages/sdk/test/item-25/fixtures/workspace-owner-v1.json` | synthetic two-owner records | current Runtime owner isolation；no ACL/team/sync |
| `FX-ITEM-25-009` | `packages/sdk/test/item-25/fixtures/headless-capability-v1.json` | synthetic Host manifests | executable/unavailable/undetermined truth；no soft sandbox claim |
| `FX-ITEM-25-010` | `packages/sdk/test/item-25/fixtures/runtime-heartbeat-v1.json` | virtual Runtime/clock/Run states | attach/detach、single active、tick coalesce、Pending/paused/terminal/reconcile skip、shutdown no catch-up |

### 原子 Actions

表内同前缀紧凑写法（如 `ACT-ITEM-25-001/002`、`FX-ITEM-25-001/002/003`）严格展开为多个完整 exact ID；生成 Work Order 时必须展开，斜杠串本身不是 ID。

| Action | 精确 prerequisites/input | 单一 output 与 write owner | 失败/崩溃/交接边界 |
|---|---|---|---|
| `ACT-ITEM-25-001` | 全部本 Item CTR/BEH、`FX-ITEM-25-001/002/004/005/006` | Headless/Job/Schedule/Harness/Workspace domain validators/reducers；ITEM-25 | 无 I/O；cron/lease/fence/effect/state变化→contract review |
| `ACT-ITEM-25-002` | `ACT-ITEM-25-001`、Host/Agent/Effect CTR | Queue/Schedule/Notification/Harness/Workspace ports；ITEM-25 | ports不暴露owner/lease/session/endpoint/repositories |
| `ACT-ITEM-25-003` | D-06 gate、`ACT-ITEM-25-002`、`FX-ITEM-25-009` | opt-in HeadlessHost composition adapter；ITEM-25 | 缺OS/Keychain/network enforcement显式unavailable，不软降级 |
| `ACT-ITEM-25-004` | `ACT-ITEM-25-001/002`、`FX-ITEM-25-001/002/003` | enqueue/claim/heartbeat/fence/reaper/cancel service；ITEM-25 | fence前可reclaim；fence后status/reconcile；lost lease zero commit |
| `ACT-ITEM-25-005` | `ACT-ITEM-25-001/002/004`、`FX-ITEM-25-004/005` | 5-field cron/tzdb/DST/missed-run service；ITEM-25 | TickId deterministic；update新revision；不重解释旧tick |
| `ACT-ITEM-25-006` | `ACT-ITEM-25-002/004`、`FX-ITEM-25-007` | terminal notification outbox/service；ITEM-25 | user-visible Effect；unknown不重发/不改Job terminal |
| `ACT-ITEM-25-007` | `ACT-ITEM-25-002/004`、`FX-ITEM-25-006` | Harness resolution/dispatch/status service；ITEM-25 | explicit no fallback；auto frozen；session unknown reconcile |
| `ACT-ITEM-25-008` | `ACT-ITEM-25-001/002`、`FX-ITEM-25-008` | Personal Workspace service；ITEM-25 | Runtime owner only；无ACL/grant/team/sync；archive不级联删域资源 |
| `ACT-ITEM-25-009` | `ACT-ITEM-25-003`～`008` | opt-in public facade/composition fragment；ITEM-25 | D-06/P1未启用structured unavailable；root export交ITEM-01 |
| `ACT-ITEM-25-010` | `ACT-ITEM-25-009`、全部 fixtures | TestKit、Runtime/Mock/Host conformance/evidence；ITEM-25 | Mock不虚报OS/background/Harness/notification terminal |
| `ACT-ITEM-25-011` | `ACT-ITEM-25-010`、Nexus `NX-AUT-*` exact feature evidence | Nexus automation mapping conformance；ITEM-25 | local generic mechanism保留；cloud/UI/Settings/product DTO不进入包 |
| `ACT-ITEM-25-012` | P0 `A-34b/R-11`、`CTR-ITEM-25-016`、`CTR-ITEM-08-002/003`、`FX-ITEM-25-010` | `packages/sdk/src/background/runtime-heartbeat.ts`、`packages/sdk/test/item-25/runtime-heartbeat.test.ts`；ITEM-25 | Runtime-lifetime only；no queue/cron/headless claim；active Turn coalesce；gated state zero dispatch |

### Action 的 exact Contract / Behavior / Validation 绑定

| Action | Own CTR | Own BEH | Validation |
|---|---|---|---|
| `ACT-ITEM-25-001` | `001～015` | `001～014` | `VAL-ITEM-25-001～003/005` |
| `ACT-ITEM-25-002` | `004～006/011～015` | `002/003/005/007/008/010～013` | `VAL-ITEM-25-001/003/005` |
| `ACT-ITEM-25-003` | `001/004/006/008/011/015` | `002/007/014` | `VAL-ITEM-25-004/005` |
| `ACT-ITEM-25-004` | `001～004/009～012` | `001～006/010` | `VAL-ITEM-25-001` |
| `ACT-ITEM-25-005` | `001～004/008～012/014` | `001/002/004/005/006/009/010` | `VAL-ITEM-25-002` |
| `ACT-ITEM-25-006` | `002～004/009/011/012/014` | `001/003～007/011` | `VAL-ITEM-25-003` |
| `ACT-ITEM-25-007` | `001～005/008/011～013` | `001～008/010/012` | `VAL-ITEM-25-001/003` |
| `ACT-ITEM-25-008` | `001/002/003/006～008/011/014/015` | `002/006/007/013/014` | `VAL-ITEM-25-003/004` |
| `ACT-ITEM-25-009` | `001～015` | `001/007/008/012～014` | `VAL-ITEM-25-004/005` |
| `ACT-ITEM-25-010` | `001～015` | `001～014` | `VAL-ITEM-25-001～005` |
| `ACT-ITEM-25-011` | `012/014/015` | `010/011/014` | `VAL-ITEM-25-001/003/004` |
| `ACT-ITEM-25-012` | `016` | `015/016` | `VAL-ITEM-25-006` |

### 精确验证命令

下表 `same` 的字面值固定为 `/Users/yijunwang/code/prologue`，不得继承调用者 cwd；expected exit `0` 等价 Work Order 的 `[0]`。

| ID | program + argv | cwd | timeout | expected exit | Evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-25-001` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-25/job-domain.test.ts","packages/sdk/test/item-25/queue-lease.test.ts","packages/sdk/test/item-25/worker-recovery.test.ts"]` | `/Users/yijunwang/code/prologue` | 360s | `0` | CTR 001～004/009/011/012；BEH 001～006/010 |
| `VAL-ITEM-25-002` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-25/schedule-dst.test.ts","packages/sdk/test/item-25/missed-run.test.ts"]` | same | 300s | `0` | CTR 009/010/014；BEH 004/009；exact tzdb/TickId |
| `VAL-ITEM-25-003` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-25/harness.test.ts","packages/sdk/test/item-25/notification.test.ts","packages/sdk/test/item-25/workspace.test.ts"]` | same | 360s | `0` | CTR 005～008/013～015；BEH 007/008/011～014 |
| `VAL-ITEM-25-004` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-25/headless-host.test.ts","packages/sdk/test/item-25/parity-redaction.test.ts","packages/sdk/test/architecture/headless-p2-boundary.test.ts","packages/sdk/test/public/headless-package.test.ts"]` | same | 300s | `0` | capability truth/no P2 leak/no product DTO/deep import/Nexus UI |
| `VAL-ITEM-25-005` | `corepack` + `["pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | same | 120s | `0` | public/port/API typecheck receipt under Git/CI test result |
| `VAL-ITEM-25-006` | `corepack` + `["pnpm","exec","vitest","run","packages/sdk/test/item-25/runtime-heartbeat.test.ts"]` | same | 240s | `0` | `CTR-ITEM-25-016`；`BEH-ITEM-25-015/016`；`A-34b/R-11` runtime-lifetime heartbeat、Turn coalescing、gate pause、no scheduler/headless claim |

### rollback、部分提交与 执行者→维护者 handoff

enqueue/schedule/workspace commit后只新revision/tombstone，不改历史。claim lease可在fence前安全释放，fence后不能rollback为未dispatch；需status/reconcile。notification outbox与Agent terminal分离，callback unknown不重发。Harness session只能由原adapter对账/close，不能切换。tzdb asset/version变化只影响新schedule revision。

执行者 handoff 必含 scoped diff、fixture digests、全部 VAL、D-06实际gate、Host capability truth、lease/fence crash matrix、DST/missed-run byte oracle、Harness no-fallback/session-loss、notification Effect、Workspace isolation、Nexus NX-AUT mapping、Runtime/Mock/API/package/vendor scan与 `无未决问题`。public/port/cron/lease/fence/Harness/effect/owner边界变化必须停工交维护者；WO 设计未完成时不得开始实现。

### Nexus capability mine

`NXC-022 local-worker-background-lifecycle` 与 `NX-AUT-*` generic local automation → `reshape` 到 CTR 001/002/004/009～015 与 BEH 001/004/005/009～014；保留claim/lease/heartbeat/fence、restart、unknown no-reclaim、notification Effect。cloud reliability、`NX-LA-*` connector、`NX-DST-*` remote destination、`NX-SYN-*` remote sync转ITEM-26；Worker UI/Settings/copy/产品DTO排除。Nexus N/A/退役不构成能力drop证据。
