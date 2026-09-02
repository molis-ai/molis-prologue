# WO-ITEM-04-012-D Session purge-preview TTL / stale 半边

> 本页是 ACT-ITEM-04-012-A 的 **012-D** 唯一开工入口。实现者只读本页、CTR-ITEM-04-071、已验收 [`012-C`](./WO-ITEM-04-012-C.md)、[`012-A`](./WO-ITEM-04-012-A.md) §4.7 TTL 字面。这是 preview 纯函数的 **时间半边**：固定 TTL 算出 `expiresAtMs`，并判定 `now >= expiresAtMs` 为 stale。**不**采样 Clock、**不** `Date.now`、**不** list、**不** purge、**不** 12-005、**不** Host execute。**不得把 04-012-A / 04-012-B / 04-011 整页标 ready。** 不得占用 `FX-ITEM-04-009` / `020` / `080`。字母是 **`D`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-012` 切片 `04-012-D` / `CTR-ITEM-04-071` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileSessionPurgePreviewExpiryV1` + `classifySessionPurgePreviewExpiryV1`。**不覆盖** Clock Port、digest、list、purge、012-A 整页 |
| 已完成前置 | 012-A §4.7 TTL 字面；012-C digest 已消费 `expiresAtMs` |
| 直接后继 | 012-A preview 产品（一次 Clock sample 后调本页）。012-A / 012-B / 011 仍 blocked |
| 迁移分类 | `适配复用` 012-A §4.7 TTL；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A §4.7 TTL=`300000` 与 `now >= expiresAtMs` | **closed** |
| `02` Clock sample / rollback / CLOCK_UNSAFE | **out of scope**（本页只吃 `nowMs`） |
| `03` list / purge / digest / Host / 12-005 | **out of scope** |

本页关闭 `BLOCK-04-012-A-11` 的 **TTL 公式 + stale 判定**半边。Clock 采样次数与安全 Clock 错误仍开。不把 012-A 标 ready。

## 1. 功能与目标

012-A §4.7 已写死：

- TTL 恒 `300000`
- `expiresAtMs = nowMs + 300000`
- 加法溢出 fail closed
- 确认时 `nowMs >= expiresAtMs` → `SESSION_PURGE_PREVIEW_STALE`
- 禁止 `Date.now` / timer / sleep

`compileSessionPurgePreviewExpiryV1({ schemaVersion:1, nowMs })`：

- `nowMs` 整数 `0..9007199254740991`，拒绝 `-0`
- `nowMs > 9007199254740991 - 300000` → `SESSION_INVALID`
- 合法 → `{ schemaVersion:1, expiresAtMs: nowMs + 300000 }`

`classifySessionPurgePreviewExpiryV1({ schemaVersion:1, nowMs, expiresAtMs })`：

- 两数均为整数 `0..9007199254740991`，拒绝 `-0`
- `nowMs >= expiresAtMs` → `SESSION_PURGE_PREVIEW_STALE`
- 否则 `{ schemaVersion:1, stale:false }`

extra-key / 缺字段 / `schemaVersion≠1` / 非 data descriptor / `Date` / `title` / `cursor` / `purge` → `SESSION_INVALID`。

不读 Clock。不改 012-C。

### 1.1 非目标

Clock Port、digest、list、purge、confirm 产品、Host、12-005、标 012-A ready。

## 2. 必要背景

012-C 已把 `expiresAtMs` 编进 digest。本刀只负责这个数怎么来、何时 stale。ITEM-04 独占 `session/**` 与 `test/item-04/**`。

## 3. 架构位置

```text
future Clock.wallTimeMs（本页不调）
→ compileSessionPurgePreviewExpiryV1({ nowMs })
→ expiresAtMs
→ 012-C digest / future confirm
→ classifySessionPurgePreviewExpiryV1({ nowMs, expiresAtMs })
```

无 public facade。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/session-purge-preview-expiry.ts
packages/sdk/test/item-04/session-purge-preview-expiry.test.ts
packages/sdk/test/fixtures/item-04/session-purge-preview-expiry.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-A.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-012-D.md
```

禁止改 012-C 产品、`session.ts`、application、ports、roadmap。禁止占用 `FX-009` / `080`。

### 4.2 API

```ts
export const SESSION_PURGE_PREVIEW_TTL_MS = 300000;

export function compileSessionPurgePreviewExpiryV1(input: unknown): CompileResult;
export function classifySessionPurgePreviewExpiryV1(input: unknown): ClassifyResult;
```

compile 成功 `{ status:"ok", value:{ schemaVersion:1, expiresAtMs } }`。
classify 成功 `{ status:"ok", value:{ schemaVersion:1, stale:false } }`。
稳定错误：`SESSION_INVALID` | `SESSION_PURGE_PREVIEW_STALE`。递归 freeze。

禁止 `Date.now`。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-04-071

**Surface：** Domain 上两函数。无 public export。

**输入 / 输出：** `nowMs` → `expiresAtMs = nowMs + 300000`。`now >= expires` → stale 码。溢出 / 非法形 → `SESSION_INVALID`。

**稳定错误：** `SESSION_INVALID` | `SESSION_PURGE_PREVIEW_STALE`。

**Mock / 消费方：** `FX-ITEM-04-081`。后继 012-A preview。不得当 Clock/purge 已通。

**版本：** `1`。改 TTL / 改 `>=` / 调 Date.now / 标 012-A ready 为 breaking。

## 6. 行为与边界

N/A secret。无 HTTP。无 CAS。Clock 错误不在本页发明。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-081",contractVersion:1,cases:[...]}`。

至少：

- `compile-zero`：`nowMs=0` → `expiresAtMs=300000`
- `compile-overflow`：`nowMs=9007199254740991` → `SESSION_INVALID`
- `fresh`：`nowMs=0` `expiresAtMs=300000` → `stale=false`
- `equal-stale`：两数相等 → `SESSION_PURGE_PREVIEW_STALE`
- `after-stale`：`nowMs > expiresAtMs` → 同码
- `extra-key` / `schema-version` → `SESSION_INVALID`

测试驱动 shipped 函数。overflow / stale 期望值写在 fixture，不从被测模块抄。

```bash
cd /Users/yijunwang/code/prologue
./node_modules/.bin/vitest run packages/sdk/test/item-04/session-purge-preview-expiry.test.ts packages/sdk/test/item-04/session-purge-preview-digest.test.ts
./node_modules/.bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/session/domain/session-purge-preview-expiry.ts packages/sdk/test/item-04/session-purge-preview-expiry.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] TTL 与 stale 字面成立；溢出 / 非法 = `SESSION_INVALID`
- [x] 012-A / 012-B / 011 整页仍 blocked

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1=`0`。主 Session 复跑 focused 8/8；012-C 回归 7/7；allowlist tsc 0；`ARCHITECTURE_VALID`。012-A / 012-B / 011 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 Date.now、Clock Port、purge、12-005、标 012-A ready 时停止。

## 9. 开工顺序

1. 确认本页 `ready/ready`。012-A 仍 blocked。
2. 写 Domain + fixture + 测试。
3. 跑 §7。不得改 roadmap。
