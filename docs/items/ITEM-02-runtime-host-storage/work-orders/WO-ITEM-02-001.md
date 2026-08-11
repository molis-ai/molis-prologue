# WO-ITEM-02-001 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

Every Prologue Runtime receives one deterministic, immutable identity whose owner authority comes only from a verified Host handshake and whose stable namespace cannot collide across Apps or owners.

**本次交付：** 实现 pure Runtime identity seam：严格验证 App/verified Host identity，按 CTR-ITEM-02-001 exact bytes 派生 namespace digest，并产出无 alias 的 deep-immutable RuntimeIdentity 与 identity matrix

## 2. 必要背景与系统边界

Identity is the first executable Runtime primitive and every later storage, permission, secret, event and adapter boundary trusts it. If this task guesses owner, UUID or namespace rules, every downstream module can become consistently but invisibly unsafe.

**系统位置：** This Action is a pure kernel seam before Host protocol and storage. It validates public App metadata, finalizes an already-verified narrow Host identity and derives stable owner namespace bytes; the next Action owns authentication and supplies that verified input.

**上游已冻结事实**

- There is no direct Work Order predecessor. CTR-ITEM-01-001 and CTR-ITEM-01-004 are frozen source contracts, not authorization to reuse historical ITEM-01 implementation evidence.
- CTR-ITEM-02-001 rc.2 is the only owner of App validation, Host identity handoff, namespace byte construction and restart stability semantics.
- ACT-ITEM-02-001 never authenticates or mints Host identity; ACT-ITEM-02-002 later validates handshake attestation and is the only producer of the internal VerifiedHostIdentity shape.

**下游消费者**

- WO-ITEM-02-002 consumes the validation/finalizer seam and supplies verified handshake identity without reimplementing namespace logic.
- WO-ITEM-02-003 and WO-ITEM-02-004 consume stable owner namespace semantics for AtomicStore, JournalStore and LeaseStore isolation.
- WO-ITEM-02-007 composes validate App → handshake → finalize identity → migration → ready.
- WO-ITEM-02-009 must make MemoryHost obey the same identity behavior without claiming Host authentication strength.
- WO-ITEM-13-009 consumes Runtime-derived owner/instance facts at the authorized-root Host security boundary.

**不做**

- This Action does not implement Host handshake, verify cryptographic attestation, generate UUIDs, create Runtime lifecycle state, open storage or export a new public package subpath.
- It does not include appVersion, dataCompatibilityVersion, runtimeInstanceId, hostInstanceId, proofRef, time, path or randomness in namespace identity.
- It does not define product users, principals, sessions, entities, permissions, Keychain records or storage repositories.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | validateAppIdentity<br>packages/sdk/src/kernel/identity.ts | unknown public AppIdentity candidate → copied and deeply frozen canonical AppIdentity or RUNTIME_OPTIONS_INVALID | pure; no Host, clock, random, environment, path, storage or network access |
| 2 | Host handshake and attestation validation<br>future WO-ITEM-02-002 | validated AppIdentity plus protocol and capability request → one internal VerifiedHostIdentity bound to current receipt | not implemented by this Action; direct construction outside the handshake owner is forbidden |
| 3 | finalizeRuntimeIdentity<br>packages/sdk/src/kernel/identity.ts | validated AppIdentity plus already-verified Host identity → deeply frozen RuntimeIdentity with exact stable namespace digest | pure structural finalization; it does not claim that shape validation equals authentication |

## 4. 技术逻辑

### 模块职责

- **RESP-01** sha256.ts owns the SDK's only synchronous browser-safe SHA-256 implementation; identity.ts imports it and owns exact AppIdentity validation, exact owner namespace digest bytes and construction of a copied deep-immutable RuntimeIdentity from an already-verified Host identity.
- **RESP-02** identity.test.ts and FX-ITEM-02-002 encode positive, negative, stability, separation and mutation behavior only for the identity seam.

### 必须实现的机制

- **MECH-01** Reject every non-plain, missing, extra, symbolic, accessor, coerced, trimmed, Unicode-ambiguous or out-of-bound App and verified-Host field with the exact safe error mapping.
- **MECH-02** Hash exactly UTF8(prologue-owner-namespace-v1 NUL + fixed-key JSON of appId and ownerSubjectId) and emit lowercase sha256-prefixed hex.
- **MECH-03** Copy and freeze both nested AppIdentity and outer RuntimeIdentity without retaining caller-owned object references.
- **MECH-04** Keep VerifiedHostIdentity internal and structural: this module validates its exact shape but authentication and receipt binding remain exclusively in ACT-ITEM-02-002.
- **MECH-05** Move the existing pure SHA-256 primitive into `kernel/sha256.ts`; export only internal `sha256Bytes`, `sha256Hex` and `sha256Digest`, use copied `Uint8Array` input, encode the standard 64-bit bit length correctly, and match independent Node test-only oracles for empty, `abc`, multi-block and namespace vectors. Production source imports no `node:*`, Web Crypto, clock, random or dependency.

`kernel/sha256.ts` 的 internal surface 必须恰好是：

```ts
export function sha256Bytes(input: Uint8Array): Uint8Array;
export function sha256Hex(input: Uint8Array): string;
export function sha256Digest(input: Uint8Array): `sha256:${string}`;
```

