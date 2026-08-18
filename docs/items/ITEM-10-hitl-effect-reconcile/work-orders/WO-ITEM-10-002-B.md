# WO-ITEM-10-002-B Effect identity / request fingerprint 公式半边

> 本页是 ACT-ITEM-10-002 的 **002-B** 唯一开工入口。实现者只读本页、CTR-ITEM-10-054、已验收 002-A / 10-001 词表、已写死 10-002 §4.2 identity/request 公式。这是一份可独立观察的组合切片：七个 identity facts → `identityFingerprint`；`identityFingerprint` + effect ref/class/expiry → `requestFingerprint`。**不得把 10-002 整页标 ready。** 不得关 `BLOCK-10-002-02`。不得自签 permission digest。不得把 009-C `publication` / `permissionSnapshotRef` / PolicyReceipt digest 当 identity fact。不得声称 caller `permissionSnapshotHash` 是 current binding。不得占用 `FX-ITEM-10-002`。不得把 10-003 / 12-005 / 12-009 / 03-012 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-002` 切片 `10-002-B` / `CTR-ITEM-10-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | kernel `computeEffectIdentityFingerprintV1` + `computeEffectRequestFingerprintV1`。**不覆盖** verified handoff、10-002 整页 |
| 已完成前置 | `WO-ITEM-10-002-A` `done`；`BLOCK-10-002-01` 已关 |
| 直接后继 | 10-002 整页仍 blocked（`BLOCK-10-002-02`）。不得把 10-003 / 12-005 / 12-009 / 03-012 标 ready |
| 迁移分类 | `适配复用` 10-002 §4.2 已写死 tag + 002-A + 02 digest + 06 ref bytes + 05 JCS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` §4.2 identity/request 公式 + 002-A + owner/ref/JCS owners | **closed** |
| `02` `BLOCK-10-002-02` current-binding revalidate / verified `{ref,hash}` | **out of scope，保持 open** |
| `03` 10-002 / 10-003 / 12-005 / 12-009 / 03-012 整页 | **out of scope** |

本页关闭 10-002 的 **identityFingerprint / requestFingerprint 公式半边**。`BLOCK-10-002-02` 不关。ITEM-10 不得声称本刀绑的 hash 是 current binding。

**最终验收：`ACCEPT`。** focused 10/10；002-A 回归 6/6；10-001 `state-transitions` 263/263；`ARCHITECTURE_VALID`。独立复核 `ACCEPT-WITH-P2`（无 Blocker/P1）。`BLOCK-10-002-02` 仍开。10-002 / 10-003 / 12-005 / 12-009 / 03-012 整页仍 blocked。

## 1. 功能与目标

10-002 §4.2 与 CTR-000-A 已写死（本刀不发明 tag / FRAME 语义）：

```text
identityFingerprint = SHA256(
  UTF8("prologue-effect-identity-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(canonicalExactRefBytes(sessionRef, "session"))
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(JCS_BYTES(capability))
  || FRAME(canonicalExactRefBytes(implementationRef, implementationRef.kind))
  || FRAME(UTF8(inputHash))
  || FRAME(UTF8(permissionSnapshotHash))
)

requestFingerprint = SHA256(
  UTF8("prologue-effect-request-v1\0")
  || FRAME(UTF8(identityFingerprint))
  || FRAME(canonicalExactRefBytes(effectRef, "effect"))
  || FRAME(UTF8(effectClass))
  || OPTIONAL_UTF8(expiresAt)
)
```

`FRAME(bytes)` = 4-byte unsigned big-endian length + exact bytes。`OPTIONAL_UTF8`：缺省=`0x00`；出现=`0x01 || FRAME(UTF8(value))`。`JCS_BYTES` 只调 `encodeCanonicalJsonValueV1`。`inputHash` 只调已验收 `computeEffectCanonicalInputHashV1`。SHA 只调 `sha256Digest`。

Identity 根闭集 8 键：`schemaVersion, owner, sessionRef, operationRef, capability, implementationRef, canonicalInput, permissionSnapshotHash`。

- `schemaVersion=1`
- `owner`：闭集两键 `{appId,ownerSubjectId}`；一次 `deriveOwnerNamespaceDigest`。抛错收成 `EFFECT_INVALID`。不收 `RuntimeIdentity` / `namespaceDigest` 覆盖。输出只留 digest，不回显 raw owner
- `sessionRef` / `operationRef`：`validateExactRef` 后 `canonicalExactRefBytes`。Admin 抛错收成 `EFFECT_INVALID`
- `capability`：10-001 同构两键 `{kind,operation}`（path 六操作 / process execute / network connect / tool invoke）。JCS 该冻结两键，limits 与 002-A 相同。kernel 不 export 重复 type owner，不 import `agent/**`
- `implementationRef`：闭集三键；`kind` 必须是 10-001 七字面 `tool|mcp-tool|hook|artifact-driver|data-source-driver|command|script`；再 `validateExactRef(..., kind)`
- `canonicalInput`：原样交给 002-A。本刀不复制 inputHash 的 tag / FRAME / JCS / SHA
- `permissionSnapshotHash`：`sha256:` + 64 小写 hex（`[0-9a-f]`），**原样绑定**进 FRAME(UTF8(该字符串)) 并原样回显。Domain **不得**把它和任何其它字段比较，不得调 `computePermissionSnapshotContentHashV1`，不得读 009-C `publication`，不得发明 snapshot 预像。形对不等于 current binding
- extra-key / `permissionSnapshotRef` / `publication` / `policyReceiptRef` / `inputHash` / `ownerNamespaceDigest` / `identityFingerprint` / `requestFingerprint` / `execute` / `path` / `origin` / `fetch` / `Date`：`EFFECT_INVALID`；002-A=0，identity SHA=0
- 合法：字段先过，再 **一次** 002-A，再一次 capability JCS，再一次 identity SHA。交出冻结 `{schemaVersion:1,ownerNamespaceDigest,sessionRef,operationRef,capability,implementationRef,inputHash,permissionSnapshotHash,fingerprint}`。002-A / JCS 失败原样 `EFFECT_INVALID`

Request 根闭集 4 键，另加可选 `expiresAt`：`schemaVersion, identityFingerprint, effectRef, effectClass`。

- `identityFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**。不重算 identity，不收整份 identity 对象
- `effectRef`：`validateExactRef(..., "effect")` 后 `canonicalExactRefBytes`
- `effectClass`：`safe_read|mutating_local|mutating_external|user_visible_effect|unknown`
- `expiresAt` 缺省合法。若出现：必须匹配 10-001 字面 `YYYY-MM-DDTHH:mm:ss.sssZ`。本刀无 `Date` 构造；calendar / `toISOString` 等式仍归 10-001 decoder
- extra-key / `owner` / `canonicalInput` / `permissionSnapshotHash` / `permissionSnapshotRef` / `publication` / `execute` / `path`：`EFFECT_INVALID`，request SHA=0
- 合法：一次 request SHA。交出冻结 `{schemaVersion:1,effectIdentityFingerprint,effectRef,effectClass,expiresAt,fingerprint}`。缺省 `expiresAt=null`，出现则原样字符串
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`computePermissionSnapshotContentHashV1`、`PublishedPermissionSnapshotV1`

为何不是只包 002-A：本刀按 Architecture §9 七 facts 组 identity 预像，并按 §4.2 把 effect ref/class/expiry 绑进 request。002-A 只提供其中 `inputHash` 一格。

### 1.1 非目标

verified handoff / current binding；自签 snapshot digest；改 002-A 函数体；10-002 整页 ready；占用 `FX-ITEM-10-002`；Host-private 表；航海词孪生。

## 2. 必要背景与系统边界

ITEM-10 本切片落在 `kernel/effect-identity.ts`（10-002 已点名唯一 future owner）。kernel 只许 kernel。不 import `agent/**` / `policy/**`。`BLOCK-10-002-02` 不阻塞本公式半边，也不得被本刀关闭。12-009 leftover 仍开：ITEM-10 随后只在 application 接 verified hash；本刀 Domain/kernel 只绑 caller 已给的 `sha256:` 形。

## 3. 架构位置与调用链

```text
computeEffectIdentityFingerprintV1(闭集 8 键)
→ deriveOwnerNamespaceDigest
→ validateExactRef / canonicalExactRefBytes
→ computeEffectCanonicalInputHashV1
→ encodeCanonicalJsonValueV1(capability)
→ FRAME + sha256Digest

computeEffectRequestFingerprintV1(闭集 4/5 键)
→ validateExactRef / canonicalExactRefBytes(effect)
→ OPTIONAL_UTF8(expiresAt)
→ FRAME + sha256Digest
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002-B.md
packages/sdk/src/kernel/effect-identity.ts
packages/sdk/test/fixtures/item-10/effect-identity-request.v1.json
packages/sdk/test/item-10/p0/effect-identity-request.test.ts
packages/sdk/test/item-10/p0/effect-input-hash.test.ts
```

`effect-identity.ts` **只许追加** 两个函数与其闭集辅助；禁止改 `computeEffectCanonicalInputHashV1` 签名或行为。`effect-input-hash.test.ts` **只许**删掉「源码不得含 identity/request tag」两行 `not.toContain`；002-A fixture / 行为断言不动。禁止改 10-001 产品 / Host / `policy/**`。fixture `FX-ITEM-10-031`。禁止占用 `FX-ITEM-10-001`～`030`，尤其 `FX-ITEM-10-002`。

闭集读取与 002-A 同类：`Object.prototype`、exact own enumerable data、descriptor-safe。`deriveOwnerNamespaceDigest` / `validateExactRef` / `canonicalExactRefBytes` 抛错一律收成 `EFFECT_INVALID`，不回显 cause。

## 5. Contract

### CTR-ITEM-10-054

**Surface：** `packages/sdk/src/kernel/effect-identity.ts#computeEffectIdentityFingerprintV1` 与 `#computeEffectRequestFingerprintV1`。无 public export。

**输入 / 输出：** identity 8 键 → `{schemaVersion:1,ownerNamespaceDigest,sessionRef,operationRef,capability,implementationRef,inputHash,permissionSnapshotHash,fingerprint}`；request 4 键或 5 键 → `{schemaVersion:1,effectIdentityFingerprint,effectRef,effectClass,expiresAt,fingerprint}`；或 `EFFECT_INVALID`。

**稳定错误：** `EFFECT_INVALID`（10-001 已命名）。

**Mock / 消费方：** focused `FX-ITEM-10-031`。002-A 回归。不要冻 10-002 整页。不要占用 `FX-ITEM-10-002`。

**版本：** `1`。改 tag / FRAME / OPTIONAL_UTF8 / 把 caller hash 当 current / 10-002 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 tag。caller `permissionSnapshotHash` / `identityFingerprint` 只验 `sha256:` 形并原样绑定，不是 ITEM-12 current。009-C `publication` 不是 identity fact。`permissionSnapshotRef` 与 PolicyReceipt digest 不能替代 hash。

## 7. 验收

`effect-identity-request.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-10-031",contractVersion:1,cases:[...]}`。至少：合法 identity 的 `inputHash` 与同 `canonicalInput` 调 002-A 相等，且 `fingerprint` 与测试内独立 FRAME+JCS+SHA 相等，且 `permissionSnapshotHash` 原样回显；identity extra-key；`permissionSnapshotHash` 非 `sha256:`；`permissionSnapshotRef` extra-key；合法 request 无 expiry 的 `fingerprint` 与独立 FRAME+OPTIONAL_UTF8+SHA 相等且 `expiresAt=null`；合法 request 带 expiry；request extra-key；`identityFingerprint` 非 `sha256:`。测试另做组合：同一 identity 输出喂 request，`effectRef.revision` 或 expiry 有无变化必须改 request fingerprint。不把字面 digest 写进 fixture。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-10/p0/effect-identity-request.test.ts packages/sdk/test/item-10/p0/effect-input-hash.test.ts packages/sdk/test/item-10/p0/state-transitions.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：上门 exit 0；002-A 函数行为不变；无 Host / policy import / 自签 digest；`BLOCK-10-002-02` 仍开；10-002 / 10-003 / 12-005 / 12-009 / 03-012 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

需要自签 snapshot digest / 调 009-C / 把 caller hash 写成 current / 占用 `FX-ITEM-10-002` / 关 `BLOCK-10-002-02` / 把 10-002 / 10-003 / 12-005 / 12-009 / 03-012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。实现者只领本页。10-002 整页保持 `incomplete/blocked`。
