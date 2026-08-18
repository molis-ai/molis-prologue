# WO-ITEM-04-012-C Session purge-preview digest 公式半边

> 本页是 ACT-ITEM-04-012-A 的 **012-C** 唯一开工入口。实现者只读本页、CTR-ITEM-04-070、已验收 `001-C`/`001-D`、[`012-A`](./WO-ITEM-04-012-A.md) §4.7 已写死 preimage。这是 Session 主链的 **preview digest 公式半边**：闭集 observation → `impactDigest`。**不** directory list、**不** purge、**不** Clock、**不** Host、**不** 12-005。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020`。字母是 **`C`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-C` / `CTR-ITEM-04-070` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionPurgePreviewDigestV1`。**不覆盖** list/cursor/purge/outer command/012-A 整页 |
| 已完成前置 | `001-C` persistence；`001-D` state；012-A §4.7 字面 |
| 直接后继 | 012-A preview 产品。012-A / 012-B / 011 整页仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.7 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.7 preimage + 001-C/D | **closed** |
| `02` directory list / cursor / lastActivity producer | **out of scope** |
| `03` outer purge / key destroy / Clock / Host | **out of scope** |
| `04` 12-005 / 13-004 / 05-007 / 03-012 | **out of scope** |

本页关闭 `BLOCK-04-012-A-12` 的 **preview digest 公式**半边。complete impact / TTL / confirm 仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.7 已写死 UTF-8 NUL 分隔、无 locale/JSON：

```text
prologue-session-purge-preview-v1
\0 ownerNamespaceDigest
\0 sessionId
\0 sessionRevision
\0 sessionState
\0 persistence
\0 operationCount
\0 resourceCount
\0 encryptedContentCount
\0 keyDestructionRequired
\0 operationImpactDigest
\0 resourceImpactDigest
\0 referenceGenerationDigest
\0 expiresAtMs
```

`impactDigest = sha256Digest(UTF8(上式))`。末字段后无额外 NUL。数字是 canonical base-10（无符号、无前导 0；零是 `0`）。`keyDestructionRequired` 只写 `0` 或 `1`。

根闭集 13 键，顺序声明序：

`schemaVersion, ownerNamespaceDigest, sessionId, sessionRevision, sessionState, persistence, operationCount, resourceCount, encryptedContentCount, keyDestructionRequired, operationImpactDigest, resourceImpactDigest, referenceGenerationDigest, expiresAtMs`

等等：13 个业务键 + `schemaVersion` = **14 键**。`schemaVersion` **不进** preimage。

| 键 | 规则 |
|---|---|
| `schemaVersion` | 恰好 `1` |
| `ownerNamespaceDigest` | `sha256:` + 64 小写 hex |
| `sessionId` | UTF-8 1..256，`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` |
| `sessionRevision` | 整数 `1..2147483647`，拒绝 `-0` |
| `sessionState` | 走 `classifySessionStateV1`；失败 → `SESSION_INVALID` |
| `persistence` | 走 `classifySessionPersistenceV1`；失败 → `SESSION_INVALID` |
| 三个 count | 整数 `0..9007199254740991`，拒绝 `-0` / 分数 |
| `keyDestructionRequired` | 布尔；必须等于 `encryptedContentCount > 0` |
| 三个 impact digest | `sha256:` + 64 小写 hex |
| `expiresAtMs` | 整数 `0..9007199254740991`，拒绝 `-0` |

extra-key / 缺字段 / 非 data descriptor / `Date` / `title` / `favorite` / `tagsAny` / `cursor` / `purge` → `SESSION_INVALID`，digest=0。

合法：一次交出冻结 `{ schemaVersion:1, impactDigest }`。

只调 kernel `sha256Digest`。不 persist。无 `Date.now`。数字字面不得下划线。

### 1.1 非目标

directory list、cursor、lastActivity、operationCounts producer、preview TTL/Clock、confirm、outer purge、key destroy、Host、12-005、标 012-A ready。

## 2. 必要背景

ITEM-04 独占 `session/**` 与 `test/item-04/**`。可调用 001-C/D，不得改它们。无 Host。012-A 仍 blocked。

## 3. 架构位置

```text
compileSessionPurgePreviewDigestV1(14 键)
→ 001-C / 001-D
→ NUL preimage
→ sha256Digest
→ { schemaVersion:1, impactDigest }
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-purge-preview-digest.ts
packages/sdk/test/item-04/session-purge-preview-digest.test.ts
packages/sdk/test/fixtures/item-04/session-purge-preview-digest.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-C.md
```

禁止改 `session.ts` / `transitions.ts` / application / ports。禁止占用 `FX-ITEM-04-009`。禁止改 roadmap。

### 4.2 API

```ts
export function compileSessionPurgePreviewDigestV1(
  input: unknown,
): SessionPurgePreviewDigestResultV1;
```

成功 `{ status:"ok", value:{ schemaVersion:1, impactDigest } }`。失败 `{ status:"error", code:"SESSION_INVALID" }`。递归 freeze。

## 5. Contract

### CTR-ITEM-04-070

**Surface：** Domain `compileSessionPurgePreviewDigestV1`。无 public export。

**输入 / 输出：** 14 键闭集 → `{ schemaVersion:1, impactDigest }`。其它 → `SESSION_INVALID`。

**稳定错误：** 仅 `SESSION_INVALID`。

**Mock / 消费方：** `FX-ITEM-04-080`。后继 012-A preview。不得当 list/purge 已通。

**版本：** `1`。改 preimage / 标 012-A ready / 进 Host 为 breaking。

## 6. 行为与边界

N/A secret。无 Date。无 HTTP。无 CAS。并发：纯函数。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-080",contractVersion:1,cases:[...]}`。

至少：一条 legal（`active`+`ephemeral`+counts 0+`keyDestructionRequired=false`）；`encryptedContentCount=1` 且 bool 为 true；bool 与 count 不一致；unknown state；extra-key；schemaVersion≠1。

legal 的 `impactDigest` 必须等于独立 `sha256Digest(UTF8(§1 字面))`，测试不得 import 被测模块去生成 oracle。

```bash
cd /Users/yijunwang/code/prologue
corepack pnpm exec vitest run packages/sdk/test/item-04/session-purge-preview-digest.test.ts packages/sdk/test/item-04/session-state.test.ts packages/sdk/test/item-04/session-persistence.test.ts
corepack pnpm exec tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-purge-preview-digest.ts packages/sdk/src/session/domain/session-state.ts packages/sdk/src/session/domain/session-persistence.ts packages/sdk/test/item-04/session-purge-preview-digest.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 合法 14 键交出与 §1 字面一致的 digest；非法 = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。主 Session 复跑 focused 7/7；001-C 7/7；001-D 9/9；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 list、Clock、purge、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