三个函数都不得保留 caller-owned buffer；`sha256Hex` 返回 64 位 lowercase hex，`sha256Digest` 只是在同一结果前加 `sha256:`，不得各自实现另一套压缩循环。

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unknown App input | exact validation succeeds | canonical frozen AppIdentity | new object<br>exact three keys<br>no side effects |
| canonical App plus verified Host identity | finalization and namespace hashing succeed | deeply frozen RuntimeIdentity | exact four public keys<br>stable namespace<br>no caller alias |
| invalid App or Host identity | validation detects ambiguity or forbidden authority | rejected | safe stable error<br>zero Host/storage calls<br>no partial identity |

### 禁止替代实现

- **NO-01** Do not generate owner, runtime or Host identity from Date, performance clock, randomUUID, Math.random, process, environment, path, hostname or user information.
- **NO-02** Do not include appVersion, dataCompatibilityVersion, runtimeInstanceId, hostInstanceId or proofRef in namespace digest and do not create a new namespace to avoid migration.
- **NO-03** Do not satisfy the task with TypeScript readonly only, shallow outer freeze, permissive Record input, JSON stringify of an arbitrary object or downstream aggregate tests.

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** `createRuntime` / identity / internal identity seam
- **输入 / 输出：** public input 只含 closed AppIdentity、Host、required current-registry composition plan、exact owner-authored adapters 与 startup deadline/signal；capability arrays/registry无第二输入；按 preflight→handshake→identity→truth→migration lease→ordered attach→ready 生成 frozen Runtime；成功只返回 `state=ready` Runtime + capability truth；public input 无 owner/principal/subject/instance/proof override
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`STORAGE_OPEN_FAILED`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` 及 exact Host/migration code
- **Mock / 消费方：** synthetic verified lifecycle + MemoryHost；App composition、ITEM-27/30
- **版本：** SDK SemVer；input、startup order、attestation/registry authority、namespace bytes 或 identity field semantics 变化均 breaking

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-02-002` Validation / deny | AppIdentity或verified Host identity有missing/extra/ambiguous/coerced/超界字段，caller注入任一owner/instance/proof/nonce override，Web Crypto nonce非法，principal attestation/binding invalid，canonical manifest/negotiated digest不同，Tauri capability未授予`prologue-host:default`，protocol/capability/15-command permission set不足，或wire有missing/extra/duplicate/unknown key/discriminant | App错误为`RUNTIME_OPTIONS_INVALID`；Host handshake按CTR-ITEM-02-002 exact error table分类，identity/attestation binding错误为`RUNTIME_IDENTITY_REJECTED`；ACL deny/transport unavailable不走fallback；均在verified identity与领域service可观察前fail closed且错误不回显输入。ACT-002只产生pure validation/error result；ACT-008真实Tauri adapter在任一nonce/manifest/wire/clock typed envelope错误后永久quarantined，非handshake Port在ready前及quarantine后IPC=0；无raw/generic invoke；failed Runtime/adapter不可复用 |
| `BEH-ITEM-02-003` Isolation / stability | 同 appId+owner 在不同 appVersion、dataCompatibilityVersion、runtimeInstanceId、hostInstanceId 下创建 Runtime；或改变 appId/owner；caller 在返回后修改原 input/返回对象；两个 app/owner 使用相同业务 ID | 同 appId+owner 的 exact namespace digest 恒定；改变 appId 或 owner 必须改变 digest；version/migration/restart 不换 namespace；RuntimeIdentity nested/outer 深不可变且不 alias input；namespace、AAD、cursor、lease、secure ref 均不可交叉读取/消费；跨 owner 与不存在同形 |

**允许修改**

- `packages/sdk/src/kernel/sha256.ts` (create_or_modify)
- `packages/sdk/src/kernel/identity.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-02/owner-isolation-v1.json` (create_or_modify)
- `packages/sdk/test/item-02/identity.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不认证或 mint Host identity；不接受 public owner/subject/instance/proof override；不读取 clock/random/env/path；不写 Host handshake、产品或 user entity

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Only appVersion, dataCompatibilityVersion, runtimeInstanceId, hostInstanceId or proofRef changes | Namespace digest remains byte-identical while Runtime instance metadata reflects the current Host receipt |
| `CASE-02` | Only appId or ownerSubjectId changes | Namespace digest differs and no owner-bound fact can be reused |
| `CASE-03` | Input has symbol/accessor/inherited/extra keys, Unicode, whitespace, invalid SemVer or coerced data version | Exact safe validation error occurs before any identity result or side effect |
| `CASE-04` | Caller mutates source App/Host objects or the returned nested identity after finalization | All returned identity values and namespace digest remain unchanged |

### Definition of Done

- [x] **DOD-01** All valid and invalid App/verified-Host shapes receive the exact frozen result or safe error with zero authority fallback.
- [x] **DOD-02** Namespace digest matches the exact byte algorithm, stays stable across metadata/restart and separates every app or owner change.
- [x] **DOD-03** `kernel/sha256.ts` is the only production SHA-256 implementation; empty/abc/multi-block/namespace vectors match an independent test-only oracle and identity.ts contains no duplicate constants/compression loop.

### 必跑命令

- **VAL-ITEM-02-009** `corepack pnpm exec vitest run packages/sdk/test/item-02/identity.test.ts` (cwd `.`, timeout 120s, exit 0)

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
