# WO-ITEM-04-002-A — Session Application effects source-conformance amendment

> 这是本 Work Order 的唯一开工入口。它只把 Session Application 对 Clock / SecureContent Host 的直接依赖收口到同领域窄 Port，并改用 accepted kernel error owner；不验收或重写 `WO-ITEM-04-002` rc.4 的 Session 业务行为。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-002-A` |
| Design anchor / revision | `session-application-effects-boundary-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M1→M2` |
| 唯一 owner | ITEM-04 Session Application effects boundary |
| Contract / Behavior | `CTR-ITEM-04-001` / `BEH-ITEM-04-002`、`BEH-ITEM-04-022` |
| 已完成前置 | `WO-ITEM-04-001`、`WO-ITEM-04-001-A`、`WO-ITEM-02-002-C`、`WO-ITEM-02-002-D`、`WO-ITEM-02-002-E`、`WO-ITEM-02-005-A` |
| 未完成前置 | 无 |
| 解锁消费方 | `WO-ITEM-04-002` revision 5，继而 `WO-ITEM-01-003` revision 5 |

## 1. 功能与目标

### 1.1 用户结果

Session Application 保持已冻结的 create/get/archive/purge/recovery 语义，但真实 source graph 符合架构：

- `session/application/session-service.ts` 只依赖 Kernel、同领域 Domain 和同领域 Ports；对 `host/**`、adapter、storage 为零直接 edge，type/value 同规则。
- 新建 `session/ports/session-effects.ts`，只定义 Session use-case 所需的 `sampleClock`、`provisionSessionKeyScope`、`destroySessionKeyScope` 三个语义方法；无 Host import/re-export、无 raw invoke、无 error factory。
- Application 继续自己 exact validate raw clock/receipt、生成 narrow Domain proof 与执行 dispatch fence；Port 不获得 Session repository/state-machine owner。
- 稳定 runtime error 直接从 accepted `kernel/runtime-error.ts` 消费；不复制 Host policy，不注入万能 failure function。

### 1.2 当前真实冲突

scanner 对 current candidate 正确报告 `APPLICATION_DEPENDENCY_DIRECTION / ARCHITECTURE_LAYER_VIOLATION`：

| Source | dependency edge | 裁决 |
|---|---|---|
| `session/application/session-service.ts` | value import `../../host/errors.js` | 越层；必须改为 accepted kernel owner |
| same | type import `ClockPort` / `SecureContentHostPort` from `../../host/contract.js` | 越层；必须改为同领域 `SessionEffectsPort` |

不允许按 test path、type-only、parser 或文件名加 exemption；不允许把 Host import 藏到 Session Port re-export。

### 1.3 明确非目标

- 不验收 current `WO-ITEM-04-002` 四候选的 Session/CAS/fixture/oracle 语义；它们仍是 blocked reviewable candidate。
- 不改 Session public-shaped method/input/receipt、command stage/codec/preimage、Domain transition、Clock/Host receipt validation/error code 或 recovery 规则。
- 不实现 Host adapter/composition/Tauri/MemoryHost，不扩大 package entrypoint/API report。
- 不定义第二 ClockReading/ClockPort、SecureContent Host contract/receipt、RuntimeHostError policy/factory。
- 不引入 `invoke(name,payload)`、`fail(code)`、`Record<string,unknown>` 或 caller-supplied owner/purpose/key bytes。

## 2. 必要背景与系统边界

### 2.1 Blocked candidate preimages

下列 current bytes 只是 amendment edit preimage，不是 accepted `WO-ITEM-04-002` result；任一 SHA 漂移则零写入回审：

| Path | SHA-256 | 状态 /本 amendment 权限 |
|---|---|---|
| `packages/sdk/src/session/application/session-service.ts` | `262cdf43bfebcb5ae697896aaf0bc9d76c2f4434ad42c43e00f620c9fc2d9432` | `blocked_candidate_non_accepted`；允许定点改 import/factory dependency/call names |
| `packages/sdk/src/session/ports/session-repository.ts` | `fbfb9b381dd43a44b9062317468848fa0030e5b56ec67775d485cd7f46d112de` | `blocked_candidate_non_accepted`；read-only |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `1c713d691e0c39c413d1102bac466ef6f65a23200f047909e254509b647b9ac4` | `blocked_candidate_non_accepted`；read-only |
| `packages/sdk/test/item-04/session-service.test.ts` | `744be7afd6732087a369758d2f9a5180b0661bb34ec08304686022a9529999f7` | `blocked_candidate_non_accepted`；允许定点改 fake/factory wiring + AST oracle |

`packages/sdk/src/session/ports/session-effects.ts` 开工前必须不存在。新 port、amended service/test 通过本 WO review 只代表 source-conformance accepted；不将四候选整体的 rc.4 业务行为视为 accepted。`WO-ITEM-04-002` 必须从 reviewer 回填的五个 exact post-amendment bytes继续完成独立验收。

### 2.2 Upstream exact gate

`WO-ITEM-02-002-E` revision 2 已 `done/accepted`；accepted WO bytes SHA-256 = `af30f3f7307d8b0a7ec5a546bedf2a52acb9693166a1cb3f78ea17a6fb006ddf`。执行者必须逐项核对下列 exact post-amendment SHA；revision 1 的四个 `changes_requested_edit_starting_point` SHA和已知`45/46`结果都不能替代 accepted handoff：

| Accepted source | Post-amendment SHA | 必须成立 |
|---|---|---|
| `packages/sdk/src/kernel/runtime-error.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | 4 types + 1 factory 唯一 owner；零 Host import |
| `packages/sdk/src/host/errors.ts` | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` | compatibility-only named re-export |
| `packages/sdk/src/kernel/clock.ts` | `417b02a9475f4c6e414a82547d46e6f6a9a8b81c9e9474b4af0af93ea188e545` | error import 指向 same-layer kernel owner |

上述三项与 `WO-ITEM-02-002-E` accepted handoff 一致；本页已由设计 owner 解锁，执行者不得用工作区当前值或聊天信息替换这些 pin。

## 3. 架构位置与调用链

```text
future Runtime composition
  → implements SessionEffectsPort with accepted Host Clock/SecureContent
  → createSessionApplicationService({runtimeIdentity,repository,effects})
      → effects.sampleClock()                         [raw fact]
      → kernel clock validation / continuity         [Application]
      → dispatch fence in SessionRepository          [Application]
      → effects.provisionSessionKeyScope(...)         [Host adapter outside Application]
      → effects.destroySessionKeyScope(...)           [Host adapter outside Application]
      → Application exact-validates unknown receipt
      → Domain narrow destruction proof / proposal
      → SessionRepository CAS
```

`SessionEffectsPort` 是 use-case semantic boundary，不是 Host contract 镜像；它不转出 Host names/types/receipts/errors，不验证 receipt，不访问 repository。Host adapter 的实现属后续 composition owner，不在本 WO。

## 4. 技术逻辑

### 4.1 Exact `SessionEffectsPort`

`session/ports/session-effects.ts` 只 type-import `ExactRef` / `OwnerScope` from `../../kernel/identity.js`，source-export 恰好一个 interface：

```ts
export interface SessionEffectsPort {
  sampleClock(): unknown;
  provisionSessionKeyScope(input: Readonly<{
    owner: OwnerScope;
    aad: string;
    idempotencyKey: string;
  }>): Promise<unknown>;
  destroySessionKeyScope(input: Readonly<{
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<unknown>;
}
```

- `purpose="session"` 是后续 Host adapter 绑定的 constant，不是 Application/caller 可选输入。
- `unknown` 返回保留 Application 现有 closed validation owner；Port 不得宣称 Host receipt 已验证。
- 没有 `clock`、`secureContent`、`invoke`、`fail`、error factory、write/authorizeUse、raw secret/path/transport。
- 方法 input 由 service fresh copy/freeze；Port 实现抛出的 accepted stable runtime error 原样保留，unexpected failure 仍按现有 mapping 处理。

### 4.2 Service exact amendment

`session-service.ts` 必须：

1. 删除所有 `../../host/**` import/export；
2. value-import `createRuntimeHostError` from `../../kernel/runtime-error.js`；type-import `SessionEffectsPort` from `../ports/session-effects.js`；
3. factory input/closed keys从 `{runtimeIdentity,repository,clock,secureContent}` exact改为 `{runtimeIdentity,repository,effects}`；返回 API/method set不变；
4. capture exact 三方法并 bind once；Clock、provision、destroy 的调用顺序、次数、fence、receipt validation、error mapping、narrow proof、recovery 不变；
5. 除 dependency/wiring/member names外，不改 command/hash/codec/domain/repository/Session API 语义。

### 4.3 Test exact amendment

- existing fake 继续以 accepted Host-shaped stubs 产生相同 raw facts，但注入 service 前只暴露 `SessionEffectsPort` 三方法；不传 `write/authorizeUse`。
- fixture bytes、24 schedules、18 negatives、9 codec、8 command oracle、18 top-level case names/count/consumption 全部不变。
- 新 independent TS 5.9.3 AST oracle 检查 Application source 只依赖 same-domain domain/application/ports 或 kernel，新 Port 只依赖 kernel identity；type/value edge同等，nonliteral dependency fail closed。
- AST oracle 不 import production scanner/helper/rule set，不用 regex/substring/self-hash 自证。

## 5. Contract

### CTR-ITEM-04-001

- **Surface：** internal `SessionEffectsPort` + existing `createSessionApplicationService`；无 package/public facade export。
- **输入 / 输出：** factory exact三依赖 `RuntimeIdentity/SessionRepository/SessionEffectsPort`；public-shaped Session method input/output不变。Port三方法只输入 owner-bound semantic facts并返回 `unknown` raw fact。
- **稳定错误：** Session error set、ITEM-02 Clock/Store/Secure/Host safe codes、precedence/retry/recovery不变；唯一 factory 来自 accepted kernel owner。
- **Mock / 消费方：** existing 18-case independent service suite 用窄 fake；future Runtime composition 是 Port adapter consumer。Mock 不证明 Host security/durability。
- **版本：** internal source contract `SessionEffectsPort/1`；Session public/codec/command schema不变。Port method/owner/error/validation 责任变化需 contract review。

## 6. 行为与边界

- `BEH-ITEM-04-002`：Application production source对Host/adapter/storage零直接 dependency edge，无 type-only exemption；Port 也不 re-export Host。
- `BEH-ITEM-04-022`：同一 24 schedule/18 negative 必须产生与 pre-amendment contract 相同的 observed counters/facts/error/recovery；只是调用经过 `SessionEffectsPort`。
- invalid factory 仍零 effect；Clock sample 每 new command 一次/replay 零次；Host before/after-response-loss、destroy unknown、explicit same-command replay不变。
- amendment 不产生 durable product state；partial/crash 不能被 `WO-ITEM-04-002` 或 scanner 视为 accepted。

## 7. 验收

### 7.1 DoD

- [ ] 三文件 scoped diff；两个 read-only candidate SHA/fixture bytes zero drift。
- [ ] service 零 Host/adapter/storage dependency edge；port 零 Host/error/adapter/storage edge。
- [ ] port exact三 methods/一 export；无 public entrypoint、Host mirror、error factory、generic invoke。
- [ ] factory exact `{runtimeIdentity,repository,effects}`；方法/API/state/error/preimage 不变。
- [ ] existing 18/18 case names、24/18/9/8 fixture row consumption、focused/strict/zero-drift通过。
- [ ] independent AST oracle 不调用 production scanner；nonliteral/type-only fail closed。

### 7.2 Exact validation

`cwd=/Users/yijunwang/code/prologue`，timeout `180s`，expected exit `0`，env `CI=1 NO_COLOR=1`。

```json
[
  ["node",["node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-service.test.ts"]],
  ["node",["node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/kernel/runtime-error.ts","packages/sdk/src/session/domain/session.ts","packages/sdk/src/session/ports/session-effects.ts","packages/sdk/src/session/ports/session-repository.ts","packages/sdk/src/session/application/session-service.ts","packages/sdk/test/item-04/session-service.test.ts"]],
  ["git",["diff","--check","--","packages/sdk/src/session/ports/session-effects.ts","packages/sdk/src/session/application/session-service.ts","packages/sdk/test/item-04/session-service.test.ts"]]
]
```

wrapper 同时在前后核对 root `pnpm-lock.yaml` + `node_modules` full metadata/content snapshot，以及 read-only `session-repository.ts` / fixture raw SHA。任一漂移则 fail。禁止 package manager/install/cache/coverage/snapshot update/repo-local scratch。

### 7.3 Exact write allowlist

1. `packages/sdk/src/session/ports/session-effects.ts` — create
2. `packages/sdk/src/session/application/session-service.ts` — dependency/wiring-only amendment
3. `packages/sdk/test/item-04/session-service.test.ts` — fake wiring + independent AST oracle only

`session-repository.ts`、fixture、Domain/Kernel/Host/Storage/package/API report/docs/generated/artifact/evidence/cache 全部 deny。

## 8. 失败与恢复

- `WO-ITEM-02-002-E` accepted WO/source SHA 任一不匹配：零产品写入并回到 contract review；不得按“latest”继续。
- candidate preimage/new-path absence不符：零写入回审，不从任意部分 candidate 重建。
- focused/strict/AST/zero-drift失败：只保留三 allowlist reviewable patch；不删 accepted case/oracle、不改 fixture、不加 exemption。
- 若必须改 public/Port Contract、error policy、Host validation、state/recovery 或第四文件，进入 contract review。

## 9. 开工顺序

1. 核对 `WO-ITEM-02-002-E` accepted WO SHA与本页三个 accepted source SHA；任一不符立即零写入停止。
2. 核对 §2.1 四 candidate SHA/new-path absence 与 scoped status；不回滚共享工作树。
3. 先建 exact Port，再定点替换 service dependency/wiring，最后改 fake 并增 independent AST oracle。
4. 运行 §7.2 exact validation/zero-drift；独立 reviewer 复审三 output SHA与 read-only SHA。
5. reviewer 只回填 source-conformance accepted bytes；`WO-ITEM-04-002` revision 5 从这些 exact bytes继续业务验收，不将本 amendment 当作 rc.4 accepted evidence。
6. `WO-ITEM-04-002` accepted 后才可解锁 `WO-ITEM-01-003` production clean gate；scanner 不为本 amendment 提供 exemption。

### 9.1 Accepted handoff（2026-08-10）

本 amendment 已由独立 reviewer 接受；该结论只证明 source-conformance，不等于 `WO-ITEM-04-002` Session 业务语义验收。

| Path | Accepted SHA-256 | 结论 |
|---|---|---|
| `packages/sdk/src/session/ports/session-effects.ts` | `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | exact one interface / three methods；identity-only type import |
| `packages/sdk/src/session/application/session-service.ts` | `2415062af511d68a4ec6e1d62f08db878c87b6a7930493f9eebecf9100f8ad26` | Application 对 Host/adapter/storage 零 direct edge；Kernel error owner |
| `packages/sdk/test/item-04/session-service.test.ts` | `2bc08716dc82db5dcc1fcf6be6fe1f2527629f9321f8f74f411fd2d55aab3053` | 18 cases + independent TypeScript AST oracle |
| `packages/sdk/src/session/ports/session-repository.ts` | `fbfb9b381dd43a44b9062317468848fa0030e5b56ec67775d485cd7f46d112de` | read-only，raw bytes zero drift |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `1c713d691e0c39c413d1102bac466ef6f65a23200f047909e254509b647b9ac4` | read-only，raw bytes zero drift |

验收：focused Vitest `18/18`、strict NodeNext TypeScript、independent AST oracle、scoped diff/whitespace均通过；`pnpm-lock.yaml + node_modules` 前后均为 1433 entries，review wrapper digest `4b9a79a0a9c7cdce7b5b2585e992f84723dc4b00517d44e3da85abf40a7d9d62`；Blocker/P1/P2均为0，`unresolved=[]`。
