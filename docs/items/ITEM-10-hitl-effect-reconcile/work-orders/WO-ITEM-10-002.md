# WO-ITEM-10-002 Effect identity binding of verified permission snapshot hash

> 本页是 ACT-ITEM-10-002 的**整页**开工入口。实现者只读本页、CTR-ITEM-10-061、已验收 [`002-A`](./WO-ITEM-10-002-A.md) / [`002-B`](./WO-ITEM-10-002-B.md)、已验收 [`WO-ITEM-12-009`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md) `revalidate({contextRef,ref})` → HAND 四键。字母切片 002-A/B 保持 accepted，**不得**再拆 `002-C`。本刀把剩余收成 application：捕获 12 `revalidate`，把 verified `{ref,hash}` 的 **hash** 喂给 002-B，fail-closed unattached/stale。**不得**发明第二 snapshot hash。**不得**把 `10-003` / `12-005` / `13-004` 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-002` / `CTR-ITEM-10-061`（公式半边仍 CTR-027 / CTR-054） |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | application `bindVerifiedEffectIdentityV1`：`revalidate` → 002-B identity/request。**不覆盖** 002-A/B 函数体、prepare/adjust persist、Grant mint、08 attach、12 issue |
| 已完成前置 | `002-A` / `002-B` `done/accepted`。`BLOCK-10-002-01` 已关（05 JCS）。`BLOCK-10-002-02` **closed**：12-009 parent `done/accepted`，`bindPermissionSnapshotServiceV1().revalidate` 交付 verified `{ref,hash}`；08-011 inspect 为 12 只读 current |
| 直接后继 | `WO-ITEM-10-003` 仍 `incomplete/blocked`（Grant mint / nonce / response-channel）。不得把 10-003 / 12-005 标 ready |
| 迁移分类 | `借鉴`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `BLOCK-10-002-01` callable JCS bytes | **closed**（05 WO-002-A） |
| `BLOCK-10-002-02` permission-snapshot hash truth | **closed**（12-009 `revalidate` → HAND `{ref,hash}`；08-011 inspect 已为 12 复验 current） |
| `10-003` Grant mint / `12-005` lease / `13-004` write | **out of scope**。不得标那些整页 ready |

无剩余外国 producer blocker 挡本页 `ready/ready`。child/Skill current、18/20 contribution **不是** 本页 blocker：`contextRef.kind` leftover 钉 `agent-run`。12-009 focused 测试里「10-002 页首仍 incomplete/blocked」是 **12 实现期 leftover 断言**，不是本页 blocker；本设计师不改 `packages/**`。

## 1. 功能与目标

Architecture §9：Effect identity 只消费 ITEM-12 **verified** permission snapshot hash。002-A 已关 `inputHash`。002-B 已关 identity/request **公式**（caller `sha256:` 原样绑定，**不是** current）。本刀关闭剩余：application 在同一控制流调用 12 `revalidate`，成功才把 `hash` 交给 002-B；未 attach / replace / source stale **不得**算 identity。

用户结果：未 attach 时 identity SHA=0；08 attach 且 12 revalidate 成功后，同一七 facts + 同一 verified hash → 与直接调 002-B(该 hash) byte-identical 的 identity/request fingerprint。

```text
bindVerifiedEffectIdentityV1({schemaVersion, revalidate})
→ { compute }

compute(闭集)
→ 本地字段 + 002-A（失败则 revalidate=0）
→ 一次 revalidate({schemaVersion:1, contextRef, ref: permissionSnapshotRef})
→ 002-B identity(permissionSnapshotHash = verified.hash)
→ 002-B request
→ 冻结 {schemaVersion:1, identity, request}
```

### 1.1 非目标

改 002-A/B 函数体；自签 / 重算 snapshot preimage；调 `computePermissionSnapshotContentHashV1` / 009-C `publication` / 009-D get / 08 inspect/attach；import `policy/**`；prepare/adjust CAS；Grant / fence；占用 `FX-ITEM-10-002`；新建 `002-C`；标 `10-003` / `12-005` / `13-004` ready。

## 2. 必要背景与系统边界

- 002-B kernel 只绑 caller `sha256:` 形。生产路径 **禁止** 再把 caller hash 喂给 002-B；唯一 hash 源是 12 revalidate 成功四键的 `hash`。
- 12-011：ITEM-10 application 必须调 `revalidate`；Domain 不解析 source、不重算 Policy、不接受 caller hash。`PublishedPermissionSnapshotV1.candidateRef/contentHash` 与 HAND `{ref,hash}` 结构不兼容。unattached/replace leftover 钉 `PERMISSION_SNAPSHOT_SOURCE_STALE`，不是 integrity。
- Architecture：`agent/application` **不得** import `policy/**`。本刀捕获 `revalidate` 函数（`Function.prototype.bind` 一次），与 12 捕获 08 `inspect` 同构。
- Plan ACT-002 曾点名唯一 future owner `kernel/effect-identity.ts`——那是公式半边，已由 002-A/B 交付。剩余 verified consume 是 I/O，只能落 application。kernel 文件本刀 **零改**。
- `permissionSnapshotRef`、PolicyReceipt digest、009-C/D candidate、HAND 四键 **单独出现** 都不是 identity fact。

## 3. 架构位置与调用链

```text
future 10-003 prepare
→ bindVerifiedEffectIdentityV1({schemaVersion:1, revalidate})   # revalidate = 12-009 捕获函数
→ compute({ owner, session/operation/implementation refs, capability, canonicalInput,
            contextRef, permissionSnapshotRef, effectRef, effectClass, expiresAt? })
   → computeEffectCanonicalInputHashV1
   → revalidate({schemaVersion:1, contextRef, ref})              # 12 内部：009-D get + 08 inspect + source 复验 + HAND
   → computeEffectIdentityFingerprintV1(... permissionSnapshotHash: verified.hash)
   → computeEffectRequestFingerprintV1
→ 10-003 才 persist / Grant（非本页）
```

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/agent/application/effect-identity-binding.ts
packages/sdk/test/item-10/p0/effect-identity-binding.test.ts
packages/sdk/test/fixtures/item-10/effect-identity-binding.v1.json
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
```

禁止改 002-A/B 产品（`kernel/effect-identity.ts`）、10-001/003/004 产品、`policy/**`、08 attach、roadmap、plan.md。禁止占用 `FX-ITEM-10-001`～`037`，尤其 `002` / `031`。fixture `FX-ITEM-10-038`。数字字面不得下划线。产品源不得 `https://` / `fetch(` / `new Date` / `policy/` / `computePermissionSnapshotContentHashV1` / `PublishedPermissionSnapshotV1` / `validateVerifiedPermissionSnapshotV1` / `issue(` / `attach` / `startAgentRunWithPermissionCurrentV1`。源码必须含 `computeEffectIdentityFingerprintV1` 与 `computeEffectRequestFingerprintV1`。

### 4.1 Factory

`bindVerifiedEffectIdentityV1(input)`。根闭集恰好 `schemaVersion, revalidate`。`schemaVersion===1`。`revalidate` 必须 own enumerable data-descriptor 函数；`Function.prototype.bind` 捕获一次。extra `issue` / `get` / `attach` / `inspect` / `candidates` / `codec` / `publication` / `store` / `path` / `list` / `computePermissionSnapshotContentHashV1` → `RUNTIME_OPTIONS_INVALID`。成功冻结 `{ compute }`。

### 4.2 compute

`compute` 为 async。输入闭集 11 键，另加可选 `expiresAt`：

`schemaVersion, owner, sessionRef, operationRef, capability, implementationRef, canonicalInput, contextRef, permissionSnapshotRef, effectRef, effectClass`

- `schemaVersion=1`
- `owner` / `sessionRef` / `operationRef` / `capability` / `implementationRef` / `canonicalInput` / `effectRef` / `effectClass` / `expiresAt`：与 002-B 同一 leftover（owner 两键；capability 10-001 两键；implementation 七字面；effectClass 五字面；expiry 缺省合法，出现则 10-001 UTC 字面，无 `Date`）
- `contextRef`：`validateExactRef(..., "agent-run")`。其它 kind → `EFFECT_INVALID`，revalidate=0
- `permissionSnapshotRef`：`validateExactRef(..., "permission-snapshot")` 且 `revision===1`。否则 `EFFECT_INVALID`，revalidate=0
- extra `permissionSnapshotHash` / `publication` / `candidateRef` / `contentHash` / `policyReceiptRef` / `inputHash` / `ownerNamespaceDigest` / `identityFingerprint` / `requestFingerprint` / `policyRequestFingerprint` / `verified` / `value` / `current` / `attach` / `issue` / `execute` / `path` / `origin` / `fetch` / `Date`：`EFFECT_INVALID`；revalidate=0；002-B=0
- 合法字段后 **一次** 002-A。失败原样 `EFFECT_INVALID`，revalidate=0
- 然后 **一次** `revalidate({schemaVersion:1, contextRef, ref: permissionSnapshotRef})`。禁止把 owner / hash / `permissionSnapshotHash` / publication 传给 12
- 成功必须是 HAND 四键：`schemaVersion=1`、`snapshotVersion="permission-snapshot-v1"`、`ref` 与请求 `permissionSnapshotRef` 三键全等、`hash` 为 `sha256:`+64 小写 hex 且 `hash===ref.id`。带 `value` / `candidateRef` / `contentHash` / `publication` / 非四键 → `EFFECT_INVALID`，002-B=0
- `verified.ref` 与请求 ref 不等 → `EFFECT_PERMISSION_SNAPSHOT_STALE`，002-B=0
- 然后 **一次** 002-B identity（`permissionSnapshotHash` leftover 钉 `verified.hash`；禁止 caller 覆盖），**一次** 002-B request（`identityFingerprint` leftover 钉 identity.`fingerprint`）
- 成功冻结 `{schemaVersion:1, identity, request}`。`identity` / `request` 即 002-B 成功值。不回显 raw owner / `canonicalInput` / HAND 整包（hash 只在 `identity.permissionSnapshotHash`）

### 4.3 revalidate 失败映射

12 `revalidate` **throw**（`PermissionSnapshotError`）。读 own enumerable `code` 字符串，不 import `policy/**`，不回显 cause。

| 12 code | 本刀 code | 002-B |
|---|---|---|
| `PERMISSION_SNAPSHOT_SOURCE_STALE` | `EFFECT_PERMISSION_SNAPSHOT_STALE` | 0 |
| `PERMISSION_SNAPSHOT_NOT_FOUND` | `EFFECT_PERMISSION_SNAPSHOT_STALE` | 0 |
| `PERMISSION_SNAPSHOT_INPUT_INVALID` | `EFFECT_INVALID` | 0 |
| `PERMISSION_SNAPSHOT_NOT_SUBSET` | `EFFECT_INVALID` | 0 |
| `PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE` | `EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE` | 0 |
| `PERMISSION_SNAPSHOT_INTEGRITY_INVALID` | `EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE` | 0 |
| `PERMISSION_SNAPSHOT_PERSISTENCE_UNAVAILABLE` | `EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE` | 0 |
| 无 code / 其它 throw / 非 thenable | `EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE` | 0 |

unattached / replace / relation revision change 走 12 `SOURCE_STALE` → 本刀 `EFFECT_PERMISSION_SNAPSHOT_STALE`。**禁止**把 stale 写成 integrity，禁止当 `EFFECT_INVALID` 掩盖 unattached。结果只 `{status,code}`，无 path/owner/hash 正文。

## 5. Contract

### CTR-ITEM-10-061

**Surface：** `packages/sdk/src/agent/application/effect-identity-binding.ts#bindVerifiedEffectIdentityV1`。无 public export。

**输入 / 输出：** factory `{schemaVersion,revalidate}` → `{compute}`。`compute` 11/12 键 → `{schemaVersion:1,identity,request}`。

**稳定错误：** factory `RUNTIME_OPTIONS_INVALID`。方法 `EFFECT_INVALID`、`EFFECT_PERMISSION_SNAPSHOT_STALE`、`EFFECT_PERMISSION_SNAPSHOT_UNAVAILABLE`。

**Mock / 消费方：** focused `FX-ITEM-10-038`。脚本 `revalidate`。002-A / 002-B 回归。不要冻 10-003 / 12-005。不要占用 `FX-ITEM-10-002`。

**版本：** `1`。自签 snapshot digest / 收 caller `permissionSnapshotHash` / import `policy/**` / 调 009-B / 把 publication 当 identity / `002-C` / 标 10-003 ready 为 breaking。

## 6. 行为与边界

- N/A：Host IPC、secret、Clock、OS sandbox、persist、CAS。`compute` 无 `Date`。
- 崩溃：无 durable fact。restart / 下一次 use 必须重新 `revalidate`；禁止缓存 HAND。
- 并发：本模块不产生 winner。捕获后改原 `revalidate` 不影响已 bind 实现。
- 安全：error 无 canonical input、owner、path、12 cause。Digest/ref shape 不能替代 12 current。

## 7. 验收

`effect-identity-binding.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-038",contractVersion:1,cases:[...]}`。至少：

1. `legal-verified`：脚本 HAND 四键且 `hash===ref.id` → `identity.permissionSnapshotHash===hash`；`identity.fingerprint` 与同 facts 调 002-B 相等；`request.fingerprint` 与同 identity fingerprint 调 002-B request 相等；revalidate=1；002-B identity=1
2. `legal-with-expiry`：带 expiry 的 request fingerprint ≠ 无 expiry
3. `extra-caller-hash`：根带 `permissionSnapshotHash` → `EFFECT_INVALID`；revalidate=0；002-B=0
4. `extra-publication`：根带 `publication` / `candidateRef` / `contentHash` → `EFFECT_INVALID`；revalidate=0
5. `revalidate-unattached`：throw `PERMISSION_SNAPSHOT_SOURCE_STALE` → `EFFECT_PERMISSION_SNAPSHOT_STALE`；002-B=0
6. `revalidate-replaced`：HAND `ref` 其它 snapshot → `EFFECT_PERMISSION_SNAPSHOT_STALE`；002-B=0
7. `revalidate-publication-shape`：返回 `{candidateRef,contentHash}` → `EFFECT_INVALID`；002-B=0
8. `handoff-hash-ne-ref`：HAND `hash!==ref.id` → `EFFECT_INVALID`；002-B=0
9. `context-kind-not-agent-run`：`EFFECT_INVALID`；revalidate=0
10. `factory-extra-issue`：factory 带 `issue` → `RUNTIME_OPTIONS_INVALID`
11. `bind-capture`：bind 后改原 `revalidate`，仍走捕获实现

测试脚本 `revalidate`，**禁止**为 expected 调 `computePermissionSnapshotContentHashV1` 或 12 issue。不把字面 digest 写进 fixture。源码（新产品）不得含 `policy/`、`computePermissionSnapshotContentHashV1`、`PublishedPermissionSnapshotV1`、`new Date`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/effect-identity-binding.test.ts packages/sdk/test/item-10/p0/effect-identity-request.test.ts packages/sdk/test/item-10/p0/effect-input-hash.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/agent/application/effect-identity-binding.ts packages/sdk/test/item-10/p0/effect-identity-binding.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
```

### Definition of Done

- [x] 捕获 `revalidate`；成功 hash 只来自 HAND；identity/request 只调 002-B
- [x] unattached/replace = `EFFECT_PERMISSION_SNAPSHOT_STALE`；caller hash / publication extra = `EFFECT_INVALID` 且 revalidate=0
- [x] 不 import `policy/**`；不改 002-A/B；无 public export；无 `002-C`
- [x] `10-003` / `12-005` 整页仍 blocked；不占用 `FX-ITEM-10-002`
- [x] §7 命令通过；review Blocker/P1=0

## 8. 失败与恢复

需要自签 snapshot digest、收 caller hash、调 009-B/C、import `policy/**`、改 002-A/B、新建字母 WO、或把 `10-003` / `12-005` 标 ready 时停止 `contract_review`。回滚仅 §4 allowlist。

## 9. 开工顺序

1. factory 捕获 `revalidate`。
2. compute：本地闭集 + 002-A → 一次 revalidate → HAND 四键关系 → 002-B identity/request。
3. 跑 §7。不得改 roadmap / plan.md / `packages` 以外的外国测试。不得 commit。
